// Prepare a separate installation input. Never rewrite the source lock or relabel a dependency.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const [directory, app, mode] = process.argv.slice(2);
const home = realpathSync(directory);
assert.equal(dirname(home), join(root, 'runtime'));
assert.match(basename(home), /^m02-aligned-[A-Za-z0-9]+$/);
assert.ok(['backend', 'frontend'].includes(app));
assert.ok(['prepare', 'verify'].includes(mode));
const source = join(home, app);
const dest = join(home, 'runtime-' + app);
const read = (dir, name) => JSON.parse(readFileSync(join(dir, name)));
const manifest = read(source, 'package.json');
const lock = read(source, 'package-lock.json');
const entries = lock.packages;
assert.equal(lock.lockfileVersion, 3);
assert.deepEqual(manifest.dependencies, entries[''].dependencies);
assert.deepEqual(manifest.devDependencies, entries[''].devDependencies);
const selected = Object.entries(entries).filter(([, p]) => !p.dev && !p.devOptional);
const runtime = Object.fromEntries(selected);
delete runtime[''].devDependencies;
const { name, version, dependencies, overrides } = manifest;
const files = {
    'package.json': { name, version, private: true, dependencies, overrides },
    'package-lock.json': { ...lock, packages: runtime },
};
if (mode === 'prepare') mkdirSync(dest);
assert.equal(realpathSync(dest), dest);
for (const [filename, data] of Object.entries(files)) {
    const bytes = JSON.stringify(data, null, 2) + '\n';
    if (mode === 'prepare') writeFileSync(join(dest, filename), bytes, { flag: 'wx' });
    assert.equal(readFileSync(join(dest, filename), 'utf8'), bytes);
    console.log(filename, createHash('sha256').update(bytes).digest('hex'));
}
if (mode === 'verify') {
    const installed = read(dest, 'node_modules/.package-lock.json').packages;
    for (const [key, value] of Object.entries(installed)) {
        assert.ok(Object.hasOwn(runtime, key), 'Unexpected package: ' + key);
        assert.equal(value.version, runtime[key].version, key);
        assert.equal(value.integrity, runtime[key].integrity, key);
        assert.equal(read(dest, key + '/package.json').version, value.version, key);
    }
    for (const [key, value] of selected) {
        if (key && !value.optional) assert.ok(Object.hasOwn(installed, key), 'Missing required package: ' + key);
    }
    for (const [key, value] of Object.entries(entries)) {
        if (value.dev || value.devOptional) assert.ok(!existsSync(join(dest, key)), 'Unexpected tooling: ' + key);
    }
    for (const dependency of ['prisma', 'mysql2', 'effect', 'vite', 'nodemon', 'typescript-eslint', '@prisma/studio-core']) {
        assert.ok(!Object.keys(installed).some(key => key.split('node_modules/').at(-1) === dependency), dependency);
    }
    console.log(app, 'verified runtime packages', Object.keys(installed).length);
}
