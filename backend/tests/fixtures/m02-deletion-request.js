const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');
const { ACCOUNT_DELETION_CONFIRM_TEXT: confirmText, ACCOUNT_DELETION_NOTIFICATION_TYPE: type } =
    require('../../lib/accountDeletion');

module.exports = async function deletion({ actor, session, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('request-owner');
    const peer = await actor('request-peer');
    const second = await session(owner, 'request-second', 2);
    const { userId } = owner;
    const route = '/api/preferences/account-deletion';
    const status = (who, code) => request(who, 'GET', route + '/status', code);
    const schedule = (who, reason, code = 200) =>
        request(who, 'POST', route + '/request', code, { confirmText, reason, userId: peer.userId });
    const notices = () => prisma.notification.findMany({ where: { userId, type } });
    const events = () => prisma.activityEvent.findMany({ where: { userId, action: type } });
    const peerSession = await prisma.userSession.findUniqueOrThrow({ where: { id: peer.sessionId } });
    const old = new Date(Date.now() - 60000);
    const retired = await session(owner, 'request-retired', 3);
    await prisma.userSession.update({ where: { id: retired.sessionId }, data: { revokedAt: old } });
    await prisma.userDevice.create({ data: { userId, deviceId: 'request-unused', deviceNumber: 4, label: 'Unused fixture' } });
    for (const who of [owner, second, peer]) {
        await prisma.organizationSession.create({ data: {
            id: [who.orgId, who.memberId, who.sessionId].join(':'), organizationId: who.orgId,
            organizationMemberId: who.memberId, sessionId: who.sessionId, status: 'active',
        } });
    }
    for (const person of [owner, peer]) {
        await prisma.loginTwoFactorChallenge.create({ data: {
            userId: person.userId, expiresAt: new Date(Date.now() + 60000),
        } });
    }
    assert.equal((await status(owner, 200)).status.pending, false);

    // Start a second fully authenticated request immediately before the first
    // transaction. Neither transaction is held open across an HTTP request.
    const transaction = prisma.$transaction;
    let winner;
    let scheduled = false;
    prisma.$transaction = async function (work, ...args) {
        if (!scheduled && typeof work === 'function') {
            scheduled = true;
            winner = await schedule(second, 'initial synthetic request');
        }
        return transaction.call(prisma, work, ...args);
    };
    let duplicate;
    try {
        duplicate = await schedule(owner, 'superseded synthetic request');
    } finally {
        prisma.$transaction = transaction;
    }
    assert.ok(winner?.ok);
    const records = await notices();
    const activity = await events();
    const sessions = await prisma.userSession.findMany({ where: { userId } });
    const orgRevoked = await prisma.organizationSession.count({ where: {
        organizationMemberId: owner.memberId, status: 'revoked', revokedAt: { not: null },
    } });
    const actual = sessions.filter(row => row.id !== retired.sessionId && row.revokedAt).length;
    if (records.length !== 1 || winner.revokedSessions !== actual || orgRevoked !== 2) {
        console.error('Schedule counts', { records: records.length, events: activity.length,
            reported: winner.revokedSessions, newlyRevoked: actual, orgRevoked });
    }
    assert.equal(records.length, 1);
    assert.equal(activity.length, 1);
    assert.deepEqual(duplicate, { ok: true, alreadyScheduled: true, status: winner.status });
    assert.equal(winner.status.pending, true);
    assert.equal(winner.status.waitDays, 7);
    const payload = JSON.parse(records[0].payloadJson);
    assert.equal(payload.reason, 'initial synthetic request');
    assert.equal(Date.parse(payload.scheduledFor) - Date.parse(payload.requestedAt), 7 * 86400000);
    assert.equal(winner.status.scheduledFor, payload.scheduledFor);
    assert.equal(winner.revokedSessions, 2);
    assert.equal(actual, 2);
    assert.equal(orgRevoked, 2);
    assert.equal(sessions.length, 3);
    assert.deepEqual(sessions.find(row => row.id === retired.sessionId).revokedAt, old);
    assert.equal(JSON.parse(activity[0].metadataJson).revokedSessions, 2);
    assert.equal(activity[0].metadataJson.includes(payload.reason), false);
    assert.equal(await prisma.userDevice.count({ where: { userId } }), 0);
    assert.equal(await prisma.loginTwoFactorChallenge.count({ where: { userId } }), 0);
    await status(owner, 401);
    await status(second, 401);
    assert.equal((await status(peer, 200)).status.pending, false);
    assert.deepEqual(await prisma.userSession.findUnique({ where: { id: peer.sessionId } }), peerSession);
    assert.equal(await prisma.organizationSession.count({ where: {
        organizationMemberId: peer.memberId, status: 'active', revokedAt: null,
    } }), 1);
    assert.equal(await prisma.loginTwoFactorChallenge.count({ where: { userId: peer.userId } }), 1);
    return { scheduled: records.length, events: activity.length, newlyRevoked: actual, orgRevoked, protectedPeer: 1 };
};
