// Local comparison only. The builder still uses @prisma/client and the CLI.
// The copied clients declare one exact runtime utility dependency.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const full = '@prisma/client';
const utility = '@prisma/client-runtime-utils';
const key = name => 'node_modules/' + name;
const digest = data => createHash('sha256').update(data).digest('hex');
const fields = [['package.json', 'manifestSHA256'], ['package-lock.json', 'lockSHA256']];

export const generatedGraphs = Object.freeze({
    '7.4.2': Object.freeze({
        manifestSHA256: '3153946cd44c43dc5450b4ba34eda023c2030ab2ae0131d4d02f94902e1a11b3',
        lockSHA256: 'aeefc60e0042460cccb05cd7520595956645e84ecd51ff241a820f9a33c4d686',
        installedWindows: 128,
    }),
    '7.10.1': Object.freeze({
        manifestSHA256: '8b2cb127614aa801a20a2f24da0e3177ab0de9f8a9cff4030197eb47f6f8de17',
        lockSHA256: 'c5ab8ad3f2b57fce906a11d08ab1cc62c3b9639cfb99f194061544aa106fe198',
        installedWindows: 131,
    }),
});

export function generatedFiles(inputs, baseline, version) {
    assert.ok(Object.hasOwn(generatedGraphs, version), 'Unreviewed Prisma version.');
    for (const [file, field] of fields) {
        assert.equal(digest(inputs[file]), baseline[field], 'Unexpected baseline input.');
    }
    const manifest = JSON.parse(inputs['package.json']);
    const lock = JSON.parse(inputs['package-lock.json']);
    const packages = lock.packages;
    assert.deepEqual(packages[''].dependencies, manifest.dependencies);
    assert.equal(packages[key(full)].version, version);
    assert.equal(packages[key(full)].dependencies[utility], version);
    assert.equal(packages[key(utility)].version, version);
    const dependencies = Object.fromEntries(Object.entries(manifest.dependencies)
        .map(([name, spec]) => name === full ? [utility, version] : [name, spec]));
    manifest.dependencies = dependencies;
    packages[''].dependencies = dependencies;
    // Match npm's normalization for this private projection.
    delete packages[''].license;
    delete packages[key(full)];
    const output = {};
    for (const [file, field] of fields) {
        const data = file === 'package.json' ? manifest : lock;
        output[file] = Buffer.from(JSON.stringify(data, null, 2) + '\n');
        assert.equal(digest(output[file]), generatedGraphs[version][field], 'Unexpected generated runtime lock.');
    }
    return output;
}

export function verifyGeneratedRuntime(api, version, sqlite) {
    assert.ok(Object.hasOwn(generatedGraphs, version));
    const entry = join(api, key(utility), 'dist/index.js');
    assert.equal(realpathSync(entry), entry);
    assert.equal(JSON.parse(readFileSync(join(api, key(utility), 'package.json'))).version, version);
    const dirs = ['generated-postgresql-client'];
    if (sqlite) dirs.push('generated-client');
    const callers = [join(api, 'prisma/client.js')];
    for (const dir of dirs) {
        const base = join(api, 'prisma', dir);
        const client = JSON.parse(readFileSync(join(base, 'package.json')));
        assert.equal(client.version, version);
        assert.deepEqual(client.dependencies, { [utility]: version });
        callers.push(join(base, 'index.js'), join(base, 'runtime/client.js'));
    }
    for (const file of callers) {
        assert.equal(realpathSync(file), file);
        const local = createRequire(file);
        assert.equal(local.resolve(utility), entry, 'Unexpected runtime utility resolution.');
        for (const name of [full, 'prisma']) {
            assert.ok(!existsSync(join(api, key(name))), 'Build-only package present.');
            assert.throws(() => local.resolve(name), { code: 'MODULE_NOT_FOUND' },
                'Build-only package resolved from an ancestor.');
        }
    }
    return { generatedClients: dirs.length, runtimeUtils: version, callers: callers.length };
}
