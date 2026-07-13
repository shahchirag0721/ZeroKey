const assert = require('node:assert/strict');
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

async function seedUserWithSession(suffix, options = {}) {
    const email = `admin-policy-${suffix}@example.com`;
    const deviceId = `admin-policy-device-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();
    const initialStepUpAt = options.stepUpAt || null;
    const initialStepUpMethod = options.stepUpMethod || null;

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminPolicyPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-POLICY-RECOVERY-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Policy Device ${suffix}`,
        },
    });

    const session = await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device.id,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt: new Date(Date.now() + (60 * 60 * 1000)),
            stepUpAt: initialStepUpAt,
            stepUpMethod: initialStepUpMethod,
        },
        select: {
            id: true,
        },
    });

    return {
        userId: user.id,
        sessionId: session.id,
        sessionDeviceId: device.id,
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
    const previousPolicyMode = process.env.ADMIN_ENDPOINT_POLICY_MODE;
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'enforce';
    process.env.ADMIN_STEP_UP_MODE = 'monitor';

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
        const ownerActor = await seedUserWithSession(suffix, {
            stepUpAt: new Date(),
            stepUpMethod: 'totp',
        });
        const organization = await prisma.organization.create({
            data: {
                name: `Admin Policy Org ${suffix}`,
                slug: `admin-policy-org-${suffix}`.slice(0, 80),
                createdByUserId: ownerActor.userId,
            },
        });
        const ownerMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: ownerActor.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
        });
        await prisma.organizationPolicy.upsert({
            where: { organizationId: organization.id },
            update: {
                requireMfa: true,
                requireAdminPasskey: true,
                requireDeviceApproval: false,
                updatedByMemberId: ownerMembership.id,
            },
            create: {
                organizationId: organization.id,
                requireMfa: true,
                requireAdminPasskey: true,
                requireStepUpForExport: true,
                restrictExternalSharing: false,
                restrictQuickUnlock: true,
                sessionTimeoutMinutes: 30,
                requireDeviceApproval: false,
                updatedByMemberId: ownerMembership.id,
            },
        });

        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId],
        };

        const blockedByPasskeyPolicy = await request(`/api/admin/organizations/${organization.id}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                subscription: {
                    planId: 'enterprise',
                    seatLimit: 50,
                    status: 'active',
                },
            },
        });
        assert.equal(blockedByPasskeyPolicy.status, 403, 'passkey policy should block owner write when step-up is not passkey');
        assert.equal(
            String(blockedByPasskeyPolicy.body?.code || ''),
            'ADMIN_POLICY_REQUIRE_ADMIN_PASSKEY',
            'policy block code should indicate passkey requirement'
        );
        assert.equal(
            String(blockedByPasskeyPolicy.body?.action || ''),
            'admin_billing_subscription_update',
            'policy block response should include resolved action id'
        );

        await prisma.userSession.update({
            where: { id: ownerActor.sessionId },
            data: {
                stepUpAt: new Date(),
                stepUpMethod: 'passkey',
            },
        });

        const allowedWithPasskey = await request(`/api/admin/organizations/${organization.id}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                subscription: {
                    planId: 'enterprise',
                    seatLimit: 60,
                    status: 'active',
                },
            },
        });
        assert.equal(allowedWithPasskey.status, 200, 'passkey policy should allow write with passkey step-up');

        await prisma.organizationPolicy.update({
            where: { organizationId: organization.id },
            data: {
                requireMfa: true,
                requireAdminPasskey: false,
                updatedByMemberId: ownerMembership.id,
            },
        });
        await prisma.userSession.update({
            where: { id: ownerActor.sessionId },
            data: {
                stepUpAt: null,
                stepUpMethod: null,
            },
        });

        const blockedByMfaPolicy = await request(`/api/admin/organizations/${organization.id}/billing/invoices`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                amountDueCents: 12345,
                status: 'open',
                notes: 'MFA policy block check',
            },
        });
        assert.equal(blockedByMfaPolicy.status, 403, 'mfa policy should block write when no fresh step-up exists');
        assert.equal(
            String(blockedByMfaPolicy.body?.code || ''),
            'ADMIN_POLICY_REQUIRE_MFA',
            'policy block code should indicate MFA requirement'
        );

        await prisma.userSession.update({
            where: { id: ownerActor.sessionId },
            data: {
                stepUpAt: new Date(),
                stepUpMethod: 'totp',
            },
        });
        const allowedWithMfa = await request(`/api/admin/organizations/${organization.id}/billing/invoices`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                amountDueCents: 12345,
                status: 'open',
                notes: 'MFA policy allow check',
            },
        });
        assert.equal(allowedWithMfa.status, 201, 'mfa policy should allow write with fresh MFA step-up');

        await prisma.organizationPolicy.update({
            where: { organizationId: organization.id },
            data: {
                requireMfa: false,
                requireAdminPasskey: false,
                requireDeviceApproval: true,
                updatedByMemberId: ownerMembership.id,
            },
        });
        await prisma.activityEvent.create({
            data: {
                userId: ownerActor.userId,
                category: 'security',
                action: 'device_marked_untrusted',
                status: 'warning',
                targetType: 'session',
                targetId: ownerActor.sessionDeviceId,
                createdAt: new Date(Date.now() + 1000),
            },
        });

        const blockedByUntrustedDevice = await request(`/api/admin/organizations/${organization.id}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                subscription: {
                    planId: 'enterprise',
                    seatLimit: 65,
                    status: 'active',
                },
            },
        });
        assert.equal(blockedByUntrustedDevice.status, 403, 'device-approval policy should block untrusted device');
        assert.equal(
            String(blockedByUntrustedDevice.body?.code || ''),
            'ADMIN_POLICY_REQUIRE_TRUSTED_DEVICE',
            'device-approval policy block must expose trusted-device code'
        );

        await prisma.activityEvent.create({
            data: {
                userId: ownerActor.userId,
                category: 'security',
                action: 'device_marked_trusted',
                status: 'success',
                targetType: 'session',
                targetId: ownerActor.sessionDeviceId,
                createdAt: new Date(Date.now() + 2000),
            },
        });

        const allowedOnTrustedDevice = await request(`/api/admin/organizations/${organization.id}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                subscription: {
                    planId: 'enterprise',
                    seatLimit: 70,
                    status: 'active',
                },
            },
        });
        assert.equal(allowedOnTrustedDevice.status, 200, 'device-approval policy should allow trusted device');

        console.log('PASS: admin endpoint-level policy enforcement checks');
    } finally {
        process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
    }
}

run().catch((error) => {
    console.error('FAIL: admin endpoint-level policy enforcement checks failed');
    console.error(error);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failures during teardown.
    }
});
