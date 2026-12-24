const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { assertScenarioTarget } = require('./m02-target');
const { profiles } = require('./m02-profile-readback');
const { hashAuthVerifier } = require('../../lib/secretHash');
const { generateSecret } = require('../../lib/secretSecurity');

// Exercise conditional writes with disposable metadata only. The separate
// website case authenticates actual ciphertext on the client.
module.exports = async function profileconflict({ actor, grant, prisma, request }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('profile-commit');
    const where = { userId: owner.userId };
    const currentPassword = generateSecret();
    const passwordHash = await hashAuthVerifier(currentPassword);
    await prisma.user.update({ where: { id: owner.userId }, data: { passwordHash } });
    const { legacy } = profiles();
    await prisma.userKdfMaterial.create({ data: { ...where, ...legacy } });
    const envelope = {
        wrappedRootKeyByUnlock: legacy.vaultKeyWrappedByMaster, unlockWrapNonce: legacy.masterWrapNonce,
        wrappedRootKeyByRecovery: legacy.vaultKeyWrappedByRecovery, recoveryWrapNonce: legacy.recoveryWrapNonce,
        wrapVersion: legacy.keyVersion, argonProfileVersion: 1,
    };
    await prisma.userKeyEnvelope.create({ data: { ...where, ...envelope } });
    const status = () => request(owner, 'GET', '/api/auth/kdf/profile/status', 200);
    const { kdfUpgrade: hint } = await status();
    assert.equal(hint.reason, 'legacy_wrap_format');
    const bytes = n => randomBytes(n).toString('base64');
    const body = {
        currentPassword, expectedKeyVersion: legacy.keyVersion, expectedRootGeneration: legacy.rootGeneration,
        targetArgonProfileVersion: hint.targetArgonProfileVersion,
        newVaultKeyWrappedByMaster: bytes(48), newMasterWrapNonce: bytes(12),
        masterWrapProfile: { ...hint.targetWrapProfile, version: 1, purpose: 'master',
            generation: 1, algorithm: 'argon2id', salt: bytes(16) },
    };
    const apply = code => request(owner, 'POST', '/api/auth/kdf/profile/upgrade', code, body);
    const authorize = () => grant(owner, 'upgrade_kdf_profile');
    const material = () => prisma.userKdfMaterial.findUniqueOrThrow({ where });
    const readEnvelope = () => prisma.userKeyEnvelope.findUniqueOrThrow({ where });
    const table = prisma.user;
    const read = table.findUnique;
    const attempts = [
        { argonProfileVersion: hint.targetArgonProfileVersion + 1 },
        { wrappedRootKeyByRecovery: bytes(48), recoveryWrapNonce: bytes(12) },
        { wrapVersion: legacy.keyVersion + 1 },
        { vaultKeyWrappedByRecovery: bytes(48), recoveryWrapNonce: bytes(12) },
    ];
    for (const change of attempts) {
        const changesMaterial = Object.hasOwn(change, 'vaultKeyWrappedByRecovery');
        const beforeMaterial = await material();
        const beforeEnvelope = await readEnvelope();
        const changedTable = changesMaterial ? prisma.userKdfMaterial : prisma.userKeyEnvelope;
        await authorize();
        let intervening;
        // A separate write lands after preflight has taken its snapshot, before
        // the handler acquires the account lock. The key version stays the same.
        table.findUnique = async args => {
            const result = await read.call(table, args);
            if (!intervening && args.where?.id === owner.userId &&
                args.include?.kdfMaterial === true && args.include.keyEnvelope === true) {
                intervening = await changedTable.update({ where, data: change });
            }
            return result;
        };
        try {
            const response = await apply(409);
            assert.equal(response.error, 'Vault cryptographic state changed. Reload before trying again.');
        } finally {
            table.findUnique = read;
        }
        assert.ok(intervening);
        assert.deepEqual(await readEnvelope(), changesMaterial ? beforeEnvelope : intervening);
        assert.deepEqual(await material(), changesMaterial ? intervening : beforeMaterial);
        await changedTable.update({ where, data: changesMaterial ? legacy : envelope });
    }
    await authorize();
    const updated = await apply(200);
    assert.equal(updated.upgraded, true);
    const saved = await material();
    const committed = await readEnvelope();
    assert.equal(saved.keyVersion, legacy.keyVersion + 1);
    assert.equal(committed.wrapVersion, legacy.keyVersion + 1);
    assert.equal(committed.wrappedRootKeyByRecovery, legacy.vaultKeyWrappedByRecovery);
    assert.equal(committed.recoveryWrapNonce, legacy.recoveryWrapNonce);
    assert.equal(committed.argonProfileVersion, hint.targetArgonProfileVersion);
    await authorize();
    await apply(409);
    assert.deepEqual(await readEnvelope(), committed);
    assert.deepEqual(await material(), saved);
    const after = await status();
    assert.equal(after.status.needsUpgrade, false);
    assert.equal(after.status.keyVersion, saved.keyVersion);
    return { interveningWritesPreserved: attempts.length, committed: 1, staleRejected: 1 };
};
