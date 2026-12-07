const { parseArgs } = require('node:util');
const { readFileSync } = require('node:fs');
const { initializeAccountIdentityRegistry } = require('../lib/accountIdentityRegistry');
const { verifyProtectedBackup } = require('../lib/protectedDatabaseBackup');
const { resolveDatabase } = require('../prisma/databaseUrl');

async function main() {
    const { values } = parseArgs({ options: {
        apply: { type: 'boolean' }, 'expected-host': { type: 'string' }, 'expected-port': { type: 'string' },
        'expected-database': { type: 'string' }, 'expected-role': { type: 'string' },
        backup: { type: 'string' }, 'backup-sha256': { type: 'string' }, 'pg-restore': { type: 'string' },
        'restore-evidence': { type: 'string' },
        'confirm-offline-and-backup-restore': { type: 'boolean' },
    } });
    const database = resolveDatabase(process.env.DATABASE_URL, values.apply ? 'production' : process.env.NODE_ENV);
    if (database.provider !== 'postgresql') throw new Error('Expected PostgreSQL.');
    const target = new URL(database.url);
    if (!values['expected-role'] || !values['expected-database'] || target.hostname !== values['expected-host']
        || (target.port || '5432') !== values['expected-port'] || decodeURIComponent(target.pathname.slice(1)) !== values['expected-database']
        || decodeURIComponent(target.username) !== values['expected-role']) throw new Error('Identity registry target differs.');

    let backupUsers;
    if (values.apply) {
        const receipt = JSON.parse(readFileSync(values['restore-evidence'], 'utf8'));
        backupUsers = receipt.tableDigests?.User;
        if (receipt.restoreVerified !== true || receipt.checksum !== values['backup-sha256']
            || receipt.sourceIdentity?.db !== values['expected-database'] || receipt.sourceIdentity?.ssl !== true
            || String(receipt.sourceIdentity?.port) !== values['expected-port'] || !/^[0-9a-f]{64}$/.test(backupUsers?.hash || '')
            || !Number.isSafeInteger(backupUsers?.rows) || backupUsers.rows < 0) {
            throw new Error('An independent restore receipt matching the proposed backup is required.');
        }
        await verifyProtectedBackup(values, { databaseName: values['expected-database'] });
    }
    const prisma = require('../prisma/client');
    try {
        const [identity] = await prisma.$queryRaw`SELECT current_database() AS name, current_user AS role, ssl
            FROM pg_stat_ssl WHERE pid = pg_backend_pid()`;
        if (identity?.name !== values['expected-database'] || identity.role !== values['expected-role']
            || (values.apply && !identity.ssl)) throw new Error('Identity registry target differs.');
        const result = await initializeAccountIdentityRegistry(prisma, { apply: values.apply, backupUsers });
        console.log(JSON.stringify(result));
        if (!result.eligible) process.exitCode = 2;
    } finally {
        await prisma.$disconnect();
    }
}

main().catch(error => {
    console.error(error.safeBackupFailure ? error.message : 'Account identity registry stopped. Check the approved target, SQL migration and registry configuration.');
    process.exitCode = 1;
});
