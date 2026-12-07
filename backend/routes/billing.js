const { logFailure } = require('../lib/secretSecurity');
const express = require('express');
const crypto = require('node:crypto');
const { isPublicAddress } = require('../lib/publicHttpsRequest');
const { readLimitedResponseText, discardResponseBody } = require('../lib/responseBodyLimit');
const prisma = require('../prisma/client');
const { decryptAtRestVerified, getClientIp } = require('../lib/security');
const adminBillingStore = require('../admin/adminBillingStore');
const {
    resolveBillingWebhookSigningSecrets,
    verifyBillingWebhookSignature,
    applyBillingProviderEvent,
} = require('../lib/billingWebhook');
const { TtlCache } = require('../lib/ttlCache');
const { appendOrganizationAuditEvent } = require('../org/v3/auditLedger');

const router = express.Router();

const COUNTRY_TO_CURRENCY = {
    IN: 'INR',
    US: 'USD',
    GB: 'GBP',
    CA: 'CAD',
    AU: 'AUD',
    DE: 'EUR',
    FR: 'EUR',
    ES: 'EUR',
    IT: 'EUR',
    PT: 'EUR',
    NL: 'EUR',
    IE: 'EUR',
};

const GEO_LOOKUP_TIMEOUT_MS = 1200;
const GEO_CACHE_TTL_MS = 10 * 60 * 1000;
const countryCache = new TtlCache({ ttlMs: GEO_CACHE_TTL_MS, maxEntries: 5_000 });
const ADMIN_BILLING_METADATA_KEY = 'adminBillingState';
const BILLING_WEBHOOK_EVENT_TYPES = new Set(['invoice.paid', 'invoice.void', 'invoice.past_due']);
const BILLING_WEBHOOK_PROVIDERS = new Set(['external', 'manual_import', 'stripe', 'razorpay', 'paddle', 'chargebee']);

function normalizeCountryCode(value) {
    const safe = String(value || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(safe)) return '';
    if (safe === 'XX' || safe === 'ZZ' || safe === 'T1' || safe === 'A1') return '';
    return safe;
}

function normalizeClientIp(value) {
    let safe = String(value || '').trim();
    if (!safe) return '';
    if (safe.includes(',')) {
        safe = safe.split(',')[0].trim();
    }
    if (safe.startsWith('::ffff:')) {
        safe = safe.slice(7);
    }
    if (safe.startsWith('[') && safe.endsWith(']')) {
        safe = safe.slice(1, -1);
    }
    return safe;
}

async function lookupCountryFromIp(clientIp) {
    const normalizedIp = normalizeClientIp(clientIp);
    const hasPublicClientIp = isPublicAddress(normalizedIp);
    const cacheKey = hasPublicClientIp ? normalizedIp : '__server_egress__';
    const cached = countryCache.get(cacheKey);
    if (cached) return cached;

    const geoLookupUrl = hasPublicClientIp
        ? `https://ipapi.co/${encodeURIComponent(normalizedIp)}/country/`
        : 'https://ipapi.co/country/';
    if (typeof fetch !== 'function') return '';

    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), GEO_LOOKUP_TIMEOUT_MS);

    try {
        const response = await fetch(geoLookupUrl, {
            method: 'GET',
            headers: {
                Accept: 'text/plain',
                'User-Agent': 'zerokey-billing-context/1.0',
            },
            redirect: 'error',
            signal: controller.signal,
        });

        if (!response.ok) {
            await discardResponseBody(response);
            return '';
        }

        const bodyText = await readLimitedResponseText(response, 256);
        const countryCode = normalizeCountryCode(bodyText);
        if (!countryCode) return '';

        countryCache.set(cacheKey, countryCode);
        return countryCode;
    } catch {
        return '';
    } finally {
        clearTimeout(timeoutHandle);
    }
}

function getCountryFromAcceptLanguage(req) {
    const acceptLanguage = String(req.headers?.['accept-language'] || '').trim();
    if (!acceptLanguage) return '';
    const first = acceptLanguage.split(',')[0] || '';
    const match = first.match(/[-_]([A-Za-z]{2})$/);
    if (!match?.[1]) return '';
    return normalizeCountryCode(match[1]);
}

function resolveCurrency(countryCode) {
    const safe = normalizeCountryCode(countryCode);
    if (!safe) return 'USD';
    return COUNTRY_TO_CURRENCY[safe] || 'USD';
}

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function safeJsonParse(value) {
    const safe = String(value || '').trim();
    if (!safe) return null;
    try {
        return JSON.parse(safe);
    } catch {
        return null;
    }
}

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

function clampInt(value, min, max, fallback = min) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function normalizeCurrencyCode(value) {
    const safe = String(value || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(safe)) return 'USD';
    return safe;
}

function normalizeIsoDateOrEmpty(value) {
    const safe = String(value || '').trim();
    if (!safe) return '';
    const date = new Date(safe);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString();
}

function parseOrganizationPrivateMetadata(rawMetadata) {
    const revealed = decryptAtRestVerified(rawMetadata, 'orgs.organization_private_metadata');
    const parsed = safeJsonParse(revealed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
    }
    return {};
}

function sanitizeBillingInvoices(value) {
    const rows = Array.isArray(value) ? value : [];
    return rows.map((row, index) => {
        const payload = toObjectOrEmpty(row);
        const amountDueCents = clampInt(payload.amountDueCents, 0, 100000000, 0);
        const amountPaidCents = clampInt(payload.amountPaidCents, 0, amountDueCents, 0);
        return {
            id: sanitizeText(payload.id, 120) || `inv_${index + 1}`,
            number: sanitizeText(payload.number, 40) || `ZK-INV-${String(index + 1).padStart(5, '0')}`,
            status: sanitizeText(payload.status, 40).toLowerCase() || 'open',
            amountDueCents,
            amountPaidCents,
            currencyCode: normalizeCurrencyCode(payload.currencyCode),
            issuedAt: normalizeIsoDateOrEmpty(payload.issuedAt),
            dueAt: normalizeIsoDateOrEmpty(payload.dueAt),
            paidAt: normalizeIsoDateOrEmpty(payload.paidAt),
            periodStart: normalizeIsoDateOrEmpty(payload.periodStart),
            periodEnd: normalizeIsoDateOrEmpty(payload.periodEnd),
            notes: sanitizeText(payload.notes, 500),
            lineItems: Array.isArray(payload.lineItems) ? payload.lineItems : [],
        };
    }).slice(0, 200);
}

function resolveBillingStateFromMetadata(metadata) {
    const state = toObjectOrEmpty(metadata?.[ADMIN_BILLING_METADATA_KEY]);
    return {
        subscription: toObjectOrEmpty(state.subscription),
        invoices: sanitizeBillingInvoices(state.invoices),
        paymentMethods: Array.isArray(state.paymentMethods) ? state.paymentMethods : [],
        webhookEvents: Array.isArray(state.webhookEvents)
            ? state.webhookEvents
                .map((entry) => {
                    const row = toObjectOrEmpty(entry);
                    return {
                        eventId: sanitizeText(row.eventId, 180),
                        eventType: sanitizeText(row.eventType, 60).toLowerCase(),
                        invoiceId: sanitizeText(row.invoiceId, 120),
                        processedAt: normalizeIsoDateOrEmpty(row.processedAt),
                        result: sanitizeText(row.result, 40),
                        provider: sanitizeText(row.provider, 80),
                        payloadDigest: sanitizeText(row.payloadDigest, 128),
                    };
                })
                .filter((entry) => Boolean(entry.eventId))
                .slice(0, 250)
            : [],
        providerSync: toObjectOrEmpty(state.providerSync),
        updatedAt: normalizeIsoDateOrEmpty(state.updatedAt) || new Date().toISOString(),
    };
}

function validateBillingWebhookPayload(body = {}) {
    const organizationId = sanitizeText(body.organizationId, 120);
    const eventId = sanitizeText(body.eventId, 180);
    const invoiceId = sanitizeText(body.invoiceId, 120);
    const eventType = sanitizeText(body.eventType, 60).toLowerCase();
    const provider = sanitizeText(body.provider, 80).toLowerCase() || 'external';
    if (!organizationId || !eventId || !invoiceId || !BILLING_WEBHOOK_EVENT_TYPES.has(eventType)) {
        return {
            ok: false,
            statusCode: 400,
            code: 'BILLING_WEBHOOK_VALIDATION_FAILED',
            error: 'organizationId, eventId, invoiceId, and supported eventType are required.',
        };
    }
    if (!BILLING_WEBHOOK_PROVIDERS.has(provider)) {
        return {
            ok: false,
            statusCode: 400,
            code: 'BILLING_WEBHOOK_PROVIDER_UNSUPPORTED',
            error: 'Unsupported billing webhook provider.',
        };
    }
    if (provider === 'stripe' && !eventId.startsWith('evt_')) {
        return {
            ok: false,
            statusCode: 400,
            code: 'BILLING_WEBHOOK_PROVIDER_SCHEMA_INVALID',
            error: 'Stripe webhook event id must start with evt_.',
        };
    }
    if (eventType === 'invoice.paid' && (!Number.isSafeInteger(body.amountPaidCents) || body.amountPaidCents < 0)) {
        return {
            ok: false,
            statusCode: 400,
            code: 'BILLING_WEBHOOK_PROVIDER_SCHEMA_INVALID',
            error: 'A payment event requires a non-negative integer amountPaidCents.',
        };
    }
    const currency = body.currencyCode;
    if (currency !== undefined && (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))) {
        return {
            ok: false,
            statusCode: 400,
            code: 'BILLING_WEBHOOK_PROVIDER_SCHEMA_INVALID',
            error: 'currencyCode must be a three-letter uppercase currency code.',
        };
    }
    return {
        ok: true,
        organizationId,
        eventId,
        invoiceId,
        eventType,
        provider,
    };
}

router.get('/context', async (req, res) => {
    const clientIp = normalizeClientIp(getClientIp(req));
    const geoCountry = await lookupCountryFromIp(clientIp);
    const languageCountry = getCountryFromAcceptLanguage(req);
    const countryCode = geoCountry || languageCountry || 'US';
    const currencyCode = resolveCurrency(countryCode);
    const source = geoCountry ? 'ip_geolocation' : (languageCountry ? 'accept_language' : 'fallback');

    res.json({
        countryCode,
        currencyCode,
        source,
    });
});

router.post('/webhooks/provider', async (req, res) => {
    const signingSecrets = resolveBillingWebhookSigningSecrets();
    const signatureCheck = verifyBillingWebhookSignature(req, signingSecrets);
    if (!signatureCheck.valid) {
        const statusCode = signatureCheck.code === 'BILLING_WEBHOOK_DISABLED' ? 503 : 401;
        return res.status(statusCode).json({
            error: 'Billing webhook signature validation failed.',
            code: signatureCheck.code,
        });
    }

    const payloadValidation = validateBillingWebhookPayload(req.body || {});
    if (!payloadValidation.ok) {
        return res.status(payloadValidation.statusCode || 400).json({
            error: payloadValidation.error || 'Invalid billing webhook payload.',
            code: payloadValidation.code || 'BILLING_WEBHOOK_VALIDATION_FAILED',
        });
    }
    const { organizationId, eventId, invoiceId, eventType, provider } = payloadValidation;
    const payloadDigest = crypto.createHash('sha256').update(req.rawBody).digest('hex');
    const duplicateResponse = receipt => ({ status: 200, body: {
        accepted: true, duplicate: true, organizationId, eventId, eventType, invoiceId,
        processedAt: receipt.processedAt,
    } });

    try {
        const settlement = await prisma.$transaction(async (tx) => {
            const organization = await tx.organization.findUnique({
                where: { id: organizationId },
                select: { id: true, updatedAt: true, encryptedPrivateMetadata: true },
            });
            if (!organization) {
                return { status: 404, body: { error: 'Organization not found.', code: 'ORG_NOT_FOUND' } };
            }

            await adminBillingStore.ensureAdminBillingTables(tx);
            const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            let previous = await adminBillingStore.getAdminBillingWebhookEvent(tx, organizationId, provider, eventId);
            let invoice = await adminBillingStore.getAdminBillingInvoice(tx, organizationId, invoiceId);
            if (!previous && !invoice && metadata[ADMIN_BILLING_METADATA_KEY]) {
                const existingStore = await adminBillingStore.getAdminBillingStateFromStore(tx, organizationId);
                if (!existingStore) {
                    const legacy = resolveBillingStateFromMetadata(metadata);
                    if (legacy.invoices.some((row) => row.id === invoiceId)
                        || legacy.webhookEvents.some((row) => row.eventId === eventId)) {
                        await adminBillingStore.migrateMetadataBillingStateToStore(tx, {
                            organizationId,
                            state: legacy,
                        });
                        previous = await adminBillingStore.getAdminBillingWebhookEvent(tx, organizationId, provider, eventId);
                        invoice = await adminBillingStore.getAdminBillingInvoice(tx, organizationId, invoiceId);
                    }
                }
            }

            if (previous) {
                return duplicateResponse(adminBillingStore.assertMatchingBillingWebhookReceipt(previous, { invoiceId, eventType, provider, payloadDigest }));
            }
            if (!invoice) {
                return { status: 404, body: { error: 'Invoice not found.', code: 'BILLING_INVOICE_NOT_FOUND' } };
            }
            if (req.body.currencyCode && req.body.currencyCode !== invoice.currencyCode) {
                return { status: 409, body: { error: 'Billing event currency does not match the invoice.', code: 'BILLING_CURRENCY_CONFLICT' } };
            }

            const nowIso = new Date().toISOString();
            const nextInvoice = applyBillingProviderEvent(invoice, eventType, req.body.amountPaidCents, nowIso);
            const result = nextInvoice === invoice ? 'ignored' : 'applied';
            const recorded = await adminBillingStore.settleAdminBillingWebhook(tx, organizationId, {
                invoice: result === 'applied' ? nextInvoice : undefined,
                event: { eventId, eventType, invoiceId, processedAt: nowIso, result, provider, payloadDigest },
                providerSync: { provider, lastWebhookAt: nowIso, lastEventId: eventId, lastEventType: eventType, lastResult: result },
            });
            if (recorded.duplicate) return duplicateResponse(recorded.receipt);
            await tx.organization.update({
                where: { id: organizationId, updatedAt: organization.updatedAt },
                data: { updatedAt: new Date(Math.max(Date.now(), organization.updatedAt.getTime() + 1)) },
            });
            await appendOrganizationAuditEvent(tx, {
                organizationId,
                actionType: 'billing_webhook_event_processed',
                targetType: 'organization_billing_invoice',
                targetId: invoiceId,
                metadata: { eventId, eventType, provider, result,
                    amountPaidCents: nextInvoice.amountPaidCents, nextStatus: nextInvoice.status },
            });

            return { status: 200, body: {
                accepted: true, duplicate: false, organizationId, eventId, eventType,
                invoice: nextInvoice, processedAt: nowIso,
            } };
        });
        return res.status(settlement.status).json(settlement.body);
    } catch (error) {
        if (error?.code === 'BILLING_EVENT_CONFLICT') {
            return res.status(409).json({ error: 'Billing event conflicts with an existing receipt.', code: error.code });
        }
        if (['P2025', 'P2034', 'P2028', 'BILLING_INVOICE_CONFLICT', 'BILLING_INVOICE_MISSING'].includes(error?.code)) {
            return res.status(503).json({ error: 'Billing settlement is temporarily busy.', code: 'BILLING_WEBHOOK_RETRY' });
        }
        logFailure('Billing webhook settlement');
        return res.status(500).json({
            error: 'Unable to process billing webhook.',
            code: 'BILLING_WEBHOOK_PROCESSING_FAILED',
        });
    }
});

module.exports = router;
