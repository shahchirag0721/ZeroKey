import assert from 'node:assert/strict';
import { argon2Sync, createCipheriv, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';

const resolver = registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('@/') ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href : specifier, context);
} });
const vault = await import('../src/lib/vaultCrypto.ts');
const kit = await import('../src/lib/recoveryKit.ts');
const backup = await import('../src/lib/vaultBackup.ts');
const { generateAccountKey, normalizeAccountKeyForCrypto } = await import('../src/lib/accountKey.ts');
resolver.deregister();

const [, , operation, fixturePath, resultPath] = process.argv;
const encode = value => Buffer.from(value).toString('base64');
const itemBinding = { vaultId: 'personal-vault', itemId: 'native-sdk-fixture', itemType: 'login', encryptionVersion: 2 };
const aad = vault.buildVaultFieldAad({ ...itemBinding, fieldName: 'password' });
const nativeBindings = ['password', 'notes'].map(fieldName => vault.buildVaultFieldAad({ ...itemBinding, fieldName }));
const nativeText = 'Native → application synthetic field';

function independentLegacyWrap(credentials, key, salt, nonce, profile) {
  const wrapping = argon2Sync('argon2id', {
    message: credentials, nonce: salt, memory: profile.memoryKib, passes: profile.iterations,
    parallelism: profile.parallelism, tagLength: 32,
  });
  try {
    const cipher = createCipheriv('aes-256-gcm', wrapping, nonce);
    return encode(Buffer.concat([cipher.update(key), cipher.final(), cipher.getAuthTag()]));
  } finally { wrapping.fill(0); }
}

if (operation === 'write') {
  const passphrase = '  Synthetic 🗝 "\\\n café  ';
  const protection = '  Test-only Recovery Kit protection 🗝  ';
  const account = generateAccountKey();
  const recovery = vault.generateRecoveryKey();
  const historicalWork = { memoryKib: 1025, iterations: 2, parallelism: 2 };
  const proofWork = { memoryKib: 32768, iterations: 2, parallelism: 1 };
  const current = await vault.createVaultBootstrap(passphrase, recovery, account);
  const root = await vault.unwrapVaultKeyBytesWithMaster(passphrase, current, account);
  try {
    const target = { memoryKib: 66560, iterations: 4, parallelism: 2 };
    const upgrade = await vault.createKdfProfileUpgradePayload(passphrase, current, target, account);
    const upgraded = {
      ...current, ...upgrade, keyVersion: current.keyVersion + 1,
      vaultKeyWrappedByMaster: upgrade.newVaultKeyWrappedByMaster,
      masterWrapNonce: upgrade.newMasterWrapNonce,
    };
    assert.equal(await vault.verifyVaultRootUnchanged(passphrase, current, upgraded, account), true);
    const resetPassphrase = 'Synthetic replacement 🗝 passphrase';
    const resetRecovery = vault.generateRecoveryKey();
    const reset = await vault.prepareRecoveryReset(recovery, resetPassphrase, current, account, resetRecovery);
    const recovered = {
      ...current, kdfAlgorithm: reset.payload.nextKdfAlgorithm, keyVersion: current.keyVersion + 1,
      vaultKeyWrappedByMaster: reset.payload.newVaultKeyWrappedByMaster,
      masterWrapNonce: reset.payload.newMasterWrapNonce,
      vaultKeyWrappedByRecovery: reset.payload.newVaultKeyWrappedByRecovery,
      recoveryWrapNonce: reset.payload.newRecoveryWrapNonce,
      masterWrapProfile: reset.payload.masterWrapProfile, recoveryWrapProfile: reset.payload.recoveryWrapProfile,
    };
    assert.equal(await reset.verifyCommittedRoot(recovered), true);
    const other = await vault.createVaultBootstrap(passphrase, recovery, account, historicalWork);
    const { itemKey, envelope } = await vault.createVaultItemCryptoContext(root);
    const webText = 'Application → native synthetic field';
    const encrypted = await vault.encryptSecretWithKey(webText, itemKey, aad);
    const salt = randomBytes(17);
    const masterNonce = randomBytes(16);
    const recoveryNonce = randomBytes(32);
    const legacy = {
      ...current, rootGeneration: undefined, kdfSalt: encode(salt).replace(/=+$/, ''),
      masterWrapProfile: undefined, recoveryWrapProfile: undefined,
      argon2MemoryKib: historicalWork.memoryKib, argon2Iterations: historicalWork.iterations, argon2Parallelism: historicalWork.parallelism,
      masterWrapNonce: encode(masterNonce).replace(/=+$/, ''),
      recoveryWrapNonce: encode(recoveryNonce).replace(/=+$/, ''),
      vaultKeyWrappedByMaster: independentLegacyWrap(`${passphrase}\u241f${normalizeAccountKeyForCrypto(account)}`, root, salt, masterNonce, historicalWork),
      vaultKeyWrappedByRecovery: independentLegacyWrap(recovery, root, salt, recoveryNonce, historicalWork),
    };
    const proof = await vault.deriveAuthSecret(passphrase, legacy.kdfSalt, proofWork, account);
    const recoveryKit = await kit.createRecoveryKit({ accountKey: account, recoveryKey: recovery }, protection);
    const archivePassphrase = 'Test-only synthetic encrypted archive';
    const archivePayload = JSON.stringify({ format: 'zerokey-vault-export', version: 1, itemCount: 1,
      items: [{ itemType: 'note', title: 'Synthetic archive item', username: '', password: '', url: '', notes: webText }] });
    const archive = await backup.encryptVaultBackup(archivePayload, archivePassphrase);
    archive.iv = ` ${archive.iv}\n`;
    archive.kdf.salt = archive.kdf.salt.replace(/=+$/, '');
    await writeFile(fixturePath, JSON.stringify({ current, legacy, upgraded, recovered, other, passphrase, account, recovery, protection,
      resetPassphrase, resetRecovery,
      proof, proofWork, protectionKit: encode(await recoveryKit.arrayBuffer()), aad, nativeBindings, nativeText, webText, envelope, encrypted,
      archive, archivePassphrase, archivePayload }));
    console.log('Created synthetic current and historical profile, item, password proof and Recovery Kit fixtures.');
  } finally { root.fill(0); }
} else if (operation === 'verify') {
  const fixture = JSON.parse(await readFile(fixturePath, 'utf8'));
  const native = JSON.parse(await readFile(resultPath, 'utf8'));
  const root = await vault.unwrapVaultKeyBytesWithMaster(fixture.passphrase, fixture.current, fixture.account);
  try {
    const key = await vault.unwrapVaultItemKeyFromEnvelope(root, native.envelope);
    for (const [index, field] of native.fields.entries()) {
      assert.equal(await vault.decryptSecretWithKey(field.ciphertext, field.nonce, key, nativeBindings[index]), nativeText);
      await assert.rejects(vault.decryptSecretWithKey(field.ciphertext, field.nonce, key, nativeBindings[1 - index]));
    }
    assert.equal(native.fields.length, 2);
    const restored = await backup.decryptVaultBackup(JSON.stringify(native.archive), fixture.archivePassphrase);
    assert.deepEqual(restored, JSON.parse(fixture.archivePayload).items);
    console.log('PASS: existing application Web Crypto opened two Rust-sealed fields and rejected wrong AAD.');
    console.log('PASS: the application read and validated the Rust-created V1 encrypted archive.');
  } finally { root.fill(0); }
  const generated = native.generated;
  assert.equal(await vault.verifyOriginalRecoveryKey(fixture.passphrase, fixture.recovery, generated.profile, fixture.account), true);
  await assert.rejects(vault.authenticateVaultRecoveryEnvelope('wrong synthetic recovery key', generated.profile));
  const generatedRoot = await vault.unwrapVaultKeyBytesWithMaster(fixture.passphrase, generated.profile, fixture.account);
  try {
    const key = await vault.unwrapVaultItemKeyFromEnvelope(generatedRoot, generated.envelope);
    assert.equal(await vault.decryptSecretWithKey(generated.field.ciphertext, generated.field.nonce, key, nativeBindings[0]), nativeText);
  } finally { generatedRoot.fill(0); }
  console.log('PASS: the application opened both native-generated root envelopes to the same key and decrypted its new item.');
} else {
  throw new Error('Use write or verify with the synthetic fixture and result paths.');
}
