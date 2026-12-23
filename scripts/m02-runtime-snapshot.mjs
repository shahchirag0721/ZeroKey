// Prepare a separate installation input. Never rewrite the source lock or relabel a dependency.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyInstalledTree } from './m02-installed-tree.mjs';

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
    const count = verifyInstalledTree(dest, { expectedLock: files['package-lock.json'] });
    console.log(app, 'verified runtime packages', count);
}
