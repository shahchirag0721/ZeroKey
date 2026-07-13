const assert = require('node:assert/strict');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const adminBillingStore = require('../admin/adminBillingStore');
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
    const email = `admin-billing-life-${label}-${suffix}@example.com`;
    const deviceId = `admin-billing-life-device-${label}-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminBillingLifecyclePassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-BILLING-LIFE-RECOVERY-${label}-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Billing Lifecycle ${label} Device`,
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

async function seedOrganizationFixture(suffix, ownerUserId, managerUserId) {
    const organization = await prisma.organization.create({
        data: {
            name: `Admin Billing Lifecycle Org ${suffix}`,
            slug: `admin-billing-life-org-${suffix}`.slice(0, 80),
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
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousPolicyMode = process.env.ADMIN_ENDPOINT_POLICY_MODE;
    const previousBulkMode = process.env.ADMIN_BULK_RATE_LIMIT_MODE;
    process.env.ADMIN_STEP_UP_MODE = 'monitor';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
    process.env.ADMIN_BULK_RATE_LIMIT_MODE = 'monitor';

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
        const seeded = await seedOrganizationFixture(suffix, ownerActor.userId, managerActor.userId);
        fixture = {
            ...seeded,
            userIds: [ownerActor.userId, managerActor.userId],
        };

        const managerPreview = await request(`/api/admin/organizations/${fixture.organizationId}/billing/lifecycle/preview`, {
            method: 'POST',
            headers: managerActor.writeHeaders,
            body: {
                actionType: 'seat_change',
                seatLimit: 40,
            },
        });
        assert.equal(managerPreview.status, 403, 'manager must not preview owner billing lifecycle');
        assert.equal(String(managerPreview.body?.code || ''), 'ADMIN_FORBIDDEN');

        const ownerPreview = await request(`/api/admin/organizations/${fixture.organizationId}/billing/lifecycle/preview`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                actionType: 'seat_change',
                seatLimit: 40,
                unitAmountCents: 1999,
                taxRegion: 'IN',
                reason: 'Expanding enterprise seats',
            },
        });
        assert.equal(ownerPreview.status, 200, 'owner should preview billing lifecycle change');
        assert.equal(String(ownerPreview.body?.quote?.actionType || ''), 'seat_change');
        assert.equal(Number(ownerPreview.body?.quote?.tax?.rateBps || 0), 1800, 'India tax quote should apply 18% GST baseline');
        assert.ok(Number(ownerPreview.body?.quote?.totals?.amountDueCents || 0) > 0, 'seat expansion should produce payable quote');

        const ownerApply = await request(`/api/admin/organizations/${fixture.organizationId}/billing/lifecycle/apply`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                actionType: 'seat_change',
                seatLimit: 40,
                unitAmountCents: 1999,
                taxRegion: 'IN',
                reason: 'Expanding enterprise seats',
            },
        });
        assert.equal(ownerApply.status, 200, 'owner should apply billing lifecycle change');
        assert.equal(Number(ownerApply.body?.subscription?.seatLimit || 0), 40);
        assert.equal(Number(ownerApply.body?.subscription?.unitAmountCents || 0), 1999);
        assert.ok(ownerApply.body?.adjustmentInvoice?.id, 'positive proration should create adjustment invoice');
        assert.equal(String(ownerApply.body?.lifecycleEvent?.result || ''), 'applied');

        const paidInvoiceResponse = await request(`/api/admin/organizations/${fixture.organizationId}/billing/invoices`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                amountDueCents: 50000,
                status: 'paid',
                notes: 'Refund lifecycle seed invoice',
            },
        });
        assert.equal(paidInvoiceResponse.status, 201, 'owner should create paid invoice for refund preview');
        const paidInvoice = paidInvoiceResponse.body?.invoice || null;
        assert.ok(paidInvoice?.id, 'paid invoice id should exist');

        const refundPreview = await request(`/api/admin/organizations/${fixture.organizationId}/billing/lifecycle/preview`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                actionType: 'refund_invoice',
                invoiceId: paidInvoice.id,
                amountCents: 12500,
                reason: 'Partial refund provider action',
            },
        });
        assert.equal(refundPreview.status, 200, 'owner should preview refund lifecycle action');
        assert.equal(Boolean(refundPreview.body?.quote?.providerActionRequired), true, 'refund should require provider action');
        assert.equal(Number(refundPreview.body?.quote?.totals?.refundCents || 0), 12500);

        const refundApply = await request(`/api/admin/organizations/${fixture.organizationId}/billing/lifecycle/apply`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                actionType: 'refund_invoice',
                invoiceId: paidInvoice.id,
                amountCents: 12500,
                reason: 'Partial refund provider action',
            },
        });
        assert.equal(refundApply.status, 200, 'owner should record refund lifecycle action');
        assert.equal(String(refundApply.body?.lifecycleEvent?.result || ''), 'provider_action_required');
        const providerActionEventId = String(refundApply.body?.lifecycleEvent?.eventId || '');
        assert.ok(providerActionEventId, 'refund provider-action event id should exist');

        const providerActionsResponse = await request(`/api/admin/organizations/${fixture.organizationId}/billing/provider-actions`, {
            method: 'GET',
            headers: ownerActor.readHeaders,
        });
        assert.equal(providerActionsResponse.status, 200, 'owner should list provider-action queue');
        assert.ok(
            (providerActionsResponse.body?.providerActions || []).some((entry) => (
                String(entry?.eventId || '') === providerActionEventId
                && String(entry?.status || '') === 'pending'
                && String(entry?.actionType || '') === 'refund_invoice'
            )),
            'pending refund provider-action should appear in queue'
        );

        const managerCompleteProviderAction = await request(`/api/admin/organizations/${fixture.organizationId}/billing/provider-actions/${encodeURIComponent(providerActionEventId)}/status`, {
            method: 'POST',
            headers: managerActor.writeHeaders,
            body: {
                status: 'completed',
                provider: 'stripe',
                providerReferenceId: `re_${suffix}`,
                note: 'Manager should not settle provider action',
            },
        });
        assert.equal(managerCompleteProviderAction.status, 403, 'manager must not complete provider-action status');

        const ownerCompleteProviderAction = await request(`/api/admin/organizations/${fixture.organizationId}/billing/provider-actions/${encodeURIComponent(providerActionEventId)}/status`, {
            method: 'POST',
            headers: ownerActor.writeHeaders,
            body: {
                status: 'completed',
                provider: 'stripe',
                providerReferenceId: `re_${suffix}`,
                note: 'Refund completed in provider console',
            },
        });
        assert.equal(ownerCompleteProviderAction.status, 200, 'owner should complete provider-action status');
        assert.equal(String(ownerCompleteProviderAction.body?.providerAction?.status || ''), 'completed');
        assert.equal(String(ownerCompleteProviderAction.body?.statusEvent?.eventType || ''), 'billing.provider_action.completed');

        const storedBillingState = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);
        assert.ok(storedBillingState, 'billing lifecycle should persist normalized state');
        assert.equal(Number(storedBillingState.subscription?.seatLimit || 0), 40);
        assert.ok(
            (storedBillingState.invoices || []).some((entry) => String(entry?.id || '') === ownerApply.body.adjustmentInvoice.id),
            'adjustment invoice should persist in normalized billing store'
        );
        assert.ok(
            (storedBillingState.webhookEvents || []).some((entry) => (
                String(entry?.eventType || '') === 'billing.lifecycle.refund_invoice'
                && String(entry?.result || '') === 'provider_action_completed'
            )),
            'refund provider-action completion should persist in normalized billing store'
        );
        assert.ok(
            (storedBillingState.webhookEvents || []).some((entry) => (
                String(entry?.eventType || '') === 'billing.provider_action.completed'
                && String(entry?.result || '') === 'provider_action_completed'
            )),
            'provider-action completion audit event should persist in normalized billing store'
        );

        const activityLog = await prisma.organizationActivityLog.findFirst({
            where: {
                organizationId: fixture.organizationId,
                actionType: 'admin_billing_lifecycle_applied',
            },
            orderBy: {
                createdAt: 'desc',
            },
        });
        assert.ok(activityLog, 'billing lifecycle apply should create admin activity log');
        const providerActionActivityLog = await prisma.organizationActivityLog.findFirst({
            where: {
                organizationId: fixture.organizationId,
                actionType: 'admin_billing_provider_action_status_updated',
            },
            orderBy: {
                createdAt: 'desc',
            },
        });
        assert.ok(providerActionActivityLog, 'provider-action status update should create admin activity log');

        console.log('PASS: admin billing lifecycle preview/apply checks');
    } finally {
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        if (previousBulkMode === undefined) delete process.env.ADMIN_BULK_RATE_LIMIT_MODE;
        else process.env.ADMIN_BULK_RATE_LIMIT_MODE = previousBulkMode;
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
