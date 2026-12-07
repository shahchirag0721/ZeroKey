const assert = require('node:assert/strict');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const adminBillingStore = require('../admin/adminBillingStore');

// Represents already-authorized provider state, never a tenant HTTP authorization bypass.
async function seedBillingState(prisma, organizationId, patch = {}) {
    assertDisposableSqliteTarget();
    const existing = await adminBillingStore.getAdminBillingStateFromStore(prisma, organizationId);
    const now = new Date();
    const baseline = existing || adminBillingStore.normalizeBillingState({
        subscription: {
            currentPeriodStart: now.toISOString(),
            currentPeriodEnd: new Date(now.getTime() + 30 * 86400000).toISOString(),
        },
    });
    const state = adminBillingStore.normalizeBillingState({
        ...baseline,
        ...patch,
        subscription: { ...baseline.subscription, ...patch.subscription },
    });
    await prisma.$transaction((tx) => adminBillingStore.upsertAdminBillingStateInStore(tx, organizationId, state));
    return adminBillingStore.getAdminBillingStateFromStore(prisma, organizationId);
}

async function assertBillingUnchanged(prisma, organizationId, expected, message) {
    assert.deepEqual(await adminBillingStore.getAdminBillingStateFromStore(prisma, organizationId), expected, message);
}

function assertProviderRequired(response, message) {
    assert.equal(response.status, 409, message);
    assert.equal(response.body?.code, 'ADMIN_BILLING_PROVIDER_REQUIRED', message);
}

module.exports = { seedBillingState, assertBillingUnchanged, assertProviderRequired };
