const assert = require('node:assert/strict');
require('../lib/disposableTestDatabase').assertDisposableSqliteTarget();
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

const TARGET_ITEM_SCALES = [1000, 5000, 10000];
const TARGET_ACTIVITY_LOGS = 50000;
const LARGE_IMPORT_COUNT = Number(process.env.PERF_LARGE_IMPORT_COUNT || 1200);
const IMPORT_CONCURRENCY = Number(process.env.PERF_IMPORT_CONCURRENCY || 10);
const DB_BATCH_SIZE = Number(process.env.PERF_DB_BATCH_SIZE || 250);
const ACTIVITY_BATCH_SIZE = Number(process.env.PERF_ACTIVITY_BATCH_SIZE || 1000);

const PERFORMANCE_BUDGET_MS = {
    list1000: Number(process.env.PERF_BUDGET_LIST_1000_MS || 12000),
    list5000: Number(process.env.PERF_BUDGET_LIST_5000_MS || 20000),
    list10000: Number(process.env.PERF_BUDGET_LIST_10000_MS || 35000),
    activitySummary50k: Number(process.env.PERF_BUDGET_ACTIVITY_SUMMARY_50K_MS || 12000),
    activityList50k: Number(process.env.PERF_BUDGET_ACTIVITY_LIST_50K_MS || 14000),
    largeImport: Number(process.env.PERF_BUDGET_LARGE_IMPORT_MS || 240000),
    largeExport: Number(process.env.PERF_BUDGET_LARGE_EXPORT_MS || 45000),
    slowMobileCalibrate: Number(process.env.PERF_BUDGET_SLOW_MOBILE_CALIBRATE_MS || 3000),
};

const STATIC_FIELDS = {
    siteEncrypted: Buffer.from('site-value').toString('base64'),
    siteNonce: Buffer.from('site-nonce-12').toString('base64'),
    usernameEncrypted: Buffer.from('username-value').toString('base64'),
    usernameNonce: Buffer.from('username-nonce').toString('base64'),
    passwordEncrypted: Buffer.from('password-value').toString('base64'),
    passwordNonce: Buffer.from('password-nonce').toString('base64'),
    urlEncrypted: Buffer.from('https://example.com').toString('base64'),
    urlNonce: Buffer.from('url-nonce-1234').toString('base64'),
    notesEncrypted: Buffer.from('notes-value').toString('base64'),
    notesNonce: Buffer.from('notes-nonce-12').toString('base64'),
    wrappedItemKey: Buffer.alloc(48, 1).toString('base64'),
    itemKeyWrapNonce: Buffer.alloc(12, 2).toString('base64'),
};

let baseUrl = 'http://127.0.0.1:0';

function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

function toBase64(bytes) {
    return Buffer.from(bytes).toString('base64');
}

function fromBase64(value) {
    return Buffer.from(value, 'base64');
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

async function measure(label, fn) {
    const startedNs = process.hrtime.bigint();
    const result = await fn();
    const durationMs = Number((process.hrtime.bigint() - startedNs) / 1000000n);
    console.log(`[PERF] ${label}: ${durationMs}ms`);
    return { result, durationMs };
}

function assertWithinBudget(label, durationMs, budgetMs) {
    assert.ok(
        durationMs <= budgetMs,
        `${label} exceeded budget (${durationMs}ms > ${budgetMs}ms)`
    );
}

async function registerAndLogin() {
    const suffix = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const email = `vault-perf-${suffix}@example.com`;
    const masterPassword = `MasterPerf!${suffix}`;
    const recoveryKey = `RK-PERF-${suffix}-1234`;
    const deviceId = `vault-perf-device-${suffix}`;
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
    assert.equal(registerResult.status, 201, 'register should return 201');
    const userId = String(registerResult.body?.userId || '');
    assert.ok(userId.length > 0, 'registered user id missing');

    const preloginResult = await request('/api/auth/prelogin', {
        method: 'POST',
        body: { email },
    });
    assert.equal(preloginResult.status, 200, 'prelogin should return 200');

    const loginResult = await request('/api/auth/login', {
        method: 'POST',
        cookieJar,
        headers: { 'x-device-id': deviceId },
        body: {
            email,
            password: deriveAuthSecret(masterPassword, preloginResult.body.authSalt),
        },
    });
    assert.equal(loginResult.status, 200, 'login should return 200');
    assert.ok(typeof cookieJar.zk_csrf === 'string' && cookieJar.zk_csrf.length > 0, 'csrf cookie missing');

    return { userId, cookieJar };
}

function makeVaultItemRow(userId, index, id) {
    return {
        id,
        userId,
        siteEncrypted: STATIC_FIELDS.siteEncrypted,
        siteNonce: STATIC_FIELDS.siteNonce,
        usernameEncrypted: STATIC_FIELDS.usernameEncrypted,
        usernameNonce: STATIC_FIELDS.usernameNonce,
        passwordEncrypted: STATIC_FIELDS.passwordEncrypted,
        passwordNonce: STATIC_FIELDS.passwordNonce,
        totpSecretEncrypted: null,
        totpSecretNonce: null,
        urlEncrypted: STATIC_FIELDS.urlEncrypted,
        urlNonce: STATIC_FIELDS.urlNonce,
        notesEncrypted: STATIC_FIELDS.notesEncrypted,
        notesNonce: STATIC_FIELDS.notesNonce,
        itemType: 'login',
        favorite: index % 7 === 0,
        folder: null,
    };
}

function makeVaultEnvelopeRow(id) {
    return {
        vaultItemId: id,
        wrappedItemKey: STATIC_FIELDS.wrappedItemKey,
        itemKeyWrapNonce: STATIC_FIELDS.itemKeyWrapNonce,
        itemEncVersion: 2,
    };
}

async function seedVaultItems(userId, count, sequenceRef) {
    let created = 0;
    while (created < count) {
        const size = Math.min(DB_BATCH_SIZE, count - created);
        const items = [];
        const envelopes = [];
        for (let i = 0; i < size; i += 1) {
            const seq = sequenceRef.next;
            sequenceRef.next += 1;
            const id = crypto.randomUUID();
            items.push(makeVaultItemRow(userId, seq, id));
            envelopes.push(makeVaultEnvelopeRow(id));
        }
        await prisma.vaultPassword.createMany({ data: items });
        await prisma.vaultItemKeyEnvelope.createMany({ data: envelopes });
        created += size;
    }
}

async function syncVaultCount(userId) {
    const activeCount = await prisma.vaultPassword.count({
        where: {
            userId,
            deletedAt: null,
        },
    });
    await prisma.user.update({
        where: { id: userId },
        data: { vaultCount: activeCount },
    });
}

function makeActivityRow(userId, index) {
    return {
        userId,
        category: index % 3 === 0 ? 'vault' : (index % 3 === 1 ? 'auth' : 'security'),
        action: index % 2 === 0 ? 'vault_item_created' : 'vault_password_changed',
        status: index % 19 === 0 ? 'warning' : 'success',
        targetType: 'vault',
        targetId: null,
        targetLabel: `perf-item-${index}`,
        ipAddress: null,
        userAgent: `perf-agent-${index % 5}`,
        deviceId: `perf-device-${index % 3}`,
        metadataJson: JSON.stringify({
            sequence: index,
            suite: 'phase-9-31',
        }),
    };
}

async function seedActivityEvents(userId, count, startIndex = 0) {
    let created = 0;
    while (created < count) {
        const size = Math.min(ACTIVITY_BATCH_SIZE, count - created);
        const rows = [];
        for (let i = 0; i < size; i += 1) {
            rows.push(makeActivityRow(userId, startIndex + created + i));
        }
        await prisma.activityEvent.createMany({ data: rows });
        created += size;
    }
}

async function runLargeImportScenario(cookieJar, count, concurrency) {
    let nextIndex = 0;
    let completed = 0;

    const worker = async () => {
        while (true) {
            const index = nextIndex;
            nextIndex += 1;
            if (index >= count) return;

            const response = await request('/api/vault', {
                method: 'POST',
                cookieJar,
                headers: {
                    'x-csrf-token': cookieJar.zk_csrf,
                },
                body: {
                    clientItemId: crypto.randomUUID(),
                    siteEncrypted: STATIC_FIELDS.siteEncrypted,
                    siteNonce: STATIC_FIELDS.siteNonce,
                    usernameEncrypted: STATIC_FIELDS.usernameEncrypted,
                    usernameNonce: STATIC_FIELDS.usernameNonce,
                    passwordEncrypted: STATIC_FIELDS.passwordEncrypted,
                    passwordNonce: STATIC_FIELDS.passwordNonce,
                    urlEncrypted: STATIC_FIELDS.urlEncrypted,
                    urlNonce: STATIC_FIELDS.urlNonce,
                    notesEncrypted: STATIC_FIELDS.notesEncrypted,
                    notesNonce: STATIC_FIELDS.notesNonce,
                    itemType: 'login',
                    favorite: index % 11 === 0,
                    wrappedItemKey: STATIC_FIELDS.wrappedItemKey,
                    itemKeyWrapNonce: STATIC_FIELDS.itemKeyWrapNonce,
                    itemEncVersion: 2,
                },
            });
            assert.equal(response.status, 200, `large import create failed at index ${index}`);
            completed += 1;
        }
    };

    const workers = [];
    const safeConcurrency = Math.max(1, Math.min(32, concurrency));
    for (let i = 0; i < safeConcurrency; i += 1) {
        workers.push(worker());
    }
    await Promise.all(workers);
    assert.equal(completed, count, 'large import completion mismatch');
}

function asCsv(rows) {
    const header = ['id', 'itemType', 'favorite', 'createdAt', 'updatedAt'];
    const output = [header.join(',')];
    for (const row of rows) {
        const values = [
            String(row.id || ''),
            String(row.itemType || ''),
            String(Boolean(row.favorite)),
            String(row.createdAt || ''),
            String(row.updatedAt || ''),
        ];
        output.push(values.join(','));
    }
    return output.join('\n');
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
        const { userId, cookieJar } = await registerAndLogin();
        const sequenceRef = { next: 0 };

        // 1k / 5k / 10k vault item scale checks.
        for (const targetCount of TARGET_ITEM_SCALES) {
            const currentCount = await prisma.vaultPassword.count({
                where: {
                    userId,
                    deletedAt: null,
                },
            });
            if (currentCount < targetCount) {
                await seedVaultItems(userId, targetCount - currentCount, sequenceRef);
                await syncVaultCount(userId);
            }

            const { result: listResponse, durationMs } = await measure(
                `vault list @ ${targetCount} items`,
                () => request('/api/vault', { cookieJar })
            );
            assert.equal(listResponse.status, 200, `vault list status should be 200 at ${targetCount}`);
            assert.equal(Array.isArray(listResponse.body), true, 'vault list must return array');
            assert.equal(listResponse.body.length, targetCount, `vault list count mismatch at ${targetCount}`);

            if (targetCount === 1000) {
                assertWithinBudget('vault list @1000', durationMs, PERFORMANCE_BUDGET_MS.list1000);
            } else if (targetCount === 5000) {
                assertWithinBudget('vault list @5000', durationMs, PERFORMANCE_BUDGET_MS.list5000);
            } else if (targetCount === 10000) {
                assertWithinBudget('vault list @10000', durationMs, PERFORMANCE_BUDGET_MS.list10000);
            }
        }

        // 50k activity-log scale checks.
        const existingActivityCount = await prisma.activityEvent.count({ where: { userId } });
        if (existingActivityCount < TARGET_ACTIVITY_LOGS) {
            await seedActivityEvents(userId, TARGET_ACTIVITY_LOGS - existingActivityCount, existingActivityCount);
        }

        const { result: summaryResponse, durationMs: summaryDuration } = await measure(
            'activity summary @ 50k logs',
            () => request('/api/activity/summary', { cookieJar })
        );
        assert.equal(summaryResponse.status, 200, 'activity summary should return 200');
        assert.ok(
            Number(summaryResponse.body?.stats?.totalEvents || 0) >= TARGET_ACTIVITY_LOGS,
            'activity summary totalEvents should include seeded dataset'
        );
        assertWithinBudget(
            'activity summary @50k',
            summaryDuration,
            PERFORMANCE_BUDGET_MS.activitySummary50k
        );

        const { result: activityListResponse, durationMs: activityListDuration } = await measure(
            'activity list @ 50k logs',
            () => request('/api/activity?limit=500', { cookieJar })
        );
        assert.equal(activityListResponse.status, 200, 'activity list should return 200');
        assert.equal(Array.isArray(activityListResponse.body?.events), true, 'activity list payload should include events[]');
        assert.equal(Number(activityListResponse.body?.count || 0), 500, 'activity list count should honor limit=500');
        assertWithinBudget(
            'activity list @50k',
            activityListDuration,
            PERFORMANCE_BUDGET_MS.activityList50k
        );

        // Large import scenario (client-style repeated vault create requests).
        const beforeImportCount = await prisma.vaultPassword.count({
            where: { userId, deletedAt: null },
        });
        const { durationMs: importDuration } = await measure(
            `large import (${LARGE_IMPORT_COUNT} items, concurrency ${IMPORT_CONCURRENCY})`,
            () => runLargeImportScenario(cookieJar, LARGE_IMPORT_COUNT, IMPORT_CONCURRENCY)
        );
        assertWithinBudget('large import', importDuration, PERFORMANCE_BUDGET_MS.largeImport);

        const afterImportCount = await prisma.vaultPassword.count({
            where: { userId, deletedAt: null },
        });
        assert.equal(
            afterImportCount,
            beforeImportCount + LARGE_IMPORT_COUNT,
            'large import should increase vault item count exactly by requested size'
        );
        await syncVaultCount(userId);

        // Large export scenario (list + JSON/CSV serialization).
        const { result: exportListResponse, durationMs: exportDuration } = await measure(
            'large export dataset materialization',
            async () => {
                const list = await request('/api/vault', { cookieJar });
                assert.equal(list.status, 200, 'vault list should succeed for export');
                assert.equal(Array.isArray(list.body), true, 'vault list should return array');
                const jsonPayload = JSON.stringify(list.body);
                const csvPayload = asCsv(list.body);
                return {
                    list,
                    jsonLength: jsonPayload.length,
                    csvLength: csvPayload.length,
                };
            }
        );
        assert.ok(exportListResponse.jsonLength > 0, 'export JSON payload should be non-empty');
        assert.ok(exportListResponse.csvLength > 0, 'export CSV payload should be non-empty');
        assert.ok(
            exportListResponse.list.body.length >= 10000,
            'large export should include at least 10k vault rows'
        );
        assertWithinBudget('large export', exportDuration, PERFORMANCE_BUDGET_MS.largeExport);

        // Slow mobile profile calibration checks.
        const { result: fastMobileResult } = await measure(
            'argon2 calibrate (mobile fast benchmark)',
            () => request('/api/auth/argon2/calibrate', {
                method: 'POST',
                body: {
                    deviceClass: 'mobile',
                    benchmarkMs: 220,
                },
            })
        );
        assert.equal(fastMobileResult.status, 200, 'fast mobile calibration should return 200');

        const { result: slowMobileResult, durationMs: slowMobileDuration } = await measure(
            'argon2 calibrate (slow mobile benchmark)',
            () => request('/api/auth/argon2/calibrate', {
                method: 'POST',
                body: {
                    deviceClass: 'mobile',
                    benchmarkMs: 1200,
                },
            })
        );
        assert.equal(slowMobileResult.status, 200, 'slow mobile calibration should return 200');
        assertWithinBudget(
            'slow mobile calibration',
            slowMobileDuration,
            PERFORMANCE_BUDGET_MS.slowMobileCalibrate
        );

        const fastProfile = fastMobileResult.body?.vaultProfile || {};
        const slowProfile = slowMobileResult.body?.vaultProfile || {};
        const fastCost = Number(fastProfile.memoryKib || 0) * Number(fastProfile.iterations || 0);
        const slowCost = Number(slowProfile.memoryKib || 0) * Number(slowProfile.iterations || 0);
        assert.ok(fastCost > 0 && slowCost > 0, 'mobile calibration should return non-zero Argon2 profile cost');
        assert.ok(
            slowCost <= fastCost,
            'slow mobile calibration should not require higher KDF cost than fast mobile calibration'
        );

        console.log('PASS: vault performance scale checks verified.');
    } finally {
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error('FAIL:', error);
    process.exitCode = 1;
});
