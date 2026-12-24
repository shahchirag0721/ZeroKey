const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');
const { signedDeviceClient } = require('./m02-session-lifecycle');

module.exports = async function roster({ actor, session, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('history-owner');
    const remote = await session(owner, 'history-remote', 2);
    const busy = await session(owner, 'history-busy', 3);
    const peer = await actor('history-peer');
    const device = async who => (await prisma.userSession.findUniqueOrThrow({
        where: { id: who.sessionId }, select: { deviceId: true },
    })).deviceId;
    const currentId = await device(owner);
    const remoteId = await device(remote);
    const busyId = await device(busy);
    const event = (targetId, trusted, time) => ({
        userId: owner.userId, category: 'security', targetType: 'session', targetId,
        action: trusted ? 'device_marked_trusted' : 'device_marked_untrusted',
        status: trusted ? 'success' : 'warning', createdAt: new Date(time),
    });
    const start = Date.now() - 120000;
    await prisma.activityEvent.create({ data: event(remoteId, false, start) });
    // 50 rows per write stays below the legacy SQLite parameter ceiling.
    for (let i = 0; i < 1000; i += 50) {
        await prisma.activityEvent.createMany({ data: Array.from({ length: 50 }, (_, j) =>
            event(busyId, (i + j) % 2 === 1, start + i + j + 1)) });
    }
    const list = () => request(owner, 'GET', '/api/devices', 200);
    const state = (data, id) => data.devices.find(row => row.id === id);
    const initial = await list();
    assert.equal(state(initial, remoteId).trusted, false);
    assert.equal(state(initial, remoteId).status, 'unverified');
    assert.equal(state(initial, busyId).trusted, true);
    assert.equal(state(initial, currentId).status, 'current');
    assert.deepEqual(initial.stats, { total: 3, trusted: 2, unverified: 1, remote: 2 });

    // Equal timestamps do not establish which change came last. Never prefer a trust grant.
    await prisma.activityEvent.createMany({ data: [
        event(busyId, true, start + 2000), event(busyId, false, start + 2000),
        { ...event(remoteId, true, start + 3000), userId: peer.userId },
        { ...event(remoteId, true, start + 4000), targetType: 'other' },
    ] });
    const tied = await list();
    assert.equal(state(tied, busyId).trusted, false);
    assert.equal(state(tied, remoteId).trusted, false);
    assert.equal(tied.stats.unverified, 2);
    const signed = await signedDeviceClient(prisma, request, owner, currentId);
    await signed('PATCH', '/api/devices/' + remoteId + '/trust', 200, { trusted: true });
    const changed = await list();
    assert.equal(state(changed, remoteId).trusted, true);
    assert.equal(state(changed, busyId).trusted, false);
    assert.equal(changed.stats.unverified, 1);
    return { newerEventsOnAnotherDevice: 1000, tiedHistory: true, unrelatedExcluded: true, signedChangeVisible: true };
};
