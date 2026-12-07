const assert = require('node:assert/strict');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const adminBillingStore = require('../admin/adminBillingStore');
const { seedBillingState, assertBillingUnchanged, assertProviderRequired } = require('./billing-state-fixture');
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

async function seedUserWithSession(suffix, label) {
    const email = `admin-billing-recon-${label}-${suffix}@example.com`;
    const deviceId = `admin-billing-recon-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminBillingReconPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-BILLING-RECON-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Billing Recon ${label} Device`,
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

async function seedOrganizationFixture(suffix, ownerUserId, managerUserId, memberUserId) {
    const organization = await prisma.organization.create({
        data: {
            name: `Admin Billing Recon Org ${suffix}`,
            slug: `admin-billing-recon-org-${suffix}`.slice(0, 80),
            createdByUserId: ownerUserId,
        },
    });
    await prisma.organizationMember.createMany({
        data: [
            {
                organizationId: organization.id,
                userId: ownerUserId,
                role: 'owner',
                status: 'active',
                joinedAt: new Date(),
            },
            {
                organizationId: organization.id,
                userId: managerUserId,
                role: 'manager',
                status: 'active',
                joinedAt: new Date(),
            },
            {
                organizationId: organization.id,
                userId: memberUserId,
                role: 'member',
                status: 'removed',
                joinedAt: new Date(),
            },
        ],
    });
    return {
        organizationId: organization.id,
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
        const memberActor = await seedUserWithSession(suffix, 'member');
        const seeded = await seedOrganizationFixture(
            suffix,
            ownerActor.userId,
            managerActor.userId,
            memberActor.userId
        );
        fixture = {
            ...seeded,
            userIds: [ownerActor.userId, managerActor.userId, memberActor.userId],
        };

        const setTinySeatLimit = await request(`/api/admin/organizations/${fixture.organizationId}/billing/subscription`, {
            method: 'PUT',
            headers: ownerActor.writeHeaders,
            body: {
                subscription: {
                    seatLimit: 2,
                    planId: 'business',
                    billingCycle: 'monthly',
                    status: 'active',
                },
            },
        });
        assertProviderRequired(setTinySeatLimit, 'owner cannot self-authorize a provider seat limit');
        const seededBilling = await seedBillingState(prisma, fixture.organizationId, { subscription: { seatLimit: 2 } });
        assert.equal(seededBilling.subscription.seatLimit, 2, 'isolated fixture establishes the provider seat limit');

        await prisma.organizationMember.updateMany({
            where: {
                organizationId: fixture.organizationId,
                userId: memberActor.userId,
            },
            data: {
                status: 'pending',
                joinedAt: null,
            },
        });

        const pastDueDateIso = new Date(Date.now() - (3 * 24 * 60 * 60 * 1000)).toISOString();
        const createdInvoiceResponse = await request(`/api/admin/organizations/${fixture.organizationId}/billing/invoices`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                amountDueCents: 229900,
                status: 'open',
                dueAt: pastDueDateIso,
                notes: 'Reconciliation overdue setup invoice',
            },
        });
        assert.equal(createdInvoiceResponse.status, 201, 'owner should create overdue invoice for reconciliation check');
        const createdInvoice = createdInvoiceResponse.body?.invoice || null;
        assert.ok(createdInvoice?.id, 'created invoice id must exist');

        const managerPreview = await request(`/api/admin/organizations/${fixture.organizationId}/billing/reconciliation`, {
            headers: managerActor.readHeaders,
        });
        assert.equal(managerPreview.status, 403, 'manager must not access owner billing reconciliation endpoints');
        assert.equal(String(managerPreview.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerPreview = await request(`/api/admin/organizations/${fixture.organizationId}/billing/reconciliation`, {
            headers: ownerActor.readHeaders,
        });
        assert.equal(ownerPreview.status, 200, 'owner should read reconciliation preview');
        assert.ok(Number(ownerPreview.body?.report?.seatOverage || 0) >= 1, 'preview should detect seat overage');
        assert.ok(Number(ownerPreview.body?.report?.overdueInvoicesCount || 0) >= 1, 'preview should detect overdue invoices');
        assert.equal(String(ownerPreview.body?.report?.status || ''), 'critical', 'preview should elevate to critical status');

        const beforeReconciliation = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);
        const deniedFinancialRun = await request(`/api/admin/organizations/${fixture.organizationId}/billing/reconciliation/run`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                autoSyncSeatLimit: true,
                autoMarkOverdue: true,
            },
        });
        assertProviderRequired(deniedFinancialRun, 'owner cannot auto-adjust seats or finalize overdue invoices');
        await assertBillingUnchanged(prisma, fixture.organizationId, beforeReconciliation, 'denied reconciliation must preserve invoices, subscription, and history');

        const ownerRun = await request(`/api/admin/organizations/${fixture.organizationId}/billing/reconciliation/run`, {
            method: 'POST', headers: ownerActor.writeHeaders,
            body: { autoSyncSeatLimit: false, autoMarkOverdue: false },
        });
        assert.equal(ownerRun.status, 200, 'owner may record a nonfinancial reconciliation');
        assert.equal(ownerRun.body?.report?.mode, 'preview');
        assert.deepEqual(ownerRun.body?.report?.autoActions, []);
        assert.equal(ownerRun.body?.subscription?.seatLimit, 2, 'report must preserve provider seat limit');
        assert.equal(ownerRun.body?.report?.status, 'critical', 'unresolved financial findings remain visible');

        const updatedInvoice = (Array.isArray(ownerRun.body?.invoices) ? ownerRun.body.invoices : [])
            .find((entry) => String(entry?.id || '') === createdInvoice.id);
        assert.ok(updatedInvoice, 'updated invoice should be returned after reconciliation run');
        assert.equal(String(updatedInvoice.status || ''), 'open', 'overdue invoice must remain unsettled');
        assert.ok(String(ownerRun.body?.providerSync?.lastReconciliationRunId || '').startsWith('recon_'));
        assert.ok(Array.isArray(ownerRun.body?.reconciliationHistory), 'reconciliation history should be returned');
        assert.ok(ownerRun.body.reconciliationHistory.length >= 1, 'reconciliation history should include latest run');

        const activityLog = await prisma.organizationActivityLog.findFirst({
            where: {
                organizationId: fixture.organizationId,
                actionType: 'admin_billing_reconciliation_run',
            },
            orderBy: {
                createdAt: 'desc',
            },
        });
        assert.ok(activityLog, 'reconciliation run should create activity log entry');

        const storedBillingState = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);
        assert.ok(storedBillingState, 'normalized reconciliation billing state should persist to store');
        assert.equal(storedBillingState.subscription.seatLimit, 2, 'stored seat limit must remain provider-controlled');
        assert.ok(
            (storedBillingState.reconciliationHistory || []).some((entry) => String(entry?.runId || '').startsWith('recon_')),
            'stored reconciliation history should include latest run'
        );
        const storedInvoice = (storedBillingState.invoices || [])
            .find((entry) => String(entry?.id || '') === createdInvoice.id);
        assert.ok(storedInvoice, 'stored reconciliation invoice should exist');
        assert.equal(String(storedInvoice.status || ''), 'open');
        assert.equal(storedInvoice.amountPaidCents, 0);

        console.log('PASS: admin billing reconciliation preview and financial authorization checks');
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
        // Ignore disconnect failures during teardown.
    }
});
