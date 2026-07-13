const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { encryptEmail, hashEmailLookup } = require('../lib/security');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../lib/secretHash');
const { createCsrfToken, createSessionToken, hashSessionToken } = require('../lib/session');

let baseUrl = 'http://127.0.0.1:0';

function buildCookieHeader(cookieMap) {
    return Object.entries(cookieMap || {})
        .filter(([, value]) => typeof value === 'string' && value.length > 0)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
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
                        // Keep raw body when not JSON.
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

async function seedUserWithSession(suffix, label) {
    const email = `org-integration-provider-adapter-${label}-${suffix}@example.com`;
    const deviceId = `org-integration-provider-adapter-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgIntegrationProviderAdapterPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-INTEGRATION-PROVIDER-ADAPTER-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Integration Provider Adapter ${label} Device`,
        },
    });

    await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device.id,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt: new Date(Date.now() + (60 * 60 * 1000)),
            stepUpAt: new Date(),
            stepUpMethod: 'totp',
        },
    });

    return {
        userId: user.id,
        headers: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function seedOrganization(suffix, ownerUserId) {
    return prisma.organization.create({
        data: {
            name: `Org Integration Provider Adapter ${suffix}`,
            slug: `org-integration-provider-adapter-${suffix}`.slice(0, 80),
            createdByUserId: ownerUserId,
        },
    });
}

async function seedMembership(organizationId, userId, role, status = 'active') {
    return prisma.organizationMember.create({
        data: {
            organizationId,
            userId,
            role,
            status,
            joinedAt: status === 'active' ? new Date() : null,
        },
    });
}

async function run() {
    const suffix = `${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
    const entities = {
        organizationIds: [],
        userIds: [],
    };
    const webhookDeliveries = [];

    const webhookServer = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => {
            webhookDeliveries.push({
                method: req.method || '',
                url: req.url || '',
                headers: req.headers,
                body: Buffer.concat(chunks).toString('utf8'),
            });
            res.statusCode = 202;
            res.end('ok');
        });
    });
    await new Promise((resolve) => webhookServer.listen(0, '127.0.0.1', resolve));
    const webhookAddress = webhookServer.address();
    const webhookPort = typeof webhookAddress === 'object' && webhookAddress ? webhookAddress.port : 0;
    const webhookUrl = `http://127.0.0.1:${webhookPort}/ingest`;

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        const owner = await seedUserWithSession(suffix, 'owner');
        entities.userIds.push(owner.userId);
        const organization = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(organization.id);
        await seedMembership(organization.id, owner.userId, 'owner');

        const signingSecret = `integration-signing-rotation-secret-${suffix}`;
        const authSecret = `integration-auth-bearer-secret-${suffix}`;
        const originalSigningKeyId = `ops-signing-${suffix.slice(0, 8)}`;
        const staleRotationTimestamp = new Date(Date.now() - (2 * 24 * 60 * 60 * 1000)).toISOString();

        const saveSettings = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    providers: {
                        customWebhook: {
                            enabled: true,
                            status: 'connected',
                            endpoint: webhookUrl,
                            authType: 'bearer',
                            authSecret,
                            signingMode: 'hmac_sha256',
                            signingSecret,
                            signingKeyId: originalSigningKeyId,
                            signatureVersion: 1,
                            signingAutoRotateEnabled: true,
                            signingRotateEveryDays: 1,
                            signingLastRotatedAt: staleRotationTimestamp,
                        },
                    },
                    webhookUrl,
                    retryEnabled: true,
                    retryMaxAttempts: 3,
                    retryBaseDelaySeconds: 5,
                    retryMaxDelaySeconds: 60,
                },
            },
        });
        assert.equal(saveSettings.status, 200, 'owner should save integration provider settings');
        assert.equal(
            Boolean(saveSettings.body?.settings?.providers?.customWebhook?.authConfigured),
            true,
            'provider should mark auth as configured'
        );
        assert.equal(
            Boolean(saveSettings.body?.settings?.providers?.customWebhook?.signingConfigured),
            true,
            'provider should mark signing as configured'
        );

        const failedTest = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/test`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                provider: 'customWebhook',
                endpoint: webhookUrl,
                status: 'failed',
            },
        });
        assert.equal(failedTest.status, 200, 'failed test delivery should enqueue queue row');

        const processedLive = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
                limit: 10,
            },
        });
        assert.equal(processedLive.status, 200, 'owner should process queue in live mode');
        assert.equal(Number(processedLive.body?.deliveredCount || 0), 1, 'one queued row should deliver');
        assert.equal(Number(processedLive.body?.processedCount || 0), 1, 'one queued row should process');
        const processedEntry = Array.isArray(processedLive.body?.entries) ? processedLive.body.entries[0] : null;
        assert.equal(Boolean(processedEntry?.authApplied), true, 'processed entry should apply auth');
        assert.equal(String(processedEntry?.authScheme || ''), 'bearer', 'processed entry should report bearer auth');
        assert.equal(Boolean(processedEntry?.signatureApplied), true, 'processed entry should apply signature');

        assert.equal(webhookDeliveries.length, 1, 'webhook server should receive exactly one request');
        const firstRequest = webhookDeliveries[0];
        assert.equal(
            String(firstRequest.headers.authorization || ''),
            `Bearer ${authSecret}`,
            'live request should include bearer authorization header'
        );
        assert.equal(
            String(firstRequest.headers['x-zerokey-signature-v'] || ''),
            '2',
            'request should use rotated signature version'
        );

        const settingsSnapshot = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'GET',
            headers: owner.headers,
        });
        assert.equal(settingsSnapshot.status, 200, 'owner should fetch integration settings snapshot');
        const providerSnapshot = settingsSnapshot.body?.settings?.providers?.customWebhook || {};
        assert.equal(Number(providerSnapshot.signatureVersion || 0), 2, 'provider should persist incremented signature version');
        assert.notEqual(
            String(providerSnapshot.signingKeyId || ''),
            originalSigningKeyId,
            'provider should persist rotated signing key id'
        );
        assert.ok(
            String(providerSnapshot.signingLastRotatedAt || '').length > 0,
            'provider should persist rotation timestamp'
        );

        const clearAuthSecret = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    providers: {
                        customWebhook: {
                            authType: 'bearer',
                            authSecret: '',
                        },
                    },
                },
            },
        });
        assert.equal(clearAuthSecret.status, 200, 'owner should clear auth secret');
        assert.equal(
            Boolean(clearAuthSecret.body?.settings?.providers?.customWebhook?.authConfigured),
            false,
            'cleared auth secret should mark provider as not configured'
        );

        const failedTestWithoutAuth = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/test`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                provider: 'customWebhook',
                endpoint: webhookUrl,
                status: 'failed',
            },
        });
        assert.equal(failedTestWithoutAuth.status, 200, 'failed test delivery should enqueue queue row without auth');

        const processedWithoutAuth = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
                limit: 10,
            },
        });
        assert.equal(processedWithoutAuth.status, 200, 'processing should complete with payload response');
        assert.equal(Number(processedWithoutAuth.body?.failedCount || 0), 1, 'missing auth secret should fail delivery');
        const missingAuthEntry = Array.isArray(processedWithoutAuth.body?.entries)
            ? processedWithoutAuth.body.entries[0]
            : null;
        assert.equal(
            String(missingAuthEntry?.error || ''),
            'delivery_auth_secret_missing',
            'delivery should fail with missing auth secret error'
        );
        assert.equal(
            webhookDeliveries.length,
            1,
            'missing auth secret failure should not issue outbound request'
        );

        console.log('PASS: organization integration provider adapter and rotation checks');
    } finally {
        if (entities.organizationIds.length > 0) {
            await prisma.organization.deleteMany({
                where: {
                    id: {
                        in: entities.organizationIds,
                    },
                },
            });
        }
        if (entities.userIds.length > 0) {
            await prisma.user.deleteMany({
                where: {
                    id: {
                        in: entities.userIds,
                    },
                },
            });
        }
        await new Promise((resolve, reject) => {
            server.close((error) => {
                if (error) reject(error);
                else resolve();
            });
        });
        await new Promise((resolve, reject) => {
            webhookServer.close((error) => {
                if (error) reject(error);
                else resolve();
            });
        });
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
