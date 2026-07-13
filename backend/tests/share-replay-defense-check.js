const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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

async function createShareLink(userId, token, label) {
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
            maxViews: 10,
            viewCount: 0,
            expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
    });
}

async function run() {
    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        const email = `share-replay-${Date.now()}@example.com`;
        const userId = await registerUser(
            email,
            'Share Replay Master Password 2026!',
            'SHARE-RK01-SHARE-RK02'
        );

        const tokenA = buildToken();
        const tokenB = buildToken();
        await createShareLink(userId, tokenA, 'Replay Test A');
        await createShareLink(userId, tokenB, 'Replay Test B');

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

        const [finalA, finalB] = await Promise.all([
            prisma.secretShareLink.findUnique({ where: { token: tokenA } }),
            prisma.secretShareLink.findUnique({ where: { token: tokenB } }),
        ]);
        assert.equal(Number(finalA?.viewCount || 0), 1, 'token A should increment exactly once');
        assert.equal(Number(finalB?.viewCount || 0), 0, 'token B should not increment on mismatched challenge');

        console.log('PASS: share replay defense checks verified');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
});
