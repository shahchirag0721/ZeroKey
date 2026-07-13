const SUPPORTED_BILLING_PROVIDERS = new Set([
    'manual_import',
    'stripe',
    'razorpay',
    'paddle',
    'chargebee',
]);

const BILLING_SUBSCRIPTION_STATUSES = new Set(['trialing', 'active', 'past_due', 'canceled']);
const BILLING_INVOICE_STATUSES = new Set(['draft', 'open', 'paid', 'void', 'uncollectible']);

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 180) {
    return String(value || '').trim().slice(0, maxLength);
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

function normalizeUnixTimestampToIso(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return '';
    const milliseconds = numeric > 1e12 ? numeric : numeric * 1000;
    const date = new Date(milliseconds);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString();
}

function normalizeCurrencyCode(value, fallback = 'USD') {
    const safe = sanitizeText(value, 8).toUpperCase();
    if (!/^[A-Z]{3}$/.test(safe)) return fallback;
    return safe;
}

function normalizeBillingProviderId(value, fallback = 'manual_import') {
    const safe = sanitizeText(value, 80)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');
    if (!safe) return fallback;
    return safe;
}

function mapSubscriptionStatus(value) {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (!safe) return '';
    if (safe === 'trialing' || safe === 'trial') return 'trialing';
    if (safe === 'active' || safe === 'running' || safe === 'paid') return 'active';
    if (safe === 'past_due' || safe === 'past-due' || safe === 'overdue' || safe === 'unpaid' || safe === 'payment_due') {
        return 'past_due';
    }
    if (safe === 'canceled' || safe === 'cancelled' || safe === 'terminated' || safe === 'inactive') {
        return 'canceled';
    }
    return '';
}

function mapInvoiceStatus(value) {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (!safe) return 'open';
    if (safe === 'draft') return 'draft';
    if (safe === 'paid' || safe === 'settled') return 'paid';
    if (safe === 'void' || safe === 'voided') return 'void';
    if (safe === 'uncollectible' || safe === 'bad_debt' || safe === 'failed' || safe === 'expired') return 'uncollectible';
    return 'open';
}

function sanitizeInvoiceSnapshotRow(rawInput = {}, index = 0) {
    const raw = toObjectOrEmpty(rawInput);
    const id = sanitizeText(raw.id, 120) || '';
    const number = sanitizeText(raw.number, 60);
    const amountDueCents = clampInt(raw.amountDueCents, 0, 1000000000, 0);
    const amountPaidCents = clampInt(raw.amountPaidCents, 0, 1000000000, 0);
    const issuedAt = normalizeIsoDateOrEmpty(raw.issuedAt) || normalizeUnixTimestampToIso(raw.issuedAtUnix);
    const dueAt = normalizeIsoDateOrEmpty(raw.dueAt) || normalizeUnixTimestampToIso(raw.dueAtUnix);
    const paidAt = normalizeIsoDateOrEmpty(raw.paidAt) || normalizeUnixTimestampToIso(raw.paidAtUnix);
    return {
        id: id || `provider_invoice_${index + 1}`,
        number: number || `PROVIDER-${index + 1}`,
        status: mapInvoiceStatus(raw.status),
        amountDueCents,
        amountPaidCents,
        currencyCode: normalizeCurrencyCode(raw.currencyCode || raw.currency),
        issuedAt,
        dueAt,
        paidAt,
        notes: sanitizeText(raw.notes, 300),
    };
}

function sanitizeNormalizedSnapshotInput(input = {}) {
    const raw = toObjectOrEmpty(input);
    const provider = normalizeBillingProviderId(raw.provider || 'manual_import', 'manual_import');
    const subscriptionStatus = mapSubscriptionStatus(raw.subscriptionStatus || raw.status);
    const seatLimit = clampInt(raw.seatLimit, 1, 100000, -1);
    const invoices = Array.isArray(raw.invoices)
        ? raw.invoices.map((invoice, index) => sanitizeInvoiceSnapshotRow(invoice, index)).slice(0, 500)
        : [];
    return {
        provider,
        importedAt: normalizeIsoDateOrEmpty(raw.importedAt) || new Date().toISOString(),
        subscriptionStatus: subscriptionStatus || '',
        seatLimit: seatLimit >= 1 ? seatLimit : undefined,
        invoices,
        externalEventId: sanitizeText(raw.externalEventId || raw.referenceId || raw.id, 180),
    };
}

function buildSnapshotFromStripeEvent(input = {}) {
    const event = toObjectOrEmpty(input);
    const object = toObjectOrEmpty(toObjectOrEmpty(event.data).object);
    const snapshot = {
        provider: 'stripe',
        importedAt: normalizeUnixTimestampToIso(event.created) || normalizeIsoDateOrEmpty(event.createdAt) || new Date().toISOString(),
        externalEventId: sanitizeText(event.id, 180),
        subscriptionStatus: '',
        seatLimit: undefined,
        invoices: [],
    };
    const objectType = sanitizeText(object.object, 60).toLowerCase();
    if (objectType === 'invoice' || sanitizeText(event.type, 80).toLowerCase().includes('invoice')) {
        const hasInvoiceSignal = Boolean(
            sanitizeText(object.id, 120)
            || sanitizeText(object.number || object.invoice_number, 60)
            || Number.isFinite(Number(object.amount_due))
            || Number.isFinite(Number(object.amount_paid))
            || sanitizeText(object.status, 40)
        );
        if (hasInvoiceSignal) {
            snapshot.invoices.push(sanitizeInvoiceSnapshotRow({
                id: object.id,
                number: object.number || object.invoice_number,
                status: object.status,
                amountDueCents: object.amount_due,
                amountPaidCents: object.amount_paid,
                currency: object.currency,
                issuedAtUnix: object.created,
                dueAtUnix: object.due_date,
                paidAtUnix: toObjectOrEmpty(object.status_transitions).paid_at,
                notes: object.description,
            }, 0));
        }
    }
    if (objectType === 'subscription' || sanitizeText(event.type, 80).toLowerCase().includes('subscription')) {
        snapshot.subscriptionStatus = mapSubscriptionStatus(object.status);
        const quantity = clampInt(object.quantity, 1, 100000, -1);
        if (quantity >= 1) snapshot.seatLimit = quantity;
    }
    return snapshot;
}

function buildSnapshotFromRazorpayEvent(input = {}) {
    const event = toObjectOrEmpty(input);
    const payload = toObjectOrEmpty(event.payload);
    const invoice = toObjectOrEmpty(toObjectOrEmpty(payload.invoice).entity);
    const subscription = toObjectOrEmpty(toObjectOrEmpty(payload.subscription).entity);
    const snapshot = {
        provider: 'razorpay',
        importedAt: normalizeUnixTimestampToIso(event.created_at) || new Date().toISOString(),
        externalEventId: sanitizeText(event.event_id || event.id, 180),
        subscriptionStatus: mapSubscriptionStatus(subscription.status),
        seatLimit: undefined,
        invoices: [],
    };
    const quantity = clampInt(subscription.quantity, 1, 100000, -1);
    if (quantity >= 1) snapshot.seatLimit = quantity;
    if (invoice.id || invoice.number) {
        snapshot.invoices.push(sanitizeInvoiceSnapshotRow({
            id: invoice.id,
            number: invoice.invoice_number || invoice.number,
            status: invoice.status,
            amountDueCents: invoice.amount_due,
            amountPaidCents: invoice.amount_paid,
            currency: invoice.currency,
            issuedAtUnix: invoice.issued_at || invoice.date,
            dueAtUnix: invoice.due_date,
            paidAtUnix: invoice.paid_at,
            notes: invoice.description,
        }, 0));
    }
    return snapshot;
}

function buildSnapshotFromPaddleEvent(input = {}) {
    const event = toObjectOrEmpty(input);
    const data = toObjectOrEmpty(event.data);
    const firstItem = Array.isArray(data.items) && data.items.length > 0
        ? toObjectOrEmpty(data.items[0])
        : {};
    const snapshot = {
        provider: 'paddle',
        importedAt: normalizeIsoDateOrEmpty(event.occurred_at) || normalizeIsoDateOrEmpty(event.created_at) || new Date().toISOString(),
        externalEventId: sanitizeText(event.event_id || event.id, 180),
        subscriptionStatus: mapSubscriptionStatus(data.status || data.subscription_status),
        seatLimit: undefined,
        invoices: [],
    };
    const quantity = clampInt(firstItem.quantity || data.quantity, 1, 100000, -1);
    if (quantity >= 1) snapshot.seatLimit = quantity;
    if (data.id || data.invoice_number) {
        snapshot.invoices.push(sanitizeInvoiceSnapshotRow({
            id: data.id,
            number: data.invoice_number || data.number,
            status: data.status,
            amountDueCents: data.grand_total || data.balance || data.amount_due,
            amountPaidCents: data.amount_paid || 0,
            currency: data.currency_code || data.currency,
            issuedAt: data.billed_at,
            dueAt: data.due_at,
            paidAt: data.paid_at,
            notes: data.custom_data ? safeStringify(data.custom_data) : '',
        }, 0));
    }
    return snapshot;
}

function safeStringify(value) {
    try {
        return JSON.stringify(value);
    } catch {
        return '';
    }
}

function buildSnapshotFromChargebeeEvent(input = {}) {
    const event = toObjectOrEmpty(input);
    const content = toObjectOrEmpty(event.content);
    const invoice = toObjectOrEmpty(content.invoice);
    const subscription = toObjectOrEmpty(content.subscription);
    const snapshot = {
        provider: 'chargebee',
        importedAt: normalizeUnixTimestampToIso(event.occurred_at) || normalizeIsoDateOrEmpty(event.occurred_at) || new Date().toISOString(),
        externalEventId: sanitizeText(event.id, 180),
        subscriptionStatus: mapSubscriptionStatus(subscription.status),
        seatLimit: undefined,
        invoices: [],
    };
    const quantity = clampInt(subscription.plan_quantity || subscription.quantity, 1, 100000, -1);
    if (quantity >= 1) snapshot.seatLimit = quantity;
    if (invoice.id || invoice.invoice_number) {
        snapshot.invoices.push(sanitizeInvoiceSnapshotRow({
            id: invoice.id,
            number: invoice.invoice_number,
            status: invoice.status,
            amountDueCents: invoice.amount_due || invoice.total,
            amountPaidCents: invoice.amount_paid,
            currency: invoice.currency_code || invoice.currency,
            issuedAtUnix: invoice.date,
            dueAtUnix: invoice.due_date,
            paidAtUnix: invoice.paid_at,
            notes: invoice.notes || sanitizeText(event.event_type, 100),
        }, 0));
    }
    return snapshot;
}

function looksLikeStripeEvent(input = {}) {
    const event = toObjectOrEmpty(input);
    return Boolean(
        (sanitizeText(event.id, 180).startsWith('evt_') || sanitizeText(event.type, 80).includes('.'))
        && toObjectOrEmpty(toObjectOrEmpty(event.data).object)
    );
}

function looksLikeRazorpayEvent(input = {}) {
    const event = toObjectOrEmpty(input);
    return Boolean(toObjectOrEmpty(event.payload).invoice || toObjectOrEmpty(event.payload).subscription);
}

function looksLikePaddleEvent(input = {}) {
    const event = toObjectOrEmpty(input);
    return Boolean(sanitizeText(event.event_type, 80) || toObjectOrEmpty(event.data).invoice_number);
}

function looksLikeChargebeeEvent(input = {}) {
    const event = toObjectOrEmpty(input);
    return Boolean(sanitizeText(event.event_type, 80) || toObjectOrEmpty(event.content).invoice || toObjectOrEmpty(event.content).subscription);
}

function normalizeBillingProviderSnapshotInput(input = {}, options = {}) {
    const raw = toObjectOrEmpty(input);
    const resolvedProvider = normalizeBillingProviderId(
        options.provider || raw.provider || 'manual_import',
        'manual_import'
    );
    if (!SUPPORTED_BILLING_PROVIDERS.has(resolvedProvider)) {
        return {
            ok: false,
            code: 'ADMIN_BILLING_PROVIDER_UNSUPPORTED',
            error: 'Unsupported billing provider.',
            provider: resolvedProvider,
        };
    }

    let snapshot = null;
    let sourceKind = 'normalized_snapshot';
    if (resolvedProvider === 'manual_import') {
        snapshot = sanitizeNormalizedSnapshotInput({
            ...raw,
            provider: resolvedProvider,
        });
    } else if (resolvedProvider === 'stripe') {
        if (looksLikeStripeEvent(raw)) {
            snapshot = buildSnapshotFromStripeEvent(raw);
            sourceKind = 'provider_event';
        } else {
            snapshot = sanitizeNormalizedSnapshotInput({
                ...raw,
                provider: resolvedProvider,
            });
        }
    } else if (resolvedProvider === 'razorpay') {
        if (looksLikeRazorpayEvent(raw)) {
            snapshot = buildSnapshotFromRazorpayEvent(raw);
            sourceKind = 'provider_event';
        } else {
            snapshot = sanitizeNormalizedSnapshotInput({
                ...raw,
                provider: resolvedProvider,
            });
        }
    } else if (resolvedProvider === 'paddle') {
        if (looksLikePaddleEvent(raw)) {
            snapshot = buildSnapshotFromPaddleEvent(raw);
            sourceKind = 'provider_event';
        } else {
            snapshot = sanitizeNormalizedSnapshotInput({
                ...raw,
                provider: resolvedProvider,
            });
        }
    } else if (resolvedProvider === 'chargebee') {
        if (looksLikeChargebeeEvent(raw)) {
            snapshot = buildSnapshotFromChargebeeEvent(raw);
            sourceKind = 'provider_event';
        } else {
            snapshot = sanitizeNormalizedSnapshotInput({
                ...raw,
                provider: resolvedProvider,
            });
        }
    }

    const safeSnapshot = sanitizeNormalizedSnapshotInput({
        ...toObjectOrEmpty(snapshot),
        provider: resolvedProvider,
    });
    const hasAnySignal = Boolean(
        safeSnapshot.subscriptionStatus
        || (typeof safeSnapshot.seatLimit === 'number' && safeSnapshot.seatLimit >= 1)
        || (Array.isArray(safeSnapshot.invoices) && safeSnapshot.invoices.length > 0)
    );
    const hasExplicitSnapshotIntent = Boolean(
        normalizeIsoDateOrEmpty(raw.importedAt)
        || Array.isArray(raw.invoices)
        || Object.prototype.hasOwnProperty.call(raw, 'subscriptionStatus')
        || Object.prototype.hasOwnProperty.call(raw, 'status')
        || Object.prototype.hasOwnProperty.call(raw, 'seatLimit')
    );
    const allowSignallessSnapshot = sourceKind === 'normalized_snapshot' && hasExplicitSnapshotIntent;
    if (!hasAnySignal && !allowSignallessSnapshot) {
        return {
            ok: false,
            code: 'ADMIN_BILLING_PROVIDER_SNAPSHOT_EMPTY',
            error: 'Provider snapshot payload did not include billable subscription/invoice signals.',
            provider: resolvedProvider,
        };
    }

    if (safeSnapshot.subscriptionStatus && !BILLING_SUBSCRIPTION_STATUSES.has(safeSnapshot.subscriptionStatus)) {
        return {
            ok: false,
            code: 'ADMIN_BILLING_PROVIDER_SUBSCRIPTION_STATUS_INVALID',
            error: 'Provider snapshot contains unsupported subscription status.',
            provider: resolvedProvider,
        };
    }
    if (Array.isArray(safeSnapshot.invoices)) {
        const invalidInvoice = safeSnapshot.invoices.find((invoice) => !BILLING_INVOICE_STATUSES.has(invoice.status));
        if (invalidInvoice) {
            return {
                ok: false,
                code: 'ADMIN_BILLING_PROVIDER_INVOICE_STATUS_INVALID',
                error: 'Provider snapshot contains unsupported invoice status.',
                provider: resolvedProvider,
            };
        }
    }

    return {
        ok: true,
        provider: resolvedProvider,
        sourceKind,
        snapshot: safeSnapshot,
    };
}

module.exports = {
    SUPPORTED_BILLING_PROVIDERS,
    normalizeBillingProviderSnapshotInput,
};
