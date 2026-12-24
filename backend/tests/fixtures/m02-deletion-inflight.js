const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { assertScenarioTarget } = require('./m02-target');
const { generateBase32Secret, encryptTwoFactorSecret } = require('../../lib/twoFactor');
const { generateSecret } = require('../../lib/secretSecurity');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../../lib/secretHash');
const { ACCOUNT_DELETION_CONFIRM_TEXT, ACCOUNT_DELETION_NOTIFICATION_TYPE } = require('../../lib/accountDeletion');

module.exports = async function inflight({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    const bytes = n => randomBytes(n).toString('base64');
    const password = generateSecret();
    const recoverySecret = generateSecret();
    const passwordHash = await hashAuthVerifier(password);
    const recoveryHash = await hashRecoveryVerifier(recoverySecret);
    const failures = [];
    for (const mode of ['login', 'mfa', 'recovery']) {
        const login = mode !== 'recovery';
        const label = mode + '-transition';
        const owner = await actor(label);
        const { userId } = owner;
        await prisma.user.update({ where: { id: userId }, data: {
            passwordHash, recoveryHash,
            kdfMaterial: { create: {
                kdfSalt: bytes(16), argon2MemoryKib: 65536, argon2Iterations: 3, argon2Parallelism: 1,
                vaultKeyWrappedByMaster: bytes(48), masterWrapNonce: bytes(12),
                vaultKeyWrappedByRecovery: bytes(48), recoveryWrapNonce: bytes(12),
            } },
            keyEnvelope: { create: { migrationState: 'legacy' } },
        } });
        if (mode === 'mfa') {
            await prisma.userTwoFactor.create({ data: {
                userId, isEnabled: true, secretEncrypted: encryptTwoFactorSecret(generateBase32Secret()),
            } });
        }
        const path = login ? '/api/auth/login' : '/api/auth/recovery/unlock';
        const subject = { headers: { 'content-type': 'application/json', 'x-device-id': label + '-new' } };
        const email = label + '@example.test';
        const invoke = code => request(subject, 'POST', path, code,
            login ? { email, password } : { email, recoverySecret });
        const baseline = await invoke(200);
        if (mode === 'mfa') {
            assert.equal(baseline.requiresTwoFactor, true);
            assert.ok(baseline.challengeId);
        } else if (login) assert.equal(baseline.user.id, userId);
        else assert.ok(baseline.recoveryResetChallengeId);

        // The pending request becomes visible after the initial status read.
        // Both actions use their usual application paths and isolated accounts.
        const table = prisma.notification;
        const read = table.findFirst;
        let intervened = false;
        table.findFirst = async args => {
            const record = await read.call(table, args);
            if (!intervened && args.where?.userId === userId && args.where.type === ACCOUNT_DELETION_NOTIFICATION_TYPE) {
                intervened = true;
                const saved = await request(owner, 'POST', '/api/preferences/account-deletion/request', 200,
                    { confirmText: ACCOUNT_DELETION_CONFIRM_TEXT });
                assert.equal(saved.status.pending, true);
            }
            return record;
        };
        let mismatch;
        try {
            const denied = await invoke(login ? 409 : 403);
            assert.deepEqual(Object.keys(denied), ['error']);
        } catch (error) {
            mismatch = error;
        } finally {
            table.findFirst = read;
        }
        assert.ok(intervened);
        const devices = await prisma.userDevice.count({ where: { userId } });
        const sessions = await prisma.userSession.count({ where: { userId, revokedAt: null } });
        const challenges = await prisma.loginTwoFactorChallenge.count({ where: { userId } });
        if (mismatch || devices || sessions || challenges) {
            console.error('Unexpected completion', label, { devices, sessions, challenges });
            failures.push(label);
        }
    }
    assert.equal(failures.length, 0);
    return { controls: 3, interrupted: 3, activeSessions: 0, devices: 0, challenges: 0 };
};
