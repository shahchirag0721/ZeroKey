const crypto = require('node:crypto');
const { looksLikeWeakSecret, MIN_PRODUCTION_SECRET_LENGTH } = require('./productionSecurityConfig');

const CLOCK_SKEW_SECONDS = 300;

function safeTimingEqual(expected, received) {
    const first = Buffer.from(expected, 'utf8');
    const secondRaw = Buffer.from(received, 'utf8');
    const second = secondRaw.length === first.length ? secondRaw : Buffer.alloc(first.length);
    return crypto.timingSafeEqual(first, second) && secondRaw.length === first.length;
}

function resolveBillingWebhookSigningSecrets(env = process.env) {
    const list = String(env.BILLING_WEBHOOK_SIGNING_SECRETS || '').trim();
    const candidates = list ? list.split(',') : [
        env.BILLING_WEBHOOK_SIGNING_SECRET,
        env.BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET,
    ];
    return [...new Set(candidates.map((value) => String(value || '').trim()))].filter((value) => (
        value.length >= MIN_PRODUCTION_SECRET_LENGTH && !looksLikeWeakSecret(value)
    ));
}

function verifyBillingWebhookSignature(req, signingSecrets, nowSec = Math.floor(Date.now() / 1000)) {
    if (!signingSecrets.length) return { valid: false, code: 'BILLING_WEBHOOK_DISABLED' };
    const timestamp = String(req.headers['x-zerokey-billing-ts'] || '').trim();
    const signature = String(req.headers['x-zerokey-billing-signature'] || '').trim();
    if (!timestamp || !signature) return { valid: false, code: 'BILLING_WEBHOOK_SIGNATURE_REQUIRED' };
    if (!/^\d{9,11}$/.test(timestamp) || !Buffer.isBuffer(req.rawBody) || !req.rawBody.length) {
        return { valid: false, code: 'BILLING_WEBHOOK_SIGNATURE_INVALID' };
    }
    if (Math.abs(nowSec - Number(timestamp)) > CLOCK_SKEW_SECONDS) {
        return { valid: false, code: 'BILLING_WEBHOOK_STALE' };
    }
    const valid = signingSecrets.some((secret) => {
        const digest = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(req.rawBody).digest('hex');
        return safeTimingEqual(`v1=${digest}`, signature);
    });
    return { valid, code: valid ? 'BILLING_WEBHOOK_OK' : 'BILLING_WEBHOOK_SIGNATURE_INVALID' };
}

function applyBillingProviderEvent(invoice, eventType, amountPaidCents, nowIso) {
    if (invoice.status === 'paid' || invoice.status === 'void') return invoice;

    if (eventType === 'invoice.paid') {
        const recordedAmount = Math.min(invoice.amountDueCents, Math.max(invoice.amountPaidCents, amountPaidCents));
        const paid = recordedAmount >= invoice.amountDueCents;
        return {
            ...invoice,
            amountPaidCents: recordedAmount,
            status: paid ? 'paid' : 'open',
            paidAt: paid ? nowIso : '',
        };
    }

    return { ...invoice, status: eventType === 'invoice.void' ? 'void' : 'uncollectible', paidAt: '' };
}

module.exports = { resolveBillingWebhookSigningSecrets, verifyBillingWebhookSignature, applyBillingProviderEvent };
