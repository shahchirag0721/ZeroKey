// PostgreSQL-only comparison. Never rewrite the checkout or the aligned runtime.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, sep } from 'node:path';
import { checkoutFiles } from './m02-api-projection.mjs';

export const pgRuntime = Object.freeze({
    manifestSHA256: '4f8baa7a8dbbb9d36810fe7b560746221ceb26c615d3bedf8eb93ee23153c3aa',
    lockSHA256: '9f7ea2f70f739beec360554df77073e1accbc4718d37457cf0174ac2c465fb34',
    installedWindows: 129,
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
    const inputs = checkoutFiles(manifest, lock);
    const project = JSON.parse(inputs['package.json']);
    const locked = JSON.parse(inputs['package-lock.json']);
    assert.equal(project.dependencies.pg, '8.16.3');
    project.dependencies.pg = driver.version;
    // npm drops the root-only license because the private projected manifest omits it.
    delete locked.packages[''].license;
    locked.packages[''].dependencies.pg = driver.version;
    locked.packages['node_modules/pg'] = driver;
    const files = {};
    for (const [name, data, digest] of [['package.json', project, pgRuntime.manifestSHA256],
        ['package-lock.json', locked, pgRuntime.lockSHA256]]) {
        const bytes = Buffer.from(JSON.stringify(data, null, 2) + '\n');
        assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, 'Unexpected pg projection.');
        files[name] = bytes;
    }
    return files;
}

// Resolution, not just the presence of a top-level package, determines which driver runs.
export function verifyPgDriver(api, expected) {
    const local = createRequire(join(api, 'prisma/client.js'));
    const adapter = createRequire(local.resolve('@prisma/adapter-pg'));
    const entry = local.resolve('pg');
    const parser = local.resolve('pg-connection-string');
    assert.equal(adapter.resolve('pg'), entry, 'Nested PostgreSQL driver.');
    assert.equal(createRequire(entry).resolve('pg-connection-string'), parser, 'Nested PostgreSQL parser.');
    for (const [name, path, version] of [['pg', entry, expected], ['pg-connection-string', parser, '2.14.1']]) {
        const dir = join(api, 'node_modules', name);
        assert.equal(realpathSync(path), path);
        assert.equal(realpathSync(dir), dir);
        assert.ok(path.startsWith(dir + sep), 'Unexpected package location.');
        assert.equal(JSON.parse(readFileSync(join(dir, 'package.json'))).version, version);
    }
    return expected;
}
