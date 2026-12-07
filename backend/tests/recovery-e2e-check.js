const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { IncomingMessage, ServerResponse } = require('node:http');
const { Socket } = require('node:net');
const { mock } = require('node:test');
const { argon2id } = require('@noble/hashes/argon2.js');

const credentialRaceOnly = process.argv.includes('--credential-race-only');
const repeatedProfiles = process.argv.includes('--repeated-profile-upgrades');
const secondProfileUpgrade = process.argv.includes('--second-profile-upgrade');
const profileUpgradeOnly = process.argv.includes('--profile-upgrade') || credentialRaceOnly;
const postgresFixture = process.argv.includes('--postgresql-fixture');
const readPersistedProfile = process.argv.includes('--read-persisted-profile');
if (!postgresFixture) require('../lib/disposableTestDatabase').assertDisposableSqliteTarget();
const upgradeProfile = { memoryKib: 66560, iterations: 4, parallelism: 2 };
if (profileUpgradeOnly) {
    process.env.ROOT_KEY_TARGET_WRAP_MEMORY_KIB = String(upgradeProfile.memoryKib);
    process.env.ROOT_KEY_TARGET_WRAP_ITERATIONS = String(upgradeProfile.iterations);
    process.env.ROOT_KEY_TARGET_WRAP_PARALLELISM = String(upgradeProfile.parallelism);
}
if (repeatedProfiles) {
    process.env.ROOT_KEY_TARGET_ARGON_PROFILE_VERSION = secondProfileUpgrade ? '3' : '2';
    process.env.ROOT_KEY_TARGET_WRAP_MEMORY_KIB = secondProfileUpgrade ? '34816' : '33792';
    process.env.ROOT_KEY_TARGET_WRAP_ITERATIONS = secondProfileUpgrade ? '3' : '2';
    process.env.ROOT_KEY_TARGET_WRAP_PARALLELISM = secondProfileUpgrade ? '2' : '1';
}

process.env.SECURITY_ALERT_WEBHOOK_URL = process.env.SECURITY_ALERT_WEBHOOK_URL || 'https://alerts.example.test/recovery';
process.env.SECURITY_ALERT_WEBHOOK_SECRET = process.env.SECURITY_ALERT_WEBHOOK_SECRET || 'recovery-alert-secret-0123456789-abcdefghijk';
process.env.SECURITY_ALERT_WEBHOOK_KEY_ID = process.env.SECURITY_ALERT_WEBHOOK_KEY_ID || 'recovery-test-key';

const capturedRecoveryAlerts = [];
const alertTransport = mock.method(require('../lib/publicHttpsRequest'), 'requestPublicHttps', async (url, options = {}) => {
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
});

const { createApp } = require('../server');
const prisma = require('../prisma/client');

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

let app;

async function assertProfilePostgresFixture() {
    const path = require('node:path');
    const url = new URL(process.env.DATABASE_URL);
    const { PGHOST, PGPORT, PGUSER, PGDATABASE, ZEROKEY_PROFILE_PG_DATA, ZEROKEY_PROFILE_PG_BIN } = process.env;
    assert.ok((profileUpgradeOnly || repeatedProfiles) && process.env.NODE_ENV === 'test' && ZEROKEY_PROFILE_PG_BIN);
    assert.equal(url.protocol, 'postgresql:');
    assert.equal(url.hostname, '127.0.0.1');
    assert.equal(PGHOST, url.hostname);
    assert.equal(PGPORT, url.port);
    assert.equal(PGUSER, 'zk_fixture');
    assert.equal(url.username, PGUSER);
    assert.equal(PGDATABASE, 'kdf_profile_fixture');
    assert.equal(url.pathname, '/' + PGDATABASE);
    assert.equal(path.resolve(ZEROKEY_PROFILE_PG_DATA), path.join(process.cwd(), 'postgres'));
    const [target] = await prisma.$queryRaw`SELECT current_database() AS db, current_user AS role,
        inet_server_port() AS port, current_setting('data_directory') AS directory`;
    assert.ok(target.db === PGDATABASE && target.role === PGUSER && String(target.port) === PGPORT
        && path.resolve(target.directory) === path.resolve(ZEROKEY_PROFILE_PG_DATA), 'Expected an isolated PostgreSQL fixture.');
}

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

function encryptWithKeyBytes(plaintextBytes, keyBytes, aad) {
    const nonce = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, nonce);
    if (aad) cipher.setAAD(Buffer.from(aad, 'utf8'));
    const encrypted = Buffer.concat([cipher.update(plaintextBytes), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return {
        ciphertext: toBase64(Buffer.concat([encrypted, authTag])),
        nonce: toBase64(nonce),
    };
}

function decryptWithKeyBytes(ciphertextBase64, nonceBase64, keyBytes, aad) {
    const payload = fromBase64(ciphertextBase64);
    const data = payload.subarray(0, payload.length - 16);
    const authTag = payload.subarray(payload.length - 16);
    const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, fromBase64(nonceBase64));
    if (aad) decipher.setAAD(Buffer.from(aad, 'utf8'));
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(data), decipher.final()]);
}

function createVaultBootstrap(masterPassword, recoveryKey, profile = WRAP_PROFILE_DEFAULT) {
    const kdfSalt = crypto.randomBytes(16);
    const vaultKey = crypto.randomBytes(32);
    const masterWrapKey = deriveArgon2Bytes(masterPassword, kdfSalt, profile, 32);
    const recoveryWrapKey = deriveArgon2Bytes(recoveryKey, kdfSalt, profile, 32);

    const wrappedByMaster = encryptWithKeyBytes(vaultKey, masterWrapKey);
    const wrappedByRecovery = encryptWithKeyBytes(vaultKey, recoveryWrapKey);

    return {
        vaultKey,
        material: {
            kdfAlgorithm: 'argon2id',
            kdfSalt: toBase64(kdfSalt),
            argon2MemoryKib: profile.memoryKib,
            argon2Iterations: profile.iterations,
            argon2Parallelism: profile.parallelism,
            vaultKeyWrappedByMaster: wrappedByMaster.ciphertext,
            masterWrapNonce: wrappedByMaster.nonce,
            vaultKeyWrappedByRecovery: wrappedByRecovery.ciphertext,
            recoveryWrapNonce: wrappedByRecovery.nonce,
            keyVersion: 1,
        },
    };
}

function deriveItemWrapKey(vaultKey) {
    return Buffer.from(crypto.hkdfSync('sha256', vaultKey, 'zerokey:v2:hkdf-salt', 'zerokey:v2:domain:vault-item', 32));
}

function vaultFieldAad(itemId, field) {
    return `zerokey:vault-field:v1:personal-vault:${itemId}:login:${field.toLowerCase()}:enc2`;
}

function request(path, options = {}) {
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
    return new Promise((resolve, reject) => {
        const socket = new Socket();
        const timer = setTimeout(() => {
            socket.destroy();
            reject(new Error('The fixture request exceeded its time budget.'));
        }, 45_000);
        const req = new IncomingMessage(socket);
        req.method = method;
        req.url = path;
        req.headers = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
        const res = new ServerResponse(req);
        res.end = raw => {
            clearTimeout(timer);
            socket.destroy();
            const responseHeaders = res.getHeaders();
            updateCookieJar(cookieJar, responseHeaders['set-cookie']);
            const rawBody = raw?.toString() || '';
            let responseBody;
            try { responseBody = JSON.parse(rawBody); } catch { responseBody = rawBody; }
            resolve({ status: res.statusCode, headers: responseHeaders, body: responseBody });
        };
        app(req, res, error => {
            clearTimeout(timer);
            socket.destroy();
            reject(error || new Error(`No response for ${method} ${path}.`));
        });
        if (payload) req.push(Buffer.from(payload));
        req.push(null);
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

async function verifyRecoverySettingsStepUp(cookieJar, authSecret, action = 'recovery_settings_change') {
    const headers = { 'x-csrf-token': cookieJar.zk_csrf };
    const challenge = await request('/api/auth/step-up/challenge', {
        method: 'POST', cookieJar, headers, body: { action },
    });
    assert.equal(challenge.status, 200);
    assert.ok(challenge.body.methods.includes('password'));
    const verification = await request('/api/auth/step-up/verify', {
        method: 'POST', cookieJar, headers, body: { challengeId: challenge.body.challengeId, authSecret },
    });
    assert.equal(verification.status, 200);
}

function makeFixtureWrapProfile(purpose, profile, generation = 1) {
    return { ...profile, version: 1, purpose, algorithm: 'argon2id', generation, salt: toBase64(crypto.randomBytes(16)) };
}

function fixtureVersionedWrap(profile, secret, rootGeneration, authSalt, accountKey = null) {
    const kdfAlgorithm = accountKey ? 'argon2id+account-key' : 'argon2id';
    const effectiveSecret = profile.purpose === 'master' ? JSON.stringify([secret, accountKey]) : secret;
    const key = argon2id(effectiveSecret, fromBase64(profile.salt), {
        m: profile.memoryKib, t: profile.iterations, p: profile.parallelism,
        dkLen: 32, version: 19, personalization: 'zerokey:root-key-wrap:v1:' + profile.purpose,
    });
    const aad = JSON.stringify([
        'zerokey:root-key-wrap', 1, profile.purpose, 'argon2id', 19, 32, 'aes-256-gcm',
        profile.salt, profile.memoryKib, profile.iterations, profile.parallelism, profile.generation, rootGeneration, authSalt,
        profile.purpose === 'master' ? kdfAlgorithm : null,
    ]);
    return { key, aad };
}

function recoverFixtureRoot(material, recoveryKey) {
    const profile = typeof material.recoveryWrapProfile === 'string'
        ? JSON.parse(material.recoveryWrapProfile) : material.recoveryWrapProfile;
    if (profile?.version === 1) {
        const { key, aad } = fixtureVersionedWrap(profile, recoveryKey, material.rootGeneration, material.kdfSalt);
        return decryptWithKeyBytes(material.vaultKeyWrappedByRecovery, material.recoveryWrapNonce, key, aad);
    }
    const legacy = profile || {
        salt: material.kdfSalt, memoryKib: material.argon2MemoryKib,
        iterations: material.argon2Iterations, parallelism: material.argon2Parallelism,
    };
    const key = deriveArgon2Bytes(recoveryKey, fromBase64(legacy.salt), legacy, 32);
    return decryptWithKeyBytes(material.vaultKeyWrappedByRecovery, material.recoveryWrapNonce, key);
}

function verifyFixtureItem(item, recoveredRoot, itemId, itemFields) {
    const itemKey = decryptWithKeyBytes(item.wrappedItemKey, item.itemKeyWrapNonce, deriveItemWrapKey(recoveredRoot));
    for (const [field, expected] of Object.entries(itemFields)) {
        const value = decryptWithKeyBytes(item[field], item[field.replace('Encrypted', 'Nonce')], itemKey, vaultFieldAad(itemId, field));
        assert.ok(value.toString('utf8') === expected, 'recovered root must decrypt the original encrypted item');
    }
}

function sealFixtureItem(root, itemFields) {
    const itemId = crypto.randomUUID();
    const itemKey = crypto.randomBytes(32);
    const itemWrap = encryptWithKeyBytes(itemKey, deriveItemWrapKey(root));
    const payload = {
        clientItemId: itemId, itemType: 'login', itemEncVersion: 2,
        wrappedItemKey: itemWrap.ciphertext, itemKeyWrapNonce: itemWrap.nonce,
    };
    for (const [field, value] of Object.entries(itemFields)) {
        const encrypted = encryptWithKeyBytes(Buffer.from(value, 'utf8'), itemKey, vaultFieldAad(itemId, field));
        payload[field] = encrypted.ciphertext;
        payload[field.replace('Encrypted', 'Nonce')] = encrypted.nonce;
    }
    return payload;
}

async function createFixtureItem(cookieJar, root, itemFields) {
    const payload = sealFixtureItem(root, itemFields);
    const created = await request('/api/vault', {
        method: 'POST', cookieJar, headers: { 'x-csrf-token': cookieJar.zk_csrf }, body: payload,
    });
    assert.equal(created.status, 200, 'encrypted fixture item create failed');
    assert.equal(created.body.id, payload.clientItemId);
    return payload.clientItemId;
}

async function verifyRestoredFixture({ userId, recoveryKey, expectedRoot, itemId, itemFields, version }) {
    if (postgresFixture) {
        const { execFileSync } = require('node:child_process');
        const { Pool } = require('pg');
        const path = require('node:path');
        const dump = path.join(process.cwd(), `profile-${version}.dump`);
        const restoreTarget = 'kdf_profile_restore_fixture';
        const pgTool = (tool, args) => execFileSync(path.join(process.env.ZEROKEY_PROFILE_PG_BIN,
            tool + (process.platform === 'win32' ? '.exe' : '')), args, { stdio: 'ignore', windowsHide: true, timeout: 60_000 });
        pgTool('pg_dump', ['-Fc', '-f', dump]);
        pgTool('pg_restore', ['--clean', '--if-exists', '--exit-on-error', '--no-owner', '--no-privileges', '-d', restoreTarget, dump]);
        const restoreUrl = new URL(process.env.DATABASE_URL);
        restoreUrl.pathname = '/' + restoreTarget;
        const reader = new Pool({ connectionString: restoreUrl.href });
        try {
            const { rows: [material] } = await reader.query('SELECT * FROM "UserKdfMaterial" WHERE "userId" = $1', [userId]);
            const { rows: [item] } = await reader.query(
                'SELECT v.*, e."wrappedItemKey", e."itemKeyWrapNonce" FROM "VaultPassword" v JOIN "VaultItemKeyEnvelope" e ON e."vaultItemId" = v.id WHERE v.id = $1 AND v."userId" = $2',
                [itemId, userId],
            );
            assert.equal(material.keyVersion, version);
            const root = recoverFixtureRoot(material, recoveryKey);
            assert.ok(crypto.timingSafeEqual(root, expectedRoot));
            verifyFixtureItem(item, root, itemId, itemFields);
            const { verifyProtectedBackup } = require('../lib/protectedDatabaseBackup');
            const digest = crypto.createHash('sha256').update(require('node:fs').readFileSync(dump)).digest('hex');
            await verifyProtectedBackup({
                backup: dump, 'backup-sha256': digest, 'confirm-offline-and-backup-restore': true,
                'pg-restore': path.join(process.env.ZEROKEY_PROFILE_PG_BIN, process.platform === 'win32' ? 'pg_restore.exe' : 'pg_restore'),
            }, { databaseName: process.env.PGDATABASE });
            console.log('PASS: protected fixture backup archive matched its hash and database identity after verified restoration.');
        } finally {
            await reader.end();
        }
        return;
    }
    const Database = require('better-sqlite3');
    const { createDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
    const { resolveDatabase } = require('../prisma/databaseUrl');
    const sourceFile = resolveDatabase(process.env.DATABASE_URL, 'test').url.slice(5);
    const snapshot = createDisposableSqliteTarget();
    const source = new Database(sourceFile, { readonly: true, fileMustExist: true });
    try {
        await source.backup(snapshot.filename);
        const restored = new Database(snapshot.filename, { readonly: true, fileMustExist: true });
        try {
            assert.equal(restored.pragma('quick_check', { simple: true }), 'ok');
            const material = restored.prepare('SELECT * FROM "UserKdfMaterial" WHERE "userId" = ?').get(userId);
            const item = restored.prepare(
                'SELECT v.*, e."wrappedItemKey", e."itemKeyWrapNonce" FROM "VaultPassword" v JOIN "VaultItemKeyEnvelope" e ON e."vaultItemId" = v.id WHERE v.id = ? AND v."userId" = ?'
            ).get(itemId, userId);
            assert.equal(material.keyVersion, version);
            const root = recoverFixtureRoot(material, recoveryKey);
            assert.ok(crypto.timingSafeEqual(root, expectedRoot));
            verifyFixtureItem(item, root, itemId, itemFields);
        } finally {
            restored.close();
        }
    } finally {
        source.close();
        snapshot.cleanup();
    }
}

async function verifyOriginalRecoveryAfterUpgrade({ userId, email, recoverySecret, recoveryKey, masterPassword, authSecret,
    cookieJar, bootstrap, loginRes, itemId, itemFields }) {
    const recoveryRequest = () => request('/api/auth/recovery/unlock', {
        method: 'POST', body: { email, recoverySecret },
    });
    const freshSession = {};
    const loginAgain = () => request('/api/auth/login', {
        method: 'POST', cookieJar: freshSession, deviceId: 'flow-device-2',
        body: { email, password: authSecret },
    });
    const readState = jar => request('/api/auth/kdf/profile/status', { cookieJar: jar });
    const original = await recoveryRequest();
    assert.equal(original.status, 200);
    assert.ok(crypto.timingSafeEqual(recoverFixtureRoot(original.body.kdfMaterial, recoveryKey), bootstrap.vaultKey));
    const originalBackup = { userId, recoveryKey, expectedRoot: bootstrap.vaultKey, itemId, itemFields };
    const current = loginRes.body.kdfMaterial;
    await verifyRestoredFixture({ ...originalBackup, version: current.keyVersion });
    if (postgresFixture) console.log('CHECKPOINT: pre upgrade snapshot restored.');

    const masterWrapProfile = makeFixtureWrapProfile('master', upgradeProfile);
    const { key, aad } = fixtureVersionedWrap(masterWrapProfile, masterPassword, current.rootGeneration, current.kdfSalt);
    const newMasterWrap = encryptWithKeyBytes(bootstrap.vaultKey, key, aad);
    const body = {
        currentPassword: authSecret,
        expectedKeyVersion: current.keyVersion,
        expectedRootGeneration: current.rootGeneration,
        targetArgonProfileVersion: loginRes.body.kdfUpgrade.targetArgonProfileVersion,
        newVaultKeyWrappedByMaster: newMasterWrap.ciphertext,
        newMasterWrapNonce: newMasterWrap.nonce,
        masterWrapProfile,
    };
    const apply = (jar, input = body) => request('/api/auth/kdf/profile/upgrade', {
        method: 'POST', cookieJar: jar, headers: { 'x-csrf-token': jar.zk_csrf }, body: input,
    });
    const authorize = jar => verifyRecoverySettingsStepUp(jar, authSecret, 'upgrade_kdf_profile');
    assert.equal((await apply(cookieJar)).status, 403, 'KDF migration requires an action-specific grant');

    await authorize(cookieJar);
    assert.equal((await apply(cookieJar, { ...body, masterWrapProfile: { ...masterWrapProfile, algorithm: 'scrypt' } })).status, 400);
    await authorize(cookieJar);
    assert.equal((await apply(cookieJar, {
        ...body, masterWrapProfile: { ...masterWrapProfile, memoryKib: upgradeProfile.memoryKib - 1024 },
    })).status, 400, 'the server rejects unapproved parameters rather than persisting a clamped profile');

    if (postgresFixture) {
        await prisma.$executeRaw`CREATE FUNCTION fixture_abort_profile() RETURNS trigger LANGUAGE plpgsql
            AS $$ BEGIN RAISE EXCEPTION 'fixture interrupted transaction'; END $$`;
        await prisma.$executeRaw`CREATE TRIGGER fixture_failed_upgrade BEFORE UPDATE ON "UserKeyEnvelope"
            FOR EACH ROW EXECUTE FUNCTION fixture_abort_profile()`;
    } else {
        await prisma.$executeRaw`CREATE TRIGGER fixture_failed_upgrade BEFORE UPDATE ON "UserKeyEnvelope"
            BEGIN SELECT RAISE(ABORT, 'fixture interrupted transaction'); END`;
    }
    try {
        await authorize(cookieJar);
        assert.equal((await apply(cookieJar)).status, 500, 'a failed envelope write must abort the cryptographic transaction');
        const result = await readState(cookieJar);
        assert.equal(result.status, 200);
        assert.equal(result.body.kdfMaterial.keyVersion, current.keyVersion);
        assert.equal(result.body.kdfMaterial.vaultKeyWrappedByMaster, current.vaultKeyWrappedByMaster);
        assert.equal(result.body.kdfMaterial.recoveryWrapProfile, undefined);
    } finally {
        if (postgresFixture) {
            await prisma.$executeRaw`DROP TRIGGER fixture_failed_upgrade ON "UserKeyEnvelope"`;
            await prisma.$executeRaw`DROP FUNCTION fixture_abort_profile()`;
        } else {
            await prisma.$executeRaw`DROP TRIGGER fixture_failed_upgrade`;
        }
    }

    if (postgresFixture) console.log('CHECKPOINT: injected write failure rolled back.');
    assert.equal((await loginAgain()).status, 200);
    if (postgresFixture) console.log('CHECKPOINT: second device signed in.');
    await authorize(cookieJar);
    await authorize(freshSession);
    const competing = await Promise.all([apply(cookieJar), apply(freshSession)]);
    assert.deepEqual(competing.map(result => result.status).sort(), [200, 409],
        'only one eligible writer may commit a transition from the same revision');
    if (postgresFixture) console.log('CHECKPOINT: competing upgrades completed.');

    const postUpgradeReadback = await readState(cookieJar);
    assert.equal(postUpgradeReadback.status, 200);
    assert.equal(postUpgradeReadback.body.kdfMaterial.keyVersion, current.keyVersion + 1);
    assert.equal(postUpgradeReadback.body.kdfMaterial.vaultKeyWrappedByMaster, newMasterWrap.ciphertext);
    const staleRecovery = await request('/api/auth/recovery/reset', {
        method: 'POST', body: {
            email, recoverySecret, recoveryResetChallengeId: original.body.recoveryResetChallengeId,
            expectedKeyVersion: current.keyVersion, expectedRootGeneration: current.rootGeneration,
            newPassword: authSecret, newVaultKeyWrappedByMaster: current.vaultKeyWrappedByMaster,
            newMasterWrapNonce: current.masterWrapNonce,
        },
    });
    assert.equal(staleRecovery.status, 409, 'a recovery request prepared before the profile transition must not overwrite it');
    assert.equal((await loginAgain()).status, 200);
    const updated = (await readState(freshSession)).body.kdfMaterial;
    assert.ok(crypto.timingSafeEqual(
        decryptWithKeyBytes(updated.vaultKeyWrappedByMaster, updated.masterWrapNonce, key, aad), bootstrap.vaultKey
    ));
    const recovery = await recoveryRequest();
    assert.equal(recovery.status, 200, 'the unchanged recovery authentication proof still succeeds');
    const recoveredMaterial = recovery.body.kdfMaterial;
    assert.equal(recoveredMaterial.vaultKeyWrappedByRecovery, original.body.kdfMaterial.vaultKeyWrappedByRecovery);
    assert.equal(recoveredMaterial.recoveryWrapNonce, original.body.kdfMaterial.recoveryWrapNonce);
    assert.equal(recoveredMaterial.rootGeneration, current.rootGeneration);
    const recoveredRoot = recoverFixtureRoot(recoveredMaterial, recoveryKey);
    assert.ok(crypto.timingSafeEqual(recoveredRoot, bootstrap.vaultKey));
    const items = await request('/api/vault', { cookieJar: freshSession });
    assert.equal(items.status, 200);
    const item = items.body.find(value => value.id === itemId);
    assert.ok(item);
    verifyFixtureItem(item, recoveredRoot, itemId, itemFields);
    await verifyRestoredFixture({ ...originalBackup, version: current.keyVersion + 1 });
    if (postgresFixture) console.log('CHECKPOINT: post upgrade snapshot restored.');

    const resetKey = 'Synthetic password after profile upgrade';
    const resetProof = deriveAuthSecret(resetKey, current.kdfSalt);
    const nextMaster = makeFixtureWrapProfile('master', upgradeProfile, masterWrapProfile.generation + 1);
    const nextMasterContext = fixtureVersionedWrap(nextMaster, resetKey, current.rootGeneration, current.kdfSalt);
    const nextMasterWrap = encryptWithKeyBytes(recoveredRoot, nextMasterContext.key, nextMasterContext.aad);
    const replacementRecoveryKey = toBase64(crypto.randomBytes(24));
    const replacementRecoveryProof = deriveRecoverySecret(replacementRecoveryKey, email);
    const oldRecoveryProfile = recoveredMaterial.recoveryWrapProfile;
    const nextRecoveryProfile = makeFixtureWrapProfile('recovery', oldRecoveryProfile);
    const nextRecovery = fixtureVersionedWrap(nextRecoveryProfile, replacementRecoveryKey, current.rootGeneration, current.kdfSalt);
    const nextRecoveryWrap = encryptWithKeyBytes(recoveredRoot, nextRecovery.key, nextRecovery.aad);
    const resetRequest = () => request('/api/auth/recovery/reset', {
        method: 'POST', body: {
            email, recoverySecret, recoveryResetChallengeId: recovery.body.recoveryResetChallengeId,
            expectedKeyVersion: recoveredMaterial.keyVersion, expectedRootGeneration: recoveredMaterial.rootGeneration,
            newPassword: resetProof, masterWrapProfile: nextMaster,
            newVaultKeyWrappedByMaster: nextMasterWrap.ciphertext, newMasterWrapNonce: nextMasterWrap.nonce,
            newRecoverySecret: replacementRecoveryProof, recoveryWrapProfile: nextRecoveryProfile,
            newVaultKeyWrappedByRecovery: nextRecoveryWrap.ciphertext, newRecoveryWrapNonce: nextRecoveryWrap.nonce,
        },
    });
    // Simulate a storage-side mutation after a valid recovery request. The
    // profile, credentials and one-time challenge must all roll back together.
    if (postgresFixture) {
        await prisma.$executeRaw`CREATE FUNCTION fixture_mutate_recovery() RETURNS trigger LANGUAGE plpgsql
            AS $$ BEGIN NEW."masterWrapNonce" = 'synthetic nonce mutation'; RETURN NEW; END $$`;
        await prisma.$executeRaw`CREATE TRIGGER fixture_mutate_recovery BEFORE UPDATE ON "UserKdfMaterial"
            FOR EACH ROW EXECUTE FUNCTION fixture_mutate_recovery()`;
    } else {
        await prisma.$executeRaw`CREATE TRIGGER fixture_mutate_recovery AFTER UPDATE ON "UserKdfMaterial"
            BEGIN UPDATE "UserKdfMaterial" SET "masterWrapNonce" = 'synthetic nonce mutation'
            WHERE "userId" = NEW."userId"; END`;
    }
    try {
        assert.equal((await resetRequest()).status, 500, 'mutated recovery profile must abort before commit');
    } finally {
        if (postgresFixture) {
            await prisma.$executeRaw`DROP TRIGGER fixture_mutate_recovery ON "UserKdfMaterial"`;
            await prisma.$executeRaw`DROP FUNCTION fixture_mutate_recovery()`;
        } else {
            await prisma.$executeRaw`DROP TRIGGER fixture_mutate_recovery`;
        }
    }
    const reset = await resetRequest();
    assert.equal(reset.status, 200, 'recovery reset and Recovery Key replacement must work after profile migration');
    assert.equal((await recoveryRequest()).status, 400, 'replaced recovery proof must fail');
    const replacement = await request('/api/auth/recovery/unlock', {
        method: 'POST', body: { email, recoverySecret: replacementRecoveryProof },
    });
    assert.equal(replacement.status, 200);
    assert.ok(crypto.timingSafeEqual(recoverFixtureRoot(replacement.body.kdfMaterial, replacementRecoveryKey), bootstrap.vaultKey));
    assert.ok(crypto.timingSafeEqual(decryptWithKeyBytes(
        reset.body.kdfMaterial.vaultKeyWrappedByMaster, reset.body.kdfMaterial.masterWrapNonce,
        nextMasterContext.key, nextMasterContext.aad
    ), bootstrap.vaultKey));
    const rotationSession = {};
    const loginForRotation = await request('/api/auth/login', {
        method: 'POST', cookieJar: rotationSession, deviceId: 'flow-device-3',
        body: { email, password: resetProof },
    });
    assert.equal(loginForRotation.status, 200);
    const restartFixture = await verifyRootRotationWrites({
        item, itemFields, material: loginForRotation.body.kdfMaterial, root: recoveredRoot,
        masterPassword: resetKey, authSecret: resetProof, recoveryKey: replacementRecoveryKey, cookieJar: rotationSession, userId, email,
    });
    console.log(`PASS: isolated ${postgresFixture ? 'PostgreSQL' : 'SQLite'} profile change, step-up, concurrent writes, rollback, restored snapshots, and credential/root rotations.`);
    return restartFixture;
}

async function verifyRootRotationWrites({ item, itemFields, material, root, masterPassword, authSecret, recoveryKey, cookieJar, userId, email }) {
    const rootGeneration = material.rootGeneration + 1;
    const regenerated = crypto.randomBytes(32);
    const wrapUpdates = [material.masterWrapProfile, material.recoveryWrapProfile].map(previous => {
        const profile = makeFixtureWrapProfile(previous.purpose, previous, previous.generation + 1);
        const secret = profile.purpose === 'master' ? masterPassword : recoveryKey;
        const { key, aad } = fixtureVersionedWrap(profile, secret, rootGeneration, material.kdfSalt);
        return { profile, wrap: encryptWithKeyBytes(regenerated, key, aad) };
    });
    const [master, recovery] = wrapUpdates;
    const body = {
        currentPassword: authSecret, expectedKeyVersion: material.keyVersion, expectedRootGeneration: material.rootGeneration,
        masterWrapProfile: master.profile, recoveryWrapProfile: recovery.profile,
        newVaultKeyWrappedByMaster: master.wrap.ciphertext, newMasterWrapNonce: master.wrap.nonce,
        newVaultKeyWrappedByRecovery: recovery.wrap.ciphertext, newRecoveryWrapNonce: recovery.wrap.nonce,
    };
    const wrapItem = entry => {
        const raw = decryptWithKeyBytes(entry.wrappedItemKey, entry.itemKeyWrapNonce, deriveItemWrapKey(root));
        const wrapped = encryptWithKeyBytes(raw, deriveItemWrapKey(regenerated));
        return { vaultItemId: entry.id, itemEncVersion: entry.itemEncVersion,
            expectedWrappedItemKey: entry.wrappedItemKey, expectedItemKeyWrapNonce: entry.itemKeyWrapNonce,
            wrappedItemKey: wrapped.ciphertext, itemKeyWrapNonce: wrapped.nonce };
    };
    const headers = { 'x-csrf-token': cookieJar.zk_csrf };
    const rotate = updates => request('/api/auth/vault-root-key/rotate', {
        method: 'POST', cookieJar, headers, body: { ...body, vaultItemEnvelopeUpdates: updates },
    });
    const additionalId = crypto.randomUUID();
    const additionalItemKey = crypto.randomBytes(32);
    const additionalWrap = encryptWithKeyBytes(additionalItemKey, deriveItemWrapKey(root));
    const additionalPayload = { clientItemId: additionalId, itemType: 'login', itemEncVersion: 2,
        rootGeneration: material.rootGeneration, wrappedItemKey: additionalWrap.ciphertext, itemKeyWrapNonce: additionalWrap.nonce };
    for (const [field, value] of Object.entries(itemFields)) {
        const encrypted = encryptWithKeyBytes(Buffer.from(value), additionalItemKey, vaultFieldAad(additionalId, field));
        additionalPayload[field] = encrypted.ciphertext;
        additionalPayload[field.replace('Encrypted', 'Nonce')] = encrypted.nonce;
    }
    const initialUpdate = wrapItem(item);
    await verifyRecoverySettingsStepUp(cookieJar, authSecret, 'rotate_vault_root_key');
    const additional = await request('/api/vault', { method: 'POST', cookieJar, headers, body: additionalPayload });
    assert.equal(additional.status, 200, 'an item created during rotation preparation must remain valid');
    assert.equal((await rotate([initialUpdate])).status, 409, 'rotation with stale coverage must roll back');

    await verifyRecoverySettingsStepUp(cookieJar, authSecret, 'rotate_vault_root_key');
    const completed = await rotate([initialUpdate, wrapItem(additional.body)]);
    assert.equal(completed.status, 200);
    assert.equal(completed.body.kdfMaterial.rootGeneration, rootGeneration);
    assert.ok(crypto.timingSafeEqual(recoverFixtureRoot(completed.body.kdfMaterial, recoveryKey), regenerated));
    const staleCreate = await request('/api/vault', { method: 'POST', cookieJar, headers,
        body: { ...additionalPayload, clientItemId: crypto.randomUUID() } });
    assert.equal(staleCreate.status, 409, 'an old root must not protect a new item after rotation');
    const staleEdit = await request('/api/vault/' + item.id, { method: 'PUT', cookieJar, headers,
        body: { siteEncrypted: item.siteEncrypted, siteNonce: item.siteNonce, rootGeneration: material.rootGeneration } });
    assert.equal(staleEdit.status, 409, 'an old root generation must not update encrypted fields');
    const listed = await request('/api/vault', { cookieJar });
    assert.equal(listed.status, 200);
    assert.equal(listed.body.length, 2);
    const rotated = listed.body.find(row => row.id === item.id);
    assert.equal(rotated.passwordEncrypted, item.passwordEncrypted);
    verifyFixtureItem(rotated, regenerated, item.id, itemFields);
    const rotatedAdditional = listed.body.find(row => row.id === additionalId);
    assert.equal(rotatedAdditional.passwordEncrypted, additional.body.passwordEncrypted);
    verifyFixtureItem(rotatedAdditional, regenerated, additionalId, itemFields);
    const changed = await verifyMasterCredentialChange({
        userId, email, material: completed.body.kdfMaterial, root: regenerated,
        authSecret, recoveryKey, cookieJar, deviceId: 'flow-device-3',
    });
    return { email, authSecret: changed.authSecret, recoveryKey, recoverySecret: deriveRecoverySecret(recoveryKey, email),
        rootDigest: crypto.createHash('sha256').update(regenerated).digest('hex'), itemId: item.id, itemFields };
}

async function verifyMasterCredentialChange({ userId, email, material, root, authSecret, recoveryKey, cookieJar, deviceId }) {
    const masterPassword = 'Synthetic changed passphrase ' + crypto.randomUUID();
    const nextProof = deriveAuthSecret(masterPassword, material.kdfSalt);
    const previous = material.masterWrapProfile;
    const next = previous ? makeFixtureWrapProfile('master', previous, previous.generation + 1) : undefined;
    const context = next ? fixtureVersionedWrap(next, masterPassword, material.rootGeneration, material.kdfSalt)
        : { key: deriveArgon2Bytes(masterPassword, fromBase64(material.kdfSalt), WRAP_PROFILE_DEFAULT, 32) };
    const wrap = encryptWithKeyBytes(root, context.key, context.aad);
    const headers = { 'x-csrf-token': cookieJar.zk_csrf };
    await verifyRecoverySettingsStepUp(cookieJar, authSecret, 'rotate_master_key');
    const { encryptTwoFactorSecret, generateBase32Secret, generateTotpCode } = require('../lib/twoFactor');
    const seed = generateBase32Secret();
    await prisma.userTwoFactor.create({ data: { userId, isEnabled: true, secretEncrypted: encryptTwoFactorSecret(seed) } });
    const pending = await request('/api/auth/login', { method: 'POST', deviceId, body: { email, password: authSecret } });
    assert.equal(pending.status, 200);
    assert.ok(pending.body.challengeId, 'the legitimate old passphrase issued a pending MFA challenge');
    const changed = await request('/api/auth/master-key/rotate', {
        method: 'POST', cookieJar, headers, body: {
            currentPassword: authSecret, newPassword: nextProof,
            expectedKeyVersion: material.keyVersion, expectedRootGeneration: material.rootGeneration,
            newVaultKeyWrappedByMaster: wrap.ciphertext, newMasterWrapNonce: wrap.nonce,
            ...(next && { masterWrapProfile: next }),
        },
    });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.kdfMaterial.keyVersion, material.keyVersion + 1);
    assert.equal(changed.body.kdfMaterial.rootGeneration, material.rootGeneration);
    assert.ok(crypto.timingSafeEqual(recoverFixtureRoot(changed.body.kdfMaterial, recoveryKey), root));
    const otp = generateTotpCode(seed, Date.now());
    const stale = await request('/api/auth/login/2fa-verify', { method: 'POST', deviceId, body: { challengeId: pending.body.challengeId, code: otp } });
    assert.equal(stale.status, 400);
    assert.equal(await prisma.loginTwoFactorChallenge.count({ where: { id: pending.body.challengeId } }), 0);
    assert.equal((await request('/api/auth/login', { method: 'POST', deviceId, body: { email, password: authSecret } })).status, 400);
    const challenge = await request('/api/auth/login', { method: 'POST', deviceId, body: { email, password: nextProof } });
    assert.ok(challenge.body.challengeId);
    const login = await request('/api/auth/login/2fa-verify', {
        method: 'POST', cookieJar, deviceId, body: { challengeId: challenge.body.challengeId, code: generateTotpCode(seed, Date.now()) },
    });
    assert.equal(login.status, 200);
    assert.ok(crypto.timingSafeEqual(decryptWithKeyBytes(login.body.kdfMaterial.vaultKeyWrappedByMaster,
        login.body.kdfMaterial.masterWrapNonce, context.key, context.aad), root));
    await prisma.userTwoFactor.delete({ where: { userId } });
    return { masterPassword, authSecret: nextProof, loginRes: login };
}

async function verifyIndependentRegistration() {
    const email = 'profile-' + crypto.randomUUID() + '@example.test';
    const masterPassword = 'Independent synthetic registration passphrase';
    const accountKey = 'AK' + crypto.randomBytes(15).toString('hex').toUpperCase();
    const recoveryKey = toBase64(crypto.randomBytes(24));
    const authSalt = toBase64(crypto.randomBytes(16));
    const authSecret = deriveAuthSecret(masterPassword + '\u241f' + accountKey, authSalt);
    const recoverySecret = deriveRecoverySecret(recoveryKey, email);
    const root = crypto.randomBytes(32);
    const profile = { memoryKib: 32768, iterations: 2, parallelism: 1 };
    const masterWrapProfile = makeFixtureWrapProfile('master', profile);
    const recoveryWrapProfile = makeFixtureWrapProfile('recovery', profile);
    const master = fixtureVersionedWrap(masterWrapProfile, masterPassword, 1, authSalt, accountKey);
    const recovery = fixtureVersionedWrap(recoveryWrapProfile, recoveryKey, 1, authSalt);
    const wrappedMaster = encryptWithKeyBytes(root, master.key, master.aad);
    const wrappedRecovery = encryptWithKeyBytes(root, recovery.key, recovery.aad);
    const material = {
        kdfAlgorithm: 'argon2id+account-key', kdfSalt: authSalt, rootGeneration: 1, keyVersion: 1,
        argon2MemoryKib: profile.memoryKib, argon2Iterations: profile.iterations, argon2Parallelism: profile.parallelism,
        vaultKeyWrappedByMaster: wrappedMaster.ciphertext, masterWrapNonce: wrappedMaster.nonce, masterWrapProfile,
        vaultKeyWrappedByRecovery: wrappedRecovery.ciphertext, recoveryWrapNonce: wrappedRecovery.nonce, recoveryWrapProfile,
    };
    const register = kdfMaterial => request('/api/auth/register', {
        method: 'POST', deviceId: 'independent-profile-signup',
        body: { email, authSalt, password: authSecret, recoverySecret, kdfMaterial },
    });
    assert.equal((await register({ ...material, recoveryWrapProfile: undefined })).status, 400);
    const countState = () => Promise.all([prisma.user.count(), prisma.userKdfMaterial.count(), prisma.userKeyEnvelope.count()]);
    const beforeRegister = await countState();
    if (postgresFixture) {
        await prisma.$executeRaw`CREATE FUNCTION fixture_change_new_profile() RETURNS trigger AS $$
            BEGIN NEW."recoveryWrapNonce" = NEW."masterWrapNonce"; RETURN NEW; END; $$ LANGUAGE plpgsql`;
        await prisma.$executeRaw`CREATE TRIGGER fixture_change_new_profile BEFORE INSERT ON "UserKdfMaterial"
            FOR EACH ROW EXECUTE FUNCTION fixture_change_new_profile()`;
    } else {
        await prisma.$executeRaw`CREATE TRIGGER fixture_change_new_profile AFTER INSERT ON "UserKdfMaterial"
            BEGIN UPDATE "UserKdfMaterial" SET "recoveryWrapNonce"=NEW."masterWrapNonce" WHERE "userId"=NEW."userId"; END`;
    }
    try {
        assert.equal((await register(material)).status, 500);
        assert.deepEqual(await countState(), beforeRegister);
    } finally {
        if (postgresFixture) {
            await prisma.$executeRaw`DROP TRIGGER fixture_change_new_profile ON "UserKdfMaterial"`;
            await prisma.$executeRaw`DROP FUNCTION fixture_change_new_profile()`;
        } else {
            await prisma.$executeRaw`DROP TRIGGER fixture_change_new_profile`;
        }
    }
    console.log('PASS: inconsistent registration readback rolled back user and both envelope rows.');
    const committed = await register(material);
    assert.equal(committed.status, 201);
    assert.deepEqual(Object.keys(committed.body).sort(), ['kdfMaterial', 'message', 'userId']);
    for (const field of Object.keys(material)) {
        assert.deepEqual(committed.body.kdfMaterial[field], material[field]);
    }
    const duplicate = await register(material);
    assert.equal(duplicate.status, 400);
    assert.equal(duplicate.body.kdfMaterial, undefined);
    assert.equal(await prisma.userKdfMaterial.count({ where: { userId: committed.body.userId } }), 1);
    assert.equal(await prisma.userKeyEnvelope.count({ where: { userId: committed.body.userId } }), 1);
    const prelogin = await request('/api/auth/prelogin', { method: 'POST', body: { email } });
    assert.equal(prelogin.body.accountKeyRequired, true);
    assert.equal(prelogin.body.authSalt, authSalt);
    const cookieJar = {};
    const login = await request('/api/auth/login', {
        method: 'POST', cookieJar, deviceId: 'independent-profile-signup', body: { email, password: authSecret },
    });
    assert.equal(login.status, 200);
    const saved = login.body.kdfMaterial;
    assert.equal(saved.kdfVersion, 3);
    assert.ok(crypto.timingSafeEqual(decryptWithKeyBytes(saved.vaultKeyWrappedByMaster, saved.masterWrapNonce, master.key, master.aad), root));
    const itemFields = { siteEncrypted: 'Independent fixture', usernameEncrypted: 'synthetic account',
        passwordEncrypted: crypto.randomBytes(16).toString('hex') };
    const itemId = await createFixtureItem(cookieJar, root, itemFields);
    const unlocked = await request('/api/auth/recovery/unlock', { method: 'POST', body: { email, recoverySecret } });
    assert.equal(unlocked.status, 200);
    assert.ok(crypto.timingSafeEqual(recoverFixtureRoot(unlocked.body.kdfMaterial, recoveryKey), root));
    const otherDevice = {};
    assert.equal((await request('/api/auth/login', { method: 'POST', cookieJar: otherDevice,
        deviceId: 'independent-profile-other', body: { email, password: authSecret } })).status, 200);
    const hint = login.body.kdfUpgrade;
    assert.ok(hint?.required);
    const changedPassphrase = 'Synthetic concurrent credential change';
    const changedProof = deriveAuthSecret(changedPassphrase + '\u241f' + accountKey, authSalt);
    const candidates = [
        { profile: makeFixtureWrapProfile('master', hint.targetWrapProfile, 2), passphrase: masterPassword },
        { profile: makeFixtureWrapProfile('master', profile, 2), passphrase: changedPassphrase },
        { profile: makeFixtureWrapProfile('master', profile, 2), passphrase: changedPassphrase },
    ].map(({ profile: next, passphrase }) => {
        const context = fixtureVersionedWrap(next, passphrase, 1, authSalt, accountKey);
        const wrap = encryptWithKeyBytes(root, context.key, context.aad);
        return { context, body: {
            masterWrapProfile: next, expectedKeyVersion: saved.keyVersion, expectedRootGeneration: saved.rootGeneration,
            newVaultKeyWrappedByMaster: wrap.ciphertext, newMasterWrapNonce: wrap.nonce,
        } };
    });
    await verifyRecoverySettingsStepUp(cookieJar, authSecret, 'upgrade_kdf_profile');
    await verifyRecoverySettingsStepUp(otherDevice, authSecret, 'rotate_master_key');
    const outcomes = await Promise.all([
        request('/api/auth/kdf/profile/upgrade', { method: 'POST', cookieJar, headers: { 'x-csrf-token': cookieJar.zk_csrf },
            body: { ...candidates[0].body, currentPassword: authSecret, targetArgonProfileVersion: hint.targetArgonProfileVersion } }),
        request('/api/auth/master-key/rotate', { method: 'POST', cookieJar: otherDevice, headers: { 'x-csrf-token': otherDevice.zk_csrf },
            body: { ...candidates[1].body, currentPassword: authSecret, newPassword: changedProof } }),
        request('/api/auth/recovery/reset', { method: 'POST',
            body: { ...candidates[2].body, email, recoverySecret, newPassword: changedProof,
                recoveryResetChallengeId: unlocked.body.recoveryResetChallengeId, nextKdfAlgorithm: saved.kdfAlgorithm } }),
    ]);
    const winner = outcomes.findIndex(result => result.status === 200);
    assert.ok(winner >= 0 && outcomes.filter(result => result.status === 200).length === 1,
        'exactly one prepared credential or profile update may commit');
    assert.ok(outcomes.every((result, i) => i === winner || result.status === 409 || result.status === 401),
        'competing credential writes must return stale-state or revoked-session responses');
    const current = await request('/api/auth/login', { method: 'POST', cookieJar: {}, deviceId: 'independent-profile-readback',
        body: { email, password: winner === 0 ? authSecret : changedProof } });
    assert.equal(current.status, 200);
    const changed = current.body.kdfMaterial;
    assert.equal(changed.keyVersion, saved.keyVersion + 1);
    assert.equal(changed.rootGeneration, saved.rootGeneration);
    assert.equal(changed.vaultKeyWrappedByRecovery, saved.vaultKeyWrappedByRecovery);
    const { context } = candidates[winner];
    assert.ok(crypto.timingSafeEqual(decryptWithKeyBytes(changed.vaultKeyWrappedByMaster, changed.masterWrapNonce, context.key, context.aad), root));
    assert.ok(crypto.timingSafeEqual(recoverFixtureRoot(changed, recoveryKey), root));
    console.log('PASS: concurrent profile upgrade, passphrase change, and recovery reset committed one recoverable revision.');
    return { email, authSecret: winner === 0 ? authSecret : changedProof, recoveryKey, recoverySecret, itemId, itemFields,
        rootDigest: crypto.createHash('sha256').update(root).digest('hex') };
}

async function forkProfileFlow(fixture, mode, forwardEvidence = false) {
    const { fork } = require('node:child_process');
    const child = fork(__filename, [...process.argv.slice(2), mode], {
        stdio: ['ignore', forwardEvidence ? 'pipe' : 'ignore', 'ignore', 'ipc'], timeout: 120_000, windowsHide: true,
    });
    let evidence = '';
    child.stdout?.on('data', chunk => { evidence += chunk.toString(); });
    await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', code => {
            for (const line of evidence.split(/\r?\n/).filter(value => /^(PASS:|CHECKPOINT:) [a-z0-9 .-]+$/i.test(value))) {
                console.log(line);
            }
            if (code === 0) resolve();
            else reject(new Error('The fresh backend could not verify the persisted recovery profile.'));
        });
        child.send(fixture);
    });
}

async function verifyProfileInNewBackend(fixture) {
    const { execFileSync } = require('node:child_process');
    app = null;
    await prisma.$disconnect();
    if (postgresFixture) {
        const path = require('node:path');
        const binary = path.join(process.env.ZEROKEY_PROFILE_PG_BIN, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
        execFileSync(binary, ['-D', process.env.ZEROKEY_PROFILE_PG_DATA, '-l', path.join(process.cwd(), 'postgres.log'),
            '-m', 'fast', '-w', 'restart'], { stdio: 'ignore', windowsHide: true, timeout: 75_000 });
    }
    await forkProfileFlow(fixture, '--read-persisted-profile');
    console.log('PASS: a fresh backend process recovered the committed root and decrypted the same item'
        + (postgresFixture ? ' after restarting PostgreSQL.' : '.'));
}

async function readProfileAfterBackendRestart(fixture) {
    if (postgresFixture) await assertProfilePostgresFixture();
    app = createApp();
    try {
        if (repeatedProfiles) {
            await authenticateRepeatedProfile(fixture, fixture.expectedGeneration);
            return;
        }
        const { email, authSecret, recoverySecret, recoveryKey, rootDigest, itemId, itemFields } = fixture;
        const cookieJar = {};
        const login = await request('/api/auth/login', {
            method: 'POST', cookieJar, deviceId: 'profile-restart-device', body: { email, password: authSecret },
        });
        assert.equal(login.status, 200);
        const recovery = await request('/api/auth/recovery/unlock', { method: 'POST', body: { email, recoverySecret } });
        assert.equal(recovery.status, 200);
        assert.equal(recovery.body.kdfMaterial.keyVersion, login.body.kdfMaterial.keyVersion);
        const recovered = recoverFixtureRoot(recovery.body.kdfMaterial, recoveryKey);
        assert.equal(crypto.createHash('sha256').update(recovered).digest('hex'), rootDigest);
        const response = await request('/api/vault', { cookieJar });
        assert.equal(response.status, 200);
        verifyFixtureItem(response.body.find(item => item.id === itemId), recovered, itemId, itemFields);
    } finally {
        alertTransport.mock.restore();
        await prisma.$disconnect();
    }
}

async function authenticateRepeatedProfile(fixture, generation) {
    const { email, masterPassword, accountKey, recoveryKey, recoverySecret, material, rootDigest, itemId, itemFields, itemEnvelope } = fixture;
    const prelogin = await request('/api/auth/prelogin', { method: 'POST', body: { email } });
    assert.equal(prelogin.status, 200);
    assert.equal(prelogin.body.accountKeyRequired, true);
    assert.equal(prelogin.body.authSalt, material.kdfSalt);
    const combined = masterPassword + '\u241f' + accountKey;
    const authSecret = deriveAuthSecret(combined, prelogin.body.authSalt, {
        memoryKib: prelogin.body.argon2MemoryKib, iterations: prelogin.body.argon2Iterations,
        parallelism: prelogin.body.argon2Parallelism,
    });
    const cookieJar = {};
    const login = await request('/api/auth/login', { method: 'POST', cookieJar, deviceId: 'repeat-profile-device',
        body: { email, password: authSecret } });
    assert.equal(login.status, 200);
    const stored = login.body.kdfMaterial;
    assert.equal(stored.keyVersion, generation + 1);
    assert.equal(stored.wrapVersion, generation + 1);
    assert.equal(stored.rootGeneration, 1);
    assert.equal(stored.masterWrapProfile?.generation ?? 0, generation);
    assert.equal(stored.recoveryWrapProfile?.generation ?? 0, 0);
    assert.equal(stored.vaultKeyWrappedByRecovery, material.vaultKeyWrappedByRecovery);
    assert.equal(stored.recoveryWrapNonce, material.recoveryWrapNonce);
    const master = stored.masterWrapProfile
        ? fixtureVersionedWrap(stored.masterWrapProfile, masterPassword, 1, material.kdfSalt, accountKey)
        : { key: deriveArgon2Bytes(combined, fromBase64(material.kdfSalt), AUTH_PROFILE_DEFAULT, 32) };
    const root = decryptWithKeyBytes(stored.vaultKeyWrappedByMaster, stored.masterWrapNonce, master.key, master.aad);
    assert.equal(crypto.createHash('sha256').update(root).digest('hex'), rootDigest);
    const recovery = await request('/api/auth/recovery/unlock', { method: 'POST', body: { email, recoverySecret } });
    assert.equal(recovery.status, 200);
    const recovered = recoverFixtureRoot(recovery.body.kdfMaterial, recoveryKey);
    assert.ok(crypto.timingSafeEqual(root, recovered));
    if (itemId) {
        const response = await request('/api/vault', { cookieJar });
        assert.equal(response.status, 200);
        const item = response.body.find(value => value.id === itemId);
        verifyFixtureItem(item, recovered, itemId, itemFields);
        const persistedEnvelope = await prisma.vaultItemKeyEnvelope.findUnique({ where: { vaultItemId: itemId } });
        assert.deepEqual(JSON.parse(JSON.stringify(persistedEnvelope)), itemEnvelope);
    }
    return { cookieJar, authSecret, root, stored, hint: login.body.kdfUpgrade };
}

async function applyRepeatedProfile(fixture, from, target) {
    const { cookieJar, authSecret, root, stored, hint } = await authenticateRepeatedProfile(fixture, from);
    assert.equal(hint.targetArgonProfileVersion, target);
    const masterWrapProfile = makeFixtureWrapProfile('master', hint.targetWrapProfile, from + 1);
    const context = fixtureVersionedWrap(masterWrapProfile, fixture.masterPassword, 1, stored.kdfSalt, fixture.accountKey);
    const wrap = encryptWithKeyBytes(root, context.key, context.aad);
    const body = { currentPassword: authSecret, expectedKeyVersion: stored.keyVersion, expectedRootGeneration: stored.rootGeneration,
        targetArgonProfileVersion: target, masterWrapProfile, newVaultKeyWrappedByMaster: wrap.ciphertext, newMasterWrapNonce: wrap.nonce };
    const apply = () => request('/api/auth/kdf/profile/upgrade', {
        method: 'POST', cookieJar, headers: { 'x-csrf-token': cookieJar.zk_csrf }, body,
    });
    if (postgresFixture && from === 0) {
        await prisma.$executeRaw`CREATE FUNCTION fixture_change_upgrade_wrap() RETURNS trigger AS $$
            BEGIN
                UPDATE "UserKdfMaterial" SET "masterWrapNonce" = OLD."masterWrapNonce" WHERE "userId" = NEW."userId";
                RETURN NULL;
            END; $$ LANGUAGE plpgsql`;
        await prisma.$executeRaw`CREATE TRIGGER fixture_change_upgrade_wrap AFTER UPDATE OF "masterWrapProfile" ON "UserKdfMaterial"
            FOR EACH ROW EXECUTE FUNCTION fixture_change_upgrade_wrap()`;
        try {
            await verifyRecoverySettingsStepUp(cookieJar, authSecret, 'upgrade_kdf_profile');
            assert.equal((await apply()).status, 409, 'Post-write envelope divergence must roll back the upgrade');
        } finally {
            await prisma.$executeRaw`DROP TRIGGER fixture_change_upgrade_wrap ON "UserKdfMaterial"`;
            await prisma.$executeRaw`DROP FUNCTION fixture_change_upgrade_wrap()`;
        }
        await authenticateRepeatedProfile(fixture, from);
        console.log('PASS: post-write master wrap mutation rolled back before commitment and the original item remained decryptable.');
    }
    await verifyRecoverySettingsStepUp(cookieJar, authSecret, 'upgrade_kdf_profile');
    const response = await apply();
    assert.equal(response.status, 200);
    assert.equal(response.body.kdfMaterial.argonProfileVersion, target);
    await verifyRecoverySettingsStepUp(cookieJar, authSecret, 'upgrade_kdf_profile');
    assert.equal((await apply()).status, 409);
    const next = await authenticateRepeatedProfile(fixture, from + 1);
    assert.equal(next.stored.argonProfileVersion, target);
    assert.deepEqual(next.stored.masterWrapProfile, masterWrapProfile);
    assert.equal(next.stored.recoveryWrapProfile.memoryKib, fixture.material.argon2MemoryKib);
    assert.equal(next.stored.recoveryWrapProfile.iterations, fixture.material.argon2Iterations);
    assert.equal(next.stored.recoveryWrapProfile.parallelism, fixture.material.argon2Parallelism);
    if (from === 1) {
        for (const wrong of ['wrong-master\u241f' + fixture.accountKey, fixture.masterPassword + '\u241fwrong-key']) {
            const rejected = await request('/api/auth/login', { method: 'POST', body: {
                email: fixture.email, password: deriveAuthSecret(wrong, fixture.material.kdfSalt),
            } });
            assert.equal(rejected.status, 400);
        }
    }
    console.log(`PASS: API policy ${target} preserved original dual-secret authentication and item recovery.`);
}

async function seedAndMigrateLegacyProfile(fixture, root, authSecret) {
    const { execFileSync } = require('node:child_process');
    const path = require('node:path');
    const { once } = require('node:events');
    const { startServer } = require('../server');
    const { buildEmailIdentity } = require('../lib/security');
    const { hashAuthVerifier, hashRecoveryVerifier } = require('../lib/secretHash');
    await assert.rejects(startServer(0, '127.0.0.1'), error => error?.code === 'P2010' &&
        /rootGeneration|42703/.test(JSON.stringify(error.meta)));
    const identity = buildEmailIdentity(fixture.email);
    const id = crypto.randomUUID();
    const material = fixture.material;
    const item = sealFixtureItem(root, fixture.itemFields);
    await prisma.$transaction(async tx => {
        await tx.$executeRaw`INSERT INTO "User" (id,"emailLookupHash","emailEncrypted","passwordHash","recoveryHash","updatedAt")
            VALUES (${id},${identity.emailLookupHash},${identity.emailEncrypted},${await hashAuthVerifier(authSecret)},
                ${await hashRecoveryVerifier(fixture.recoverySecret)}, CURRENT_TIMESTAMP)`;
        await tx.$executeRaw`INSERT INTO "UserKdfMaterial" ("userId","kdfAlgorithm","kdfSalt","argon2MemoryKib","argon2Iterations",
            "argon2Parallelism","vaultKeyWrappedByMaster","masterWrapNonce","vaultKeyWrappedByRecovery","recoveryWrapNonce","updatedAt")
            VALUES (${id},${material.kdfAlgorithm},${material.kdfSalt},${material.argon2MemoryKib},${material.argon2Iterations},
                ${material.argon2Parallelism},${material.vaultKeyWrappedByMaster},${material.masterWrapNonce},
                ${material.vaultKeyWrappedByRecovery},${material.recoveryWrapNonce},CURRENT_TIMESTAMP)`;
        await tx.$executeRaw`INSERT INTO "UserKeyEnvelope" ("userId","wrappedRootKeyByUnlock","unlockWrapNonce","wrappedRootKeyByRecovery",
            "recoveryWrapNonce","updatedAt","migrationState","argonProfileVersion")
            VALUES (${id},${material.vaultKeyWrappedByMaster},${material.masterWrapNonce},
                ${material.vaultKeyWrappedByRecovery},${material.recoveryWrapNonce},CURRENT_TIMESTAMP,'root_key_active',2)`;
        await tx.$executeRaw`INSERT INTO "VaultPassword" (id,"userId","siteEncrypted","siteNonce","usernameEncrypted","usernameNonce",
            "passwordEncrypted","passwordNonce","updatedAt") VALUES (${item.clientItemId},${id},${item.siteEncrypted},${item.siteNonce},
                ${item.usernameEncrypted},${item.usernameNonce},${item.passwordEncrypted},${item.passwordNonce},CURRENT_TIMESTAMP)`;
        await tx.$executeRaw`INSERT INTO "VaultItemKeyEnvelope" ("vaultItemId","itemEncVersion","wrappedItemKey","itemKeyWrapNonce","updatedAt")
            VALUES (${item.clientItemId},${item.itemEncVersion},${item.wrappedItemKey},${item.itemKeyWrapNonce},CURRENT_TIMESTAMP)`;
    });
    const read = () => prisma.$queryRaw`SELECT to_jsonb(m) - 'rootGeneration' - 'masterWrapProfile' - 'recoveryWrapProfile' AS material,
        to_jsonb(k) AS root, to_jsonb(v) AS item, to_jsonb(e) AS envelope FROM "UserKdfMaterial" m
        JOIN "UserKeyEnvelope" k USING ("userId") JOIN "VaultPassword" v ON v."userId"=m."userId"
        JOIN "VaultItemKeyEnvelope" e ON e."vaultItemId"=v.id WHERE m."userId"=${id}`;
    const before = await read();
    assert.equal(before.length, 1);
    const psql = path.join(process.env.ZEROKEY_PROFILE_PG_BIN, process.platform === 'win32' ? 'psql.exe' : 'psql');
    execFileSync(psql, ['-X', '-v', 'ON_ERROR_STOP=1', '-f',
        path.resolve(__dirname, '../../database/postgresql/007_vault_root_profiles.sql')],
    { stdio: 'ignore', windowsHide: true, timeout: 60_000 });
    assert.deepEqual(await read(), before);
    const server = await startServer(0, '127.0.0.1');
    if (!server.listening) await once(server, 'listening');
    assert.ok(server.address().port > 0);
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    console.log('PASS: readiness blocked the old schema and the additive migration preserved the legacy vault records.');
    return item.clientItemId;
}

async function verifyRepeatedProfiles() {
    const email = 'repeat-' + crypto.randomUUID() + '@example.test';
    const masterPassword = 'Disposable repeated profile passphrase';
    const accountKey = 'AK' + crypto.randomBytes(15).toString('hex').toUpperCase();
    const recoveryKey = toBase64(crypto.randomBytes(24));
    const combined = masterPassword + '\u241f' + accountKey;
    const { vaultKey, material } = createVaultBootstrap(combined, recoveryKey, AUTH_PROFILE_DEFAULT);
    material.kdfAlgorithm = 'argon2id+account-key';
    const recoverySecret = deriveRecoverySecret(recoveryKey, email);
    const authSecret = deriveAuthSecret(combined, material.kdfSalt);
    const fixture = { email, masterPassword, accountKey, recoveryKey, recoverySecret, material,
        rootDigest: crypto.createHash('sha256').update(vaultKey).digest('hex') };
    fixture.itemFields = { siteEncrypted: 'Repeated profile fixture', usernameEncrypted: 'synthetic account',
        passwordEncrypted: toBase64(crypto.randomBytes(18)) };
    if (postgresFixture) {
        fixture.itemId = await seedAndMigrateLegacyProfile(fixture, vaultKey, authSecret);
    } else {
        const register = await request('/api/auth/register', { method: 'POST', body: {
            email, authSalt: material.kdfSalt, password: authSecret, recoverySecret, kdfMaterial: material,
        } });
        assert.equal(register.status, 201);
        const { cookieJar } = await authenticateRepeatedProfile(fixture, 0);
        fixture.itemId = await createFixtureItem(cookieJar, vaultKey, fixture.itemFields);
    }
    fixture.itemEnvelope = JSON.parse(JSON.stringify(await prisma.vaultItemKeyEnvelope.findUnique({ where: { vaultItemId: fixture.itemId } })));
    await applyRepeatedProfile(fixture, 0, 2);
    app = null;
    await prisma.$disconnect();
    await forkProfileFlow(fixture, '--second-profile-upgrade', true);
}

async function run() {
    if (postgresFixture) await assertProfilePostgresFixture();
    capturedRecoveryAlerts.length = 0;
    app = createApp();

    try {
        if (repeatedProfiles) {
            await verifyRepeatedProfiles();
            return;
        }
        if (credentialRaceOnly) {
            await verifyProfileInNewBackend(await verifyIndependentRegistration());
            return;
        }
        const email = `recovery-flow-${Date.now()}@example.com`;
        const masterPassword = 'MasterPass!456';
        const newMasterPassword = 'MasterPass!789';
        const recoveryKey = 'RK-TEST-KEY1-KEY2';
        const cookieJar = {};
        const bootstrap = createVaultBootstrap(masterPassword, recoveryKey);
        if (profileUpgradeOnly) bootstrap.material.kdfSalt = bootstrap.material.kdfSalt.replace(/=+$/, '');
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

        const itemFields = {
            siteEncrypted: 'Recovery regression item',
            usernameEncrypted: 'test account',
            passwordEncrypted: crypto.randomBytes(16).toString('hex'),
        };
        const itemId = await createFixtureItem(cookieJar, bootstrap.vaultKey, itemFields);

        if (profileUpgradeOnly) {
            if (postgresFixture) console.log('CHECKPOINT: historical registration and item creation completed.');
            const changed = await verifyMasterCredentialChange({
                userId, email, material: loginRes.body.kdfMaterial, root: bootstrap.vaultKey,
                authSecret, recoveryKey, cookieJar, deviceId: 'flow-device-1',
            });
            if (postgresFixture) console.log('CHECKPOINT: historical master credential changed.');
            const restartFixture = await verifyOriginalRecoveryAfterUpgrade({ userId, email, recoverySecret, recoveryKey,
                cookieJar, bootstrap, itemId, itemFields, ...changed });
            await verifyIndependentRegistration();
            console.log('PASS: independently versioned registration, dual-secret sign-in, and recovery.');
            await verifyProfileInNewBackend(restartFixture);
            return;
        }

        const deletionStatus = () => request('/api/preferences/account-deletion/status', { cookieJar });
        const initialDeletion = await deletionStatus();
        assert.equal(initialDeletion.status, 200);
        assert.equal(initialDeletion.body.status.pending, false);
        const invalidSchedule = await request('/api/preferences/account-deletion/request', {
            method: 'POST', cookieJar, headers: { 'x-csrf-token': cookieJar.zk_csrf },
            body: { confirmText: '' },
        });
        assert.equal(invalidSchedule.status, 400);
        assert.deepEqual((await deletionStatus()).body.status, initialDeletion.body.status);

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
        assert.equal(scheduleRes.body.status.pending, true);
        assert.ok(Date.parse(scheduleRes.body.status.scheduledFor) > Date.parse(scheduleRes.body.status.requestedAt));
        assert.equal((await deletionStatus()).status, 401, 'Pre-schedule device session must be retired.');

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
        const cancelledDeletion = await deletionStatus();
        assert.equal(cancelledDeletion.status, 200);
        assert.equal(cancelledDeletion.body.status.pending, false);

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

        await verifyRecoverySettingsStepUp(cookieJar, authSecret);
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
                newVaultKeyWrappedByMaster: bootstrap.material.vaultKeyWrappedByMaster,
                newMasterWrapNonce: bootstrap.material.masterWrapNonce,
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
                expectedKeyVersion: kdfMaterial.keyVersion,
                expectedRootGeneration: kdfMaterial.rootGeneration,
            },
        });
        assert.equal(recoveryResetRes.status, 200, 'recovery reset failed');
        assert.equal(recoveryResetRes.body.kdfMaterial.vaultKeyWrappedByRecovery, kdfMaterial.vaultKeyWrappedByRecovery);
        assert.equal(recoveryResetRes.body.kdfMaterial.recoveryWrapNonce, kdfMaterial.recoveryWrapNonce);
        const revokedSession = await request('/api/vault', { cookieJar });
        assert.equal(revokedSession.status, 401, 'password reset should revoke the previous session');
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
            cookieJar,
            headers: { 'x-device-id': 'flow-device-2' },
            body: {
                email,
                password: deriveAuthSecret(newMasterPassword, preloginNewRes.body.authSalt),
            },
        });
        assert.equal(loginNewRes.status, 200, 'new password login failed');

        let currentRecoverySecret = recoverySecret;
        let currentRecoveryWrapKey = recoveryWrapKey;
        for (let rotation = 1; rotation <= 2; rotation += 1) {
            const unlock = await request('/api/auth/recovery/unlock', {
                method: 'POST',
                body: { email, recoverySecret: currentRecoverySecret },
            });
            assert.equal(unlock.status, 200, `recovery unlock before rotation ${rotation} failed`);
            const previousMaterial = unlock.body.kdfMaterial;
            const root = decryptWithKeyBytes(
                previousMaterial.vaultKeyWrappedByRecovery,
                previousMaterial.recoveryWrapNonce,
                currentRecoveryWrapKey
            );
            assert.deepEqual(root, vaultKeyBytes, 'recovery must unwrap the original root key');

            const nextRecoveryKey = crypto.randomBytes(18).toString('base64url');
            const nextRecoverySecret = deriveRecoverySecret(nextRecoveryKey, email);
            const nextRecoveryWrapKey = deriveArgon2Bytes(nextRecoveryKey, kdfSaltBytes, wrapProfile, 32);
            const nextRecoveryWrap = encryptWithKeyBytes(root, nextRecoveryWrapKey);
            const reset = await request('/api/auth/recovery/reset', {
                method: 'POST',
                body: {
                    email,
                    recoverySecret: currentRecoverySecret,
                    recoveryResetChallengeId: unlock.body.recoveryResetChallengeId,
                    newPassword: newAuthSecret,
                    newVaultKeyWrappedByMaster: newMasterWrap.ciphertext,
                    newMasterWrapNonce: newMasterWrap.nonce,
                    newRecoverySecret: nextRecoverySecret,
                    newVaultKeyWrappedByRecovery: nextRecoveryWrap.ciphertext,
                    newRecoveryWrapNonce: nextRecoveryWrap.nonce,
                    expectedKeyVersion: previousMaterial.keyVersion,
                    expectedRootGeneration: previousMaterial.rootGeneration,
                },
            });
            assert.equal(reset.status, 200, `recovery rotation ${rotation} failed`);
            assert.equal(reset.body.kdfMaterial.keyVersion, previousMaterial.keyVersion + 1);
            assert.equal(reset.body.kdfMaterial.wrapVersion, previousMaterial.wrapVersion + 1);

            const [storedMaterial, storedEnvelope] = await Promise.all([
                prisma.userKdfMaterial.findUniqueOrThrow({ where: { userId } }),
                prisma.userKeyEnvelope.findUniqueOrThrow({ where: { userId } }),
            ]);
            assert.equal(storedMaterial.vaultKeyWrappedByRecovery, nextRecoveryWrap.ciphertext);
            assert.equal(storedEnvelope.wrappedRootKeyByRecovery, nextRecoveryWrap.ciphertext);
            assert.equal(storedMaterial.recoveryWrapNonce, nextRecoveryWrap.nonce);
            assert.equal(storedEnvelope.recoveryWrapNonce, nextRecoveryWrap.nonce);

            const previousKeyUnlock = await request('/api/auth/recovery/unlock', {
                method: 'POST',
                body: { email, recoverySecret: currentRecoverySecret },
            });
            assert.equal(previousKeyUnlock.status, 400, 'the retired recovery key must stop authenticating');
            currentRecoverySecret = nextRecoverySecret;
            currentRecoveryWrapKey = nextRecoveryWrapKey;
        }

        const finalUnlock = await request('/api/auth/recovery/unlock', {
            method: 'POST',
            body: { email, recoverySecret: currentRecoverySecret },
        });
        assert.equal(finalUnlock.status, 200, 'recovery after two rotations failed');
        const finalMaterial = finalUnlock.body.kdfMaterial;
        const recoveredRoot = decryptWithKeyBytes(
            finalMaterial.vaultKeyWrappedByRecovery,
            finalMaterial.recoveryWrapNonce,
            currentRecoveryWrapKey
        );
        assert.deepEqual(recoveredRoot, vaultKeyBytes, 'both rotations must preserve the original root key');

        const finalLogin = await request('/api/auth/login', {
            method: 'POST',
            cookieJar,
            body: { email, password: newAuthSecret },
        });
        assert.equal(finalLogin.status, 200, 'password login after two rotations failed');
        const finalVault = await request('/api/vault', { cookieJar });
        assert.equal(finalVault.status, 200, 'vault fetch after two rotations failed');
        const recoveredItem = finalVault.body.find((item) => item.id === itemId);
        assert.ok(recoveredItem, 'existing encrypted item should remain available');
        const recoveredItemKey = decryptWithKeyBytes(
            recoveredItem.wrappedItemKey,
            recoveredItem.itemKeyWrapNonce,
            deriveItemWrapKey(recoveredRoot)
        );
        for (const [field, value] of Object.entries(itemFields)) {
            const plaintext = decryptWithKeyBytes(
                recoveredItem[field],
                recoveredItem[field.replace('Encrypted', 'Nonce')],
                recoveredItemKey,
                vaultFieldAad(itemId, field)
            );
            assert.equal(plaintext.toString('utf8'), value, 'the existing vault item should decrypt after recovery');
        }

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

        console.log('PASS: recovery cancellation, alerts, session revocation, and vault decryption after two consecutive key rotations.');
        if (!postgresFixture) {
            const evidence = {
                'POST /api/auth/register': 'Synthetic registration committed and supported authenticated login and vault item creation.',
                'GET /api/preferences/account-deletion/status': 'Available to the active account. Malformed scheduling preserved the status, scheduling retired the session, and fresh login after cancellation showed no pending request.',
                'POST /api/preferences/account-deletion/request': 'Missing confirmation was rejected. Valid scheduling returned a dated pending request and retired the fixture device session.',
                'POST /api/auth/account-deletion/cancel': 'The owner cancelled with a verified recovery credential and could sign in again.',
                'POST /api/auth/recovery/unlock': 'Blocked during pending deletion. It issued a scoped reset challenge and a notification after cancellation.',
                'POST /api/auth/recovery/cancel-active': 'Authenticated action-specific step-up cancelled a scoped reset challenge, which then failed reset validation.',
                'POST /api/auth/recovery/reset': 'Authorized resets revoked earlier sessions and preserved authenticated vault decryption through two consecutive credential rotations.',
            };
            console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence }));
        }
    } finally {
        alertTransport.mock.restore();
        await prisma.$disconnect();
    }
}

function onFixtureFailure(error) {
    if (postgresFixture) {
        const fixtureLine = /recovery-e2e-check\.js:\d+/.exec(error.stack || '')?.[0];
        console.error('FAIL: PostgreSQL recovery profile fixture' + (fixtureLine ? ' at ' + fixtureLine : '') + '.');
    } else {
        console.error('FAIL:', error);
    }
    process.exitCode = 1;
}

if (readPersistedProfile || secondProfileUpgrade) {
    process.once('message', fixture => {
        const verify = async () => {
            if (readPersistedProfile) return readProfileAfterBackendRestart(fixture);
            if (postgresFixture) await assertProfilePostgresFixture();
            app = createApp();
            try {
                await applyRepeatedProfile(fixture, 1, 3);
                await verifyProfileInNewBackend({ ...fixture, expectedGeneration: 2 });
            } finally {
                alertTransport.mock.restore();
                await prisma.$disconnect();
            }
        };
        verify().catch(onFixtureFailure).finally(() => process.disconnect());
    });
} else {
    run().catch(onFixtureFailure);
}
