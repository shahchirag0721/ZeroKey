const assert = require('node:assert/strict');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');
const { installProviderFixture, seedProviderRetry, providerEndpoints } = require('./organization-provider-fixture');
const provider = installProviderFixture();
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
    const email = `org-report-evidence-${label}-${suffix}@example.com`;
    const deviceId = `org-report-evidence-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgReportEvidencePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-REPORT-EVIDENCE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Report Evidence ${label} Device`,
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
            name: `Org Report Evidence ${suffix}`,
            slug: `org-report-evidence-${suffix}`.slice(0, 80),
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
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        const owner = await seedUserWithSession(suffix, 'owner');
        const auditor = await seedUserWithSession(suffix, 'auditor');
        await grantFixtureActions(prisma, owner, 'org_policy_update');
        entities.userIds.push(owner.userId, auditor.userId);

        const organization = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(organization.id);
        await seedMembership(organization.id, owner.userId, 'owner');
        await seedMembership(organization.id, auditor.userId, 'auditor');

        const integrationSeed = await request(`/api/orgs/${organization.id}/settings/integrations`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                settings: {
                    providers: {
                        customWebhook: {
                            enabled: true,
                            endpoint: providerEndpoints.webhook,
                        },
                    },
                    webhookUrl: providerEndpoints.webhook,
                },
            },
        });
        assert.equal(integrationSeed.status, 200, 'owner should seed integration settings');

        provider.setStatus(503);
        const failedDelivery = await request(`/api/orgs/${organization.id}/settings/integrations/deliveries/test`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                provider: 'customWebhook',
                endpoint: providerEndpoints.webhook,
            },
        });
        assert.equal(failedDelivery.status, 200, 'probe should report the provider result');
        assert.equal(failedDelivery.body?.delivery?.httpStatus, 503);
        assert.equal(failedDelivery.body?.settings?.deliveryQueue?.length, 0, 'probe should preserve the retry queue');
        await seedProviderRetry(prisma, { organizationId: organization.id });

        const templateUpsert = await request(`/api/orgs/${organization.id}/reports/templates`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                templates: [{
                    id: 'evidence-template-audit',
                    name: 'Evidence Audit Template',
                    description: 'Automation evidence template',
                    type: 'audit_events',
                    rangeDays: 30,
                    roleFilter: 'all',
                    enabled: true,
                }],
            },
        });
        assert.equal(templateUpsert.status, 200, 'owner should save report template');

        const scheduleUpsert = await request(`/api/orgs/${organization.id}/reports/schedules`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                schedules: [{
                    id: 'evidence-schedule-weekly',
                    name: 'Evidence Weekly Schedule',
                    templateId: 'evidence-template-audit',
                    type: 'audit_events',
                    frequency: 'weekly',
                    timeOfDayUtc: '09:00',
                    dayOfWeek: 1,
                    dayOfMonth: 1,
                    emails: [],
                    enabled: true,
                }],
            },
        });
        assert.equal(scheduleUpsert.status, 200, 'owner should save report schedule');

        const automationUpdate = await request(`/api/orgs/${organization.id}/reports/evidence-packs/automation`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                automation: {
                    enabled: true,
                    autoGenerateOnScheduleRun: true,
                    autoGenerateOnReportGenerate: false,
                    maxPacks: 10,
                    sampleRowLimit: 5,
                },
            },
        });
        assert.equal(automationUpdate.status, 200, 'owner should update evidence-pack automation');
        assert.equal(Boolean(automationUpdate.body?.automation?.autoGenerateOnScheduleRun), true);

        const forbiddenAutomationUpdate = await request(`/api/orgs/${organization.id}/reports/evidence-packs/automation`, {
            method: 'PUT',
            headers: auditor.headers,
            body: {
                automation: {
                    enabled: false,
                },
            },
        });
        assert.equal(forbiddenAutomationUpdate.status, 403, 'auditor must not update evidence-pack automation');

        const runScheduleNow = await request(`/api/orgs/${organization.id}/reports/schedules/evidence-schedule-weekly/run-now`, {
            method: 'POST',
            headers: owner.headers,
            body: {},
        });
        assert.equal(runScheduleNow.status, 200, 'owner should run schedule now');
        assert.equal(
            String(runScheduleNow.body?.evidencePack?.trigger || ''),
            'schedule_run',
            'schedule run should auto-generate evidence pack when automation is enabled'
        );
        assert.equal(
            Number(runScheduleNow.body?.evidencePack?.signalSummary?.failedDeliveries || 0) >= 1,
            true,
            'evidence pack should include integration failed-delivery signal'
        );

        const evidenceListAsAuditor = await request(`/api/orgs/${organization.id}/reports/evidence-packs?limit=20`, {
            method: 'GET',
            headers: auditor.headers,
        });
        assert.equal(evidenceListAsAuditor.status, 200, 'auditor should list evidence packs');
        assert.equal(Number(evidenceListAsAuditor.body?.total || 0) >= 1, true, 'at least one evidence pack should exist');

        const generateReportWithPack = await request(`/api/orgs/${organization.id}/reports/generate`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                type: 'audit_events',
                rangeDays: 30,
                roleFilter: 'all',
                limit: 500,
                generateEvidencePack: true,
            },
        });
        assert.equal(generateReportWithPack.status, 200, 'owner should generate report');
        assert.equal(
            String(generateReportWithPack.body?.evidencePack?.trigger || ''),
            'report_generate',
            'explicit report generation should attach evidence pack'
        );

        const automationRead = await request(`/api/orgs/${organization.id}/reports/evidence-packs/automation`, {
            method: 'GET',
            headers: auditor.headers,
        });
        assert.equal(automationRead.status, 200, 'auditor should read evidence-pack automation state');
        assert.equal(Number(automationRead.body?.automation?.maxPacks || 0), 10, 'automation max pack setting should persist');
        assert.equal(Number(automationRead.body?.automation?.sampleRowLimit || 0), 5, 'automation sample-row limit should persist');

        console.log('PASS: organization report evidence-pack automation checks');
    } finally {
        provider.restore();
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

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failures during teardown.
    }
});

