const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const Database = require('better-sqlite3');

const migration = path.resolve(__dirname, '../../database/sqlite/001_hot_reads.sql');

function applySqliteReadIndexes(filename) {
    const database = new Database(path.resolve(filename), { fileMustExist: true, timeout: 2000 });
    try {
        database.exec(fs.readFileSync(migration, 'utf8'));
        const names = database.prepare("SELECT name FROM sqlite_schema WHERE type = 'index' AND name IN (?, ?, ?) ORDER BY name")
            .pluck().all('Notification_user_recent_idx', 'Notification_user_type_recent_idx', 'VaultPassword_user_folder_present_idx');
        if (names.length !== 3) throw new Error('Expected three hot-read indexes.');
        return names;
    } finally {
        database.close();
    }
}

if (require.main === module) {
    try {
        const { values } = parseArgs({ options: { database: { type: 'string' } } });
        if (!values.database) throw new Error('Give --database with the intended SQLite file.');
        console.log(JSON.stringify({ indexes: applySqliteReadIndexes(values.database) }));
    } catch (error) {
        console.error('SQLite index migration failed: ' + (error.code || error.message));
        process.exitCode = 1;
    }
}

module.exports = { applySqliteReadIndexes };
