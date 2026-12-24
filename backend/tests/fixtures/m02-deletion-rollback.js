const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');
const { ACCOUNT_DELETION_CONFIRM_TEXT: confirmText, ACCOUNT_DELETION_NOTIFICATION_TYPE: type } =
    require('../../lib/accountDeletion');

module.exports = async function rollback({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('rollback-owner');
    const { userId, sessionId, orgId, memberId } = owner;
    const where = { userId };
    const org = await prisma.organizationSession.create({ data: {
        id: [orgId, memberId, sessionId].join(':'), organizationId: orgId,
        organizationMemberId: memberId, sessionId, status: 'active',
    } });
    const challenge = await prisma.loginTwoFactorChallenge.create({ data: {
        userId, expiresAt: new Date(Date.now() + 180000),
    } });
    const route = '/api/preferences/account-deletion';
    const schedule = (code, text = confirmText) =>
        request(owner, 'POST', route + '/request', code, { confirmText: text });
    const read = () => request(owner, 'GET', route + '/status', 200);
    const state = async () => ({
        notifications: await prisma.notification.count({ where: { userId, type } }),
        activity: await prisma.activityEvent.count({ where: { userId, action: type } }),
        devices: await prisma.userDevice.count({ where }),
        challenge: await prisma.loginTwoFactorChallenge.findUnique({ where: { id: challenge.id } }),
        org: await prisma.organizationSession.findUnique({ where: { id: org.id } }),
    });
    const before = await state();
    assert.deepEqual(before, { notifications: 0, activity: 0, devices: 1, challenge, org });
    await schedule(400, [confirmText]);
    assert.deepEqual(await state(), before);
    const transaction = prisma.$transaction;
    let exercised = false;
    try {
        prisma.$transaction = (work, ...args) => transaction.call(prisma, async tx => {
            const result = await work(tx);
            if (!result?.created) return result;
            assert.equal(await tx.userDevice.count({ where }), 0);
            assert.equal(await tx.loginTwoFactorChallenge.count({ where }), 0);
            assert.equal(await tx.userSession.count({ where: { userId, revokedAt: null } }), 0);
            assert.equal(await tx.notification.count({ where: { userId, type } }), 1);
            exercised = true;
            throw new Error('Synthetic rollback before commit.');
        }, ...args);
        assert.deepEqual(await schedule(500), { error: 'Server error' });
    } finally {
        prisma.$transaction = transaction;
    }
    assert.ok(exercised);
    assert.deepEqual(await state(), before);
    assert.equal((await read()).status.pending, false);

    // Retire the requesting session after authentication and before scheduling.
    const revokedAt = new Date();
    let intervened = false;
    try {
        prisma.$transaction = async (work, ...args) => {
            if (!intervened) {
                intervened = true;
                await prisma.userSession.update({ where: { id: sessionId }, data: { revokedAt } });
            }
            return transaction.call(prisma, work, ...args);
        };
        await schedule(401);
    } finally {
        prisma.$transaction = transaction;
    }
    assert.ok(intervened);
    assert.deepEqual(await state(), before);
    assert.deepEqual((await prisma.userSession.findUniqueOrThrow({ where: { id: sessionId } })).revokedAt, revokedAt);
    return { malformedRejected: 1, rollbacks: 1, retiredRejected: 1, schedules: 0, events: 0 };
};
