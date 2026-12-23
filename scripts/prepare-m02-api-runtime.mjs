// Rehearse the current HTTP handlers with a fresh install of the reviewed
// Prisma runtime projection. No builds, servers or package scripts run here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync,
    readFileSync, readdirSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyGeneratedClient } from './m02-aligned-package.mjs';
import { verifyInstalledTree } from './m02-installed-tree.mjs';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const runtime = join(root, 'runtime');
assert.equal(realpathSync(runtime), runtime);
const [input, output, ...extra] = process.argv.slice(2);
assert.ok(input && !extra.length, 'Provide an aligned source and optionally a prepared runtime to verify.');
function workspace(directory, pattern) {
    const dir = realpathSync(directory);
    assert.equal(dir, resolve(directory));
    assert.equal(dirname(dir), runtime);
    assert.match(basename(dir), pattern);
    return dir;
}
const aligned = workspace(input, /^m02-aligned-[A-Za-z0-9]+$/);
const project = join(aligned, 'runtime-backend');
const builder = join(aligned, 'backend');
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
const graph = graphs['runtime-backend'];
checkLocks(builder, graphs.backend);
checkLocks(project, graph);
verifyGeneratedClient(root, builder, project);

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
        'm02-invite-lifecycle.js', 'm02-closed-invites.js', 'm02-passkey-removal.js']
        .map(name => 'backend/tests/fixtures/' + name));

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
    for (const name of ['package.json', 'package-lock.json', 'prisma/generated-postgresql-client']) {
        cpSync(join(project, name), join(api, name), { recursive: true, force: false, errorOnExist: true });
    }
}
// Node resolves packages relative to the importing file. Reject unexpected
// siblings or nested module directories before trusting a prepared source tree.
const files = new Set([...source, 'backend/package.json', 'backend/package-lock.json']);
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
            || (output && name === 'backend/node_modules')) continue;
        assert.ok(allowedDirs.has(name), 'Unexpected staged directory: ' + name);
        inspect(join(dir, entry.name), name + '/');
    }
}
inspect(stage);
checkLocks(api, graph);
verifyGeneratedClient(root, builder, api);
const client = JSON.parse(readFileSync(join(api, 'prisma/generated-postgresql-client/package.json')));
assert.equal(client.version, '7.10.1');
const evidence = { directory: basename(stage), sourceFiles: source.length, sourceSHA256: inputs.digest('hex'),
    prisma: client.version, runtimeLockSHA256: graph.lockSHA256 };
if (output) {
    const names = ['@prisma/client', '@prisma/adapter-pg', '@prisma/adapter-better-sqlite3'];
    evidence.packages = verifyInstalledTree(api, { resolve: [...names, 'pg', 'express', 'better-sqlite3'] });
    if (process.platform === 'win32') assert.equal(evidence.packages, graph.installedWindows);
    for (const name of names) {
        assert.equal(JSON.parse(readFileSync(join(api, 'node_modules', name, 'package.json'))).version, client.version);
    }
}
console.log(JSON.stringify(evidence));
