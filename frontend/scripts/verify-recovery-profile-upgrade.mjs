import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomBytes, createCipheriv, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import axios from 'axios';

const sourceDirectory = new URL('../src/', import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/lib/apiBase') {
      return nextResolve('data:text/javascript,export const apiUrl = path => path', context);
    }
    if (specifier.startsWith('@/')) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, sourceDirectory).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const cryptoClient = await import('../src/lib/vaultCrypto.ts');
const { generateAccountKey, normalizeAccountKeyForCrypto } = await import('../src/lib/accountKey.ts');
const accountKey = generateAccountKey();
const initial = { memoryKib: 2048, iterations: 2, parallelism: 1 };
const target = { memoryKib: 4096, iterations: 3, parallelism: 2 };
const passphrase = 'Disposable test passphrase';
const nextPassphrase = 'Disposable replacement passphrase';
const recoveryKey = cryptoClient.generateRecoveryKey();
const salt = randomBytes(16);
const root = randomBytes(32);

async function legacyWrap(secret) {
  const key = await argon2idAsync(secret, salt, { m: initial.memoryKib, t: initial.iterations, p: initial.parallelism, dkLen: 32 });
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const ciphertext = Buffer.concat([cipher.update(root), cipher.final(), cipher.getAuthTag()]);
  return { nonce: nonce.toString('base64'), ciphertext: ciphertext.toString('base64') };
}

const [master, recovery] = await Promise.all([
  legacyWrap(`${passphrase}\u241f${normalizeAccountKeyForCrypto(accountKey)}`),
  legacyWrap(recoveryKey),
]);
const legacy = {
  kdfAlgorithm: 'argon2id+account-key',
  kdfSalt: salt.toString('base64').replace(/=+$/, ''),
  argon2MemoryKib: initial.memoryKib,
  argon2Iterations: initial.iterations,
  argon2Parallelism: initial.parallelism,
  vaultKeyWrappedByMaster: master.ciphertext,
  masterWrapNonce: master.nonce,
  vaultKeyWrappedByRecovery: recovery.ciphertext,
  recoveryWrapNonce: recovery.nonce,
  keyVersion: 1,
};
const unlock = (password, material) => cryptoClient.unwrapVaultKeyBytesWithMaster(password, material, accountKey);
const recoveredMaterial = (material, reset) => ({
  ...material,
  vaultKeyWrappedByMaster: reset.newVaultKeyWrappedByMaster,
  masterWrapNonce: reset.newMasterWrapNonce,
  ...(reset.masterWrapProfile && { masterWrapProfile: reset.masterWrapProfile }),
});
const verifyRecovery = async (material) => {
  const reset = await cryptoClient.createRecoveryResetPayload(recoveryKey, nextPassphrase, material, accountKey);
  assert.ok(timingSafeEqual(await unlock(nextPassphrase, recoveredMaterial(material, reset)), root));
};

assert.ok(timingSafeEqual(await unlock(passphrase, legacy), root));
await verifyRecovery(legacy);

const upgrade = await cryptoClient.createKdfProfileUpgradePayload(passphrase, legacy, target, accountKey);
const upgraded = {
  ...recoveredMaterial(legacy, upgrade),
  argon2MemoryKib: upgrade.argon2MemoryKib,
  argon2Iterations: upgrade.argon2Iterations,
  argon2Parallelism: upgrade.argon2Parallelism,
  ...(upgrade.recoveryWrapProfile && { recoveryWrapProfile: upgrade.recoveryWrapProfile }),
  keyVersion: 2,
  rootGeneration: 1,
};
assert.ok(timingSafeEqual(await unlock(passphrase, upgraded), root));
await assert.doesNotReject(() => verifyRecovery(upgraded), 'original recovery must survive a real KDF change');

const repeated = await cryptoClient.createKdfProfileUpgradePayload(passphrase, upgraded,
  { memoryKib: 6144, iterations: 4, parallelism: 2 }, accountKey);
const upgradedAgain = {
  ...recoveredMaterial(upgraded, repeated),
  recoveryWrapProfile: repeated.recoveryWrapProfile,
  argon2MemoryKib: repeated.argon2MemoryKib,
  argon2Iterations: repeated.argon2Iterations,
  argon2Parallelism: repeated.argon2Parallelism,
  keyVersion: 3,
};
assert.deepEqual(repeated.recoveryWrapProfile, upgraded.recoveryWrapProfile);
await verifyRecovery(upgradedAgain);
await assert.rejects(cryptoClient.createKdfProfileUpgradePayload(passphrase, upgradedAgain, initial, accountKey), /weaker/);
const changedPassword = await cryptoClient.createMasterRotationPayload(passphrase, nextPassphrase, upgradedAgain, accountKey);
const rotatedPasswordMaterial = recoveredMaterial(upgradedAgain, changedPassword);
assert.ok(timingSafeEqual(await unlock(nextPassphrase, rotatedPasswordMaterial), root));
await assert.rejects(unlock(passphrase, rotatedPasswordMaterial));

const newAccount = await cryptoClient.createVaultBootstrap(passphrase, recoveryKey, accountKey, initial);
const newRoot = await unlock(passphrase, newAccount);
assert.equal(new Set([newAccount.kdfSalt, newAccount.masterWrapProfile.salt, newAccount.recoveryWrapProfile.salt]).size, 3);
const reset = await cryptoClient.createRecoveryResetPayload(recoveryKey, nextPassphrase, newAccount, accountKey);
assert.ok(timingSafeEqual(await unlock(nextPassphrase, recoveredMaterial(newAccount, reset)), newRoot));
await assert.rejects(cryptoClient.createRecoveryResetPayload('wrong recovery credential', nextPassphrase, newAccount, accountKey));
await assert.rejects(cryptoClient.unwrapVaultKeyBytesWithMaster(passphrase, newAccount));
await assert.rejects(unlock(passphrase, { ...newAccount, recoveryWrapProfile: undefined }), /profile/);
await assert.rejects(unlock(passphrase, { ...newAccount, masterWrapProfile: { ...newAccount.masterWrapProfile, version: 9 } }), /profile/);
await assert.rejects(unlock(passphrase, { ...newAccount, rootGeneration: 2 }));
await assert.rejects(unlock(passphrase, { ...newAccount, kdfSalt: randomBytes(16).toString('base64') }));
await assert.rejects(unlock(passphrase, { ...newAccount, masterWrapNonce: randomBytes(12).toString('base64') }));
await assert.rejects(unlock(passphrase, { ...newAccount, vaultKeyWrappedByMaster: randomBytes(48).toString('base64') }));

const context = newAccount.masterWrapProfile;
const sameKdfInput = JSON.stringify([passphrase, normalizeAccountKeyForCrypto(accountKey)]);
const authProof = await cryptoClient.deriveAuthSecret(sameKdfInput, context.salt, context);
const authKey = await crypto.subtle.importKey('raw', Buffer.from(authProof, 'base64'), 'AES-GCM', false, ['decrypt']);
const aad = new TextEncoder().encode(JSON.stringify([
  'zerokey:root-key-wrap', 1, 'master', 'argon2id', 19, 32, 'aes-256-gcm', context.salt, context.memoryKib,
  context.iterations, context.parallelism, context.generation, 1, newAccount.kdfSalt, 'argon2id+account-key',
]));
await assert.rejects(crypto.subtle.decrypt({
  name: 'AES-GCM', iv: Buffer.from(newAccount.masterWrapNonce, 'base64'), additionalData: aad,
}, authKey, Buffer.from(newAccount.vaultKeyWrappedByMaster, 'base64')));

const itemId = 'synthetic-rotation-fixture';
const item = await cryptoClient.createVaultItemCryptoContext(newRoot);
const fieldAad = cryptoClient.buildVaultFieldAad({
  vaultId: cryptoClient.PERSONAL_VAULT_BINDING_ID, itemId, itemType: 'login', fieldName: 'passwordEncrypted', encryptionVersion: 2,
});
const originalField = await cryptoClient.encryptSecretWithKey('synthetic item value', item.itemKey, fieldAad);
const rootRotation = await cryptoClient.createVaultRootKeyRotationPayload({
  currentMasterPassword: passphrase, recoveryKey, accountKey, material: newAccount,
  vaultItemEnvelopes: [{ ...item.envelope, vaultItemId: itemId }],
});
const newGeneration = {
  ...recoveredMaterial(newAccount, rootRotation),
  rootGeneration: 2, keyVersion: 2,
  recoveryWrapProfile: rootRotation.recoveryWrapProfile,
  vaultKeyWrappedByRecovery: rootRotation.newVaultKeyWrappedByRecovery,
  recoveryWrapNonce: rootRotation.newRecoveryWrapNonce,
};
const rotatedRoot = await unlock(passphrase, newGeneration);
assert.ok(!timingSafeEqual(newRoot, rotatedRoot));
const afterRotation = await cryptoClient.createRecoveryResetPayload(recoveryKey, nextPassphrase, newGeneration, accountKey);
assert.ok(timingSafeEqual(await unlock(nextPassphrase, recoveredMaterial(newGeneration, afterRotation)), rotatedRoot));
const rotatedItem = await cryptoClient.unwrapVaultItemKeyFromEnvelope(rotatedRoot, rootRotation.vaultItemEnvelopeUpdates[0]);
assert.equal(await cryptoClient.decryptSecretWithKey(originalField.ciphertext, originalField.nonce, rotatedItem, fieldAad), 'synthetic item value');
await assert.rejects(cryptoClient.unwrapVaultItemKeyFromEnvelope(newRoot, rootRotation.vaultItemEnvelopeUpdates[0]));

function makeTestStorage() {
  const entries = new Map();
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  };
}
globalThis.localStorage = makeTestStorage();
globalThis.sessionStorage = makeTestStorage();
globalThis.window = { localStorage, sessionStorage, document: { cookie: 'zk_csrf=fixture' } };
const quickPin = await import('../src/lib/quickUnlockPin.ts');
const pinPayload = await quickPin.createQuickUnlockPayload('1357', rotatedRoot, 2);
assert.ok(timingSafeEqual(await quickPin.unwrapVaultKeyBytesWithQuickPin('1357', pinPayload), rotatedRoot));
await assert.rejects(quickPin.unwrapVaultKeyBytesWithQuickPin('1357', { ...pinPayload, rootGeneration: 1 }));

const { upgradeKdfProfile } = await import('../src/lib/kdfUpgrade.ts');
const { invalidateAuthSessionChecks } = await import('../src/lib/authToken.ts');
const [, , sdkArtifact, sdkDigest] = process.argv;
const startingScope = Object.freeze({ account: 'synthetic-kdf-account', epoch: 1, operation: 1 });
let activeScope = startingScope;
let sdk;
const sdkWorker = process.argv.includes('--worker');
if (sdkArtifact) {
  const artifact = new Uint8Array(await readFile(sdkArtifact));
  if (sdkWorker) {
    const { Worker } = await import('node:worker_threads');
    const { connectRustReadbackWorker } = await import('../src/lib/crypto/rustReadbackWorkerClient.ts');
    const worker = new Worker(new URL('./fixtures/rust-readback-node-worker.mjs', import.meta.url));
    worker.unref();
    sdk = await connectRustReadbackWorker(worker, artifact, sdkDigest);
  } else {
    const { loadRustRecoveryReadback } = await import('../src/lib/crypto/rustRecoveryReadback.ts');
    sdk = await loadRustRecoveryReadback(artifact, sdkDigest);
  }
}
const invokeUpgrade = signal => upgradeKdfProfile(passphrase, accountKey, signal, sdk?.forOperation(startingScope, () => activeScope));
const originalAdapter = axios.defaults.adapter;
let storedServerProfile = legacy;
let commitBeforeDisconnect = false;
let onCommit;
let reads = 0;
let commits = 0;
const fixtureReply = (config, data) => ({ config, data, status: 200, statusText: 'OK', headers: {} });
axios.defaults.adapter = async config => {
  if (config.url === '/api/auth/kdf/profile/status') {
    reads++;
    return fixtureReply(config, { kdfMaterial: storedServerProfile,
      kdfUpgrade: { required: true, targetArgonProfileVersion: 2, targetWrapProfile: target } });
  }
  assert.equal(config.url, '/api/auth/kdf/profile/upgrade');
  commits++;
  const submitted = JSON.parse(config.data);
  assert.deepEqual(Object.keys(submitted).sort(), [
    'currentPassword', 'expectedKeyVersion', 'expectedRootGeneration', 'masterWrapProfile',
    'newMasterWrapNonce', 'newVaultKeyWrappedByMaster', 'targetArgonProfileVersion',
  ]);
  assert.ok(!Object.values(submitted).includes(passphrase) && !Object.values(submitted).includes(accountKey));
  if (commitBeforeDisconnect) {
    storedServerProfile = {
      ...recoveredMaterial(legacy, submitted), keyVersion: 2, rootGeneration: 1,
      recoveryWrapProfile: upgrade.recoveryWrapProfile,
      argon2MemoryKib: target.memoryKib, argon2Iterations: target.iterations, argon2Parallelism: target.parallelism,
    };
  }
  onCommit?.();
  throw new Error('Synthetic response interruption');
};
try {
  cryptoClient.storeVaultKdfMaterial(legacy);
  await assert.rejects(invokeUpgrade(), /did not pass vault verification/);
  assert.equal(cryptoClient.getStoredVaultKdfMaterial().keyVersion, 1);
  commitBeforeDisconnect = true;
  commits = 0;
  reads = 0;
  const started = performance.now();
  assert.equal(await invokeUpgrade(), true);
  const elapsed = performance.now() - started;
  assert.equal(commits, 1);
  assert.equal(reads, 2, 'Read the initial profile and reconcile the lost response once');
  assert.equal(cryptoClient.getStoredVaultKdfMaterial().keyVersion, 2);
  await verifyRecovery(cryptoClient.getStoredVaultKdfMaterial());
  if (sdk) {
    const vaultItem = await cryptoClient.createVaultItemCryptoContext(root);
    const value = await cryptoClient.encryptSecretWithKey('synthetic legacy item', vaultItem.itemKey);
    const reopened = await unlock(passphrase, cryptoClient.getStoredVaultKdfMaterial());
    try {
      const itemKey = await cryptoClient.unwrapVaultItemKeyFromEnvelope(reopened, vaultItem.envelope);
      assert.equal(await cryptoClient.decryptSecretWithKey(value.ciphertext, value.nonce, itemKey), 'synthetic legacy item');
    } finally {
      reopened.fill(0);
    }

    // A retired SDK selection must stop before even reading the KDF status.
    const retired = sdk.forOperation(startingScope, () => activeScope);
    activeScope = { ...startingScope, operation: 2 };
    reads = 0;
    commits = 0;
    await assert.rejects(upgradeKdfProfile(passphrase, accountKey, undefined, retired), /inactive operation/);
    assert.deepEqual([reads, commits], [0, 0]);
    activeScope = startingScope;

    for (const change of [
      profile => ({ ...profile, rootGeneration: undefined }),
      profile => ({ ...profile, vaultKeyWrappedByMaster: randomBytes(48).toString('base64') }),
    ]) {
      storedServerProfile = legacy;
      cryptoClient.storeVaultKdfMaterial(legacy);
      onCommit = () => { storedServerProfile = change(storedServerProfile); };
      await assert.rejects(invokeUpgrade(), /did not pass vault verification/);
      assert.equal(cryptoClient.getStoredVaultKdfMaterial().keyVersion, 1);
    }
    // Scope retirement between commit and delivery also prevents readback.
    storedServerProfile = legacy;
    reads = 0;
    commits = 0;
    onCommit = () => { activeScope = { ...startingScope, operation: 2 }; };
    await assert.rejects(invokeUpgrade(), /inactive operation/);
    assert.deepEqual([reads, commits], [1, 1]);
    assert.equal(cryptoClient.getStoredVaultKdfMaterial().keyVersion, 1);
    activeScope = startingScope;
    console.log(JSON.stringify({ verifier: 'Rust WASM exact readback', binding: sdkWorker ? 'isolated Node worker thread' : 'direct WASM',
      interruptedUpgradeMs: elapsed,
      oneCommit: true, oneReconciliation: true, recoveryAndItemReopen: true, inactiveOperationRetired: true }));
  }
  for (const retire of ['account', 'page']) {
    const controller = new AbortController();
    storedServerProfile = legacy;
    cryptoClient.storeVaultKdfMaterial(legacy);
    reads = 0;
    onCommit = retire === 'account' ? invalidateAuthSessionChecks : () => controller.abort();
    await assert.rejects(invokeUpgrade(controller.signal), /Sign in again/);
    assert.equal(storedServerProfile.keyVersion, 2, 'The application must not roll back a committed server change');
    assert.equal(reads, 1, 'A retired scope must not issue a readback');
    assert.equal(cryptoClient.getStoredVaultKdfMaterial().keyVersion, 1, 'A retired scope must not install profile material');
  }
} finally {
  axios.defaults.adapter = originalAdapter;
  sdk?.close?.();
}

console.log('PASS: browser crypto preserves recovery across repeated upgrades, credential changes, and root/item rewrapping.');
