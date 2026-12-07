const assert = require('node:assert/strict');
const { installProviderFixture, seedProviderRetry, providerEndpoints } = require('./organization-provider-fixture');
const providerFixture = installProviderFixture();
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
                        // Keep raw response body when non-JSON.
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
    const email = `admin-siem-endpoints-${label}-${suffix}@example.com`;
    const deviceId = `admin-siem-endpoints-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminSiemEndpointsPassword!${label}-${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-SIEM-ENDPOINTS-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin SIEM Endpoints ${label} Device`,
        },
    });

    await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device.id,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt: new Date(Date.now() + (60 * 60 * 1000)),
        },
    });

    return {
        userId: user.id,
        readHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken }),
            'x-device-id': deviceId,
        },
        writeHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function cleanupFixture(fixture) {
    if (!fixture) return;
    if (fixture.organizationId) {
        await prisma.organization.deleteMany({
            where: { id: fixture.organizationId },
        }).catch(() => null);
    }
    if (Array.isArray(fixture.userIds) && fixture.userIds.length > 0) {
        await prisma.user.deleteMany({
            where: {
                id: {
                    in: fixture.userIds.filter(Boolean),
                },
            },
        }).catch(() => null);
    }
}

async function run() {
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousPolicyMode = process.env.ADMIN_ENDPOINT_POLICY_MODE;
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    let fixture = null;
    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const ownerActor = await seedUserWithSession(suffix, 'owner');
        const managerActor = await seedUserWithSession(suffix, 'manager');
        const organization = await prisma.organization.create({
            data: {
                name: `Admin SIEM Endpoints Org ${suffix}`,
                slug: `admin-siem-endpoints-org-${suffix}`.slice(0, 80),
                createdByUserId: ownerActor.userId,
            },
        });
        await prisma.organizationMember.createMany({
            data: [
                {
                    organizationId: organization.id,
                    userId: ownerActor.userId,
                    role: 'owner',
                    status: 'active',
                    joinedAt: new Date(),
                },
                {
                    organizationId: organization.id,
                    userId: managerActor.userId,
                    role: 'manager',
                    status: 'active',
                    joinedAt: new Date(),
                },
            ],
        });

        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId, managerActor.userId],
        };

        const ownerRead = await request(`/api/admin/organizations/${fixture.organizationId}/siem`, {
            method: 'GET',
            headers: ownerActor.readHeaders,
        });
        assert.equal(ownerRead.status, 200, 'owner should read SIEM settings');
        assert.ok(ownerRead.body?.settings && typeof ownerRead.body.settings === 'object');

        const managerRead = await request(`/api/admin/organizations/${fixture.organizationId}/siem`, {
            method: 'GET',
            headers: managerActor.readHeaders,
        });
        assert.equal(managerRead.status, 200, 'manager should read SIEM settings');

        const managerWriteBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/destinations/custom-webhook`,
            {
                method: 'PUT',
                headers: managerActor.writeHeaders,
                body: {
                    destination: {
                        enabled: true,
                        endpoint: providerEndpoints.webhook,
                        transport: 'https_json',
                    },
                },
            }
        );
        assert.equal(managerWriteBlocked.status, 403, 'manager must not update SIEM destination');
        assert.equal(String(managerWriteBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const signingSecretV1 = `admin-siem-signing-secret-v1-${suffix}-a1b2`;
        const authSecretV1 = `admin-siem-auth-secret-v1-${suffix}-c3d4`;
        const signingKeyIdV1 = `admin-siem-kid-v1-${suffix.slice(0, 6)}`;
        const ownerDestinationUpdate = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/destinations/custom-webhook`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    destination: {
                        enabled: true,
                        endpoint: providerEndpoints.webhook,
                        transport: 'https_json',
                        authType: 'bearer',
                        authSecret: authSecretV1,
                        signingMode: 'hmac_sha256',
                        signingSecret: signingSecretV1,
                        signingKeyId: signingKeyIdV1,
                    },
                },
            }
        );
        assert.equal(ownerDestinationUpdate.status, 200, 'owner should update SIEM destination');
        assert.equal(
            String(ownerDestinationUpdate.body?.settings?.providers?.customWebhook?.enabled || ''),
            'true'
        );
        assert.equal(
            String(ownerDestinationUpdate.body?.settings?.providers?.customWebhook?.endpoint || ''),
            providerEndpoints.webhook
        );
        assert.equal(
            Boolean(ownerDestinationUpdate.body?.settings?.providers?.customWebhook?.authConfigured),
            true,
            'auth secret should mark provider as auth-configured'
        );
        assert.equal(
            Boolean(ownerDestinationUpdate.body?.settings?.providers?.customWebhook?.signingConfigured),
            true,
            'signing secret should mark provider as signing-configured'
        );
        const destinationUpdateJson = JSON.stringify(ownerDestinationUpdate.body || {});
        assert.equal(
            destinationUpdateJson.includes(authSecretV1),
            false,
            'destination update response must not leak auth secret'
        );
        assert.equal(
            destinationUpdateJson.includes(signingSecretV1),
            false,
            'destination update response must not leak signing secret'
        );
        const signingHintV1 = String(ownerDestinationUpdate.body?.settings?.providers?.customWebhook?.signingSecretHint || '');
        const authHintV1 = String(ownerDestinationUpdate.body?.settings?.providers?.customWebhook?.authSecretHint || '');
        assert.ok(signingHintV1.length > 0, 'signing secret hint should be exposed');
        assert.ok(authHintV1.length > 0, 'auth secret hint should be exposed');

        const signingSecretV2 = `admin-siem-signing-secret-v2-${suffix}-e5f6`;
        const authSecretV2 = `admin-siem-auth-secret-v2-${suffix}-g7h8`;
        const signingKeyIdV2 = `admin-siem-kid-v2-${suffix.slice(0, 6)}`;
        const ownerDestinationRotateSecrets = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/destinations/custom-webhook`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    destination: {
                        authType: 'bearer',
                        authSecret: authSecretV2,
                        signingMode: 'hmac_sha256',
                        signingSecret: signingSecretV2,
                        signingKeyId: signingKeyIdV2,
                    },
                },
            }
        );
        assert.equal(ownerDestinationRotateSecrets.status, 200, 'owner should rotate SIEM provider secrets');
        const rotateBody = ownerDestinationRotateSecrets.body || {};
        assert.equal(
            String(rotateBody?.settings?.providers?.customWebhook?.signingKeyId || ''),
            signingKeyIdV2,
            'rotated signing key id should persist'
        );
        const rotateJson = JSON.stringify(rotateBody);
        assert.equal(rotateJson.includes(authSecretV2), false, 'rotated response must not leak auth secret');
        assert.equal(rotateJson.includes(signingSecretV2), false, 'rotated response must not leak signing secret');
        assert.notEqual(
            String(rotateBody?.settings?.providers?.customWebhook?.signingSecretHint || ''),
            signingHintV1,
            'signing secret hint should change after rotation'
        );
        assert.notEqual(
            String(rotateBody?.settings?.providers?.customWebhook?.authSecretHint || ''),
            authHintV1,
            'auth secret hint should change after rotation'
        );

        const ownerOnboardingContract = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/providers/custom-webhook/onboarding-contract`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerOnboardingContract.status, 200, 'owner should read SIEM provider onboarding contract');
        assert.equal(String(ownerOnboardingContract.body?.provider || ''), 'customWebhook');
        assert.equal(
            Boolean(ownerOnboardingContract.body?.contract?.requiredHeaders?.length >= 1),
            true,
            'onboarding contract should expose required headers'
        );

        const managerOnboardingContract = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/providers/custom-webhook/onboarding-contract`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerOnboardingContract.status, 200, 'manager should read SIEM provider onboarding contract');

        const managerTestBlocked = await request(`/api/admin/organizations/${fixture.organizationId}/siem/test`, {
            method: 'POST',
            headers: managerActor.writeHeaders,
            body: {
                provider: 'custom-webhook',
                endpoint: providerEndpoints.webhook,
                status: 'delivered',
            },
        });
        assert.equal(managerTestBlocked.status, 403, 'manager must not run SIEM test delivery');
        assert.equal(String(managerTestBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerTestDelivery = await request(`/api/admin/organizations/${fixture.organizationId}/siem/test`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                provider: 'custom-webhook',
                endpoint: providerEndpoints.webhook,
            },
        });
        assert.equal(ownerTestDelivery.status, 200, 'owner should run SIEM test delivery');
        assert.equal(ownerTestDelivery.body?.delivery?.httpStatus, 202);
        assert.equal(ownerTestDelivery.body?.settings?.deliveryQueue?.length, 0);
        const { sourceDeliveryId: deliveryId } = await seedProviderRetry(prisma, { organizationId: fixture.organizationId });

        const ownerReplay = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/replay/${encodeURIComponent(deliveryId)}`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    provider: 'custom-webhook',
                },
            }
        );
        assert.equal(ownerReplay.status, 409, 'historical outcome without its payload must not be replayed');
        assert.equal(ownerReplay.body?.code, 'ORG_DELIVERY_PAYLOAD_UNAVAILABLE');

        providerFixture.setStatus(503);
        const ownerFailedDelivery = await request(`/api/admin/organizations/${fixture.organizationId}/siem/test`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                provider: 'custom-webhook',
                endpoint: providerEndpoints.webhook,
            },
        });
        assert.equal(ownerFailedDelivery.status, 200, 'owner should receive the failed probe outcome');
        assert.equal(ownerFailedDelivery.body?.delivery?.httpStatus, 503);
        assert.equal(ownerFailedDelivery.body?.settings?.deliveryQueue?.length, 1, 'probe should leave the existing retry entry unchanged');

        let deadLetterReached = false;
        for (let attempt = 1; attempt <= 8; attempt += 1) {
            const failedQueueProcess = await request(
                `/api/orgs/${fixture.organizationId}/settings/integrations/deliveries/process-queue`,
                {
                    method: 'POST',
                    headers: ownerActor.writeHeaders,
                    body: {
                        mode: 'live',
                        includeFuture: true,
                    },
                }
            );
            assert.equal(failedQueueProcess.status, 200, `failed queue process attempt ${attempt} should succeed`);
            if (Number(failedQueueProcess.body?.deadLetterCount || 0) >= 1) {
                deadLetterReached = true;
                break;
            }
        }
        assert.equal(deadLetterReached, true, 'failed retries should eventually dead-letter queued entry');

        const deadLetterAsManager = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/dead-letter?provider=custom-webhook&limit=10`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(deadLetterAsManager.status, 200, 'manager should read SIEM dead-letter list');
        const deadLetterRows = Array.isArray(deadLetterAsManager.body?.deadLetters)
            ? deadLetterAsManager.body.deadLetters
            : [];
        assert.equal(deadLetterRows.length >= 1, true, 'dead-letter list should include at least one row');
        const deadLetterId = String(deadLetterRows[0]?.id || '');
        assert.ok(deadLetterId.length > 0, 'dead-letter row should include id');

        const managerDeadLetterReplayBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/dead-letter/${encodeURIComponent(deadLetterId)}/replay`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    provider: 'custom-webhook',
                    endpoint: providerEndpoints.webhook,
                },
            }
        );
        assert.equal(managerDeadLetterReplayBlocked.status, 403, 'manager must not replay SIEM dead-letter entries');
        assert.equal(String(managerDeadLetterReplayBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerDeadLetterReplay = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/dead-letter/${encodeURIComponent(deadLetterId)}/replay`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    provider: 'custom-webhook',
                    endpoint: providerEndpoints.webhook,
                },
            }
        );
        assert.equal(ownerDeadLetterReplay.status, 200, 'owner should replay SIEM dead-letter entry');
        assert.equal(
            Number(ownerDeadLetterReplay.body?.settings?.deadLetterLog?.length || 0),
            0,
            'dead-letter replay should clear dead-letter row'
        );
        assert.equal(
            Number(ownerDeadLetterReplay.body?.settings?.deliveryQueue?.length || 0) >= 1,
            true,
            'dead-letter replay should enqueue retry row'
        );

        const managerQueueProcessBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/process-queue`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    mode: 'live',
                    includeFuture: true,
                    limit: 5,
                },
            }
        );
        assert.equal(managerQueueProcessBlocked.status, 403, 'manager must not process SIEM delivery queue');
        assert.equal(String(managerQueueProcessBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        providerFixture.setStatus(202);
        const ownerQueueProcess = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/process-queue`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    mode: 'live',
                    includeFuture: true,
                    limit: 5,
                },
            }
        );
        assert.equal(ownerQueueProcess.status, 200, 'owner should process SIEM delivery queue');
        assert.equal(
            Number(ownerQueueProcess.body?.processedCount || 0) >= 1,
            true,
            'queue process should handle at least one queued SIEM delivery'
        );

        const ownerDeadLetterAfterReplay = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/dead-letter?provider=custom-webhook&limit=10`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerDeadLetterAfterReplay.status, 200, 'owner should read SIEM dead-letter list');
        assert.equal(
            Number(ownerDeadLetterAfterReplay.body?.total || 0),
            0,
            'dead-letter list should be empty after replay'
        );

        const deliveries = await request(
            `/api/admin/organizations/${fixture.organizationId}/siem/deliveries?provider=custom-webhook&limit=10`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(deliveries.status, 200, 'owner should read SIEM deliveries');
        const rows = Array.isArray(deliveries.body?.deliveries) ? deliveries.body.deliveries : [];
        assert.ok(rows.length >= 1, 'SIEM deliveries should include at least one row');

        console.log('PASS: admin SIEM endpoints proxy checks');
    } finally {
        providerFixture.restore();
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failure.
    }
});
