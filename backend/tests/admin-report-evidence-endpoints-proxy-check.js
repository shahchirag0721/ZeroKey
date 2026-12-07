const assert = require('node:assert/strict');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');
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
                        // Keep non-JSON body as-is.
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
    const email = `admin-report-evidence-${label}-${suffix}@example.com`;
    const deviceId = `admin-report-evidence-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminReportEvidencePassword!${label}-${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-REPORT-EVIDENCE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Report Evidence ${label} Device`,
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
    const previousEvidenceExportSigningSecret = process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET;
    const previousEvidenceExportSigningKeyId = process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID;
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
    process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET = 'admin-report-evidence-export-signing-secret-v1';
    process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID = 'admin-report-evidence-export-key-v1';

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
        const memberActor = await seedUserWithSession(suffix, 'member');
        const organization = await prisma.organization.create({
            data: {
                name: `Admin Report Evidence Org ${suffix}`,
                slug: `admin-report-evidence-org-${suffix}`.slice(0, 80),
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
                {
                    organizationId: organization.id,
                    userId: memberActor.userId,
                    role: 'member',
                    status: 'active',
                    joinedAt: new Date(),
                },
            ],
        });

        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId, managerActor.userId, memberActor.userId],
        };

        const managerReadEvidence = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs?limit=20`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerReadEvidence.status, 200, 'manager should read admin evidence packs');
        assert.equal(Array.isArray(managerReadEvidence.body?.evidencePacks), true);

        const managerReadAutomation = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs/automation`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerReadAutomation.status, 200, 'manager should read evidence-pack automation');
        assert.equal(typeof managerReadAutomation.body?.automation, 'object');

        const managerUpdateAutomationBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs/automation`,
            {
                method: 'PUT',
                headers: managerActor.writeHeaders,
                body: {
                    automation: {
                        enabled: true,
                        autoGenerateOnScheduleRun: true,
                        autoGenerateOnReportGenerate: true,
                    },
                },
            }
        );
        assert.equal(managerUpdateAutomationBlocked.status, 403, 'manager must not update automation');
        assert.equal(String(managerUpdateAutomationBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        await grantFixtureActions(prisma, ownerActor, 'org_policy_update');
        const ownerUpdateAutomation = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs/automation`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    automation: {
                        enabled: true,
                        autoGenerateOnScheduleRun: true,
                        autoGenerateOnReportGenerate: true,
                        maxPacks: 10,
                        sampleRowLimit: 7,
                    },
                },
            }
        );
        assert.equal(ownerUpdateAutomation.status, 200, 'owner should update automation');
        assert.equal(Number(ownerUpdateAutomation.body?.automation?.maxPacks || 0), 10);

        const memberReadEvidenceBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs`,
            {
                method: 'GET',
                headers: memberActor.readHeaders,
            }
        );
        assert.equal(memberReadEvidenceBlocked.status, 403, 'member should not access admin evidence routes');
        assert.equal(String(memberReadEvidenceBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const managerGenerateEvidencePack = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs/generate`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    type: 'audit_events',
                    rangeDays: 30,
                    roleFilter: 'all',
                    limit: 300,
                },
            }
        );
        assert.equal(managerGenerateEvidencePack.status, 200, 'manager should generate evidence pack via admin route');
        const evidencePackId = String(managerGenerateEvidencePack.body?.evidencePack?.id || '');
        assert.ok(evidencePackId.length > 0);

        const managerExportEvidencePack = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs/${evidencePackId}/export`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerExportEvidencePack.status, 200, 'manager should export evidence pack via admin route');
        assert.equal(String(managerExportEvidencePack.body?.evidencePackId || ''), evidencePackId);
        assert.equal(
            String(managerExportEvidencePack.body?.signedExport?.signature?.algorithm || ''),
            'hmac-sha256'
        );

        const managerVerifyEvidencePackExport = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs/export/verify`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    signedExport: managerExportEvidencePack.body?.signedExport || {},
                },
            }
        );
        assert.equal(
            managerVerifyEvidencePackExport.status,
            200,
            'manager should verify evidence-pack export signature via admin route'
        );
        assert.equal(Boolean(managerVerifyEvidencePackExport.body?.verification?.valid), true);

        const tamperedSignedExport = JSON.parse(JSON.stringify(managerExportEvidencePack.body?.signedExport || {}));
        if (!tamperedSignedExport.evidencePack || typeof tamperedSignedExport.evidencePack !== 'object') {
            tamperedSignedExport.evidencePack = {};
        }
        tamperedSignedExport.evidencePack.rowCount = Number(tamperedSignedExport.evidencePack.rowCount || 0) + 1;
        const tamperedVerifyEvidencePackExport = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs/export/verify`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    signedExport: tamperedSignedExport,
                },
            }
        );
        assert.equal(
            tamperedVerifyEvidencePackExport.status,
            400,
            'tampered evidence-pack export should fail verification via admin route'
        );
        assert.equal(Boolean(tamperedVerifyEvidencePackExport.body?.verification?.valid), false);

        const memberExportEvidenceBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs/${evidencePackId}/export`,
            {
                method: 'GET',
                headers: memberActor.readHeaders,
            }
        );
        assert.equal(memberExportEvidenceBlocked.status, 403, 'member should not export evidence pack via admin route');
        assert.equal(String(memberExportEvidenceBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const managerGenerateReport = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/generate`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    type: 'audit_events',
                    rangeDays: 30,
                    roleFilter: 'all',
                    generateEvidencePack: true,
                },
            }
        );
        assert.equal(managerGenerateReport.status, 200, 'manager should generate report via admin route');
        assert.equal(String(managerGenerateReport.body?.report?.type || ''), 'audit_events');
        assert.ok(String(managerGenerateReport.body?.evidencePack?.id || '').length > 0);

        const ownerReadEvidenceAfterGenerate = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/evidence-packs?limit=20`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerReadEvidenceAfterGenerate.status, 200);
        assert.equal(Number(ownerReadEvidenceAfterGenerate.body?.total || 0) >= 1, true);

        console.log('PASS: admin report evidence endpoints proxy checks');
    } finally {
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        if (previousEvidenceExportSigningSecret === undefined) delete process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET;
        else process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET = previousEvidenceExportSigningSecret;
        if (previousEvidenceExportSigningKeyId === undefined) delete process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID;
        else process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID = previousEvidenceExportSigningKeyId;
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failures during teardown.
    }
});
