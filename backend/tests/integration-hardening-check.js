const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { argon2id } = require('@noble/hashes/argon2.js');

process.env.AUTH_MAX_FAILED_ATTEMPTS = process.env.AUTH_MAX_FAILED_ATTEMPTS || '3';
process.env.AUTH_BLOCK_WINDOW_MS = process.env.AUTH_BLOCK_WINDOW_MS || '1200';
process.env.AUTH_FORGET_AFTER_MS = process.env.AUTH_FORGET_AFTER_MS || '5000';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { generateTotpCode, TOTP_STEP_SECONDS } = require('../lib/twoFactor');
const { hashSessionToken } = require('../lib/session');
const { storeStepUpGrant } = require('../middleware/stepUp');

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
const DEVICE_KEY_ALGORITHM = 'ecdsa-p256-sha256';

let baseUrl = 'http://127.0.0.1:0';

function toBase64(bytes) {
    return Buffer.from(bytes).toString('base64');
}

function fromBase64(value) {
    return Buffer.from(value, 'base64');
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

function buildFolderEnvelope() {
    const nonce = toBase64(crypto.randomBytes(12));
    const ciphertext = toBase64(crypto.randomBytes(32));
    return `zkf2:${nonce}:${ciphertext}`;
}

function buildVaultCipherField(byteLength = 32) {
    return toBase64(crypto.randomBytes(byteLength));
}

function buildVaultNonceField() {
    return toBase64(crypto.randomBytes(12));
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

function generateDeviceKeyPair() {
    const pair = crypto.generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
    });
    const publicKeyDer = pair.publicKey.export({
        type: 'spki',
        format: 'der',
    });
    return {
        privateKey: pair.privateKey,
        registration: {
            devicePublicKey: toBase64(publicKeyDer),
            devicePublicKeyAlgorithm: DEVICE_KEY_ALGORITHM,
            devicePublicKeyId: `itest-${Date.now().toString(36)}`,
        },
    };
}

function signDeviceAssertionChallenge(privateKey, challengeText, dsaEncoding = 'der') {
    const signature = crypto.sign(
        'sha256',
        Buffer.from(String(challengeText || ''), 'utf8'),
        {
            key: privateKey,
            dsaEncoding,
        }
    );
    return toBase64(signature);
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

async function run() {
    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        const rootRes = await request('/');
        assert.equal(rootRes.status, 200, 'GET / should return 200');
        assert.ok(
            String(rootRes.headers['content-security-policy'] || '').includes("default-src 'self'"),
            'CSP header missing'
        );
        const rootCsp = String(rootRes.headers['content-security-policy'] || '');
        assert.ok(rootCsp.includes("base-uri 'none'"), 'CSP base-uri should be none');
        assert.ok(rootCsp.includes("frame-ancestors 'none'"), 'CSP frame-ancestors should be none');
        assert.ok(rootCsp.includes("object-src 'none'"), 'CSP object-src should be none');
        assert.ok(rootCsp.includes("script-src 'self'"), 'CSP script-src should be self only');
        assert.ok(rootCsp.includes("connect-src 'self'"), 'CSP connect-src should be self');
        assert.ok(rootCsp.split('; ').includes('trusted-types zerokey default dompurify'), 'CSP must allow the sanitizer and retained frontend policy names');
        assert.ok(rootCsp.includes("require-trusted-types-for 'script'"), 'CSP should enforce trusted types for script sinks');
        assert.equal(String(rootRes.headers['x-frame-options'] || ''), 'DENY', 'X-Frame-Options should be DENY');

        const calibrationRes = await request('/api/auth/argon2/calibrate', {
            method: 'POST',
            body: {
                deviceClass: 'desktop',
                benchmarkMs: 240,
            },
        });
        assert.equal(calibrationRes.status, 200, 'argon2 calibration endpoint should return 200');
        assert.ok(Number(calibrationRes.body?.profileVersion) >= 1, 'argon profile version missing');
        assert.ok(Number(calibrationRes.body?.vaultProfile?.memoryKib) >= 1024, 'vaultProfile memory invalid');

        const fakeAuthSecret = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
        for (let i = 0; i < 3; i += 1) {
            const loginAttempt = await request('/api/auth/login', {
                method: 'POST',
                body: { email: 'nouser@example.com', password: fakeAuthSecret },
            });
            assert.equal(loginAttempt.status, 400, `Initial failed login #${i + 1} should be 400`);
        }
        const blockedLogin = await request('/api/auth/login', {
            method: 'POST',
            body: { email: 'nouser@example.com', password: fakeAuthSecret },
        });
        assert.equal(blockedLogin.status, 429, '4th failed login should be rate-limited');
        assert.ok(Number(blockedLogin.body?.retryAfterSeconds) >= 1, 'retryAfterSeconds missing');

        await new Promise((resolve) => setTimeout(resolve, 1300));
        const postCooldownLogin = await request('/api/auth/login', {
            method: 'POST',
            body: { email: 'nouser@example.com', password: fakeAuthSecret },
        });
        assert.equal(postCooldownLogin.status, 400, 'Login should recover after cooldown');

        const legacyPayloadLogin = await request('/api/auth/login', {
            method: 'POST',
            body: {
                email: 'nouser@example.com',
                password: fakeAuthSecret,
                legacyPassword: 'legacy-secret',
                rawPassword: 'plaintext-secret',
            },
        });
        assert.equal(legacyPayloadLogin.status, 400, 'Legacy login fields must be rejected');

        for (let i = 0; i < 3; i += 1) {
            const twoFactorAttempt = await request('/api/auth/login/2fa-verify', {
                method: 'POST',
                body: { challengeId: 'fake-challenge-id', code: '123456' },
            });
            assert.equal(twoFactorAttempt.status, 400, `Initial failed 2FA #${i + 1} should be 400`);
        }
        const blockedTwoFactor = await request('/api/auth/login/2fa-verify', {
            method: 'POST',
            body: { challengeId: 'fake-challenge-id', code: '123456' },
        });
        assert.equal(blockedTwoFactor.status, 429, '4th failed 2FA should be rate-limited');

        await new Promise((resolve) => setTimeout(resolve, 1300));
        const postCooldownTwoFactor = await request('/api/auth/login/2fa-verify', {
            method: 'POST',
            body: { challengeId: 'fake-challenge-id', code: '123456' },
        });
        assert.equal(postCooldownTwoFactor.status, 400, '2FA should recover after cooldown');

        const email = `integration-${Date.now()}@example.com`;
        const masterPassword = 'MasterPass!456';
        const recoveryKey = 'RK-TEST-KEY1-KEY2';
        const cookieJar = {};
        const deviceKeyPair = generateDeviceKeyPair();
        const bootstrap = createVaultBootstrap(masterPassword, recoveryKey);
        const authSecret = deriveAuthSecret(masterPassword, bootstrap.material.kdfSalt);
        const recoverySecret = deriveRecoverySecret(recoveryKey, email);

        const registerResult = await request('/api/auth/register', {
            method: 'POST',
            headers: { 'x-device-id': 'integration-device-1' },
            body: {
                email,
                password: authSecret,
                authSalt: bootstrap.material.kdfSalt,
                recoverySecret,
                kdfMaterial: bootstrap.material,
                ...deviceKeyPair.registration,
            },
        });
        assert.equal(registerResult.status, 201, 'register with recoverySecret should return 201');
        const registeredEnvelope = await prisma.userKeyEnvelope.findUnique({
            where: { userId: String(registerResult.body.userId) },
        });
        assert.ok(registeredEnvelope, 'user key envelope should be created at registration');
        assert.equal(registeredEnvelope?.migrationState, 'root_key_active', 'key envelope migration state mismatch');

        const registeredUser = await prisma.user.findUniqueOrThrow({
            where: { id: String(registerResult.body.userId) },
            select: { emailLookupHash: true },
        });
        // An unindexed historical row must not silently trigger a full account scan.
        await prisma.user.update({
            where: { id: String(registerResult.body.userId) },
            data: {
                emailLookupHash: crypto.randomBytes(32).toString('hex'),
            },
        });
        const preloginCompatibility = await request('/api/auth/prelogin', {
            method: 'POST',
            body: { email },
        });
        assert.equal(preloginCompatibility.status, 200, 'prelogin should still return 200 when hash is stale');
        assert.notEqual(
            preloginCompatibility.body?.authSalt,
            bootstrap.material.kdfSalt,
            'prelogin must not recover stored salt through an unindexed lookup'
        );
        // Restore the synthetic row's correct lookup index before exercising its login flow.
        await prisma.user.update({
            where: { id: String(registerResult.body.userId) },
            data: { emailLookupHash: registeredUser.emailLookupHash },
        });

        const loginResult = await request('/api/auth/login', {
            method: 'POST',
            cookieJar,
            headers: { 'x-device-id': 'integration-device-1' },
            body: {
                email,
                password: authSecret,
                ...deviceKeyPair.registration,
            },
        });
        assert.equal(loginResult.status, 200, 'login should return 200');
        assert.ok(loginResult.body?.kdfMaterial?.wrappedRootKeyByUnlock, 'login should return unlock root wrap');
        assert.ok(loginResult.body?.kdfMaterial?.unlockWrapNonce, 'login should return unlock wrap nonce');
        assert.ok(loginResult.body?.kdfMaterial?.wrappedRootKeyByRecovery, 'login should return recovery root wrap');
        assert.ok(loginResult.body?.kdfMaterial?.recoveryWrapNonce, 'login should return recovery wrap nonce');
        assert.ok(Number(loginResult.body?.kdfMaterial?.kdfVersion) >= 2, 'kdfVersion should be present');
        assert.ok(loginResult.body?.kdfProfileStatus, 'login should return kdf profile status metadata');
        assert.ok(
            Number(loginResult.body?.kdfProfileStatus?.currentArgonProfileVersion) >= 1,
            'login kdf profile status should include current argon profile version'
        );
        assert.ok(typeof cookieJar.zk_sid === 'string' && cookieJar.zk_sid.length > 0, 'session cookie missing');
        assert.ok(typeof cookieJar.zk_csrf === 'string' && cookieJar.zk_csrf.length > 0, 'csrf cookie missing');
        const setCookieHeader = Array.isArray(loginResult.headers['set-cookie'])
            ? loginResult.headers['set-cookie']
            : [];
        const sidCookie = setCookieHeader.find((entry) => String(entry).startsWith('zk_sid='));
        assert.ok(typeof sidCookie === 'string' && sidCookie.includes('HttpOnly'), 'zk_sid must be HttpOnly');
        assert.ok(typeof sidCookie === 'string' && sidCookie.includes('SameSite=Strict'), 'zk_sid must default to SameSite=Strict');

        const createdFolderEnvelope = buildFolderEnvelope();
        const createdVaultClientItemId = crypto.randomUUID();
        const createVaultRes = await request('/api/vault', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                clientItemId: createdVaultClientItemId,
                siteEncrypted: buildVaultCipherField(),
                siteNonce: buildVaultNonceField(),
                usernameEncrypted: buildVaultCipherField(),
                usernameNonce: buildVaultNonceField(),
                passwordEncrypted: buildVaultCipherField(),
                passwordNonce: buildVaultNonceField(),
                urlEncrypted: buildVaultCipherField(),
                urlNonce: buildVaultNonceField(),
                notesEncrypted: buildVaultCipherField(),
                notesNonce: buildVaultNonceField(),
                itemType: 'login',
                favorite: false,
                folder: createdFolderEnvelope,
                wrappedItemKey: buildVaultCipherField(48),
                itemKeyWrapNonce: buildVaultNonceField(),
                itemEncVersion: 2,
            },
        });
        assert.equal(createVaultRes.status, 200, 'vault item create should succeed');
        assert.equal(createVaultRes.body?.folder, createdFolderEnvelope, 'created vault item should preserve folder envelope');
        for (const [itemEncVersion, itemKeyWrapNonce] of [[3, buildVaultNonceField()], [1, buildVaultNonceField()], [2, 'bm9uY2U=']]) {
            const rejected = await request(`/api/vault/${createVaultRes.body.id}`, {
                method: 'PUT', cookieJar, headers: { 'x-csrf-token': cookieJar.zk_csrf },
                body: { itemEncVersion, wrappedItemKey: buildVaultCipherField(48), itemKeyWrapNonce },
            });
            assert.equal(rejected.status, 400);
            assert.match(rejected.body.error, /version|itemKeyWrapNonce/);
        }

        const rotatedFolderEnvelope = buildFolderEnvelope();
        const updateVaultRes = await request(`/api/vault/${createVaultRes.body?.id}`, {
            method: 'PUT',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                folder: rotatedFolderEnvelope,
            },
        });
        assert.equal(updateVaultRes.status, 200, 'vault folder update should succeed');
        assert.equal(updateVaultRes.body?.folder, rotatedFolderEnvelope, 'vault folder update should preserve new folder envelope');

        const listVaultRes = await request('/api/vault', {
            cookieJar,
        });
        assert.equal(listVaultRes.status, 200, 'vault list should succeed');
        const createdVaultItem = Array.isArray(listVaultRes.body)
            ? listVaultRes.body.find((item) => item?.id === createVaultRes.body?.id)
            : null;
        assert.ok(createdVaultItem, 'created vault item should exist in vault list');
        assert.equal(createdVaultItem.folder, rotatedFolderEnvelope, 'vault list should return stored folder envelope');
        assert.equal(createdVaultItem.itemEncVersion, 2);
        assert.equal(createdVaultItem.wrappedItemKey, createVaultRes.body.wrappedItemKey);

        const reservedFolderPrefixRes = await request(`/api/vault/${createVaultRes.body?.id}`, {
            method: 'PUT',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                folder: 'enc:v1:not-a-client-folder-label',
            },
        });
        assert.equal(reservedFolderPrefixRes.status, 400, 'vault folder must reject reserved at-rest envelope prefix');

        const legacyPlainFolder = 'Legacy Plain Folder';
        await prisma.vaultPassword.update({
            where: { id: createVaultRes.body?.id },
            data: { folder: legacyPlainFolder },
        });
        const legacyFolderListRes = await request('/api/vault', {
            cookieJar,
        });
        assert.equal(legacyFolderListRes.status, 200, 'vault list should read legacy folders without writing');
        const migratedFolderItem = Array.isArray(legacyFolderListRes.body)
            ? legacyFolderListRes.body.find((item) => item?.id === createVaultRes.body?.id)
            : null;
        assert.ok(migratedFolderItem, 'legacy folder item should remain visible to its owner');
        assert.equal(migratedFolderItem.folder, legacyPlainFolder);
        const originalFolderRow = await prisma.vaultPassword.findUnique({
            where: { id: createVaultRes.body?.id },
            select: { folder: true },
        });
        assert.equal(originalFolderRow?.folder, legacyPlainFolder, 'GET must not rewrite the legacy folder');
        const maintenanceHeaders = { 'x-csrf-token': cookieJar.zk_csrf };
        const deniedMaintenance = await request('/api/vault/maintenance', { method: 'POST', cookieJar, headers: maintenanceHeaders });
        assert.equal(deniedMaintenance.status, 403);
        const session = await prisma.userSession.findUniqueOrThrow({
            where: { sessionTokenHash: hashSessionToken(cookieJar.zk_sid) },
        });
        assert.equal(await prisma.$transaction(tx => storeStepUpGrant(tx, session.userId, session.id, 'vault_maintenance', 'test_suite')), true);
        const maintenance = await request('/api/vault/maintenance', { method: 'POST', cookieJar, headers: maintenanceHeaders });
        assert.equal(maintenance.status, 200);
        assert.equal(maintenance.body?.migratedPlainFolderCount, 1);
        const migratedFolderRow = await prisma.vaultPassword.findUnique({
            where: { id: createVaultRes.body?.id },
            select: { folder: true },
        });
        assert.ok(
            String(migratedFolderRow?.folder || '').startsWith('enc:v1:'),
            'legacy plaintext folder must be rewritten as an at-rest envelope'
        );
        assert.notEqual(migratedFolderRow?.folder, legacyPlainFolder, 'legacy plaintext folder must not remain in storage');

        const kdfProfileStatusRes = await request('/api/auth/kdf/profile/status', {
            cookieJar,
        });
        assert.equal(kdfProfileStatusRes.status, 200, 'kdf profile status endpoint should return 200');
        assert.ok(
            Number(kdfProfileStatusRes.body?.status?.currentArgonProfileVersion) >= 1,
            'kdf profile status should include current profile version'
        );
        assert.ok(
            Number(kdfProfileStatusRes.body?.status?.targetArgonProfileVersion) >= Number(kdfProfileStatusRes.body?.status?.currentArgonProfileVersion),
            'kdf profile target version should be >= current version'
        );
        assert.equal(
            typeof kdfProfileStatusRes.body?.status?.needsUpgrade,
            'boolean',
            'kdf profile status should include needsUpgrade boolean'
        );
        assert.ok(
            Number(kdfProfileStatusRes.body?.status?.currentWrapProfile?.memoryKib) >= 1024,
            'kdf profile status should include current wrap profile metadata'
        );

        const rotateWithoutCsrf = await request('/api/auth/session/rotate', {
            method: 'POST',
            cookieJar,
            body: {},
        });
        assert.equal(rotateWithoutCsrf.status, 403, 'mutating auth route should require CSRF header');

        const rotateWithCsrf = await request('/api/auth/session/rotate', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {},
        });
        assert.equal(rotateWithCsrf.status, 200, 'session rotate with CSRF should succeed');
        assert.ok(typeof cookieJar.zk_sid === 'string' && cookieJar.zk_sid.length > 0, 'rotated session cookie missing');
        assert.ok(typeof cookieJar.zk_csrf === 'string' && cookieJar.zk_csrf.length > 0, 'rotated csrf cookie missing');

        const devicesRes = await request('/api/devices', {
            cookieJar,
        });
        assert.equal(devicesRes.status, 200, 'device list should succeed');
        const currentDevice = Array.isArray(devicesRes.body?.devices)
            ? devicesRes.body.devices.find((item) => Boolean(item?.current))
            : null;
        assert.ok(currentDevice?.id, 'current device should exist in device list');

        const trustPath = `/api/devices/${currentDevice.id}/trust`;
        const assertionChallenge = await request('/api/devices/assertion/challenge', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                method: 'PATCH',
                path: trustPath,
            },
        });
        assert.equal(assertionChallenge.status, 200, 'device assertion challenge should be issued');
        const challengeId = String(assertionChallenge.body?.challengeId || '').trim();
        const challengeText = String(assertionChallenge.body?.challenge || '').trim();
        assert.ok(challengeId.length > 0, 'challengeId missing from assertion challenge');
        assert.ok(challengeText.length > 0, 'challenge text missing from assertion challenge');

        const signedAssertion = signDeviceAssertionChallenge(deviceKeyPair.privateKey, challengeText, 'ieee-p1363');
        const trustUpdate = await request(trustPath, {
            method: 'PATCH',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
                'x-device-assertion-challenge-id': challengeId,
                'x-device-assertion-signature': signedAssertion,
            },
            body: { trusted: false },
        });
        assert.equal(trustUpdate.status, 200, 'device trust update should succeed with signed assertion');

        const derChallenge = await request('/api/devices/assertion/challenge', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                method: 'PATCH',
                path: trustPath,
            },
        });
        assert.equal(derChallenge.status, 200, 'device assertion challenge should be issued for DER fallback');
        const derSignedAssertion = signDeviceAssertionChallenge(
            deviceKeyPair.privateKey,
            String(derChallenge.body?.challenge || '').trim(),
            'der'
        );
        const derTrustUpdate = await request(trustPath, {
            method: 'PATCH',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
                'x-device-assertion-challenge-id': String(derChallenge.body?.challengeId || '').trim(),
                'x-device-assertion-signature': derSignedAssertion,
            },
            body: { trusted: true },
        });
        assert.equal(derTrustUpdate.status, 200, 'device trust update should also accept DER assertion signatures');

        const replayedTrustUpdate = await request(trustPath, {
            method: 'PATCH',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
                'x-device-assertion-challenge-id': challengeId,
                'x-device-assertion-signature': signedAssertion,
            },
            body: { trusted: true },
        });
        assert.equal(replayedTrustUpdate.status, 401, 'replayed assertion should be rejected');

        const exportStartWithoutStepUp = await request('/api/vault/export-start', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {},
        });
        assert.equal(exportStartWithoutStepUp.status, 403, 'vault export start should require step-up');
        assert.equal(Boolean(exportStartWithoutStepUp.body?.stepUpRequired), true, 'step-up payload missing for export gate');
        assert.equal(exportStartWithoutStepUp.body?.action, 'export_vault', 'export gate should declare export_vault action');

        const largeImportWithoutStepUp = await request('/api/vault/import-start', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                rowCount: 120,
                source: 'bitwarden',
                fileType: 'json',
                format: 'bitwarden',
            },
        });
        assert.equal(largeImportWithoutStepUp.status, 403, 'large import authorization should require step-up');
        assert.equal(Boolean(largeImportWithoutStepUp.body?.stepUpRequired), true, 'step-up payload missing for large import gate');
        assert.equal(largeImportWithoutStepUp.body?.action, 'import_vault_large', 'large import gate should declare import_vault_large action');

        const bulkDeleteWithoutStepUp = await request('/api/vault/bulk-delete', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                ids: ['11111111-1111-4111-8111-111111111111'],
            },
        });
        assert.equal(bulkDeleteWithoutStepUp.status, 403, 'bulk delete should require step-up');
        assert.equal(Boolean(bulkDeleteWithoutStepUp.body?.stepUpRequired), true, 'step-up payload missing for bulk delete gate');
        assert.equal(bulkDeleteWithoutStepUp.body?.action, 'vault_bulk_delete', 'bulk delete gate should declare vault_bulk_delete action');

        const bulkPurgeWithoutStepUp = await request('/api/vault/bulk-purge', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                ids: ['22222222-2222-4222-8222-222222222222'],
            },
        });
        assert.equal(bulkPurgeWithoutStepUp.status, 403, 'bulk purge should require step-up');
        assert.equal(Boolean(bulkPurgeWithoutStepUp.body?.stepUpRequired), true, 'step-up payload missing for bulk purge gate');
        assert.equal(bulkPurgeWithoutStepUp.body?.action, 'vault_bulk_purge', 'bulk purge gate should declare vault_bulk_purge action');

        const itemDeleteWithoutStepUp = await request('/api/vault/33333333-3333-4333-8333-333333333333', {
            method: 'DELETE',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
        });
        assert.equal(itemDeleteWithoutStepUp.status, 403, 'single-item delete should require step-up');
        assert.equal(Boolean(itemDeleteWithoutStepUp.body?.stepUpRequired), true, 'step-up payload missing for single-item delete gate');
        assert.equal(itemDeleteWithoutStepUp.body?.action, 'vault_item_delete', 'single-item delete gate should declare vault_item_delete action');

        const itemPurgeWithoutStepUp = await request('/api/vault/44444444-4444-4444-8444-444444444444/purge', {
            method: 'DELETE',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
        });
        assert.equal(itemPurgeWithoutStepUp.status, 403, 'single-item purge should require step-up');
        assert.equal(Boolean(itemPurgeWithoutStepUp.body?.stepUpRequired), true, 'step-up payload missing for single-item purge gate');
        assert.equal(itemPurgeWithoutStepUp.body?.action, 'vault_item_purge', 'single-item purge gate should declare vault_item_purge action');

        const recoveryCodesRegenWithoutStepUp = await request('/api/auth/2fa/recovery/regenerate', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {
                code: '123456',
            },
        });
        assert.equal(recoveryCodesRegenWithoutStepUp.status, 403, 'recovery settings update should require step-up');
        assert.equal(Boolean(recoveryCodesRegenWithoutStepUp.body?.stepUpRequired), true, 'step-up payload missing for recovery settings gate');
        assert.equal(recoveryCodesRegenWithoutStepUp.body?.action, 'recovery_settings_change', 'recovery settings gate should declare recovery_settings_change action');

        const cancelRecoveryWithoutStepUp = await request('/api/auth/recovery/cancel-active', {
            method: 'POST',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: {},
        });
        assert.equal(cancelRecoveryWithoutStepUp.status, 403, 'recovery cancel should require step-up');
        assert.equal(Boolean(cancelRecoveryWithoutStepUp.body?.stepUpRequired), true, 'step-up payload missing for recovery cancel gate');
        assert.equal(cancelRecoveryWithoutStepUp.body?.action, 'recovery_settings_change', 'recovery cancel gate should declare recovery_settings_change action');

        const recoveryUnlock = await request('/api/auth/recovery/unlock', {
            method: 'POST',
            body: {
                email,
                recoverySecret,
            },
        });
        assert.equal(recoveryUnlock.status, 200, 'recovery unlock via recoverySecret should return 200');
        const legacyRecoveryUnlock = await request('/api/auth/recovery/unlock', {
            method: 'POST',
            body: {
                email,
                recoveryKey,
            },
        });
        assert.equal(legacyRecoveryUnlock.status, 400, 'recovery unlock should reject legacy recoveryKey-only payload');

        const activitySummary = await request('/api/activity/summary', {
            cookieJar,
        });
        assert.equal(activitySummary.status, 200, 'activity summary should succeed with session cookie');

        const badCookieResult = await request('/api/activity/summary', {
            headers: { Cookie: `zk_sid=${'x'.repeat(5000)}` },
        });
        assert.equal(badCookieResult.status, 401, 'oversized session cookie should return 401');

        const factorRequest = (route, body, jars = cookieJar) => request('/api/auth/' + route, {
            method: 'POST', cookieJar: jars,
            headers: { 'x-csrf-token': jars.zk_csrf || '', 'x-device-id': 'integration-device-1' },
            body,
        });
        const setup = await factorRequest('2fa/setup', {});
        assert.equal(setup.status, 200);
        const enabled = await factorRequest('2fa/enable', { code: generateTotpCode(setup.body.secret) });
        assert.equal(enabled.status, 200);
        const recentLogin = () => factorRequest('login', { email, password: authSecret, ...deviceKeyPair.registration }, {});
        const first = await recentLogin();
        const replacement = await recentLogin();
        assert.equal(first.body?.requiresTwoFactor, true);
        assert.equal(replacement.body?.requiresTwoFactor, true);
        assert.notEqual(replacement.body.challengeId, first.body.challengeId);
        for (let i = 0; i < 3; i += 1) {
            const invalid = await factorRequest('login/2fa-verify', { challengeId: first.body.challengeId, code: 'not-a-code' }, {});
            assert.equal(invalid.status, 400);
            if (i === 2) assert.ok(invalid.body?.retryAfterSeconds > 0, 'last admitted failure reports the cooldown');
        }
        const verifiedJar = {};
        const validOTP = (code = generateTotpCode(setup.body.secret)) => factorRequest('login/2fa-verify', {
            challengeId: replacement.body.challengeId, code,
            ...deviceKeyPair.registration,
        }, verifiedJar);
        const otpBlocked = await validOTP();
        assert.equal(otpBlocked.status, 429, 'a replacement challenge must not reset the account cooldown');
        // Enrollment consumes its time step. Wait for both the account cooldown and a fresh code.
        const enrollment = await prisma.userTwoFactor.findUniqueOrThrow({
            where: { userId: registeredEnvelope.userId },
            select: { lastUsedStep: true },
        });
        assert.ok(Number.isSafeInteger(enrollment.lastUsedStep));
        const retryAt = Date.now() + Number(otpBlocked.body.retryAfterSeconds) * 1000;
        const nextStepAt = (enrollment.lastUsedStep + 1) * TOTP_STEP_SECONDS * 1000;
        await new Promise(resolve => setTimeout(resolve, Math.max(retryAt, nextStepAt) - Date.now() + 50));
        const loginCode = generateTotpCode(setup.body.secret);
        assert.equal((await validOTP(loginCode)).status, 200, 'valid TOTP succeeds after the cooldown');

        const regenerate = await factorRequest('step-up/challenge', { action: 'two_factor_regenerate_codes' });
        assert.equal(regenerate.status, 200);
        const regenerateId = regenerate.body.challengeId;
        const otherSession = await factorRequest('step-up/verify', { challengeId: regenerateId, code: loginCode }, verifiedJar);
        assert.equal(otherSession.status, 400, 'the settings challenge must belong to the current session');
        const reusedOtp = await factorRequest('step-up/verify', { challengeId: regenerateId, code: loginCode });
        assert.equal(reusedOtp.status, 400, 'a recent login code cannot also confirm a settings change');
        assert.equal(reusedOtp.body.code, 'TOTP_ALREADY_USED');
        const oldBackupCode = enabled.body.recoveryCodes[0];
        const regenerated = await factorRequest('step-up/verify', { challengeId: regenerateId, recoveryCode: oldBackupCode });
        assert.equal(regenerated.status, 200);
        assert.equal(regenerated.body.enabled, true);
        assert.equal(regenerated.body.recoveryCodes.length, 8);
        assert.equal((await factorRequest('step-up/verify', { challengeId: regenerateId, recoveryCode: oldBackupCode })).status, 400);

        const disable = await factorRequest('step-up/challenge', { action: 'two_factor_disable' });
        assert.equal(disable.status, 200);
        const disableId = disable.body.challengeId;
        const badBackup = await factorRequest('step-up/verify', { challengeId: disableId, recoveryCode: oldBackupCode });
        assert.equal(badBackup.status, 400, 'a replaced backup code cannot disable 2FA');
        const disabled = await factorRequest('step-up/verify', { challengeId: disableId, recoveryCode: regenerated.body.recoveryCodes[0] });
        assert.equal(disabled.status, 200);
        assert.equal(disabled.body.enabled, false);
        assert.equal(disabled.body.recoveryCodesRemaining, 0);
        assert.equal((await request('/api/auth/session/status', { cookieJar })).status, 204);
        assert.equal((await request('/api/auth/session/status', { cookieJar: verifiedJar })).status, 401);
        assert.equal((await factorRequest('step-up/challenge', { action: 'two_factor_disable' })).status, 409);

        console.log('PASS: integration hardening checks verified');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error('FAIL:', error);
    process.exitCode = 1;
});
