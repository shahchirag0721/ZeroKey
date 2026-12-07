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
    const email = `org-integration-queue-${label}-${suffix}@example.com`;
    const deviceId = `org-integration-queue-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgIntegrationQueuePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-INTEGRATION-QUEUE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Integration Queue ${label} Device`,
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
            name: `Org Integration Queue ${suffix}`,
            slug: `org-integration-queue-${suffix}`.slice(0, 80),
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
                            presetId: 'invalid-preset',
                            transport: 'invalid-transport',
                            authType: 'invalid-auth',
                            timeoutMs: 999999,
                            batchSize: -1,
                            payloadLimitKb: 999999,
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
        assert.equal(saveSettings.status, 200, 'owner should update integration settings');
        assert.equal(
            String(saveSettings.body?.settings?.providers?.customWebhook?.presetId || ''),
            'custom_webhook_json',
            'invalid preset should be normalized to provider default'
        );
        assert.equal(
            String(saveSettings.body?.settings?.providers?.customWebhook?.transport || ''),
            'custom',
            'invalid transport should be normalized'
        );
        assert.equal(
            Number(saveSettings.body?.settings?.providers?.customWebhook?.timeoutMs || 0),
            15000,
            'timeout should be clamped'
        );
        assert.ok(
            Array.isArray(saveSettings.body?.providerCatalog?.customWebhook) && saveSettings.body.providerCatalog.customWebhook.length > 0,
            'provider catalog should be returned for integration settings'
        );
        assert.equal(
            Number(saveSettings.body?.providerObservability?.customWebhook?.totalEvents || 0),
            0,
            'provider observability should initialize cleanly'
        );

        const oldIso = new Date(Date.now() - (120 * 24 * 60 * 60 * 1000)).toISOString();
        const freshIso = new Date(Date.now() - (2 * 60 * 1000)).toISOString();
        const retentionSave = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    retentionPolicy: {
                        deliveryLogDays: 7,
                        deadLetterDays: 14,
                        queueMaxAgeDays: 5,
                    },
                    deliveryLog: [
                        {
                            id: 'retention-delivery-old',
                            provider: 'customWebhook',
                            status: 'failed',
                            endpoint: providerEndpoints.webhook,
                            attempt: 1,
                            error: 'old_delivery_should_prune',
                            createdAt: oldIso,
                        },
                        {
                            id: 'retention-delivery-fresh',
                            provider: 'customWebhook',
                            status: 'failed',
                            endpoint: providerEndpoints.webhook,
                            attempt: 1,
                            error: 'fresh_delivery_should_keep',
                            createdAt: freshIso,
                        },
                    ],
                    deadLetterLog: [
                        {
                            id: 'retention-dead-old',
                            provider: 'customWebhook',
                            endpoint: providerEndpoints.webhook,
                            sourceDeliveryId: 'source-old',
                            finalDeliveryId: 'final-old',
                            attempt: 3,
                            maxAttempts: 3,
                            lastError: 'old_dead_letter_should_prune',
                            deadLetteredAt: oldIso,
                            createdAt: oldIso,
                            updatedAt: oldIso,
                        },
                        {
                            id: 'retention-dead-fresh',
                            provider: 'customWebhook',
                            endpoint: providerEndpoints.webhook,
                            sourceDeliveryId: 'source-fresh',
                            finalDeliveryId: 'final-fresh',
                            attempt: 3,
                            maxAttempts: 3,
                            lastError: 'fresh_dead_letter_should_keep',
                            deadLetteredAt: freshIso,
                            createdAt: freshIso,
                            updatedAt: freshIso,
                        },
                    ],
                },
            },
        });
        assert.equal(retentionSave.status, 200, 'owner should save integration retention policy');
        assert.equal(
            Number(retentionSave.body?.settings?.retentionPolicy?.deliveryLogDays || 0),
            7,
            'delivery log retention policy should persist'
        );
        assert.equal(
            Number(retentionSave.body?.settings?.retentionPolicy?.deadLetterDays || 0),
            14,
            'dead-letter retention policy should persist'
        );
        assert.equal(
            Number(retentionSave.body?.settings?.retentionPolicy?.queueMaxAgeDays || 0),
            5,
            'queue max-age retention policy should persist'
        );
        assert.equal(
            Array.isArray(retentionSave.body?.settings?.deliveryLog)
                && retentionSave.body.settings.deliveryLog.some((entry) => String(entry?.id || '') === 'retention-delivery-old'),
            false,
            'stale delivery log row should be pruned by retention policy'
        );
        assert.equal(
            Array.isArray(retentionSave.body?.settings?.deadLetterLog)
                && retentionSave.body.settings.deadLetterLog.some((entry) => String(entry?.id || '') === 'retention-dead-old'),
            false,
            'stale dead-letter row should be pruned by retention policy'
        );
        assert.equal(
            Number(retentionSave.body?.retentionSummary?.policy?.deliveryLogDays || 0),
            7,
            'retention summary should be returned with effective policy'
        );

        const signingPolicySave = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    providers: {
                        customWebhook: {
                            enabled: true,
                            presetId: 'custom_webhook_json',
                            endpoint: providerEndpoints.webhook,
                            authType: 'custom',
                            authSecret: 'auth-secret-5678',
                            signingMode: 'hmac_sha256',
                            signingSecret: 'signing-secret-1234',
                            signingAutoRotateEnabled: true,
                            signingRotateEveryDays: 45,
                        },
                    },
                    retryEnabled: true,
                    retryMaxAttempts: 3,
                    retryBaseDelaySeconds: 5,
                    retryMaxDelaySeconds: 60,
                },
            },
        });
        assert.equal(signingPolicySave.status, 200, 'signing policy update should persist');
        assert.equal(
            String(signingPolicySave.body?.settings?.providers?.customWebhook?.signingMode || ''),
            'hmac_sha256',
            'signing mode should persist'
        );
        assert.equal(
            Boolean(signingPolicySave.body?.settings?.providers?.customWebhook?.signingConfigured),
            true,
            'signing secret should mark provider as configured'
        );
        assert.equal(
            Boolean(signingPolicySave.body?.settings?.providers?.customWebhook?.authConfigured),
            true,
            'auth secret should mark provider auth configured'
        );
        assert.equal(
            Number(signingPolicySave.body?.settings?.providers?.customWebhook?.signingRotateEveryDays || 0),
            45,
            'provider rotation cadence should persist'
        );
        assert.equal(
            String(signingPolicySave.body?.settings?.providers?.customWebhook?.signingSecretHint || '').endsWith('1234'),
            true,
            'signing secret hint should be masked but track latest key tail'
        );

        const invalidProviderContract = await request(`/api/orgs/${organization.id}/settings/integrations/providers/invalid-provider/onboarding-contract`, {
            method: 'GET',
            headers: owner.headers,
        });
        assert.equal(invalidProviderContract.status, 400, 'invalid provider contract request should be rejected');

        const ownerOnboardingContract = await request(`/api/orgs/${organization.id}/settings/integrations/providers/customWebhook/onboarding-contract`, {
            method: 'GET',
            headers: owner.headers,
        });
        assert.equal(ownerOnboardingContract.status, 200, 'owner should read onboarding contract');
        assert.equal(String(ownerOnboardingContract.body?.provider || ''), 'customWebhook');
        assert.equal(
            String(ownerOnboardingContract.body?.contract?.provider || ''),
            'customWebhook',
            'contract provider should match requested provider'
        );
        assert.equal(
            Boolean(ownerOnboardingContract.body?.contract?.auth?.configured),
            true,
            'contract should report auth configured state'
        );
        assert.equal(
            Boolean(ownerOnboardingContract.body?.contract?.signing?.configured),
            true,
            'contract should report signing configured state'
        );
        assert.equal(
            String(ownerOnboardingContract.body?.contract?.readiness || ''),
            'ready',
            'configured provider should report ready onboarding state'
        );
        assert.equal(
            Array.isArray(ownerOnboardingContract.body?.contract?.requiredHeaders)
                && ownerOnboardingContract.body.contract.requiredHeaders.some((entry) => String(entry?.name || '') === 'x-zerokey-signature'),
            true,
            'contract should include signing headers in onboarding checklist'
        );
        assert.equal(
            Array.isArray(ownerOnboardingContract.body?.contract?.payloadSchema?.requiredFields)
                && ownerOnboardingContract.body.contract.payloadSchema.requiredFields.includes('correlation.actorId'),
            true,
            'payload schema should require correlation.actorId'
        );
        assert.equal(
            Array.isArray(ownerOnboardingContract.body?.contract?.payloadSchema?.requiredFields)
                && ownerOnboardingContract.body.contract.payloadSchema.requiredFields.includes('correlation.resourceId'),
            true,
            'payload schema should require correlation.resourceId'
        );
        assert.equal(
            Array.isArray(ownerOnboardingContract.body?.contract?.payloadSchema?.correlationFields)
                && ownerOnboardingContract.body.contract.payloadSchema.correlationFields.includes('actorId'),
            true,
            'payload schema should expose configured correlation field list'
        );
        assert.equal(
            Array.isArray(ownerOnboardingContract.body?.contract?.payloadSchema?.recommendedCorrelationFields)
                && ownerOnboardingContract.body.contract.payloadSchema.recommendedCorrelationFields.includes('traceId'),
            true,
            'payload schema should expose provider recommended correlation fields'
        );

        const auditorOnboardingContract = await request(`/api/orgs/${organization.id}/settings/integrations/providers/customWebhook/onboarding-contract`, {
            method: 'GET',
            headers: auditor.headers,
        });
        assert.equal(auditorOnboardingContract.status, 200, 'auditor should read onboarding contract');

        const invalidDatadogEndpoint = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    providers: {
                        datadog: {
                            enabled: true,
                            presetId: 'datadog_logs',
                            endpoint: providerEndpoints.webhook,
                        },
                    },
                },
            },
        });
        assert.equal(invalidDatadogEndpoint.status, 400, 'provider-specific invalid endpoint should be rejected');
        assert.equal(String(invalidDatadogEndpoint.body?.code || ''), 'ORG_VALIDATION_FAILED');
        const invalidDetails = Array.isArray(invalidDatadogEndpoint.body?.details)
            ? invalidDatadogEndpoint.body.details
            : [];
        assert.equal(invalidDetails.some((entry) => String(entry?.provider || '') === 'datadog'), true);

        transport.setStatus(503);
        const failedTest = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/test`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                provider: 'customWebhook',
            },
        });
        assert.equal(failedTest.status, 200, 'failed test delivery should be accepted');
        assert.equal(failedTest.body?.delivery?.status, 'failed');
        assert.equal(failedTest.body?.delivery?.httpStatus, 503);
        assert.equal(failedTest.body?.settings?.failedDeliveries, 0, 'provider probe must leave durable backlog unchanged');
        assert.equal(failedTest.body?.settings?.deliveryQueue?.length, 0, 'provider probe must leave the queue unchanged');
        await seedProviderRetry(prisma, { organizationId: organization.id });
        transport.setStatus(202);

        const forbiddenQueueProcess = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: auditor.headers,
            body: {
                mode: 'live',
                includeFuture: true,
            },
        });
        assert.equal(forbiddenQueueProcess.status, 403, 'auditor must not process retry queue');

        const simulation = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST', headers: owner.headers, body: { mode: 'simulate', includeFuture: true },
        });
        assert.equal(simulation.status, 400, 'owner cannot fabricate a queue processing receipt');
        assert.equal(simulation.body?.code, 'ORG_DELIVERY_LIVE_MODE_REQUIRED');

        const replayedQueueProcess = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
            },
        });
        assert.equal(replayedQueueProcess.status, 200, 'owner should process queue');
        assert.equal(Number(replayedQueueProcess.body?.processedCount || 0), 1, 'one queued delivery should be processed');
        assert.equal(Number(replayedQueueProcess.body?.deliveredCount || 0), 1, 'processed delivery should be replayed');
        assert.equal(Number(replayedQueueProcess.body?.failedBacklog || 0), 0, 'failed backlog should drop after replayed processing');
        assert.equal(Number(replayedQueueProcess.body?.queueDepth || 0), 0, 'queue should be empty after replayed processing');

        await seedProviderRetry(prisma, { organizationId: organization.id });
        transport.setStatus(503);

        const firstFailedProcess = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
            },
        });
        assert.equal(firstFailedProcess.status, 200, 'first failed queue processing should succeed');
        assert.equal(Number(firstFailedProcess.body?.failedCount || 0), 1, 'first processing should fail once');
        assert.equal(Number(firstFailedProcess.body?.requeuedCount || 0), 1, 'failed entry should be requeued before max attempts');
        assert.equal(Number(firstFailedProcess.body?.queueDepth || 0), 1, 'queue should still contain one retry entry');

        const secondFailedProcess = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/process-queue`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                mode: 'live',
                includeFuture: true,
            },
        });
        assert.equal(secondFailedProcess.status, 200, 'second failed queue processing should succeed');
        assert.equal(Number(secondFailedProcess.body?.failedCount || 0), 1, 'second processing should fail once');
        assert.equal(Number(secondFailedProcess.body?.deadLetterCount || 0), 1, 'entry should become dead-letter at max attempts');
        assert.equal(Number(secondFailedProcess.body?.queueDepth || 0), 0, 'queue should be empty after dead-letter drop');
        assert.equal(Number(secondFailedProcess.body?.failedBacklog || 0), 1, 'failed backlog should remain unresolved after dead-letter');
        assert.ok(secondFailedProcess.body?.providerObservability?.customWebhook?.failedEvents >= 1, 'provider observability tracks durable failure receipts');
        assert.equal(transport.requests.length, 4, 'provider mock should receive a probe and three retry deliveries');

        console.log('PASS: organization integration retry queue hardening checks');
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
