const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');
const { link, failWrite, signedDeviceClient } = require('./m02-session-lifecycle');

// Let a second operation finish after the first captured its snapshot. The
// interception points below are outside transactions, so HTTP never holds a lock.
async function interleave(delegate, method, matches, inner, outer) {
    const original = delegate[method];
    let reached = false;
    let result;
    try {
        delegate[method] = async args => {
            const snapshot = await original.call(delegate, args);
            if (!reached && matches(args, snapshot)) {
                reached = true;
                delegate[method] = original;
                result = await inner();
            }
            return snapshot;
        };
        const response = await outer();
        assert.ok(reached);
        assert.ok(result);
        return [response, result];
    } finally {
        delegate[method] = original;
    }
}

async function admission({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    for (const transition of ['logout', 'session/rotate', 'suspend']) {
        const owner = await actor('first-' + transition.split('/')[0]);
        const where = { sessionId: owner.sessionId };
        const expected = transition === 'suspend' ? 403 : 401;
        const [denial] = await interleave(prisma.organizationSession, 'findUnique',
            (args, row) => !row && args.where.id.endsWith(':' + owner.sessionId),
            () => transition === 'suspend'
                ? prisma.organizationMember.update({ where: { id: owner.memberId }, data: { status: 'suspended' } })
                : request(owner, 'POST', '/api/auth/' + transition, 200, {}),
            () => request(owner, 'GET', '/api/orgs/' + owner.orgId + '/members', expected));
        if (expected === 403) assert.equal(denial.code, 'ORG_MEMBER_REVOKED');
        assert.equal(await prisma.organizationSession.count({ where }), 0);
    }
    const active = await actor('first-active');
    await request(active, 'GET', '/api/orgs/' + active.orgId + '/members', 200);
    assert.equal(await prisma.organizationSession.count({ where: { sessionId: active.sessionId, status: 'active' } }), 1);
    return { staleAdmissionsDenied: 3, liveAdmissions: 1 };
}

async function revokehistory({ actor, grant, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('history-owner');
    const target = await actor('history-member', 'member', owner.orgId);
    const row = await link(prisma, target);
    const path = '/api/orgs/' + owner.orgId + '/device-sessions/' + encodeURIComponent(row.id) + '/revoke';
    await grant(owner, 'org_session_revoke');
    const [response] = await interleave(prisma.organizationSession, 'findFirst',
        (args, found) => args.where.id === row.id && found?.status === 'active',
        () => request(target, 'POST', '/api/auth/logout', 200, {}),
        () => request(owner, 'POST', path, 200, {}));
    const stored = await prisma.organizationSession.findUniqueOrThrow({ where: { id: row.id } });
    assert.equal(stored.status, 'revoked');
    assert.equal(response.revokedAt, stored.revokedAt.toISOString());
    const personal = await prisma.userSession.findUniqueOrThrow({ where: { id: target.sessionId } });
    assert.deepEqual(stored.revokedAt, personal.revokedAt);
    const events = await prisma.organizationActivityLog.findMany({
        where: { organizationId: owner.orgId, targetId: row.id, actionType: 'organization_session_revoked' },
    });
    assert.equal(events.length, 1);
    assert.equal(JSON.parse(events[0].metadataJson).previouslyRevoked, true);
    return { persistedTime: true, retryAudited: true };
}

async function deviceFixture({ actor, session, prisma, request }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('signed-owner');
    const remote = await session(owner, 'signed-remote', 2);
    const device = async who => (await prisma.userSession.findUniqueOrThrow({ where: { id: who.sessionId } })).deviceId;
    const signed = await signedDeviceClient(prisma, request, owner, await device(owner));
    const target = await device(remote);
    const afterSignature = (inner, outer) => interleave(prisma.stepUpChallenge, 'updateMany',
        (args, changed) => args.data.consumedAt && changed.count === 1, inner, outer);
    return { owner, remote, signed, target, afterSignature };
}

async function trust(tools) {
    const { request, prisma } = tools;
    const { owner, signed, target, afterSignature } = await deviceFixture(tools);
    const toggle = (trusted, code) => signed('PATCH', '/api/devices/' + target + '/trust', code, { trusted });
    const events = () => prisma.activityEvent.count({ where: { userId: owner.userId, targetId: target,
        action: { in: ['device_marked_trusted', 'device_marked_untrusted'] } } });
    await failWrite(prisma, 'activityEvent', 'create', () => toggle(true, 500));
    assert.equal(await events(), 0);
    const saved = await toggle(true, 200);
    assert.deepEqual(saved.device, { id: target, trusted: true });
    const { devices } = await request(owner, 'GET', '/api/devices', 200);
    assert.equal(devices.find(row => row.id === target).trusted, true);
    await afterSignature(() => request(owner, 'POST', '/api/auth/logout', 200, {}), () => toggle(false, 401));
    assert.equal(await events(), 1);
    return { failedWriteRejected: true, confirmedByRoster: true, signedBeforeLogoutDenied: true };
}

async function competing(tools) {
    const { prisma, session } = tools;
    const { owner, remote, signed, target, afterSignature } = await deviceFixture(tools);
    const remove = code => signed('DELETE', '/api/devices/' + target, code);
    const [, removed] = await afterSignature(() => remove(200), () => remove(404));
    assert.deepEqual(removed, { ok: true, revokedSessionCount: 1, deviceRemoved: true });
    const second = await session(owner, 'signed-second', 3);
    const bulk = () => signed('POST', '/api/devices/revoke-remote', 200);
    const [later, first] = await afterSignature(bulk, bulk);
    assert.deepEqual(first, { ok: true, revokedCount: 1 });
    assert.deepEqual(later, { ok: true, revokedCount: 0 });
    for (const action of ['session_terminated', 'all_remote_sessions_terminated']) {
        assert.equal(await prisma.activityEvent.count({ where: { userId: owner.userId, action } }), 1);
    }
    assert.equal(await prisma.userSession.count({ where: {
        id: { in: [remote.sessionId, second.sessionId] }, revokedAt: { not: null },
    } }), 2);
    assert.equal(await prisma.userDevice.count({ where: { userId: owner.userId } }), 1);
    return { overlappingActions: 2, committedEvents: 2 };
}

module.exports = { interleave, admission, revokehistory, trust, competing };
