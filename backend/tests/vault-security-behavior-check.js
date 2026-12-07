const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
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

function buildVaultCipherField(byteLength = 32) {
    return toBase64(crypto.randomBytes(byteLength));
}

function buildVaultNonceField() {
    return toBase64(crypto.randomBytes(12));
}

function request(pathname, options = {}) {
    const url = new URL(`${baseUrl}${pathname}`);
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
        if (cookieHeader) headers.Cookie = cookieHeader;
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
                        // Keep raw text payload.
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

async function registerAndLogin(label) {
    const suffix = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const email = `vault-security-${label}-${suffix}@example.com`;
    const masterPassword = `MasterPass!${label}-987`;
    const recoveryKey = `RK-${label}-A1B2-C3D4`;
    const deviceId = `vault-security-device-${label}-${suffix}`;
    const cookieJar = {};
    const bootstrap = createVaultBootstrap(masterPassword, recoveryKey);
    const authSecret = deriveAuthSecret(masterPassword, bootstrap.material.kdfSalt);
    const recoverySecret = deriveRecoverySecret(recoveryKey, email);

    const registerResult = await request('/api/auth/register', {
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
    assert.equal(registerResult.status, 201, `register should succeed for ${label}`);

    const preloginResult = await request('/api/auth/prelogin', {
        method: 'POST',
        body: { email },
    });
    assert.equal(preloginResult.status, 200, `prelogin should succeed for ${label}`);

    const loginResult = await request('/api/auth/login', {
        method: 'POST',
        cookieJar,
        headers: { 'x-device-id': deviceId },
        body: {
            email,
            password: deriveAuthSecret(masterPassword, preloginResult.body.authSalt),
        },
    });
    assert.equal(loginResult.status, 200, `login should succeed for ${label}`);
    assert.ok(typeof cookieJar.zk_csrf === 'string' && cookieJar.zk_csrf.length > 0, 'csrf cookie missing');

    return {
        email,
        cookieJar,
        userId: String(registerResult.body?.userId || ''),
    };
}

async function createVaultItem(cookieJar) {
    const createRes = await request('/api/vault', {
        method: 'POST',
        cookieJar,
        headers: {
            'x-csrf-token': cookieJar.zk_csrf,
        },
        body: {
            clientItemId: crypto.randomUUID(),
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
            folder: null,
            wrappedItemKey: buildVaultCipherField(48),
            itemKeyWrapNonce: buildVaultNonceField(),
            itemEncVersion: 2,
        },
    });
    assert.equal(createRes.status, 200, 'vault item create should succeed');
    assert.ok(typeof createRes.body?.id === 'string' && createRes.body.id.length > 0, 'created vault item id missing');
    return createRes.body.id;
}

function assertNoDangerousHtmlSink(source, label) {
    assert.ok(
        !/dangerouslySetInnerHTML|innerHTML\s*=|insertAdjacentHTML|new Function\(|eval\(/.test(source),
        `${label} must not use dangerous HTML/script sinks`
    );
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
        const userA = await registerAndLogin('a');
        const userB = await registerAndLogin('b');
        const itemId = await createVaultItem(userA.cookieJar);

        // user A item must be inaccessible to user B.
        const userBList = await request('/api/vault', {
            cookieJar: userB.cookieJar,
        });
        assert.equal(userBList.status, 200, 'user B vault list should succeed');
        const userBSeesUserAItem = Array.isArray(userBList.body)
            && userBList.body.some((item) => item?.id === itemId);
        assert.equal(userBSeesUserAItem, false, 'user B must not see user A vault item');

        const userBUpdate = await request(`/api/vault/${itemId}`, {
            method: 'PUT',
            cookieJar: userB.cookieJar,
            headers: {
                'x-csrf-token': userB.cookieJar.zk_csrf,
            },
            body: {
                favorite: true,
            },
        });
        assert.equal(userBUpdate.status, 404, 'a vault item outside the caller ownership scope must appear missing');
        const ownedItem = await prisma.vaultPassword.findUniqueOrThrow({
            where: { id: itemId },
            select: { favorite: true },
        });
        assert.equal(ownedItem.favorite, false, 'a denied update must leave the owner record unchanged');

        // export should require fresh step-up.
        const exportWithoutStepUp = await request('/api/vault/export-start', {
            method: 'POST',
            cookieJar: userA.cookieJar,
            headers: {
                'x-csrf-token': userA.cookieJar.zk_csrf,
            },
            body: {},
        });
        assert.equal(exportWithoutStepUp.status, 403, 'vault export should require step-up');
        assert.equal(Boolean(exportWithoutStepUp.body?.stepUpRequired), true, 'step-up flag missing for vault export');
        assert.equal(exportWithoutStepUp.body?.action, 'export_vault', 'vault export gate must expose action');

        // deleted item must not be mutable.
        await prisma.vaultPassword.update({
            where: { id: itemId },
            data: { deletedAt: new Date() },
        });
        const updateDeleted = await request(`/api/vault/${itemId}`, {
            method: 'PUT',
            cookieJar: userA.cookieJar,
            headers: {
                'x-csrf-token': userA.cookieJar.zk_csrf,
            },
            body: {
                favorite: true,
            },
        });
        assert.equal(updateDeleted.status, 404, 'soft-deleted vault item must reject update');

        const vaultContextPath = path.resolve(__dirname, '../../frontend/src/contexts/VaultKeyContext.tsx');
        const mainPath = path.resolve(__dirname, '../../frontend/src/main.tsx');
        const trustedTypesPath = path.resolve(__dirname, '../../frontend/src/lib/security/trustedTypes.ts');
        const importExportPath = path.resolve(__dirname, '../../frontend/src/pages/dashboard/ImportExport.tsx');
        const vaultPagePath = path.resolve(__dirname, '../../frontend/src/pages/Vault.jsx');
        const vaultContextSource = fs.readFileSync(vaultContextPath, 'utf8');
        const mainSource = fs.readFileSync(mainPath, 'utf8');
        const trustedTypesSource = fs.readFileSync(trustedTypesPath, 'utf8');
        const importExportSource = fs.readFileSync(importExportPath, 'utf8');
        const vaultPageSource = fs.readFileSync(vaultPagePath, 'utf8');

        // locked vault cannot decrypt.
        assert.match(
            vaultContextSource,
            /const decryptSecret = useCallback\(async \([\s\S]*?if \(!vaultKey \|\| vaultKey !== vaultKeyRef\.current\) \{\s*throw new Error\('Vault is locked\.'\);\s*\}/,
            'decryptSecret must block when vault is locked'
        );
        assert.match(
            vaultContextSource,
            /const resolveItemCryptoKey = async \([\s\S]*?if \(!vaultKey\) \{[\s\S]*?throw new Error\('Vault is locked\.'\);[\s\S]*?\}/,
            'item-level decrypt path must block when vault is locked'
        );

        // quick unlock failures must clear stored payload.
        assert.match(
            vaultContextSource,
            /if \(failures >= MAX_QUICK_UNLOCK_FAILURES\) \{[\s\S]*?clearQuickUnlockPin\(\);[\s\S]*?return false;[\s\S]*?\}/,
            'quick unlock should clear payload when previous failures already hit the limit'
        );
        assert.match(
            vaultContextSource,
            /if \(isQuickUnlockPolicyError\(error\)\) \{[\s\S]*?clearQuickUnlockPin\(\);[\s\S]*?return false;[\s\S]*?\}/,
            'quick unlock policy errors must clear payload immediately'
        );
        assert.match(
            vaultContextSource,
            /const nextFailures = recordQuickUnlockFailure\(\);\s*if \(nextFailures >= MAX_QUICK_UNLOCK_FAILURES\) \{\s*clearQuickUnlockPin\(\);\s*\}\s*return false;/,
            'quick unlock must clear payload after max failed attempts'
        );

        // XSS guardrail checks.
        assertNoDangerousHtmlSink(vaultPageSource, 'Vault page');
        assertNoDangerousHtmlSink(importExportSource, 'Import/Export page');
        assert.match(mainSource, /initializeTrustedTypesPolicy\(\)/, 'trusted types bootstrap call missing');
        assert.match(trustedTypesSource, /function sanitizeHtmlFragment\(/, 'trusted types HTML sanitizer missing');
        assert.match(importExportSource, /UNSAFE_CONTROL_CHARS_REGEX/, 'import control-char sanitizer regex missing');
        assert.match(importExportSource, /function sanitizeImportedText\(/, 'import text sanitizer function missing');

        console.log('PASS: vault security behavior checks verified.');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error('FAIL:', error);
    process.exitCode = 1;
});
