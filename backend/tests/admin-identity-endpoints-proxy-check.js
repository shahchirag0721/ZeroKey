const assert = require('node:assert/strict');
const http = require('node:http');
const { mock } = require('node:test');
require('../lib/disposableTestDatabase').assertDisposableSqliteTarget();

const probeRequests = [];
const providerTransport = mock.method(require('../lib/publicHttpsRequest'), 'requestPublicHttps', async (url, options) => {
    probeRequests.push({ url: String(url), method: options.method });
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ Resources: [], totalResults: 0 }), text: async () => '{"Resources":[],"totalResults":0}' };
});

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const { encryptEmail, hashEmailLookup } = require('../lib/security');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../lib/secretHash');
const { createCsrfToken, createSessionToken, hashSessionToken } = require('../lib/session');
const { storeStepUpGrant } = require('../middleware/stepUp');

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
                        // Keep text response for debug.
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
    const email = `admin-identity-endpoints-${label}-${suffix}@example.com`;
    const deviceId = `admin-identity-endpoints-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminIdentityEndpointsPassword!${label}-${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-IDENTITY-ENDPOINTS-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Identity Endpoints ${label} Device`,
        },
    });

    const session = await prisma.userSession.create({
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
        sessionId: session.id,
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

    const scimEndpoint = 'https://idp.example.test/scim/v2';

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
        const organization = await prisma.organization.create({
            data: {
                name: `Admin Identity Endpoints Org ${suffix}`,
                slug: `admin-identity-endpoints-org-${suffix}`.slice(0, 80),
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

        const managerReadIdentity = await request(`/api/admin/organizations/${fixture.organizationId}/identity`, {
            method: 'GET',
            headers: managerActor.readHeaders,
        });
        assert.equal(managerReadIdentity.status, 200, 'manager should read identity settings');

        const managerWriteIdentity = await request(`/api/admin/organizations/${fixture.organizationId}/identity`, {
            method: 'PUT',
            headers: managerActor.writeHeaders,
            body: {
                settings: {
                    ssoEnabled: true,
                },
            },
        });
        assert.equal(managerWriteIdentity.status, 403, 'manager must not write identity settings');
        assert.equal(String(managerWriteIdentity.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerWriteIdentity = await request(`/api/admin/organizations/${fixture.organizationId}/identity`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                settings: {
                    ssoEnabled: true,
                    ssoProtocol: 'saml',
                    ssoEntryPoint: 'https://idp.example.com/sso',
                    verifiedDomains: ['example.com'],
                    scimEnabled: true,
                    scimBaseUrl: scimEndpoint,
                    scimProviderPreset: 'generic_scim',
                    scimAttributeMapping: {
                        userName: 'userName',
                        email: 'emails[0].value',
                        firstName: 'name.givenName',
                        lastName: 'name.familyName',
                    },
                },
            },
        });
        assert.equal(ownerWriteIdentity.status, 200, 'owner should update identity settings');
        assert.equal(Boolean(ownerWriteIdentity.body?.settings?.ssoEnabled), true, 'sso should be enabled');
        assert.equal(Boolean(ownerWriteIdentity.body?.settings?.scimEnabled), true, 'scim should be enabled');
        assert.equal(String(ownerWriteIdentity.body?.settings?.scimBaseUrl || ''), scimEndpoint);

        const ownerReadIdentity = await request(`/api/admin/organizations/${fixture.organizationId}/identity`, {
            method: 'GET',
            headers: ownerActor.readHeaders,
        });
        assert.equal(ownerReadIdentity.status, 200, 'owner should read identity settings');
        assert.equal(Boolean(ownerReadIdentity.body?.settings?.scimEnabled), true);

        const managerScimSyncBlocked = await request(`/api/admin/organizations/${fixture.organizationId}/scim/sync`, {
            method: 'POST',
            headers: managerActor.writeHeaders,
            body: {
                syncedMembers: 3,
                syncedGroups: 1,
                failedMembers: 0,
            },
        });
        assert.equal(managerScimSyncBlocked.status, 403, 'manager must not trigger scim sync');
        assert.equal(String(managerScimSyncBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerScimSync = await request(`/api/admin/organizations/${fixture.organizationId}/scim/sync`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                syncedMembers: 3,
                syncedGroups: 1,
                failedMembers: 0,
            },
        });
        assert.equal(ownerScimSync.status, 200, 'owner should trigger scim sync');
        assert.equal(String(ownerScimSync.body?.sync?.provider || ''), 'scim');

        const managerIdentityTestBlocked = await request(`/api/admin/organizations/${fixture.organizationId}/identity/test`, {
            method: 'POST',
            headers: managerActor.writeHeaders,
            body: {
                provider: 'scim',
                endpoint: scimEndpoint,
                method: 'GET',
                providerPreset: 'generic_scim',
            },
        });
        assert.equal(managerIdentityTestBlocked.status, 403, 'manager must not run identity provider test');
        assert.equal(String(managerIdentityTestBlocked.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerWithoutGrant = await request(`/api/admin/organizations/${fixture.organizationId}/identity/test`, {
            method: 'POST', headers: ownerActor.writeHeaders, body: { provider: 'scim', endpoint: scimEndpoint },
        });
        assert.equal(ownerWithoutGrant.status, 403, 'the provider test requires an action-specific grant');
        assert.equal(ownerWithoutGrant.body?.stepUpRequired, true);
        assert.equal(await prisma.$transaction(tx => storeStepUpGrant(tx, ownerActor.userId, ownerActor.sessionId, 'org_policy_update', 'totp')), true);
        const ownerIdentityTest = await request(`/api/admin/organizations/${fixture.organizationId}/identity/test`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                provider: 'scim',
                endpoint: scimEndpoint,
                method: 'GET',
                providerPreset: 'generic_scim',
                timeoutMs: 5000,
            },
        });
        assert.equal(ownerIdentityTest.status, 200, 'owner should run identity provider test');
        assert.equal(String(ownerIdentityTest.body?.provider || ''), 'scim');
        assert.equal(String(ownerIdentityTest.body?.status || ''), 'success');
        assert.ok(probeRequests.some(({ url, method }) => url === scimEndpoint && method === 'GET'),
            'provider test should request the saved HTTPS endpoint');

        console.log('PASS: admin identity endpoints proxy checks');
    } finally {
        await cleanupFixture(fixture);
        await new Promise((resolve) => server.close(resolve));
        providerTransport.mock.restore();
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
        // Ignore disconnect failure during teardown.
    }
});
