const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const Database = require('better-sqlite3');

const adminTables = [
    'AdminAccessReview',
    'AdminDelegatedPersonaAssignment',
    'AdminDelegatedPersonaTemplate',
    'AdminDualControlApproval',
    'AdminSecretReference',
];

function reconcileAdminOrphans(db) {
    const reconcile = db.transaction(() => {
        const touchedBefore = db.prepare('SELECT total_changes()').pluck().get();
        const separated = {};
        for (const table of adminTables) {
            const exists = db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?").get(table);
            if (!exists) continue;
            const from = 'FROM "' + table + '" WHERE "' + table + '"."organizationId" IS NOT NULL '
                + 'AND NOT EXISTS (SELECT 1 FROM "Organization" WHERE "Organization"."id" = "' + table + '"."organizationId")';
            const expected = db.prepare('SELECT count(*) ' + from).pluck().get();
            const removed = db.prepare('DELETE ' + from).run().changes;
            if (removed !== expected) throw new Error('Unexpected reconciliation count for ' + table + '.');
            separated[table] = removed;
        }
        const totalSeparated = Object.values(separated).reduce((sum, count) => sum + count, 0);
        const touchedAfter = db.prepare('SELECT total_changes()').pluck().get();
        if (touchedAfter - touchedBefore !== totalSeparated) throw new Error('The reconciliation had unexpected side effects.');
        const remaining = db.prepare('SELECT count(*) FROM pragma_foreign_key_check').pluck().get();
        if (remaining) throw new Error('The copy contains ' + remaining + ' unrelated foreign-key violations.');
        return { separated, totalSeparated, remainingForeignKeyViolations: remaining };
    });
    return reconcile.immediate();
}

async function main() {
    const { values } = parseArgs({
        options: {
            source: { type: 'string' },
            output: { type: 'string' },
        },
    });
    if (!values.source || !values.output) throw new Error('Give --source for the backup and --output for a new rehearsal copy.');
    const source = new Database(path.resolve(values.source), { readonly: true, fileMustExist: true, timeout: 10000 });
    const outputPath = path.resolve(values.output);
    try {
        fs.closeSync(fs.openSync(outputPath, 'wx'));
        await source.backup(outputPath);
    } finally {
        source.close();
    }

    const output = new Database(outputPath, { fileMustExist: true });
    try {
        output.pragma('foreign_keys = ON');
        if (output.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('The backup copy is not structurally sound.');
        console.log(JSON.stringify(reconcileAdminOrphans(output), null, 2));
    } finally {
        output.close();
    }
}

main().catch((error) => {
    console.error('Rehearsal copy failed. ' + (error.code ? 'Error (' + error.code + ').' : error.message));
    process.exitCode = 1;
});
