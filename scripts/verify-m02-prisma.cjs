// This check creates its own databases. There is deliberately no URL argument.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { randomBytes, randomUUID, createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { createPrivateDirectory, writeExclusiveSecretFile } = require('../backend/lib/privateSecretFiles');
const { postgresStartupOptions } = require('../backend/tests/browser-qualification-contract.cjs');
const { createDisposableSqliteTarget, assertDisposableSqliteTarget } = require('../backend/lib/disposableTestDatabase');

const root = fs.realpathSync(path.resolve(__dirname, '..'));
const home = fs.realpathSync(process.argv[2]);
const engine = process.argv[3];
assert.equal(path.dirname(home), path.join(root, 'runtime'));
assert.match(path.basename(home), /^m02-aligned-[a-zA-Z0-9]+$/);
assert.ok(['sqlite', 'postgresql'].includes(engine));
const old = path.join(root, 'backend');
const tools = path.join(home, 'backend');
const runtime = path.join(home, 'runtime-backend');
assert.equal(fs.realpathSync(runtime), runtime);
assert.equal(fs.existsSync(path.join(runtime, 'node_modules/prisma')), false);
const pg = engine === 'postgresql';
const clean = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(?:PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|SYSTEMDRIVE|COMSPEC|PATHEXT)$/i.test(key)));
const env = { ...clean, CHECKPOINT_DISABLE: '1', NODE_ENV: 'test', NO_COLOR: '1',
    PRISMA_HIDE_UPDATE_MESSAGE: '1', DOTENV_CONFIG_PATH: path.join(home, 'absent') };
const digest = data => createHash('sha256').update(data).digest('hex');

function schemaSQL(base) {
    const source = pg ? 'prisma/postgresql/schema.prisma' : 'prisma/schema.prisma';
    // Generation-only configs omit the datasource. The older CLI needs one even for an offline diff.
    const cfg = pg ? path.join(home, 'pg-diff-' + randomUUID() + '.ts') : 'prisma.config.ts';
    if (pg) {
        const config = { schema: path.join(base, source), datasource: { url: 'postgresql://127.0.0.1:1/unused' } };
        fs.writeFileSync(cfg, 'export default ' + JSON.stringify(config), { flag: 'wx' });
    }
    assert.equal(digest(fs.readFileSync(path.join(base, source))), digest(fs.readFileSync(path.join(old, source))));
    const output = path.join(home, engine + '-' + (base === old ? 'old-' : 'new-') + randomUUID() + '.sql');
    const result = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'diff',
        '--from-empty', '--to-schema=' + source, '--script', '--output=' + output, '--config=' + cfg],
    { cwd: base, env: { ...env, DATABASE_URL: 'file::memory:' }, timeout: 60000, windowsHide: true, encoding: 'utf8' });
    assert.equal(result.status, 0, 'schema diff failed for ' + path.basename(path.dirname(base)));
    const sql = fs.readFileSync(output, 'utf8').trim().replace(/\r\n/g, '\n');
    assert.ok(sql.includes('CREATE TABLE') && sql.includes('"User"'));
    return sql;
}

async function roundTrip(url) {
    // Only a newly created local fixture URL reaches either application adapter.
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = url;
    const first = require(path.join(old, 'prisma/client.js'));
    const next = require(path.join(runtime, 'prisma/client.js'));
    try {
        const id = randomUUID();
        const data = { id, emailLookupHash: randomUUID(), emailEncrypted: 'opaque synthetic value',
            passwordHash: 'fixture', recoveryHash: 'fixture', fingerprintPhrase: 'NFD e\u0301 / \u6771\u4eac' };
        const row = await first.user.create({ data });
        const read = client => client.user.findUniqueOrThrow({ where: { id } });
        assert.deepEqual(await read(next), row);
        const stop = new Error('intentional fixture rollback');
        await assert.rejects(next.$transaction(async tx => {
            await tx.user.update({ where: { id }, data: { vaultCount: 3 } });
            await tx.userDevice.create({ data: { userId: id, deviceId: 'transient', deviceNumber: 1, label: 'test' } });
            throw stop;
        }), error => error === stop);
        assert.deepEqual(await read(first), row);
        assert.equal(await first.userDevice.count({ where: { userId: id } }), 0);
        const after = await next.user.update({ where: { id }, data: { vaultCount: 1 } });
        assert.equal(after.vaultCount, 1);
        assert.deepEqual(await read(first), after);
        console.log(engine, 'old write, new read, two-table rollback, new update, old read passed');
    } finally {
        await Promise.all([first.$disconnect(), next.$disconnect()]);
    }
}

async function onSqlite(sql) {
    const fixture = createDisposableSqliteTarget();
    try {
        const Db = require('../backend/node_modules/better-sqlite3');
        const db = new Db(fixture.filename);
        try { db.exec(sql); } finally { db.close(); }
        fixture.attest();
        assertDisposableSqliteTarget({ ...fixture.env, NODE_ENV: 'test' });
        await roundTrip(fixture.env.DATABASE_URL);
    } finally { fixture.cleanup(); }
}

async function onPostgres(sql) {
    const bin = process.env.ZEROKEY_TEST_PG_BIN;
    assert.ok(bin && path.isAbsolute(bin));
    const base = fs.realpathSync(os.tmpdir());
    const scratch = createPrivateDirectory(path.join(base, 'zk-m02-prisma-' + randomUUID()));
    const data = path.join(scratch, 'postgres');
    const password = randomBytes(32).toString('hex');
    const user = 'zk_fixture';
    const name = 'zerokey_test_' + randomBytes(8).toString('hex');
    function command(tool, args, options = {}) {
        const result = spawnSync(path.join(bin, tool + (process.platform === 'win32' ? '.exe' : '')), args,
            { env, encoding: 'utf8', timeout: 45000, windowsHide: true, ...options });
        assert.equal(result.status, 0, tool + ' failed');
    }
    try {
        const server = net.createServer();
        await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
        const { port } = server.address();
        await new Promise(resolve => server.close(resolve));
        writeExclusiveSecretFile(scratch, 'pw', password + '\n');
        command('initdb', ['-D', data, '-U', user, '--auth=scram-sha-256', '--no-locale', '--encoding=UTF8',
            '--pwfile', path.join(scratch, 'pw')]);
        fs.unlinkSync(path.join(scratch, 'pw'));
        command('pg_ctl', ['-D', data, '-l', path.join(scratch, 'log'), '-o', postgresStartupOptions(port),
            '-w', '-t', '25', 'start'], { stdio: 'ignore' });
        const args = ['-w', '-h', '127.0.0.1', '-p', String(port), '-U', user];
        const local = { ...env, PGPASSWORD: password, PGCONNECT_TIMEOUT: '5' };
        command('createdb', [...args, name], { env: local });
        command('psql', [...args, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', name], { env: local, input: sql });
        await roundTrip('postgresql://' + user + ':' + password + '@127.0.0.1:' + port + '/' + name);
    } finally {
        if (fs.existsSync(path.join(data, 'postmaster.pid'))) {
            command('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore' });
        }
        assert.equal(path.dirname(scratch), base);
        assert.equal(fs.realpathSync(scratch), scratch);
        fs.rmSync(scratch, { recursive: true, force: true });
    }
}

async function main() {
    const schema = schemaSQL(old);
    const next = schemaSQL(tools);
    console.log(engine, 'DDL SHA-256', digest(schema), digest(next));
    assert.equal(digest(schema), digest(next), 'Investigate generated schema differences before applying anything.');
    await (pg ? onPostgres : onSqlite)(schema);
}
main().catch(error => {
    console.error(engine, error.code || error.name, /verify-m02-prisma.cjs:(\d+)/.exec(error.stack)?.[1]);
    process.exitCode = 1;
});
