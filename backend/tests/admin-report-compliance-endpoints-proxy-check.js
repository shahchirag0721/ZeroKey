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
    const email = `admin-report-compliance-${label}-${suffix}@example.com`;
    const deviceId = `admin-report-compliance-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminReportCompliancePassword!${label}-${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-REPORT-COMPLIANCE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Report Compliance ${label} Device`,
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
    const previousAuditExportSigningSecret = process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET;
    const previousAuditExportSigningKeyId = process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID;
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = 'admin-report-compliance-export-signing-secret-v1';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID = 'admin-report-compliance-export-test-v1';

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
        await grantFixtureActions(prisma, ownerActor, 'org_policy_update');
        const memberActor = await seedUserWithSession(suffix, 'member');
        const organization = await prisma.organization.create({
            data: {
                name: `Admin Report Compliance Org ${suffix}`,
                slug: `admin-report-compliance-org-${suffix}`.slice(0, 80),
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

        const ownerControlMappingsUpdate = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/control-mappings`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    controlMappings: [{
                        id: 'soc2-cc7-2',
                        framework: 'soc2',
                        controlId: 'CC7.2',
                        controlTitle: 'Change Monitoring',
                        description: 'Track privileged updates and compliance attestations.',
                        reportTypes: ['audit_events'],
                        ownerRole: 'manager',
                        status: 'mapped',
                        reviewIntervalDays: 45,
                        tags: ['soc2', 'change-control'],
                    }],
                },
            }
        );
        assert.equal(ownerControlMappingsUpdate.status, 200, 'owner should update control mappings via admin route');
        assert.equal(Array.isArray(ownerControlMappingsUpdate.body?.controlMappings), true);
        assert.equal(ownerControlMappingsUpdate.body.controlMappings.length, 1);

        const managerControlMappingsBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/control-mappings`,
            {
                method: 'PUT',
                headers: managerActor.writeHeaders,
                body: { controlMappings: [] },
            }
        );
        assert.equal(managerControlMappingsBlocked.status, 403, 'manager must not update control mappings via admin route');
        assert.equal(String(managerControlMappingsBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerReviewWorkflowUpdate = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/review-workflow`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    reviewWorkflow: {
                        enabled: true,
                        autoCreateFromEvidencePacks: false,
                        requireOwnerApproval: true,
                        minReviewerApprovals: 2,
                        maxOpenAttestations: 12,
                    },
                },
            }
        );
        assert.equal(ownerReviewWorkflowUpdate.status, 200, 'owner should update review workflow via admin route');
        assert.equal(Boolean(ownerReviewWorkflowUpdate.body?.reviewWorkflow?.requireOwnerApproval), true);
        assert.equal(Number(ownerReviewWorkflowUpdate.body?.reviewWorkflow?.minReviewerApprovals || 0), 2);

        const managerReviewWorkflowBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/review-workflow`,
            {
                method: 'PUT',
                headers: managerActor.writeHeaders,
                body: {
                    reviewWorkflow: {
                        requireOwnerApproval: false,
                    },
                },
            }
        );
        assert.equal(managerReviewWorkflowBlocked.status, 403, 'manager must not update review workflow via admin route');
        assert.equal(String(managerReviewWorkflowBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const managerReadCompliance = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance?limit=20`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerReadCompliance.status, 200, 'manager should read compliance report via admin route');
        assert.equal(Array.isArray(managerReadCompliance.body?.controlMappings), true);
        assert.equal(Number(managerReadCompliance.body?.totalAttestations || 0), 0);

        const managerReadControlMappings = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/control-mappings?framework=soc2&status=mapped&type=audit_events&q=change`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerReadControlMappings.status, 200, 'manager should read filtered control mappings via admin route');
        assert.equal(Array.isArray(managerReadControlMappings.body?.controlMappings), true);
        assert.equal(Number(managerReadControlMappings.body?.total || 0), 1);
        assert.equal(String(managerReadControlMappings.body?.controlMappings?.[0]?.id || ''), 'soc2-cc7-2');
        assert.equal(String(managerReadControlMappings.body?.filters?.framework || ''), 'soc2');
        assert.equal(String(managerReadControlMappings.body?.filters?.status || ''), 'mapped');

        const memberReadControlMappingsBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/control-mappings`,
            {
                method: 'GET',
                headers: memberActor.readHeaders,
            }
        );
        assert.equal(memberReadControlMappingsBlocked.status, 403, 'member must not read admin control mappings');
        assert.equal(String(memberReadControlMappingsBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerReadWorkflow = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/review-workflow`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerReadWorkflow.status, 200, 'owner should read compliance review workflow via admin route');
        assert.equal(typeof ownerReadWorkflow.body?.reviewWorkflow, 'object');

        const managerCreateAttestation = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/attestations`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    attestation: {
                        mappingId: 'soc2-cc7-2',
                        reportType: 'audit_events',
                        requiredApprovals: 2,
                        summary: 'follow_up_review_for_soc2_cc7_2',
                    },
                },
            }
        );
        assert.equal(managerCreateAttestation.status, 200, 'manager should create attestation via admin route');
        assert.equal(String(managerCreateAttestation.body?.attestation?.status || ''), 'pending_review');
        const attestationId = String(managerCreateAttestation.body?.attestation?.id || '');
        assert.ok(attestationId.length > 0, 'attestation id should be returned');

        const managerListAttestations = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/attestations?status=pending_review&framework=soc2&mappingId=soc2-cc7-2&q=follow_up`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerListAttestations.status, 200, 'manager should list filtered attestations via admin route');
        assert.equal(Array.isArray(managerListAttestations.body?.attestations), true);
        assert.equal(Number(managerListAttestations.body?.total || 0), 1);
        assert.equal(String(managerListAttestations.body?.attestations?.[0]?.id || ''), attestationId);
        assert.equal(String(managerListAttestations.body?.filters?.status || ''), 'pending_review');

        const auditorReadAttestationDetail = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/attestations/${attestationId}`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(auditorReadAttestationDetail.status, 200, 'admin reader should read attestation detail');
        assert.equal(String(auditorReadAttestationDetail.body?.attestation?.id || ''), attestationId);

        const memberDecisionBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/attestations/${attestationId}/decision`,
            {
                method: 'POST',
                headers: memberActor.writeHeaders,
                body: {
                    decision: 'reject',
                    reason: 'member_cannot_decide',
                },
            }
        );
        assert.equal(memberDecisionBlocked.status, 403, 'member must not decide attestation via admin route');
        assert.equal(String(memberDecisionBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        await grantFixtureActions(prisma, managerActor, 'org_policy_update');
        const managerDecision = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/attestations/${attestationId}/decision`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    decision: 'approve',
                    reason: 'manager_review_complete',
                },
            }
        );
        assert.equal(managerDecision.status, 200, 'manager should submit first attestation decision via admin route');
        assert.equal(String(managerDecision.body?.attestation?.status || ''), 'pending_review');

        const ownerDecision = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/attestations/${attestationId}/decision`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    decision: 'approve',
                    reason: 'owner_final_signoff',
                },
            }
        );
        assert.equal(ownerDecision.status, 200, 'owner should finalize attestation decision via admin route');
        assert.equal(String(ownerDecision.body?.attestation?.status || ''), 'approved');

        const managerListApprovedAttestations = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/attestations?status=approved&controlId=CC7.2`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerListApprovedAttestations.status, 200, 'manager should list approved attestations after decisions');
        assert.equal(Number(managerListApprovedAttestations.body?.total || 0), 1);
        assert.equal(String(managerListApprovedAttestations.body?.attestations?.[0]?.status || ''), 'approved');

        const managerComplianceExport = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/export?framework=soc2&attestationStatus=approved&type=audit_events&q=follow_up`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerComplianceExport.status, 200, 'manager should export signed compliance workflow bundle');
        const signedComplianceExport = managerComplianceExport.body?.signedExport || {};
        assert.equal(String(signedComplianceExport.kind || ''), 'zerokey-admin-compliance-export-v1');
        assert.equal(String(signedComplianceExport.organizationId || ''), fixture.organizationId);
        assert.equal(Number(signedComplianceExport.recordCount?.attestations || 0), 1);
        assert.equal(Array.isArray(signedComplianceExport.controlMappings), true, 'signed export should include control mappings array');
        assert.equal(Array.isArray(signedComplianceExport.attestations), true, 'signed export should include attestations array');
        assert.equal(
            String(signedComplianceExport.signature?.algorithm || ''),
            'hmac-sha256',
            'compliance export signature algorithm should be hmac-sha256'
        );
        assert.equal(
            String(signedComplianceExport.signature?.keyId || ''),
            'admin-report-compliance-export-test-v1',
            'compliance export key id should match configured key id'
        );

        const managerComplianceVerify = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/export/verify`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    signedExport: signedComplianceExport,
                },
            }
        );
        assert.equal(managerComplianceVerify.status, 200, 'manager should verify compliance export signature');
        assert.equal(Boolean(managerComplianceVerify.body?.verification?.valid), true, 'compliance export signature should be valid');

        const tamperedComplianceExport = JSON.parse(JSON.stringify(signedComplianceExport));
        if (Array.isArray(tamperedComplianceExport.attestations) && tamperedComplianceExport.attestations.length > 0) {
            tamperedComplianceExport.attestations[0].status = 'rejected';
        } else {
            tamperedComplianceExport.recordCount = {
                ...(tamperedComplianceExport.recordCount || {}),
                attestations: Number(tamperedComplianceExport.recordCount?.attestations || 0) + 1,
            };
        }
        const tamperedComplianceVerify = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance/export/verify`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    signedExport: tamperedComplianceExport,
                },
            }
        );
        assert.equal(tamperedComplianceVerify.status, 200, 'tampered compliance export should return structured verification response');
        assert.equal(Boolean(tamperedComplianceVerify.body?.verification?.valid), false, 'tampered compliance export must fail verification');

        const memberReadBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/reports/compliance?limit=20`,
            {
                method: 'GET',
                headers: memberActor.readHeaders,
            }
        );
        assert.equal(memberReadBlocked.status, 403, 'member should not access admin compliance routes');
        assert.equal(String(memberReadBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        console.log('PASS: admin report compliance endpoints proxy checks');
    } finally {
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        if (previousAuditExportSigningSecret === undefined) delete process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET;
        else process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = previousAuditExportSigningSecret;
        if (previousAuditExportSigningKeyId === undefined) delete process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID;
        else process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID = previousAuditExportSigningKeyId;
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
