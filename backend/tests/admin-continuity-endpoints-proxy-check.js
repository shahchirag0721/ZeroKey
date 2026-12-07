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
                        // Keep raw text response.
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
    const email = `admin-continuity-endpoints-${label}-${suffix}@example.com`;
    const deviceId = `admin-continuity-endpoints-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminContinuityEndpointsPassword!${label}-${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-CONTINUITY-ENDPOINTS-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Continuity Endpoints ${label} Device`,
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
        await grantFixtureActions(prisma, ownerActor, 'org_continuity_update');
        const organization = await prisma.organization.create({
            data: {
                name: `Admin Continuity Endpoints Org ${suffix}`,
                slug: `admin-continuity-endpoints-org-${suffix}`.slice(0, 80),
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

        const managerReadContinuity = await request(
            `/api/admin/organizations/${fixture.organizationId}/continuity?includeArchived=true`,
            {
                method: 'GET',
                headers: managerActor.readHeaders,
            }
        );
        assert.equal(managerReadContinuity.status, 200, 'manager should read continuity packages');
        assert.equal(Array.isArray(managerReadContinuity.body?.packages), true);

        const managerCreateBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/continuity/packages`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    policyType: 'custom',
                    status: 'pending',
                    packageCiphertext: Buffer.from('manager-continuity-package-test-ciphertext', 'utf8').toString('base64'),
                },
            }
        );
        assert.equal(managerCreateBlocked.status, 403, 'manager must not create continuity package via admin route');
        assert.equal(String(managerCreateBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerCreateContinuityPackage = await request(
            `/api/admin/organizations/${fixture.organizationId}/continuity/packages`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    policyType: 'custom',
                    status: 'pending',
                    packageCiphertext: Buffer.from('owner-continuity-package-test-ciphertext', 'utf8').toString('base64'),
                },
            }
        );
        assert.equal(ownerCreateContinuityPackage.status, 201, 'owner should create continuity package via admin route');
        const createdPackageId = String(ownerCreateContinuityPackage.body?.id || '').trim();
        assert.ok(createdPackageId.length > 0, 'created continuity package id must be returned');

        const managerStatusBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/continuity/packages/${encodeURIComponent(createdPackageId)}/status`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: {
                    status: 'active',
                },
            }
        );
        assert.equal(managerStatusBlocked.status, 403, 'manager must not update continuity package status');
        assert.equal(String(managerStatusBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerStatusUpdated = await request(
            `/api/admin/organizations/${fixture.organizationId}/continuity/packages/${encodeURIComponent(createdPackageId)}/status`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: {
                    status: 'active',
                },
            }
        );
        assert.equal(ownerStatusUpdated.status, 200, 'owner should update continuity package status');
        assert.equal(String(ownerStatusUpdated.body?.status || ''), 'active');

        const managerBreakGlassTestBlocked = await request(
            `/api/admin/organizations/${fixture.organizationId}/break-glass/test`,
            {
                method: 'POST',
                headers: managerActor.writeHeaders,
                body: { minRequired: 2 },
            }
        );
        assert.equal(managerBreakGlassTestBlocked.status, 403, 'manager must not run break-glass test');
        assert.equal(String(managerBreakGlassTestBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerBreakGlassTestBeforeSetup = await request(
            `/api/admin/organizations/${fixture.organizationId}/break-glass/test`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: { minRequired: 2 },
            }
        );
        assert.equal(ownerBreakGlassTestBeforeSetup.status, 200, 'owner should run break-glass test');
        assert.equal(Boolean(ownerBreakGlassTestBeforeSetup.body?.passed), false);
        assert.equal(Number(ownerBreakGlassTestBeforeSetup.body?.coverage?.actual || 0), 0);

        const ownerIdentityUpdate = await request(
            `/api/admin/organizations/${fixture.organizationId}/identity`,
            {
                method: 'PUT',
                headers: ownerActor.writeHeaders,
                body: {
                    settings: {
                        breakGlassAccounts: ['break-glass-owner-1@example.com', 'break-glass-owner-2@example.com'],
                    },
                },
            }
        );
        assert.equal(ownerIdentityUpdate.status, 200, 'owner should update identity break-glass accounts');
        assert.equal(Array.isArray(ownerIdentityUpdate.body?.settings?.breakGlassAccounts), true);
        assert.equal(ownerIdentityUpdate.body.settings.breakGlassAccounts.length, 2);

        const ownerBreakGlassTestAfterSetup = await request(
            `/api/admin/organizations/${fixture.organizationId}/break-glass/test`,
            {
                method: 'POST',
                headers: ownerActor.writeHeaders,
                body: { minRequired: 2 },
            }
        );
        assert.equal(ownerBreakGlassTestAfterSetup.status, 200, 'owner should run break-glass test after setup');
        assert.equal(Boolean(ownerBreakGlassTestAfterSetup.body?.passed), true);
        assert.equal(String(ownerBreakGlassTestAfterSetup.body?.status || ''), 'pass');
        assert.equal(Number(ownerBreakGlassTestAfterSetup.body?.coverage?.actual || 0), 2);

        console.log('PASS: admin continuity endpoints proxy checks');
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
        // Ignore disconnect failures during teardown.
    }
});
