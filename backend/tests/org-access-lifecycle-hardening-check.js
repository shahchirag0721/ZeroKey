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

function makeInviteTokenHash() {
    const token = crypto.randomBytes(32).toString('base64url');
    return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

async function seedUserWithSession(suffix, label) {
    const email = `org-lifecycle-${label}-${suffix}@example.com`;
    const deviceId = `org-lifecycle-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgLifecyclePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-LIFECYCLE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Lifecycle ${label} Device`,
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
        email,
        sessionToken,
        csrfToken,
        deviceId,
        headers: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function seedOrganization(suffix, slugPrefix, ownerUserId) {
    return prisma.organization.create({
        data: {
            name: `Org Lifecycle ${slugPrefix} ${suffix}`,
            slug: `${slugPrefix}-${suffix}`.slice(0, 80),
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

async function seedPendingInvite(organizationId, createdByMemberId, email, role = 'member') {
    return prisma.organizationInvite.create({
        data: {
            organizationId,
            email: encryptEmail(email),
            emailLookupHash: hashEmailLookup(email),
            role,
            inviteTokenHash: makeInviteTokenHash(),
            scopeJson: JSON.stringify({ groupIds: [], vaultAssignments: [] }),
            status: 'pending',
            expiresAt: new Date(Date.now() + (2 * 60 * 60 * 1000)),
            createdByMemberId,
        },
    });
}

async function runInviteCancelOwnershipScenario(suffix, entities) {
    const adminActor = await seedUserWithSession(suffix, 'admin-actor');
    const managerActor = await seedUserWithSession(suffix, 'manager-actor');
    const org = await seedOrganization(suffix, 'invite-cancel-org', adminActor.userId);

    entities.userIds.push(adminActor.userId, managerActor.userId);
    entities.organizationIds.push(org.id);

    const adminMember = await seedMembership(org.id, adminActor.userId, 'admin');
    const managerMember = await seedMembership(org.id, managerActor.userId, 'manager');

    const adminCreatedInvite = await seedPendingInvite(
        org.id,
        adminMember.id,
        `target-admin-created-${suffix}@example.com`,
        'member'
    );

    const managerCancelForeignInvite = await request(
        `/api/orgs/${org.id}/invites/${adminCreatedInvite.id}/cancel`,
        {
            method: 'POST',
            headers: managerActor.headers,
        }
    );
    assert.equal(managerCancelForeignInvite.status, 403, 'manager must not cancel invite created by another actor');
    assert.equal(
        String(managerCancelForeignInvite.body?.code || ''),
        'ORG_FORBIDDEN',
        'manager foreign cancel must return ORG_FORBIDDEN'
    );

    const adminCancelInvite = await request(
        `/api/orgs/${org.id}/invites/${adminCreatedInvite.id}/cancel`,
        {
            method: 'POST',
            headers: adminActor.headers,
        }
    );
    assert.equal(adminCancelInvite.status, 200, 'admin should cancel pending invite');
    assert.equal(String(adminCancelInvite.body?.status || ''), 'revoked', 'cancel should mark invite revoked');

    const managerCreatedInvite = await seedPendingInvite(
        org.id,
        managerMember.id,
        `target-manager-created-${suffix}@example.com`,
        'member'
    );

    const managerCancelOwnInvite = await request(
        `/api/orgs/${org.id}/invites/${managerCreatedInvite.id}/cancel`,
        {
            method: 'POST',
            headers: managerActor.headers,
        }
    );
    assert.equal(managerCancelOwnInvite.status, 200, 'manager should cancel own invite');
    assert.equal(String(managerCancelOwnInvite.body?.status || ''), 'revoked', 'own invite cancel should set revoked');
}

async function runMemberStatusGuardScenario(suffix, entities) {
    const ownerActor = await seedUserWithSession(suffix, 'owner-status');
    const adminActor = await seedUserWithSession(suffix, 'admin-status');
    const memberActor = await seedUserWithSession(suffix, 'member-status');
    const org = await seedOrganization(suffix, 'member-status-org', ownerActor.userId);

    entities.userIds.push(ownerActor.userId, adminActor.userId, memberActor.userId);
    entities.organizationIds.push(org.id);

    const ownerMember = await seedMembership(org.id, ownerActor.userId, 'owner');
    const adminMember = await seedMembership(org.id, adminActor.userId, 'admin');
    const memberRecord = await seedMembership(org.id, memberActor.userId, 'member');
    await grantFixtureActions(prisma, ownerActor, 'org_member_status_update');
    await grantFixtureActions(prisma, adminActor, 'org_member_status_update');

    const adminSuspendOwner = await request(
        `/api/orgs/${org.id}/members/${ownerMember.id}/status`,
        {
            method: 'PUT',
            headers: adminActor.headers,
            body: { status: 'suspended' },
        }
    );
    assert.equal(adminSuspendOwner.status, 403, 'admin must not suspend owner membership');
    assert.equal(String(adminSuspendOwner.body?.code || ''), 'ORG_FORBIDDEN', 'owner status protection should return ORG_FORBIDDEN');

    const ownerSelfSuspend = await request(
        `/api/orgs/${org.id}/members/${ownerMember.id}/status`,
        {
            method: 'PUT',
            headers: ownerActor.headers,
            body: { status: 'suspended' },
        }
    );
    assert.equal(ownerSelfSuspend.status, 409, 'owner self status change must be blocked');
    assert.equal(
        String(ownerSelfSuspend.body?.code || ''),
        'ORG_STATUS_SELF_CHANGE_BLOCKED',
        'self suspend should return ORG_STATUS_SELF_CHANGE_BLOCKED'
    );

    const adminSuspendMember = await request(
        `/api/orgs/${org.id}/members/${memberRecord.id}/status`,
        {
            method: 'PUT',
            headers: adminActor.headers,
            body: { status: 'suspended' },
        }
    );
    assert.equal(adminSuspendMember.status, 200, 'admin should suspend regular member');
    assert.equal(String(adminSuspendMember.body?.status || ''), 'suspended', 'member status should be suspended');

    const adminReactivateMember = await request(
        `/api/orgs/${org.id}/members/${memberRecord.id}/status`,
        {
            method: 'PUT',
            headers: adminActor.headers,
            body: { status: 'active' },
        }
    );
    assert.equal(adminReactivateMember.status, 200, 'admin should reactivate suspended member');
    assert.equal(String(adminReactivateMember.body?.status || ''), 'active', 'member status should be active after reactivate');

    // Keep references used to avoid linter complaints.
    assert.ok(adminMember.id.length > 0);
}

async function runSelfLeaveGuardScenario(suffix, entities) {
    const ownerPrimary = await seedUserWithSession(suffix, 'owner-leave-primary');
    const ownerSecondary = await seedUserWithSession(suffix, 'owner-leave-secondary');
    const org = await seedOrganization(suffix, 'leave-guard-org', ownerPrimary.userId);

    entities.userIds.push(ownerPrimary.userId, ownerSecondary.userId);
    entities.organizationIds.push(org.id);

    const primaryMembership = await seedMembership(org.id, ownerPrimary.userId, 'owner');
    await grantFixtureActions(prisma, ownerPrimary, 'org_member_offboard');

    const lastOwnerLeave = await request(`/api/orgs/${org.id}/members/leave`, {
        method: 'POST',
        headers: ownerPrimary.headers,
        body: {
            reason: 'member_self_leave',
            rotateAffectedVaults: true,
        },
    });
    assert.equal(lastOwnerLeave.status, 409, 'last active owner must not leave organization');
    assert.equal(String(lastOwnerLeave.body?.code || ''), 'ORG_LAST_OWNER', 'last owner leave should return ORG_LAST_OWNER');

    await seedMembership(org.id, ownerSecondary.userId, 'owner');

    const nonLastOwnerLeave = await request(`/api/orgs/${org.id}/members/leave`, {
        method: 'POST',
        headers: ownerPrimary.headers,
        body: {
            reason: 'member_self_leave',
            rotateAffectedVaults: true,
        },
    });
    assert.equal(nonLastOwnerLeave.status, 200, 'owner should leave successfully when another active owner exists');
    assert.equal(String(nonLastOwnerLeave.body?.status || ''), 'removed', 'successful leave should remove membership');

    const updatedMembership = await prisma.organizationMember.findUnique({
        where: { id: primaryMembership.id },
        select: { status: true },
    });
    assert.equal(String(updatedMembership?.status || ''), 'removed', 'primary owner membership should be removed after leave');
}

async function cleanupEntities(entities) {
    if (Array.isArray(entities.organizationIds) && entities.organizationIds.length > 0) {
        await prisma.organization.deleteMany({
            where: {
                id: {
                    in: entities.organizationIds.filter(Boolean),
                },
            },
        }).catch(() => null);
    }

    if (Array.isArray(entities.userIds) && entities.userIds.length > 0) {
        await prisma.user.deleteMany({
            where: {
                id: {
                    in: entities.userIds.filter(Boolean),
                },
            },
        }).catch(() => null);
    }
}

async function run() {
    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    const entities = {
        userIds: [],
        organizationIds: [],
    };

    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        await runInviteCancelOwnershipScenario(suffix, entities);
        await runMemberStatusGuardScenario(suffix, entities);
        await runSelfLeaveGuardScenario(suffix, entities);
        console.log('PASS: organization access lifecycle hardening checks');
    } finally {
        await cleanupEntities(entities);
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failures during test teardown.
    }
});
