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

async function seedUserWithSession(suffix) {
    const email = `admin-audit-export-${suffix}@example.com`;
    const deviceId = `admin-audit-export-device-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminAuditExportPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-AUDIT-EXPORT-RECOVERY-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Audit Export Device ${suffix}`,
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

async function run() {
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousPolicyMode = process.env.ADMIN_ENDPOINT_POLICY_MODE;
    const previousSigningSecret = process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET;
    const previousSigningKeyId = process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID;

    process.env.ADMIN_STEP_UP_MODE = 'monitor';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = 'admin-audit-export-signing-secret-v1';
    process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID = 'admin-audit-export-test-v1';

    const app = createApp();
    const server = await new Promise((resolve) => {
        const instance = app.listen(0, () => resolve(instance));
    });
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;
    baseUrl = `http://127.0.0.1:${actualPort}`;

    let organizationId = '';
    let userId = '';

    try {
        const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
        const actor = await seedUserWithSession(suffix);
        userId = actor.userId;

        const organization = await prisma.organization.create({
            data: {
                name: `Admin Audit Export Org ${suffix}`,
                slug: `admin-audit-export-org-${suffix}`.slice(0, 80),
                createdByUserId: actor.userId,
            },
        });
        organizationId = organization.id;

        await prisma.organizationMember.create({
            data: {
                organizationId,
                userId: actor.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
        });

        const billingMutation = await request(`/api/admin/organizations/${organizationId}/billing/invoices`, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                status: 'draft',
                amountDueCents: 2500,
                notes: 'Synthetic audit export fixture',
            },
        });
        assert.equal(billingMutation.status, 201, 'allowed draft invoice creation should emit an audit log');
        assert.equal(billingMutation.body?.invoice?.status, 'draft');
        assert.equal(billingMutation.body?.invoice?.amountPaidCents, 0);

        const auditList = await request(`/api/admin/organizations/${organizationId}/audit?limit=20`, {
            headers: actor.readHeaders,
        });
        assert.equal(auditList.status, 200, 'audit list should be accessible');
        assert.equal(Array.isArray(auditList.body?.events), true, 'audit list should return events array');
        assert.equal(
            auditList.body.events.some((entry) => String(entry?.actionType || '') === 'admin_billing_invoice_created'),
            true,
            'audit list should include billing mutation event'
        );

        const exportResponse = await request(`/api/admin/organizations/${organizationId}/audit/export?limit=200`, {
            headers: actor.readHeaders,
        });
        assert.equal(exportResponse.status, 200, 'audit export should succeed');
        const signedExport = exportResponse.body?.signedExport || {};
        assert.equal(String(signedExport.organizationId || ''), organizationId, 'signed export organization should match');
        assert.equal(Array.isArray(signedExport.records), true, 'signed export should include records');
        assert.equal(Number(signedExport.recordCount || 0) >= 1, true, 'signed export should include at least one record');
        assert.equal(
            String(signedExport.signature?.algorithm || ''),
            'hmac-sha256',
            'signature algorithm should be hmac-sha256'
        );
        assert.equal(
            String(signedExport.signature?.keyId || ''),
            'admin-audit-export-test-v1',
            'signature key id should match configured key id'
        );
        assert.equal(
            Boolean(signedExport.integrity?.chainValid),
            true,
            'audit chain integrity should verify for exported records'
        );

        const verifyResponse = await request(`/api/admin/organizations/${organizationId}/audit/verify`, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                signedExport,
            },
        });
        assert.equal(verifyResponse.status, 200, 'audit verify should succeed');
        assert.equal(Boolean(verifyResponse.body?.verification?.valid), true, 'signature verification should pass');

        const tamperedExport = JSON.parse(JSON.stringify(signedExport));
        if (Array.isArray(tamperedExport.records) && tamperedExport.records.length > 0) {
            tamperedExport.records[0].actionType = 'tampered_action_type';
        } else {
            tamperedExport.recordCount = Number(tamperedExport.recordCount || 0) + 1;
        }

        const tamperedVerifyResponse = await request(`/api/admin/organizations/${organizationId}/audit/verify`, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                signedExport: tamperedExport,
            },
        });
        assert.equal(tamperedVerifyResponse.status, 200, 'tampered verify should return structured response');
        assert.equal(Boolean(tamperedVerifyResponse.body?.verification?.valid), false, 'tampered export should fail verification');
    } finally {
        await new Promise((resolve) => server.close(resolve));
        if (organizationId) {
            await prisma.organization.deleteMany({
                where: { id: organizationId },
            }).catch(() => null);
        }
        if (userId) {
            await prisma.user.deleteMany({
                where: { id: userId },
            }).catch(() => null);
        }
        if (previousStepUpMode === undefined) {
            delete process.env.ADMIN_STEP_UP_MODE;
        } else {
            process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        }
        if (previousPolicyMode === undefined) {
            delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        } else {
            process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        }
        if (previousSigningSecret === undefined) {
            delete process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET;
        } else {
            process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET = previousSigningSecret;
        }
        if (previousSigningKeyId === undefined) {
            delete process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID;
        } else {
            process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID = previousSigningKeyId;
        }
    }
}

run().then(() => {
    console.log('PASS: admin audit export signature checks verified');
}).catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // Ignore disconnect failures.
    }
});

