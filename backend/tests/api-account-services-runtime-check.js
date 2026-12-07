const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { once } = require('node:events');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const { buildEmailIdentity } = require('../lib/security');
const { generateSecret } = require('../lib/secretSecurity');
const {
    createCsrfToken, createSessionToken, hashSessionToken, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME,
} = require('../lib/session');

async function main() {
    assertDisposableSqliteTarget();
    const prisma = require('../prisma/client');
    const { createApp } = require('../server');
    const server = createApp().listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        async function account(label) {
            const email = `${label}-account-services@example.test`;
            return prisma.user.create({ data: {
                ...buildEmailIdentity(email), passwordHash: generateSecret(), recoveryHash: generateSecret(),
            }, select: { id: true } });
        }

        async function deviceSession(userId, label, deviceNumber, publicKey) {
            const device = await prisma.userDevice.create({ data: {
                userId, deviceId: `${label}-fixture`, deviceNumber, label,
                ...(publicKey && { devicePublicKey: publicKey, devicePublicKeyAlgorithm: 'ecdsa-p256-sha256' }),
            } });
            const token = createSessionToken();
            const csrf = createCsrfToken();
            await prisma.userSession.create({ data: {
                userId, deviceId: device.id, sessionTokenHash: hashSessionToken(token), csrfTokenHash: hashSessionToken(csrf),
                expiresAt: new Date(Date.now() + 300_000),
            } });
            return { id: device.id, headers: {
                cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`, 'x-csrf-token': csrf, 'x-device-id': device.deviceId,
            } };
        }

        async function request(method, path, principal, expected, body, extraHeaders) {
            const response = await fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
                method, headers: { ...principal.headers, ...extraHeaders, ...(body && { 'content-type': 'application/json' }) },
                ...(body && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5_000),
            });
            assert.equal(response.status, expected, `${method} ${path.replace(/[\da-f-]{36}/g, ':fixture-id')}`);
            return response.json();
        }

        const [owner, peer] = await Promise.all([account('owner'), account('peer')]);
        const key = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
        const publicKey = Buffer.from(await webcrypto.subtle.exportKey('spki', key.publicKey)).toString('base64');
        const current = await deviceSession(owner.id, 'current', 1, publicKey);
        const remote = await deviceSession(owner.id, 'remote', 2);
        const secondRemote = await deviceSession(owner.id, 'second-remote', 3);
        const outsider = await deviceSession(peer.id, 'outsider', 1);

        // Read, count and bulk-mark responses must describe only the session's account.
        const addNotice = (userId, category, payloadJson) => prisma.notification.create({ data: {
            userId, category, type: 'fixture', title: 'Fixture notification', message: 'Synthetic metadata.', payloadJson,
        } });
        const notice = await addNotice(owner.id, 'security', JSON.stringify({ route: '/dashboard' }));
        await addNotice(owner.id, 'system', '[]');
        const outsiderNotice = await addNotice(peer.id, 'security');
        const filtered = await request('GET', '/notifications?status=unread&category=security&limit=1', current, 200);
        assert.equal(filtered.count, 1);
        assert.equal(filtered.unreadCount, 2);
        assert.deepEqual(filtered.notifications.map(entry => entry.id), [notice.id]);
        assert.deepEqual(filtered.notifications[0].payload, { route: '/dashboard' });
        const system = await request('GET', '/notifications?category=system', current, 200);
        assert.equal(system.notifications[0].payload, null);
        assert.deepEqual(await request('GET', '/notifications/unread-count', outsider, 200), { unreadCount: 1 });
        const updates = await Promise.all([current, current].map(principal => request('POST', '/notifications/read-all', principal, 200)));
        assert.deepEqual(updates.map(result => result.updated).sort(), [0, 2]);
        assert.deepEqual(await request('GET', '/notifications/unread-count', current, 200), { unreadCount: 0 });
        assert.deepEqual(await prisma.notification.findUniqueOrThrow({ where: { id: outsiderNotice.id } }), outsiderNotice);

        const initial = (await request('GET', '/preferences/security', outsider, 200)).preferences;
        const security = (await request('PUT', '/preferences/security', current, 200,
            { clipboardClear: false, autoLockMinutes: -5, sessionExpiryMinutes: 90_000 })).preferences;
        assert.equal(security.clipboardClear, false);
        assert.equal(security.autoLockMinutes, 1);
        assert.equal(security.sessionExpiryMinutes, 43_200);
        assert.deepEqual((await request('GET', '/preferences/security', current, 200)).preferences, security);
        assert.deepEqual((await request('GET', '/preferences/security', outsider, 200)).preferences, initial);
        const setNotifications = (await request('PUT', '/preferences/notifications', current, 200,
            { shareActivity: false, vaultActivity: 'true' })).preferences;
        assert.equal(setNotifications.shareActivity, false);
        assert.equal(setNotifications.vaultActivity, false);
        assert.deepEqual((await request('GET', '/preferences/notifications', current, 200)).preferences, setNotifications);
        assert.equal((await request('GET', '/preferences/notifications', outsider, 200)).preferences.shareActivity, true);
        assert.equal(await prisma.userNotificationPreference.count({ where: { userId: peer.id } }), 0);
        const snapshot = await request('GET', '/preferences/snapshot', current, 200);
        assert.deepEqual(snapshot.preferences, security);
        assert.deepEqual(snapshot.notifications, setNotifications);
        assert.deepEqual(Object.keys(snapshot.twoFactor).sort(),
            ['enabled', 'enabledAt', 'method', 'recoveryCodesRemaining', 'setupPending']);
        assert.ok(Number.isFinite(Date.parse(snapshot.serverTime)));
        for (const [accountLabel, principal] of [['owner', current], ['peer', outsider]]) {
            const profile = (await request('GET', '/preferences/profile', principal, 200)).profile;
            assert.deepEqual(Object.keys(profile).sort(), ['createdAt', 'email', 'emailEditable']);
            assert.equal(profile.email, `${accountLabel}-account-services@example.test`);
            assert.equal(profile.emailEditable, false);
        }

        const events = () => prisma.activityEvent.findMany({ orderBy: { id: 'asc' } });
        const eventsBefore = await events();
        await request('POST', '/activity', current, 400, { category: 'vault' });
        assert.deepEqual(await events(), eventsBefore);
        await request('POST', '/activity', current, 200, { category: 'vault', action: 'vault_item_created',
            metadata: { source: 'fixture', notes: { password: 'synthetic redaction marker' } } });
        const activity = await request('GET', '/activity?category=vault&actions=vault_item_created&limit=1', current, 200);
        assert.equal(activity.count, 1);
        assert.deepEqual(activity.events[0].metadata, { source: 'fixture', notes: { password: '[redacted]' } });
        const persisted = await prisma.activityEvent.findUniqueOrThrow({ where: { id: activity.events[0].id } });
        assert.equal(persisted.userId, owner.id);
        assert.deepEqual(JSON.parse(persisted.metadataJson), activity.events[0].metadata);
        assert.equal((await request('GET', '/activity?category=vault', outsider, 200)).count, 0);
        await request('POST', '/activity/security-scan', current, 200, { total: 2, weak: 1, reused: -4, score: 112 });
        const summary = await request('GET', '/activity/summary', current, 200);
        assert.equal(summary.windowDays, 30);
        assert.equal(summary.stats.vaultActions, 1);
        assert.equal(summary.latestAlert.action, 'security_scan_completed');
        assert.equal(summary.latestAlert.metadata.score, 100);
        assert.equal(summary.latestAlert.metadata.reused, 0);
        assert.equal((await request('GET', '/activity/summary', outsider, 200)).latestAlert, null);

        const list = (principal) => request('GET', '/devices', principal, 200);
        const beforeDevices = await list(current);
        assert.deepEqual(new Set(beforeDevices.devices.map(entry => entry.id)), new Set([current.id, remote.id, secondRemote.id]));
        const currentDevice = beforeDevices.devices.find(entry => entry.id === current.id);
        assert.equal(currentDevice.current, true);
        assert.equal(currentDevice.keyBound, true);
        assert.equal(Object.hasOwn(currentDevice, 'devicePublicKey'), false);
        assert.deepEqual((await list(outsider)).devices.map(entry => entry.id), [outsider.id]);

        const trustPath = `/devices/${remote.id}/trust`;
        const issue = (method, path, principal, status) => request('POST', '/devices/assertion/challenge', principal, status,
            { method, path: `/api${path}` });
        const beforeChallenges = await prisma.stepUpChallenge.count();
        await issue('GET', '/devices', current, 400);
        await issue('PATCH', trustPath, remote, 412);
        assert.equal(await prisma.stepUpChallenge.count(), beforeChallenges);
        async function assertion(method, path) {
            const challenge = await issue(method, path, current, 200);
            assert.equal(challenge.algorithm, 'ecdsa-p256-sha256');
            assert.equal(challenge.path, `/api${path}`);
            assert.ok(Date.parse(challenge.expiresAt) > Date.now());
            const signature = await webcrypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey,
                Buffer.from(challenge.challenge));
            return {
                'x-device-assertion-challenge-id': challenge.challengeId,
                'x-device-assertion-signature': Buffer.from(signature).toString('base64'),
            };
        }

        const trustEvents = await events();
        await request('PATCH', trustPath, current, 401, { trusted: false });
        assert.deepEqual(await events(), trustEvents);
        const trust = await request('PATCH', trustPath, current, 200, { trusted: false }, await assertion('PATCH', trustPath));
        assert.deepEqual(trust.device, { id: remote.id, trusted: false });
        assert.equal((await list(current)).devices.find(entry => entry.id === remote.id).status, 'unverified');
        const removePath = `/devices/${remote.id}`;
        const removal = await request('DELETE', removePath, current, 200, undefined, await assertion('DELETE', removePath));
        assert.deepEqual(removal, { ok: true, revokedSessionCount: 1, deviceRemoved: true });
        await request('GET', '/devices', remote, 401);
        const revokePath = '/devices/revoke-remote';
        const revoked = await request('POST', revokePath, current, 200, {}, await assertion('POST', revokePath));
        assert.deepEqual(revoked, { ok: true, revokedCount: 1 });
        await request('GET', '/preferences/security', secondRemote, 401);
        assert.deepEqual((await list(current)).devices.map(entry => entry.id), [current.id]);
        assert.deepEqual((await list(outsider)).devices.map(entry => entry.id), [outsider.id]);

        const evidence = {
            'GET /api/notifications': 'Account-scoped unread and category filters, bounded result and safe payload serialization.',
            'GET /api/notifications/unread-count': 'Independent unread counts for two accounts, including after a bulk update.',
            'POST /api/notifications/read-all': 'Concurrent owner calls consumed each unread notification once and preserved the foreign row.',
            'GET /api/preferences/security': 'Owner and peer settings were independent, and a revoked session was rejected.',
            'PUT /api/preferences/security': 'Supported changes persisted with range normalization and no effect on peer settings.',
            'GET /api/preferences/profile': 'Both principals received only their own email and the documented profile fields.',
            'GET /api/preferences/snapshot': 'Settings round trip and strict allowlist on the 2FA status response.',
            'GET /api/preferences/notifications': 'Each principal received only its saved notification preferences or defaults.',
            'PUT /api/preferences/notifications': 'Valid changes persisted while a non-boolean value preserved the default and peer row stayed absent.',
            'GET /api/activity': 'Account and action filters scoped results, with sensitive metadata redacted in response and persistence.',
            'POST /api/activity': 'A valid event persisted with redacted nested metadata. Missing required fields left the table unchanged.',
            'POST /api/activity/security-scan': 'A normal signed-in request persisted scoped scan results with clamped numeric fields.',
            'GET /api/activity/summary': 'Own recent totals and latest alert were returned. The peer saw no foreign latest alert.',
            'GET /api/devices': 'Own device roster, key-redacted schema, current and trust state, and revoked-session denial.',
            'POST /api/devices/assertion/challenge': 'A bound device received a method-and-path-scoped challenge. Unbound device and invalid target created no challenge.',
            'PATCH /api/devices/:id/trust': 'Browser-format Web Crypto signature authorized the normal trust update. Missing assertion left audit state unchanged.',
            'DELETE /api/devices/:id': 'Browser-format assertion authorized removal and the remote session could no longer read devices.',
            'POST /api/devices/revoke-remote': 'Signed revoke-remote preserved current and foreign sessions and denied the revoked remote session.',
        };
        console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
    } finally {
        await new Promise(resolve => server.close(resolve));
        await prisma.$disconnect();
    }
}

main().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
