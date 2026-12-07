const assert = require('node:assert/strict');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');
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
    const email = `org-report-compliance-${label}-${suffix}@example.com`;
    const deviceId = `org-report-compliance-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgReportCompliancePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-REPORT-COMPLIANCE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Report Compliance ${label} Device`,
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
            name: `Org Report Compliance ${suffix}`,
            slug: `org-report-compliance-${suffix}`.slice(0, 80),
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
        const manager = await seedUserWithSession(suffix, 'manager');
        const auditor = await seedUserWithSession(suffix, 'auditor');
        entities.userIds.push(owner.userId, manager.userId, auditor.userId);

        const organization = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(organization.id);
        await seedMembership(organization.id, owner.userId, 'owner');
        await seedMembership(organization.id, manager.userId, 'manager');
        await seedMembership(organization.id, auditor.userId, 'auditor');

        await grantFixtureActions(prisma, owner, 'org_policy_update');
        const mappingUpdate = await request(`/api/orgs/${organization.id}/reports/compliance/control-mappings`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                controlMappings: [{
                    id: 'soc2-cc7-2',
                    framework: 'soc2',
                    controlId: 'CC7.2',
                    controlTitle: 'Change Monitoring',
                    description: 'Track risky admin operations and approve controlled exports.',
                    reportTypes: ['audit_events'],
                    ownerRole: 'manager',
                    status: 'mapped',
                    reviewIntervalDays: 45,
                    tags: ['soc2', 'change-control'],
                }],
            },
        });
        assert.equal(mappingUpdate.status, 200, 'owner should update compliance control mappings');
        assert.equal(Array.isArray(mappingUpdate.body?.controlMappings), true);
        assert.equal(mappingUpdate.body.controlMappings.length, 1);

        const mappingForbidden = await request(`/api/orgs/${organization.id}/reports/compliance/control-mappings`, {
            method: 'PUT',
            headers: auditor.headers,
            body: {
                controlMappings: [],
            },
        });
        assert.equal(mappingForbidden.status, 403, 'auditor must not update control mappings');

        const workflowUpdate = await request(`/api/orgs/${organization.id}/reports/compliance/review-workflow`, {
            method: 'PUT',
            headers: owner.headers,
            body: {
                reviewWorkflow: {
                    enabled: true,
                    autoCreateFromEvidencePacks: true,
                    requireOwnerApproval: true,
                    minReviewerApprovals: 2,
                    maxOpenAttestations: 10,
                },
            },
        });
        assert.equal(workflowUpdate.status, 200, 'owner should update compliance review workflow');
        assert.equal(Boolean(workflowUpdate.body?.reviewWorkflow?.requireOwnerApproval), true);
        assert.equal(Number(workflowUpdate.body?.reviewWorkflow?.minReviewerApprovals || 0), 2);

        const workflowForbidden = await request(`/api/orgs/${organization.id}/reports/compliance/review-workflow`, {
            method: 'PUT',
            headers: auditor.headers,
            body: {
                reviewWorkflow: {
                    requireOwnerApproval: false,
                },
            },
        });
        assert.equal(workflowForbidden.status, 403, 'auditor must not update review workflow');

        const evidenceGenerate = await request(`/api/orgs/${organization.id}/reports/evidence-packs/generate`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                type: 'audit_events',
                rangeDays: 30,
                roleFilter: 'all',
                limit: 500,
            },
        });
        assert.equal(evidenceGenerate.status, 200, 'owner should generate evidence pack');
        assert.ok(String(evidenceGenerate.body?.evidencePack?.id || ''), 'evidence pack id should be returned');
        assert.equal(
            Number(evidenceGenerate.body?.autoCreatedAttestationCount || 0) >= 1,
            true,
            'evidence pack generation should auto-create at least one attestation for mapped controls'
        );
        const evidencePackId = String(evidenceGenerate.body?.evidencePack?.id || '');
        const generatedAttestations = Array.isArray(evidenceGenerate.body?.autoCreatedAttestations)
            ? evidenceGenerate.body.autoCreatedAttestations
            : [];
        const attestationId = String(generatedAttestations[0]?.id || '');
        assert.ok(attestationId, 'auto-created attestation id should be present');

        const complianceAsAuditor = await request(`/api/orgs/${organization.id}/reports/compliance?limit=20`, {
            method: 'GET',
            headers: auditor.headers,
        });
        assert.equal(complianceAsAuditor.status, 200, 'auditor should read compliance report state');
        const attestationsAsAuditor = Array.isArray(complianceAsAuditor.body?.attestations)
            ? complianceAsAuditor.body.attestations
            : [];
        const pendingAttestation = attestationsAsAuditor.find((entry) => String(entry?.id || '') === attestationId);
        assert.ok(pendingAttestation, 'auto-created attestation should be visible in compliance list');
        assert.equal(String(pendingAttestation?.status || ''), 'pending_review');

        const auditorDecisionForbidden = await request(`/api/orgs/${organization.id}/reports/compliance/attestations/${attestationId}/decision`, {
            method: 'POST',
            headers: auditor.headers,
            body: {
                decision: 'reject',
                reason: 'auditor_cannot_decide',
            },
        });
        assert.equal(auditorDecisionForbidden.status, 403, 'auditor must not decide attestations');

        await grantFixtureActions(prisma, manager, 'org_policy_update');
        const managerApprove = await request(`/api/orgs/${organization.id}/reports/compliance/attestations/${attestationId}/decision`, {
            method: 'POST',
            headers: manager.headers,
            body: {
                decision: 'approve',
                reason: 'manager_review_ok',
            },
        });
        assert.equal(managerApprove.status, 200, 'manager should be able to submit review decision');
        assert.equal(
            String(managerApprove.body?.attestation?.status || ''),
            'pending_review',
            'single manager approval should keep attestation pending when owner + 2 approvals are required'
        );

        const ownerApprove = await request(`/api/orgs/${organization.id}/reports/compliance/attestations/${attestationId}/decision`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                decision: 'approve',
                reason: 'owner_final_signoff',
            },
        });
        assert.equal(ownerApprove.status, 200, 'owner should be able to finalize attestation decision');
        assert.equal(String(ownerApprove.body?.attestation?.status || ''), 'approved', 'owner signoff should approve attestation');
        assert.equal(Number(ownerApprove.body?.stats?.approvedCount || 0) >= 1, true, 'approved count should be reflected in compliance stats');

        const complianceAfterApproval = await request(`/api/orgs/${organization.id}/reports/compliance?limit=30`, {
            method: 'GET',
            headers: owner.headers,
        });
        assert.equal(complianceAfterApproval.status, 200, 'owner should read compliance state after approval');
        const mappingsAfterApproval = Array.isArray(complianceAfterApproval.body?.controlMappings)
            ? complianceAfterApproval.body.controlMappings
            : [];
        const attestedMapping = mappingsAfterApproval.find((entry) => String(entry?.id || '') === 'soc2-cc7-2');
        assert.ok(attestedMapping, 'mapping should remain visible after attestation approval');
        assert.equal(String(attestedMapping?.status || ''), 'attested', 'approved attestation should mark mapping as attested');
        assert.equal(
            Array.isArray(attestedMapping?.linkedEvidencePackIds) && attestedMapping.linkedEvidencePackIds.includes(evidencePackId),
            true,
            'mapping should track linked evidence pack after approval'
        );

        const auditorManualAttestation = await request(`/api/orgs/${organization.id}/reports/compliance/attestations`, {
            method: 'POST',
            headers: auditor.headers,
            body: {
                attestation: {
                    mappingId: 'soc2-cc7-2',
                    evidencePackId,
                    reportType: 'audit_events',
                    requiredApprovals: 1,
                    summary: 'auditor_requested_followup_review',
                },
            },
        });
        assert.equal(auditorManualAttestation.status, 200, 'auditor should create manual attestation request');
        assert.equal(
            String(auditorManualAttestation.body?.attestation?.status || ''),
            'pending_review',
            'new manual attestation should start in pending_review'
        );

        console.log('PASS: organization report compliance mapping and attestation workflow checks');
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
