const assert = require('node:assert/strict');
const { once } = require('node:events');
const crypto = require('node:crypto');
const http = require('node:http');
const { argon2id } = require('@noble/hashes/argon2.js');
require('../lib/disposableTestDatabase').assertDisposableSqliteTarget();
const { buildEmailIdentity } = require('../lib/security');
const { generateSecret } = require('../lib/secretSecurity');
const { createCsrfToken, createSessionToken, hashSessionToken, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } = require('../lib/session');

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

function toBase64Url(bytes) {
    return toBase64(bytes)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function fromBase64(value) {
    return Buffer.from(value, 'base64');
}

function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

function normalizeToken(value) {
    return String(value || '')
        .trim()
        .replace(/[^A-Za-z0-9_-]/g, '');
}

function buildToken() {
    return normalizeToken(
        crypto.randomBytes(24)
            .toString('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/g, '')
    );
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
        kdfMaterial: {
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

async function registerUser(email, masterPassword, recoveryKey) {
    const bootstrap = createVaultBootstrap(masterPassword, recoveryKey);
    const authSecret = deriveAuthSecret(masterPassword, bootstrap.kdfMaterial.kdfSalt);
    const recoverySecret = deriveRecoverySecret(recoveryKey, email);

    const res = await request('/api/auth/register', {
        method: 'POST',
        headers: { 'x-device-id': `share-test-device-${Date.now()}` },
        body: {
            email,
            password: authSecret,
            authSalt: bootstrap.kdfMaterial.kdfSalt,
            recoverySecret,
            kdfMaterial: bootstrap.kdfMaterial,
        },
    });
    assert.equal(res.status, 201, 'test user register failed');
    const userId = String(res.body?.userId || '').trim();
    assert.ok(userId, 'registered user id missing');
    return userId;
}

async function createShareLink(userId, token, label, overrides = {}) {
    return prisma.secretShareLink.create({
        data: {
            userId,
            token,
            itemType: 'login',
            itemLabel: label,
            shareMode: 'recipient_key',
            shareCryptoVersion: 1,
            encryptedPayload: toBase64(crypto.randomBytes(96)),
            payloadNonce: toBase64(crypto.randomBytes(12)),
            sealedShareKey: toBase64(crypto.randomBytes(64)),
            sealedShareKeyNonce: toBase64(crypto.randomBytes(12)),
            recipientPublicKey: toBase64Url(crypto.randomBytes(65)),
            senderEphemeralPublicKey: toBase64Url(crypto.randomBytes(65)),
            maxViews: overrides.maxViews || 10,
            viewCount: overrides.viewCount || 0,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
    });
}

async function sessionHeaders(userId, label) {
    const device = await prisma.userDevice.create({ data: { userId, deviceId: label, deviceNumber: 99, label } });
    const session = createSessionToken();
    const csrf = createCsrfToken();
    await prisma.userSession.create({ data: {
        userId, deviceId: device.id, sessionTokenHash: hashSessionToken(session), csrfTokenHash: hashSessionToken(csrf),
        expiresAt: new Date(Date.now() + 300_000),
    } });
    return { cookie: `${SESSION_COOKIE_NAME}=${session}; ${CSRF_COOKIE_NAME}=${csrf}`, 'x-csrf-token': csrf, 'x-device-id': label };
}

async function run() {
    const server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
        const email = `share-replay-${Date.now()}@example.com`;
        const userId = await registerUser(
            email,
            'Share Replay Master Password 2026!',
            'SHARE-RK01-SHARE-RK02'
        );

        const tokenA = buildToken();
        const tokenB = buildToken();
        const tokenC = buildToken();
        await createShareLink(userId, tokenA, 'Replay Test A');
        const shareB = await createShareLink(userId, tokenB, 'Replay Test B');
        await createShareLink(userId, tokenC, 'Max Views Race Test', { maxViews: 1 });
        const meta = await request(`/api/share/public/${tokenA}/meta`);
        assert.equal(meta.status, 200);
        assert.deepEqual(Object.keys(meta.body.share).sort(), ['expiresAt', 'itemLabel', 'itemType', 'maxViews', 'remainingViews',
            'requiresAccessCode', 'shareCryptoVersion', 'shareMode', 'status', 'token', 'viewCount']);
        assert.equal(meta.body.share.viewCount, 0);

        const challengeA = await request(`/api/share/public/${tokenA}/open/challenge`, {
            method: 'POST',
            headers: {
                'user-agent': 'share-replay-suite/1.0',
            },
        });
        assert.equal(challengeA.status, 200, 'share open challenge should be created');
        const challengeAId = String(challengeA.body?.challengeId || '').trim();
        assert.ok(challengeAId, 'challenge id missing for token A');

        const openA = await request(`/api/share/public/${tokenA}/open`, {
            method: 'POST',
            headers: {
                'user-agent': 'share-replay-suite/1.0',
            },
            body: {
                openChallengeId: challengeAId,
            },
        });
        assert.equal(openA.status, 200, 'share open should succeed with fresh challenge');
        assert.equal(
            String(openA.body?.share?.token || ''),
            tokenA,
            'opened share token mismatch'
        );

        const replayOpenA = await request(`/api/share/public/${tokenA}/open`, {
            method: 'POST',
            headers: {
                'user-agent': 'share-replay-suite/1.0',
            },
            body: {
                openChallengeId: challengeAId,
            },
        });
        assert.equal(replayOpenA.status, 400, 'replayed challenge should fail');

        const contextChallenge = await request(`/api/share/public/${tokenA}/open/challenge`, {
            method: 'POST',
            headers: {
                'user-agent': 'share-replay-suite/1.0',
            },
        });
        assert.equal(contextChallenge.status, 200, 'context test challenge should be issued');
        const contextChallengeId = String(contextChallenge.body?.challengeId || '').trim();
        assert.ok(contextChallengeId, 'context test challenge id missing');

        const mismatchedOpen = await request(`/api/share/public/${tokenB}/open`, {
            method: 'POST',
            headers: {
                'user-agent': 'share-replay-suite/1.0',
            },
            body: {
                openChallengeId: contextChallengeId,
            },
        });
        assert.equal(mismatchedOpen.status, 400, 'context-mismatched challenge should fail');

        const expiryChallenge = await request(`/api/share/public/${tokenA}/open/challenge`, {
            method: 'POST',
            headers: {
                'user-agent': 'share-replay-suite/1.0',
            },
        });
        assert.equal(expiryChallenge.status, 200, 'expiry test challenge should be issued');
        const expiryChallengeId = String(expiryChallenge.body?.challengeId || '').trim();
        assert.ok(expiryChallengeId, 'expiry challenge id missing');

        await prisma.loginTwoFactorChallenge.update({
            where: { id: expiryChallengeId },
            data: {
                expiresAt: new Date(Date.now() - 60 * 1000),
            },
        });

        const expiredOpen = await request(`/api/share/public/${tokenA}/open`, {
            method: 'POST',
            headers: {
                'user-agent': 'share-replay-suite/1.0',
            },
            body: {
                openChallengeId: expiryChallengeId,
            },
        });
        assert.equal(expiredOpen.status, 400, 'expired challenge should fail');

        const [maxViewChallengeA, maxViewChallengeB] = await Promise.all([
            request(`/api/share/public/${tokenC}/open/challenge`, {
                method: 'POST',
                headers: {
                    'user-agent': 'share-replay-suite/1.0',
                },
            }),
            request(`/api/share/public/${tokenC}/open/challenge`, {
                method: 'POST',
                headers: {
                    'user-agent': 'share-replay-suite/1.0',
                },
            }),
        ]);
        assert.equal(maxViewChallengeA.status, 200, 'first max-view challenge should be issued');
        assert.equal(maxViewChallengeB.status, 200, 'second max-view challenge should be issued');

        const maxViewOpenResults = await Promise.all([
            request(`/api/share/public/${tokenC}/open`, {
                method: 'POST',
                headers: {
                    'user-agent': 'share-replay-suite/1.0',
                },
                body: {
                    openChallengeId: String(maxViewChallengeA.body?.challengeId || '').trim(),
                },
            }),
            request(`/api/share/public/${tokenC}/open`, {
                method: 'POST',
                headers: {
                    'user-agent': 'share-replay-suite/1.0',
                },
                body: {
                    openChallengeId: String(maxViewChallengeB.body?.challengeId || '').trim(),
                },
            }),
        ]);
        assert.deepEqual(
            maxViewOpenResults.map((entry) => entry.status).sort((left, right) => left - right),
            [200, 410],
            'concurrent opens must allow exactly one maxViews=1 reveal'
        );

        const [finalA, finalB, finalC] = await Promise.all([
            prisma.secretShareLink.findUnique({ where: { token: tokenA } }),
            prisma.secretShareLink.findUnique({ where: { token: tokenB } }),
            prisma.secretShareLink.findUnique({ where: { token: tokenC } }),
        ]);
        assert.equal(Number(finalA?.viewCount || 0), 1, 'token A should increment exactly once');
        assert.equal(Number(finalB?.viewCount || 0), 0, 'token B should not increment on mismatched challenge');
        assert.equal(Number(finalC?.viewCount || 0), 1, 'maxViews=1 token should increment exactly once');

        const peer = await prisma.user.create({ data: {
            ...buildEmailIdentity('share-scope-peer@example.test'), passwordHash: generateSecret(), recoveryHash: generateSecret(),
        }, select: { id: true } });
        const peerLink = await createShareLink(peer.id, buildToken(), 'Peer share');
        const ownerHeaders = await sessionHeaders(userId, 'owner-shares');
        const peerHeaders = await sessionHeaders(peer.id, 'peer-shares');
        const owned = await request('/api/share', { headers: ownerHeaders });
        assert.equal(owned.status, 200);
        assert.deepEqual(new Set(owned.body.links.map(link => link.token)), new Set([tokenA, tokenB, tokenC]));
        assert.ok(owned.body.links.every(link => !Object.hasOwn(link, 'sealedShareKey') && !Object.hasOwn(link, 'encryptedPayload')));
        const peerList = await request('/api/share', { headers: peerHeaders });
        assert.equal(peerList.status, 200);
        assert.deepEqual(peerList.body.links.map(link => link.id), [peerLink.id]);
        const revoke = headers => request(`/api/share/${shareB.id}/revoke`, { method: 'POST', headers, body: {} });
        assert.equal((await revoke(peerHeaders)).status, 404);
        assert.deepEqual(await prisma.secretShareLink.findUniqueOrThrow({ where: { id: shareB.id } }), finalB);
        const ownerRevoke = await revoke(ownerHeaders);
        assert.equal(ownerRevoke.status, 200);
        assert.equal(ownerRevoke.body.link.status, 'revoked');
        assert.ok((await prisma.secretShareLink.findUniqueOrThrow({ where: { id: shareB.id } })).revokedAt);
        const revokedMeta = await request(`/api/share/public/${tokenB}/meta`);
        assert.equal(revokedMeta.status, 410);
        assert.equal(revokedMeta.body.share.status, 'revoked');
        assert.deepEqual(await prisma.secretShareLink.findUniqueOrThrow({ where: { id: peerLink.id } }), peerLink);

        console.log('PASS: share replay defense checks verified');
        const evidence = {
            'GET /api/share/public/:token/meta': 'A valid share returned only the documented public metadata. A revoked link returned gone.',
            'POST /api/share/public/:token/open/challenge': 'Issued scoped challenges for valid synthetic shares.',
            'POST /api/share/public/:token/open': 'Fresh challenge allowed the owner-prepared encrypted payload. Consumed, expired and mismatched challenges were rejected. One allowed view won under concurrency.',
            'GET /api/share': 'Authenticated list was account-scoped and excluded ciphertext and sealed key fields.',
            'POST /api/share/:id/revoke': 'Foreign revocation was rejected with the entire target row intact. The owner revoked the link and public metadata reflected the state.',
        };
        console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
    } finally {
        await new Promise((resolve) => server.close(resolve));
        await prisma.$disconnect();
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
});
