import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkoutFiles, checkoutRuntime } from './m02-api-projection.mjs';
import { alignedPgFiles, pgFiles, verifyPgDriver } from './m02-pg-compat.mjs';

const load = name => JSON.parse(readFileSync(new URL('../backend/' + name, import.meta.url)));

test('only the selected PostgreSQL driver changes in the isolated runtime', () => {
    const manifest = load('package.json');
    const lock = load('package-lock.json');
    const baseline = checkoutFiles(manifest, lock);
    const candidate = pgFiles(manifest, lock);
    assert.deepEqual(checkoutFiles(manifest, lock), baseline);
    const original = JSON.parse(baseline['package-lock.json']).packages;
    const packages = JSON.parse(candidate['package-lock.json']).packages;
    assert.equal(packages['node_modules/pg'].version, '8.23.1');
    assert.equal(packages[''].dependencies.pg, '8.23.1');
    assert.deepEqual(JSON.parse(candidate['package.json']).dependencies, packages[''].dependencies);
    delete original[''].license;
    original[''].dependencies.pg = '8.23.1';
    original['node_modules/pg'] = packages['node_modules/pg'];
    assert.deepEqual(packages, original);
    lock.packages['node_modules/pg'].version = '8.23.1';
    assert.throws(() => pgFiles(manifest, lock), /projection/);
});

test('aligned driver refuses swapped inputs and a checkout lock in the aligned output slot', () => {
    const baseline = checkoutFiles(load('package.json'), load('package-lock.json'));
    const review = JSON.parse(readFileSync(new URL(
        '../docs/security/zerokey-v2-milestone-02/ALIGNED_RESULTS.json', import.meta.url)));
    assert.throws(() => alignedPgFiles(baseline, review.graphs['runtime-backend']), /aligned input/);
    assert.throws(() => alignedPgFiles(baseline, checkoutRuntime), /pg projection/);
});

for (const nested of ['none', 'parser', 'driver', 'adapter', 'redirect']) test('PostgreSQL module resolution with nested ' + nested, t => {
    const api = realpathSync(mkdtempSync(join(tmpdir(), 'm02-pg-resolve-')));
    t.after(() => rmSync(api, { recursive: true, force: true }));
    function stub(name, version, subdir = '') {
        const dir = join(api, 'node_modules', name);
        mkdirSync(join(dir, subdir), { recursive: true });
        writeFileSync(join(dir, subdir, 'index.js'), '');
        writeFileSync(join(dir, 'package.json'), JSON.stringify({ version, main: join(subdir, 'index.js') }));
    }
    stub('@prisma/adapter-pg', nested === 'adapter' ? '7.10.1' : '7.4.2', 'dist');
    stub('pg', '8.23.1', nested === 'redirect' ? 'other' : 'lib');
    stub('pg-connection-string', '2.14.1');
    if (nested === 'none') {
        assert.equal(verifyPgDriver(api, '8.23.1', '7.4.2'), '8.23.1');
        assert.throws(() => verifyPgDriver(api, '8.16.3', '7.4.2'), assert.AssertionError);
    } else if (nested === 'adapter') {
        assert.throws(() => verifyPgDriver(api, '8.23.1', '7.4.2'), assert.AssertionError);
    } else if (nested === 'redirect') {
        assert.throws(() => verifyPgDriver(api, '8.23.1', '7.4.2'), /Unexpected module entry/);
    } else if (nested === 'parser') {
        stub('pg/node_modules/pg-connection-string', '2.14.1');
        assert.throws(() => verifyPgDriver(api, '8.23.1', '7.4.2'), /Nested PostgreSQL parser/);
    } else {
        stub('@prisma/adapter-pg/node_modules/pg', '8.23.1');
        assert.throws(() => verifyPgDriver(api, '8.23.1', '7.4.2'), /Nested PostgreSQL driver/);
    }
});
