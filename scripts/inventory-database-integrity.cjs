const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const root = path.resolve(__dirname, '..');
const areas = ['backend/routes', 'backend/lib', 'backend/admin', 'backend/org', 'backend/middleware',
    'backend/security', 'backend/prisma', 'backend/scripts', 'database/postgresql', 'database/sqlite'];
const skip = new Set(['node_modules', 'generated-client', 'generated-postgresql-client', 'postgresql']);
const starts = [
    /\b(?:prisma|tx|prismaClient|client|database|db|store)\s*\.\s*(\w+)\s*\.\s*(findUnique(?:OrThrow)?|findFirst(?:OrThrow)?|findMany|create(?:Many)?|update(?:Many)?|upsert|delete(?:Many)?|aggregate|count|groupBy)\s*\(/g,
    /(?:(?:\.\s*(\$(?:queryRaw|executeRaw)(?:Unsafe)?|\$transaction|prepare)\s*(?:\(|`))|\b(queryStore|executeStore)\s*\()/g,
    /\b(?:pool|pgClient|connection|conn|db|sqlite|database|reader|writer|sourceDb|targetDb)\s*\.\s*(query|exec|pragma)\s*\(/g,
];

function* sourceFiles(directory) {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory() && !skip.has(entry.name)) yield* sourceFiles(full);
        if (entry.isFile() && /\.(?:js|cjs|mjs|sql)$/.test(entry.name)) yield full;
    }
}

function inferredScope(source) {
    const fields = [];
    if (/\b(?:organizationId|orgId)\b/.test(source)) fields.push('organization');
    if (/\b(?:userId|ownerUserId|userId_id)\b/.test(source)) fields.push('account');
    if (/\b(?:emailLookupHash|fingerprint|inviteTokenHash)\b/.test(source)) fields.push('identity');
    if (/\b(?:sessionTokenHash|sessionId|challengeId|recoveryHash)\b/.test(source)) fields.push('session or recovery');
    return fields.join(' + ') || 'Undetermined by static inventory';
}

function classify(file, operation, startOfCall) {
    if (/^\$(?:query|execute)RawUnsafe$/.test(operation)) {
        if (file.startsWith('backend/admin/') && /(?:CREATE (?:UNIQUE )?(?:TABLE|INDEX)|PRAGMA table_info|ALTER TABLE)/.test(startOfCall)) {
            return ['Schema compatibility SQL', 'Review module constants and fixed field lists for SQLite schema statements.', 'Disposable SQLite framework exercises the DDL paths.'];
        }
        if (['backend/lib/emailLookupIntegrity.js', 'backend/lib/secretRotation.js'].includes(file)
            && /(?:SET LOCAL lock_timeout|LOCK TABLE)/.test(startOfCall)) return ['Maintenance lock SQL',
            'PostgreSQL maintenance transaction. Review the table inventory and timeout.', 'Disposable PostgreSQL integrity and rotation checks.'];
        if (file.startsWith('backend/scripts/migrate-org-')) return ['Operator migration SQL',
            'Review the fixed migration definitions and bound values.', 'Current live data was preserved. Consult the migration evidence.'];
        if (file === 'backend/routes/orgs.js' && startsWithReviewedOrganizationSchemaProbe(startOfCall)) return ['SQL text provenance reviewed',
            'SQLite schema introspection uses three fixed Organization model names. The PostgreSQL branch binds the table name.', 'Source review and isolated Organization regression.'];
    }
    if (file === 'backend/lib/accountIdentity.js') return ['Reviewed', 'Indexed candidate lookup and create-only transaction', 'SQLite and PostgreSQL account integrity'];
    if (file === 'backend/lib/accountIdentityRegistry.js') return ['Reviewed', 'Protected key check, unique claim, checked row count, transaction', 'PostgreSQL registry fixture'];
    if (file === 'backend/admin/adminAccessReviewService.js' && /INSERT INTO|UPDATE /.test(startOfCall)) {
        return ['Review write paths tested', 'Bound tenant and review ID, conditional revision on update', 'SQLite and PostgreSQL concurrent review checks'];
    }
    if (file === 'backend/admin/adminDualControlStore.js' && operation === 'updateMany' && /status: '(pending|approved)'/.test(startOfCall)) {
        return ['Review transitions tested', 'Bound tenant, approval ID, state and expiry. Consumption also binds the requester, approver and subject.',
            'SQLite and PostgreSQL dual-control transition fixture'];
    }
    if (file === 'database/postgresql/006_account_identity_registry.sql') return ['Rehearsed', 'Unique foreign-key-bound identity claim and deferred constraint', 'PostgreSQL registry fixture'];
    if (file === 'backend/scripts/transfer-sqlite-to-postgresql.js') return ['Existing migration control reviewed', 'Requires empty target, bound inserts and ordered transaction', 'Prior protected transfer verification'];
    const controls = /^(?:\$queryRaw|\$executeRaw|queryStore|executeStore)$/.test(operation) ? 'Bound API observed. Source fragments and ownership require review'
        : /Unsafe|prepare|SQL statement/.test(operation) ? 'Review query text, identifiers and parameter binding'
            : 'Review filters, authorization and transaction boundaries';
    return ['Inventoried', controls, 'Individual call evidence pending'];
}

function lineNumber(source, index) {
    return source.slice(0, index).split('\n').length;
}

function startsWithReviewedOrganizationSchemaProbe(source) {
    return /^\.\$queryRawUnsafe\(`PRAGMA table_info\("\$\{safeTableName\}"\)`\)/.test(source);
}

const rows = [];
const violations = [];
let organizationSchemaProbeCount = 0;
const rootSql = fs.readdirSync(path.join(root, 'database'), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.sql')).map(entry => path.join(root, 'database', entry.name));
for (const absolute of [path.join(root, 'backend/server.js'), ...rootSql, ...areas.flatMap(name => [...sourceFiles(path.join(root, name))])]) {
    const file = path.relative(root, absolute).split(path.sep).join('/');
    const source = fs.readFileSync(absolute, 'utf8');
    if (file.endsWith('.sql')) {
        for (const match of source.matchAll(/^[ \t]*(CREATE (?:UNIQUE )?(?:INDEX|TABLE|FUNCTION|CONSTRAINT TRIGGER)|ALTER TABLE|SELECT|INSERT INTO|UPDATE|DELETE FROM|REVOKE|GRANT)\b/gim)) {
            rows.push([file, lineNumber(source, match.index), 'SQL', match[1].toUpperCase(), 'Migration, fixture or typed query function',
                ...classify(file, 'SQL statement', match[0])]);
        }
        continue;
    }
    for (const [index, pattern] of starts.entries()) {
        for (const match of source.matchAll(pattern)) {
            const model = index === 0 ? match[1] : 'Raw, wrapper or transaction';
            const operation = index === 0 ? match[2] : match[1] || match[2];
            const line = lineNumber(source, match.index);
            const startOfCall = source.slice(match.index, match.index + 350);
            let scope = inferredScope(startOfCall);
            if (file === 'backend/lib/accountIdentityRegistry.js') scope = 'Global identity registry. Scoped to a user ID when claiming';
            if (file === 'backend/lib/accountIdentity.js') scope = 'One normalized email identity and its configured digests';
            rows.push([file, line, model, operation, scope, ...classify(file, operation, startOfCall)]);
            if (model === 'user' && /^(?:upsert|create|createMany)$/.test(operation)
                && (file !== 'backend/lib/accountIdentity.js' || operation !== 'create')) violations.push(`${file}:${line}`);
            if (/^backend\/(?:routes|middleware)\//.test(file) && /RawUnsafe$/.test(operation)) {
                const reviewedSchemaProbe = file === 'backend/routes/orgs.js' && startsWithReviewedOrganizationSchemaProbe(startOfCall);
                if (!reviewedSchemaProbe || ++organizationSchemaProbeCount > 1) {
                    violations.push(`Unreviewed raw SQL in an HTTP entry point at ${file}:${line}`);
                }
            }
        }
    }
}

const schema = fs.readFileSync(path.join(root, 'backend/prisma/schema.prisma'), 'utf8');
const registry = fs.readFileSync(path.join(root, 'database/postgresql/006_account_identity_registry.sql'), 'utf8');
if (!/emailLookupHash\s+String\s+@unique/.test(schema) || !/"fingerprint" TEXT NOT NULL UNIQUE/.test(registry)
    || !/DEFERRABLE INITIALLY DEFERRED/.test(registry)) violations.push('Required account identity constraints changed.');

rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
const { values } = parseArgs({ options: { csv: { type: 'string' } } });
if (values.csv) {
    const header = ['source', 'line', 'model_or_kind', 'operation', 'scope_or_static_indicator', 'review_status', 'control_or_review_needed', 'verification_evidence'];
    const csv = [header, ...rows].map(columns => columns.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(',')).join('\n') + '\n';
    fs.writeFileSync(path.resolve(root, values.csv), csv);
}
console.log(JSON.stringify({ inventoried: rows.length, files: new Set(rows.map(row => row[0])).size, violations }));
if (violations.length) process.exitCode = 1;
