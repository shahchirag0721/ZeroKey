const assert = require('node:assert/strict');
const { validateKdfMaterial } = require('../lib/security');
const { assertKdfUpgradeReadback, VaultCryptographicConflict } = require('../lib/vaultRootProfiles');
const { matchesVaultProfileReadback, parseRootWrapProfile } = require('../lib/vaultProfileContract.mjs');

const encoded = (size, fill) => Buffer.alloc(size, fill).toString('base64');
const previous = {
    kdfSalt: encoded(16, 1).replace(/=+$/, ''), kdfAlgorithm: 'argon2id',
    argon2MemoryKib: 8193, argon2Iterations: 2, argon2Parallelism: 2,
    vaultKeyWrappedByMaster: encoded(48, 2), masterWrapNonce: encoded(16, 3),
    vaultKeyWrappedByRecovery: encoded(48, 4), recoveryWrapNonce: encoded(16, 5),
    keyVersion: 1, rootGeneration: 1,
};
assert.equal(validateKdfMaterial(previous).ok, true);
for (const invalid of [{ argon2MemoryKib: 262145 }, { argon2Iterations: 7 }, { argon2Parallelism: 5 },
    { keyVersion: Number.MAX_SAFE_INTEGER + 1 }, { vaultKeyWrappedByRecovery: encoded(49, 4) },
    { masterWrapNonce: encoded(33, 4) }, { kdfSalt: encoded(7, 4) }]) {
    assert.equal(validateKdfMaterial({ ...previous, ...invalid }).ok, false);
}

const upgraded = { ...previous, keyVersion: 2, argon2MemoryKib: 66560, argon2Iterations: 4,
    vaultKeyWrappedByMaster: encoded(48, 6), masterWrapNonce: encoded(12, 7),
    masterWrapProfile: JSON.stringify({ version: 1, generation: 1, algorithm: 'argon2id', purpose: 'master',
        salt: encoded(16, 8), memoryKib: 66560, iterations: 4, parallelism: 2 }),
    recoveryWrapProfile: JSON.stringify({ version: 0, generation: 0, algorithm: 'argon2id', purpose: 'recovery',
        salt: previous.kdfSalt, memoryKib: 8193, iterations: 2, parallelism: 2 }),
};
const envelope = { kdfVersion: 3, wrapVersion: 2, migrationState: 'active', argonProfileVersion: 2,
    wrappedRootKeyByUnlock: upgraded.vaultKeyWrappedByMaster,
    unlockWrapNonce: upgraded.masterWrapNonce, wrappedRootKeyByRecovery: upgraded.vaultKeyWrappedByRecovery,
    recoveryWrapNonce: upgraded.recoveryWrapNonce };
const prepared = { master: JSON.parse(upgraded.masterWrapProfile), recovery: JSON.parse(upgraded.recoveryWrapProfile),
    masterCiphertext: upgraded.vaultKeyWrappedByMaster, masterNonce: upgraded.masterWrapNonce, envelopeData: envelope };
assert.equal(parseRootWrapProfile({ ...prepared.master, purpose: 'item' }, 'item'), null);
assert.equal(parseRootWrapProfile({ ...prepared.master, algorithm: 'ml-kem-768' }, 'master'), null);
assert.equal(parseRootWrapProfile(prepared.recovery, 'recovery'), null);
const profileMaterial = { ...upgraded, masterWrapProfile: prepared.master, recoveryWrapProfile: prepared.recovery };
assert.equal(matchesVaultProfileReadback(profileMaterial, profileMaterial), true);
assert.equal(matchesVaultProfileReadback(profileMaterial, { ...profileMaterial, argon2Iterations: 3 }), false);
const omittedGeneration = { ...previous, rootGeneration: undefined };
assert.equal(matchesVaultProfileReadback(previous, omittedGeneration), false);
assert.equal(matchesVaultProfileReadback(previous, omittedGeneration, { legacyGeneration: true }), true);
assert.equal(matchesVaultProfileReadback(profileMaterial, { ...profileMaterial, rootGeneration: undefined }, { legacyGeneration: true }), false);
assert.doesNotThrow(() => assertKdfUpgradeReadback(previous, upgraded, envelope, prepared));
const changedMaster = { ...upgraded, vaultKeyWrappedByMaster: encoded(48, 32), masterWrapNonce: encoded(12, 33) };
const changedMirror = { ...envelope, wrappedRootKeyByUnlock: changedMaster.vaultKeyWrappedByMaster,
    unlockWrapNonce: changedMaster.masterWrapNonce };
assert.throws(() => assertKdfUpgradeReadback(previous, changedMaster, changedMirror, prepared), VaultCryptographicConflict);
for (const inconsistent of [{ rootGeneration: 2 }, { keyVersion: 1 }, { kdfSalt: encoded(16, 10) },
    { kdfAlgorithm: 'argon2id+account-key' }, { recoveryWrapNonce: encoded(16, 11) }]) {
    assert.throws(() => assertKdfUpgradeReadback(previous, { ...upgraded, ...inconsistent }, envelope, prepared), VaultCryptographicConflict);
}
for (const inconsistent of [{ kdfVersion: 4 }, { wrapVersion: 3 }, { migrationState: 'unexpected' }, { argonProfileVersion: 1 }]) {
    assert.throws(() => assertKdfUpgradeReadback(previous, upgraded, { ...envelope, ...inconsistent }, prepared), VaultCryptographicConflict);
}
for (const field of ['master', 'recovery']) {
    const differentProfile = { ...prepared[field], salt: encoded(16, 31) };
    const changed = { ...upgraded, [`${field}WrapProfile`]: JSON.stringify(differentProfile) };
    assert.throws(() => assertKdfUpgradeReadback(previous, changed, envelope, prepared), VaultCryptographicConflict);
}
console.log('PASS: registration envelope bounds preserve the legacy profile and the migration readback rejects inconsistent committed state.');
