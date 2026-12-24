import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkoutFiles, checkoutRuntime } from './m02-api-projection.mjs';
import { generatedFiles } from './m02-generated-runtime.mjs';
import { postgresDriverFiles } from './m02-pg-compat.mjs';
import { postgresFiles, verifyPostgresOnly } from './m02-postgres-only.mjs';

test('the reduced graph accepts neither the checkout client nor an unreviewed input', () => {
    const files = checkoutFiles(...['package.json', 'package-lock.json'].map(name =>
        JSON.parse(readFileSync(new URL('../backend/' + name, import.meta.url)))));
    assert.throws(() => postgresFiles(generatedFiles(files, checkoutRuntime, '7.4.2')), /Unexpected generated input/);
    assert.throws(() => postgresFiles({ 'package.json': Buffer.from('{}') }), /Unexpected generated input/);
});

for (const mode of ['clean', 'parent', 'nested', 'client']) {
    test('PostgreSQL-only module boundary ' + mode, t => {
        const root = realpathSync(mkdtempSync(join(tmpdir(), 'm02-pg-modules-')));
        t.after(() => rmSync(root, { recursive: true, force: true }));
        const api = join(root, 'backend');
        mkdirSync(api);
        const folders = {
            parent: join(root, 'node_modules/better-sqlite3'),
            nested: join(api, 'prisma/node_modules/@prisma/adapter-better-sqlite3'),
            client: join(api, 'prisma/generated-client'),
        };
        if (mode === 'clean') return verifyPostgresOnly(api);
        mkdirSync(folders[mode], { recursive: true });
        writeFileSync(join(folders[mode], 'index.js'), '', { flag: 'wx' });
        assert.throws(() => verifyPostgresOnly(api), mode === 'client' ? /SQLite client/ : /SQLite dependency visible/);
    });
}

test('the compact driver comparison requires the exact PostgreSQL-only lock pair', () => {
    const files = checkoutFiles(...['package.json', 'package-lock.json'].map(name =>
        JSON.parse(readFileSync(new URL('../backend/' + name, import.meta.url)))));
    assert.throws(() => postgresDriverFiles(files), /Unexpected aligned input/);
    assert.throws(() => postgresDriverFiles(generatedFiles(files, checkoutRuntime, '7.4.2')), /Unexpected aligned input/);
});

test('unsupported combinations fail before workspace preparation', () => {
    for (const flags of ['--checkout --generated-only', '--aligned', '--aligned --generated-only --postgres-only --sqlite',
        '--aligned --generated-only --postgres-only --pg-compat', '--aligned --generated-only --postgres-only --install-binding',
        '--checkout --generated-only --postgres-only-pg-compat', '--aligned --postgres-only-pg-compat',
        '--aligned --generated-only --postgres-only-pg-compat --sqlite',
        '--aligned --generated-only --postgres-only-pg-compat --pg-compat',
        '--aligned --generated-only --postgres-only-pg-compat --install-binding']) {
        const args = flags.split(' ');
        if (!args.some(arg => arg.startsWith('--postgres-only'))) args.push('--postgres-only');
        const result = spawnSync(process.execPath, ['scripts/prepare-m02-api-runtime.mjs', ...args], {
            cwd: new URL('..', import.meta.url), encoding: 'utf8', timeout: 15000, windowsHide: true,
        });
        assert.ifError(result.error);
        assert.equal(result.status, 1);
        assert.match(result.stderr, /Use --aligned --generated-only --postgres-only without SQLite/);
    }
});

test('a synthetic PostgreSQL URL alone cannot authorize scenario access', async () => {
    const { assertScenarioTarget } = await import('../backend/tests/fixtures/m02-target.js');
    const env = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://127.0.0.1:1/example',
        ZEROKEY_TEST_TARGET_PROOF: '0'.repeat(64) };
    const old = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
    try {
        Object.assign(process.env, env);
        await assert.rejects(assertScenarioTarget({}), /disposable SQLite fixture launcher/);
    } finally {
        for (const [key, value] of Object.entries(old)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
});
