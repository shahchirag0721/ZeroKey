const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const { generateSecret } = require('../lib/secretSecurity');
const { buildEmailIdentity } = require('../lib/security');
const { hashAuthVerifier } = require('../lib/secretHash');
const { CSRF_COOKIE_NAME, SESSION_COOKIE_NAME, hashSessionToken, parseCookies } = require('../lib/session');
const {
    encryptTwoFactorSecret, generateBase32Secret, generateTotpCode, hashRecoveryCodes, verifyTotpCode,
} = require('../lib/twoFactor');

async function main() {
    assertDisposableSqliteTarget();
    const prisma = require('../prisma/client');
    const { createApp } = require('../server');
    const server = createApp().listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        const deviceId = 'totp-fixture-device';
        function request(route, { method = 'GET', body, device = deviceId, session } = {}) {
            const headers = { 'x-device-id': device };
            if (session) {
                headers.cookie = `${SESSION_COOKIE_NAME}=${session[SESSION_COOKIE_NAME]}; ${CSRF_COOKIE_NAME}=${session[CSRF_COOKIE_NAME]}`;
                headers['x-csrf-token'] = session[CSRF_COOKIE_NAME];
            }
            if (body !== undefined) headers['content-type'] = 'application/json';
            return fetch(`http://127.0.0.1:${server.address().port}/api/auth/${route}`, {
                method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
            });
        }
        const post = (route, body, device) => request(route, { method: 'POST', body, device });
        async function enroll(email, recoveryCodes = []) {
            const password = generateSecret();
            const seed = generateBase32Secret();
            const kdfSalt = generateSecret();
            const user = await prisma.user.create({ data: {
                ...buildEmailIdentity(email), passwordHash: hashAuthVerifier(password), recoveryHash: generateSecret(),
                kdfMaterial: { create: {
                    kdfSalt, argon2MemoryKib: 1024, argon2Iterations: 1, argon2Parallelism: 1,
                    vaultKeyWrappedByMaster: generateSecret(), masterWrapNonce: generateSecret(),
                    vaultKeyWrappedByRecovery: generateSecret(), recoveryWrapNonce: generateSecret(),
                } },
                twoFactor: { create: {
                    isEnabled: true, secretEncrypted: encryptTwoFactorSecret(seed),
                    recoveryCodesHashJson: JSON.stringify(hashRecoveryCodes(recoveryCodes)),
                } },
            } });
            return { id: user.id, email, password, seed, kdfSalt };
        }
        async function challenge({ email, password }) {
            const response = await post('login', { email, password });
            assert.equal(response.status, 200, 'Password stage');
            assert.equal(response.headers.getSetCookie().length, 0, 'Password stage must not issue an authenticated session');
            const data = await response.json();
            assert.ok(data.requiresTwoFactor && data.challengeId, 'Challenge issued');
            return data.challengeId;
        }
        const verify = (challengeId, proof, device) => post('login/2fa-verify', { challengeId, ...proof }, device);
        async function rejects(challengeId, proof, expected, device) {
            const response = await verify(challengeId, proof, device);
            assert.equal(response.status, 400);
            const body = await response.json();
            if (typeof expected === 'string') assert.equal(body.code, expected);
            else assert.match(body.error, expected);
        }
        const recoveryCode = 'KJ36-NW7M';
        const owner = await enroll('totp-fixture@example.test', [recoveryCode, 'P4D8-GK9B']);
        const other = await enroll('other-totp-fixture@example.test');
        const expired = await challenge(owner);
        await prisma.loginTwoFactorChallenge.update({ where: { id: expired }, data: { expiresAt: new Date(0) } });
        await rejects(expired, { code: generateTotpCode(owner.seed) }, /challenge expired/i);
        await rejects(randomUUID(), { code: generateTotpCode(owner.seed) }, /invalid login challenge/i);
        const active = await challenge(owner);
        const replay = await challenge(owner);
        const otherChallenge = await challenge(other);
        const now = Date.now();
        const currentCode = generateTotpCode(owner.seed, now);
        const expiredCode = generateTotpCode(owner.seed, now - 90_000);
        const otherCode = generateTotpCode(other.seed, now);
        assert.equal(verifyTotpCode(owner.seed, expiredCode, { timestampMs: now }).valid, false);
        assert.equal(verifyTotpCode(other.seed, currentCode, { timestampMs: now }).valid, false);
        assert.equal(verifyTotpCode(owner.seed, otherCode, { timestampMs: now }).valid, false);
        await rejects(active, { code: currentCode }, /match this device/i, 'unrelated-device');
        await rejects(otherChallenge, { code: currentCode }, 'TWO_FACTOR_CODE_INVALID');
        await rejects(active, { code: expiredCode }, 'TWO_FACTOR_CODE_INVALID');
        const results = await Promise.all([verify(active, { code: currentCode }), verify(active, { code: currentCode })]);
        assert.deepEqual(results.map(response => response.status).sort(), [200, 400], 'One concurrent request may consume the factor');
        await rejects(replay, { code: currentCode }, 'TOTP_ALREADY_USED');
        assert.equal((await verify(replay, { recoveryCode })).status, 200, 'Unused recovery code signs in');
        await rejects(await challenge(owner), { recoveryCode }, 'TWO_FACTOR_CODE_INVALID');

        if (process.argv.includes('--lifecycle')) {
            const cookiesFrom = response => parseCookies(response.headers.getSetCookie().map(cookie => cookie.split(';', 1)[0]).join('; '));
            const session = cookiesFrom(results.find(response => response.ok));
            const peerLogin = await verify(otherChallenge, { code: generateTotpCode(other.seed) });
            assert.equal(peerLogin.status, 200);
            const peerSession = cookiesFrom(peerLogin);
            async function call(route, expected, options = {}) {
                const response = await request(route, options);
                assert.equal(response.status, expected, `${options.method ?? 'GET'} ${route}`);
                assert.match(response.headers.get('cache-control') ?? '', /no-store/);
                return response;
            }
            const read = (route, expected, credentials = session) => call(route, expected, { session: credentials });
            const write = (route, expected, body, credentials = session, method = 'POST') =>
                call(route, expected, { method, body, session: credentials });
            const sessions = () => prisma.userSession.findMany({ orderBy: { id: 'asc' } });
            const passkeys = () => prisma.userPasskey.findMany({ orderBy: { id: 'asc' } });

            const known = await (await call('prelogin', 200, { method: 'POST', body: { email: owner.email } })).json();
            const unknownEmail = 'unregistered-totp-fixture@example.test';
            const unknown = await (await call('prelogin', 200, { method: 'POST', body: { email: unknownEmail } })).json();
            assert.deepEqual(Object.keys(known).sort(), Object.keys(unknown).sort());
            assert.ok(known.authSalt === owner.kdfSalt && /^[A-Za-z0-9+/]+={0,2}$/.test(unknown.authSalt));
            const wrongPassword = generateSecret();
            const deniedLogin = async email => (await call('login', 400, { method: 'POST', body: { email, password: wrongPassword } })).json();
            const knownDenied = await deniedLogin(owner.email);
            const unknownDenied = await deniedLogin(unknownEmail);
            assert.deepEqual(knownDenied, { error: 'Invalid credentials' });
            assert.deepEqual(unknownDenied, knownDenied);

            const activeSession = await prisma.userSession.findUniqueOrThrow({ where: { sessionTokenHash: hashSessionToken(session[SESSION_COOKIE_NAME]) } });
            assert.equal(activeSession.userId, owner.id);
            await read('session/status', 204);
            await call('session/status', 401, { session, device: 'unrelated-device' });
            const ownerProfile = await (await read('kdf/profile/status', 200)).json();
            const peerProfile = await (await read('kdf/profile/status', 200, peerSession)).json();
            assert.ok(ownerProfile.kdfMaterial.kdfSalt === owner.kdfSalt && peerProfile.kdfMaterial.kdfSalt === other.kdfSalt);
            const status = await (await read('2fa/status', 200)).json();
            assert.deepEqual(status, { enabled: true, method: 'authenticator', enabledAt: null, setupPending: false, recoveryCodesRemaining: 1 });
            const verifierBefore = (await prisma.user.findUniqueOrThrow({ where: { id: owner.id }, select: { passwordHash: true } })).passwordHash;
            await write('verifier/upgrade', 400, { authSecret: 'invalid-format' });
            const unchangedVerifier = await (await write('verifier/upgrade', 200, { authSecret: owner.password })).json();
            assert.deepEqual(unchangedVerifier, { upgraded: false, current: true });
            assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: owner.id }, select: { passwordHash: true } })).passwordHash === verifierBefore);

            const csrfReply = await read('csrf', 200);
            const refreshedCsrf = cookiesFrom(csrfReply)[CSRF_COOKIE_NAME];
            assert.ok(refreshedCsrf && refreshedCsrf !== session[CSRF_COOKIE_NAME]);
            assert.ok((await csrfReply.json()).csrfToken === refreshedCsrf);
            const afterCsrf = await sessions();
            assert.ok(afterCsrf.find(row => row.id === activeSession.id).csrfTokenHash === hashSessionToken(refreshedCsrf));
            await write('logout', 403, {});
            assert.deepEqual(await sessions(), afterCsrf);
            const current = { ...session, [CSRF_COOKIE_NAME]: refreshedCsrf };

            const unavailableRoutes = ['passkeys/register/options', 'passkeys/register/verify', 'passkeys/assertion/options', 'passkeys/assertion/verify'];
            const passkeyRowsBefore = await passkeys();
            const passkeyChallengesBefore = await prisma.passkeyChallenge.count();
            for (const route of unavailableRoutes) {
                const disabled = await write(route, 503, {}, current);
                assert.equal((await disabled.json()).code, 'PASSKEY_VERIFICATION_UNAVAILABLE');
                assert.equal(disabled.headers.getSetCookie().length, 0);
            }
            assert.deepEqual(await passkeys(), passkeyRowsBefore);
            assert.equal(await prisma.passkeyChallenge.count(), passkeyChallengesBefore);
            assert.deepEqual(await sessions(), afterCsrf);
            assert.deepEqual(await (await read('passkeys', 200, current)).json(), { passkeys: [] });

            const rotating = await Promise.all(Array.from({ length: 2 }, () => request('session/rotate', { method: 'POST', session: current })));
            const rotated = rotating.find(response => response.ok);
            assert.equal(rotated?.status, 200);
            assert.ok(rotating.some(response => response.status === 401 || response.status === 403));
            const rotatedCredentials = cookiesFrom(rotated);
            const rotatedBody = await rotated.json();
            const sessionRows = await sessions();
            assert.equal(sessionRows.length, afterCsrf.length + 1);
            assert.ok(sessionRows.find(row => row.id === activeSession.id).revokedAt);
            const replacement = sessionRows.find(row => row.id === rotatedBody.session.id);
            assert.ok(replacement && replacement.deviceId === activeSession.deviceId && replacement.userId === owner.id);
            assert.ok(replacement.sessionTokenHash === hashSessionToken(rotatedCredentials[SESSION_COOKIE_NAME]));
            await read('session/status', 401, current);
            await read('session/status', 204, rotatedCredentials);
            const loggedOut = await write('logout', 200, {}, rotatedCredentials);
            assert.equal(loggedOut.headers.getSetCookie().length, 2);
            assert.ok((await sessions()).find(row => row.id === replacement.id).revokedAt);
            await read('session/status', 401, rotatedCredentials);
            await read('session/status', 204, peerSession);

            const evidence = {
                'POST /api/auth/prelogin': 'Known and unknown synthetic accounts received the same field names and base64-shaped salts. The known account received its own salt. Timing and cross-version response equivalence remain open.',
                'POST /api/auth/login': 'Known and unknown invalid credentials returned the same body. Correct credentials for an MFA account issued a challenge without cookies.',
                'POST /api/auth/login/2fa-verify': 'Actual MFA issued an owner-bound session. The fixture exercised expiry, device and account binding, replay, a single winner under concurrent verification, and one-time recovery codes.',
                'GET /api/auth/2fa/status': 'Authenticated status returned only the public MFA method, state and remaining recovery-code count.',
                'GET /api/auth/kdf/profile/status': 'Two authenticated accounts each received their own vault KDF material.',
                'POST /api/auth/verifier/upgrade': 'Malformed verifier returned 400 and a current verifier returned the explicit no-op result. The stored password hash was unchanged.',
                'GET /api/auth/csrf': 'A fresh cookie and response value matched the persisted session hash. The old matching cookie and header could not authorize a write.',
                'GET /api/auth/passkeys': 'Valid authenticated account with no enrolled passkeys received an empty list.',
                'POST /api/auth/session/rotate': 'Two concurrent rotations yielded one replacement on the same device and owner. The prior session was revoked and only the replacement authorized subsequent status reads.',
                'POST /api/auth/logout': 'Stale CSRF left sessions unchanged. Valid CSRF revoked the replacement and cleared its cookies without affecting the unrelated account.',
                'GET /api/auth/session/status': 'Authenticated sessions returned 204. Wrong-device, rotated and logged-out cookies returned 401.',
            };
            for (const route of unavailableRoutes) {
                evidence[`POST /api/auth/${route}`] = 'A valid authenticated session and CSRF reached the disabled endpoint, which returned 503 without issuing cookies or changing passkeys, passkey challenges or sessions.';
            }
            console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
            return;
        }
        console.log('SQLite MFA login, expired and unknown challenges, device binding, cross-account isolation, replay, concurrency and recovery passed.');
    } finally {
        await new Promise(resolve => server.close(resolve));
        await prisma.$disconnect();
    }
}

main().catch(error => {
    const line = /totp-login-check\.js:\d+/.exec(error.stack || '')?.[0];
    console.error('SQLite MFA fixture failed' + (line ? ' at ' + line : '') + '.');
    process.exitCode = 1;
});
