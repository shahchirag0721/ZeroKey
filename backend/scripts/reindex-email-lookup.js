const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { resolveDatabase } = require('../prisma/databaseUrl');
const { production } = require('../lib/secretSecurity');
const { verifyProtectedBackup } = require('../lib/protectedDatabaseBackup');
const { reindexEmailLookups } = require('../lib/emailLookupIntegrity');

function configurationFailure(message) {
    throw Object.assign(new Error(message), { safeReindexFailure: true });
}

async function main() {
    const { values } = parseArgs({ options: {
        apply: { type: 'boolean' },
        'expected-host': { type: 'string' },
        'expected-port': { type: 'string' },
        'expected-database': { type: 'string' },
        'expected-sqlite': { type: 'string' },
        'confirm-offline-and-backup-restore': { type: 'boolean' },
        backup: { type: 'string' },
        'backup-sha256': { type: 'string' },
        'pg-restore': { type: 'string' },
    } });
    if (!process.env.DATABASE_URL) configurationFailure('Set DATABASE_URL explicitly.');
    const database = resolveDatabase(process.env.DATABASE_URL, production() ? 'production' : process.env.NODE_ENV);
    const postgresql = database.provider === 'postgresql';
    let backupTarget;
    if (postgresql) {
        const target = new URL(database.url);
        const databaseName = decodeURIComponent(target.pathname.slice(1));
        if (target.hostname !== values['expected-host'] || (target.port || '5432') !== values['expected-port']
            || databaseName !== values['expected-database']) {
            configurationFailure('The expected PostgreSQL host, port and database must match the configured connection.');
        }
        backupTarget = { databaseName };
    } else {
        const sqlitePath = database.url.slice('file:'.length);
        if (!fs.statSync(sqlitePath, { throwIfNoEntry: false })?.isFile()) configurationFailure('SQLite database does not exist.');
        if (values.apply && (!values['expected-sqlite']
            || fs.realpathSync(sqlitePath) !== fs.realpathSync(path.resolve(values['expected-sqlite'])))) {
            configurationFailure('The expected SQLite path must match the configured database.');
        }
        backupTarget = { sqlitePath };
    }

    if (values.apply) await verifyProtectedBackup(values, backupTarget);
    const prisma = require('../prisma/client');
    try {
        if (postgresql) {
            const [identity] = await prisma.$queryRaw`SELECT current_database() AS name`;
            if (identity?.name !== backupTarget.databaseName) configurationFailure('The server reported a different database.');
        }
        const result = await reindexEmailLookups(prisma, { apply: values.apply, postgresql });
        console.log(JSON.stringify(result, null, 2));
        if (!result.verified || (values.apply && !result.applied)) process.exitCode = 2;
    } finally {
        await prisma.$disconnect();
    }
}

main().catch(error => {
    console.error(error.safeBackupFailure || error.safeReindexFailure ? error.message : 'Email lookup verification stopped. No unresolved record was rewritten.');
    process.exitCode = 1;
});
