const assert = require('node:assert/strict');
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
    const email = `org-invite-notify-${label}-${suffix}@example.com`;
    const deviceId = `org-invite-notify-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgInviteNotifyPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-INVITE-NOTIFY-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Invite Notify ${label} Device`,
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
            name: `Org Invite Notify ${suffix}`,
            slug: `org-invite-notify-${suffix}`.slice(0, 80),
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

function findNotification(rows, type, entityId) {
    return rows.find((row) => (
        String(row?.type || '') === type
        && String(row?.entityId || '') === String(entityId || '')
    )) || null;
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
        const inviteeAccept = await seedUserWithSession(suffix, 'accept');
        const inviteeReject = await seedUserWithSession(suffix, 'reject');
        entities.userIds.push(owner.userId, inviteeAccept.userId, inviteeReject.userId);

        const organization = await seedOrganization(suffix, owner.userId);
        entities.organizationIds.push(organization.id);
        await seedMembership(organization.id, owner.userId, 'owner');

        const inviteAcceptRes = await request(`/api/orgs/${organization.id}/invites`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                email: inviteeAccept.email,
                role: 'member',
            },
        });
        assert.equal(inviteAcceptRes.status, 201, 'owner should create invite for accept user');
        const inviteAcceptId = String(inviteAcceptRes.body?.inviteId || '').trim();
        assert.ok(inviteAcceptId.length > 0, 'accept invite should return inviteId');
        assert.equal(
            String(inviteAcceptRes.body?.route || ''),
            '/dashboard/organization?tab=invite-revoke',
            'invite create should include invite/revoke route'
        );
        assert.ok(
            String(inviteAcceptRes.body?.acceptByIdUrl || '').includes(`acceptInviteId=${inviteAcceptId}`),
            'invite create should include accept-by-id url'
        );

        const inviteRejectRes = await request(`/api/orgs/${organization.id}/invites`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                email: inviteeReject.email,
                role: 'member',
            },
        });
        assert.equal(inviteRejectRes.status, 201, 'owner should create invite for reject user');
        const inviteRejectId = String(inviteRejectRes.body?.inviteId || '').trim();
        assert.ok(inviteRejectId.length > 0, 'reject invite should return inviteId');
        assert.ok(
            String(inviteRejectRes.body?.acceptByIdUrl || '').includes(`acceptInviteId=${inviteRejectId}`),
            'reject invite should include accept-by-id url'
        );

        const acceptUserNotifications = await request('/api/notifications?status=all&limit=24', {
            method: 'GET',
            headers: inviteeAccept.headers,
        });
        assert.equal(acceptUserNotifications.status, 200, 'invitee should read notifications');
        const acceptRows = Array.isArray(acceptUserNotifications.body?.notifications)
            ? acceptUserNotifications.body.notifications
            : [];
        const incomingAcceptNotification = findNotification(acceptRows, 'organization_invite_received', inviteAcceptId);
        assert.ok(incomingAcceptNotification, 'invitee accept user should receive invite notification');
        assert.equal(
            String(incomingAcceptNotification?.payload?.route || ''),
            '/dashboard/organization?tab=invite-revoke',
            'incoming invite notification should point to invite/revoke route'
        );
        assert.ok(
            String(incomingAcceptNotification?.payload?.acceptByIdUrl || '').includes(`acceptInviteId=${inviteAcceptId}`),
            'incoming notification should include accept-by-id url'
        );

        const rejectUserNotifications = await request('/api/notifications?status=all&limit=24', {
            method: 'GET',
            headers: inviteeReject.headers,
        });
        assert.equal(rejectUserNotifications.status, 200, 'reject user should read notifications');
        const rejectRows = Array.isArray(rejectUserNotifications.body?.notifications)
            ? rejectUserNotifications.body.notifications
            : [];
        const incomingRejectNotification = findNotification(rejectRows, 'organization_invite_received', inviteRejectId);
        assert.ok(incomingRejectNotification, 'invitee reject user should receive invite notification');

        const acceptResult = await request(`/api/orgs/invites/${inviteAcceptId}/accept`, {
            method: 'POST',
            headers: inviteeAccept.headers,
            body: {},
        });
        assert.equal(acceptResult.status, 200, 'invitee should accept invite by invite id');

        const rejectResult = await request(`/api/orgs/invites/${inviteRejectId}/reject`, {
            method: 'POST',
            headers: inviteeReject.headers,
            body: {},
        });
        assert.equal(rejectResult.status, 200, 'invitee should reject invite by invite id');

        const ownerNotifications = await request('/api/notifications?status=all&limit=50', {
            method: 'GET',
            headers: owner.headers,
        });
        assert.equal(ownerNotifications.status, 200, 'owner should read notifications');
        const ownerRows = Array.isArray(ownerNotifications.body?.notifications)
            ? ownerNotifications.body.notifications
            : [];
        const acceptedNotification = findNotification(ownerRows, 'organization_invite_accepted', inviteAcceptId);
        assert.ok(acceptedNotification, 'owner should receive accepted notification');
        const rejectedNotification = findNotification(ownerRows, 'organization_invite_rejected', inviteRejectId);
        assert.ok(rejectedNotification, 'owner should receive rejected notification');

        console.log('PASS: organization invite notification flow checks');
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
});
