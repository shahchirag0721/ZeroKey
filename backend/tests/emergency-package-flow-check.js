const assert = require('node:assert/strict');
require('../lib/disposableTestDatabase').assertDisposableSqliteTarget();
const crypto = require('node:crypto');
const { once } = require('node:events');
const http = require('node:http');
const { argon2id } = require('@noble/hashes/argon2.js');

const { createApp } = require('../server');
const prisma = require('../prisma/client');

const AUTH_PROFILE = {
    memoryKib: 32 * 1024,
    iterations: 2,
    parallelism: 1,
};

const WRAP_PROFILE = {
    memoryKib: 64 * 1024,
    iterations: 3,
    parallelism: 1,
};

let baseUrl = 'http://127.0.0.1:0';

function toBase64(bytes) {
    return Buffer.from(bytes).toString('base64');
}

function fromBase64(value) {
    return Buffer.from(value, 'base64');
}

function toBase64Url(bytes) {
    return Buffer.from(bytes)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function normalizeEmail(email) {
    return String(email).trim().toLowerCase();
}

function parseCookieNameValue(rawSetCookie) {
    const firstPart = String(rawSetCookie || '').split(';')[0] || '';
    const [name, ...valueParts] = firstPart.split('=');
    const cookieName = String(name || '').trim();
    if (!cookieName) return null;
    return {
        name: cookieName,
        value: valueParts.join('=').trim(),
    };
}

function buildCookieHeader(cookieJar) {
    return Object.entries(cookieJar || {})
        .filter(([, value]) => typeof value === 'string' && value.length > 0)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
}

function updateCookieJar(cookieJar, setCookieHeader) {
    if (!cookieJar) return;
    const values = Array.isArray(setCookieHeader)
        ? setCookieHeader
        : (setCookieHeader ? [setCookieHeader] : []);
    for (const entry of values) {
        const parsed = parseCookieNameValue(entry);
        if (!parsed) continue;
        cookieJar[parsed.name] = parsed.value;
    }
}

function deriveArgon2Bytes(secret, salt, profile, dkLen) {
    return Buffer.from(argon2id(secret, salt, {
        t: profile.iterations,
        m: profile.memoryKib,
        p: profile.parallelism,
        dkLen,
        version: 0x13,
    }));
}

function deriveAuthSecret(masterPassword, authSaltBase64) {
    return toBase64(deriveArgon2Bytes(masterPassword, fromBase64(authSaltBase64), AUTH_PROFILE, 32));
}

function deriveRecoverySecret(recoveryKey, email) {
    const salt = Buffer.from(`recovery:${normalizeEmail(email)}:zerokey:v2`, 'utf8');
    return toBase64(deriveArgon2Bytes(recoveryKey, salt, AUTH_PROFILE, 32));
}

function encryptWithKeyBytes(plaintextBytes, keyBytes) {
    const nonce = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, nonce);
    const encrypted = Buffer.concat([cipher.update(plaintextBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
        ciphertext: toBase64(Buffer.concat([encrypted, authTag])),
        nonce: toBase64(nonce),
    };
}

function createVaultBootstrap(masterPassword, recoveryKey) {
    const kdfSalt = crypto.randomBytes(16);
    const vaultKey = crypto.randomBytes(32);
    const masterWrapKey = deriveArgon2Bytes(masterPassword, kdfSalt, WRAP_PROFILE, 32);
    const recoveryWrapKey = deriveArgon2Bytes(recoveryKey, kdfSalt, WRAP_PROFILE, 32);

    const wrappedByMaster = encryptWithKeyBytes(vaultKey, masterWrapKey);
    const wrappedByRecovery = encryptWithKeyBytes(vaultKey, recoveryWrapKey);

    return {
        material: {
            kdfAlgorithm: 'argon2id',
            kdfSalt: toBase64(kdfSalt),
            argon2MemoryKib: WRAP_PROFILE.memoryKib,
            argon2Iterations: WRAP_PROFILE.iterations,
            argon2Parallelism: WRAP_PROFILE.parallelism,
            vaultKeyWrappedByMaster: wrappedByMaster.ciphertext,
            masterWrapNonce: wrappedByMaster.nonce,
            vaultKeyWrappedByRecovery: wrappedByRecovery.ciphertext,
            recoveryWrapNonce: wrappedByRecovery.nonce,
            keyVersion: 1,
        },
    };
}

function request(path, options = {}) {
    const url = new URL(`${baseUrl}${path}`);
    const method = options.method || 'GET';
    const headers = { ...(options.headers || {}) };
    const cookieJar = options.cookieJar || null;
    const explicitDeviceId = typeof options.deviceId === 'string' ? options.deviceId.trim() : '';
    if (explicitDeviceId && !headers['x-device-id'] && !headers['X-Device-Id']) {
        headers['x-device-id'] = explicitDeviceId;
    }
    const requestDeviceId = String(headers['x-device-id'] || headers['X-Device-Id'] || '').trim();
    if (cookieJar && requestDeviceId) {
        cookieJar.__deviceId = requestDeviceId;
    }
    if (cookieJar && cookieJar.__deviceId && !headers['x-device-id'] && !headers['X-Device-Id']) {
        headers['x-device-id'] = cookieJar.__deviceId;
    }
    if (cookieJar && !headers.Cookie && !headers.cookie) {
        const cookieHeader = buildCookieHeader(cookieJar);
        if (cookieHeader) {
            headers.Cookie = cookieHeader;
        }
    }
    const body = options.body || null;
    const payload = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
    if (payload && !headers['Content-Length'] && !headers['content-length']) {
        headers['Content-Length'] = Buffer.byteLength(payload);
    }
    if (payload && !headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
    }
    headers.Connection = 'close';

    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: url.hostname,
                port: url.port,
                path: `${url.pathname}${url.search}`,
                method,
                headers,
                signal: AbortSignal.timeout(10_000),
            },
            (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    const rawBody = Buffer.concat(chunks).toString('utf8');
                    let parsedBody = rawBody;
                    try {
                        parsedBody = JSON.parse(rawBody);
                    } catch (_error) {
                        // Keep text body.
                    }
                    updateCookieJar(cookieJar, res.headers['set-cookie']);
                    resolve({
                        status: res.statusCode || 0,
                        headers: res.headers,
                        body: parsedBody,
                    });
                });
            }
        );

        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

async function registerAndLogin({ email, masterPassword, recoveryKey, deviceId }) {
    const cookieJar = {};
    const bootstrap = createVaultBootstrap(masterPassword, recoveryKey);
    const authSecret = deriveAuthSecret(masterPassword, bootstrap.material.kdfSalt);
    const recoverySecret = deriveRecoverySecret(recoveryKey, email);

    const registerRes = await request('/api/auth/register', {
        method: 'POST',
        headers: { 'x-device-id': deviceId },
        body: {
            email,
            password: authSecret,
            authSalt: bootstrap.material.kdfSalt,
            recoverySecret,
            kdfMaterial: bootstrap.material,
        },
    });
    assert.equal(registerRes.status, 201, `register failed for ${email}`);

    const preloginRes = await request('/api/auth/prelogin', {
        method: 'POST',
        body: { email },
    });
    assert.equal(preloginRes.status, 200, `prelogin failed for ${email}`);

    const loginRes = await request('/api/auth/login', {
        method: 'POST',
        cookieJar,
        headers: { 'x-device-id': deviceId },
        body: {
            email,
            password: deriveAuthSecret(masterPassword, preloginRes.body.authSalt),
        },
    });
    assert.equal(loginRes.status, 200, `login failed for ${email}`);
    assert.ok(typeof cookieJar.zk_sid === 'string' && cookieJar.zk_sid.length > 0, 'session cookie missing');
    assert.ok(typeof cookieJar.zk_csrf === 'string' && cookieJar.zk_csrf.length > 0, 'csrf cookie missing');

    return {
        userId: String(registerRes.body.userId || ''),
        cookieJar,
        authSecret,
    };
}

async function performEmergencyStepUp({ cookieJar, authSecret }) {
    const headers = { 'x-csrf-token': cookieJar.zk_csrf };
    const challenge = await request('/api/auth/step-up/challenge', {
        method: 'POST', cookieJar, headers, body: { action: 'emergency_approve' },
    });
    assert.equal(challenge.status, 200, 'emergency step-up challenge should be issued');
    const verification = await request('/api/auth/step-up/verify', {
        method: 'POST', cookieJar, headers, body: { challengeId: challenge.body.challengeId, authSecret },
    });
    assert.equal(verification.status, 200, 'emergency step-up should verify the derived credential');
    assert.equal(verification.body.action, 'emergency_approve');
}

function buildPackagePayload() {
    return {
        packageVersion: 1,
        emergencyPackageCiphertext: toBase64(crypto.randomBytes(80)),
        emergencyPackageNonce: toBase64(crypto.randomBytes(12)),
        ownerEphemeralPublicKey: toBase64Url(crypto.randomBytes(65)),
        granteePublicKey: toBase64Url(crypto.randomBytes(65)),
    };
}

async function run() {
    const server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
        const ownerEmail = `ea-owner-${Date.now()}@example.com`;
        const granteeEmail = `ea-grantee-${Date.now()}@example.com`;
        const owner = await registerAndLogin({
            email: ownerEmail,
            masterPassword: 'Owner Master Passphrase 2026!',
            recoveryKey: 'OWNER-RK01-OWNER-RK02',
            deviceId: 'owner-device-1',
        });
        const grantee = await registerAndLogin({
            email: granteeEmail,
            masterPassword: 'Grantee Master Passphrase 2026!',
            recoveryKey: 'GRANT-RK01-GRANT-RK02',
            deviceId: 'grantee-device-1',
        });

        const createRes = await request('/api/emergency-access/request', {
            method: 'POST',
            cookieJar: owner.cookieJar,
            headers: {
                'x-csrf-token': owner.cookieJar.zk_csrf,
            },
            body: {
                granteeEmail,
                waitHours: 1,
                note: 'Security test request',
                ...buildPackagePayload(),
            },
        });
        assert.equal(createRes.status, 201, 'emergency request creation failed');
        const requestId = String(createRes.body?.request?.id || '').trim();
        assert.ok(requestId, 'emergency request id missing');
        assert.equal(Boolean(createRes.body?.request?.hasEmergencyPackage), true, 'package should be attached at create');

        await prisma.emergencyAccessRequest.update({ where: { id: requestId }, data: { granteeUserId: null } });
        const incomingSnapshot = await request('/api/emergency-access', {
            cookieJar: grantee.cookieJar,
        });
        assert.equal(incomingSnapshot.status, 200, 'grantee snapshot load failed');
        const incoming = Array.isArray(incomingSnapshot.body?.incoming) ? incomingSnapshot.body.incoming : [];
        assert.ok(incoming.some((entry) => String(entry?.id || '') === requestId), 'incoming request not found for grantee');
        assert.equal((await prisma.emergencyAccessRequest.findUnique({ where: { id: requestId } })).granteeUserId, null,
            'reading incoming emergency requests must not bind ownership');
        const requestBeforeDecline = await prisma.emergencyAccessRequest.findUniqueOrThrow({ where: { id: requestId } });
        const declineAsOwner = await request(`/api/emergency-access/${requestId}/decline`, {
            method: 'POST', cookieJar: owner.cookieJar,
            headers: { 'x-csrf-token': owner.cookieJar.zk_csrf }, body: {},
        });
        assert.equal(declineAsOwner.status, 404, 'a request owner must not act as the grantee');
        assert.deepEqual(await prisma.emergencyAccessRequest.findUniqueOrThrow({ where: { id: requestId } }), requestBeforeDecline);

        const preStepUpFetch = await request(`/api/emergency-access/${requestId}/package`, {
            cookieJar: grantee.cookieJar,
        });
        assert.equal(preStepUpFetch.status, 403, 'package fetch should require step-up first');
        assert.equal(Boolean(preStepUpFetch.body?.stepUpRequired), true, 'step-up gate payload missing');

        await performEmergencyStepUp(grantee);
        const lockedBeforeApproval = await request(`/api/emergency-access/${requestId}/package`, {
            cookieJar: grantee.cookieJar,
        });
        assert.equal(lockedBeforeApproval.status, 409, 'package should stay locked before approval');

        const approveRes = await request(`/api/emergency-access/${requestId}/approve`, {
            method: 'POST',
            cookieJar: grantee.cookieJar,
            headers: {
                'x-csrf-token': grantee.cookieJar.zk_csrf,
            },
            body: {},
        });
        assert.equal(approveRes.status, 200, 'approve failed');
        assert.equal(String(approveRes.body?.request?.status || ''), 'approved', 'request status should be approved');
        assert.equal((await prisma.emergencyAccessRequest.findUnique({ where: { id: requestId } })).granteeUserId, grantee.userId,
            'approval must bind the verified recipient');

        const lockedDuringWaitWindow = await request(`/api/emergency-access/${requestId}/package`, {
            cookieJar: grantee.cookieJar,
        });
        assert.equal(lockedDuringWaitWindow.status, 409, 'package should stay locked until wait window completes');

        await prisma.emergencyAccessRequest.update({
            where: { id: requestId },
            data: {
                createdAt: new Date(Date.now() - (2 * 60 * 60 * 1000)),
            },
        });

        const releasedFetch = await request(`/api/emergency-access/${requestId}/package`, {
            cookieJar: grantee.cookieJar,
        });
        assert.equal(releasedFetch.status, 200, 'package should be accessible after approval + wait window');
        const pkg = releasedFetch.body?.package || {};
        assert.equal(String(pkg.requestId || ''), requestId, 'package requestId mismatch');
        assert.ok(typeof pkg.emergencyPackageCiphertext === 'string' && pkg.emergencyPackageCiphertext.length > 0, 'ciphertext missing');
        assert.ok(typeof pkg.emergencyPackageNonce === 'string' && pkg.emergencyPackageNonce.length > 0, 'nonce missing');
        assert.ok(typeof pkg.ownerEphemeralPublicKey === 'string' && pkg.ownerEphemeralPublicKey.length > 0, 'owner public key missing');
        assert.ok(typeof pkg.granteePublicKey === 'string' && pkg.granteePublicKey.length > 0, 'grantee public key missing');
        assert.equal(Object.prototype.hasOwnProperty.call(pkg, 'plaintext'), false, 'plaintext should never be exposed');

        const refreshedRequest = await prisma.emergencyAccessRequest.findUnique({
            where: { id: requestId },
            select: { emergencyPackageReleasedAt: true },
        });
        assert.ok(refreshedRequest?.emergencyPackageReleasedAt, 'release timestamp should be persisted after grantee fetch');

        const ownerPackageUpdateWithoutStepUp = await request(`/api/emergency-access/${requestId}/package`, {
            method: 'POST',
            cookieJar: owner.cookieJar,
            headers: {
                'x-csrf-token': owner.cookieJar.zk_csrf,
            },
            body: buildPackagePayload(),
        });
        assert.equal(ownerPackageUpdateWithoutStepUp.status, 403, 'owner package update should require step-up');

        await performEmergencyStepUp(owner);
        const ownerPackageUpdateWithStepUp = await request(`/api/emergency-access/${requestId}/package`, {
            method: 'POST',
            cookieJar: owner.cookieJar,
            headers: {
                'x-csrf-token': owner.cookieJar.zk_csrf,
            },
            body: buildPackagePayload(),
        });
        assert.equal(ownerPackageUpdateWithStepUp.status, 200, 'owner package update with step-up should succeed');

        const revoke = (actor) => request(`/api/emergency-access/${requestId}/revoke`, {
            method: 'POST', cookieJar: actor.cookieJar, headers: { 'x-csrf-token': actor.cookieJar.zk_csrf }, body: {},
        });
        const loadRequest = () => prisma.emergencyAccessRequest.findUniqueOrThrow({ where: { id: requestId } });
        const beforeRevoke = await loadRequest();
        assert.equal((await revoke(grantee)).status, 404, 'the grantee cannot revoke on the owner’s behalf');
        assert.deepEqual(await loadRequest(), beforeRevoke);

        const ownerRevokes = await Promise.all([revoke(owner), revoke(owner)]);
        assert.deepEqual(ownerRevokes.map(result => result.status).sort(), [200, 409]);
        const revokedRequest = await loadRequest();
        assert.equal(revokedRequest.status, 'revoked');
        assert.ok(revokedRequest.revokedAt instanceof Date);
        assert.equal(await prisma.activityEvent.count({ where: {
            userId: owner.userId, action: 'emergency_access_revoked', targetId: requestId,
        } }), 1);

        await performEmergencyStepUp(grantee);
        const revokedFetch = await request(`/api/emergency-access/${requestId}/package`, { cookieJar: grantee.cookieJar });
        assert.equal(revokedFetch.status, 409);
        assert.equal(Object.hasOwn(revokedFetch.body, 'package'), false);
        assert.deepEqual(await loadRequest(), revokedRequest);

        console.log('PASS: emergency package flow verified (step-up + wait-window + ciphertext-only release).');
        const evidence = {
            'POST /api/emergency-access/request': 'Owner created an emergency request with the encrypted package through the HTTP handler.',
            'GET /api/emergency-access': 'The named grantee loaded the invitation without binding or mutating the pending request.',
            'POST /api/emergency-access/:id/decline': 'An owner acting as grantee was denied. The full request record stayed unchanged.',
            'POST /api/emergency-access/:id/approve': 'An authorized grantee approved with action-specific step-up and became the bound recipient.',
            'GET /api/emergency-access/:id/package': 'Recipient retrieval required step-up, approval and wait-window completion. Successful release served ciphertext and persisted its release timestamp. Revocation blocked subsequent retrieval even after fresh step-up.',
            'POST /api/emergency-access/:id/package': 'Owner replacement was denied without step-up and succeeded with the authorized grant.',
            'POST /api/emergency-access/:id/revoke': 'Recipient revocation was denied with unchanged state. Concurrent owner revocations produced one transition, one audit event and one conflict.',
        };
        console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error('FAIL:', error);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failures during test teardown.
    }
});
