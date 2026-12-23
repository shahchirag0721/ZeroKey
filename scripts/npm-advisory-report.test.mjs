import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { audit, endpoint, inventory, reviewedInventory } from './npm-advisory-report.mjs';

const hash = text => createHash('sha256').update(text).digest('hex');
const fixture = packages => inventory(JSON.stringify({ lockfileVersion: 3, packages: { '': {}, ...packages } }));
const pkg = (name, version, extra) => ({
  version, resolved: 'https://registry.npmjs.org/' + name + '/-/' + name.split('/').pop() + '-' + version + '.tgz',
  integrity: 'sha512-synthetic', ...extra,
});
const row = (id, range) => ({
  id, url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc', severity: 'high', vulnerable_versions: range,
});
const reply = data => async () => Response.json(data);
const frontend = fixture({ 'node_modules/example': pkg('example', '6.1.0', { dev: true }) });
const backend = fixture({
  'node_modules/example': pkg('example', '7.0.1', { devOptional: true }),
  'node_modules/nested/node_modules/example': pkg('example', '7.0.1', { dev: true }),
});

test('multiple npm IDs and version ranges remain visible under one distinct advisory', async () => {
  const rows = [row(1, '>=7 <7.1'), row(2, '>=6 <6.2')];
  const report = await audit({ frontend, backend }, reply({ example: rows }));
  assert.equal(report.status, 'completed');
  assert.equal(report.distinctAdvisories, 1);
  assert.equal(report.packagesSubmitted, 1);
  assert.equal(report.versionsSubmitted, 2);
  assert.deepEqual(report.results.frontend.affected.map(hit => hit.id), [2]);
  assert.deepEqual(report.results.backend.affected.map(hit => hit.id), [1]);
  assert.equal(report.results.frontend.affected[0].devOnly, true);
  assert.equal(report.results.backend.affected[0].devOnly, false);
  assert.deepEqual(report.results.backend.affected[0].scopes.sort(), ['dev', 'devOptional']);
  assert.deepEqual(report.results.backend.classes, { dev: 1, devOptional: 1, runtime: 0 });
});

test('overlapping ranges survive and duplicate response rows do not multiply paths', async () => {
  const report = await audit({ backend }, reply({ example: [row(1, '<8'), row(1, '<8'), row(1, '7.x')] }));
  const { affected, distinctAdvisories } = report.results.backend;
  assert.deepEqual(affected.map(hit => hit.affected), ['<8', '7.x']);
  assert.equal(distinctAdvisories, 1);
  for (const hit of affected) assert.equal(new Set(hit.paths).size, hit.paths.length);
});

test('only public package coordinates are submitted and excluded inputs stay incomplete', async () => {
  const sample = fixture({
    'node_modules/@lib/demo': pkg('@lib/demo', '1.0.0'),
    'node_modules/private': pkg('private', '1.0.0', { private: true }),
    'node_modules/foreign': pkg('foreign', '1.0.0', { resolved: 'https://example.test/foreign.tgz' }),
    'node_modules/unrelated': pkg('other', '1.0.0'),
  });
  const report = await audit({ sample }, async (url, options) => {
    assert.equal(url, endpoint);
    assert.equal(options.redirect, 'error');
    assert.deepEqual(JSON.parse(options.body), { '@lib/demo': ['1.0.0'] });
    return new Response('{}', { headers: { date: 'Wed, 23 Dec 2026 14:52:10 GMT' } });
  });
  assert.equal(report.status, 'incomplete');
  assert.equal(report.results.sample.excluded, 3);
  assert.equal(report.requestSha256, hash('{"@lib/demo":["1.0.0"]}'));
  assert.equal(report.responseSha256, hash('{}'));
  assert.equal(report.registryDate, 'Wed, 23 Dec 2026 14:52:10 GMT');
});

test('runtime paths and development paths sharing a version retain their individual paths', async () => {
  const app = fixture({
    'node_modules/example': pkg('example', '1.0.0'),
    'node_modules/nested/node_modules/example': pkg('example', '1.0.0', { dev: true }),
  });
  const { results } = await audit({ app }, reply({ example: [row(1, '*')] }));
  assert.equal(results.app.affected[0].devOnly, false);
  assert.deepEqual(results.app.affected[0].scopes, ['runtime', 'dev']);
  assert.equal(results.app.affected[0].paths.length, 2);
});

test('inherited field names cannot manufacture response rows', async () => {
  const app = fixture({ 'node_modules/constructor': pkg('constructor', '1.0.0') });
  assert.equal((await audit({ app }, reply({}))).distinctAdvisories, 0);
});

test('invalid rows, ranges, unexpected names and registry failures cannot report clean results', async () => {
  for (const data of [null, [], { example: null }, { example: {} }, { example: [null] },
    { example: [row(3, '')] }, { example: [row(4, 'nonsense')] }, { unknown: [] }]) {
    await assert.rejects(audit({ frontend }, reply(data)), /invalid-/);
  }
  await assert.rejects(audit({ frontend }, async () => new Response('', { status: 503 })), /registry-http-503/);
  await assert.rejects(audit({ frontend }, async () => new Response('{')), SyntaxError);
  await assert.rejects(audit({ empty: fixture({}) }, reply({})), /no-public-packages/);
  assert.throws(() => inventory('{}'), /invalid-lock/);
});

test('reviewed comparisons reject missing hashes, changed manifest and lock drift before transport', async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'zk-reviewed-lock-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const lock = JSON.stringify({ lockfileVersion: 3, packages: { '': {} } });
  const reviewed = { manifestSHA256: hash('{}'), lockSHA256: hash(lock) };
  await writeFile(join(dir, 'package.json'), '{}');
  await writeFile(join(dir, 'package-lock.json'), lock);
  assert.equal((await reviewedInventory(dir, reviewed)).lockSha256, hash(lock));
  await assert.rejects(reviewedInventory(dir), /invalid-comparison-input/);
  await assert.rejects(reviewedInventory(dir, { manifestSHA256: hash('{}') }), /invalid-comparison-input/);
  await writeFile(join(dir, 'package.json'), '{ }');
  await assert.rejects(reviewedInventory(dir, reviewed), /unreviewed-comparison-package\.json/);
  await writeFile(join(dir, 'package.json'), '{}');
  await writeFile(join(dir, 'package-lock.json'), lock + ' ');
  await assert.rejects(reviewedInventory(dir, reviewed), /unreviewed-comparison-package-lock\.json/);
});
