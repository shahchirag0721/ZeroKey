// Run after a script-free development install in a freshly prepared M02 candidate.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const [path, app] = process.argv.slice(2);
const parent = realpathSync(path);
assert.equal(dirname(parent), join(root, 'runtime'));
assert.match(basename(parent), /^m02-dev-candidate-[A-Za-z0-9]+$/);
assert.ok(['backend', 'frontend'].includes(app));
const directory = join(parent, app);
assert.equal(realpathSync(directory), directory);
const delta = JSON.parse(readFileSync(join(root, 'docs/security/zerokey-v2-milestone-02/dev-lock-delta.json')))[app];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
for (const file of ['package.json', 'package-lock.json']) {
    assert.equal(digest(readFileSync(join(directory, file))), delta[file].after);
}
const lock = JSON.parse(readFileSync(join(directory, 'package-lock.json'))).packages;
const installed = JSON.parse(readFileSync(join(directory, 'node_modules/.package-lock.json'))).packages;
for (const [key, value] of Object.entries(installed)) {
    assert.equal(lock[key].version, value.version, key);
    assert.equal(lock[key].integrity, value.integrity, key);
}
const local = createRequire(join(directory, 'package.json'));
function candidate(name, from = local) {
    assert.ok(from.resolve(name).startsWith(join(directory, 'node_modules') + sep));
    return from(name);
}
if (app === 'backend') {
    assert.deepEqual(candidate('brace-expansion').expand('item{1,2}'), ['item1', 'item2']);
    assert.ok(candidate('minimatch').minimatch('item1.js', 'item{1,2}.js'));
} else {
    const babel = candidate('@babel/core');
    assert.match(babel.transformSync('let value = 1', { configFile: false, babelrc: false }).code, /value = 1/);
    // This package exposes only an ESM import target.
    const humanfs = join(directory, 'node_modules/@humanfs/node');
    const { exports } = JSON.parse(readFileSync(join(humanfs, 'package.json')));
    const { NodeHfs } = await import(pathToFileURL(join(humanfs, exports.import.default)));
    assert.ok(await new NodeHfs().isFile(join(directory, 'package-lock.json')));
    assert.deepEqual(candidate('browserslist')('Chrome 100'), ['chrome 100']);
    const css = candidate('postcss');
    assert.equal(css.parse('a{display:block}').first.first.value, 'block');
    const estree = createRequire(local.resolve('@typescript-eslint/typescript-estree'));
    assert.ok(candidate('minimatch', estree).minimatch('test.ts', '*.ts'));
    assert.equal(candidate('zod').string().parse('example'), 'example');
    const bundle = await candidate('rollup').rollup({
        input: 'fixture', plugins: [{ name: 'synthetic', resolveId: () => 'fixture', load: () => 'export default 3' }],
    });
    try {
        const generated = await bundle.generate({ format: 'es' });
        assert.match(generated.output[0].code, /as default/);
    } finally {
        await bundle.close();
    }
}
console.log(app, Object.keys(installed).length, 'locked install and tool checks passed');
