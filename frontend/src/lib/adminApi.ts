import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import type { OrganizationRole, OrganizationSummary } from '@/lib/organizationApi';

export type AdminDelegatedPersona =
  | 'security_admin'
  | 'identity_admin'
  | 'helpdesk_admin'
  | 'auditor_admin'
  | 'billing_admin'
  | 'continuity_admin';

export type AdminAccessSourceMap = Record<string, string[]>;

export type AdminOrganizationSummary = OrganizationSummary & {
  delegatedPersonas: AdminDelegatedPersona[];
  allowedTabs: string[];
  allowedTabSources: AdminAccessSourceMap;
  adminCapabilitySources: AdminAccessSourceMap;
  adminAccess: boolean;
};

export type AdminDelegatedPersonaAssignment = {
  memberId: string;
  role: OrganizationRole;
  status: string;
  personas: AdminDelegatedPersona[];
  allowedTabs: string[];
  allowedTabSources: AdminAccessSourceMap;
  adminCapabilities: string[];
  adminCapabilitySources: AdminAccessSourceMap;
};

export type AdminDelegatedPersonaTemplate = {
  id: string;
  name: string;
  description: string;
  personas: AdminDelegatedPersona[];
  allowedTabs: string[];
  allowedTabSources: AdminAccessSourceMap;
  adminCapabilities: string[];
  adminCapabilitySources: AdminAccessSourceMap;
  createdAt: string;
  updatedAt: string;
};

export type AdminBillingPlanId = 'starter' | 'business' | 'enterprise';
export type AdminBillingSubscriptionStatus = 'trialing' | 'active' | 'past_due' | 'canceled';
export type AdminBillingCycle = 'monthly' | 'yearly';
export type AdminBillingInvoiceStatus = 'draft' | 'open' | 'paid' | 'void' | 'uncollectible';

export type AdminBillingLineItem = {
  id: string;
  label: string;
  quantity: number;
  unitAmountCents: number;
  totalAmountCents: number;
};

export type AdminBillingInvoice = {
  id: string;
  number: string;
  status: AdminBillingInvoiceStatus;
  amountDueCents: number;
  amountPaidCents: number;
  currencyCode: string;
  issuedAt: string;
  dueAt: string;
  paidAt: string;
  periodStart: string;
  periodEnd: string;
  notes: string;
  lineItems: AdminBillingLineItem[];
};

export type AdminBillingPaymentMethod = {
  id: string;
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  isDefault: boolean;
  status: string;
};

export type AdminBillingSubscription = {
  planId: AdminBillingPlanId;
  status: AdminBillingSubscriptionStatus;
  billingCycle: AdminBillingCycle;
  seatLimit: number;
  unitAmountCents: number;
  currencyCode: string;
  autoRenew: boolean;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string;
  updatedAt: string;
};

export type AdminBillingSeatUsage = {
  seatLimit: number;
  activeSeats: number;
  pendingSeats: number;
  suspendedSeats: number;
  removedSeats: number;
  occupiedSeats: number;
  utilizationPercent: number;
};

export type AdminBillingInvoiceSummary = {
  total: number;
  open: number;
  overdue: number;
  paid: number;
};

export type AdminBillingWebhookEvent = {
  eventId: string;
  eventType: string;
  invoiceId: string;
  processedAt: string;
  result: string;
  provider: string;
  payloadDigest: string;
};

export type AdminBillingProviderActionStatus = 'pending' | 'completed' | 'failed';

export type AdminBillingProviderAction = {
  eventId: string;
  eventType: string;
  actionType: string;
  invoiceId: string;
  status: AdminBillingProviderActionStatus;
  result: string;
  provider: string;
  requestedAt: string;
  processedAt: string;
  payloadDigest: string;
  canResolve: boolean;
};

export type AdminBillingProviderSync = {
  provider: string;
  lastWebhookAt: string;
  lastEventId: string;
  lastEventType: string;
  lastResult: string;
  lastReconciliationAt: string;
  lastReconciliationStatus: string;
  lastReconciliationRunId: string;
};

export type AdminBillingReconciliationFinding = {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  message: string;
  autoFixable: boolean;
};

export type AdminBillingReconciliationReport = {
  runId: string;
  mode: 'preview' | 'apply';
  status: 'healthy' | 'warning' | 'critical';
  generatedAt: string;
  seatLimit: number;
  occupiedSeats: number;
  seatOverage: number;
  seatUtilizationPercent: number;
  overdueInvoicesCount: number;
  overdueAmountCents: number;
  defaultPaymentMethodPresent: boolean;
  staleWebhook: boolean;
  lastWebhookAt: string;
  lastWebhookLagMinutes: number;
  findings: AdminBillingReconciliationFinding[];
  autoActions: string[];
};

export type AdminBillingReconciliationHistoryEntry = {
  runId: string;
  mode: 'preview' | 'apply';
  status: 'healthy' | 'warning' | 'critical';
  generatedAt: string;
  seatLimit: number;
  occupiedSeats: number;
  overdueInvoices: number;
  staleWebhook: boolean;
  autoActions: string[];
  findings: AdminBillingReconciliationFinding[];
};

export type AdminBillingState = {
  organizationId: string;
  subscription: AdminBillingSubscription;
  invoices: AdminBillingInvoice[];
  paymentMethods: AdminBillingPaymentMethod[];
  webhookEvents: AdminBillingWebhookEvent[];
  providerSync: AdminBillingProviderSync;
  reconciliation: AdminBillingReconciliationReport;
  reconciliationHistory: AdminBillingReconciliationHistoryEntry[];
  seatUsage: AdminBillingSeatUsage;
  invoiceSummary: AdminBillingInvoiceSummary;
  updatedAt: string;
  generatedAt: string;
};

export type AdminBillingProviderImportSummary = {
  provider: string;
  importedAt: string;
  syncedCount: number;
  createdCount: number;
  skippedCount: number;
  inputInvoiceCount: number;
  actions: string[];
};

export type AdminBillingLifecycleActionType =
  | 'seat_change'
  | 'plan_change'
  | 'cancel_at_period_end'
  | 'cancel_immediate'
  | 'reactivate'
  | 'refund_invoice'
  | 'tax_quote';

export type AdminBillingLifecycleQuote = {
  id: string;
  actionType: AdminBillingLifecycleActionType;
  reason: string;
  generatedAt: string;
  currencyCode: string;
  currentSubscription: AdminBillingSubscription;
  targetSubscription: AdminBillingSubscription;
  proration: {
    remainingPeriodBps: number;
    deltaCents: number;
    subtotalCents: number;
    creditCents: number;
  };
  tax: {
    region: string;
    rateBps: number;
    taxCents: number;
  };
  totals: {
    subtotalCents: number;
    taxCents: number;
    amountDueCents: number;
    creditCents: number;
    refundCents: number;
  };
  providerActionRequired: boolean;
  warnings: string[];
};

export type AdminBillingLifecycleDraft = {
  actionType: AdminBillingLifecycleActionType;
  planId: AdminBillingPlanId;
  billingCycle: AdminBillingCycle;
  seatLimit: number;
  unitAmountCents: number;
  taxRegion: string;
  taxRateBps: number;
  invoiceId: string;
  amountCents: number;
  reason: string;
};

export type AdminBillingLifecycleResult = {
  organizationId: string;
  quote: AdminBillingLifecycleQuote;
  state?: AdminBillingState;
  adjustmentInvoice?: AdminBillingInvoice | null;
  lifecycleEvent?: AdminBillingWebhookEvent | null;
  providerActions?: AdminBillingProviderAction[];
};

export type AdminOverviewPayload = {
  organizationId: string;
  organization: {
    id: string;
    name: string;
    slug: string;
    status: string;
    createdAt: string;
    updatedAt: string;
  };
  roleContext: {
    role: string;
    memberStatus: string;
    delegatedPersonas: AdminDelegatedPersona[];
    allowedTabs: string[];
    allowedTabSources: AdminAccessSourceMap;
    adminCapabilities: string[];
    adminCapabilitySources: AdminAccessSourceMap;
    adminAccess: boolean;
  };
  members: {
    total: number;
    active: number;
    pending: number;
    suspended: number;
    removed: number;
    privileged: number;
  };
  groups: {
    total: number;
  };
  vaults: {
    total: number;
    active: number;
    archived: number;
  };
  invites: {
    pending: number;
  };
  activity: {
    total: number;
    last24h: number;
    recent: Array<{
      id: string;
      actionType: string;
      targetType: string;
      targetId: string;
      createdAt: string;
      actor: {
        memberId: string;
        role: string;
      } | null;
    }>;
  };
  continuity: {
    total: number;
    active: number;
    pending: number;
    archived: number;
  };
  policies: {
    requireMfa: boolean;
    requireAdminPasskey: boolean;
    requireStepUpForExport: boolean;
    restrictExternalSharing: boolean;
    restrictQuickUnlock: boolean;
    sessionTimeoutMinutes: number;
    requireDeviceApproval: boolean;
    updatedAt: string;
  } | null;
  generatedAt: string;
};

function getAuthConfigOrThrow() {
  const token = getAuthToken();
  if (!token) {
    throw new Error('Session expired. Please login again.');
  }
  return {
    timeout: 15000,
  };
}

function toRecord(value: unknown) {
  return (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
}

function toStringOrEmpty(value: unknown) {
  return String(value ?? '').trim();
}

function toOrganizationRole(value: unknown): OrganizationRole {
  const role = toStringOrEmpty(value).toLowerCase();
  if (role === 'owner' || role === 'admin' || role === 'manager' || role === 'member' || role === 'guest' || role === 'auditor') {
    return role;
  }
  return 'member';
}

function toInt(value: unknown, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.trunc(num);
}

function toBoolean(value: unknown, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on') return true;
    if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === 'off') return false;
  }
  return fallback;
}

function toStringArray(value: unknown) {
  return Array.isArray(value)
    ? value.map((entry) => toStringOrEmpty(entry)).filter(Boolean)
    : [];
}

function toStringArrayMap(value: unknown): AdminAccessSourceMap {
  const payload = toRecord(value);
  const result: AdminAccessSourceMap = {};
  Object.entries(payload).forEach(([key, entryValue]) => {
    const safeKey = toStringOrEmpty(key);
    if (!safeKey) return;
    const values = Array.from(new Set(toStringArray(entryValue))).slice(0, 20);
    if (values.length > 0) {
      result[safeKey] = values;
    }
  });
  return result;
}

function toCurrencyCode(value: unknown) {
  const safe = toStringOrEmpty(value).toUpperCase();
  return /^[A-Z]{3}$/.test(safe) ? safe : 'USD';
}

function toBillingPlanId(value: unknown): AdminBillingPlanId {
  const safe = toStringOrEmpty(value).toLowerCase();
  if (safe === 'starter' || safe === 'business' || safe === 'enterprise') return safe;
  return 'business';
}

function toBillingSubscriptionStatus(value: unknown): AdminBillingSubscriptionStatus {
  const safe = toStringOrEmpty(value).toLowerCase();
  if (safe === 'trialing' || safe === 'active' || safe === 'past_due' || safe === 'canceled') return safe;
  return 'active';
}

function toBillingCycle(value: unknown): AdminBillingCycle {
  const safe = toStringOrEmpty(value).toLowerCase();
  if (safe === 'monthly' || safe === 'yearly') return safe;
  return 'monthly';
}

function toBillingInvoiceStatus(value: unknown): AdminBillingInvoiceStatus {
  const safe = toStringOrEmpty(value).toLowerCase();
  if (safe === 'draft' || safe === 'open' || safe === 'paid' || safe === 'void' || safe === 'uncollectible') return safe;
  return 'open';
}

function toBillingLifecycleActionType(value: unknown): AdminBillingLifecycleActionType {
  const safe = toStringOrEmpty(value).toLowerCase();
  if (
    safe === 'seat_change'
    || safe === 'plan_change'
    || safe === 'cancel_at_period_end'
    || safe === 'cancel_immediate'
    || safe === 'reactivate'
    || safe === 'refund_invoice'
    || safe === 'tax_quote'
  ) {
    return safe;
  }
  return 'seat_change';
}

function toBillingProviderActionStatus(value: unknown): AdminBillingProviderActionStatus {
  const safe = toStringOrEmpty(value).toLowerCase();
  if (safe === 'completed') return 'completed';
  if (safe === 'failed') return 'failed';
  return 'pending';
}

function toReconciliationStatus(value: unknown): 'healthy' | 'warning' | 'critical' {
  const safe = toStringOrEmpty(value).toLowerCase();
  if (safe === 'healthy' || safe === 'warning' || safe === 'critical') return safe;
  return 'healthy';
}

function toAdminDelegatedPersonas(value: unknown): AdminDelegatedPersona[] {
  return Array.from(new Set(
    toStringArray(value)
      .map((entry) => entry.toLowerCase())
      .filter((entry): entry is AdminDelegatedPersona => (
        entry === 'security_admin'
        || entry === 'identity_admin'
        || entry === 'helpdesk_admin'
        || entry === 'auditor_admin'
        || entry === 'billing_admin'
        || entry === 'continuity_admin'
      )),
  ));
}

function normalizeDelegatedPersonaTemplateId(value: unknown) {
  return toStringOrEmpty(value)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function normalizeAdminDelegatedPersonaTemplate(value: unknown): AdminDelegatedPersonaTemplate | null {
  const payload = toRecord(value);
  const id = normalizeDelegatedPersonaTemplateId(payload.id);
  const personas = toAdminDelegatedPersonas(payload.personas);
  if (!id || personas.length < 1) return null;
  return {
    id,
    name: toStringOrEmpty(payload.name) || id.replace(/[-_]+/g, ' '),
    description: toStringOrEmpty(payload.description),
    personas,
    allowedTabs: toStringArray(payload.allowedTabs),
    allowedTabSources: toStringArrayMap(payload.allowedTabSources),
    adminCapabilities: toStringArray(payload.adminCapabilities),
    adminCapabilitySources: toStringArrayMap(payload.adminCapabilitySources),
    createdAt: toStringOrEmpty(payload.createdAt),
    updatedAt: toStringOrEmpty(payload.updatedAt),
  };
}

function normalizeAdminBillingLineItem(value: unknown, index: number): AdminBillingLineItem {
  const payload = toRecord(value);
  const quantity = Math.max(1, toInt(payload.quantity, 1));
  const unitAmountCents = Math.max(0, toInt(payload.unitAmountCents, 0));
  return {
    id: toStringOrEmpty(payload.id) || `line_${index + 1}`,
    label: toStringOrEmpty(payload.label) || 'Billing line item',
    quantity,
    unitAmountCents,
    totalAmountCents: Math.max(0, toInt(payload.totalAmountCents, quantity * unitAmountCents)),
  };
}

function normalizeAdminBillingInvoice(value: unknown, index: number): AdminBillingInvoice {
  const payload = toRecord(value);
  const amountDueCents = Math.max(0, toInt(payload.amountDueCents, 0));
  const status = toBillingInvoiceStatus(payload.status);
  return {
    id: toStringOrEmpty(payload.id) || `inv_${index + 1}`,
    number: toStringOrEmpty(payload.number) || `ZK-INV-${String(index + 1).padStart(5, '0')}`,
    status,
    amountDueCents,
    amountPaidCents: status === 'paid'
      ? amountDueCents
      : Math.max(0, toInt(payload.amountPaidCents, 0)),
    currencyCode: toCurrencyCode(payload.currencyCode),
    issuedAt: toStringOrEmpty(payload.issuedAt),
    dueAt: toStringOrEmpty(payload.dueAt),
    paidAt: toStringOrEmpty(payload.paidAt),
    periodStart: toStringOrEmpty(payload.periodStart),
    periodEnd: toStringOrEmpty(payload.periodEnd),
    notes: toStringOrEmpty(payload.notes),
    lineItems: (Array.isArray(payload.lineItems) ? payload.lineItems : [])
      .map((entry, lineIndex) => normalizeAdminBillingLineItem(entry, lineIndex)),
  };
}

function normalizeAdminBillingPaymentMethod(value: unknown, index: number): AdminBillingPaymentMethod {
  const payload = toRecord(value);
  return {
    id: toStringOrEmpty(payload.id) || `pm_${index + 1}`,
    brand: toStringOrEmpty(payload.brand) || 'card',
    last4: toStringOrEmpty(payload.last4),
    expMonth: Math.max(1, Math.min(12, toInt(payload.expMonth, 12))),
    expYear: Math.max(2024, toInt(payload.expYear, new Date().getFullYear() + 1)),
    isDefault: toBoolean(payload.isDefault, false),
    status: toStringOrEmpty(payload.status) || 'active',
  };
}

function normalizeAdminBillingReconciliationFinding(value: unknown): AdminBillingReconciliationFinding {
  const payload = toRecord(value);
  const severity = toStringOrEmpty(payload.severity).toLowerCase();
  return {
    id: toStringOrEmpty(payload.id),
    severity: severity === 'critical' || severity === 'warning' || severity === 'info'
      ? severity
      : 'info',
    message: toStringOrEmpty(payload.message),
    autoFixable: toBoolean(payload.autoFixable, false),
  };
}

function normalizeAdminBillingReconciliationReport(value: unknown): AdminBillingReconciliationReport {
  const payload = toRecord(value);
  return {
    runId: toStringOrEmpty(payload.runId),
    mode: toStringOrEmpty(payload.mode).toLowerCase() === 'apply' ? 'apply' : 'preview',
    status: toReconciliationStatus(payload.status),
    generatedAt: toStringOrEmpty(payload.generatedAt),
    seatLimit: Math.max(1, toInt(payload.seatLimit, 1)),
    occupiedSeats: Math.max(0, toInt(payload.occupiedSeats, 0)),
    seatOverage: Math.max(0, toInt(payload.seatOverage, 0)),
    seatUtilizationPercent: Math.max(0, toInt(payload.seatUtilizationPercent, 0)),
    overdueInvoicesCount: Math.max(0, toInt(payload.overdueInvoicesCount, 0)),
    overdueAmountCents: Math.max(0, toInt(payload.overdueAmountCents, 0)),
    defaultPaymentMethodPresent: toBoolean(payload.defaultPaymentMethodPresent, false),
    staleWebhook: toBoolean(payload.staleWebhook, false),
    lastWebhookAt: toStringOrEmpty(payload.lastWebhookAt),
    lastWebhookLagMinutes: toInt(payload.lastWebhookLagMinutes, -1),
    findings: (Array.isArray(payload.findings) ? payload.findings : [])
      .map((entry) => normalizeAdminBillingReconciliationFinding(entry))
      .filter((entry) => Boolean(entry.id)),
    autoActions: toStringArray(payload.autoActions),
  };
}

function normalizeAdminBillingReconciliationHistoryEntry(value: unknown, index: number): AdminBillingReconciliationHistoryEntry {
  const payload = toRecord(value);
  return {
    runId: toStringOrEmpty(payload.runId) || `run_${index + 1}`,
    mode: toStringOrEmpty(payload.mode).toLowerCase() === 'apply' ? 'apply' : 'preview',
    status: toReconciliationStatus(payload.status),
    generatedAt: toStringOrEmpty(payload.generatedAt),
    seatLimit: Math.max(1, toInt(payload.seatLimit, 1)),
    occupiedSeats: Math.max(0, toInt(payload.occupiedSeats, 0)),
    overdueInvoices: Math.max(0, toInt(payload.overdueInvoices, 0)),
    staleWebhook: toBoolean(payload.staleWebhook, false),
    autoActions: toStringArray(payload.autoActions),
    findings: (Array.isArray(payload.findings) ? payload.findings : [])
      .map((entry) => normalizeAdminBillingReconciliationFinding(entry))
      .filter((entry) => Boolean(entry.id)),
  };
}

function normalizeAdminBillingState(payloadInput: unknown, organizationId: string): AdminBillingState {
  const payload = toRecord(payloadInput);
  const subscriptionPayload = toRecord(payload.subscription);
  const seatUsagePayload = toRecord(payload.seatUsage);
  const invoiceSummaryPayload = toRecord(payload.invoiceSummary);
  return {
    organizationId: toStringOrEmpty(payload.organizationId) || organizationId,
    subscription: {
      planId: toBillingPlanId(subscriptionPayload.planId),
      status: toBillingSubscriptionStatus(subscriptionPayload.status),
      billingCycle: toBillingCycle(subscriptionPayload.billingCycle),
      seatLimit: Math.max(1, toInt(subscriptionPayload.seatLimit, 25)),
      unitAmountCents: Math.max(100, toInt(subscriptionPayload.unitAmountCents, 999)),
      currencyCode: toCurrencyCode(subscriptionPayload.currencyCode),
      autoRenew: toBoolean(subscriptionPayload.autoRenew, true),
      currentPeriodStart: toStringOrEmpty(subscriptionPayload.currentPeriodStart),
      currentPeriodEnd: toStringOrEmpty(subscriptionPayload.currentPeriodEnd),
      trialEndsAt: toStringOrEmpty(subscriptionPayload.trialEndsAt),
      updatedAt: toStringOrEmpty(subscriptionPayload.updatedAt),
    },
    invoices: (Array.isArray(payload.invoices) ? payload.invoices : [])
      .map((entry, index) => normalizeAdminBillingInvoice(entry, index)),
    paymentMethods: (Array.isArray(payload.paymentMethods) ? payload.paymentMethods : [])
      .map((entry, index) => normalizeAdminBillingPaymentMethod(entry, index)),
    webhookEvents: (Array.isArray(payload.webhookEvents) ? payload.webhookEvents : [])
      .map((entry) => {
        const row = toRecord(entry);
        return {
          eventId: toStringOrEmpty(row.eventId),
          eventType: toStringOrEmpty(row.eventType),
          invoiceId: toStringOrEmpty(row.invoiceId),
          processedAt: toStringOrEmpty(row.processedAt),
          result: toStringOrEmpty(row.result),
          provider: toStringOrEmpty(row.provider),
          payloadDigest: toStringOrEmpty(row.payloadDigest),
        };
      })
      .filter((entry) => Boolean(entry.eventId)),
    providerSync: {
      provider: toStringOrEmpty(toRecord(payload.providerSync).provider),
      lastWebhookAt: toStringOrEmpty(toRecord(payload.providerSync).lastWebhookAt),
      lastEventId: toStringOrEmpty(toRecord(payload.providerSync).lastEventId),
      lastEventType: toStringOrEmpty(toRecord(payload.providerSync).lastEventType),
      lastResult: toStringOrEmpty(toRecord(payload.providerSync).lastResult),
      lastReconciliationAt: toStringOrEmpty(toRecord(payload.providerSync).lastReconciliationAt),
      lastReconciliationStatus: toStringOrEmpty(toRecord(payload.providerSync).lastReconciliationStatus),
      lastReconciliationRunId: toStringOrEmpty(toRecord(payload.providerSync).lastReconciliationRunId),
    },
    reconciliation: normalizeAdminBillingReconciliationReport(payload.reconciliation),
    reconciliationHistory: (Array.isArray(payload.reconciliationHistory) ? payload.reconciliationHistory : [])
      .map((entry, index) => normalizeAdminBillingReconciliationHistoryEntry(entry, index)),
    seatUsage: {
      seatLimit: Math.max(1, toInt(seatUsagePayload.seatLimit, 25)),
      activeSeats: Math.max(0, toInt(seatUsagePayload.activeSeats, 0)),
      pendingSeats: Math.max(0, toInt(seatUsagePayload.pendingSeats, 0)),
      suspendedSeats: Math.max(0, toInt(seatUsagePayload.suspendedSeats, 0)),
      removedSeats: Math.max(0, toInt(seatUsagePayload.removedSeats, 0)),
      occupiedSeats: Math.max(0, toInt(seatUsagePayload.occupiedSeats, 0)),
      utilizationPercent: Math.max(0, toInt(seatUsagePayload.utilizationPercent, 0)),
    },
    invoiceSummary: {
      total: Math.max(0, toInt(invoiceSummaryPayload.total, 0)),
      open: Math.max(0, toInt(invoiceSummaryPayload.open, 0)),
      overdue: Math.max(0, toInt(invoiceSummaryPayload.overdue, 0)),
      paid: Math.max(0, toInt(invoiceSummaryPayload.paid, 0)),
    },
    updatedAt: toStringOrEmpty(payload.updatedAt),
    generatedAt: toStringOrEmpty(payload.generatedAt),
  };
}

function normalizeAdminBillingWebhookEvent(value: unknown): AdminBillingWebhookEvent {
  const payload = toRecord(value);
  return {
    eventId: toStringOrEmpty(payload.eventId),
    eventType: toStringOrEmpty(payload.eventType),
    invoiceId: toStringOrEmpty(payload.invoiceId),
    processedAt: toStringOrEmpty(payload.processedAt),
    result: toStringOrEmpty(payload.result),
    provider: toStringOrEmpty(payload.provider),
    payloadDigest: toStringOrEmpty(payload.payloadDigest),
  };
}

function normalizeAdminBillingProviderAction(value: unknown): AdminBillingProviderAction {
  const payload = toRecord(value);
  const eventType = toStringOrEmpty(payload.eventType);
  return {
    eventId: toStringOrEmpty(payload.eventId),
    eventType,
    actionType: toStringOrEmpty(payload.actionType) || eventType.replace(/^billing\.lifecycle\./, ''),
    invoiceId: toStringOrEmpty(payload.invoiceId),
    status: toBillingProviderActionStatus(payload.status),
    result: toStringOrEmpty(payload.result),
    provider: toStringOrEmpty(payload.provider) || 'internal_lifecycle',
    requestedAt: toStringOrEmpty(payload.requestedAt),
    processedAt: toStringOrEmpty(payload.processedAt),
    payloadDigest: toStringOrEmpty(payload.payloadDigest),
    canResolve: toBoolean(payload.canResolve, false),
  };
}

function normalizeAdminBillingLifecycleQuote(value: unknown): AdminBillingLifecycleQuote {
  const payload = toRecord(value);
  const proration = toRecord(payload.proration);
  const tax = toRecord(payload.tax);
  const totals = toRecord(payload.totals);
  return {
    id: toStringOrEmpty(payload.id),
    actionType: toBillingLifecycleActionType(payload.actionType),
    reason: toStringOrEmpty(payload.reason),
    generatedAt: toStringOrEmpty(payload.generatedAt),
    currencyCode: toCurrencyCode(payload.currencyCode),
    currentSubscription: normalizeAdminBillingState(
      { subscription: payload.currentSubscription },
      '',
    ).subscription,
    targetSubscription: normalizeAdminBillingState(
      { subscription: payload.targetSubscription },
      '',
    ).subscription,
    proration: {
      remainingPeriodBps: Math.max(0, toInt(proration.remainingPeriodBps, 0)),
      deltaCents: toInt(proration.deltaCents, 0),
      subtotalCents: Math.max(0, toInt(proration.subtotalCents, 0)),
      creditCents: Math.max(0, toInt(proration.creditCents, 0)),
    },
    tax: {
      region: toStringOrEmpty(tax.region) || 'US',
      rateBps: Math.max(0, toInt(tax.rateBps, 0)),
      taxCents: Math.max(0, toInt(tax.taxCents, 0)),
    },
    totals: {
      subtotalCents: Math.max(0, toInt(totals.subtotalCents, 0)),
      taxCents: Math.max(0, toInt(totals.taxCents, 0)),
      amountDueCents: Math.max(0, toInt(totals.amountDueCents, 0)),
      creditCents: Math.max(0, toInt(totals.creditCents, 0)),
      refundCents: Math.max(0, toInt(totals.refundCents, 0)),
    },
    providerActionRequired: toBoolean(payload.providerActionRequired, false),
    warnings: toStringArray(payload.warnings),
  };
}

function buildBillingLifecyclePayload(draft: AdminBillingLifecycleDraft) {
  const actionType = toBillingLifecycleActionType(draft.actionType);
  const payload: Record<string, unknown> = {
    actionType,
    reason: toStringOrEmpty(draft.reason),
  };
  if (actionType === 'seat_change' || actionType === 'plan_change') {
    payload.seatLimit = Math.max(1, toInt(draft.seatLimit, 1));
    payload.unitAmountCents = Math.max(100, toInt(draft.unitAmountCents, 999));
    payload.taxRegion = toStringOrEmpty(draft.taxRegion) || 'US';
    if (toInt(draft.taxRateBps, 0) > 0) {
      payload.taxRateBps = Math.max(0, toInt(draft.taxRateBps, 0));
    }
  }
  if (actionType === 'plan_change') {
    payload.planId = toBillingPlanId(draft.planId);
    payload.billingCycle = toBillingCycle(draft.billingCycle);
  }
  if (actionType === 'tax_quote') {
    payload.amountCents = Math.max(0, toInt(draft.amountCents, 0));
    payload.taxRegion = toStringOrEmpty(draft.taxRegion) || 'US';
    if (toInt(draft.taxRateBps, 0) > 0) {
      payload.taxRateBps = Math.max(0, toInt(draft.taxRateBps, 0));
    }
  }
  if (actionType === 'refund_invoice') {
    payload.invoiceId = toStringOrEmpty(draft.invoiceId);
    payload.amountCents = Math.max(1, toInt(draft.amountCents, 1));
  }
  return payload;
}

function normalizeAdminOrganization(row: unknown): AdminOrganizationSummary {
  const payload = toRecord(row);
  return {
    id: toStringOrEmpty(payload.id),
    name: toStringOrEmpty(payload.name),
    slug: toStringOrEmpty(payload.slug),
    status: toStringOrEmpty(payload.status) || 'active',
    role: toOrganizationRole(payload.role),
    memberId: toStringOrEmpty(payload.memberId),
    memberStatus: toStringOrEmpty(payload.memberStatus) || 'active',
    delegatedPersonas: toAdminDelegatedPersonas(payload.delegatedPersonas),
    adminCapabilities: toStringArray(payload.adminCapabilities),
    adminCapabilitySources: toStringArrayMap(payload.adminCapabilitySources),
    allowedTabs: toStringArray(payload.allowedTabs),
    allowedTabSources: toStringArrayMap(payload.allowedTabSources),
    adminAccess: toBoolean(payload.adminAccess, true),
    createdAt: toStringOrEmpty(payload.createdAt),
    updatedAt: toStringOrEmpty(payload.updatedAt),
  };
}

export async function listAdminOrganizations(): Promise<AdminOrganizationSummary[]> {
  const response = await axios.get(apiUrl('/api/admin/organizations'), getAuthConfigOrThrow());
  const rows = Array.isArray(response.data?.organizations) ? response.data.organizations : [];
  return rows
    .map((entry: unknown) => normalizeAdminOrganization(entry))
    .filter((entry: AdminOrganizationSummary) => Boolean(entry.id));
}

export async function fetchAdminOrganizationOverview(organizationId: string): Promise<AdminOverviewPayload> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(apiUrl(`/api/admin/organizations/${safeOrganizationId}/overview`), getAuthConfigOrThrow());
  const payload = toRecord(response.data);
  const organizationPayload = toRecord(payload.organization);
  const roleContextPayload = toRecord(payload.roleContext);
  const membersPayload = toRecord(payload.members);
  const groupsPayload = toRecord(payload.groups);
  const vaultsPayload = toRecord(payload.vaults);
  const invitesPayload = toRecord(payload.invites);
  const activityPayload = toRecord(payload.activity);
  const continuityPayload = toRecord(payload.continuity);
  const policiesPayload = payload.policies === null ? null : toRecord(payload.policies);
  const recentRows = Array.isArray(activityPayload.recent) ? activityPayload.recent : [];

  return {
    organizationId: toStringOrEmpty(payload.organizationId) || safeOrganizationId,
    organization: {
      id: toStringOrEmpty(organizationPayload.id) || safeOrganizationId,
      name: toStringOrEmpty(organizationPayload.name),
      slug: toStringOrEmpty(organizationPayload.slug),
      status: toStringOrEmpty(organizationPayload.status) || 'active',
      createdAt: toStringOrEmpty(organizationPayload.createdAt),
      updatedAt: toStringOrEmpty(organizationPayload.updatedAt),
    },
    roleContext: {
      role: toStringOrEmpty(roleContextPayload.role),
      memberStatus: toStringOrEmpty(roleContextPayload.memberStatus),
      delegatedPersonas: toAdminDelegatedPersonas(roleContextPayload.delegatedPersonas),
      allowedTabs: toStringArray(roleContextPayload.allowedTabs),
      allowedTabSources: toStringArrayMap(roleContextPayload.allowedTabSources),
      adminCapabilities: toStringArray(roleContextPayload.adminCapabilities),
      adminCapabilitySources: toStringArrayMap(roleContextPayload.adminCapabilitySources),
      adminAccess: toBoolean(roleContextPayload.adminAccess, true),
    },
    members: {
      total: Math.max(0, toInt(membersPayload.total, 0)),
      active: Math.max(0, toInt(membersPayload.active, 0)),
      pending: Math.max(0, toInt(membersPayload.pending, 0)),
      suspended: Math.max(0, toInt(membersPayload.suspended, 0)),
      removed: Math.max(0, toInt(membersPayload.removed, 0)),
      privileged: Math.max(0, toInt(membersPayload.privileged, 0)),
    },
    groups: {
      total: Math.max(0, toInt(groupsPayload.total, 0)),
    },
    vaults: {
      total: Math.max(0, toInt(vaultsPayload.total, 0)),
      active: Math.max(0, toInt(vaultsPayload.active, 0)),
      archived: Math.max(0, toInt(vaultsPayload.archived, 0)),
    },
    invites: {
      pending: Math.max(0, toInt(invitesPayload.pending, 0)),
    },
    activity: {
      total: Math.max(0, toInt(activityPayload.total, 0)),
      last24h: Math.max(0, toInt(activityPayload.last24h, 0)),
      recent: recentRows.map((entry: unknown) => {
        const row = toRecord(entry);
        const actorPayload = row.actor ? toRecord(row.actor) : null;
        return {
          id: toStringOrEmpty(row.id),
          actionType: toStringOrEmpty(row.actionType),
          targetType: toStringOrEmpty(row.targetType),
          targetId: toStringOrEmpty(row.targetId),
          createdAt: toStringOrEmpty(row.createdAt),
          actor: actorPayload ? {
            memberId: toStringOrEmpty(actorPayload.memberId),
            role: toStringOrEmpty(actorPayload.role),
          } : null,
        };
      }).filter((entry) => Boolean(entry.id)),
    },
    continuity: {
      total: Math.max(0, toInt(continuityPayload.total, 0)),
      active: Math.max(0, toInt(continuityPayload.active, 0)),
      pending: Math.max(0, toInt(continuityPayload.pending, 0)),
      archived: Math.max(0, toInt(continuityPayload.archived, 0)),
    },
    policies: policiesPayload ? {
      requireMfa: toBoolean(policiesPayload.requireMfa, false),
      requireAdminPasskey: toBoolean(policiesPayload.requireAdminPasskey, false),
      requireStepUpForExport: toBoolean(policiesPayload.requireStepUpForExport, false),
      restrictExternalSharing: toBoolean(policiesPayload.restrictExternalSharing, false),
      restrictQuickUnlock: toBoolean(policiesPayload.restrictQuickUnlock, false),
      sessionTimeoutMinutes: Math.max(1, toInt(policiesPayload.sessionTimeoutMinutes, 30)),
      requireDeviceApproval: toBoolean(policiesPayload.requireDeviceApproval, false),
      updatedAt: toStringOrEmpty(policiesPayload.updatedAt),
    } : null,
    generatedAt: toStringOrEmpty(payload.generatedAt),
  };
}

export async function fetchAdminDelegatedPersonaAssignments(organizationId: string): Promise<{
  organizationId: string;
  updatedAt: string;
  assignments: AdminDelegatedPersonaAssignment[];
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(apiUrl(`/api/admin/organizations/${safeOrganizationId}/delegated-personas`), getAuthConfigOrThrow());
  const payload = toRecord(response.data);
  const rows = Array.isArray(payload.assignments) ? payload.assignments : [];
  const assignments = rows
    .map((entry: unknown) => {
      const row = toRecord(entry);
      return {
        memberId: toStringOrEmpty(row.memberId),
        role: toOrganizationRole(row.role),
        status: toStringOrEmpty(row.status) || 'active',
        personas: toAdminDelegatedPersonas(row.personas),
        allowedTabs: toStringArray(row.allowedTabs),
        allowedTabSources: toStringArrayMap(row.allowedTabSources),
        adminCapabilities: toStringArray(row.adminCapabilities),
        adminCapabilitySources: toStringArrayMap(row.adminCapabilitySources),
      };
    })
    .filter((entry) => Boolean(entry.memberId));

  return {
    organizationId: toStringOrEmpty(payload.organizationId) || safeOrganizationId,
    updatedAt: toStringOrEmpty(payload.updatedAt),
    assignments,
  };
}

export async function updateAdminDelegatedPersonaAssignment(
  organizationId: string,
  memberId: string,
  personas: AdminDelegatedPersona[],
): Promise<{
  organizationId: string;
  memberId: string;
  role: OrganizationRole;
  status: string;
  personas: AdminDelegatedPersona[];
  allowedTabs: string[];
  allowedTabSources: AdminAccessSourceMap;
  adminCapabilities: string[];
  adminCapabilitySources: AdminAccessSourceMap;
  updatedAt: string;
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  const safeMemberId = String(memberId || '').trim();
  if (!safeOrganizationId || !safeMemberId) {
    throw new Error('Organization id and member id are required.');
  }
  const response = await axios.put(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/delegated-personas/${safeMemberId}`),
    {
      personas: Array.from(new Set(toAdminDelegatedPersonas(personas))),
    },
    getAuthConfigOrThrow(),
  );
  const payload = toRecord(response.data);
  return {
    organizationId: toStringOrEmpty(payload.organizationId) || safeOrganizationId,
    memberId: toStringOrEmpty(payload.memberId) || safeMemberId,
    role: toOrganizationRole(payload.role),
    status: toStringOrEmpty(payload.status) || 'active',
    personas: toAdminDelegatedPersonas(payload.personas),
    allowedTabs: toStringArray(payload.allowedTabs),
    allowedTabSources: toStringArrayMap(payload.allowedTabSources),
    adminCapabilities: toStringArray(payload.adminCapabilities),
    adminCapabilitySources: toStringArrayMap(payload.adminCapabilitySources),
    updatedAt: toStringOrEmpty(payload.updatedAt),
  };
}

export async function fetchAdminDelegatedPersonaTemplates(organizationId: string): Promise<{
  organizationId: string;
  updatedAt: string;
  templates: AdminDelegatedPersonaTemplate[];
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/delegated-persona-templates`),
    getAuthConfigOrThrow(),
  );
  const payload = toRecord(response.data);
  const rows = Array.isArray(payload.templates) ? payload.templates : [];
  const templates = rows
    .map((entry) => normalizeAdminDelegatedPersonaTemplate(entry))
    .filter((entry): entry is AdminDelegatedPersonaTemplate => Boolean(entry));
  return {
    organizationId: toStringOrEmpty(payload.organizationId) || safeOrganizationId,
    updatedAt: toStringOrEmpty(payload.updatedAt),
    templates,
  };
}

export async function upsertAdminDelegatedPersonaTemplate(
  organizationId: string,
  templateId: string,
  payload: {
    name: string;
    description?: string;
    personas: AdminDelegatedPersona[];
  },
): Promise<{
  organizationId: string;
  template: AdminDelegatedPersonaTemplate;
  updatedAt: string;
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  const safeTemplateId = normalizeDelegatedPersonaTemplateId(templateId);
  if (!safeOrganizationId || !safeTemplateId) {
    throw new Error('Organization id and template id are required.');
  }
  const response = await axios.put(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/delegated-persona-templates/${safeTemplateId}`),
    {
      name: toStringOrEmpty(payload.name),
      description: toStringOrEmpty(payload.description),
      personas: toAdminDelegatedPersonas(payload.personas),
    },
    getAuthConfigOrThrow(),
  );
  const body = toRecord(response.data);
  const normalizedTemplate = normalizeAdminDelegatedPersonaTemplate(body.template);
  if (!normalizedTemplate) {
    throw new Error('Invalid delegated persona template response.');
  }
  return {
    organizationId: toStringOrEmpty(body.organizationId) || safeOrganizationId,
    template: normalizedTemplate,
    updatedAt: toStringOrEmpty(body.updatedAt),
  };
}

export async function deleteAdminDelegatedPersonaTemplate(
  organizationId: string,
  templateId: string,
): Promise<{
  organizationId: string;
  templateId: string;
  deleted: boolean;
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  const safeTemplateId = normalizeDelegatedPersonaTemplateId(templateId);
  if (!safeOrganizationId || !safeTemplateId) {
    throw new Error('Organization id and template id are required.');
  }
  const response = await axios.delete(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/delegated-persona-templates/${safeTemplateId}`),
    getAuthConfigOrThrow(),
  );
  const payload = toRecord(response.data);
  return {
    organizationId: toStringOrEmpty(payload.organizationId) || safeOrganizationId,
    templateId: normalizeDelegatedPersonaTemplateId(payload.templateId) || safeTemplateId,
    deleted: toBoolean(payload.deleted, false),
  };
}

export async function applyAdminDelegatedPersonaTemplate(
  organizationId: string,
  memberId: string,
  templateId: string,
): Promise<{
  organizationId: string;
  memberId: string;
  role: OrganizationRole;
  status: string;
  personas: AdminDelegatedPersona[];
  allowedTabs: string[];
  allowedTabSources: AdminAccessSourceMap;
  adminCapabilities: string[];
  adminCapabilitySources: AdminAccessSourceMap;
  templateId: string;
  updatedAt: string;
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  const safeMemberId = String(memberId || '').trim();
  const safeTemplateId = normalizeDelegatedPersonaTemplateId(templateId);
  if (!safeOrganizationId || !safeMemberId || !safeTemplateId) {
    throw new Error('Organization id, member id and template id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/delegated-personas/${safeMemberId}/apply-template`),
    { templateId: safeTemplateId },
    getAuthConfigOrThrow(),
  );
  const payload = toRecord(response.data);
  return {
    organizationId: toStringOrEmpty(payload.organizationId) || safeOrganizationId,
    memberId: toStringOrEmpty(payload.memberId) || safeMemberId,
    role: toOrganizationRole(payload.role),
    status: toStringOrEmpty(payload.status) || 'active',
    personas: toAdminDelegatedPersonas(payload.personas),
    allowedTabs: toStringArray(payload.allowedTabs),
    allowedTabSources: toStringArrayMap(payload.allowedTabSources),
    adminCapabilities: toStringArray(payload.adminCapabilities),
    adminCapabilitySources: toStringArrayMap(payload.adminCapabilitySources),
    templateId: normalizeDelegatedPersonaTemplateId(payload.templateId) || safeTemplateId,
    updatedAt: toStringOrEmpty(payload.updatedAt),
  };
}

export async function fetchAdminBillingState(organizationId: string): Promise<AdminBillingState> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing`),
    getAuthConfigOrThrow(),
  );
  return normalizeAdminBillingState(response.data, safeOrganizationId);
}

export async function updateAdminBillingSubscription(
  organizationId: string,
  subscription: Partial<AdminBillingSubscription>,
): Promise<AdminBillingState> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/subscription`),
    { subscription },
    getAuthConfigOrThrow(),
  );
  return normalizeAdminBillingState(response.data, safeOrganizationId);
}

export async function createAdminBillingInvoice(
  organizationId: string,
  payload: {
    dueAt?: string;
    notes?: string;
    amountDueCents?: number;
    status?: AdminBillingInvoiceStatus;
    lineItems?: Array<{
      id?: string;
      label?: string;
      quantity?: number;
      unitAmountCents?: number;
      totalAmountCents?: number;
    }>;
  } = {},
): Promise<AdminBillingState> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/invoices`),
    payload,
    getAuthConfigOrThrow(),
  );
  return normalizeAdminBillingState(response.data, safeOrganizationId);
}

export async function updateAdminBillingInvoiceStatus(
  organizationId: string,
  invoiceId: string,
  status: AdminBillingInvoiceStatus,
): Promise<AdminBillingState> {
  const safeOrganizationId = String(organizationId || '').trim();
  const safeInvoiceId = String(invoiceId || '').trim();
  if (!safeOrganizationId || !safeInvoiceId) {
    throw new Error('Organization id and invoice id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/invoices/${safeInvoiceId}/status`),
    { status },
    getAuthConfigOrThrow(),
  );
  return normalizeAdminBillingState(response.data, safeOrganizationId);
}

export async function previewAdminBillingReconciliation(
  organizationId: string,
): Promise<{
  organizationId: string;
  report: AdminBillingReconciliationReport;
  history: AdminBillingReconciliationHistoryEntry[];
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/reconciliation`),
    getAuthConfigOrThrow(),
  );
  const payload = toRecord(response.data);
  return {
    organizationId: toStringOrEmpty(payload.organizationId) || safeOrganizationId,
    report: normalizeAdminBillingReconciliationReport(payload.report),
    history: (Array.isArray(payload.history) ? payload.history : [])
      .map((entry, index) => normalizeAdminBillingReconciliationHistoryEntry(entry, index)),
  };
}

export async function runAdminBillingReconciliation(
  organizationId: string,
  options: {
    autoSyncSeatLimit?: boolean;
    autoMarkOverdue?: boolean;
  } = {},
): Promise<{
  organizationId: string;
  report: AdminBillingReconciliationReport;
  state: AdminBillingState;
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/reconciliation/run`),
    {
      autoSyncSeatLimit: Boolean(options.autoSyncSeatLimit),
      autoMarkOverdue: Boolean(options.autoMarkOverdue),
    },
    getAuthConfigOrThrow(),
  );
  const payload = toRecord(response.data);
  return {
    organizationId: toStringOrEmpty(payload.organizationId) || safeOrganizationId,
    report: normalizeAdminBillingReconciliationReport(payload.report),
    state: normalizeAdminBillingState(payload, safeOrganizationId),
  };
}

export async function importAdminBillingProviderSnapshot(
  organizationId: string,
  payload: {
    snapshot: {
      provider?: string;
      importedAt?: string;
      subscriptionStatus?: AdminBillingSubscriptionStatus;
      seatLimit?: number;
      invoices?: Array<{
        id?: string;
        number?: string;
        status?: AdminBillingInvoiceStatus;
        amountDueCents?: number;
        amountPaidCents?: number;
        currencyCode?: string;
        issuedAt?: string;
        dueAt?: string;
        paidAt?: string;
        periodStart?: string;
        periodEnd?: string;
        notes?: string;
        lineItems?: Array<{
          id?: string;
          label?: string;
          quantity?: number;
          unitAmountCents?: number;
          totalAmountCents?: number;
        }>;
      }>;
    };
    applyInvoiceStatus?: boolean;
    applySubscriptionStatus?: boolean;
    createMissingInvoices?: boolean;
    matchMode?: 'id' | 'number' | 'either';
    autoSyncSeatLimit?: boolean;
    autoMarkOverdue?: boolean;
  },
): Promise<{
  organizationId: string;
  importSummary: AdminBillingProviderImportSummary;
  report: AdminBillingReconciliationReport;
  state: AdminBillingState;
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/provider-sync/import`),
    payload,
    getAuthConfigOrThrow(),
  );
  const body = toRecord(response.data);
  const summaryPayload = toRecord(body.importSummary);
  return {
    organizationId: toStringOrEmpty(body.organizationId) || safeOrganizationId,
    importSummary: {
      provider: toStringOrEmpty(summaryPayload.provider),
      importedAt: toStringOrEmpty(summaryPayload.importedAt),
      syncedCount: Math.max(0, toInt(summaryPayload.syncedCount, 0)),
      createdCount: Math.max(0, toInt(summaryPayload.createdCount, 0)),
      skippedCount: Math.max(0, toInt(summaryPayload.skippedCount, 0)),
      inputInvoiceCount: Math.max(0, toInt(summaryPayload.inputInvoiceCount, 0)),
      actions: toStringArray(summaryPayload.actions),
    },
    report: normalizeAdminBillingReconciliationReport(body.report),
    state: normalizeAdminBillingState(body, safeOrganizationId),
  };
}

export async function previewAdminBillingLifecycle(
  organizationId: string,
  draft: AdminBillingLifecycleDraft,
): Promise<AdminBillingLifecycleResult> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/lifecycle/preview`),
    buildBillingLifecyclePayload(draft),
    getAuthConfigOrThrow(),
  );
  const body = toRecord(response.data);
  return {
    organizationId: toStringOrEmpty(body.organizationId) || safeOrganizationId,
    quote: normalizeAdminBillingLifecycleQuote(body.quote),
  };
}

export async function applyAdminBillingLifecycle(
  organizationId: string,
  draft: AdminBillingLifecycleDraft,
): Promise<AdminBillingLifecycleResult> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/lifecycle/apply`),
    buildBillingLifecyclePayload(draft),
    getAuthConfigOrThrow(),
  );
  const body = toRecord(response.data);
  const lifecycleEvent = normalizeAdminBillingWebhookEvent(body.lifecycleEvent);
  return {
    organizationId: toStringOrEmpty(body.organizationId) || safeOrganizationId,
    quote: normalizeAdminBillingLifecycleQuote(body.quote),
    state: normalizeAdminBillingState(body, safeOrganizationId),
    adjustmentInvoice: body.adjustmentInvoice
      ? normalizeAdminBillingInvoice(body.adjustmentInvoice, 0)
      : null,
    lifecycleEvent: lifecycleEvent.eventId ? lifecycleEvent : null,
    providerActions: (Array.isArray(body.providerActions) ? body.providerActions : [])
      .map((entry) => normalizeAdminBillingProviderAction(entry))
      .filter((entry) => Boolean(entry.eventId)),
  };
}

export async function fetchAdminBillingProviderActions(
  organizationId: string,
  options: {
    includeResolved?: boolean;
  } = {},
): Promise<{
  organizationId: string;
  providerActions: AdminBillingProviderAction[];
  pendingCount: number;
  generatedAt: string;
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  const includeResolved = options.includeResolved === false ? 'false' : 'true';
  const response = await axios.get(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/provider-actions?includeResolved=${includeResolved}`),
    getAuthConfigOrThrow(),
  );
  const body = toRecord(response.data);
  const providerActions = (Array.isArray(body.providerActions) ? body.providerActions : [])
    .map((entry) => normalizeAdminBillingProviderAction(entry))
    .filter((entry) => Boolean(entry.eventId));
  return {
    organizationId: toStringOrEmpty(body.organizationId) || safeOrganizationId,
    providerActions,
    pendingCount: Math.max(0, toInt(body.pendingCount, providerActions.filter((entry) => entry.status === 'pending').length)),
    generatedAt: toStringOrEmpty(body.generatedAt),
  };
}

export async function updateAdminBillingProviderActionStatus(
  organizationId: string,
  eventId: string,
  payload: {
    status: 'completed' | 'failed';
    provider?: string;
    providerReferenceId?: string;
    note?: string;
  },
): Promise<{
  organizationId: string;
  providerAction: AdminBillingProviderAction;
  statusEvent: AdminBillingWebhookEvent;
  providerActions: AdminBillingProviderAction[];
  state: AdminBillingState;
}> {
  const safeOrganizationId = String(organizationId || '').trim();
  const safeEventId = String(eventId || '').trim();
  if (!safeOrganizationId) {
    throw new Error('Organization id is required.');
  }
  if (!safeEventId) {
    throw new Error('Provider action event id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/admin/organizations/${safeOrganizationId}/billing/provider-actions/${encodeURIComponent(safeEventId)}/status`),
    {
      status: payload.status === 'failed' ? 'failed' : 'completed',
      provider: toStringOrEmpty(payload.provider),
      providerReferenceId: toStringOrEmpty(payload.providerReferenceId),
      note: toStringOrEmpty(payload.note),
    },
    getAuthConfigOrThrow(),
  );
  const body = toRecord(response.data);
  return {
    organizationId: toStringOrEmpty(body.organizationId) || safeOrganizationId,
    providerAction: normalizeAdminBillingProviderAction(body.providerAction),
    statusEvent: normalizeAdminBillingWebhookEvent(body.statusEvent),
    providerActions: (Array.isArray(body.providerActions) ? body.providerActions : [])
      .map((entry) => normalizeAdminBillingProviderAction(entry))
      .filter((entry) => Boolean(entry.eventId)),
    state: normalizeAdminBillingState(body, safeOrganizationId),
  };
}
