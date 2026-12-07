const { logFailure } = require('../lib/secretSecurity');
const path = require('node:path');
const Database = require('better-sqlite3');
const { normalizeSqliteDatabaseUrl } = require('../prisma/databaseUrl');

function main() {
    const args = process.argv.slice(2);
    const apply = args.length === 1 && args[0] === '--apply';
    if (args.length && !apply) throw new Error('Usage: migrate-totp-replay-column.js [--apply]');

    require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });
    const filename = normalizeSqliteDatabaseUrl(process.env.DATABASE_URL).slice('file:'.length);
    if (filename === ':memory:') throw new Error('Select an existing SQLite database file.');

    const db = new Database(filename, { fileMustExist: true, readonly: !apply, timeout: 20_000 });
    const update = () => {
        const columns = db.pragma('main.table_info(UserTwoFactor)');
        if (!columns.length) throw new Error('UserTwoFactor is missing. This migration requires an existing ZeroKey database.');

        const existing = columns.find(({ name }) => name.toLowerCase() === 'lastusedstep');
        if (existing) {
            if (existing.type.toUpperCase() !== 'INTEGER' || existing.notnull) {
                throw new Error('UserTwoFactor.lastUsedStep exists with an incompatible type or nullability.');
            }
            return 'UserTwoFactor.lastUsedStep is already present.';
        }
        if (!apply) return 'UserTwoFactor.lastUsedStep is missing. Run with --apply to add it.';

        // Older 2FA records begin without a recorded step. Older app versions can
        // also use the expanded table, so a code rollback can leave the column in place.
        db.exec('ALTER TABLE "UserTwoFactor" ADD COLUMN "lastUsedStep" INTEGER');
        return 'Added UserTwoFactor.lastUsedStep. Existing 2FA records were preserved.';
    };

    try {
        // Take the write lock before inspecting the schema so concurrent runs serialize.
        console.log(apply ? db.transaction(update).immediate() : update());
    } finally {
        db.close();
    }
}

try {
    main();
} catch (error) {
    logFailure('2FA schema migration failed:');
    process.exitCode = 1;
}
