import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { verifyInstalledTree } from './m02-installed-tree.mjs';

function fixture(t) {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'zk-tree-')));
    t.after(() => rmSync(home, { recursive: true, force: true }));
    const root = join(home, 'app');
    const dep = 'node_modules/example';
    const nested = dep + '/node_modules/@demo/child';
    const spec = { version: '1.0.0', integrity: 'synthetic', resolved: 'https://registry.npmjs.org/example' };
    const write = (key, data) => {
        mkdirSync(dirname(join(root, key)), { recursive: true });
        writeFileSync(join(root, key), JSON.stringify(data));
    };
    const manifest = { dependencies: { example: '1.0.0' } };
    const lock = { lockfileVersion: 3, packages: { '': manifest, [dep]: spec, [nested]: spec,
        'node_modules/optional': { ...spec, optional: true } } };
    const hidden = { lockfileVersion: 3, packages: { [dep]: spec, [nested]: spec } };
    write('package.json', manifest);
    write('package-lock.json', lock);
    write('node_modules/.package-lock.json', hidden);
    write(dep + '/package.json', { name: 'example', version: spec.version });
    write(dep + '/index.js', 1);
    write(nested + '/package.json', { name: '@demo/child', version: spec.version });
    return { root, write, lock, hidden, dep, nested };
}

test('supports scoped nesting, absent optional packages and local entry points', t => {
    const { root, lock, write } = fixture(t);
    assert.equal(verifyInstalledTree(root, { staged: true, expectedLock: lock, resolve: ['example'] }), 2);
    write('../node_modules/parent-only/index.js', 1);
    assert.throws(() => verifyInstalledTree(root, { resolve: ['parent-only'] }), /outside the candidate/);
    assert.throws(() => verifyInstalledTree(root, { expectedLock: {} }), /Different projected lock/);
});

test('physical entries cannot hide behind a valid npm hidden lock', t => {
    const { root, write, nested } = fixture(t);
    write(nested + '/node_modules/unlisted/package.json', { name: 'unlisted', version: '1.0.0' });
    assert.throws(() => verifyInstalledTree(root), /Unexpected physical package/);
});

test('checks physical identity and installed integrity against the projected lock', t => {
    const { root, write, nested, hidden } = fixture(t);
    write(nested + '/package.json', { name: '@demo/child', version: '2.0.0' });
    assert.throws(() => verifyInstalledTree(root), /Package version mismatch/);
    hidden.packages[nested] = { ...hidden.packages[nested], integrity: 'changed' };
    write('node_modules/.package-lock.json', hidden);
    assert.throws(() => verifyInstalledTree(root), /Installed integrity mismatch/);
});

test('distinguishes an absent optional dependency from an absent required one', t => {
    const { root, lock, write } = fixture(t);
    delete lock.packages['node_modules/optional'].optional;
    write('package-lock.json', lock);
    assert.throws(() => verifyInstalledTree(root), /Missing required package/);
});

test('retains real optional dependencies and rejects devOptional reintroduction', t => {
    const { root, lock, hidden, write } = fixture(t);
    const key = 'node_modules/optional';
    hidden.packages[key] = lock.packages[key];
    write('node_modules/.package-lock.json', hidden);
    write(key + '/package.json', { name: 'optional', version: '1.0.0' });
    assert.equal(verifyInstalledTree(root), 3);
    lock.packages[key].devOptional = true;
    write('package-lock.json', lock);
    assert.throws(() => verifyInstalledTree(root), /Unexpected projected flags/);
});

test('rejects linked package directories', t => {
    const { root, dep } = fixture(t);
    symlinkSync(join(root, dep), join(root, 'node_modules', 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => verifyInstalledTree(root), /Unexpected node_modules entry/);
});

test('npm shims are allowed only before staging', t => {
    const { root, write } = fixture(t);
    mkdirSync(join(root, 'node_modules/.bin'));
    if (process.platform === 'win32') write('node_modules/.bin/example.cmd', 'shim');
    else symlinkSync('../example/index.js', join(root, 'node_modules/.bin/example'));
    assert.equal(verifyInstalledTree(root), 2);
    assert.throws(() => verifyInstalledTree(root, { staged: true }), /Staged package contains .bin/);
});

test('mixed-case nested module directories cannot bypass physical package checks', t => {
    const { root, write, dep } = fixture(t);
    write(dep + '/lib/Node_Modules/extra/index.js', 1);
    assert.throws(() => verifyInstalledTree(root), /module directory casing/);
});
