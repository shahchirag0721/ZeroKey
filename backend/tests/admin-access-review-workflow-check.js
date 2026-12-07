const assert = require('node:assert/strict');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const adminAccessReviewService = require('../admin/adminAccessReviewService');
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
    const email = `admin-access-review-${label}-${suffix}@example.com`;
    const deviceId = `admin-access-review-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminAccessReviewPassword!${label}-${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-ACCESS-REVIEW-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Access Review ${label} Device`,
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
    const previousDualControlMode = process.env.ADMIN_DUAL_CONTROL_MODE;
    const previousAuditExportSigningSecret = process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET;
    const previousAuditExportSigningKeyId = process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID;
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
    process.env.ADMIN_DUAL_CONTROL_MODE = 'monitor';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = 'admin-access-review-export-signing-secret-v1';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID = 'admin-access-review-export-test-v1';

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
        const targetActor = await seedUserWithSession(suffix, 'target');
        const memberActor = await seedUserWithSession(suffix, 'member');

        const organization = await prisma.organization.create({
            data: {
                name: `Admin Access Review Org ${suffix}`,
                slug: `admin-access-review-org-${suffix}`.slice(0, 80),
                createdByUserId: ownerActor.userId,
            },
        });
        const ownerMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: ownerActor.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(Date.now() - (90 * 24 * 60 * 60 * 1000)),
            },
        });
        const managerMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: managerActor.userId,
                role: 'manager',
                status: 'active',
                joinedAt: new Date(),
            },
        });
        const targetMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: targetActor.userId,
                role: 'member',
                status: 'active',
                joinedAt: new Date(),
            },
        });
        await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: memberActor.userId,
                role: 'member',
                status: 'active',
                joinedAt: new Date(),
            },
        });

        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId, managerActor.userId, targetActor.userId, memberActor.userId],
        };

        const assignPersona = await request(
            `/api/admin/organizations/${fixture.organizationId}/delegated-personas/${targetMembership.id}`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    personas: ['identity_admin'],
                    reason: 'Temporary identity administration review target',
                    expiresAt: new Date(Date.now() + (5 * 24 * 60 * 60 * 1000)).toISOString(),
                },
            }
        );
        assert.equal(assignPersona.status, 200, 'owner should assign delegated persona before review snapshot');

        const createReview = await request(`/api/admin/organizations/${fixture.organizationId}/access-reviews`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                title: 'Quarterly privileged access review',
                reviewerMemberIds: [managerMembership.id],
                scope: {
                    kind: 'quarterly_admin_access',
                    includeDelegatedPersonas: true,
                    includePrivilegedRoles: true,
                },
            },
        });
        assert.equal(createReview.status, 201, 'owner should create admin access review');
        const review = createReview.body?.review || {};
        const reviewId = String(review.id || '');
        assert.ok(reviewId.length > 0, 'access review id should be returned');
        assert.equal(String(review.status || ''), 'open', 'new access review should start open');
        assert.equal(Number(review.summary?.snapshotCount || 0) >= 4, true, 'review snapshot should include active members');
        assert.equal(Number(review.summary?.delegatedPersonaCount || 0) >= 1, true, 'review should count delegated persona entries');
        assert.equal(Number(review.summary?.expiringPersonaCount || 0) >= 1, true, 'review should detect expiring persona entries');

        const managerList = await request(
            `/api/admin/organizations/${fixture.organizationId}/access-reviews?reviewerMemberId=${encodeURIComponent(managerMembership.id)}`,
            {
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerList.status, 200, 'manager should list reviews when scoped as reviewer');
        assert.equal(Number(managerList.body?.count || 0), 1, 'manager reviewer list should include created review');

        const memberListBlocked = await request(`/api/admin/organizations/${fixture.organizationId}/access-reviews`, {
            headers: memberActor.readHeaders,
        });
        assert.equal(memberListBlocked.status, 403, 'plain member must not read admin access reviews');
        assert.equal(String(memberListBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const managerDecision = await request(
            `/api/admin/organizations/${fixture.organizationId}/access-reviews/${reviewId}/decisions`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    memberId: targetMembership.id,
                    decision: 'revoke',
                    reason: 'Temporary identity scope should be removed after migration.',
                },
            }
        );
        assert.equal(managerDecision.status, 200, 'assigned reviewer should submit review decision');
        assert.equal(String(managerDecision.body?.decision?.decision || ''), 'revoke');
        assert.equal(String(managerDecision.body?.review?.status || ''), 'in_review');
        assert.equal(Number(managerDecision.body?.review?.summary?.decisions?.revoke || 0), 1);

        const managerCloseBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/access-reviews/${reviewId}/close`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    status: 'completed',
                },
            }
        );
        assert.equal(managerCloseBlocked.status, 403, 'manager reviewer must not close access review without write scope');
        assert.equal(String(managerCloseBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerClosePending = await request(
            `/api/admin/organizations/${fixture.organizationId}/access-reviews/${reviewId}/close`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    status: 'completed',
                },
            }
        );
        assert.equal(ownerClosePending.status, 409, 'owner must finish outstanding decisions');
        assert.equal(ownerClosePending.body?.code, 'ADMIN_ACCESS_REVIEW_DECISIONS_PENDING');

        for (const entry of review.snapshot.filter((row) => row.memberId !== targetMembership.id)) {
            const reviewer = entry.memberId === ownerMembership.id ? managerActor : ownerActor;
            const remainingDecision = await request(
                `/api/admin/organizations/${fixture.organizationId}/access-reviews/${reviewId}/decisions`,
                {
                    method: 'POST',
                    headers: reviewer.writeHeaders,
                    body: { memberId: entry.memberId, decision: 'approve', reason: 'Verified active access.' },
                }
            );
            assert.equal(remainingDecision.status, 200, 'independent reviewer should complete the remaining review decisions');
        }

        const ownerClose = await request(
            `/api/admin/organizations/${fixture.organizationId}/access-reviews/${reviewId}/close`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    status: 'completed',
                },
            }
        );
        assert.equal(ownerClose.status, 200, 'owner should close access review');
        assert.equal(String(ownerClose.body?.review?.status || ''), 'completed');
        assert.equal(ownerClose.body?.review?.summary?.pendingCount, 0);

        const ownerExport = await request(
            `/api/admin/organizations/${fixture.organizationId}/access-reviews/${reviewId}/export`,
            {
                method: 'GET',
                headers: ownerActor.readHeaders,
            }
        );
        assert.equal(ownerExport.status, 200, 'owner should export signed access review evidence');
        const signedExport = ownerExport.body?.signedExport || {};
        assert.equal(String(signedExport.kind || ''), 'zerokey-admin-access-review-export-v1');
        assert.equal(String(signedExport.organizationId || ''), fixture.organizationId);
        assert.equal(String(signedExport.reviewId || ''), reviewId);
        assert.equal(String(signedExport.review?.status || ''), 'completed');
        assert.equal(
            String(signedExport.signature?.algorithm || ''),
            'hmac-sha256',
            'access review export signature algorithm should be hmac-sha256'
        );
        assert.equal(
            String(signedExport.signature?.keyId || ''),
            'admin-access-review-export-test-v1',
            'access review export key id should match configured key id'
        );

        const ownerVerify = await request(
            `/api/admin/organizations/${fixture.organizationId}/access-reviews/export/verify`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    signedExport,
                },
            }
        );
        assert.equal(ownerVerify.status, 200, 'owner should verify access review export');
        assert.equal(Boolean(ownerVerify.body?.verification?.valid), true, 'access review export signature should verify');

        const tamperedExport = JSON.parse(JSON.stringify(signedExport));
        tamperedExport.review.summary.decisionCount = Number(tamperedExport.review.summary.decisionCount || 0) + 1;
        const tamperedVerify = await request(
            `/api/admin/organizations/${fixture.organizationId}/access-reviews/export/verify`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    signedExport: tamperedExport,
                },
            }
        );
        assert.equal(tamperedVerify.status, 200, 'tampered access review export should return structured verification');
        assert.equal(Boolean(tamperedVerify.body?.verification?.valid), false, 'tampered access review export must fail verification');

        const persistedReview = await adminAccessReviewService.findAdminAccessReviewById(
            prisma,
            fixture.organizationId,
            reviewId
        );
        assert.ok(persistedReview, 'access review should persist in normalized store');
        assert.equal(String(persistedReview?.status || ''), 'completed', 'persisted review should be completed');
        assert.equal(Number(persistedReview?.summary?.decisions?.revoke || 0), 1, 'persisted summary should preserve revoke decision');

        console.log('PASS: admin access review workflow checks');
    } finally {
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        if (previousDualControlMode === undefined) delete process.env.ADMIN_DUAL_CONTROL_MODE;
        else process.env.ADMIN_DUAL_CONTROL_MODE = previousDualControlMode;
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
