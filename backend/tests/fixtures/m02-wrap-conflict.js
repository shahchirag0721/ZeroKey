const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { assertScenarioTarget } = require('./m02-target');
const { profiles } = require('./m02-profile-readback');
const { generateSecret } = require('../../lib/secretSecurity');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../../lib/secretHash');

// Independent synthetic accounts. A separate migration advances the envelope
// during preflight without changing the KDF material or the password verifier.
module.exports = async function wrapconflict({ actor, grant, prisma, request }) {
    await assertScenarioTarget(prisma);
    const bytes = n => randomBytes(n).toString('base64');
    const replacement = previous => ({ ...previous, salt: bytes(16), generation: previous.generation + 1 });
    const currentPassword = generateSecret();
    const recoverySecret = generateSecret();
    const passwordHash = await hashAuthVerifier(currentPassword);
    const recoveryHash = await hashRecoveryVerifier(recoverySecret);
    const failures = [];
    for (const [path, action] of [
        ['recovery/reset', null],
        ['master-key/rotate', 'rotate_master_key'],
        ['vault-root-key/rotate', 'rotate_vault_root_key'],
    ]) {
        const label = 'wrap-' + path.split('/')[0];
        const owner = await actor(label);
        const where = { userId: owner.userId };
        const { current } = profiles();
        await prisma.user.update({ where: { id: owner.userId }, data: { passwordHash, recoveryHash } });
        const before = await prisma.userKdfMaterial.create({ data: {
            ...where, ...current, masterWrapProfile: JSON.stringify(current.masterWrapProfile),
            recoveryWrapProfile: JSON.stringify(current.recoveryWrapProfile),
        } });
        await prisma.userKeyEnvelope.create({ data: {
            ...where, kdfVersion: 3, argonProfileVersion: 1, wrapVersion: current.keyVersion,
            wrappedRootKeyByUnlock: current.vaultKeyWrappedByMaster, unlockWrapNonce: current.masterWrapNonce,
            wrappedRootKeyByRecovery: current.vaultKeyWrappedByRecovery, recoveryWrapNonce: current.recoveryWrapNonce,
        } });
        const recovery = action === null;
        const root = action === 'rotate_vault_root_key';
        const client = recovery ? { headers: { 'content-type': 'application/json', 'x-device-id': label + '-reset' } } : owner;
        const proof = { email: label + '@example.test', recoverySecret };
        const challengeId = recovery
            ? (await request(client, 'POST', '/api/auth/recovery/unlock', 200, proof)).recoveryResetChallengeId
            : undefined;
        const body = {
            ...(recovery ? { ...proof, recoveryResetChallengeId: challengeId } : { currentPassword }),
            expectedKeyVersion: current.keyVersion, expectedRootGeneration: current.rootGeneration,
            newMasterWrapNonce: bytes(12), newVaultKeyWrappedByMaster: bytes(48),
            masterWrapProfile: replacement(current.masterWrapProfile),
            ...(root ? {
                newRecoveryWrapNonce: bytes(12), newVaultKeyWrappedByRecovery: bytes(48),
                recoveryWrapProfile: replacement(current.recoveryWrapProfile), vaultItemEnvelopeUpdates: [],
            } : { newPassword: generateSecret() }),
        };
        const apply = async code => {
            if (action) await grant(owner, action);
            return request(client, 'POST', '/api/auth/' + path, code, body);
        };
        const challenge = () => prisma.loginTwoFactorChallenge.findUniqueOrThrow({ where: { id: challengeId } });
        const original = recovery ? await challenge() : null;
        const session = () => prisma.userSession.findUniqueOrThrow({ where: { id: owner.sessionId } });
        const table = recovery ? prisma.loginTwoFactorChallenge : prisma.user;
        const read = table.findUnique;
        let intervening;
        table.findUnique = async args => {
            const result = await read.call(table, args);
            const captured = recovery ? args.where?.id === challengeId :
                args.where?.id === owner.userId && args.include?.kdfMaterial && args.include.keyEnvelope;
            if (captured && !intervening) {
                intervening = await prisma.userKeyEnvelope.update({ where, data: { argonProfileVersion: 3, wrapVersion: 11 } });
            }
            return result;
        };
        try {
            const denied = await apply(409);
            assert.deepEqual(Object.keys(denied), ['error']);
            assert.ok(denied.error);
        } catch (error) {
            if (!intervening || error.code !== 'ERR_ASSERTION' || error.actual !== 200 || error.expected !== 409) throw error;
            failures.push(path);
            continue;
        } finally {
            table.findUnique = read;
        }
        assert.ok(intervening);
        assert.deepEqual(await prisma.userKeyEnvelope.findUniqueOrThrow({ where }), intervening);
        assert.deepEqual(await prisma.userKdfMaterial.findUniqueOrThrow({ where }), before);
        const account = await prisma.user.findUniqueOrThrow({ where: { id: owner.userId } });
        assert.ok(account.passwordHash === passwordHash && account.recoveryHash === recoveryHash);
        assert.equal((await session()).revokedAt, null);
        if (recovery) assert.deepEqual(await challenge(), original);

        // A new preflight observes the migration and must preserve its version.
        const result = await apply(200);
        assert.equal(result.kdfMaterial.keyVersion, current.keyVersion + 1);
        assert.equal(result.kdfMaterial.rootGeneration, current.rootGeneration + Number(root));
        const stored = await prisma.userKeyEnvelope.findUniqueOrThrow({ where });
        assert.equal(stored.argonProfileVersion, intervening.argonProfileVersion);
        assert.equal(stored.wrapVersion, intervening.wrapVersion + 1);
        assert.equal(stored.wrappedRootKeyByUnlock, body.newVaultKeyWrappedByMaster);
        assert.equal(stored.wrappedRootKeyByRecovery, root ? body.newVaultKeyWrappedByRecovery : current.vaultKeyWrappedByRecovery);
        assert.equal(Boolean((await session()).revokedAt), recovery);
        if (recovery) assert.ok((await challenge()).consumedAt);
    }
    if (failures.length) console.error('Unexpected stale commits', failures);
    assert.deepEqual(failures, []);
    return { staleRejected: 3, migrationPreserved: 3, freshCommits: 3, challengePreservedThenConsumed: true };
};
