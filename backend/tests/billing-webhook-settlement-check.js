const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'jwtsecrettestpepper-0123456789abcdef';
process.env.EMAIL_LOOKUP_PEPPER = process.env.EMAIL_LOOKUP_PEPPER || 'emaillookuptestpepper-0123456789abcdef';
process.env.EMAIL_ENCRYPTION_KEY = process.env.EMAIL_ENCRYPTION_KEY || 'emailencryptiontestkey-0123456789abcdef';
process.env.DATA_AT_REST_KEY = process.env.DATA_AT_REST_KEY || 'atresttestkey-0123456789abcdef';
process.env.BILLING_WEBHOOK_SIGNING_SECRET = process.env.BILLING_WEBHOOK_SIGNING_SECRET || 'billing-webhook-test-secret';

const { createApp } = require('../server');
const prisma = require('../prisma/client');
const adminBillingStore = require('../admin/adminBillingStore');
const { encryptEmail, hashEmailLookup } = require('../lib/security');
const { hashAuthVerifier, hashRecoveryVerifier } = require('../lib/secretHash');
const { decryptAtRest } = require('../lib/security');

let baseUrl = 'http://127.0.0.1:0';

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

function createWebhookSignature(timestampSec, payload, secret) {
    const canonical = `${timestampSec}.${JSON.stringify(payload)}`;
    const digest = crypto
        .createHmac('sha256', secret)
        .update(canonical, 'utf8')
        .digest('hex');
    return `v1=${digest}`;
}

function parseOrganizationMetadata(rawEncryptedPrivateMetadata) {
    const raw = String(rawEncryptedPrivateMetadata || '').trim();
    if (!raw) return {};
    const revealed = decryptAtRest(raw, 'orgs.organization_private_metadata');
    try {
        const parsed = JSON.parse(revealed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
        }
    } catch (_error) {
        // ignore parse errors
    }
    return {};
}

async function seedUser(suffix) {
    const email = `billing-webhook-${suffix}@example.com`;
    return prisma.user.create({
        data: {
            emailLookupHash: hashEmailLookup(email),
            emailEncrypted: encryptEmail(email),
            passwordHash: hashAuthVerifier(`BillingWebhookPassword!${suffix}`),
            recoveryHash: hashRecoveryVerifier(`BILLING-WEBHOOK-RECOVERY-${suffix}`),
        },
    });
}

async function seedOrganizationWithInvoice(suffix, createdByUserId) {
    const invoiceId = `inv_${suffix}`;
    const nowIso = new Date().toISOString();
    const org = await prisma.organization.create({
        data: {
            name: `Webhook Billing Org ${suffix}`,
            slug: `webhook-billing-org-${suffix}`.slice(0, 80),
            createdByUserId,
            encryptedPrivateMetadata: JSON.stringify({
                adminBillingState: {
                    subscription: {
                        planId: 'business',
                        status: 'active',
                        billingCycle: 'monthly',
                        seatLimit: 25,
                        unitAmountCents: 999,
                        currencyCode: 'USD',
                        autoRenew: true,
                        currentPeriodStart: nowIso,
                        currentPeriodEnd: nowIso,
                        trialEndsAt: '',
                        updatedAt: nowIso,
                    },
                    invoices: [
                        {
                            id: invoiceId,
                            number: 'ZK-INV-00001',
                            status: 'open',
                            amountDueCents: 25000,
                            amountPaidCents: 0,
                            currencyCode: 'USD',
                            issuedAt: nowIso,
                            dueAt: nowIso,
                            paidAt: '',
                            periodStart: nowIso,
                            periodEnd: nowIso,
                            notes: 'seed invoice',
                            lineItems: [],
                        },
                    ],
                    paymentMethods: [],
                    webhookEvents: [],
                    providerSync: {},
                    updatedAt: nowIso,
                },
            }),
        },
    });
    return {
        organizationId: org.id,
        invoiceId,
    };
}

async function cleanupFixture(fixture) {
    if (!fixture?.organizationId) return;
    await prisma.organization.deleteMany({
        where: {
            id: fixture.organizationId,
        },
    }).catch(() => null);
    if (fixture.createdByUserId) {
        await prisma.user.deleteMany({
            where: {
                id: fixture.createdByUserId,
            },
        }).catch(() => null);
    }
}

async function run() {
    const previousSigningSecret = process.env.BILLING_WEBHOOK_SIGNING_SECRET;
    const previousPreviousSigningSecret = process.env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET;
    process.env.BILLING_WEBHOOK_SIGNING_SECRET = 'billing-webhook-rotated-secret';
    process.env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET = 'billing-webhook-test-secret';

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
        const createdByUser = await seedUser(suffix);
        fixture = await seedOrganizationWithInvoice(suffix, createdByUser.id);
        fixture.createdByUserId = createdByUser.id;
        const oldSecret = String(process.env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET || '').trim();
        const currentSecret = String(process.env.BILLING_WEBHOOK_SIGNING_SECRET || '').trim();
        const timestampSec = Math.floor(Date.now() / 1000).toString();
        const eventPayload = {
            organizationId: fixture.organizationId,
            eventId: `evt_paid_${suffix}`,
            eventType: 'invoice.paid',
            invoiceId: fixture.invoiceId,
            amountPaidCents: 25000,
            provider: 'stripe',
        };
        const signature = createWebhookSignature(timestampSec, eventPayload, oldSecret);

        const settleResponse = await request('/api/billing/webhooks/provider', {
            method: 'POST',
            headers: {
                'x-zerokey-billing-ts': timestampSec,
                'x-zerokey-billing-signature': signature,
            },
            body: eventPayload,
        });
        assert.equal(settleResponse.status, 200, 'webhook settlement should return 200');
        assert.equal(Boolean(settleResponse.body?.accepted), true, 'webhook must be accepted');
        assert.equal(Boolean(settleResponse.body?.duplicate), false, 'first webhook should not be duplicate');
        assert.equal(String(settleResponse.body?.invoice?.status || ''), 'paid', 'invoice should become paid');

        const invalidStripeSchemaPayload = {
            organizationId: fixture.organizationId,
            eventId: `not_evt_${suffix}`,
            eventType: 'invoice.paid',
            invoiceId: fixture.invoiceId,
            amountPaidCents: 25000,
            provider: 'stripe',
        };
        const invalidStripeSchemaSignature = createWebhookSignature(timestampSec, invalidStripeSchemaPayload, currentSecret);
        const invalidSchemaResponse = await request('/api/billing/webhooks/provider', {
            method: 'POST',
            headers: {
                'x-zerokey-billing-ts': timestampSec,
                'x-zerokey-billing-signature': invalidStripeSchemaSignature,
            },
            body: invalidStripeSchemaPayload,
        });
        assert.equal(invalidSchemaResponse.status, 400, 'invalid provider schema should be rejected');
        assert.equal(String(invalidSchemaResponse.body?.code || ''), 'BILLING_WEBHOOK_PROVIDER_SCHEMA_INVALID');

        const duplicateResponse = await request('/api/billing/webhooks/provider', {
            method: 'POST',
            headers: {
                'x-zerokey-billing-ts': timestampSec,
                'x-zerokey-billing-signature': signature,
            },
            body: eventPayload,
        });
        assert.equal(duplicateResponse.status, 200, 'duplicate webhook should still return 200');
        assert.equal(Boolean(duplicateResponse.body?.duplicate), true, 'duplicate event should be idempotent');

        const invalidSignatureResponse = await request('/api/billing/webhooks/provider', {
            method: 'POST',
            headers: {
                'x-zerokey-billing-ts': timestampSec,
                'x-zerokey-billing-signature': 'v1=invalid',
            },
            body: eventPayload,
        });
        assert.equal(invalidSignatureResponse.status, 401, 'invalid signature should be rejected');

        const savedOrg = await prisma.organization.findUnique({
            where: {
                id: fixture.organizationId,
            },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        const metadata = parseOrganizationMetadata(savedOrg?.encryptedPrivateMetadata || '');
        const billingState = metadata.adminBillingState || {};
        const invoiceRows = Array.isArray(billingState.invoices) ? billingState.invoices : [];
        const updatedInvoice = invoiceRows.find((entry) => String(entry?.id || '') === fixture.invoiceId);
        assert.ok(updatedInvoice, 'updated invoice should persist in metadata');
        assert.equal(String(updatedInvoice.status || ''), 'paid', 'persisted invoice must stay paid');
        const webhookEvents = Array.isArray(billingState.webhookEvents) ? billingState.webhookEvents : [];
        const matchingEvents = webhookEvents.filter((entry) => String(entry?.eventId || '') === eventPayload.eventId);
        assert.equal(matchingEvents.length, 1, 'idempotent event should be recorded once');

        const storedBillingState = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);
        assert.ok(storedBillingState, 'webhook settlement should persist normalized billing state');
        const storedInvoice = (storedBillingState.invoices || [])
            .find((entry) => String(entry?.id || '') === fixture.invoiceId);
        assert.ok(storedInvoice, 'webhook-updated invoice should exist in normalized store');
        assert.equal(String(storedInvoice.status || ''), 'paid');
        const storedEvents = (storedBillingState.webhookEvents || [])
            .filter((entry) => String(entry?.eventId || '') === eventPayload.eventId);
        assert.equal(storedEvents.length, 1, 'normalized webhook event should be idempotent');
        assert.equal(String(storedBillingState.providerSync?.provider || ''), 'stripe');

        console.log('PASS: billing webhook settlement signature + idempotency checks');
    } finally {
        if (previousSigningSecret === undefined) delete process.env.BILLING_WEBHOOK_SIGNING_SECRET;
        else process.env.BILLING_WEBHOOK_SIGNING_SECRET = previousSigningSecret;
        if (previousPreviousSigningSecret === undefined) delete process.env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET;
        else process.env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET = previousPreviousSigningSecret;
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
