import assert from 'node:assert/strict';
import { argon2Sync, createCipheriv, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { freemem } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { compileFunction } from 'node:vm';
import { deriveNobleArgon2id } from '../src/lib/crypto/nobleArgon2.ts';

const repo = new URL('../../', import.meta.url);
const root = fileURLToPath(repo);
const policyModule = 'crypto/policy/generated-v1.mjs';
const vaultContract = 'backend/lib/vaultProfileContract.mjs';
const recoveryKit = 'frontend/src/lib/recoveryKit.ts';
const output = join(root, 'runtime', 'shared-rust-core-web-policy');
const readerPath = join(output, 'ZeroKey-Offline-Recovery-Kit-candidate.html');
const receiptPath = join(output, 'staged-integration.json');
const { values } = parseArgs({ options: { 'reader-only': { type: 'boolean' } } });
const availableMiB = () => Math.floor(freemem() / 1048576);
const digest = (value, encoding = 'hex') => createHash('sha256').update(value).digest(encoding);

async function prepareCandidate() {
  const [active, generated] = await Promise.all([import(new URL(vaultContract, repo)), import(new URL(policyModule, repo))]);
  assert.equal(active.isSupportedArgonProfile, generated.isSupportedArgonProfile);
  await import(new URL('backend/tests/vault-crypto-policy-check.js', repo));
  await import(new URL('backend/tests/vault-item-write-validation-check.js', repo));

  const { build, stop } = await import('esbuild');
  const { buildRecoveryKitReader } = await import('./build-recovery-kit-reader.mjs');
  let offlineBundleInputs;
  let standalone;
  try {
    standalone = await buildRecoveryKitReader(async opts => {
      const bundle = await build({ ...opts, absWorkingDir: root, metafile: true });
      const inputs = new Set(Object.keys(bundle.metafile.inputs).map(input =>
        (isAbsolute(input) ? relative(root, input) : input).split(sep).join('/')));
      offlineBundleInputs = [policyModule, recoveryKit];
      for (const input of offlineBundleInputs) assert.ok(inputs.has(input), `Offline reader lost its ${input} input`);
      return bundle;
    });
  } finally {
    await stop();
  }
  await mkdir(output, { recursive: true });
  await writeFile(readerPath, standalone, { mode: 0o600 });
  return { standalone, actualApplicationImports: true, offlineBundleInputs };
}

async function readPreparedCandidate() {
  const previous = JSON.parse(await readFile(receiptPath, 'utf8'));
  const standalone = await readFile(readerPath, 'utf8');
  assert.equal(digest(standalone), previous.offlineArtifactSha256, 'Candidate artifact changed since staging');
  const { actualApplicationImports, offlineBundleInputs } = previous;
  assert.equal(actualApplicationImports, true);
  assert.deepEqual(offlineBundleInputs, [policyModule, recoveryKit]);
  return { standalone, actualApplicationImports, offlineBundleInputs };
}

const { standalone, actualApplicationImports, offlineBundleInputs } = await (values['reader-only']
  ? readPreparedCandidate() : prepareCandidate());
const match = standalone.match(/<script>([\s\S]*)<\/script>/);
assert.ok(match);
const [, script] = match;
assert.equal((standalone.match(/<script\b/gi) ?? []).length, 1);
assert.ok(standalone.includes(`script-src 'sha256-${digest(script, 'base64')}'`));
assert.ok(standalone.includes("connect-src 'none'; worker-src 'none'; form-action 'none'"));

function offlineElements() {
  const elements = new Map(['kit-file', 'protection-passphrase', 'open-kit', 'clear-kit', 'status', 'kit-keys', 'account-key', 'recovery-key']
    .map(id => [id, { value: '', hidden: false, events: new Map(), addEventListener(name, handler) { this.events.set(name, handler); } }]));
  const windowEvents = new Map();
  const window = { addEventListener: (name, handler) => windowEvents.set(name, handler) };
  window.top = window;
  const document = { querySelector: selector => elements.get(selector.slice(1)) };
  // Execute the trusted built IIFE with DOM shims and standard Node intrinsics.
  // The per-element host boundary does not put Argon2 into a VM sandbox.
  const start = compileFunction(script, ['window', 'document', 'location', 'Worker', 'WebAssembly']);
  start(window, document, { protocol: 'file:' }, undefined, undefined);
  return { elements, windowEvents };
}

const { elements, windowEvents } = offlineElements();
const open = elements.get('open-kit');
const input = elements.get('protection-passphrase');
const keys = elements.get('kit-keys');
let readInvoked = false;
elements.get('kit-file').files = [{ size: 114, arrayBuffer() { readInvoked = true; throw new Error('oversized fixture read'); } }];
input.value = 'Synthetic framing fixture protection passphrase';
await open.events.get('click')();
assert.equal(readInvoked, false);
assert.equal(input.value, '');
assert.equal(keys.hidden, true);
assert.match(elements.get('status').textContent, /Could not open the Recovery Kit/);
windowEvents.get('pagehide')();
assert.equal(elements.get('status').textContent, '');

const rfcInput = { message: Buffer.alloc(32, 1), nonce: Buffer.alloc(16, 2), secret: Buffer.alloc(8, 3), associatedData: Buffer.alloc(12, 4),
  memory: 32, passes: 3, parallelism: 4, tagLength: 32 };
const rfcTag = '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659';
assert.equal(argon2Sync('argon2id', rfcInput).toString('hex'), rfcTag);
const nobleTag = await deriveNobleArgon2id(rfcInput.message, rfcInput.nonce, { memoryKib: 32, iterations: 3, parallelism: 4 },
  32, rfcInput.associatedData, rfcInput.secret);
try { assert.equal(Buffer.from(nobleTag).toString('hex'), rfcTag); } finally { nobleTag.fill(0); }

let offline = { status: 'memory-blocked', availableMiB: availableMiB() };
// Reserve headroom for one 64 MiB serial derivation and its host overhead.
if (offline.availableMiB >= 850) {
  const started = performance.now();
  const accountKey = 'AK-' + 'AAAAA-'.repeat(5) + 'AAAAA';
  const recoveryKey = 'AAAAAA-BBBBBB-CCCCCC-DDDDDD';
  const passphrase = 'Synthetic native fixture protection passphrase';
  const header = Buffer.concat([Buffer.from('ZKRECKIT\x01\x01'), Buffer.alloc(16, 22), Buffer.alloc(12, 11)]);
  const root = argon2Sync('argon2id', { message: Buffer.from(passphrase), nonce: header.subarray(10, 26), memory: 65536,
    passes: 3, parallelism: 1, tagLength: 32, associatedData: Buffer.from('zerokey:recovery-kit:v1') });
  let fixture;
  try {
    const cipher = createCipheriv('aes-256-gcm', root, header.subarray(26));
    cipher.setAAD(header);
    fixture = new Blob([header, cipher.update(accountKey.replaceAll('-', '') + recoveryKey), cipher.final(), cipher.getAuthTag()]);
  } finally {
    root.fill(0);
  }
  async function openFile(password) {
    assert.ok(availableMiB() >= 700, 'Offline candidate held by the 700 MiB resource guard');
    elements.get('kit-file').files = [fixture];
    input.value = password;
    await open.events.get('click')();
    assert.equal(input.value, '');
  }
  await openFile(passphrase);
  assert.equal(keys.hidden, false);
  assert.equal(elements.get('account-key').value, accountKey);
  assert.equal(elements.get('recovery-key').value, recoveryKey);
  windowEvents.get('pagehide')();
  assert.equal(keys.hidden, true);
  assert.equal(elements.get('account-key').value, '');
  await openFile('Synthetic wrong fixture protection passphrase');
  assert.equal(keys.hidden, true);
  assert.match(elements.get('status').textContent, /Could not open the Recovery Kit/);
  offline = { status: 'pass', availableMiB: availableMiB(), elapsedMs: performance.now() - started,
    verified: ['open', 'pagehide clear', 'wrong passphrase'] };
}
const receipt = { engine: process.version, actualApplicationImports, offlineBundleInputs,
  offlineArtifactSha256: digest(standalone), rfc9106: 'Node native and Noble matched',
  offlineFrameAdmission: 'oversized file rejected before reading', offline };
await writeFile(receiptPath, JSON.stringify(receipt, null, 2) + '\n');
console.log(JSON.stringify(receipt));
if (offline.status !== 'pass') process.exitCode = 2;
