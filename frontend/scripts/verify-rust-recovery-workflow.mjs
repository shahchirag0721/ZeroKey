import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { performance } from 'node:perf_hooks';
import { Worker } from 'node:worker_threads';

const hook = registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/apiBase') {
    return { url: 'data:text/javascript,export const apiUrl = path => path;', shortCircuit: true };
  }
  return next(specifier.startsWith('@/') ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href : specifier, context);
} });
const { bindRustVaultReadback, loadRustRecoveryReadback, READBACK_FRAME_BYTES } = await import('../src/lib/crypto/rustRecoveryReadback.ts');
const { commitRecoveryReset } = await import('../src/lib/recoveryReset.ts');
const { createVaultBootstrap, prepareRecoveryReset, verifyOriginalRecoveryKey, deriveAuthSecret,
  createVaultItemCryptoContext, unwrapVaultItemKeyFromEnvelope, unwrapVaultKeyBytesWithMaster,
  encryptSecretWithKey, decryptSecretWithKey } = await import('../src/lib/vaultCrypto.ts');
const { generateAccountKey } = await import('../src/lib/accountKey.ts');
const { RECOVERY_WRAP_CONTEXT } = await import('../src/lib/crypto/argon2Policy.ts');
hook.deregister();

const [, , wasmPath, digest] = process.argv;
const artifact = new Uint8Array(await readFile(wasmPath));
assert.equal(createHash('sha256').update(artifact).digest('hex'), digest);
const inWorker = process.argv.includes('--worker');
const workerPath = new URL('./fixtures/rust-readback-node-worker.mjs', import.meta.url);
const connect = inWorker ? (await import('../src/lib/crypto/rustReadbackWorkerClient.ts')).connectRustReadbackWorker : null;
function startWorker() {
  const worker = new Worker(workerPath);
  worker.unref();
  return worker;
}
if (connect) {
  await assert.rejects(connect(startWorker(), artifact, '0'.repeat(64)), /integrity or startup failed/);
  const starting = new AbortController();
  const interrupted = connect(startWorker(), artifact, digest, starting.signal);
  starting.abort();
  await assert.rejects(interrupted, /worker stopped/);

  const lifetime = new AbortController();
  const bound = await connect(startWorker(), artifact, digest, lifetime.signal);
  const scope = { account: 'isolated-worker-lifetime', epoch: 1, operation: 1 };
  const verifier = bound.forOperation(scope, () => scope);
  lifetime.abort();
  assert.throws(verifier.assertCurrent, /worker stopped/);
}
const beforeLoad = performance.now();
const sdk = await (connect ? connect(startWorker(), artifact, digest) : loadRustRecoveryReadback(artifact, digest));
const loadMs = performance.now() - beforeLoad;
await assert.rejects(loadRustRecoveryReadback(artifact, '0'.repeat(64)), /integrity/);
const changingArtifact = artifact.slice();
const integrityRace = loadRustRecoveryReadback(changingArtifact, digest);
changingArtifact.fill(0);
await integrityRace;
const { instance } = await WebAssembly.instantiate(artifact);
const { memory, readback_input, readback_capacity, readback_check } = instance.exports;
const arena = new Uint8Array(memory.buffer, readback_input(), readback_capacity());
for (const [length, phase] of [[1, 0], [arena.length + 1, 1], [arena.length, 0xffffffff]]) {
  arena.fill(0xff);
  assert.equal(readback_check(length, phase), 0);
  assert.ok(arena.every(byte => byte === 0));
}
assert.throws(() => memory.grow(1), RangeError);
assert.equal(Buffer.byteLength(RECOVERY_WRAP_CONTEXT, 'utf8'), 33);

// Resource-bounded, synthetic legacy work factors. Product work factors
// and the browser admission guards are unchanged.
const work = { memoryKib: 1024, iterations: 1, parallelism: 1 };
const accountKey = generateAccountKey();
const oldPassword = 'Synthetic previous passphrase';
const newPassword = 'Synthetic recovery replacement passphrase';
const recoveryKey = 'ABCDEF-GHJKLM-NPQRST-UVWXYZ';
const replacement = 'ZYXWVU-TSRQPN-MLKJHG-FEDCBA';
const previous = await createVaultBootstrap(oldPassword, recoveryKey, accountKey, work);
const prepared = await prepareRecoveryReset(recoveryKey, newPassword, previous, accountKey, replacement);
const proof = await deriveAuthSecret(newPassword, previous.kdfSalt, work, accountKey);
assert.notEqual(proof, await deriveAuthSecret(oldPassword, previous.kdfSalt, work, accountKey));
const payload = prepared.payload;
const candidate = {
  ...previous, keyVersion: payload.expectedKeyVersion + 1, rootGeneration: payload.expectedRootGeneration,
  kdfAlgorithm: payload.nextKdfAlgorithm,
  vaultKeyWrappedByMaster: payload.newVaultKeyWrappedByMaster, masterWrapNonce: payload.newMasterWrapNonce,
  vaultKeyWrappedByRecovery: payload.newVaultKeyWrappedByRecovery, recoveryWrapNonce: payload.newRecoveryWrapNonce,
  masterWrapProfile: payload.masterWrapProfile, recoveryWrapProfile: payload.recoveryWrapProfile,
};
const options = {
  email: 'fixture@example.test', recoverySecret: 'synthetic-current-proof',
  recoveryResetChallengeId: 'synthetic-single-use-challenge', newAuthSecret: proof,
  newRecoverySecret: 'synthetic-replacement-proof', previous, prepared,
};
const initial = Object.freeze({ account: 'fixture-account', epoch: 1, operation: 7 });
let active = initial;
const makeVerifier = () => sdk.forOperation(initial, () => active);
const selected = makeVerifier();
const verify = (expected, candidate, verifyRoot, assertCurrent) => selected.verify({
  expected, candidate, verifyRoot, assertCurrent, policy: 'recovery', rejectionMessage: 'Recovery SDK rejected readback',
});
const phases = [];
const acceptingAdapter = bindRustVaultReadback((encode, phase) => {
  assert.ok(encode(new Uint8Array(READBACK_FRAME_BYTES)) > 0);
  phases.push(phase);
  return true;
}).forOperation(initial, () => active);
const unauthenticated = { ...options, prepared: { ...prepared, verifyCommittedRoot: async () => false } };
await assert.rejects(commitRecoveryReset(unauthenticated, async () => ({ data: { kdfMaterial: candidate } }),
  acceptingAdapter), /could not be confirmed/);
assert.deepEqual(phases, [0, 2]);
let resets = 0;
let reads = 0;
let persisted;
const lostResponse = async (url, body) => {
  if (url.endsWith('/reset')) {
    resets++;
    assert.equal(body.newPassword, proof);
    assert.equal(body.recoveryResetChallengeId, options.recoveryResetChallengeId);
    assert.equal(body.recoverySecret, options.recoverySecret);
    assert.equal(body.newRecoverySecret, options.newRecoverySecret);
    for (const sensitive of [accountKey, newPassword, oldPassword, recoveryKey, replacement]) {
      assert.ok(!Object.values(body).includes(sensitive));
    }
    persisted = structuredClone(candidate);
    throw Object.assign(new Error('Synthetic interrupted commit response'), { isAxiosError: true, code: 'ECONNABORTED' });
  }
  reads++;
  assert.ok(url.endsWith('/unlock'));
  assert.equal(body.recoverySecret, options.newRecoverySecret);
  assert.ok(persisted, 'Readback requires a completed synthetic commit');
  return { data: { kdfMaterial: persisted } };
};
const started = performance.now();
const reconciled = await commitRecoveryReset(options, lostResponse, selected);
const reconciledMs = performance.now() - started;
assert.deepEqual(reconciled, candidate);
assert.equal(resets, 1);
assert.equal(reads, 1);
assert.equal(await verifyOriginalRecoveryKey(newPassword, replacement, reconciled, accountKey), true);

const acknowledged = async () => ({ data: { kdfMaterial: candidate } });
assert.deepEqual(await commitRecoveryReset(options, acknowledged, selected), reconciled);
const mutableSelection = { ...selected };
assert.deepEqual(await commitRecoveryReset(options, async () => {
  mutableSelection.verify = () => assert.fail('Verifier changed after selection');
  return acknowledged();
}, mutableSelection), reconciled);
// Compare a separate rollback-configured run through the incumbent caller.
assert.deepEqual(await commitRecoveryReset(options, acknowledged), reconciled);
const unauthorized = Object.assign(new Error('Synthetic challenge rejection'), { isAxiosError: true, response: { status: 403 } });
let denied = 0;
await assert.rejects(commitRecoveryReset(options, async () => { denied++; throw unauthorized; }, selected), error => error === unauthorized);
assert.equal(denied, 1);

const noProvider = () => assert.fail('Invalid or retired metadata must stop before opening envelopes');
for (const value of [{ ...candidate, keyVersion: candidate.keyVersion + 1 }, { ...candidate, kdfSalt: 'A'.repeat(4096) },
  { ...candidate, rootGeneration: Number.MAX_SAFE_INTEGER + 1 }, { ...candidate, rootGeneration: null }]) {
  await assert.rejects(verify(candidate, value, noProvider, () => {}));
}
const maliciousAccessor = { ...candidate, get keyVersion() { assert.fail('Accessor must never execute'); } };
await assert.rejects(verify(candidate, maliciousAccessor, noProvider, () => {}), /Invalid vault readback field/);

for (const retired of [{ ...initial, epoch: 2 }, { ...initial, operation: 8 }, { ...initial, account: 'other-account' },
  { ...initial, cancelled: true }]) {
  active = retired;
  await assert.rejects(commitRecoveryReset(options, () => assert.fail('Inactive SDK must stop before reset dispatch'), selected),
    /inactive operation/);
  await assert.rejects(verify(candidate, candidate, noProvider, () => {}), /rejected readback/);
  active = initial;
  await assert.rejects(verify(candidate, candidate, async checked => {
    const match = await prepared.verifyCommittedRoot(checked);
    active = retired;
    return match;
  }, () => {}), /rejected readback/);
  active = initial;
}
const controller = new AbortController();
await assert.rejects(commitRecoveryReset({
  ...options, signal: controller.signal, prepared: {
    ...prepared, async verifyCommittedRoot(checked) {
      const match = await prepared.verifyCommittedRoot(checked);
      controller.abort();
      return match;
    },
  },
}, acknowledged, selected), /could not be confirmed/);

const changed = Buffer.from(candidate.vaultKeyWrappedByRecovery, 'base64');
changed[0] ^= 1;
const wrongTag = { ...candidate, vaultKeyWrappedByRecovery: changed.toString('base64') };
await assert.rejects(verify(wrongTag, wrongTag, prepared.verifyCommittedRoot, () => {}), { name: 'OperationError' });
await assert.rejects(verify(candidate, candidate, async () => false, () => {}), /rejected readback/);
const mutable = structuredClone(candidate);
const frozenResult = await verify(candidate, mutable, async checked => {
  mutable.masterWrapProfile.salt = 'changed after metadata admission';
  mutable.vaultKeyWrappedByMaster = '';
  assert.ok(Object.isFrozen(checked) && Object.isFrozen(checked.masterWrapProfile));
  return prepared.verifyCommittedRoot(checked);
}, () => {});
assert.deepEqual(frozenResult, candidate);

// The first operation reaches real AEAD verification and waits while a
// successor uses the same SDK arena. The retired result may not publish.
let reachedProvider;
const authenticated = new Promise(resolve => { reachedProvider = resolve; });
let finishProvider;
const finish = new Promise(resolve => { finishProvider = resolve; });
const first = commitRecoveryReset({
  ...options, prepared: {
    ...prepared, async verifyCommittedRoot(profile) {
      const match = await prepared.verifyCommittedRoot(profile);
      reachedProvider();
      await finish;
      return match;
    },
  },
}, acknowledged, selected);
const rejected = assert.rejects(first, /inactive operation/);
try {
  await Promise.race([authenticated, first]);
  active = { ...initial, operation: initial.operation + 1 };
  const replacementVerifier = sdk.forOperation(active, () => active);
  assert.deepEqual(await commitRecoveryReset(options, acknowledged, replacementVerifier), reconciled);
} finally {
  finishProvider();
}
await rejected;

// Exercise actual HKDF and AES-GCM imports used for item keys. The views
// are retained by instrumentation solely to verify cleanup after settlement.
const root = await unwrapVaultKeyBytesWithMaster(newPassword, reconciled, accountKey);
const importKey = crypto.subtle.importKey.bind(crypto.subtle);
const deriveBits = crypto.subtle.deriveBits.bind(crypto.subtle);
const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
const random = crypto.getRandomValues.bind(crypto);
const observed = [];
let failImport = false;
crypto.subtle.importKey = async (format, data, algorithm, ...rest) => {
  if (format === 'raw' && data instanceof ArrayBuffer) observed.push(new Uint8Array(data));
  if (failImport && algorithm.name === 'AES-GCM') throw new Error('Synthetic AES import failure');
  return importKey(format, data, algorithm, ...rest);
};
crypto.subtle.deriveBits = async (...args) => {
  const result = await deriveBits(...args);
  observed.push(new Uint8Array(result));
  return result;
};
crypto.subtle.encrypt = async (algorithm, key, input) => {
  if (input instanceof ArrayBuffer) observed.push(new Uint8Array(input));
  return encrypt(algorithm, key, input);
};
crypto.subtle.decrypt = async (...args) => {
  const result = await decrypt(...args);
  observed.push(new Uint8Array(result));
  return result;
};
crypto.getRandomValues = value => {
  const result = random(value);
  if (result.byteLength === 32) observed.push(new Uint8Array(result.buffer, result.byteOffset, result.byteLength));
  return result;
};
try {
  const vault = await createVaultItemCryptoContext(root);
  assert.equal(vault.itemKey.extractable, false);
  const reopened = await unwrapVaultItemKeyFromEnvelope(root, vault.envelope);
  const data = await encryptSecretWithKey('synthetic recovered item', vault.itemKey, 'synthetic-item-binding');
  assert.equal(await decryptSecretWithKey(data.ciphertext, data.nonce, reopened, 'synthetic-item-binding'), 'synthetic recovered item');
  failImport = true;
  await assert.rejects(createVaultItemCryptoContext(root), /Synthetic AES import failure/);
  await assert.rejects(unwrapVaultItemKeyFromEnvelope(root, vault.envelope), /Synthetic AES import failure/);
  assert.ok(observed.length >= 10);
  assert.ok(observed.every(bytes => bytes.every(byte => byte === 0)), 'Temporary HKDF/AES bytes must be cleared');
} finally {
  crypto.subtle.importKey = importKey;
  crypto.subtle.deriveBits = deriveBits;
  crypto.subtle.encrypt = encrypt;
  crypto.subtle.decrypt = decrypt;
  crypto.getRandomValues = random;
  root.fill(0);
}

// Metadata-only measurement. This synthetic provider deliberately performs
// no crypto so the samples isolate the binding and transport cost.
const timingScope = { ...active, operation: active.operation + 1 };
const timingVerifier = sdk.forOperation(timingScope, () => timingScope);
const measureMetadata = () => timingVerifier.verify({
  expected: candidate, candidate, policy: 'recovery', verifyRoot: async () => true, assertCurrent: () => {},
  rejectionMessage: 'Synthetic profiling metadata rejected',
});
await measureMetadata();
const metadataSamples = [];
for (let index = 0; index < 11; index++) {
  const began = performance.now();
  await measureMetadata();
  metadataSamples.push(performance.now() - began);
}
metadataSamples.sort((left, right) => left - right);
if (inWorker) {
  sdk.close();
  await assert.rejects(commitRecoveryReset(options, () => assert.fail('Closed worker sent a recovery mutation'), timingVerifier), /worker stopped/);
}
console.log(JSON.stringify({ status: 'passed', binding: inWorker ? 'isolated Node worker thread' : 'direct WASM',
  provider: 'Node Web Crypto and Noble through the existing client', work,
  artifactBytes: artifact.length, sha256: digest, memoryBytes: memory.buffer.byteLength, arenaBytes: arena.length,
  loadMs, reconciledMs, metadataMedianMs: metadataSamples[5], metadataSamples: metadataSamples.length,
  recoveryMutationCalls: resets, readbackCalls: reads, activeCaller: 'commitRecoveryReset',
  cases: ['acknowledged recovery', 'lost commit response', 'release rollback path', 'credential proof', 'denied challenge',
    'invalid metadata', 'retired before dispatch', 'concurrent operation retirement', 'scope change and cancellation', 'failed AEAD tag',
    'host authentication failure despite worker acceptance', 'immutable provider snapshot', 'key import cleanup'] }));
