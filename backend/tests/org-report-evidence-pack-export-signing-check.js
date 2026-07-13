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
    const email = `org-report-evidence-export-${label}-${suffix}@example.com`;
    const deviceId = `org-report-evidence-export-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`OrgReportEvidenceExportPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ORG-REPORT-EVIDENCE-EXPORT-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Org Report Evidence Export ${label} Device`,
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
        headers: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function run() {
    const previousSigningSecret = process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET;
    const previousSigningKeyId = process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID;
    process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET = 'org-report-export-signing-secret-v1';
    process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID = 'org-report-export-test-key-v1';

    const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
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
        const manager = await seedUserWithSession(suffix, 'manager');
        const member = await seedUserWithSession(suffix, 'member');
        entities.userIds.push(owner.userId, manager.userId, member.userId);

        const organization = await prisma.organization.create({
            data: {
                name: `Org Report Evidence Export ${suffix}`,
                slug: `org-report-evidence-export-${suffix}`.slice(0, 80),
                createdByUserId: owner.userId,
            },
        });
        entities.organizationIds.push(organization.id);
        await prisma.organizationMember.createMany({
            data: [
                {
                    organizationId: organization.id,
                    userId: owner.userId,
                    role: 'owner',
                    status: 'active',
                    joinedAt: new Date(),
                },
                {
                    organizationId: organization.id,
                    userId: manager.userId,
                    role: 'manager',
                    status: 'active',
                    joinedAt: new Date(),
                },
                {
                    organizationId: organization.id,
                    userId: member.userId,
                    role: 'member',
                    status: 'active',
                    joinedAt: new Date(),
                },
            ],
        });

        const generatePack = await request(`/api/orgs/${organization.id}/reports/evidence-packs/generate`, {
            method: 'POST',
            headers: owner.headers,
            body: {
                type: 'audit_events',
                rangeDays: 30,
                roleFilter: 'all',
                limit: 300,
            },
        });
        assert.equal(generatePack.status, 200, 'owner should generate evidence pack');
        const evidencePackId = String(generatePack.body?.evidencePack?.id || '');
        assert.ok(evidencePackId.length > 0, 'evidence pack id should be returned');

        const exportResponse = await request(`/api/orgs/${organization.id}/reports/evidence-packs/${evidencePackId}/export`, {
            method: 'GET',
            headers: manager.headers,
        });
        assert.equal(exportResponse.status, 200, 'manager should export evidence pack');
        assert.equal(String(exportResponse.body?.evidencePackId || ''), evidencePackId);
        assert.equal(String(exportResponse.body?.signedExport?.kind || ''), 'zerokey-org-evidence-pack-export-v1');
        assert.equal(String(exportResponse.body?.signedExport?.organizationId || ''), organization.id);
        assert.equal(String(exportResponse.body?.signedExport?.signature?.algorithm || ''), 'hmac-sha256');
        assert.equal(String(exportResponse.body?.signedExport?.signature?.keyId || ''), 'org-report-export-test-key-v1');

        const verifyResponse = await request(`/api/orgs/${organization.id}/reports/evidence-packs/export/verify`, {
            method: 'POST',
            headers: manager.headers,
            body: {
                signedExport: exportResponse.body?.signedExport || {},
            },
        });
        assert.equal(verifyResponse.status, 200, 'evidence export signature verification should pass');
        assert.equal(Boolean(verifyResponse.body?.verification?.valid), true);

        const tamperedExport = JSON.parse(JSON.stringify(exportResponse.body?.signedExport || {}));
        if (!tamperedExport.evidencePack || typeof tamperedExport.evidencePack !== 'object') {
            tamperedExport.evidencePack = {};
        }
        tamperedExport.evidencePack.rowCount = Number(tamperedExport.evidencePack.rowCount || 0) + 1;

        const tamperedVerify = await request(`/api/orgs/${organization.id}/reports/evidence-packs/export/verify`, {
            method: 'POST',
            headers: manager.headers,
            body: {
                signedExport: tamperedExport,
            },
        });
        assert.equal(tamperedVerify.status, 400, 'tampered evidence export must fail verification');
        assert.equal(Boolean(tamperedVerify.body?.verification?.valid), false);

        const memberExportForbidden = await request(`/api/orgs/${organization.id}/reports/evidence-packs/${evidencePackId}/export`, {
            method: 'GET',
            headers: member.headers,
        });
        assert.equal(memberExportForbidden.status, 403, 'member must not export evidence pack');

        console.log('PASS: organization report evidence-pack export signing checks');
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
        await new Promise((resolve) => server.close(resolve));
        if (previousSigningSecret === undefined) delete process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET;
        else process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET = previousSigningSecret;
        if (previousSigningKeyId === undefined) delete process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID;
        else process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID = previousSigningKeyId;
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failures during teardown.
    }
});
