const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { IncomingMessage, ServerResponse } = require('node:http');
const { Socket } = require('node:net');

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

function request(app, url, { headers = {}, body }) {
    return new Promise((resolve, reject) => {
        const socket = new Socket();
        const req = new IncomingMessage(socket);
        const payload = Buffer.from(JSON.stringify(body));
        req.method = 'POST';
        req.url = url;
        req.headers = { 'content-type': 'application/json', 'content-length': String(payload.length), ...headers };
        const res = new ServerResponse(req);
        res.end = (rawBody) => {
            socket.destroy();
            let body;
            try {
                body = JSON.parse(rawBody?.toString() ?? '');
            } catch {
                body = rawBody?.toString();
            }
            resolve({ status: res.statusCode, headers: res.getHeaders(), body });
        };
        app(req, res, (error) => {
            socket.destroy();
            reject(error ?? new Error('Webhook did not return a response.'));
        });
        req.push(payload);
        req.push(null);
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

        const settleResponse = await request(app, '/api/billing/webhooks/provider', {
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
        const invalidSchemaResponse = await request(app, '/api/billing/webhooks/provider', {
            headers: {
                'x-zerokey-billing-ts': timestampSec,
                'x-zerokey-billing-signature': invalidStripeSchemaSignature,
            },
            body: invalidStripeSchemaPayload,
        });
        assert.equal(invalidSchemaResponse.status, 400, 'invalid provider schema should be rejected');
        assert.equal(String(invalidSchemaResponse.body?.code || ''), 'BILLING_WEBHOOK_PROVIDER_SCHEMA_INVALID');

        const duplicateResponse = await request(app, '/api/billing/webhooks/provider', {
            headers: {
                'x-zerokey-billing-ts': timestampSec,
                'x-zerokey-billing-signature': signature,
            },
            body: eventPayload,
        });
        assert.equal(duplicateResponse.status, 200, 'duplicate webhook should still return 200');
        assert.equal(Boolean(duplicateResponse.body?.duplicate), true, 'duplicate event should be idempotent');

        const concurrentEvent = { ...eventPayload, eventId: `evt_concurrent_${suffix}` };
        const concurrentSignature = createWebhookSignature(timestampSec, concurrentEvent, currentSecret);
        const deliver = () => request(app, '/api/billing/webhooks/provider', {
            headers: { 'x-zerokey-billing-ts': timestampSec, 'x-zerokey-billing-signature': concurrentSignature },
            body: concurrentEvent,
        });
        const deliveries = await Promise.all([deliver(), deliver()]);
        assert.ok(deliveries.every(response => response.status === 200), 'Both matching webhook deliveries should be acknowledged');
        assert.equal(deliveries.filter(response => response.body?.duplicate).length, 1);

        const invalidSignatureResponse = await request(app, '/api/billing/webhooks/provider', {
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
        assert.ok(updatedInvoice, 'legacy invoice must remain available in its original metadata');
        assert.equal(updatedInvoice.status, 'open', 'settlement must leave the legacy snapshot unchanged');
        const webhookEvents = Array.isArray(billingState.webhookEvents) ? billingState.webhookEvents : [];
        const matchingEvents = webhookEvents.filter((entry) => String(entry?.eventId || '') === eventPayload.eventId);
        assert.equal(matchingEvents.length, 0, 'webhook receipts are stored outside legacy metadata');

        const storedBillingState = await adminBillingStore.getAdminBillingStateFromStore(prisma, fixture.organizationId);
        assert.ok(storedBillingState, 'webhook settlement should persist normalized billing state');
        const storedInvoice = (storedBillingState.invoices || [])
            .find((entry) => String(entry?.id || '') === fixture.invoiceId);
        assert.ok(storedInvoice, 'webhook-updated invoice should exist in normalized store');
        assert.equal(String(storedInvoice.status || ''), 'paid');
        const storedEvents = (storedBillingState.webhookEvents || [])
            .filter((entry) => String(entry?.eventId || '') === eventPayload.eventId);
        assert.equal(storedEvents.length, 1, 'normalized webhook event should be idempotent');
        assert.equal(storedBillingState.webhookEvents.filter(entry => entry.eventId === concurrentEvent.eventId).length, 1);
        assert.equal(String(storedBillingState.providerSync?.provider || ''), 'stripe');

        console.log('PASS: billing webhook settlement signature + idempotency checks');
    } finally {
        if (previousSigningSecret === undefined) delete process.env.BILLING_WEBHOOK_SIGNING_SECRET;
        else process.env.BILLING_WEBHOOK_SIGNING_SECRET = previousSigningSecret;
        if (previousPreviousSigningSecret === undefined) delete process.env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET;
        else process.env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET = previousPreviousSigningSecret;
        await cleanupFixture(fixture);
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
