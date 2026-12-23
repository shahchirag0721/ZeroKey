import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, cpSync, createReadStream, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { verifyReleaseArtifact } from './verify-recovery-kit-release.mjs';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const runtime = join(root, 'runtime');
const manifestName = 'crypto-release-inventory.json';
const { values } = parseArgs({ options: {
  'aligned-tools': { type: 'string' }, stage: { type: 'string' }, candidate: { type: 'string' }, rollback: { type: 'string' },
  'dependencies-from': { type: 'string' }, verify: { type: 'string' },
  'signed-statement': { type: 'string' }, signature: { type: 'string' }, 'public-key': { type: 'string' },
  fingerprint: { type: 'string' }, 'release-id': { type: 'string' },
} });

function insideRuntime(input) {
  const path = realpathSync(input);
  const name = relative(realpathSync(runtime), path);
  assert.ok(name && name !== '..' && !name.startsWith('..' + sep) && !isAbsolute(name), 'Artifact is outside runtime.');
  return path;
}

async function digest(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function inventory(directory) {
  const files = [];
  function walk(current) {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (path === join(directory, manifestName)) continue;
      if (entry.isDirectory()) walk(path);
      else {
        assert.ok(entry.isFile(), 'The package contains a non-regular file.');
        files.push(relative(directory, path).split(sep).join('/'));
      }
    }
  }
  walk(directory);
  files.sort();
  const hashes = new Array(files.length);
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < files.length) {
      const index = next++;
      hashes[index] = await digest(join(directory, files[index]));
    }
  }));
  return Object.fromEntries(files.map((name, index) => [name, hashes[index]]));
}

function copySelection(from, to, entries, excludeFile) {
  for (const name of entries) {
    const source = join(from, name);
    const target = join(to, name);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(source, target, { recursive: true, force: false, errorOnExist: true, filter(file) {
      if (file === excludeFile) return false;
      const entry = file.slice(file.lastIndexOf(sep) + 1).toLowerCase();
      if (entry === '.bin' || entry === '.npmrc' || /^\.env(?:\.|$)/.test(entry)) return false;
      const info = lstatSync(file);
      assert.ok(info.isFile() || info.isDirectory(), 'The package input contains a non-regular file.');
      return true;
    } });
  }
}

function run(script, ...args) {
  const child = spawnSync(process.execPath, [join(root, script), ...args], { stdio: 'inherit', windowsHide: true });
  assert.equal(child.status, 0, 'Release staging check failed.');
}

async function alignedInputs(stage) {
  if (values['aligned-tools'] === undefined) return null;
  const { alignedInputs } = await import('./m02-aligned-package.mjs');
  return alignedInputs(root, values['aligned-tools'], stage);
}

if (values.verify) {
  const stage = insideRuntime(values.verify);
  const inventoryPath = join(stage, manifestName);
  const trustOptions = ['signed-statement', 'signature', 'public-key', 'fingerprint', 'release-id'];
  if (trustOptions.some(key => values[key])) {
    assert.ok(trustOptions.every(key => values[key]), 'Supply the full release signature and independent trust inputs.');
    verifyReleaseArtifact({
      file: inventoryPath, artifact: manifestName, maxBytes: 16 * 1024 * 1024,
      manifest: values['signed-statement'], signature: values.signature, publicKey: values['public-key'],
      fingerprint: values.fingerprint, release: values['release-id'],
    });
    console.log('PASS: verified the release inventory signature with the supplied trust anchor.');
  }
  const manifest = JSON.parse(readFileSync(inventoryPath, 'utf8'));
  assert.equal(manifest.version, 1);
  assert.equal(manifest.node, process.version);
  assert.equal(manifest.nodeSha256, await digest(process.execPath));
  assert.equal(manifest.platform, process.platform);
  assert.equal(manifest.arch, process.arch);
  assert.deepEqual(await inventory(stage), manifest.files);
  (await alignedInputs(stage))?.verify();
  console.log(`PASS: ${Object.keys(manifest.files).length} packaged files and the Node executable match the inventory.`);
} else {
  assert.ok(values.stage && values.candidate && values.rollback, 'Specify --stage, --candidate and --rollback.');
  assert.ok(Boolean(values['dependencies-from']) !== Boolean(values['aligned-tools']),
    'Select exactly one of --dependencies-from or --aligned-tools.');
  const stage = resolve(values.stage);
  assert.equal(realpathSync(dirname(stage)), realpathSync(runtime), 'Use a new directory under runtime.');
  assert.ok(!existsSync(stage), 'The candidate directory already exists.');
  assert.equal(process.versions.node.split('.')[0], '24', 'Use the verified Node 24 executable.');
  const aligned = await alignedInputs(stage);
  const candidate = insideRuntime(values.candidate);
  const rollback = insideRuntime(values.rollback);
  assert.notEqual(candidate, rollback);
  const dependencySource = aligned ? null : insideRuntime(values['dependencies-from']);
  if (aligned) aligned.preflight(candidate, rollback);
  else {
    for (const part of ['frontend', 'backend']) {
      assert.equal(await digest(join(dependencySource, part, 'package-lock.json')), await digest(join(root, part, 'package-lock.json')),
        'The verified dependency source does not match the current lock file.');
    }
  }

  mkdirSync(stage);
  const api = join(stage, 'backend');
  const web = join(stage, 'frontend');
  copySelection(join(root, 'backend'), api, [
    'server.js', 'admin', 'lib', 'middleware', 'org', 'routes', 'security',
    'prisma/client.js', 'prisma/storeSql.js', 'prisma/databaseUrl.js',
  ]);
  copySelection(root, stage, ['crypto/policy/generated-v1.mjs']);
  const apiFiles = ['package.json', 'package-lock.json', 'prisma/generated-postgresql-client'];
  if (aligned) {
    mkdirSync(web);
    // The local SQLite fixture binding was built for Node 22. This PostgreSQL stage runs Node 24.
    copySelection(aligned.api, api, [...apiFiles, 'node_modules'],
      join(aligned.api, 'node_modules/better-sqlite3/build/Release/better_sqlite3.node'));
  } else {
    copySelection(join(root, 'backend'), api, apiFiles);
    copySelection(join(root, 'frontend'), web, [
      'package.json', 'package-lock.json', 'publicBuildEnv.ts', 'vite.config.ts', 'scripts/retain-release-assets.cjs',
    ]);
    for (const part of ['frontend', 'backend']) copySelection(join(dependencySource, part), join(stage, part), ['node_modules']);
  }
  const dist = join(web, 'dist');
  const rollbackDist = join(stage, 'rollback-dist');
  for (const [source, target] of [[candidate, dist], [rollback, rollbackDist]]) {
    assert.ok(existsSync(join(source, 'index.html')), 'Expected a built frontend.');
    mkdirSync(target);
    copySelection(source, target, readdirSync(source));
  }
  run('frontend/scripts/retain-release-assets.cjs', '--candidate', dist, '--previous', rollback);
  run('frontend/scripts/retain-release-assets.cjs', '--candidate', rollbackDist, '--previous', candidate);
  for (const tree of [dist, rollbackDist]) run('scripts/secret-guard.cjs', 'bundle', tree);
  if (!aligned) copyFileSync(join(root, 'scripts/verify-local-release.mjs'), join(stage, 'verify-local-release.mjs'));
  const files = await inventory(stage);
  writeFileSync(join(stage, manifestName), JSON.stringify({
    version: 1, node: process.version, nodeSha256: await digest(process.execPath), platform: process.platform, arch: process.arch, files,
  }, null, 2) + '\n', { flag: 'wx' });
  aligned?.verify();
  console.log(`Staged ${Object.keys(files).length} files in ${stage}.`);
}
