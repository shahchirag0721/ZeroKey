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
                        // Keep raw body.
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
    const email = `admin-policy-endpoints-${label}-${suffix}@example.com`;
    const deviceId = `admin-policy-endpoints-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminPolicyEndpointsPassword!${label}-${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-POLICY-ENDPOINTS-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Policy Endpoints ${label} Device`,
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
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';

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

        const organization = await prisma.organization.create({
            data: {
                name: `Admin Policy Endpoints Org ${suffix}`,
                slug: `admin-policy-endpoints-org-${suffix}`.slice(0, 80),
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
            ],
        });

        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId, managerActor.userId],
        };

        const managerReadPolicy = await request(`/api/admin/organizations/${fixture.organizationId}/policies`, {
            method: 'GET',
            headers: managerActor.readHeaders,
        });
        assert.equal(managerReadPolicy.status, 200, 'manager should read policies');
        assert.equal(typeof managerReadPolicy.body?.policy, 'object');

        const managerWritePolicy = await request(`/api/admin/organizations/${fixture.organizationId}/policies`, {
            method: 'PUT',
            headers: managerActor.writeHeaders,
            body: {
                requireMfa: false,
                requireAdminPasskey: true,
                sessionTimeoutMinutes: 45,
            },
        });
        assert.equal(managerWritePolicy.status, 403, 'manager must not update policies');
        assert.equal(String(managerWritePolicy.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerWritePolicy = await request(`/api/admin/organizations/${fixture.organizationId}/policies`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                requireMfa: false,
                requireAdminPasskey: true,
                requireStepUpForExport: true,
                restrictExternalSharing: true,
                restrictQuickUnlock: true,
                requireDeviceApproval: false,
                sessionTimeoutMinutes: 40,
            },
        });
        assert.equal(ownerWritePolicy.status, 200, 'owner should update policies');
        assert.equal(Boolean(ownerWritePolicy.body?.policy?.requireMfa), false);
        assert.equal(Boolean(ownerWritePolicy.body?.policy?.requireAdminPasskey), true);
        assert.equal(Number(ownerWritePolicy.body?.policy?.sessionTimeoutMinutes || 0), 40);

        const ownerReadPolicy = await request(`/api/admin/organizations/${fixture.organizationId}/policies`, {
            method: 'GET',
            headers: ownerActor.readHeaders,
        });
        assert.equal(ownerReadPolicy.status, 200, 'owner should read updated policies');
        assert.equal(Boolean(ownerReadPolicy.body?.policy?.requireAdminPasskey), true);
        assert.equal(Boolean(ownerReadPolicy.body?.policy?.restrictExternalSharing), true);

        const managerEvaluatePolicy = await request(`/api/admin/organizations/${fixture.organizationId}/policies/evaluate`, {
            method: 'POST',
            headers: managerActor.writeHeaders,
            body: {
                action: 'ADMIN_POLICY_UPDATE',
            },
        });
        assert.equal(managerEvaluatePolicy.status, 200, 'manager should evaluate policy preflight');
        assert.equal(String(managerEvaluatePolicy.body?.action || ''), 'admin_policy_update');
        assert.equal(typeof managerEvaluatePolicy.body?.decision, 'object');

        const ownerEvaluateBilling = await request(`/api/admin/organizations/${fixture.organizationId}/policies/evaluate`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                action: 'ADMIN_BILLING_SUBSCRIPTION_UPDATE',
            },
        });
        assert.equal(ownerEvaluateBilling.status, 200, 'owner should evaluate billing policy preflight');
        assert.equal(
            String(ownerEvaluateBilling.body?.action || ''),
            'admin_billing_subscription_update'
        );

        console.log('PASS: admin policy endpoints proxy checks');
    } finally {
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect teardown failures.
    }
});
