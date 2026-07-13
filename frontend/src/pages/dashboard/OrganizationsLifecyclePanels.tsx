import { Suspense, lazy } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import {
  type OrganizationIntegrationDeliveryEvent,
  type OrganizationContinuityPackageStatus,
  type OrganizationIntegrationProviderKey,
  type OrganizationIntegrationProviderStatus,
  type OrganizationIntegrationProviderPreset,
  type OrganizationIntegrationProviderObservability,
  type OrganizationIntegrationProviderOnboardingContract,
  type OrganizationIntegrationTransport,
  type OrganizationIntegrationAuthType,
  type OrganizationIntegrationSigningMode,
} from '@/lib/organizationApi';

type ContinuityPackageEntry = {
  id: string;
  packageCiphertext: string;
  policyType: string;
  status: string;
  updatedAt: string | null;
};

type IntegrationProviderCard = {
  key: OrganizationIntegrationProviderKey;
  label: string;
  state: {
    enabled: boolean;
    endpoint: string;
    status: OrganizationIntegrationProviderStatus;
    presetId: string;
    transport: OrganizationIntegrationTransport;
    authType: OrganizationIntegrationAuthType;
    timeoutMs: number;
    batchSize: number;
    payloadLimitKb: number;
    signingMode: OrganizationIntegrationSigningMode;
    signatureVersion: number;
    signingKeyId: string;
    signingConfigured: boolean;
    signingSecretHint: string;
    signingAutoRotateEnabled: boolean;
    signingRotateEveryDays: number;
    signingLastRotatedAt: string;
    authConfigured: boolean;
    authSecretHint: string;
  };
  presets: OrganizationIntegrationProviderPreset[];
  observability: OrganizationIntegrationProviderObservability;
};

type LifecycleTabTarget =
  | 'business-continuity'
  | 'identity'
  | 'integrations'
  | 'overview'
  | 'policies'
  | 'settings';

export type OrganizationsLifecyclePanelsProps = {
  activeContinuityPackages: unknown[];
  activeFocus: string | null;
  activeOwnersCount: number;
  activeTab: string;
  canLeaveCurrentOrganization: boolean;
  canManageContinuityPackages: boolean;
  canManageIntegrationSettings: boolean;
  canManageOrganizationSettings: boolean;
  CONTINUITY_POLICY_TYPES: readonly string[];
  CONTINUITY_STATUS_OPTIONS: readonly OrganizationContinuityPackageStatus[];
  continuityAccessBlocked: boolean;
  continuityCiphertextDraft: string;
  continuityIncludeArchived: boolean;
  continuityPolicyTypeDraft: string;
  continuityRiskLabel: string;
  continuityStatusBusyKey: string | null;
  deleteOrgConfirmText: string;
  enabledIntegrationCount: number;
  focusedContinuityPackages: ContinuityPackageEntry[];
  focusedIntegrationProviderCards: IntegrationProviderCard[];
  integrationDeliveryLogEntries: OrganizationIntegrationDeliveryEvent[];
  formatDateTime: (value: string | null) => string;
  formatIntegrationStatus: (status: OrganizationIntegrationProviderStatus) => string;
  handleBootstrapWorkspace: () => Promise<void> | void;
  handleConfigureIntegration: (key: OrganizationIntegrationProviderKey) => Promise<void> | void;
  handleReplayIntegrationDelivery: (deliveryId: string) => Promise<void> | void;
  handleProcessIntegrationDeliveryQueue: () => Promise<void> | void;
  handleCopyCurrentViewLink: () => Promise<void> | void;
  handleCreateContinuityPackage: () => Promise<unknown> | void;
  handleDeleteOrganization: () => Promise<void> | void;
  handleLeaveOrganization: () => Promise<void> | void;
  handleIntegrationEndpointChange: (key: OrganizationIntegrationProviderKey, value: string) => void;
  handleApplyIntegrationProviderPreset: (key: OrganizationIntegrationProviderKey, presetId: string) => void;
  handleOpenIntegrationOnboardingContract: (key: OrganizationIntegrationProviderKey) => Promise<void> | void;
  handleRefreshIntegrationOnboardingContract: (key: OrganizationIntegrationProviderKey) => Promise<void> | void;
  handleSaveIntegrationSettings: () => Promise<void> | void;
  handleIntegrationRetryPolicyChange: (
    field: 'retryEnabled' | 'retryBaseDelaySeconds' | 'retryMaxDelaySeconds' | 'retryMaxAttempts',
    value: boolean | number,
  ) => void;
  handleIntegrationCorrelationFieldsChange: (fields: string[]) => void;
  handleIntegrationSigningPolicyChange: (
    key: OrganizationIntegrationProviderKey,
    field: 'signingMode' | 'signingAutoRotateEnabled' | 'signingRotateEveryDays',
    value: OrganizationIntegrationSigningMode | boolean | number,
  ) => void;
  handleToggleIntegrationProvider: (key: OrganizationIntegrationProviderKey, enabled: boolean) => void;
  handleUpdateContinuityPackageStatus: (id: string, status: OrganizationContinuityPackageStatus) => Promise<unknown> | void;
  integrationOnboardingContracts: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderOnboardingContract | null>;
  integrationOnboardingFocusProvider: OrganizationIntegrationProviderKey | '';
  integrationOnboardingLoadingKey: OrganizationIntegrationProviderKey | '';
  integrationSecretHintDraft: string;
  integrationSettings: {
    failedDeliveries: number;
    lastSuccessfulExportAt: string | null;
    serviceAccountKeyStatus: string;
    retryEnabled: boolean;
    retryBaseDelaySeconds: number;
    retryMaxDelaySeconds: number;
    retryMaxAttempts: number;
    correlationFields: string[];
  };
  integrationWebhookDraft: string;
  isBootstrappingWorkspace: boolean;
  isContinuityActionBusy: boolean;
  isContinuityLoading: boolean;
  isDeletingOrg: boolean;
  isIntegrationLoading: boolean;
  isIntegrationSaving: boolean;
  isIntegrationQueueProcessing: boolean;
  isLeavingOrganization: boolean;
  integrationReplayDeliveryId: string;
  integrationQueueDepth: number;
  integrationDueQueueCount: number;
  integrationTestProviderKey: OrganizationIntegrationProviderKey | '';
  lastContinuityUpdatedAt: string | null;
  lastIntegrationUpdatedAt: string | null;
  lastOffboardVaultIds: string[];
  leaveOrgConfirmText: string;
  navigateToTab: (tab: LifecycleTabTarget, focus?: string) => void;
  ownerLeaveBlocked: boolean;
  pendingApprovalsCount: number;
  pendingContinuityPackages: unknown[];
  policyDraft: {
    requireStepUpForExport: boolean;
  };
  privilegedMembersCount: number;
  refreshContinuityPackages: (organizationId: string, includeArchived: boolean) => Promise<void> | void;
  selectedOrganization: {
    name?: string | null;
    slug?: string | null;
  } | null;
  selectedOrganizationId: string;
  setContinuityCiphertextDraft: (value: string) => void;
  setContinuityIncludeArchived: (value: boolean) => void;
  setContinuityPolicyTypeDraft: (value: string) => void;
  setDeleteOrgConfirmText: (value: string) => void;
  handleCloseIntegrationOnboardingContract: () => void;
  setLeaveOrgConfirmText: (value: string) => void;
  setIntegrationSecretHintDraft: (value: string) => void;
  setIntegrationWebhookDraft: (value: string) => void;
};

const OrganizationsLifecycleIntegrationsPanel = lazy(() =>
  import('@/components/workspace/OrganizationsLifecycleIntegrationsPanel').then((module) => ({
    default: module.OrganizationsLifecycleIntegrationsPanel,
  })),
);

export default function OrganizationsLifecyclePanels(props: OrganizationsLifecyclePanelsProps) {
  const {
    activeTab,
    activeFocus,
    handleCopyCurrentViewLink,
    navigateToTab,
    activeOwnersCount,
    canLeaveCurrentOrganization,
    privilegedMembersCount,
    activeContinuityPackages,
    pendingContinuityPackages,
    continuityRiskLabel,
    refreshContinuityPackages,
    selectedOrganizationId,
    continuityIncludeArchived,
    isContinuityLoading,
    setContinuityIncludeArchived,
    lastContinuityUpdatedAt,
    focusedContinuityPackages,
    continuityPolicyTypeDraft,
    setContinuityPolicyTypeDraft,
    CONTINUITY_POLICY_TYPES,
    handleCreateContinuityPackage,
    isContinuityActionBusy,
    canManageContinuityPackages,
    canManageOrganizationSettings,
    continuityCiphertextDraft,
    setContinuityCiphertextDraft,
    continuityAccessBlocked,
    CONTINUITY_STATUS_OPTIONS,
    handleUpdateContinuityPackageStatus,
    continuityStatusBusyKey,
    lastOffboardVaultIds,
    formatDateTime,
    selectedOrganization,
    handleBootstrapWorkspace,
    isBootstrappingWorkspace,
    pendingApprovalsCount,
    policyDraft,
    deleteOrgConfirmText,
    setDeleteOrgConfirmText,
    handleDeleteOrganization,
    isDeletingOrg,
    leaveOrgConfirmText,
    setLeaveOrgConfirmText,
    handleLeaveOrganization,
    isLeavingOrganization,
    ownerLeaveBlocked,
  } = props;

  return (
    <>
            {activeTab === 'business-continuity' ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-300">Filter Shortcuts (This Page)</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
                      onClick={() => {
                        void handleCopyCurrentViewLink();
                      }}
                    >
                      Copy view link
                    </Button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigateToTab('business-continuity', 'active')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'business-continuity' && activeFocus === 'active'
                          ? 'border-orange-400/60 bg-orange-500/15 text-orange-100'
                          : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                      }`}
                    >
                      Active
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('business-continuity', 'pending')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'business-continuity' && activeFocus === 'pending'
                          ? 'border-orange-400/60 bg-orange-500/15 text-orange-100'
                          : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                      }`}
                    >
                      Pending
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('business-continuity', 'archived')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'business-continuity' && activeFocus === 'archived'
                          ? 'border-orange-400/60 bg-orange-500/15 text-orange-100'
                          : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                      }`}
                    >
                      Archived
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('business-continuity')}
                      className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        activeTab === 'business-continuity' && !activeFocus
                          ? 'border-orange-400/60 bg-orange-500/15 text-orange-100'
                          : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
                      }`}
                    >
                      All Packages
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-4">
                  <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-100">
                    <p className="uppercase tracking-[0.12em] opacity-80">Owners</p>
                    <p className="mt-2 text-sm font-semibold text-white">
                      {activeOwnersCount}
                    </p>
                  </div>
                  <div className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-3 text-xs text-violet-100">
                    <p className="uppercase tracking-[0.12em] opacity-80">Recovery Admin Surface</p>
                    <p className="mt-2 text-sm font-semibold text-white">
                      {privilegedMembersCount}
                    </p>
                  </div>
                  <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-100">
                    <p className="uppercase tracking-[0.12em] opacity-80">Active Packages</p>
                    <p className="mt-2 text-sm font-semibold text-white">
                      {activeContinuityPackages.length}
                    </p>
                    <p className="mt-1 text-[11px] text-cyan-100/80">Pending: {pendingContinuityPackages.length}</p>
                  </div>
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-100">
                    <p className="uppercase tracking-[0.12em] opacity-80">Continuity Risk</p>
                    <p className="mt-2 text-sm font-semibold text-white">
                      {continuityRiskLabel}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                    onClick={() => void refreshContinuityPackages(selectedOrganizationId, continuityIncludeArchived)}
                    disabled={isContinuityLoading}
                  >
                    {isContinuityLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                    Refresh Continuity Packages
                  </Button>
                  <label className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-xs text-slate-300">
                    Include archived
                    <Switch
                      checked={continuityIncludeArchived}
                      onCheckedChange={(checked) => setContinuityIncludeArchived(checked)}
                    />
                  </label>
                  {lastContinuityUpdatedAt ? (
                    <p className="text-xs text-slate-400">Last updated: {formatDateTime(lastContinuityUpdatedAt)}</p>
                  ) : null}
                </div>
                {activeFocus ? (
                  <div className="inline-flex items-center gap-2 rounded-lg border border-orange-500/30 bg-orange-500/10 px-3 py-2 text-xs text-orange-100">
                    Filter: {activeFocus} ({focusedContinuityPackages.length})
                    <button type="button" className="underline underline-offset-2" onClick={() => navigateToTab('business-continuity')}>
                      Clear
                    </button>
                  </div>
                ) : null}

                <div className="grid gap-4 xl:grid-cols-2">
                  <div className="rounded-xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/50 p-4 space-y-3 shadow-[0_10px_24px_rgba(2,6,23,0.22)]">
                    <p className="text-sm font-semibold text-white">Create Continuity Package</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <select
                        value={continuityPolicyTypeDraft}
                        onChange={(event) => setContinuityPolicyTypeDraft(event.target.value)}
                        className="h-10 rounded-md border border-white/10 bg-slate-950/60 px-3 text-sm text-slate-200"
                      >
                        {CONTINUITY_POLICY_TYPES.map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        className="bg-cyan-500 text-black hover:bg-cyan-400"
                        onClick={() => void handleCreateContinuityPackage()}
                        disabled={isContinuityActionBusy || !selectedOrganizationId || !canManageContinuityPackages}
                      >
                        {isContinuityActionBusy ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                        Save Continuity Package
                      </Button>
                    </div>
                    <Textarea
                      value={continuityCiphertextDraft}
                      onChange={(event) => setContinuityCiphertextDraft(event.target.value)}
                      placeholder="Encrypted continuity payload (optional). Leave empty to use fallback encrypted bootstrap envelope."
                      className="min-h-[120px] border-white/10 bg-slate-950/70 text-sm text-slate-200"
                    />
                    <p className="text-xs text-slate-400">
                      Continuity actions are step-up protected. Use owner/admin role for package updates.
                    </p>
                    {!canManageContinuityPackages ? (
                      <p className="text-xs text-amber-300">Current role is read-only for continuity package changes.</p>
                    ) : null}
                  </div>

                  <div className="rounded-xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/50 p-4 space-y-3 shadow-[0_10px_24px_rgba(2,6,23,0.22)]">
                    <p className="text-sm font-semibold text-white">Continuity Packages</p>
                    {continuityAccessBlocked ? (
                      <p className="text-sm text-amber-300">Manager/Admin/Owner role required for continuity visibility.</p>
                    ) : focusedContinuityPackages.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-white/15 bg-black/20 p-4">
                        <p className="text-sm font-semibold text-white">No continuity packages yet.</p>
                        <p className="mt-1 text-xs text-slate-400">Create the first encrypted continuity package for organization recovery readiness.</p>
                        <div className="mt-3 flex flex-wrap gap-2">
                          <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={() => void handleCreateContinuityPackage()} disabled={isContinuityActionBusy || !selectedOrganizationId || !canManageContinuityPackages}>
                            {isContinuityActionBusy ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                            Create Package
                          </Button>
                          <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => navigateToTab('identity')}>
                            Review Recovery Admins
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {focusedContinuityPackages.map((entry) => (
                          <div key={entry.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-semibold text-white">{entry.policyType}</p>
                              <span className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-[11px] uppercase tracking-[0.12em] text-cyan-200">
                                {entry.status}
                              </span>
                            </div>
                            <p className="mt-1 text-xs text-slate-400 break-all">
                              id:{entry.id} | ciphertext:{entry.packageCiphertext.length} chars | updated:{formatDateTime(entry.updatedAt)}
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              {CONTINUITY_STATUS_OPTIONS.filter((status) => status !== entry.status).map((status) => {
                                const busyKey = `${entry.id}:${status}`;
                                return (
                                  <Button
                                    key={status}
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                                    onClick={() => void handleUpdateContinuityPackageStatus(entry.id, status)}
                                    disabled={continuityStatusBusyKey === busyKey || !selectedOrganizationId || !canManageContinuityPackages}
                                  >
                                    {continuityStatusBusyKey === busyKey ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                                    Mark {status}
                                  </Button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300 space-y-2">
                  <p className="font-semibold text-white">Continuity Notes</p>
                  <p>Use at least two active owners for lockout safety.</p>
                  <p>After offboarding, rotate affected vault keys and regrant active members.</p>
                  {lastOffboardVaultIds.length > 0 ? (
                    <p className="text-xs text-amber-200 break-all">
                      Last rotation-required vaults: {lastOffboardVaultIds.join(', ')}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {activeTab === 'integrations' ? (
              <Suspense fallback={<p className="text-xs text-slate-400">Loading integrations workspace...</p>}>
                <OrganizationsLifecycleIntegrationsPanel panelsProps={props} />
              </Suspense>
            ) : null}

            {activeTab === 'settings' ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-300">Open Panels</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
                      onClick={() => {
                        void handleCopyCurrentViewLink();
                      }}
                    >
                      Copy view link
                    </Button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigateToTab('policies')}
                      className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
                    >
                      Policies
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('identity')}
                      className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
                    >
                      Identity
                    </button>
                    <button
                      type="button"
                      onClick={() => navigateToTab('integrations')}
                      className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
                    >
                      Integrations
                    </button>
                  </div>
                </div>
                {!selectedOrganization ? (
                  <div className="rounded-2xl border border-dashed border-white/15 bg-slate-950/35 p-5">
                    <p className="text-sm font-semibold text-white">No organization selected.</p>
                    <p className="mt-1 text-xs text-slate-400">Select an organization to review settings and baseline governance defaults.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => navigateToTab('overview')}>
                        Go Overview
                      </Button>
                      <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={() => void handleBootstrapWorkspace()} disabled={isBootstrappingWorkspace || !canManageOrganizationSettings}>
                        {isBootstrappingWorkspace ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                        Create Starter Organization
                      </Button>
                    </div>
                  </div>
                ) : null}
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/50 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
                    <p className="text-sm font-semibold text-white">General</p>
                    <p className="mt-2 text-xs text-slate-400">Organization naming, timezone, branding, and domain defaults.</p>
                    <div className="mt-3 grid gap-2">
                      <Input value={selectedOrganization?.name || ''} readOnly className="bg-slate-950/70 border-white/10" />
                      <Input value={selectedOrganization?.slug || ''} readOnly className="bg-slate-950/70 border-white/10" />
                    </div>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/50 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
                    <p className="text-sm font-semibold text-white">Security Defaults</p>
                    <p className="mt-2 text-xs text-slate-400">Policy defaults are controlled in the Policies tab.</p>
                    <Button type="button" className="mt-3 bg-cyan-500 text-black hover:bg-cyan-400" onClick={() => navigateToTab('policies')}>
                      Open Policies
                    </Button>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/50 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
                    <p className="text-sm font-semibold text-white">Notifications</p>
                    <p className="mt-2 text-xs text-slate-400">Organization alerts, approvals, and audit digests.</p>
                    <p className="mt-3 text-xs text-slate-200">Pending alerts: {pendingApprovalsCount}</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/50 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
                    <p className="text-sm font-semibold text-white">Data Retention / Export</p>
                    <p className="mt-2 text-xs text-slate-400">Retention and export controls aligned with policy engine and audit pipeline.</p>
                    <p className="mt-3 text-xs text-slate-200">Export step-up required: {policyDraft.requireStepUpForExport ? 'Yes' : 'No'}</p>
                  </div>
                </div>
                {selectedOrganization ? (
                  <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 shadow-[0_10px_24px_rgba(120,53,15,0.18)]">
                    <p className="text-sm font-semibold text-amber-100">Leave Organization (Self-Exit)</p>
                    <p className="mt-2 text-xs text-amber-100/85">
                      This removes only your membership from <span className="font-semibold text-white">{selectedOrganization.name}</span>. Organization and other members remain unchanged.
                    </p>
                    {ownerLeaveBlocked ? (
                      <p className="mt-2 text-xs text-rose-200">
                        You are the last active owner. Add another active owner before leaving.
                      </p>
                    ) : (
                      <p className="mt-2 text-xs text-amber-100/85">
                        Confirm by typing <span className="font-semibold text-white">LEAVE</span>.
                      </p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Input
                        value={leaveOrgConfirmText}
                        onChange={(event) => setLeaveOrgConfirmText(event.target.value)}
                        placeholder='Type "LEAVE" to confirm self-exit'
                        className="max-w-sm bg-slate-950/70 border-amber-300/30 text-amber-50"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="border-amber-300/45 bg-amber-500/20 text-amber-50 hover:bg-amber-500/30"
                        onClick={() => void handleLeaveOrganization()}
                        disabled={isLeavingOrganization || !canLeaveCurrentOrganization || ownerLeaveBlocked || leaveOrgConfirmText.trim().toUpperCase() !== 'LEAVE'}
                      >
                        {isLeavingOrganization ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                        Leave Selected Organization
                      </Button>
                    </div>
                  </div>
                ) : null}
                {selectedOrganization && canManageOrganizationSettings ? (
                  <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 shadow-[0_12px_30px_rgba(127,29,29,0.18)]">
                    <p className="text-sm font-semibold text-rose-100">Danger Zone</p>
                    <p className="mt-2 text-xs text-rose-100/85">
                      Delete only selected organization: <span className="font-semibold text-white">{selectedOrganization.name}</span>
                    </p>
                    <p className="mt-2 text-xs text-rose-100/85">
                      This will not delete your account or other organizations.
                    </p>
                    <p className="mt-2 text-xs text-rose-100/85">
                      Confirm by typing exact name: <span className="font-semibold text-white">{selectedOrganization.name}</span>
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Input
                        value={deleteOrgConfirmText}
                        onChange={(event) => setDeleteOrgConfirmText(event.target.value)}
                        placeholder={`Type "${selectedOrganization.name}" to confirm`}
                        className="max-w-sm bg-slate-950/70 border-rose-300/30 text-rose-50"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        className="border-rose-300/45 bg-rose-500/20 text-rose-100 hover:bg-rose-500/30"
                        onClick={() => void handleDeleteOrganization()}
                        disabled={isDeletingOrg || !selectedOrganizationId}
                      >
                        {isDeletingOrg ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                        Delete Selected Organization
                      </Button>
                    </div>
                  </div>
                ) : null}
                {!canManageOrganizationSettings ? (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-xs text-amber-100">
                    Current role is read-only for organization settings and danger-zone actions.
                  </div>
                ) : null}
              </div>
            ) : null}
    </>
  );
}
