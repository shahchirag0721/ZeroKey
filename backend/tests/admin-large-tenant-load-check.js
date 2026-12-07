const assert = require('node:assert/strict');
require('../lib/disposableTestDatabase').assertDisposableSqliteTarget();
const crypto = require('node:crypto');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const adminPersonaStore = require('../admin/adminPersonaStore');
const { encryptEmail, hashEmailLookup } = require('../lib/security');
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

function readBoundedInt(envName, fallback, min, max) {
    const parsed = Number.parseInt(String(process.env[envName] || ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function chunkRows(rows, chunkSize = 200) {
    const chunks = [];
    for (let index = 0; index < rows.length; index += chunkSize) {
        chunks.push(rows.slice(index, index + chunkSize));
    }
    return chunks;
}

async function createManyInChunks(model, rows, chunkSize = 200) {
    for (const chunk of chunkRows(rows, chunkSize)) {
        if (chunk.length > 0) {
            await model.createMany({ data: chunk });
        }
    }
}

async function deleteUsersInChunks(userIds) {
    for (const chunk of chunkRows(userIds.filter(Boolean), 200)) {
        await prisma.user.deleteMany({
            where: {
                id: {
                    in: chunk,
                },
            },
        }).catch(() => null);
    }
}

async function seedOwnerWithSession(suffix) {
    const email = `admin-large-tenant-owner-${suffix}@example.com`;
    const deviceId = `admin-large-tenant-owner-device-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: `admin-large-tenant-password-hash-${suffix}`,
            recoveryHash: `admin-large-tenant-recovery-hash-${suffix}`,
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: 'Admin Large Tenant Owner Device',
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

function buildBulkUserRows(suffix, count) {
    const rows = [];
    for (let index = 0; index < count; index += 1) {
        const id = crypto.randomUUID();
        const email = `admin-large-tenant-${suffix}-${index}@example.com`;
        rows.push({
            id,
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: `admin-large-tenant-password-hash-${suffix}-${index}`,
            recoveryHash: `admin-large-tenant-recovery-hash-${suffix}-${index}`,
        });
    }
    return rows;
}

function buildBulkMemberRows(organizationId, bulkUsers, nowMs) {
    return bulkUsers.map((user, index) => {
        let role = 'member';
        if (index % 200 === 0) role = 'admin';
        else if (index % 75 === 0) role = 'manager';
        else if (index % 125 === 0) role = 'auditor';
        const oldJoinedAt = new Date(nowMs - (90 * 24 * 60 * 60 * 1000));
        const recentJoinedAt = new Date(nowMs - (7 * 24 * 60 * 60 * 1000));
        return {
            id: crypto.randomUUID(),
            organizationId,
            userId: user.id,
            role,
            status: 'active',
            joinedAt: index % 20 === 0 ? oldJoinedAt : recentJoinedAt,
            lastActiveAt: index % 20 === 0 ? null : new Date(nowMs - (index % 10) * 60 * 60 * 1000),
        };
    });
}

function buildPersonaRows(organizationId, ownerMemberId, memberRows, personaCount, nowMs) {
    const personaMatrix = [
        ['identity_admin'],
        ['auditor_admin'],
        ['billing_admin'],
        ['helpdesk_admin'],
        ['security_admin'],
        ['continuity_admin'],
    ];
    const selectedMembers = memberRows.slice(0, personaCount);
    return selectedMembers.map((member, index) => ({
        id: `adpa_load_${crypto.randomBytes(10).toString('hex')}`,
        organizationId,
        memberId: member.id,
        personasJson: JSON.stringify(personaMatrix[index % personaMatrix.length]),
        reason: `Large tenant load harness assignment ${index}`,
        assignedAt: new Date(nowMs - (index % 30) * 60 * 60 * 1000),
        assignedByMemberId: ownerMemberId,
        expiresAt: index % 13 === 0
            ? new Date(nowMs - (60 * 60 * 1000))
            : new Date(nowMs + ((index % 9) + 1) * 24 * 60 * 60 * 1000),
    }));
}

async function cleanupFixture(fixture) {
    if (!fixture) return;
    if (fixture.organizationId) {
        await prisma.$executeRawUnsafe(
            'DELETE FROM "AdminAccessReview" WHERE "organizationId" = ?',
            fixture.organizationId
        ).catch(() => null);
        await prisma.$executeRawUnsafe(
            'DELETE FROM "AdminDelegatedPersonaAssignment" WHERE "organizationId" = ?',
            fixture.organizationId
        ).catch(() => null);
        await prisma.organization.deleteMany({
            where: { id: fixture.organizationId },
        }).catch(() => null);
    }
    await deleteUsersInChunks(fixture.userIds || []);
}

async function cleanupStaleLargeTenantFixtures() {
    const staleOrganizations = await prisma.organization.findMany({
        where: {
            name: {
                startsWith: 'Admin Large Tenant Org ',
            },
        },
        select: {
            id: true,
        },
        take: 20,
    }).catch(() => []);
    for (const org of staleOrganizations) {
        await cleanupFixture({
            organizationId: org.id,
            userIds: [],
        });
    }
    await prisma.user.deleteMany({
        where: {
            passwordHash: {
                startsWith: 'admin-large-tenant-password-hash-',
            },
        },
    }).catch(() => null);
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
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = 'admin-large-tenant-export-signing-secret-v1';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID = 'admin-large-tenant-export-test-v1';

    const memberCount = readBoundedInt('ADMIN_LARGE_TENANT_MEMBER_COUNT', 300, 50, 10000);
    const personaCount = Math.min(
        memberCount - 1,
        readBoundedInt('ADMIN_LARGE_TENANT_PERSONA_COUNT', Math.min(40, memberCount - 1), 0, 10000)
    );
    const exportMemberLimit = readBoundedInt('ADMIN_LARGE_TENANT_EXPORT_MEMBER_LIMIT', 1000, 0, 10000);
    const bulkMemberCount = memberCount - 1;
    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    const timings = {};
    const userIds = [];
    let fixture = null;

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    try {
        await cleanupStaleLargeTenantFixtures();
        const seedStartedAt = Date.now();
        const ownerActor = await seedOwnerWithSession(suffix);
        userIds.push(ownerActor.userId);
        const organization = await prisma.organization.create({
            data: {
                name: `Admin Large Tenant Org ${suffix}`,
                slug: `admin-large-tenant-org-${suffix}`.slice(0, 80),
                createdByUserId: ownerActor.userId,
            },
        });
        const ownerMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: ownerActor.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(Date.now() - (180 * 24 * 60 * 60 * 1000)),
            },
        });
        fixture = {
            organizationId: organization.id,
            userIds,
        };

        const bulkUsers = buildBulkUserRows(suffix, bulkMemberCount);
        userIds.push(...bulkUsers.map((user) => user.id));
        await createManyInChunks(prisma.user, bulkUsers, 100);

        const nowMs = Date.now();
        const bulkMembers = buildBulkMemberRows(organization.id, bulkUsers, nowMs);
        await createManyInChunks(prisma.organizationMember, bulkMembers, 200);

        await adminPersonaStore.ensureAdminPersonaTables(prisma);
        const personaRows = buildPersonaRows(
            organization.id,
            ownerMembership.id,
            bulkMembers,
            personaCount,
            nowMs
        );
        await createManyInChunks(prisma.adminDelegatedPersonaAssignment, personaRows, 200);
        timings.seedMs = Date.now() - seedStartedAt;

        const listStartedAt = Date.now();
        const delegatedPersonaList = await request(`/api/admin/organizations/${organization.id}/delegated-personas`, {
            headers: ownerActor.readHeaders,
        });
        timings.delegatedPersonaListMs = Date.now() - listStartedAt;
        assert.equal(delegatedPersonaList.status, 200, 'owner should list delegated persona assignments at tenant scale');
        assert.equal(
            Array.isArray(delegatedPersonaList.body?.assignments),
            true,
            'delegated persona list should return assignments array'
        );
        assert.equal(
            delegatedPersonaList.body.assignments.length,
            memberCount,
            'delegated persona list should include every active tenant member'
        );

        const createReviewStartedAt = Date.now();
        const createReview = await request(`/api/admin/organizations/${organization.id}/access-reviews`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                title: 'Large tenant admin access review',
                reviewerMemberIds: [ownerMembership.id],
                scope: {
                    kind: 'large_tenant_admin_access_review',
                    includeDelegatedPersonas: true,
                    includePrivilegedRoles: true,
                },
            },
        });
        timings.createReviewMs = Date.now() - createReviewStartedAt;
        assert.equal(createReview.status, 201, 'owner should create large tenant access review');
        const review = createReview.body?.review || {};
        const reviewId = String(review.id || '');
        assert.ok(reviewId.length > 0, 'large tenant access review id should be returned');
        assert.equal(Number(review.summary?.snapshotCount || 0), memberCount, 'snapshot should include every active member');
        assert.equal(
            Number(review.summary?.delegatedPersonaCount || 0),
            personaCount,
            'snapshot should count every seeded delegated persona assignment'
        );
        assert.equal(
            Number(review.summary?.criticalPersonaCount || 0) > 0,
            personaCount >= 5,
            'snapshot should detect critical delegated personas when seeded'
        );
        assert.equal(
            Number(review.summary?.staleMemberCount || 0) > 0,
            true,
            'snapshot should detect stale members at tenant scale'
        );

        const detailStartedAt = Date.now();
        const reviewDetail = await request(`/api/admin/organizations/${organization.id}/access-reviews/${reviewId}`, {
            headers: ownerActor.readHeaders,
        });
        timings.detailMs = Date.now() - detailStartedAt;
        assert.equal(reviewDetail.status, 200, 'owner should read large tenant access review detail');
        assert.equal(Number(reviewDetail.body?.review?.summary?.snapshotCount || 0), memberCount);

        if (memberCount <= exportMemberLimit) {
            const exportStartedAt = Date.now();
            const signedExportResponse = await request(
                `/api/admin/organizations/${organization.id}/access-reviews/${reviewId}/export`,
                {
                    method: 'GET',
                    headers: ownerActor.readHeaders,
                }
            );
            timings.exportMs = Date.now() - exportStartedAt;
            assert.equal(signedExportResponse.status, 200, 'owner should export signed large tenant access review evidence');
            const signedExport = signedExportResponse.body?.signedExport || {};
            assert.equal(String(signedExport.kind || ''), 'zerokey-admin-access-review-export-v1');
            assert.equal(Number(signedExport.review?.summary?.snapshotCount || 0), memberCount);
            assert.equal(String(signedExport.signature?.algorithm || ''), 'hmac-sha256');
        } else {
            timings.exportSkipped = true;
        }

        const serializedApiResponses = JSON.stringify({
            delegatedPersonaList: delegatedPersonaList.body,
            createReview: createReview.body,
            reviewDetail: reviewDetail.body,
        }).toLowerCase();
        for (const forbidden of ['passwordhash', 'recoveryhash', 'sessiontokenhash', 'csrftokenhash', 'emailencrypted']) {
            assert.equal(
                serializedApiResponses.includes(forbidden),
                false,
                `large tenant admin responses must not leak ${forbidden}`
            );
        }

        console.log(`PASS: admin large tenant load checks verified memberCount=${memberCount} personaCount=${personaCount} timings=${JSON.stringify(timings)}`);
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
