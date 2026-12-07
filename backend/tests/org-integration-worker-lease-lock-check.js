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
const orgRoutes = require('../routes/orgs');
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

function waitMs(delayMs) {
    return new Promise((resolve) => {
        setTimeout(resolve, delayMs);
    });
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
    const email = `org-integration-worker-lease-${label}-${suffix}@example.com`;
    const deviceId = `org-integration-worker-lease-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgIntegrationWorkerLeasePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-INTEGRATION-WORKER-LEASE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Integration Worker Lease ${label} Device`,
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
            name: `Org Integration Worker Lease ${suffix}`,
            slug: `org-integration-worker-lease-${suffix}`.slice(0, 80),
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
        assert.equal(typeof orgRoutes.processDueIntegrationDeliveryQueues, 'function', 'org route should expose queue worker helper');

        const owner = await seedUserWithSession(suffix, 'owner');
        entities.userIds.push(owner.userId);
        const organization = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(organization.id);
        await seedMembership(organization.id, owner.userId, 'owner');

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
        assert.equal(failedTest.status, 200, 'failed delivery should be accepted');
        assert.equal(failedTest.body?.delivery?.httpStatus, 503);
        assert.equal(failedTest.body?.settings?.deliveryQueue?.length, 0, 'provider probe must leave the queue unchanged');
        await seedProviderRetry(prisma, { organizationId: organization.id });
        transport.setStatus(202);

        const primaryWorkerPromise = orgRoutes.processDueIntegrationDeliveryQueues({
            mode: 'live',
            includeFuture: true,
            organizationIds: [organization.id],
            organizationLimit: 1,
            perOrganizationLimit: 10,
            leaseOwnerId: `lease-owner-a-${suffix}`,
            leaseTtlSeconds: 180,
            processingDelayMs: 1200,
        });
        await waitMs(120);
        const secondaryWorkerPromise = orgRoutes.processDueIntegrationDeliveryQueues({
            mode: 'live',
            includeFuture: true,
            organizationIds: [organization.id],
            organizationLimit: 1,
            perOrganizationLimit: 10,
            leaseOwnerId: `lease-owner-b-${suffix}`,
            leaseTtlSeconds: 180,
        });

        const [primarySummary, secondarySummary] = await Promise.all([
            primaryWorkerPromise,
            secondaryWorkerPromise,
        ]);

        const combinedProcessedEntries = Number(primarySummary?.processedEntries || 0) + Number(secondarySummary?.processedEntries || 0);
        const combinedDeliveredCount = Number(primarySummary?.deliveredCount || 0) + Number(secondarySummary?.deliveredCount || 0);
        const combinedLeaseSkipped = Number(primarySummary?.leaseSkipped || 0) + Number(secondarySummary?.leaseSkipped || 0);

        assert.equal(combinedProcessedEntries, 1, 'only one worker should process queue entries under lease lock');
        assert.equal(combinedDeliveredCount, 1, 'only one replay delivery should be emitted');
        assert.equal(transport.requests.length, 2, 'competing worker should not send a second retry');
        assert.ok(combinedLeaseSkipped >= 1, 'competing worker should skip due active lease');

        const deliveriesSnapshot = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries?limit=50`, {
            method: 'GET',
            headers: owner.headers,
        });
        assert.equal(deliveriesSnapshot.status, 200, 'owner should view integration deliveries');
        assert.equal(Number(deliveriesSnapshot.body?.queueDepth || 0), 0, 'queue should be empty after replay');
        assert.equal(Number(deliveriesSnapshot.body?.failedBacklog || 0), 0, 'failed backlog should clear after replay');

        const replayedCount = (Array.isArray(deliveriesSnapshot.body?.deliveries) ? deliveriesSnapshot.body.deliveries : [])
            .filter((entry) => String(entry?.status || '').toLowerCase() === 'replayed')
            .length;
        assert.equal(replayedCount, 1, 'delivery log should include exactly one replayed attempt');

        console.log('PASS: organization integration worker lease lock checks');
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
