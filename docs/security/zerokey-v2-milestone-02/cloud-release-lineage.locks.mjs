import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const lineage = JSON.parse(await readFile(new URL('./cloud-release-lineage.json', import.meta.url)));
const root = await realpath(fileURLToPath(new URL('../../../', import.meta.url)));
const projects = ['frontend', 'backend'];
const [command, variant, ...unexpected] = process.argv.slice(2);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const serialize = object => JSON.stringify(object, null, 2) + '\n';

assert.ok(lineage.version === 1 && lineage.lockBase === 'first-patch');
assert.ok(unexpected.length === 0 && (command === 'verify' && !variant
  || ['materialize', 'check-current'].includes(command) && Object.hasOwn(lineage.lockVariants, variant)),
  'Use verify, materialize <variant> or check-current <variant>.');

if (command === 'check-current') {
  for (const project of projects) {
    const expected = lineage.lockVariants[variant][project];
    assert.equal(hash(await readFile(join(root, project, 'package.json'))), expected.packageManifestSha256);
    assert.equal(hash(await readFile(join(root, project, 'package-lock.json'))), expected.packageLockSha256);
  }
  console.log(`Verified checkout manifests and lockfiles against ${variant}.`);
  process.exit(0);
}

async function readBase(project, file, expectedHash) {
  const base = await readFile(join(root, project, file));
  assert.equal(hash(base), expectedHash, `${project}/${file} differs from the retained first-patch base.`);
  return JSON.parse(base);
}

const candidates = new Map();
for (const project of projects) {
  const base = lineage.lockVariants[lineage.lockBase][project];
  const packageManifest = await readBase(project, 'package.json', base.packageManifestSha256);
  const packageLock = await readBase(project, 'package-lock.json', base.packageLockSha256);
  for (const [name, projectsByVariant] of Object.entries(lineage.lockVariants)) {
    const configuration = projectsByVariant[project];
    const lock = structuredClone(packageLock);
    const manifest = structuredClone(packageManifest);
    for (const [path, entry] of Object.entries(configuration.packageEntries)) {
      assert.ok(Object.hasOwn(lock.packages, path), 'A retained lock delta changed the install path set.');
      lock.packages[path] = entry;
    }
    Object.assign(manifest.dependencies, configuration.packageManifestDependencyOverrides);
    const manifestBytes = serialize(manifest);
    const lockBytes = serialize(lock);
    assert.equal(hash(manifestBytes), configuration.packageManifestSha256, `${name}/${project}/package.json`);
    assert.equal(hash(lockBytes), configuration.packageLockSha256, `${name}/${project}/package-lock.json`);
    if (name === variant) candidates.set(project, { manifestBytes, lockBytes });
  }
}

if (command === 'materialize') {
  const runtime = join(root, 'runtime');
  await mkdir(runtime, { recursive: true });
  assert.equal(await realpath(runtime), runtime, 'Use the repository runtime directory.');
  const destination = await mkdtemp(join(runtime, `m02-${variant}-locks-`));
  for (const [project, { manifestBytes, lockBytes }] of candidates) {
    const directory = join(destination, project);
    await mkdir(directory);
    await Promise.all([
      writeFile(join(directory, 'package.json'), manifestBytes, { flag: 'wx' }),
      writeFile(join(directory, 'package-lock.json'), lockBytes, { flag: 'wx' }),
    ]);
  }
  console.log(relative(root, destination).split('\\').join('/'));
} else {
  console.log('Verified the archived frontend and backend package manifests and lockfiles for all four variants.');
}
