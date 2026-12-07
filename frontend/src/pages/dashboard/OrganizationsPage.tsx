import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWorkspaceLifetime } from '@/hooks/useWorkspaceLifetime';
import { beginVaultRead } from '@/lib/vaultOperationGuard';
import LoadingState, { WorkspaceLoadError } from '@/components/LoadingState';
import axios from 'axios';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Building2,
  Clock3,
  FolderPlus,
  KeyRound,
  Plus,
  ShieldCheck,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import StepUpModal from '@/components/security/StepUpModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import SyncIndicator from '@/components/ui/SyncIndicator';
import '@/styles/organization-dashboard.css';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import WorkspaceIllustration from '@/components/workspace/WorkspaceIllustration';
import { secureRandomId } from '@/lib/cryptoRandom';
import {
  acceptOrganizationInviteById,
  acceptOrganizationInvite,
  addOrganizationGroupMember,
  listIncomingOrganizationInvites,
  createOrganizationContinuityPackage,
  createOrganizationVault,
  createOrganizationVaultItem,
  createOrganizationInvite,
  createOrganizationGroup,
  cancelOrganizationInvite,
  deleteOrganizationItem,
  createOrganizationWorkspace,
  deleteOrganizationWorkspace,
  deleteOrganizationGroup,
  decideOrganizationApproval,
  fetchOrganizationApprovalConfig,
  fetchOrganizationIdentitySettings,
  fetchOrganizationIntegrationOnboardingContract,
  fetchOrganizationIntegrationSettings,
  fetchOrganizationKeyHierarchy,
  fetchOrganizationPolicyEngineRules,
  fetchOrganizationPolicies,
  fetchOrganizationReportSchedules,
  fetchOrganizationReportTemplates,
  fetchOrganizationVaultGovernance,
  generateOrganizationReport,
  getApiErrorMessage,
  listOrganizationApprovalQueue,
  listOrganizationContinuityPackages,
  listOrganizationDeviceSessions,
  listOrganizationProvisioningEvents,
  issueOrganizationAccessGrant,
  listOrganizationItemVersions,
  listOrganizationActivity,
  listOrganizationGroups,
  listOrganizationMembers,
  listOrganizationPendingInvites,
  listOrganizationPendingGrantQueue,
  listOrganizationRoleMatrix,
  listOrganizations,
  listOrganizationVaultItems,
  listOrganizationVaultPermissions,
  listOrganizationVaults,
  leaveOrganizationMembership,
  moveOrganizationItem,
  offboardOrganizationMember,
  removeOrganizationVaultPermission,
  removeOrganizationGroupMember,
  revokeOrganizationDeviceSession,
  rotateOrganizationVaultKeyState,
  runOrganizationReportScheduleNow,
  runOrganizationIntegrationDeliveryTest,
  processOrganizationIntegrationDeliveryQueue,
  replayOrganizationIntegrationDelivery,
  rejectOrganizationInvite,
  restoreOrganizationItem,
  updateOrganizationIdentitySettings,
  updateOrganizationIntegrationSettings,
  updateOrganizationReportSchedules,
  updateOrganizationReportTemplates,
  updateOrganizationGroup,
  updateOrganizationItem,
  updateOrganizationPolicyEngineRules,
  updateOrganizationMemberRole,
  updateOrganizationMemberStatus,
  updateOrganizationContinuityPackageStatus,
  updateOrganizationPolicies,
  updateOrganizationVault,
  updateOrganizationVaultGovernance,
  upsertOrganizationVaultPermission,
  triggerOrganizationScimSyncNow,
  testOrganizationIdentityProvider,
  updateOrganizationApprovalConfig,
  DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING,
  type OrganizationActivityEvent,
  type OrganizationApprovalConfig,
  type OrganizationApprovalConfigMatrixEntry,
  type OrganizationApprovalQueueEntry,
  type OrganizationGroupSummary,
  type OrganizationGeneratedReport,
  type OrganizationIdentityConnectivityTestResult,
  type OrganizationIncomingInviteSummary,
  type OrganizationScimSyncResult,
  type OrganizationIdentitySettings,
  type OrganizationIntegrationProviderKey,
  type OrganizationIntegrationProviderState,
  type OrganizationIntegrationProviderPreset,
  type OrganizationIntegrationProviderObservability,
  type OrganizationIntegrationProviderOnboardingContract,
  type OrganizationIntegrationSigningMode,
  type OrganizationIntegrationDeliveryEvent,
  type OrganizationIntegrationSettings,
  type OrganizationKeyHierarchySnapshot,
  type OrganizationDeviceSessionStats,
  type OrganizationDeviceSessionSummary,
  type OrganizationItemPayload,
  type OrganizationItemSummary,
  type OrganizationItemType,
  type OrganizationItemVersionSummary,
  type OrganizationMemberStats,
  type OrganizationMemberSummary,
  type OrganizationOffboardResult,
  type OrganizationPendingInviteSummary,
  type OrganizationPolicyState,
  type OrganizationPolicyEngineActionType,
  type OrganizationPolicyEngineConditionField,
  type OrganizationPolicyEngineOperator,
  type OrganizationPolicyEngineRule,
  type OrganizationPolicyEngineScopeType,
  type OrganizationPendingGrantQueueEntry,
  type OrganizationProvisioningEvent,
  type OrganizationProvisioningEventProvider,
  type OrganizationProvisioningEventStatus,
  type OrganizationReportSchedule,
  type OrganizationReportTemplate,
  type OrganizationRoleMatrixEntry,
  type OrganizationRole,
  type OrganizationSummary,
  type OrganizationContinuityPackageSummary,
  type OrganizationContinuityPackageStatus,
  type OrganizationVaultPermissionEntry,
  type OrganizationVaultPermissionSubjectType,
  type OrganizationVaultSummary,
  type OrganizationVaultGovernanceProfile,
  type OrganizationVaultGovernanceSnapshot,
  type OrganizationVaultGovernanceToggleMode,
  type OrganizationVaultGovernanceDefaults,
  type OrganizationVaultAccessApprovalMode,
  type OrganizationEffectiveVaultAccessApprovalMode,
  type OrganizationVaultGovernanceSensitivity,
} from '@/lib/organizationApi';
import { getIntegrationPresetMap, resolveIntegrationPreset } from '@/lib/organizationIntegrationPresets';
import { requestStepUpChallenge, verifyStepUpChallenge, type StepUpChallenge } from '@/lib/stepUpApi';
import {
  credentialToAssertionPayload,
  requestPasskeyAssertionOptions,
  toNavigatorAssertionOptions,
  verifyPasskeyAssertion,
} from '@/lib/passkeysApi';
import {
  encodeBase64Utf8,
  useOrganizationItemCryptoRuntime,
} from '@/hooks/useOrganizationItemCryptoRuntime';
import { canOpenOrganizationSection, readOrganizationWorkspaceContext, writeOrganizationWorkspaceContext, type OrganizationTabGroup } from '@/lib/organizationWorkspaceContext';
import {
  OrganizationsAccessTab,
  type OrganizationAccessTabEntry,
  type OrganizationAccessTabId,
} from '@/components/workspace/OrganizationsAccessTab';
import '@/styles/organization-workspace.css';

const OrganizationsLifecyclePanels = lazy(() => import('./OrganizationsLifecyclePanels'));
const OrganizationsOverviewPanel = lazy(() => import('@/components/workspace/OrganizationsOverviewPanel').then((module) => ({
  default: module.OrganizationsOverviewPanel,
})));
const OrganizationsMembersPanel = lazy(() => import('@/components/workspace/OrganizationsMembersPanel').then((module) => ({
  default: module.OrganizationsMembersPanel,
})));
const OrganizationsRolesPanel = lazy(() => import('@/components/workspace/OrganizationsRolesPanel').then((module) => ({
  default: module.OrganizationsRolesPanel,
})));
const OrganizationsGroupsPanel = lazy(() => import('@/components/workspace/OrganizationsGroupsPanel').then((module) => ({
  default: module.OrganizationsGroupsPanel,
})));
const OrganizationsInviteRevokePanel = lazy(() => import('@/components/workspace/OrganizationsInviteRevokePanel').then((module) => ({
  default: module.OrganizationsInviteRevokePanel,
})));
const OrganizationsSharedVaultsPanel = lazy(() => import('@/components/workspace/OrganizationsSharedVaultsPanel').then((module) => ({
  default: module.OrganizationsSharedVaultsPanel,
})));
const OrganizationsItemsPanel = lazy(() => import('@/components/workspace/OrganizationsItemsPanel').then((module) => ({
  default: module.OrganizationsItemsPanel,
})));
const OrganizationsSecurityCenterPanel = lazy(() => import('@/components/workspace/OrganizationsSecurityCenterPanel').then((module) => ({
  default: module.OrganizationsSecurityCenterPanel,
})));
const OrganizationsPoliciesPanel = lazy(() => import('@/components/workspace/OrganizationsPoliciesPanel').then((module) => ({
  default: module.OrganizationsPoliciesPanel,
})));
const OrganizationsReportsPanel = lazy(() => import('@/components/workspace/OrganizationsReportsPanel').then((module) => ({
  default: module.OrganizationsReportsPanel,
})));
const OrganizationsApprovalsPanel = lazy(() => import('@/components/workspace/OrganizationsApprovalsPanel').then((module) => ({
  default: module.OrganizationsApprovalsPanel,
})));
const OrganizationsIdentityPanel = lazy(() => import('@/components/workspace/OrganizationsIdentityPanel').then((module) => ({
  default: module.OrganizationsIdentityPanel,
})));
const OrganizationsOffboardingPanel = lazy(() => import('@/components/workspace/OrganizationsOffboardingPanel').then((module) => ({
  default: module.OrganizationsOffboardingPanel,
})));
const OrganizationsPolicyEnginePanel = lazy(() => import('@/components/workspace/OrganizationsPolicyEnginePanel').then((module) => ({
  default: module.OrganizationsPolicyEnginePanel,
})));
const OrganizationsDeviceSessionsPanel = lazy(() => import('@/components/workspace/OrganizationsDeviceSessionsPanel').then((module) => ({
  default: module.OrganizationsDeviceSessionsPanel,
})));
const OrganizationsAuditLogsPanel = lazy(() => import('@/components/workspace/OrganizationsAuditLogsPanel').then((module) => ({
  default: module.OrganizationsAuditLogsPanel,
})));
const OrganizationsDashboardPanel = lazy(() => import('@/components/workspace/OrganizationsDashboardPanel').then((module) => ({
  default: module.OrganizationsDashboardPanel,
})));
const OrganizationsSectionHeaderPanel = lazy(() => import('@/components/workspace/OrganizationsSectionHeaderPanel').then((module) => ({
  default: module.OrganizationsSectionHeaderPanel,
})));
const OrganizationsSecuritySectionStripPanel = lazy(() => import('@/components/workspace/OrganizationsSecuritySectionStripPanel').then((module) => ({
  default: module.OrganizationsSecuritySectionStripPanel,
})));
const OrganizationsIdentityLifecycleStripPanel = lazy(() => import('@/components/workspace/OrganizationsIdentityLifecycleStripPanel').then((module) => ({
  default: module.OrganizationsIdentityLifecycleStripPanel,
})));
const OrganizationsVaultSectionStripPanel = lazy(() => import('@/components/workspace/OrganizationsVaultSectionStripPanel').then((module) => ({
  default: module.OrganizationsVaultSectionStripPanel,
})));
const OrganizationsSettingsSectionStripPanel = lazy(() => import('@/components/workspace/OrganizationsSettingsSectionStripPanel').then((module) => ({
  default: module.OrganizationsSettingsSectionStripPanel,
})));
const OrganizationHomeHeader = lazy(() => import('@/components/workspace/OrganizationHomeHeader').then(module => ({ default: module.OrganizationHomeHeader })));

async function warmOrganizationWorkspacePanelChunks() {
  await Promise.allSettled([
    import('./OrganizationsLifecyclePanels'),
    import('@/components/workspace/OrganizationsDashboardPanel'),
    import('@/components/workspace/OrganizationsOverviewPanel'),
    import('@/components/workspace/OrganizationsMembersPanel'),
    import('@/components/workspace/OrganizationsRolesPanel'),
    import('@/components/workspace/OrganizationsGroupsPanel'),
    import('@/components/workspace/OrganizationsInviteRevokePanel'),
    import('@/components/workspace/OrganizationsSharedVaultsPanel'),
    import('@/components/workspace/OrganizationsItemsPanel'),
    import('@/components/workspace/OrganizationsSecurityCenterPanel'),
    import('@/components/workspace/OrganizationsPoliciesPanel'),
    import('@/components/workspace/OrganizationsReportsPanel'),
    import('@/components/workspace/OrganizationsApprovalsPanel'),
    import('@/components/workspace/OrganizationsIdentityPanel'),
    import('@/components/workspace/OrganizationsPolicyEnginePanel'),
    import('@/components/workspace/OrganizationsOffboardingPanel'),
    import('@/components/workspace/OrganizationsAuditLogsPanel'),
    import('@/components/workspace/OrganizationsDeviceSessionsPanel'),
    import('@/components/workspace/OrganizationsSectionHeaderPanel'),
    import('@/components/workspace/OrganizationHomeHeader'),
    import('@/components/workspace/OrganizationsSecuritySectionStripPanel'),
    import('@/components/workspace/OrganizationsIdentityLifecycleStripPanel'),
    import('@/components/workspace/OrganizationsVaultSectionStripPanel'),
    import('@/components/workspace/OrganizationsSettingsSectionStripPanel'),
  ]);
}

type TabId =
  | 'dashboard'
  | 'overview'
  | 'org-creation'
  | 'members'
  | 'roles'
  | 'groups'
  | 'shared-vaults'
  | 'items'
  | 'invite-revoke'
  | 'security-center'
  | 'policies'
  | 'reports'
  | 'offboarding'
  | 'audit-logs'
  | 'approvals'
  | 'identity'
  | 'policy-engine'
  | 'device-sessions'
  | 'business-continuity'
  | 'integrations'
  | 'settings';

type AdminConsoleTabId =
  | 'dashboard'
  | 'members-admin'
  | 'groups-admin'
  | 'policies'
  | 'approvals-exceptions'
  | 'identity-integrations'
  | 'audit-logs'
  | 'recovery-continuity'
  | 'billing'
  | 'integrations';

type PendingStepUpAction =
  | 'save_policies'
  | 'save_vault_governance'
  | 'save_approval_config'
  | 'save_report_schedules'
  | 'generate_report_export'
  | 'run_report_schedule_export'
  | 'identity_provider_test'
  | 'offboard_member'
  | 'update_member_status'
  | 'leave_organization'
  | 'save_continuity_package'
  | 'update_continuity_package_status'
  | 'revoke_device_session'
  | 'rotate_vault_key_state';

type OrganizationReportType =
  | 'member_access'
  | 'vault_access'
  | 'sensitive_actions'
  | 'mfa_compliance'
  | 'offboarding_impact'
  | 'admin_activity'
  | 'audit_events'
  | 'policy_compliance';
type OrganizationItemStatusFilter = 'all' | 'active' | 'deleted';
type OrganizationSavedViewPreset = {
  id: string;
  label: string;
  description: string;
  tab: TabId;
  focus?: string;
};

const DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const TAB_IDS: TabId[] = [
  'dashboard',
  'overview',
  'org-creation',
  'members',
  'roles',
  'groups',
  'shared-vaults',
  'items',
  'invite-revoke',
  'security-center',
  'policies',
  'reports',
  'offboarding',
  'audit-logs',
  'approvals',
  'identity',
  'policy-engine',
  'device-sessions',
  'business-continuity',
  'integrations',
  'settings',
];

const ROLE_OPTIONS: OrganizationRole[] = ['owner', 'admin', 'manager', 'member', 'guest', 'auditor'];
const REPORT_TYPE_OPTIONS: Array<{ value: OrganizationReportType; label: string }> = [
  { value: 'member_access', label: 'Member Access' },
  { value: 'vault_access', label: 'Vault Access' },
  { value: 'sensitive_actions', label: 'Sensitive Actions' },
  { value: 'mfa_compliance', label: 'MFA Compliance' },
  { value: 'offboarding_impact', label: 'Offboarding Impact' },
  { value: 'admin_activity', label: 'Admin Activity' },
  { value: 'audit_events', label: 'Audit Events' },
  { value: 'policy_compliance', label: 'Policy Compliance' },
];
const MEMBER_LIFECYCLE_AUDIT_ACTION_TYPES = new Set([
  'member_suspended',
  'member_reactivated',
  'member_offboarded',
  'member_left',
]);
const DEFAULT_POLICIES: OrganizationPolicyState = {
  requireMfa: true,
  requireAdminPasskey: false,
  requireStepUpForExport: true,
  restrictExternalSharing: false,
  restrictQuickUnlock: true,
  sessionTimeoutMinutes: 30,
  requireDeviceApproval: false,
};
const EMPTY_MEMBER_STATS: OrganizationMemberStats = {
  total: 0,
  active: 0,
  pending: 0,
  suspended: 0,
  removed: 0,
};
const EMPTY_DEVICE_SESSION_STATS: OrganizationDeviceSessionStats = {
  total: 0,
  active: 0,
  expired: 0,
  revoked: 0,
  uniqueDevices: 0,
  membersWithSessions: 0,
};
const ROLE_LABELS: Record<OrganizationRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  manager: 'Manager',
  member: 'Member',
  guest: 'Guest',
  auditor: 'Auditor',
};
const ACCESS_SECTION_TABS: Array<{
  tab: TabId;
  label: string;
  icon: typeof Users;
  visibleFor: OrganizationRole[];
}> = [
  { tab: 'members', label: 'Members', icon: Users, visibleFor: ['owner', 'admin', 'manager'] },
  { tab: 'roles', label: 'Roles', icon: UserCog, visibleFor: ['owner', 'admin'] },
  { tab: 'groups', label: 'Groups', icon: Building2, visibleFor: ['owner', 'admin', 'manager'] },
  { tab: 'invite-revoke', label: 'Invite / Revoke', icon: KeyRound, visibleFor: ['owner', 'admin', 'manager'] },
  { tab: 'approvals', label: 'Approvals', icon: ShieldCheck, visibleFor: ['owner', 'admin'] },
  { tab: 'offboarding', label: 'Offboarding', icon: Clock3, visibleFor: ['owner', 'admin'] },
];
const VAULT_SECTION_TABS: Array<{
  tab: TabId;
  label: string;
  icon: typeof KeyRound;
}> = [
  { tab: 'shared-vaults', label: 'Shared Vaults', icon: KeyRound },
  { tab: 'items', label: 'Items', icon: Activity },
];
const SECURITY_SECTION_TABS: Array<{
  tab: TabId;
  label: string;
  icon: typeof ShieldCheck;
  focus?: string;
}> = [
  { tab: 'security-center', label: 'Security Center', icon: ShieldCheck },
  { tab: 'policies', label: 'Policies', icon: KeyRound },
  { tab: 'audit-logs', label: 'Audit Logs', icon: Activity, focus: 'recent' },
  { tab: 'reports', label: 'Reports', icon: AlertTriangle, focus: 'mfa_compliance' },
  { tab: 'policy-engine', label: 'Policy Engine', icon: UserCog },
];
const IDENTITY_LIFECYCLE_SECTION_TABS: Array<{
  tab: TabId;
  label: string;
  icon: typeof UserCog;
  focus?: string;
}> = [
  { tab: 'identity', label: 'Identity Setup', icon: UserCog },
  { tab: 'device-sessions', label: 'Session Control', icon: Activity, focus: 'active' },
  { tab: 'business-continuity', label: 'Continuity Check', icon: ShieldCheck, focus: 'active' },
  { tab: 'integrations', label: 'Integrations', icon: Building2 },
];
const ROLE_INTENT_SUMMARY: Record<OrganizationRole, string> = {
  owner: 'Full organization control, continuity ownership, and high-risk approval authority.',
  admin: 'Runs daily org administration, member/group governance, and policy enforcement.',
  manager: 'Scoped team/vault administration within assigned business boundaries.',
  member: 'Uses assigned shared vaults and items with least-privilege operational access.',
  guest: 'Narrow, explicitly shared access with restrictive read/write policy scope.',
  auditor: 'Read-only governance posture access for audit, reports, logs, and security review.',
};
const ROLE_VISUAL_META: Record<OrganizationRole, {
  icon: typeof Users;
  cardTone: string;
  chipTone: string;
}> = {
  owner: {
    icon: ShieldCheck,
    cardTone: 'border-violet-500/30 bg-gradient-to-br from-violet-500/20 to-violet-900/20',
    chipTone: 'border-violet-400/40 bg-violet-500/15 text-violet-700',
  },
  admin: {
    icon: UserCog,
    cardTone: 'border-cyan-500/30 bg-gradient-to-br from-cyan-500/20 to-cyan-900/20',
    chipTone: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-700',
  },
  manager: {
    icon: Building2,
    cardTone: 'border-emerald-500/30 bg-gradient-to-br from-emerald-500/20 to-emerald-900/20',
    chipTone: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-700',
  },
  member: {
    icon: Users,
    cardTone: 'border-blue-500/30 bg-gradient-to-br from-blue-500/20 to-blue-900/20',
    chipTone: 'border-blue-400/40 bg-blue-500/15 text-blue-700',
  },
  guest: {
    icon: KeyRound,
    cardTone: 'border-amber-500/30 bg-gradient-to-br from-amber-500/20 to-amber-900/20',
    chipTone: 'border-amber-400/40 bg-amber-500/15 text-amber-700',
  },
  auditor: {
    icon: Activity,
    cardTone: 'border-slate-400/30 bg-gradient-to-br from-slate-400/20 to-card',
    chipTone: 'border-slate-300/40 bg-slate-400/15 text-foreground',
  },
};
const accessTabsVisibleForRole = (role: OrganizationRole) => (
  ACCESS_SECTION_TABS
    .filter((entry) => entry.visibleFor.includes(role))
    .map((entry) => entry.label)
);
const DEFAULT_VAULT_PERMISSION_DRAFT = {
  canRead: true,
  canWrite: false,
  canManage: false,
  canExport: false,
};
const VAULT_GOVERNANCE_SENSITIVITY_OPTIONS: OrganizationVaultGovernanceSensitivity[] = ['standard', 'sensitive', 'critical'];
const VAULT_GOVERNANCE_TOGGLE_OPTIONS: OrganizationVaultGovernanceToggleMode[] = ['inherit', 'required', 'not_required'];
const VAULT_ACCESS_APPROVAL_MODE_OPTIONS: OrganizationVaultAccessApprovalMode[] = ['inherit', 'standard', 'require_approval', 'require_owner'];
const EFFECTIVE_VAULT_ACCESS_APPROVAL_MODE_OPTIONS: OrganizationEffectiveVaultAccessApprovalMode[] = ['standard', 'require_approval', 'require_owner'];
const DEFAULT_VAULT_GOVERNANCE_PROFILE: OrganizationVaultGovernanceProfile = {
  vaultId: '',
  sensitivity: 'standard',
  exportStepUpMode: 'inherit',
  deviceApprovalMode: 'inherit',
  accessApprovalMode: 'inherit',
  notes: '',
  updatedAt: '',
  updatedByMemberId: '',
};
const DEFAULT_VAULT_GOVERNANCE_DEFAULTS: OrganizationVaultGovernanceDefaults = {
  exportStepUpMode: 'inherit',
  deviceApprovalMode: 'inherit',
  accessApprovalMode: 'inherit',
  sensitivityAccessApprovalModes: {
    standard: 'standard',
    sensitive: 'require_approval',
    critical: 'require_owner',
  },
  updatedAt: '',
  updatedByMemberId: '',
};
const ORGANIZATION_ITEM_TYPES: OrganizationItemType[] = [
  'login',
  'secure-note',
  'card',
  'api-key',
  'server-credential',
  'database-credential',
  'totp-item',
  'attachment-item',
];
const ORGANIZATION_ITEM_TYPE_LABELS: Record<OrganizationItemType, string> = {
  login: 'Login',
  'secure-note': 'Secure Note',
  card: 'Card',
  'api-key': 'API Key',
  'server-credential': 'Server Credential',
  'database-credential': 'Database Credential',
  'totp-item': 'TOTP Item',
  'attachment-item': 'Attachment Item',
};
const EMPTY_ORGANIZATION_ITEM_PAYLOAD: OrganizationItemPayload = {
  title: '',
  username: '',
  password: '',
  url: '',
  notes: '',
  totpSeed: '',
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
const INTEGRATION_PROVIDER_LABELS: Record<OrganizationIntegrationProviderKey, string> = {
  splunk: 'Splunk',
  microsoftSentinel: 'Microsoft Sentinel',
  elastic: 'Elastic',
  datadog: 'Datadog',
  customWebhook: 'Custom Webhook',
  auditExportApi: 'Audit Export API',
};
const INTEGRATION_PROVIDER_KEYS = Object.keys(INTEGRATION_PROVIDER_LABELS) as OrganizationIntegrationProviderKey[];
const INTEGRATION_PRESET_MAP = getIntegrationPresetMap();
const DEFAULT_INTEGRATION_PROVIDER: OrganizationIntegrationProviderState = {
  enabled: false,
  status: 'not_connected',
  endpoint: '',
  lastSuccessAt: '',
  lastFailureAt: '',
  lastError: '',
  presetId: '',
  transport: 'custom',
  authType: 'none',
  timeoutMs: 5000,
  batchSize: 100,
  payloadLimitKb: 512,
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
const DEFAULT_INTEGRATION_OBSERVABILITY: OrganizationIntegrationProviderObservability = {
  queueDepth: 0,
  dueQueueCount: 0,
  totalEvents: 0,
  failedEvents: 0,
  replayedEvents: 0,
  consecutiveFailures: 0,
  lastStatus: '',
  lastHttpStatus: 0,
  lastAttemptAt: '',
};
const DEFAULT_INTEGRATION_PROVIDER_CATALOG: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderPreset[]> =
  INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    acc[key] = [...(INTEGRATION_PRESET_MAP[key] || [])];
    return acc;
  }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderPreset[]>);
const DEFAULT_INTEGRATION_PROVIDER_OBSERVABILITY_MAP: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderObservability> =
  INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    acc[key] = { ...DEFAULT_INTEGRATION_OBSERVABILITY };
    return acc;
  }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderObservability>);
function buildDefaultIntegrationOnboardingContractMap(): Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderOnboardingContract | null> {
  return INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    acc[key] = null;
    return acc;
  }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderOnboardingContract | null>);
}
function buildDefaultIntegrationProviderForKey(key: OrganizationIntegrationProviderKey): OrganizationIntegrationProviderState {
  const preset = resolveIntegrationPreset(key, '');
  return {
    ...DEFAULT_INTEGRATION_PROVIDER,
    presetId: preset?.id || '',
    transport: preset?.transport || 'custom',
    authType: preset?.authType || 'none',
    timeoutMs: preset?.timeoutMs || 5000,
    batchSize: preset?.batchSize || 100,
    payloadLimitKb: preset?.payloadLimitKb || 512,
    signingMode: preset?.signingMode || 'none',
    signatureVersion: preset?.signatureVersion || 1,
    signingKeyId: key,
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
  providers: INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    acc[key] = buildDefaultIntegrationProviderForKey(key);
    return acc;
  }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderState>),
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
const INCOMING_INVITES_POLL_INTERVAL_MS = 15000;
const ORG_TAB_BACKGROUND_PREFETCH_DELAY_MS = 2400;
const ORG_TAB_BACKGROUND_PREFETCH_STAGGER_MS = 900;
const CONTINUITY_POLICY_TYPES = [
  'multi_owner',
  'recovery_admin',
  'break_glass',
  'time_delay',
  'approval_quorum',
  'organization_regrant',
  'custom',
] as const;
const CONTINUITY_STATUS_OPTIONS: OrganizationContinuityPackageStatus[] = [
  'active',
  'pending',
  'disabled',
  'archived',
];
const OFFBOARD_REASON_OPTIONS = [
  { value: 'employee_departure', label: 'Employee Departure' },
  { value: 'contract_end', label: 'Contract End' },
  { value: 'role_change', label: 'Role Change' },
  { value: 'security_incident', label: 'Security Incident' },
  { value: 'policy_violation', label: 'Policy Violation' },
] as const;
const POLICY_ENGINE_SCOPE_OPTIONS: OrganizationPolicyEngineScopeType[] = ['organization', 'role', 'group', 'vault'];
const POLICY_ENGINE_CONDITION_FIELD_OPTIONS: OrganizationPolicyEngineConditionField[] = [
  'member_role',
  'member_status',
  'group_id',
  'vault_id',
  'vault_sensitivity',
  'action_type',
  'risk_level',
  'device_trust',
  'session_age_minutes',
  'geo_trust',
];
const POLICY_ENGINE_OPERATOR_OPTIONS: OrganizationPolicyEngineOperator[] = ['eq', 'neq', 'in', 'not_in', 'contains', 'gt', 'lt'];
const POLICY_ENGINE_ACTION_TYPE_OPTIONS: OrganizationPolicyEngineActionType[] = [
  'require_step_up',
  'require_approval',
  'block_action',
  'limit_export',
  'restrict_copy',
  'restrict_reveal',
  'session_reauth',
  'flag_risk',
];
const EMPTY_POLICY_ENGINE_RULE_DRAFT = {
  name: '',
  description: '',
  enabled: true,
  priority: 100,
  scopeType: 'organization' as OrganizationPolicyEngineScopeType,
  scopeId: '',
  conditionField: 'action_type' as OrganizationPolicyEngineConditionField,
  conditionOperator: 'eq' as OrganizationPolicyEngineOperator,
  conditionValue: '',
  actionType: 'require_step_up' as OrganizationPolicyEngineActionType,
  actionValue: '',
};
const PROVISIONING_PROVIDER_OPTIONS: Array<'all' | OrganizationProvisioningEventProvider> = [
  'all',
  'identity',
  'sso',
  'scim',
  'directory',
  'domain',
  'provisioning',
];
const PROVISIONING_STATUS_OPTIONS: Array<'all' | OrganizationProvisioningEventStatus> = [
  'all',
  'success',
  'warning',
  'failed',
  'info',
];
const TAB_GUIDANCE: Record<Exclude<TabId, 'dashboard' | 'overview' | 'org-creation'>, { label: string; title: string; accent: string; summary: string }> = {
  members: {
    label: 'Members',
    title: 'The people in your workspace.',
    accent: 'Know who has access.',
    summary: 'Find team members and review their roles and access.',
  },
  roles: {
    label: 'Roles',
    title: 'Give each role a purpose.',
    accent: 'Make permissions clear.',
    summary: 'Review what each role can do and manage role assignments.',
  },
  groups: {
    label: 'Groups',
    title: 'Bring your teams together.',
    accent: 'Manage shared access.',
    summary: 'Create groups, add members and review the teams you already have.',
  },
  'shared-vaults': {
    label: 'Shared vaults',
    title: 'Shared spaces for your team.',
    accent: 'Keep access in order.',
    summary: 'Manage your team’s vaults, access rules, and encryption keys.',
  },
  items: {
    label: 'Shared items',
    title: 'Your team’s essentials.',
    accent: 'Easy to find.',
    summary: 'Browse the records stored in your organization’s shared vaults.',
  },
  'invite-revoke': {
    label: 'Invitations & grants',
    title: 'Welcome new team members.',
    accent: 'Set the right access.',
    summary: 'Invite new members and review pending vault access.',
  },
  'security-center': {
    label: 'Security center',
    title: 'See where your team is exposed.',
    accent: 'Review what needs attention.',
    summary: 'Review risks affecting organization members and shared vaults.',
  },
  policies: {
    label: 'Policies',
    title: 'Set rules for your workspace.',
    accent: 'Apply them consistently.',
    summary: 'Manage authentication, sessions, exports, and sharing controls.',
  },
  reports: {
    label: 'Reports',
    title: 'Gather the details you need.',
    accent: 'Share a clear record.',
    summary: 'Generate security and access reports for reviews and compliance.',
  },
  offboarding: {
    label: 'Offboarding',
    title: 'When someone leaves.',
    accent: 'Close their access carefully.',
    summary: 'Review affected vaults, remove access and plan key rotation.',
  },
  'audit-logs': {
    label: 'Audit log',
    title: 'Follow what changed.',
    accent: 'See who made the change.',
    summary: 'Review role changes, invitations, policy updates, and access events.',
  },
  approvals: {
    label: 'Approvals',
    title: 'Review access requests.',
    accent: 'Decide with the details in view.',
    summary: 'Check the person, vault and risk before approving or denying a request.',
  },
  identity: {
    label: 'Identity',
    title: 'Manage how your team signs in.',
    accent: 'Keep identities in sync.',
    summary: 'Manage single sign-on, user provisioning, verified domains, and emergency access.',
  },
  'policy-engine': {
    label: 'Policy engine',
    title: 'Set conditions for sensitive actions.',
    accent: 'Review how they apply.',
    summary: 'Configure rules that apply to specific actions and risk levels.',
  },
  'device-sessions': {
    label: 'Device sessions',
    title: 'See what’s connected.',
    accent: 'Review devices and sessions.',
    summary: 'Track organization sessions and their approval status.',
  },
  'business-continuity': {
    label: 'Business continuity',
    title: 'Prepare for lost access.',
    accent: 'Keep recovery within reach.',
    summary: 'Review owner coverage and recovery controls for your organization.',
  },
  integrations: {
    label: 'Integrations',
    title: 'Connect your workspace tools.',
    accent: 'Send events where you need them.',
    summary: 'Manage connections for monitoring, audit events and automated workflows.',
  },
  settings: {
    label: 'Organization settings',
    title: 'Make this workspace yours.',
    accent: 'Set your organization defaults.',
    summary: 'Manage organization details, retention, notifications, and controls.',
  },
};

const TAB_GROUP_META: Record<OrganizationTabGroup, {
  label: string;
  summary: string;
  primaryTab: TabId;
}> = {
  overview: {
    label: 'Overview',
    summary: 'Workspace posture and baseline health.',
    primaryTab: 'overview',
  },
  access: {
    label: 'Access',
    summary: 'Members, groups, roles, invite/revoke, and approvals.',
    primaryTab: 'members',
  },
  vaults: {
    label: 'Vaults',
    summary: 'Shared vault domains and item management.',
    primaryTab: 'shared-vaults',
  },
  security: {
    label: 'Security',
    summary: 'Security center, policies, policy engine, reports, and audit.',
    primaryTab: 'security-center',
  },
  identityLifecycle: {
    label: 'Identity & Lifecycle',
    summary: 'Identity controls, sessions, and continuity.',
    primaryTab: 'identity',
  },
  settings: {
    label: 'Settings',
    summary: 'Workspace defaults and admin configuration.',
    primaryTab: 'settings',
  },
};

const TAB_GROUP_BY_TAB: Record<TabId, OrganizationTabGroup> = {
  dashboard: 'overview',
  overview: 'overview',
  'org-creation': 'overview',
  members: 'access',
  roles: 'access',
  groups: 'access',
  approvals: 'access',
  'invite-revoke': 'access',
  'shared-vaults': 'vaults',
  items: 'vaults',
  'security-center': 'security',
  policies: 'security',
  'policy-engine': 'security',
  reports: 'security',
  'audit-logs': 'security',
  identity: 'identityLifecycle',
  'device-sessions': 'identityLifecycle',
  'business-continuity': 'identityLifecycle',
  offboarding: 'access',
  integrations: 'identityLifecycle',
  settings: 'settings',
};

const ADMIN_TAB_BY_GROUP: Record<OrganizationTabGroup, AdminConsoleTabId> = {
  overview: 'dashboard',
  access: 'members-admin',
  vaults: 'dashboard',
  security: 'policies',
  identityLifecycle: 'identity-integrations',
  settings: 'dashboard',
};

const ADMIN_LINK_LABEL_BY_GROUP: Record<OrganizationTabGroup, string> = {
  overview: 'Open Admin Control Plane',
  access: 'Open Admin Delegated Roles',
  vaults: 'Open Admin Control Plane',
  security: 'Open Admin Policy Engine',
  identityLifecycle: 'Open Admin Identity',
  settings: 'Open Admin Console',
};

const ORGANIZATION_SAVED_VIEWS: OrganizationSavedViewPreset[] = [
  {
    id: 'ops-command',
    label: 'Ops Command',
    description: 'Overview + org health focus',
    tab: 'dashboard',
  },
  {
    id: 'access-review',
    label: 'Access Review',
    description: 'Active members with role governance',
    tab: 'members',
    focus: 'active',
  },
  {
    id: 'pending-approvals',
    label: 'Pending Approvals',
    description: 'Queue for grant and sensitive requests',
    tab: 'approvals',
    focus: 'pending',
  },
  {
    id: 'vault-ops',
    label: 'Vault Operations',
    description: 'Shared vault inventory',
    tab: 'shared-vaults',
    focus: 'active',
  },
  {
    id: 'identity-rollout',
    label: 'Identity Rollout',
    description: 'SSO/SCIM onboarding state',
    tab: 'identity',
  },
  {
    id: 'session-control',
    label: 'Session Control (Identity)',
    description: 'Active device sessions in Identity & Lifecycle',
    tab: 'device-sessions',
    focus: 'active',
  },
  {
    id: 'continuity-check',
    label: 'Continuity Check (Identity)',
    description: 'Active continuity packages in Identity & Lifecycle',
    tab: 'business-continuity',
    focus: 'active',
  },
];

function isTabId(value: string | null): value is TabId {
  return value !== null && TAB_IDS.includes(value as TabId);
}

function formatDateTime(value: string | null) {
  if (!value) return 'N/A';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'N/A';
  return DATE_TIME_FORMATTER.format(date);
}

function toCsvCell(value: unknown) {
  const raw = String(value ?? '');
  if (raw.includes(',') || raw.includes('"') || raw.includes('\n')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function toCsv(rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) return '';
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const lines = [
    columns.map((column) => toCsvCell(column)).join(','),
    ...rows.map((row) => columns.map((column) => toCsvCell(row[column])).join(',')),
  ];
  return lines.join('\n');
}

function triggerCsvDownload(filename: string, csvText: string) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function daysSince(value: string | null) {
  if (!value) return Number.POSITIVE_INFINITY;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return Number.POSITIVE_INFINITY;
  const diffMs = Date.now() - date.getTime();
  return Math.floor(Math.max(0, diffMs) / (1000 * 60 * 60 * 24));
}

function formatIntegrationStatus(status: OrganizationIntegrationProviderState['status']) {
  if (status === 'connected') return 'Connected';
  if (status === 'degraded') return 'Degraded';
  return 'Not connected';
}

function formatCapabilityLabel(value: string) {
  if (!value) return '';
  return value.replace(/_/g, ' ');
}

export default function OrganizationsPage() {
  const [directory, setDirectory] = useState(() => ({
    organizations: [] as OrganizationSummary[],
    selectedId: readOrganizationWorkspaceContext().organizationId,
  }));
  const [isOrganizationsLoading, setIsOrganizationsLoading] = useState(true);
  const [organizationListFailed, setOrganizationListFailed] = useState(false);
  const [organizationListFailure, setOrganizationListFailure] = useState<unknown>(null);
  const directoryRequest = useRef(0);
  const focusSwitchTo = useRef('');
  const inviteLinkTracker = useMemo(() => ({ lastHandledKey: '' }), []);
  const { organizations, selectedId } = directory;
  const selectedOrganization = organizations.find(org => org.id === selectedId);

  const refreshOrganizations = useCallback(async (preferredId?: string) => {
    const request = ++directoryRequest.current;
    setIsOrganizationsLoading(true);
    try {
      const rows = await listOrganizations();
      if (directoryRequest.current !== request) return;
      setDirectory(current => {
        const preferred = rows.find(org => org.id === preferredId);
        const selected = rows.find(org => org.id === current.selectedId);
        return { organizations: rows, selectedId: (preferred ?? selected ?? rows[0])?.id ?? '' };
      });
      setOrganizationListFailed(false);
      setOrganizationListFailure(null);
    } catch (error: unknown) {
      if (directoryRequest.current !== request) return;
      setOrganizationListFailed(true);
      setOrganizationListFailure(error);
      toast.error(getApiErrorMessage(error, 'Unable to load organizations.'));
    } finally {
      if (directoryRequest.current === request) setIsOrganizationsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshOrganizations();
    return () => { directoryRequest.current += 1; };
  }, [refreshOrganizations]);

  const selectOrganization = useCallback((organizationId: string) => {
    if (organizationId === selectedId || !organizations.some(org => org.id === organizationId)) return;
    focusSwitchTo.current = organizationId;
    setDirectory(current => {
      if (!current.organizations.some(org => org.id === organizationId)) return current;
      return { ...current, selectedId: organizationId };
    });
  }, [organizations, selectedId]);

  const focusOrganizationSelector = useCallback((select: HTMLSelectElement | null) => {
    if (select && focusSwitchTo.current && select.value === focusSwitchTo.current) {
      focusSwitchTo.current = '';
      select.focus({ preventScroll: true });
    }
  }, []);

  useEffect(() => {
    if (!selectedOrganization && (isOrganizationsLoading || organizationListFailed)) return;
    writeOrganizationWorkspaceContext({
      organizationId: selectedOrganization?.id || '',
      role: selectedOrganization?.role || 'member',
      memberStatus: selectedOrganization?.memberStatus || '',
      name: selectedOrganization?.name || '',
      updatedAt: selectedOrganization?.updatedAt || '',
    });
  }, [isOrganizationsLoading, organizationListFailed, selectedOrganization]);

  // Scope loaded records, drafts and in-flight responses to the selected organization.
  return <OrganizationWorkspace
    key={selectedOrganization?.id ?? ''}
    organizations={organizations}
    selectedOrganization={selectedOrganization ?? null}
    selectOrganization={selectOrganization}
    selectorRef={focusOrganizationSelector}
    refreshOrganizations={refreshOrganizations}
    isOrganizationsLoading={isOrganizationsLoading}
    organizationListFailed={organizationListFailed}
    organizationListFailure={organizationListFailure}
    inviteLinkTracker={inviteLinkTracker}
  />;
}

type OrganizationWorkspaceProps = {
  organizations: OrganizationSummary[];
  selectedOrganization: OrganizationSummary | null;
  selectOrganization: (id: string) => void;
  selectorRef: (select: HTMLSelectElement | null) => void;
  refreshOrganizations: (preferredId?: string) => Promise<void>;
  isOrganizationsLoading: boolean;
  organizationListFailed: boolean;
  organizationListFailure: unknown;
  inviteLinkTracker: { lastHandledKey: string };
};

function OrganizationWorkspace({
  organizations,
  selectedOrganization,
  selectOrganization,
  selectorRef,
  refreshOrganizations,
  isOrganizationsLoading,
  organizationListFailed,
  organizationListFailure,
  inviteLinkTracker,
}: OrganizationWorkspaceProps) {
  const selectedOrganizationId = selectedOrganization?.id ?? '';
  const [initialWorkspaceReady, setInitialWorkspaceReady] = useState(false);
  const [overviewGroupsState, setOverviewGroupsState] = useState<import('@/lib/organizationDashboardInsights').DashboardResourceState>('loading');
  const [accessStates, setAccessStates] = useState<Record<'roles' | 'approvals' | 'approvalConfig' | 'incoming' | 'sent', import('@/lib/organizationDashboardInsights').DashboardResourceState>>({ roles: 'loading', approvals: 'loading', approvalConfig: 'loading', incoming: 'loading', sent: 'loading' });
  const markAccessData = useCallback((resource: keyof typeof accessStates, state: import('@/lib/organizationDashboardInsights').DashboardResourceState) => {
    setAccessStates(current => ({ ...current, [resource]: state }));
  }, []);
  const [dashboardDataStates, setDashboardDataStates] = useState<import('@/lib/organizationDashboardInsights').DashboardDataStates>({ members: 'loading', vaults: 'loading', policies: 'loading', requests: 'loading', activity: 'loading' });
  const [dashboardPolicies, setDashboardPolicies] = useState<Pick<OrganizationPolicyState, 'requireMfa' | 'requireAdminPasskey'> | null>(null);
  const [activityHasMore, setActivityHasMore] = useState(false);
  const markDashboardData = useCallback((resource: import('@/lib/organizationDashboardInsights').DashboardResource, state: import('@/lib/organizationDashboardInsights').DashboardResourceState) => {
    setDashboardDataStates(current => ({ ...current, [resource]: state }));
  }, []);
  const {
    isUnlocked: canReadLegacyItems,
    canEncryptSharedItems,
    encryptPayloadEnvelope,
    decryptPayloadEnvelope,
    isV3ItemEnvelope,
  } = useOrganizationItemCryptoRuntime();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [vaults, setVaults] = useState<OrganizationVaultSummary[]>([]);
  const [selectedVaultId, setSelectedVaultId] = useState('');
  const [vaultWorkspacePanel, setVaultWorkspacePanel] = useState<'settings' | 'keys' | 'governance' | 'permissions'>('settings');
  const [vaultPermissions, setVaultPermissions] = useState<OrganizationVaultPermissionEntry[]>([]);
  const [roleMatrix, setRoleMatrix] = useState<OrganizationRoleMatrixEntry[]>([]);
  const [pendingGrantQueue, setPendingGrantQueue] = useState<OrganizationPendingGrantQueueEntry[]>([]);
  const [members, setMembers] = useState<OrganizationMemberSummary[]>([]);
  const [groups, setGroups] = useState<OrganizationGroupSummary[]>([]);
  const [memberStats, setMemberStats] = useState<OrganizationMemberStats>(EMPTY_MEMBER_STATS);
  const [activityEvents, setActivityEvents] = useState<OrganizationActivityEvent[]>([]);
  const [organizationItems, setOrganizationItems] = useState<OrganizationItemSummary[]>([]);
  const [itemVersions, setItemVersions] = useState<OrganizationItemVersionSummary[]>([]);
  const [selectedItemId, setSelectedItemId] = useState('');
  const getVaultLifetime = useWorkspaceLifetime(JSON.stringify([selectedVaultId, canReadLegacyItems]));
  const getItemLifetime = useWorkspaceLifetime(JSON.stringify([selectedVaultId, selectedItemId, canReadLegacyItems]));
  const itemRead = useRef<AbortController | null>(null);
  const versionRead = useRef<AbortController | null>(null);

  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgSlug, setNewOrgSlug] = useState('');
  const [deleteOrgConfirmText, setDeleteOrgConfirmText] = useState('');
  const [leaveOrgConfirmText, setLeaveOrgConfirmText] = useState('');
  const [isDeletingOrg, setIsDeletingOrg] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrganizationRole>('member');
  const [inviteAcceptToken, setInviteAcceptToken] = useState('');
  const [incomingInvites, setIncomingInvites] = useState<OrganizationIncomingInviteSummary[]>([]);
  const [showManualTokenFallback, setShowManualTokenFallback] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<OrganizationPendingInviteSummary[]>([]);
  const [inviteGroupIds, setInviteGroupIds] = useState<string[]>([]);
  const [inviteVaultId, setInviteVaultId] = useState('');
  const [inviteVaultAssignments, setInviteVaultAssignments] = useState<Array<{
    vaultId: string;
    canRead: boolean;
    canWrite: boolean;
    canManage: boolean;
    canExport: boolean;
  }>>([]);
  const [inviteVaultPermissionDraft, setInviteVaultPermissionDraft] = useState(DEFAULT_VAULT_PERMISSION_DRAFT);
  const [roleUpdateMemberId, setRoleUpdateMemberId] = useState('');
  const [memberStatusTargetId, setMemberStatusTargetId] = useState('');
  const [roleUpdateTarget, setRoleUpdateTarget] = useState<OrganizationRole>('member');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDescription, setNewGroupDescription] = useState('');
  const [newVaultName, setNewVaultName] = useState('');
  const [newVaultDescription, setNewVaultDescription] = useState('');
  const [newVaultDepartmentTag, setNewVaultDepartmentTag] = useState('');
  const [vaultEditName, setVaultEditName] = useState('');
  const [vaultEditDescription, setVaultEditDescription] = useState('');
  const [vaultEditDepartmentTag, setVaultEditDepartmentTag] = useState('');
  const [vaultGovernanceSnapshot, setVaultGovernanceSnapshot] = useState<OrganizationVaultGovernanceSnapshot | null>(null);
  const [vaultGovernanceDraft, setVaultGovernanceDraft] = useState<OrganizationVaultGovernanceProfile>(DEFAULT_VAULT_GOVERNANCE_PROFILE);
  const [vaultGovernanceDefaultsDraft, setVaultGovernanceDefaultsDraft] = useState<OrganizationVaultGovernanceDefaults>(DEFAULT_VAULT_GOVERNANCE_DEFAULTS);
  const [vaultPermissionSubjectType, setVaultPermissionSubjectType] = useState<OrganizationVaultPermissionSubjectType>('member');
  const [vaultPermissionSubjectId, setVaultPermissionSubjectId] = useState('');
  const [vaultPermissionDraft, setVaultPermissionDraft] = useState(DEFAULT_VAULT_PERMISSION_DRAFT);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [groupEditName, setGroupEditName] = useState('');
  const [groupEditDescription, setGroupEditDescription] = useState('');
  const [groupMemberToAssign, setGroupMemberToAssign] = useState('');
  const [offboardMemberId, setOffboardMemberId] = useState('');
  const [offboardReason, setOffboardReason] = useState('employee_departure');
  const [rotateAffectedVaults, setRotateAffectedVaults] = useState(true);
  const [offboardConfirmed, setOffboardConfirmed] = useState(false);
  const [lastOffboardResult, setLastOffboardResult] = useState<OrganizationOffboardResult | null>(null);
  const [policyDraft, setPolicyDraft] = useState<OrganizationPolicyState>(DEFAULT_POLICIES);
  const [policyEngineRules, setPolicyEngineRules] = useState<OrganizationPolicyEngineRule[]>([]);
  const [policyRuleDraft, setPolicyRuleDraft] = useState({ ...EMPTY_POLICY_ENGINE_RULE_DRAFT });
  const [identitySettings, setIdentitySettings] = useState<OrganizationIdentitySettings>(DEFAULT_IDENTITY_SETTINGS);
  const [identityDomainDraft, setIdentityDomainDraft] = useState('');
  const [identityBreakGlassDraft, setIdentityBreakGlassDraft] = useState('');
  const [provisioningEvents, setProvisioningEvents] = useState<OrganizationProvisioningEvent[]>([]);
  const [provisioningProviderFilter, setProvisioningProviderFilter] = useState<'all' | OrganizationProvisioningEventProvider>('all');
  const [provisioningStatusFilter, setProvisioningStatusFilter] = useState<'all' | OrganizationProvisioningEventStatus>('all');
  const [provisioningSearch, setProvisioningSearch] = useState('');
  const [integrationSettings, setIntegrationSettings] = useState<OrganizationIntegrationSettings>(DEFAULT_INTEGRATION_SETTINGS);
  const [integrationProviderCatalog, setIntegrationProviderCatalog] = useState<Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderPreset[]>>(DEFAULT_INTEGRATION_PROVIDER_CATALOG);
  const [integrationProviderObservability, setIntegrationProviderObservability] = useState<Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderObservability>>(DEFAULT_INTEGRATION_PROVIDER_OBSERVABILITY_MAP);
  const [integrationOnboardingContracts, setIntegrationOnboardingContracts] = useState<Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderOnboardingContract | null>>(buildDefaultIntegrationOnboardingContractMap);
  const [integrationOnboardingFocusProvider, setIntegrationOnboardingFocusProvider] = useState<OrganizationIntegrationProviderKey | ''>('');
  const [integrationWebhookDraft, setIntegrationWebhookDraft] = useState('');
  const [integrationSecretHintDraft, setIntegrationSecretHintDraft] = useState('');
  const [reportType, setReportType] = useState<OrganizationReportType>('member_access');
  const [reportRangeDays, setReportRangeDays] = useState<'7' | '30' | '90'>('30');
  const [reportRoleFilter, setReportRoleFilter] = useState<'all' | OrganizationRole>('all');
  const [reportActionFilter, setReportActionFilter] = useState('');
  const [reportTargetTypeFilter, setReportTargetTypeFilter] = useState('');
  const [serverGeneratedReport, setServerGeneratedReport] = useState<OrganizationGeneratedReport | null>(null);
  const [reportTemplates, setReportTemplates] = useState<OrganizationReportTemplate[]>([]);
  const [reportSchedules, setReportSchedules] = useState<OrganizationReportSchedule[]>([]);
  const [selectedReportTemplateId, setSelectedReportTemplateId] = useState('');
  const [runningReportScheduleId, setRunningReportScheduleId] = useState('');
  const [isReportTemplateBusy, setIsReportTemplateBusy] = useState(false);
  const [isReportScheduleBusy, setIsReportScheduleBusy] = useState(false);
  const [isGeneratingServerReport, setIsGeneratingServerReport] = useState(false);
  const [approvalConfig, setApprovalConfig] = useState<OrganizationApprovalConfig>({
    matrix: [],
    autoDenyAfterMinutes: 1440,
    updatedAt: '',
  });
  const [approvalMatrixDraft, setApprovalMatrixDraft] = useState<OrganizationApprovalConfigMatrixEntry[]>([]);
  const [approvalQueue, setApprovalQueue] = useState<OrganizationApprovalQueueEntry[]>([]);
  const [isApprovalQueueLoading, setIsApprovalQueueLoading] = useState(false);
  const [isApprovalConfigSaving, setIsApprovalConfigSaving] = useState(false);
  const [identityProviderTestEndpoint, setIdentityProviderTestEndpoint] = useState('');
  const [scimSyncRuntimeAuthHeader, setScimSyncRuntimeAuthHeader] = useState('');
  const [identityProviderTestResult, setIdentityProviderTestResult] = useState<OrganizationIdentityConnectivityTestResult | null>(null);
  const [lastScimSyncResult, setLastScimSyncResult] = useState<OrganizationScimSyncResult | null>(null);
  const [isIdentityProviderTesting, setIsIdentityProviderTesting] = useState(false);
  const [itemFormType, setItemFormType] = useState<OrganizationItemType>('login');
  const [itemFormPayload, setItemFormPayload] = useState<OrganizationItemPayload>(EMPTY_ORGANIZATION_ITEM_PAYLOAD);
  const [itemMoveTargetVaultId, setItemMoveTargetVaultId] = useState('');
  const [includeDeletedItems, setIncludeDeletedItems] = useState(false);
  const [itemSearchQuery, setItemSearchQuery] = useState('');
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [vaultDirectorySearch, setVaultDirectorySearch] = useState('');
  const [itemTypeFilter, setItemTypeFilter] = useState<'all' | OrganizationItemType>('all');
  const [itemStatusFilter, setItemStatusFilter] = useState<OrganizationItemStatusFilter>('all');
  const [continuityPackages, setContinuityPackages] = useState<OrganizationContinuityPackageSummary[]>([]);
  const [continuityPolicyTypeDraft, setContinuityPolicyTypeDraft] = useState<string>('multi_owner');
  const [continuityCiphertextDraft, setContinuityCiphertextDraft] = useState('');
  const [continuityIncludeArchived, setContinuityIncludeArchived] = useState(false);
  const [deviceSessionRows, setDeviceSessionRows] = useState<OrganizationDeviceSessionSummary[]>([]);
  const [deviceSessionStats, setDeviceSessionStats] = useState<OrganizationDeviceSessionStats>(EMPTY_DEVICE_SESSION_STATS);
  const [includeRevokedDeviceSessions, setIncludeRevokedDeviceSessions] = useState(false);
  const [keyHierarchy, setKeyHierarchy] = useState<OrganizationKeyHierarchySnapshot | null>(null);
  const [vaultKeyRotateReason, setVaultKeyRotateReason] = useState('manual_rotation');
  const [pendingVaultKeyRotateVaultId, setPendingVaultKeyRotateVaultId] = useState('');
  const [pendingContinuityStatusUpdate, setPendingContinuityStatusUpdate] = useState<{
    packageId: string;
    status: OrganizationContinuityPackageStatus;
  } | null>(null);
  const [pendingDeviceSessionRevokeId, setPendingDeviceSessionRevokeId] = useState('');
  const [pendingMemberStatusUpdate, setPendingMemberStatusUpdate] = useState<{
    memberId: string;
    status: 'active' | 'suspended';
  } | null>(null);
  const [pendingReportRunScheduleId, setPendingReportRunScheduleId] = useState('');

  const [isVaultsLoading, setIsVaultsLoading] = useState(false);
  const [isRolesLoading, setIsRolesLoading] = useState(false);
  const [isPendingGrantQueueLoading, setIsPendingGrantQueueLoading] = useState(false);
  const [isVaultPermissionsLoading, setIsVaultPermissionsLoading] = useState(false);
  const [isVaultGovernanceLoading, setIsVaultGovernanceLoading] = useState(false);
  const [isVaultGovernanceSaving, setIsVaultGovernanceSaving] = useState(false);
  const [isVaultGovernanceDefaultsSaving, setIsVaultGovernanceDefaultsSaving] = useState(false);
  const [isVaultActionBusy, setIsVaultActionBusy] = useState(false);
  const [isMembersLoading, setIsMembersLoading] = useState(false);
  const [isGroupsLoading, setIsGroupsLoading] = useState(false);
  const [isActivityLoading, setIsActivityLoading] = useState(false);
  const [isPoliciesLoading, setIsPoliciesLoading] = useState(false);
  const [isPolicyEngineLoading, setIsPolicyEngineLoading] = useState(false);
  const [isPolicyEngineSaving, setIsPolicyEngineSaving] = useState(false);
  const [isIdentityLoading, setIsIdentityLoading] = useState(false);
  const [isIdentitySaving, setIsIdentitySaving] = useState(false);
  const [isProvisioningEventsLoading, setIsProvisioningEventsLoading] = useState(false);
  const [isReportTemplatesLoading, setIsReportTemplatesLoading] = useState(false);
  const [isReportSchedulesLoading, setIsReportSchedulesLoading] = useState(false);
  const [isIntegrationLoading, setIsIntegrationLoading] = useState(false);
  const [isIntegrationSaving, setIsIntegrationSaving] = useState(false);
  const [integrationTestProviderKey, setIntegrationTestProviderKey] = useState<OrganizationIntegrationProviderKey | ''>('');
  const [integrationOnboardingLoadingKey, setIntegrationOnboardingLoadingKey] = useState<OrganizationIntegrationProviderKey | ''>('');
  const [integrationReplayDeliveryId, setIntegrationReplayDeliveryId] = useState('');
  const [isIntegrationQueueProcessing, setIsIntegrationQueueProcessing] = useState(false);
  const [isGroupActionBusy, setIsGroupActionBusy] = useState(false);
  const [isItemsLoading, setIsItemsLoading] = useState(false);
  const [isItemVersionsLoading, setIsItemVersionsLoading] = useState(false);
  const [isItemActionBusy, setIsItemActionBusy] = useState(false);
  const [isCreatingOrg, setIsCreatingOrg] = useState(false);
  const [isInviting, setIsInviting] = useState(false);
  const [isAcceptingInvite, setIsAcceptingInvite] = useState(false);
  const [isIncomingInvitesLoading, setIsIncomingInvitesLoading] = useState(false);
  const [isPendingInvitesLoading, setIsPendingInvitesLoading] = useState(false);
  const [incomingInviteActionBusyKey, setIncomingInviteActionBusyKey] = useState('');
  const [pendingInviteActionBusyId, setPendingInviteActionBusyId] = useState('');
  const [issuingGrantQueueKey, setIssuingGrantQueueKey] = useState('');
  const [isIssuingAllPendingGrants, setIsIssuingAllPendingGrants] = useState(false);
  const [isRoleUpdateBusy, setIsRoleUpdateBusy] = useState(false);
  const [isMemberStatusBusy, setIsMemberStatusBusy] = useState(false);
  const [isOffboarding, setIsOffboarding] = useState(false);
  const [isLeavingOrganization, setIsLeavingOrganization] = useState(false);
  const [isSavingPolicies, setIsSavingPolicies] = useState(false);
  const [isBootstrappingWorkspace, setIsBootstrappingWorkspace] = useState(false);
  const [isContinuityLoading, setIsContinuityLoading] = useState(false);
  const [isContinuityActionBusy, setIsContinuityActionBusy] = useState(false);
  const [continuityStatusBusyKey, setContinuityStatusBusyKey] = useState('');
  const [isDeviceSessionsLoading, setIsDeviceSessionsLoading] = useState(false);
  const [deviceSessionActionBusyId, setDeviceSessionActionBusyId] = useState('');
  const [isKeyHierarchyLoading, setIsKeyHierarchyLoading] = useState(false);
  const [isVaultControlPlaneRefreshing, setIsVaultControlPlaneRefreshing] = useState(false);
  const [vaultKeyRotationBusyId, setVaultKeyRotationBusyId] = useState('');

  const [lastInviteToken, setLastInviteToken] = useState('');
  const [lastInviteExpiresAt, setLastInviteExpiresAt] = useState('');
  const [lastInviteAcceptUrl, setLastInviteAcceptUrl] = useState('');
  const [lastOffboardVaultIds, setLastOffboardVaultIds] = useState<string[]>([]);
  const [lastPolicyUpdatedAt, setLastPolicyUpdatedAt] = useState('');
  const [lastPolicyEngineUpdatedAt, setLastPolicyEngineUpdatedAt] = useState('');
  const [lastIdentityUpdatedAt, setLastIdentityUpdatedAt] = useState('');
  const [lastIntegrationUpdatedAt, setLastIntegrationUpdatedAt] = useState('');
  const [lastContinuityUpdatedAt, setLastContinuityUpdatedAt] = useState('');
  const [membersAccessBlocked, setMembersAccessBlocked] = useState(false);
  const [rolesAccessBlocked, setRolesAccessBlocked] = useState(false);
  const [pendingGrantQueueAccessBlocked, setPendingGrantQueueAccessBlocked] = useState(false);
  const [groupsAccessBlocked, setGroupsAccessBlocked] = useState(false);
  const [vaultPermissionsAccessBlocked, setVaultPermissionsAccessBlocked] = useState(false);
  const [vaultGovernanceAccessBlocked, setVaultGovernanceAccessBlocked] = useState(false);
  const [activityAccessBlocked, setActivityAccessBlocked] = useState(false);
  const [itemsAccessBlocked, setItemsAccessBlocked] = useState(false);
  const [itemsLoadError, setItemsLoadError] = useState(false);
  const [continuityAccessBlocked, setContinuityAccessBlocked] = useState(false);
  const [deviceSessionsAccessBlocked, setDeviceSessionsAccessBlocked] = useState(false);
  const [keyHierarchyAccessBlocked, setKeyHierarchyAccessBlocked] = useState(false);

  const [stepUpChallenge, setStepUpChallenge] = useState<StepUpChallenge | null>(null);
  const [pendingStepUpAction, setPendingStepUpAction] = useState<PendingStepUpAction | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpRecoveryCode, setStepUpRecoveryCode] = useState('');
  const [useStepUpRecovery, setUseStepUpRecovery] = useState(false);
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [isInviteLinkAccepting, setIsInviteLinkAccepting] = useState(false);
  const incomingInviteTracker = useMemo(() => ({
    knownIds: [] as string[],
    hasLoaded: false,
  }), []);
  const tabDataHydrationTracker = useMemo(() => new Map<string, Set<string>>(), []);

  useEffect(() => {
    const timerId = window.setTimeout(() => {
      void warmOrganizationWorkspacePanelChunks();
    }, 320);

    return () => {
      window.clearTimeout(timerId);
    };
  }, []);

  const activeTab = useMemo(() => {
    const tab = searchParams.get('tab');
    const resolved = isTabId(tab) ? tab : 'dashboard';
    return resolved;
  }, [searchParams]);
  const activeFocus = useMemo(() => searchParams.get('focus') || '', [searchParams]);
  const activeTabGroup = useMemo(
    () => TAB_GROUP_BY_TAB[activeTab] || 'overview',
    [activeTab],
  );
  const activeTabGroupMeta = useMemo(
    () => TAB_GROUP_META[activeTabGroup],
    [activeTabGroup],
  );
  const navigateToTab = useCallback((tab: TabId, focus?: string, viewId?: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    if (focus) {
      next.set('focus', focus);
    } else {
      next.delete('focus');
    }
    if (viewId) {
      next.set('view', viewId);
    } else {
      next.delete('view');
    }
    setSearchParams(next);
  }, [searchParams, setSearchParams]);
  const openAdminConsole = useCallback((tab: AdminConsoleTabId) => {
    const next = new URLSearchParams();
    next.set('tab', tab);
    if (selectedOrganizationId) {
      next.set('org', selectedOrganizationId);
    }
    navigate(`/dashboard/admin?${next.toString()}`);
  }, [navigate, selectedOrganizationId]);
  const handleCopyCurrentViewLink = useCallback(async () => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', activeTab);
    if (activeFocus) {
      next.set('focus', activeFocus);
    } else {
      next.delete('focus');
    }
    const href = `${window.location.origin}/dashboard/organization?${next.toString()}`;
    try {
      await navigator.clipboard.writeText(href);
      toast.success('View link copied.');
    } catch {
      const input = document.createElement('textarea');
      input.value = href;
      input.setAttribute('readonly', 'true');
      input.style.position = 'absolute';
      input.style.left = '-9999px';
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      toast.success('View link copied.');
    }
  }, [activeFocus, activeTab, searchParams]);

  const encryptOrganizationItemPayload = useCallback(async (
    payload: OrganizationItemPayload,
    options?: {
      vaultId?: string;
      itemId?: string;
      itemType?: OrganizationItemType;
      itemVersion?: number;
      previousCiphertext?: string;
      actorMemberId?: string;
      createdByMemberId?: string;
    },
  ) => {
    const safeVaultId = String(options?.vaultId || selectedVaultId || '').trim();
    const matchedVaultState = keyHierarchy?.vaultKeys.find((entry) => entry.vaultId === safeVaultId) || null;
    const actorMemberId = String(
      options?.actorMemberId
      || organizations.find((entry) => entry.id === selectedOrganizationId)?.memberId
      || '',
    ).trim();
    const createdByMemberId = String(options?.createdByMemberId || actorMemberId || '').trim();

    return encryptPayloadEnvelope(payload, {
      binding: {
        organizationId: String(selectedOrganizationId || '').trim(),
        vaultId: safeVaultId,
        itemId: String(options?.itemId || '').trim(),
        itemType: String(options?.itemType || 'login').trim() || 'login',
        hierarchySchemaVersion: Math.max(1, Number(keyHierarchy?.schemaVersion || 1)),
        organizationRootKeyVersion: Math.max(1, Number(keyHierarchy?.organizationRootKey?.keyVersion || 1)),
        vaultKeyVersion: Math.max(1, Number(matchedVaultState?.keyVersion || 1)),
        itemVersion: Number.isInteger(options?.itemVersion) && Number(options?.itemVersion) > 0
          ? Number(options?.itemVersion)
          : 1,
        keyVersion: Math.max(1, Number(matchedVaultState?.keyVersion || 1)),
        grantVersion: Math.max(1, Number(matchedVaultState?.grantVersion || 1)),
        previousCiphertext: String(options?.previousCiphertext || '').trim() || undefined,
        actorMemberId: actorMemberId || undefined,
        createdByMemberId: createdByMemberId || undefined,
      },
    });
  }, [encryptPayloadEnvelope, keyHierarchy, organizations, selectedOrganizationId, selectedVaultId]);

  const decryptOrganizationItemPayload = useCallback(async (
    ciphertext: string,
    fallback: OrganizationItemPayload,
    options?: {
      vaultId?: string;
      itemId?: string;
      itemType?: OrganizationItemType;
      itemVersion?: number;
    },
    signal?: AbortSignal,
  ): Promise<OrganizationItemPayload> => {
    return decryptPayloadEnvelope(ciphertext, fallback, {
      signal,
      expectedBinding: {
        organizationId: String(selectedOrganizationId || '').trim() || undefined,
        vaultId: String(options?.vaultId || '').trim() || undefined,
        itemId: String(options?.itemId || '').trim() || undefined,
        itemType: String(options?.itemType || '').trim() || undefined,
        itemVersion: Number.isInteger(options?.itemVersion) && Number(options?.itemVersion) > 0
          ? Number(options?.itemVersion)
          : undefined,
      },
    });
  }, [decryptPayloadEnvelope, selectedOrganizationId]);

  const createOrganizationItemWrapHint = useCallback((vaultIdOverride?: string) => {
    const safeVaultId = String(vaultIdOverride || selectedVaultId || '').trim();
    const matchedVaultState = keyHierarchy?.vaultKeys.find((entry) => entry.vaultId === safeVaultId) || null;
    const actorMemberId = organizations.find((entry) => entry.id === selectedOrganizationId)?.memberId || '';
    return encodeBase64Utf8(JSON.stringify({
      v: 2,
      kind: 'organization-item-wrap-hint',
      mode: 'vault-key-session-wrap',
      scope: 'organization-item',
      organizationId: String(selectedOrganizationId || '').trim(),
      vaultId: safeVaultId,
      binding: {
        hierarchySchemaVersion: Math.max(1, Number(keyHierarchy?.schemaVersion || 1)),
        organizationRootKeyVersion: Math.max(1, Number(keyHierarchy?.organizationRootKey?.keyVersion || 1)),
        vaultKeyVersion: Math.max(1, Number(matchedVaultState?.keyVersion || 1)),
        grantVersion: Math.max(1, Number(matchedVaultState?.grantVersion || 1)),
        grantProvenanceDigest: String(matchedVaultState?.grantProvenanceDigest || '').trim() || undefined,
        actorMemberId: String(actorMemberId || '').trim() || undefined,
        issuedAt: new Date().toISOString(),
      },
    }));
  }, [keyHierarchy, organizations, selectedOrganizationId, selectedVaultId]);
  useEffect(() => {
    const viewId = searchParams.get('view');
    if (!viewId) return;
    const preset = ORGANIZATION_SAVED_VIEWS.find((entry) => entry.id === viewId);
    if (!preset) return;
    const currentTab = searchParams.get('tab');
    const currentFocus = searchParams.get('focus') || '';
    const presetFocus = preset.focus || '';
    if (currentTab === preset.tab && currentFocus === presetFocus) return;
    const next = new URLSearchParams(searchParams);
    next.set('tab', preset.tab);
    if (preset.focus) {
      next.set('focus', preset.focus);
    } else {
      next.delete('focus');
    }
    setSearchParams(next);
  }, [searchParams, setSearchParams]);
  const visibleAccessSectionTabs = useMemo(() => {
    const role = selectedOrganization?.role || 'member';
    return ACCESS_SECTION_TABS.filter((entry) => entry.visibleFor.includes(role));
  }, [selectedOrganization?.role]);
  const visibleAccessPanelTabs = useMemo<OrganizationAccessTabEntry[]>(
    () => visibleAccessSectionTabs.map((entry) => ({
      tab: entry.tab as OrganizationAccessTabId,
      label: entry.label,
    })),
    [visibleAccessSectionTabs],
  );
  const activeAccessPanelTab = useMemo<OrganizationAccessTabId>(() => {
    const activeMatch = visibleAccessSectionTabs.find((entry) => entry.tab === activeTab);
    if (activeMatch) return activeMatch.tab as OrganizationAccessTabId;
    const fallback = visibleAccessSectionTabs[0]?.tab;
    return (fallback || 'members') as OrganizationAccessTabId;
  }, [activeTab, visibleAccessSectionTabs]);
  useEffect(() => {
    if (activeTabGroup !== 'access') return;
    if (visibleAccessSectionTabs.length === 0) return;
    if (visibleAccessSectionTabs.some((entry) => entry.tab === activeTab)) return;
    navigateToTab(visibleAccessSectionTabs[0].tab);
  }, [activeTab, activeTabGroup, navigateToTab, visibleAccessSectionTabs]);

  const selectedGroup = useMemo(
    () => groups.find((group) => group.id === selectedGroupId) || null,
    [groups, selectedGroupId],
  );
  const groupStats = useMemo(() => {
    const total = groups.length;
    const empty = groups.filter((group) => group.memberCount === 0).length;
    const totalMemberMappings = groups.reduce((sum, group) => sum + group.memberCount, 0);
    const selectedMemberCount = selectedGroup?.members.length || 0;
    return {
      total,
      empty,
      totalMemberMappings,
      selectedMemberCount,
    };
  }, [groups, selectedGroup?.members.length]);
  const vaultStats = useMemo(() => {
    const total = vaults.length;
    const archived = vaults.filter((vault) => vault.status === 'archived').length;
    return {
      total,
      active: Math.max(0, total - archived),
      archived,
      selectedPermissionRows: vaultPermissions.length,
    };
  }, [vaultPermissions.length, vaults]);
  const selectedVault = useMemo(
    () => vaults.find((vault) => vault.id === selectedVaultId) || null,
    [vaults, selectedVaultId],
  );
  const selectedVaultKeyState = useMemo(
    () => keyHierarchy?.vaultKeys.find((entry) => entry.vaultId === selectedVaultId) || null,
    [keyHierarchy?.vaultKeys, selectedVaultId],
  );
  const selectedVaultActivityEvents = useMemo(() => {
    if (!selectedVault) return [];
    return activityEvents
      .filter((event) => {
        if (event.targetId === selectedVault.id) return true;
        if (event.metadata && typeof event.metadata.vaultId === 'string' && event.metadata.vaultId === selectedVault.id) return true;
        if (event.metadata && Array.isArray(event.metadata.rotationRequiredVaultIds)) {
          return event.metadata.rotationRequiredVaultIds.includes(selectedVault.id);
        }
        return false;
      })
      .slice(0, 12);
  }, [activityEvents, selectedVault]);
  const selectedItem = useMemo(
    () => organizationItems.find((item) => item.id === selectedItemId) || null,
    [organizationItems, selectedItemId],
  );
  const filteredOrganizationItems = useMemo(() => {
    const search = itemSearchQuery.trim().toLowerCase();
    return organizationItems.filter((item) => {
      if (itemTypeFilter !== 'all' && item.type !== itemTypeFilter) return false;
      if (itemStatusFilter === 'active' && item.deletedAt) return false;
      if (itemStatusFilter === 'deleted' && !item.deletedAt) return false;
      if (!search) return true;
      const haystack = [
        item.id,
        item.type,
        item.payload.title,
        item.payload.username,
        item.payload.url,
        item.payload.notes,
      ].join(' ').toLowerCase();
      return haystack.includes(search);
    });
  }, [itemSearchQuery, itemStatusFilter, itemTypeFilter, organizationItems]);
  const itemStats = useMemo(() => {
    const total = organizationItems.length;
    const deleted = organizationItems.filter((item) => Boolean(item.deletedAt)).length;
    return {
      total,
      active: Math.max(0, total - deleted),
      deleted,
      visible: filteredOrganizationItems.length,
    };
  }, [filteredOrganizationItems.length, organizationItems]);
  const actorRoleMatrixEntry = useMemo(
    () => roleMatrix.find((entry) => entry.role === (selectedOrganization?.role || 'member')) || null,
    [roleMatrix, selectedOrganization?.role],
  );
  const actorAssignableRoles = useMemo(() => actorRoleMatrixEntry?.canAssign || [], [actorRoleMatrixEntry]);
  const inviteAssignableRoles = useMemo(
    () => (actorAssignableRoles.length > 0 ? actorAssignableRoles : ROLE_OPTIONS),
    [actorAssignableRoles],
  );
  const roleAssignableCount = actorAssignableRoles.length;
  const roleSelectedMember = useMemo(
    () => members.find((member) => member.id === roleUpdateMemberId) || null,
    [members, roleUpdateMemberId],
  );
  const roleActiveMembers = useMemo(
    () => members.filter((member) => member.status === 'active'),
    [members],
  );
  const roleTotalCapabilities = useMemo(
    () => roleMatrix.reduce((acc, entry) => acc + entry.capabilities.length, 0),
    [roleMatrix],
  );
  const currentOrganizationRole = useMemo<OrganizationRole>(
    () => selectedOrganization?.role || 'guest',
    [selectedOrganization?.role],
  );
  const currentAdminCapabilities = useMemo(
    () => new Set((selectedOrganization?.adminCapabilities || []).map((entry) => String(entry || '').trim().toLowerCase()).filter(Boolean)),
    [selectedOrganization?.adminCapabilities],
  );
  const hasAdminCapability = useCallback(
    (capability: string) => currentAdminCapabilities.has(String(capability || '').trim().toLowerCase()),
    [currentAdminCapabilities],
  );
  const canOpenAdminConsole = useMemo(
    () => Boolean(selectedOrganizationId) && (
      currentOrganizationRole === 'owner' ||
      currentOrganizationRole === 'admin' ||
      currentOrganizationRole === 'manager' ||
      currentAdminCapabilities.size > 0
    ),
    [currentAdminCapabilities.size, currentOrganizationRole, selectedOrganizationId],
  );
  const adminConsoleTargetTab = useMemo(
    () => ADMIN_TAB_BY_GROUP[activeTabGroup],
    [activeTabGroup],
  );
  const adminConsoleLinkLabel = useMemo(
    () => ADMIN_LINK_LABEL_BY_GROUP[activeTabGroup],
    [activeTabGroup],
  );
  const canManagePolicies = useMemo(
    () => (
      currentOrganizationRole === 'owner'
      || currentOrganizationRole === 'admin'
      || hasAdminCapability('policy_write')
    ),
    [currentOrganizationRole, hasAdminCapability],
  );
  const canManagePolicyEngineRules = useMemo(
    () => canManagePolicies || hasAdminCapability('policy_write'),
    [canManagePolicies, hasAdminCapability],
  );
  const canManageIdentitySettings = useMemo(
    () => canManagePolicies || hasAdminCapability('identity_write'),
    [canManagePolicies, hasAdminCapability],
  );
  const canManageIntegrationSettings = useMemo(
    () => canManagePolicies || hasAdminCapability('integration_write'),
    [canManagePolicies, hasAdminCapability],
  );
  const canManageOrganizationSettings = canManagePolicies;
  const canManageReportTemplates = useMemo(
    () => currentOrganizationRole === 'owner' || currentOrganizationRole === 'admin' || currentOrganizationRole === 'manager',
    [currentOrganizationRole],
  );
  const canCreateReportSchedules = useMemo(
    () => currentOrganizationRole === 'owner' || currentOrganizationRole === 'admin',
    [currentOrganizationRole],
  );
  const canRunReportSchedules = useMemo(
    () => currentOrganizationRole === 'owner' || currentOrganizationRole === 'admin' || currentOrganizationRole === 'manager',
    [currentOrganizationRole],
  );
  const canManageSelectedVaultGovernance = useMemo(() => {
    if (!selectedVault) return false;
    if (currentOrganizationRole === 'owner' || currentOrganizationRole === 'admin') return true;
    return currentOrganizationRole === 'manager' && selectedVault.permissions.canManage;
  }, [currentOrganizationRole, selectedVault]);
  useEffect(() => {
    if (currentOrganizationRole !== 'auditor') return;
    const blockedTabs: TabId[] = ['members', 'roles', 'groups', 'invite-revoke', 'approvals', 'offboarding', 'shared-vaults', 'items', 'settings'];
    if (!blockedTabs.includes(activeTab)) return;
    navigateToTab('overview');
  }, [activeTab, currentOrganizationRole, navigateToTab]);
  const canManageRoleAssignments = useMemo(
    () => currentOrganizationRole === 'owner' || currentOrganizationRole === 'admin',
    [currentOrganizationRole],
  );
  const roleAssignmentBlockedReason = useMemo(
    () => (canManageRoleAssignments ? '' : 'Role updates are restricted to owner/admin in this organization.'),
    [canManageRoleAssignments],
  );
  const roleVisibleAccessLabels = useMemo<Record<OrganizationRole, string[]>>(() => ({
    owner: accessTabsVisibleForRole('owner'),
    admin: accessTabsVisibleForRole('admin'),
    manager: accessTabsVisibleForRole('manager'),
    member: accessTabsVisibleForRole('member'),
    guest: accessTabsVisibleForRole('guest'),
    auditor: accessTabsVisibleForRole('auditor'),
  }), []);
  const organizationReadinessChecks = useMemo(() => {
    const activeOwners = members.filter((member) => member.role === 'owner' && member.status === 'active').length;
    return [
      { id: 'org', label: 'Organization created', done: Boolean(selectedOrganizationId) },
      { id: 'vault', label: 'Shared vaults configured', done: vaults.length > 0 },
      { id: 'group', label: 'Groups configured', done: groups.length > 0 },
      { id: 'policy', label: 'Security policy loaded', done: dashboardDataStates.policies === 'ready' && dashboardPolicies !== null },
      { id: 'owner', label: 'Multiple active owners', done: activeOwners >= 2 },
    ];
  }, [groups.length, dashboardDataStates.policies, dashboardPolicies, members, selectedOrganizationId, vaults.length]);
  const organizationNeedsBootstrap = Boolean(selectedOrganizationId) && (groups.length === 0 || vaults.length === 0);
  const activeOwnersCount = useMemo(
    () => members.filter((member) => member.role === 'owner' && member.status === 'active').length,
    [members],
  );
  const ownerLeaveBlocked = useMemo(
    () => (selectedOrganization?.role || '') === 'owner' && activeOwnersCount <= 1,
    [activeOwnersCount, selectedOrganization?.role],
  );
  const canLeaveCurrentOrganization = useMemo(
    () => Boolean(selectedOrganizationId && selectedOrganization?.memberId),
    [selectedOrganization?.memberId, selectedOrganizationId],
  );
  const privilegedMembersCount = useMemo(
    () => members.filter((member) => (member.role === 'owner' || member.role === 'admin') && member.status === 'active').length,
    [members],
  );
  const staleMembers = useMemo(
    () => members.filter((member) => member.status === 'active' && daysSince(member.lastActiveAt) >= 30),
    [members],
  );
  const inactiveMembers = useMemo(
    () => members.filter((member) => member.status !== 'active'),
    [members],
  );
  const canOffboardOwners = useMemo(
    () => (selectedOrganization?.role || '') === 'owner',
    [selectedOrganization?.role],
  );
  const offboardingCandidates = useMemo(
    () => members.filter((member) => {
      if (member.status === 'removed') return false;
      if (member.id === selectedOrganization?.memberId) return false;
      if (!canOffboardOwners && member.role === 'owner') return false;
      return true;
    }),
    [canOffboardOwners, members, selectedOrganization?.memberId],
  );
  const selectedOffboardMember = useMemo(
    () => offboardingCandidates.find((member) => member.id === offboardMemberId) || null,
    [offboardMemberId, offboardingCandidates],
  );
  const offboardMemberGroups = useMemo(() => {
    if (!selectedOffboardMember) return [];
    return groups.filter((group) => group.members.some((entry) => entry.memberId === selectedOffboardMember.id));
  }, [groups, selectedOffboardMember]);
  const offboardPendingGrantEntries = useMemo(() => {
    if (!selectedOffboardMember) return [];
    return pendingGrantQueue.filter((entry) => entry.memberId === selectedOffboardMember.id);
  }, [pendingGrantQueue, selectedOffboardMember]);
  const offboardScopedVaultIds = useMemo(() => {
    const scoped = new Set<string>();
    offboardPendingGrantEntries.forEach((entry) => scoped.add(entry.vaultId));
    if (selectedOffboardMember?.activeGrantCount) {
      const fallbackCount = selectedOffboardMember.activeGrantCount;
      if (scoped.size < fallbackCount) {
        for (let index = scoped.size; index < fallbackCount; index += 1) {
          scoped.add(`grant_scope_${index + 1}`);
        }
      }
    }
    return Array.from(scoped);
  }, [offboardPendingGrantEntries, selectedOffboardMember?.activeGrantCount]);
  const offboardOwnerRisk = useMemo(() => (
    selectedOffboardMember?.role === 'owner' && activeOwnersCount <= 2
  ), [activeOwnersCount, selectedOffboardMember?.role]);
  const offboardReadinessChecks = useMemo(() => {
    const checks = [
      { id: 'select', label: 'Select member', done: Boolean(selectedOffboardMember) },
      { id: 'impact', label: 'Review access impact', done: Boolean(selectedOffboardMember) },
      { id: 'sessions', label: 'Sessions/devices will be revoked', done: true },
      { id: 'groups', label: 'Group & direct vault links cleanup', done: true },
      { id: 'rotation', label: 'Vault rotation path prepared', done: rotateAffectedVaults || offboardScopedVaultIds.length === 0 },
      { id: 'confirm', label: 'Operator confirmation', done: offboardConfirmed },
    ];
    return checks;
  }, [offboardConfirmed, offboardScopedVaultIds.length, rotateAffectedVaults, selectedOffboardMember]);
  const archivedVaultCount = useMemo(
    () => vaults.filter((vault) => vault.status === 'archived').length,
    [vaults],
  );
  const pendingGrantQueueByKey = useMemo(() => {
    const map = new Map<string, OrganizationPendingGrantQueueEntry>();
    pendingGrantQueue.forEach((entry) => {
      map.set(`${entry.memberId}:${entry.vaultId}`, entry);
    });
    return map;
  }, [pendingGrantQueue]);
  const approvalQueueStats = useMemo(() => {
    const stats = {
      pending: 0,
      ready: 0,
      denied: 0,
      escalated: 0,
      pendingOwner: 0,
    };
    approvalQueue.forEach((entry) => {
      if (entry.status === 'ready') stats.ready += 1;
      else if (entry.status === 'denied') stats.denied += 1;
      else if (entry.status === 'escalated') stats.escalated += 1;
      else if (entry.status === 'pending_owner') stats.pendingOwner += 1;
      else stats.pending += 1;
    });
    return stats;
  }, [approvalQueue]);
  const pendingApprovalsCount = useMemo(() => {
    if (approvalQueue.length > 0) {
      return approvalQueue.filter((entry) => (
        entry.status === 'pending' || entry.status === 'escalated' || entry.status === 'pending_owner'
      )).length;
    }
    return pendingGrantQueue.length;
  }, [approvalQueue, pendingGrantQueue.length]);
  const inviteDraftStats = useMemo(() => ({
    roleOptions: inviteAssignableRoles.length,
    groupMappings: inviteGroupIds.length,
    vaultScopes: inviteVaultAssignments.length,
    queueEntries: pendingGrantQueue.length,
  }), [inviteAssignableRoles.length, inviteGroupIds.length, inviteVaultAssignments.length, pendingGrantQueue.length]);
  const incomingInvitesCount = incomingInvites.length;
  const unresolvedRiskCount = useMemo(() => {
    let score = 0;
    if (!policyDraft.requireMfa) score += 1;
    if (!policyDraft.requireAdminPasskey) score += 1;
    if (activeOwnersCount < 2) score += 1;
    if (staleMembers.length > 0) score += 1;
    if (archivedVaultCount > 0) score += 1;
    if (pendingApprovalsCount > 0) score += 1;
    return score;
  }, [activeOwnersCount, archivedVaultCount, pendingApprovalsCount, policyDraft.requireAdminPasskey, policyDraft.requireMfa, staleMembers.length]);
  const organizationSecurityScore = useMemo(
    () => Math.max(35, 100 - unresolvedRiskCount * 9),
    [unresolvedRiskCount],
  );

  const securityAlertsLast7Days = useMemo(
    () => activityEvents.filter((event) => daysSince(event.createdAt) <= 7).length,
    [activityEvents],
  );
  const activityEventsLast24HoursCount = useMemo(
    () => activityEvents.filter((event) => daysSince(event.createdAt) <= 1).length,
    [activityEvents],
  );
  const memberLifecycleAuditEventCount = useMemo(
    () => activityEvents.filter((event) => MEMBER_LIFECYCLE_AUDIT_ACTION_TYPES.has(String(event.actionType || '').toLowerCase())).length,
    [activityEvents],
  );
  const securityRecommendations = useMemo(() => {
    const items: string[] = [];
    if (!policyDraft.requireMfa) items.push('Enable mandatory MFA for all organization members.');
    if (!policyDraft.requireAdminPasskey) items.push('Require passkey for admin and owner roles.');
    if (activeOwnersCount < 2) items.push('Add at least one backup owner for continuity resilience.');
    if (staleMembers.length > 0) items.push(`Review ${staleMembers.length} stale active members for access cleanup.`);
    if (pendingApprovalsCount > 0) items.push(`Resolve ${pendingApprovalsCount} pending grant approvals.`);
    if (items.length === 0) items.push('Maintain current baseline and schedule weekly access reviews.');
    return items.slice(0, 5);
  }, [activeOwnersCount, pendingApprovalsCount, policyDraft.requireAdminPasskey, policyDraft.requireMfa, staleMembers.length]);
  const focusedSecurityRecommendations = useMemo(() => {
    if (activeTab !== 'security-center' || !activeFocus) return securityRecommendations;
    const memberRiskMatches = securityRecommendations.filter((point) => /member|contractor|access cleanup/i.test(point));
    const rotationMatches = securityRecommendations.filter((point) => /rotate|rotation/i.test(point));
    const privilegedMatches = securityRecommendations.filter((point) => /admin|owner|passkey|mfa/i.test(point));
    if (activeFocus === 'members-risk' && memberRiskMatches.length > 0) return memberRiskMatches;
    if (activeFocus === 'rotation' && rotationMatches.length > 0) return rotationMatches;
    if (activeFocus === 'privileged' && privilegedMatches.length > 0) return privilegedMatches;
    return securityRecommendations;
  }, [activeFocus, activeTab, securityRecommendations]);
  const securityFocusLabel = useMemo(() => {
    if (activeTab !== 'security-center' || !activeFocus) return '';
    if (activeFocus === 'members-risk') return 'Members Risk';
    if (activeFocus === 'rotation') return 'Rotation';
    if (activeFocus === 'privileged') return 'Privileged';
    return activeFocus;
  }, [activeFocus, activeTab]);
  const reportRangeLimitDays = useMemo(
    () => Number.parseInt(reportRangeDays, 10) || 30,
    [reportRangeDays],
  );
  const scopedActivityEvents = useMemo(
    () => activityEvents.filter((event) => daysSince(event.createdAt) <= reportRangeLimitDays),
    [activityEvents, reportRangeLimitDays],
  );
  const reportRows = useMemo<Array<Record<string, string | number | boolean>>>(() => {
    if (
      serverGeneratedReport
      && serverGeneratedReport.type === reportType
      && serverGeneratedReport.rangeDays === reportRangeLimitDays
      && (serverGeneratedReport.roleFilter || 'all') === reportRoleFilter
      && (serverGeneratedReport.actionFilter || '') === reportActionFilter.trim()
      && (serverGeneratedReport.targetTypeFilter || '') === reportTargetTypeFilter.trim()
    ) {
      return serverGeneratedReport.rows.map((row) => {
        const safeRow = row as Record<string, unknown>;
        const normalized: Record<string, string | number | boolean> = {};
        Object.entries(safeRow).forEach(([key, value]) => {
          if (typeof value === 'number' || typeof value === 'boolean') {
            normalized[key] = value;
          } else {
            normalized[key] = String(value ?? '');
          }
        });
        return normalized;
      });
    }

    const actionSearch = reportActionFilter.trim().toLowerCase();
    const targetTypeSearch = reportTargetTypeFilter.trim().toLowerCase();

    if (reportType === 'member_access') {
      return members
        .filter((member) => reportRoleFilter === 'all' || member.role === reportRoleFilter)
        .filter((member) => daysSince(member.lastActiveAt) <= reportRangeLimitDays || member.status !== 'active')
        .filter((member) => !actionSearch || `${member.email} ${member.userId}`.toLowerCase().includes(actionSearch))
        .filter((member) => !targetTypeSearch || `member ${member.id}`.includes(targetTypeSearch))
        .map((member) => ({
          member_id: member.id,
          email: member.email || member.userId,
          role: member.role,
          status: member.status,
          groups: member.groupCount,
          active_grants: member.activeGrantCount,
          last_active: formatDateTime(member.lastActiveAt),
        }));
    }

    if (reportType === 'vault_access') {
      return vaults
        .filter((vault) => !actionSearch || `${vault.name} ${vault.description}`.toLowerCase().includes(actionSearch))
        .filter((vault) => !targetTypeSearch || `vault ${vault.id}`.includes(targetTypeSearch))
        .map((vault) => ({
          vault_id: vault.id,
          name: vault.name,
          status: vault.status,
          can_read: vault.permissions.canRead,
          can_write: vault.permissions.canWrite,
          can_manage: vault.permissions.canManage,
          can_export: vault.permissions.canExport,
          updated_at: formatDateTime(vault.updatedAt),
        }));
    }

    if (reportType === 'sensitive_actions') {
      return scopedActivityEvents
        .filter((event) => {
          const action = event.actionType.toLowerCase();
          return action.includes('reveal')
            || action.includes('copy')
            || action.includes('export')
            || action.includes('policy')
            || action.includes('offboard')
            || action.includes('role');
        })
        .filter((event) => reportRoleFilter === 'all' || event.actor?.role === reportRoleFilter)
        .filter((event) => !actionSearch || event.actionType.toLowerCase().includes(actionSearch))
        .filter((event) => !targetTypeSearch || event.targetType.toLowerCase().includes(targetTypeSearch))
        .map((event) => ({
          time: formatDateTime(event.createdAt),
          action: event.actionType,
          actor: event.actor?.email || 'system',
          actor_role: event.actor?.role || 'n/a',
          target_type: event.targetType || 'n/a',
          target_id: event.targetId || 'n/a',
        }));
    }

    if (reportType === 'mfa_compliance') {
      return members
        .filter((member) => reportRoleFilter === 'all' || member.role === reportRoleFilter)
        .map((member) => ({
          member: member.email || member.userId,
          role: member.role,
          status: member.status,
          mfa_policy_required: policyDraft.requireMfa,
          compliance: policyDraft.requireMfa && member.status === 'active' ? 'required' : 'not-required',
          passkey_policy_for_admin: policyDraft.requireAdminPasskey && (member.role === 'owner' || member.role === 'admin')
            ? 'required'
            : 'optional',
        }));
    }

    if (reportType === 'offboarding_impact') {
      return [
        ...lastOffboardVaultIds.map((vaultId) => ({
          category: 'rotation_required_vault',
          identifier: vaultId,
          detail: 'Vault key rotation flagged by latest offboarding flow',
        })),
        ...staleMembers.map((member) => ({
          category: 'stale_member_access',
          identifier: member.email || member.userId,
          detail: `Last active ${formatDateTime(member.lastActiveAt)} | role ${member.role}`,
        })),
      ].filter((row) => !actionSearch || `${row.category} ${row.identifier} ${row.detail}`.toLowerCase().includes(actionSearch));
    }

    if (reportType === 'audit_events') {
      return scopedActivityEvents
        .filter((event) => reportRoleFilter === 'all' || event.actor?.role === reportRoleFilter)
        .filter((event) => !actionSearch || event.actionType.toLowerCase().includes(actionSearch))
        .filter((event) => !targetTypeSearch || event.targetType.toLowerCase().includes(targetTypeSearch))
        .map((event) => ({
          timestamp: formatDateTime(event.createdAt),
          actor: event.actor?.email || 'system',
          actor_role: event.actor?.role || 'n/a',
          action: event.actionType,
          target_type: event.targetType || 'n/a',
          target_id: event.targetId || 'n/a',
        }));
    }

    if (reportType === 'policy_compliance') {
      const policyRows = [
        {
          control: 'require_mfa',
          expected: 'enabled',
          current: policyDraft.requireMfa ? 'enabled' : 'disabled',
          compliance: policyDraft.requireMfa ? 'pass' : 'fail',
        },
        {
          control: 'require_admin_passkey',
          expected: 'enabled',
          current: policyDraft.requireAdminPasskey ? 'enabled' : 'disabled',
          compliance: policyDraft.requireAdminPasskey ? 'pass' : 'fail',
        },
        {
          control: 'require_step_up_for_export',
          expected: 'enabled',
          current: policyDraft.requireStepUpForExport ? 'enabled' : 'disabled',
          compliance: policyDraft.requireStepUpForExport ? 'pass' : 'fail',
        },
        {
          control: 'require_device_approval',
          expected: 'enabled',
          current: policyDraft.requireDeviceApproval ? 'enabled' : 'disabled',
          compliance: policyDraft.requireDeviceApproval ? 'pass' : 'fail',
        },
      ];
      return policyRows
        .filter((row) => !actionSearch || `${row.control} ${row.current} ${row.compliance}`.includes(actionSearch))
        .filter((row) => !targetTypeSearch || row.control.includes(targetTypeSearch));
    }

    return scopedActivityEvents
      .filter((event) => event.actor && (event.actor.role === 'owner' || event.actor.role === 'admin'))
      .filter((event) => reportRoleFilter === 'all' || event.actor?.role === reportRoleFilter)
      .filter((event) => !actionSearch || event.actionType.toLowerCase().includes(actionSearch))
      .filter((event) => !targetTypeSearch || event.targetType.toLowerCase().includes(targetTypeSearch))
      .map((event) => ({
        time: formatDateTime(event.createdAt),
        actor: event.actor?.email || 'system',
        role: event.actor?.role || 'n/a',
        action: event.actionType,
        target: `${event.targetType || 'n/a'}:${event.targetId || 'n/a'}`,
      }));
  }, [
    lastOffboardVaultIds,
    members,
    policyDraft.requireAdminPasskey,
    policyDraft.requireDeviceApproval,
    policyDraft.requireMfa,
    policyDraft.requireStepUpForExport,
    reportActionFilter,
    reportRangeLimitDays,
    reportRoleFilter,
    reportTargetTypeFilter,
    reportType,
    serverGeneratedReport,
    scopedActivityEvents,
    staleMembers,
    vaults,
  ]);
  const reportColumns = useMemo(() => (
    reportRows.length > 0 ? Object.keys(reportRows[0]) : []
  ), [reportRows]);
  const selectedReportTemplate = useMemo(
    () => reportTemplates.find((entry) => entry.id === selectedReportTemplateId) || null,
    [reportTemplates, selectedReportTemplateId],
  );
  const identityProvisioningSignals = useMemo(
    () => provisioningEvents.slice(0, 12),
    [provisioningEvents],
  );
  const integrationProviderCards = useMemo(() => (
    INTEGRATION_PROVIDER_KEYS.map((key) => ({
      key,
      label: INTEGRATION_PROVIDER_LABELS[key],
      state: integrationSettings.providers[key] || buildDefaultIntegrationProviderForKey(key),
      presets: (integrationProviderCatalog[key] && integrationProviderCatalog[key].length > 0)
        ? integrationProviderCatalog[key]
        : (INTEGRATION_PRESET_MAP[key] || []),
      observability: integrationProviderObservability[key] || DEFAULT_INTEGRATION_OBSERVABILITY,
    }))
  ), [integrationProviderCatalog, integrationProviderObservability, integrationSettings.providers]);
  const enabledIntegrationCount = useMemo(
    () => integrationProviderCards.filter((entry) => entry.state.enabled).length,
    [integrationProviderCards],
  );
  const integrationDeliveryLogEntries = useMemo<OrganizationIntegrationDeliveryEvent[]>(() => (
    [...(integrationSettings.deliveryLog || [])]
      .sort((a, b) => {
        const left = new Date(String(b.createdAt || '')).getTime();
        const right = new Date(String(a.createdAt || '')).getTime();
        return left - right;
      })
      .slice(0, 40)
  ), [integrationSettings.deliveryLog]);
  const integrationQueueDepth = useMemo(
    () => Array.isArray(integrationSettings.deliveryQueue) ? integrationSettings.deliveryQueue.length : 0,
    [integrationSettings.deliveryQueue],
  );
  const integrationDueQueueCount = useMemo(
    () => (Array.isArray(integrationSettings.deliveryQueue) ? integrationSettings.deliveryQueue : [])
      .filter((entry) => {
        const nextAttemptMs = new Date(String(entry.nextAttemptAt || '')).getTime();
        return Number.isFinite(nextAttemptMs) && nextAttemptMs <= Date.now();
      })
      .length,
    [integrationSettings.deliveryQueue],
  );
  const activeContinuityPackages = useMemo(
    () => continuityPackages.filter((entry) => entry.status === 'active'),
    [continuityPackages],
  );
  const pendingContinuityPackages = useMemo(
    () => continuityPackages.filter((entry) => entry.status === 'pending'),
    [continuityPackages],
  );
  const continuityRiskLabel = useMemo(() => {
    if (activeOwnersCount <= 1) return 'Single-owner risk';
    if (activeContinuityPackages.length === 0) return 'No active continuity package';
    if (pendingContinuityPackages.length > 0) return 'Pending continuity approvals';
    return 'Healthy owner redundancy';
  }, [activeContinuityPackages.length, activeOwnersCount, pendingContinuityPackages.length]);
  const focusedMembers = useMemo(() => {
    if (activeTab !== 'members' || !activeFocus) return members;
    if (activeFocus === 'active') return members.filter((member) => member.status === 'active');
    if (activeFocus === 'pending') return members.filter((member) => member.status === 'pending');
    if (activeFocus === 'suspended') return members.filter((member) => member.status === 'suspended');
    if (activeFocus === 'removed') return members.filter((member) => member.status === 'removed');
    if (activeFocus === 'stale') return members.filter((member) => member.status === 'active' && daysSince(member.lastActiveAt) >= 30);
    return members;
  }, [activeFocus, activeTab, members]);
  const visibleMembers = useMemo(() => {
    const search = memberSearchQuery.trim().toLowerCase();
    if (!search) return focusedMembers;
    return focusedMembers.filter((member) => {
      const haystack = [
        member.email || '',
        member.userId || '',
        member.id || '',
        member.role || '',
        member.status || '',
      ].join(' ').toLowerCase();
      return haystack.includes(search);
    });
  }, [focusedMembers, memberSearchQuery]);
  const focusedVaults = useMemo(() => {
    if (activeTab !== 'shared-vaults' || !activeFocus) return vaults;
    if (activeFocus === 'active') return vaults.filter((vault) => vault.status !== 'archived');
    if (activeFocus === 'archived') return vaults.filter((vault) => vault.status === 'archived');
    return vaults;
  }, [activeFocus, activeTab, vaults]);
  const visibleVaultDirectoryRows = useMemo(() => {
    const search = vaultDirectorySearch.trim().toLowerCase();
    if (!search) return focusedVaults;
    return focusedVaults.filter((vault) => {
      const haystack = [
        vault.name || '',
        vault.description || '',
        vault.departmentTag || '',
        vault.id || '',
      ].join(' ').toLowerCase();
      return haystack.includes(search);
    });
  }, [focusedVaults, vaultDirectorySearch]);
  const keyHierarchyVaultRows = useMemo(
    () => (Array.isArray(keyHierarchy?.vaultKeys) ? keyHierarchy.vaultKeys : []),
    [keyHierarchy?.vaultKeys],
  );
  const vaultRotationRequiredCount = useMemo(
    () => keyHierarchyVaultRows.filter((entry) => String(entry.status || '').toLowerCase() === 'rotation_required').length,
    [keyHierarchyVaultRows],
  );
  const selectedVaultEffectiveApprovalMode = useMemo(
    () => vaultGovernanceSnapshot?.effective.accessApprovalMode || 'standard',
    [vaultGovernanceSnapshot?.effective.accessApprovalMode],
  );
  const vaultSystemChecks = useMemo(() => {
    const checks = [
      {
        id: 'registry',
        label: 'Vault registry',
        detail: `${vaultStats.total} vaults discovered`,
        status: vaultStats.total > 0 ? 'pass' : 'warn',
      },
      {
        id: 'key-hierarchy',
        label: 'Key hierarchy',
        detail: keyHierarchyAccessBlocked
          ? 'Role cannot read hierarchy'
          : `${keyHierarchyVaultRows.length} vault key entries`,
        status: keyHierarchyAccessBlocked
          ? 'blocked'
          : keyHierarchyVaultRows.length > 0
            ? 'pass'
            : 'warn',
      },
      {
        id: 'rotation-queue',
        label: 'Rotation backlog',
        detail: `${vaultRotationRequiredCount} vaults need rotation`,
        status: vaultRotationRequiredCount === 0 ? 'pass' : 'warn',
      },
      {
        id: 'governance',
        label: 'Selected vault governance',
        detail: selectedVault
          ? `mode:${selectedVaultEffectiveApprovalMode.replace(/_/g, ' ')}`
          : 'Select vault to evaluate policy posture',
        status: !selectedVault
          ? 'warn'
          : vaultGovernanceAccessBlocked
            ? 'blocked'
            : vaultGovernanceSnapshot
              ? 'pass'
              : 'warn',
      },
      {
        id: 'permission-map',
        label: 'Permission mapping',
        detail: selectedVault
          ? `${vaultPermissions.length} explicit rows`
          : 'Select vault to review grants',
        status: !selectedVault
          ? 'warn'
          : vaultPermissionsAccessBlocked
            ? 'blocked'
            : vaultPermissions.length > 0
              ? 'pass'
              : 'warn',
      },
      {
        id: 'grant-queue',
        label: 'Grant issuance queue',
        detail: pendingGrantQueueAccessBlocked
          ? 'Queue visibility blocked'
          : `${pendingGrantQueue.length} pending grants`,
        status: pendingGrantQueueAccessBlocked
          ? 'blocked'
          : pendingGrantQueue.length === 0
            ? 'pass'
            : 'warn',
      },
      {
        id: 'audit-trail',
        label: 'Vault audit trail',
        detail: selectedVault
          ? `${selectedVaultActivityEvents.length} scoped events`
          : 'Select vault to inspect timeline',
        status: !selectedVault
          ? 'warn'
          : activityAccessBlocked
            ? 'blocked'
            : selectedVaultActivityEvents.length > 0
              ? 'pass'
              : 'warn',
      },
    ];
    return checks;
  }, [
    activityAccessBlocked,
    keyHierarchyAccessBlocked,
    keyHierarchyVaultRows.length,
    pendingGrantQueue.length,
    pendingGrantQueueAccessBlocked,
    selectedVault,
    selectedVaultActivityEvents.length,
    selectedVaultEffectiveApprovalMode,
    vaultGovernanceAccessBlocked,
    vaultGovernanceSnapshot,
    vaultPermissions.length,
    vaultPermissionsAccessBlocked,
    vaultRotationRequiredCount,
    vaultStats.total,
  ]);
  const vaultSystemPassCount = useMemo(
    () => vaultSystemChecks.filter((entry) => entry.status === 'pass').length,
    [vaultSystemChecks],
  );
  const vaultSystemPrimaryAction = useMemo(
    () => vaultSystemChecks.find((entry) => entry.status !== 'pass') || null,
    [vaultSystemChecks],
  );
  const focusedAuditEvents = useMemo(() => {
    if (activeTab !== 'audit-logs' || !activeFocus) return activityEvents;
    if (activeFocus === 'recent') {
      return activityEvents.filter((event) => (Date.now() - new Date(event.createdAt).getTime()) <= 24 * 60 * 60 * 1000);
    }
    if (activeFocus === 'admin') {
      return activityEvents.filter((event) => {
        const role = (event.actor?.role || '').toLowerCase();
        return role === 'admin' || role === 'owner';
      });
    }
    if (activeFocus === 'member-lifecycle') {
      return activityEvents.filter((event) => MEMBER_LIFECYCLE_AUDIT_ACTION_TYPES.has(String(event.actionType || '').toLowerCase()));
    }
    return activityEvents;
  }, [activeFocus, activeTab, activityEvents]);
  const auditFocusLabel = useMemo(() => {
    if (activeTab !== 'audit-logs' || !activeFocus) return '';
    if (activeFocus === 'recent') return 'Recent 24h';
    if (activeFocus === 'admin') return 'Admin Only';
    if (activeFocus === 'member-lifecycle') return 'Member Lifecycle';
    return activeFocus;
  }, [activeFocus, activeTab]);
  const focusedDeviceSessionRows = useMemo(() => {
    if (activeTab !== 'device-sessions' || !activeFocus) return deviceSessionRows;
    if (activeFocus === 'active') return deviceSessionRows.filter((entry) => entry.status === 'active');
    if (activeFocus === 'expired') return deviceSessionRows.filter((entry) => entry.status === 'expired');
    if (activeFocus === 'revoked') return deviceSessionRows.filter((entry) => entry.status === 'revoked');
    return deviceSessionRows;
  }, [activeFocus, activeTab, deviceSessionRows]);
  const focusedContinuityPackages = useMemo(() => {
    if (activeTab !== 'business-continuity' || !activeFocus) return continuityPackages;
    if (activeFocus === 'active') return continuityPackages.filter((entry) => entry.status === 'active');
    if (activeFocus === 'pending') return continuityPackages.filter((entry) => entry.status === 'pending');
    if (activeFocus === 'archived') return continuityPackages.filter((entry) => entry.status === 'archived');
    return continuityPackages;
  }, [activeFocus, activeTab, continuityPackages]);
  const focusedIntegrationProviderCards = useMemo(() => {
    if (activeTab !== 'integrations' || !activeFocus) return integrationProviderCards;
    if (activeFocus === 'enabled') return integrationProviderCards.filter((entry) => entry.state.enabled);
    if (activeFocus === 'disabled') return integrationProviderCards.filter((entry) => !entry.state.enabled);
    return integrationProviderCards;
  }, [activeFocus, activeTab, integrationProviderCards]);
  useEffect(() => {
    if (activeTab !== 'reports') return;
    const allowed: OrganizationReportType[] = [
      'member_access',
      'vault_access',
      'sensitive_actions',
      'mfa_compliance',
      'offboarding_impact',
      'admin_activity',
      'audit_events',
      'policy_compliance',
    ];
    if (allowed.includes(activeFocus as OrganizationReportType) && reportType !== activeFocus) {
      setReportType(activeFocus as OrganizationReportType);
    }
  }, [activeFocus, activeTab, reportType]);
  useEffect(() => {
    if (activeTab !== 'items') return;
    if (activeFocus === 'active' && itemStatusFilter !== 'active') {
      setItemStatusFilter('active');
    } else if (activeFocus === 'deleted' && itemStatusFilter !== 'deleted') {
      setItemStatusFilter('deleted');
    }
  }, [activeFocus, activeTab, itemStatusFilter]);
  const canManageContinuityPackages = useMemo(() => {
    const role = selectedOrganization?.role || '';
    return role === 'owner' || role === 'admin';
  }, [selectedOrganization?.role]);

  const refreshIncomingInvites = useCallback(async (
    options: {
      silent?: boolean;
      skipLoadingState?: boolean;
      notifyOnNew?: boolean;
    } = {},
  ) => {
    const {
      silent = false,
      skipLoadingState = false,
      notifyOnNew = false,
    } = options;
    try {
      if (!skipLoadingState) markAccessData('incoming', 'loading');
      if (!skipLoadingState) {
        setIsIncomingInvitesLoading(true);
      }
      const rows = await listIncomingOrganizationInvites();
      const nextInviteIds = rows
        .map((row) => String(row.inviteId || '').trim())
        .filter(Boolean);
      const newInviteCount = nextInviteIds.filter((inviteId) => !incomingInviteTracker.knownIds.includes(inviteId)).length;
      if (notifyOnNew && incomingInviteTracker.hasLoaded && newInviteCount > 0) {
        toast.success(
          newInviteCount === 1
            ? 'New organization invite received. Open Invite / Revoke to accept or reject.'
            : `${newInviteCount} new organization invites received. Open Invite / Revoke to review.`,
        );
      }
      incomingInviteTracker.knownIds = nextInviteIds;
      incomingInviteTracker.hasLoaded = true;
      setIncomingInvites(rows);
      markAccessData('incoming', 'ready');
    } catch (error: unknown) {
      markAccessData('incoming', axios.isAxiosError(error) && error.response?.status === 403 ? 'restricted' : 'error');
      if (!silent) {
        toast.error(getApiErrorMessage(error, 'Unable to load incoming invites.'));
      }
    } finally {
      if (!skipLoadingState) {
        setIsIncomingInvitesLoading(false);
      }
    }
  }, [incomingInviteTracker, markAccessData]);

  useEffect(() => {
    const inviteIdParam = String(searchParams.get('acceptInviteId') || '').trim();
    const inviteTokenParam = String(searchParams.get('inviteToken') || '').trim();
    if (!inviteIdParam && !inviteTokenParam) {
      inviteLinkTracker.lastHandledKey = '';
      return;
    }

    const inviteLinkKey = inviteIdParam ? `id:${inviteIdParam}` : `token:${inviteTokenParam}`;
    if (inviteLinkTracker.lastHandledKey === inviteLinkKey) return;
    inviteLinkTracker.lastHandledKey = inviteLinkKey;

    if (activeTab !== 'invite-revoke') {
      navigateToTab('invite-revoke');
    }

    setIsInviteLinkAccepting(true);
    const runInviteLinkAccept = async () => {
      try {
        const accepted = inviteIdParam
          ? await acceptOrganizationInviteById(inviteIdParam)
          : await acceptOrganizationInvite(inviteTokenParam);
        await Promise.all([
          refreshOrganizations(accepted.organizationId),
          refreshIncomingInvites(),
        ]);
        toast.success('Invite link accepted. Organization added to your workspace.');
      } catch (error: unknown) {
        toast.error(getApiErrorMessage(error, 'Unable to accept invite link.'));
      } finally {
        const next = new URLSearchParams(searchParams);
        next.delete('acceptInviteId');
        next.delete('inviteToken');
        setSearchParams(next);
        setIsInviteLinkAccepting(false);
      }
    };
    void runInviteLinkAccept();
  }, [
    activeTab,
    inviteLinkTracker,
    navigateToTab,
    refreshIncomingInvites,
    refreshOrganizations,
    searchParams,
    setSearchParams,
  ]);

  const refreshPendingInvites = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setPendingInvites([]);
      return;
    }
    try {
      markAccessData('sent', 'loading');
      setIsPendingInvitesLoading(true);
      const rows = await listOrganizationPendingInvites(organizationId);
      setPendingInvites(rows);
      markAccessData('sent', 'ready');
    } catch (error: unknown) {
      markAccessData('sent', axios.isAxiosError(error) && error.response?.status === 403 ? 'restricted' : 'error');
      if (axios.isAxiosError(error) && Number(error.response?.status) === 403) {
        setPendingInvites([]);
      } else {
        toast.error(getApiErrorMessage(error, 'Unable to load pending invites.'));
      }
    } finally {
      setIsPendingInvitesLoading(false);
    }
  }, [markAccessData]);

  const refreshVaults = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setVaults([]);
      setSelectedVaultId('');
      setVaultPermissions([]);
      setVaultPermissionsAccessBlocked(false);
      return;
    }
    try {
      setIsVaultsLoading(true);
      markDashboardData('vaults', 'loading');
      const rows = await listOrganizationVaults(organizationId);
      setVaults(rows);
      markDashboardData('vaults', 'ready');
      setSelectedVaultId((current) => {
        if (current && rows.some((vault) => vault.id === current)) return current;
        return rows[0]?.id || '';
      });
    } catch (error: unknown) {
      markDashboardData('vaults', axios.isAxiosError(error) && error.response?.status === 403 ? 'restricted' : 'error');
      toast.error(getApiErrorMessage(error, 'Unable to load shared vaults.'));
    } finally {
      setIsVaultsLoading(false);
    }
  }, [markDashboardData]);

  const refreshVaultPermissions = useCallback(async (organizationId: string, vaultId: string) => {
    if (!organizationId || !vaultId) {
      setVaultPermissions([]);
      setVaultPermissionsAccessBlocked(false);
      return;
    }
    try {
      setIsVaultPermissionsLoading(true);
      const rows = await listOrganizationVaultPermissions(organizationId, vaultId);
      setVaultPermissions(rows);
      setVaultPermissionsAccessBlocked(false);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setVaultPermissionsAccessBlocked(true);
        setVaultPermissions([]);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load vault permissions.'));
    } finally {
      setIsVaultPermissionsLoading(false);
    }
  }, []);

  const refreshVaultGovernance = useCallback(async (organizationId: string, vaultId: string) => {
    if (!organizationId || !vaultId) {
      setVaultGovernanceSnapshot(null);
      setVaultGovernanceDraft(DEFAULT_VAULT_GOVERNANCE_PROFILE);
      setVaultGovernanceAccessBlocked(false);
      return;
    }
    try {
      setIsVaultGovernanceLoading(true);
      const snapshot = await fetchOrganizationVaultGovernance(organizationId, vaultId);
      setVaultGovernanceSnapshot(snapshot);
      setVaultGovernanceDraft(snapshot.profile);
      setVaultGovernanceDefaultsDraft(snapshot.defaults);
      setVaultGovernanceAccessBlocked(false);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setVaultGovernanceAccessBlocked(true);
        setVaultGovernanceSnapshot(null);
        setVaultGovernanceDraft({
          ...DEFAULT_VAULT_GOVERNANCE_PROFILE,
          vaultId,
        });
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load vault governance profile.'));
    } finally {
      setIsVaultGovernanceLoading(false);
    }
  }, []);

  const refreshItems = useCallback(async (organizationId: string, vaultId: string, includeDeleted: boolean) => {
    const lifetime = getVaultLifetime();
    if (!lifetime || organizationId !== selectedOrganizationId || vaultId !== selectedVaultId) return;
    const request = beginVaultRead(lifetime, itemRead.current);
    itemRead.current = request;
    const { signal } = request;
    const isCurrent = () => !signal.aborted && lifetime === getVaultLifetime();
    setItemsLoadError(false);
    if (!organizationId || !vaultId) {
      setOrganizationItems([]);
      setSelectedItemId('');
      setItemVersions([]);
      setItemsAccessBlocked(false);
      return;
    }
    try {
      setIsItemsLoading(true);
      const rows = await listOrganizationVaultItems(organizationId, vaultId, { includeDeleted, signal });
      if (!isCurrent()) return;
      const resolvedRows = await Promise.all(rows.filter((row) => row.vaultId === vaultId).map(async (row) => ({
        ...row,
        payload: await decryptOrganizationItemPayload(row.ciphertext, row.payload, {
          vaultId: row.vaultId,
          itemId: row.id,
          itemType: (String(row.type || '').trim() || 'login') as OrganizationItemType,
          itemVersion: row.itemVersion,
        }, signal),
      })));
      if (!isCurrent()) return;
      setOrganizationItems(resolvedRows);
      setSelectedItemId((current) => {
        if (current && resolvedRows.some((item) => item.id === current)) return current;
        return resolvedRows[0]?.id || '';
      });
      setItemsAccessBlocked(false);
    } catch (error: unknown) {
      if (!isCurrent()) return;
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setItemsAccessBlocked(true);
        setOrganizationItems([]);
        setSelectedItemId('');
        setItemVersions([]);
        return;
      }
      setItemsLoadError(true);
      toast.error(getApiErrorMessage(error, 'Unable to load organization items.'));
    } finally {
      if (isCurrent()) setIsItemsLoading(false);
    }
  }, [decryptOrganizationItemPayload, getVaultLifetime, selectedOrganizationId, selectedVaultId]);

  const refreshItemVersions = useCallback(async (organizationId: string, itemId: string) => {
    const lifetime = getItemLifetime();
    if (!lifetime || organizationId !== selectedOrganizationId || itemId !== selectedItemId) return;
    const request = beginVaultRead(lifetime, versionRead.current);
    versionRead.current = request;
    const { signal } = request;
    const isCurrent = () => !signal.aborted && lifetime === getItemLifetime();
    if (!organizationId || !itemId) {
      setItemVersions([]);
      return;
    }
    try {
      setIsItemVersionsLoading(true);
      const rows = await listOrganizationItemVersions(organizationId, itemId, signal);
      if (!isCurrent()) return;
      const parentItem = organizationItems.find((item) => item.id === itemId) || null;
      const resolvedRows = await Promise.all(rows.map(async (row) => ({
        ...row,
        payload: await decryptOrganizationItemPayload(row.ciphertext, row.payload, {
          vaultId: parentItem?.vaultId || undefined,
          itemId,
          itemType: ((String(parentItem?.type || '').trim() || 'login') as OrganizationItemType),
          itemVersion: row.versionNumber,
        }, signal),
      })));
      if (isCurrent()) setItemVersions(resolvedRows);
    } catch (error: unknown) {
      if (isCurrent()) toast.error(getApiErrorMessage(error, 'Unable to load item version history.'));
    } finally {
      if (isCurrent()) setIsItemVersionsLoading(false);
    }
  }, [decryptOrganizationItemPayload, getItemLifetime, organizationItems, selectedItemId, selectedOrganizationId]);

  const refreshRoleMatrix = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setRoleMatrix([]);
      setRolesAccessBlocked(false);
      return;
    }
    try {
      markAccessData('roles', 'loading');
      setIsRolesLoading(true);
      const response = await listOrganizationRoleMatrix(organizationId);
      setRoleMatrix(response.roles);
      setRolesAccessBlocked(false);
      markAccessData('roles', 'ready');
    } catch (error: unknown) {
      markAccessData('roles', axios.isAxiosError(error) && error.response?.status === 403 ? 'restricted' : 'error');
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setRolesAccessBlocked(true);
        setRoleMatrix([]);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load role matrix.'));
    } finally {
      setIsRolesLoading(false);
    }
  }, [markAccessData]);

  const refreshPendingGrantQueue = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setPendingGrantQueue([]);
      setPendingGrantQueueAccessBlocked(false);
      return;
    }
    try {
      setIsPendingGrantQueueLoading(true);
      markDashboardData('requests', 'loading');
      const rows = await listOrganizationPendingGrantQueue(organizationId);
      setPendingGrantQueue(rows);
      markDashboardData('requests', 'ready');
      setPendingGrantQueueAccessBlocked(false);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        markDashboardData('requests', 'restricted');
        setPendingGrantQueueAccessBlocked(true);
        setPendingGrantQueue([]);
        return;
      }
      markDashboardData('requests', 'error');
      toast.error(getApiErrorMessage(error, 'Unable to load pending grant issuance queue.'));
    } finally {
      setIsPendingGrantQueueLoading(false);
    }
  }, [markDashboardData]);

  const refreshApprovalConfig = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setApprovalConfig({
        matrix: [],
        autoDenyAfterMinutes: 1440,
        updatedAt: '',
      });
      setApprovalMatrixDraft([]);
      return;
    }
    try {
      markAccessData('approvalConfig', 'loading');
      const snapshot = await fetchOrganizationApprovalConfig(organizationId);
      setApprovalConfig(snapshot.config);
      setApprovalMatrixDraft(snapshot.config.matrix);
      markAccessData('approvalConfig', 'ready');
    } catch (error: unknown) {
      markAccessData('approvalConfig', axios.isAxiosError(error) && error.response?.status === 403 ? 'restricted' : 'error');
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setApprovalConfig({
          matrix: [],
          autoDenyAfterMinutes: 1440,
          updatedAt: '',
        });
        setApprovalMatrixDraft([]);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load approval matrix.'));
    }
  }, [markAccessData]);

  const refreshApprovalQueue = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setApprovalQueue([]);
      return;
    }
    try {
      markAccessData('approvals', 'loading');
      setIsApprovalQueueLoading(true);
      const snapshot = await listOrganizationApprovalQueue(organizationId);
      setApprovalQueue(snapshot.pending);
      markAccessData('approvals', 'ready');
      if (snapshot.config.matrix.length > 0) {
        setApprovalConfig(snapshot.config);
        markAccessData('approvalConfig', 'ready');
        setApprovalMatrixDraft(snapshot.config.matrix);
      }
    } catch (error: unknown) {
      markAccessData('approvals', axios.isAxiosError(error) && error.response?.status === 403 ? 'restricted' : 'error');
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setApprovalQueue([]);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load approval queue.'));
    } finally {
      setIsApprovalQueueLoading(false);
    }
  }, [markAccessData]);

  const refreshReportTemplates = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setReportTemplates([]);
      return;
    }
    try {
      setIsReportTemplatesLoading(true);
      const snapshot = await fetchOrganizationReportTemplates(organizationId);
      setReportTemplates(snapshot.templates);
      setSelectedReportTemplateId((current) => {
        if (current && snapshot.templates.some((entry) => entry.id === current)) return current;
        return snapshot.templates[0]?.id || '';
      });
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setReportTemplates([]);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load report templates.'));
    } finally {
      setIsReportTemplatesLoading(false);
    }
  }, []);

  const refreshReportSchedules = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setReportSchedules([]);
      return;
    }
    try {
      setIsReportSchedulesLoading(true);
      const snapshot = await fetchOrganizationReportSchedules(organizationId);
      setReportSchedules(snapshot.schedules);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setReportSchedules([]);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load report schedules.'));
    } finally {
      setIsReportSchedulesLoading(false);
    }
  }, []);

  const refreshMembers = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setMembers([]);
      setMemberStats(EMPTY_MEMBER_STATS);
      setMembersAccessBlocked(false);
      return;
    }

    try {
      setIsMembersLoading(true);
      markDashboardData('members', 'loading');
      const response = await listOrganizationMembers(organizationId);
      setMembers(response.members);
      setMemberStats(response.stats);
      markDashboardData('members', 'ready');
      setMembersAccessBlocked(false);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        markDashboardData('members', 'restricted');
        setMembersAccessBlocked(true);
        setMembers([]);
        setMemberStats(EMPTY_MEMBER_STATS);
        return;
      }
      markDashboardData('members', 'error');
      toast.error(getApiErrorMessage(error, 'Unable to load members.'));
    } finally {
      setIsMembersLoading(false);
    }
  }, [markDashboardData]);

  const refreshGroups = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setGroups([]);
      setSelectedGroupId('');
      setGroupsAccessBlocked(false);
      return;
    }

    try {
      setIsGroupsLoading(true);
      setOverviewGroupsState('loading');
      const rows = await listOrganizationGroups(organizationId);
      setGroups(rows);
      setOverviewGroupsState('ready');
      setGroupsAccessBlocked(false);
      setSelectedGroupId((current) => {
        if (current && rows.some((group) => group.id === current)) return current;
        return rows[0]?.id || '';
      });
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setOverviewGroupsState('restricted');
        setGroupsAccessBlocked(true);
        setGroups([]);
        setSelectedGroupId('');
        return;
      }
      setOverviewGroupsState('error');
      toast.error(getApiErrorMessage(error, 'Unable to load groups.'));
    } finally {
      setIsGroupsLoading(false);
    }
  }, []);

  const refreshPolicies = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setPolicyDraft(DEFAULT_POLICIES);
      setVaultGovernanceDefaultsDraft(DEFAULT_VAULT_GOVERNANCE_DEFAULTS);
      setLastPolicyUpdatedAt('');
      return;
    }

    try {
      setIsPoliciesLoading(true);
      markDashboardData('policies', 'loading');
      const snapshot = await fetchOrganizationPolicies(organizationId);
      setPolicyDraft(snapshot.policy);
      setDashboardPolicies(snapshot.policy);
      markDashboardData('policies', 'ready');
      setVaultGovernanceDefaultsDraft(snapshot.vaultGovernanceDefaults);
      setLastPolicyUpdatedAt(snapshot.updatedAt || '');
    } catch (error: unknown) {
      markDashboardData('policies', axios.isAxiosError(error) && error.response?.status === 403 ? 'restricted' : 'error');
      toast.error(getApiErrorMessage(error, 'Unable to load policy state.'));
    } finally {
      setIsPoliciesLoading(false);
    }
  }, [markDashboardData]);

  const refreshPolicyEngineRules = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setPolicyEngineRules([]);
      setLastPolicyEngineUpdatedAt('');
      return;
    }
    try {
      setIsPolicyEngineLoading(true);
      const snapshot = await fetchOrganizationPolicyEngineRules(organizationId);
      setPolicyEngineRules(snapshot.rules);
      setLastPolicyEngineUpdatedAt(snapshot.updatedAt || '');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to load policy engine rules.'));
    } finally {
      setIsPolicyEngineLoading(false);
    }
  }, []);

  const refreshIdentitySettings = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setIdentitySettings(DEFAULT_IDENTITY_SETTINGS);
      setIdentityDomainDraft('');
      setIdentityBreakGlassDraft('');
      setLastIdentityUpdatedAt('');
      return;
    }
    try {
      setIsIdentityLoading(true);
      const snapshot = await fetchOrganizationIdentitySettings(organizationId);
      setIdentitySettings(snapshot.settings);
      setLastIdentityUpdatedAt(snapshot.updatedAt || '');
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setIdentitySettings(DEFAULT_IDENTITY_SETTINGS);
        setLastIdentityUpdatedAt('');
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load identity settings.'));
    } finally {
      setIsIdentityLoading(false);
    }
  }, []);

  const refreshProvisioningEvents = useCallback(async (
    organizationId: string,
    options?: {
      provider?: 'all' | OrganizationProvisioningEventProvider;
      status?: 'all' | OrganizationProvisioningEventStatus;
      q?: string;
    },
  ) => {
    if (!organizationId) {
      setProvisioningEvents([]);
      return;
    }
    try {
      setIsProvisioningEventsLoading(true);
      const rows = await listOrganizationProvisioningEvents(organizationId, {
        limit: 60,
        provider: options?.provider || 'all',
        status: options?.status || 'all',
        q: options?.q || '',
      });
      setProvisioningEvents(rows);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setProvisioningEvents([]);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load provisioning events.'));
    } finally {
      setIsProvisioningEventsLoading(false);
    }
  }, []);

  const refreshIntegrationSettings = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setIntegrationSettings(DEFAULT_INTEGRATION_SETTINGS);
      setIntegrationProviderCatalog(DEFAULT_INTEGRATION_PROVIDER_CATALOG);
      setIntegrationProviderObservability(DEFAULT_INTEGRATION_PROVIDER_OBSERVABILITY_MAP);
      setIntegrationOnboardingContracts(buildDefaultIntegrationOnboardingContractMap());
      setIntegrationOnboardingFocusProvider('');
      setIntegrationOnboardingLoadingKey('');
      setIntegrationWebhookDraft('');
      setIntegrationSecretHintDraft('');
      setLastIntegrationUpdatedAt('');
      return;
    }
    try {
      setIsIntegrationLoading(true);
      const snapshot = await fetchOrganizationIntegrationSettings(organizationId);
      setIntegrationSettings(snapshot.settings);
      setIntegrationProviderCatalog(snapshot.providerCatalog);
      setIntegrationProviderObservability(snapshot.providerObservability);
      setIntegrationOnboardingContracts(buildDefaultIntegrationOnboardingContractMap());
      setIntegrationOnboardingFocusProvider('');
      setIntegrationOnboardingLoadingKey('');
      setIntegrationWebhookDraft(snapshot.settings.webhookUrl || '');
      setIntegrationSecretHintDraft(snapshot.settings.webhookSecretHint || '');
      setLastIntegrationUpdatedAt(snapshot.updatedAt || '');
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setIntegrationSettings(DEFAULT_INTEGRATION_SETTINGS);
        setIntegrationProviderCatalog(DEFAULT_INTEGRATION_PROVIDER_CATALOG);
        setIntegrationProviderObservability(DEFAULT_INTEGRATION_PROVIDER_OBSERVABILITY_MAP);
        setIntegrationOnboardingContracts(buildDefaultIntegrationOnboardingContractMap());
        setIntegrationOnboardingFocusProvider('');
        setIntegrationOnboardingLoadingKey('');
        setIntegrationWebhookDraft('');
        setIntegrationSecretHintDraft('');
        setLastIntegrationUpdatedAt('');
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load integration settings.'));
    } finally {
      setIsIntegrationLoading(false);
    }
  }, []);

  const refreshContinuityPackages = useCallback(async (organizationId: string, includeArchived: boolean) => {
    if (!organizationId) {
      setContinuityPackages([]);
      setLastContinuityUpdatedAt('');
      setContinuityAccessBlocked(false);
      return;
    }
    try {
      setIsContinuityLoading(true);
      const rows = await listOrganizationContinuityPackages(organizationId, { includeArchived });
      setContinuityPackages(rows);
      setLastContinuityUpdatedAt(rows[0]?.updatedAt || '');
      setContinuityAccessBlocked(false);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setContinuityAccessBlocked(true);
        setContinuityPackages([]);
        setLastContinuityUpdatedAt('');
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load continuity packages.'));
    } finally {
      setIsContinuityLoading(false);
    }
  }, []);

  const refreshDeviceSessions = useCallback(async (organizationId: string, includeRevoked: boolean) => {
    if (!organizationId) {
      setDeviceSessionRows([]);
      setDeviceSessionStats(EMPTY_DEVICE_SESSION_STATS);
      setDeviceSessionsAccessBlocked(false);
      return;
    }
    try {
      setIsDeviceSessionsLoading(true);
      const response = await listOrganizationDeviceSessions(organizationId, { includeRevoked });
      setDeviceSessionRows(response.sessions);
      setDeviceSessionStats(response.stats);
      setDeviceSessionsAccessBlocked(false);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setDeviceSessionsAccessBlocked(true);
        setDeviceSessionRows([]);
        setDeviceSessionStats(EMPTY_DEVICE_SESSION_STATS);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load device/session controls.'));
    } finally {
      setIsDeviceSessionsLoading(false);
    }
  }, []);

  const refreshKeyHierarchy = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setKeyHierarchy(null);
      setKeyHierarchyAccessBlocked(false);
      return;
    }
    try {
      setIsKeyHierarchyLoading(true);
      const snapshot = await fetchOrganizationKeyHierarchy(organizationId);
      setKeyHierarchy(snapshot);
      setKeyHierarchyAccessBlocked(false);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        setKeyHierarchyAccessBlocked(true);
        setKeyHierarchy(null);
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to load key hierarchy state.'));
    } finally {
      setIsKeyHierarchyLoading(false);
    }
  }, []);

  const refreshActivity = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setActivityEvents([]);
      setActivityAccessBlocked(false);
      return;
    }

    try {
      setIsActivityLoading(true);
      markDashboardData('activity', 'loading');
      const response = await listOrganizationActivity(organizationId, { limit: 50 });
      setActivityEvents(response.events);
      setActivityHasMore(Boolean(response.nextBefore));
      markDashboardData('activity', 'ready');
      setActivityAccessBlocked(false);
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 403) {
        markDashboardData('activity', 'restricted');
        setActivityAccessBlocked(true);
        setActivityEvents([]);
        return;
      }
      markDashboardData('activity', 'error');
      toast.error(getApiErrorMessage(error, 'Unable to load activity logs.'));
    } finally {
      setIsActivityLoading(false);
    }
  }, [markDashboardData]);

  const handleRefreshVaultControlPlane = useCallback(async () => {
    if (!selectedOrganizationId) return;
    try {
      setIsVaultControlPlaneRefreshing(true);
      await Promise.all([
        refreshVaults(selectedOrganizationId),
        refreshKeyHierarchy(selectedOrganizationId),
        refreshActivity(selectedOrganizationId),
        selectedVaultId ? refreshVaultPermissions(selectedOrganizationId, selectedVaultId) : Promise.resolve(),
        selectedVaultId ? refreshVaultGovernance(selectedOrganizationId, selectedVaultId) : Promise.resolve(),
        refreshPendingGrantQueue(selectedOrganizationId),
      ]);
      toast.success('Vault control plane synced.');
    } finally {
      setIsVaultControlPlaneRefreshing(false);
    }
  }, [
    refreshActivity,
    refreshKeyHierarchy,
    refreshPendingGrantQueue,
    refreshVaultGovernance,
    refreshVaultPermissions,
    refreshVaults,
    selectedOrganizationId,
    selectedVaultId,
  ]);

  useEffect(() => {
    if (!selectedOrganizationId) return;
    let active = true;
    void refreshRoleMatrix(selectedOrganizationId);
    void refreshKeyHierarchy(selectedOrganizationId);
    void Promise.allSettled([
      refreshVaults(selectedOrganizationId),
      refreshMembers(selectedOrganizationId),
      refreshPendingGrantQueue(selectedOrganizationId),
      refreshGroups(selectedOrganizationId),
      refreshActivity(selectedOrganizationId),
      refreshPolicies(selectedOrganizationId),
    ]).then(() => { if (active) setInitialWorkspaceReady(true); });
    return () => { active = false; };
  }, [
    refreshActivity,
    refreshKeyHierarchy,
    refreshGroups,
    refreshMembers,
    refreshPendingGrantQueue,
    refreshRoleMatrix,
    refreshVaults,
    refreshPolicies,
    selectedOrganizationId,
  ]);

  useEffect(() => {
    const safeOrgId = String(selectedOrganizationId || '').trim();
    if (!safeOrgId) return;

    const hydratedKeys = tabDataHydrationTracker.get(safeOrgId) || new Set<string>();
    tabDataHydrationTracker.set(safeOrgId, hydratedKeys);
    const markHydrated = (key: string) => {
      hydratedKeys.add(key);
    };

    if (activeTab === 'policies' && !hydratedKeys.has('policies')) {
      markHydrated('policies');
      void refreshPolicies(safeOrgId);
      return;
    }
    if (activeTab === 'policy-engine' && !hydratedKeys.has('policy-engine')) {
      markHydrated('policy-engine');
      void refreshPolicyEngineRules(safeOrgId);
      return;
    }
    if (activeTab === 'approvals' && !hydratedKeys.has('approvals')) {
      markHydrated('approvals');
      void refreshApprovalConfig(safeOrgId);
      void refreshApprovalQueue(safeOrgId);
      return;
    }
    if (activeTab === 'identity' && !hydratedKeys.has('identity')) {
      markHydrated('identity');
      void refreshIdentitySettings(safeOrgId);
      return;
    }
    if (activeTab === 'reports' && !hydratedKeys.has('reports')) {
      markHydrated('reports');
      void refreshReportTemplates(safeOrgId);
      void refreshReportSchedules(safeOrgId);
      return;
    }
    if (activeTab === 'integrations' && !hydratedKeys.has('integrations')) {
      markHydrated('integrations');
      void refreshIntegrationSettings(safeOrgId);
      return;
    }
  }, [
    activeTab,
    refreshApprovalConfig,
    refreshApprovalQueue,
    refreshIdentitySettings,
    refreshIntegrationSettings,
    refreshPolicies,
    refreshPolicyEngineRules,
    refreshReportSchedules,
    refreshReportTemplates,
    selectedOrganizationId,
    tabDataHydrationTracker,
  ]);

  const prefetchOrganizationTabData = useCallback((tab: TabId) => {
    if (tab === 'members') {
      void import('@/components/workspace/OrganizationsMembersPanel');
    } else if (tab === 'roles') {
      void import('@/components/workspace/OrganizationsRolesPanel');
    } else if (tab === 'groups') {
      void import('@/components/workspace/OrganizationsGroupsPanel');
    } else if (tab === 'shared-vaults') {
      void import('@/components/workspace/OrganizationsSharedVaultsPanel');
    } else if (tab === 'items') {
      void import('@/components/workspace/OrganizationsItemsPanel');
    } else if (tab === 'invite-revoke') {
      void import('@/components/workspace/OrganizationsInviteRevokePanel');
    } else if (tab === 'security-center') {
      void import('@/components/workspace/OrganizationsSecurityCenterPanel');
    } else if (tab === 'policies') {
      void import('@/components/workspace/OrganizationsPoliciesPanel');
    } else if (tab === 'reports') {
      void import('@/components/workspace/OrganizationsReportsPanel');
    } else if (tab === 'approvals') {
      void import('@/components/workspace/OrganizationsApprovalsPanel');
    } else if (tab === 'identity') {
      void import('@/components/workspace/OrganizationsIdentityPanel');
    } else if (tab === 'offboarding') {
      void import('@/components/workspace/OrganizationsOffboardingPanel');
    } else if (tab === 'policy-engine') {
      void import('@/components/workspace/OrganizationsPolicyEnginePanel');
    }

    const safeOrgId = String(selectedOrganizationId || '').trim();
    if (!safeOrgId) return;

    const hydratedKeys = tabDataHydrationTracker.get(safeOrgId) || new Set<string>();
    tabDataHydrationTracker.set(safeOrgId, hydratedKeys);
    const run = (key: string, callback: () => void) => {
      if (hydratedKeys.has(key)) return;
      hydratedKeys.add(key);
      callback();
    };

    if (tab === 'invite-revoke') {
      run('pending-invites', () => void refreshPendingInvites(safeOrgId));
      return;
    }
    if (tab === 'policies') {
      run('policies', () => void refreshPolicies(safeOrgId));
      return;
    }
    if (tab === 'policy-engine') {
      run('policy-engine', () => void refreshPolicyEngineRules(safeOrgId));
      return;
    }
    if (tab === 'approvals') {
      run('approvals', () => {
        void refreshApprovalConfig(safeOrgId);
        void refreshApprovalQueue(safeOrgId);
      });
      return;
    }
    if (tab === 'identity') {
      run('identity', () => void refreshIdentitySettings(safeOrgId));
      return;
    }
    if (tab === 'reports') {
      run('reports', () => {
        void refreshReportTemplates(safeOrgId);
        void refreshReportSchedules(safeOrgId);
      });
      return;
    }
    if (tab === 'integrations') {
      run('integrations', () => void refreshIntegrationSettings(safeOrgId));
      return;
    }
    if (tab === 'business-continuity') {
      run('continuity-initial', () => void refreshContinuityPackages(safeOrgId, continuityIncludeArchived));
    }
  }, [
    continuityIncludeArchived,
    refreshApprovalConfig,
    refreshApprovalQueue,
    refreshContinuityPackages,
    refreshIdentitySettings,
    refreshIntegrationSettings,
    refreshPendingInvites,
    refreshPolicies,
    refreshPolicyEngineRules,
    refreshReportSchedules,
    refreshReportTemplates,
    selectedOrganizationId,
    tabDataHydrationTracker,
  ]);

  useEffect(() => {
    const safeOrgId = String(selectedOrganizationId || '').trim();
    if (!safeOrgId) return;

    const hydratedKeys = tabDataHydrationTracker.get(safeOrgId) || new Set<string>();
    tabDataHydrationTracker.set(safeOrgId, hydratedKeys);
    if (hydratedKeys.has('background-prefetch-v1')) return;

    const tabPrefetchPlan: TabId[] = [
      'invite-revoke',
      'approvals',
      'policies',
    ];
    const timers: number[] = [];
    const kickoffTimer = window.setTimeout(() => {
      hydratedKeys.add('background-prefetch-v1');
      tabPrefetchPlan.forEach((tab, index) => {
        const timerId = window.setTimeout(() => {
          prefetchOrganizationTabData(tab);
        }, index * ORG_TAB_BACKGROUND_PREFETCH_STAGGER_MS);
        timers.push(timerId);
      });
    }, ORG_TAB_BACKGROUND_PREFETCH_DELAY_MS);
    timers.push(kickoffTimer);

    return () => {
      timers.forEach((timerId) => window.clearTimeout(timerId));
    };
  }, [prefetchOrganizationTabData, selectedOrganizationId, tabDataHydrationTracker]);

  useEffect(() => {
    if (activeTab !== 'business-continuity') return;
    void refreshContinuityPackages(selectedOrganizationId, continuityIncludeArchived);
  }, [activeTab, continuityIncludeArchived, refreshContinuityPackages, selectedOrganizationId]);

  useEffect(() => {
    void refreshIncomingInvites({ silent: true });
  }, [refreshIncomingInvites]);

  useEffect(() => {
    if (activeTab !== 'invite-revoke') return;
    void refreshIncomingInvites();
    void refreshPendingInvites(selectedOrganizationId);
  }, [activeTab, refreshIncomingInvites, refreshPendingInvites, selectedOrganizationId]);

  useEffect(() => {
    const syncIncomingInvites = () => {
      if (document.visibilityState !== 'visible') return;
      void refreshIncomingInvites({
        silent: true,
        skipLoadingState: true,
        notifyOnNew: true,
      });
    };

    const onFocus = () => {
      syncIncomingInvites();
    };
    const onVisibilityChange = () => {
      syncIncomingInvites();
    };

    const intervalId = window.setInterval(() => {
      syncIncomingInvites();
    }, INCOMING_INVITES_POLL_INTERVAL_MS);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [refreshIncomingInvites]);

  useEffect(() => {
    if (activeTab !== 'device-sessions') return;
    void refreshDeviceSessions(selectedOrganizationId, includeRevokedDeviceSessions);
  }, [activeTab, includeRevokedDeviceSessions, refreshDeviceSessions, selectedOrganizationId]);

  useEffect(() => {
    if (!selectedGroup) {
      setGroupEditName('');
      setGroupEditDescription('');
      setGroupMemberToAssign('');
      return;
    }
    setGroupEditName(selectedGroup.name);
    setGroupEditDescription(selectedGroup.description || '');
    setGroupMemberToAssign('');
  }, [selectedGroup]);

  useEffect(() => {
    setLeaveOrgConfirmText('');
  }, [selectedOrganizationId]);

  useEffect(() => {
    if (activeTab !== 'identity') return;
    void refreshProvisioningEvents(selectedOrganizationId, {
      provider: provisioningProviderFilter,
      status: provisioningStatusFilter,
      q: provisioningSearch,
    });
  }, [
    activeTab,
    provisioningProviderFilter,
    provisioningSearch,
    provisioningStatusFilter,
    refreshProvisioningEvents,
    selectedOrganizationId,
  ]);

  useEffect(() => {
    setRoleUpdateMemberId((current) => {
      if (current && members.some((member) => member.id === current)) return current;
      return members.find((member) => member.status === 'active')?.id || '';
    });
  }, [members]);

  useEffect(() => {
    if (!selectedVault) {
      setVaultWorkspacePanel('settings');
      setVaultEditName('');
      setVaultEditDescription('');
      setVaultEditDepartmentTag('');
      setVaultGovernanceSnapshot(null);
      setVaultGovernanceDraft(DEFAULT_VAULT_GOVERNANCE_PROFILE);
      setVaultGovernanceAccessBlocked(false);
      setVaultPermissionSubjectId('');
      setVaultPermissions([]);
      setVaultPermissionsAccessBlocked(false);
      setOrganizationItems([]);
      setSelectedItemId('');
      setItemVersions([]);
      setItemsAccessBlocked(false);
      return;
    }
    setVaultEditName(selectedVault.name);
    setVaultEditDescription(selectedVault.description || '');
    setVaultEditDepartmentTag(selectedVault.departmentTag || '');
    setVaultWorkspacePanel('settings');
    setVaultGovernanceDraft((current) => ({
      ...DEFAULT_VAULT_GOVERNANCE_PROFILE,
      ...current,
      vaultId: selectedVault.id,
    }));
    setVaultPermissionSubjectId('');
    setVaultPermissionDraft(DEFAULT_VAULT_PERMISSION_DRAFT);
    void refreshVaultPermissions(selectedOrganizationId, selectedVault.id);
    void refreshVaultGovernance(selectedOrganizationId, selectedVault.id);
  }, [refreshVaultGovernance, refreshVaultPermissions, selectedOrganizationId, selectedVault]);

  useLayoutEffect(() => {
    setOrganizationItems([]);
    setItemsAccessBlocked(false);
    setItemsLoadError(false);
    setIsItemsLoading(false);
    setItemFormPayload(EMPTY_ORGANIZATION_ITEM_PAYLOAD);
  }, [canReadLegacyItems, selectedVaultId]);

  useLayoutEffect(() => {
    setItemVersions([]);
    setIsItemVersionsLoading(false);
  }, [canReadLegacyItems, selectedItemId, selectedVaultId]);

  useEffect(() => {
    if (!selectedOrganizationId || !selectedVaultId) return;
    void refreshItems(selectedOrganizationId, selectedVaultId, includeDeletedItems);
  }, [includeDeletedItems, refreshItems, selectedOrganizationId, selectedVaultId]);

  useEffect(() => {
    if (itemStatusFilter === 'deleted' && !includeDeletedItems) {
      setIncludeDeletedItems(true);
    }
  }, [includeDeletedItems, itemStatusFilter]);

  useEffect(() => {
    setSelectedItemId((current) => {
      if (current && filteredOrganizationItems.some((item) => item.id === current)) return current;
      return filteredOrganizationItems[0]?.id || '';
    });
  }, [filteredOrganizationItems]);

  useEffect(() => {
    if (!selectedItem) {
      setItemFormType('login');
      setItemFormPayload(EMPTY_ORGANIZATION_ITEM_PAYLOAD);
      setItemMoveTargetVaultId('');
      return;
    }
    const normalizedType = ORGANIZATION_ITEM_TYPES.includes(selectedItem.type as OrganizationItemType)
      ? (selectedItem.type as OrganizationItemType)
      : 'login';
    setItemFormType(normalizedType);
    setItemFormPayload({
      title: selectedItem.payload.title || '',
      username: selectedItem.payload.username || '',
      password: selectedItem.payload.password || '',
      url: selectedItem.payload.url || '',
      notes: selectedItem.payload.notes || '',
      totpSeed: selectedItem.payload.totpSeed || '',
    });
    setItemMoveTargetVaultId('');
  }, [selectedItem]);

  useEffect(() => {
    if (!selectedOrganizationId || !selectedItemId) {
      setItemVersions([]);
      return;
    }
    void refreshItemVersions(selectedOrganizationId, selectedItemId);
  }, [refreshItemVersions, selectedItemId, selectedOrganizationId]);

  useEffect(() => {
    setInviteGroupIds([]);
    setInviteVaultId('');
    setInviteVaultAssignments([]);
    setInviteVaultPermissionDraft(DEFAULT_VAULT_PERMISSION_DRAFT);
    setNewVaultName('');
    setNewVaultDescription('');
    setNewVaultDepartmentTag('');
    setVaultEditDepartmentTag('');
    setRoleUpdateTarget('member');
    setMemberStatusTargetId('');
    setOffboardMemberId('');
    setOffboardReason('employee_departure');
    setRotateAffectedVaults(true);
    setOffboardConfirmed(false);
    setLastOffboardResult(null);
    setLastOffboardVaultIds([]);
    setPolicyEngineRules([]);
    setPolicyRuleDraft({ ...EMPTY_POLICY_ENGINE_RULE_DRAFT });
    setLastPolicyEngineUpdatedAt('');
    setVaultGovernanceSnapshot(null);
    setVaultGovernanceDraft(DEFAULT_VAULT_GOVERNANCE_PROFILE);
    setVaultGovernanceDefaultsDraft(DEFAULT_VAULT_GOVERNANCE_DEFAULTS);
    setVaultGovernanceAccessBlocked(false);
    setOrganizationItems([]);
    setSelectedItemId('');
    setItemVersions([]);
    setItemFormType('login');
    setItemFormPayload(EMPTY_ORGANIZATION_ITEM_PAYLOAD);
    setItemMoveTargetVaultId('');
    setIncludeDeletedItems(false);
    setItemSearchQuery('');
    setVaultDirectorySearch('');
    setItemTypeFilter('all');
    setItemStatusFilter('all');
    setItemsAccessBlocked(false);
    setContinuityPackages([]);
    setContinuityPolicyTypeDraft('multi_owner');
    setContinuityCiphertextDraft('');
    setPendingContinuityStatusUpdate(null);
    setContinuityStatusBusyKey('');
    setLastContinuityUpdatedAt('');
    setContinuityAccessBlocked(false);
    setDeviceSessionRows([]);
    setDeviceSessionStats(EMPTY_DEVICE_SESSION_STATS);
    setIncludeRevokedDeviceSessions(false);
    setPendingDeviceSessionRevokeId('');
    setPendingMemberStatusUpdate(null);
    setPendingReportRunScheduleId('');
    setDeviceSessionActionBusyId('');
    setIsVaultControlPlaneRefreshing(false);
    setIsVaultGovernanceDefaultsSaving(false);
    setDeviceSessionsAccessBlocked(false);
    setProvisioningEvents([]);
    setProvisioningProviderFilter('all');
    setProvisioningStatusFilter('all');
    setProvisioningSearch('');
    setApprovalQueue([]);
    setApprovalConfig({
      matrix: [],
      autoDenyAfterMinutes: 1440,
      updatedAt: '',
    });
    setApprovalMatrixDraft([]);
    setReportTemplates([]);
    setReportSchedules([]);
    setSelectedReportTemplateId('');
    setRunningReportScheduleId('');
    setServerGeneratedReport(null);
    setIdentityProviderTestEndpoint('');
    setIdentityProviderTestResult(null);
  }, [selectedOrganizationId]);

  useEffect(() => {
    if (actorAssignableRoles.length > 0) {
      setRoleUpdateTarget((current) => (actorAssignableRoles.includes(current) ? current : actorAssignableRoles[0]));
    }
    if (inviteAssignableRoles.length > 0) {
      setInviteRole((current) => (inviteAssignableRoles.includes(current) ? current : inviteAssignableRoles[0]));
    }
  }, [actorAssignableRoles, inviteAssignableRoles]);

  useEffect(() => {
    setMemberStatusTargetId((current) => {
      const eligible = members.filter((member) => member.status !== 'removed' && member.id !== selectedOrganization?.memberId);
      if (eligible.length === 0) return '';
      if (current && eligible.some((member) => member.id === current)) return current;
      return eligible[0].id;
    });
  }, [members, selectedOrganization?.memberId]);

  useEffect(() => {
    if (offboardingCandidates.length === 0) {
      setOffboardMemberId('');
      setOffboardConfirmed(false);
      return;
    }
    setOffboardMemberId((current) => (
      current && offboardingCandidates.some((member) => member.id === current)
        ? current
        : offboardingCandidates[0].id
    ));
  }, [offboardingCandidates]);

  useEffect(() => {
    setOffboardConfirmed(false);
  }, [offboardMemberId, offboardReason, rotateAffectedVaults]);

  const resetStepUpState = () => {
    setStepUpChallenge(null);
    setPendingStepUpAction(null);
    setStepUpCode('');
    setStepUpRecoveryCode('');
    setUseStepUpRecovery(false);
    setStepUpBusy(false);
    setPendingContinuityStatusUpdate(null);
    setPendingDeviceSessionRevokeId('');
    setPendingMemberStatusUpdate(null);
    setPendingVaultKeyRotateVaultId('');
    setPendingReportRunScheduleId('');
  };

  const maybeHandleStepUpError = async (error: unknown, pendingAction: PendingStepUpAction) => {
    if (!axios.isAxiosError(error)) return false;
    if (error.response?.status !== 403 || !error.response?.data?.stepUpRequired) return false;
    const action = String(error.response?.data?.action || '').trim();
    if (!action) return false;
    try {
      const challenge = await requestStepUpChallenge(action);
      setStepUpChallenge(challenge);
      setPendingStepUpAction(pendingAction);
      setStepUpCode('');
      setStepUpRecoveryCode('');
      setUseStepUpRecovery(false);
      return true;
    } catch (challengeError: unknown) {
      toast.error(getApiErrorMessage(challengeError, 'Unable to start step-up challenge.'));
      return true;
    }
  };

  const runPendingStepUpAction = async (
    action: PendingStepUpAction | null,
    continuityStatusUpdate: { packageId: string; status: OrganizationContinuityPackageStatus } | null = null,
    deviceSessionRevokeId: string = '',
    memberStatusUpdate: { memberId: string; status: 'active' | 'suspended' } | null = null,
  ) => {
    if (!action) return;
    if (action === 'save_policies') {
      await handleSavePolicies();
      return;
    }
    if (action === 'save_vault_governance') {
      await handleSaveVaultGovernance();
      return;
    }
    if (action === 'save_approval_config') {
      await handleSaveApprovalConfig();
      return;
    }
    if (action === 'save_report_schedules') {
      await handleCreateWeeklyReportSchedule();
      return;
    }
    if (action === 'generate_report_export') {
      await handleGenerateServerReport();
      return;
    }
    if (action === 'run_report_schedule_export') {
      if (pendingReportRunScheduleId) {
        await handleRunReportScheduleNow(pendingReportRunScheduleId);
      }
      return;
    }
    if (action === 'identity_provider_test') {
      await handleIdentityProviderConnectivityTest();
      return;
    }
    if (action === 'offboard_member') {
      await handleOffboardMember();
      return;
    }
    if (action === 'update_member_status') {
      if (memberStatusUpdate) {
        await handleMemberStatusChange(memberStatusUpdate.status, memberStatusUpdate.memberId);
      }
      return;
    }
    if (action === 'leave_organization') {
      await handleLeaveOrganization();
      return;
    }
    if (action === 'save_continuity_package') {
      await handleCreateContinuityPackage();
      return;
    }
    if (action === 'revoke_device_session') {
      if (deviceSessionRevokeId) {
        await handleRevokeDeviceSession(deviceSessionRevokeId);
      }
      return;
    }
    if (action === 'rotate_vault_key_state') {
      if (pendingVaultKeyRotateVaultId) {
        await handleRotateVaultKeyState(pendingVaultKeyRotateVaultId);
      }
      return;
    }
    if (continuityStatusUpdate) {
      await handleUpdateContinuityPackageStatus(continuityStatusUpdate.packageId, continuityStatusUpdate.status);
    }
  };

  const handleCreateOrganization = async () => {
    if (!newOrgName.trim()) {
      toast.error('Organization name is required.');
      return;
    }
    try {
      setIsCreatingOrg(true);
      const created = await createOrganizationWorkspace({ name: newOrgName.trim(), slug: newOrgSlug.trim() || undefined });
      setNewOrgName('');
      setNewOrgSlug('');
      toast.success('Organization created.');
      await refreshOrganizations(created.organizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to create organization.'));
    } finally {
      setIsCreatingOrg(false);
    }
  };

  const handleDeleteOrganization = async () => {
    if (!selectedOrganizationId || !selectedOrganization) {
      toast.error('Select organization first.');
      return;
    }
    const confirmation = deleteOrgConfirmText.trim();
    const expected = selectedOrganization.name.trim();
    if (!expected || confirmation !== expected) {
      toast.error(`Type exact organization name: ${expected}`);
      return;
    }
    try {
      setIsDeletingOrg(true);
      await deleteOrganizationWorkspace(selectedOrganizationId);
      toast.success(`Organization "${selectedOrganization.name}" deleted.`);
      setDeleteOrgConfirmText('');
      await refreshOrganizations();
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to delete organization.'));
    } finally {
      setIsDeletingOrg(false);
    }
  };

  const handleBootstrapWorkspace = async () => {
    if (isBootstrappingWorkspace) return;
    if (!selectedOrganizationId) {
      toast.error('Select organization first. Bootstrap no longer creates default owner org.');
      return;
    }
    try {
      setIsBootstrappingWorkspace(true);

      const targetOrganizationId = selectedOrganizationId;
      const ownerMemberId = selectedOrganization?.memberId || '';

      const latestGroups = await listOrganizationGroups(targetOrganizationId);
      const latestVaults = await listOrganizationVaults(targetOrganizationId);
      const groupByName = new Map(latestGroups.map((group) => [group.name.trim().toLowerCase(), group]));
      const vaultByName = new Map(latestVaults.map((vault) => [vault.name.trim().toLowerCase(), vault]));

      const ensureGroup = async (name: string, description: string) => {
        const key = name.trim().toLowerCase();
        const existing = groupByName.get(key);
        if (existing) return existing;
        const created = await createOrganizationGroup(targetOrganizationId, { name, description });
        const next = {
          id: created.id,
          name: created.name || name,
          description: created.description || description,
          memberCount: 0,
          members: [],
          createdAt: created.createdAt || '',
          updatedAt: created.updatedAt || '',
        };
        groupByName.set(key, next);
        return next;
      };

      const ensureVault = async (name: string, description: string) => {
        const key = name.trim().toLowerCase();
        const existing = vaultByName.get(key);
        if (existing) return existing;
        const created = await createOrganizationVault(targetOrganizationId, { name, description });
        const next = {
          id: created.id,
          name,
          description,
          departmentTag: '',
          nameEncrypted: created.nameEncrypted || '',
          descriptionEncrypted: created.descriptionEncrypted || '',
          departmentTagEncrypted: created.departmentTagEncrypted || '',
          status: created.status || 'active',
          permissions: {
            canRead: true,
            canWrite: true,
            canManage: true,
            canExport: false,
          },
          archivedAt: created.archivedAt || '',
          createdAt: created.createdAt || '',
          updatedAt: created.updatedAt || '',
        };
        vaultByName.set(key, next);
        return next;
      };

      const engineeringGroup = await ensureGroup('Engineering', 'Infrastructure and platform ownership');
      const financeGroup = await ensureGroup('Finance', 'Payments, billing, and treasury access');
      const supportGroup = await ensureGroup('Support', 'Customer operations and incident workflows');

      const infraVault = await ensureVault('Infrastructure', 'Production servers, cloud, and deployment credentials');
      const financeVault = await ensureVault('Finance Systems', 'Payment gateways, accounting, and invoicing');
      const supportVault = await ensureVault('Support Operations', 'Support tooling, queue automation, and escalation');

      if (ownerMemberId) {
        await addOrganizationGroupMember(targetOrganizationId, engineeringGroup.id, ownerMemberId).catch(() => null);
        await addOrganizationGroupMember(targetOrganizationId, financeGroup.id, ownerMemberId).catch(() => null);
        await addOrganizationGroupMember(targetOrganizationId, supportGroup.id, ownerMemberId).catch(() => null);
      }

      await upsertOrganizationVaultPermission(targetOrganizationId, infraVault.id, {
        subjectType: 'group',
        subjectId: engineeringGroup.id,
        canRead: true,
        canWrite: true,
        canManage: true,
        canExport: false,
      }).catch(() => null);

      await upsertOrganizationVaultPermission(targetOrganizationId, financeVault.id, {
        subjectType: 'group',
        subjectId: financeGroup.id,
        canRead: true,
        canWrite: true,
        canManage: false,
        canExport: false,
      }).catch(() => null);

      await upsertOrganizationVaultPermission(targetOrganizationId, supportVault.id, {
        subjectType: 'group',
        subjectId: supportGroup.id,
        canRead: true,
        canWrite: true,
        canManage: false,
        canExport: false,
      }).catch(() => null);

      await refreshOrganizations();
      await refreshVaults(targetOrganizationId);
      await refreshMembers(targetOrganizationId);
      await refreshRoleMatrix(targetOrganizationId);
      await refreshPendingGrantQueue(targetOrganizationId);
      await refreshGroups(targetOrganizationId);
      await refreshPolicies(targetOrganizationId);
      await refreshContinuityPackages(targetOrganizationId, continuityIncludeArchived);
      await refreshDeviceSessions(targetOrganizationId, includeRevokedDeviceSessions);
      await refreshActivity(targetOrganizationId);
      toast.success('Selected organization baseline prepared: groups, vaults, and permissions.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to bootstrap selected organization.'));
    } finally {
      setIsBootstrappingWorkspace(false);
    }
  };

  const toggleInviteGroupId = (groupId: string) => {
    setInviteGroupIds((current) => {
      if (current.includes(groupId)) return current.filter((entry) => entry !== groupId);
      return [...current, groupId];
    });
  };

  const handleAddInviteVaultAssignment = () => {
    if (!inviteVaultId.trim()) {
      toast.error('Select a vault for assignment.');
      return;
    }
    if (!(inviteVaultPermissionDraft.canRead || inviteVaultPermissionDraft.canWrite || inviteVaultPermissionDraft.canManage || inviteVaultPermissionDraft.canExport)) {
      toast.error('At least one vault permission must be enabled.');
      return;
    }
    setInviteVaultAssignments((current) => {
      const next = current.filter((entry) => entry.vaultId !== inviteVaultId.trim());
      next.push({
        vaultId: inviteVaultId.trim(),
        canRead: inviteVaultPermissionDraft.canRead,
        canWrite: inviteVaultPermissionDraft.canWrite,
        canManage: inviteVaultPermissionDraft.canManage,
        canExport: inviteVaultPermissionDraft.canExport,
      });
      return next;
    });
    setInviteVaultId('');
    setInviteVaultPermissionDraft(DEFAULT_VAULT_PERMISSION_DRAFT);
  };

  const handleRemoveInviteVaultAssignment = (vaultId: string) => {
    setInviteVaultAssignments((current) => current.filter((entry) => entry.vaultId !== vaultId));
  };

  const handleInviteMember = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!inviteEmail.trim()) return toast.error('Invite email is required.');
    try {
      setIsInviting(true);
      const result = await createOrganizationInvite(selectedOrganizationId, {
        email: inviteEmail.trim(),
        role: inviteRole,
        groupIds: inviteGroupIds,
        vaultAssignments: inviteVaultAssignments,
      });
      setLastInviteToken(result.inviteToken || '');
      setLastInviteExpiresAt(result.expiresAt || '');
      setLastInviteAcceptUrl(result.acceptByIdUrl || result.openInviteWorkspaceUrl || '');
      setInviteEmail('');
      setInviteRole('member');
      setInviteGroupIds([]);
      setInviteVaultAssignments([]);
      setInviteVaultId('');
      setInviteVaultPermissionDraft(DEFAULT_VAULT_PERMISSION_DRAFT);
      if (result.inviteToken) {
        try {
          await navigator.clipboard.writeText(result.inviteToken);
          toast.success('Invite sent. Account B can use Incoming Invites or one-click invite link. Token copied as fallback.');
        } catch {
          toast.success('Invite sent. Account B can use Incoming Invites or one-click invite link. Token shown as fallback.');
        }
      } else {
        toast.success('Invite sent. Account B can accept/reject from Incoming Invites or invite link.');
      }
      await Promise.all([
        refreshPendingGrantQueue(selectedOrganizationId),
        refreshPendingInvites(selectedOrganizationId),
        refreshActivity(selectedOrganizationId),
      ]);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to create invite.'));
    } finally {
      setIsInviting(false);
    }
  };

  const handleAcceptInviteToken = async () => {
    if (!inviteAcceptToken.trim()) {
      toast.error('Invite token is required.');
      return;
    }
    try {
      setIsAcceptingInvite(true);
      const accepted = await acceptOrganizationInvite(inviteAcceptToken.trim());
      setInviteAcceptToken('');
      await refreshOrganizations(accepted.organizationId);
      await refreshIncomingInvites();
      toast.success('Invite accepted. Organization added to your workspace.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to accept invite token.'));
    } finally {
      setIsAcceptingInvite(false);
    }
  };

  const handleAcceptIncomingInvite = async (invite: OrganizationIncomingInviteSummary) => {
    const safeInviteId = String(invite.inviteId || '').trim();
    if (!safeInviteId) return;
    try {
      setIncomingInviteActionBusyKey(`${safeInviteId}:accept`);
      const accepted = await acceptOrganizationInviteById(safeInviteId);
      await refreshIncomingInvites();
      await refreshOrganizations(accepted.organizationId);
      toast.success(`Joined ${invite.organizationName || 'organization'} as ${invite.role}.`);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to accept incoming invite.'));
    } finally {
      setIncomingInviteActionBusyKey('');
    }
  };

  const handleRejectIncomingInvite = async (invite: OrganizationIncomingInviteSummary) => {
    const safeInviteId = String(invite.inviteId || '').trim();
    if (!safeInviteId) return;
    try {
      setIncomingInviteActionBusyKey(`${safeInviteId}:reject`);
      await rejectOrganizationInvite(safeInviteId);
      await refreshIncomingInvites();
      toast.success(`Invite from ${invite.organizationName || 'organization'} rejected.`);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to reject invite.'));
    } finally {
      setIncomingInviteActionBusyKey('');
    }
  };

  const handleCancelPendingInvite = async (invite: OrganizationPendingInviteSummary) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    const safeInviteId = String(invite.inviteId || '').trim();
    if (!safeInviteId) return;
    try {
      setPendingInviteActionBusyId(safeInviteId);
      await cancelOrganizationInvite(selectedOrganizationId, safeInviteId);
      await Promise.all([
        refreshPendingInvites(selectedOrganizationId),
        refreshActivity(selectedOrganizationId),
      ]);
      toast.success(`Invite cancelled for ${invite.email || 'recipient'}.`);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to cancel pending invite.'));
    } finally {
      setPendingInviteActionBusyId('');
    }
  };

  const handleCopyInviteToken = async () => {
    if (!lastInviteToken) {
      toast.error('No invite token available.');
      return;
    }
    try {
      await navigator.clipboard.writeText(lastInviteToken);
      toast.success('Invite token copied.');
    } catch {
      toast.error('Unable to copy invite token.');
    }
  };

  const handleCopyInviteAcceptUrl = async () => {
    if (!lastInviteAcceptUrl) {
      toast.error('No invite link available.');
      return;
    }
    try {
      await navigator.clipboard.writeText(lastInviteAcceptUrl);
      toast.success('Invite link copied.');
    } catch {
      toast.error('Unable to copy invite link.');
    }
  };

  const handleLeaveOrganization = async () => {
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    if (!canLeaveCurrentOrganization) {
      toast.error('Active membership is required to leave organization.');
      return;
    }
    if (ownerLeaveBlocked) {
      toast.error('Add another active owner before leaving this organization.');
      return;
    }
    if (leaveOrgConfirmText.trim().toUpperCase() !== 'LEAVE') {
      toast.error('Type LEAVE to confirm self-exit.');
      return;
    }
    try {
      setIsLeavingOrganization(true);
      await leaveOrganizationMembership(selectedOrganizationId, {
        reason: 'member_self_leave',
        rotateAffectedVaults: true,
      });
      setLeaveOrgConfirmText('');
      await Promise.all([
        refreshOrganizations(),
        refreshIncomingInvites(),
      ]);
      toast.success('You left the organization.');
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'leave_organization'))) {
        toast.error(getApiErrorMessage(error, 'Unable to leave organization.'));
      }
    } finally {
      setIsLeavingOrganization(false);
    }
  };

  const handleIssueGrantFromQueue = async (entry: OrganizationPendingGrantQueueEntry) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!keyHierarchy) {
      return toast.error('Key hierarchy is required before issuing grants. Refresh organization state and retry.');
    }
    const queueKey = `${entry.memberId}:${entry.vaultId}`;
    try {
      setIssuingGrantQueueKey(queueKey);
      const vaultState = keyHierarchy.vaultKeys.find((row) => row.vaultId === entry.vaultId) || null;
      const grantVersion = Math.max(1, Number(vaultState?.grantVersion || 0) + 1);
      const result = await issueOrganizationAccessGrant(selectedOrganizationId, {
        memberId: entry.memberId,
        vaultId: entry.vaultId,
        grantVersion,
        provenance: {
          hierarchySchemaVersion: Math.max(1, Number(keyHierarchy.schemaVersion || 1)),
          organizationRootKeyVersion: Math.max(1, Number(keyHierarchy.organizationRootKey?.keyVersion || 1)),
          vaultKeyVersion: Math.max(1, Number(vaultState?.keyVersion || 1)),
          issuedByMemberId: String(selectedOrganization?.memberId || '').trim() || undefined,
        },
      });
      toast.success(`Grant issued (v${result.grantVersion || 'n/a'}).`);
      await refreshPendingGrantQueue(selectedOrganizationId);
      await refreshApprovalQueue(selectedOrganizationId);
      await refreshMembers(selectedOrganizationId);
      await refreshActivity(selectedOrganizationId);
      await refreshKeyHierarchy(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to issue access grant.'));
    } finally {
      setIssuingGrantQueueKey('');
    }
  };

  const handleIssueAllPendingGrants = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (pendingGrantQueue.length === 0) return toast.error('No pending grants to issue.');
    if (!keyHierarchy) return toast.error('Key hierarchy is required before issuing grants.');
    try {
      setIsIssuingAllPendingGrants(true);
      setIssuingGrantQueueKey('bulk');
      let issued = 0;
      let failed = 0;
      const nextGrantVersionByVault = new Map<string, number>();

      for (const entry of pendingGrantQueue) {
        try {
          const vaultState = keyHierarchy.vaultKeys.find((row) => row.vaultId === entry.vaultId) || null;
          const defaultGrantVersion = Math.max(1, Number(vaultState?.grantVersion || 0) + 1);
          const grantVersion = Math.max(
            1,
            Number(nextGrantVersionByVault.get(entry.vaultId) || defaultGrantVersion),
          );
          await issueOrganizationAccessGrant(selectedOrganizationId, {
            memberId: entry.memberId,
            vaultId: entry.vaultId,
            grantVersion,
            provenance: {
              hierarchySchemaVersion: Math.max(1, Number(keyHierarchy.schemaVersion || 1)),
              organizationRootKeyVersion: Math.max(1, Number(keyHierarchy.organizationRootKey?.keyVersion || 1)),
              vaultKeyVersion: Math.max(1, Number(vaultState?.keyVersion || 1)),
              issuedByMemberId: String(selectedOrganization?.memberId || '').trim() || undefined,
            },
          });
          nextGrantVersionByVault.set(entry.vaultId, grantVersion + 1);
          issued += 1;
        } catch {
          failed += 1;
        }
      }

      if (failed === 0) {
        toast.success(`Issued ${issued} grants from queue.`);
      } else if (issued === 0) {
        toast.error(`Grant issuance failed for ${failed} entries.`);
      } else {
        toast.warning(`Issued ${issued} grants, failed ${failed}.`);
      }

      await refreshPendingGrantQueue(selectedOrganizationId);
      await refreshApprovalQueue(selectedOrganizationId);
      await refreshMembers(selectedOrganizationId);
      await refreshKeyHierarchy(selectedOrganizationId);
    } finally {
      setIssuingGrantQueueKey('');
      setIsIssuingAllPendingGrants(false);
    }
  };

  const handleCreateGroup = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    const safeName = newGroupName.trim();
    if (!safeName) return toast.error('Group name is required.');

    try {
      setIsGroupActionBusy(true);
      await createOrganizationGroup(selectedOrganizationId, {
        name: safeName,
        description: newGroupDescription.trim(),
      });
      setNewGroupName('');
      setNewGroupDescription('');
      toast.success('Group created.');
      await refreshGroups(selectedOrganizationId);
      await refreshMembers(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to create group.'));
    } finally {
      setIsGroupActionBusy(false);
    }
  };

  const handleUpdateGroup = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedGroup) return toast.error('Select group first.');
    if (!groupEditName.trim()) return toast.error('Group name is required.');

    try {
      setIsGroupActionBusy(true);
      await updateOrganizationGroup(selectedOrganizationId, selectedGroup.id, {
        name: groupEditName.trim(),
        description: groupEditDescription.trim(),
      });
      toast.success('Group updated.');
      await refreshGroups(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to update group.'));
    } finally {
      setIsGroupActionBusy(false);
    }
  };

  const handleDeleteGroup = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedGroup) return toast.error('Select group first.');

    try {
      setIsGroupActionBusy(true);
      await deleteOrganizationGroup(selectedOrganizationId, selectedGroup.id);
      toast.success('Group deleted.');
      await refreshGroups(selectedOrganizationId);
      await refreshMembers(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to delete group.'));
    } finally {
      setIsGroupActionBusy(false);
    }
  };

  const handleAssignGroupMember = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedGroup) return toast.error('Select group first.');
    if (!groupMemberToAssign.trim()) return toast.error('Select member to assign.');

    try {
      setIsGroupActionBusy(true);
      await addOrganizationGroupMember(selectedOrganizationId, selectedGroup.id, groupMemberToAssign.trim());
      setGroupMemberToAssign('');
      toast.success('Member assigned to group.');
      await refreshGroups(selectedOrganizationId);
      await refreshMembers(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to assign member.'));
    } finally {
      setIsGroupActionBusy(false);
    }
  };

  const handleRemoveGroupMember = async (memberId: string) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedGroup) return toast.error('Select group first.');
    if (!memberId.trim()) return;

    try {
      setIsGroupActionBusy(true);
      await removeOrganizationGroupMember(selectedOrganizationId, selectedGroup.id, memberId.trim());
      toast.success('Member removed from group.');
      await refreshGroups(selectedOrganizationId);
      await refreshMembers(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to remove member.'));
    } finally {
      setIsGroupActionBusy(false);
    }
  };

  const handleCreateVault = async () => {
    if (!selectedOrganizationId) { toast.error('Select organization first.'); return false; }
    if (!newVaultName.trim()) { toast.error('Vault name is required.'); return false; }
    try {
      setIsVaultActionBusy(true);
      const created = await createOrganizationVault(selectedOrganizationId, {
        name: newVaultName.trim(),
        description: newVaultDescription.trim(),
        departmentTag: newVaultDepartmentTag.trim(),
      });
      setNewVaultName('');
      setNewVaultDescription('');
      setNewVaultDepartmentTag('');
      toast.success('Vault created.');
      await refreshVaults(selectedOrganizationId);
      await refreshKeyHierarchy(selectedOrganizationId);
      if (created.id) {
        setSelectedVaultId(created.id);
      }
      return true;
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to create vault.'));
      return false;
    } finally {
      setIsVaultActionBusy(false);
    }
  };

  const handleUpdateMemberRole = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!roleUpdateMemberId.trim()) return toast.error('Select member first.');
    if (!actorAssignableRoles.includes(roleUpdateTarget)) {
      return toast.error('Selected role is not assignable for your actor role.');
    }
    try {
      setIsRoleUpdateBusy(true);
      await updateOrganizationMemberRole(selectedOrganizationId, roleUpdateMemberId.trim(), roleUpdateTarget);
      toast.success('Member role updated.');
      await refreshMembers(selectedOrganizationId);
      await refreshOrganizations();
      await refreshPendingGrantQueue(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to update member role.'));
    } finally {
      setIsRoleUpdateBusy(false);
    }
  };

  const handleMemberStatusChange = async (
    nextStatus: 'active' | 'suspended',
    memberIdOverride?: string,
  ) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    const targetId = String(memberIdOverride || memberStatusTargetId || '').trim();
    if (!targetId) return toast.error('Select member first.');
    const targetMember = members.find((member) => member.id === targetId) || null;
    if (!targetMember) return toast.error('Selected member not found.');
    if (targetMember.id === selectedOrganization?.memberId) {
      return toast.error('You cannot change your own status from this account.');
    }
    if (targetMember.role === 'owner' && selectedOrganization?.role !== 'owner') {
      return toast.error('Only owner can update owner lifecycle state.');
    }
    const currentStatus = String(targetMember.status || '').toLowerCase();
    if (currentStatus === nextStatus) {
      return toast.error(`Member is already ${nextStatus}.`);
    }

    try {
      setIsMemberStatusBusy(true);
      setPendingMemberStatusUpdate({
        memberId: targetId,
        status: nextStatus,
      });
      const result = await updateOrganizationMemberStatus(selectedOrganizationId, targetId, nextStatus);
      setPendingMemberStatusUpdate(null);
      if (nextStatus === 'suspended') {
        toast.success(`Member suspended. Sessions revoked: ${result.revokedOrgSessionCount + result.revokedUserSessionCount}.`);
      } else {
        toast.success('Member reactivated.');
      }
      await Promise.all([
        refreshMembers(selectedOrganizationId),
        refreshOrganizations(),
        refreshActivity(selectedOrganizationId),
        refreshDeviceSessions(selectedOrganizationId, includeRevokedDeviceSessions),
      ]);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'update_member_status'))) {
        setPendingMemberStatusUpdate(null);
        toast.error(getApiErrorMessage(error, 'Unable to update member status.'));
      }
    } finally {
      setIsMemberStatusBusy(false);
    }
  };

  const handleUpdateVault = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedVault) return toast.error('Select vault first.');
    if (!vaultEditName.trim()) return toast.error('Vault name is required.');
    try {
      setIsVaultActionBusy(true);
      await updateOrganizationVault(selectedOrganizationId, selectedVault.id, {
        name: vaultEditName.trim(),
        description: vaultEditDescription.trim(),
        departmentTag: vaultEditDepartmentTag.trim(),
      });
      toast.success('Vault updated.');
      await refreshVaults(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to update vault.'));
    } finally {
      setIsVaultActionBusy(false);
    }
  };

  const handleSaveVaultGovernance = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedVault) return toast.error('Select vault first.');
    if (!canManageSelectedVaultGovernance) {
      return toast.error('Current role cannot update vault governance for this vault.');
    }
    try {
      setIsVaultGovernanceSaving(true);
      const snapshot = await updateOrganizationVaultGovernance(selectedOrganizationId, selectedVault.id, {
        ...vaultGovernanceDraft,
        vaultId: selectedVault.id,
      });
      setVaultGovernanceSnapshot(snapshot);
      setVaultGovernanceDraft(snapshot.profile);
      toast.success('Vault governance profile saved.');
      await refreshApprovalQueue(selectedOrganizationId);
      await refreshPendingGrantQueue(selectedOrganizationId);
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'save_vault_governance'))) {
        toast.error(getApiErrorMessage(error, 'Unable to save vault governance.'));
      }
    } finally {
      setIsVaultGovernanceSaving(false);
    }
  };

  const handleResetVaultGovernanceToInherit = () => {
    setVaultGovernanceDraft((current) => ({
      ...current,
      exportStepUpMode: 'inherit',
      deviceApprovalMode: 'inherit',
      accessApprovalMode: 'inherit',
    }));
  };

  const handleSaveVaultGovernanceDefaults = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!canManagePolicies) {
      return toast.error('Only owner/admin can update organization governance defaults.');
    }
    try {
      setIsVaultGovernanceDefaultsSaving(true);
      const result = await updateOrganizationPolicies(
        selectedOrganizationId,
        policyDraft,
        {
          vaultGovernanceDefaults: {
            exportStepUpMode: vaultGovernanceDefaultsDraft.exportStepUpMode,
            deviceApprovalMode: vaultGovernanceDefaultsDraft.deviceApprovalMode,
            accessApprovalMode: vaultGovernanceDefaultsDraft.accessApprovalMode,
            sensitivityAccessApprovalModes: {
              standard: vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.standard,
              sensitive: vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.sensitive,
              critical: vaultGovernanceDefaultsDraft.sensitivityAccessApprovalModes.critical,
            },
          },
        },
      );
      setPolicyDraft(result.policy);
      setDashboardPolicies(result.policy);
      markDashboardData('policies', 'ready');
      setVaultGovernanceDefaultsDraft(result.vaultGovernanceDefaults);
      setLastPolicyUpdatedAt(result.updatedAt || new Date().toISOString());
      if (selectedVault) {
        await refreshVaultGovernance(selectedOrganizationId, selectedVault.id);
      }
      await refreshApprovalQueue(selectedOrganizationId);
      await refreshPendingGrantQueue(selectedOrganizationId);
      await refreshActivity(selectedOrganizationId);
      toast.success('Organization governance defaults saved.');
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'save_policies'))) {
        toast.error(getApiErrorMessage(error, 'Unable to save governance defaults.'));
      }
    } finally {
      setIsVaultGovernanceDefaultsSaving(false);
    }
  };

  const handleChangeVaultStatus = async (status: 'active' | 'archived'): Promise<boolean> => {
    if (!selectedOrganizationId || !selectedVault || !canManageSelectedVaultGovernance || isVaultActionBusy) return false;
    try {
      setIsVaultActionBusy(true);
      const updated = await updateOrganizationVault(selectedOrganizationId, selectedVault.id, { status });
      setVaults(rows => rows.map(vault => vault.id === selectedVault.id
        ? { ...vault, status, archivedAt: updated.archivedAt, updatedAt: updated.updatedAt || vault.updatedAt }
        : vault));
      toast.success(status === 'archived' ? 'Vault archived.' : 'Vault restored.');
      return true;
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to change vault status.'));
      return false;
    } finally {
      setIsVaultActionBusy(false);
    }
  };

  const handleUpsertVaultPermission = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedVault) return toast.error('Select vault first.');
    if (!vaultPermissionSubjectId.trim()) return toast.error('Select subject first.');
    if (!(vaultPermissionDraft.canRead || vaultPermissionDraft.canWrite || vaultPermissionDraft.canManage || vaultPermissionDraft.canExport)) {
      return toast.error('At least one permission must be enabled.');
    }
    try {
      setIsVaultActionBusy(true);
      await upsertOrganizationVaultPermission(selectedOrganizationId, selectedVault.id, {
        subjectType: vaultPermissionSubjectType,
        subjectId: vaultPermissionSubjectId.trim(),
        canRead: vaultPermissionDraft.canRead,
        canWrite: vaultPermissionDraft.canWrite,
        canManage: vaultPermissionDraft.canManage,
        canExport: vaultPermissionDraft.canExport,
      });
      setVaultPermissionSubjectId('');
      toast.success('Vault permission updated.');
      await refreshVaultPermissions(selectedOrganizationId, selectedVault.id);
      await refreshVaults(selectedOrganizationId);
      await refreshPendingGrantQueue(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to update vault permission.'));
    } finally {
      setIsVaultActionBusy(false);
    }
  };

  const handleRemoveVaultPermission = async (entry: OrganizationVaultPermissionEntry) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedVault) return toast.error('Select vault first.');
    try {
      setIsVaultActionBusy(true);
      await removeOrganizationVaultPermission(
        selectedOrganizationId,
        selectedVault.id,
        entry.subjectType,
        entry.subjectId,
      );
      toast.success('Vault permission removed.');
      await refreshVaultPermissions(selectedOrganizationId, selectedVault.id);
      await refreshVaults(selectedOrganizationId);
      await refreshPendingGrantQueue(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to remove vault permission.'));
    } finally {
      setIsVaultActionBusy(false);
    }
  };

  const handleCreateItem = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedVaultId) return toast.error('Select vault first.');
    if (!itemFormPayload.title.trim() && !itemFormPayload.username.trim() && !itemFormPayload.notes.trim()) {
      return toast.error('Item title, username, or note is required.');
    }
    try {
      setIsItemActionBusy(true);
      const encryptedCiphertext = await encryptOrganizationItemPayload(itemFormPayload, {
        vaultId: selectedVaultId,
        itemId: crypto.randomUUID(),
        itemType: itemFormType,
      });
      const result = await createOrganizationVaultItem(selectedOrganizationId, selectedVaultId, {
        type: itemFormType,
        ciphertext: encryptedCiphertext,
        wrappedItemKey: createOrganizationItemWrapHint(selectedVaultId),
      });
      toast.success('Shared item created.');
      await refreshItems(selectedOrganizationId, selectedVaultId, includeDeletedItems);
      if (result.itemId) {
        setSelectedItemId(result.itemId);
        await refreshItemVersions(selectedOrganizationId, result.itemId);
      }
      setItemFormPayload(EMPTY_ORGANIZATION_ITEM_PAYLOAD);
      setItemFormType('login');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to create shared item.'));
    } finally {
      setIsItemActionBusy(false);
    }
  };

  const handleUpdateItem = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedItem) return toast.error('Select item first.');
    if (selectedItem.deletedAt) return toast.error('Restore deleted item before editing.');
    try {
      setIsItemActionBusy(true);
      const encryptedCiphertext = await encryptOrganizationItemPayload(itemFormPayload, {
        vaultId: selectedItem.vaultId,
        itemId: selectedItem.id,
        itemType: (String(selectedItem.type || '').trim() || 'login') as OrganizationItemType,
        itemVersion: selectedItem.itemVersion + 1,
        createdByMemberId: selectedItem.createdByMemberId,
        previousCiphertext: selectedItem.ciphertext,
      });
      const result = await updateOrganizationItem(selectedOrganizationId, selectedItem.id, {
        ciphertext: encryptedCiphertext,
        wrappedItemKey: createOrganizationItemWrapHint(selectedItem.vaultId),
        itemVersion: selectedItem.itemVersion + 1,
      });
      toast.success(`Item updated (v${result.itemVersion}).`);
      await refreshItems(selectedOrganizationId, selectedVaultId, includeDeletedItems);
      await refreshItemVersions(selectedOrganizationId, selectedItem.id);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to update shared item.'));
    } finally {
      setIsItemActionBusy(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedItem) return toast.error('Select item first.');
    if (selectedItem.deletedAt) return toast.error('Item already deleted.');
    try {
      setIsItemActionBusy(true);
      await deleteOrganizationItem(selectedOrganizationId, selectedItem.id);
      toast.success('Item moved to soft-delete state.');
      await refreshItems(selectedOrganizationId, selectedVaultId, true);
      await refreshItemVersions(selectedOrganizationId, selectedItem.id);
      setIncludeDeletedItems(true);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to delete shared item.'));
    } finally {
      setIsItemActionBusy(false);
    }
  };

  const handleRestoreItem = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedItem) return toast.error('Select item first.');
    if (!selectedItem.deletedAt) return toast.error('Item is already active.');
    try {
      setIsItemActionBusy(true);
      await restoreOrganizationItem(selectedOrganizationId, selectedItem.id);
      toast.success('Item restored.');
      await refreshItems(selectedOrganizationId, selectedVaultId, includeDeletedItems);
      await refreshItemVersions(selectedOrganizationId, selectedItem.id);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to restore shared item.'));
    } finally {
      setIsItemActionBusy(false);
    }
  };

  const handleMoveItem = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!selectedItem) return toast.error('Select item first.');
    if (!itemMoveTargetVaultId.trim()) return toast.error('Select target vault.');
    if (selectedItem.deletedAt) return toast.error('Restore deleted item before moving.');
    if (itemMoveTargetVaultId === selectedItem.vaultId) return toast.error('Select a different vault.');
    try {
      setIsItemActionBusy(true);
      const moveRequiresCiphertextRebind = isV3ItemEnvelope(selectedItem.ciphertext);
      const movedCiphertext = moveRequiresCiphertextRebind
        ? await encryptOrganizationItemPayload(selectedItem.payload, {
          vaultId: itemMoveTargetVaultId,
          itemId: selectedItem.id,
          itemType: (String(selectedItem.type || '').trim() || 'login') as OrganizationItemType,
          itemVersion: selectedItem.itemVersion + 1,
          createdByMemberId: selectedItem.createdByMemberId,
          previousCiphertext: selectedItem.ciphertext,
        })
        : undefined;
      await moveOrganizationItem(selectedOrganizationId, selectedItem.id, {
        targetVaultId: itemMoveTargetVaultId,
        wrappedItemKey: createOrganizationItemWrapHint(itemMoveTargetVaultId),
        ciphertext: movedCiphertext,
        itemVersion: moveRequiresCiphertextRebind
          ? selectedItem.itemVersion + 1
          : undefined,
      });
      toast.success('Item moved to target vault.');
      setSelectedVaultId(itemMoveTargetVaultId);
      await refreshVaults(selectedOrganizationId);
      await refreshItems(selectedOrganizationId, itemMoveTargetVaultId, includeDeletedItems);
      await refreshItemVersions(selectedOrganizationId, selectedItem.id);
      setItemMoveTargetVaultId('');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to move shared item.'));
    } finally {
      setIsItemActionBusy(false);
    }
  };

  const handleCreateContinuityPackage = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!canManageContinuityPackages) return toast.error('Only owner/admin can manage continuity packages.');
    const policyType = continuityPolicyTypeDraft.trim().toLowerCase();
    if (!policyType) return toast.error('Policy type is required.');
    try {
      setIsContinuityActionBusy(true);
      const created = await createOrganizationContinuityPackage(selectedOrganizationId, {
        policyType,
        packageCiphertext: continuityCiphertextDraft.trim() || undefined,
        status: 'active',
      });
      setLastContinuityUpdatedAt(created.updatedAt || new Date().toISOString());
      setContinuityCiphertextDraft('');
      toast.success('Continuity package saved.');
      await refreshContinuityPackages(selectedOrganizationId, continuityIncludeArchived);
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'save_continuity_package'))) {
        toast.error(getApiErrorMessage(error, 'Unable to create continuity package.'));
      }
    } finally {
      setIsContinuityActionBusy(false);
    }
  };

  const handleUpdateContinuityPackageStatus = async (
    packageId: string,
    status: OrganizationContinuityPackageStatus,
  ) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!canManageContinuityPackages) return toast.error('Only owner/admin can manage continuity packages.');
    const safePackageId = packageId.trim();
    if (!safePackageId) return toast.error('Continuity package id is required.');
    const busyKey = `${safePackageId}:${status}`;
    try {
      setContinuityStatusBusyKey(busyKey);
      await updateOrganizationContinuityPackageStatus(selectedOrganizationId, safePackageId, status);
      setPendingContinuityStatusUpdate(null);
      toast.success(`Continuity package marked ${status}.`);
      await refreshContinuityPackages(selectedOrganizationId, continuityIncludeArchived);
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      setPendingContinuityStatusUpdate({ packageId: safePackageId, status });
      if (!(await maybeHandleStepUpError(error, 'update_continuity_package_status'))) {
        setPendingContinuityStatusUpdate(null);
        toast.error(getApiErrorMessage(error, 'Unable to update continuity package status.'));
      }
    } finally {
      setContinuityStatusBusyKey('');
    }
  };

  const handleRevokeDeviceSession = async (sessionId: string) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    const safeSessionId = sessionId.trim();
    if (!safeSessionId) return toast.error('Session id is required.');
    try {
      setDeviceSessionActionBusyId(safeSessionId);
      await revokeOrganizationDeviceSession(selectedOrganizationId, safeSessionId, {
        reason: 'org_admin_remote_revoke',
      });
      setPendingDeviceSessionRevokeId('');
      toast.success('Session revoked.');
      await refreshDeviceSessions(selectedOrganizationId, includeRevokedDeviceSessions);
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      setPendingDeviceSessionRevokeId(safeSessionId);
      if (!(await maybeHandleStepUpError(error, 'revoke_device_session'))) {
        setPendingDeviceSessionRevokeId('');
        toast.error(getApiErrorMessage(error, 'Unable to revoke session.'));
      }
    } finally {
      setDeviceSessionActionBusyId('');
    }
  };

  const handleRotateVaultKeyState = async (vaultIdInput?: string) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    const safeVaultId = String(vaultIdInput || selectedVaultId || '').trim();
    if (!safeVaultId) return toast.error('Select vault first.');
    const reason = String(vaultKeyRotateReason || '').trim() || 'manual_rotation';
    try {
      setVaultKeyRotationBusyId(safeVaultId);
      await rotateOrganizationVaultKeyState(selectedOrganizationId, safeVaultId, { reason });
      setPendingVaultKeyRotateVaultId('');
      toast.success('Vault key state rotated.');
      await Promise.all([
        refreshKeyHierarchy(selectedOrganizationId),
        refreshActivity(selectedOrganizationId),
      ]);
    } catch (error: unknown) {
      setPendingVaultKeyRotateVaultId(safeVaultId);
      if (!(await maybeHandleStepUpError(error, 'rotate_vault_key_state'))) {
        setPendingVaultKeyRotateVaultId('');
        toast.error(getApiErrorMessage(error, 'Unable to rotate vault key state.'));
      }
    } finally {
      setVaultKeyRotationBusyId('');
    }
  };

  const handleOffboardMember = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (!offboardMemberId.trim()) return toast.error('Member id is required.');
    if (!offboardConfirmed) return toast.error('Please confirm offboarding checklist.');
    if (!selectedOffboardMember) return toast.error('Select a valid member for offboarding.');
    if (!canOffboardOwners && selectedOffboardMember.role === 'owner') {
      return toast.error('Only owner can offboard another owner.');
    }
    try {
      setIsOffboarding(true);
      const result = await offboardOrganizationMember(selectedOrganizationId, offboardMemberId.trim(), {
        reason: offboardReason.trim() || 'employee_departure',
        rotateAffectedVaults,
      });
      setLastOffboardResult(result);
      setLastOffboardVaultIds(result.rotationRequiredVaultIds);
      setOffboardConfirmed(false);
      toast.success('Member offboarded.');
      await Promise.all([
        refreshMembers(selectedOrganizationId),
        refreshGroups(selectedOrganizationId),
        refreshPendingGrantQueue(selectedOrganizationId),
        refreshActivity(selectedOrganizationId),
        refreshVaults(selectedOrganizationId),
        refreshDeviceSessions(selectedOrganizationId, includeRevokedDeviceSessions),
        refreshKeyHierarchy(selectedOrganizationId),
      ]);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'offboard_member'))) {
        toast.error(getApiErrorMessage(error, 'Unable to offboard member.'));
      }
    } finally {
      setIsOffboarding(false);
    }
  };

  const handleSavePolicies = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    try {
      setIsSavingPolicies(true);
      const result = await updateOrganizationPolicies(selectedOrganizationId, policyDraft);
      setPolicyDraft(result.policy);
      setDashboardPolicies(result.policy);
      markDashboardData('policies', 'ready');
      setVaultGovernanceDefaultsDraft(result.vaultGovernanceDefaults);
      setLastPolicyUpdatedAt(result.updatedAt || new Date().toISOString());
      toast.success('Policies updated.');
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'save_policies'))) {
        toast.error(getApiErrorMessage(error, 'Unable to save policies.'));
      }
    } finally {
      setIsSavingPolicies(false);
    }
  };

  const handleSaveApprovalConfig = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    if (approvalMatrixDraft.length === 0) return toast.error('Approval matrix is empty.');
    try {
      setIsApprovalConfigSaving(true);
      const snapshot = await updateOrganizationApprovalConfig(selectedOrganizationId, {
        ...approvalConfig,
        matrix: approvalMatrixDraft,
      });
      setApprovalConfig(snapshot.config);
      setApprovalMatrixDraft(snapshot.config.matrix);
      toast.success('Approval matrix saved.');
      await refreshApprovalQueue(selectedOrganizationId);
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'save_approval_config'))) {
        toast.error(getApiErrorMessage(error, 'Unable to save approval matrix.'));
      }
    } finally {
      setIsApprovalConfigSaving(false);
    }
  };

  const handleApprovalDecision = async (entry: OrganizationApprovalQueueEntry, decision: 'approve' | 'deny') => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    const queueKey = `${decision}:${entry.memberId}:${entry.vaultId}`;
    try {
      setIssuingGrantQueueKey(queueKey);
      const result = await decideOrganizationApproval(selectedOrganizationId, {
        memberId: entry.memberId,
        vaultId: entry.vaultId,
        decision,
        reason: decision === 'deny' ? 'manual_denied_from_approval_queue' : 'manual_approved_from_approval_queue',
      });
      if (decision === 'approve' && result.readyForIssuance) {
        const queueEntry = pendingGrantQueue.find((row) => (
          row.memberId === entry.memberId && row.vaultId === entry.vaultId
        ));
        if (queueEntry) {
          await handleIssueGrantFromQueue(queueEntry);
        } else {
          toast.success('Approval threshold reached.');
        }
      } else if (decision === 'deny') {
        toast.success('Request denied.');
      } else {
        toast.success(`Approval captured (${result.approvedCount}/${result.requiredApprovals}).`);
      }
      await Promise.all([
        refreshApprovalQueue(selectedOrganizationId),
        refreshPendingGrantQueue(selectedOrganizationId),
        refreshActivity(selectedOrganizationId),
      ]);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to process approval decision.'));
    } finally {
      setIssuingGrantQueueKey('');
    }
  };

  const handleSaveReportTemplate = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    try {
      setIsReportTemplateBusy(true);
      const baseTemplate = reportTemplates.find((entry) => entry.id === selectedReportTemplateId);
      const nowIso = new Date().toISOString();
      const nextTemplate: OrganizationReportTemplate = {
        id: baseTemplate?.id || `template-${Date.now()}`,
        name: baseTemplate?.name || `Template ${reportType.replace(/_/g, ' ')}`,
        description: baseTemplate?.description || 'Saved from report filters',
        type: reportType,
        rangeDays: Number.parseInt(reportRangeDays, 10) || 30,
        roleFilter: reportRoleFilter,
        actionFilter: reportActionFilter.trim(),
        targetTypeFilter: reportTargetTypeFilter.trim(),
        enabled: true,
        createdAt: baseTemplate?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      const nextTemplates = [
        ...reportTemplates.filter((entry) => entry.id !== nextTemplate.id),
        nextTemplate,
      ];
      const snapshot = await updateOrganizationReportTemplates(selectedOrganizationId, nextTemplates);
      setReportTemplates(snapshot.templates);
      setSelectedReportTemplateId(nextTemplate.id);
      toast.success('Report template saved.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save report template.'));
    } finally {
      setIsReportTemplateBusy(false);
    }
  };

  const handleApplySelectedReportTemplate = () => {
    if (!selectedReportTemplate) {
      toast.error('Select a saved template first.');
      return;
    }
    setReportType(selectedReportTemplate.type);
    const normalizedRange = String(Math.max(1, Number(selectedReportTemplate.rangeDays || 30)));
    if (normalizedRange === '7' || normalizedRange === '30' || normalizedRange === '90') {
      setReportRangeDays(normalizedRange as '7' | '30' | '90');
    } else {
      setReportRangeDays('30');
    }
    setReportRoleFilter(selectedReportTemplate.roleFilter || 'all');
    setReportActionFilter(selectedReportTemplate.actionFilter || '');
    setReportTargetTypeFilter(selectedReportTemplate.targetTypeFilter || '');
    toast.success('Report template filters applied.');
  };

  const handleGenerateServerReport = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    try {
      setIsGeneratingServerReport(true);
      const response = await generateOrganizationReport(selectedOrganizationId, {
        type: reportType,
        rangeDays: Number.parseInt(reportRangeDays, 10) || 30,
        roleFilter: reportRoleFilter,
        actionFilter: reportActionFilter.trim(),
        targetTypeFilter: reportTargetTypeFilter.trim(),
        limit: 2000,
      });
      setServerGeneratedReport(response.report);
      toast.success(`Server report generated (${response.report.rowCount} rows).`);
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'generate_report_export'))) {
        toast.error(getApiErrorMessage(error, 'Unable to generate server report.'));
      }
    } finally {
      setIsGeneratingServerReport(false);
    }
  };

  const handleCreateWeeklyReportSchedule = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    try {
      setIsReportScheduleBusy(true);
      const nowIso = new Date().toISOString();
      const scheduleId = `schedule-${Date.now()}`;
      const templateId = selectedReportTemplateId || `template-${Date.now()}`;
      let nextTemplates = reportTemplates;
      if (!reportTemplates.some((entry) => entry.id === templateId)) {
        nextTemplates = [
          ...reportTemplates,
          {
            id: templateId,
            name: `Template ${reportType.replace(/_/g, ' ')}`,
            description: 'Auto-created by schedule',
            type: reportType,
            rangeDays: Number.parseInt(reportRangeDays, 10) || 30,
            roleFilter: reportRoleFilter,
            actionFilter: reportActionFilter.trim(),
            targetTypeFilter: reportTargetTypeFilter.trim(),
            enabled: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ];
        const templateSnapshot = await updateOrganizationReportTemplates(selectedOrganizationId, nextTemplates);
        nextTemplates = templateSnapshot.templates;
        setReportTemplates(nextTemplates);
      }
      const newSchedule: OrganizationReportSchedule = {
        id: scheduleId,
        name: `Weekly ${reportType.replace(/_/g, ' ')} report`,
        templateId,
        type: reportType,
        frequency: 'weekly',
        timeOfDayUtc: '09:00',
        dayOfWeek: 1,
        dayOfMonth: 1,
        emails: [],
        enabled: true,
        lastRunAt: '',
        lastStatus: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const nextSchedules: OrganizationReportSchedule[] = [
        ...reportSchedules,
        newSchedule,
      ];
      const scheduleSnapshot = await updateOrganizationReportSchedules(selectedOrganizationId, nextSchedules);
      setReportSchedules(scheduleSnapshot.schedules);
      toast.success('Weekly report schedule created.');
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'save_report_schedules'))) {
        toast.error(getApiErrorMessage(error, 'Unable to create report schedule.'));
      }
    } finally {
      setIsReportScheduleBusy(false);
    }
  };

  const handleRunReportScheduleNow = async (scheduleId: string) => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    const safeScheduleId = String(scheduleId || '').trim();
    if (!safeScheduleId) return toast.error('Select a report schedule first.');
    try {
      setRunningReportScheduleId(safeScheduleId);
      setPendingReportRunScheduleId('');
      const response = await runOrganizationReportScheduleNow(selectedOrganizationId, safeScheduleId);
      const updatedSchedule = response.schedule;
      if (updatedSchedule) {
        setReportSchedules((current) => [
          ...current.filter((entry) => entry.id !== updatedSchedule.id),
          updatedSchedule,
        ]);
      }
      toast.success(`Schedule run complete (${response.rowCount} rows).`);
      await refreshActivity(selectedOrganizationId);
      await refreshReportSchedules(selectedOrganizationId);
    } catch (error: unknown) {
      setPendingReportRunScheduleId(safeScheduleId);
      if (!(await maybeHandleStepUpError(error, 'run_report_schedule_export'))) {
        setPendingReportRunScheduleId('');
        toast.error(getApiErrorMessage(error, 'Unable to run report schedule.'));
      }
    } finally {
      setRunningReportScheduleId('');
    }
  };

  const handleIdentityProviderConnectivityTest = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    const endpoint = identityProviderTestEndpoint.trim() || identitySettings.scimBaseUrl.trim();
    if (!endpoint) return toast.error('Add provider endpoint URL first.');
    const runtimeHeader = scimSyncRuntimeAuthHeader.trim();
    try {
      setIsIdentityProviderTesting(true);
      const provider = identitySettings.scimEnabled ? 'scim' : (identitySettings.ssoEnabled ? 'sso' : 'identity');
      const result = await testOrganizationIdentityProvider(selectedOrganizationId, {
        provider,
        endpoint,
        providerPreset: provider === 'scim' ? identitySettings.scimProviderPreset : undefined,
        method: 'GET',
        authType: runtimeHeader ? 'authorization_header' : 'none',
        authorizationHeader: runtimeHeader || undefined,
      });
      setIdentityProviderTestResult(result);
      if (result.status === 'success') {
        toast.success(`Connectivity OK (${result.latencyMs} ms).`);
      } else if (result.status === 'warning') {
        toast.warning(`Connectivity warning (${result.httpStatus || 'no status'}).`);
      } else {
        toast.error(result.error || 'Connectivity check failed.');
      }
      await Promise.all([
        refreshProvisioningEvents(selectedOrganizationId, {
          provider: provisioningProviderFilter,
          status: provisioningStatusFilter,
          q: provisioningSearch,
        }),
        refreshActivity(selectedOrganizationId),
      ]);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'identity_provider_test'))) {
        toast.error(getApiErrorMessage(error, 'Unable to run provider connectivity test.'));
      }
    } finally {
      setIsIdentityProviderTesting(false);
    }
  };

  const handleAddPolicyEngineRule = () => {
    const name = policyRuleDraft.name.trim();
    const conditionValue = policyRuleDraft.conditionValue.trim();
    if (!name) {
      toast.error('Rule name is required.');
      return;
    }
    if (!conditionValue) {
      toast.error('Condition value is required.');
      return;
    }
    if (policyRuleDraft.scopeType !== 'organization' && !policyRuleDraft.scopeId.trim()) {
      toast.error('Scope id is required for selected scope type.');
      return;
    }
    const nowIso = new Date().toISOString();
    const nextRule: OrganizationPolicyEngineRule = {
      id: secureRandomId('rule'),
      name,
      description: policyRuleDraft.description.trim(),
      enabled: policyRuleDraft.enabled,
      priority: Math.max(1, Math.min(1000, Number.parseInt(String(policyRuleDraft.priority || 100), 10) || 100)),
      scope: {
        scopeType: policyRuleDraft.scopeType,
        scopeId: policyRuleDraft.scopeType === 'organization' ? '' : policyRuleDraft.scopeId.trim(),
      },
      conditions: [{
        field: policyRuleDraft.conditionField,
        operator: policyRuleDraft.conditionOperator,
        value: conditionValue,
      }],
      actions: [{
        type: policyRuleDraft.actionType,
        value: policyRuleDraft.actionValue.trim(),
      }],
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setPolicyEngineRules((prev) => [...prev, nextRule].sort((a, b) => a.priority - b.priority));
    setPolicyRuleDraft({ ...EMPTY_POLICY_ENGINE_RULE_DRAFT });
  };

  const handleTogglePolicyEngineRule = (ruleId: string, enabled: boolean) => {
    setPolicyEngineRules((prev) => prev.map((rule) => (
      rule.id === ruleId
        ? { ...rule, enabled, updatedAt: new Date().toISOString() }
        : rule
    )));
  };

  const handleDeletePolicyEngineRule = (ruleId: string) => {
    setPolicyEngineRules((prev) => prev.filter((rule) => rule.id !== ruleId));
  };

  const handleSavePolicyEngineRules = async () => {
    if (!selectedOrganizationId) return toast.error('Select organization first.');
    try {
      setIsPolicyEngineSaving(true);
      const snapshot = await updateOrganizationPolicyEngineRules(selectedOrganizationId, policyEngineRules);
      setPolicyEngineRules(snapshot.rules);
      setLastPolicyEngineUpdatedAt(snapshot.updatedAt || new Date().toISOString());
      toast.success('Policy engine rules saved.');
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      if (!(await maybeHandleStepUpError(error, 'save_policies'))) {
        toast.error(getApiErrorMessage(error, 'Unable to save policy engine rules.'));
      }
    } finally {
      setIsPolicyEngineSaving(false);
    }
  };

  const handleAddIdentityDomain = () => {
    const normalized = identityDomainDraft.trim().toLowerCase();
    if (!normalized) return;
    if (!normalized.includes('.')) {
      toast.error('Enter a valid domain.');
      return;
    }
    if (identitySettings.verifiedDomains.includes(normalized)) {
      toast.error('Domain already added.');
      return;
    }
    setIdentitySettings((prev) => ({
      ...prev,
      verifiedDomains: [...prev.verifiedDomains, normalized],
    }));
    setIdentityDomainDraft('');
  };

  const handleRemoveIdentityDomain = (domain: string) => {
    setIdentitySettings((prev) => ({
      ...prev,
      verifiedDomains: prev.verifiedDomains.filter((entry) => entry !== domain),
    }));
  };

  const handleAddBreakGlassAccount = () => {
    const normalized = identityBreakGlassDraft.trim().toLowerCase();
    if (!normalized) return;
    if (!normalized.includes('@')) {
      toast.error('Enter a valid account email.');
      return;
    }
    if (identitySettings.breakGlassAccounts.includes(normalized)) {
      toast.error('Break-glass account already added.');
      return;
    }
    setIdentitySettings((prev) => ({
      ...prev,
      breakGlassAccounts: [...prev.breakGlassAccounts, normalized],
    }));
    setIdentityBreakGlassDraft('');
  };

  const handleRemoveBreakGlassAccount = (email: string) => {
    setIdentitySettings((prev) => ({
      ...prev,
      breakGlassAccounts: prev.breakGlassAccounts.filter((entry) => entry !== email),
    }));
  };

  const saveIdentitySettings = async (nextSettings: OrganizationIdentitySettings, successMessage: string) => {
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    try {
      setIsIdentitySaving(true);
      const snapshot = await updateOrganizationIdentitySettings(selectedOrganizationId, nextSettings);
      setIdentitySettings(snapshot.settings);
      setLastIdentityUpdatedAt(snapshot.updatedAt || new Date().toISOString());
      toast.success(successMessage);
      await Promise.all([
        refreshProvisioningEvents(selectedOrganizationId, {
          provider: provisioningProviderFilter,
          status: provisioningStatusFilter,
          q: provisioningSearch,
        }),
        refreshActivity(selectedOrganizationId),
      ]);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save identity settings.'));
    } finally {
      setIsIdentitySaving(false);
    }
  };

  const handleSaveIdentitySettings = async () => {
    await saveIdentitySettings(identitySettings, 'Identity settings saved.');
  };

  const handleScimSyncNow = async () => {
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    if (!identitySettings.scimEnabled) {
      toast.error('Enable SCIM in identity settings first.');
      return;
    }
    const runtimeHeader = scimSyncRuntimeAuthHeader.trim();
    try {
      setIsIdentitySaving(true);
      const result = await triggerOrganizationScimSyncNow(selectedOrganizationId, {
        connector: {
          endpoint: identitySettings.scimBaseUrl.trim() || undefined,
          providerPreset: identitySettings.scimProviderPreset,
          attributeMapping: identitySettings.scimAttributeMapping,
          authType: runtimeHeader ? 'authorization_header' : 'none',
          authorizationHeader: runtimeHeader || undefined,
          timeoutMs: 7000,
          pageSize: 100,
          maxPages: 10,
        },
      });
      setIdentitySettings(result.settings);
      setLastScimSyncResult(result.sync);
      setLastIdentityUpdatedAt(result.settings.scimLastSyncAt || new Date().toISOString());
      if (result.sync.status === 'failed') {
        toast.error(result.sync.error?.message || 'SCIM discovery failed.');
      } else if (result.sync.status === 'warning') {
        toast.warning('SCIM discovery completed with warnings.');
      } else {
        toast.success(`SCIM discovery found ${result.sync.discoveredMembers ?? 0} users and ${result.sync.discoveredGroups ?? 0} groups.`);
      }
      await Promise.all([
        refreshProvisioningEvents(selectedOrganizationId, {
          provider: provisioningProviderFilter,
          status: provisioningStatusFilter,
          q: provisioningSearch,
        }),
        refreshActivity(selectedOrganizationId),
      ]);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to run SCIM sync now.'));
    } finally {
      setIsIdentitySaving(false);
    }
  };

  const handleToggleIntegrationProvider = (providerKey: OrganizationIntegrationProviderKey, enabled: boolean) => {
    setIntegrationSettings((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [providerKey]: {
          ...prev.providers[providerKey],
          enabled,
          status: enabled
            ? (prev.providers[providerKey]?.status === 'not_connected' ? 'degraded' : prev.providers[providerKey]?.status || 'degraded')
            : 'not_connected',
        },
      },
    }));
  };

  const handleIntegrationEndpointChange = (providerKey: OrganizationIntegrationProviderKey, endpoint: string) => {
    setIntegrationSettings((prev) => ({
      ...prev,
      providers: {
        ...prev.providers,
        [providerKey]: {
          ...prev.providers[providerKey],
          endpoint,
        },
      },
    }));
  };

  const handleIntegrationSigningPolicyChange = (
    providerKey: OrganizationIntegrationProviderKey,
    field: 'signingMode' | 'signingAutoRotateEnabled' | 'signingRotateEveryDays',
    value: OrganizationIntegrationSigningMode | boolean | number,
  ) => {
    setIntegrationSettings((prev) => {
      const current = prev.providers[providerKey] || buildDefaultIntegrationProviderForKey(providerKey);
      let nextProvider: OrganizationIntegrationProviderState = { ...current };
      if (field === 'signingMode') {
        const mode = String(value || '').trim().toLowerCase();
        nextProvider = {
          ...nextProvider,
          signingMode: mode === 'hmac_sha256' ? 'hmac_sha256' : 'none',
          signingAutoRotateEnabled: mode === 'hmac_sha256' ? nextProvider.signingAutoRotateEnabled : false,
        };
      } else if (field === 'signingAutoRotateEnabled') {
        nextProvider = {
          ...nextProvider,
          signingAutoRotateEnabled: Boolean(value),
        };
      } else {
        const parsed = Number(value);
        const safeValue = Number.isFinite(parsed) ? parsed : 90;
        nextProvider = {
          ...nextProvider,
          signingRotateEveryDays: Math.max(1, Math.min(3650, Math.round(safeValue || 90))),
        };
      }
      return {
        ...prev,
        providers: {
          ...prev.providers,
          [providerKey]: nextProvider,
        },
      };
    });
  };

  const handleApplyIntegrationProviderPreset = (providerKey: OrganizationIntegrationProviderKey, presetId: string) => {
    const preset = resolveIntegrationPreset(providerKey, presetId);
    if (!preset) return;
    setIntegrationSettings((prev) => {
      const current = prev.providers[providerKey] || buildDefaultIntegrationProviderForKey(providerKey);
      return {
        ...prev,
        providers: {
          ...prev.providers,
          [providerKey]: {
            ...current,
            presetId: preset.id,
            transport: preset.transport,
            authType: preset.authType,
            timeoutMs: preset.timeoutMs,
            batchSize: preset.batchSize,
            payloadLimitKb: preset.payloadLimitKb,
            signingMode: preset.signingMode || current.signingMode || 'none',
            signatureVersion: preset.signatureVersion || current.signatureVersion || 1,
            endpoint: current.endpoint.trim() ? current.endpoint : preset.endpointTemplate,
          },
        },
      };
    });
  };

  const handleIntegrationRetryPolicyChange = (
    field: 'retryEnabled' | 'retryBaseDelaySeconds' | 'retryMaxDelaySeconds' | 'retryMaxAttempts',
    value: boolean | number,
  ) => {
    setIntegrationSettings((prev) => {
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
  };

  const handleIntegrationCorrelationFieldsChange = (fields: string[]) => {
    const normalized = Array.from(new Set(
      (Array.isArray(fields) ? fields : [])
        .map((entry) => String(entry || '').trim().slice(0, 64))
        .filter((entry) => INTEGRATION_CORRELATION_ALLOWED_FIELDS.has(entry)),
    )).slice(0, 12);
    setIntegrationSettings((prev) => ({
      ...prev,
      correlationFields: normalized.length > 0 ? normalized : DEFAULT_INTEGRATION_CORRELATION_FIELDS,
    }));
  };

  const refreshIntegrationOnboardingContract = useCallback(async (
    organizationId: string,
    providerKey: OrganizationIntegrationProviderKey,
    options?: { silent?: boolean },
  ) => {
    const safeOrgId = String(organizationId || '').trim();
    if (!safeOrgId) return;
    setIntegrationOnboardingLoadingKey(providerKey);
    try {
      const contract = await fetchOrganizationIntegrationOnboardingContract(safeOrgId, providerKey);
      setIntegrationOnboardingContracts((prev) => ({
        ...prev,
        [providerKey]: contract,
      }));
    } catch (error: unknown) {
      if (!options?.silent) {
        toast.error(getApiErrorMessage(error, 'Unable to load onboarding contract.'));
      }
    } finally {
      setIntegrationOnboardingLoadingKey('');
    }
  }, []);

  const handleOpenIntegrationOnboardingContract = useCallback(async (providerKey: OrganizationIntegrationProviderKey) => {
    setIntegrationOnboardingFocusProvider(providerKey);
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    if (integrationOnboardingContracts[providerKey]) {
      return;
    }
    await refreshIntegrationOnboardingContract(selectedOrganizationId, providerKey, { silent: false });
  }, [integrationOnboardingContracts, refreshIntegrationOnboardingContract, selectedOrganizationId]);

  const handleRefreshIntegrationOnboardingContract = useCallback(async (providerKey: OrganizationIntegrationProviderKey) => {
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    await refreshIntegrationOnboardingContract(selectedOrganizationId, providerKey, { silent: false });
  }, [refreshIntegrationOnboardingContract, selectedOrganizationId]);

  const handleCloseIntegrationOnboardingContract = useCallback(() => {
    setIntegrationOnboardingFocusProvider('');
  }, []);

  const handleConfigureIntegration = async (providerKey: OrganizationIntegrationProviderKey) => {
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    const providerState = integrationSettings.providers[providerKey] || buildDefaultIntegrationProviderForKey(providerKey);
    const selectedPreset = resolveIntegrationPreset(providerKey, providerState.presetId);
    const endpoint = providerState.endpoint.trim() || integrationWebhookDraft.trim() || selectedPreset?.endpointTemplate.trim() || '';
    if (!endpoint) {
      toast.error('Set provider endpoint or global webhook URL first.');
      return;
    }
    try {
      setIntegrationTestProviderKey(providerKey);
      const result = await runOrganizationIntegrationDeliveryTest(selectedOrganizationId, {
        provider: providerKey,
        endpoint,
        status: 'delivered',
      });
      setIntegrationSettings(result.settings);
      setIntegrationProviderCatalog(result.providerCatalog);
      setIntegrationProviderObservability(result.providerObservability);
      setIntegrationWebhookDraft(result.settings.webhookUrl || '');
      setIntegrationSecretHintDraft(result.settings.webhookSecretHint || '');
      setLastIntegrationUpdatedAt(result.updatedAt || new Date().toISOString());
      if (result.delivery?.status === 'failed') {
        toast.error(`${INTEGRATION_PROVIDER_LABELS[providerKey]} test delivery failed.`);
      } else {
        toast.success(`${INTEGRATION_PROVIDER_LABELS[providerKey]} delivery test passed.`);
      }
      await refreshIntegrationOnboardingContract(selectedOrganizationId, providerKey, { silent: true });
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to run integration delivery test.'));
    } finally {
      setIntegrationTestProviderKey('');
    }
  };

  const handleReplayIntegrationDelivery = async (deliveryId: string) => {
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    const safeDeliveryId = String(deliveryId || '').trim();
    if (!safeDeliveryId) {
      toast.error('Invalid delivery entry.');
      return;
    }
    try {
      setIntegrationReplayDeliveryId(safeDeliveryId);
      const result = await replayOrganizationIntegrationDelivery(selectedOrganizationId, safeDeliveryId, {
        status: 'replayed',
      });
      setIntegrationSettings(result.settings);
      setIntegrationProviderCatalog(result.providerCatalog);
      setIntegrationProviderObservability(result.providerObservability);
      setIntegrationWebhookDraft(result.settings.webhookUrl || '');
      setIntegrationSecretHintDraft(result.settings.webhookSecretHint || '');
      setLastIntegrationUpdatedAt(result.updatedAt || new Date().toISOString());
      if (result.delivery?.status === 'failed') {
        toast.error('Delivery replay failed.');
      } else {
        toast.success('Delivery replay completed.');
      }
      const replayProviderKey = result.delivery?.provider || integrationOnboardingFocusProvider;
      if (replayProviderKey) {
        await refreshIntegrationOnboardingContract(selectedOrganizationId, replayProviderKey, { silent: true });
      }
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to replay integration delivery.'));
    } finally {
      setIntegrationReplayDeliveryId('');
    }
  };

  const handleSaveIntegrationSettings = async () => {
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    try {
      setIsIntegrationSaving(true);
      const normalizedProviders = INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
        const current = integrationSettings.providers[key] || buildDefaultIntegrationProviderForKey(key);
        const preset = resolveIntegrationPreset(key, current.presetId);
        acc[key] = {
          ...current,
          presetId: preset?.id || current.presetId || '',
          transport: current.transport || preset?.transport || 'custom',
          authType: current.authType || preset?.authType || 'none',
          timeoutMs: Math.max(1000, Math.min(15000, Number(current.timeoutMs) || preset?.timeoutMs || 5000)),
          batchSize: Math.max(1, Math.min(1000, Number(current.batchSize) || preset?.batchSize || 100)),
          payloadLimitKb: Math.max(64, Math.min(4096, Number(current.payloadLimitKb) || preset?.payloadLimitKb || 512)),
          signingMode: current.signingMode === 'hmac_sha256' ? 'hmac_sha256' : 'none',
          signatureVersion: Math.max(1, Math.min(10, Number(current.signatureVersion) || 1)),
          signingRotateEveryDays: Math.max(1, Math.min(3650, Number(current.signingRotateEveryDays) || 90)),
          signingAutoRotateEnabled: current.signingMode === 'hmac_sha256' ? Boolean(current.signingAutoRotateEnabled) : false,
        };
        return acc;
      }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderState>);
      const nextSettings: OrganizationIntegrationSettings = {
        ...integrationSettings,
        providers: normalizedProviders,
        webhookUrl: integrationWebhookDraft.trim(),
        webhookSecretHint: integrationSecretHintDraft.trim(),
        correlationFields: (() => {
          const fields = Array.isArray(integrationSettings.correlationFields)
            ? integrationSettings.correlationFields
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
      setIntegrationSettings(snapshot.settings);
      setIntegrationProviderCatalog(snapshot.providerCatalog);
      setIntegrationProviderObservability(snapshot.providerObservability);
      setIntegrationWebhookDraft(snapshot.settings.webhookUrl || '');
      setIntegrationSecretHintDraft(snapshot.settings.webhookSecretHint || '');
      setLastIntegrationUpdatedAt(snapshot.updatedAt || new Date().toISOString());
      setIntegrationOnboardingContracts(buildDefaultIntegrationOnboardingContractMap());
      toast.success('Integration settings saved.');
      if (integrationOnboardingFocusProvider) {
        await refreshIntegrationOnboardingContract(selectedOrganizationId, integrationOnboardingFocusProvider, { silent: true });
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to save integration settings.'));
    } finally {
      setIsIntegrationSaving(false);
    }
  };

  const handleExportReportCsv = () => {
    if (reportRows.length === 0) {
      toast.error('No report rows to export.');
      return;
    }
    const csv = toCsv(reportRows);
    if (!csv) {
      toast.error('Unable to generate CSV export.');
      return;
    }
    const orgSlug = selectedOrganization?.slug || selectedOrganizationId || 'organization';
    const filename = `zerokey_${orgSlug}_${reportType}_${new Date().toISOString().slice(0, 10)}.csv`;
    triggerCsvDownload(filename, csv);
    toast.success('Report CSV exported.');
  };

  const verifyStepUpCode = async (credentials?: import('@/lib/stepUpApi').StepUpPasswordCredentials) => {
    if (!stepUpChallenge) return;
    if (!credentials && !stepUpCode.trim() && !stepUpRecoveryCode.trim()) {
      toast.error('Enter TOTP or recovery code.');
      return;
    }
    try {
      setStepUpBusy(true);
      await verifyStepUpChallenge({
        challengeId: stepUpChallenge.challengeId,
        password: credentials ? { challenge: stepUpChallenge, credentials } : undefined,
        code: stepUpCode.trim() || undefined,
        recoveryCode: stepUpRecoveryCode.trim().toUpperCase() || undefined,
      });
      const pendingContinuityUpdate = pendingContinuityStatusUpdate;
      const pendingSessionRevokeId = pendingDeviceSessionRevokeId;
      const pendingMemberStatus = pendingMemberStatusUpdate;
      const pending = pendingStepUpAction;
      resetStepUpState();
      await runPendingStepUpAction(pending, pendingContinuityUpdate, pendingSessionRevokeId, pendingMemberStatus);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Step-up verification failed.'));
      setStepUpBusy(false);
    }
  };

  const verifyStepUpPasskey = async () => {
    if (!stepUpChallenge) return;
    try {
      setStepUpBusy(true);
      const options = await requestPasskeyAssertionOptions();
      const assertion = await navigator.credentials.get({ publicKey: toNavigatorAssertionOptions(options.publicKey) });
      if (!assertion) throw new Error('Passkey assertion cancelled.');
      const payload = credentialToAssertionPayload(assertion as PublicKeyCredential, options.challengeId);
      await verifyPasskeyAssertion(payload);
      const pendingContinuityUpdate = pendingContinuityStatusUpdate;
      const pendingSessionRevokeId = pendingDeviceSessionRevokeId;
      const pendingMemberStatus = pendingMemberStatusUpdate;
      const pending = pendingStepUpAction;
      resetStepUpState();
      await runPendingStepUpAction(pending, pendingContinuityUpdate, pendingSessionRevokeId, pendingMemberStatus);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Passkey step-up failed.'));
      setStepUpBusy(false);
    }
  };

  const handleProcessIntegrationDeliveryQueue = async () => {
    if (!selectedOrganizationId) {
      toast.error('Select organization first.');
      return;
    }
    try {
      setIsIntegrationQueueProcessing(true);
      const result = await processOrganizationIntegrationDeliveryQueue(selectedOrganizationId, {
        limit: 10,
        mode: 'live',
      });
      setIntegrationSettings(result.settings);
      setIntegrationProviderCatalog(result.providerCatalog);
      setIntegrationProviderObservability(result.providerObservability);
      setIntegrationWebhookDraft(result.settings.webhookUrl || '');
      setIntegrationSecretHintDraft(result.settings.webhookSecretHint || '');
      setLastIntegrationUpdatedAt(result.updatedAt || new Date().toISOString());
      if (result.processedCount === 0) {
        toast.info('No due queue entries to process.');
      } else if (result.failedCount > 0 && result.deliveredCount === 0) {
        toast.warning(`Queue processed: ${result.processedCount}, failed: ${result.failedCount}, requeued: ${result.requeuedCount}.`);
      } else {
        toast.success(`Queue processed: ${result.processedCount}, delivered: ${result.deliveredCount}, remaining queue: ${result.queueDepth}.`);
      }
      if (integrationOnboardingFocusProvider) {
        await refreshIntegrationOnboardingContract(selectedOrganizationId, integrationOnboardingFocusProvider, { silent: true });
      }
      await refreshActivity(selectedOrganizationId);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to process integration delivery queue.'));
    } finally {
      setIsIntegrationQueueProcessing(false);
    }
  };

  const refreshDashboardData = () => {
    void Promise.allSettled([
      refreshVaults(selectedOrganizationId), refreshMembers(selectedOrganizationId), refreshPolicies(selectedOrganizationId),
      refreshPendingGrantQueue(selectedOrganizationId), refreshActivity(selectedOrganizationId),
    ]);
  };
  const dashboardRefreshing = Object.values(dashboardDataStates).some(state => state === 'loading');
  const panelLoadingFallback = <LoadingState workspace title="Opening Organization" description="Loading the details for this workspace." />;

  if (organizations.length === 0) {
    if (organizationListFailed) {
      return <WorkspaceLoadError title="Couldn’t load organizations" error={organizationListFailure} retrying={isOrganizationsLoading} onRetry={() => refreshOrganizations()} />;
    }
    if (isOrganizationsLoading) return panelLoadingFallback;

    return (
      <div className="zk-org-workspace">
        <section className="zk-org-setup" aria-labelledby="organization-setup-heading">
          <div className="zk-org-setup-intro">
            <div className="zk-org-setup-art"><WorkspaceIllustration kind="sharing" /></div>
            <h1 id="organization-setup-heading">Set up your organization</h1>
            <p>Give your team a place to share credentials, manage access, and review activity.</p>
            <ul className="zk-org-setup-features">
              <li><KeyRound size={17} aria-hidden="true" /> Shared vaults</li>
              <li><Users size={17} aria-hidden="true" /> Member roles and groups</li>
              <li><Activity size={17} aria-hidden="true" /> Audit history</li>
            </ul>
          </div>
          <div className="zk-org-setup-form-area">
            <header>
              <span className="zk-org-setup-form-icon"><Building2 size={21} aria-hidden="true" /></span>
              <h2>Create a workspace</h2>
              <p>Start with the name your team will recognize.</p>
            </header>
            <form
              className="zk-org-setup-form"
              aria-busy={isCreatingOrg}
              onSubmit={(event) => {
                event.preventDefault();
                void handleCreateOrganization();
              }}
            >
              <div>
                <label htmlFor="empty-organization-name">Organization name</label>
                <Input
                  id="empty-organization-name"
                  value={newOrgName}
                  onChange={(event) => setNewOrgName(event.target.value)}
                  placeholder="Example: ZeroKey Team"
                  autoComplete="organization"
                  required
                />
              </div>
              <div>
                <label htmlFor="empty-organization-slug">URL slug <span>(optional)</span></label>
                <Input
                  id="empty-organization-slug"
                  value={newOrgSlug}
                  onChange={(event) => setNewOrgSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  aria-describedby="organization-slug-help"
                  placeholder="zerokey-team"
                  autoComplete="off"
                />
                <p id="organization-slug-help">Leave blank to use a slug based on the organization name.</p>
              </div>
              <Button type="submit" className="zk-org-create-button" disabled={isCreatingOrg}>
                {isCreatingOrg ? <ZeroKeyMark size={17} /> : <Plus size={18} aria-hidden="true" />}
                {isCreatingOrg ? 'Creating…' : 'Create organization'}
              </Button>
            </form>
          </div>
        </section>
      </div>
    );
  }

  if (selectedOrganization && !canOpenOrganizationSection(activeTabGroup, selectedOrganization.role)) {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'overview');
    next.delete('focus');
    next.delete('view');
    return <Navigate to={`?${next.toString()}`} replace />;
  }

  return (
    <div className="zk-org-workspace">
      {activeTab === 'overview' ? (
        <Suspense fallback={panelLoadingFallback}>
          <OrganizationsOverviewPanel
            isOrganizationsLoading={isOrganizationsLoading}
            organizations={organizations}
            selectedOrganizationId={selectedOrganizationId}
            onSelectOrganization={selectOrganization}
            selectorRef={selectorRef}
            onRefreshOrganizations={() => void refreshOrganizations()}
            memberStats={{
              total: memberStats.total,
              active: memberStats.active,
            }}
            vaultStats={{
              total: vaults.length,
              active: Math.max(vaults.length - archivedVaultCount, 0),
            }}
            groups={groups}
            resourceStates={{ members: dashboardDataStates.members, vaults: dashboardDataStates.vaults, policies: dashboardDataStates.policies, groups: overviewGroupsState }}
            onRefreshData={() => { void Promise.allSettled([refreshMembers(selectedOrganizationId), refreshVaults(selectedOrganizationId), refreshGroups(selectedOrganizationId), refreshPolicies(selectedOrganizationId)]); }}
            onOpenGroup={(id) => { setSelectedGroupId(id); navigateToTab('groups'); }}
            organizationNeedsBootstrap={organizationNeedsBootstrap}
            isBootstrappingWorkspace={isBootstrappingWorkspace}
            onBootstrapWorkspace={() => void handleBootstrapWorkspace()}
            onQuickInvite={selectedOrganizationId && canOpenOrganizationSection('access', currentOrganizationRole) ? () => navigateToTab('invite-revoke') : undefined}
            initialLoading={!initialWorkspaceReady}
            readinessChecks={organizationReadinessChecks}
            onNavigateToTab={(tab) => navigateToTab(tab)}
          />
        </Suspense>
      ) : null}

      {activeTab !== 'overview' ? (
        <section className="zk-org-module" aria-label={activeTabGroupMeta.label}>
          <div className="zk-org-module-stack">
            <Suspense fallback={null}>
              {activeTab === 'dashboard' || activeTab === 'org-creation' ? <OrganizationHomeHeader
                page="dashboard"
                organizations={organizations}
                selectedId={selectedOrganizationId}
                loading={isOrganizationsLoading}
                onSelect={selectOrganization}
                selectorRef={selectorRef}
                actions={<div className="zk-od-commandbar" role="group" aria-label="Quick organization actions">
                  <Button type="button" variant="outline" aria-label="Refresh dashboard data" disabled={dashboardRefreshing || isOrganizationsLoading} onClick={() => {
                    void refreshOrganizations();
                    refreshDashboardData();
                  }}><SyncIndicator busy={dashboardRefreshing || isOrganizationsLoading} />Refresh</Button>
                  {canOpenOrganizationSection('vaults', currentOrganizationRole) && <Button type="button" variant="outline" onClick={() => navigateToTab('shared-vaults')}><FolderPlus size={16} />Shared vaults</Button>}
                  {canOpenOrganizationSection('access', currentOrganizationRole) && <Button type="button" data-primary onClick={() => navigateToTab('invite-revoke')}><UserPlus size={16} />Invite member</Button>}
                </div>}
              /> : <OrganizationsSectionHeaderPanel
                sectionLabel={activeTabGroupMeta.label}
                pageLabel={TAB_GUIDANCE[activeTab].label}
                sectionTitle={TAB_GUIDANCE[activeTab].title}
                sectionAccent={TAB_GUIDANCE[activeTab].accent}
                sectionSummary={TAB_GUIDANCE[activeTab].summary}
                isOrganizationsLoading={isOrganizationsLoading}
                organizationCount={organizations.length}
                incomingInvitesCount={incomingInvitesCount}
                onOpenInviteRevoke={() => navigateToTab('invite-revoke')}
                canOpenAdminConsole={canOpenAdminConsole}
                onOpenAdminConsole={() => openAdminConsole(adminConsoleTargetTab)}
                adminConsoleLinkLabel={adminConsoleLinkLabel}
                selectedOrganizationId={selectedOrganizationId}
                organizations={organizations}
                onSelectOrganizationId={selectOrganization}
                selectorRef={selectorRef}
                onRefreshOrganizations={() => void refreshOrganizations()}
              />}
            </Suspense>
            {activeTabGroup === 'access' ? (
              <OrganizationsAccessTab
                activeTab={activeAccessPanelTab}
                tabs={visibleAccessPanelTabs}
                incomingInvitesCount={incomingInvitesCount}
                onSelectTab={(tab) => navigateToTab(tab)}
                onPrefetchTab={(tab) => prefetchOrganizationTabData(tab)}
              />
            ) : null}
            {activeTabGroup === 'vaults' ? (
              <Suspense fallback={null}>
                <OrganizationsVaultSectionStripPanel
                  activeTab={activeTab}
                  tabs={VAULT_SECTION_TABS}
                  onNavigateToTab={(tab) => navigateToTab(tab as TabId)}
                  onPrefetchTab={(tab) => prefetchOrganizationTabData(tab as TabId)}
                />
              </Suspense>
            ) : null}
            {activeTabGroup === 'security' ? (
              <Suspense fallback={null}>
                <OrganizationsSecuritySectionStripPanel
                  activeTab={activeTab}
                  tabs={SECURITY_SECTION_TABS}
                  onNavigateToTab={(tab, focus) => navigateToTab(tab as TabId, focus)}
                  organizationSecurityScore={organizationSecurityScore}
                  membersAtRiskCount={staleMembers.length + inactiveMembers.length}
                  rotationNeededCount={lastOffboardVaultIds.length}
                  securityAlertsLast7Days={securityAlertsLast7Days}
                />
              </Suspense>
            ) : null}
            {activeTabGroup === 'identityLifecycle' ? (
              <Suspense fallback={null}>
                <OrganizationsIdentityLifecycleStripPanel
                  activeTab={activeTab}
                  tabs={IDENTITY_LIFECYCLE_SECTION_TABS}
                  onNavigateToTab={(tab, focus) => navigateToTab(tab as TabId, focus)}
                  onCopyCurrentViewLink={() => {
                    void handleCopyCurrentViewLink();
                  }}
                  ssoEnabled={identitySettings.ssoEnabled}
                  scimEnabled={identitySettings.scimEnabled}
                  activeSessionsCount={deviceSessionStats.active}
                  activeContinuityCount={activeContinuityPackages.length}
                />
              </Suspense>
            ) : null}
            {activeTabGroup === 'settings' ? (
              <Suspense fallback={null}>
                <OrganizationsSettingsSectionStripPanel />
              </Suspense>
            ) : null}
            {activeTab === 'dashboard' || activeTab === 'org-creation' ? (
              <Suspense fallback={panelLoadingFallback}>
                {!initialWorkspaceReady ? panelLoadingFallback : <OrganizationsDashboardPanel
                  key={selectedOrganizationId}
                  organizationId={selectedOrganizationId}
                  memberStats={memberStats}
                  vaults={vaults}
                  pendingGrantsCount={pendingGrantQueue.length}
                  policies={dashboardPolicies}
                  activeOwnersCount={activeOwnersCount}
                  dataStates={dashboardDataStates}
                  onRefreshData={refreshDashboardData}
                  onOpenVault={(id) => { setSelectedVaultId(id); navigateToTab('shared-vaults'); }}
                  privilegedMembersCount={privilegedMembersCount}
                  staleMembersCount={staleMembers.length}
                  onRefreshActivity={() => void refreshActivity(selectedOrganizationId)}
                  activityEvents={activityEvents}
                  activityHasMore={activityHasMore}
                  formatDateTime={formatDateTime}
                  onNavigateToTab={(tab) => navigateToTab(tab)}
                  newOrgName={newOrgName}
                  onNewOrgNameChange={setNewOrgName}
                  newOrgSlug={newOrgSlug}
                  onNewOrgSlugChange={setNewOrgSlug}
                  onCreateOrganization={() => void handleCreateOrganization()}
                  isCreatingOrg={isCreatingOrg}
                  role={currentOrganizationRole}
                />}
              </Suspense>
            ) : null}

            {activeTab === 'members' ? (
              <div className="zk-org-module-stack">
                <Suspense fallback={panelLoadingFallback}>
                  <OrganizationsMembersPanel
                    resourceState={dashboardDataStates.members}
                    activeFocus={activeFocus}
                    onSelectFocus={(focus) => {
                      if (focus === 'all') {
                        navigateToTab('members');
                        return;
                      }
                      navigateToTab('members', focus);
                    }}
                    membersAccessBlocked={membersAccessBlocked}
                    memberStats={memberStats}
                    privilegedMembersCount={privilegedMembersCount}
                    staleMembersCount={staleMembers.length}
                    inactiveMembersCount={inactiveMembers.length}
                    memberSearchQuery={memberSearchQuery}
                    onMemberSearchQueryChange={setMemberSearchQuery}
                    onRefreshMembers={() => void refreshMembers(selectedOrganizationId)}
                    isMembersLoading={isMembersLoading}
                    visibleMembers={visibleMembers}
                    onOpenInviteTab={() => navigateToTab('invite-revoke')}
                    onBootstrapWorkspace={() => void handleBootstrapWorkspace()}
                    isBootstrappingWorkspace={isBootstrappingWorkspace}
                    canBootstrapWorkspace={Boolean(selectedOrganizationId)}
                    canManageRoleAssignments={canManageRoleAssignments}
                    memberStatusTargetId={memberStatusTargetId}
                    onMemberStatusTargetChange={setMemberStatusTargetId}
                    members={members}
                    selectedOrganizationMemberId={selectedOrganization?.memberId || ''}
                    roleLabels={ROLE_LABELS}
                    onMemberStatusChange={(status) => void handleMemberStatusChange(status)}
                    isMemberStatusBusy={isMemberStatusBusy}
                    activeOwnersCount={activeOwnersCount}
                    pendingApprovalsCount={pendingApprovalsCount}
                    formatDateTime={formatDateTime}
                  />
                </Suspense>
              </div>
            ) : null}

            {activeTab === 'roles' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsRolesPanel
                  resourceState={accessStates.roles}
                  rolesAccessBlocked={rolesAccessBlocked}
                  currentOrganizationRole={currentOrganizationRole}
                  roleLabels={ROLE_LABELS}
                  roleVisualMeta={ROLE_VISUAL_META}
                  roleOptions={ROLE_OPTIONS}
                  roleIntentSummary={ROLE_INTENT_SUMMARY}
                  roleVisibleAccessLabels={roleVisibleAccessLabels}
                  roleAssignableCount={roleAssignableCount}
                  roleTotalCapabilities={roleTotalCapabilities}
                  roleMatrix={roleMatrix}
                  canManageRoleAssignments={canManageRoleAssignments}
                  onRefreshRoleMatrix={() => void refreshRoleMatrix(selectedOrganizationId)}
                  isRolesLoading={isRolesLoading}
                  onOpenMembers={() => navigateToTab('members')}
                  selectedOrganizationRole={selectedOrganization?.role || null}
                  roleUpdateMemberId={roleUpdateMemberId}
                  onRoleUpdateMemberIdChange={setRoleUpdateMemberId}
                  members={members}
                  roleUpdateTarget={roleUpdateTarget}
                  onRoleUpdateTargetChange={setRoleUpdateTarget}
                  actorAssignableRoles={actorAssignableRoles}
                  roleSelectedMember={roleSelectedMember}
                  roleAssignmentBlockedReason={roleAssignmentBlockedReason}
                  onUpdateMemberRole={() => void handleUpdateMemberRole()}
                  isRoleUpdateBusy={isRoleUpdateBusy}
                  roleActiveMembersCount={roleActiveMembers.length}
                  formatCapabilityLabel={formatCapabilityLabel}
                />
              </Suspense>
            ) : null}

            {activeTab === 'groups' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsGroupsPanel
                  resourceState={overviewGroupsState}
                  groupsAccessBlocked={groupsAccessBlocked}
                  groupStats={groupStats}
                  groups={groups}
                  selectedGroupId={selectedGroupId}
                  onSelectGroupId={setSelectedGroupId}
                  onRefreshGroups={() => void refreshGroups(selectedOrganizationId)}
                  isGroupsLoading={isGroupsLoading}
                  onOpenSharedVaults={() => navigateToTab('shared-vaults')}
                  newGroupName={newGroupName}
                  onNewGroupNameChange={setNewGroupName}
                  newGroupDescription={newGroupDescription}
                  onNewGroupDescriptionChange={setNewGroupDescription}
                  onCreateGroup={() => void handleCreateGroup()}
                  isGroupActionBusy={isGroupActionBusy}
                  canCreateGroup={Boolean(selectedOrganizationId)}
                  selectedGroup={selectedGroup}
                  groupEditName={groupEditName}
                  onGroupEditNameChange={setGroupEditName}
                  groupEditDescription={groupEditDescription}
                  onGroupEditDescriptionChange={setGroupEditDescription}
                  onUpdateGroup={() => void handleUpdateGroup()}
                  onDeleteGroup={() => void handleDeleteGroup()}
                  groupMemberToAssign={groupMemberToAssign}
                  onGroupMemberToAssignChange={setGroupMemberToAssign}
                  members={members}
                  onAssignGroupMember={() => void handleAssignGroupMember()}
                  onRemoveGroupMember={(memberId) => void handleRemoveGroupMember(memberId)}
                />
              </Suspense>
            ) : null}

            {activeTab === 'shared-vaults' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsSharedVaultsPanel
                  activeFocus={activeFocus}
                  vaultStats={vaultStats}
                  vaultPermissionsAccessBlocked={vaultPermissionsAccessBlocked}
                  vaultSystemPassCount={vaultSystemPassCount}
                  vaultSystemChecks={vaultSystemChecks}
                  vaultSystemPrimaryAction={vaultSystemPrimaryAction}
                  handleRefreshVaultControlPlane={() => void handleRefreshVaultControlPlane()}
                  isVaultControlPlaneRefreshing={isVaultControlPlaneRefreshing}
                  selectedOrganizationId={selectedOrganizationId}
                  refreshVaults={(organizationId) => void refreshVaults(organizationId)}
                  isVaultsLoading={isVaultsLoading}
                  refreshVaultPermissions={(organizationId, vaultId) => void refreshVaultPermissions(organizationId, vaultId)}
                  selectedVaultId={selectedVaultId}
                  isVaultPermissionsLoading={isVaultPermissionsLoading}
                  navigateToTab={(tab, focus) => navigateToTab(tab, focus)}
                  visibleVaultDirectoryRows={visibleVaultDirectoryRows}
                  vaultDirectorySearch={vaultDirectorySearch}
                  setVaultDirectorySearch={setVaultDirectorySearch}
                  setSelectedVaultId={setSelectedVaultId}
                  handleCreateVault={handleCreateVault}
                  vaultsState={dashboardDataStates.vaults}
                  isVaultActionBusy={isVaultActionBusy}
                  newVaultName={newVaultName}
                  selectedVault={selectedVault}
                  newVaultDescription={newVaultDescription}
                  newVaultDepartmentTag={newVaultDepartmentTag}
                  setNewVaultName={setNewVaultName}
                  setNewVaultDescription={setNewVaultDescription}
                  setNewVaultDepartmentTag={setNewVaultDepartmentTag}
                  vaultWorkspacePanel={vaultWorkspacePanel}
                  setVaultWorkspacePanel={setVaultWorkspacePanel}
                  vaultEditName={vaultEditName}
                  vaultEditDescription={vaultEditDescription}
                  vaultEditDepartmentTag={vaultEditDepartmentTag}
                  setVaultEditName={setVaultEditName}
                  setVaultEditDescription={setVaultEditDescription}
                  setVaultEditDepartmentTag={setVaultEditDepartmentTag}
                  handleUpdateVault={() => void handleUpdateVault()}
                  handleChangeVaultStatus={canManageSelectedVaultGovernance ? handleChangeVaultStatus : undefined}
                  keyHierarchyAccessBlocked={keyHierarchyAccessBlocked}
                  selectedVaultKeyState={selectedVaultKeyState}
                  refreshKeyHierarchy={(organizationId) => void refreshKeyHierarchy(organizationId)}
                  isKeyHierarchyLoading={isKeyHierarchyLoading}
                  formatDateTime={formatDateTime}
                  vaultKeyRotateReason={vaultKeyRotateReason}
                  setVaultKeyRotateReason={setVaultKeyRotateReason}
                  handleRotateVaultKeyState={() => void handleRotateVaultKeyState()}
                  vaultKeyRotationBusyId={vaultKeyRotationBusyId}
                  vaultGovernanceAccessBlocked={vaultGovernanceAccessBlocked}
                  refreshVaultGovernance={(organizationId, vaultId) => void refreshVaultGovernance(organizationId, vaultId)}
                  isVaultGovernanceLoading={isVaultGovernanceLoading}
                  vaultGovernanceSnapshot={vaultGovernanceSnapshot}
                  vaultGovernanceDraft={vaultGovernanceDraft}
                  vaultGovernanceDefaultsDraft={vaultGovernanceDefaultsDraft}
                  setVaultGovernanceDraft={setVaultGovernanceDraft}
                  setVaultGovernanceDefaultsDraft={setVaultGovernanceDefaultsDraft}
                  canManageSelectedVaultGovernance={canManageSelectedVaultGovernance}
                  canManagePolicies={canManagePolicies}
                  vaultGovernanceSensitivityOptions={VAULT_GOVERNANCE_SENSITIVITY_OPTIONS}
                  vaultAccessApprovalModeOptions={VAULT_ACCESS_APPROVAL_MODE_OPTIONS}
                  vaultGovernanceToggleOptions={VAULT_GOVERNANCE_TOGGLE_OPTIONS}
                  effectiveVaultAccessApprovalModeOptions={EFFECTIVE_VAULT_ACCESS_APPROVAL_MODE_OPTIONS}
                  handleSaveVaultGovernance={() => void handleSaveVaultGovernance()}
                  handleResetVaultGovernanceToInherit={() => void handleResetVaultGovernanceToInherit()}
                  handleSaveVaultGovernanceDefaults={() => void handleSaveVaultGovernanceDefaults()}
                  isVaultGovernanceSaving={isVaultGovernanceSaving}
                  isVaultGovernanceDefaultsSaving={isVaultGovernanceDefaultsSaving}
                  vaultPermissionSubjectType={vaultPermissionSubjectType}
                  setVaultPermissionSubjectType={setVaultPermissionSubjectType}
                  vaultPermissionSubjectId={vaultPermissionSubjectId}
                  setVaultPermissionSubjectId={setVaultPermissionSubjectId}
                  members={members}
                  groups={groups}
                  vaultPermissionDraft={vaultPermissionDraft}
                  setVaultPermissionDraft={setVaultPermissionDraft}
                  handleUpsertVaultPermission={() => void handleUpsertVaultPermission()}
                  vaultPermissions={vaultPermissions}
                  handleRemoveVaultPermission={(entry) => void handleRemoveVaultPermission(entry)}
                  activityAccessBlocked={activityAccessBlocked}
                  selectedVaultActivityEvents={selectedVaultActivityEvents}
                  refreshActivity={(organizationId) => void refreshActivity(organizationId)}
                  isActivityLoading={isActivityLoading}
                />
              </Suspense>
            ) : null}

            {activeTab === 'items' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsItemsPanel
                  itemStats={itemStats}
                  selectedVault={selectedVault}
                  navigateToTab={(tab, focus) => navigateToTab(tab, focus)}
                  refreshItems={(organizationId, vaultId, includeDeleted) => void refreshItems(organizationId, vaultId, includeDeleted)}
                  selectedOrganizationId={selectedOrganizationId}
                  selectedVaultId={selectedVaultId}
                  includeDeletedItems={includeDeletedItems}
                  isItemsLoading={isItemsLoading}
                  itemsLoadError={itemsLoadError}
                  activeFocus={activeFocus}
                  itemSearchQuery={itemSearchQuery}
                  setItemSearchQuery={setItemSearchQuery}
                  itemTypeFilter={itemTypeFilter}
                  setItemTypeFilter={setItemTypeFilter}
                  itemStatusFilter={itemStatusFilter}
                  setItemStatusFilter={setItemStatusFilter}
                  itemTypes={ORGANIZATION_ITEM_TYPES}
                  itemTypeLabels={ORGANIZATION_ITEM_TYPE_LABELS}
                  setIncludeDeletedItems={setIncludeDeletedItems}
                  itemsAccessBlocked={itemsAccessBlocked}
                  canEncryptSharedItems={canEncryptSharedItems}
                  selectedItem={selectedItem}
                  itemFormType={itemFormType}
                  setItemFormType={setItemFormType}
                  itemFormPayload={itemFormPayload}
                  setItemFormPayload={setItemFormPayload}
                  handleCreateItem={() => void handleCreateItem()}
                  isItemActionBusy={isItemActionBusy}
                  handleUpdateItem={() => void handleUpdateItem()}
                  handleResetItemForm={() => {
                    setSelectedItemId('');
                    setItemFormType('login');
                    setItemFormPayload(EMPTY_ORGANIZATION_ITEM_PAYLOAD);
                    setItemMoveTargetVaultId('');
                  }}
                  itemMoveTargetVaultId={itemMoveTargetVaultId}
                  setItemMoveTargetVaultId={setItemMoveTargetVaultId}
                  vaults={vaults}
                  handleMoveItem={() => void handleMoveItem()}
                  filteredOrganizationItems={filteredOrganizationItems}
                  organizationItems={organizationItems}
                  selectedItemId={selectedItemId}
                  setSelectedItemId={setSelectedItemId}
                  formatDateTime={formatDateTime}
                  handleDeleteItem={() => void handleDeleteItem()}
                  handleRestoreItem={() => void handleRestoreItem()}
                  itemVersions={itemVersions}
                  refreshItemVersions={(organizationId, itemId) => void refreshItemVersions(organizationId, itemId)}
                  isItemVersionsLoading={isItemVersionsLoading}
                />
              </Suspense>
            ) : null}

            {activeTab === 'invite-revoke' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsInviteRevokePanel
                  resourceStates={{ incoming: accessStates.incoming, sent: accessStates.sent, grants: dashboardDataStates.requests }}
                  inviteDraftStats={inviteDraftStats}
                  isPendingGrantQueueLoading={isPendingGrantQueueLoading}
                  selectedOrganizationId={selectedOrganizationId}
                  onRefreshPendingGrantQueue={() => void refreshPendingGrantQueue(selectedOrganizationId)}
                  onOpenApprovals={() => navigateToTab('approvals')}
                  incomingInvitesPollIntervalMs={INCOMING_INVITES_POLL_INTERVAL_MS}
                  onRefreshIncomingInvites={() => void refreshIncomingInvites()}
                  isIncomingInvitesLoading={isIncomingInvitesLoading}
                  isInviteLinkAccepting={isInviteLinkAccepting}
                  incomingInvites={incomingInvites}
                  incomingInviteActionBusyKey={incomingInviteActionBusyKey}
                  onAcceptIncomingInvite={(invite) => void handleAcceptIncomingInvite(invite)}
                  onRejectIncomingInvite={(invite) => void handleRejectIncomingInvite(invite)}
                  formatDateTime={formatDateTime}
                  pendingInvites={pendingInvites}
                  onRefreshPendingInvites={() => void refreshPendingInvites(selectedOrganizationId)}
                  isPendingInvitesLoading={isPendingInvitesLoading}
                  selectedOrganizationRole={selectedOrganization?.role || null}
                  selectedOrganizationMemberId={selectedOrganization?.memberId || null}
                  pendingInviteActionBusyId={pendingInviteActionBusyId}
                  onCancelPendingInvite={(invite) => void handleCancelPendingInvite(invite)}
                  showManualTokenFallback={showManualTokenFallback}
                  onToggleManualTokenFallback={() => setShowManualTokenFallback((current) => !current)}
                  inviteAcceptToken={inviteAcceptToken}
                  onInviteAcceptTokenChange={setInviteAcceptToken}
                  onAcceptInviteToken={() => void handleAcceptInviteToken()}
                  isAcceptingInvite={isAcceptingInvite}
                  inviteEmail={inviteEmail}
                  onInviteEmailChange={setInviteEmail}
                  inviteRole={inviteRole}
                  onInviteRoleChange={setInviteRole}
                  inviteAssignableRoles={inviteAssignableRoles}
                  roleLabels={ROLE_LABELS}
                  groups={groups}
                  inviteGroupIds={inviteGroupIds}
                  onToggleInviteGroupId={toggleInviteGroupId}
                  inviteVaultId={inviteVaultId}
                  onInviteVaultIdChange={setInviteVaultId}
                  vaults={vaults}
                  onAddInviteVaultAssignment={handleAddInviteVaultAssignment}
                  inviteVaultPermissionDraft={inviteVaultPermissionDraft}
                  onInviteVaultPermissionDraftChange={setInviteVaultPermissionDraft}
                  inviteVaultAssignments={inviteVaultAssignments}
                  onRemoveInviteVaultAssignment={handleRemoveInviteVaultAssignment}
                  onInviteMember={() => void handleInviteMember()}
                  isInviting={isInviting}
                  lastInviteExpiresAt={lastInviteExpiresAt}
                  lastInviteAcceptUrl={lastInviteAcceptUrl}
                  onCopyInviteAcceptUrl={() => void handleCopyInviteAcceptUrl()}
                  lastInviteToken={lastInviteToken}
                  onCopyInviteToken={() => void handleCopyInviteToken()}
                  onIssueAllPendingGrants={() => void handleIssueAllPendingGrants()}
                  isIssuingAllPendingGrants={isIssuingAllPendingGrants}
                  pendingGrantQueueAccessBlocked={pendingGrantQueueAccessBlocked}
                  pendingGrantQueue={pendingGrantQueue}
                  issuingGrantQueueKey={issuingGrantQueueKey}
                  onIssueGrantFromQueue={(entry) => void handleIssueGrantFromQueue(entry)}
                />
              </Suspense>
            ) : null}

            {activeTab === 'security-center' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsSecurityCenterPanel
                  activeFocus={activeFocus}
                  securityFocusLabel={securityFocusLabel}
                  staleMembersCount={staleMembers.length}
                  inactiveMembersCount={inactiveMembers.length}
                  lastOffboardVaultCount={lastOffboardVaultIds.length}
                  isPolicyMfaRequired={policyDraft.requireMfa}
                  privilegedMembersCount={privilegedMembersCount}
                  organizationSecurityScore={organizationSecurityScore}
                  archivedVaultCount={archivedVaultCount}
                  activeOwnersCount={activeOwnersCount}
                  securityAlertsLast7Days={securityAlertsLast7Days}
                  focusedSecurityRecommendations={focusedSecurityRecommendations}
                  onNavigateToTab={navigateToTab}
                  onCopyCurrentViewLink={() => {
                    void handleCopyCurrentViewLink();
                  }}
                />
              </Suspense>
            ) : null}

            {activeTab === 'reports' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsReportsPanel
                  activeFocus={activeFocus}
                  onNavigateToTab={navigateToTab}
                  onCopyCurrentViewLink={() => {
                    void handleCopyCurrentViewLink();
                  }}
                  reportType={reportType}
                  reportTypeOptions={REPORT_TYPE_OPTIONS}
                  onReportTypeChange={setReportType}
                  reportRangeDays={reportRangeDays}
                  onReportRangeDaysChange={setReportRangeDays}
                  reportRoleFilter={reportRoleFilter}
                  roleOptions={ROLE_OPTIONS}
                  roleLabels={ROLE_LABELS}
                  onReportRoleFilterChange={setReportRoleFilter}
                  reportActionFilter={reportActionFilter}
                  onReportActionFilterChange={setReportActionFilter}
                  reportTargetTypeFilter={reportTargetTypeFilter}
                  onReportTargetTypeFilterChange={setReportTargetTypeFilter}
                  selectedReportTemplateId={selectedReportTemplateId}
                  onSelectedReportTemplateIdChange={setSelectedReportTemplateId}
                  reportTemplates={reportTemplates}
                  reportSchedules={reportSchedules}
                  selectedReportTemplate={selectedReportTemplate}
                  runningReportScheduleId={runningReportScheduleId}
                  selectedOrganizationId={selectedOrganizationId}
                  isGeneratingServerReport={isGeneratingServerReport}
                  isReportTemplateBusy={isReportTemplateBusy}
                  isReportScheduleBusy={isReportScheduleBusy}
                  isReportTemplatesLoading={isReportTemplatesLoading}
                  isReportSchedulesLoading={isReportSchedulesLoading}
                  canManageReportTemplates={canManageReportTemplates}
                  canCreateReportSchedules={canCreateReportSchedules}
                  canRunReportSchedules={canRunReportSchedules}
                  reportRows={reportRows}
                  reportColumns={reportColumns}
                  reportRangeLimitDays={reportRangeLimitDays}
                  hasServerGeneratedReport={Boolean(serverGeneratedReport)}
                  formatDateTime={formatDateTime}
                  onRefreshData={() => {
                    void refreshMembers(selectedOrganizationId);
                    void refreshVaults(selectedOrganizationId);
                    void refreshActivity(selectedOrganizationId);
                    void refreshReportTemplates(selectedOrganizationId);
                    void refreshReportSchedules(selectedOrganizationId);
                  }}
                  onGenerateReport={() => void handleGenerateServerReport()}
                  onSaveTemplate={() => void handleSaveReportTemplate()}
                  onCreateWeeklySchedule={() => void handleCreateWeeklyReportSchedule()}
                  onExportCsv={handleExportReportCsv}
                  onApplySelectedTemplate={handleApplySelectedReportTemplate}
                  onRunScheduleNow={(scheduleId) => void handleRunReportScheduleNow(scheduleId)}
                />
              </Suspense>
            ) : null}

            {activeTab === 'approvals' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsApprovalsPanel
                  resourceState={accessStates.approvals}
                  configState={accessStates.approvalConfig}
                  activeFocus={activeFocus}
                  onClearFocus={() => navigateToTab('approvals')}
                  selectedOrganizationId={selectedOrganizationId}
                  onRefreshApprovalQueue={() => void refreshApprovalQueue(selectedOrganizationId)}
                  isApprovalQueueLoading={isApprovalQueueLoading}
                  onOpenOffboarding={() => navigateToTab('offboarding')}
                  approvalQueueStats={approvalQueueStats}
                  onRefreshApprovalConfig={() => void refreshApprovalConfig(selectedOrganizationId)}
                  onSaveApprovalConfig={() => void handleSaveApprovalConfig()}
                  isApprovalConfigSaving={isApprovalConfigSaving}
                  approvalMatrixDraft={approvalMatrixDraft}
                  onApprovalMatrixDraftChange={setApprovalMatrixDraft}
                  approvalConfig={approvalConfig}
                  onApprovalConfigChange={setApprovalConfig}
                  formatDateTime={formatDateTime}
                  approvalQueue={approvalQueue}
                  pendingGrantQueueByKey={pendingGrantQueueByKey}
                  issuingGrantQueueKey={issuingGrantQueueKey}
                  onApprovalDecision={(entry, decision) => void handleApprovalDecision(entry, decision)}
                  onIssueGrantFromQueue={(entry) => void handleIssueGrantFromQueue(entry)}
                  onOpenInviteFlow={() => navigateToTab('invite-revoke')}
                />
              </Suspense>
            ) : null}

            {activeTab === 'identity' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsIdentityPanel
                  isIdentityLoading={isIdentityLoading}
                  isIdentitySaving={isIdentitySaving}
                  selectedOrganizationId={selectedOrganizationId}
                  canManageIdentitySettings={canManageIdentitySettings}
                  identitySettings={identitySettings}
                  setIdentitySettings={setIdentitySettings}
                  onCopyCurrentViewLink={() => {
                    void handleCopyCurrentViewLink();
                  }}
                  onSaveIdentitySettings={() => void handleSaveIdentitySettings()}
                  onScimSyncNow={() => void handleScimSyncNow()}
                  lastIdentityUpdatedAt={lastIdentityUpdatedAt}
                  formatDateTime={formatDateTime}
                  scimSyncRuntimeAuthHeader={scimSyncRuntimeAuthHeader}
                  onScimSyncRuntimeAuthHeaderChange={setScimSyncRuntimeAuthHeader}
                  lastScimSyncResult={lastScimSyncResult}
                  identityProviderTestEndpoint={identityProviderTestEndpoint}
                  onIdentityProviderTestEndpointChange={setIdentityProviderTestEndpoint}
                  onIdentityProviderConnectivityTest={() => void handleIdentityProviderConnectivityTest()}
                  isIdentityProviderTesting={isIdentityProviderTesting}
                  identityProviderTestResult={identityProviderTestResult}
                  identityDomainDraft={identityDomainDraft}
                  onIdentityDomainDraftChange={setIdentityDomainDraft}
                  onAddIdentityDomain={handleAddIdentityDomain}
                  onRemoveIdentityDomain={handleRemoveIdentityDomain}
                  identityBreakGlassDraft={identityBreakGlassDraft}
                  onIdentityBreakGlassDraftChange={setIdentityBreakGlassDraft}
                  onAddBreakGlassAccount={handleAddBreakGlassAccount}
                  onRemoveBreakGlassAccount={handleRemoveBreakGlassAccount}
                  groupsCount={groups.length}
                  isProvisioningEventsLoading={isProvisioningEventsLoading}
                  provisioningProviderFilter={provisioningProviderFilter}
                  onProvisioningProviderFilterChange={setProvisioningProviderFilter}
                  provisioningStatusFilter={provisioningStatusFilter}
                  onProvisioningStatusFilterChange={setProvisioningStatusFilter}
                  provisioningSearch={provisioningSearch}
                  onProvisioningSearchChange={setProvisioningSearch}
                  provisioningProviderOptions={PROVISIONING_PROVIDER_OPTIONS}
                  provisioningStatusOptions={PROVISIONING_STATUS_OPTIONS}
                  identityProvisioningSignals={identityProvisioningSignals}
                  onRefreshProvisioningLogs={() => {
                    void refreshProvisioningEvents(selectedOrganizationId, {
                      provider: provisioningProviderFilter,
                      status: provisioningStatusFilter,
                      q: provisioningSearch,
                    });
                  }}
                />
              </Suspense>
            ) : null}

            {activeTab === 'offboarding' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsOffboardingPanel
                  resourceState={[dashboardDataStates.members, overviewGroupsState, dashboardDataStates.requests].includes('restricted') ? 'restricted' : [dashboardDataStates.members, overviewGroupsState, dashboardDataStates.requests].includes('error') ? 'error' : [dashboardDataStates.members, overviewGroupsState, dashboardDataStates.requests].every(state => state === 'ready') ? 'ready' : 'loading'}
                  activeFocus={activeFocus}
                  onClearFocus={() => navigateToTab('offboarding')}
                  offboardingCandidates={offboardingCandidates}
                  selectedOffboardMember={selectedOffboardMember}
                  offboardMemberGroups={offboardMemberGroups}
                  offboardPendingGrantEntries={offboardPendingGrantEntries}
                  onRefreshContext={() => {
                    void refreshMembers(selectedOrganizationId);
                    void refreshGroups(selectedOrganizationId);
                    void refreshPendingGrantQueue(selectedOrganizationId);
                  }}
                  isRefreshContextBusy={isMembersLoading || isGroupsLoading || isPendingGrantQueueLoading}
                  onOpenOffboardingReport={() => navigateToTab('reports', 'offboarding_impact')}
                  groups={groups}
                  offboardMemberId={offboardMemberId}
                  onSelectOffboardMemberId={setOffboardMemberId}
                  roleLabels={ROLE_LABELS}
                  formatDateTime={formatDateTime}
                  offboardReadinessChecks={offboardReadinessChecks}
                  offboardReason={offboardReason}
                  onOffboardReasonChange={setOffboardReason}
                  offboardReasonOptions={OFFBOARD_REASON_OPTIONS.map((reason) => ({ value: reason.value, label: reason.label }))}
                  rotateAffectedVaults={rotateAffectedVaults}
                  onRotateAffectedVaultsChange={setRotateAffectedVaults}
                  offboardConfirmed={offboardConfirmed}
                  onOffboardConfirmedChange={setOffboardConfirmed}
                  offboardOwnerRisk={offboardOwnerRisk}
                  onRunOffboarding={() => void handleOffboardMember()}
                  isOffboarding={isOffboarding}
                  canRunOffboarding={Boolean(selectedOrganizationId) && Boolean(selectedOffboardMember) && offboardConfirmed && !offboardOwnerRisk}
                  offboardScopedVaultIds={offboardScopedVaultIds}
                  lastOffboardResult={lastOffboardResult}
                />
              </Suspense>
            ) : null}

            {activeTab === 'audit-logs' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsAuditLogsPanel
                  activityEvents={activityEvents}
                  last24HourEventsCount={activityEventsLast24HoursCount}
                  memberLifecycleAuditEventCount={memberLifecycleAuditEventCount}
                  isActivityLoading={isActivityLoading}
                  onRefreshActivity={() => void refreshActivity(selectedOrganizationId)}
                  activeFocus={activeFocus}
                  onNavigateToTab={navigateToTab}
                  onCopyCurrentViewLink={() => {
                    void handleCopyCurrentViewLink();
                  }}
                  auditFocusLabel={auditFocusLabel}
                  focusedAuditEvents={focusedAuditEvents}
                  activityAccessBlocked={activityAccessBlocked}
                  formatDateTime={formatDateTime}
                />
              </Suspense>
            ) : null}

            {activeTab === 'policies' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsPoliciesPanel
                  activeFocus={activeFocus}
                  onNavigateToTab={navigateToTab}
                  onRefreshPolicies={(organizationId) => void refreshPolicies(organizationId)}
                  selectedOrganizationId={selectedOrganizationId}
                  isPoliciesLoading={isPoliciesLoading}
                  policyDraft={policyDraft}
                  setPolicyDraft={setPolicyDraft}
                  canManagePolicies={canManagePolicies}
                  onSavePolicies={() => void handleSavePolicies()}
                  isSavingPolicies={isSavingPolicies}
                  lastPolicyUpdatedAt={lastPolicyUpdatedAt}
                  formatDateTime={formatDateTime}
                />
              </Suspense>
            ) : null}

            {activeTab === 'policy-engine' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsPolicyEnginePanel
                  activeFocus={activeFocus}
                  onNavigateToTab={navigateToTab}
                  onCopyCurrentViewLink={() => {
                    void handleCopyCurrentViewLink();
                  }}
                  selectedOrganizationId={selectedOrganizationId}
                  isPolicyEngineLoading={isPolicyEngineLoading}
                  onRefreshPolicyEngineRules={() => void refreshPolicyEngineRules(selectedOrganizationId)}
                  policyEngineRules={policyEngineRules}
                  lastPolicyEngineUpdatedAt={lastPolicyEngineUpdatedAt}
                  formatDateTime={formatDateTime}
                  canManagePolicyEngineRules={canManagePolicyEngineRules}
                  onTogglePolicyEngineRule={handleTogglePolicyEngineRule}
                  onDeletePolicyEngineRule={handleDeletePolicyEngineRule}
                  policyRuleDraft={policyRuleDraft}
                  setPolicyRuleDraft={setPolicyRuleDraft}
                  policyEngineScopeOptions={POLICY_ENGINE_SCOPE_OPTIONS}
                  policyEngineConditionFieldOptions={POLICY_ENGINE_CONDITION_FIELD_OPTIONS}
                  policyEngineOperatorOptions={POLICY_ENGINE_OPERATOR_OPTIONS}
                  policyEngineActionTypeOptions={POLICY_ENGINE_ACTION_TYPE_OPTIONS}
                  onAddPolicyEngineRule={handleAddPolicyEngineRule}
                  onSavePolicyEngineRules={() => void handleSavePolicyEngineRules()}
                  isPolicyEngineSaving={isPolicyEngineSaving}
                />
              </Suspense>
            ) : null}

            {activeTab === 'device-sessions' ? (
              <Suspense fallback={panelLoadingFallback}>
                <OrganizationsDeviceSessionsPanel
                  activeFocus={activeFocus}
                  policyDraft={policyDraft}
                  deviceSessionStats={deviceSessionStats}
                  isDeviceSessionsLoading={isDeviceSessionsLoading}
                  includeRevokedDeviceSessions={includeRevokedDeviceSessions}
                  onIncludeRevokedDeviceSessionsChange={setIncludeRevokedDeviceSessions}
                  onCopyCurrentViewLink={() => {
                    void handleCopyCurrentViewLink();
                  }}
                  onNavigateToTab={navigateToTab}
                  onRefreshDeviceSessions={() => void refreshDeviceSessions(selectedOrganizationId, includeRevokedDeviceSessions)}
                  deviceSessionsAccessBlocked={deviceSessionsAccessBlocked}
                  focusedDeviceSessionRows={focusedDeviceSessionRows}
                  formatDateTime={formatDateTime}
                  onRevokeDeviceSession={(sessionId) => {
                    void handleRevokeDeviceSession(sessionId);
                  }}
                  deviceSessionActionBusyId={deviceSessionActionBusyId}
                  canRevokeDeviceSessions={Boolean(selectedOrganizationId)}
                />
              </Suspense>
            ) : null}

            {activeTab === 'business-continuity' || activeTab === 'integrations' || activeTab === 'settings' ? (
              <Suspense fallback={(
                <div className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                  Loading organization tools...
                </div>
              )}>
                <OrganizationsLifecyclePanels
                  activeTab={activeTab}
                  activeFocus={activeFocus}
                  handleCopyCurrentViewLink={handleCopyCurrentViewLink}
                  navigateToTab={navigateToTab}
                  activeOwnersCount={activeOwnersCount}
                  privilegedMembersCount={privilegedMembersCount}
                  activeContinuityPackages={activeContinuityPackages}
                  pendingContinuityPackages={pendingContinuityPackages}
                  continuityRiskLabel={continuityRiskLabel}
                  refreshContinuityPackages={refreshContinuityPackages}
                  selectedOrganizationId={selectedOrganizationId}
                  continuityIncludeArchived={continuityIncludeArchived}
                  isContinuityLoading={isContinuityLoading}
                  setContinuityIncludeArchived={setContinuityIncludeArchived}
                  lastContinuityUpdatedAt={lastContinuityUpdatedAt}
                  focusedContinuityPackages={focusedContinuityPackages}
                  continuityPolicyTypeDraft={continuityPolicyTypeDraft}
                  setContinuityPolicyTypeDraft={setContinuityPolicyTypeDraft}
                  CONTINUITY_POLICY_TYPES={CONTINUITY_POLICY_TYPES}
                  handleCreateContinuityPackage={handleCreateContinuityPackage}
                  isContinuityActionBusy={isContinuityActionBusy}
                  canManageContinuityPackages={canManageContinuityPackages}
                  canManageIntegrationSettings={canManageIntegrationSettings}
                  canManageOrganizationSettings={canManageOrganizationSettings}
                  continuityCiphertextDraft={continuityCiphertextDraft}
                  setContinuityCiphertextDraft={setContinuityCiphertextDraft}
                  continuityAccessBlocked={continuityAccessBlocked}
                  CONTINUITY_STATUS_OPTIONS={CONTINUITY_STATUS_OPTIONS}
                  handleUpdateContinuityPackageStatus={handleUpdateContinuityPackageStatus}
                  continuityStatusBusyKey={continuityStatusBusyKey}
                  lastOffboardVaultIds={lastOffboardVaultIds}
                  formatDateTime={formatDateTime}
                  isIntegrationLoading={isIntegrationLoading}
                  focusedIntegrationProviderCards={focusedIntegrationProviderCards}
                  integrationDeliveryLogEntries={integrationDeliveryLogEntries}
                  formatIntegrationStatus={formatIntegrationStatus}
                  handleToggleIntegrationProvider={handleToggleIntegrationProvider}
                  handleIntegrationEndpointChange={handleIntegrationEndpointChange}
                  handleApplyIntegrationProviderPreset={handleApplyIntegrationProviderPreset}
                  integrationOnboardingContracts={integrationOnboardingContracts}
                  integrationOnboardingFocusProvider={integrationOnboardingFocusProvider}
                  integrationOnboardingLoadingKey={integrationOnboardingLoadingKey}
                  handleOpenIntegrationOnboardingContract={handleOpenIntegrationOnboardingContract}
                  handleRefreshIntegrationOnboardingContract={handleRefreshIntegrationOnboardingContract}
                  handleCloseIntegrationOnboardingContract={handleCloseIntegrationOnboardingContract}
                  handleConfigureIntegration={handleConfigureIntegration}
                  handleReplayIntegrationDelivery={handleReplayIntegrationDelivery}
                  handleProcessIntegrationDeliveryQueue={handleProcessIntegrationDeliveryQueue}
                  handleIntegrationRetryPolicyChange={handleIntegrationRetryPolicyChange}
                  handleIntegrationCorrelationFieldsChange={handleIntegrationCorrelationFieldsChange}
                  handleIntegrationSigningPolicyChange={handleIntegrationSigningPolicyChange}
                  isIntegrationSaving={isIntegrationSaving}
                  isIntegrationQueueProcessing={isIntegrationQueueProcessing}
                  integrationTestProviderKey={integrationTestProviderKey}
                  integrationReplayDeliveryId={integrationReplayDeliveryId}
                  integrationQueueDepth={integrationQueueDepth}
                  integrationDueQueueCount={integrationDueQueueCount}
                  integrationWebhookDraft={integrationWebhookDraft}
                  setIntegrationWebhookDraft={setIntegrationWebhookDraft}
                  integrationSecretHintDraft={integrationSecretHintDraft}
                  setIntegrationSecretHintDraft={setIntegrationSecretHintDraft}
                  enabledIntegrationCount={enabledIntegrationCount}
                  integrationSettings={integrationSettings}
                  handleSaveIntegrationSettings={handleSaveIntegrationSettings}
                  lastIntegrationUpdatedAt={lastIntegrationUpdatedAt}
                  selectedOrganization={selectedOrganization}
                  handleBootstrapWorkspace={handleBootstrapWorkspace}
                  isBootstrappingWorkspace={isBootstrappingWorkspace}
                  pendingApprovalsCount={pendingApprovalsCount}
                  policyDraft={policyDraft}
                  deleteOrgConfirmText={deleteOrgConfirmText}
                  setDeleteOrgConfirmText={setDeleteOrgConfirmText}
                  handleDeleteOrganization={handleDeleteOrganization}
                  isDeletingOrg={isDeletingOrg}
                  leaveOrgConfirmText={leaveOrgConfirmText}
                  setLeaveOrgConfirmText={setLeaveOrgConfirmText}
                  handleLeaveOrganization={handleLeaveOrganization}
                  isLeavingOrganization={isLeavingOrganization}
                  canLeaveCurrentOrganization={canLeaveCurrentOrganization}
                  ownerLeaveBlocked={ownerLeaveBlocked}
                />
              </Suspense>
            ) : null}
          </div>
        </section>
      ) : null}

      <StepUpModal
        challenge={stepUpChallenge}
        busy={stepUpBusy}
        code={stepUpCode}
        recoveryCode={stepUpRecoveryCode}
        useRecovery={useStepUpRecovery}
        onCodeChange={setStepUpCode}
        onRecoveryCodeChange={setStepUpRecoveryCode}
        onToggleRecovery={() => setUseStepUpRecovery((value) => !value)}
        onCancel={resetStepUpState}
        onVerifyCode={credentials => void verifyStepUpCode(credentials)}
        onVerifyPasskey={() => void verifyStepUpPasskey()}
        formatDateTime={formatDateTime}
      />
    </div>
  );
}
