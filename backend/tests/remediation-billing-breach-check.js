const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { applyBillingProviderEvent, resolveBillingWebhookSigningSecrets, verifyBillingWebhookSignature } = require('../lib/billingWebhook');
const { scanEmailForBreaches } = require('../lib/breachIntel');
const { readLimitedResponseText } = require('../lib/responseBodyLimit');

test('response reader bounds streamed bytes and cancels an oversized response', async () => {
    assert.equal(await readLimitedResponseText(new Response('valid'), 5), 'valid');
    let cancelled = false;
    const response = new Response(new ReadableStream({
        pull(controller) { controller.enqueue(new Uint8Array(3)); },
        cancel() { cancelled = true; },
    }));
    await assert.rejects(readLimitedResponseText(response, 5), /response exceeds the size limit/);
    assert.equal(cancelled, true);
});

test('an authorized billing envelope verifies with the exact formatted JSON bytes', () => {
    const secret = crypto.randomBytes(32).toString('hex');
    const now = 1_785_000_000;
    const rawBody = Buffer.from('{\n  "eventType": "invoice.paid",\n  "amountPaidCents": 1500\n}');
    const signature = crypto.createHmac('sha256', secret).update(`${now}.`).update(rawBody).digest('hex');
    const keys = resolveBillingWebhookSigningSecrets({ BILLING_WEBHOOK_SIGNING_SECRET: secret });
    const req = {
        headers: { 'x-zerokey-billing-ts': String(now), 'x-zerokey-billing-signature': `v1=${signature}` },
        rawBody,
    };
    assert.equal(verifyBillingWebhookSignature(req, keys, now).valid, true);
    assert.deepEqual(resolveBillingWebhookSigningSecrets({ BILLING_WEBHOOK_SIGNING_SECRET: 'a' }), []);
});

test('a partial payment remains open and a complete payment is durable', () => {
    const now = '2026-11-27T00:00:00.000Z';
    const invoice = { status: 'open', amountDueCents: 1000, amountPaidCents: 0, paidAt: '' };
    const partial = applyBillingProviderEvent(invoice, 'invoice.paid', 400, now);
    assert.deepEqual(partial, { ...invoice, amountPaidCents: 400 });
    const paid = applyBillingProviderEvent(partial, 'invoice.paid', 1000, now);
    assert.deepEqual(paid, { ...invoice, status: 'paid', amountPaidCents: 1000, paidAt: now });
    assert.strictEqual(applyBillingProviderEvent(paid, 'invoice.past_due', undefined, now), paid);
});

test('a missing breach provider produces an unavailable check with no records', async (t) => {
    const originalKey = process.env.HIBP_API_KEY;
    t.after(() => {
        if (originalKey === undefined) delete process.env.HIBP_API_KEY;
        else process.env.HIBP_API_KEY = originalKey;
    });
    delete process.env.HIBP_API_KEY;
    assert.deepEqual(await scanEmailForBreaches('sample@example.test'), { provider: 'unavailable', incidents: [] });
});

test('the configured breach provider returns verified matches or a verified empty result', async (t) => {
    const originalKey = process.env.HIBP_API_KEY;
    t.after(() => {
        if (originalKey === undefined) delete process.env.HIBP_API_KEY;
        else process.env.HIBP_API_KEY = originalKey;
    });
    process.env.HIBP_API_KEY = crypto.randomBytes(32).toString('hex');
    const provider = t.mock.method(global, 'fetch');
    provider.mock.mockImplementationOnce(async () => new Response(JSON.stringify([
        { Title: 'Example breach', BreachDate: '2020-07-22', DataClasses: ['Passwords'] },
    ]), { status: 200 }), 0);
    provider.mock.mockImplementationOnce(async () => new Response(null, { status: 404 }), 1);
    const verified = await scanEmailForBreaches('sample@example.test');
    assert.equal(verified.provider, 'hibp');
    assert.equal(verified.incidents[0].sourceName, 'Example breach');
    assert.equal(verified.incidents[0].severity, 'high');
    assert.deepEqual(await scanEmailForBreaches('sample@example.test'), { provider: 'hibp', incidents: [] });
});
