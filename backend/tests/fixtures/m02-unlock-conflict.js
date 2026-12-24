const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { assertScenarioTarget } = require('./m02-target');
const { profiles } = require('./m02-profile-readback');
const { generateSecret } = require('../../lib/secretSecurity');
const { hashRecoveryVerifier, verifyRecoveryVerifier, isArgon2Hash } = require('../../lib/secretHash');

module.exports = async function unlockconflict({ actor, prisma, request }) {
    await assertScenarioTarget(prisma);
    const recoverySecret = generateSecret();
    const recoveryHash = await hashRecoveryVerifier(recoverySecret);
    const replacement = await hashRecoveryVerifier(generateSecret());
    const failures = [];
    for (const mode of ['migration', 'credential', 'profile']) {
        const label = 'unlock-' + mode;
        const owner = await actor(label);
        const where = { userId: owner.userId };
        const email = label + '@example.test';
        const client = { headers: { 'content-type': 'application/json', 'x-device-id': label + '-new' } };
        const account = { id: owner.userId };
        const { legacy } = profiles();
        const historical = mode === 'migration';
        const initial = historical ? await bcrypt.hash(recoverySecret, 4) : recoveryHash;
        await prisma.user.update({ where: account, data: { recoveryHash: initial } });
        await prisma.userKdfMaterial.create({ data: { ...where, ...legacy } });
        const invoke = code => request(client, 'POST', '/api/auth/recovery/unlock', code, { email, recoverySecret });
        const pending = () => prisma.loginTwoFactorChallenge.count({ where: { ...where, purpose: 'recovery_reset' } });
        if (historical) {
            const result = await invoke(200);
            assert.ok(result.recoveryResetChallengeId);
            assert.equal(await pending(), 1);
            const saved = await prisma.user.findUniqueOrThrow({ where: account });
            assert.ok(isArgon2Hash(saved.recoveryHash) && await verifyRecoveryVerifier(recoverySecret, saved.recoveryHash));
            continue;
        }

        const table = prisma.user;
        const read = table.findMany;
        let intervened = false;
        table.findMany = async args => {
            const result = await read.call(table, args);
            if (!intervened && result[0]?.id === owner.userId && args.include?.kdfMaterial && args.include.keyEnvelope) {
                intervened = true;
                if (mode === 'credential') {
                    await prisma.user.update({ where: account, data: { recoveryHash: replacement } });
                } else {
                    await prisma.userKdfMaterial.update({ where, data: { keyVersion: { increment: 1 } } });
                }
            }
            return result;
        };
        try {
            const result = await invoke(400);
            assert.equal(result.error, 'Invalid recovery credentials');
            assert.ok(!result.recoveryResetChallengeId && !result.kdfMaterial);
        } catch (error) {
            if (!intervened || error.code !== 'ERR_ASSERTION' || error.actual !== 200 || error.expected !== 400) throw error;
            failures.push(mode);
        } finally {
            table.findMany = read;
        }
        assert.ok(intervened);
        if (!failures.includes(mode)) assert.equal(await pending(), 0);
        const latest = await prisma.user.findUniqueOrThrow({ where: account, include: { kdfMaterial: true } });
        assert.ok(latest.recoveryHash === (mode === 'credential' ? replacement : initial));
        assert.equal(latest.kdfMaterial.keyVersion, legacy.keyVersion + Number(mode === 'profile'));
    }
    if (failures.length) console.error('Unexpected challenge after state changed', failures);
    assert.deepEqual(failures, []);
    return { historicalRehash: true, staleUnlocksRejected: 2, staleChallenges: 0 };
};
