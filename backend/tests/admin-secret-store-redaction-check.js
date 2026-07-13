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
const { redactAdminSensitivePayload, collectAdminSensitiveKeyPaths } = require('../admin/adminRedaction');
const {
    ADMIN_SECRET_REFERENCE_TABLE_NAME,
    ADMIN_SECRET_STORE_METADATA_KEY,
} = require('../admin/adminSecretStore');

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
                        // Keep raw text body.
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
    const email = `admin-secret-store-${label}-${suffix}@example.com`;
    const deviceId = `admin-secret-store-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminSecretStorePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-SECRET-STORE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Secret Store ${label} Device`,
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
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousDualControlMode = process.env.ADMIN_DUAL_CONTROL_MODE;
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_DUAL_CONTROL_MODE = 'off';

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
                name: `Admin Secret Store Org ${suffix}`,
                slug: `admin-secret-store-org-${suffix}`.slice(0, 80),
                createdByUserId: ownerActor.userId,
            },
        });

        await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: ownerActor.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
        });
        await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: managerActor.userId,
                role: 'manager',
                status: 'active',
                joinedAt: new Date(),
            },
        });

        fixture = {
            organizationId: organization.id,
            userIds: [ownerActor.userId, managerActor.userId],
        };

        const managerWriteDenied = await request(`/api/admin/organizations/${organization.id}/secrets`, {
            method: 'POST',
            headers: managerActor.writeHeaders,
            body: {
                purpose: 'scim_token',
                secret: 'manager-should-not-write-this-secret',
            },
        });
        assert.equal(managerWriteDenied.status, 403, 'manager should not write admin secret references');
        assert.equal(String(managerWriteDenied.body?.code || ''), 'ADMIN_FORBIDDEN');

        const firstSecret = 'scim-super-secret-token-0001';
        const createSecret = await request(`/api/admin/organizations/${organization.id}/secrets`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                purpose: 'scim_token',
                secret: firstSecret,
                keyId: 'kms-key-01',
            },
        });
        assert.equal(createSecret.status, 201, 'owner should create secret reference');
        assert.equal(String(createSecret.body?.replacedSecretId || ''), '', 'new secret should not replace existing one');
        assert.equal(String(createSecret.body?.secretReference?.purpose || ''), 'scim_token');
        assert.equal(Number(createSecret.body?.secretReference?.version || 0), 1);
        assert.equal(
            String(createSecret.body?.secretReference?.maskedPreview || '').endsWith(firstSecret.slice(-4)),
            true,
            'masked preview should keep last 4 chars'
        );
        assert.equal(
            String(JSON.stringify(createSecret.body || {})).includes(firstSecret),
            false,
            'create secret response must not include plaintext secret'
        );
        const secretId = String(createSecret.body?.secretReference?.id || '').trim();
        assert.ok(secretId, 'secret reference id should exist');
        assert.deepEqual(collectAdminSensitiveKeyPaths(createSecret.body), [], 'secret create response should not expose sensitive keys');

        const rotateSecretValue = 'scim-super-secret-token-0002';
        const rotateSecret = await request(`/api/admin/organizations/${organization.id}/secrets`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                purpose: 'scim_token',
                secret: rotateSecretValue,
                keyId: 'kms-key-02',
            },
        });
        assert.equal(rotateSecret.status, 200, 'owner should rotate existing secret reference');
        assert.equal(String(rotateSecret.body?.replacedSecretId || ''), secretId, 'rotation should point to replaced secret id');
        assert.equal(Number(rotateSecret.body?.secretReference?.version || 0), 2, 'version should increment on rotation');
        assert.equal(
            String(JSON.stringify(rotateSecret.body || {})).includes(rotateSecretValue),
            false,
            'rotate response must not include plaintext secret'
        );

        const listActive = await request(`/api/admin/organizations/${organization.id}/secrets`, {
            headers: ownerActor.readHeaders,
        });
        assert.equal(listActive.status, 200, 'owner should list secret references');
        assert.equal(Array.isArray(listActive.body?.secrets), true);
        assert.equal(listActive.body.secrets.length, 1, 'single active secret reference expected');
        assert.equal(String(listActive.body.secrets[0]?.id || ''), secretId);
        assert.equal(Number(listActive.body.secrets[0]?.version || 0), 2);
        assert.deepEqual(collectAdminSensitiveKeyPaths(listActive.body), [], 'secret list response should not expose sensitive keys');

        const revokeSecret = await request(`/api/admin/organizations/${organization.id}/secrets/${secretId}`, {
            method: 'DELETE',
            headers: ownerActor.writeHeaders,
        });
        assert.equal(revokeSecret.status, 200, 'owner should revoke secret reference');
        assert.equal(Boolean(revokeSecret.body?.revoked), true);
        assert.ok(String(revokeSecret.body?.secretReference?.revokedAt || '').length > 0, 'revokedAt should be set');
        assert.deepEqual(collectAdminSensitiveKeyPaths(revokeSecret.body), [], 'secret revoke response should not expose sensitive keys');

        const listAfterRevoke = await request(`/api/admin/organizations/${organization.id}/secrets`, {
            headers: ownerActor.readHeaders,
        });
        assert.equal(listAfterRevoke.status, 200);
        assert.equal(Array.isArray(listAfterRevoke.body?.secrets), true);
        assert.equal(listAfterRevoke.body.secrets.length, 0, 'revoked secret should be hidden from active list');

        const listIncludingRevoked = await request(`/api/admin/organizations/${organization.id}/secrets?includeRevoked=true`, {
            headers: ownerActor.readHeaders,
        });
        assert.equal(listIncludingRevoked.status, 200);
        assert.equal(listIncludingRevoked.body.secrets.length, 1, 'includeRevoked should show revoked record');
        assert.ok(String(listIncludingRevoked.body.secrets[0]?.revokedAt || '').length > 0);

        const orgRow = await prisma.organization.findUnique({
            where: { id: organization.id },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        const rawMetadata = String(orgRow?.encryptedPrivateMetadata || '');
        assert.equal(rawMetadata.includes(firstSecret), false, 'encrypted metadata should not contain first plaintext secret');
        assert.equal(rawMetadata.includes(rotateSecretValue), false, 'encrypted metadata should not contain rotated plaintext secret');
        const persistedSecretRows = await prisma.$queryRawUnsafe(
            `SELECT "id", "purpose", "version", "revokedAt" FROM "${ADMIN_SECRET_REFERENCE_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "createdAt" DESC, "id" DESC`,
            organization.id
        );
        assert.equal(Array.isArray(persistedSecretRows), true, 'normalized admin secret rows should be queryable');
        assert.equal(persistedSecretRows.length >= 1, true, 'expected normalized admin secret rows');
        assert.equal(String(persistedSecretRows[0]?.id || ''), secretId, 'normalized secret id should match API response');
        assert.equal(String(persistedSecretRows[0]?.purpose || ''), 'scim_token');
        assert.equal(
            persistedSecretRows.some((row) => String(row?.revokedAt || '').trim().length > 0),
            true,
            'normalized store should persist revoke timestamps'
        );

        const decryptedMetadata = decryptAtRest(rawMetadata, 'orgs.organization_private_metadata');
        let parsedMetadata = {};
        try {
            const parsed = JSON.parse(String(decryptedMetadata || '{}'));
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                parsedMetadata = parsed;
            }
        } catch (_error) {
            parsedMetadata = {};
        }
        assert.equal(
            Object.prototype.hasOwnProperty.call(parsedMetadata, ADMIN_SECRET_STORE_METADATA_KEY),
            false,
            'legacy admin secret metadata key should be removed after normalized-table writes'
        );

        const redactionSample = redactAdminSensitivePayload({
            apiToken: 'token-123',
            nested: {
                clientSecret: 'client-secret-xyz',
                safeField: 'ok',
            },
        });
        assert.equal(redactionSample.apiToken, '[redacted]');
        assert.equal(redactionSample.nested.clientSecret, '[redacted]');
        assert.equal(redactionSample.nested.safeField, 'ok');

        console.log('PASS: admin secret store and redaction scanner checks');
    } finally {
        process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        process.env.ADMIN_DUAL_CONTROL_MODE = previousDualControlMode;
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
        // Ignore disconnect failures.
    }
});
