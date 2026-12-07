const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const { argon2id } = require('@noble/hashes/argon2.js');
const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { hashSessionToken } = require('../lib/session');
const { storeStepUpGrant } = require('../middleware/stepUp');

const TEST_PORT = Number(process.env.TEST_PORT || 0);
let baseUrl = `http://127.0.0.1:${TEST_PORT}`;

const ARGON2_PROFILE = {
    memoryKib: 64 * 1024,
    iterations: 3,
    parallelism: 1,
};

const AUTH_ARGON2_PROFILE = {
    memoryKib: 32 * 1024,
    iterations: 2,
    parallelism: 1,
};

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
    const authSalt = fromBase64(authSaltBase64);
    return toBase64(deriveArgon2Bytes(masterPassword, authSalt, AUTH_ARGON2_PROFILE, 32));
}

function deriveRecoverySecret(recoveryKey, email) {
    const salt = Buffer.from(`recovery:${normalizeEmail(email)}:zerokey:v2`, 'utf8');
    return toBase64(deriveArgon2Bytes(recoveryKey, salt, AUTH_ARGON2_PROFILE, 32));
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
    const nonce = fromBase64(nonceBase64);
    const authTag = payload.subarray(payload.length - 16);
    const ciphertext = payload.subarray(0, payload.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, nonce);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function createVaultBootstrap(masterPassword, recoveryKey) {
    const kdfSalt = crypto.randomBytes(16);
    const vaultKey = crypto.randomBytes(32);
    const masterWrapKey = deriveArgon2Bytes(masterPassword, kdfSalt, ARGON2_PROFILE, 32);
    const recoveryWrapKey = deriveArgon2Bytes(recoveryKey, kdfSalt, ARGON2_PROFILE, 32);

    const wrappedByMaster = encryptWithKeyBytes(vaultKey, masterWrapKey);
    const wrappedByRecovery = encryptWithKeyBytes(vaultKey, recoveryWrapKey);

    return {
        vaultKey,
        material: {
            kdfAlgorithm: 'argon2id',
            kdfSalt: toBase64(kdfSalt),
            argon2MemoryKib: ARGON2_PROFILE.memoryKib,
            argon2Iterations: ARGON2_PROFILE.iterations,
            argon2Parallelism: ARGON2_PROFILE.parallelism,
            vaultKeyWrappedByMaster: wrappedByMaster.ciphertext,
            masterWrapNonce: wrappedByMaster.nonce,
            vaultKeyWrappedByRecovery: wrappedByRecovery.ciphertext,
            recoveryWrapNonce: wrappedByRecovery.nonce,
            keyVersion: 1,
        },
    };
}

function unlockVaultKeyFromMaster(masterPassword, material) {
    const masterWrapKey = deriveArgon2Bytes(
        masterPassword,
        fromBase64(material.kdfSalt),
        {
            memoryKib: material.argon2MemoryKib,
            iterations: material.argon2Iterations,
            parallelism: material.argon2Parallelism,
        },
        32
    );
    return decryptWithKeyBytes(
        material.vaultKeyWrappedByMaster,
        material.masterWrapNonce,
        masterWrapKey
    );
}

function encryptTextField(plaintext, vaultKey) {
    return encryptWithKeyBytes(Buffer.from(plaintext, 'utf8'), vaultKey);
}

function decryptTextField(ciphertext, nonce, vaultKey) {
    return decryptWithKeyBytes(ciphertext, nonce, vaultKey).toString('utf8');
}

function deriveDomainWrapKey(vaultRootKey, label) {
    return Buffer.from(
        crypto.hkdfSync(
            'sha256',
            vaultRootKey,
            Buffer.from('zerokey:v2:hkdf-salt', 'utf8'),
            Buffer.from(`zerokey:v2:domain:${label}`, 'utf8'),
            32
        )
    );
}

function deriveVaultItemWrapKey(vaultRootKey) {
    return deriveDomainWrapKey(vaultRootKey, 'vault-item');
}

function createVaultItemEnvelope(vaultRootKey) {
    const itemKey = crypto.randomBytes(32);
    const wrapKey = deriveVaultItemWrapKey(vaultRootKey);
    const wrapped = encryptWithKeyBytes(itemKey, wrapKey);
    return {
        itemKey,
        wrappedItemKey: wrapped.ciphertext,
        itemKeyWrapNonce: wrapped.nonce,
        itemEncVersion: 1,
    };
}

function unwrapVaultItemKey(vaultRootKey, wrappedItemKey, itemKeyWrapNonce) {
    const wrapKey = deriveVaultItemWrapKey(vaultRootKey);
    return decryptWithKeyBytes(wrappedItemKey, itemKeyWrapNonce, wrapKey);
}

function getWrapProfileFromMaterial(material) {
    return {
        memoryKib: Number(material?.argon2MemoryKib) || ARGON2_PROFILE.memoryKib,
        iterations: Number(material?.argon2Iterations) || ARGON2_PROFILE.iterations,
        parallelism: Number(material?.argon2Parallelism) || ARGON2_PROFILE.parallelism,
    };
}

function buildVaultRootRotationPayloadForTest({
    currentMasterPassword,
    recoveryKey,
    material,
    itemEnvelopes,
}) {
    const wrapProfile = getWrapProfileFromMaterial(material);
    const kdfSaltBytes = fromBase64(material.kdfSalt);
    const masterWrapKey = deriveArgon2Bytes(currentMasterPassword, kdfSaltBytes, wrapProfile, 32);
    const recoveryWrapKey = deriveArgon2Bytes(recoveryKey, kdfSaltBytes, wrapProfile, 32);

    const oldRootFromMaster = decryptWithKeyBytes(
        material.vaultKeyWrappedByMaster,
        material.masterWrapNonce,
        masterWrapKey
    );
    const oldRootFromRecovery = decryptWithKeyBytes(
        material.vaultKeyWrappedByRecovery,
        material.recoveryWrapNonce,
        recoveryWrapKey
    );
    assert.deepEqual(oldRootFromRecovery, oldRootFromMaster, 'recovery wrap should match current root key');

    const nextRootKey = crypto.randomBytes(32);
    const nextMasterWrap = encryptWithKeyBytes(nextRootKey, masterWrapKey);
    const nextRecoveryWrap = encryptWithKeyBytes(nextRootKey, recoveryWrapKey);
    const oldItemWrapKey = deriveVaultItemWrapKey(oldRootFromMaster);
    const nextItemWrapKey = deriveVaultItemWrapKey(nextRootKey);

    const vaultItemEnvelopeUpdates = itemEnvelopes.map((entry) => {
        const itemKeyBytes = decryptWithKeyBytes(entry.wrappedItemKey, entry.itemKeyWrapNonce, oldItemWrapKey);
        const rewrapped = encryptWithKeyBytes(itemKeyBytes, nextItemWrapKey);
        return {
            vaultItemId: entry.vaultItemId,
            wrappedItemKey: rewrapped.ciphertext,
            itemKeyWrapNonce: rewrapped.nonce,
            expectedWrappedItemKey: entry.wrappedItemKey,
            expectedItemKeyWrapNonce: entry.itemKeyWrapNonce,
            itemEncVersion: Number.isInteger(entry.itemEncVersion) && entry.itemEncVersion > 0
                ? entry.itemEncVersion
                : 1,
        };
    });

    return {
        nextRootKey,
        newVaultKeyWrappedByMaster: nextMasterWrap.ciphertext,
        newMasterWrapNonce: nextMasterWrap.nonce,
        newVaultKeyWrappedByRecovery: nextRecoveryWrap.ciphertext,
        newRecoveryWrapNonce: nextRecoveryWrap.nonce,
        vaultItemEnvelopeUpdates,
    };
}

async function request(path, options = {}) {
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
                        // Keep as text when not JSON.
                    }
                    updateCookieJar(cookieJar, res.headers['set-cookie']);
                    resolve({
                        response: { status: res.statusCode || 0 },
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
        const instance = app.listen(TEST_PORT, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : TEST_PORT;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        const email = `zerokey-${Date.now()}@example.com`;
        const masterPassword = 'MasterPass!456';
        const recoveryKey = 'RK-TEST-KEY1-KEY2';
        const deviceId = `test-device-${Date.now()}`;
        const cookieJar = {};
        const bootstrap = createVaultBootstrap(masterPassword, recoveryKey);
        const authSecret = deriveAuthSecret(masterPassword, bootstrap.material.kdfSalt);
        const recoverySecret = deriveRecoverySecret(recoveryKey, email);

        const registerResult = await request('/api/auth/register', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email,
                password: authSecret,
                authSalt: bootstrap.material.kdfSalt,
                recoverySecret,
                kdfMaterial: bootstrap.material,
            }),
        });
        assert.equal(registerResult.response.status, 201, 'register should return 201');

        const preloginResult = await request('/api/auth/prelogin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
        });
        assert.equal(preloginResult.response.status, 200, 'prelogin should return 200');
        assert.equal(preloginResult.body.authSalt, bootstrap.material.kdfSalt, 'prelogin salt should match stored random salt');

        const loginResult = await request('/api/auth/login', {
            method: 'POST',
            cookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-device-id': deviceId,
            },
            body: JSON.stringify({
                email,
                password: deriveAuthSecret(masterPassword, preloginResult.body.authSalt),
            }),
        });
        assert.equal(loginResult.response.status, 200, 'login should return 200');
        assert.ok(typeof cookieJar.zk_sid === 'string' && cookieJar.zk_sid.length > 0, 'session cookie missing');
        assert.ok(typeof cookieJar.zk_csrf === 'string' && cookieJar.zk_csrf.length > 0, 'csrf cookie missing');
        assert.ok(loginResult.body.kdfMaterial, 'login should return kdf material');
        assert.throws(
            () => unlockVaultKeyFromMaster('WrongMasterPass!999', loginResult.body.kdfMaterial),
            /authenticate|Unsupported state|bad decrypt/i,
            'wrong master password must not decrypt vault root key'
        );
        const fixtureSession = await prisma.userSession.findUniqueOrThrow({
            where: { sessionTokenHash: hashSessionToken(cookieJar.zk_sid) },
        });
        const authorizeFixtureAction = async (action) => {
            const created = await prisma.$transaction(tx =>
                storeStepUpGrant(tx, fixtureSession.userId, fixtureSession.id, action, 'test_suite'));
            assert.equal(created, true, 'fixture must persist its action grant');
        };

        const unlockedVaultKey = unlockVaultKeyFromMaster(masterPassword, loginResult.body.kdfMaterial);
        const itemEnvelope = createVaultItemEnvelope(unlockedVaultKey);
        const clientItemId = crypto.randomUUID();
        const site = encryptTextField('GitHub', itemEnvelope.itemKey);
        const username = encryptTextField('dev@github.com', itemEnvelope.itemKey);
        const password = encryptTextField('My$ecret123!', itemEnvelope.itemKey);
        const notes = encryptTextField('Integration check entry', itemEnvelope.itemKey);

        const createResult = await request('/api/vault', {
            method: 'POST',
            cookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: JSON.stringify({
                clientItemId,
                siteEncrypted: site.ciphertext,
                siteNonce: site.nonce,
                usernameEncrypted: username.ciphertext,
                usernameNonce: username.nonce,
                passwordEncrypted: password.ciphertext,
                passwordNonce: password.nonce,
                notesEncrypted: notes.ciphertext,
                notesNonce: notes.nonce,
                wrappedItemKey: itemEnvelope.wrappedItemKey,
                itemKeyWrapNonce: itemEnvelope.itemKeyWrapNonce,
                itemEncVersion: itemEnvelope.itemEncVersion,
            }),
        });
        assert.equal(createResult.response.status, 200, 'create vault item should return 200');
        assert.equal(createResult.body.id, clientItemId, 'server should accept client-generated item id');
        assert.ok(createResult.body.passwordEncrypted, 'server should return encrypted payload');

        const legacyItemId = crypto.randomUUID();
        const legacySite = encryptTextField('Legacy Entry', unlockedVaultKey);
        const legacyUsername = encryptTextField('legacy@example.com', unlockedVaultKey);
        const legacyPassword = encryptTextField('Legacy$ecret123', unlockedVaultKey);
        await prisma.vaultPassword.create({
            data: {
                id: legacyItemId,
                userId: registerResult.body.userId,
                siteEncrypted: legacySite.ciphertext,
                siteNonce: legacySite.nonce,
                usernameEncrypted: legacyUsername.ciphertext,
                usernameNonce: legacyUsername.nonce,
                passwordEncrypted: legacyPassword.ciphertext,
                passwordNonce: legacyPassword.nonce,
                itemType: 'login',
            },
        });

        const legacyUpdateWithoutEnvelope = await request(`/api/vault/${legacyItemId}`, {
            method: 'PUT',
            cookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: JSON.stringify({
                siteEncrypted: legacySite.ciphertext,
                siteNonce: legacySite.nonce,
                usernameEncrypted: legacyUsername.ciphertext,
                usernameNonce: legacyUsername.nonce,
                passwordEncrypted: legacyPassword.ciphertext,
                passwordNonce: legacyPassword.nonce,
            }),
        });
        assert.equal(legacyUpdateWithoutEnvelope.response.status, 400, 'legacy encrypted item update without envelope should fail');

        const migratedLegacyEnvelope = createVaultItemEnvelope(unlockedVaultKey);
        const migratedLegacySite = encryptTextField('Legacy Entry Migrated', migratedLegacyEnvelope.itemKey);
        const migratedLegacyUsername = encryptTextField('legacy@example.com', migratedLegacyEnvelope.itemKey);
        const migratedLegacyPassword = encryptTextField('Legacy$ecret123', migratedLegacyEnvelope.itemKey);
        const legacyMigrationUpdate = await request(`/api/vault/${legacyItemId}`, {
            method: 'PUT',
            cookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: JSON.stringify({
                siteEncrypted: migratedLegacySite.ciphertext,
                siteNonce: migratedLegacySite.nonce,
                usernameEncrypted: migratedLegacyUsername.ciphertext,
                usernameNonce: migratedLegacyUsername.nonce,
                passwordEncrypted: migratedLegacyPassword.ciphertext,
                passwordNonce: migratedLegacyPassword.nonce,
                wrappedItemKey: migratedLegacyEnvelope.wrappedItemKey,
                itemKeyWrapNonce: migratedLegacyEnvelope.itemKeyWrapNonce,
                itemEncVersion: migratedLegacyEnvelope.itemEncVersion,
            }),
        });
        assert.equal(legacyMigrationUpdate.response.status, 200, 'legacy encrypted item migration update should succeed');
        assert.ok(legacyMigrationUpdate.body.wrappedItemKey, 'legacy migration should attach wrapped item key');
        assert.ok(legacyMigrationUpdate.body.itemKeyWrapNonce, 'legacy migration should attach item key wrap nonce');

        const archivedItemId = crypto.randomUUID();
        const archivedEnvelope = createVaultItemEnvelope(unlockedVaultKey);
        const archivedSite = encryptTextField('Archive Entry', archivedEnvelope.itemKey);
        const archivedUsername = encryptTextField('archive@example.com', archivedEnvelope.itemKey);
        const archivedPassword = encryptTextField('Archive$ecret987', archivedEnvelope.itemKey);
        const archivedNotes = encryptTextField('Soft deleted before root rotation', archivedEnvelope.itemKey);

        const archivedCreateResult = await request('/api/vault', {
            method: 'POST',
            cookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: JSON.stringify({
                clientItemId: archivedItemId,
                siteEncrypted: archivedSite.ciphertext,
                siteNonce: archivedSite.nonce,
                usernameEncrypted: archivedUsername.ciphertext,
                usernameNonce: archivedUsername.nonce,
                passwordEncrypted: archivedPassword.ciphertext,
                passwordNonce: archivedPassword.nonce,
                notesEncrypted: archivedNotes.ciphertext,
                notesNonce: archivedNotes.nonce,
                wrappedItemKey: archivedEnvelope.wrappedItemKey,
                itemKeyWrapNonce: archivedEnvelope.itemKeyWrapNonce,
                itemEncVersion: archivedEnvelope.itemEncVersion,
            }),
        });
        assert.equal(archivedCreateResult.response.status, 200, 'archive candidate create should return 200');

        await authorizeFixtureAction('vault_item_delete');
        const archivedDeleteResult = await request(`/api/vault/${archivedItemId}`, {
            method: 'DELETE',
            cookieJar,
            headers: {
                'x-csrf-token': cookieJar.zk_csrf,
            },
        });
        assert.equal(archivedDeleteResult.response.status, 200, 'archive candidate soft delete should return 200');

        const listResult = await request('/api/vault', { cookieJar });
        assert.equal(listResult.response.status, 200, 'vault list should return 200');
        assert.ok(Array.isArray(listResult.body), 'vault list should return an array');
        assert.ok(listResult.body.length > 0, 'vault list should include created item');

        const item = listResult.body.find((entry) => entry.id === clientItemId) || listResult.body[0];
        assert.ok(item, 'created vault item should be present in list');
        const listedItemKey = unwrapVaultItemKey(
            unlockedVaultKey,
            item.wrappedItemKey,
            item.itemKeyWrapNonce
        );
        const decryptedSite = decryptTextField(item.siteEncrypted, item.siteNonce, listedItemKey);
        const decryptedPassword = decryptTextField(item.passwordEncrypted, item.passwordNonce, listedItemKey);
        assert.equal(decryptedSite, 'GitHub', 'site should decrypt correctly');
        assert.equal(decryptedPassword, 'My$ecret123!', 'password should decrypt correctly');

        const rotatedEnvelope = createVaultItemEnvelope(unlockedVaultKey);
        const rotatedSite = encryptTextField('GitHub', rotatedEnvelope.itemKey);
        const rotatedUsername = encryptTextField('dev@github.com', rotatedEnvelope.itemKey);
        const rotatedPassword = encryptTextField('My$ecret123!', rotatedEnvelope.itemKey);
        const rotatedNotes = encryptTextField('Integration check entry', rotatedEnvelope.itemKey);

        const rotateResult = await request(`/api/vault/${item.id}`, {
            method: 'PUT',
            cookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: JSON.stringify({
                siteEncrypted: rotatedSite.ciphertext,
                siteNonce: rotatedSite.nonce,
                usernameEncrypted: rotatedUsername.ciphertext,
                usernameNonce: rotatedUsername.nonce,
                passwordEncrypted: rotatedPassword.ciphertext,
                passwordNonce: rotatedPassword.nonce,
                notesEncrypted: rotatedNotes.ciphertext,
                notesNonce: rotatedNotes.nonce,
                wrappedItemKey: rotatedEnvelope.wrappedItemKey,
                itemKeyWrapNonce: rotatedEnvelope.itemKeyWrapNonce,
                itemEncVersion: rotatedEnvelope.itemEncVersion,
            }),
        });
        assert.equal(rotateResult.response.status, 200, 'item key rotation update should return 200');
        assert.equal(rotateResult.body.id, item.id, 'rotation should preserve item id');
        assert.notEqual(
            rotateResult.body.wrappedItemKey,
            item.wrappedItemKey,
            'rotation should update wrapped item key'
        );
        assert.notEqual(
            rotateResult.body.itemKeyWrapNonce,
            item.itemKeyWrapNonce,
            'rotation should update item key wrap nonce'
        );
        assert.notEqual(
            rotateResult.body.passwordNonce,
            item.passwordNonce,
            'rotation update should produce a new nonce for password ciphertext'
        );

        const postRotateListResult = await request('/api/vault', { cookieJar });
        assert.equal(postRotateListResult.response.status, 200, 'vault list after rotation should return 200');
        const rotatedItem = postRotateListResult.body.find((entry) => entry.id === item.id);
        assert.ok(rotatedItem, 'rotated item should be present in list');
        const migratedLegacyItem = postRotateListResult.body.find((entry) => entry.id === legacyItemId);
        assert.ok(migratedLegacyItem, 'legacy item should remain present after migration');
        assert.ok(migratedLegacyItem.wrappedItemKey, 'migrated legacy item should expose wrapped item key');
        assert.ok(migratedLegacyItem.itemKeyWrapNonce, 'migrated legacy item should expose key wrap nonce');

        const migratedLegacyItemKey = unwrapVaultItemKey(
            unlockedVaultKey,
            migratedLegacyItem.wrappedItemKey,
            migratedLegacyItem.itemKeyWrapNonce
        );
        const migratedLegacyPasswordText = decryptTextField(
            migratedLegacyItem.passwordEncrypted,
            migratedLegacyItem.passwordNonce,
            migratedLegacyItemKey
        );
        assert.equal(migratedLegacyPasswordText, 'Legacy$ecret123', 'legacy migrated item should decrypt through envelope key');

        const rotatedItemKey = unwrapVaultItemKey(
            unlockedVaultKey,
            rotatedItem.wrappedItemKey,
            rotatedItem.itemKeyWrapNonce
        );
        const rotatedDecryptedPassword = decryptTextField(
            rotatedItem.passwordEncrypted,
            rotatedItem.passwordNonce,
            rotatedItemKey
        );
        assert.equal(rotatedDecryptedPassword, 'My$ecret123!', 'rotated item should decrypt with rotated key');
        assert.throws(
            () => decryptTextField(rotatedItem.passwordEncrypted, rotatedItem.passwordNonce, listedItemKey),
            /authenticate|Unsupported state|bad decrypt/i,
            'rotated ciphertext must not decrypt with previous item key'
        );

        const rotatedMasterPassword = 'MasterPass!789';
        const rotatedAuthSecret = deriveAuthSecret(rotatedMasterPassword, preloginResult.body.authSalt);
        const updatedWrapProfile = {
            memoryKib: Number(loginResult.body.kdfMaterial.argon2MemoryKib) || ARGON2_PROFILE.memoryKib,
            iterations: Number(loginResult.body.kdfMaterial.argon2Iterations) || ARGON2_PROFILE.iterations,
            parallelism: Number(loginResult.body.kdfMaterial.argon2Parallelism) || ARGON2_PROFILE.parallelism,
        };
        const newMasterWrapKey = deriveArgon2Bytes(
            rotatedMasterPassword,
            fromBase64(loginResult.body.kdfMaterial.kdfSalt),
            updatedWrapProfile,
            32
        );
        const rotatedMasterWrap = encryptWithKeyBytes(unlockedVaultKey, newMasterWrapKey);

        await authorizeFixtureAction('rotate_master_key');
        const masterRotateResult = await request('/api/auth/master-key/rotate', {
            method: 'POST',
            cookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: JSON.stringify({
                currentPassword: deriveAuthSecret(masterPassword, preloginResult.body.authSalt),
                newPassword: rotatedAuthSecret,
                newVaultKeyWrappedByMaster: rotatedMasterWrap.ciphertext,
                newMasterWrapNonce: rotatedMasterWrap.nonce,
                expectedKeyVersion: loginResult.body.kdfMaterial.keyVersion,
                expectedRootGeneration: loginResult.body.kdfMaterial.rootGeneration,
            }),
        });
        assert.equal(masterRotateResult.response.status, 200, 'master-key rotation should return 200');
        assert.ok(masterRotateResult.body?.kdfMaterial, 'master-key rotation should return updated kdfMaterial');
        const unlockedAfterMasterRotate = unlockVaultKeyFromMaster(
            rotatedMasterPassword,
            masterRotateResult.body.kdfMaterial
        );
        assert.deepEqual(
            unlockedAfterMasterRotate,
            unlockedVaultKey,
            'master-key rotation should preserve root vault key material'
        );
        assert.ok(
            Number(masterRotateResult.body.kdfMaterial.keyVersion) > Number(loginResult.body.kdfMaterial.keyVersion),
            'master-key rotation should increment key version'
        );

        const oldSecretLoginAttempt = await request('/api/auth/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-device-id': `${deviceId}-old-secret`,
            },
            body: JSON.stringify({
                email,
                password: deriveAuthSecret(masterPassword, preloginResult.body.authSalt),
            }),
        });
        assert.notEqual(oldSecretLoginAttempt.response.status, 200, 'old auth secret should not login after rotation');

        const postRotateCookieJar = {};
        const newSecretLoginAttempt = await request('/api/auth/login', {
            method: 'POST',
            cookieJar: postRotateCookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-device-id': `${deviceId}-new-secret`,
            },
            body: JSON.stringify({
                email,
                password: rotatedAuthSecret,
            }),
        });
        assert.equal(newSecretLoginAttempt.response.status, 200, 'new auth secret should login after rotation');

        const preRootRotateActiveResult = await request('/api/vault', { cookieJar });
        const preRootRotateTrashResult = await request('/api/vault?trash=1', { cookieJar });
        assert.equal(preRootRotateActiveResult.response.status, 200, 'pre-root-rotation active list should return 200');
        assert.equal(preRootRotateTrashResult.response.status, 200, 'pre-root-rotation trash list should return 200');

        const preRootRotateItems = [
            ...(Array.isArray(preRootRotateActiveResult.body) ? preRootRotateActiveResult.body : []),
            ...(Array.isArray(preRootRotateTrashResult.body) ? preRootRotateTrashResult.body : []),
        ];
        const preRootRotateEnvelopes = preRootRotateItems.map((entry) => ({
            vaultItemId: entry.id,
            wrappedItemKey: entry.wrappedItemKey,
            itemKeyWrapNonce: entry.itemKeyWrapNonce,
            itemEncVersion: entry.itemEncVersion,
        }));
        assert.ok(preRootRotateEnvelopes.length >= 2, 'root rotation should include active and trash envelope updates');
        const preRootEnvelopeMap = new Map(
            preRootRotateEnvelopes.map((entry) => [entry.vaultItemId, `${entry.wrappedItemKey}:${entry.itemKeyWrapNonce}`])
        );

        const rootRotationPayload = buildVaultRootRotationPayloadForTest({
            currentMasterPassword: rotatedMasterPassword,
            recoveryKey,
            material: masterRotateResult.body.kdfMaterial,
            itemEnvelopes: preRootRotateEnvelopes,
        });
        await authorizeFixtureAction('rotate_vault_root_key');
        const rootRotateResult = await request('/api/auth/vault-root-key/rotate', {
            method: 'POST',
            cookieJar,
            headers: {
                'Content-Type': 'application/json',
                'x-csrf-token': cookieJar.zk_csrf,
            },
            body: JSON.stringify({
                currentPassword: rotatedAuthSecret,
                newVaultKeyWrappedByMaster: rootRotationPayload.newVaultKeyWrappedByMaster,
                newMasterWrapNonce: rootRotationPayload.newMasterWrapNonce,
                newVaultKeyWrappedByRecovery: rootRotationPayload.newVaultKeyWrappedByRecovery,
                newRecoveryWrapNonce: rootRotationPayload.newRecoveryWrapNonce,
                vaultItemEnvelopeUpdates: rootRotationPayload.vaultItemEnvelopeUpdates,
                expectedKeyVersion: masterRotateResult.body.kdfMaterial.keyVersion,
                expectedRootGeneration: masterRotateResult.body.kdfMaterial.rootGeneration,
            }),
        });
        assert.equal(rootRotateResult.response.status, 200, 'vault root key rotation should return 200');
        assert.equal(
            Number(rootRotateResult.body?.rotatedItemCount || 0),
            preRootRotateEnvelopes.length,
            'root rotation should report all item envelopes as rotated'
        );
        assert.ok(rootRotateResult.body?.kdfMaterial, 'vault root key rotation should return updated kdf material');
        assert.notEqual(
            rootRotateResult.body.kdfMaterial.vaultKeyWrappedByMaster,
            masterRotateResult.body.kdfMaterial.vaultKeyWrappedByMaster,
            'root rotation should update master root wrap'
        );
        assert.notEqual(
            rootRotateResult.body.kdfMaterial.vaultKeyWrappedByRecovery,
            masterRotateResult.body.kdfMaterial.vaultKeyWrappedByRecovery,
            'root rotation should update recovery root wrap'
        );

        const unlockedAfterRootRotate = unlockVaultKeyFromMaster(
            rotatedMasterPassword,
            rootRotateResult.body.kdfMaterial
        );
        assert.deepEqual(
            unlockedAfterRootRotate,
            rootRotationPayload.nextRootKey,
            'root rotation response should unwrap to newly generated root key'
        );
        assert.notDeepEqual(
            unlockedAfterRootRotate,
            unlockedAfterMasterRotate,
            'vault root key rotation should change root key material'
        );

        const postRootRotateActiveResult = await request('/api/vault', { cookieJar });
        const postRootRotateTrashResult = await request('/api/vault?trash=1', { cookieJar });
        assert.equal(postRootRotateActiveResult.response.status, 200, 'post-root-rotation active list should return 200');
        assert.equal(postRootRotateTrashResult.response.status, 200, 'post-root-rotation trash list should return 200');

        const postRootRotateItems = [
            ...(Array.isArray(postRootRotateActiveResult.body) ? postRootRotateActiveResult.body : []),
            ...(Array.isArray(postRootRotateTrashResult.body) ? postRootRotateTrashResult.body : []),
        ];
        assert.equal(postRootRotateItems.length, preRootRotateItems.length, 'item count should remain stable after root rotation');
        for (const entry of postRootRotateItems) {
            const previousEnvelope = preRootEnvelopeMap.get(entry.id);
            assert.ok(previousEnvelope, `pre-rotation envelope missing for item ${entry.id}`);
            const currentEnvelope = `${entry.wrappedItemKey}:${entry.itemKeyWrapNonce}`;
            assert.notEqual(currentEnvelope, previousEnvelope, `item envelope should change after root rotation (${entry.id})`);
        }

        const postRotatePrimaryItem = postRootRotateItems.find((entry) => entry.id === clientItemId);
        assert.ok(postRotatePrimaryItem, 'primary item should remain present after root rotation');
        const postRotatePrimaryItemKey = unwrapVaultItemKey(
            unlockedAfterRootRotate,
            postRotatePrimaryItem.wrappedItemKey,
            postRotatePrimaryItem.itemKeyWrapNonce
        );
        const postRotatePrimaryPassword = decryptTextField(
            postRotatePrimaryItem.passwordEncrypted,
            postRotatePrimaryItem.passwordNonce,
            postRotatePrimaryItemKey
        );
        assert.equal(postRotatePrimaryPassword, 'My$ecret123!', 'primary item should decrypt after root rotation');
        assert.throws(
            () => unwrapVaultItemKey(
                unlockedAfterMasterRotate,
                postRotatePrimaryItem.wrappedItemKey,
                postRotatePrimaryItem.itemKeyWrapNonce
            ),
            /authenticate|Unsupported state|bad decrypt/i,
            'post-root-rotation envelope must not unwrap with previous root key'
        );

        // HKDF domain-separation regression check:
        // Same root key must produce different keys for different labels.
        const sharingDomainKey = deriveDomainWrapKey(unlockedAfterRootRotate, 'sharing');
        const metadataDomainKey = deriveDomainWrapKey(unlockedAfterRootRotate, 'metadata');
        const vaultItemDomainKey = deriveDomainWrapKey(unlockedAfterRootRotate, 'vault-item');
        assert.notDeepEqual(sharingDomainKey, metadataDomainKey, 'HKDF labels should isolate derived keys');
        assert.notDeepEqual(sharingDomainKey, vaultItemDomainKey, 'sharing label must differ from vault-item label');
        assert.notDeepEqual(metadataDomainKey, vaultItemDomainKey, 'metadata label must differ from vault-item label');

        assert.throws(
            () => decryptWithKeyBytes(item.wrappedItemKey, item.itemKeyWrapNonce, sharingDomainKey),
            /authenticate|Unsupported state|bad decrypt/i,
            'wrapped item key must not decrypt with non-vault-item domain key'
        );

        console.log('PASS: ZeroKey secure flow verified (Argon2id + AES-GCM + recovery-aware KDF material).');
    } finally {
        await new Promise((resolve) => server.close(resolve));
        await prisma.$disconnect();
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exit(1);
});
