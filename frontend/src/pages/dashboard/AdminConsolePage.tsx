import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import LoadingState, { WorkspaceLoadError } from '@/components/LoadingState';
import { useSearchParams } from 'react-router-dom';
import { useWorkspaceLifetime } from '@/hooks/useWorkspaceLifetime';
import { beginVaultRead } from '@/lib/vaultOperationGuard';
import axios from 'axios';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { AdminConsoleShellPanel } from '@/components/workspace/AdminConsoleShellPanel';
import {
  applyAdminBillingLifecycle,
  applyAdminDelegatedPersonaTemplate,
  createAdminBillingInvoice,
  deleteAdminDelegatedPersonaTemplate,
  fetchAdminBillingState,
  fetchAdminDelegatedPersonaAssignments,
  fetchAdminDelegatedPersonaTemplates,
  fetchAdminOrganizationOverview,
  listAdminOrganizations,
  previewAdminBillingLifecycle,
  previewAdminBillingReconciliation,
  runAdminBillingReconciliation,
  upsertAdminDelegatedPersonaTemplate,
  updateAdminBillingProviderActionStatus,
  updateAdminBillingInvoiceStatus,
  updateAdminBillingSubscription,
  updateAdminDelegatedPersonaAssignment,
  type AdminBillingProviderAction,
  type AdminBillingPlanId,
  type AdminBillingLifecycleDraft,
  type AdminBillingLifecycleQuote,
  type AdminBillingReconciliationReport,
  type AdminBillingState,
  type AdminAccessSourceMap,
  type AdminDelegatedPersona,
  type AdminDelegatedPersonaTemplate,
  type AdminOrganizationSummary,
  type AdminDelegatedPersonaAssignment,
  type AdminOverviewPayload,
} from '@/lib/adminApi';
import {
  ADMIN_TABS,
  canAccessAdminTab,
  getAdminRoleScope,
  normalizeAdminTab,
  type AdminTabId,
} from '@/lib/adminConsoleNavigation';
import {
  decideOrganizationApproval,
  fetchOrganizationApprovalConfig,
  createOrganizationContinuityPackage,
  fetchOrganizationIdentitySettings,
  fetchOrganizationIntegrationSettings,
  fetchOrganizationPolicies,
  getApiErrorMessage,
  listOrganizationApprovalQueue,
  listOrganizationActivity,
  processOrganizationIntegrationDeliveryQueue,
  replayOrganizationIntegrationDelivery,
  runOrganizationIntegrationDeliveryTest,
  listOrganizationContinuityPackages,
  listOrganizationGroups,
  listOrganizationMembers,
  testOrganizationIdentityProvider,
  triggerOrganizationScimSyncNow,
  updateOrganizationApprovalConfig,
  updateOrganizationContinuityPackageStatus,
  updateOrganizationIdentitySettings,
  updateOrganizationIntegrationSettings,
  updateOrganizationPolicies,
  DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING,
  type OrganizationApprovalConfig,
  type OrganizationApprovalConfigMatrixEntry,
  type OrganizationApprovalQueueEntry,
  type OrganizationActivityEvent,
  type OrganizationContinuityPackageStatus,
  type OrganizationContinuityPackageSummary,
  type OrganizationGroupSummary,
  type OrganizationIdentityConnectivityTestResult,
  type OrganizationIdentitySettings,
  type OrganizationIntegrationProviderKey,
  type OrganizationIntegrationProviderState,
  type OrganizationIntegrationSettings,
  type OrganizationMemberStats,
  type OrganizationMemberSummary,
  type OrganizationPolicyState,
  type OrganizationScimSyncResult,
  type OrganizationSummary,
} from '@/lib/organizationApi';

const EMPTY_MEMBER_STATS: OrganizationMemberStats = {
  total: 0,
  active: 0,
  pending: 0,
  suspended: 0,
  removed: 0,
};

const DEFAULT_POLICIES: OrganizationPolicyState = {
  requireMfa: false,
  requireAdminPasskey: false,
  requireStepUpForExport: false,
  restrictExternalSharing: false,
  restrictQuickUnlock: false,
  sessionTimeoutMinutes: 30,
  requireDeviceApproval: false,
};

const DEFAULT_IDENTITY_SETTINGS: OrganizationIdentitySettings = {
  ssoEnabled: false,
  ssoProtocol: 'none',
  idpEntityId: '',
  scimEnabled: false,
  scimBaseUrl: '',
  scimProviderPreset: 'generic_scim',
  scimAttributeMapping: { ...DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING },
  scimLastSyncAt: '',
  provisioningFailures: 0,
  verifiedDomains: [],
  breakGlassAccounts: [],
};

function buildAdminDefaultIntegrationProvider(
  presetId: string,
  transport: OrganizationIntegrationProviderState['transport'],
  authType: OrganizationIntegrationProviderState['authType'],
  timeoutMs: number,
  batchSize: number,
  payloadLimitKb: number,
): OrganizationIntegrationProviderState {
  return {
    enabled: false,
    status: 'not_connected',
    endpoint: '',
    lastSuccessAt: '',
    lastFailureAt: '',
    lastError: '',
    presetId,
    transport,
    authType,
    timeoutMs,
    batchSize,
    payloadLimitKb,
    signingMode: 'none',
    signatureVersion: 1,
    signingKeyId: 'default',
    signingConfigured: false,
    signingSecretHint: '',
    signingAutoRotateEnabled: false,
    signingRotateEveryDays: 90,
    signingLastRotatedAt: '',
    authConfigured: false,
    authSecretHint: '',
  };
}

const INTEGRATION_CORRELATION_ALLOWED_FIELDS = new Set([
  'actorId',
  'actorType',
  'resourceId',
  'resourceType',
  'workflowId',
  'traceId',
]);
const DEFAULT_INTEGRATION_CORRELATION_FIELDS = ['actorId', 'resourceId', 'resourceType', 'workflowId', 'traceId'];

const DEFAULT_INTEGRATION_SETTINGS: OrganizationIntegrationSettings = {
  providers: {
    splunk: buildAdminDefaultIntegrationProvider('splunk_hec_cloud', 'https_json', 'splunk_hec', 5000, 100, 512),
    microsoftSentinel: buildAdminDefaultIntegrationProvider('sentinel_log_analytics_dcr', 'siem_ingest', 'bearer', 7000, 250, 1024),
    elastic: buildAdminDefaultIntegrationProvider('elastic_bulk', 'https_ndjson', 'api_key', 5000, 200, 1024),
    datadog: buildAdminDefaultIntegrationProvider('datadog_events', 'https_json', 'api_key', 5000, 100, 512),
    customWebhook: buildAdminDefaultIntegrationProvider('custom_webhook_json', 'custom', 'custom', 5000, 50, 256),
    auditExportApi: buildAdminDefaultIntegrationProvider('audit_export_api_v1', 'https_json', 'bearer', 5000, 200, 1024),
  },
  webhookUrl: '',
  webhookSecretHint: '',
  failedDeliveries: 0,
  lastSuccessfulExportAt: '',
  serviceAccountKeyStatus: 'healthy',
  deliveryLog: [],
  deliveryQueue: [],
  retryEnabled: true,
  retryBaseDelaySeconds: 30,
  retryMaxDelaySeconds: 900,
  retryMaxAttempts: 5,
  retentionPolicy: {
    deliveryLogDays: 30,
    deadLetterDays: 90,
    queueMaxAgeDays: 30,
  },
  correlationFields: DEFAULT_INTEGRATION_CORRELATION_FIELDS,
};

const DEFAULT_BILLING_RECONCILIATION_REPORT: AdminBillingReconciliationReport = {
  runId: '',
  mode: 'preview',
  status: 'healthy',
  generatedAt: '',
  seatLimit: 25,
  occupiedSeats: 0,
  seatOverage: 0,
  seatUtilizationPercent: 0,
  overdueInvoicesCount: 0,
  overdueAmountCents: 0,
  defaultPaymentMethodPresent: false,
  staleWebhook: false,
  lastWebhookAt: '',
  lastWebhookLagMinutes: -1,
  findings: [],
  autoActions: [],
};

const DEFAULT_APPROVAL_CONFIG: OrganizationApprovalConfig = {
  matrix: [],
  autoDenyAfterMinutes: 1440,
  updatedAt: '',
};

const DEFAULT_BILLING_STATE: AdminBillingState = {
  organizationId: '',
  subscription: {
    planId: 'business',
    status: 'active',
    billingCycle: 'monthly',
    seatLimit: 25,
    unitAmountCents: 999,
    currencyCode: 'USD',
    autoRenew: true,
    currentPeriodStart: '',
    currentPeriodEnd: '',
    trialEndsAt: '',
    updatedAt: '',
  },
  invoices: [],
  paymentMethods: [],
  webhookEvents: [],
  providerSync: {
    provider: '',
    lastWebhookAt: '',
    lastEventId: '',
    lastEventType: '',
    lastResult: '',
    lastReconciliationAt: '',
    lastReconciliationStatus: '',
    lastReconciliationRunId: '',
  },
  reconciliation: DEFAULT_BILLING_RECONCILIATION_REPORT,
  reconciliationHistory: [],
  seatUsage: {
    seatLimit: 25,
    activeSeats: 0,
    pendingSeats: 0,
    suspendedSeats: 0,
    removedSeats: 0,
    occupiedSeats: 0,
    utilizationPercent: 0,
  },
  invoiceSummary: {
    total: 0,
    open: 0,
    overdue: 0,
    paid: 0,
  },
  updatedAt: '',
  generatedAt: '',
};

const BILLING_PLAN_OPTIONS: AdminBillingPlanId[] = ['starter', 'business', 'enterprise'];

const DEFAULT_BILLING_LIFECYCLE_DRAFT: AdminBillingLifecycleDraft = {
  actionType: 'seat_change',
  planId: 'business',
  billingCycle: 'monthly',
  seatLimit: 25,
  unitAmountCents: 999,
  taxRegion: 'IN',
  taxRateBps: 0,
  invoiceId: '',
  amountCents: 0,
  reason: 'Admin billing lifecycle change',
};

function buildBillingLifecycleDraftFromState(state: AdminBillingState): AdminBillingLifecycleDraft {
  const paidInvoice = state.invoices.find((invoice) => invoice.status === 'paid');
  return {
    ...DEFAULT_BILLING_LIFECYCLE_DRAFT,
    planId: state.subscription.planId,
    billingCycle: state.subscription.billingCycle,
    seatLimit: Math.max(state.subscription.seatLimit, state.seatUsage.occupiedSeats || 1),
    unitAmountCents: state.subscription.unitAmountCents,
    invoiceId: paidInvoice?.id || '',
    amountCents: paidInvoice ? Math.max(1, paidInvoice.amountPaidCents || paidInvoice.amountDueCents) : 0,
  };
}
const CONTINUITY_POLICY_TYPE_OPTIONS = [
  'multi_owner',
  'recovery_admin',
  'break_glass',
  'time_delay',
  'approval_quorum',
  'organization_regrant',
  'custom',
] as const;
const CONTINUITY_STATUS_OPTIONS: OrganizationContinuityPackageStatus[] = ['active', 'pending', 'disabled', 'archived'];

const ROLE_LABELS: Record<OrganizationSummary['role'], string> = {
  owner: 'Owner',
  admin: 'Admin',
  manager: 'Manager',
  member: 'Member',
  guest: 'Guest',
  auditor: 'Auditor',
};

const ADMIN_PERSONA_LABELS: Record<AdminDelegatedPersona, string> = {
  security_admin: 'Security Admin',
  identity_admin: 'Identity Admin',
  helpdesk_admin: 'Helpdesk Admin',
  auditor_admin: 'Auditor Admin',
  billing_admin: 'Billing Admin',
  continuity_admin: 'Continuity Admin',
};

const ADMIN_PERSONA_OPTIONS: AdminDelegatedPersona[] = [
  'security_admin',
  'identity_admin',
  'helpdesk_admin',
  'auditor_admin',
  'billing_admin',
  'continuity_admin',
];

const ADMIN_CAPABILITY_LABELS: Record<string, string> = {
  policy_read: 'Policy Read',
  policy_write: 'Policy Write',
  approval_write: 'Approval Write',
  identity_read: 'Identity Read',
  identity_write: 'Identity Write',
  integration_read: 'Integration Read',
  integration_write: 'Integration Write',
  integration_ops: 'Integration Ops',
  audit_read: 'Audit Read',
  continuity_read: 'Continuity Read',
  continuity_write: 'Continuity Write',
};

const INTEGRATION_PROVIDER_LABELS: Record<OrganizationIntegrationProviderKey, string> = {
  splunk: 'Splunk',
  microsoftSentinel: 'Microsoft Sentinel',
  elastic: 'Elastic',
  datadog: 'Datadog',
  customWebhook: 'Custom Webhook',
  auditExportApi: 'Audit Export API',
};

const INTEGRATION_PROVIDER_KEYS: OrganizationIntegrationProviderKey[] = Object.keys(
  INTEGRATION_PROVIDER_LABELS,
) as OrganizationIntegrationProviderKey[];

const AdminConsoleIntegrationsPanel = lazy(() => import('@/components/workspace/AdminConsoleIntegrationsPanel').then((module) => ({
  default: module.AdminConsoleIntegrationsPanel,
})));

const AdminConsoleBillingPanel = lazy(() => import('@/components/workspace/AdminConsoleBillingPanel').then((module) => ({
  default: module.AdminConsoleBillingPanel,
})));

const AdminConsoleIdentityIntegrationsPanel = lazy(() => import('@/components/workspace/AdminConsoleIdentityIntegrationsPanel').then((module) => ({
  default: module.AdminConsoleIdentityIntegrationsPanel,
})));

const AdminConsoleAuditLogsPanel = lazy(() => import('@/components/workspace/AdminConsoleAuditLogsPanel').then((module) => ({
  default: module.AdminConsoleAuditLogsPanel,
})));

const AdminConsolePoliciesPanel = lazy(() => import('@/components/workspace/AdminConsolePoliciesPanel').then((module) => ({
  default: module.AdminConsolePoliciesPanel,
})));

const AdminConsoleApprovalsPanel = lazy(() => import('@/components/workspace/AdminConsoleApprovalsPanel').then((module) => ({
  default: module.AdminConsoleApprovalsPanel,
})));

const AdminConsoleRecoveryContinuityPanel = lazy(() => import('@/components/workspace/AdminConsoleRecoveryContinuityPanel').then((module) => ({
  default: module.AdminConsoleRecoveryContinuityPanel,
})));

const AdminConsoleDashboardPanel = lazy(() => import('@/components/workspace/AdminConsoleDashboardPanel').then((module) => ({
  default: module.AdminConsoleDashboardPanel,
})));

const AdminConsoleMembersAdminPanel = lazy(() => import('@/components/workspace/AdminConsoleMembersAdminPanel').then((module) => ({
  default: module.AdminConsoleMembersAdminPanel,
})));

const AdminConsoleGroupsAdminPanel = lazy(() => import('@/components/workspace/AdminConsoleGroupsAdminPanel').then((module) => ({
  default: module.AdminConsoleGroupsAdminPanel,
})));

async function warmAdminWorkspacePanelChunks() {
  await Promise.allSettled([
    import('@/components/workspace/AdminConsoleDashboardPanel'),
    import('@/components/workspace/AdminConsoleMembersAdminPanel'),
    import('@/components/workspace/AdminConsoleGroupsAdminPanel'),
    import('@/components/workspace/AdminConsolePoliciesPanel'),
    import('@/components/workspace/AdminConsoleApprovalsPanel'),
    import('@/components/workspace/AdminConsoleIdentityIntegrationsPanel'),
    import('@/components/workspace/AdminConsoleAuditLogsPanel'),
    import('@/components/workspace/AdminConsoleRecoveryContinuityPanel'),
    import('@/components/workspace/AdminConsoleBillingPanel'),
    import('@/components/workspace/AdminConsoleIntegrationsPanel'),
  ]);
}

function formatDateTime(value: string) {
  const safe = String(value || '').trim();
  if (!safe) return 'N/A';
  const date = new Date(safe);
  if (Number.isNaN(date.getTime())) return 'N/A';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatCurrencyCents(amountCents: number, currencyCode: string) {
  const safeAmount = Number.isFinite(amountCents) ? amountCents / 100 : 0;
  const safeCurrency = String(currencyCode || 'USD').trim().toUpperCase() || 'USD';
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: safeCurrency,
      maximumFractionDigits: 2,
    }).format(safeAmount);
  } catch {
    return `${safeCurrency} ${safeAmount.toFixed(2)}`;
  }
}

function normalizeAdminTemplateIdInput(value: string) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function buildFallbackBillingState(organizationId: string, stats: OrganizationMemberStats): AdminBillingState {
  const seatLimit = Math.max(25, stats.total, stats.active + stats.pending);
  const occupiedSeats = stats.active + stats.pending;
  const utilizationPercent = seatLimit > 0 ? Math.round((occupiedSeats / seatLimit) * 100) : 0;
  return {
    organizationId,
    subscription: {
      ...DEFAULT_BILLING_STATE.subscription,
      seatLimit,
    },
    invoices: [],
    paymentMethods: [],
    webhookEvents: [],
    providerSync: {
      ...DEFAULT_BILLING_STATE.providerSync,
    },
    reconciliation: {
      ...DEFAULT_BILLING_RECONCILIATION_REPORT,
      seatLimit,
      occupiedSeats,
      seatUtilizationPercent: utilizationPercent,
      generatedAt: new Date().toISOString(),
    },
    reconciliationHistory: [],
    seatUsage: {
      seatLimit,
      activeSeats: stats.active,
      pendingSeats: stats.pending,
      suspendedSeats: stats.suspended,
      removedSeats: stats.removed,
      occupiedSeats,
      utilizationPercent,
    },
    invoiceSummary: {
      total: 0,
      open: 0,
      overdue: 0,
      paid: 0,
    },
    updatedAt: '',
    generatedAt: new Date().toISOString(),
  };
}

function toShortTargetLabel(event: OrganizationActivityEvent) {
  const targetType = String(event.targetType || '').replace(/_/g, ' ').trim() || 'target';
  return `${targetType} | ${event.targetId || 'n/a'}`;
}

export default function AdminConsolePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedOrganizationId = String(searchParams.get('org') || '').trim();
  const [organizations, setOrganizations] = useState<AdminOrganizationSummary[]>([]);
  const [isOrganizationsLoading, setIsOrganizationsLoading] = useState(true);
  const [directoryFailed, setDirectoryFailed] = useState(false);
  const [directoryFailure, setDirectoryFailure] = useState<unknown>(null);
  const directoryRequest = useRef(0);
  const selectedOrganization = organizations.find((org) => org.id === requestedOrganizationId) ?? organizations[0] ?? null;

  const refreshOrganizations = useCallback(async () => {
    const request = ++directoryRequest.current;
    try {
      setIsOrganizationsLoading(true);
      const rows = await listAdminOrganizations();
      if (request !== directoryRequest.current) return;
      setOrganizations(rows);
      setDirectoryFailed(false);
      setDirectoryFailure(null);
    } catch (error: unknown) {
      if (request !== directoryRequest.current) return;
      setDirectoryFailed(true);
      setDirectoryFailure(error);
      toast.error(getApiErrorMessage(error, 'Unable to load organizations.'));
    } finally {
      if (request === directoryRequest.current) setIsOrganizationsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOrganizations();
    return () => { directoryRequest.current += 1; };
  }, [refreshOrganizations]);

  const selectOrganization = useCallback((id: string) => {
    if (!organizations.some((organization) => organization.id === id)) return;
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set('org', id);
      return next;
    }, { replace: true });
  }, [organizations, setSearchParams]);

  useEffect(() => {
    if (selectedOrganization && selectedOrganization.id !== requestedOrganizationId) selectOrganization(selectedOrganization.id);
  }, [requestedOrganizationId, selectedOrganization, selectOrganization]);

  // Every tenant owns its own resource state, pending actions and secret input fields.
  return <AdminOrganizationWorkspace
    key={JSON.stringify([selectedOrganization?.id, selectedOrganization?.memberId, selectedOrganization?.role])}
    organizations={organizations}
    selectedOrganization={selectedOrganization}
    selectOrganization={selectOrganization}
    isOrganizationsLoading={isOrganizationsLoading}
    directoryFailed={directoryFailed}
    directoryFailure={directoryFailure}
    refreshOrganizations={refreshOrganizations}
  />;
}

function AdminOrganizationWorkspace({
  organizations, selectedOrganization, selectOrganization, isOrganizationsLoading,
  directoryFailed, directoryFailure, refreshOrganizations,
}: {
  organizations: AdminOrganizationSummary[];
  selectedOrganization: AdminOrganizationSummary | null;
  selectOrganization: (id: string) => void;
  isOrganizationsLoading: boolean;
  directoryFailed: boolean;
  directoryFailure: unknown;
  refreshOrganizations: () => Promise<void>;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = normalizeAdminTab(searchParams.get('tab'));
  const selectedOrganizationId = selectedOrganization?.id ?? '';
  const getLifetime = useWorkspaceLifetime(selectedOrganizationId);
  const [contentFailure, setContentFailure] = useState<unknown>(null);
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [readyOrganizationId, setReadyOrganizationId] = useState('');
  const [failedOrganizationId, setFailedOrganizationId] = useState('');
  const adminRequest = useRef(0);
  const approvalRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      void warmAdminWorkspacePanelChunks();
    }, 320);

    return () => {
      window.clearTimeout(timerId);
    };
  }, []);

  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);
  const [memberStats, setMemberStats] = useState<OrganizationMemberStats>(EMPTY_MEMBER_STATS);
  const [groups, setGroups] = useState<OrganizationGroupSummary[]>([]);
  const [policies, setPolicies] = useState<OrganizationPolicyState>(DEFAULT_POLICIES);
  const [activityEvents, setActivityEvents] = useState<OrganizationActivityEvent[]>([]);
  const [continuityPackages, setContinuityPackages] = useState<OrganizationContinuityPackageSummary[]>([]);
  const [continuityPolicyTypeDraft, setContinuityPolicyTypeDraft] = useState<(typeof CONTINUITY_POLICY_TYPE_OPTIONS)[number]>('custom');
  const [continuityCreateStatusDraft, setContinuityCreateStatusDraft] = useState<OrganizationContinuityPackageStatus>('active');
  const [continuityStatusDraftByPackageId, setContinuityStatusDraftByPackageId] = useState<Record<string, OrganizationContinuityPackageStatus>>({});
  const [isContinuityPackageCreating, setIsContinuityPackageCreating] = useState(false);
  const [continuityStatusUpdatingPackageId, setContinuityStatusUpdatingPackageId] = useState('');
  const [identity, setIdentity] = useState<OrganizationIdentitySettings>(DEFAULT_IDENTITY_SETTINGS);
  const [integrations, setIntegrations] = useState<OrganizationIntegrationSettings>(DEFAULT_INTEGRATION_SETTINGS);
  const [integrationDraft, setIntegrationDraft] = useState<OrganizationIntegrationSettings>(DEFAULT_INTEGRATION_SETTINGS);
  const [adminOverview, setAdminOverview] = useState<AdminOverviewPayload | null>(null);
  const [policyDraft, setPolicyDraft] = useState<OrganizationPolicyState>(DEFAULT_POLICIES);
  const [approvalConfig, setApprovalConfig] = useState<OrganizationApprovalConfig>(DEFAULT_APPROVAL_CONFIG);
  const [approvalMatrixDraft, setApprovalMatrixDraft] = useState<OrganizationApprovalConfigMatrixEntry[]>([]);
  const [approvalQueue, setApprovalQueue] = useState<OrganizationApprovalQueueEntry[]>([]);
  const [identityDraft, setIdentityDraft] = useState<OrganizationIdentitySettings>(DEFAULT_IDENTITY_SETTINGS);
  const [identityDomainDraft, setIdentityDomainDraft] = useState('');
  const [identityBreakGlassDraft, setIdentityBreakGlassDraft] = useState('');
  const [scimSyncRuntimeAuthHeader, setScimSyncRuntimeAuthHeader] = useState('');
  const [identityProviderTestEndpoint, setIdentityProviderTestEndpoint] = useState('');
  const [isPolicySaving, setIsPolicySaving] = useState(false);
  const [isApprovalQueueLoading, setIsApprovalQueueLoading] = useState(false);
  const [isApprovalConfigSaving, setIsApprovalConfigSaving] = useState(false);
  const [isIdentitySaving, setIsIdentitySaving] = useState(false);
  const [isScimSyncing, setIsScimSyncing] = useState(false);
  const [isIdentityProviderTesting, setIsIdentityProviderTesting] = useState(false);
  const [isIntegrationSaving, setIsIntegrationSaving] = useState(false);
  const [isIntegrationQueueProcessing, setIsIntegrationQueueProcessing] = useState(false);
  const [integrationReplayDeliveryId, setIntegrationReplayDeliveryId] = useState('');
  const [integrationTestProviderKey, setIntegrationTestProviderKey] = useState<OrganizationIntegrationProviderKey | ''>('');
  const [lastPolicyUpdatedAt, setLastPolicyUpdatedAt] = useState('');
  const [lastIdentityUpdatedAt, setLastIdentityUpdatedAt] = useState('');
  const [lastIntegrationUpdatedAt, setLastIntegrationUpdatedAt] = useState('');
  const [lastScimSyncResult, setLastScimSyncResult] = useState<OrganizationScimSyncResult | null>(null);
  const [identityProviderTestResult, setIdentityProviderTestResult] = useState<OrganizationIdentityConnectivityTestResult | null>(null);
  const [delegatedPersonaAssignments, setDelegatedPersonaAssignments] = useState<Record<string, AdminDelegatedPersona[]>>({});
  const [delegatedAdminCapabilitiesByMember, setDelegatedAdminCapabilitiesByMember] = useState<Record<string, string[]>>({});
  const [delegatedAdminCapabilitySourcesByMember, setDelegatedAdminCapabilitySourcesByMember] = useState<Record<string, AdminAccessSourceMap>>({});
  const [delegatedPersonaTemplates, setDelegatedPersonaTemplates] = useState<AdminDelegatedPersonaTemplate[]>([]);
  const [isDelegatedPersonaTemplateSaving, setIsDelegatedPersonaTemplateSaving] = useState(false);
  const [isDelegatedPersonaTemplateDeletingId, setIsDelegatedPersonaTemplateDeletingId] = useState('');
  const [delegatedPersonaTemplateApplyKey, setDelegatedPersonaTemplateApplyKey] = useState('');
  const [isDelegatedPersonaSavingMemberId, setIsDelegatedPersonaSavingMemberId] = useState('');
  const [billingState, setBillingState] = useState<AdminBillingState>(DEFAULT_BILLING_STATE);
  const [billingSubscriptionDraft, setBillingSubscriptionDraft] = useState(DEFAULT_BILLING_STATE.subscription);
  const [isBillingSubscriptionSaving, setIsBillingSubscriptionSaving] = useState(false);
  const [isBillingInvoiceCreating, setIsBillingInvoiceCreating] = useState(false);
  const [billingInvoiceStatusUpdatingId, setBillingInvoiceStatusUpdatingId] = useState('');
  const [isBillingReconciliationPreviewRefreshing, setIsBillingReconciliationPreviewRefreshing] = useState(false);
  const [isBillingReconciliationRunning, setIsBillingReconciliationRunning] = useState(false);
  const [billingReconAutoSyncSeatLimit, setBillingReconAutoSyncSeatLimit] = useState(true);
  const [billingReconAutoMarkOverdue, setBillingReconAutoMarkOverdue] = useState(false);
  const [billingLifecycleDraft, setBillingLifecycleDraft] = useState<AdminBillingLifecycleDraft>(DEFAULT_BILLING_LIFECYCLE_DRAFT);
  const [billingLifecycleQuote, setBillingLifecycleQuote] = useState<AdminBillingLifecycleQuote | null>(null);
  const [isBillingLifecyclePreviewing, setIsBillingLifecyclePreviewing] = useState(false);
  const [isBillingLifecycleApplying, setIsBillingLifecycleApplying] = useState(false);
  const [billingProviderActionUpdatingKey, setBillingProviderActionUpdatingKey] = useState('');
  const [approvalDecisionQueueKey, setApprovalDecisionQueueKey] = useState('');

  const adminRoleScope = getAdminRoleScope(selectedOrganization?.role || '');
  const activeRoleContext = readyOrganizationId === selectedOrganizationId ? adminOverview?.roleContext : undefined;

  const activeDelegatedPersonas = useMemo(
    () => activeRoleContext?.delegatedPersonas || selectedOrganization?.delegatedPersonas || [],
    [activeRoleContext?.delegatedPersonas, selectedOrganization?.delegatedPersonas],
  );
  const roleContextAllowedTabs = useMemo(
    () => activeRoleContext?.allowedTabs || selectedOrganization?.allowedTabs || [],
    [activeRoleContext?.allowedTabs, selectedOrganization?.allowedTabs],
  );
  const roleContextAdminCapabilities = useMemo(
    () => activeRoleContext?.adminCapabilities || selectedOrganization?.adminCapabilities || [],
    [activeRoleContext?.adminCapabilities, selectedOrganization?.adminCapabilities],
  );
  const roleContextAdminCapabilitySet = useMemo(
    () => new Set(roleContextAdminCapabilities.map((capability) => String(capability || '').trim()).filter(Boolean)),
    [roleContextAdminCapabilities],
  );
  const hasAdminCapability = (capability: string) => roleContextAdminCapabilitySet.has(String(capability || '').trim());

  const canUseAdminConsole = selectedOrganization
    ? roleContextAllowedTabs.length > 0 || roleContextAdminCapabilitySet.size > 0 || adminRoleScope !== null
    : false;
  const canEditAdminPolicies = selectedOrganization?.role === 'owner'
    || selectedOrganization?.role === 'admin'
    || hasAdminCapability('policy_write')
    || activeDelegatedPersonas.includes('security_admin');
  const canEditAdminIdentity = selectedOrganization?.role === 'owner'
    || selectedOrganization?.role === 'admin'
    || hasAdminCapability('identity_write')
    || activeDelegatedPersonas.includes('identity_admin');
  const canEditAdminIntegrations = selectedOrganization?.role === 'owner'
    || selectedOrganization?.role === 'admin'
    || hasAdminCapability('integration_write')
    || hasAdminCapability('integration_ops')
    || activeDelegatedPersonas.includes('security_admin');
  const canEditAdminContinuity = selectedOrganization?.role === 'owner'
    || selectedOrganization?.role === 'admin'
    || hasAdminCapability('continuity_write')
    || activeDelegatedPersonas.includes('continuity_admin');
  const canManageDelegatedPersonas = selectedOrganization?.role === 'owner'
    || selectedOrganization?.role === 'admin'
    || hasAdminCapability('identity_write')
    || activeDelegatedPersonas.includes('identity_admin');
  const canDecideAdminApprovals = selectedOrganization?.role === 'owner'
    || selectedOrganization?.role === 'admin'
    || selectedOrganization?.role === 'manager'
    || hasAdminCapability('approval_write')
    || hasAdminCapability('policy_write')
    || activeDelegatedPersonas.includes('security_admin')
    || activeDelegatedPersonas.includes('continuity_admin');
  const canEditAdminApprovalMatrix = selectedOrganization?.role === 'owner'
    || selectedOrganization?.role === 'admin'
    || hasAdminCapability('approval_write')
    || activeDelegatedPersonas.includes('security_admin');
  const canReadBillingTab = roleContextAllowedTabs.includes('billing');

  const visibleAdminTabs = useMemo(
    () => {
      if (roleContextAllowedTabs.length > 0) {
        const allowed = new Set(roleContextAllowedTabs);
        return ADMIN_TABS.filter((tab) => allowed.has(tab.id));
      }
      return ADMIN_TABS.filter((tab) => canAccessAdminTab(adminRoleScope, tab));
    },
    [adminRoleScope, roleContextAllowedTabs],
  );

  const refreshAdminData = useCallback(async (organizationId: string) => {
    const lifetime = getLifetime();
    if (!lifetime || organizationId !== selectedOrganizationId) return;
    const request = ++adminRequest.current;
    if (!organizationId) {
      setMembers([]);
      setMemberStats(EMPTY_MEMBER_STATS);
      setGroups([]);
      setPolicies(DEFAULT_POLICIES);
      setActivityEvents([]);
      setContinuityPackages([]);
      setContinuityPolicyTypeDraft('custom');
      setContinuityCreateStatusDraft('active');
      setContinuityStatusDraftByPackageId({});
      setIsContinuityPackageCreating(false);
      setContinuityStatusUpdatingPackageId('');
      setIdentity(DEFAULT_IDENTITY_SETTINGS);
      setIntegrations(DEFAULT_INTEGRATION_SETTINGS);
      setIntegrationDraft(DEFAULT_INTEGRATION_SETTINGS);
      setAdminOverview(null);
      setPolicyDraft(DEFAULT_POLICIES);
      setApprovalConfig(DEFAULT_APPROVAL_CONFIG);
      setApprovalMatrixDraft([]);
      setApprovalQueue([]);
      setIdentityDraft(DEFAULT_IDENTITY_SETTINGS);
      setIdentityDomainDraft('');
      setIdentityBreakGlassDraft('');
      setScimSyncRuntimeAuthHeader('');
      setIdentityProviderTestEndpoint('');
      setLastScimSyncResult(null);
      setIdentityProviderTestResult(null);
      setLastPolicyUpdatedAt('');
      setLastIdentityUpdatedAt('');
      setLastIntegrationUpdatedAt('');
      setIsIntegrationQueueProcessing(false);
      setIntegrationReplayDeliveryId('');
      setIntegrationTestProviderKey('');
      setDelegatedPersonaAssignments({});
      setBillingState(DEFAULT_BILLING_STATE);
      setBillingSubscriptionDraft(DEFAULT_BILLING_STATE.subscription);
      setIsBillingReconciliationPreviewRefreshing(false);
      setIsBillingReconciliationRunning(false);
      setBillingReconAutoSyncSeatLimit(true);
      setBillingReconAutoMarkOverdue(false);
      setBillingLifecycleDraft(DEFAULT_BILLING_LIFECYCLE_DRAFT);
      setBillingLifecycleQuote(null);
      setIsBillingLifecyclePreviewing(false);
      setIsBillingLifecycleApplying(false);
      setBillingProviderActionUpdatingKey('');
      setApprovalDecisionQueueKey('');
      return;
    }

    try {
      setIsDataLoading(true);
      const [
        adminOverviewPayload,
        membersPayload,
        groupsPayload,
        policiesPayload,
        activityPayload,
        continuityPayload,
        identityPayload,
        integrationsPayload,
        delegatedPersonaPayload,
        delegatedPersonaTemplatePayload,
        billingPayload,
      ] = await Promise.all([
        fetchAdminOrganizationOverview(organizationId),
        listOrganizationMembers(organizationId),
        listOrganizationGroups(organizationId),
        fetchOrganizationPolicies(organizationId),
        listOrganizationActivity(organizationId, { limit: 120 }),
        listOrganizationContinuityPackages(organizationId, { includeArchived: true }),
        fetchOrganizationIdentitySettings(organizationId),
        fetchOrganizationIntegrationSettings(organizationId),
        fetchAdminDelegatedPersonaAssignments(organizationId),
        fetchAdminDelegatedPersonaTemplates(organizationId),
        fetchAdminBillingState(organizationId).catch(() => null),
      ]);

      if (lifetime !== getLifetime() || request !== adminRequest.current) return;
      setAdminOverview(adminOverviewPayload);
      setMembers(membersPayload.members);
      setMemberStats(membersPayload.stats);
      setGroups(groupsPayload);
      setPolicies(policiesPayload.policy);
      setActivityEvents(activityPayload.events);
      setContinuityPackages(continuityPayload);
      setContinuityStatusDraftByPackageId(
        continuityPayload.reduce((acc, row) => {
          acc[row.id] = row.status;
          return acc;
        }, {} as Record<string, OrganizationContinuityPackageStatus>),
      );
      setIdentity(identityPayload.settings);
      setIntegrations(integrationsPayload.settings);
      setIntegrationDraft(integrationsPayload.settings);
      setPolicyDraft(policiesPayload.policy);
      setIdentityDraft(identityPayload.settings);
      setIdentityProviderTestEndpoint(identityPayload.settings.scimBaseUrl || '');
      setLastPolicyUpdatedAt(policiesPayload.updatedAt || '');
      setLastIdentityUpdatedAt(identityPayload.updatedAt || '');
      setLastIntegrationUpdatedAt(integrationsPayload.updatedAt || '');
      setLastScimSyncResult(null);
      setIdentityProviderTestResult(null);
      const nextPersonaAssignments = delegatedPersonaPayload.assignments.reduce((acc, row: AdminDelegatedPersonaAssignment) => {
        acc[row.memberId] = row.personas;
        return acc;
      }, {} as Record<string, AdminDelegatedPersona[]>);
      const nextDelegatedCapabilitiesByMember = delegatedPersonaPayload.assignments.reduce((acc, row: AdminDelegatedPersonaAssignment) => {
        acc[row.memberId] = row.adminCapabilities;
        return acc;
      }, {} as Record<string, string[]>);
      const nextDelegatedCapabilitySourcesByMember = delegatedPersonaPayload.assignments.reduce((acc, row: AdminDelegatedPersonaAssignment) => {
        acc[row.memberId] = row.adminCapabilitySources || {};
        return acc;
      }, {} as Record<string, AdminAccessSourceMap>);
      setDelegatedPersonaAssignments(nextPersonaAssignments);
      setDelegatedAdminCapabilitiesByMember(nextDelegatedCapabilitiesByMember);
      setDelegatedAdminCapabilitySourcesByMember(nextDelegatedCapabilitySourcesByMember);
      setDelegatedPersonaTemplates(delegatedPersonaTemplatePayload.templates);
      const resolvedBillingState = billingPayload || buildFallbackBillingState(organizationId, membersPayload.stats);
      setBillingState(resolvedBillingState);
      setBillingSubscriptionDraft(resolvedBillingState.subscription);
      setBillingLifecycleDraft(buildBillingLifecycleDraftFromState(resolvedBillingState));
      setBillingLifecycleQuote(null);
      setFailedOrganizationId('');
      setReadyOrganizationId(organizationId);
      setContentFailure(null);
    } catch (error: unknown) {
      if (lifetime !== getLifetime() || request !== adminRequest.current) return;
      setFailedOrganizationId(organizationId);
      setContentFailure(error);
      setReadyOrganizationId('');
      setAdminOverview(null);
      setContinuityStatusDraftByPackageId({});
      setIsContinuityPackageCreating(false);
      setContinuityStatusUpdatingPackageId('');
      setBillingState(buildFallbackBillingState(organizationId, EMPTY_MEMBER_STATS));
      setBillingSubscriptionDraft(DEFAULT_BILLING_STATE.subscription);
      setBillingLifecycleDraft(DEFAULT_BILLING_LIFECYCLE_DRAFT);
      setBillingLifecycleQuote(null);
      setIsBillingLifecyclePreviewing(false);
      setIsBillingLifecycleApplying(false);
      setBillingProviderActionUpdatingKey('');
      setIsBillingReconciliationPreviewRefreshing(false);
      setIsBillingReconciliationRunning(false);
      setApprovalDecisionQueueKey('');
      setDelegatedAdminCapabilitiesByMember({});
      setDelegatedAdminCapabilitySourcesByMember({});
      setDelegatedPersonaTemplates([]);
      setIsDelegatedPersonaTemplateSaving(false);
      setIsDelegatedPersonaTemplateDeletingId('');
      setDelegatedPersonaTemplateApplyKey('');
      if (axios.isAxiosError(error) && Number(error.response?.status) === 403) {
        toast.error('Admin console requires delegated admin role in selected organization.');
      } else {
        toast.error(getApiErrorMessage(error, 'Unable to load admin console data.'));
      }
    } finally {
      if (lifetime === getLifetime() && request === adminRequest.current) setIsDataLoading(false);
    }
  }, [getLifetime, selectedOrganizationId]);

  useEffect(() => {
    if (!selectedOrganizationId || !canUseAdminConsole) {
      setReadyOrganizationId('');
      setFailedOrganizationId('');
      setIsDataLoading(false);
      setMembers([]);
      setMemberStats(EMPTY_MEMBER_STATS);
      setGroups([]);
      setPolicies(DEFAULT_POLICIES);
      setActivityEvents([]);
      setContinuityPackages([]);
      setContinuityPolicyTypeDraft('custom');
      setContinuityCreateStatusDraft('active');
      setContinuityStatusDraftByPackageId({});
      setIsContinuityPackageCreating(false);
      setContinuityStatusUpdatingPackageId('');
      setIdentity(DEFAULT_IDENTITY_SETTINGS);
      setIntegrations(DEFAULT_INTEGRATION_SETTINGS);
      setIntegrationDraft(DEFAULT_INTEGRATION_SETTINGS);
      setPolicyDraft(DEFAULT_POLICIES);
      setApprovalConfig(DEFAULT_APPROVAL_CONFIG);
      setApprovalMatrixDraft([]);
      setApprovalQueue([]);
      setIdentityDraft(DEFAULT_IDENTITY_SETTINGS);
      setIdentityDomainDraft('');
      setIdentityBreakGlassDraft('');
      setScimSyncRuntimeAuthHeader('');
      setIdentityProviderTestEndpoint('');
      setLastScimSyncResult(null);
      setIdentityProviderTestResult(null);
      setLastPolicyUpdatedAt('');
      setLastIdentityUpdatedAt('');
      setLastIntegrationUpdatedAt('');
      setIsApprovalQueueLoading(false);
      setIsApprovalConfigSaving(false);
      setIsIntegrationQueueProcessing(false);
      setIntegrationReplayDeliveryId('');
      setIntegrationTestProviderKey('');
      setDelegatedPersonaAssignments({});
      setDelegatedAdminCapabilitiesByMember({});
      setDelegatedAdminCapabilitySourcesByMember({});
      setDelegatedPersonaTemplates([]);
      setIsDelegatedPersonaTemplateSaving(false);
      setIsDelegatedPersonaTemplateDeletingId('');
      setDelegatedPersonaTemplateApplyKey('');
      setBillingState(DEFAULT_BILLING_STATE);
      setBillingSubscriptionDraft(DEFAULT_BILLING_STATE.subscription);
      setIsBillingSubscriptionSaving(false);
      setIsBillingInvoiceCreating(false);
      setBillingInvoiceStatusUpdatingId('');
      setIsBillingReconciliationPreviewRefreshing(false);
      setIsBillingReconciliationRunning(false);
      setBillingReconAutoSyncSeatLimit(true);
      setBillingReconAutoMarkOverdue(false);
      setBillingLifecycleDraft(DEFAULT_BILLING_LIFECYCLE_DRAFT);
      setBillingLifecycleQuote(null);
      setIsBillingLifecyclePreviewing(false);
      setIsBillingLifecycleApplying(false);
      setBillingProviderActionUpdatingKey('');
      setApprovalDecisionQueueKey('');
      return;
    }
    void refreshAdminData(selectedOrganizationId);
    return () => { adminRequest.current += 1; };
  }, [canUseAdminConsole, refreshAdminData, selectedOrganizationId]);

  useEffect(() => {
    if (!canUseAdminConsole) return;
    if (visibleAdminTabs.length === 0) return;
    if (visibleAdminTabs.some((tab) => tab.id === activeTab)) return;
    const next = new URLSearchParams(searchParams);
    next.set('tab', visibleAdminTabs[0].id);
    setSearchParams(next, { replace: true });
  }, [activeTab, canUseAdminConsole, searchParams, setSearchParams, visibleAdminTabs]);

  const selectAdminTab = useCallback((tabId: AdminTabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const privilegedMembers = useMemo(
    () => adminOverview?.members.privileged ?? members.filter((member) => member.role === 'owner' || member.role === 'admin' || member.role === 'manager').length,
    [adminOverview, members],
  );
  const pendingInvites = useMemo(
    () => adminOverview?.invites.pending ?? members.filter((member) => member.status === 'pending').length,
    [adminOverview, members],
  );
  const complianceAlerts = useMemo(() => {
    let count = 0;
    if (!policies.requireMfa) count += 1;
    if (!policies.requireAdminPasskey) count += 1;
    if (!policies.requireStepUpForExport) count += 1;
    if (!identity.ssoEnabled) count += 1;
    if (!identity.scimEnabled) count += 1;
    if (identity.provisioningFailures > 0) count += 1;
    return count;
  }, [identity, policies]);

  const activeIntegrationsCount = useMemo(
    () => Object.values(integrations.providers || {}).filter((provider) => provider.enabled).length,
    [integrations.providers],
  );
  const activeContinuityPackages = useMemo(
    () => continuityPackages.filter((row) => row.status === 'active').length,
    [continuityPackages],
  );
  const lifecycleStateSummary = useMemo(() => {
    const invited = memberStats.pending;
    const offboarded = memberStats.removed;
    const suspended = memberStats.suspended;
    const active = memberStats.active;
    const provisioned = Math.max(0, memberStats.total - invited - offboarded);
    return {
      invited,
      provisioned,
      active,
      suspended,
      offboarded,
    };
  }, [memberStats]);

  const recentAdminEvents = useMemo(
    () => {
      if (adminOverview?.activity?.recent?.length) {
        return adminOverview.activity.recent.map((event) => ({
          id: event.id,
          actionType: event.actionType,
          targetType: event.targetType,
          targetId: event.targetId,
          metadata: null,
          createdAt: event.createdAt,
          actor: event.actor ? {
            memberId: event.actor.memberId,
            role: (event.actor.role as OrganizationSummary['role']) || 'admin',
            email: event.actor.memberId ? `member:${event.actor.memberId.slice(0, 8)}` : '',
          } : null,
        })) as OrganizationActivityEvent[];
      }
      return activityEvents.filter((event) => event.actor && (event.actor.role === 'owner' || event.actor.role === 'admin' || event.actor.role === 'manager')).slice(0, 12);
    },
    [activityEvents, adminOverview],
  );
  const adminSecurityLevel = useMemo(() => {
    let level = 1;
    const hasManagedGovernance = policies.requireMfa && policies.requireStepUpForExport && policies.sessionTimeoutMinutes <= 120;
    if (hasManagedGovernance) level = 2;
    const hasHardenedPlane = hasManagedGovernance
      && (policies.requireAdminPasskey || policies.requireDeviceApproval)
      && continuityPackages.some((pkg) => pkg.status === 'active');
    if (hasHardenedPlane) level = 3;
    const hasOperationalCenter = hasHardenedPlane && complianceAlerts <= 1 && recentAdminEvents.length >= 5;
    if (hasOperationalCenter) level = 4;
    const hasEnterpriseReadiness = hasOperationalCenter
      && identity.ssoEnabled
      && identity.scimEnabled
      && activeIntegrationsCount > 0;
    if (hasEnterpriseReadiness) level = 5;
    return level;
  }, [
    activeIntegrationsCount,
    complianceAlerts,
    continuityPackages,
    identity.scimEnabled,
    identity.ssoEnabled,
    policies.requireAdminPasskey,
    policies.requireDeviceApproval,
    policies.requireMfa,
    policies.requireStepUpForExport,
    policies.sessionTimeoutMinutes,
    recentAdminEvents.length,
  ]);
  const adminSecurityLevelLabel = useMemo(() => {
    if (adminSecurityLevel === 5) return 'Enterprise Governance Readiness';
    if (adminSecurityLevel === 4) return 'Operational Security Center';
    if (adminSecurityLevel === 3) return 'Hardened Admin Plane';
    if (adminSecurityLevel === 2) return 'Managed Governance';
    return 'Basic Admin Control';
  }, [adminSecurityLevel]);
  const delegatedRoleSummary = useMemo(() => {
    const roleCounts: Record<OrganizationSummary['role'], number> = {
      owner: 0,
      admin: 0,
      manager: 0,
      member: 0,
      guest: 0,
      auditor: 0,
    };
    let totalActiveGrants = 0;
    let membersWithoutGroups = 0;
    let membersWithoutGrants = 0;
    let staleMembers30d = 0;
    const staleThreshold = Date.now() - (30 * 24 * 60 * 60 * 1000);

    members.forEach((member) => {
      roleCounts[member.role] += 1;
      totalActiveGrants += member.activeGrantCount;
      if (member.groupCount === 0) membersWithoutGroups += 1;
      if (member.activeGrantCount === 0) membersWithoutGrants += 1;
      const lastActiveTs = new Date(member.lastActiveAt).getTime();
      if (Number.isFinite(lastActiveTs) && lastActiveTs > 0 && lastActiveTs < staleThreshold) {
        staleMembers30d += 1;
      }
    });

    return {
      roleCounts,
      totalActiveGrants,
      membersWithoutGroups,
      membersWithoutGrants,
      staleMembers30d,
    };
  }, [members]);
  const policyBinaryStates = useMemo(() => ([
    policies.requireMfa,
    policies.requireAdminPasskey,
    policies.requireStepUpForExport,
    policies.restrictExternalSharing,
    policies.restrictQuickUnlock,
    policies.requireDeviceApproval,
  ]), [
    policies.requireAdminPasskey,
    policies.requireDeviceApproval,
    policies.requireMfa,
    policies.requireStepUpForExport,
    policies.restrictExternalSharing,
    policies.restrictQuickUnlock,
  ]);
  const enabledPolicyCount = useMemo(
    () => policyBinaryStates.filter(Boolean).length,
    [policyBinaryStates],
  );
  const disabledPolicyCount = policyBinaryStates.length - enabledPolicyCount;
  const policyHardeningState = useMemo(() => {
    if (enabledPolicyCount >= 5 && policies.sessionTimeoutMinutes <= 60) return 'Strict';
    if (enabledPolicyCount >= 4 && policies.sessionTimeoutMinutes <= 120) return 'Balanced';
    return 'Needs Hardening';
  }, [enabledPolicyCount, policies.sessionTimeoutMinutes]);
  const identityControlScore = useMemo(() => {
    let score = 0;
    if (identity.ssoEnabled) score += 1;
    if (identity.scimEnabled) score += 1;
    if (identity.verifiedDomains.length > 0) score += 1;
    if (identity.breakGlassAccounts.length > 0) score += 1;
    if (identity.provisioningFailures === 0) score += 1;
    return score;
  }, [
    identity.breakGlassAccounts.length,
    identity.provisioningFailures,
    identity.scimEnabled,
    identity.ssoEnabled,
    identity.verifiedDomains.length,
  ]);
  const identityReadinessLabel = useMemo(() => {
    if (identityControlScore >= 5) return 'Enterprise Ready';
    if (identityControlScore >= 4) return 'Strong Baseline';
    if (identityControlScore >= 3) return 'Moderate';
    return 'Needs Setup';
  }, [identityControlScore]);
  const auditInsights = useMemo(() => {
    const now = Date.now();
    const in24h = now - (24 * 60 * 60 * 1000);
    const events24h = activityEvents.filter((event) => {
      const ts = new Date(event.createdAt).getTime();
      return Number.isFinite(ts) && ts >= in24h;
    }).length;
    const privilegedActions = activityEvents.filter(
      (event) => event.actor && (event.actor.role === 'owner' || event.actor.role === 'admin' || event.actor.role === 'manager'),
    ).length;
    const highRiskActions = activityEvents.filter((event) => {
      const key = String(event.actionType || '').toLowerCase();
      return key.includes('deny')
        || key.includes('failed')
        || key.includes('revoke')
        || key.includes('delete')
        || key.includes('offboard');
    }).length;
    return {
      totalEvents: activityEvents.length,
      events24h,
      privilegedActions,
      highRiskActions,
    };
  }, [activityEvents]);
  const reportReadinessLabel = useMemo(() => {
    if (auditInsights.totalEvents >= 25 && activeIntegrationsCount > 0) return 'Export Ready';
    if (auditInsights.totalEvents >= 10) return 'Review Ready';
    return 'Low Coverage';
  }, [activeIntegrationsCount, auditInsights.totalEvents]);
  const approvalQueueStats = useMemo(() => {
    let pending = 0;
    let pendingOwner = 0;
    let escalated = 0;
    let ready = 0;
    let denied = 0;
    approvalQueue.forEach((entry) => {
      if (entry.status === 'ready') ready += 1;
      else if (entry.status === 'denied') denied += 1;
      else if (entry.status === 'escalated') escalated += 1;
      else if (entry.status === 'pending_owner') pendingOwner += 1;
      else pending += 1;
    });
    return {
      pending,
      pendingOwner,
      escalated,
      ready,
      denied,
    };
  }, [approvalQueue]);
  const continuityInsights = useMemo(() => {
    const active = continuityPackages.filter((pkg) => String(pkg.status || '').toLowerCase() === 'active').length;
    const archived = continuityPackages.filter((pkg) => String(pkg.status || '').toLowerCase() === 'archived').length;
    const pending = continuityPackages.filter((pkg) => {
      const status = String(pkg.status || '').toLowerCase();
      return status === 'pending' || status === 'draft';
    }).length;
    const highRisk = continuityPackages.filter((pkg) => {
      const status = String(pkg.status || '').toLowerCase();
      return status === 'failed' || status === 'degraded' || status === 'error';
    }).length;
    return {
      total: continuityPackages.length,
      active,
      archived,
      pending,
      highRisk,
    };
  }, [continuityPackages]);
  const continuityReadinessLabel = useMemo(() => {
    if (continuityInsights.active > 0 && identity.breakGlassAccounts.length > 0 && continuityInsights.highRisk === 0) {
      return 'Operationally Ready';
    }
    if (continuityInsights.active > 0 || identity.breakGlassAccounts.length > 0) {
      return 'Partially Ready';
    }
    return 'Needs Setup';
  }, [continuityInsights.active, continuityInsights.highRisk, identity.breakGlassAccounts.length]);
  const billingInsights = useMemo(() => {
    const activeSeats = billingState.seatUsage.activeSeats;
    const pendingSeats = billingState.seatUsage.pendingSeats;
    const suspendedSeats = billingState.seatUsage.suspendedSeats;
    const totalSeats = Math.max(billingState.seatUsage.seatLimit, activeSeats + pendingSeats + suspendedSeats);
    const occupiedSeats = activeSeats + pendingSeats;
    const utilizationPercent = totalSeats > 0 ? Math.round((occupiedSeats / totalSeats) * 100) : 0;
    const pendingPercent = totalSeats > 0 ? Math.round((pendingSeats / totalSeats) * 100) : 0;
    return {
      totalSeats,
      activeSeats,
      pendingSeats,
      suspendedSeats,
      occupiedSeats,
      utilizationPercent,
      pendingPercent,
    };
  }, [billingState.seatUsage.activeSeats, billingState.seatUsage.pendingSeats, billingState.seatUsage.seatLimit, billingState.seatUsage.suspendedSeats]);
  const billingHealthLabel = useMemo(() => {
    if (billingInsights.utilizationPercent >= 85 && billingInsights.pendingPercent <= 10) return 'Optimized';
    if (billingInsights.utilizationPercent >= 60) return 'Healthy';
    return 'Underutilized';
  }, [billingInsights.pendingPercent, billingInsights.utilizationPercent]);
  const billingReconciliationStatusTone = useMemo(() => {
    if (billingState.reconciliation.status === 'critical') {
      return 'border-rose-500/35 bg-rose-500/10 text-rose-700';
    }
    if (billingState.reconciliation.status === 'warning') {
      return 'border-amber-500/35 bg-amber-500/10 text-amber-700';
    }
    return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700';
  }, [billingState.reconciliation.status]);
  const billingProviderActions = useMemo<AdminBillingProviderAction[]>(() => (
    billingState.webhookEvents
      .filter((event) => String(event.eventType || '').startsWith('billing.lifecycle.'))
      .map((event) => {
        const result = String(event.result || '').toLowerCase();
        let status: AdminBillingProviderAction['status'] | '' = '';
        if (result === 'provider_action_completed') status = 'completed';
        else if (result === 'provider_action_failed') status = 'failed';
        else if (result === 'provider_action_required') status = 'pending';
        if (!status) return null;
        return {
          eventId: event.eventId,
          eventType: event.eventType,
          actionType: event.eventType.replace(/^billing\.lifecycle\./, ''),
          invoiceId: event.invoiceId,
          status,
          result: event.result,
          provider: event.provider || billingState.providerSync.provider || 'internal_lifecycle',
          requestedAt: event.processedAt,
          processedAt: event.processedAt,
          payloadDigest: event.payloadDigest,
          canResolve: status !== 'completed',
        } satisfies AdminBillingProviderAction;
      })
      .filter((entry): entry is AdminBillingProviderAction => Boolean(entry))
      .slice(0, 12)
  ), [billingState.providerSync.provider, billingState.webhookEvents]);
  const integrationEntries = useMemo(
    () => INTEGRATION_PROVIDER_KEYS.map((key) => [key, integrationDraft.providers[key]] as [OrganizationIntegrationProviderKey, OrganizationIntegrationProviderState]),
    [integrationDraft.providers],
  );
  const integrationInsights = useMemo(() => {
    let enabled = 0;
    let connected = 0;
    let degraded = 0;
    let notConnected = 0;

    integrationEntries.forEach(([, provider]) => {
      if (provider.enabled) enabled += 1;
      if (provider.status === 'connected') connected += 1;
      else if (provider.status === 'degraded') degraded += 1;
      else notConnected += 1;
    });

    return {
      total: integrationEntries.length,
      enabled,
      connected,
      degraded,
      notConnected,
    };
  }, [integrationEntries]);
  const monitoringReadinessLabel = useMemo(() => {
    if (integrationInsights.connected >= 3 && integrationDraft.failedDeliveries === 0 && integrationDraft.serviceAccountKeyStatus === 'healthy') {
      return 'Production Ready';
    }
    if (integrationInsights.connected >= 1) return 'Partially Integrated';
    return 'Needs Setup';
  }, [integrationDraft.failedDeliveries, integrationDraft.serviceAccountKeyStatus, integrationInsights.connected]);
  const failedIntegrationDeliveries = useMemo(
    () => (integrationDraft.deliveryLog || []).filter((entry) => entry.status === 'failed').slice(0, 8),
    [integrationDraft.deliveryLog],
  );

  const handleRefreshApprovalConfig = useCallback(async (notify = true) => {
    if (!selectedOrganizationId) return;
    try {
      const snapshot = await fetchOrganizationApprovalConfig(selectedOrganizationId);
      setApprovalConfig(snapshot.config);
      setApprovalMatrixDraft(snapshot.config.matrix);
      if (notify) {
        toast.success('Approval matrix refreshed.');
      }
    } catch (error: unknown) {
      if (notify) {
        toast.error(getApiErrorMessage(error, 'Unable to refresh approval matrix.'));
      }
    }
  }, [selectedOrganizationId]);

  const handleRefreshApprovalQueue = useCallback(async (notify = true) => {
    const lifetime = getLifetime();
    if (!selectedOrganizationId || !lifetime) return;
    const request = beginVaultRead(lifetime, approvalRequest.current);
    approvalRequest.current = request;
    const isCurrent = () => !request.signal.aborted && getLifetime() === lifetime;
    try {
      setIsApprovalQueueLoading(true);
      const snapshot = await listOrganizationApprovalQueue(selectedOrganizationId, request.signal);
      if (!isCurrent()) return;
      setApprovalQueue(snapshot.pending);
      setApprovalConfig(snapshot.config);
      setApprovalMatrixDraft(snapshot.config.matrix);
      if (notify) {
        toast.success('Approval queue refreshed.');
      }
    } catch (error: unknown) {
      if (isCurrent() && notify) {
        toast.error(getApiErrorMessage(error, 'Unable to refresh approval queue.'));
      }
    } finally {
      if (isCurrent()) setIsApprovalQueueLoading(false);
    }
  }, [getLifetime, selectedOrganizationId]);

  const handleSaveApprovalConfig = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminApprovalMatrix) {
      toast.error('Approval matrix update requires owner/admin scope.');
      return;
    }
    if (approvalMatrixDraft.length === 0) {
      toast.error('Approval matrix is empty.');
      return;
    }
    try {
      setIsApprovalConfigSaving(true);
      const snapshot = await updateOrganizationApprovalConfig(selectedOrganizationId, {
        ...approvalConfig,
        matrix: approvalMatrixDraft,
      });
      setApprovalConfig(snapshot.config);
      setApprovalMatrixDraft(snapshot.config.matrix);
      toast.success('Approval matrix saved.');
      await handleRefreshApprovalQueue(false);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save approval matrix.'));
    } finally {
      setIsApprovalConfigSaving(false);
    }
  }, [
    approvalConfig,
    approvalMatrixDraft,
    canEditAdminApprovalMatrix,
    handleRefreshApprovalQueue,
    selectedOrganizationId,
  ]);

  const handleApprovalDecision = useCallback(async (
    entry: OrganizationApprovalQueueEntry,
    decision: 'approve' | 'deny',
    reason?: string,
  ) => {
    if (!selectedOrganizationId) return;
    if (!canDecideAdminApprovals) {
      toast.error('Approval decision requires manager/admin/owner scope.');
      return;
    }
    const queueKey = `${decision}:${entry.memberId}:${entry.vaultId}`;
    try {
      setApprovalDecisionQueueKey(queueKey);
      const result = await decideOrganizationApproval(selectedOrganizationId, {
        memberId: entry.memberId,
        vaultId: entry.vaultId,
        decision,
        reason: String(reason || '').trim() || (decision === 'deny'
          ? 'manual_denied_from_admin_console'
          : 'manual_approved_from_admin_console'),
      });
      if (decision === 'deny') {
        toast.success('Request denied.');
      } else if (result.readyForIssuance) {
        toast.success('Approval threshold reached. Request ready for issuance.');
      } else {
        toast.success(`Approval captured (${result.approvedCount}/${result.requiredApprovals}).`);
      }
      await Promise.all([
        handleRefreshApprovalQueue(false),
        listOrganizationActivity(selectedOrganizationId, { limit: 120 }).then((payload) => {
          setActivityEvents(payload.events);
        }).catch(() => undefined),
      ]);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to process approval decision.'));
    } finally {
      setApprovalDecisionQueueKey('');
    }
  }, [canDecideAdminApprovals, handleRefreshApprovalQueue, selectedOrganizationId]);

  const handleSaveAdminPolicies = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminPolicies) {
      toast.error('Only owner/admin can update policies from Admin Console.');
      return;
    }
    try {
      setIsPolicySaving(true);
      const result = await updateOrganizationPolicies(selectedOrganizationId, policyDraft);
      setPolicies(result.policy);
      setPolicyDraft(result.policy);
      setLastPolicyUpdatedAt(result.updatedAt || new Date().toISOString());
      toast.success('Admin policy controls saved.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save admin policy controls.'));
    } finally {
      setIsPolicySaving(false);
    }
  }, [canEditAdminPolicies, policyDraft, selectedOrganizationId]);

  const handleAddIdentityDomain = useCallback(() => {
    const normalized = identityDomainDraft.trim().toLowerCase();
    if (!normalized) return;
    if (identityDraft.verifiedDomains.includes(normalized)) return;
    setIdentityDraft((prev) => ({
      ...prev,
      verifiedDomains: [...prev.verifiedDomains, normalized],
    }));
    setIdentityDomainDraft('');
  }, [identityDomainDraft, identityDraft.verifiedDomains]);

  const handleRemoveIdentityDomain = useCallback((domain: string) => {
    const safeDomain = String(domain || '').trim().toLowerCase();
    if (!safeDomain) return;
    setIdentityDraft((prev) => ({
      ...prev,
      verifiedDomains: prev.verifiedDomains.filter((entry) => entry !== safeDomain),
    }));
  }, []);

  const handleAddBreakGlassAccount = useCallback(() => {
    const normalized = identityBreakGlassDraft.trim().toLowerCase();
    if (!normalized) return;
    if (identityDraft.breakGlassAccounts.includes(normalized)) return;
    setIdentityDraft((prev) => ({
      ...prev,
      breakGlassAccounts: [...prev.breakGlassAccounts, normalized],
    }));
    setIdentityBreakGlassDraft('');
  }, [identityBreakGlassDraft, identityDraft.breakGlassAccounts]);

  const handleRemoveBreakGlassAccount = useCallback((account: string) => {
    const safeAccount = String(account || '').trim().toLowerCase();
    if (!safeAccount) return;
    setIdentityDraft((prev) => ({
      ...prev,
      breakGlassAccounts: prev.breakGlassAccounts.filter((entry) => entry !== safeAccount),
    }));
  }, []);

  const handleSaveAdminIdentity = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminIdentity) {
      toast.error('Only owner/admin can update identity controls from Admin Console.');
      return;
    }
    try {
      setIsIdentitySaving(true);
      const snapshot = await updateOrganizationIdentitySettings(selectedOrganizationId, identityDraft);
      setIdentity(snapshot.settings);
      setIdentityDraft(snapshot.settings);
      setLastIdentityUpdatedAt(snapshot.updatedAt || new Date().toISOString());
      toast.success('Admin identity controls saved.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save admin identity controls.'));
    } finally {
      setIsIdentitySaving(false);
    }
  }, [canEditAdminIdentity, identityDraft, selectedOrganizationId]);

  const handleScimSyncNow = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminIdentity) {
      toast.error('Only owner/admin can run SCIM sync from Admin Console.');
      return;
    }
    if (!identityDraft.scimEnabled) {
      toast.error('Enable SCIM first, then run SCIM sync.');
      return;
    }
    try {
      setIsScimSyncing(true);
      const runtimeHeader = scimSyncRuntimeAuthHeader.trim();
      const result = await triggerOrganizationScimSyncNow(selectedOrganizationId, {
        connector: runtimeHeader ? {
          authType: 'authorization_header',
          authorizationHeader: runtimeHeader,
        } : undefined,
      });
      setIdentity(result.settings);
      setIdentityDraft(result.settings);
      setLastScimSyncResult(result.sync);
      setLastIdentityUpdatedAt(new Date().toISOString());
      if (result.sync.status === 'failed') {
        toast.error('SCIM discovery failed.');
      } else if (result.sync.status === 'warning') {
        toast.warning('SCIM discovery completed with warnings.');
      } else {
        toast.success(`SCIM discovery found ${result.sync.discoveredMembers ?? 0} users and ${result.sync.discoveredGroups ?? 0} groups.`);
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to run SCIM sync now.'));
    } finally {
      setIsScimSyncing(false);
    }
  }, [canEditAdminIdentity, identityDraft.scimEnabled, scimSyncRuntimeAuthHeader, selectedOrganizationId]);

  const handleIdentityProviderConnectivityTest = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminIdentity) {
      toast.error('Only owner/admin can run provider connectivity tests from Admin Console.');
      return;
    }
    const endpoint = identityProviderTestEndpoint.trim() || identityDraft.scimBaseUrl.trim();
    if (!endpoint) {
      toast.error('Provider endpoint required for connectivity test.');
      return;
    }
    try {
      setIsIdentityProviderTesting(true);
      const runtimeHeader = scimSyncRuntimeAuthHeader.trim();
      const provider = identityDraft.scimEnabled ? 'scim' : (identityDraft.ssoEnabled ? 'sso' : 'identity');
      const result = await testOrganizationIdentityProvider(selectedOrganizationId, {
        provider,
        endpoint,
        method: 'GET',
        authType: runtimeHeader ? 'authorization_header' : 'none',
        authorizationHeader: runtimeHeader || undefined,
      });
      setIdentityProviderTestResult(result);
      if (result.status === 'failed') {
        toast.error('Provider connectivity failed.');
      } else if (result.status === 'warning') {
        toast.warning('Provider connectivity warning.');
      } else {
        toast.success('Provider connectivity OK.');
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to test provider connectivity.'));
    } finally {
      setIsIdentityProviderTesting(false);
    }
  }, [canEditAdminIdentity, identityDraft.scimBaseUrl, identityDraft.scimEnabled, identityDraft.ssoEnabled, identityProviderTestEndpoint, scimSyncRuntimeAuthHeader, selectedOrganizationId]);

  const handleAdminIntegrationProviderToggle = useCallback((providerKey: OrganizationIntegrationProviderKey, enabled: boolean) => {
    setIntegrationDraft((prev) => {
      const current = prev.providers[providerKey] || DEFAULT_INTEGRATION_SETTINGS.providers[providerKey];
      return {
        ...prev,
        providers: {
          ...prev.providers,
          [providerKey]: {
            ...current,
            enabled,
            status: enabled
              ? (current.status === 'not_connected' ? 'degraded' : current.status)
              : 'not_connected',
          },
        },
      };
    });
  }, []);

  const handleAdminIntegrationEndpointChange = useCallback((providerKey: OrganizationIntegrationProviderKey, endpoint: string) => {
    setIntegrationDraft((prev) => {
      const current = prev.providers[providerKey] || DEFAULT_INTEGRATION_SETTINGS.providers[providerKey];
      return {
        ...prev,
        providers: {
          ...prev.providers,
          [providerKey]: {
            ...current,
            endpoint,
          },
        },
      };
    });
  }, []);

  const handleAdminIntegrationRetryFieldChange = useCallback(
    (field: 'retryEnabled' | 'retryBaseDelaySeconds' | 'retryMaxDelaySeconds' | 'retryMaxAttempts', value: boolean | number) => {
      setIntegrationDraft((prev) => {
        if (field === 'retryEnabled') {
          return {
            ...prev,
            retryEnabled: Boolean(value),
          };
        }
        const parsed = Number(value);
        const safeValue = Number.isFinite(parsed) ? parsed : 0;
        if (field === 'retryBaseDelaySeconds') {
          const nextBase = Math.max(5, Math.min(1800, Math.round(safeValue || 30)));
          return {
            ...prev,
            retryBaseDelaySeconds: nextBase,
            retryMaxDelaySeconds: Math.max(nextBase, prev.retryMaxDelaySeconds || 900),
          };
        }
        if (field === 'retryMaxDelaySeconds') {
          const nextMax = Math.max(prev.retryBaseDelaySeconds || 30, Math.min(7200, Math.round(safeValue || 900)));
          return {
            ...prev,
            retryMaxDelaySeconds: nextMax,
          };
        }
        const nextAttempts = Math.max(1, Math.min(15, Math.round(safeValue || 5)));
        return {
          ...prev,
          retryMaxAttempts: nextAttempts,
        };
      });
    },
    [],
  );

  const handleAdminIntegrationRetentionFieldChange = useCallback(
    (field: 'deliveryLogDays' | 'deadLetterDays' | 'queueMaxAgeDays', value: number) => {
      setIntegrationDraft((prev) => {
        const parsed = Number(value);
        const safeValue = Number.isFinite(parsed) ? parsed : 30;
        return {
          ...prev,
          retentionPolicy: {
            ...prev.retentionPolicy,
            [field]: Math.max(1, Math.min(3650, Math.round(safeValue || 30))),
          },
        };
      });
    },
    [],
  );

  const handleSaveAdminIntegrations = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminIntegrations) {
      toast.error('Only owner/admin can update integrations from Admin Console.');
      return;
    }
    try {
      setIsIntegrationSaving(true);
      const normalizedProviders = INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
        const current = integrationDraft.providers[key] || DEFAULT_INTEGRATION_SETTINGS.providers[key];
        acc[key] = {
          ...current,
          endpoint: String(current.endpoint || '').trim(),
          timeoutMs: Math.max(1000, Math.min(20000, Number(current.timeoutMs) || DEFAULT_INTEGRATION_SETTINGS.providers[key].timeoutMs)),
          batchSize: Math.max(1, Math.min(2000, Number(current.batchSize) || DEFAULT_INTEGRATION_SETTINGS.providers[key].batchSize)),
          payloadLimitKb: Math.max(64, Math.min(8192, Number(current.payloadLimitKb) || DEFAULT_INTEGRATION_SETTINGS.providers[key].payloadLimitKb)),
          status: current.enabled ? current.status : 'not_connected',
        };
        return acc;
      }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderState>);

      const nextSettings: OrganizationIntegrationSettings = {
        ...integrationDraft,
        providers: normalizedProviders,
        webhookUrl: String(integrationDraft.webhookUrl || '').trim(),
        webhookSecretHint: String(integrationDraft.webhookSecretHint || '').trim(),
        retryBaseDelaySeconds: Math.max(5, Math.min(1800, Number(integrationDraft.retryBaseDelaySeconds) || 30)),
        retryMaxDelaySeconds: Math.max(
          Math.max(5, Math.min(1800, Number(integrationDraft.retryBaseDelaySeconds) || 30)),
          Math.min(7200, Number(integrationDraft.retryMaxDelaySeconds) || 900),
        ),
        retryMaxAttempts: Math.max(1, Math.min(15, Number(integrationDraft.retryMaxAttempts) || 5)),
        retentionPolicy: {
          deliveryLogDays: Math.max(1, Math.min(3650, Number(integrationDraft.retentionPolicy?.deliveryLogDays) || 30)),
          deadLetterDays: Math.max(1, Math.min(3650, Number(integrationDraft.retentionPolicy?.deadLetterDays) || 90)),
          queueMaxAgeDays: Math.max(1, Math.min(3650, Number(integrationDraft.retentionPolicy?.queueMaxAgeDays) || 30)),
        },
        correlationFields: (() => {
          const fields = Array.isArray(integrationDraft.correlationFields)
            ? integrationDraft.correlationFields
            : [];
          const normalized = Array.from(new Set(
            fields
              .map((entry) => String(entry || '').trim().slice(0, 64))
              .filter((entry) => INTEGRATION_CORRELATION_ALLOWED_FIELDS.has(entry)),
          )).slice(0, 12);
          return normalized.length > 0 ? normalized : DEFAULT_INTEGRATION_CORRELATION_FIELDS;
        })(),
      };

      const snapshot = await updateOrganizationIntegrationSettings(selectedOrganizationId, nextSettings);
      setIntegrations(snapshot.settings);
      setIntegrationDraft(snapshot.settings);
      setLastIntegrationUpdatedAt(snapshot.updatedAt || new Date().toISOString());
      toast.success('Monitoring/SIEM integrations saved.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save integration settings.'));
    } finally {
      setIsIntegrationSaving(false);
    }
  }, [canEditAdminIntegrations, integrationDraft, selectedOrganizationId]);

  const handleRunAdminIntegrationDeliveryTest = useCallback(async (providerKey: OrganizationIntegrationProviderKey) => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminIntegrations) {
      toast.error('Only owner/admin can run integration test deliveries from Admin Console.');
      return;
    }
    const provider = integrationDraft.providers[providerKey] || DEFAULT_INTEGRATION_SETTINGS.providers[providerKey];
    const endpoint = String(provider.endpoint || '').trim() || String(integrationDraft.webhookUrl || '').trim();
    if (!endpoint) {
      toast.error('Configure endpoint first, then run test.');
      return;
    }
    try {
      setIntegrationTestProviderKey(providerKey);
      const result = await runOrganizationIntegrationDeliveryTest(selectedOrganizationId, {
        provider: providerKey,
        endpoint,
        status: 'delivered',
      });
      setIntegrations(result.settings);
      setIntegrationDraft(result.settings);
      setLastIntegrationUpdatedAt(result.updatedAt || new Date().toISOString());
      toast.success(`${INTEGRATION_PROVIDER_LABELS[providerKey]} test delivery completed.`);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to run integration test delivery.'));
    } finally {
      setIntegrationTestProviderKey('');
    }
  }, [canEditAdminIntegrations, integrationDraft.providers, integrationDraft.webhookUrl, selectedOrganizationId]);

  const handleReplayAdminIntegrationDelivery = useCallback(async (deliveryId: string) => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminIntegrations) {
      toast.error('Only owner/admin can replay failed deliveries from Admin Console.');
      return;
    }
    const safeDeliveryId = String(deliveryId || '').trim();
    if (!safeDeliveryId) return;
    try {
      setIntegrationReplayDeliveryId(safeDeliveryId);
      const result = await replayOrganizationIntegrationDelivery(selectedOrganizationId, safeDeliveryId, {
        status: 'replayed',
      });
      setIntegrations(result.settings);
      setIntegrationDraft(result.settings);
      setLastIntegrationUpdatedAt(result.updatedAt || new Date().toISOString());
      if (result.delivery?.status === 'failed') {
        toast.error('Delivery replay failed.');
      } else {
        toast.success('Delivery replay completed.');
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to replay failed delivery.'));
    } finally {
      setIntegrationReplayDeliveryId('');
    }
  }, [canEditAdminIntegrations, selectedOrganizationId]);

  const handleProcessAdminIntegrationQueue = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminIntegrations) {
      toast.error('Only owner/admin can process delivery queue from Admin Console.');
      return;
    }
    try {
      setIsIntegrationQueueProcessing(true);
      const result = await processOrganizationIntegrationDeliveryQueue(selectedOrganizationId, {
        limit: 10,
        mode: 'live',
      });
      setIntegrations(result.settings);
      setIntegrationDraft(result.settings);
      setLastIntegrationUpdatedAt(result.updatedAt || new Date().toISOString());
      if (result.processedCount === 0) {
        toast.info('No due queue entries found.');
      } else if (result.failedCount > 0 && result.deliveredCount === 0) {
        toast.warning(`Processed ${result.processedCount}, failed ${result.failedCount}, requeued ${result.requeuedCount}.`);
      } else {
        toast.success(`Processed ${result.processedCount}, delivered ${result.deliveredCount}, queue depth ${result.queueDepth}.`);
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to process integration queue.'));
    } finally {
      setIsIntegrationQueueProcessing(false);
    }
  }, [canEditAdminIntegrations, selectedOrganizationId]);

  const handleToggleDelegatedPersona = useCallback(async (memberId: string, persona: AdminDelegatedPersona) => {
    if (!selectedOrganizationId) return;
    if (!canManageDelegatedPersonas) {
      toast.error('Delegated persona update requires owner/admin or identity-admin scope.');
      return;
    }
    const safeMemberId = String(memberId || '').trim();
    if (!safeMemberId) return;
    const current = delegatedPersonaAssignments[safeMemberId] || [];
    const next = current.includes(persona)
      ? current.filter((entry) => entry !== persona)
      : [...current, persona];
    const previousState = delegatedPersonaAssignments;
    const previousCapabilitiesByMember = delegatedAdminCapabilitiesByMember;
    const previousCapabilitySourcesByMember = delegatedAdminCapabilitySourcesByMember;
    setDelegatedPersonaAssignments((prev) => ({
      ...prev,
      [safeMemberId]: next,
    }));
    try {
      setIsDelegatedPersonaSavingMemberId(safeMemberId);
      const result = await updateAdminDelegatedPersonaAssignment(selectedOrganizationId, safeMemberId, next);
      setDelegatedPersonaAssignments((prev) => ({
        ...prev,
        [safeMemberId]: result.personas,
      }));
      setDelegatedAdminCapabilitiesByMember((prev) => ({
        ...prev,
        [safeMemberId]: result.adminCapabilities,
      }));
      setDelegatedAdminCapabilitySourcesByMember((prev) => ({
        ...prev,
        [safeMemberId]: result.adminCapabilitySources || {},
      }));
      if (selectedOrganization?.memberId === safeMemberId) {
        void refreshAdminData(selectedOrganizationId);
      }
      toast.success('Delegated persona assignment updated.');
    } catch (error: unknown) {
      setDelegatedPersonaAssignments(previousState);
      setDelegatedAdminCapabilitiesByMember(previousCapabilitiesByMember);
      setDelegatedAdminCapabilitySourcesByMember(previousCapabilitySourcesByMember);
      toast.error(getApiErrorMessage(error, 'Unable to update delegated persona assignment.'));
    } finally {
      setIsDelegatedPersonaSavingMemberId('');
    }
  }, [
    canManageDelegatedPersonas,
    delegatedAdminCapabilitySourcesByMember,
    delegatedAdminCapabilitiesByMember,
    delegatedPersonaAssignments,
    refreshAdminData,
    selectedOrganization?.memberId,
    selectedOrganizationId,
  ]);

  const handleUpsertDelegatedPersonaTemplate = useCallback(async (
    templateIdInput: string,
    payload: {
      name: string;
      description: string;
      personas: AdminDelegatedPersona[];
    },
  ) => {
    if (!selectedOrganizationId) return false;
    if (!canManageDelegatedPersonas) {
      toast.error('Delegated persona templates require owner/admin or identity-admin scope.');
      return false;
    }
    const normalizedTemplateId = normalizeAdminTemplateIdInput(templateIdInput || payload.name || '');
    if (!normalizedTemplateId) {
      toast.error('Template id or name is required.');
      return false;
    }
    if (!String(payload.name || '').trim()) {
      toast.error('Template name is required.');
      return false;
    }
    if (!Array.isArray(payload.personas) || payload.personas.length < 1) {
      toast.error('Select at least one delegated persona for template.');
      return false;
    }
    try {
      setIsDelegatedPersonaTemplateSaving(true);
      const result = await upsertAdminDelegatedPersonaTemplate(selectedOrganizationId, normalizedTemplateId, payload);
      setDelegatedPersonaTemplates((prev) => {
        const next = [result.template, ...prev.filter((row) => row.id !== result.template.id)];
        return next.sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')));
      });
      toast.success('Delegated persona template saved.');
      return true;
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save delegated persona template.'));
      return false;
    } finally {
      setIsDelegatedPersonaTemplateSaving(false);
    }
  }, [canManageDelegatedPersonas, selectedOrganizationId]);

  const handleDeleteDelegatedPersonaTemplate = useCallback(async (templateId: string) => {
    if (!selectedOrganizationId) return false;
    if (!canManageDelegatedPersonas) {
      toast.error('Delegated persona template delete requires owner/admin or identity-admin scope.');
      return false;
    }
    const safeTemplateId = normalizeAdminTemplateIdInput(templateId);
    if (!safeTemplateId) return false;
    try {
      setIsDelegatedPersonaTemplateDeletingId(safeTemplateId);
      const result = await deleteAdminDelegatedPersonaTemplate(selectedOrganizationId, safeTemplateId);
      if (!result.deleted) {
        toast.error('Template delete did not complete.');
        return false;
      }
      setDelegatedPersonaTemplates((prev) => prev.filter((row) => row.id !== safeTemplateId));
      toast.success('Delegated persona template deleted.');
      return true;
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to delete delegated persona template.'));
      return false;
    } finally {
      setIsDelegatedPersonaTemplateDeletingId('');
    }
  }, [canManageDelegatedPersonas, selectedOrganizationId]);

  const handleApplyDelegatedPersonaTemplate = useCallback(async (memberId: string, templateId: string) => {
    if (!selectedOrganizationId) return false;
    if (!canManageDelegatedPersonas) {
      toast.error('Applying delegated persona template requires owner/admin or identity-admin scope.');
      return false;
    }
    const safeMemberId = String(memberId || '').trim();
    const safeTemplateId = normalizeAdminTemplateIdInput(templateId);
    if (!safeMemberId || !safeTemplateId) {
      toast.error('Select both member and template.');
      return false;
    }
    const previousAssignments = delegatedPersonaAssignments;
    const previousCapabilities = delegatedAdminCapabilitiesByMember;
    const previousCapabilitySources = delegatedAdminCapabilitySourcesByMember;
    const template = delegatedPersonaTemplates.find((row) => row.id === safeTemplateId) || null;
    if (template) {
      setDelegatedPersonaAssignments((prev) => ({
        ...prev,
        [safeMemberId]: template.personas,
      }));
    }
    try {
      setDelegatedPersonaTemplateApplyKey(`${safeMemberId}:${safeTemplateId}`);
      const result = await applyAdminDelegatedPersonaTemplate(selectedOrganizationId, safeMemberId, safeTemplateId);
      setDelegatedPersonaAssignments((prev) => ({
        ...prev,
        [safeMemberId]: result.personas,
      }));
      setDelegatedAdminCapabilitiesByMember((prev) => ({
        ...prev,
        [safeMemberId]: result.adminCapabilities,
      }));
      setDelegatedAdminCapabilitySourcesByMember((prev) => ({
        ...prev,
        [safeMemberId]: result.adminCapabilitySources || {},
      }));
      if (selectedOrganization?.memberId === safeMemberId) {
        void refreshAdminData(selectedOrganizationId);
      }
      toast.success('Delegated persona template applied.');
      return true;
    } catch (error: unknown) {
      setDelegatedPersonaAssignments(previousAssignments);
      setDelegatedAdminCapabilitiesByMember(previousCapabilities);
      setDelegatedAdminCapabilitySourcesByMember(previousCapabilitySources);
      toast.error(getApiErrorMessage(error, 'Unable to apply delegated persona template.'));
      return false;
    } finally {
      setDelegatedPersonaTemplateApplyKey('');
    }
  }, [
    canManageDelegatedPersonas,
    delegatedAdminCapabilitySourcesByMember,
    delegatedAdminCapabilitiesByMember,
    delegatedPersonaAssignments,
    delegatedPersonaTemplates,
    refreshAdminData,
    selectedOrganization?.memberId,
    selectedOrganizationId,
  ]);

  const handleCreateContinuityPackage = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminContinuity) {
      toast.error('Continuity package create requires owner/admin or continuity-admin scope.');
      return;
    }
    try {
      setIsContinuityPackageCreating(true);
      const created = await createOrganizationContinuityPackage(selectedOrganizationId, {
        policyType: continuityPolicyTypeDraft,
        status: continuityCreateStatusDraft,
      });
      const nextPackages = [
        created,
        ...continuityPackages.filter((row) => row.id !== created.id),
      ];
      setContinuityPackages(nextPackages);
      setContinuityStatusDraftByPackageId((prev) => ({
        ...prev,
        [created.id]: created.status,
      }));
      toast.success('Continuity package created.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to create continuity package.'));
    } finally {
      setIsContinuityPackageCreating(false);
    }
  }, [
    canEditAdminContinuity,
    continuityCreateStatusDraft,
    continuityPackages,
    continuityPolicyTypeDraft,
    selectedOrganizationId,
  ]);

  const handleUpdateContinuityPackageStatus = useCallback(async (packageId: string) => {
    if (!selectedOrganizationId) return;
    if (!canEditAdminContinuity) {
      toast.error('Continuity package update requires owner/admin or continuity-admin scope.');
      return;
    }
    const safePackageId = String(packageId || '').trim();
    if (!safePackageId) return;
    const nextStatus = continuityStatusDraftByPackageId[safePackageId] || 'pending';
    try {
      setContinuityStatusUpdatingPackageId(safePackageId);
      const updated = await updateOrganizationContinuityPackageStatus(selectedOrganizationId, safePackageId, nextStatus);
      setContinuityPackages((prev) => prev.map((row) => (
        row.id === safePackageId
          ? {
            ...row,
            status: updated.status,
            updatedAt: updated.updatedAt || row.updatedAt,
          }
          : row
      )));
      setContinuityStatusDraftByPackageId((prev) => ({
        ...prev,
        [safePackageId]: updated.status,
      }));
      toast.success('Continuity package status updated.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to update continuity package status.'));
    } finally {
      setContinuityStatusUpdatingPackageId('');
    }
  }, [canEditAdminContinuity, continuityStatusDraftByPackageId, selectedOrganizationId]);

  const handleSaveBillingSubscription = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!selectedOrganization || selectedOrganization.role !== 'owner') {
      toast.error('Billing changes require owner role.');
      return;
    }
    try {
      setIsBillingSubscriptionSaving(true);
      const result = await updateAdminBillingSubscription(selectedOrganizationId, billingSubscriptionDraft);
      setBillingState(result);
      setBillingSubscriptionDraft(result.subscription);
      setBillingLifecycleDraft(buildBillingLifecycleDraftFromState(result));
      setBillingLifecycleQuote(null);
      toast.success('Billing subscription updated.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save billing subscription.'));
    } finally {
      setIsBillingSubscriptionSaving(false);
    }
  }, [billingSubscriptionDraft, selectedOrganization, selectedOrganizationId]);

  const handleCreateBillingInvoice = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!selectedOrganization || selectedOrganization.role !== 'owner') {
      toast.error('Invoice issuance requires owner role.');
      return;
    }
    try {
      setIsBillingInvoiceCreating(true);
      const amountDueCents = Math.max(
        billingState.subscription.unitAmountCents,
        billingState.subscription.unitAmountCents * Math.max(1, billingState.seatUsage.occupiedSeats),
      );
      const result = await createAdminBillingInvoice(selectedOrganizationId, {
        amountDueCents,
        status: 'open',
        notes: 'Generated from Admin Console billing workflow',
      });
      setBillingState(result);
      setBillingSubscriptionDraft(result.subscription);
      setBillingLifecycleDraft(buildBillingLifecycleDraftFromState(result));
      setBillingLifecycleQuote(null);
      toast.success('Billing invoice generated.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to create billing invoice.'));
    } finally {
      setIsBillingInvoiceCreating(false);
    }
  }, [billingState.seatUsage.occupiedSeats, billingState.subscription.unitAmountCents, selectedOrganization, selectedOrganizationId]);

  const handleUpdateBillingInvoiceStatus = useCallback(async (invoiceId: string, status: 'paid' | 'void') => {
    if (!selectedOrganizationId) return;
    if (!selectedOrganization || selectedOrganization.role !== 'owner') {
      toast.error('Invoice status update requires owner role.');
      return;
    }
    const safeInvoiceId = String(invoiceId || '').trim();
    if (!safeInvoiceId) return;
    try {
      setBillingInvoiceStatusUpdatingId(safeInvoiceId);
      const result = await updateAdminBillingInvoiceStatus(selectedOrganizationId, safeInvoiceId, status);
      setBillingState(result);
      setBillingSubscriptionDraft(result.subscription);
      setBillingLifecycleDraft(buildBillingLifecycleDraftFromState(result));
      setBillingLifecycleQuote(null);
      toast.success(`Invoice marked ${status}.`);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to update invoice status.'));
    } finally {
      setBillingInvoiceStatusUpdatingId('');
    }
  }, [selectedOrganization, selectedOrganizationId]);

  const handlePreviewBillingReconciliation = useCallback(async (notify = true) => {
    if (!selectedOrganizationId) return;
    if (!canReadBillingTab) {
      if (notify) {
        toast.error('Billing reconciliation preview requires billing scope.');
      }
      return;
    }
    try {
      setIsBillingReconciliationPreviewRefreshing(true);
      const result = await previewAdminBillingReconciliation(selectedOrganizationId);
      setBillingState((prev) => ({
        ...prev,
        reconciliation: result.report,
        reconciliationHistory: result.history,
      }));
      if (notify) {
        toast.success('Billing reconciliation preview refreshed.');
      }
    } catch (error: unknown) {
      if (notify) {
        toast.error(getApiErrorMessage(error, 'Unable to refresh billing reconciliation preview.'));
      }
    } finally {
      setIsBillingReconciliationPreviewRefreshing(false);
    }
  }, [canReadBillingTab, selectedOrganizationId]);

  const handleRunBillingReconciliation = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!selectedOrganization || selectedOrganization.role !== 'owner') {
      toast.error('Billing reconciliation run requires owner role.');
      return;
    }
    try {
      setIsBillingReconciliationRunning(true);
      const result = await runAdminBillingReconciliation(selectedOrganizationId, {
        autoSyncSeatLimit: billingReconAutoSyncSeatLimit,
        autoMarkOverdue: billingReconAutoMarkOverdue,
      });
      setBillingState(result.state);
      setBillingSubscriptionDraft(result.state.subscription);
      setBillingLifecycleDraft(buildBillingLifecycleDraftFromState(result.state));
      setBillingLifecycleQuote(null);
      toast.success('Billing reconciliation run completed.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to run billing reconciliation.'));
    } finally {
      setIsBillingReconciliationRunning(false);
    }
  }, [billingReconAutoMarkOverdue, billingReconAutoSyncSeatLimit, selectedOrganization, selectedOrganizationId]);

  const handlePreviewBillingLifecycle = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!selectedOrganization || selectedOrganization.role !== 'owner') {
      toast.error('Billing lifecycle preview requires owner role.');
      return;
    }
    if (billingLifecycleDraft.actionType === 'refund_invoice' && !billingLifecycleDraft.invoiceId) {
      toast.error('Refund lifecycle preview requires a paid invoice.');
      return;
    }
    try {
      setIsBillingLifecyclePreviewing(true);
      const result = await previewAdminBillingLifecycle(selectedOrganizationId, billingLifecycleDraft);
      setBillingLifecycleQuote(result.quote);
      toast.success('Billing lifecycle quote refreshed.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to preview billing lifecycle change.'));
    } finally {
      setIsBillingLifecyclePreviewing(false);
    }
  }, [billingLifecycleDraft, selectedOrganization, selectedOrganizationId]);

  const handleApplyBillingLifecycle = useCallback(async () => {
    if (!selectedOrganizationId) return;
    if (!selectedOrganization || selectedOrganization.role !== 'owner') {
      toast.error('Billing lifecycle apply requires owner role.');
      return;
    }
    if (billingLifecycleDraft.actionType === 'refund_invoice' && !billingLifecycleDraft.invoiceId) {
      toast.error('Refund lifecycle apply requires a paid invoice.');
      return;
    }
    try {
      setIsBillingLifecycleApplying(true);
      const result = await applyAdminBillingLifecycle(selectedOrganizationId, billingLifecycleDraft);
      setBillingLifecycleQuote(result.quote);
      if (result.state) {
        setBillingState(result.state);
        setBillingSubscriptionDraft(result.state.subscription);
        setBillingLifecycleDraft(buildBillingLifecycleDraftFromState(result.state));
      }
      toast.success(result.quote.providerActionRequired
        ? 'Billing lifecycle recorded. Provider action is still required.'
        : 'Billing lifecycle applied.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to apply billing lifecycle change.'));
    } finally {
      setIsBillingLifecycleApplying(false);
    }
  }, [billingLifecycleDraft, selectedOrganization, selectedOrganizationId]);

  const handleUpdateBillingProviderActionStatus = useCallback(async (
    action: AdminBillingProviderAction,
    status: 'completed' | 'failed',
  ) => {
    if (!selectedOrganizationId) return;
    if (!selectedOrganization || selectedOrganization.role !== 'owner') {
      toast.error('Provider-action status update requires owner role.');
      return;
    }
    const eventId = String(action.eventId || '').trim();
    if (!eventId) return;
    try {
      setBillingProviderActionUpdatingKey(`${eventId}:${status}`);
      const result = await updateAdminBillingProviderActionStatus(selectedOrganizationId, eventId, {
        status,
        provider: action.provider || billingState.providerSync.provider || 'manual_provider',
        note: status === 'completed'
          ? 'Provider action completed from Admin Console.'
          : 'Provider action failed from Admin Console.',
      });
      setBillingState(result.state);
      setBillingSubscriptionDraft(result.state.subscription);
      setBillingLifecycleDraft(buildBillingLifecycleDraftFromState(result.state));
      setBillingLifecycleQuote(null);
      toast.success(status === 'completed'
        ? 'Provider action marked completed.'
        : 'Provider action marked failed.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to update provider-action status.'));
    } finally {
      setBillingProviderActionUpdatingKey('');
    }
  }, [
    billingState.providerSync.provider,
    selectedOrganization,
    selectedOrganizationId,
  ]);

  useEffect(() => {
    setBillingLifecycleQuote(null);
  }, [billingLifecycleDraft]);

  useEffect(() => {
    if (!selectedOrganizationId || activeTab !== 'billing') return;
    if (!canReadBillingTab) return;
    void handlePreviewBillingReconciliation(false);
  }, [activeTab, canReadBillingTab, handlePreviewBillingReconciliation, selectedOrganizationId]);

  useEffect(() => {
    if (!selectedOrganizationId || activeTab !== 'approvals-exceptions') return;
    if (!canUseAdminConsole || readyOrganizationId !== selectedOrganizationId) return;
    void handleRefreshApprovalQueue(false);
  }, [activeTab, canUseAdminConsole, handleRefreshApprovalQueue, readyOrganizationId, selectedOrganizationId]);

  const panelLoadingFallback = <LoadingState workspace title="Opening Admin Console" description="Loading administration tools for this organization." />;
  const activeDataReady = readyOrganizationId === selectedOrganizationId;

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <AdminConsoleShellPanel
        organizations={organizations}
        selectedOrganizationId={selectedOrganizationId}
        roleLabels={ROLE_LABELS}
        isOrganizationsLoading={isOrganizationsLoading}
        isDataLoading={isDataLoading}
        onSelectOrganization={selectOrganization}
        onRefreshOrganizations={() => {
          void refreshOrganizations();
        }}
        onRefreshActiveOrganization={() => {
          if (!selectedOrganizationId) return;
          void refreshAdminData(selectedOrganizationId);
        }}
        visibleAdminTabs={visibleAdminTabs}
        activeTab={activeTab}
        onSelectTab={selectAdminTab}
      />

      {!selectedOrganization && isOrganizationsLoading && !directoryFailed ? panelLoadingFallback : null}
      {!selectedOrganization && directoryFailed ? (
        <WorkspaceLoadError title="Couldn’t load managed organizations" error={directoryFailure} retrying={isOrganizationsLoading} onRetry={refreshOrganizations} />
      ) : null}
      {!selectedOrganization && !isOrganizationsLoading && !directoryFailed ? (
        <section className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
          Select an organization to open Admin Console controls.
        </section>
      ) : null}

      {selectedOrganization && !canUseAdminConsole ? (
        <section className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 text-amber-700" />
            <div>
              <p className="text-sm font-semibold text-amber-700">Admin access is role-protected</p>
              <p className="mt-1 text-sm text-amber-700">
                Current role: <span className="font-semibold">{ROLE_LABELS[selectedOrganization.role]}</span>. Delegated admin role required for this workspace.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {selectedOrganization && canUseAdminConsole && !activeDataReady ? (
        failedOrganizationId === selectedOrganizationId
          ? <WorkspaceLoadError title="Couldn’t load Admin Console" error={contentFailure} retrying={isDataLoading} onRetry={() => refreshAdminData(selectedOrganizationId)} />
          : panelLoadingFallback
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'dashboard' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleDashboardPanel
            selectedOrganizationName={selectedOrganization.name}
            selectedOrganizationRole={selectedOrganization.role}
            roleLabel={ROLE_LABELS[selectedOrganization.role]}
            adminSecurityLevel={adminSecurityLevel}
            adminSecurityLevelLabel={adminSecurityLevelLabel}
            complianceAlerts={complianceAlerts}
            activeIntegrationsCount={activeIntegrationsCount}
            activeDelegatedPersonaLabelText={
              activeDelegatedPersonas.length > 0
                ? activeDelegatedPersonas.map((persona) => ADMIN_PERSONA_LABELS[persona as AdminDelegatedPersona] || persona).join(', ')
                : 'none'
            }
            totalMembers={adminOverview?.members.total ?? memberStats.total}
            pendingInvites={pendingInvites}
            privilegedMembers={privilegedMembers}
            groupsCount={adminOverview?.groups.total ?? groups.length}
            policies={{
              requireMfa: policies.requireMfa,
              requireAdminPasskey: policies.requireAdminPasskey,
              requireStepUpForExport: policies.requireStepUpForExport,
            }}
            identity={{
              ssoEnabled: identity.ssoEnabled,
              ssoProtocol: identity.ssoProtocol,
              scimEnabled: identity.scimEnabled,
              provisioningFailures: identity.provisioningFailures,
            }}
            activeContinuityPackages={activeContinuityPackages}
            breakGlassAccountsCount={identity.breakGlassAccounts.length}
            recentAdminEvents={recentAdminEvents}
            formatDateTime={formatDateTime}
            toShortTargetLabel={toShortTargetLabel}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'members-admin' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleMembersAdminPanel
            privilegedMembers={privilegedMembers}
            delegatedRoleSummary={delegatedRoleSummary}
            memberStats={memberStats}
            members={members}
            roleLabels={ROLE_LABELS}
            delegatedPersonaAssignments={delegatedPersonaAssignments}
            delegatedAdminCapabilitiesByMember={delegatedAdminCapabilitiesByMember}
            delegatedAdminCapabilitySourcesByMember={delegatedAdminCapabilitySourcesByMember}
            delegatedPersonaTemplates={delegatedPersonaTemplates}
            isDelegatedPersonaSavingMemberId={isDelegatedPersonaSavingMemberId}
            isDelegatedPersonaTemplateSaving={isDelegatedPersonaTemplateSaving}
            isDelegatedPersonaTemplateDeletingId={isDelegatedPersonaTemplateDeletingId}
            delegatedPersonaTemplateApplyKey={delegatedPersonaTemplateApplyKey}
            canManageDelegatedPersonas={canManageDelegatedPersonas}
            onToggleDelegatedPersona={(memberId, persona) => {
              void handleToggleDelegatedPersona(memberId, persona);
            }}
            onSaveDelegatedPersonaTemplate={(templateId, payload) => handleUpsertDelegatedPersonaTemplate(templateId, payload)}
            onDeleteDelegatedPersonaTemplate={(templateId) => handleDeleteDelegatedPersonaTemplate(templateId)}
            onApplyDelegatedPersonaTemplate={(memberId, templateId) => handleApplyDelegatedPersonaTemplate(memberId, templateId)}
            adminPersonaOptions={ADMIN_PERSONA_OPTIONS}
            adminPersonaLabels={ADMIN_PERSONA_LABELS}
            adminCapabilityLabels={ADMIN_CAPABILITY_LABELS}
            formatDateTime={formatDateTime}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'groups-admin' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleGroupsAdminPanel
            groups={groups}
            formatDateTime={formatDateTime}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'policies' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsolePoliciesPanel
            canEditAdminPolicies={canEditAdminPolicies}
            isPolicySaving={isPolicySaving}
            selectedOrganizationId={selectedOrganizationId}
            onSavePolicyControls={() => {
              void handleSaveAdminPolicies();
            }}
            lastPolicyUpdatedAt={lastPolicyUpdatedAt}
            formatDateTime={formatDateTime}
            enabledPolicyCount={enabledPolicyCount}
            disabledPolicyCount={disabledPolicyCount}
            policyBinaryCount={policyBinaryStates.length}
            sessionTimeoutMinutes={policies.sessionTimeoutMinutes}
            policyHardeningState={policyHardeningState}
            policyDraft={policyDraft}
            setPolicyDraft={setPolicyDraft}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'approvals-exceptions' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleApprovalsPanel
            canDecideApprovals={canDecideAdminApprovals}
            canEditApprovalMatrix={canEditAdminApprovalMatrix}
            selectedOrganizationId={selectedOrganizationId}
            isApprovalQueueLoading={isApprovalQueueLoading}
            isApprovalConfigSaving={isApprovalConfigSaving}
            approvalConfig={approvalConfig}
            onApprovalConfigChange={setApprovalConfig}
            approvalMatrixDraft={approvalMatrixDraft}
            onApprovalMatrixDraftChange={setApprovalMatrixDraft}
            approvalQueue={approvalQueue}
            approvalQueueStats={approvalQueueStats}
            onRefreshApprovalQueue={() => {
              void handleRefreshApprovalQueue();
            }}
            onRefreshApprovalConfig={() => {
              void handleRefreshApprovalConfig();
            }}
            onSaveApprovalConfig={() => {
              void handleSaveApprovalConfig();
            }}
            approvalDecisionKey={approvalDecisionQueueKey}
            onApprovalDecision={(entry, decision, reason) => {
              void handleApprovalDecision(entry, decision, reason);
            }}
            formatDateTime={formatDateTime}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'identity-integrations' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleIdentityIntegrationsPanel
            canEditAdminIdentity={canEditAdminIdentity}
            selectedOrganizationId={selectedOrganizationId}
            isIdentitySaving={isIdentitySaving}
            lastIdentityUpdatedAt={lastIdentityUpdatedAt}
            formatDateTime={formatDateTime}
            identity={identity}
            identityReadinessLabel={identityReadinessLabel}
            identityControlScore={identityControlScore}
            identityDraft={identityDraft}
            setIdentityDraft={setIdentityDraft}
            identityProviderTestEndpoint={identityProviderTestEndpoint}
            setIdentityProviderTestEndpoint={setIdentityProviderTestEndpoint}
            scimSyncRuntimeAuthHeader={scimSyncRuntimeAuthHeader}
            setScimSyncRuntimeAuthHeader={setScimSyncRuntimeAuthHeader}
            onSaveIdentity={() => {
              void handleSaveAdminIdentity();
            }}
            onScimSyncNow={() => {
              void handleScimSyncNow();
            }}
            isScimSyncing={isScimSyncing}
            onIdentityProviderConnectivityTest={() => {
              void handleIdentityProviderConnectivityTest();
            }}
            isIdentityProviderTesting={isIdentityProviderTesting}
            lastScimSyncResult={lastScimSyncResult}
            identityProviderTestResult={identityProviderTestResult}
            lifecycleStateSummary={lifecycleStateSummary}
            identityDomainDraft={identityDomainDraft}
            setIdentityDomainDraft={setIdentityDomainDraft}
            onAddIdentityDomain={handleAddIdentityDomain}
            onRemoveIdentityDomain={handleRemoveIdentityDomain}
            identityBreakGlassDraft={identityBreakGlassDraft}
            setIdentityBreakGlassDraft={setIdentityBreakGlassDraft}
            onAddBreakGlassAccount={handleAddBreakGlassAccount}
            onRemoveBreakGlassAccount={handleRemoveBreakGlassAccount}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'audit-logs' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleAuditLogsPanel
            reportReadinessLabel={reportReadinessLabel}
            activeIntegrationsCount={activeIntegrationsCount}
            complianceAlerts={complianceAlerts}
            auditInsights={auditInsights}
            recentAdminEvents={recentAdminEvents}
            activityEvents={activityEvents}
            formatDateTime={formatDateTime}
            toShortTargetLabel={toShortTargetLabel}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'recovery-continuity' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleRecoveryContinuityPanel
            continuityReadinessLabel={continuityReadinessLabel}
            breakGlassAccounts={identity.breakGlassAccounts}
            continuityInsights={continuityInsights}
            continuityPolicyTypeDraft={continuityPolicyTypeDraft}
            setContinuityPolicyTypeDraft={(value) => {
              setContinuityPolicyTypeDraft(value as (typeof CONTINUITY_POLICY_TYPE_OPTIONS)[number]);
            }}
            continuityCreateStatusDraft={continuityCreateStatusDraft}
            setContinuityCreateStatusDraft={setContinuityCreateStatusDraft}
            continuityPolicyTypeOptions={CONTINUITY_POLICY_TYPE_OPTIONS}
            continuityStatusOptions={CONTINUITY_STATUS_OPTIONS}
            canEditAdminContinuity={canEditAdminContinuity}
            isContinuityPackageCreating={isContinuityPackageCreating}
            onCreateContinuityPackage={() => {
              void handleCreateContinuityPackage();
            }}
            continuityPackages={continuityPackages}
            formatDateTime={formatDateTime}
            continuityStatusDraftByPackageId={continuityStatusDraftByPackageId}
            setContinuityStatusDraftByPackageId={setContinuityStatusDraftByPackageId}
            continuityStatusUpdatingPackageId={continuityStatusUpdatingPackageId}
            onUpdateContinuityPackageStatus={(packageId) => {
              void handleUpdateContinuityPackageStatus(packageId);
            }}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'billing' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleBillingPanel
            selectedOrganizationRole={selectedOrganization.role}
            billingHealthLabel={billingHealthLabel}
            billingInsights={billingInsights}
            billingState={billingState}
            billingSubscriptionDraft={billingSubscriptionDraft}
            setBillingSubscriptionDraft={setBillingSubscriptionDraft}
            billingPlanOptions={BILLING_PLAN_OPTIONS}
            formatDateTime={formatDateTime}
            formatCurrencyCents={formatCurrencyCents}
            onSaveBillingSubscription={() => {
              void handleSaveBillingSubscription();
            }}
            isBillingSubscriptionSaving={isBillingSubscriptionSaving}
            onCreateBillingInvoice={() => {
              void handleCreateBillingInvoice();
            }}
            isBillingInvoiceCreating={isBillingInvoiceCreating}
            onUpdateBillingInvoiceStatus={(invoiceId, status) => {
              void handleUpdateBillingInvoiceStatus(invoiceId, status);
            }}
            billingInvoiceStatusUpdatingId={billingInvoiceStatusUpdatingId}
            billingReconciliationStatusTone={billingReconciliationStatusTone}
            billingReconAutoSyncSeatLimit={billingReconAutoSyncSeatLimit}
            onBillingReconAutoSyncSeatLimitChange={setBillingReconAutoSyncSeatLimit}
            billingReconAutoMarkOverdue={billingReconAutoMarkOverdue}
            onBillingReconAutoMarkOverdueChange={setBillingReconAutoMarkOverdue}
            onPreviewBillingReconciliation={() => {
              void handlePreviewBillingReconciliation();
            }}
            isBillingReconciliationPreviewRefreshing={isBillingReconciliationPreviewRefreshing}
            onRunBillingReconciliation={() => {
              void handleRunBillingReconciliation();
            }}
            isBillingReconciliationRunning={isBillingReconciliationRunning}
            billingLifecycleDraft={billingLifecycleDraft}
            setBillingLifecycleDraft={setBillingLifecycleDraft}
            billingLifecycleQuote={billingLifecycleQuote}
            onPreviewBillingLifecycle={() => {
              void handlePreviewBillingLifecycle();
            }}
            isBillingLifecyclePreviewing={isBillingLifecyclePreviewing}
            onApplyBillingLifecycle={() => {
              void handleApplyBillingLifecycle();
            }}
            isBillingLifecycleApplying={isBillingLifecycleApplying}
            billingProviderActions={billingProviderActions}
            billingProviderActionUpdatingKey={billingProviderActionUpdatingKey}
            onUpdateBillingProviderActionStatus={(action, status) => {
              void handleUpdateBillingProviderActionStatus(action, status);
            }}
          />
        </Suspense>
      ) : null}

      {selectedOrganization && canUseAdminConsole && activeDataReady && activeTab === 'integrations' ? (
        <Suspense fallback={panelLoadingFallback}>
          <AdminConsoleIntegrationsPanel
            canEditAdminIntegrations={canEditAdminIntegrations}
            monitoringReadinessLabel={monitoringReadinessLabel}
            onSaveIntegrations={() => {
              void handleSaveAdminIntegrations();
            }}
            isIntegrationSaving={isIntegrationSaving}
            selectedOrganizationId={selectedOrganizationId}
            lastIntegrationUpdatedAt={lastIntegrationUpdatedAt}
            formatDateTime={formatDateTime}
            integrationInsights={integrationInsights}
            integrationDraft={integrationDraft}
            setIntegrationDraft={setIntegrationDraft}
            integrationEntries={integrationEntries}
            integrationProviderLabels={INTEGRATION_PROVIDER_LABELS}
            onRunIntegrationDeliveryTest={(providerKey) => {
              void handleRunAdminIntegrationDeliveryTest(providerKey);
            }}
            integrationTestProviderKey={integrationTestProviderKey}
            onIntegrationEndpointChange={handleAdminIntegrationEndpointChange}
            onIntegrationProviderToggle={handleAdminIntegrationProviderToggle}
            onIntegrationRetryFieldChange={handleAdminIntegrationRetryFieldChange}
            onIntegrationRetentionFieldChange={handleAdminIntegrationRetentionFieldChange}
            onProcessIntegrationQueue={() => {
              void handleProcessAdminIntegrationQueue();
            }}
            isIntegrationQueueProcessing={isIntegrationQueueProcessing}
            failedIntegrationDeliveries={failedIntegrationDeliveries}
            onReplayIntegrationDelivery={(deliveryId) => {
              void handleReplayAdminIntegrationDelivery(deliveryId);
            }}
            integrationReplayDeliveryId={integrationReplayDeliveryId}
          />
        </Suspense>
      ) : null}

      {isDataLoading ? (
        <section className="rounded-2xl border border-border bg-background/30 p-4 text-xs text-muted-foreground">
          Syncing admin console data...
        </section>
      ) : null}

      <section className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-xs text-emerald-700">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4" />
          Admin Console is separated from Organization workspace and aligned to Admin whitepaper domains.
        </div>
      </section>
    </div>
  );
}
