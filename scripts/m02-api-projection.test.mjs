import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkoutFiles, projectRuntime } from './m02-api-projection.mjs';

const load = name => JSON.parse(readFileSync(new URL('../backend/' + name, import.meta.url)));

test('projection retains required and optional runtime packages without editing source records', () => {
    const original = { dependencies: { local: '1.0.0' }, devDependencies: { build: '1.0.0' } };
    const lock = { lockfileVersion: 3, packages: {
        '': original, 'node_modules/local': {}, 'node_modules/local-helper': { optional: true },
        'node_modules/build': { dev: true }, 'node_modules/build-peer': { devOptional: true },
    } };
    const copy = structuredClone(lock);
    const files = projectRuntime(original, lock);
    assert.deepEqual(lock, copy);
    assert.equal(files['package.json'].private, true);
    assert.ok(!Object.hasOwn(files['package.json'], 'devDependencies'));
    const entries = files['package-lock.json'].packages;
    assert.deepEqual(Object.keys(entries), ['', 'node_modules/local', 'node_modules/local-helper']);
    assert.deepEqual(entries[''], { dependencies: original.dependencies });
    assert.throws(() => projectRuntime({ ...original, dependencies: {} }, lock));
    assert.throws(() => projectRuntime(original, { ...lock, lockfileVersion: 2 }));
});

test('checkout projection pins runtime bytes and rejects hidden build entries and override drift', () => {
    const manifest = load('package.json');
    const lock = load('package-lock.json');
    const result = checkoutFiles(manifest, lock);
    const projected = JSON.parse(result['package-lock.json']).packages;
    assert.equal(Object.keys(projected).length, 130);
    for (const name of ['prisma', 'mysql2', 'effect', '@prisma/studio-core', 'hono']) {
        assert.ok(!Object.hasOwn(projected, 'node_modules/' + name));
    }
    for (const name of ['@prisma/client', '@prisma/adapter-pg', '@prisma/adapter-better-sqlite3']) {
        assert.equal(projected['node_modules/' + name].version, '7.4.2');
    }
    assert.throws(() => checkoutFiles({ ...manifest, overrides: {} }, lock), /projection/);
    delete lock.packages['node_modules/prisma'].dev;
    assert.throws(() => checkoutFiles(manifest, lock), /projection/);
});
