const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const scratch = mkdtempSync(path.join(tmpdir(), 'zerokey-regression-runner-'));
const preload = path.join(scratch, 'simulate-incompatible-addon.cjs');
const fixturePreload = path.join(scratch, 'observe-fixture-launch.cjs');
const reportFile = path.join(scratch, 'report.json');
const runner = path.resolve(__dirname, '../scripts/run-backend-regression.js');
const file = 'tests/secret-hash-check.js';

try {
    writeFileSync(preload, `
const Module = require('node:module');
const load = Module._load;
Module._load = function (request, ...args) {
    if (request === 'better-sqlite3') return class IncompatibleAddon {
        constructor() {
            throw Object.assign(new Error('Synthetic NODE_MODULE_VERSION mismatch'), { code: 'ERR_DLOPEN_FAILED' });
        }
    };
    if (request === 'node:child_process') return { spawn() { throw new Error('An incompatible suite must not run.'); } };
    return load.call(this, request, ...args);
};
`, { flag: 'wx' });
    const result = spawnSync(process.execPath, ['--require', preload, runner, '--case', file, '--report', reportFile], {
        encoding: 'utf8', timeout: 10_000, windowsHide: true,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 2, result.stderr);
    const { total, executed, passed, failed, blocked, cases } = JSON.parse(readFileSync(reportFile, 'utf8'));
    assert.deepEqual({ total, executed, passed, failed, blocked, cases }, {
        total: 1, executed: 0, passed: 0, failed: 0, blocked: 1,
        cases: [{ file, status: 'blocked', reason: 'sqlite-native-addon-abi' }],
    });
    console.log('PASS incompatible SQLite addon blocks fixture fan-out and records zero executed tests.');

    writeFileSync(fixturePreload, `
const Module = require('node:module');
const load = Module._load;
Module._load = function (request, ...args) {
    if (request === 'node:child_process') return {
        spawnSync(file, args, { cwd, env }) {
            console.log(JSON.stringify({ cwd, checkpoint: env.CHECKPOINT_DISABLE, runner: args[0] }));
            return { status: 0 };
        },
    };
    if (request === '../lib/secretSecurity') return { generateSecret: () => 'synthetic-proof' };
    if (request === '../lib/disposableTestDatabase') return {
        createDisposableSqliteTarget: () => ({ filename: 'fixture.sqlite', env: {}, attest() {}, cleanup() {} }),
        assertDisposableSqliteTarget() {},
    };
    return load.call(this, request, ...args);
};
`, { flag: 'wx' });
    const launcher = path.resolve(__dirname, '../scripts/run-disposable-sqlite.js');
    const launched = spawnSync(process.execPath, ['--require', fixturePreload, launcher, 'api-policy'], {
        cwd: scratch, encoding: 'utf8', timeout: 10_000, windowsHide: true,
    });
    assert.ifError(launched.error);
    assert.equal(launched.status, 0, launched.stderr);
    const children = launched.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
    assert.equal(children.length, 2);
    assert.match(children[0].runner, /[\\/]prisma[\\/]build[\\/]index\.js$/);
    assert.equal(children[1].runner, 'tests/api-policy-runtime-check.js');
    for (const child of children) {
        assert.equal(child.cwd, path.resolve(__dirname, '..'));
        assert.equal(child.checkpoint, '1');
    }
    console.log('PASS both disposable children use the backend directory and disable Prisma Checkpoint.');
} finally {
    rmSync(preload, { force: true });
    rmSync(fixturePreload, { force: true });
    rmSync(reportFile, { force: true });
    rmdirSync(scratch);
}
