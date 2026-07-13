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
    const email = `org-integration-signing-${label}-${suffix}@example.com`;
    const deviceId = `org-integration-signing-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgIntegrationSigningPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-INTEGRATION-SIGNING-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Integration Signing ${label} Device`,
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
            name: `Org Integration Signing ${suffix}`,
            slug: `org-integration-signing-${suffix}`.slice(0, 80),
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

        const signingSecret = `integration-signing-secret-${suffix}`;
        const signingKeyId = `ops-signing-${suffix.slice(0, 8)}`;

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
                            signingMode: 'hmac_sha256',
                            signingKeyId,
                            signatureVersion: 1,
                            signingSecret,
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
        assert.equal(saveSettings.status, 200, 'owner should save signed integration settings');
        assert.equal(
            String(saveSettings.body?.settings?.providers?.customWebhook?.signingMode || ''),
            'hmac_sha256',
            'custom webhook should persist signing mode'
        );
        assert.equal(
            Boolean(saveSettings.body?.settings?.providers?.customWebhook?.signingConfigured),
            true,
            'custom webhook should mark signing as configured'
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
        assert.equal(failedTest.status, 200, 'failed test delivery should be accepted');
        assert.ok(
            Array.isArray(failedTest.body?.settings?.deliveryQueue) && failedTest.body.settings.deliveryQueue.length >= 1,
            'failed delivery should enter retry queue'
        );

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
        assert.equal(Number(processedLive.body?.deliveredCount || 0), 1, 'queue entry should be delivered');
        assert.equal(Number(processedLive.body?.processedCount || 0), 1, 'one queue entry should be processed');
        const processedEntry = Array.isArray(processedLive.body?.entries) ? processedLive.body.entries[0] : null;
        assert.equal(Boolean(processedEntry?.signatureApplied), true, 'processed entry should report signature applied');

        assert.equal(webhookDeliveries.length, 1, 'webhook server should receive exactly one signed delivery');
        const captured = webhookDeliveries[0];
        const signatureHeader = String(captured.headers['x-zerokey-signature'] || '');
        const signatureTs = String(captured.headers['x-zerokey-signature-ts'] || '');
        const signatureAlg = String(captured.headers['x-zerokey-signature-alg'] || '');
        const signatureVersion = String(captured.headers['x-zerokey-signature-v'] || '');
        const signatureKeyId = String(captured.headers['x-zerokey-signature-key-id'] || '');
        const payloadDigest = String(captured.headers['x-zerokey-payload-digest'] || '');
        const contractVersion = String(captured.headers['x-zerokey-delivery-contract'] || '');

        assert.equal(contractVersion, 'zerokey-hmac-v1', 'delivery should include authenticity contract header');
        assert.equal(signatureAlg, 'hmac-sha256', 'delivery should include hmac signature algorithm');
        assert.equal(signatureVersion, '1', 'delivery should include signature version header');
        assert.equal(signatureKeyId, signingKeyId, 'delivery should include signature key id');
        assert.ok(/^\d+$/.test(signatureTs), 'delivery should include numeric signature timestamp');
        assert.ok(signatureHeader.length > 0, 'delivery should include signature');

        const expectedSignature = crypto
            .createHmac('sha256', signingSecret)
            .update(`${signatureTs}.${captured.body}`, 'utf8')
            .digest('hex');
        assert.equal(signatureHeader, expectedSignature, 'signature should match HMAC contract');

        const expectedDigest = crypto
            .createHash('sha256')
            .update(captured.body, 'utf8')
            .digest('hex');
        assert.equal(payloadDigest, expectedDigest, 'payload digest header should match request body');

        const clearSecret = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    providers: {
                        customWebhook: {
                            signingMode: 'hmac_sha256',
                            signingKeyId,
                            signingSecret: '',
                        },
                    },
                },
            },
        });
        assert.equal(clearSecret.status, 200, 'owner should clear signing secret');
        assert.equal(
            Boolean(clearSecret.body?.settings?.providers?.customWebhook?.signingConfigured),
            false,
            'cleared signing secret should mark provider as not configured'
        );

        const failedTestWithoutSecret = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/test`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                provider: 'customWebhook',
                endpoint: webhookUrl,
                status: 'failed',
            },
        });
        assert.equal(failedTestWithoutSecret.status, 200, 'failed test delivery should still enqueue without secret');

        const processedWithoutSecret = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
                limit: 10,
            },
        });
        assert.equal(processedWithoutSecret.status, 200, 'processing without signing secret should return 200 payload');
        assert.equal(Number(processedWithoutSecret.body?.failedCount || 0), 1, 'processing should fail when signing mode requires secret');
        const missingSecretEntry = Array.isArray(processedWithoutSecret.body?.entries)
            ? processedWithoutSecret.body.entries[0]
            : null;
        assert.equal(
            String(missingSecretEntry?.error || ''),
            'delivery_signing_secret_missing',
            'failed entry should report missing signing secret'
        );
        assert.equal(webhookDeliveries.length, 1, 'missing secret failure should not send additional webhook request');

        console.log('PASS: organization integration signing contract checks');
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
