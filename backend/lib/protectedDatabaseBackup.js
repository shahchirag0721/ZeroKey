const { createHash } = require('node:crypto');
const { createReadStream, lstatSync, statSync } = require('node:fs');
const { spawnSync } = require('node:child_process');

function backupFailure(message) {
    throw Object.assign(new Error(message), { safeBackupFailure: true });
}

async function checksum(filename) {
    const hash = createHash('sha256');
    for await (const block of createReadStream(filename)) hash.update(block);
    return hash.digest('hex');
}

async function verifyProtectedBackup(options, { databaseName, sqlitePath } = {}) {
    const { backup, 'backup-sha256': expected, 'confirm-offline-and-backup-restore': approved } = options;
    if (!backup || !approved || !/^[0-9a-f]{64}$/i.test(expected || '')) {
        backupFailure('Apply requires an approved offline window, an independently restored backup and its SHA-256.');
    }
    let evidence;
    try {
        evidence = lstatSync(backup);
    } catch {
        backupFailure('The backup could not be opened.');
    }
    if (!evidence.isFile() || evidence.size === 0) backupFailure('The backup must be a nonempty regular file.');
    const actual = await checksum(backup);
    if (actual !== expected.toLowerCase()) backupFailure('Backup checksum mismatch.');

    if (sqlitePath) {
        const source = statSync(sqlitePath);
        const wal = statSync(sqlitePath + '-wal', { throwIfNoEntry: false });
        if ((source.dev === evidence.dev && source.ino === evidence.ino) || wal?.size
            || await checksum(sqlitePath) !== actual) {
            backupFailure('SQLite apply requires a separate byte-identical backup with writes stopped and the WAL checkpointed.');
        }
        const Database = require('better-sqlite3');
        const db = new Database(backup, { readonly: true, fileMustExist: true });
        try {
            if (db.pragma('integrity_check', { simple: true }) !== 'ok') backupFailure('SQLite backup integrity check did not pass.');
        } finally {
            db.close();
        }
        return;
    }

    const check = spawnSync(options['pg-restore'] || 'pg_restore', ['--list', backup], {
        encoding: 'utf8', windowsHide: true, timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
    });
    if (check.status !== 0) backupFailure('Could not verify the PostgreSQL backup archive.');
    const sourceDatabase = /^;\s+dbname:\s+([^\r\n]+)$/m.exec(check.stdout)?.[1].trim();
    if (sourceDatabase !== databaseName) backupFailure('The backup archive was created for a different database.');
}

module.exports = { verifyProtectedBackup };
