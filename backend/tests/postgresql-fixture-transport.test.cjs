const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { postgresStartupOptions } = require('./browser-qualification-contract.cjs');
const { writeExclusiveSecretFile } = require('../lib/privateSecretFiles');

const bin = process.env.ZEROKEY_TEST_PG_BIN;
test('real disposable PostgreSQL uses loopback SCRAM without filesystem sockets', { skip: !bin }, async () => {
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'zk-pg-transport-'));
    const data = path.join(scratch, 'postgres');
    const password = randomBytes(24).toString('hex');
    const network = net.createServer();
    await new Promise((resolve, reject) => network.once('error', reject).listen(0, '127.0.0.1', resolve));
    const { port } = network.address();
    await new Promise(resolve => network.close(resolve));
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
    function pg(tool, args, extra = {}, silent = false) {
        const result = spawnSync(path.join(bin, tool + (process.platform === 'win32' ? '.exe' : '')), args,
            { encoding: 'utf8', env: { ...env, ...extra }, timeout: 30_000, windowsHide: true, ...(silent && { stdio: 'ignore' }) });
        assert.ifError(result.error);
        return result;
    }
    try {
        writeExclusiveSecretFile(scratch, 'password', password + '\n');
        assert.equal(pg('initdb', ['-D', data, '-U', 'zk_fixture', '--auth=scram-sha-256', '--no-locale',
            '--pwfile', path.join(scratch, 'password')]).status, 0, 'isolated initdb failed');
        fs.unlinkSync(path.join(scratch, 'password'));
        assert.equal(pg('pg_ctl', ['-D', data, '-l', path.join(scratch, 'postgres.log'),
            '-o', postgresStartupOptions(port), '-t', '20', '-w', 'start'], {}, true).status, 0, 'TCP-only PostgreSQL startup failed');
        const query = ['-X', '-w', '-At', '-h', '127.0.0.1', '-p', String(port), '-U', 'zk_fixture', '-d', 'postgres', '-c',
            "SELECT host(inet_server_addr()), inet_server_port(), current_setting('unix_socket_directories') = '', current_user"];
        const success = pg('psql', query, { PGPASSWORD: password });
        assert.equal(success.status, 0, 'connection with synthetic credentials failed');
        assert.equal(success.stdout.trim(), `127.0.0.1|${port}|t|zk_fixture`);
        const failure = pg('psql', query, { PGPASSWORD: 'deliberately-incorrect' });
        assert.notEqual(failure.status, 0);
        assert.match(failure.stderr, /password authentication failed/i);
    } finally {
        if (fs.existsSync(path.join(data, 'postmaster.pid'))) {
            assert.equal(pg('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'], {}, true).status, 0, 'disposable cluster cleanup failed');
        }
        fs.rmSync(scratch, { recursive: true, force: true });
    }
});
