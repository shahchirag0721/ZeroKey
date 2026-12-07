import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Reuse the verified, platform-specific installed trees and replace only the
// packages whose parent constraints and dependency graphs stay compatible.
const repository = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(new URL('../frontend/package.json', import.meta.url));
const semver = require('semver');
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const runtime = join(repository, 'runtime');
const base = join(runtime, 'm02-website-readback-pair-5dec');
const inputs = join(runtime, 'm02-deep');
const destination = join(runtime, 'm02-deep-dependencies-6dec');
const digest = (file, algorithm, encoding) => createHash(algorithm).update(readFileSync(file)).digest(encoding);
assert.equal(digest(join(base, 'crypto-release-inventory.json'), 'sha256', 'hex'),
  '3a736ae0db99684aad6716e9a71b48d51e3180d5262e846ea79e9c2fe1f552d4');
assert.equal(existsSync(destination), false, 'Use a fresh dependency tree.');

const replacements = readJson(join(inputs, 'npm-verified-patch-inputs.json'));
assert.deepEqual(readJson(join(inputs, 'npm-proposed-advisories.json')), {});
const spawnMetadata = readJson(join(runtime, 'm02-remaining/cross-spawn-7.1.1-metadata.json'));
replacements.push({ ...spawnMetadata, filename: '../m02-remaining/cross-spawn-7.1.1.tgz',
  dist: { integrity: spawnMetadata.integrity, tarball: spawnMetadata.url }, installScripts: [] });
const scan = readJson(join(runtime, 'm02-remaining/npm-advisories-final.json'));

function resolvedDependency(packages, origin, name) {
  let directory = origin;
  for (;;) {
    const candidate = directory ? `${directory}/node_modules/${name}` : `node_modules/${name}`;
    if (Object.hasOwn(packages, candidate)) return candidate;
    if (!directory) return null;
    directory = directory.slice(0, Math.max(0, directory.lastIndexOf('/node_modules/')));
  }
}

const plans = {};
const fields = ['dependencies', 'optionalDependencies', 'peerDependencies', 'engines', 'bin', 'os', 'cpu'];
for (const project of ['frontend', 'backend']) {
  const lockPath = join(repository, project, 'package-lock.json');
  assert.equal(digest(lockPath, 'sha256', 'hex'), scan.results[project].lockSha256,
    'Workspace lockfile changed after the advisory baseline.');
  const lock = readJson(lockPath);
  const original = readJson(join(base, project, 'package-lock.json'));
  const decisions = [];
  for (const [path, before] of Object.entries(original.packages)) {
    const name = before.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const after = replacements.find(entry => entry.name === name && before.dev === true && semver.valid(before.version)
      && semver.major(entry.version) === semver.major(before.version) && semver.gt(entry.version, before.version));
    if (!after) continue;
    const requirements = [];
    for (const [parentPath, parent] of Object.entries(lock.packages)) {
      for (const requirementsMap of [parent.dependencies, parent.devDependencies, parent.optionalDependencies, parent.peerDependencies]) {
        const range = requirementsMap?.[name];
        if (range && resolvedDependency(lock.packages, parentPath, name) === path) requirements.push({ parentPath, range });
      }
    }
    const changes = fields.filter(field => JSON.stringify(before[field] ?? null, Object.keys(before[field] ?? {}).sort())
      !== JSON.stringify(after[field] ?? null, Object.keys(after[field] ?? {}).sort()));
    if (changes.length || after.installScripts.length || !requirements.length || requirements.some(({ range }) => !semver.satisfies(after.version, range))) {
      decisions.push({ path, name, from: before.version, to: after.version, status: 'needs-graph-review', changes, requirements });
      continue;
    }
    const tarball = resolve(inputs, after.filename);
    assert.equal(`sha512-${digest(tarball, 'sha512', 'base64')}`, after.dist.integrity);
    const entries = execFileSync('tar.exe', ['-tvzf', tarball], { encoding: 'utf8' }).trim().split(/\r?\n/);
    assert.ok(entries.length && entries.every(line => /^[d-].*\spackage\/[\w./-]+\/?$/.test(line)
      && !line.includes('/../')), `Unexpected archive entry for ${name}`);
    Object.assign(lock.packages[path], { version: after.version, resolved: after.dist.tarball, integrity: after.dist.integrity });
    decisions.push({ path, name, from: before.version, to: after.version, status: 'patched', requirements, tarball });
  }
  assert.ok(decisions.some(candidate => candidate.name === 'cross-spawn' && candidate.status === 'patched'));
  plans[project] = { lock, decisions };
}

for (const [project, { lock, decisions }] of Object.entries(plans)) {
  const projectRoot = join(destination, project);
  mkdirSync(projectRoot, { recursive: true });
  cpSync(join(base, project, 'node_modules'), join(projectRoot, 'node_modules'), { recursive: true });
  cpSync(join(repository, project, 'package.json'), join(projectRoot, 'package.json'));
  for (const [index, patch] of decisions.entries()) {
    if (patch.status !== 'patched') continue;
    const target = join(projectRoot, patch.path);
    assert.ok(lstatSync(target).isDirectory());
    assert.equal(readJson(join(target, 'package.json')).version, patch.from);
    const old = join(destination, 'replaced', project, String(index));
    mkdirSync(dirname(old), { recursive: true });
    renameSync(target, old);
    mkdirSync(target);
    execFileSync('tar.exe', ['-xzf', patch.tarball, '-C', target, '--strip-components', '1']);
    const installed = readJson(join(target, 'package.json'));
    assert.equal(installed.name, patch.name);
    assert.equal(installed.version, patch.to);
    if (existsSync(join(old, 'node_modules'))) renameSync(join(old, 'node_modules'), join(target, 'node_modules'));
    assert.ok(readdirSync(target).length > 1);
  }
  writeFileSync(join(projectRoot, 'package-lock.json'), JSON.stringify(lock, null, 2) + '\n', { flag: 'wx' });
}
const evidence = Object.fromEntries(Object.entries(plans).map(([project, { decisions }]) => [project,
  decisions.map(({ tarball, ...details }) => details)]));
writeFileSync(join(inputs, 'isolated-dependency-patches.json'), JSON.stringify(evidence, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ destination, installed: Object.fromEntries(Object.entries(evidence).map(([project, entries]) =>
  [project, entries.filter(entry => entry.status === 'patched').map(({ path, to }) => ({ path, to }))])) }));
