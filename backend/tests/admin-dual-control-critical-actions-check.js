const assert = require('node:assert/strict');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { encryptEmail, hashEmailLookup, decryptAtRest } = require('../lib/security');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../lib/secretHash');
const { createCsrfToken, createSessionToken, hashSessionToken } = require('../lib/session');
const {
    ADMIN_DUAL_CONTROL_TABLE_NAME,
} = require('../admin/adminDualControlStore');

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
                        // Keep text body.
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
    const email = `admin-dual-control-${label}-${suffix}@example.com`;
    const deviceId = `admin-dual-control-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminDualControlPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-DUAL-CONTROL-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Dual Control ${label} Device`,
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
    const previousDualControlMode = process.env.ADMIN_DUAL_CONTROL_MODE;
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    process.env.ADMIN_DUAL_CONTROL_MODE = 'enforce';
    process.env.ADMIN_STEP_UP_MODE = 'off';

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
        const requester = await seedUserWithSession(suffix, 'requester');
        const approver = await seedUserWithSession(suffix, 'approver');
        const targetUser = await seedUserWithSession(suffix, 'target');

        const organization = await prisma.organization.create({
            data: {
                name: `Admin Dual Control Org ${suffix}`,
                slug: `admin-dual-control-org-${suffix}`.slice(0, 80),
                createdByUserId: requester.userId,
            },
        });

        const requesterMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: requester.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
            select: { id: true },
        });
        await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: approver.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
        });
        const targetMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: targetUser.userId,
                role: 'member',
                status: 'active',
                joinedAt: new Date(),
            },
            select: { id: true },
        });

        fixture = {
            organizationId: organization.id,
            userIds: [requester.userId, approver.userId, targetUser.userId],
        };

        const blockedPersonaUpdate = await request(
            `/api/admin/organizations/${organization.id}/delegated-personas/${targetMembership.id}`,
            {
                method: 'PUT',
                headers: requester.writeHeaders,
                body: {
                    personas: ['security_admin'],
                    reason: 'Critical security delegation requires dual approval',
                },
            }
        );
        assert.equal(blockedPersonaUpdate.status, 403, 'security persona assignment must require dual-control approval');
        assert.equal(String(blockedPersonaUpdate.body?.code || ''), 'ADMIN_APPROVAL_REQUIRED');

        const personaApprovalRequest = await request(`/api/admin/organizations/${organization.id}/approvals`, {
            method: 'POST',
            headers: requester.writeHeaders,
            body: {
                action: 'admin_delegated_persona_security_assignment',
                targetMemberId: targetMembership.id,
                personas: ['security_admin'],
                reason: 'Need security admin rights for escalation handling',
            },
        });
        assert.equal(personaApprovalRequest.status, 201, 'owner should create critical persona approval request');
        const personaApprovalId = String(personaApprovalRequest.body?.approval?.id || '').trim();
        assert.ok(personaApprovalId, 'persona approval id should exist');

        const selfApproveBlocked = await request(
            `/api/admin/organizations/${organization.id}/approvals/${personaApprovalId}/approve`,
            {
                method: 'POST',
                headers: requester.writeHeaders,
                body: {
                    reason: 'Self-approval should be blocked',
                },
            }
        );
        assert.equal(selfApproveBlocked.status, 403, 'requester must not self-approve');
        assert.equal(String(selfApproveBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const personaApprovalGranted = await request(
            `/api/admin/organizations/${organization.id}/approvals/${personaApprovalId}/approve`,
            {
                method: 'POST',
                headers: approver.writeHeaders,
                body: {
                    reason: 'Approved by second owner',
                },
            }
        );
        assert.equal(personaApprovalGranted.status, 200, 'second owner should approve critical persona request');
        assert.equal(String(personaApprovalGranted.body?.approval?.status || ''), 'approved');

        const personaUpdateAllowed = await request(
            `/api/admin/organizations/${organization.id}/delegated-personas/${targetMembership.id}`,
            {
                method: 'PUT',
                headers: requester.writeHeaders,
                body: {
                    personas: ['security_admin'],
                    reason: 'Apply approved security delegation',
                    approvalId: personaApprovalId,
                },
            }
        );
        assert.equal(personaUpdateAllowed.status, 200, 'approved dual-control should allow security persona assignment');
        assert.deepEqual(personaUpdateAllowed.body?.personas, ['security_admin']);

        const personaApprovalReplayBlocked = await request(
            `/api/admin/organizations/${organization.id}/delegated-personas/${targetMembership.id}`,
            {
                method: 'PUT',
                headers: requester.writeHeaders,
                body: {
                    personas: ['security_admin'],
                    reason: 'Replay should fail because approval was consumed',
                    approvalId: personaApprovalId,
                },
            }
        );
        assert.equal(personaApprovalReplayBlocked.status, 403, 'consumed dual-control approval must not be reusable');
        assert.equal(String(personaApprovalReplayBlocked.body?.code || ''), 'ADMIN_APPROVAL_REQUIRED');

        const billingImportBlocked = await request(
            `/api/admin/organizations/${organization.id}/billing/provider-sync/import`,
            {
                method: 'POST',
                headers: requester.writeHeaders,
                body: {
                    snapshot: {
                        provider: 'stripe',
                        invoices: [],
                    },
                },
            }
        );
        assert.equal(billingImportBlocked.status, 403, 'billing provider import should require dual-control approval');
        assert.equal(String(billingImportBlocked.body?.code || ''), 'ADMIN_APPROVAL_REQUIRED');

        const billingApprovalRequest = await request(`/api/admin/organizations/${organization.id}/approvals`, {
            method: 'POST',
            headers: requester.writeHeaders,
            body: {
                action: 'admin_billing_provider_sync_import',
                reason: 'Provider snapshot import requires independent approval',
            },
        });
        assert.equal(billingApprovalRequest.status, 201, 'owner should create billing provider import approval');
        const billingApprovalId = String(billingApprovalRequest.body?.approval?.id || '').trim();
        assert.ok(billingApprovalId, 'billing approval id should exist');

        const billingApprovalGranted = await request(
            `/api/admin/organizations/${organization.id}/approvals/${billingApprovalId}/approve`,
            {
                method: 'POST',
                headers: approver.writeHeaders,
                body: {
                    reason: 'Approved provider import',
                },
            }
        );
        assert.equal(billingApprovalGranted.status, 200, 'second owner should approve billing provider import');
        assert.equal(String(billingApprovalGranted.body?.approval?.status || ''), 'approved');

        const billingImportAllowed = await request(
            `/api/admin/organizations/${organization.id}/billing/provider-sync/import`,
            {
                method: 'POST',
                headers: requester.writeHeaders,
                body: {
                    approvalId: billingApprovalId,
                    snapshot: {
                        provider: 'stripe',
                        importedAt: new Date().toISOString(),
                        invoices: [],
                    },
                },
            }
        );
        assert.equal(billingImportAllowed.status, 200, 'approved billing import should succeed');
        assert.equal(String(billingImportAllowed.body?.importSummary?.provider || ''), 'stripe');

        const approvalsList = await request(`/api/admin/organizations/${organization.id}/approvals?includeTerminal=true`, {
            headers: requester.readHeaders,
        });
        assert.equal(approvalsList.status, 200, 'approvals list should be readable for privileged actor');
        const allApprovals = Array.isArray(approvalsList.body?.approvals) ? approvalsList.body.approvals : [];
        assert.equal(allApprovals.length >= 2, true, 'approvals list should contain created records');
        const consumedPersonaApproval = allApprovals.find((row) => String(row?.id || '') === personaApprovalId);
        assert.equal(String(consumedPersonaApproval?.status || ''), 'consumed', 'persona approval should be marked consumed');

        const persistedApprovals = await prisma.$queryRawUnsafe(
            `SELECT "id", "status", "action" FROM "${ADMIN_DUAL_CONTROL_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "createdAt" DESC, "id" DESC`,
            organization.id
        );
        assert.equal(Array.isArray(persistedApprovals), true, 'normalized dual-control rows should be queryable');
        assert.equal(persistedApprovals.length >= 2, true, 'expected persisted dual-control approval rows');
        assert.equal(
            persistedApprovals.some((row) => String(row?.id || '') === personaApprovalId && String(row?.status || '') === 'consumed'),
            true,
            'persona approval should persist as consumed in normalized table'
        );
        assert.equal(
            persistedApprovals.some((row) => String(row?.id || '') === billingApprovalId && String(row?.status || '') === 'consumed'),
            true,
            'billing approval should persist as consumed in normalized table'
        );

        const orgRow = await prisma.organization.findUnique({
            where: { id: organization.id },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        const revealedMetadata = decryptAtRest(
            String(orgRow?.encryptedPrivateMetadata || ''),
            'orgs.organization_private_metadata'
        );
        let parsedMetadata = {};
        try {
            const parsed = JSON.parse(String(revealedMetadata || '{}'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                parsedMetadata = parsed;
            }
        } catch (_error) {
            parsedMetadata = {};
        }
        assert.equal(
            Object.prototype.hasOwnProperty.call(parsedMetadata, 'adminDualControlApprovals'),
            false,
            'legacy dual-control metadata key should be removed after normalized-table writes'
        );

        console.log('PASS: admin dual-control critical action enforcement checks');
    } finally {
        process.env.ADMIN_DUAL_CONTROL_MODE = previousDualControlMode;
        process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error('FAIL: admin dual-control critical actions checks failed');
    console.error(error);
    process.exitCode = 1;
});
