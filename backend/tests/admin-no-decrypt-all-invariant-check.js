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

const SENSITIVE_KEY_NAMES = new Set([
    'password',
    'passwordhash',
    'passphrase',
    'masterpassword',
    'totpsecret',
    'totpseed',
    'privatekey',
    'vaultkey',
    'rootkey',
    'sharedvaultkey',
    'wrappedsharedvaultkey',
    'wrappeditemkey',
    'rawsecret',
    'clientsecret',
    'apitoken',
    'authtoken',
    'refreshtoken',
    'recoverysecret',
]);

function buildCookieHeader(cookieMap) {
    return Object.entries(cookieMap || {})
        .filter(([, value]) => typeof value === 'string' && value.length > 0)
        .map(([key, value]) => `${key}=${value}`)
        .join('; ');
}

function normalizeKeyName(key) {
    return String(key || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function collectSensitiveKeyPaths(value, basePath = 'body', sink = []) {
    if (!value || typeof value !== 'object') return sink;
    if (Array.isArray(value)) {
        value.forEach((row, index) => {
            collectSensitiveKeyPaths(row, `${basePath}[${index}]`, sink);
        });
        return sink;
    }
    for (const [key, child] of Object.entries(value)) {
        const safeKey = String(key || '');
        const normalized = normalizeKeyName(safeKey);
        const childPath = `${basePath}.${safeKey}`;
        if (SENSITIVE_KEY_NAMES.has(normalized)) {
            sink.push(childPath);
        }
        collectSensitiveKeyPaths(child, childPath, sink);
    }
    return sink;
}

function assertResponseHasNoSensitiveKeys(label, payload) {
    const hits = collectSensitiveKeyPaths(payload);
    assert.deepEqual(
        hits,
        [],
        `${label} leaked sensitive key names in admin response payload: ${hits.join(', ')}`
    );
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
    const email = `admin-no-decrypt-${label}-${suffix}@example.com`;
    const deviceId = `admin-no-decrypt-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminNoDecryptPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-NO-DECRYPT-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin No Decrypt ${label} Device`,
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
    process.env.ADMIN_DUAL_CONTROL_MODE = 'enforce';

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
        const requester = await seedUserWithSession(suffix, 'requester');
        const approver = await seedUserWithSession(suffix, 'approver');
        const target = await seedUserWithSession(suffix, 'target');

        const organization = await prisma.organization.create({
            data: {
                name: `Admin No Decrypt Org ${suffix}`,
                slug: `admin-no-decrypt-org-${suffix}`.slice(0, 80),
                createdByUserId: requester.userId,
            },
        });

        const requesterMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: requester.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
            select: { id: true },
        });
        await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: approver.userId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
        });
        const targetMembership = await prisma.organizationMember.create({
            data: {
                organizationId: organization.id,
                userId: target.userId,
                role: 'member',
                status: 'active',
                joinedAt: new Date(),
            },
            select: { id: true },
        });

        fixture = {
            organizationId: organization.id,
            userIds: [requester.userId, approver.userId, target.userId],
        };

        const adminOrgs = await request('/api/admin/organizations', { headers: requester.readHeaders });
        assert.equal(adminOrgs.status, 200, 'admin org list should return 200');
        assertResponseHasNoSensitiveKeys('admin organizations list', adminOrgs.body);

        const overview = await request(`/api/admin/organizations/${organization.id}/overview`, {
            headers: requester.readHeaders,
        });
        assert.equal(overview.status, 200, 'admin overview should return 200');
        assertResponseHasNoSensitiveKeys('admin overview', overview.body);

        const delegatedList = await request(`/api/admin/organizations/${organization.id}/delegated-personas`, {
            headers: requester.readHeaders,
        });
        assert.equal(delegatedList.status, 200, 'delegated persona list should return 200');
        assertResponseHasNoSensitiveKeys('delegated persona list', delegatedList.body);

        const templateList = await request(`/api/admin/organizations/${organization.id}/delegated-persona-templates`, {
            headers: requester.readHeaders,
        });
        assert.equal(templateList.status, 200, 'delegated persona template list should return 200');
        assertResponseHasNoSensitiveKeys('delegated persona template list', templateList.body);

        const billing = await request(`/api/admin/organizations/${organization.id}/billing`, {
            headers: requester.readHeaders,
        });
        assert.equal(billing.status, 200, 'billing read should return 200');
        assertResponseHasNoSensitiveKeys('billing read', billing.body);

        const billingRecon = await request(`/api/admin/organizations/${organization.id}/billing/reconciliation`, {
            headers: requester.readHeaders,
        });
        assert.equal(billingRecon.status, 200, 'billing reconciliation preview should return 200');
        assertResponseHasNoSensitiveKeys('billing reconciliation preview', billingRecon.body);

        const approvalsBefore = await request(`/api/admin/organizations/${organization.id}/approvals?includeTerminal=true`, {
            headers: requester.readHeaders,
        });
        assert.equal(approvalsBefore.status, 200, 'approvals list should return 200');
        assertResponseHasNoSensitiveKeys('approvals list before writes', approvalsBefore.body);

        const securityApprovalRequest = await request(`/api/admin/organizations/${organization.id}/approvals`, {
            method: 'POST',
            headers: requester.writeHeaders,
            body: {
                action: 'admin_delegated_persona_security_assignment',
                targetMemberId: targetMembership.id,
                personas: ['security_admin'],
                reason: 'Need security scope for on-call escalation',
            },
        });
        assert.equal(securityApprovalRequest.status, 201, 'security assignment approval request should return 201');
        assertResponseHasNoSensitiveKeys('approval request create', securityApprovalRequest.body);
        const securityApprovalId = String(securityApprovalRequest.body?.approval?.id || '').trim();
        assert.ok(securityApprovalId, 'security approval id should exist');

        const securityApprovalApprove = await request(
            `/api/admin/organizations/${organization.id}/approvals/${securityApprovalId}/approve`,
            {
                method: 'POST',
                headers: approver.writeHeaders,
                body: {
                    reason: 'Approved by second owner',
                },
            }
        );
        assert.equal(securityApprovalApprove.status, 200, 'security assignment approval should return 200');
        assertResponseHasNoSensitiveKeys('approval approve', securityApprovalApprove.body);

        const securityPersonaAssign = await request(
            `/api/admin/organizations/${organization.id}/delegated-personas/${targetMembership.id}`,
            {
                method: 'PUT',
                headers: requester.writeHeaders,
                body: {
                    personas: ['security_admin'],
                    reason: 'Apply approved security delegation',
                    approvalId: securityApprovalId,
                },
            }
        );
        assert.equal(securityPersonaAssign.status, 200, 'security persona assignment should return 200');
        assertResponseHasNoSensitiveKeys('security persona assignment', securityPersonaAssign.body);

        const billingApprovalRequest = await request(`/api/admin/organizations/${organization.id}/approvals`, {
            method: 'POST',
            headers: requester.writeHeaders,
            body: {
                action: 'admin_billing_provider_sync_import',
                reason: 'Billing provider import requires dual control',
            },
        });
        assert.equal(billingApprovalRequest.status, 201, 'billing import approval request should return 201');
        assertResponseHasNoSensitiveKeys('billing approval request', billingApprovalRequest.body);
        const billingApprovalId = String(billingApprovalRequest.body?.approval?.id || '').trim();
        assert.ok(billingApprovalId, 'billing approval id should exist');

        const billingApprovalApprove = await request(
            `/api/admin/organizations/${organization.id}/approvals/${billingApprovalId}/approve`,
            {
                method: 'POST',
                headers: approver.writeHeaders,
                body: {
                    reason: 'Approved provider import',
                },
            }
        );
        assert.equal(billingApprovalApprove.status, 200, 'billing import approval should return 200');
        assertResponseHasNoSensitiveKeys('billing approval approve', billingApprovalApprove.body);

        const billingImport = await request(
            `/api/admin/organizations/${organization.id}/billing/provider-sync/import`,
            {
                method: 'POST',
                headers: requester.writeHeaders,
                body: {
                    approvalId: billingApprovalId,
                    snapshot: {
                        provider: 'stripe',
                        importedAt: new Date().toISOString(),
                        invoices: [],
                    },
                },
            }
        );
        assert.equal(billingImport.status, 200, 'billing provider import should return 200');
        assertResponseHasNoSensitiveKeys('billing provider import', billingImport.body);

        const approvalsAfter = await request(`/api/admin/organizations/${organization.id}/approvals?includeTerminal=true`, {
            headers: requester.readHeaders,
        });
        assert.equal(approvalsAfter.status, 200, 'approvals list after writes should return 200');
        assertResponseHasNoSensitiveKeys('approvals list after writes', approvalsAfter.body);

        console.log('PASS: admin no-decrypt-all invariant responses verified');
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
