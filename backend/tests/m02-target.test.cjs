const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { test } = require('node:test');
const Database = require('better-sqlite3');
const { createDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const { assertScenarioTarget, withPostgresTarget } = require('./fixtures/m02-target');

const root = path.resolve(__dirname, '../..');
const launcher = path.join(__dirname, 'secret-rotation-postgresql-check.js');
const env = {
    NODE_ENV: 'test', ADMIN_STEP_UP_MODE: 'enforce',
    DATABASE_URL: 'postgresql://zk_fixture:' + 'A'.repeat(48) + '@127.0.0.1:1/rotate_fixture',
};

test('an unbound PostgreSQL URL cannot enable a scenario', async t => {
    const before = process.env;
    t.after(() => { process.env = before; });
    process.env = { ...env, ZEROKEY_TEST_TARGET_PROOF: '0'.repeat(64) };
    const client = {};
    await assert.rejects(assertScenarioTarget(client), /disposable SQLite/);
    let called = false;
    await assert.rejects(withPostgresTarget(client, root, 1, async () => { called = true; }), { code: 'ERR_ASSERTION' });
    assert.equal(called, false);
});

test('SQLite proof and grants remain bound to the actual connected database', async t => {
    const before = process.env;
    const target = createDisposableSqliteTarget();
    const other = createDisposableSqliteTarget();
    let prisma;
    t.after(async () => {
        try {
            await prisma?.$disconnect();
        } finally {
            process.env = before;
            target.cleanup();
            other.cleanup();
        }
    });
    for (const db of [target, other]) {
        new Database(db.filename).close();
        db.attest();
    }
    process.env = { ...before, ...target.env, NODE_ENV: 'test' };
    prisma = require('../prisma/client');
    const { grantFixtureActions } = require('./fixtures/scopedStepUp');
    assert.equal(await assertScenarioTarget(prisma), 'sqlite');
    await assert.rejects(assertScenarioTarget({}), /fixture Prisma client/);
    process.env.ZEROKEY_TEST_TARGET_PROOF = '0'.repeat(64);
    await assert.rejects(assertScenarioTarget(prisma), /disposable SQLite/);
    Object.assign(process.env, other.env);
    await assert.rejects(assertScenarioTarget(prisma), /connected SQLite file/);
    await assert.rejects(grantFixtureActions(prisma, {}, 'org_member_offboard'), /connected SQLite file/);
    Object.assign(process.env, env);
    await assert.rejects(grantFixtureActions(prisma, {}, 'org_member_offboard'), /disposable SQLite/);
});

for (const invalid of [['other'], ['members', '--stores-only'], ['retries', '--m02-api-only', 'secrets']]) {
    test('refuse invalid fixture mode before scratch creation ' + invalid.join(' '), () => {
        const scratch = path.join(root, 'runtime', 'm02-pg-api-' + randomUUID());
        const result = spawnSync(process.execPath, [launcher, '--pg-bin', path.join(scratch, 'absent'),
            '--schema-dir', path.join(root, 'database/postgresql'), '--scratch', scratch,
            '--m02-api-only', ...invalid], { encoding: 'utf8', timeout: 15000, windowsHide: true });
        assert.equal(result.status, 1);
        assert.match(result.stderr, /stopped at setup \[ERR_ASSERTION\]/);
        assert.equal(existsSync(scratch), false);
    });
}
