const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { settleAdminBillingWebhook, upsertAdminBillingStateInStore, getAdminBillingStateFromStore } = require('../admin/adminBillingStore');

async function verifyBillingReceiptConcurrency(prisma) {
    let stage = 'owner setup';
    const owner = await prisma.user.create({ data: {
        emailLookupHash: randomUUID(), emailEncrypted: 'fixture', passwordHash: 'fixture', recoveryHash: 'fixture',
    } });
    try {
        const organization = await prisma.organization.create({ data: { name: 'Billing fixture', slug: randomUUID(), createdByUserId: owner.id } });
        const invoiceId = randomUUID();
        stage = 'invoice setup';
        await upsertAdminBillingStateInStore(prisma, organization.id, {
            invoices: [{ id: invoiceId, number: 'ZK-INV-00001', status: 'open', amountDueCents: 250, currencyCode: 'USD' }],
        });
        const event = { eventId: randomUUID(), eventType: 'invoice.paid', invoiceId, provider: 'external',
            processedAt: new Date().toISOString(), result: 'applied', payloadDigest: 'synthetic-fixture-digest' };
        const deliver = () => prisma.$transaction(tx => settleAdminBillingWebhook(tx, organization.id, {
            event, invoice: { id: invoiceId, status: 'paid', amountDueCents: 250, amountPaidCents: 250, currencyCode: 'USD' },
        }));
        stage = 'concurrent receipt and invoice update';
        const deliveries = await Promise.all([deliver(), deliver()]);
        assert.equal(deliveries.filter(result => result.duplicate).length, 1);
        assert.equal(deliveries[0].receipt.eventId, deliveries[1].receipt.eventId);
        const state = await getAdminBillingStateFromStore(prisma, organization.id);
        assert.equal(state.webhookEvents.length, 1);
        assert.equal(state.invoices[0].amountPaidCents, 250);
        await assert.rejects(settleAdminBillingWebhook(prisma, organization.id, {
            event: { ...event, payloadDigest: 'different-synthetic-digest' },
        }), { code: 'BILLING_EVENT_CONFLICT' });
        assert.deepEqual(await getAdminBillingStateFromStore(prisma, organization.id), state);
    } catch (error) {
        const sqlstate = error.meta?.code || error.meta?.driverAdapterError?.cause?.originalCode;
        const diagnostic = /^[0-9A-Z]{5}$/.test(sqlstate || '') ? `, SQLSTATE ${sqlstate}` : '';
        console.error(`Billing storage fixture stopped at ${stage}${diagnostic}.`);
        throw error;
    } finally {
        await prisma.organization.deleteMany({ where: { createdByUserId: owner.id } });
        await prisma.user.delete({ where: { id: owner.id } });
    }
}

module.exports = { verifyBillingReceiptConcurrency };
