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
const adminBillingProviderAdapter = require('../admin/adminBillingProviderAdapter');
const adminBillingStore = require('../admin/adminBillingStore');
const { seedBillingState, assertBillingUnchanged, assertProviderRequired } = require('./billing-state-fixture');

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
                        // Keep text.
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

function runProviderAdapterUnitChecks(suffix) {
    const nowSec = Math.floor(Date.now() / 1000);

    const unsupported = adminBillingProviderAdapter.normalizeBillingProviderSnapshotInput({
        provider: 'unknown_vendor',
        invoices: [],
    });
    assert.equal(unsupported.ok, false, 'unsupported provider should fail');
    assert.equal(String(unsupported.code || ''), 'ADMIN_BILLING_PROVIDER_UNSUPPORTED');

    const stripeEvent = adminBillingProviderAdapter.normalizeBillingProviderSnapshotInput({
        provider: 'stripe',
        id: `evt_${suffix}`,
        type: 'invoice.paid',
        created: nowSec,
        data: {
            object: {
                object: 'invoice',
                id: `in_${suffix}`,
                number: `INV-${suffix.slice(0, 6)}`,
                status: 'paid',
                amount_due: 4500,
                amount_paid: 4500,
                currency: 'usd',
                created: nowSec,
                due_date: nowSec + 86400,
            },
        },
    });
    assert.equal(stripeEvent.ok, true, 'stripe event should normalize');
    assert.equal(String(stripeEvent.sourceKind || ''), 'provider_event');
    assert.equal(String(stripeEvent.provider || ''), 'stripe');
    assert.equal(Array.isArray(stripeEvent.snapshot?.invoices), true);
    assert.equal(stripeEvent.snapshot.invoices.length >= 1, true, 'stripe invoice should be extracted');

    const razorpayEvent = adminBillingProviderAdapter.normalizeBillingProviderSnapshotInput({
        provider: 'razorpay',
        event_id: `raz_evt_${suffix}`,
        created_at: nowSec,
        payload: {
            subscription: {
                entity: {
                    id: `sub_${suffix}`,
                    status: 'active',
                    quantity: 7,
                },
            },
            invoice: {
                entity: {
                    id: `inv_${suffix}`,
                    status: 'paid',
                    amount_due: 8900,
                    amount_paid: 8900,
                    currency: 'INR',
                    invoice_number: `RZP-${suffix.slice(0, 6)}`,
                },
            },
        },
    });
    assert.equal(razorpayEvent.ok, true, 'razorpay event should normalize');
    assert.equal(String(razorpayEvent.sourceKind || ''), 'provider_event');
    assert.equal(String(razorpayEvent.snapshot?.subscriptionStatus || ''), 'active');
    assert.equal(Number(razorpayEvent.snapshot?.seatLimit || 0), 7);

    const paddleEvent = adminBillingProviderAdapter.normalizeBillingProviderSnapshotInput({
        provider: 'paddle',
        event_id: `pad_evt_${suffix}`,
        event_type: 'transaction.completed',
        occurred_at: new Date().toISOString(),
        data: {
            id: `tx_${suffix}`,
            status: 'paid',
            grand_total: 12000,
            currency_code: 'USD',
            invoice_number: `PAD-${suffix.slice(0, 6)}`,
            items: [{ quantity: 5 }],
        },
    });
    assert.equal(paddleEvent.ok, true, 'paddle event should normalize');
    assert.equal(String(paddleEvent.sourceKind || ''), 'provider_event');

    const chargebeeEvent = adminBillingProviderAdapter.normalizeBillingProviderSnapshotInput({
        provider: 'chargebee',
        id: `cb_evt_${suffix}`,
        event_type: 'invoice_generated',
        occurred_at: nowSec,
        content: {
            subscription: {
                status: 'active',
                plan_quantity: 3,
            },
            invoice: {
                id: `cb_inv_${suffix}`,
                status: 'payment_due',
                total: 3200,
                amount_paid: 0,
                currency_code: 'USD',
                invoice_number: `CB-${suffix.slice(0, 6)}`,
            },
        },
    });
    assert.equal(chargebeeEvent.ok, true, 'chargebee event should normalize');
    assert.equal(String(chargebeeEvent.sourceKind || ''), 'provider_event');
    assert.equal(String(chargebeeEvent.snapshot?.subscriptionStatus || ''), 'active');
}

async function seedUserWithSession(suffix) {
    const email = `admin-billing-provider-adapter-${suffix}@example.com`;
    const deviceId = `admin-billing-provider-adapter-device-${suffix}`;
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();

    const user = await prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`AdminProviderAdapterPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`ADMIN-PROVIDER-ADAPTER-RECOVERY-${suffix}`),
        },
    });

    const device = await prisma.userDevice.create({
        data: {
            userId: user.id,
            deviceId,
            deviceNumber: 1,
            label: `Admin Provider Adapter Device ${suffix}`,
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
        writeHeaders: {
            Cookie: buildCookieHeader({ zk_sid: sessionToken, zk_csrf: csrfToken }),
            'x-device-id': deviceId,
            'x-csrf-token': csrfToken,
        },
    };
}

async function importExistingProviderRecord(organizationId, options) {
    const normalized = adminBillingProviderAdapter.normalizeBillingProviderSnapshotInput(options.body.snapshot);
    assert.equal(normalized.ok, true, 'synthetic provider event must normalize');
    const before = await seedBillingState(prisma, organizationId);
    const denied = await request(`/api/admin/organizations/${organizationId}/billing/provider-sync/import`, options);
    assertProviderRequired(denied, `${normalized.provider} event supplied by tenant must not authorize financial changes`);
    await assertBillingUnchanged(prisma, organizationId, before, 'rejected raw provider event must not change billing');

    const nowIso = new Date().toISOString();
    const providerInvoices = normalized.snapshot.invoices.map((invoice) => ({
        ...invoice,
        issuedAt: invoice.issuedAt || nowIso,
        paidAt: invoice.status === 'paid' ? (invoice.paidAt || nowIso) : '',
        amountPaidCents: invoice.status === 'paid' ? invoice.amountDueCents : invoice.amountPaidCents,
    }));
    const seeded = await seedBillingState(prisma, organizationId, {
        invoices: [...before.invoices, ...providerInvoices],
    });
    const response = await request(`/api/admin/organizations/${organizationId}/billing/provider-sync/import`, {
        ...options,
        body: { ...options.body, applyInvoiceStatus: false, applySubscriptionStatus: false, createMissingInvoices: false },
    });
    assert.equal(response.status, 200, 'matching provider record import may update nonfinancial metadata');
    assert.equal(response.body?.importSummary?.syncedCount, providerInvoices.length);
    assert.equal(response.body?.importSummary?.createdCount, 0);
    const stored = await adminBillingStore.getAdminBillingStateFromStore(prisma, organizationId);
    assert.deepEqual(stored.subscription, seeded.subscription, 'adapter import must preserve subscription authorization');
    assert.equal(stored.invoices.length, seeded.invoices.length, 'adapter import must not create invoices');
    for (const expected of seeded.invoices) {
        const actual = stored.invoices.find((invoice) => invoice.id === expected.id);
        assert.ok(actual, 'existing provider invoice must remain present');
        for (const field of ['status', 'amountDueCents', 'amountPaidCents', 'currencyCode', 'paidAt']) {
            assert.equal(actual[field], expected[field], `provider import must preserve ${field}`);
        }
    }
    return response;
}

async function run() {
    const previousStepUpMode = process.env.ADMIN_STEP_UP_MODE;
    const previousPolicyMode = process.env.ADMIN_ENDPOINT_POLICY_MODE;
    const previousBulkMode = process.env.ADMIN_BULK_RATE_LIMIT_MODE;
    const previousBulkLimit = process.env.ADMIN_BULK_RATE_LIMIT_BILLING_BULK_MAX_ATTEMPTS;
    process.env.ADMIN_STEP_UP_MODE = 'off';
    process.env.ADMIN_ENDPOINT_POLICY_MODE = 'monitor';
    // Four adapters each exercise denial and allowed metadata sync, then two invalid payloads.
    process.env.ADMIN_BULK_RATE_LIMIT_MODE = 'enforce';
    process.env.ADMIN_BULK_RATE_LIMIT_BILLING_BULK_MAX_ATTEMPTS = '10';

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
        runProviderAdapterUnitChecks(suffix);

        const actor = await seedUserWithSession(suffix);
        userId = actor.userId;
        const organization = await prisma.organization.create({
            data: {
                name: `Admin Billing Provider Adapter Org ${suffix}`,
                slug: `admin-billing-provider-adapter-org-${suffix}`.slice(0, 80),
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

        const nowSec = Math.floor(Date.now() / 1000);
        const stripeImport = await importExistingProviderRecord(organizationId, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                snapshot: {
                    provider: 'stripe',
                    id: `evt_${suffix}`,
                    type: 'invoice.paid',
                    created: nowSec,
                    data: {
                        object: {
                            object: 'invoice',
                            id: `in_${suffix}`,
                            number: `INV-${suffix.slice(0, 6)}`,
                            status: 'paid',
                            amount_due: 15000,
                            amount_paid: 15000,
                            currency: 'usd',
                            created: nowSec,
                            due_date: nowSec + 86400,
                        },
                    },
                },
            },
        });
        assert.equal(stripeImport.status, 200, 'stripe provider event import should pass');
        assert.equal(String(stripeImport.body?.importSummary?.provider || ''), 'stripe');
        assert.equal(String(stripeImport.body?.providerSourceKind || ''), 'provider_event');
        assert.equal(Number(stripeImport.body?.importSummary?.createdCount || 0), 0, 'tenant stripe import cannot create financial records');

        const razorpayImport = await importExistingProviderRecord(organizationId, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                snapshot: {
                    provider: 'razorpay',
                    event_id: `raz_evt_${suffix}`,
                    created_at: nowSec,
                    payload: {
                        subscription: {
                            entity: {
                                id: `sub_${suffix}`,
                                status: 'active',
                                quantity: 9,
                            },
                        },
                        invoice: {
                            entity: {
                                id: `rzp_inv_${suffix}`,
                                status: 'paid',
                                amount_due: 9800,
                                amount_paid: 9800,
                                currency: 'INR',
                                invoice_number: `RZP-${suffix.slice(0, 6)}`,
                            },
                        },
                    },
                },
            },
        });
        assert.equal(razorpayImport.status, 200, 'razorpay provider event import should pass');
        assert.equal(String(razorpayImport.body?.importSummary?.provider || ''), 'razorpay');
        assert.equal(String(razorpayImport.body?.providerSourceKind || ''), 'provider_event');

        const paddleImport = await importExistingProviderRecord(organizationId, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                snapshot: {
                    provider: 'paddle',
                    event_id: `pad_evt_${suffix}`,
                    event_type: 'transaction.completed',
                    occurred_at: new Date().toISOString(),
                    data: {
                        id: `pad_tx_${suffix}`,
                        status: 'paid',
                        grand_total: 12900,
                        currency_code: 'USD',
                        invoice_number: `PAD-${suffix.slice(0, 6)}`,
                        items: [{ quantity: 4 }],
                    },
                },
            },
        });
        assert.equal(paddleImport.status, 200, 'paddle provider event import should pass');
        assert.equal(String(paddleImport.body?.importSummary?.provider || ''), 'paddle');
        assert.equal(String(paddleImport.body?.providerSourceKind || ''), 'provider_event');

        const chargebeeImport = await importExistingProviderRecord(organizationId, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                snapshot: {
                    provider: 'chargebee',
                    id: `cb_evt_${suffix}`,
                    event_type: 'invoice_generated',
                    occurred_at: nowSec,
                    content: {
                        subscription: {
                            status: 'active',
                            plan_quantity: 6,
                        },
                        invoice: {
                            id: `cb_inv_${suffix}`,
                            status: 'payment_due',
                            total: 4100,
                            amount_paid: 0,
                            currency_code: 'USD',
                            invoice_number: `CB-${suffix.slice(0, 6)}`,
                        },
                    },
                },
            },
        });
        assert.equal(chargebeeImport.status, 200, 'chargebee provider event import should pass');
        assert.equal(String(chargebeeImport.body?.importSummary?.provider || ''), 'chargebee');
        assert.equal(String(chargebeeImport.body?.providerSourceKind || ''), 'provider_event');

        const unsupportedImport = await request(`/api/admin/organizations/${organizationId}/billing/provider-sync/import`, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                snapshot: {
                    provider: 'totally_unknown_provider',
                    invoices: [
                        { id: `x_${suffix}`, status: 'open', amountDueCents: 1000 },
                    ],
                },
            },
        });
        assert.equal(unsupportedImport.status, 400, 'unsupported provider import should fail');
        assert.equal(String(unsupportedImport.body?.code || ''), 'ADMIN_BILLING_PROVIDER_UNSUPPORTED');

        const emptyProviderEvent = await request(`/api/admin/organizations/${organizationId}/billing/provider-sync/import`, {
            method: 'POST',
            headers: actor.writeHeaders,
            body: {
                snapshot: {
                    provider: 'stripe',
                    id: `evt_empty_${suffix}`,
                    type: 'invoice.created',
                    created: nowSec,
                    data: {
                        object: {
                            object: 'invoice',
                        },
                    },
                },
            },
        });
        assert.equal(emptyProviderEvent.status, 400, 'signal-less provider event should fail');
        assert.equal(String(emptyProviderEvent.body?.code || ''), 'ADMIN_BILLING_PROVIDER_SNAPSHOT_EMPTY');

        const beforeRateLimit = await adminBillingStore.getAdminBillingStateFromStore(prisma, organizationId);
        const rateLimited = await request(`/api/admin/organizations/${organizationId}/billing/provider-sync/import`, {
            method: 'POST', headers: actor.writeHeaders,
            body: { snapshot: { provider: 'stripe', invoices: [] } },
        });
        assert.equal(rateLimited.status, 429, 'provider import rate limit remains enforced after fixture allowance');
        assert.equal(rateLimited.body?.code, 'ADMIN_BULK_ACTION_RATE_LIMITED');
        await assertBillingUnchanged(prisma, organizationId, beforeRateLimit, 'rate-limited import must not alter billing');

        console.log('PASS: admin billing provider adapter checks');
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
        if (previousStepUpMode === undefined) delete process.env.ADMIN_STEP_UP_MODE;
        else process.env.ADMIN_STEP_UP_MODE = previousStepUpMode;
        if (previousPolicyMode === undefined) delete process.env.ADMIN_ENDPOINT_POLICY_MODE;
        else process.env.ADMIN_ENDPOINT_POLICY_MODE = previousPolicyMode;
        if (previousBulkMode === undefined) delete process.env.ADMIN_BULK_RATE_LIMIT_MODE;
        else process.env.ADMIN_BULK_RATE_LIMIT_MODE = previousBulkMode;
        if (previousBulkLimit === undefined) delete process.env.ADMIN_BULK_RATE_LIMIT_BILLING_BULK_MAX_ATTEMPTS;
        else process.env.ADMIN_BULK_RATE_LIMIT_BILLING_BULK_MAX_ATTEMPTS = previousBulkLimit;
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
