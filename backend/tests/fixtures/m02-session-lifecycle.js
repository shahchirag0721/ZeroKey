const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } = require('../../lib/session');
const { assertScenarioTarget } = require('./m02-target');

async function link(prisma, { orgId, memberId, sessionId }, revokedAt = null) {
    return prisma.organizationSession.create({ data: {
        id: [orgId, memberId, sessionId].join(':'), organizationId: orgId,
        organizationMemberId: memberId, sessionId, status: revokedAt ? 'revoked' : 'active', revokedAt,
    } });
}

async function checkPair(prisma, { userId, sessionId }, revoked) {
    const personal = await prisma.userSession.findUniqueOrThrow({ where: { id: sessionId } });
    assert.equal(personal.userId, userId);
    assert.equal(Boolean(personal.revokedAt), revoked);
    const rows = await prisma.organizationSession.findMany({ where: { sessionId } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, revoked ? 'revoked' : 'active');
    assert.deepEqual(rows[0].revokedAt, personal.revokedAt);
    return personal;
}

// Reject a selected database write, including when it runs in an interactive transaction.
async function failWrite(prisma, model, method, action) {
    const original = prisma.$transaction;
    const delegate = prisma[model];
    const saved = delegate[method];
    let reached = 0;
    const reject = async () => {
        reached++;
        throw new Error('Synthetic persistence failure.');
    };
    try {
        delegate[method] = reject;
        prisma.$transaction = (work, ...args) => original.call(prisma, async tx => {
            const target = tx[model];
            const proxy = new Proxy(target, {
                get: (object, key) => key === method ? reject : Reflect.get(object, key),
            });
            return work(new Proxy(tx, {
                get: (object, key) => key === model ? proxy : Reflect.get(object, key),
            }));
        }, ...args);
        assert.deepEqual(await action(), { error: 'Server error' });
        assert.equal(reached, 1);
    } finally {
        delegate[method] = saved;
        prisma.$transaction = original;
    }
}

function cleared(headers) {
    const cookies = headers.getSetCookie();
    for (const name of [SESSION_COOKIE_NAME, CSRF_COOKIE_NAME]) {
        assert.ok(cookies.some(value => value.startsWith(name + '=;') && /Expires=Thu, 01 Jan 1970/.test(value)));
    }
}

const status = '/api/auth/session/status';

async function logout({ actor, session, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('logout-owner');
    const other = await session(owner, 'logout-other', 2);
    const existing = await session(owner, 'logout-existing', 3);
    const retired = new Date(Date.now() - 60_000);
    const original = await link(prisma, existing, retired);
    const record = await link(prisma, owner);
    await link(prisma, other);
    const end = (who, code) => request(who, 'POST', '/api/auth/logout', code, {}, cleared);
    await failWrite(prisma, 'userSession', 'updateManyAndReturn', () => end(owner, 500));
    await checkPair(prisma, owner, false);
    await failWrite(prisma, 'organizationSession', 'updateMany', () => end(owner, 500));
    await checkPair(prisma, owner, false);
    await end(owner, 200);
    const ended = await checkPair(prisma, owner, true);
    await request(owner, 'GET', status, 401);
    await request(other, 'GET', status, 204);
    await checkPair(prisma, other, false);
    await end(existing, 200);
    assert.deepEqual(await prisma.organizationSession.findUnique({ where: { id: original.id } }), original);

    // Older rows may only have the personal revocation time.
    await prisma.organizationSession.update({
        where: { id: record.id }, data: { status: 'active', revokedAt: null },
    });
    const roster = '/api/orgs/' + owner.orgId + '/device-sessions?includeRevoked=true';
    const { sessions } = await request(other, 'GET', roster, 200);
    const legacy = sessions.find(row => row.sessionId === record.id);
    assert.equal(legacy.status, 'revoked');
    assert.equal(legacy.revokedAt, ended.revokedAt.toISOString());
    assert.equal(sessions.find(row => row.sessionId === original.id).revokedAt, retired.toISOString());
    return { failureRolledBack: true, cookiesCleared: true, priorAndLegacyTimes: true };
}

async function rotation({ actor, session, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('rotate-owner');
    const other = await session(owner, 'rotate-other', 2);
    await link(prisma, owner);
    await link(prisma, other);
    const rotate = (code, inspect) => request(owner, 'POST', '/api/auth/session/rotate', code, {}, inspect);
    const count = () => prisma.userSession.count({ where: { userId: owner.userId } });
    await failWrite(prisma, 'userSession', 'create', () => rotate(500));
    const prior = await checkPair(prisma, owner, false);
    assert.equal(await count(), 2);
    let cookie;
    const { session: replacement } = await rotate(200, headers => {
        cookie = headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
    });
    const client = { headers: { cookie, 'x-device-id': owner.headers['x-device-id'] } };
    await request(client, 'GET', status, 204);
    await checkPair(prisma, owner, true);
    await checkPair(prisma, other, false);
    const current = await prisma.userSession.findUniqueOrThrow({ where: { id: replacement.id } });
    assert.equal(current.userId, owner.userId);
    assert.equal(current.deviceId, prior.deviceId);
    assert.equal(current.revokedAt, null);
    assert.equal(await prisma.organizationSession.count({ where: { sessionId: current.id } }), 0);
    assert.deepEqual(await rotate(403), { error: 'CSRF token missing or invalid.' });
    await request(owner, 'GET', status, 401);
    assert.equal(await count(), 3);
    return { failureRolledBack: true, sameDevice: true, retiredPair: true, replacementCount: 1 };
}

async function signedDeviceClient(prisma, request, owner, deviceId) {
    const key = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    await prisma.userDevice.update({ where: { id: deviceId }, data: {
        devicePublicKey: Buffer.from(await webcrypto.subtle.exportKey('spki', key.publicKey)).toString('base64'),
        devicePublicKeyAlgorithm: 'ecdsa-p256-sha256',
    } });
    return async function signed(method, path, code, body = method === 'POST' ? {} : undefined) {
        const challenge = await request(owner, 'POST', '/api/devices/assertion/challenge', 200, { method, path });
        const bytes = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey,
            Buffer.from(challenge.challenge));
        const headers = { ...owner.headers, 'x-device-assertion-challenge-id': challenge.challengeId,
            'x-device-assertion-signature': Buffer.from(bytes).toString('base64') };
        return request({ headers }, method, path, code, body);
    };
}

async function devices({ actor, session, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('devices-owner');
    const remote = await session(owner, 'devices-remote', 2);
    const second = await session(owner, 'devices-second', 3);
    const peer = await actor('devices-peer');
    for (const who of [owner, remote, second, peer]) await link(prisma, who);
    const current = await checkPair(prisma, owner, false);
    const target = await checkPair(prisma, remote, false);
    const foreign = await checkPair(prisma, peer, false);
    const last = await checkPair(prisma, second, false);
    const deviceCount = id => prisma.userDevice.count({ where: { id } });
    const sibling = async (deviceId, expired = false) => {
        const { createSessionToken, hashSessionToken } = require('../../lib/session');
        const row = await prisma.userSession.create({ data: {
            userId: owner.userId, deviceId,
            sessionTokenHash: hashSessionToken(createSessionToken()),
            csrfTokenHash: hashSessionToken(createSessionToken()),
            expiresAt: new Date(Date.now() + (expired ? -60000 : 120000)),
        } });
        const who = { ...owner, sessionId: row.id };
        await link(prisma, who);
        return who;
    };
    const alsoRemote = await sibling(target.deviceId);
    const sameDevice = await sibling(current.deviceId);
    const expired = await sibling(last.deviceId, true);
    const signed = await signedDeviceClient(prisma, request, owner, current.deviceId);
    const remove = (id, code) => signed('DELETE', '/api/devices/' + id, code);
    const bulk = code => signed('POST', '/api/devices/revoke-remote', code);
    const activity = action => prisma.activityEvent.count({ where: { userId: owner.userId, action } });
    await remove(current.deviceId, 400);
    await remove(foreign.deviceId, 404);
    await failWrite(prisma, 'userDevice', 'delete', () => remove(target.deviceId, 500));
    await checkPair(prisma, remote, false);
    await checkPair(prisma, alsoRemote, false);
    assert.equal(await deviceCount(target.deviceId), 1);
    assert.equal(await activity('session_terminated'), 0);
    assert.deepEqual(await remove(target.deviceId, 200), { ok: true, revokedSessionCount: 2, deviceRemoved: true });
    assert.equal(await deviceCount(target.deviceId), 0);
    await checkPair(prisma, alsoRemote, true);
    assert.equal(await activity('session_terminated'), 1);
    const ended = await checkPair(prisma, remote, true);
    await failWrite(prisma, 'userDevice', 'deleteMany', () => bulk(500));
    await checkPair(prisma, second, false);
    assert.equal(await deviceCount(last.deviceId), 1);
    assert.equal(await activity('all_remote_sessions_terminated'), 0);
    assert.deepEqual(await bulk(200), { ok: true, revokedCount: 1 });
    assert.deepEqual(await bulk(200), { ok: true, revokedCount: 0 });
    assert.equal(await activity('all_remote_sessions_terminated'), 1);
    await checkPair(prisma, second, true);
    assert.equal(await deviceCount(last.deviceId), 0);
    await checkPair(prisma, sameDevice, false);
    await checkPair(prisma, expired, false);
    assert.deepEqual((await checkPair(prisma, remote, true)).revokedAt, ended.revokedAt);
    await checkPair(prisma, owner, false);
    await checkPair(prisma, peer, false);
    await request(second, 'GET', status, 401);
    await request(peer, 'GET', status, 204);
    return { failedWritesRolledBack: 2, protectedDevices: 2, countedOnce: true };
}

module.exports = { logout, rotation, devices, link, failWrite, signedDeviceClient };
