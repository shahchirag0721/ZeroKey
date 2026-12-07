const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const Database = require('better-sqlite3');
const { Client } = require('pg');
const { isPostgresqlUrl, resolveDatabase, postgresqlConnectionOptions } = require('../prisma/databaseUrl');

const schema = fs.readFileSync(path.resolve(__dirname, '../prisma/schema.prisma'), 'utf8');
const appTables = Array.from(schema.matchAll(/^model (\w+) \{/gm), (match) => match[1]);
const throttleTable = 'auth_attempts';
const allowedTables = [...appTables, throttleTable];
const contractColumns = {
    AdminBillingSubscription: ['paymentMethodsJson'],
    AdminBillingInvoice: ['externalId'],
    AdminBillingReconciliationRun: ['externalId'],
    auth_attempts: ['bucket', 'count', 'tier', 'until_ms', 'expires_ms', 'revision'],
};

function identifier(name) {
    return '"' + name.replaceAll('"', '""') + '"';
}

function qualified(table) {
    return 'public.' + identifier(table);
}

function orderTables(tables, references) {
    const pending = new Set(tables);
    const ordered = [];
    while (pending.size > 0) {
        const ready = Array.from(pending).filter((table) => references.every((fk) =>
            fk.child !== table || (fk.parent !== table && !pending.has(fk.parent))));
        if (!ready.length) throw new Error('Migration contains a foreign-key dependency cycle.');
        for (const table of ready) {
            pending.delete(table);
            ordered.push(table);
        }
    }
    return ordered;
}

function openSource(filename) {
    return new Database(path.resolve(filename), { readonly: true, fileMustExist: true, timeout: 5000 });
}

function validateSource(db, tables) {
    const names = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite!_%' ESCAPE '!'").all();
    for (const { name } of names) {
        if (!tables.has(name) && db.prepare('SELECT 1 FROM ' + identifier(name) + ' LIMIT 1').get()) {
            throw new Error('Source has populated tables outside the transfer schema.');
        }
    }
    return new Set(names.map(({ name }) => name));
}

function sqliteValue(value, column) {
    if (value === null) return null;
    switch (column.data_type) {
        case 'boolean':
            if (value === 0 || value === 1) return value === 1;
            break;
        case 'text':
            if (typeof value === 'string') return value;
            break;
        case 'integer':
            if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) return value;
            break;
        case 'bigint':
            if (Number.isSafeInteger(value)) return value;
            break;
        case 'timestamp without time zone': {
            const utc = typeof value === 'string' && /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d{1,3})?$/.test(value)
                ? value.replace(' ', 'T') + 'Z'
                : value;
            const iso = typeof utc === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(utc);
            if (iso || Number.isSafeInteger(utc)) {
                const date = new Date(utc);
                if (!Number.isNaN(date.getTime())) return date.toISOString();
            }
            break;
        }
    }
    throw new Error('Incompatible SQLite value in column ' + column.column_name + '.');
}

function textChecksums(rows) {
    return rows.map((row) => createHash('sha256').update(JSON.stringify(row)).digest('hex')).sort().join(',');
}

async function copyTable(client, source, sourceTables, table, targetColumns, verifyText) {
    if (!sourceTables.has(table)) {
        // Old SQLite installations create the admin stores on first use.
        if (table.startsWith('Admin')) return 0;
        throw new Error('Required source table is missing.');
    }
    const sourceColumns = new Set(source.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(({ name }) => name));
    const targetNames = new Set(targetColumns.map(({ column_name }) => column_name));
    const read = source.prepare('SELECT * FROM ' + identifier(table));
    const extra = Array.from(sourceColumns).some((column) => !targetNames.has(column));
    if (extra && read.get()) throw new Error('Source has populated columns outside the transfer schema.');
    const columns = targetColumns.filter((column) => sourceColumns.has(column.column_name));
    const requiredMissing = targetColumns.some((column) => !sourceColumns.has(column.column_name)
        && column.is_nullable === 'NO' && column.column_default === null);
    if (requiredMissing && read.get()) throw new Error('A required source column is missing.');
    if (!columns.length) return 0;
    const target = 'INSERT INTO ' + qualified(table) + ' (' + columns.map((column) => identifier(column.column_name)).join(', ') + ') VALUES ';
    const textColumns = verifyText ? columns.filter((column) => column.data_type === 'text') : [];
    const textIndexes = textColumns.map((column) => columns.indexOf(column));
    const returning = textColumns.length
        ? ' RETURNING ' + textColumns.map((column) => identifier(column.column_name)).join(', ')
        : '';
    const batchSize = 250;
    const parameters = [];
    const rows = [];
    let inserted = 0;
    const flush = async () => {
        const result = await client.query({
            text: target + rows.join(', ') + returning,
            values: parameters,
            rowMode: 'array',
        });
        if (returning) {
            const expected = rows.map((_, index) => textIndexes.map((offset) => parameters[index * columns.length + offset]));
            if (textChecksums(expected) !== textChecksums(result.rows)) {
                throw new Error('Stored text values differ from the SQLite source.');
            }
        }
        inserted += result.rowCount;
        parameters.length = 0;
        rows.length = 0;
    };
    for (const row of read.iterate()) {
        const variables = columns.map((column) => {
            parameters.push(sqliteValue(row[column.column_name], column));
            return '$' + parameters.length;
        });
        rows.push('(' + variables.join(', ') + ')');
        if (rows.length === batchSize) await flush();
    }
    if (rows.length) await flush();
    const [{ total }] = (await client.query('SELECT count(*) AS total FROM ' + qualified(table))).rows;
    if (inserted !== Number(total) || inserted !== source.prepare('SELECT count(*) AS total FROM ' + identifier(table)).get().total) {
        throw new Error('Source and destination row counts differ.');
    }
    return inserted;
}

async function transfer({ source, attemptSource, connectionString, apply, verifyText }) {
    const client = new Client({ ...postgresqlConnectionOptions(connectionString), connectionTimeoutMillis: 5000 });
    let db;
    let attempts;
    let currentTable;
    try {
        db = openSource(source);
        if (attemptSource) attempts = openSource(attemptSource);
        db.exec('BEGIN');
        attempts?.exec('BEGIN');
        const sourceTables = validateSource(db, new Set(appTables));
        const attemptTables = attempts ? validateSource(attempts, new Set([throttleTable])) : new Set();
        await client.connect();
        await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL TIME ZONE 'UTC'");
        const { rows: columns } = await client.query(
            "SELECT table_name, column_name, is_nullable, column_default, data_type FROM information_schema.columns"
            + " WHERE table_schema = 'public' AND table_name = ANY($1::text[]) ORDER BY ordinal_position",
            [allowedTables]
        );
        const columnsByTable = new Map(allowedTables.map((table) => [table, columns.filter((col) => col.table_name === table)]));
        for (const [table, tableColumns] of columnsByTable) {
            if (!tableColumns.length || (contractColumns[table] || []).some((name) => !tableColumns.some((col) => col.column_name === name))) {
                throw new Error('Target schema is incomplete. Apply PostgreSQL migrations 001 through 004.');
            }
        }
        const { rows: [tenantGuard] } = await client.query(
            "SELECT c.convalidated AS ready FROM pg_catalog.pg_constraint c"
            + " WHERE c.conrelid = 'public.\"OrganizationItem\"'::regclass"
            + " AND c.conname = 'OrganizationItem_tenant_vault_fkey'"
        );
        if (!tenantGuard?.ready) throw new Error('Target tenant constraints must be installed and validated before transfer.');
        await client.query('LOCK TABLE ' + [...allowedTables].sort().map(qualified).join(', ') + ' IN SHARE ROW EXCLUSIVE MODE');
        for (const table of allowedTables) {
            if ((await client.query('SELECT 1 FROM ' + qualified(table) + ' LIMIT 1')).rowCount) {
                throw new Error('Target tables must be empty before transfer.');
            }
        }
        const { rows: references } = await client.query(
            "SELECT child.relname AS child, parent.relname AS parent FROM pg_catalog.pg_constraint fk"
            + " JOIN pg_catalog.pg_class child ON child.oid = fk.conrelid"
            + " JOIN pg_catalog.pg_class parent ON parent.oid = fk.confrelid"
            + " JOIN pg_catalog.pg_namespace ns ON ns.oid = child.relnamespace"
            + " WHERE ns.nspname = 'public' AND fk.contype = 'f' AND child.relname = ANY($1::text[])",
            [allowedTables]
        );
        const counts = {};
        for (const table of orderTables(allowedTables, references)) {
            currentTable = table;
            if (table === throttleTable && !attempts) continue;
            counts[table] = table === throttleTable
                ? await copyTable(client, attempts, attemptTables, table, columnsByTable.get(table), verifyText)
                : await copyTable(client, db, sourceTables, table, columnsByTable.get(table), verifyText);
        }
        currentTable = undefined;
        await client.query('SET CONSTRAINTS ALL IMMEDIATE');
        await client.query(apply ? 'COMMIT' : 'ROLLBACK');
        return counts;
    } catch (error) {
        // Driver errors can contain constraint key values. Keep output limited to the operation and error code.
        const constraint = /^[a-zA-Z0-9_]+$/.test(error.constraint || '') ? ', constraint ' + error.constraint : '';
        const detail = error.code ? 'Database error (' + error.code + constraint + ').' : error.message;
        throw new Error((currentTable ? currentTable + ': ' : '') + detail);
    } finally {
        try {
            await client.end();
        } finally {
            db?.close();
            attempts?.close();
        }
    }
}

async function main() {
    const { values } = parseArgs({
        options: {
            source: { type: 'string' },
            'auth-attempts': { type: 'string' },
            'without-auth-attempts': { type: 'boolean' },
            apply: { type: 'boolean' },
            'verify-text': { type: 'boolean' },
        },
    });
    if (!values.source || !isPostgresqlUrl(process.env.DATABASE_URL)
        || Boolean(values['auth-attempts']) === Boolean(values['without-auth-attempts'])) {
        throw new Error('Set DATABASE_URL to PostgreSQL and give --source plus either --auth-attempts or --without-auth-attempts.');
    }
    const counts = await transfer({
        source: values.source,
        attemptSource: values['auth-attempts'],
        connectionString: resolveDatabase(process.env.DATABASE_URL).url,
        apply: values.apply,
        verifyText: values['verify-text'],
    });
    console.log(JSON.stringify({
        mode: values.apply ? 'committed' : 'rolled-back',
        textVerified: Boolean(values['verify-text']),
        counts,
    }, null, 2));
}

main().catch((error) => {
    console.error('PostgreSQL transfer failed. ' + error.message);
    process.exitCode = 1;
});
