const ADMIN_BILLING_SUBSCRIPTION_TABLE_NAME = 'AdminBillingSubscription';
const ADMIN_BILLING_INVOICE_TABLE_NAME = 'AdminBillingInvoice';
const ADMIN_BILLING_WEBHOOK_EVENT_TABLE_NAME = 'AdminBillingWebhookEvent';
const ADMIN_BILLING_RECONCILIATION_RUN_TABLE_NAME = 'AdminBillingReconciliationRun';
const ADMIN_BILLING_PROVIDER_SYNC_TABLE_NAME = 'AdminBillingProviderSync';

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function clampInt(value, min, max, fallback = min) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function normalizeIsoDateOrEmpty(value) {
    const safe = String(value || '').trim();
    if (!safe) return '';
    const date = new Date(safe);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString();
}

function normalizeIsoDateOrNull(value) {
    return normalizeIsoDateOrEmpty(value) || null;
}

function safeJsonParseArray(value) {
    const raw = String(value || '').trim();
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function safeJsonString(value, fallback = '[]') {
    try {
        return JSON.stringify(value ?? []);
    } catch {
        return fallback;
    }
}

function normalizeCurrencyCode(value) {
    const safe = sanitizeText(value, 3).toUpperCase();
    return /^[A-Z]{3}$/.test(safe) ? safe : 'USD';
}

function normalizeSubscription(value = {}) {
    const payload = toObjectOrEmpty(value);
    return {
        planId: sanitizeText(payload.planId, 40).toLowerCase() || 'business',
        status: sanitizeText(payload.status, 40).toLowerCase() || 'active',
        billingCycle: sanitizeText(payload.billingCycle, 40).toLowerCase() || 'monthly',
        seatLimit: clampInt(payload.seatLimit, 1, 100000, 25),
        unitAmountCents: clampInt(payload.unitAmountCents, 0, 100000000, 999),
        currencyCode: normalizeCurrencyCode(payload.currencyCode),
        autoRenew: typeof payload.autoRenew === 'boolean' ? payload.autoRenew : true,
        currentPeriodStart: normalizeIsoDateOrEmpty(payload.currentPeriodStart),
        currentPeriodEnd: normalizeIsoDateOrEmpty(payload.currentPeriodEnd),
        trialEndsAt: normalizeIsoDateOrEmpty(payload.trialEndsAt),
        updatedAt: normalizeIsoDateOrEmpty(payload.updatedAt) || new Date().toISOString(),
    };
}

function normalizeInvoice(value = {}, index = 0) {
    const payload = toObjectOrEmpty(value);
    const id = sanitizeText(payload.id, 120) || `inv_${index + 1}`;
    const amountDueCents = clampInt(payload.amountDueCents, 0, 100000000, 0);
    return {
        id,
        number: sanitizeText(payload.number, 40) || `ZK-INV-${String(index + 1).padStart(5, '0')}`,
        status: sanitizeText(payload.status, 40).toLowerCase() || 'open',
        amountDueCents,
        amountPaidCents: clampInt(payload.amountPaidCents, 0, amountDueCents, 0),
        currencyCode: normalizeCurrencyCode(payload.currencyCode),
        issuedAt: normalizeIsoDateOrEmpty(payload.issuedAt),
        dueAt: normalizeIsoDateOrEmpty(payload.dueAt),
        paidAt: normalizeIsoDateOrEmpty(payload.paidAt),
        periodStart: normalizeIsoDateOrEmpty(payload.periodStart),
        periodEnd: normalizeIsoDateOrEmpty(payload.periodEnd),
        notes: sanitizeText(payload.notes, 500),
        lineItems: Array.isArray(payload.lineItems) ? payload.lineItems.slice(0, 100) : [],
    };
}

function normalizeWebhookEvent(value = {}, index = 0) {
    const payload = toObjectOrEmpty(value);
    return {
        eventId: sanitizeText(payload.eventId, 180) || `evt_${index + 1}`,
        eventType: sanitizeText(payload.eventType, 80).toLowerCase(),
        invoiceId: sanitizeText(payload.invoiceId, 120),
        processedAt: normalizeIsoDateOrEmpty(payload.processedAt),
        result: sanitizeText(payload.result, 40).toLowerCase() || 'applied',
        provider: sanitizeText(payload.provider, 80).toLowerCase(),
        payloadDigest: sanitizeText(payload.payloadDigest, 180),
    };
}

function normalizeReconciliationRun(value = {}, index = 0) {
    const payload = toObjectOrEmpty(value);
    return {
        runId: sanitizeText(payload.runId || payload.id, 120) || `run_${index + 1}`,
        mode: sanitizeText(payload.mode, 40).toLowerCase() || 'preview',
        status: sanitizeText(payload.status, 40).toLowerCase() || 'healthy',
        generatedAt: normalizeIsoDateOrEmpty(payload.generatedAt) || new Date().toISOString(),
        seatLimit: clampInt(payload.seatLimit, 1, 100000, 25),
        occupiedSeats: clampInt(payload.occupiedSeats, 0, 100000, 0),
        overdueInvoices: clampInt(payload.overdueInvoices, 0, 100000, 0),
        staleWebhook: Boolean(payload.staleWebhook),
        autoActions: Array.isArray(payload.autoActions) ? payload.autoActions.slice(0, 50) : [],
        findings: Array.isArray(payload.findings) ? payload.findings.slice(0, 50) : [],
    };
}

function normalizeProviderSync(value = {}) {
    const payload = toObjectOrEmpty(value);
    return {
        provider: sanitizeText(payload.provider, 80).toLowerCase(),
        lastWebhookAt: normalizeIsoDateOrEmpty(payload.lastWebhookAt),
        lastEventId: sanitizeText(payload.lastEventId, 180),
        lastEventType: sanitizeText(payload.lastEventType, 80).toLowerCase(),
        lastResult: sanitizeText(payload.lastResult, 40).toLowerCase(),
        importedAt: normalizeIsoDateOrEmpty(payload.importedAt),
        lastReconciliationAt: normalizeIsoDateOrEmpty(payload.lastReconciliationAt),
        lastReconciliationStatus: sanitizeText(payload.lastReconciliationStatus, 40).toLowerCase(),
        lastReconciliationRunId: sanitizeText(payload.lastReconciliationRunId, 120),
    };
}

function normalizeBillingState(value = {}) {
    const payload = toObjectOrEmpty(value);
    const invoices = Array.isArray(payload.invoices) ? payload.invoices : [];
    const webhookEvents = Array.isArray(payload.webhookEvents) ? payload.webhookEvents : [];
    const reconciliationHistory = Array.isArray(payload.reconciliationHistory) ? payload.reconciliationHistory : [];
    return {
        subscription: normalizeSubscription(payload.subscription),
        invoices: invoices.map((row, index) => normalizeInvoice(row, index)).slice(0, 200),
        paymentMethods: Array.isArray(payload.paymentMethods) ? payload.paymentMethods.slice(0, 25) : [],
        webhookEvents: webhookEvents.map((row, index) => normalizeWebhookEvent(row, index)).slice(0, 250),
        providerSync: normalizeProviderSync(payload.providerSync),
        reconciliationHistory: reconciliationHistory.map((row, index) => normalizeReconciliationRun(row, index)).slice(0, 30),
        updatedAt: normalizeIsoDateOrEmpty(payload.updatedAt) || new Date().toISOString(),
    };
}

function normalizeSubscriptionFromSqlRow(row) {
    const safe = toObjectOrEmpty(row);
    return normalizeSubscription({
        planId: safe.planId,
        status: safe.status,
        billingCycle: safe.billingCycle,
        seatLimit: safe.seatLimit,
        unitAmountCents: safe.unitAmountCents,
        currencyCode: safe.currencyCode,
        autoRenew: Boolean(safe.autoRenew),
        currentPeriodStart: safe.currentPeriodStart,
        currentPeriodEnd: safe.currentPeriodEnd,
        trialEndsAt: safe.trialEndsAt,
        updatedAt: safe.updatedAt,
    });
}

function normalizeInvoiceFromSqlRow(row, index = 0) {
    const safe = toObjectOrEmpty(row);
    return normalizeInvoice({
        id: safe.id,
        number: safe.number,
        status: safe.status,
        amountDueCents: safe.amountDueCents,
        amountPaidCents: safe.amountPaidCents,
        currencyCode: safe.currencyCode,
        issuedAt: safe.issuedAt,
        dueAt: safe.dueAt,
        paidAt: safe.paidAt,
        periodStart: safe.periodStart,
        periodEnd: safe.periodEnd,
        notes: safe.notes,
        lineItems: safeJsonParseArray(safe.lineItemsJson),
    }, index);
}

function normalizeWebhookEventFromSqlRow(row, index = 0) {
    const safe = toObjectOrEmpty(row);
    return normalizeWebhookEvent({
        eventId: safe.eventId,
        eventType: safe.eventType,
        invoiceId: safe.invoiceId,
        processedAt: safe.processedAt,
        result: safe.result,
        provider: safe.provider,
        payloadDigest: safe.payloadDigest,
    }, index);
}

function normalizeReconciliationRunFromSqlRow(row, index = 0) {
    const safe = toObjectOrEmpty(row);
    return normalizeReconciliationRun({
        runId: safe.id,
        mode: safe.mode,
        status: safe.status,
        generatedAt: safe.generatedAt,
        seatLimit: safe.seatLimit,
        occupiedSeats: safe.occupiedSeats,
        overdueInvoices: safe.overdueInvoices,
        staleWebhook: Boolean(safe.staleWebhook),
        autoActions: safeJsonParseArray(safe.autoActionsJson),
        findings: safeJsonParseArray(safe.findingsJson),
    }, index);
}

function normalizeProviderSyncFromSqlRow(row) {
    const safe = toObjectOrEmpty(row);
    return normalizeProviderSync({
        provider: safe.provider,
        lastWebhookAt: safe.lastWebhookAt,
        lastEventId: safe.lastEventId,
        lastEventType: safe.lastEventType,
        lastResult: safe.lastResult,
        importedAt: safe.importedAt,
        lastReconciliationAt: safe.lastReconciliationAt,
        lastReconciliationStatus: safe.lastReconciliationStatus,
        lastReconciliationRunId: safe.lastReconciliationRunId,
    });
}

async function ensureAdminBillingTables(tx) {
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_BILLING_SUBSCRIPTION_TABLE_NAME}" (
  "organizationId" TEXT PRIMARY KEY,
  "planId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'active',
  "billingCycle" TEXT NOT NULL DEFAULT 'monthly',
  "seatLimit" INTEGER NOT NULL DEFAULT 25,
  "unitAmountCents" INTEGER NOT NULL DEFAULT 999,
  "currencyCode" TEXT NOT NULL DEFAULT 'USD',
  "autoRenew" BOOLEAN NOT NULL DEFAULT true,
  "currentPeriodStart" DATETIME,
  "currentPeriodEnd" DATETIME,
  "trialEndsAt" DATETIME,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE
)`);
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_BILLING_INVOICE_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "number" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'open',
  "amountDueCents" INTEGER NOT NULL DEFAULT 0,
  "amountPaidCents" INTEGER NOT NULL DEFAULT 0,
  "currencyCode" TEXT NOT NULL DEFAULT 'USD',
  "issuedAt" DATETIME,
  "dueAt" DATETIME,
  "paidAt" DATETIME,
  "periodStart" DATETIME,
  "periodEnd" DATETIME,
  "notes" TEXT,
  "lineItemsJson" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE
)`);
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_BILLING_WEBHOOK_EVENT_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "invoiceId" TEXT,
  "processedAt" DATETIME,
  "result" TEXT NOT NULL DEFAULT 'applied',
  "provider" TEXT,
  "payloadDigest" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE
)`);
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_BILLING_RECONCILIATION_RUN_TABLE_NAME}" (
  "id" TEXT PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'preview',
  "status" TEXT NOT NULL DEFAULT 'healthy',
  "generatedAt" DATETIME,
  "seatLimit" INTEGER NOT NULL DEFAULT 25,
  "occupiedSeats" INTEGER NOT NULL DEFAULT 0,
  "overdueInvoices" INTEGER NOT NULL DEFAULT 0,
  "staleWebhook" BOOLEAN NOT NULL DEFAULT false,
  "autoActionsJson" TEXT,
  "findingsJson" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE
)`);
    await tx.$executeRawUnsafe(`
CREATE TABLE IF NOT EXISTS "${ADMIN_BILLING_PROVIDER_SYNC_TABLE_NAME}" (
  "organizationId" TEXT PRIMARY KEY,
  "provider" TEXT,
  "lastWebhookAt" DATETIME,
  "lastEventId" TEXT,
  "lastEventType" TEXT,
  "lastResult" TEXT,
  "importedAt" DATETIME,
  "lastReconciliationAt" DATETIME,
  "lastReconciliationStatus" TEXT,
  "lastReconciliationRunId" TEXT,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE
)`);
    await tx.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "idx_AdminBillingInvoice_org_number" ON "${ADMIN_BILLING_INVOICE_TABLE_NAME}" ("organizationId", "number")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminBillingInvoice_org_status_due" ON "${ADMIN_BILLING_INVOICE_TABLE_NAME}" ("organizationId", "status", "dueAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "idx_AdminBillingWebhookEvent_org_event" ON "${ADMIN_BILLING_WEBHOOK_EVENT_TABLE_NAME}" ("organizationId", "eventId")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminBillingWebhookEvent_org_processed" ON "${ADMIN_BILLING_WEBHOOK_EVENT_TABLE_NAME}" ("organizationId", "processedAt")`
    );
    await tx.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "idx_AdminBillingReconciliationRun_org_generated" ON "${ADMIN_BILLING_RECONCILIATION_RUN_TABLE_NAME}" ("organizationId", "generatedAt")`
    );
}

async function getAdminBillingStateFromStore(tx, organizationId) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return null;
    await ensureAdminBillingTables(tx);
    const [subscriptionRows, invoiceRows, webhookRows, reconciliationRows, providerSyncRows] = await Promise.all([
        tx.$queryRawUnsafe(
            `SELECT * FROM "${ADMIN_BILLING_SUBSCRIPTION_TABLE_NAME}" WHERE "organizationId" = ? LIMIT 1`,
            orgId
        ),
        tx.$queryRawUnsafe(
            `SELECT * FROM "${ADMIN_BILLING_INVOICE_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "issuedAt" DESC, "createdAt" DESC, "id" DESC LIMIT 200`,
            orgId
        ),
        tx.$queryRawUnsafe(
            `SELECT * FROM "${ADMIN_BILLING_WEBHOOK_EVENT_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "processedAt" DESC, "createdAt" DESC, "id" DESC LIMIT 250`,
            orgId
        ),
        tx.$queryRawUnsafe(
            `SELECT * FROM "${ADMIN_BILLING_RECONCILIATION_RUN_TABLE_NAME}" WHERE "organizationId" = ? ORDER BY "generatedAt" DESC, "createdAt" DESC, "id" DESC LIMIT 30`,
            orgId
        ),
        tx.$queryRawUnsafe(
            `SELECT * FROM "${ADMIN_BILLING_PROVIDER_SYNC_TABLE_NAME}" WHERE "organizationId" = ? LIMIT 1`,
            orgId
        ),
    ]);
    const subscriptionRow = Array.isArray(subscriptionRows) ? subscriptionRows[0] : null;
    const invoices = Array.isArray(invoiceRows) ? invoiceRows.map((row, index) => normalizeInvoiceFromSqlRow(row, index)) : [];
    const webhookEvents = Array.isArray(webhookRows) ? webhookRows.map((row, index) => normalizeWebhookEventFromSqlRow(row, index)) : [];
    const reconciliationHistory = Array.isArray(reconciliationRows)
        ? reconciliationRows.map((row, index) => normalizeReconciliationRunFromSqlRow(row, index))
        : [];
    const providerSyncRow = Array.isArray(providerSyncRows) ? providerSyncRows[0] : null;
    if (!subscriptionRow && invoices.length < 1 && webhookEvents.length < 1 && reconciliationHistory.length < 1 && !providerSyncRow) {
        return null;
    }
    return normalizeBillingState({
        subscription: subscriptionRow ? normalizeSubscriptionFromSqlRow(subscriptionRow) : {},
        invoices,
        webhookEvents,
        providerSync: providerSyncRow ? normalizeProviderSyncFromSqlRow(providerSyncRow) : {},
        reconciliationHistory,
        updatedAt: subscriptionRow?.updatedAt || providerSyncRow?.updatedAt || new Date().toISOString(),
    });
}

async function upsertAdminBillingStateInStore(tx, organizationId, state) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return null;
    const normalized = normalizeBillingState(state);
    await ensureAdminBillingTables(tx);
    const subscription = normalized.subscription;
    const nowIso = new Date().toISOString();
    await tx.$executeRawUnsafe(
        `INSERT INTO "${ADMIN_BILLING_SUBSCRIPTION_TABLE_NAME}" (
            "organizationId", "planId", "status", "billingCycle", "seatLimit", "unitAmountCents",
            "currencyCode", "autoRenew", "currentPeriodStart", "currentPeriodEnd", "trialEndsAt", "updatedAt"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT("organizationId") DO UPDATE SET
            "planId" = excluded."planId",
            "status" = excluded."status",
            "billingCycle" = excluded."billingCycle",
            "seatLimit" = excluded."seatLimit",
            "unitAmountCents" = excluded."unitAmountCents",
            "currencyCode" = excluded."currencyCode",
            "autoRenew" = excluded."autoRenew",
            "currentPeriodStart" = excluded."currentPeriodStart",
            "currentPeriodEnd" = excluded."currentPeriodEnd",
            "trialEndsAt" = excluded."trialEndsAt",
            "updatedAt" = excluded."updatedAt"`,
        orgId,
        subscription.planId,
        subscription.status,
        subscription.billingCycle,
        subscription.seatLimit,
        subscription.unitAmountCents,
        subscription.currencyCode,
        subscription.autoRenew ? 1 : 0,
        normalizeIsoDateOrNull(subscription.currentPeriodStart),
        normalizeIsoDateOrNull(subscription.currentPeriodEnd),
        normalizeIsoDateOrNull(subscription.trialEndsAt),
        normalizeIsoDateOrNull(subscription.updatedAt) || nowIso
    );

    await tx.$executeRawUnsafe(`DELETE FROM "${ADMIN_BILLING_INVOICE_TABLE_NAME}" WHERE "organizationId" = ?`, orgId);
    for (const invoice of normalized.invoices) {
        await tx.$executeRawUnsafe(
            `INSERT INTO "${ADMIN_BILLING_INVOICE_TABLE_NAME}" (
                "id", "organizationId", "number", "status", "amountDueCents", "amountPaidCents",
                "currencyCode", "issuedAt", "dueAt", "paidAt", "periodStart", "periodEnd",
                "notes", "lineItemsJson", "updatedAt"
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            invoice.id,
            orgId,
            invoice.number,
            invoice.status,
            invoice.amountDueCents,
            invoice.amountPaidCents,
            invoice.currencyCode,
            normalizeIsoDateOrNull(invoice.issuedAt),
            normalizeIsoDateOrNull(invoice.dueAt),
            normalizeIsoDateOrNull(invoice.paidAt),
            normalizeIsoDateOrNull(invoice.periodStart),
            normalizeIsoDateOrNull(invoice.periodEnd),
            invoice.notes || null,
            safeJsonString(invoice.lineItems),
            nowIso
        );
    }

    await tx.$executeRawUnsafe(`DELETE FROM "${ADMIN_BILLING_WEBHOOK_EVENT_TABLE_NAME}" WHERE "organizationId" = ?`, orgId);
    for (const event of normalized.webhookEvents) {
        const rowId = `abwe_${Buffer.from(`${orgId}:${event.eventId}`).toString('base64url').slice(0, 96)}`;
        await tx.$executeRawUnsafe(
            `INSERT INTO "${ADMIN_BILLING_WEBHOOK_EVENT_TABLE_NAME}" (
                "id", "organizationId", "eventId", "eventType", "invoiceId", "processedAt",
                "result", "provider", "payloadDigest"
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            rowId,
            orgId,
            event.eventId,
            event.eventType,
            event.invoiceId || null,
            normalizeIsoDateOrNull(event.processedAt),
            event.result,
            event.provider || null,
            event.payloadDigest || null
        );
    }

    await tx.$executeRawUnsafe(`DELETE FROM "${ADMIN_BILLING_RECONCILIATION_RUN_TABLE_NAME}" WHERE "organizationId" = ?`, orgId);
    for (const run of normalized.reconciliationHistory) {
        await tx.$executeRawUnsafe(
            `INSERT INTO "${ADMIN_BILLING_RECONCILIATION_RUN_TABLE_NAME}" (
                "id", "organizationId", "mode", "status", "generatedAt", "seatLimit",
                "occupiedSeats", "overdueInvoices", "staleWebhook", "autoActionsJson", "findingsJson"
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            run.runId,
            orgId,
            run.mode,
            run.status,
            normalizeIsoDateOrNull(run.generatedAt),
            run.seatLimit,
            run.occupiedSeats,
            run.overdueInvoices,
            run.staleWebhook ? 1 : 0,
            safeJsonString(run.autoActions),
            safeJsonString(run.findings)
        );
    }

    const providerSync = normalized.providerSync;
    await tx.$executeRawUnsafe(
        `INSERT INTO "${ADMIN_BILLING_PROVIDER_SYNC_TABLE_NAME}" (
            "organizationId", "provider", "lastWebhookAt", "lastEventId", "lastEventType", "lastResult",
            "importedAt", "lastReconciliationAt", "lastReconciliationStatus", "lastReconciliationRunId", "updatedAt"
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT("organizationId") DO UPDATE SET
            "provider" = excluded."provider",
            "lastWebhookAt" = excluded."lastWebhookAt",
            "lastEventId" = excluded."lastEventId",
            "lastEventType" = excluded."lastEventType",
            "lastResult" = excluded."lastResult",
            "importedAt" = excluded."importedAt",
            "lastReconciliationAt" = excluded."lastReconciliationAt",
            "lastReconciliationStatus" = excluded."lastReconciliationStatus",
            "lastReconciliationRunId" = excluded."lastReconciliationRunId",
            "updatedAt" = excluded."updatedAt"`,
        orgId,
        providerSync.provider || null,
        normalizeIsoDateOrNull(providerSync.lastWebhookAt),
        providerSync.lastEventId || null,
        providerSync.lastEventType || null,
        providerSync.lastResult || null,
        normalizeIsoDateOrNull(providerSync.importedAt),
        normalizeIsoDateOrNull(providerSync.lastReconciliationAt),
        providerSync.lastReconciliationStatus || null,
        providerSync.lastReconciliationRunId || null,
        nowIso
    );

    return getAdminBillingStateFromStore(tx, orgId);
}

async function migrateMetadataBillingStateToStore(tx, options = {}) {
    const orgId = sanitizeText(options.organizationId, 120);
    if (!orgId) return null;
    return upsertAdminBillingStateInStore(tx, orgId, options.state || {});
}

module.exports = {
    ADMIN_BILLING_SUBSCRIPTION_TABLE_NAME,
    ADMIN_BILLING_INVOICE_TABLE_NAME,
    ADMIN_BILLING_WEBHOOK_EVENT_TABLE_NAME,
    ADMIN_BILLING_RECONCILIATION_RUN_TABLE_NAME,
    ADMIN_BILLING_PROVIDER_SYNC_TABLE_NAME,
    normalizeBillingState,
    ensureAdminBillingTables,
    getAdminBillingStateFromStore,
    upsertAdminBillingStateInStore,
    migrateMetadataBillingStateToStore,
};
