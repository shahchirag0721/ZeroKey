const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const Database = require('better-sqlite3');
const { resolveDatabase } = require('../prisma/databaseUrl');

const prefix = 'zerokey-fixture-';
const marker = '_ZeroKeyDisposableFixture';
const temporaryRoot = () => fs.realpathSync(os.tmpdir());

function isFixtureDirectory(directory) {
    return path.dirname(directory) === temporaryRoot() && path.basename(directory).startsWith(prefix);
}

function createDisposableSqliteTarget() {
    const directory = fs.mkdtempSync(path.join(temporaryRoot(), prefix));
    const filename = path.join(directory, 'fixture.sqlite');
    const token = randomBytes(32).toString('hex');
    return {
        directory,
        filename,
        env: { DATABASE_URL: 'file:' + filename.split(path.sep).join('/'), ZEROKEY_TEST_TARGET_PROOF: token },
        attest() {
            const db = new Database(filename, { fileMustExist: true });
            try {
                db.exec(`CREATE TABLE "${marker}" (token TEXT PRIMARY KEY)`);
                db.prepare(`INSERT INTO "${marker}" (token) VALUES (?)`).run(token);
            } finally {
                db.close();
            }
        },
        cleanup() {
            if (isFixtureDirectory(directory) && fs.realpathSync(directory) === directory) {
                fs.rmSync(directory, { recursive: true, force: true });
            }
        },
    };
}

function assertDisposableSqliteTarget(env = process.env) {
    const proof = env.ZEROKEY_TEST_TARGET_PROOF;
    const failure = () => new Error('Run this command through the disposable SQLite fixture launcher.');
    if (env.NODE_ENV !== 'test' || !/^[a-f0-9]{64}$/.test(proof || '')) throw failure();
    const database = resolveDatabase(env.DATABASE_URL, 'test');
    if (database.provider !== 'sqlite') throw failure();
    const filename = path.resolve(database.url.slice(5));
    const directory = path.dirname(filename);
    if (!isFixtureDirectory(directory) || path.basename(filename) !== 'fixture.sqlite') throw failure();
    let db;
    try {
        if (fs.realpathSync(directory) !== directory || fs.realpathSync(filename) !== filename
            || !fs.lstatSync(filename).isFile() || fs.statSync(filename).nlink !== 1) throw failure();
        db = new Database(filename, { readonly: true, fileMustExist: true });
        const actual = db.prepare(`SELECT token FROM "${marker}"`).pluck().get();
        if (!/^[a-f0-9]{64}$/.test(actual || '') || !timingSafeEqual(Buffer.from(actual), Buffer.from(proof))) throw failure();
    } catch {
        throw failure();
    } finally {
        db?.close();
    }
}

module.exports = { assertDisposableSqliteTarget, createDisposableSqliteTarget };
