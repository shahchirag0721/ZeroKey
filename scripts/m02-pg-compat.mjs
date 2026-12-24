// PostgreSQL-only comparison. Never rewrite the checkout or the aligned runtime.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { checkoutFiles } from './m02-api-projection.mjs';
import { postgresGraphs } from './m02-postgres-only.mjs';

export const pgRuntime = Object.freeze({
    manifestSHA256: '4f8baa7a8dbbb9d36810fe7b560746221ceb26c615d3bedf8eb93ee23153c3aa',
    lockSHA256: '9f7ea2f70f739beec360554df77073e1accbc4718d37457cf0174ac2c465fb34',
    installedWindows: 129,
});

export const alignedPgRuntime = Object.freeze({
    manifestSHA256: 'c1ffd15bdeae7836c2e02c2e9b3c925b85f03593703f82ca3e3b4a2864b2c478',
    lockSHA256: 'bf64e0c0c3673216d51f934c72f01871fd72e57fc819cda648334b8279284a04',
    installedWindows: 132,
});

// Separate offline npm projections of the two PostgreSQL-only runtimes.
export const postgresDriverGraphs = Object.freeze({
    '7.4.2': Object.freeze({
        manifestSHA256: 'dea05b754c8d5c63442c827dd4dfa02bf0281824a9054ef6f117fbeea24a5150',
        lockSHA256: '4e81de53cdc9782c6823afb31042da70c1f8ff377a15d8c571a58fbf32ecb5b6',
        installedWindows: 92,
    }),
    '7.10.1': Object.freeze({
        manifestSHA256: '00146f69064675e040398cba36c8dae90d77df1d361310ecf1f670e9722b24ea',
        lockSHA256: 'e9af4e0eac027789828b998447481812cfba6225069ad4f5867deeb8713223a3',
        installedWindows: 95,
    }),
});

// Complete npm lock entry. All transitive packages already match the new ranges.
const driver = {
    version: '8.23.1',
    resolved: 'https://registry.npmjs.org/pg/-/pg-8.23.1.tgz',
    integrity: 'sha512-aL96AHANtWjPLDOLqnhx+ngp9+UK7ETEU8VJrDCGvsSSi/mGLcWYsS6Herg7lmaBJe4uwrfqsa7gTEFaSizDoQ==',
    license: 'MIT',
    dependencies: {
        'pg-connection-string': '^2.14.1',
        'pg-pool': '^3.14.0',
        'pg-protocol': '^1.16.1',
        'pg-types': '2.2.0',
        pgpass: '1.0.5',
    },
    engines: { node: '>= 16.0.0' },
    optionalDependencies: { 'pg-cloudflare': '^1.4.1' },
    peerDependencies: { 'pg-native': '>=3.0.1' },
    peerDependenciesMeta: { 'pg-native': { optional: true } },
};

export function pgFiles(manifest, lock) {
    return changeDriver(checkoutFiles(manifest, lock), pgRuntime);
}

export function alignedPgFiles(inputs, reviewed) {
    return reviewedDriverChange(inputs, reviewed, alignedPgRuntime);
}

export function postgresDriverFiles(inputs, version) {
    assert.ok(Object.hasOwn(postgresDriverGraphs, version), 'Unreviewed PostgreSQL driver runtime.');
    return reviewedDriverChange(inputs, postgresGraphs[version], postgresDriverGraphs[version]);
}

function reviewedDriverChange(inputs, reviewed, expected) {
    for (const [name, digest] of [['package.json', reviewed.manifestSHA256],
        ['package-lock.json', reviewed.lockSHA256]]) {
        assert.equal(createHash('sha256').update(inputs[name]).digest('hex'), digest, 'Unexpected aligned input.');
    }
    return changeDriver(inputs, expected);
}

function changeDriver(inputs, expected) {
    const project = JSON.parse(inputs['package.json']);
    const locked = JSON.parse(inputs['package-lock.json']);
    assert.equal(project.dependencies.pg, '8.16.3');
    assert.equal(locked.packages['node_modules/pg'].version, project.dependencies.pg);
    assert.deepEqual(locked.packages[''].dependencies, project.dependencies);
    project.dependencies.pg = driver.version;
    // npm drops the root-only license because the private projected manifest omits it.
    delete locked.packages[''].license;
    locked.packages[''].dependencies.pg = driver.version;
    locked.packages['node_modules/pg'] = driver;
    const files = {};
    for (const [name, data, digest] of [['package.json', project, expected.manifestSHA256],
        ['package-lock.json', locked, expected.lockSHA256]]) {
        const bytes = Buffer.from(JSON.stringify(data, null, 2) + '\n');
        assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, 'Unexpected pg projection.');
        files[name] = bytes;
    }
    return files;
}

// Resolution, not just the presence of a top-level package, determines which driver runs.
export function verifyPgDriver(api, expected, prismaVersion) {
    const local = createRequire(join(api, 'prisma/client.js'));
    const adapterEntry = local.resolve('@prisma/adapter-pg');
    const adapter = createRequire(adapterEntry);
    const entry = local.resolve('pg');
    const parser = local.resolve('pg-connection-string');
    assert.equal(adapter.resolve('pg'), entry, 'Nested PostgreSQL driver.');
    assert.equal(createRequire(entry).resolve('pg-connection-string'), parser, 'Nested PostgreSQL parser.');
    for (const [name, path, version, file] of [
        ['@prisma/adapter-pg', adapterEntry, prismaVersion, 'dist/index.js'],
        ['pg', entry, expected, 'lib/index.js'],
        ['pg-connection-string', parser, '2.14.1', 'index.js'],
    ]) {
        const dir = join(api, 'node_modules', name);
        assert.equal(realpathSync(path), path);
        assert.equal(realpathSync(dir), dir);
        assert.equal(path, join(dir, file), 'Unexpected module entry: ' + name);
        assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'))).version, version);
    }
    return expected;
}
