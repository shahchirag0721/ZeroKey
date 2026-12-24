import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Locked independently of the 7.10.1 comparison. Never infer the expected
// digests from a directory being verified.
export const checkoutRuntime = Object.freeze({
    manifestSHA256: '8f19c6337ebd3f67d68fd2d191e659fe8e620acd26c46ef35056dfdaa5e166fa',
    lockSHA256: '317fafb6e98817587a3596efbe90a6e32aae15f429b50ba79027adef4a359f30',
    installedWindows: 129,
});

export function projectRuntime(manifest, lock) {
    assert.equal(lock.lockfileVersion, 3);
    assert.deepEqual(manifest.dependencies, lock.packages[''].dependencies);
    assert.deepEqual(manifest.devDependencies, lock.packages[''].devDependencies);
    const packages = Object.fromEntries(Object.entries(lock.packages).filter(([, item]) =>
        !item.dev && !item.devOptional));
    // Leave the source lock intact, including its root development dependencies.
    packages[''] = { ...packages[''] };
    delete packages[''].devDependencies;
    const { name, version, dependencies, overrides } = manifest;
    return {
        'package.json': { name, version, private: true, dependencies, overrides },
        'package-lock.json': { ...lock, packages },
    };
}

export function checkoutFiles(manifest, lock) {
    const projected = projectRuntime(manifest, lock);
    const files = {};
    for (const [name, expected] of [['package.json', checkoutRuntime.manifestSHA256],
        ['package-lock.json', checkoutRuntime.lockSHA256]]) {
        const bytes = Buffer.from(JSON.stringify(projected[name], null, 2) + '\n');
        assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, 'Unexpected checkout projection.');
        files[name] = bytes;
    }
    return files;
}

// Pin both sides independently. A matching edit in a manifest and its lock
// must not authorize a new dependency graph or a new install directory.
export function reviewedProjection(inputs, build, runtime) {
    const pairs = [['package.json', 'manifestSHA256'], ['package-lock.json', 'lockSHA256']];
    for (const [name, field] of pairs) {
        assert.equal(createHash('sha256').update(inputs[name]).digest('hex'), build[field],
            'Unexpected build input: ' + name);
    }
    const output = projectRuntime(JSON.parse(inputs['package.json']), JSON.parse(inputs['package-lock.json']));
    const files = {};
    for (const [name, field] of pairs) {
        const bytes = Buffer.from(JSON.stringify(output[name], null, 2) + '\n');
        assert.equal(createHash('sha256').update(bytes).digest('hex'), runtime[field],
            'Unexpected runtime output: ' + name);
        files[name] = bytes;
    }
    return files;
}
