import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkoutFiles, checkoutRuntime } from './m02-api-projection.mjs';
import { generatedFiles, verifyGeneratedRuntime } from './m02-generated-runtime.mjs';

const version = '7.4.2';
const utility = '@prisma/client-runtime-utils';

test('generated projection removes only the builder package and retains the exact utility', () => {
    const inputs = checkoutFiles(...['package.json', 'package-lock.json'].map(name =>
        JSON.parse(readFileSync(new URL('../backend/' + name, import.meta.url)))));
    const before = JSON.parse(inputs['package-lock.json']).packages;
    const files = generatedFiles(inputs, checkoutRuntime, version);
    const after = JSON.parse(files['package-lock.json']).packages;
    assert.equal(before['node_modules/@prisma/client'].version, version);
    assert.equal(after[''].dependencies[utility], version);
    assert.deepEqual(after[''].dependencies, JSON.parse(files['package.json']).dependencies);
    assert.ok(!Object.hasOwn(after[''].dependencies, '@prisma/client'));
    assert.ok(!Object.hasOwn(after, 'node_modules/@prisma/client'));
    delete before[''];
    delete before['node_modules/@prisma/client'];
    delete after[''];
    assert.deepEqual(after, before);
    assert.ok(JSON.parse(inputs['package-lock.json']).packages['node_modules/@prisma/client']);
    assert.throws(() => generatedFiles(inputs, checkoutRuntime, '7.10.1'), assert.AssertionError);
    assert.throws(() => generatedFiles(inputs, checkoutRuntime, '8.0.0'), /Unreviewed/);
    const drift = { ...inputs, 'package-lock.json': Buffer.from('{}') };
    assert.throws(() => generatedFiles(drift, checkoutRuntime, version), /baseline input/);
});

for (const mode of ['clean', 'parent', 'cli', 'nested', 'unexpected']) {
    test('generated module lookup ' + mode, t => {
        const root = realpathSync(mkdtempSync(join(tmpdir(), 'm02-prisma-')));
        t.after(() => rmSync(root, { recursive: true, force: true }));
        const api = join(root, 'backend');
        const client = join(api, 'prisma/generated-postgresql-client');
        function write(directory, name, contents = '') {
            mkdirSync(directory, { recursive: true });
            writeFileSync(join(directory, name), contents, { flag: 'wx' });
        }
        function packageAt(directory) {
            write(directory, 'package.json', JSON.stringify({ version, main: 'dist/index.js' }));
            write(join(directory, 'dist'), 'index.js');
        }
        write(join(api, 'prisma'), 'client.js');
        write(client, 'index.js');
        write(join(client, 'runtime'), 'client.js');
        const dependencies = { [utility]: version };
        if (mode === 'unexpected') dependencies.extra = '1.0.0';
        write(client, 'package.json', JSON.stringify({ version, dependencies }));
        packageAt(join(api, 'node_modules', utility));
        if (mode === 'nested') packageAt(join(client, 'node_modules', utility));
        if (mode === 'parent') packageAt(join(root, 'node_modules/@prisma/client'));
        if (mode === 'cli') packageAt(join(root, 'node_modules/prisma'));
        const check = () => verifyGeneratedRuntime(api, version, false);
        if (mode === 'clean') {
            assert.deepEqual(check(), { generatedClients: 1, runtimeUtils: version, callers: 3 });
        } else if (mode === 'unexpected') assert.throws(check, assert.AssertionError);
        else if (mode === 'nested') assert.throws(check, /Unexpected runtime utility/);
        else assert.throws(check, /ancestor/);
    });
}
