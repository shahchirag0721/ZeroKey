const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');

// Synthetic metadata only. The readback tests authenticate a separate fresh root.
function profiles() {
    const b64 = (length, value) => Buffer.alloc(length, value).toString('base64');
    const unpadded = (length, value) => b64(length, value).replace(/=+$/, '');
    const cost = { memoryKib: 8193, iterations: 2, parallelism: 2 };
    const legacy = {
        kdfAlgorithm: 'argon2id', kdfSalt: unpadded(13, 1), keyVersion: 4, rootGeneration: 1,
        argon2MemoryKib: cost.memoryKib, argon2Iterations: cost.iterations, argon2Parallelism: cost.parallelism,
        vaultKeyWrappedByMaster: b64(48, 2), masterWrapNonce: unpadded(16, 3),
        vaultKeyWrappedByRecovery: b64(48, 4), recoveryWrapNonce: unpadded(32, 5),
    };
    const mixed = {
        ...legacy, keyVersion: 5, vaultKeyWrappedByMaster: b64(48, 6), masterWrapNonce: b64(12, 7),
        masterWrapProfile: { ...cost, version: 1, purpose: 'master', algorithm: 'argon2id', generation: 1, salt: b64(16, 8) },
        recoveryWrapProfile: { ...cost, version: 0, purpose: 'recovery', algorithm: 'argon2id', generation: 0, salt: legacy.kdfSalt },
    };
    const current = {
        ...mixed, kdfAlgorithm: 'argon2id+account-key', keyVersion: 6, rootGeneration: 2,
        vaultKeyWrappedByRecovery: b64(48, 9), recoveryWrapNonce: b64(12, 10),
        recoveryWrapProfile: { ...cost, version: 1, purpose: 'recovery', algorithm: 'argon2id', generation: 1, salt: b64(16, 11) },
    };
    return { legacy, mixed, current };
}

async function profilehistory({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    const { matchesVaultProfileReadback } = await import('../../lib/vaultProfileContract.mjs');
    const reader = await actor('profile-reader');
    const other = await actor('profile-other');
    const status = (user, code) => request(user, 'GET', '/api/auth/kdf/profile/status', code);
    const where = { userId: reader.userId };
    const { legacy, mixed, current } = profiles();
    const stored = profile => ({
        ...profile,
        masterWrapProfile: profile.masterWrapProfile ? JSON.stringify(profile.masterWrapProfile) : null,
        recoveryWrapProfile: profile.recoveryWrapProfile ? JSON.stringify(profile.recoveryWrapProfile) : null,
    });
    const read = async (profile, version) => {
        const previous = await prisma.userKdfMaterial.findUniqueOrThrow({ where });
        const result = await status(reader, 200);
        assert.ok(matchesVaultProfileReadback(profile, result.kdfMaterial));
        assert.equal(result.kdfMaterial.kdfVersion, version);
        assert.equal(result.status.kdfVersion, result.kdfMaterial.kdfVersion);
        assert.equal(result.status.keyVersion, profile.keyVersion);
        assert.equal(result.status.wrapVersion, result.kdfMaterial.wrapVersion);
        assert.deepEqual(result.status.currentWrapProfile, { memoryKib: 8193, iterations: 2, parallelism: 2 });
        assert.deepEqual(await prisma.userKdfMaterial.findUniqueOrThrow({ where }), previous);
        assert.deepEqual(await status(other, 404), { error: 'Vault KDF profile not found.' });
        return result;
    };
    await prisma.userKdfMaterial.create({ data: { ...where, ...stored(legacy) } });
    assert.equal((await read(legacy, 2)).status.reason, 'legacy_wrap_format');
    await prisma.userKdfMaterial.update({ where, data: stored(mixed) });
    await read(mixed, 3);
    await prisma.userKeyEnvelope.create({ data: { ...where, kdfVersion: 2, wrapVersion: 4,
        wrappedRootKeyByUnlock: legacy.vaultKeyWrappedByMaster, unlockWrapNonce: legacy.masterWrapNonce,
        wrappedRootKeyByRecovery: legacy.vaultKeyWrappedByRecovery, recoveryWrapNonce: legacy.recoveryWrapNonce } });
    const envelope = await prisma.userKeyEnvelope.findUniqueOrThrow({ where });
    await prisma.userKdfMaterial.update({ where, data: stored(current) });
    const result = await read(current, 3);
    assert.equal(result.kdfMaterial.wrappedRootKeyByUnlock, current.vaultKeyWrappedByMaster);
    assert.equal(result.kdfMaterial.wrappedRootKeyByRecovery, current.vaultKeyWrappedByRecovery);
    const unknown = { ...current.recoveryWrapProfile, version: 77 };
    const damaged = await prisma.userKdfMaterial.update({ where, data: { recoveryWrapProfile: JSON.stringify(unknown) } });
    assert.deepEqual(await status(reader, 500), { error: 'Server error' });
    assert.deepEqual(await prisma.userKdfMaterial.findUniqueOrThrow({ where }), damaged);
    assert.deepEqual(await prisma.userKeyEnvelope.findUniqueOrThrow({ where }), envelope);
    return { profiles: 3, missingForOtherAccount: 3, unsupportedRejected: 1, recordsPreserved: true };
}

module.exports = { profiles, profilehistory };
