// Rehearse the current HTTP handlers with a fresh install of the reviewed
// Prisma runtime projection. No builds, servers or package scripts run here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync,
    readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sqliteFixture from '../backend/tests/fixtures/m02-projected-sqlite.cjs';
import { checkoutFiles, checkoutRuntime } from './m02-api-projection.mjs';
import { alignedPgFiles, alignedPgRuntime, pgFiles, pgRuntime,
    postgresDriverFiles, postgresDriverGraphs, verifyPgDriver } from './m02-pg-compat.mjs';
import { generatedFiles, generatedGraphs, verifyGeneratedRuntime } from './m02-generated-runtime.mjs';
import { postgresFiles, postgresGraphs, verifyPostgresOnly } from './m02-postgres-only.mjs';
import { localCheckoutLocks } from './m02-retained-locks.mjs';
import { verifyGeneratedClient } from './m02-aligned-package.mjs';
import { verifyInstalledTree } from './m02-installed-tree.mjs';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const runtime = join(root, 'runtime');
assert.equal(realpathSync(runtime), runtime);
const args = process.argv.slice(2);
const checkout = args[0] === '--checkout';
const alignedComparison = args[0] === '--aligned';
if (checkout || alignedComparison) args.shift();
const generatedOnly = args[0] === '--generated-only';
if (generatedOnly) args.shift();
assert.ok(!generatedOnly || ((checkout || alignedComparison) && args[0] !== '--pg-compat'),
    'Select --checkout or --aligned with --generated-only and the baseline driver.');
const postgresDriver = args[0] === '--postgres-only-pg-compat';
const postgresOnly = postgresDriver || args[0] === '--postgres-only';
if (postgresOnly) {
    args.shift();
    assert.ok((checkout || alignedComparison) && generatedOnly && !args.some(arg => arg.startsWith('--')),
        'Select a generated PostgreSQL-only runtime without SQLite, binding or additional driver flags.');
}
const pgCompat = args[0] === '--pg-compat';
if (pgCompat) args.shift();
assert.ok(!alignedComparison || pgCompat || generatedOnly, 'Explicit --aligned requires --pg-compat or --generated-only.');
assert.ok(!pgCompat || ((checkout || alignedComparison) && args[0] !== '--sqlite'),
    'Use --checkout or --aligned with --pg-compat for PostgreSQL only.');
const sqlite = args[0] === '--sqlite';
if (sqlite) args.shift();
const [input, output, action, ...extra] = args;
const install = action === '--install-binding';
assert.ok(action === undefined || (sqlite && output && install), 'Invalid binding action.');
assert.ok(input && !extra.length, 'Provide an aligned source and optionally a prepared runtime to verify.');
function workspace(directory, pattern) {
    const dir = realpathSync(directory);
    assert.equal(dir, resolve(directory));
    assert.equal(dirname(dir), runtime);
    assert.match(basename(dir), pattern);
    return dir;
}
const aligned = workspace(input, /^m02-aligned-[A-Za-z0-9]+$/);
const builder = join(checkout ? root : aligned, 'backend');
const project = checkout ? builder : join(aligned, 'runtime-backend');
const { graphs } = JSON.parse(readFileSync(join(root, 'docs/security/zerokey-v2-milestone-02/ALIGNED_RESULTS.json')));
const hash = file => {
    assert.equal(realpathSync(file), file);
    assert.ok(lstatSync(file).isFile());
    return createHash('sha256').update(readFileSync(file)).digest('hex');
};
function checkLocks(dir, expected) {
    assert.equal(hash(join(dir, 'package.json')), expected.manifestSHA256);
    assert.equal(hash(join(dir, 'package-lock.json')), expected.lockSHA256);
}
const baseline = checkout ? checkoutRuntime : graphs['runtime-backend'];
const version = checkout ? '7.4.2' : '7.10.1';
const driverGraph = pgCompat ? (checkout ? pgRuntime : alignedPgRuntime) : baseline;
const postgresRuntime = (postgresDriver ? postgresDriverGraphs : postgresGraphs)[version];
const graph = postgresOnly ? postgresRuntime : (generatedOnly ? generatedGraphs[version] : driverGraph);
let projectedInputs;
if (checkout) {
    checkLocks(builder, {
        manifestSHA256: localCheckoutLocks.backend.packageManifestSha256,
        lockSHA256: localCheckoutLocks.backend.packageLockSha256,
    });
    projectedInputs = (pgCompat ? pgFiles : checkoutFiles)(JSON.parse(readFileSync(join(builder, 'package.json'))),
        JSON.parse(readFileSync(join(builder, 'package-lock.json'))));
} else {
    checkLocks(builder, graphs.backend);
    checkLocks(project, baseline);
    if (alignedComparison) {
        const inputs = {
            'package.json': readFileSync(join(project, 'package.json')),
            'package-lock.json': readFileSync(join(project, 'package-lock.json')),
        };
        projectedInputs = pgCompat ? alignedPgFiles(inputs, baseline) : inputs;
    }
}
if (generatedOnly) projectedInputs = generatedFiles(projectedInputs, baseline, version);
if (postgresOnly) projectedInputs = postgresFiles(projectedInputs, version);
if (postgresDriver) projectedInputs = postgresDriverFiles(projectedInputs, version);
verifyGeneratedClient(root, builder, project);
if (sqlite) verifyGeneratedClient(root, builder, project, 'sqlite');

const source = execFileSync('git', ['ls-files', '-z', '--', 'backend', 'database/postgresql'], {
    cwd: root, encoding: 'utf8', windowsHide: true,
}).split('\0').filter(name =>
    /^backend\/(?:admin|lib|middleware|org|routes|security)\/[\w./-]+\.(?:m?js|json)$/.test(name)
    || /^database\/postgresql\/00[1-57]_[\w-]+\.sql$/.test(name));
assert.equal(source.filter(file => file.endsWith('.sql')).length, 6);
source.push('crypto/policy/generated-v1.mjs', 'scripts/qualification-memory.cjs', 'backend/server.js',
    'backend/prisma/client.js', 'backend/prisma/databaseUrl.js', 'backend/prisma/storeSql.js',
    'backend/tests/secret-rotation-postgresql-check.js', 'backend/tests/browser-qualification-contract.cjs',
    'backend/tests/api-m02-scenario.js', ...['scopedStepUp.js', 'm02-route-cases.json', 'm02-target.js',
        'm02-retry-lifecycle.js', 'm02-secret-lifecycle.js', 'm02-member-lifecycle.js',
        'm02-invite-lifecycle.js', 'm02-closed-invites.js', 'm02-passkey-removal.js',
        'm02-preference-writes.js', 'm02-notice-preferences.js', 'm02-range-responses.js',
        'm02-deletion-request.js', 'm02-deletion-cancel.js', 'm02-deletion-rollback.js', 'm02-deletion-inflight.js',
        'm02-session-lifecycle.js', 'm02-session-overlap.js', 'm02-device-roster.js',
        'm02-feed-consistency.js', 'm02-invite-routing.js', 'm02-invite-scope.js', 'm02-profile-readback.js', 'm02-profile-conflict.js',
        'm02-wrap-conflict.js', 'm02-unlock-conflict.js', 'm02-recovery-cancel.js']
        .map(name => 'backend/tests/fixtures/' + name));

if (sqlite) source.push('backend/scripts/run-disposable-sqlite.js', 'backend/tests/fixtures/m02-projected-sqlite.cjs');
const stage = output ? workspace(output, /^m02-api-runtime-[A-Za-z0-9]+$/)
    : mkdtempSync(join(runtime, 'm02-api-runtime-'));
const api = join(stage, 'backend');
const inputs = createHash('sha256');
for (const file of source.sort()) {
    const from = join(root, file);
    const to = join(stage, file);
    const sha = hash(from);
    if (!output) {
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(from, to, constants.COPYFILE_EXCL);
    }
    assert.equal(hash(to), sha, 'Scenario input changed. Prepare another runtime.');
    inputs.update(file + '\0' + sha + '\n');
}
if (!output) {
    mkdirSync(join(stage, 'runtime'));
    const copied = ['prisma/generated-postgresql-client'];
    if (projectedInputs) {
        for (const [file, data] of Object.entries(projectedInputs)) {
            writeFileSync(join(api, file), data, { flag: 'wx' });
        }
    } else copied.push('package.json', 'package-lock.json');
    if (sqlite) copied.push('prisma/generated-client');
    for (const name of copied) {
        cpSync(join(project, name), join(api, name), { recursive: true, force: false, errorOnExist: true });
    }
}
// Node resolves packages relative to the importing file. Reject unexpected
// siblings or nested module directories before trusting a prepared source tree.
const files = new Set([...source, 'backend/package.json', 'backend/package-lock.json']);
if (sqlite) files.add('backend/prisma/m02-fixture.sql');
const allowedDirs = new Set();
for (const name of files) {
    const parts = name.split('/');
    for (let i = 1; i < parts.length; i++) allowedDirs.add(parts.slice(0, i).join('/'));
}
function inspect(dir, prefix = '') {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const name = prefix + entry.name;
        if (entry.isFile()) {
            assert.ok(files.has(name), 'Unexpected staged file: ' + name);
            continue;
        }
        assert.ok(entry.isDirectory(), 'Non-directory or link in staged source: ' + name);
        if (name === 'runtime' || name === 'backend/prisma/generated-postgresql-client'
            || (sqlite && name === 'backend/prisma/generated-client')
            || (output && name === 'backend/node_modules')) continue;
        assert.ok(allowedDirs.has(name), 'Unexpected staged directory: ' + name);
        inspect(join(dir, entry.name), name + '/');
    }
}
inspect(stage);
checkLocks(api, graph);
verifyGeneratedClient(root, builder, api);
const client = JSON.parse(readFileSync(join(api, 'prisma/generated-postgresql-client/package.json')));
assert.equal(client.version, version);
const evidence = { directory: basename(stage), sourceFiles: source.length, sourceSHA256: inputs.digest('hex'),
    prisma: client.version, runtimeLockSHA256: graph.lockSHA256 };
if (sqlite) {
    verifyGeneratedClient(root, builder, api, 'sqlite');
    assert.equal(JSON.parse(readFileSync(join(api, 'prisma/generated-client/package.json'))).version, client.version);
    evidence.sqliteDDL = sqliteFixture.stageSchema(root, aligned, api, !output);
}
if (output) {
    const clientPackage = generatedOnly ? '@prisma/client-runtime-utils' : '@prisma/client';
    const names = [clientPackage, '@prisma/adapter-pg'];
    if (!postgresOnly) names.push('@prisma/adapter-better-sqlite3');
    const dependencies = [...names, 'pg', 'express'];
    if (!postgresOnly) dependencies.push('better-sqlite3');
    evidence.packages = verifyInstalledTree(api, { resolve: dependencies });
    if (postgresOnly) {
        verifyPostgresOnly(api);
        evidence.postgresOnly = true;
    }
    if (process.platform === 'win32') assert.equal(evidence.packages, graph.installedWindows);
    for (const name of names) {
        assert.equal(JSON.parse(readFileSync(join(api, 'node_modules', name, 'package.json'))).version, client.version);
    }
    if (generatedOnly) evidence.generatedOnly = verifyGeneratedRuntime(api, version, sqlite);
    evidence.pg = verifyPgDriver(api, pgCompat || postgresDriver ? '8.23.1' : '8.16.3', client.version);
    if (sqlite) {
        const local = createRequire(join(api, 'package.json'));
        const adapter = createRequire(local.resolve('@prisma/adapter-better-sqlite3'));
        assert.equal(adapter.resolve('better-sqlite3'), local.resolve('better-sqlite3'), 'Unexpected SQLite driver.');
        if (install) sqliteFixture.installBinding(project, api);
        evidence.sqliteBinding = sqliteFixture.verifyBinding(api);
    }
}
console.log(JSON.stringify(evidence));
