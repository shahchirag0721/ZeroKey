// Prepare a separate installation input. Never rewrite the source lock or relabel a dependency.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewedProjection } from './m02-api-projection.mjs';
import { verifyInstalledTree } from './m02-installed-tree.mjs';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const [directory, app, mode, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0);
const home = realpathSync(directory);
assert.equal(home, resolve(directory));
assert.equal(dirname(home), join(root, 'runtime'));
assert.match(basename(home), /^m02-aligned-[A-Za-z0-9]+$/);
assert.ok(['backend', 'frontend'].includes(app));
assert.ok(['prepare', 'verify'].includes(mode));
const source = join(home, app);
const dest = join(home, 'runtime-' + app);
function read(dir, name) {
    const file = join(dir, name);
    assert.equal(realpathSync(file), file);
    assert.ok(lstatSync(file).isFile(), 'Expected regular snapshot input.');
    return readFileSync(file);
}
const { graphs } = JSON.parse(read(join(root, 'docs/security/zerokey-v2-milestone-02'), 'ALIGNED_RESULTS.json'));
const expected = graphs['runtime-' + app];
const files = reviewedProjection({
    'package.json': read(source, 'package.json'),
    'package-lock.json': read(source, 'package-lock.json'),
}, graphs[app], expected);
if (mode === 'prepare') mkdirSync(dest);
assert.equal(realpathSync(dest), dest);
for (const [filename, bytes] of Object.entries(files)) {
    if (mode === 'prepare') writeFileSync(join(dest, filename), bytes, { flag: 'wx' });
    assert.ok(read(dest, filename).equals(bytes), 'Runtime differs from reviewed projection: ' + filename);
    console.log(filename, createHash('sha256').update(bytes).digest('hex'));
}
if (mode === 'verify') {
    const count = verifyInstalledTree(dest, { expectedLock: JSON.parse(files['package-lock.json']) });
    if (process.platform === 'win32') assert.equal(count, expected.installedWindows);
    console.log(app, 'verified runtime packages', count);
}
