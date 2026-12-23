// Verify the physical npm tree against the projected v3 lock without loading package code.
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, sep } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const excluded = new Set(['prisma', 'mysql2', 'effect', 'vite', 'nodemon', 'typescript-eslint', '@prisma/studio-core']);
const list = path => readdirSync(path, { withFileTypes: true });

function json(path) {
    assert.ok(lstatSync(path).isFile(), 'Expected a regular file: ' + path);
    return JSON.parse(readFileSync(path, 'utf8'));
}

export function verifyInstalledTree(directory, { staged = false, expectedLock, resolve = [] } = {}) {
    assert.ok(lstatSync(directory).isDirectory(), 'Expected a real project directory.');
    const root = realpathSync(directory);
    const modules = join(root, 'node_modules');
    assert.ok(lstatSync(modules).isDirectory(), 'Expected a real node_modules directory.');
    const lock = json(join(root, 'package-lock.json'));
    const installed = json(join(modules, '.package-lock.json'));
    if (expectedLock !== undefined) assert.ok(isDeepStrictEqual(lock, expectedLock), 'Different projected lock.');
    assert.equal(lock.lockfileVersion, 3);
    assert.equal(installed.lockfileVersion, 3);
    const manifest = json(join(root, 'package.json'));
    assert.deepEqual(manifest.dependencies, lock.packages[''].dependencies);
    assert.ok(!manifest.devDependencies && !lock.packages[''].devDependencies, 'Expected a runtime-only manifest.');
    const seen = new Set();

    function inspectContents(directory) {
        for (const entry of list(directory)) {
            const path = join(directory, entry.name);
            assert.ok(entry.isFile() || entry.isDirectory(), 'Non-regular package content: ' + path);
            if (entry.isDirectory()) {
                if (entry.name.toLowerCase() === 'node_modules') {
                    assert.equal(entry.name, 'node_modules', 'Unexpected module directory casing.');
                    inspectModules(path);
                } else inspectContents(path);
            }
        }
    }

    function inspectPackage(path, name) {
        const key = relative(root, path).split(sep).join('/');
        assert.ok(Object.hasOwn(lock.packages, key), 'Unexpected physical package: ' + key);
        assert.ok(Object.hasOwn(installed.packages, key), 'Missing installed metadata: ' + key);
        const spec = lock.packages[key];
        const actual = installed.packages[key];
        assert.ok(!excluded.has(name) && !excluded.has(spec.name), 'Unexpected tooling: ' + key);
        assert.ok(!actual.dev && !actual.devOptional && !actual.link, 'Unexpected installed flags: ' + key);
        for (const field of ['version', 'resolved', 'integrity']) {
            assert.ok(typeof spec[field] === 'string' && spec[field] && spec[field] === actual[field],
                'Installed ' + field + ' mismatch: ' + key);
        }
        const metadata = json(join(path, 'package.json'));
        assert.equal(metadata.name, spec.name ?? name, 'Package name mismatch: ' + key);
        assert.equal(metadata.version, spec.version, 'Package version mismatch: ' + key);
        seen.add(key);
        inspectContents(path);
    }

    function inspectModules(dir) {
        for (const entry of list(dir)) {
            const path = join(dir, entry.name);
            if (dir === modules && entry.name === '.package-lock.json') continue;
            assert.ok(entry.isDirectory(), 'Unexpected node_modules entry: ' + path);
            if (entry.name === '.bin') {
                // npm creates symlinks on Linux and regular shims on Windows. Neither ships.
                assert.ok(!staged, 'Staged package contains .bin shims.');
                for (const shim of list(path)) {
                    if (shim.isFile()) continue;
                    assert.ok(shim.isSymbolicLink(), 'Unexpected npm shim: ' + shim.name);
                    const target = realpathSync(join(path, shim.name));
                    assert.ok(target.startsWith(dir + sep) && !target.startsWith(path + sep)
                        && lstatSync(target).isFile(), 'Invalid npm shim target: ' + shim.name);
                }
            } else if (entry.name.startsWith('@')) {
                for (const child of list(path)) {
                    assert.ok(child.isDirectory(), 'Unexpected scoped package entry: ' + child.name);
                    inspectPackage(join(path, child.name), entry.name + '/' + child.name);
                }
            } else inspectPackage(path, entry.name);
        }
    }

    inspectModules(modules);
    for (const key of Object.keys(installed.packages)) assert.ok(seen.has(key), 'Missing physical package: ' + key);
    for (const [key, spec] of Object.entries(lock.packages)) {
        if (!key) continue;
        assert.ok(!spec.dev && !spec.devOptional && !spec.link, 'Unexpected projected flags: ' + key);
        if (!spec.optional) assert.ok(seen.has(key), 'Missing required package: ' + key);
    }
    const fromRoot = createRequire(join(root, 'package.json'));
    for (const name of resolve) {
        assert.ok(realpathSync(fromRoot.resolve(name)).startsWith(modules + sep),
            'Entry point resolved outside the candidate: ' + name);
    }
    return seen.size;
}
