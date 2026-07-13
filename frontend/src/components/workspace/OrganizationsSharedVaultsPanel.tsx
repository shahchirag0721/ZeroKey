import type { Dispatch, SetStateAction } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type {
  OrganizationActivityEvent,
  OrganizationGroupSummary,
  OrganizationMemberSummary,
  OrganizationPolicyState,
  OrganizationEffectiveVaultAccessApprovalMode,
  OrganizationVaultAccessApprovalMode,
  OrganizationVaultGovernanceDefaults,
  OrganizationVaultGovernanceProfile,
  OrganizationVaultGovernanceSensitivity,
  OrganizationVaultGovernanceSnapshot,
  OrganizationVaultGovernanceToggleMode,
  OrganizationVaultKeyState,
  OrganizationVaultPermissionEntry,
  OrganizationVaultPermissionSubjectType,
  OrganizationVaultSummary,
} from '@/lib/organizationApi';

type VaultStats = {
  total: number;
  active: number;
  archived: number;
  selectedPermissionRows: number;
};

type VaultSystemCheck = {
  id: string;
  label: string;
  detail: string;
  status: string;
};

type VaultPermissionDraft = {
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  canExport: boolean;
};

type VaultWorkspacePanel = 'settings' | 'keys' | 'governance' | 'permissions';

interface OrganizationsSharedVaultsPanelProps {
  activeFocus: string;
  vaultStats: VaultStats;
  vaultPermissionsAccessBlocked: boolean;
  vaultSystemPassCount: number;
  vaultSystemChecks: VaultSystemCheck[];
  vaultSystemPrimaryAction: VaultSystemCheck | null;
  vaultSystemProgressPercent: number;
  handleRefreshVaultControlPlane: () => void;
  isVaultControlPlaneRefreshing: boolean;
  selectedOrganizationId: string;
  refreshVaults: (organizationId: string) => void;
  isVaultsLoading: boolean;
  refreshVaultPermissions: (organizationId: string, vaultId: string) => void;
  selectedVaultId: string;
  isVaultPermissionsLoading: boolean;
  navigateToTab: (tab: 'shared-vaults' | 'items', focus?: string) => void;
  visibleVaultDirectoryRows: OrganizationVaultSummary[];
  vaultDirectorySearch: string;
  setVaultDirectorySearch: Dispatch<SetStateAction<string>>;
  setSelectedVaultId: Dispatch<SetStateAction<string>>;
  handleCreateVault: () => void;
  isVaultActionBusy: boolean;
  newVaultName: string;
  handleBootstrapWorkspace: () => void;
  isBootstrappingWorkspace: boolean;
  selectedVault: OrganizationVaultSummary | null;
  newVaultDescription: string;
  newVaultDepartmentTag: string;
  setNewVaultName: Dispatch<SetStateAction<string>>;
  setNewVaultDescription: Dispatch<SetStateAction<string>>;
  setNewVaultDepartmentTag: Dispatch<SetStateAction<string>>;
  vaultWorkspacePanel: VaultWorkspacePanel;
  setVaultWorkspacePanel: Dispatch<SetStateAction<VaultWorkspacePanel>>;
  vaultEditName: string;
  vaultEditDescription: string;
  vaultEditDepartmentTag: string;
  setVaultEditName: Dispatch<SetStateAction<string>>;
  setVaultEditDescription: Dispatch<SetStateAction<string>>;
  setVaultEditDepartmentTag: Dispatch<SetStateAction<string>>;
  handleUpdateVault: () => void;
  handleChangeVaultStatus: (status: 'active' | 'archived') => void;
  keyHierarchyAccessBlocked: boolean;
  selectedVaultKeyState: OrganizationVaultKeyState | null;
  refreshKeyHierarchy: (organizationId: string) => void;
  isKeyHierarchyLoading: boolean;
  formatDateTime: (value: string | null) => string;
  vaultKeyRotateReason: string;
  setVaultKeyRotateReason: Dispatch<SetStateAction<string>>;
  handleRotateVaultKeyState: () => void;
  vaultKeyRotationBusyId: string;
  vaultGovernanceAccessBlocked: boolean;
  refreshVaultGovernance: (organizationId: string, vaultId: string) => void;
  isVaultGovernanceLoading: boolean;
  vaultGovernanceSnapshot: OrganizationVaultGovernanceSnapshot | null;
  vaultGovernanceDraft: OrganizationVaultGovernanceProfile;
  vaultGovernanceDefaultsDraft: OrganizationVaultGovernanceDefaults;
  setVaultGovernanceDraft: Dispatch<SetStateAction<OrganizationVaultGovernanceProfile>>;
  setVaultGovernanceDefaultsDraft: Dispatch<SetStateAction<OrganizationVaultGovernanceDefaults>>;
  canManageSelectedVaultGovernance: boolean;
  canManagePolicies: boolean;
  vaultGovernanceSensitivityOptions: OrganizationVaultGovernanceSensitivity[];
  vaultAccessApprovalModeOptions: OrganizationVaultAccessApprovalMode[];
  vaultGovernanceToggleOptions: OrganizationVaultGovernanceToggleMode[];
  effectiveVaultAccessApprovalModeOptions: OrganizationEffectiveVaultAccessApprovalMode[];
  policyDraft: OrganizationPolicyState;
  handleSaveVaultGovernance: () => void;
  handleResetVaultGovernanceToInherit: () => void;
  handleSaveVaultGovernanceDefaults: () => void;
  isVaultGovernanceSaving: boolean;
  isVaultGovernanceDefaultsSaving: boolean;
  vaultPermissionSubjectType: OrganizationVaultPermissionSubjectType;
  setVaultPermissionSubjectType: Dispatch<SetStateAction<OrganizationVaultPermissionSubjectType>>;
  vaultPermissionSubjectId: string;
  setVaultPermissionSubjectId: Dispatch<SetStateAction<string>>;
  members: OrganizationMemberSummary[];
  groups: OrganizationGroupSummary[];
  vaultPermissionDraft: VaultPermissionDraft;
  setVaultPermissionDraft: Dispatch<SetStateAction<VaultPermissionDraft>>;
  handleUpsertVaultPermission: () => void;
  vaultPermissions: OrganizationVaultPermissionEntry[];
  handleRemoveVaultPermission: (entry: OrganizationVaultPermissionEntry) => void;
  activityAccessBlocked: boolean;
  selectedVaultActivityEvents: OrganizationActivityEvent[];
  refreshActivity: (organizationId: string) => void;
  isActivityLoading: boolean;
}

export function OrganizationsSharedVaultsPanel({
  activeFocus,
  vaultStats,
  vaultPermissionsAccessBlocked,
  vaultSystemPassCount,
  vaultSystemChecks,
  vaultSystemPrimaryAction,
  vaultSystemProgressPercent,
  handleRefreshVaultControlPlane,
  isVaultControlPlaneRefreshing,
  selectedOrganizationId,
  refreshVaults,
  isVaultsLoading,
  refreshVaultPermissions,
  selectedVaultId,
  isVaultPermissionsLoading,
  navigateToTab,
  visibleVaultDirectoryRows,
  vaultDirectorySearch,
  setVaultDirectorySearch,
  setSelectedVaultId,
  handleCreateVault,
  isVaultActionBusy,
  newVaultName,
  handleBootstrapWorkspace,
  isBootstrappingWorkspace,
  selectedVault,
  newVaultDescription,
  newVaultDepartmentTag,
  setNewVaultName,
  setNewVaultDescription,
  setNewVaultDepartmentTag,
  vaultWorkspacePanel,
  setVaultWorkspacePanel,
  vaultEditName,
  vaultEditDescription,
  vaultEditDepartmentTag,
  setVaultEditName,
  setVaultEditDescription,
  setVaultEditDepartmentTag,
  handleUpdateVault,
  handleChangeVaultStatus,
  keyHierarchyAccessBlocked,
  selectedVaultKeyState,
  refreshKeyHierarchy,
  isKeyHierarchyLoading,
  formatDateTime,
  vaultKeyRotateReason,
  setVaultKeyRotateReason,
  handleRotateVaultKeyState,
  vaultKeyRotationBusyId,
  vaultGovernanceAccessBlocked,
  refreshVaultGovernance,
  isVaultGovernanceLoading,
  vaultGovernanceSnapshot,
  vaultGovernanceDraft,
  vaultGovernanceDefaultsDraft,
  setVaultGovernanceDraft,
  setVaultGovernanceDefaultsDraft,
  canManageSelectedVaultGovernance,
  canManagePolicies,
  vaultGovernanceSensitivityOptions,
  vaultAccessApprovalModeOptions,
  vaultGovernanceToggleOptions,
  effectiveVaultAccessApprovalModeOptions,
  policyDraft,
  handleSaveVaultGovernance,
  handleResetVaultGovernanceToInherit,
  handleSaveVaultGovernanceDefaults,
  isVaultGovernanceSaving,
  isVaultGovernanceDefaultsSaving,
  vaultPermissionSubjectType,
  setVaultPermissionSubjectType,
  vaultPermissionSubjectId,
  setVaultPermissionSubjectId,
  members,
  groups,
  vaultPermissionDraft,
  setVaultPermissionDraft,
  handleUpsertVaultPermission,
  vaultPermissions,
  handleRemoveVaultPermission,
  activityAccessBlocked,
  selectedVaultActivityEvents,
  refreshActivity,
  isActivityLoading,
}: OrganizationsSharedVaultsPanelProps) {
  const inheritedGovernanceFields = vaultGovernanceSnapshot?.effective.inheritedFields || [];
  const governanceSourceMap = vaultGovernanceSnapshot?.effective.sourceMap || {};
  const isGovernanceFieldInherited = (field: string) => inheritedGovernanceFields.includes(field);
  const resolveGovernanceFieldSource = (field: string) => {
    const sourceToken = String(governanceSourceMap[field] || '').trim().toLowerCase();
    if (sourceToken === 'organization_defaults.access_approval_mode') return 'org default';
    if (sourceToken.startsWith('organization_defaults.sensitivity_access_approval_modes.')) return 'org sensitivity default';
    if (sourceToken === 'organization_defaults.export_step_up_mode') return 'org default';
    if (sourceToken === 'organization_defaults.device_approval_mode') return 'org default';
    if (sourceToken === 'organization_policy.require_step_up_for_export') return 'policy baseline';
    if (sourceToken === 'organization_policy.require_device_approval') return 'policy baseline';
    if (sourceToken === 'effective_access_approval_mode') return 'access approval outcome';
    if (sourceToken.startsWith('vault_profile.sensitivity.')) return 'sensitivity floor';
    if (sourceToken.startsWith('vault_profile.')) return 'vault override';

    if (!isGovernanceFieldInherited(field)) return 'vault override';
    if (field === 'accessApprovalMode') {
      if (isGovernanceFieldInherited('organizationDefaults.accessApprovalMode')) return 'org default';
      if (isGovernanceFieldInherited('organizationDefaults.sensitivityAccessApprovalModes')) return 'org sensitivity default';
      return 'sensitivity baseline';
    }
    if (field === 'exportStepUpMode') {
      return isGovernanceFieldInherited('organizationDefaults.exportStepUpMode') ? 'org default' : 'policy baseline';
    }
    return isGovernanceFieldInherited('organizationDefaults.deviceApprovalMode') ? 'org default' : 'policy baseline';
  };
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-cyan-500/25 bg-gradient-to-br from-cyan-500/12 via-blue-500/10 to-slate-950/70 p-4 shadow-[0_14px_34px_rgba(8,47,73,0.28)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-cyan-100">Vault Control Studio</p>
            <p className="mt-1 text-lg font-semibold text-white">Organization vaults ko system-level operations flow me manage karo.</p>
            <p className="mt-1 text-xs text-slate-200/90">Directory + control plane + governance + permissions + timeline ek consolidated workspace me.</p>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full border border-white/20 bg-black/20 px-3 py-1 text-slate-100">Directory</span>
            <span className="rounded-full border border-white/20 bg-black/20 px-3 py-1 text-slate-100">Control Plane</span>
            <span className="rounded-full border border-white/20 bg-black/20 px-3 py-1 text-slate-100">Key Lifecycle</span>
            <span className="rounded-full border border-white/20 bg-black/20 px-3 py-1 text-slate-100">Governance</span>
            <span className="rounded-full border border-white/20 bg-black/20 px-3 py-1 text-slate-100">Audit Trail</span>
          </div>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-cyan-500/25 bg-cyan-500/10 p-3 shadow-[0_10px_24px_rgba(8,47,73,0.22)]">
          <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-200">Total Vaults</p>
          <p className="mt-1 text-2xl font-bold text-white">{vaultStats.total}</p>
        </div>
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-3 shadow-[0_10px_24px_rgba(6,78,59,0.2)]">
          <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-200">Active Vaults</p>
          <p className="mt-1 text-2xl font-bold text-white">{vaultStats.active}</p>
        </div>
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3 shadow-[0_10px_24px_rgba(120,53,15,0.2)]">
          <p className="text-[11px] uppercase tracking-[0.12em] text-amber-200">Archived Vaults</p>
          <p className="mt-1 text-2xl font-bold text-white">{vaultStats.archived}</p>
        </div>
        <div className="rounded-2xl border border-violet-500/25 bg-violet-500/10 p-3 shadow-[0_10px_24px_rgba(76,29,149,0.2)]">
          <p className="text-[11px] uppercase tracking-[0.12em] text-violet-200">Permission Rows</p>
          <p className="mt-1 text-2xl font-bold text-white">{vaultPermissionsAccessBlocked ? 'Locked' : vaultStats.selectedPermissionRows}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/85 via-slate-900/65 to-slate-950/75 p-4 shadow-[0_16px_36px_rgba(2,6,23,0.3)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.14em] text-slate-300">Roadmap System Checks (Vault Scope)</p>
            <p className="mt-1 text-sm font-semibold text-white">
              O2 + O3 hardening posture: {vaultSystemPassCount}/{vaultSystemChecks.length} controls passing
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {vaultSystemPrimaryAction
                ? `Next action: ${vaultSystemPrimaryAction.label} - ${vaultSystemPrimaryAction.detail}`
                : 'All vault-system checks are healthy.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-semibold text-cyan-100">
              {vaultSystemProgressPercent}%
            </span>
            <Button
              type="button"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={() => void handleRefreshVaultControlPlane()}
              disabled={isVaultControlPlaneRefreshing || !selectedOrganizationId}
            >
              {isVaultControlPlaneRefreshing ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
              Sync Control Plane
            </Button>
          </div>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500 transition-all duration-300"
            style={{ width: `${vaultSystemProgressPercent}%` }}
          />
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {vaultSystemChecks.map((check) => (
            <div
              key={check.id}
              className={`rounded-lg border px-3 py-2 text-xs ${
                check.status === 'pass'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
                  : check.status === 'blocked'
                    ? 'border-rose-500/35 bg-rose-500/10 text-rose-100'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold">{check.label}</p>
                <span className="uppercase tracking-[0.12em] text-[10px]">
                  {check.status === 'pass' ? 'pass' : check.status}
                </span>
              </div>
              <p className="mt-1 opacity-90">{check.detail}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/85 via-slate-900/70 to-slate-950/70 shadow-[0_16px_36px_rgba(2,6,23,0.3)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Vault Governance</p>
            <p className="mt-1 text-sm font-semibold text-white">Create vaults, manage permission scope, and rotate key state safely.</p>
            <p className="mt-1 text-xs text-slate-400">Select one vault to edit settings, key lifecycle, and member/group permission mapping.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="border-cyan-500/35 bg-cyan-500/10 text-cyan-100 hover:bg-cyan-500/20"
              onClick={() => void handleRefreshVaultControlPlane()}
              disabled={isVaultControlPlaneRefreshing || !selectedOrganizationId}
            >
              {isVaultControlPlaneRefreshing ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
              Sync Control Plane
            </Button>
            <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => void refreshVaults(selectedOrganizationId)} disabled={isVaultsLoading}>
              {isVaultsLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
              Refresh Vaults
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={() => void refreshVaultPermissions(selectedOrganizationId, selectedVaultId)}
              disabled={isVaultPermissionsLoading || !selectedVaultId}
            >
              {isVaultPermissionsLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
              Refresh Permissions
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={() => navigateToTab('items')}
            >
              Open Items
            </Button>
          </div>
        </div>
        {activeFocus ? (
          <div className="border-b border-white/10 px-4 py-2">
            <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
              Filter: {activeFocus}
              <button type="button" className="underline underline-offset-2" onClick={() => navigateToTab('shared-vaults')}>
                Clear
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="overflow-hidden border-b border-white/10 xl:border-b-0 xl:border-r">
            <div className="border-b border-white/10 px-4 py-3 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-[0.12em] text-cyan-200">Vault Directory</p>
                  <p className="mt-1 text-lg font-semibold text-white">Select vault to manage lifecycle, keys, and permissions.</p>
                </div>
                <span className="shrink-0 rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-slate-300">
                  {visibleVaultDirectoryRows.length} visible
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <Input
                  value={vaultDirectorySearch}
                  onChange={(event) => setVaultDirectorySearch(event.target.value)}
                  placeholder="Search vault name, department tag, description, or id"
                  className="bg-slate-950/60 border-white/10"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigateToTab('shared-vaults')}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      !activeFocus
                        ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                        : 'border-white/10 bg-slate-900/60 text-slate-300 hover:border-white/20 hover:bg-slate-900'
                    }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToTab('shared-vaults', 'active')}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      activeFocus === 'active'
                        ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                        : 'border-white/10 bg-slate-900/60 text-slate-300 hover:border-white/20 hover:bg-slate-900'
                    }`}
                  >
                    Active
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToTab('shared-vaults', 'archived')}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                      activeFocus === 'archived'
                        ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                        : 'border-white/10 bg-slate-900/60 text-slate-300 hover:border-white/20 hover:bg-slate-900'
                    }`}
                  >
                    Archived
                  </button>
                </div>
              </div>
            </div>
            {visibleVaultDirectoryRows.length === 0 ? (
              <div className="px-4 py-5">
                <p className="text-sm font-semibold text-white">No shared vaults available for current filter.</p>
                <p className="mt-1 text-xs text-slate-400">Create first vault to start organization-owned credential domains.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={() => void handleCreateVault()} disabled={isVaultActionBusy || !selectedOrganizationId || !newVaultName.trim()}>
                    Create Vault
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                    onClick={() => void handleBootstrapWorkspace()}
                    disabled={isBootstrappingWorkspace || !selectedOrganizationId}
                  >
                    {isBootstrappingWorkspace ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                    Populate Selected Org
                  </Button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <div className="min-w-[780px]">
                  <div className="grid grid-cols-[minmax(0,45%)_15%_16%_24%] items-center gap-3 border-b border-white/10 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                    <p>Vault</p>
                    <p>Status</p>
                    <p>Permissions</p>
                    <p>Updated</p>
                  </div>
                  <div className="divide-y divide-white/10">
                    {visibleVaultDirectoryRows.map((vault) => (
                      <button
                        key={vault.id}
                        type="button"
                        onClick={() => setSelectedVaultId(vault.id)}
                        className={`grid w-full grid-cols-[minmax(0,45%)_15%_16%_24%] items-center gap-3 px-4 py-3 text-left text-sm transition ${
                          selectedVaultId === vault.id
                            ? 'bg-cyan-500/10'
                            : 'hover:bg-white/[0.03]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">{vault.name || 'Untitled vault'}</p>
                          <p className="mt-1 truncate text-[11px] text-slate-500">{vault.description || vault.id}</p>
                          {vault.departmentTag ? (
                            <span className="mt-2 inline-flex rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-cyan-100">
                              {vault.departmentTag}
                            </span>
                          ) : null}
                        </div>
                        <div>
                          <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-[0.12em] ${
                            vault.status === 'active'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                          }`}>
                            {vault.status}
                          </span>
                        </div>
                        <p className="text-[12px] tabular-nums text-slate-300">
                          {`${vault.permissions.canRead ? 'R' : '-'}${vault.permissions.canWrite ? 'W' : '-'}${vault.permissions.canManage ? 'M' : '-'}${vault.permissions.canExport ? 'E' : '-'}`}
                        </p>
                        <p className="whitespace-nowrap text-[12px] tabular-nums text-slate-400">{formatDateTime(vault.updatedAt || null)}</p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="min-w-0 border-t border-white/10 bg-slate-950/35 xl:border-l xl:border-t-0">
            <div className="border-b border-white/10 px-4 py-4 space-y-3">
              <p className="text-sm font-semibold text-white">Create Shared Vault</p>
              <p className="text-xs text-slate-400">Department/team/project-level encrypted container with isolated access controls.</p>
              {selectedVault ? (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
                  <span className="font-semibold text-white">{selectedVault.name || 'Untitled vault'}</span>
                  <span className={`rounded-full border px-2 py-0.5 ${selectedVault.status === 'active' ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-100' : 'border-amber-500/35 bg-amber-500/10 text-amber-100'}`}>
                    {selectedVault.status}
                  </span>
                  {selectedVault.departmentTag ? (
                    <span className="rounded-full border border-cyan-500/35 bg-cyan-500/10 px-2 py-0.5 uppercase tracking-[0.12em] text-cyan-100">
                      {selectedVault.departmentTag}
                    </span>
                  ) : null}
                  <span className="text-cyan-100/90">Workspace context active</span>
                </div>
              ) : null}
              <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)_180px]">
                <Input value={newVaultName} onChange={(event) => setNewVaultName(event.target.value)} placeholder="Vault name" className="bg-slate-950/70 border-white/10" />
                <Input value={newVaultDescription} onChange={(event) => setNewVaultDescription(event.target.value)} placeholder="Vault description (optional)" className="bg-slate-950/70 border-white/10" />
                <Input value={newVaultDepartmentTag} onChange={(event) => setNewVaultDepartmentTag(event.target.value)} placeholder="Department tag (e.g. finance)" className="bg-slate-950/70 border-white/10" />
                <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400 w-full" onClick={() => void handleCreateVault()} disabled={isVaultActionBusy || !selectedOrganizationId}>
                  {isVaultActionBusy ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Create Vault
                </Button>
              </div>
            </div>
            {!selectedVault ? (
              <div className="mx-4 my-4 rounded-xl border border-dashed border-white/15 bg-slate-950/30 p-4 text-sm text-slate-400">
                Select a vault from directory to open the control workspace (settings, keys, governance, and permissions).
              </div>
            ) : (
              <>
                <div className="px-4 pt-4 space-y-3">
                  <div className="rounded-xl border border-white/10 bg-slate-900/55 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Selected Vault</p>
                    <p className="mt-1 text-sm font-semibold text-white">{selectedVault.name || 'Untitled vault'}</p>
                    <p className="mt-1 text-xs text-slate-400">{selectedVault.description || 'No description provided for this vault yet.'}</p>
                    <p className="mt-1 text-xs text-cyan-200">Department tag: <span className="font-semibold text-cyan-100">{selectedVault.departmentTag || 'not set'}</span></p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    <button
                      type="button"
                      className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                        vaultWorkspacePanel === 'settings'
                          ? 'border-cyan-400/40 bg-cyan-500/15 text-white shadow-[0_8px_20px_rgba(6,182,212,0.2)]'
                          : 'border-white/10 bg-slate-900/60 text-slate-300 hover:bg-slate-900'
                      }`}
                      onClick={() => setVaultWorkspacePanel('settings')}
                    >
                      Settings
                    </button>
                    <button
                      type="button"
                      className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                        vaultWorkspacePanel === 'keys'
                          ? 'border-cyan-400/40 bg-cyan-500/15 text-white shadow-[0_8px_20px_rgba(6,182,212,0.2)]'
                          : 'border-white/10 bg-slate-900/60 text-slate-300 hover:bg-slate-900'
                      }`}
                      onClick={() => setVaultWorkspacePanel('keys')}
                    >
                      Key State
                    </button>
                    <button
                      type="button"
                      className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                        vaultWorkspacePanel === 'governance'
                          ? 'border-cyan-400/40 bg-cyan-500/15 text-white shadow-[0_8px_20px_rgba(6,182,212,0.2)]'
                          : 'border-white/10 bg-slate-900/60 text-slate-300 hover:bg-slate-900'
                      }`}
                      onClick={() => setVaultWorkspacePanel('governance')}
                    >
                      Governance
                    </button>
                    <button
                      type="button"
                      className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                        vaultWorkspacePanel === 'permissions'
                          ? 'border-cyan-400/40 bg-cyan-500/15 text-white shadow-[0_8px_20px_rgba(6,182,212,0.2)]'
                          : 'border-white/10 bg-slate-900/60 text-slate-300 hover:bg-slate-900'
                      }`}
                      onClick={() => setVaultWorkspacePanel('permissions')}
                    >
                      Permissions
                    </button>
                  </div>
                </div>

                {vaultWorkspacePanel === 'settings' ? (
                  <div className="mx-4 rounded-xl border border-white/10 bg-slate-900/55 p-4 space-y-3">
                    <p className="text-sm font-semibold text-white">Vault Settings</p>
                    <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.7fr)]">
                      <Input value={vaultEditName} onChange={(event) => setVaultEditName(event.target.value)} placeholder="Vault name" className="bg-slate-950/70 border-white/10" />
                      <Input value={vaultEditDescription} onChange={(event) => setVaultEditDescription(event.target.value)} placeholder="Vault description (optional)" className="bg-slate-950/70 border-white/10" />
                      <Input value={vaultEditDepartmentTag} onChange={(event) => setVaultEditDepartmentTag(event.target.value)} placeholder="Department tag" className="bg-slate-950/70 border-white/10" />
                    </div>
                    <div className="flex flex-wrap gap-2 lg:justify-end">
                      <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={() => void handleUpdateVault()} disabled={isVaultActionBusy}>
                        Save Vault
                      </Button>
                      {selectedVault.status === 'archived' ? (
                        <Button type="button" variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20" onClick={() => void handleChangeVaultStatus('active')} disabled={isVaultActionBusy}>
                          Restore Vault
                        </Button>
                      ) : (
                        <Button type="button" variant="outline" className="border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20" onClick={() => void handleChangeVaultStatus('archived')} disabled={isVaultActionBusy}>
                          Archive Vault
                        </Button>
                      )}
                    </div>
                  </div>
                ) : null}

                {vaultWorkspacePanel === 'keys' ? (
                  <div className="mx-4 rounded-xl border border-white/10 bg-slate-900/55 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white">Vault Key State</p>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
                        onClick={() => void refreshKeyHierarchy(selectedOrganizationId)}
                        disabled={isKeyHierarchyLoading || !selectedOrganizationId}
                      >
                        {isKeyHierarchyLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                        Refresh
                      </Button>
                    </div>
                    {keyHierarchyAccessBlocked ? (
                      <p className="text-xs text-amber-300">Manager/Admin/Owner role required for key hierarchy visibility.</p>
                    ) : selectedVaultKeyState ? (
                      <>
                        <div className="grid gap-2 text-xs sm:grid-cols-2">
                          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-slate-300">
                            Key version: <span className="font-semibold text-white">v{selectedVaultKeyState.keyVersion}</span>
                          </div>
                          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-slate-300">
                            Status: <span className="font-semibold text-white">{selectedVaultKeyState.status}</span>
                          </div>
                          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-slate-300">
                            Last rotated: <span className="font-semibold text-white">{formatDateTime(selectedVaultKeyState.lastRotatedAt || null)}</span>
                          </div>
                          <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-slate-300">
                            Rotation required: <span className="font-semibold text-white">{formatDateTime(selectedVaultKeyState.rotationRequiredAt || null)}</span>
                          </div>
                        </div>
                        <Input
                          value={vaultKeyRotateReason}
                          onChange={(event) => setVaultKeyRotateReason(event.target.value)}
                          placeholder="Rotation reason (e.g. offboarding_rotation)"
                          className="bg-slate-950/70 border-white/10"
                        />
                        <Button
                          type="button"
                          className="bg-cyan-500 text-black hover:bg-cyan-400"
                          onClick={() => void handleRotateVaultKeyState()}
                          disabled={!selectedVaultId || vaultKeyRotationBusyId === selectedVaultId}
                        >
                          {vaultKeyRotationBusyId === selectedVaultId ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                          Rotate Key State
                        </Button>
                      </>
                    ) : (
                      <p className="text-xs text-slate-400">No key registry entry yet. Refresh or create vault metadata state.</p>
                    )}
                  </div>
                ) : null}

                {vaultWorkspacePanel === 'governance' ? (
                  <div className="mx-4 rounded-xl border border-white/10 bg-slate-900/55 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-white">Vault Governance</p>
                        <p className="mt-1 text-xs text-slate-400">Inherited policy profile for export step-up, device approval, and approval escalation.</p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
                        onClick={() => void refreshVaultGovernance(selectedOrganizationId, selectedVault.id)}
                        disabled={isVaultGovernanceLoading || !selectedOrganizationId}
                      >
                        {isVaultGovernanceLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                        Refresh
                      </Button>
                    </div>
                    <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs uppercase tracking-[0.12em] text-cyan-200">Organization Defaults (Inheritance Base)</p>
                          <p className="mt-1 text-xs text-cyan-100/80">
                            Ye defaults sirf un vaults par apply hote hain jaha profile mode <span className="font-semibold text-cyan-100">inherit</span> hai.
                          </p>
                        </div>
                        {vaultGovernanceDefaultsDraft.updatedAt ? (
                          <p className="text-[11px] text-cyan-100/80">Updated: {formatDateTime(vaultGovernanceDefaultsDraft.updatedAt || null)}</p>
                        ) : null}
                      </div>
                      <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                        <label className="space-y-2 text-sm text-slate-200">
                          <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Default access approval</span>
                          <select
                            value={vaultGovernanceDefaultsDraft.accessApprovalMode}
                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({ ...prev, accessApprovalMode: event.target.value as OrganizationVaultAccessApprovalMode }))}
                            className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                            disabled={!canManagePolicies}
                          >
                            {vaultAccessApprovalModeOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-2 text-sm text-slate-200">
                          <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Default export step-up</span>
                          <select
                            value={vaultGovernanceDefaultsDraft.exportStepUpMode}
                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({ ...prev, exportStepUpMode: event.target.value as OrganizationVaultGovernanceToggleMode }))}
                            className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                            disabled={!canManagePolicies}
                          >
                            {vaultGovernanceToggleOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-2 text-sm text-slate-200">
                          <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Default device approval</span>
                          <select
                            value={vaultGovernanceDefaultsDraft.deviceApprovalMode}
                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({ ...prev, deviceApprovalMode: event.target.value as OrganizationVaultGovernanceToggleMode }))}
                            className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                            disabled={!canManagePolicies}
                          >
                            {vaultGovernanceToggleOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-2 text-sm text-slate-200">
                          <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Standard sensitivity mode</span>
                          <select
                            value={vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.standard}
                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({
                              ...prev,
                              sensitivityAccessApprovalModes: {
                                ...prev.sensitivityAccessApprovalModes,
                                standard: event.target.value as OrganizationEffectiveVaultAccessApprovalMode,
                              },
                            }))}
                            className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                            disabled={!canManagePolicies}
                          >
                            {effectiveVaultAccessApprovalModeOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-2 text-sm text-slate-200">
                          <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Sensitive mode</span>
                          <select
                            value={vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.sensitive}
                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({
                              ...prev,
                              sensitivityAccessApprovalModes: {
                                ...prev.sensitivityAccessApprovalModes,
                                sensitive: event.target.value as OrganizationEffectiveVaultAccessApprovalMode,
                              },
                            }))}
                            className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                            disabled={!canManagePolicies}
                          >
                            {effectiveVaultAccessApprovalModeOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>
                        </label>
                        <label className="space-y-2 text-sm text-slate-200">
                          <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Critical mode</span>
                          <select
                            value={vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.critical}
                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({
                              ...prev,
                              sensitivityAccessApprovalModes: {
                                ...prev.sensitivityAccessApprovalModes,
                                critical: event.target.value as OrganizationEffectiveVaultAccessApprovalMode,
                              },
                            }))}
                            className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                            disabled={!canManagePolicies}
                          >
                            {effectiveVaultAccessApprovalModeOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        <Button
                          type="button"
                          className="bg-cyan-500 text-black hover:bg-cyan-400"
                          onClick={() => void handleSaveVaultGovernanceDefaults()}
                          disabled={isVaultGovernanceDefaultsSaving || !selectedOrganizationId || !canManagePolicies}
                        >
                          {isVaultGovernanceDefaultsSaving ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                          Save Org Defaults
                        </Button>
                        {!canManagePolicies ? (
                          <p className="text-xs text-amber-300">Only owner/admin can edit organization-level governance defaults.</p>
                        ) : null}
                      </div>
                    </div>
                    {vaultGovernanceAccessBlocked ? (
                      <p className="text-xs text-amber-300">Vault governance visibility requires governance review access on this vault.</p>
                    ) : (
                      <>
                        <div className="grid gap-3 md:grid-cols-4">
                          <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-100">
                            <p className="uppercase tracking-[0.12em] opacity-80">Sensitivity</p>
                            <p className="mt-2 text-sm font-semibold text-white">{(vaultGovernanceSnapshot?.effective.sensitivity || vaultGovernanceDraft.sensitivity).replace(/_/g, ' ')}</p>
                            <p className="mt-1 text-[11px] text-cyan-100/80">Source: vault profile</p>
                          </div>
                          <div className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-3 text-xs text-violet-100">
                            <p className="uppercase tracking-[0.12em] opacity-80">Access Approval</p>
                            <p className="mt-2 text-sm font-semibold text-white">{(vaultGovernanceSnapshot?.effective.accessApprovalMode || 'standard').replace(/_/g, ' ')}</p>
                            <p className="mt-1 text-[11px] text-violet-100/80">Source: {resolveGovernanceFieldSource('accessApprovalMode')}</p>
                          </div>
                          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-100">
                            <p className="uppercase tracking-[0.12em] opacity-80">Export Step-up</p>
                            <p className="mt-2 text-sm font-semibold text-white">{(vaultGovernanceSnapshot?.effective.requireStepUpForExport ?? policyDraft.requireStepUpForExport) ? 'Required' : 'Optional'}</p>
                            <p className="mt-1 text-[11px] text-emerald-100/80">Source: {resolveGovernanceFieldSource('exportStepUpMode')}</p>
                          </div>
                          <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-100">
                            <p className="uppercase tracking-[0.12em] opacity-80">Approval Risk Floor</p>
                            <p className="mt-2 text-sm font-semibold text-white">{(vaultGovernanceSnapshot?.effective.effectiveApprovalRisk || 'low').replace(/_/g, ' ')}</p>
                            <p className="mt-1 text-[11px] text-amber-100/80">Source: {resolveGovernanceFieldSource('effectiveApprovalRisk')}</p>
                          </div>
                        </div>

                        <div className="grid gap-3 md:grid-cols-2">
                          <label className="space-y-2 text-sm text-slate-200">
                            <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Sensitivity tier</span>
                            <select
                              value={vaultGovernanceDraft.sensitivity}
                              onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, sensitivity: event.target.value as OrganizationVaultGovernanceSensitivity }))}
                              className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                              disabled={!canManageSelectedVaultGovernance}
                            >
                              {vaultGovernanceSensitivityOptions.map((option) => (
                                <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-2 text-sm text-slate-200">
                            <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Access approval mode</span>
                            <select
                              value={vaultGovernanceDraft.accessApprovalMode}
                              onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, accessApprovalMode: event.target.value as OrganizationVaultAccessApprovalMode }))}
                              className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                              disabled={!canManageSelectedVaultGovernance}
                            >
                              {vaultAccessApprovalModeOptions.map((option) => (
                                <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-2 text-sm text-slate-200">
                            <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Export step-up mode</span>
                            <select
                              value={vaultGovernanceDraft.exportStepUpMode}
                              onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, exportStepUpMode: event.target.value as OrganizationVaultGovernanceToggleMode }))}
                              className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                              disabled={!canManageSelectedVaultGovernance}
                            >
                              {vaultGovernanceToggleOptions.map((option) => (
                                <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-2 text-sm text-slate-200">
                            <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Device approval mode</span>
                            <select
                              value={vaultGovernanceDraft.deviceApprovalMode}
                              onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, deviceApprovalMode: event.target.value as OrganizationVaultGovernanceToggleMode }))}
                              className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                              disabled={!canManageSelectedVaultGovernance}
                            >
                              {vaultGovernanceToggleOptions.map((option) => (
                                <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                              ))}
                            </select>
                          </label>
                        </div>

                        <label className="space-y-2 text-sm text-slate-200">
                          <span className="block text-xs uppercase tracking-[0.12em] text-slate-400">Governance notes</span>
                          <Textarea
                            value={vaultGovernanceDraft.notes}
                            onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, notes: event.target.value }))}
                            placeholder="Optional justification or handling note for this vault."
                            className="min-h-[84px] border-white/10 bg-slate-950/70 text-slate-100"
                            disabled={!canManageSelectedVaultGovernance}
                          />
                        </label>

                        <div className="flex flex-wrap items-center gap-3">
                          <Button
                            type="button"
                            className="bg-cyan-500 text-black hover:bg-cyan-400"
                            onClick={() => void handleSaveVaultGovernance()}
                            disabled={isVaultGovernanceSaving || !selectedOrganizationId || !canManageSelectedVaultGovernance}
                          >
                            {isVaultGovernanceSaving ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                            Save Governance
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            className="border-white/10 bg-slate-900/70 text-slate-200 hover:bg-slate-900"
                            onClick={() => handleResetVaultGovernanceToInherit()}
                            disabled={!canManageSelectedVaultGovernance}
                          >
                            Reset Modes To Inherit
                          </Button>
                          {vaultGovernanceSnapshot?.updatedAt ? (
                            <p className="text-xs text-slate-400">Updated: {formatDateTime(vaultGovernanceSnapshot.updatedAt || null)}</p>
                          ) : null}
                        </div>
                        {!canManageSelectedVaultGovernance ? (
                          <p className="text-xs text-amber-300">Current role can review this vault governance profile but cannot change it.</p>
                        ) : null}
                        {vaultGovernanceSnapshot ? (
                          vaultGovernanceSnapshot.effective.inheritedFields.length ? (
                            <p className="text-xs text-slate-400">
                              Inherited fields: {vaultGovernanceSnapshot.effective.inheritedFields.join(', ')}
                            </p>
                          ) : (
                            <p className="text-xs text-slate-400">This vault currently overrides all displayed governance controls.</p>
                          )
                        ) : null}
                      </>
                    )}
                  </div>
                ) : null}

                {vaultWorkspacePanel === 'permissions' ? (
                  <div className="mx-4 mb-4 rounded-xl border border-white/10 bg-slate-900/55 p-4 space-y-3">
                    <p className="text-sm font-semibold text-white">Vault Permission Mapping</p>
                    <div className="grid gap-3 md:grid-cols-2">
                      <select
                        value={vaultPermissionSubjectType}
                        onChange={(event) => {
                          setVaultPermissionSubjectType(event.target.value as OrganizationVaultPermissionSubjectType);
                          setVaultPermissionSubjectId('');
                        }}
                        className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                      >
                        <option value="member">Member</option>
                        <option value="group">Group</option>
                      </select>
                      <select
                        value={vaultPermissionSubjectId}
                        onChange={(event) => setVaultPermissionSubjectId(event.target.value)}
                        className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                      >
                        <option value="">
                          {vaultPermissionSubjectType === 'member' ? 'Select member' : 'Select group'}
                        </option>
                        {vaultPermissionSubjectType === 'member'
                          ? members
                            .filter((member) => member.status === 'active')
                            .map((member) => (
                              <option key={member.id} value={member.id}>
                                {member.email || member.userId} ({member.role})
                              </option>
                            ))
                          : groups.map((group) => (
                            <option key={group.id} value={group.id}>
                              {group.name}
                            </option>
                          ))}
                      </select>
                    </div>

                    <div className="grid gap-2 md:grid-cols-2">
                      <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">Read<Switch checked={vaultPermissionDraft.canRead} onCheckedChange={(checked) => setVaultPermissionDraft((prev) => ({ ...prev, canRead: checked }))} /></label>
                      <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">Write<Switch checked={vaultPermissionDraft.canWrite} onCheckedChange={(checked) => setVaultPermissionDraft((prev) => ({ ...prev, canWrite: checked }))} /></label>
                      <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">Manage<Switch checked={vaultPermissionDraft.canManage} onCheckedChange={(checked) => setVaultPermissionDraft((prev) => ({ ...prev, canManage: checked }))} /></label>
                      <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">Export<Switch checked={vaultPermissionDraft.canExport} onCheckedChange={(checked) => setVaultPermissionDraft((prev) => ({ ...prev, canExport: checked }))} /></label>
                    </div>

                    <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={() => void handleUpsertVaultPermission()} disabled={isVaultActionBusy || !vaultPermissionSubjectId}>
                      Upsert Permission
                    </Button>

                    {vaultPermissionsAccessBlocked ? (
                      <p className="text-sm text-amber-300">Vault permission visibility requires manage scope.</p>
                    ) : vaultPermissions.length === 0 ? (
                      <p className="text-sm text-slate-400">No explicit permission mappings on this vault.</p>
                    ) : (
                      <div className="space-y-2">
                        {vaultPermissions.map((entry) => (
                          <div key={entry.id} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-slate-900/60 px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-sm text-white truncate">{entry.subjectLabel}</p>
                              <p className="text-xs text-slate-400">
                                {entry.subjectType} | read:{String(entry.canRead)} write:{String(entry.canWrite)} manage:{String(entry.canManage)} export:{String(entry.canExport)}
                              </p>
                            </div>
                            <Button type="button" variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" onClick={() => void handleRemoveVaultPermission(entry)} disabled={isVaultActionBusy}>
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
                <div className="mx-4 mb-4 rounded-xl border border-white/10 bg-slate-900/45 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">Vault Activity Timeline</p>
                      <p className="mt-1 text-xs text-slate-400">Real actions for selected vault: create/update/governance/permissions/items/key rotation.</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
                      onClick={() => void refreshActivity(selectedOrganizationId)}
                      disabled={isActivityLoading || !selectedOrganizationId}
                    >
                      {isActivityLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                      Refresh
                    </Button>
                  </div>
                  {activityAccessBlocked ? (
                    <p className="text-xs text-amber-300">Vault timeline requires audit visibility permission.</p>
                  ) : selectedVaultActivityEvents.length === 0 ? (
                    <p className="text-xs text-slate-400">No vault-scoped events in recent activity window yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {selectedVaultActivityEvents.map((event) => (
                        <div key={event.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                          <p className="text-sm font-semibold text-white">{event.actionType.replace(/_/g, ' ')}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {formatDateTime(event.createdAt || null)} | actor:{event.actor?.email || event.actor?.role || 'system'} | target:{event.targetType || 'n/a'}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
