const crypto = require('node:crypto');

const BILLING_LIFECYCLE_ACTIONS = new Set([
    'seat_change',
    'plan_change',
    'cancel_at_period_end',
    'cancel_immediate',
    'reactivate',
    'refund_invoice',
    'tax_quote',
]);

const PLAN_UNIT_AMOUNT_CENTS = Object.freeze({
    starter: 499,
    business: 999,
    enterprise: 1999,
});

const TAX_REGION_RATE_BPS = Object.freeze({
    IN: 1800,
    EU: 2000,
    GB: 2000,
    CA: 1300,
    AU: 1000,
    US: 0,
});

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
    const safe = sanitizeText(value, 80);
    if (!safe) return '';
    const date = new Date(safe);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString();
}

function normalizeCurrencyCode(value) {
    const safe = sanitizeText(value, 3).toUpperCase();
    return /^[A-Z]{3}$/.test(safe) ? safe : 'USD';
}

function normalizePlanId(value, fallback = 'business') {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (Object.prototype.hasOwnProperty.call(PLAN_UNIT_AMOUNT_CENTS, safe)) return safe;
    return fallback;
}

function normalizeBillingCycle(value, fallback = 'monthly') {
    const safe = sanitizeText(value, 40).toLowerCase();
    return safe === 'yearly' || safe === 'monthly' ? safe : fallback;
}

function normalizeActionType(value) {
    const safe = sanitizeText(value, 80).toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    return BILLING_LIFECYCLE_ACTIONS.has(safe) ? safe : '';
}

function defaultUnitAmountCentsForPlan(planId) {
    return clampInt(PLAN_UNIT_AMOUNT_CENTS[normalizePlanId(planId)] || PLAN_UNIT_AMOUNT_CENTS.business, 100, 100000000, 999);
}

function resolveRemainingPeriodBps(subscription, nowMs = Date.now()) {
    const periodStartMs = new Date(subscription?.currentPeriodStart || '').getTime();
    const periodEndMs = new Date(subscription?.currentPeriodEnd || '').getTime();
    if (!Number.isFinite(periodStartMs) || !Number.isFinite(periodEndMs) || periodEndMs <= periodStartMs) {
        return 10000;
    }
    if (nowMs >= periodEndMs) return 0;
    if (nowMs <= periodStartMs) return 10000;
    return Math.max(0, Math.min(10000, Math.round(((periodEndMs - nowMs) / (periodEndMs - periodStartMs)) * 10000)));
}

function resolveTaxRegion(value) {
    const safe = sanitizeText(value, 8).toUpperCase().replace(/[^A-Z0-9_-]+/g, '');
    return safe || 'US';
}

function resolveTaxRateBps(request, taxRegion) {
    if (request.taxRateBps !== undefined && request.taxRateBps !== null && request.taxRateBps !== '') {
        return clampInt(request.taxRateBps, 0, 10000, 0);
    }
    return clampInt(TAX_REGION_RATE_BPS[taxRegion] ?? 0, 0, 10000, 0);
}

function buildQuoteId(actionType) {
    return `blq_${actionType}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function buildLifecycleEventId(actionType) {
    return `life_${actionType}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function buildAdjustmentInvoiceNumber(existingInvoices) {
    const count = Array.isArray(existingInvoices) ? existingInvoices.length : 0;
    return `ZK-ADJ-${String(count + 1).padStart(5, '0')}`;
}

function normalizeSubscription(state) {
    const subscription = toObjectOrEmpty(state?.subscription);
    const planId = normalizePlanId(subscription.planId, 'business');
    const nowIso = new Date().toISOString();
    return {
        planId,
        status: sanitizeText(subscription.status, 40).toLowerCase() || 'active',
        billingCycle: normalizeBillingCycle(subscription.billingCycle, 'monthly'),
        seatLimit: clampInt(subscription.seatLimit, 1, 100000, 25),
        unitAmountCents: clampInt(subscription.unitAmountCents, 100, 100000000, defaultUnitAmountCentsForPlan(planId)),
        currencyCode: normalizeCurrencyCode(subscription.currencyCode),
        autoRenew: typeof subscription.autoRenew === 'boolean' ? subscription.autoRenew : true,
        currentPeriodStart: normalizeIsoDateOrEmpty(subscription.currentPeriodStart) || nowIso,
        currentPeriodEnd: normalizeIsoDateOrEmpty(subscription.currentPeriodEnd) || new Date(Date.now() + (30 * 24 * 60 * 60 * 1000)).toISOString(),
        trialEndsAt: normalizeIsoDateOrEmpty(subscription.trialEndsAt),
        updatedAt: normalizeIsoDateOrEmpty(subscription.updatedAt) || nowIso,
    };
}

function calculateTax(subtotalCents, taxRateBps) {
    return Math.max(0, Math.round(Math.max(0, subtotalCents) * clampInt(taxRateBps, 0, 10000, 0) / 10000));
}

function createQuoteError(code, error) {
    return {
        ok: false,
        code,
        error,
    };
}

function normalizeProviderActionStatusFromResult(value) {
    const safe = sanitizeText(value, 80).toLowerCase();
    if (safe === 'provider_action_completed') return 'completed';
    if (safe === 'provider_action_failed') return 'failed';
    if (safe === 'provider_action_required') return 'pending';
    return '';
}

function normalizeProviderActionDecision(value) {
    const safe = sanitizeText(value, 80).toLowerCase();
    if (safe === 'complete' || safe === 'completed' || safe === 'settled') return 'completed';
    if (safe === 'fail' || safe === 'failed' || safe === 'rejected') return 'failed';
    return '';
}

function buildProviderActionQueue(state, options = {}) {
    const includeResolved = options.includeResolved !== false;
    const rows = Array.isArray(state?.webhookEvents) ? state.webhookEvents : [];
    return rows
        .map((entry) => {
            const payload = toObjectOrEmpty(entry);
            const result = sanitizeText(payload.result, 80).toLowerCase();
            const status = normalizeProviderActionStatusFromResult(result);
            if (!status) return null;
            const eventType = sanitizeText(payload.eventType, 120).toLowerCase();
            if (!eventType.startsWith('billing.lifecycle.')) return null;
            return {
                eventId: sanitizeText(payload.eventId, 180),
                eventType,
                actionType: eventType.startsWith('billing.lifecycle.')
                    ? eventType.slice('billing.lifecycle.'.length)
                    : eventType,
                invoiceId: sanitizeText(payload.invoiceId, 120),
                status,
                result,
                provider: sanitizeText(payload.provider, 80) || 'internal_lifecycle',
                requestedAt: normalizeIsoDateOrEmpty(payload.processedAt),
                processedAt: normalizeIsoDateOrEmpty(payload.processedAt),
                payloadDigest: sanitizeText(payload.payloadDigest, 180),
                canResolve: status === 'pending' || status === 'failed',
            };
        })
        .filter((entry) => entry && entry.eventId && (includeResolved || entry.status === 'pending'));
}

function updateProviderActionStatus(state, eventId, input = {}, options = {}) {
    const safeEventId = sanitizeText(eventId, 180);
    if (!safeEventId) {
        return createQuoteError('ADMIN_BILLING_PROVIDER_ACTION_ID_REQUIRED', 'Provider action event id is required.');
    }
    const decision = normalizeProviderActionDecision(input.status || input.result || input.decision);
    if (!decision) {
        return createQuoteError('ADMIN_BILLING_PROVIDER_ACTION_STATUS_INVALID', 'Provider action status must be completed or failed.');
    }

    const webhookEvents = Array.isArray(state?.webhookEvents) ? state.webhookEvents : [];
    const targetIndex = webhookEvents.findIndex((entry) => sanitizeText(entry?.eventId, 180) === safeEventId);
    if (targetIndex < 0) {
        return createQuoteError('ADMIN_BILLING_PROVIDER_ACTION_NOT_FOUND', 'Provider action event was not found.');
    }

    const current = toObjectOrEmpty(webhookEvents[targetIndex]);
    const currentStatus = normalizeProviderActionStatusFromResult(current.result);
    if (!currentStatus) {
        return createQuoteError('ADMIN_BILLING_PROVIDER_ACTION_NOT_RESOLVABLE', 'Selected event is not a provider-action event.');
    }
    if (currentStatus === 'completed') {
        return createQuoteError('ADMIN_BILLING_PROVIDER_ACTION_ALREADY_COMPLETED', 'Provider action is already completed.');
    }

    const nowIso = normalizeIsoDateOrEmpty(options.now) || new Date().toISOString();
    const providerReferenceId = sanitizeText(input.providerReferenceId || input.referenceId, 180);
    const note = sanitizeText(input.note || input.reason, 280);
    const provider = sanitizeText(input.provider, 80) || sanitizeText(current.provider, 80) || 'manual_provider';
    const nextResult = decision === 'completed'
        ? 'provider_action_completed'
        : 'provider_action_failed';
    const statusEventId = `pact_${decision}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const payloadDigest = crypto
        .createHash('sha256')
        .update(JSON.stringify({
            eventId: safeEventId,
            previousResult: sanitizeText(current.result, 80).toLowerCase(),
            nextResult,
            provider,
            providerReferenceId,
            note,
            at: nowIso,
        }), 'utf8')
        .digest('hex');

    const updatedProviderAction = {
        ...current,
        eventId: safeEventId,
        result: nextResult,
        provider,
        processedAt: nowIso,
        payloadDigest,
    };
    const statusEvent = {
        eventId: statusEventId,
        eventType: `billing.provider_action.${decision}`,
        invoiceId: sanitizeText(current.invoiceId, 120),
        processedAt: nowIso,
        result: nextResult,
        provider,
        payloadDigest,
    };
    const nextWebhookEvents = [
        statusEvent,
        ...webhookEvents.map((entry, index) => (
            index === targetIndex ? updatedProviderAction : entry
        )),
    ].slice(0, 250);
    const nextState = {
        ...toObjectOrEmpty(state),
        webhookEvents: nextWebhookEvents,
        providerSync: {
            ...toObjectOrEmpty(state?.providerSync),
            provider,
            lastEventId: statusEvent.eventId,
            lastEventType: statusEvent.eventType,
            lastResult: statusEvent.result,
            lastWebhookAt: nowIso,
        },
        updatedAt: nowIso,
    };

    return {
        ok: true,
        providerAction: buildProviderActionQueue({ webhookEvents: [updatedProviderAction] })[0],
        statusEvent,
        nextState,
    };
}

function buildBillingLifecyclePreview(state, seatUsage, input = {}, options = {}) {
    const request = toObjectOrEmpty(input);
    const actionType = normalizeActionType(request.actionType || request.action);
    if (!actionType) {
        return createQuoteError('ADMIN_BILLING_LIFECYCLE_ACTION_INVALID', 'Supported billing lifecycle action is required.');
    }

    const subscription = normalizeSubscription(state);
    const invoices = Array.isArray(state?.invoices) ? state.invoices : [];
    const occupiedSeats = clampInt(seatUsage?.occupiedSeats, 0, 100000, 0);
    const nowIso = normalizeIsoDateOrEmpty(options.now) || new Date().toISOString();
    const remainingPeriodBps = resolveRemainingPeriodBps(subscription, new Date(nowIso).getTime());
    const taxRegion = resolveTaxRegion(request.taxRegion || request.countryCode || request.billingCountry);
    const taxRateBps = resolveTaxRateBps(request, taxRegion);
    const warnings = [];
    let targetSubscription = { ...subscription };
    let prorationDeltaCents = 0;
    let refundCents = 0;
    let providerActionRequired = false;

    if (actionType === 'seat_change' || actionType === 'plan_change') {
        const nextPlanId = actionType === 'plan_change'
            ? normalizePlanId(request.planId, subscription.planId)
            : subscription.planId;
        const nextBillingCycle = actionType === 'plan_change'
            ? normalizeBillingCycle(request.billingCycle, subscription.billingCycle)
            : subscription.billingCycle;
        const nextSeatLimit = clampInt(
            request.seatLimit,
            Math.max(1, occupiedSeats),
            100000,
            subscription.seatLimit
        );
        const nextUnitAmountCents = clampInt(
            request.unitAmountCents,
            100,
            100000000,
            defaultUnitAmountCentsForPlan(nextPlanId)
        );
        const currentRunRateCents = subscription.seatLimit * subscription.unitAmountCents;
        const nextRunRateCents = nextSeatLimit * nextUnitAmountCents;
        prorationDeltaCents = Math.round((nextRunRateCents - currentRunRateCents) * remainingPeriodBps / 10000);
        targetSubscription = {
            ...subscription,
            planId: nextPlanId,
            billingCycle: nextBillingCycle,
            seatLimit: nextSeatLimit,
            unitAmountCents: nextUnitAmountCents,
            updatedAt: nowIso,
        };
        if (nextSeatLimit < occupiedSeats) {
            warnings.push(`seat_limit_raised_to_occupied:${occupiedSeats}`);
        }
    } else if (actionType === 'cancel_at_period_end') {
        targetSubscription = {
            ...subscription,
            autoRenew: false,
            updatedAt: nowIso,
        };
    } else if (actionType === 'cancel_immediate') {
        prorationDeltaCents = -Math.round((subscription.seatLimit * subscription.unitAmountCents) * remainingPeriodBps / 10000);
        targetSubscription = {
            ...subscription,
            status: 'canceled',
            autoRenew: false,
            updatedAt: nowIso,
        };
    } else if (actionType === 'reactivate') {
        targetSubscription = {
            ...subscription,
            status: 'active',
            autoRenew: true,
            updatedAt: nowIso,
        };
    } else if (actionType === 'refund_invoice') {
        const invoiceId = sanitizeText(request.invoiceId, 120);
        const invoice = invoices.find((entry) => String(entry?.id || '') === invoiceId);
        if (!invoice) {
            return createQuoteError('ADMIN_BILLING_LIFECYCLE_INVOICE_NOT_FOUND', 'Invoice not found for refund preview.');
        }
        const paidCents = clampInt(invoice.amountPaidCents, 0, 100000000, 0);
        if (paidCents < 1) {
            return createQuoteError('ADMIN_BILLING_LIFECYCLE_INVOICE_NOT_PAID', 'Refund requires a paid invoice amount.');
        }
        refundCents = clampInt(request.amountCents, 1, paidCents, paidCents);
        providerActionRequired = true;
    } else if (actionType === 'tax_quote') {
        prorationDeltaCents = clampInt(request.amountCents, 0, 100000000, 0);
    }

    const subtotalCents = Math.max(0, prorationDeltaCents);
    const creditCents = Math.max(0, -prorationDeltaCents);
    const taxCents = calculateTax(subtotalCents, taxRateBps);
    const amountDueCents = subtotalCents + taxCents;

    return {
        ok: true,
        quote: {
            id: buildQuoteId(actionType),
            actionType,
            reason: sanitizeText(request.reason, 280),
            generatedAt: nowIso,
            currencyCode: normalizeCurrencyCode(request.currencyCode || subscription.currencyCode),
            currentSubscription: subscription,
            targetSubscription,
            proration: {
                remainingPeriodBps,
                deltaCents: prorationDeltaCents,
                subtotalCents,
                creditCents,
            },
            tax: {
                region: taxRegion,
                rateBps: taxRateBps,
                taxCents,
            },
            totals: {
                subtotalCents,
                taxCents,
                amountDueCents,
                creditCents,
                refundCents,
            },
            providerActionRequired,
            warnings,
        },
    };
}

function applyBillingLifecycleChange(state, seatUsage, input = {}, options = {}) {
    const preview = buildBillingLifecyclePreview(state, seatUsage, input, options);
    if (!preview.ok) return preview;

    const request = toObjectOrEmpty(input);
    const quote = preview.quote;
    const invoices = Array.isArray(state?.invoices) ? state.invoices : [];
    const webhookEvents = Array.isArray(state?.webhookEvents) ? state.webhookEvents : [];
    const nowIso = quote.generatedAt || new Date().toISOString();
    const lifecycleEvent = {
        eventId: buildLifecycleEventId(quote.actionType),
        eventType: `billing.lifecycle.${quote.actionType}`,
        invoiceId: sanitizeText(request.invoiceId, 120),
        processedAt: nowIso,
        result: quote.providerActionRequired ? 'provider_action_required' : 'applied',
        provider: 'internal_lifecycle',
        payloadDigest: crypto
            .createHash('sha256')
            .update(JSON.stringify({
                actionType: quote.actionType,
                quoteId: quote.id,
                totals: quote.totals,
                targetSubscription: quote.targetSubscription,
            }), 'utf8')
            .digest('hex'),
    };
    const nextState = {
        ...toObjectOrEmpty(state),
        subscription: {
            ...quote.targetSubscription,
            updatedAt: nowIso,
        },
        webhookEvents: [
            lifecycleEvent,
            ...webhookEvents,
        ].slice(0, 250),
        providerSync: {
            ...toObjectOrEmpty(state?.providerSync),
            provider: 'internal_lifecycle',
            lastEventId: lifecycleEvent.eventId,
            lastEventType: lifecycleEvent.eventType,
            lastResult: lifecycleEvent.result,
            lastWebhookAt: nowIso,
        },
        updatedAt: nowIso,
    };

    let adjustmentInvoice = null;
    if ((quote.actionType === 'seat_change' || quote.actionType === 'plan_change')
        && quote.totals.amountDueCents > 0) {
        adjustmentInvoice = {
            id: `inv_lifecycle_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
            number: buildAdjustmentInvoiceNumber(invoices),
            status: 'open',
            amountDueCents: quote.totals.amountDueCents,
            amountPaidCents: 0,
            currencyCode: quote.currencyCode,
            issuedAt: nowIso,
            dueAt: new Date(Date.now() + (15 * 24 * 60 * 60 * 1000)).toISOString(),
            paidAt: '',
            periodStart: quote.currentSubscription.currentPeriodStart,
            periodEnd: quote.currentSubscription.currentPeriodEnd,
            notes: `Lifecycle ${quote.actionType} adjustment. ${sanitizeText(request.reason, 160)}`.trim(),
            lineItems: [
                {
                    id: `line_${quote.actionType}`,
                    label: `Proration ${quote.actionType.replace(/_/g, ' ')}`,
                    quantity: 1,
                    unitAmountCents: quote.totals.subtotalCents,
                    totalAmountCents: quote.totals.subtotalCents,
                },
                ...(quote.totals.taxCents > 0 ? [{
                    id: 'line_tax',
                    label: `Tax ${quote.tax.region}`,
                    quantity: 1,
                    unitAmountCents: quote.totals.taxCents,
                    totalAmountCents: quote.totals.taxCents,
                }] : []),
            ],
        };
        nextState.invoices = [
            adjustmentInvoice,
            ...invoices,
        ].slice(0, 200);
    } else {
        nextState.invoices = invoices;
    }

    return {
        ok: true,
        quote,
        lifecycleEvent,
        adjustmentInvoice,
        nextState,
    };
}

module.exports = {
    BILLING_LIFECYCLE_ACTIONS,
    buildBillingLifecyclePreview,
    applyBillingLifecycleChange,
    buildProviderActionQueue,
    updateProviderActionStatus,
};
