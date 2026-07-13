const express = require('express');
const crypto = require('node:crypto');
const net = require('node:net');
const prisma = require('../prisma/client');
const { decryptAtRest, encryptAtRest, getClientIp } = require('../lib/security');
const adminBillingStore = require('../admin/adminBillingStore');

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

const COUNTRY_HEADER_KEYS = [
    'cf-ipcountry',
    'x-vercel-ip-country',
    'x-country-code',
    'cloudfront-viewer-country',
    'x-appengine-country',
    'fastly-country-code',
];

const GEO_LOOKUP_TIMEOUT_MS = 1200;
const GEO_CACHE_TTL_MS = 10 * 60 * 1000;
const countryCache = new Map();
const ADMIN_BILLING_METADATA_KEY = 'adminBillingState';
const BILLING_WEBHOOK_EVENT_TYPES = new Set(['invoice.paid', 'invoice.void', 'invoice.past_due']);
const BILLING_WEBHOOK_CLOCK_SKEW_SECONDS = 300;
const BILLING_WEBHOOK_PROVIDERS = new Set(['external', 'manual_import', 'stripe', 'razorpay', 'paddle', 'chargebee']);

function normalizeCountryCode(value) {
    const safe = String(value || '').trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(safe)) return '';
    if (safe === 'XX' || safe === 'ZZ' || safe === 'T1' || safe === 'A1') return '';
    return safe;
}

function getCountryFromHeaders(req) {
    for (const key of COUNTRY_HEADER_KEYS) {
        const raw = req.headers?.[key];
        const normalized = normalizeCountryCode(raw);
        if (normalized) return normalized;
    }
    return '';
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

function isPrivateIpv4(ipAddress) {
    const [a, b] = ipAddress.split('.').map((part) => Number.parseInt(part, 10));
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    return false;
}

function isPrivateIpv6(ipAddress) {
    const safe = ipAddress.toLowerCase();
    if (safe === '::1' || safe === '::') return true;
    if (safe.startsWith('fc') || safe.startsWith('fd')) return true;
    if (safe.startsWith('fe80')) return true;
    return false;
}

function isPublicRoutableIp(ipAddress) {
    const safe = normalizeClientIp(ipAddress);
    const version = net.isIP(safe);
    if (!version) return false;
    if (version === 4) return !isPrivateIpv4(safe);
    return !isPrivateIpv6(safe);
}

function getCachedCountry(cacheKey) {
    const record = countryCache.get(cacheKey);
    if (!record) return '';
    if (Date.now() > record.expiresAt) {
        countryCache.delete(cacheKey);
        return '';
    }
    return record.countryCode;
}

function setCachedCountry(cacheKey, countryCode) {
    countryCache.set(cacheKey, {
        countryCode,
        expiresAt: Date.now() + GEO_CACHE_TTL_MS,
    });
}

async function lookupCountryFromIp(clientIp) {
    const normalizedIp = normalizeClientIp(clientIp);
    const hasPublicClientIp = isPublicRoutableIp(normalizedIp);
    const cacheKey = hasPublicClientIp ? normalizedIp : '__server_egress__';
    const cached = getCachedCountry(cacheKey);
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
            signal: controller.signal,
        });

        if (!response.ok) return '';

        const bodyText = await response.text();
        const countryCode = normalizeCountryCode(bodyText);
        if (!countryCode) return '';

        setCachedCountry(cacheKey, countryCode);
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

function safeJsonString(value) {
    try {
        return JSON.stringify(value ?? {});
    } catch {
        return '{}';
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

function revealAtRest(value, context) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    return decryptAtRest(raw, `orgs.${context}`);
}

function protectAtRest(value, context) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    return encryptAtRest(raw, `orgs.${context}`);
}

function parseOrganizationPrivateMetadata(rawMetadata) {
    const revealed = revealAtRest(rawMetadata, 'organization_private_metadata');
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
                    };
                })
                .filter((entry) => Boolean(entry.eventId))
                .slice(0, 250)
            : [],
        providerSync: toObjectOrEmpty(state.providerSync),
        updatedAt: normalizeIsoDateOrEmpty(state.updatedAt) || new Date().toISOString(),
    };
}

async function resolveBillingStateForOrganization(organization, metadata) {
    const fallbackState = resolveBillingStateFromMetadata(metadata);
    const organizationId = sanitizeText(organization?.id, 120);
    if (!organizationId) return fallbackState;

    const storedState = await adminBillingStore.getAdminBillingStateFromStore(prisma, organizationId).catch(() => null);
    if (storedState) {
        return {
            ...fallbackState,
            ...storedState,
            paymentMethods: Array.isArray(storedState.paymentMethods) && storedState.paymentMethods.length > 0
                ? storedState.paymentMethods
                : fallbackState.paymentMethods,
        };
    }

    if (toObjectOrEmpty(metadata)[ADMIN_BILLING_METADATA_KEY]) {
        await prisma.$transaction(async (tx) => {
            await adminBillingStore.migrateMetadataBillingStateToStore(tx, {
                organizationId,
                state: fallbackState,
            });
        }).catch(() => null);
    }

    return fallbackState;
}

async function persistBillingStateToStore(tx, organizationId, state) {
    return adminBillingStore.upsertAdminBillingStateInStore(tx, organizationId, state);
}

function safeTimingEqual(a, b) {
    const first = Buffer.from(String(a || ''), 'utf8');
    const second = Buffer.from(String(b || ''), 'utf8');
    if (first.length !== second.length) return false;
    try {
        return crypto.timingSafeEqual(first, second);
    } catch {
        return false;
    }
}

function verifyBillingWebhookSignature(req, secret) {
    const secrets = Array.isArray(secret)
        ? secret
        : [secret];
    const safeSecrets = secrets
        .map((value) => String(value || '').trim())
        .filter((value) => value.length > 0);
    if (safeSecrets.length === 0) {
        return { valid: false, code: 'BILLING_WEBHOOK_DISABLED' };
    }
    const timestampRaw = String(req.headers['x-zerokey-billing-ts'] || '').trim();
    const signatureRaw = String(req.headers['x-zerokey-billing-signature'] || '').trim();
    if (!timestampRaw || !signatureRaw) {
        return { valid: false, code: 'BILLING_WEBHOOK_SIGNATURE_REQUIRED' };
    }
    const timestampSec = Number.parseInt(timestampRaw, 10);
    if (!Number.isFinite(timestampSec)) {
        return { valid: false, code: 'BILLING_WEBHOOK_SIGNATURE_INVALID' };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - timestampSec) > BILLING_WEBHOOK_CLOCK_SKEW_SECONDS) {
        return { valid: false, code: 'BILLING_WEBHOOK_STALE' };
    }
    const payloadText = safeJsonString(req.body || {});
    const canonical = `${timestampRaw}.${payloadText}`;
    for (let index = 0; index < safeSecrets.length; index += 1) {
        const digest = crypto.createHmac('sha256', safeSecrets[index]).update(canonical, 'utf8').digest('hex');
        const expected = `v1=${digest}`;
        if (safeTimingEqual(expected, signatureRaw)) {
            return {
                valid: true,
                code: 'BILLING_WEBHOOK_OK',
                matchedSecretIndex: index,
            };
        }
    }
    return { valid: false, code: 'BILLING_WEBHOOK_SIGNATURE_INVALID' };
}

function resolveBillingWebhookSigningSecrets() {
    const explicitList = String(process.env.BILLING_WEBHOOK_SIGNING_SECRETS || '').trim();
    if (explicitList) {
        return explicitList
            .split(',')
            .map((value) => value.trim())
            .filter((value) => value.length > 0);
    }
    const primary = String(process.env.BILLING_WEBHOOK_SIGNING_SECRET || '').trim();
    const previous = String(process.env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET || '').trim();
    const candidates = [primary, previous].filter((value) => value.length > 0);
    return Array.from(new Set(candidates));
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
    if (eventType === 'invoice.paid') {
        const amountPaidRaw = body.amountPaidCents;
        if (amountPaidRaw !== undefined && amountPaidRaw !== null && amountPaidRaw !== '') {
            const amountPaid = Number.parseInt(String(amountPaidRaw), 10);
            if (!Number.isFinite(amountPaid) || amountPaid < 0) {
                return {
                    ok: false,
                    statusCode: 400,
                    code: 'BILLING_WEBHOOK_PROVIDER_SCHEMA_INVALID',
                    error: 'amountPaidCents must be a non-negative integer when present.',
                };
            }
        }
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
    const headerCountry = getCountryFromHeaders(req);
    const geoCountry = headerCountry ? '' : await lookupCountryFromIp(clientIp);
    const languageCountry = getCountryFromAcceptLanguage(req);
    const countryCode = headerCountry || geoCountry || languageCountry || 'US';
    const currencyCode = resolveCurrency(countryCode);
    const source = headerCountry
        ? 'ip_country_header'
        : (geoCountry ? 'ip_geolocation' : (languageCountry ? 'accept_language' : 'fallback'));

    res.json({
        ipAddress: clientIp || null,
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
    const organizationId = payloadValidation.organizationId;
    const eventId = payloadValidation.eventId;
    const invoiceId = payloadValidation.invoiceId;
    const eventType = payloadValidation.eventType;
    const provider = payloadValidation.provider;

    try {
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return res.status(404).json({
                error: 'Organization not found.',
                code: 'ORG_NOT_FOUND',
            });
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const billingState = await resolveBillingStateForOrganization(organization, metadata);
        const existingEvent = billingState.webhookEvents.find((entry) => entry.eventId === eventId);
        if (existingEvent) {
            return res.json({
                accepted: true,
                duplicate: true,
                organizationId,
                eventId,
                eventType,
                invoiceId,
                processedAt: existingEvent.processedAt || new Date().toISOString(),
            });
        }

        const currentInvoices = Array.isArray(billingState.invoices) ? billingState.invoices : [];
        const invoiceIndex = currentInvoices.findIndex((invoice) => invoice.id === invoiceId);
        if (invoiceIndex < 0) {
            return res.status(404).json({
                error: 'Invoice not found.',
                code: 'ORG_NOT_FOUND',
            });
        }

        const nowIso = new Date().toISOString();
        const amountPaidCents = clampInt(req.body?.amountPaidCents, 0, currentInvoices[invoiceIndex].amountDueCents, currentInvoices[invoiceIndex].amountDueCents);
        const nextInvoice = {
            ...currentInvoices[invoiceIndex],
        };

        if (eventType === 'invoice.paid') {
            nextInvoice.status = 'paid';
            nextInvoice.amountPaidCents = amountPaidCents;
            nextInvoice.paidAt = nowIso;
        } else if (eventType === 'invoice.void') {
            nextInvoice.status = 'void';
            nextInvoice.paidAt = '';
        } else if (eventType === 'invoice.past_due') {
            nextInvoice.status = 'uncollectible';
            nextInvoice.paidAt = '';
        }

        const nextInvoices = [
            ...currentInvoices.slice(0, invoiceIndex),
            nextInvoice,
            ...currentInvoices.slice(invoiceIndex + 1),
        ];
        const nextWebhookEvents = [
            {
                eventId,
                eventType,
                invoiceId,
                processedAt: nowIso,
                result: 'applied',
                provider,
                payloadDigest: crypto
                    .createHash('sha256')
                    .update(safeJsonString(req.body || {}), 'utf8')
                    .digest('hex'),
            },
            ...billingState.webhookEvents,
        ].slice(0, 250);
        const nextBillingState = {
            ...billingState,
            invoices: nextInvoices,
            webhookEvents: nextWebhookEvents,
            providerSync: {
                provider,
                lastWebhookAt: nowIso,
                lastEventId: eventId,
                lastEventType: eventType,
                lastResult: 'applied',
            },
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            [ADMIN_BILLING_METADATA_KEY]: nextBillingState,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await persistBillingStateToStore(tx, organizationId, nextBillingState);

            await tx.organizationActivityLog.create({
                data: {
                    organizationId,
                    actorMemberId: null,
                    actionType: 'billing_webhook_event_processed',
                    targetType: 'organization_billing_invoice',
                    targetId: invoiceId,
                    metadataJson: safeJsonString({
                        eventId,
                        eventType,
                        provider,
                        amountPaidCents: nextInvoice.amountPaidCents,
                        nextStatus: nextInvoice.status,
                    }),
                },
            });
        });

        return res.json({
            accepted: true,
            duplicate: false,
            organizationId,
            eventId,
            eventType,
            invoice: nextInvoice,
            processedAt: nowIso,
        });
    } catch (error) {
        console.error('billing webhook processing failed', error);
        return res.status(500).json({
            error: 'Unable to process billing webhook.',
            code: 'BILLING_WEBHOOK_PROCESSING_FAILED',
        });
    }
});

module.exports = router;
