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
const { createSessionToken, hashSessionToken } = require('../lib/session');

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

async function seedFixture(suffix) {
    const email = `admin-membership-${suffix}@example.com`;
    const deviceId = `admin-membership-device-${suffix}`;
    const sessionToken = createSessionToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier('AdminMembershipPassword!2026'),
            recoveryHash: hashRecoveryVerifier('ADMIN-MEMBERSHIP-RECOVERY-KEY'),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: 'Admin Membership Test Device',
        },
    });

    await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device.id,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: 'csrf-hash-placeholder',
            expiresAt: new Date(Date.now() + (60 * 60 * 1000)),
        },
    });

    const activeOrganization = await prisma.organization.create({
        data: {
            name: `Active Admin Org ${suffix}`,
            slug: `active-admin-org-${suffix}`,
            createdByUserId: user.id,
        },
    });

    const pendingOrganization = await prisma.organization.create({
        data: {
            name: `Pending Admin Org ${suffix}`,
            slug: `pending-admin-org-${suffix}`,
            createdByUserId: user.id,
        },
    });

    await prisma.organizationMember.create({
        data: {
            organizationId: activeOrganization.id,
            userId: user.id,
            role: 'manager',
            status: 'active',
            joinedAt: new Date(),
        },
    });

    await prisma.organizationMember.create({
        data: {
            organizationId: pendingOrganization.id,
            userId: user.id,
            role: 'admin',
            status: 'pending',
        },
    });

    return {
        userId: user.id,
        activeOrganizationId: activeOrganization.id,
        pendingOrganizationId: pendingOrganization.id,
        sessionToken,
        deviceId,
    };
}

async function cleanupFixture(fixture) {
    if (!fixture) return;

    await prisma.organization.deleteMany({
        where: {
            id: {
                in: [fixture.activeOrganizationId, fixture.pendingOrganizationId].filter(Boolean),
            },
        },
    }).catch(() => null);

    if (fixture.userId) {
        await prisma.user.delete({
            where: {
                id: fixture.userId,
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

    let fixture = null;

    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        fixture = await seedFixture(suffix);

        const authHeaders = {
            Cookie: buildCookieHeader({ zk_sid: fixture.sessionToken }),
            'x-device-id': fixture.deviceId,
        };

        const listResponse = await request('/api/admin/organizations', {
            headers: authHeaders,
        });
        assert.equal(listResponse.status, 200, 'admin organization list should return 200');
        assert.ok(Array.isArray(listResponse.body?.organizations), 'organizations payload should be an array');
        assert.equal(listResponse.body.organizations.length, 1, 'pending delegated memberships must not appear in admin list');
        assert.equal(
            String(listResponse.body.organizations[0]?.id || ''),
            fixture.activeOrganizationId,
            'only active delegated organization should be visible'
        );
        assert.equal(
            String(listResponse.body.organizations[0]?.memberStatus || ''),
            'active',
            'listed admin membership should be active'
        );

        const activeOverview = await request(`/api/admin/organizations/${fixture.activeOrganizationId}/overview`, {
            headers: authHeaders,
        });
        assert.equal(activeOverview.status, 200, 'active delegated membership should access admin overview');
        assert.equal(
            String(activeOverview.body?.roleContext?.memberStatus || ''),
            'active',
            'overview should report active membership status'
        );

        const pendingOverview = await request(`/api/admin/organizations/${fixture.pendingOrganizationId}/overview`, {
            headers: authHeaders,
        });
        assert.equal(pendingOverview.status, 403, 'pending delegated membership must be rejected');
        assert.equal(
            String(pendingOverview.body?.code || ''),
            'ORG_MEMBER_REVOKED',
            'organization session middleware must reject pending membership before Admin routing'
        );
        assert.equal(await prisma.organizationSession.count({ where: { organizationId: fixture.pendingOrganizationId } }), 0);

        console.log('PASS: admin console only accepts active delegated memberships');
    } finally {
        await cleanupFixture(fixture);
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
