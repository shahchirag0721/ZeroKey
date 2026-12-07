const assert = require('node:assert/strict');
const { once } = require('node:events');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const routePolicies = require('../lib/apiRoutePolicies.json');
const { publicAdmissions, requiresSessionCsrf } = require('../lib/apiRoutePolicy');

async function main() {
    assertDisposableSqliteTarget();
    process.env.GLOBAL_RATE_LIMIT_MAX_ATTEMPTS = '2000';
    const { createApp } = require('../server');
    const prisma = require('../prisma/client');
    const { createSessionToken, hashSessionToken, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } = require('../lib/session');
    const { buildEmailIdentity } = require('../lib/security');
    const { generateSecret } = require('../lib/secretSecurity');
    const user = await prisma.user.create({ data: {
        ...buildEmailIdentity('api-policy-fixture@example.test'), passwordHash: generateSecret(), recoveryHash: generateSecret(),
    } });
    const device = await prisma.userDevice.create({ data: { userId: user.id, deviceId: 'api-policy-device', deviceNumber: 1, label: 'Fixture device' } });
    async function fixtureSession({ expiresAt, revokedAt } = {}) {
        const token = createSessionToken();
        const csrf = createSessionToken();
        await prisma.userSession.create({ data: {
            userId: user.id, deviceId: device.id, sessionTokenHash: hashSessionToken(token), csrfTokenHash: hashSessionToken(csrf),
            expiresAt: expiresAt || new Date(Date.now() + 60000), revokedAt,
        } });
        return { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`,
            'x-device-id': device.deviceId }, csrf };
    }
    const expired = await fixtureSession({ expiresAt: new Date(0) });
    const revoked = await fixtureSession({ revokedAt: new Date() });
    const valid = await fixtureSession();
    const unknownCsrf = createSessionToken();
    const invalid = { cookie: `${SESSION_COOKIE_NAME}=${createSessionToken()}; ${CSRF_COOKIE_NAME}=${unknownCsrf}`,
        'x-device-id': device.deviceId };
    const snapshot = () => prisma.$transaction([
        prisma.userSession.findMany({ select: { id: true, expiresAt: true, revokedAt: true }, orderBy: { id: 'asc' } }),
        prisma.vaultPassword.count(), prisma.organization.count(), prisma.organizationMember.count(),
        prisma.organizationSession.count(), prisma.notification.count(), prisma.secretShareLink.count(), prisma.activityEvent.count(),
    ]);

    const server = createApp().listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const origin = `http://127.0.0.1:${server.address().port}`;
        const request = (method, route, headers = {}) => fetch(origin + route, { method, headers, signal: AbortSignal.timeout(5000) });
        const before = await snapshot();
        const evidence = {};
        for (const key of Object.keys(routePolicies)) {
            const [method, path] = key.split(' ');
            const route = path.replace(/:\w+/g, 'fixture-resource');
            if (Object.hasOwn(publicAdmissions, key)) continue;
            if (method === 'GET') {
                for (const [label, headers] of Object.entries({ anonymous: {}, invalid, expired: expired.headers, revoked: revoked.headers })) {
                    const response = await request(method, route, headers);
                    assert.equal(response.status, 401, `${key} ${label} session`);
                    assert.equal(response.headers.get('cache-control'), 'no-store', key);
                    await response.body?.cancel();
                }
                const head = await request('HEAD', route);
                assert.equal(head.status, 401, `${key} implicit HEAD`);
                evidence[key] = 'Anonymous, invalid, expired and revoked sessions denied. Implicit HEAD denied. No-store verified.';
            } else {
                for (const headers of [{}, valid.headers,
                    { ...invalid, 'x-csrf-token': unknownCsrf },
                    { ...expired.headers, 'x-csrf-token': expired.csrf },
                    { ...revoked.headers, 'x-csrf-token': revoked.csrf },
                ]) {
                    const response = await request(method, route, headers);
                    assert.equal(response.status, 403, `${key} without CSRF`);
                    assert.equal((await response.json()).error, 'CSRF token missing or invalid.', key);
                }
                evidence[key] = 'Anonymous and valid-session requests without CSRF denied. Invalid, expired and revoked sessions denied even with matching CSRF cookie and header.';
            }
        }
        assert.deepEqual(await snapshot(), before, 'Denied requests must leave the fixture state unchanged');

        const root = await request('GET', '/');
        assert.equal(root.status, 200);
        await root.body?.cancel();
        evidence['GET /'] = 'Public health response and no-store.';
        assert.equal(root.headers.get('cache-control'), 'no-store');
        const passkeys = await request('GET', '/api/auth/passkeys/status');
        assert.equal(passkeys.status, 200);
        assert.deepEqual(await passkeys.json(), { available: false });
        evidence['GET /api/auth/passkeys/status'] = 'Public capability endpoint truthfully reports unavailable.';

        assert.equal(requiresSessionCsrf('POST', '/API/AUTH/LOGIN/2FA-VERIFY/'), false);
        assert.equal(requiresSessionCsrf('POST', '/api/share/public/fixture/open/challenge'), false);
        assert.equal(requiresSessionCsrf('POST', '/api/auth/login/fixture-extension'), true);
        assert.equal(requiresSessionCsrf('DELETE', '/api/share/public/fixture/open'), true);

        function rejectsReplacement(router, path, layerIndex, replacement, expected) {
            const layer = router.stack.find(entry => entry.route?.path === path).route.stack[layerIndex];
            const original = layer.handle;
            try {
                layer.handle = replacement;
                assert.throws(createApp, expected);
            } finally {
                layer.handle = original;
            }
        }
        const pwned = require('../routes/pwned');
        rejectsReplacement(pwned, '/batch', 0, (_req, _res, next) => next(), /middleware changed: POST \/api\/pwned\/batch/);
        const org = require('../routes/orgs');
        rejectsReplacement(org, '/:orgId/members', 0, require('../middleware/auth'), /middleware changed: GET \/api\/orgs\/.*\/members/);
        const { requireStepUp } = require('../middleware/stepUp');
        rejectsReplacement(require('../routes/auth'), '/master-key/rotate', 1, requireStepUp('fixture_unrelated_action'),
            /middleware changed: POST \/api\/auth\/master-key\/rotate/);
        const originalLength = pwned.stack.length;
        try {
            pwned.get('/unclassified-fixture', (_req, res) => res.sendStatus(204));
            assert.throws(createApp, /Unreviewed or duplicate API route: GET \/api\/pwned\/unclassified-fixture/);
        } finally {
            pwned.stack.splice(originalLength);
        }
        console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await prisma.$disconnect();
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
