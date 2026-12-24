import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFile(join(root, file));
const readText = async file => (await read(file)).toString();
const readJson = async file => JSON.parse(await readText(file));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function fingerprint(file, expected) {
  const bytes = await read(file);
  const sha256 = digest(bytes);
  if (expected !== undefined) assert.equal(sha256, expected, file);
  return { file, bytes: bytes.length, sha256 };
}

async function rustSources(directory) {
  const entries = await readdir(join(root, directory), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const file = `${directory}/${entry.name}`;
    if (entry.isDirectory() && !['target', 'node_modules'].includes(entry.name)) {
      files.push(...await rustSources(file));
    } else if (entry.isFile() && /(?:\.rs$|^Cargo\.(?:toml|lock)$|^zerokey_sdk_.*\.h$)/.test(entry.name)) {
      files.push(file);
    }
  }
  return files;
}

const bindings = 'runtime/shared-rust-core-sdk-windows';
const previousBindings = await readJson(`${bindings}/artifact-sha256.json`);
const windows = await Promise.all(previousBindings.map(({ File, SHA256 }) =>
  fingerprint(`${bindings}/${File}`, SHA256)));

const workerPath = 'frontend/src/lib/crypto/openPgpArgon2id.ts';
const worker = await readText(workerPath);
const providers = await Promise.all(['simd', 'no-simd'].map(async name => {
  const file = `frontend/src/lib/crypto/vendor/openpgp-argon2id/${name}.wasm`;
  const artifact = await fingerprint(file);
  assert.ok(worker.includes(`size: ${artifact.bytes}, sha256: '${artifact.sha256}'`), file);
  return artifact;
}));

const [rebuiltDirectory, ...extra] = process.argv.slice(2);
assert.ok(!extra.length, 'Optionally pass a repository-relative rebuilt readback directory.');
assert.ok(!rebuiltDirectory || /^runtime\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/.test(rebuiltDirectory),
  'The rebuilt readback directory must be under runtime.');
const readbackDirectories = [
  'runtime/shared-rust-core-workflow',
  'runtime/shared-rust-core-interoperability/wasm',
  ...(rebuiltDirectory ? [rebuiltDirectory] : []),
];
const readbacks = await Promise.all(readbackDirectories.map(async directory => {
  const receipt = `${directory}/recovery-workflow.json`;
  const record = await readJson(receipt);
  assert.equal(record.status, 'passed', receipt);
  const artifact = await fingerprint(`${directory}/browser-readback.wasm`, record.sha256);
  assert.equal(artifact.bytes, record.artifactBytes, receipt);
  return { ...artifact, receipt };
}));
if (rebuiltDirectory) assert.equal(readbacks[2].sha256, readbacks[1].sha256, 'Current readback rebuild differs from the staged artifact.');

const releases = [
  {
    directory: 'runtime/m02-website-readback-pair-5dec',
    sha256: '3a736ae0db99684aad6716e9a71b48d51e3180d5262e846ea79e9c2fe1f552d4',
    count: 43742, noble: '2.0.1', websiteReadback: true,
  },
  {
    directory: 'runtime/milestone-02-noble24-qualification/runtime/noble24-staged-release',
    sha256: '712b78ccff52e29b6b93604cbc93c26c2a7d80acc05eab7fe9268d6c647383a9',
    count: 44649, noble: '2.4.0',
  },
  {
    directory: 'runtime/milestone-02-technical-ready-package-343e78fd6bc6402c8d478ddb3c67bd54',
    sha256: '7b6fc27f3f59facf3aea69d082ba864b7da5f1532a1e5814201ee29e06f5a911',
    count: 44389, noble: '2.0.1',
  },
];
async function verifyNoble(directory, expected) {
  const result = {};
  for (const layer of ['frontend', 'backend']) {
    const prefix = directory ? `${directory}/${layer}` : layer;
    const lockFile = `${prefix}/package-lock.json`;
    const lock = await readJson(lockFile);
    const locked = lock.packages['node_modules/@noble/hashes'];
    const installed = await readJson(`${prefix}/node_modules/@noble/hashes/package.json`);
    assert.equal(locked.version, expected, lockFile);
    assert.equal(installed.version, expected, prefix);
    assert.match(locked.integrity, /^sha512-[A-Za-z0-9+/]+={0,2}$/, lockFile);
    result[layer] = { version: installed.version, integrity: locked.integrity, lockFile };
  }
  return result;
}
const workspaceNoble = await verifyNoble('', '2.0.1');
const pairs = await Promise.all(releases.map(async ({ directory, sha256, count, noble, websiteReadback }) => {
  const file = `${directory}/crypto-release-inventory.json`;
  const inventory = await fingerprint(file, sha256);
  const { files } = await readJson(file);
  assert.equal(Object.keys(files).length, count, file);
  const shippedFiles = ['frontend/dist/index.html', 'rollback-dist/index.html'];
  for (const folder of ['frontend/dist', 'rollback-dist']) {
    const reader = `${folder}/recovery-kit-reader.html`;
    if (Object.hasOwn(files, reader)) shippedFiles.push(reader);
    else if (websiteReadback) assert.fail(`Missing Recovery Kit reader in ${folder}`);
  }
  if (websiteReadback) {
    const artifact = Object.keys(files)
      .find(name => /^frontend\/dist\/assets\/personal-vault-readback-[\w-]{8}\.wasm$/.test(name));
    assert.equal(files[artifact], readbacks[1].sha256, 'Website readback must match the approved readback artifact.');
    shippedFiles.push(artifact);
  }
  const checkedFiles = await Promise.all(shippedFiles.map(name => {
    assert.match(files[name], /^[a-f0-9]{64}$/, name);
    return fingerprint(`${directory}/${name}`, files[name]);
  }));
  return { inventory, count, dependencies: await verifyNoble(directory, noble), checkedFiles };
}));

const provenance = 'runtime/m02-website-candidate/final-provenance.json';
const { sbom, independentlyRebuiltFileMatches } = await readJson(provenance);
const supplyChain = await Promise.all(sbom.map(async ({ file, sha256 }) => {
  const artifact = await fingerprint(file, sha256);
  const layer = file.endsWith('/frontend.cdx.json') ? 'frontend' : 'backend';
  const bom = await readJson(file);
  assert.equal(bom.bomFormat, 'CycloneDX', file);
  const noble = bom.components.filter(component => component.name === '@noble/hashes'
    || (component.name === 'hashes' && component.group === '@noble'));
  assert.equal(noble.length, 1, file);
  assert.equal(noble[0].version, workspaceNoble[layer].version, file);
  return { ...artifact, components: bom.components.length, format: bom.specVersion, noble: noble[0].version };
}));

const callers = [
  ['frontend/src/pages/LoginPage.tsx', /withWebsiteVaultReadback\(signal,.*commitRecoveryReset\s*\(/, 'commitRecoveryReset', 'build-selected website recovery'],
  ['frontend/src/pages/dashboard/SettingsPage.tsx', /withWebsiteVaultReadback\(signal,[\s\S]{0,120}upgradeKdfProfile\s*\(/, 'upgradeKdfProfile', 'build-selected website Settings'],
  ['frontend/src/lib/websiteVaultReadback.ts', /openPinnedPersonalVaultReadback\(retirement.signal\)/, 'openPinnedPersonalVaultReadback', 'isolated candidate selection'],
  ['frontend/src/lib/recoveryReset.ts', /verifyVaultProfileReadback\s*\(/, 'verifyVaultProfileReadback', 'website with opt-in verifier parameter'],
  ['frontend/src/lib/kdfUpgrade.ts', /verifyVaultProfileReadback\s*\(/, 'verifyVaultProfileReadback', 'website with opt-in verifier parameter'],
  ['frontend/scripts/verify-recovery-profile-browser.mjs', /connectRustReadbackWorker\s*\(/, 'connectRustReadbackWorker', 'staged browser fixture'],
  ['frontend/src/lib/crypto/rustReadbackWorkerClient.ts', /bindRustVaultReadback\s*\(/, 'bindRustVaultReadback', 'opt-in worker adapter'],
  ['frontend/src/workers/vaultReadbackWorker.ts', /loadRustReadbackModule\s*\(/, 'loadRustReadbackModule', 'opt-in worker'],
  ...['frontend/src/lib/recoveryKit.ts', 'frontend/src/lib/vaultBackup.ts', 'frontend/src/lib/crypto/argon2Policy.ts',
    'backend/lib/vaultProfileContract.mjs', 'backend/org/v3/organizationEnvelopePolicy.mjs',
    'backend/org/v3/organizationSignatureContract.mjs']
    .map(file => [file, /from ['"][^'"]+\/generated-v1\.mjs['"]/, 'generated-v1', 'website or backend source']),
];
const callerEvidence = await Promise.all(callers.map(async ([file, pattern, symbol, role]) => {
  const body = await readText(file);
  const index = body.search(pattern);
  assert.ok(index >= 0, `${file}: ${symbol}`);
  return { file, symbol, role, line: body.slice(0, index).split('\n').length };
}));

const sourceFiles = [
  ...await rustSources('crypto'),
  ...callers.map(([file]) => file),
  workerPath, 'frontend/src/lib/crypto/rustRecoveryReadback.ts', 'frontend/src/lib/vaultProfileReadback.ts',
  'frontend/src/lib/vaultReadbackSnapshot.ts',
  'crypto/policy/v1.json', 'crypto/policy/generated-v1.mjs', 'scripts/generate-crypto-policy.mjs',
  'frontend/package-lock.json', 'backend/package-lock.json',
];
const source = await Promise.all([...new Set(sourceFiles)].sort().map(file => fingerprint(file)));
console.log(JSON.stringify({
  node: process.version, evidence: 'Fresh file hashes and source caller inspection',
  source, callerEvidence, artifacts: { windows, providers, readbacks, pairs }, workspaceNoble,
  supplyChain: { provenance, independentlyRebuiltFileMatches, sbom: supplyChain },
  scope: 'Readback provenance links previous execution receipts to exact bytes. Artifact hashing does not execute a browser workflow.',
}, null, 2));
