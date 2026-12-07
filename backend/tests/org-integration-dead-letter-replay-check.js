const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { installProviderFixture, providerEndpoints, seedProviderRetry } = require('./organization-provider-fixture');
const transport = installProviderFixture();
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
    const email = `org-integration-dead-letter-${label}-${suffix}@example.com`;
    const deviceId = `org-integration-dead-letter-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgIntegrationDeadLetterPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-INTEGRATION-DEAD-LETTER-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Integration Dead Letter ${label} Device`,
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
            name: `Org Integration Dead Letter ${suffix}`,
            slug: `org-integration-dead-letter-${suffix}`.slice(0, 80),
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

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        const owner = await seedUserWithSession(suffix, 'owner');
        const auditor = await seedUserWithSession(suffix, 'auditor');
        entities.userIds.push(owner.userId, auditor.userId);

        const organization = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(organization.id);
        await seedMembership(organization.id, owner.userId, 'owner');
        await seedMembership(organization.id, auditor.userId, 'auditor');

        const saveSettings = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    providers: {
                        customWebhook: {
                            enabled: true,
                            status: 'connected',
                            endpoint: providerEndpoints.webhook,
                        },
                    },
                    webhookUrl: providerEndpoints.webhook,
                    retryEnabled: true,
                    retryMaxAttempts: 3,
                    retryBaseDelaySeconds: 5,
                    retryMaxDelaySeconds: 60,
                },
            },
        });
        assert.equal(saveSettings.status, 200, 'owner should save integration settings');

        transport.setStatus(503);
        const failedTest = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/test`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                provider: 'customWebhook',
            },
        });
        assert.equal(failedTest.status, 200, 'failed test delivery should be accepted');
        assert.equal(failedTest.body?.delivery?.httpStatus, 503);
        assert.equal(failedTest.body?.settings?.deliveryQueue?.length, 0, 'provider probe must leave the queue unchanged');
        await seedProviderRetry(prisma, { organizationId: organization.id });

        const firstFailedProcess = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
            },
        });
        assert.equal(firstFailedProcess.status, 200, 'first failed queue process should succeed');
        assert.equal(Number(firstFailedProcess.body?.requeuedCount || 0), 1, 'first failure should requeue');
        assert.equal(Number(firstFailedProcess.body?.deadLetterCount || 0), 0, 'first failure should not dead-letter');

        const secondFailedProcess = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
            },
        });
        assert.equal(secondFailedProcess.status, 200, 'second failed queue process should succeed');
        assert.equal(Number(secondFailedProcess.body?.deadLetterCount || 0), 1, 'max-attempt failure should dead-letter');
        assert.equal(Number(secondFailedProcess.body?.queueDepth || 0), 0, 'queue should be empty after dead-letter');
        assert.equal(Number(secondFailedProcess.body?.deadLetterDepth || 0), 1, 'dead-letter depth should increase');

        const deadLetterAsAuditor = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/dead-letter?limit=20`, {
            method: 'GET',
            headers: auditor.headers,
        });
        assert.equal(deadLetterAsAuditor.status, 200, 'auditor should view dead-letter entries');
        const deadLetterRows = Array.isArray(deadLetterAsAuditor.body?.deadLetters) ? deadLetterAsAuditor.body.deadLetters : [];
        assert.equal(deadLetterRows.length, 1, 'exactly one dead-letter row should exist');
        const deadLetterId = String(deadLetterRows[0]?.id || '');
        assert.ok(deadLetterId.length > 0, 'dead-letter row should have id');

        const forbiddenReplay = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/dead-letter/${deadLetterId}/replay`, {
            method: 'POST',
            headers: auditor.headers,
        });
        assert.equal(forbiddenReplay.status, 403, 'auditor must not replay dead-letter entries');

        const replayDeadLetter = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/dead-letter/${deadLetterId}/replay`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                endpoint: providerEndpoints.webhook,
            },
        });
        assert.equal(replayDeadLetter.status, 200, 'owner should replay dead-letter entry');
        assert.equal(Number(replayDeadLetter.body?.settings?.deliveryQueue?.length || 0), 1, 'replay should enqueue one retry entry');
        assert.equal(Number(replayDeadLetter.body?.settings?.deadLetterLog?.length || 0), 0, 'replay should remove dead-letter row');

        transport.setStatus(202);
        const replayedQueueProcess = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
            },
        });
        assert.equal(replayedQueueProcess.status, 200, 'replayed dead-letter queue entry should process');
        assert.equal(Number(replayedQueueProcess.body?.deliveredCount || 0), 1, 'replayed entry should deliver');
        assert.equal(Number(replayedQueueProcess.body?.queueDepth || 0), 0, 'queue should be empty after replay');
        assert.equal(Number(replayedQueueProcess.body?.deadLetterDepth || 0), 0, 'dead-letter depth should stay cleared');

        const deadLetterAfterReplay = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/dead-letter?limit=20`, {
            method: 'GET',
            headers: owner.headers,
        });
        assert.equal(deadLetterAfterReplay.status, 200, 'owner should view dead-letter list');
        assert.equal(Number(deadLetterAfterReplay.body?.total || 0), 0, 'dead-letter list should be empty after replay');
        assert.equal(transport.requests.length, 4, 'provider mock should receive a probe and three retry deliveries');

        console.log('PASS: organization integration dead-letter replay checks');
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
    }
}

run().finally(() => transport.restore()).catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
