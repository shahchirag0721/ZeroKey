import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { Archive, ArchiveRestore, ArrowRight, Check, ChevronDown, CircleAlert, Plus, RefreshCw, Search } from 'lucide-react';
import { useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog';
import { OrganizationVaultArtwork, type VaultArtworkKind } from './OrganizationVaultArtwork';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import '@/styles/organization-vaults.css';
import type {
  OrganizationActivityEvent,
  OrganizationGroupSummary,
  OrganizationMemberSummary,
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
  handleCreateVault: () => Promise<boolean>;
  vaultsState: DashboardResourceState;
  isVaultActionBusy: boolean;
  newVaultName: string;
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
  handleChangeVaultStatus?: (status: 'active' | 'archived') => Promise<boolean>;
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
  vaultsState,
  vaultPermissionsAccessBlocked,
  vaultSystemPassCount,
  vaultSystemChecks,
  vaultSystemPrimaryAction,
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
  const [createOpen, setCreateOpen] = useState(false);
  const [archiveVaultId, setArchiveVaultId] = useState('');
  const directoryList = useRef<HTMLDivElement>(null);
  const archiveButton = useRef<HTMLButtonElement>(null);
  const openItemsButton = useRef<HTMLButtonElement>(null);
  const views: { id: VaultWorkspacePanel; title: string; description: string; art: VaultArtworkKind }[] = [
    { id: 'settings', title: 'Settings', description: 'Identity & lifecycle', art: 'settings' },
    { id: 'keys', title: 'Key registry', description: 'Versions & rotation', art: 'keys' },
    { id: 'governance', title: 'Governance', description: 'Policies & inheritance', art: 'governance' },
    { id: 'permissions', title: 'Permissions', description: 'People & groups', art: 'permissions' },
  ];
  const canManageVault = !!selectedVault?.permissions.canManage;
  const directoryUnavailable = vaultsState === 'error' || vaultsState === 'restricted';
  const currentView = views.find(view => view.id === vaultWorkspacePanel)!;
  return (
    <div className="zk-vault-page">


      <section className="zk-vault-collection" aria-label="Vault collection">


        <div className="zk-vault-collection-intro">


          <OrganizationVaultArtwork kind="library" />


          <div>
            <p className="zk-vault-eyebrow">YOUR SHARED COLLECTION</p>
            <h2>A place for every team.</h2>
            <p>Organize your vaults. Keep access intentional.</p>
          </div>


        </div>


        <div className="zk-vault-collection-numbers" aria-label="Vault counts">


          <div>
            <strong>{directoryUnavailable ? '—' : vaultStats.active}</strong>
            <span>Active vaults</span>
          </div>


          <div>
            <strong>{directoryUnavailable ? '—' : vaultStats.archived}</strong>
            <span>Archived</span>
          </div>


          <div>
            <strong>{vaultPermissionsAccessBlocked || !selectedVault ? '—' : vaultStats.selectedPermissionRows}</strong>
            <span>Selected vault rules</span>
          </div>


        </div>


        <Dialog open={createOpen} onOpenChange={setCreateOpen}>


          <DialogTrigger asChild>
            <Button className="zk-vault-primary">
              <Plus size={16} />
              New vault
            </Button>
          </DialogTrigger>


          <DialogContent className="zk-vault-dialog">


            <OrganizationVaultArtwork kind="library" />


            <DialogTitle>Create a shared vault</DialogTitle>


            <DialogDescription>Give this collection a name your team will recognize.</DialogDescription>


            <form
              onSubmit={async event => {
                event.preventDefault();
                if (!await handleCreateVault()) return;
                setVaultDirectorySearch('');
                if (activeFocus === 'archived') navigateToTab('shared-vaults');
                if (directoryList.current) directoryList.current.scrollTop = 0;
                setCreateOpen(false);
              }}
              className="zk-vault-form"
            >


              <label>
                Vault name
                <Input
                  autoFocus
                  value={newVaultName}
                  onChange={event => setNewVaultName(event.target.value)}
                  placeholder="e.g. Product team"
                  required
                />
              </label>


              <label>
                Description
                <span>(optional)</span>
                <Textarea
                  value={newVaultDescription}
                  onChange={event => setNewVaultDescription(event.target.value)}
                  placeholder="What belongs in this vault?"
                />
              </label>


              <label>
                Department
                <span>(optional)</span>
                <Input
                  value={newVaultDepartmentTag}
                  onChange={event => setNewVaultDepartmentTag(event.target.value)}
                  placeholder="e.g. Engineering"
                />
              </label>


              <div className="zk-vault-actions">
                <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
                <Button
                  type="submit"
                  className="zk-vault-primary"
                  disabled={isVaultActionBusy || !selectedOrganizationId || !newVaultName.trim()}
                >{isVaultActionBusy ? <ZeroKeyMark className="h-4 w-4" /> : <Plus size={16} />} Create vault</Button>
              </div>


            </form>


          </DialogContent>


        </Dialog>


      </section>



      <div className="zk-vault-browser">


        <aside className="zk-vault-directory" aria-label="Vault directory">


          <header>
            <div>
              <p className="zk-vault-eyebrow">DIRECTORY</p>
              <h2>
                Shared vaults
                <span>{visibleVaultDirectoryRows.length}</span>
              </h2>
            </div>
          </header>


          <label className="zk-vault-search">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Find a vault"
              value={vaultDirectorySearch}
              onChange={event => setVaultDirectorySearch(event.target.value)}
              placeholder="Find a vault…"
            />
          </label>


          <div className="zk-vault-filters" role="group" aria-label="Vault status">
            {[['', 'All'], ['active', 'Active'], ['archived', 'Archived']].map(([focus, title]) => <button
              type="button"
              key={title}
              aria-pressed={activeFocus === focus}
              onClick={() => navigateToTab('shared-vaults', focus)}
            >{title}</button>)}
          </div>


          {directoryUnavailable && <div className="zk-vault-notice" role="status">
            <CircleAlert size={18} />
            <div>
              <strong>{vaultsState === 'restricted' ? 'Vault access is restricted' : 'Couldn’t refresh vaults'}</strong>
              <p>{vaultsState === 'restricted' ? 'Ask an organization administrator about your access.' : 'Available results may be out of date.'}</p>
              {vaultsState === 'error' && <Button variant="outline" disabled={isVaultsLoading} onClick={() => refreshVaults(selectedOrganizationId)}>Try again</Button>}
            </div>
          </div>}


          <div ref={directoryList} className="zk-vault-directory-list" aria-busy={isVaultsLoading}>
            {isVaultsLoading && !visibleVaultDirectoryRows.length ? <div className="zk-vault-empty" role="status">
              <ZeroKeyMark className="h-8 w-8" />
              <p>Loading shared vaults…</p>
            </div> : !visibleVaultDirectoryRows.length && !directoryUnavailable ? <div className="zk-vault-empty">
              <OrganizationVaultArtwork kind="library" />
              <h3>{vaultStats.total ? 'No matching vaults' : 'Your collection starts here'}</h3>
              <p>{vaultStats.total ? 'Try a different name or clear the filters.' : 'Create a vault for your team or project.'}</p>
              <Button
                variant="outline"
                onClick={() => { if (vaultStats.total) { setVaultDirectorySearch(''); navigateToTab('shared-vaults'); } else setCreateOpen(true); }}
              >{vaultStats.total ? 'Clear filters' : 'Create a vault'}</Button>
            </div> : visibleVaultDirectoryRows.map(vault => (
              <button
                type="button"
                key={vault.id}
                className="zk-vault-directory-row"
                aria-pressed={selectedVaultId === vault.id}
                onClick={() => setSelectedVaultId(vault.id)}
              >


                <span className="zk-vault-folder" data-archived={vault.status === 'archived'} aria-hidden="true">
                  <span>{(vault.name || 'V').slice(0, 1).toUpperCase()}</span>
                </span>


                <span className="zk-vault-directory-copy">
                  <strong title={vault.name || 'Untitled vault'}>{vault.name || 'Untitled vault'}</strong>
                  <small title={vault.departmentTag || undefined}>{vault.departmentTag || (vault.status === 'archived' ? 'Archived vault' : 'Shared collection')}</small>
                </span>
                <ArrowRight size={15} aria-hidden="true" />


              </button>
            ))}
          </div>


          <footer>
            <span>{directoryUnavailable ? 'Directory unavailable' : `${vaultStats.total} vaults in this organization`}</span>
            <button type="button" onClick={() => setCreateOpen(true)} aria-label="Create another vault">
              <Plus size={17} />
            </button>
          </footer>


        </aside>



        <section className="zk-vault-workspace" aria-label="Selected vault">
          {!selectedVault ? <div className="zk-vault-empty zk-vault-unselected">
            <OrganizationVaultArtwork kind="settings" />
            <h2>Select a vault to get started</h2>
            <p>Its settings, keys and access rules will appear here.</p>
          </div> : <>
            <header className="zk-vault-selected-header">


              <div className="zk-vault-selected-identity">
                <OrganizationVaultArtwork kind="settings" />
                <div>
                  <p className="zk-vault-eyebrow">
                    SELECTED VAULT
                    <span className="zk-vault-status" data-status={selectedVault.status}>{selectedVault.status}</span>
                  </p>
                  <h2>{selectedVault.name || 'Untitled vault'}</h2>
                  <p>{selectedVault.description || 'Manage this shared collection and the people who can use it.'}</p>
                </div>
              </div>


              <div className="zk-vault-selected-actions">
                {canManageVault && handleChangeVaultStatus && (selectedVault.status === 'archived'
                  ? <Button variant="outline" disabled={isVaultActionBusy} onClick={() => void handleChangeVaultStatus('active')}>
                      <ArchiveRestore size={16} /> Restore vault
                    </Button>
                  : <AlertDialog
                      open={archiveVaultId === selectedVault.id}
                      onOpenChange={open => {
                        if (!isVaultActionBusy) setArchiveVaultId(open ? selectedVault.id : '');
                      }}
                    >
                      <AlertDialogTrigger asChild>
                        <Button ref={archiveButton} variant="outline" disabled={isVaultActionBusy}><Archive size={16} /> Archive vault</Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent onCloseAutoFocus={event => {
                        if (!archiveButton.current && openItemsButton.current) {
                          event.preventDefault();
                          openItemsButton.current.focus({ preventScroll: true });
                        }
                      }}>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Archive {selectedVault.name || 'this vault'}?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This removes the vault from active use and keeps its items. You can find it under Archived and restore it later.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel disabled={isVaultActionBusy}>Cancel</AlertDialogCancel>
                          <Button disabled={isVaultActionBusy} onClick={async () => {
                            if (await handleChangeVaultStatus('archived')) setArchiveVaultId('');
                          }}>{isVaultActionBusy ? 'Archiving…' : 'Archive vault'}</Button>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>)}
                <Button ref={openItemsButton} className="zk-vault-primary" onClick={() => navigateToTab('items')}>
                  Open items <ArrowRight size={16} />
                </Button>
              </div>


              <div className="zk-vault-meta">
                <span>
                  Department
                  <strong>{selectedVault.departmentTag || 'Unassigned'}</strong>
                </span>
                <span>
                  Updated
                  <strong>{formatDateTime(selectedVault.updatedAt || null)}</strong>
                </span>
              </div>


            </header>
            <nav className="zk-vault-view-nav" aria-label="Selected vault views">{views.map(view => <button
              type="button"
              key={view.id}
              aria-current={vaultWorkspacePanel === view.id ? 'page' : undefined}
              onClick={() => setVaultWorkspacePanel(view.id)}
            >
              <OrganizationVaultArtwork kind={view.art} />
              <span>
                <strong>{view.title}</strong>
                <small>{view.description}</small>
              </span>
            </button>)}</nav>
            <div className="zk-vault-detail" aria-label={currentView.title}>
              {vaultWorkspacePanel === 'settings' && <div className="zk-vault-settings">


                <form onSubmit={event => { event.preventDefault(); void handleUpdateVault(); }} className="zk-vault-form">


                  <div className="zk-vault-section-title">
                    <div>
                      <p className="zk-vault-eyebrow">IDENTITY</p>
                      <h3>Make it easy to find.</h3>
                      <p>A clear name and description help everyone choose the right vault.</p>
                    </div>
                  </div>


                  <div className="zk-vault-fields">
                    <label>
                      Vault name
                      <Input
                        value={vaultEditName}
                        onChange={event => setVaultEditName(event.target.value)}
                        disabled={!canManageVault}
                        required
                      />
                    </label>
                    <label>
                      Department
                      <Input
                        value={vaultEditDepartmentTag}
                        onChange={event => setVaultEditDepartmentTag(event.target.value)}
                        disabled={!canManageVault}
                        placeholder="e.g. Engineering"
                      />
                    </label>
                  </div>


                  <label>
                    Description
                    <Textarea
                      value={vaultEditDescription}
                      onChange={event => setVaultEditDescription(event.target.value)}
                      disabled={!canManageVault}
                      placeholder="What belongs in this vault?"
                    />
                  </label>


                  {!canManageVault && <p className="zk-vault-hint">You can review this vault. Manage permission is required to change it.</p>}


                  <div className="zk-vault-actions">
                    <Button
                      type="submit"
                      className="zk-vault-primary"
                      disabled={!canManageVault || isVaultActionBusy || !vaultEditName.trim()}
                    >{isVaultActionBusy && <ZeroKeyMark className="h-4 w-4" />} Save changes</Button>
                  </div>


                </form>


              </div>}
              {vaultWorkspacePanel === 'keys' && <section className="zk-vault-keys">


                <div className="zk-vault-section-title">
                  <OrganizationVaultArtwork kind="keys" />
                  <div>
                    <p className="zk-vault-eyebrow">KEY REGISTRY</p>
                    <h3>Follow every version.</h3>
                    <p>Review the recorded key state and rotation requirements.</p>
                  </div>
                  <Button
                    variant="outline"
                    onClick={() => void refreshKeyHierarchy(selectedOrganizationId)}
                    disabled={isKeyHierarchyLoading}
                  >{isKeyHierarchyLoading ? <ZeroKeyMark className="h-4 w-4" /> : <RefreshCw size={15} />} Refresh keys</Button>
                </div>


                {keyHierarchyAccessBlocked ? <div className="zk-vault-notice">
                  <CircleAlert size={20} />
                  <p>Key registry visibility requires a manager, admin or owner role.</p>
                </div> : isKeyHierarchyLoading && !selectedVaultKeyState ? <p role="status">Loading key registry…</p> : !selectedVaultKeyState ? <div className="zk-vault-empty">
                  <h3>No key entry available</h3>
                  <p>Refresh to check the registry for this vault.</p>
                </div> : <>
                  <div className="zk-vault-key-passport">
                    <div>
                      <span>Current version</span>
                      <strong>v{selectedVaultKeyState.keyVersion}</strong>
                      <small>{selectedVaultKeyState.status}</small>
                    </div>
                    <dl>
                      <div>
                        <dt>Last rotated</dt>
                        <dd>{formatDateTime(selectedVaultKeyState.lastRotatedAt || null)}</dd>
                      </div>
                      <div>
                        <dt>Rotation required since</dt>
                        <dd>{selectedVaultKeyState.rotationRequiredAt ? formatDateTime(selectedVaultKeyState.rotationRequiredAt) : 'Not flagged'}</dd>
                      </div>
                    </dl>
                  </div>
                  <form className="zk-vault-form" onSubmit={event => { event.preventDefault(); void handleRotateVaultKeyState(); }}>
                    <h3>Request a key state rotation</h3>
                    <label>
                      Reason
                      <Input
                        value={vaultKeyRotateReason}
                        onChange={event => setVaultKeyRotateReason(event.target.value)}
                        placeholder="e.g. Team member offboarding"
                        disabled={!canManageVault}
                      />
                    </label>
                    <p className="zk-vault-hint">This action updates the key registry state. Item re-encryption is handled separately.</p>
                    <div className="zk-vault-actions">
                      <Button
                        className="zk-vault-primary"
                        type="submit"
                        disabled={!selectedVaultId || !canManageVault || vaultKeyRotationBusyId === selectedVaultId}
                      >{vaultKeyRotationBusyId === selectedVaultId && <ZeroKeyMark className="h-4 w-4" />} Rotate key state</Button>
                    </div>
                  </form>
                </>}


              </section>}
              {vaultWorkspacePanel === 'governance' ? (
                <div className="zk-vault-governance space-y-5">


                  <div className="zk-vault-section-title">


                    <OrganizationVaultArtwork kind="governance" />


                    <div>


                      <h3>Vault policy</h3>


                      <p className="mt-1 text-xs text-muted-foreground">Review the policy applied to this vault and adjust its overrides.</p>


                    </div>


                    <Button

                      type="button"

                      variant="outline"

                      className="h-8 border-border bg-card px-3 text-xs text-foreground hover:bg-card"

                      onClick={() => void refreshVaultGovernance(selectedOrganizationId, selectedVault.id)}

                      disabled={isVaultGovernanceLoading || !selectedOrganizationId}

                    >
                      {isVaultGovernanceLoading ? <ZeroKeyMark className="h-3.5 w-3.5 mr-1" /> : null}
                      Refresh
                    </Button>


                  </div>


                  <details className="zk-vault-defaults">
                    <summary>
                      Organization defaults
                      <span>Applies to vaults set to inherit</span>
                    </summary>
                    <div className="zk-vault-defaults-body">


                      <div className="flex flex-wrap items-center justify-between gap-2">


                        <div>


                          <p className="text-xs uppercase tracking-[0.12em] text-cyan-700">Defaults for this organization</p>


                          <p className="mt-1 text-xs text-cyan-700">
                            Changes apply to vaults whose policy mode is set to inherit.
                          </p>


                        </div>


                        {vaultGovernanceDefaultsDraft.updatedAt ? (
                          <p className="text-[11px] text-cyan-700">Updated: {formatDateTime(vaultGovernanceDefaultsDraft.updatedAt || null)}</p>
                        ) : null}


                      </div>


                      <div className="mt-3 zk-vault-fields">


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Default access approval</span>


                          <select

                            value={vaultGovernanceDefaultsDraft.accessApprovalMode}

                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({ ...prev, accessApprovalMode: event.target.value as OrganizationVaultAccessApprovalMode }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManagePolicies}

                          >
                            {vaultAccessApprovalModeOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Default export step-up</span>


                          <select

                            value={vaultGovernanceDefaultsDraft.exportStepUpMode}

                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({ ...prev, exportStepUpMode: event.target.value as OrganizationVaultGovernanceToggleMode }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManagePolicies}

                          >
                            {vaultGovernanceToggleOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Default device approval</span>


                          <select

                            value={vaultGovernanceDefaultsDraft.deviceApprovalMode}

                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({ ...prev, deviceApprovalMode: event.target.value as OrganizationVaultGovernanceToggleMode }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManagePolicies}

                          >
                            {vaultGovernanceToggleOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Standard sensitivity mode</span>


                          <select

                            value={vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.standard}

                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({
                              ...prev,
                              sensitivityAccessApprovalModes: {
                                ...prev.sensitivityAccessApprovalModes,
                                standard: event.target.value as OrganizationEffectiveVaultAccessApprovalMode,
                              },
                            }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManagePolicies}

                          >
                            {effectiveVaultAccessApprovalModeOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Sensitive mode</span>


                          <select

                            value={vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.sensitive}

                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({
                              ...prev,
                              sensitivityAccessApprovalModes: {
                                ...prev.sensitivityAccessApprovalModes,
                                sensitive: event.target.value as OrganizationEffectiveVaultAccessApprovalMode,
                              },
                            }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManagePolicies}

                          >
                            {effectiveVaultAccessApprovalModeOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Critical mode</span>


                          <select

                            value={vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.critical}

                            onChange={(event) => setVaultGovernanceDefaultsDraft((prev) => ({
                              ...prev,
                              sensitivityAccessApprovalModes: {
                                ...prev.sensitivityAccessApprovalModes,
                                critical: event.target.value as OrganizationEffectiveVaultAccessApprovalMode,
                              },
                            }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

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

                          className="zk-vault-primary"

                          onClick={() => void handleSaveVaultGovernanceDefaults()}

                          disabled={isVaultGovernanceDefaultsSaving || !selectedOrganizationId || !canManagePolicies}

                        >
                          {isVaultGovernanceDefaultsSaving ? <ZeroKeyMark className="h-4 w-4 mr-2" /> : null}
                          Save organization defaults
                        </Button>


                        {!canManagePolicies ? (
                          <p className="text-xs text-amber-700">Only owner/admin can edit organization-level governance defaults.</p>
                        ) : null}


                      </div>


                    </div>
                  </details>


                  {vaultGovernanceAccessBlocked ? (
                    <p className="text-xs text-amber-700">Vault governance visibility requires governance review access on this vault.</p>
                  ) : (
                    <>
                      <div className="zk-vault-policy-outcomes">


                        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-700">


                          <p className="uppercase tracking-[0.12em] opacity-80">Sensitivity</p>


                          <p className="mt-2 text-sm font-semibold text-foreground">{(vaultGovernanceSnapshot?.effective.sensitivity || vaultGovernanceDraft.sensitivity).replace(/_/g, ' ')}</p>


                          <p className="mt-1 text-[11px] text-cyan-700">Source: vault profile</p>


                        </div>


                        <div className="rounded-lg border border-violet-500/25 bg-violet-500/10 px-3 py-3 text-xs text-violet-700">


                          <p className="uppercase tracking-[0.12em] opacity-80">Access Approval</p>


                          <p className="mt-2 text-sm font-semibold text-foreground">{(vaultGovernanceSnapshot?.effective.accessApprovalMode || 'Unavailable').replace(/_/g, ' ')}</p>


                          <p className="mt-1 text-[11px] text-violet-700">Source: {resolveGovernanceFieldSource('accessApprovalMode')}</p>


                        </div>


                        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-3 text-xs text-emerald-700">


                          <p className="uppercase tracking-[0.12em] opacity-80">Export Step-up</p>


                          <p className="mt-2 text-sm font-semibold text-foreground">{vaultGovernanceSnapshot ? (vaultGovernanceSnapshot.effective.requireStepUpForExport ? 'Required' : 'Optional') : 'Unavailable'}</p>


                          <p className="mt-1 text-[11px] text-emerald-700">Source: {resolveGovernanceFieldSource('exportStepUpMode')}</p>


                        </div>


                        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-700">


                          <p className="uppercase tracking-[0.12em] opacity-80">Approval Risk Floor</p>


                          <p className="mt-2 text-sm font-semibold text-foreground">{(vaultGovernanceSnapshot?.effective.effectiveApprovalRisk || 'Unavailable').replace(/_/g, ' ')}</p>


                          <p className="mt-1 text-[11px] text-amber-700">Source: {resolveGovernanceFieldSource('effectiveApprovalRisk')}</p>


                        </div>


                      </div>

                      <div className="zk-vault-fields">


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Sensitivity tier</span>


                          <select

                            value={vaultGovernanceDraft.sensitivity}

                            onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, sensitivity: event.target.value as OrganizationVaultGovernanceSensitivity }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManageSelectedVaultGovernance}

                          >
                            {vaultGovernanceSensitivityOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Access approval mode</span>


                          <select

                            value={vaultGovernanceDraft.accessApprovalMode}

                            onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, accessApprovalMode: event.target.value as OrganizationVaultAccessApprovalMode }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManageSelectedVaultGovernance}

                          >
                            {vaultAccessApprovalModeOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Export step-up mode</span>


                          <select

                            value={vaultGovernanceDraft.exportStepUpMode}

                            onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, exportStepUpMode: event.target.value as OrganizationVaultGovernanceToggleMode }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManageSelectedVaultGovernance}

                          >
                            {vaultGovernanceToggleOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                        <label className="space-y-2 text-sm text-foreground">


                          <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Device approval mode</span>


                          <select

                            value={vaultGovernanceDraft.deviceApprovalMode}

                            onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, deviceApprovalMode: event.target.value as OrganizationVaultGovernanceToggleMode }))}

                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground"

                            disabled={!canManageSelectedVaultGovernance}

                          >
                            {vaultGovernanceToggleOptions.map((option) => (
                              <option key={option} value={option}>{option.replace(/_/g, ' ')}</option>
                            ))}
                          </select>


                        </label>


                      </div>

                      <label className="space-y-2 text-sm text-foreground">


                        <span className="block text-xs uppercase tracking-[0.12em] text-muted-foreground">Governance notes</span>


                        <Textarea

                          value={vaultGovernanceDraft.notes}

                          onChange={(event) => setVaultGovernanceDraft((prev) => ({ ...prev, notes: event.target.value }))}

                          placeholder="Optional justification or handling note for this vault."

                          className="min-h-[84px] border-border bg-card text-foreground"

                          disabled={!canManageSelectedVaultGovernance}

                        />


                      </label>

                      <div className="flex flex-wrap items-center gap-3">


                        <Button

                          type="button"

                          className="zk-vault-primary"

                          onClick={() => void handleSaveVaultGovernance()}

                          disabled={isVaultGovernanceSaving || !selectedOrganizationId || !canManageSelectedVaultGovernance}

                        >
                          {isVaultGovernanceSaving ? <ZeroKeyMark className="h-4 w-4 mr-2" /> : null}
                          Save vault policy
                        </Button>


                        <Button

                          type="button"

                          variant="outline"

                          className="border-border bg-card text-foreground hover:bg-card"

                          onClick={() => handleResetVaultGovernanceToInherit()}

                          disabled={!canManageSelectedVaultGovernance}

                        >
                          Use inherited modes
                        </Button>


                        {vaultGovernanceSnapshot?.updatedAt ? (
                          <p className="text-xs text-muted-foreground">Updated: {formatDateTime(vaultGovernanceSnapshot.updatedAt || null)}</p>
                        ) : null}


                      </div>
                      {!canManageSelectedVaultGovernance ? (
                        <p className="text-xs text-amber-700">Current role can review this vault governance profile but cannot change it.</p>
                      ) : null}
                      {vaultGovernanceSnapshot ? (
                        vaultGovernanceSnapshot.effective.inheritedFields.length ? (
                          <p className="text-xs text-muted-foreground">
                            Inherited fields: {vaultGovernanceSnapshot.effective.inheritedFields.join(', ')}
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground">This vault currently overrides all displayed governance controls.</p>
                        )
                      ) : null}
                    </>
                  )}


                </div>
              ) : null}


              {vaultWorkspacePanel === 'permissions' && <section className="zk-vault-permissions">


                <div className="zk-vault-section-title">
                  <OrganizationVaultArtwork kind="permissions" />
                  <div>
                    <p className="zk-vault-eyebrow">ACCESS MAPPING</p>
                    <h3>The right access for each person.</h3>
                    <p>Assign an explicit rule to a member or a group.</p>
                  </div>
                  <Button
                    variant="outline"
                    disabled={isVaultPermissionsLoading}
                    onClick={() => void refreshVaultPermissions(selectedOrganizationId, selectedVaultId)}
                  >
                    <RefreshCw size={15} />
                    Refresh rules
                  </Button>
                </div>


                {vaultPermissionsAccessBlocked ? <div className="zk-vault-notice">
                  <CircleAlert size={20} />
                  <p>Manage access is required to view this vault’s permission rules.</p>
                </div> : <>
                  <form
                    className="zk-vault-form"
                    onSubmit={event => { event.preventDefault(); void handleUpsertVaultPermission(); }}
                  >
                    <fieldset disabled={!canManageVault || isVaultActionBusy}>


                      <div className="zk-vault-fields">
                        <label>
                          Assign to
                          <select
                            value={vaultPermissionSubjectType}
                            onChange={event => { setVaultPermissionSubjectType(event.target.value as OrganizationVaultPermissionSubjectType); setVaultPermissionSubjectId(''); }}
                          >
                            <option value="member">Member</option>
                            <option value="group">Group</option>
                          </select>
                        </label>
                        <label>
                          {vaultPermissionSubjectType === 'member' ? 'Member' : 'Group'}
                          <select
                            value={vaultPermissionSubjectId}
                            onChange={event => setVaultPermissionSubjectId(event.target.value)}
                            required
                          >
                            <option value="">Choose {vaultPermissionSubjectType}</option>
                            {vaultPermissionSubjectType === 'member' ? members.filter(member => member.status === 'active').map(member => <option key={member.id} value={member.id}>{member.email || member.userId} ({member.role})</option>) : groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
                          </select>
                        </label>
                      </div>


                      <div className="zk-vault-capabilities">{([['canRead', 'Read', 'View shared items'], ['canWrite', 'Write', 'Create and edit items'], ['canManage', 'Manage', 'Maintain this vault'], ['canExport', 'Export', 'Export vault items']] as const).map(([key, title, description]) => <label key={key}>
                        <span>
                          <strong>{title}</strong>
                          <small>{description}</small>
                        </span>
                        <Switch
                          aria-label={title + ' permission'}
                          checked={vaultPermissionDraft[key]}
                          onCheckedChange={checked => setVaultPermissionDraft(prev => ({ ...prev, [key]: checked }))}
                        />
                      </label>)}</div>


                      <div className="zk-vault-actions">
                        <Button type="submit" className="zk-vault-primary" disabled={isVaultActionBusy || !vaultPermissionSubjectId}>Save permission rule</Button>
                      </div>


                    </fieldset>
                  </form>
                  <div className="zk-vault-rule-list">
                    <h3>
                      Assigned rules
                      <span>{vaultPermissions.length}</span>
                    </h3>
                    {isVaultPermissionsLoading && !vaultPermissions.length ? <p role="status">Loading permission rules…</p> : !vaultPermissions.length ? <p className="zk-vault-hint">No explicit rules recorded. Access may also come from organization roles and policies.</p> : vaultPermissions.map(entry => <article key={entry.id}>
                      <div>
                        <strong>{entry.subjectLabel}</strong>
                        <small>{entry.subjectType}</small>
                        <div className="zk-vault-rule-tags">{([['canRead', 'Read'], ['canWrite', 'Write'], ['canManage', 'Manage'], ['canExport', 'Export']] as const).map(([key, title]) => <span key={key} data-granted={entry[key]}>{entry[key] ? <Check size={12} /> : '−'} {title}</span>)}</div>
                      </div>
                      <Button
                        variant="outline"
                        disabled={!canManageVault || isVaultActionBusy}
                        onClick={() => void handleRemoveVaultPermission(entry)}
                        aria-label={'Remove rule for ' + entry.subjectLabel}
                      >Remove</Button>
                    </article>)}
                  </div>
                </>}


              </section>}
            </div>
            <details className="zk-vault-history">
              <summary>
                <OrganizationVaultArtwork kind="history" />
                <span>
                  <strong>Vault activity</strong>
                  <small>{activityAccessBlocked ? 'Requires audit access' : `${selectedVaultActivityEvents.length} events in the loaded activity window`}</small>
                </span>
                <ChevronDown size={17} />
              </summary>
              <div className="zk-vault-history-body">
                <Button
                  variant="outline"
                  disabled={isActivityLoading}
                  onClick={() => void refreshActivity(selectedOrganizationId)}
                >Refresh activity</Button>
                {activityAccessBlocked ? <p>Audit visibility is required to view these events.</p> : !selectedVaultActivityEvents.length ? <p>{isActivityLoading ? 'Loading activity…' : 'No events for this vault in the loaded activity window.'}</p> : <ol>{selectedVaultActivityEvents.map(event => <li key={event.id}>
                  <strong>{event.actionType.replace(/[_.]/g, ' ')}</strong>
                  <span>{event.actor?.email || event.actor?.role || 'System'}</span>
                  <time dateTime={event.createdAt}>{formatDateTime(event.createdAt || null)}</time>
                </li>)}</ol>}
              </div>
            </details>
          </>}
        </section>


      </div>


      <details className="zk-vault-checks">
        <summary>
          <span className="zk-vault-check-symbol">
            <Check size={18} />
          </span>
          <span>
            <strong>Operational checks</strong>
            <small>{vaultSystemPassCount} of {vaultSystemChecks.length} checks passed · Counts reflect the loaded records</small>
          </span>
          <ChevronDown size={18} />
        </summary>
        <div className="zk-vault-checks-body">
          <div className="zk-vault-section-title">
            <p>{vaultSystemPrimaryAction ? `${vaultSystemPrimaryAction.label} — ${vaultSystemPrimaryAction.detail}` : 'No action flagged by the loaded checks.'}</p>
            <Button
              variant="outline"
              onClick={() => void handleRefreshVaultControlPlane()}
              disabled={isVaultControlPlaneRefreshing}
            >{isVaultControlPlaneRefreshing ? <ZeroKeyMark className="h-4 w-4" /> : <RefreshCw size={15} />} Refresh checks</Button>
          </div>
          <div className="zk-vault-check-list">{vaultSystemChecks.map(check => <div key={check.id} data-status={check.status}>
            <span>{check.status === 'pass' ? <Check size={16} /> : <CircleAlert size={16} />}</span>
            <div>
              <strong>{check.label}</strong>
              <p>{check.detail}</p>
            </div>
            <small>{check.status === 'pass' ? 'Passed' : check.status === 'blocked' ? 'Restricted' : 'Review'}</small>
          </div>)}</div>
        </div>
      </details>


    </div>
  );
}
