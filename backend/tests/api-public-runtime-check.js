const assert = require('node:assert/strict');
const { once } = require('node:events');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const { publicAdmissions } = require('../lib/apiRoutePolicy');

async function main() {
    assertDisposableSqliteTarget();
    const { createApp } = require('../server');
    const prisma = require('../prisma/client');
    const realFetch = globalThis.fetch;
    let geolocationLookups = 0;
    let origin;
    globalThis.fetch = (url, options) => {
        if (url === 'https://ipapi.co/country/') {
            geolocationLookups++;
            return Promise.resolve(new Response('', { status: 503 }));
        }
        assert.equal(new URL(url).origin, origin, 'Public route fixture must stay offline.');
        return realFetch(url, options);
    };

    const evidence = {};
    const snapshot = () => prisma.$transaction([
        prisma.user.count(), prisma.userSession.count(), prisma.userKdfMaterial.count(),
        prisma.userKeyEnvelope.count(), prisma.vaultPassword.count(), prisma.secretShareLink.count(),
    ]);
    const server = createApp().listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        origin = `http://127.0.0.1:${server.address().port}`;
        const before = await snapshot();
        async function check(key, status, verify, observation, body, extraHeaders = {}, contentType = 'application/json') {
            const [method, route] = key.split(' ');
            const response = await fetch(origin + route.replace(':token', 'fixture-link-missing'), {
                method, headers: { ...extraHeaders, ...(body !== undefined && { 'content-type': 'application/json' }) },
                ...(body !== undefined && { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5000),
            });
            assert.equal(response.status, status, key);
            assert.equal(response.headers.get('set-cookie'), null, key);
            assert.equal(response.headers.get('content-type')?.split(';')[0], contentType, key);
            verify(contentType === 'application/json' ? await response.json() : await response.text());
            evidence[key] = observation;
        }
        const verifyError = expected => body => assert.deepEqual(body, { error: expected });
        await check('GET /', 200, body => assert.equal(body, 'ZeroKey API is running'), 'Public service health response.',
            undefined, {}, 'text/html');
        await check('GET /api/auth/passkeys/status', 200, body => assert.deepEqual(body, { available: false }),
            'Unavailable capability is reported explicitly.');
        for (const path of ['options', 'verify']) {
            await check(`POST /api/auth/passkeys/login/${path}`, 503,
                body => assert.equal(body.code, 'PASSKEY_VERIFICATION_UNAVAILABLE'), 'Unsupported public ceremony fails closed.', {});
        }
        await check('POST /api/auth/argon2/calibrate', 200, body => {
            assert.equal(body.deviceClass, 'mobile');
            assert.equal(body.benchmarkMs, 5000);
            assert.ok(Number.isInteger(body.profileVersion) && body.authProfile && body.vaultProfile);
        }, 'Valid calibration response and upper benchmark clamp.', { deviceClass: 'mobile', benchmarkMs: 9000 });

        const rejectedInputs = {
            'POST /api/auth/prelogin': 'Email is required.',
            'POST /api/auth/register': 'Email, auth secret, auth salt, and recovery secret are required.',
            'POST /api/auth/login': 'Email and password are required.',
            'POST /api/auth/login/2fa-verify': 'challengeId is required.',
            'POST /api/auth/recovery/unlock': 'Email and recovery secret are required.',
            'POST /api/auth/recovery/reset': 'Missing required recovery reset fields.',
            'POST /api/auth/account-deletion/cancel': 'Email and recovery secret are required.',
            'POST /api/pwned/public-check': 'Provide one five-character hexadecimal prefix.',
        };
        for (const [key, message] of Object.entries(rejectedInputs)) {
            await check(key, 400, verifyError(message), 'Missing or invalid request fields rejected with the exact public response.', {});
        }
        await check('GET /api/billing/context', 200, body => {
            assert.deepEqual(body, { countryCode: 'GB', currencyCode: 'GBP', source: 'accept_language' });
        }, 'Public country/currency response falls back to locale when the mocked geolocation provider is unavailable.',
        undefined, { 'accept-language': 'en-GB' });
        assert.equal(geolocationLookups, 1);
        await check('POST /api/billing/webhooks/provider', 503, body => {
            assert.equal(body.code, 'BILLING_WEBHOOK_DISABLED');
        }, 'Unconfigured webhook fails closed before any billing mutation.', {});

        for (const [method, suffix] of [['GET', 'meta'], ['POST', 'open/challenge'], ['POST', 'open']]) {
            await check(`${method} /api/share/public/:token/${suffix}`, 404, verifyError('Share link not found.'),
                'Unrecognized synthetic share token returns a generic response without vault data.', method === 'POST' ? {} : undefined);
        }
        assert.deepEqual(Object.keys(evidence).sort(), Object.keys(publicAdmissions).sort());
        assert.deepEqual(await snapshot(), before, 'Public requests in this fixture must not create users, sessions, vault records or shares.');
        console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
    } finally {
        globalThis.fetch = realFetch;
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await prisma.$disconnect();
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
