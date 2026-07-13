const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { argon2id } = require('@noble/hashes/argon2.js');

process.env.SECURITY_ALERT_WEBHOOK_URL = process.env.SECURITY_ALERT_WEBHOOK_URL || 'https://alerts.example.test/recovery';
process.env.SECURITY_ALERT_WEBHOOK_SECRET = process.env.SECURITY_ALERT_WEBHOOK_SECRET || 'recovery-alert-secret-0123456789-abcdefghijk';
process.env.SECURITY_ALERT_WEBHOOK_KEY_ID = process.env.SECURITY_ALERT_WEBHOOK_KEY_ID || 'recovery-test-key';

const originalFetch = global.fetch;
const capturedRecoveryAlerts = [];
global.fetch = async (url, options = {}) => {
    const body = String(options?.body || '');
    let parsedBody = null;
    try {
        parsedBody = JSON.parse(body);
    } catch {
        parsedBody = null;
    }
    capturedRecoveryAlerts.push({
        url: String(url || ''),
        method: String(options?.method || 'GET').toUpperCase(),
        headers: options?.headers || {},
        body: parsedBody,
    });
    return {
        ok: true,
        status: 202,
        async text() {
            return '';
        },
        async json() {
            return {};
        },
    };
};

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { hashSessionToken } = require('../lib/session');

const AUTH_PROFILE_DEFAULT = {
    memoryKib: 32 * 1024,
    iterations: 2,
    parallelism: 1,
};

const WRAP_PROFILE_DEFAULT = {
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

function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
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

function deriveAuthSecret(masterPassword, authSaltBase64, profile = AUTH_PROFILE_DEFAULT) {
    return toBase64(deriveArgon2Bytes(masterPassword, fromBase64(authSaltBase64), profile, 32));
}

function deriveRecoverySecret(recoveryKey, email, profile = AUTH_PROFILE_DEFAULT) {
    const salt = Buffer.from(`recovery:${normalizeEmail(email)}:zerokey:v2`, 'utf8');
    return toBase64(deriveArgon2Bytes(recoveryKey, salt, profile, 32));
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

function decryptWithKeyBytes(ciphertextBase64, nonceBase64, keyBytes) {
    const payload = fromBase64(ciphertextBase64);
    const data = payload.subarray(0, payload.length - 16);
    const authTag = payload.subarray(payload.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, fromBase64(nonceBase64));
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(data), decipher.final()]);
}

function createVaultBootstrap(masterPassword, recoveryKey) {
    const kdfSalt = crypto.randomBytes(16);
    const vaultKey = crypto.randomBytes(32);
    const masterWrapKey = deriveArgon2Bytes(masterPassword, kdfSalt, WRAP_PROFILE_DEFAULT, 32);
    const recoveryWrapKey = deriveArgon2Bytes(recoveryKey, kdfSalt, WRAP_PROFILE_DEFAULT, 32);

    const wrappedByMaster = encryptWithKeyBytes(vaultKey, masterWrapKey);
    const wrappedByRecovery = encryptWithKeyBytes(vaultKey, recoveryWrapKey);

    return {
        material: {
            kdfAlgorithm: 'argon2id',
            kdfSalt: toBase64(kdfSalt),
            argon2MemoryKib: WRAP_PROFILE_DEFAULT.memoryKib,
            argon2Iterations: WRAP_PROFILE_DEFAULT.iterations,
            argon2Parallelism: WRAP_PROFILE_DEFAULT.parallelism,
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
            },
            (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    const rawBody = Buffer.concat(chunks).toString('utf8');
                    let parsedBody = rawBody;
                    try {
                        parsedBody = JSON.parse(rawBody);
                    } catch (_err) {
                        // keep text as-is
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

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(checkFn, timeoutMs = 2000, intervalMs = 50) {
    const startedAt = Date.now();
    while ((Date.now() - startedAt) < timeoutMs) {
        if (checkFn()) return true;
        await sleep(intervalMs);
    }
    return checkFn();
}

async function markSessionStepUp(cookieJar) {
    const sessionToken = String(cookieJar?.zk_sid || '').trim();
    if (!sessionToken) {
        throw new Error('Session cookie missing for step-up mark.');
    }
    await prisma.userSession.update({
        where: {
            sessionTokenHash: hashSessionToken(sessionToken),
        },
        data: {
            stepUpAt: new Date(),
            stepUpMethod: 'totp',
        },
    });
}

async function run() {
    capturedRecoveryAlerts.length = 0;
    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        const email = `recovery-flow-${Date.now()}@example.com`;
        const masterPassword = 'MasterPass!456';
        const newMasterPassword = 'MasterPass!789';
        const recoveryKey = 'RK-TEST-KEY1-KEY2';
        const cookieJar = {};
        const bootstrap = createVaultBootstrap(masterPassword, recoveryKey);
        const authSecret = deriveAuthSecret(masterPassword, bootstrap.material.kdfSalt);
        const recoverySecret = deriveRecoverySecret(recoveryKey, email);

        const registerRes = await request('/api/auth/register', {
            method: 'POST',
            headers: { 'x-device-id': 'flow-device-1' },
            body: {
                email,
                password: authSecret,
                authSalt: bootstrap.material.kdfSalt,
                recoverySecret,
                kdfMaterial: bootstrap.material,
            },
        });
        assert.equal(registerRes.status, 201, 'register failed');
        const userId = String(registerRes.body?.userId || '').trim();
        assert.ok(userId, 'user id missing from register response');

        const preloginRes = await request('/api/auth/prelogin', {
            method: 'POST',
            body: { email },
        });
        assert.equal(preloginRes.status, 200, 'prelogin failed');

        const loginRes = await request('/api/auth/login', {
            method: 'POST',
            cookieJar,
            headers: { 'x-device-id': 'flow-device-1' },
            body: {
                email,
                password: deriveAuthSecret(masterPassword, preloginRes.body.authSalt),
            },
        });
        assert.equal(loginRes.status, 200, 'login failed');
        assert.ok(typeof cookieJar.zk_sid === 'string' && cookieJar.zk_sid.length > 0, 'session cookie missing');
        assert.ok(typeof cookieJar.zk_csrf === 'string' && cookieJar.zk_csrf.length > 0, 'csrf cookie missing');

        const scheduleRes = await request('/api/preferences/account-deletion/request', {
            method: 'POST',
            cookieJar,
            headers: { 'x-csrf-token': cookieJar.zk_csrf },
            body: {
                confirmText: 'DELETE MY ACCOUNT',
                reason: 'e2e verification',
            },
        });
        assert.equal(scheduleRes.status, 200, 'schedule deletion failed');

        const blockedRecoveryUnlock = await request('/api/auth/recovery/unlock', {
            method: 'POST',
            body: { email, recoverySecret },
        });
        assert.equal(blockedRecoveryUnlock.status, 403, 'recovery unlock should be blocked while deletion pending');

        const cancelDeletionRes = await request('/api/auth/account-deletion/cancel', {
            method: 'POST',
            body: { email, recoverySecret },
        });
        assert.equal(cancelDeletionRes.status, 200, 'cancel deletion request failed');

        const postCancelPrelogin = await request('/api/auth/prelogin', {
            method: 'POST',
            body: { email },
        });
        assert.equal(postCancelPrelogin.status, 200, 'post-cancel prelogin failed');
        const postCancelLogin = await request('/api/auth/login', {
            method: 'POST',
            cookieJar,
            headers: { 'x-device-id': 'flow-device-1' },
            body: {
                email,
                password: deriveAuthSecret(masterPassword, postCancelPrelogin.body.authSalt),
            },
        });
        assert.equal(postCancelLogin.status, 200, 'post-cancel login failed');
        assert.ok(typeof cookieJar.zk_sid === 'string' && cookieJar.zk_sid.length > 0, 'session cookie missing after post-cancel login');
        assert.ok(typeof cookieJar.zk_csrf === 'string' && cookieJar.zk_csrf.length > 0, 'csrf cookie missing after post-cancel login');

        const recoveryUnlockRes = await request('/api/auth/recovery/unlock', {
            method: 'POST',
            body: { email, recoverySecret },
        });
        assert.equal(recoveryUnlockRes.status, 200, 'recovery unlock after cancel failed');
        assert.ok(
            typeof recoveryUnlockRes.body?.recoveryResetChallengeId === 'string'
            && recoveryUnlockRes.body.recoveryResetChallengeId.length > 0,
            'recovery reset challenge should be returned from unlock'
        );
        const unlockNotification = await prisma.notification.findFirst({
            where: {
                userId,
                category: 'security',
                type: 'recovery_unlock_started',
            },
            orderBy: { createdAt: 'desc' },
        });
        assert.ok(unlockNotification, 'recovery unlock notification should be created');

        await markSessionStepUp(cookieJar);
        const cancelRecoveryRes = await request('/api/auth/recovery/cancel-active', {
            method: 'POST',
            cookieJar,
            headers: { 'x-csrf-token': cookieJar.zk_csrf },
            body: {
                recoveryResetChallengeId: recoveryUnlockRes.body.recoveryResetChallengeId,
            },
        });
        assert.equal(cancelRecoveryRes.status, 200, 'cancel active recovery challenge should succeed');
        assert.equal(
            Number(cancelRecoveryRes.body?.cancelledChallenges || 0),
            1,
            'cancel active recovery should invalidate exactly one challenge'
        );

        const blockedResetAfterCancel = await request('/api/auth/recovery/reset', {
            method: 'POST',
            body: {
                email,
                recoverySecret,
                recoveryResetChallengeId: recoveryUnlockRes.body.recoveryResetChallengeId,
                newPassword: deriveAuthSecret(newMasterPassword, recoveryUnlockRes.body.authSalt),
                newVaultKeyWrappedByMaster: toBase64(crypto.randomBytes(32)),
                newMasterWrapNonce: toBase64(crypto.randomBytes(12)),
            },
        });
        assert.equal(blockedResetAfterCancel.status, 400, 'cancelled recovery challenge must not allow reset');

        const recoveryUnlockResAfterCancel = await request('/api/auth/recovery/unlock', {
            method: 'POST',
            body: { email, recoverySecret },
        });
        assert.equal(recoveryUnlockResAfterCancel.status, 200, 'recovery unlock should work after cancellation');

        const kdfMaterial = recoveryUnlockResAfterCancel.body.kdfMaterial;
        const wrapProfile = {
            memoryKib: Number(kdfMaterial.argon2MemoryKib) || WRAP_PROFILE_DEFAULT.memoryKib,
            iterations: Number(kdfMaterial.argon2Iterations) || WRAP_PROFILE_DEFAULT.iterations,
            parallelism: Number(kdfMaterial.argon2Parallelism) || WRAP_PROFILE_DEFAULT.parallelism,
        };
        const kdfSaltBytes = fromBase64(kdfMaterial.kdfSalt);
        const recoveryWrapKey = deriveArgon2Bytes(recoveryKey, kdfSaltBytes, wrapProfile, 32);
        const vaultKeyBytes = decryptWithKeyBytes(
            kdfMaterial.vaultKeyWrappedByRecovery,
            kdfMaterial.recoveryWrapNonce,
            recoveryWrapKey
        );
        const newMasterWrapKey = deriveArgon2Bytes(newMasterPassword, kdfSaltBytes, wrapProfile, 32);
        const newMasterWrap = encryptWithKeyBytes(vaultKeyBytes, newMasterWrapKey);

        const authProfile = {
            memoryKib: Number(recoveryUnlockResAfterCancel.body.argon2MemoryKib) || AUTH_PROFILE_DEFAULT.memoryKib,
            iterations: Number(recoveryUnlockResAfterCancel.body.argon2Iterations) || AUTH_PROFILE_DEFAULT.iterations,
            parallelism: Number(recoveryUnlockResAfterCancel.body.argon2Parallelism) || AUTH_PROFILE_DEFAULT.parallelism,
        };
        const newAuthSecret = deriveAuthSecret(newMasterPassword, recoveryUnlockResAfterCancel.body.authSalt, authProfile);

        const recoveryResetRes = await request('/api/auth/recovery/reset', {
            method: 'POST',
            body: {
                email,
                recoverySecret,
                recoveryResetChallengeId: recoveryUnlockResAfterCancel.body.recoveryResetChallengeId,
                newPassword: newAuthSecret,
                newVaultKeyWrappedByMaster: newMasterWrap.ciphertext,
                newMasterWrapNonce: newMasterWrap.nonce,
            },
        });
        assert.equal(recoveryResetRes.status, 200, 'recovery reset failed');
        const resetNotification = await prisma.notification.findFirst({
            where: {
                userId,
                category: 'security',
                type: 'recovery_reset_completed',
            },
            orderBy: { createdAt: 'desc' },
        });
        assert.ok(resetNotification, 'recovery reset completion notification should be created');

        const loginOldRes = await request('/api/auth/login', {
            method: 'POST',
            headers: { 'x-device-id': 'flow-device-2' },
            body: {
                email,
                password: deriveAuthSecret(masterPassword, recoveryUnlockRes.body.authSalt, authProfile),
            },
        });
        assert.equal(loginOldRes.status, 400, 'old password should fail after reset');

        const preloginNewRes = await request('/api/auth/prelogin', {
            method: 'POST',
            body: { email },
        });
        const loginNewRes = await request('/api/auth/login', {
            method: 'POST',
            headers: { 'x-device-id': 'flow-device-2' },
            body: {
                email,
                password: deriveAuthSecret(newMasterPassword, preloginNewRes.body.authSalt),
            },
        });
        assert.equal(loginNewRes.status, 200, 'new password login failed');

        const hasExpectedOutOfBandAlerts = await waitForCondition(() => {
            const actions = capturedRecoveryAlerts
                .map((entry) => String(entry?.body?.action || '').trim())
                .filter(Boolean);
            return (
                actions.includes('recovery_unlock_started')
                && actions.includes('recovery_reset_cancelled')
                && actions.includes('recovery_reset_completed')
            );
        });
        assert.equal(hasExpectedOutOfBandAlerts, true, 'out-of-band recovery alerts should include start/cancel/complete events');

        const unlockOutOfBandAlert = capturedRecoveryAlerts.find(
            (entry) => String(entry?.body?.action || '').trim() === 'recovery_unlock_started'
        );
        assert.equal(
            String(unlockOutOfBandAlert?.body?.metadata?.recipientEmail || '').trim().toLowerCase(),
            normalizeEmail(email),
            'out-of-band recovery alert should include recipient email routing metadata'
        );

        console.log('PASS: forgot/recovery key flow verified including deletion-pending block, cancel path, and out-of-band recovery alerts.');
    } finally {
        global.fetch = originalFetch;
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error('FAIL:', error);
    process.exitCode = 1;
});
