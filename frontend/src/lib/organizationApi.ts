import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';

export type OrganizationRole = 'owner' | 'admin' | 'manager' | 'member' | 'guest' | 'auditor';

export type OrganizationSummary = {
  id: string;
  name: string;
  slug: string;
  status: string;
  role: OrganizationRole;
  memberId: string;
  memberStatus: string;
  delegatedPersonas: string[];
  adminCapabilities: string[];
  adminCapabilitySources?: Record<string, string[]>;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationCreateInput = {
  name: string;
  slug?: string;
  timezone?: string;
};

export type OrganizationCreateResult = {
  organizationId: string;
  ownerMemberId: string;
  defaultVaultId: string;
  status: string;
};

export type OrganizationVaultPermissions = {
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  canExport: boolean;
};

export type OrganizationVaultPermissionSubjectType = 'member' | 'group';

export type OrganizationVaultPermissionEntry = {
  id: string;
  subjectType: OrganizationVaultPermissionSubjectType;
  subjectId: string;
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  canExport: boolean;
  subjectLabel: string;
  subject:
    | {
      kind: 'member';
      memberId: string;
      userId: string;
      role: OrganizationRole;
      status: string;
      email: string;
    }
    | {
      kind: 'group';
      id: string;
      name: string;
      description: string;
    }
    | null;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationVaultWriteResult = {
  id: string;
  nameEncrypted: string;
  descriptionEncrypted: string;
  departmentTagEncrypted: string;
  status: string;
  archivedAt: string;
  createdAt?: string;
  updatedAt?: string;
};

export type OrganizationVaultSummary = {
  id: string;
  name: string;
  description: string;
  departmentTag: string;
  nameEncrypted: string;
  descriptionEncrypted: string;
  departmentTagEncrypted: string;
  status: string;
  permissions: OrganizationVaultPermissions;
  archivedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationItemType =
  | 'login'
  | 'secure-note'
  | 'card'
  | 'api-key'
  | 'server-credential'
  | 'database-credential'
  | 'totp-item'
  | 'attachment-item';

export type OrganizationItemPayload = {
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  totpSeed: string;
};

export type OrganizationItemSummary = {
  id: string;
  vaultId: string;
  type: string;
  ciphertext: string;
  wrappedItemKey: string;
  itemVersion: number;
  createdByMemberId: string;
  updatedByMemberId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string;
  payload: OrganizationItemPayload;
};

export type OrganizationItemVersionSummary = {
  id: string;
  versionNumber: number;
  ciphertext: string;
  wrappedItemKey: string;
  createdByMemberId: string;
  createdAt: string;
  payload: OrganizationItemPayload;
};

export type OrganizationGroupMemberRef = {
  memberId: string;
  userId: string;
  email: string;
  role: OrganizationRole;
  status: string;
};

export type OrganizationGroupSummary = {
  id: string;
  name: string;
  description: string;
  memberCount: number;
  members: OrganizationGroupMemberRef[];
  createdAt: string;
  updatedAt: string;
};

export type OrganizationMemberSummary = {
  id: string;
  userId: string;
  email: string;
  role: OrganizationRole;
  status: string;
  joinedAt: string;
  lastActiveAt: string;
  groupCount: number;
  activeGrantCount: number;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationMemberStats = {
  total: number;
  active: number;
  pending: number;
  suspended: number;
  removed: number;
};

export type OrganizationRoleMatrixEntry = {
  role: OrganizationRole;
  canAssign: OrganizationRole[];
  capabilities: string[];
};

export type OrganizationPolicySnapshot = {
  organizationId: string;
  policy: OrganizationPolicyState;
  vaultGovernanceDefaults: OrganizationVaultGovernanceDefaults;
  updatedAt: string;
};

export type OrganizationIdentityProtocol = 'none' | 'saml' | 'oidc';
export type OrganizationScimProviderPreset =
  | 'generic_scim'
  | 'okta_scim'
  | 'microsoft_entra_scim'
  | 'google_workspace_scim'
  | 'jumpcloud_scim';

export type OrganizationScimAttributeMapping = {
  userName: string;
  externalId: string;
  givenName: string;
  familyName: string;
  displayName: string;
  active: string;
  department: string;
  title: string;
  emailsWork: string;
  groupDisplayName: string;
  groupExternalId: string;
};

export const ORGANIZATION_SCIM_PROVIDER_PRESET_OPTIONS: Array<{
  id: OrganizationScimProviderPreset;
  label: string;
  endpointHint: string;
}> = [
  { id: 'generic_scim', label: 'Generic SCIM 2.0', endpointHint: '/scim/v2' },
  { id: 'okta_scim', label: 'Okta SCIM', endpointHint: '/scim/v2' },
  { id: 'microsoft_entra_scim', label: 'Microsoft Entra ID SCIM', endpointHint: '/scim/v2' },
  { id: 'google_workspace_scim', label: 'Google Workspace SCIM', endpointHint: '/scim/v2' },
  { id: 'jumpcloud_scim', label: 'JumpCloud SCIM', endpointHint: '/scim/v2' },
];

export const DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING: OrganizationScimAttributeMapping = {
  userName: 'userName',
  externalId: 'externalId',
  givenName: 'name.givenName',
  familyName: 'name.familyName',
  displayName: 'displayName',
  active: 'active',
  department: 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:department',
  title: 'title',
  emailsWork: 'emails[type eq "work"].value',
  groupDisplayName: 'displayName',
  groupExternalId: 'externalId',
};

export type OrganizationIdentitySettings = {
  ssoEnabled: boolean;
  ssoProtocol: OrganizationIdentityProtocol;
  idpEntityId: string;
  scimEnabled: boolean;
  scimBaseUrl: string;
  scimProviderPreset: OrganizationScimProviderPreset;
  scimAttributeMapping: OrganizationScimAttributeMapping;
  scimLastSyncAt: string;
  provisioningFailures: number;
  verifiedDomains: string[];
  breakGlassAccounts: string[];
};

export type OrganizationIdentitySettingsSnapshot = {
  organizationId: string;
  settings: OrganizationIdentitySettings;
  updatedAt: string;
};

export type OrganizationIntegrationProviderKey =
  | 'splunk'
  | 'microsoftSentinel'
  | 'elastic'
  | 'datadog'
  | 'customWebhook'
  | 'auditExportApi';

export type OrganizationIntegrationProviderStatus = 'not_connected' | 'connected' | 'degraded';
export type OrganizationIntegrationTransport = 'https_json' | 'https_ndjson' | 'siem_ingest' | 'custom';
export type OrganizationIntegrationAuthType = 'none' | 'bearer' | 'api_key' | 'splunk_hec' | 'custom';
export type OrganizationIntegrationSigningMode = 'none' | 'hmac_sha256';

export type OrganizationIntegrationProviderPreset = {
  id: string;
  label: string;
  endpointTemplate: string;
  transport: OrganizationIntegrationTransport;
  authType: OrganizationIntegrationAuthType;
  timeoutMs: number;
  batchSize: number;
  payloadLimitKb: number;
  signingMode?: OrganizationIntegrationSigningMode;
  signatureVersion?: number;
};

export type OrganizationIntegrationProviderObservability = {
  queueDepth: number;
  dueQueueCount: number;
  totalEvents: number;
  failedEvents: number;
  replayedEvents: number;
  consecutiveFailures: number;
  lastStatus: string;
  lastHttpStatus: number;
  lastAttemptAt: string;
};

export type OrganizationIntegrationProviderState = {
  enabled: boolean;
  status: OrganizationIntegrationProviderStatus;
  endpoint: string;
  lastSuccessAt: string;
  lastFailureAt: string;
  lastError: string;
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

export type OrganizationIntegrationDeliveryStatus = 'queued' | 'delivered' | 'failed' | 'replayed';

export type OrganizationIntegrationDeliveryEvent = {
  id: string;
  provider: OrganizationIntegrationProviderKey;
  status: OrganizationIntegrationDeliveryStatus;
  endpoint: string;
  attempt: number;
  replayOfId: string;
  httpStatus: number;
  latencyMs: number;
  error: string;
  createdAt: string;
};

export type OrganizationIntegrationDeliveryQueueEntry = {
  id: string;
  provider: OrganizationIntegrationProviderKey;
  endpoint: string;
  sourceDeliveryId: string;
  attempt: number;
  maxAttempts: number;
  nextAttemptAt: string;
  lastError: string;
  lastHttpStatus: number;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationIntegrationRetentionPolicy = {
  deliveryLogDays: number;
  deadLetterDays: number;
  queueMaxAgeDays: number;
};

export type OrganizationIntegrationSettings = {
  providers: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderState>;
  webhookUrl: string;
  webhookSecretHint: string;
  failedDeliveries: number;
  lastSuccessfulExportAt: string;
  serviceAccountKeyStatus: 'healthy' | 'expiring_soon' | 'expired';
  deliveryLog: OrganizationIntegrationDeliveryEvent[];
  deliveryQueue: OrganizationIntegrationDeliveryQueueEntry[];
  retryEnabled: boolean;
  retryBaseDelaySeconds: number;
  retryMaxDelaySeconds: number;
  retryMaxAttempts: number;
  retentionPolicy: OrganizationIntegrationRetentionPolicy;
  correlationFields: string[];
};

export type OrganizationIntegrationSettingsSnapshot = {
  organizationId: string;
  settings: OrganizationIntegrationSettings;
  providerCatalog: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderPreset[]>;
  providerObservability: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderObservability>;
  updatedAt: string;
};

export type OrganizationIntegrationOnboardingChecklistItem = {
  id: string;
  label: string;
  required: boolean;
  pass: boolean;
};

export type OrganizationIntegrationOnboardingRequiredHeader = {
  name: string;
  purpose: string;
  required: boolean;
  source: string;
};

export type OrganizationIntegrationProviderOnboardingContract = {
  organizationId: string;
  provider: OrganizationIntegrationProviderKey;
  providerLabel: string;
  generatedAt: string;
  contractVersion: string;
  ready: boolean;
  readiness: 'ready' | 'warning' | 'blocked';
  blockers: string[];
  warnings: string[];
  preset: {
    id: string;
    label: string;
    endpointTemplate: string;
  };
  runtime: {
    enabled: boolean;
    status: OrganizationIntegrationProviderStatus;
    transport: OrganizationIntegrationTransport;
    timeoutMs: number;
    batchSize: number;
    payloadLimitKb: number;
  };
  endpoint: {
    directEndpoint: string;
    globalFallbackEndpoint: string;
    resolvedEndpoint: string;
    resolvedEndpointMasked: string;
    usingGlobalFallback: boolean;
    validation: {
      valid: boolean;
      code: string;
      reason: string;
      hostIncludes: string[];
      pathIncludes: string[];
    };
  };
  auth: {
    type: OrganizationIntegrationAuthType;
    requiresSecret: boolean;
    configured: boolean;
    secretHint: string;
    requiredHeaders: string[];
  };
  signing: {
    mode: OrganizationIntegrationSigningMode;
    requiresSecret: boolean;
    configured: boolean;
    algorithm: string;
    keyId: string;
    signatureVersion: number;
    autoRotateEnabled: boolean;
    rotateEveryDays: number;
    lastRotatedAt: string;
    secretHint: string;
    requiredHeaders: string[];
  };
  requiredHeaders: OrganizationIntegrationOnboardingRequiredHeader[];
  checklist: OrganizationIntegrationOnboardingChecklistItem[];
  observability: {
    queueDepth: number;
    dueQueueCount: number;
    deadLetterCount: number;
    totalEvents: number;
    failedEvents: number;
    replayedEvents: number;
    consecutiveFailures: number;
    lastStatus: string;
    lastHttpStatus: number;
    lastAttemptAt: string;
  };
  payloadSchema: {
    eventType: string;
    contractVersion: string;
    requiredFields: string[];
    correlationFields: string[];
    recommendedCorrelationFields: string[];
  };
};

export type OrganizationIntegrationDeliveryLogSnapshot = {
  organizationId: string;
  deliveries: OrganizationIntegrationDeliveryEvent[];
  total: number;
  failedBacklog: number;
  queueDepth: number;
  dueQueueCount: number;
  lastSuccessfulExportAt: string;
  providerObservability: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderObservability>;
  updatedAt: string;
};

export type OrganizationIntegrationDeliveryMutationResult = {
  organizationId: string;
  delivery: OrganizationIntegrationDeliveryEvent | null;
  settings: OrganizationIntegrationSettings;
  providerCatalog: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderPreset[]>;
  providerObservability: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderObservability>;
  updatedAt: string;
};

export type OrganizationIntegrationQueueProcessResult = {
  organizationId: string;
  processedCount: number;
  deliveredCount: number;
  failedCount: number;
  requeuedCount: number;
  deadLetterCount: number;
  queueDepth: number;
  dueQueueCount: number;
  failedBacklog: number;
  mode: 'simulate' | 'live';
  settings: OrganizationIntegrationSettings;
  providerCatalog: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderPreset[]>;
  providerObservability: Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderObservability>;
  updatedAt: string;
};

export type OrganizationActivityEvent = {
  id: string;
  actionType: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: {
    memberId: string;
    role: OrganizationRole;
    email: string;
  } | null;
};

export type OrganizationInviteInput = {
  email: string;
  role: OrganizationRole;
  groupIds?: string[];
  vaultAssignments?: Array<{
    vaultId: string;
    canRead: boolean;
    canWrite: boolean;
    canManage: boolean;
    canExport: boolean;
  }>;
};

export type OrganizationInviteResult = {
  inviteId: string;
  status: string;
  expiresAt: string;
  route: string;
  openInviteWorkspaceUrl: string;
  acceptByIdUrl: string;
  acceptByTokenUrl: string;
  inviteToken?: string;
};

export type OrganizationInviteAcceptResult = {
  organizationId: string;
  memberId: string;
  appliedGroupIds: string[];
  appliedVaultPermissionCount: number;
  grantFetchEligible: boolean;
};

export type OrganizationIncomingInviteSummary = {
  inviteId: string;
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: OrganizationRole;
  createdAt: string;
  expiresAt: string;
  invitedByEmail: string;
  groupCount: number;
  vaultScopeCount: number;
};

export type OrganizationPendingInviteSummary = {
  inviteId: string;
  email: string;
  role: OrganizationRole;
  status: string;
  createdAt: string;
  expiresAt: string;
  createdByMemberId: string;
  createdByRole: OrganizationRole;
  createdByEmail: string;
  groupCount: number;
  vaultScopeCount: number;
};

export type OrganizationMemberRoleUpdateResult = {
  memberId: string;
  role: OrganizationRole;
  status: string;
  updatedAt: string;
};

export type OrganizationMemberStatusUpdateResult = {
  memberId: string;
  status: string;
  revokedOrgSessionCount: number;
  revokedUserSessionCount: number;
};

export type OrganizationGrantIssueResult = {
  grantId: string;
  status: string;
  grantVersion: number;
};

export type OrganizationGrantProvenanceInput = {
  hierarchySchemaVersion: number;
  organizationRootKeyVersion: number;
  vaultKeyVersion: number;
  issuedByMemberId?: string;
};

export type OrganizationPendingGrantQueueEntry = {
  memberId: string;
  memberRole: OrganizationRole;
  memberEmail: string;
  vaultId: string;
  vaultNameEncrypted: string;
  vaultDescriptionEncrypted: string;
  vaultName: string;
  vaultDescription: string;
  vaultStatus: string;
  permissions: OrganizationVaultPermissions;
  reason: string;
  v3GrantRuntimeExpectation?: {
    required: boolean;
    hierarchySchemaVersion: number;
    organizationRootKeyVersion: number;
    vaultKeyVersion: number;
    nextGrantVersion: number;
    envelopeKind: string;
    executionMode: string;
    requireApprovalBinding: boolean;
    requireRecipientKeyTransparency: boolean;
    requireIssuerKeyTransparency: boolean;
    recipientKeyPurpose: string;
    recipientKeyProofAvailable: boolean;
    recipientKeyFingerprint: string;
  };
};

export type OrganizationPolicyState = {
  requireMfa: boolean;
  requireAdminPasskey: boolean;
  requireStepUpForExport: boolean;
  restrictExternalSharing: boolean;
  restrictQuickUnlock: boolean;
  sessionTimeoutMinutes: number;
  requireDeviceApproval: boolean;
};

export type OrganizationPolicyUpdateResult = {
  organizationId: string;
  policy: OrganizationPolicyState;
  vaultGovernanceDefaults: OrganizationVaultGovernanceDefaults;
  updatedAt: string;
};

export type OrganizationPolicyUpdateOptions = {
  vaultGovernanceDefaults?: Partial<{
    exportStepUpMode: OrganizationVaultGovernanceToggleMode;
    deviceApprovalMode: OrganizationVaultGovernanceToggleMode;
    accessApprovalMode: OrganizationVaultAccessApprovalMode;
    sensitivityAccessApprovalModes: Partial<OrganizationVaultGovernanceDefaults['sensitivityAccessApprovalModes']>;
  }>;
};

export type OrganizationVaultGovernanceSensitivity = 'standard' | 'sensitive' | 'critical';

export type OrganizationVaultGovernanceToggleMode = 'inherit' | 'required' | 'not_required';

export type OrganizationVaultAccessApprovalMode = 'inherit' | 'standard' | 'require_approval' | 'require_owner';

export type OrganizationEffectiveVaultAccessApprovalMode = 'standard' | 'require_approval' | 'require_owner';

export type OrganizationVaultGovernanceDefaults = {
  exportStepUpMode: OrganizationVaultGovernanceToggleMode;
  deviceApprovalMode: OrganizationVaultGovernanceToggleMode;
  accessApprovalMode: OrganizationVaultAccessApprovalMode;
  sensitivityAccessApprovalModes: {
    standard: OrganizationEffectiveVaultAccessApprovalMode;
    sensitive: OrganizationEffectiveVaultAccessApprovalMode;
    critical: OrganizationEffectiveVaultAccessApprovalMode;
  };
  updatedAt: string;
  updatedByMemberId: string;
};

export type OrganizationVaultGovernanceProfile = {
  vaultId: string;
  sensitivity: OrganizationVaultGovernanceSensitivity;
  exportStepUpMode: OrganizationVaultGovernanceToggleMode;
  deviceApprovalMode: OrganizationVaultGovernanceToggleMode;
  accessApprovalMode: OrganizationVaultAccessApprovalMode;
  notes: string;
  updatedAt: string;
  updatedByMemberId: string;
};

export type OrganizationVaultGovernanceEffective = {
  sensitivity: OrganizationVaultGovernanceSensitivity;
  accessApprovalMode: OrganizationEffectiveVaultAccessApprovalMode;
  requireStepUpForExport: boolean;
  requireDeviceApproval: boolean;
  effectiveApprovalRisk: OrganizationApprovalRiskLevel;
  inheritedFields: string[];
  sourceMap: Record<string, string>;
  lineage: Array<{
    field: string;
    source: string;
    value: string | boolean;
  }>;
};

export type OrganizationVaultGovernanceSnapshot = {
  organizationId: string;
  vaultId: string;
  defaults: OrganizationVaultGovernanceDefaults;
  profile: OrganizationVaultGovernanceProfile;
  effective: OrganizationVaultGovernanceEffective;
  updatedAt: string;
};

export type OrganizationPolicyEngineScopeType = 'organization' | 'role' | 'group' | 'vault';

export type OrganizationPolicyEngineOperator = 'eq' | 'neq' | 'in' | 'not_in' | 'contains' | 'gt' | 'lt';

export type OrganizationPolicyEngineConditionField =
  | 'member_role'
  | 'member_status'
  | 'group_id'
  | 'vault_id'
  | 'vault_sensitivity'
  | 'action_type'
  | 'risk_level'
  | 'device_trust'
  | 'session_age_minutes'
  | 'geo_trust';

export type OrganizationPolicyEngineActionType =
  | 'require_step_up'
  | 'require_approval'
  | 'block_action'
  | 'limit_export'
  | 'restrict_copy'
  | 'restrict_reveal'
  | 'session_reauth'
  | 'flag_risk';

export type OrganizationPolicyEngineCondition = {
  field: OrganizationPolicyEngineConditionField;
  operator: OrganizationPolicyEngineOperator;
  value: string;
};

export type OrganizationPolicyEngineAction = {
  type: OrganizationPolicyEngineActionType;
  value: string;
};

export type OrganizationPolicyEngineRule = {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  priority: number;
  scope: {
    scopeType: OrganizationPolicyEngineScopeType;
    scopeId: string;
  };
  conditions: OrganizationPolicyEngineCondition[];
  actions: OrganizationPolicyEngineAction[];
  createdAt: string;
  updatedAt: string;
};

export type OrganizationPolicyEngineSnapshot = {
  organizationId: string;
  rules: OrganizationPolicyEngineRule[];
  updatedAt: string;
};

export type OrganizationProvisioningEventStatus = 'success' | 'warning' | 'failed' | 'info';

export type OrganizationProvisioningEventProvider =
  | 'identity'
  | 'sso'
  | 'scim'
  | 'directory'
  | 'domain'
  | 'provisioning';

export type OrganizationProvisioningEvent = {
  id: string;
  actionType: string;
  targetType: string;
  targetId: string;
  provider: OrganizationProvisioningEventProvider;
  status: OrganizationProvisioningEventStatus;
  summary: string;
  details: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: {
    memberId: string;
    role: OrganizationRole;
    email: string;
  } | null;
};

export type OrganizationIdentityConnectivityTestResult = {
  organizationId: string;
  provider: OrganizationProvisioningEventProvider;
  endpoint: string;
  method: 'GET' | 'POST';
  scimProviderPreset?: OrganizationScimProviderPreset;
  status: OrganizationProvisioningEventStatus;
  httpStatus: number;
  statusText: string;
  latencyMs: number;
  error: string | null;
  testedAt: string;
};

export type OrganizationScimSyncConnectorInput = {
  endpoint?: string;
  providerPreset?: OrganizationScimProviderPreset;
  attributeMapping?: Partial<OrganizationScimAttributeMapping>;
  authType?: 'none' | 'bearer' | 'basic' | 'authorization_header';
  authorizationHeader?: string;
  bearerToken?: string;
  basicUsername?: string;
  basicPassword?: string;
  timeoutMs?: number;
  pageSize?: number;
  maxPages?: number;
  skipGroups?: boolean;
  headers?: Record<string, string>;
};

export type OrganizationScimSyncResult = {
  provider: OrganizationProvisioningEventProvider;
  status: OrganizationProvisioningEventStatus;
  mode?: string;
  scimProviderPreset?: OrganizationScimProviderPreset;
  syncedMembers: number;
  syncedGroups: number;
  discoveredMembers?: number;
  discoveredGroups?: number;
  failedMembers: number;
  warningCount?: number;
  warnings?: string[];
  error?: {
    code?: string;
    message?: string;
    httpStatus?: number;
    statusText?: string;
    resource?: string;
  } | null;
  latencyMs?: number;
  timestamp: string;
};

export type OrganizationApprovalRiskLevel = 'low' | 'medium' | 'high' | 'critical';

export type OrganizationApprovalConfigMatrixEntry = {
  id: string;
  label: string;
  riskLevel: OrganizationApprovalRiskLevel;
  requiredApprovals: number;
  allowedRoles: OrganizationRole[];
  escalateAfterMinutes: number;
  requireOwner: boolean;
};

export type OrganizationApprovalConfig = {
  matrix: OrganizationApprovalConfigMatrixEntry[];
  autoDenyAfterMinutes: number;
  updatedAt: string;
};

export type OrganizationApprovalDecisionEvent = {
  actorMemberId: string;
  actorRole: OrganizationRole;
  decision: 'approve' | 'deny';
  reason: string;
  decidedAt: string;
};

export type OrganizationApprovalQueueEntry = {
  memberId: string;
  memberRole: OrganizationRole;
  memberEmail: string;
  vaultId: string;
  vaultNameEncrypted: string;
  vaultDescriptionEncrypted: string;
  vaultName: string;
  vaultDescription: string;
  vaultStatus: string;
  permissions: OrganizationVaultPermissions;
  reason: string;
  requestKey: string;
  riskLevel: OrganizationApprovalRiskLevel;
  requiredApprovals: number;
  approvedCount: number;
  deniedCount: number;
  ownerRequirementPending: boolean;
  readyForIssuance: boolean;
  status: 'pending' | 'ready' | 'denied' | 'escalated' | 'pending_owner';
  escalateAt: string;
  canActorDecide: boolean;
  allowedRoles: OrganizationRole[];
  approvals: OrganizationApprovalDecisionEvent[];
  vaultGovernance: {
    sensitivity: OrganizationVaultGovernanceSensitivity;
    accessApprovalMode: OrganizationEffectiveVaultAccessApprovalMode;
    effectiveApprovalRisk: OrganizationApprovalRiskLevel;
  };
};

export type OrganizationApprovalDecisionResult = {
  requestKey: string;
  status: 'pending' | 'ready' | 'denied' | 'escalated' | 'pending_owner';
  riskLevel: OrganizationApprovalRiskLevel;
  requiredApprovals: number;
  approvedCount: number;
  deniedCount: number;
  readyForIssuance: boolean;
  ownerRequirementPending: boolean;
  escalateAt: string;
  approvals: OrganizationApprovalDecisionEvent[];
};

export type OrganizationReportTypeExtended =
  | 'member_access'
  | 'vault_access'
  | 'sensitive_actions'
  | 'mfa_compliance'
  | 'offboarding_impact'
  | 'admin_activity'
  | 'audit_events'
  | 'policy_compliance';

export type OrganizationReportTemplate = {
  id: string;
  name: string;
  description: string;
  type: OrganizationReportTypeExtended;
  rangeDays: number;
  roleFilter: OrganizationRole | 'all';
  actionFilter: string;
  targetTypeFilter: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationReportSchedule = {
  id: string;
  name: string;
  templateId: string;
  type: OrganizationReportTypeExtended;
  frequency: 'daily' | 'weekly' | 'monthly';
  timeOfDayUtc: string;
  dayOfWeek: number;
  dayOfMonth: number;
  emails: string[];
  enabled: boolean;
  lastRunAt: string;
  lastStatus: string;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationGeneratedReport = {
  type: OrganizationReportTypeExtended;
  rangeDays: number;
  roleFilter: OrganizationRole | 'all';
  actionFilter: string;
  targetTypeFilter: string;
  generatedAt: string;
  rowCount: number;
  columns: string[];
  rows: Array<Record<string, unknown>>;
};

export type OrganizationReportComplianceFramework = 'soc2' | 'iso27001' | 'hipaa' | 'pci_dss' | 'gdpr' | 'custom';
export type OrganizationReportComplianceControlMappingStatus = 'draft' | 'mapped' | 'needs_review' | 'approved' | 'attested';
export type OrganizationReportComplianceAttestationStatus = 'pending_review' | 'approved' | 'rejected';
export type OrganizationReportComplianceAttestationDecision = 'approve' | 'reject';

export type OrganizationReportComplianceControlMapping = {
  id: string;
  framework: OrganizationReportComplianceFramework;
  controlId: string;
  controlTitle: string;
  description: string;
  reportTypes: OrganizationReportTypeExtended[];
  ownerRole: OrganizationRole | 'all';
  status: OrganizationReportComplianceControlMappingStatus;
  reviewIntervalDays: number;
  lastReviewedAt: string;
  tags: string[];
  linkedTemplateIds: string[];
  linkedScheduleIds: string[];
  linkedEvidencePackIds: string[];
  createdAt: string;
  updatedAt: string;
};

export type OrganizationReportComplianceReviewWorkflow = {
  enabled: boolean;
  autoCreateFromEvidencePacks: boolean;
  requireOwnerApproval: boolean;
  minReviewerApprovals: number;
  maxOpenAttestations: number;
  updatedAt: string;
  updatedByMemberId: string;
};

export type OrganizationReportComplianceAttestationReview = {
  actorMemberId: string;
  actorRole: OrganizationRole;
  decision: OrganizationReportComplianceAttestationDecision;
  reason: string;
  decidedAt: string;
};

export type OrganizationReportComplianceAttestation = {
  id: string;
  mappingId: string;
  framework: OrganizationReportComplianceFramework;
  controlId: string;
  controlTitle: string;
  reportType: OrganizationReportTypeExtended;
  evidencePackId: string;
  evidencePackDigest: string;
  status: OrganizationReportComplianceAttestationStatus;
  requiredApprovals: number;
  approvalCount: number;
  ownerApprovalCaptured: boolean;
  summary: string;
  reviews: OrganizationReportComplianceAttestationReview[];
  createdByMemberId: string;
  decidedByMemberId: string;
  decisionReason: string;
  decidedAt: string;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationReportComplianceStats = {
  controlMappingCount: number;
  mappedControlCount: number;
  attestationCount: number;
  pendingReviewCount: number;
  approvedCount: number;
  rejectedCount: number;
  attestedControlCount: number;
};

export type OrganizationReportComplianceSnapshot = {
  organizationId: string;
  controlMappings: OrganizationReportComplianceControlMapping[];
  reviewWorkflow: OrganizationReportComplianceReviewWorkflow;
  attestations: OrganizationReportComplianceAttestation[];
  totalAttestations: number;
  stats: OrganizationReportComplianceStats;
  updatedAt: string;
};

export type OrganizationOffboardResult = {
  memberId: string;
  status: string;
  sessionsRevoked: boolean;
  grantFetchBlocked: boolean;
  rotationRequiredVaultIds: string[];
  revokedGrantCount: number;
  removedGroupMembershipCount: number;
  removedDirectVaultPermissionCount: number;
  revokedOrgSessionCount: number;
  revokedUserSessionCount: number;
};

export type OrganizationContinuityPackageStatus = 'active' | 'pending' | 'disabled' | 'archived';

export type OrganizationContinuityPackageSummary = {
  id: string;
  policyType: string;
  status: OrganizationContinuityPackageStatus;
  packageCiphertext: string;
  createdAt: string;
  updatedAt: string;
};

export type OrganizationDeviceSessionStatus = 'active' | 'expired' | 'revoked';

export type OrganizationDeviceSessionSummary = {
  sessionId: string;
  memberId: string;
  memberEmail: string;
  memberRole: OrganizationRole;
  memberStatus: string;
  status: OrganizationDeviceSessionStatus;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string;
  deviceId: string;
  deviceLabel: string;
  deviceNumber: number | null;
  deviceLastSeenAt: string;
  deviceKeyRegisteredAt: string;
  stepUpAt: string;
  stepUpMethod: string;
};

export type OrganizationDeviceSessionStats = {
  total: number;
  active: number;
  expired: number;
  revoked: number;
  uniqueDevices: number;
  membersWithSessions: number;
};

export type OrganizationVaultKeyStateStatus = 'active' | 'rotation_required' | 'rotated' | 'archived';

export type OrganizationVaultKeyState = {
  vaultId: string;
  keyVersion: number;
  status: OrganizationVaultKeyStateStatus;
  createdAt: string;
  updatedAt: string;
  lastRotatedAt: string;
  rotationRequiredAt: string;
  rotatedByMemberId: string;
  rotationReason: string;
  grantKind: string;
  grantVersion: number;
  grantProvenanceDigest: string;
  grantProvenanceVersion: number;
  grantProvenanceIssuedAt: string;
  grantProvenanceMemberId: string;
  grantProvenanceEnvelopeKind: string;
  grantProvenanceGrantVersion: number;
  wrapHintKind: string;
  wrapHintVersion: number;
};

export type OrganizationKeyHierarchySnapshot = {
  organizationId: string;
  schemaVersion: number;
  updatedAt: string;
  itemEnvelope: {
    ciphertextVersion: number;
    ciphertextKind: string;
    wrapHintVersion: number;
    wrapHintKind: string;
  };
  envelopePolicy: {
    itemMinEnvelopeVersion: number;
    grantMinEnvelopeVersion: number;
    requireItemEnvelopeV3: boolean;
    requireGrantEnvelopeV3: boolean;
  };
  organizationRootKey: {
    keyVersion: number;
    status: OrganizationVaultKeyStateStatus;
    bootstrapKind: string;
    bootstrapVersion: number;
    keyHint: string;
    createdAt: string;
    lastRotatedAt: string;
    rotatedByMemberId: string;
    rotationReason: string;
  };
  vaultKeys: OrganizationVaultKeyState[];
};

export type OrganizationGroupWriteResult = {
  id: string;
  name: string;
  description: string;
  createdAt?: string;
  updatedAt?: string;
};

const ORG_INTEGRATION_PROVIDER_KEYS: OrganizationIntegrationProviderKey[] = [
  'splunk',
  'microsoftSentinel',
  'elastic',
  'datadog',
  'customWebhook',
  'auditExportApi',
];
const ORG_INTEGRATION_CORRELATION_ALLOWED_FIELDS = new Set([
  'actorId',
  'actorType',
  'resourceId',
  'resourceType',
  'workflowId',
  'traceId',
]);
const ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS = [
  'actorId',
  'resourceId',
  'resourceType',
  'workflowId',
  'traceId',
];
const ORG_INTEGRATION_CORRELATION_RECOMMENDED_FIELDS_BY_PROVIDER: Record<OrganizationIntegrationProviderKey, string[]> = {
  splunk: ['traceId', 'workflowId', 'resourceId', 'resourceType', 'actorId'],
  microsoftSentinel: ['traceId', 'resourceId', 'resourceType', 'actorId', 'actorType'],
  elastic: ['traceId', 'workflowId', 'actorId', 'resourceId', 'resourceType'],
  datadog: ['traceId', 'workflowId', 'resourceId', 'actorId'],
  customWebhook: ['actorId', 'resourceId', 'resourceType', 'workflowId', 'traceId'],
  auditExportApi: ['traceId', 'workflowId', 'resourceId', 'resourceType', 'actorId', 'actorType'],
};
const ORG_INTEGRATION_PROVIDER_DEFAULTS: Record<OrganizationIntegrationProviderKey, Pick<
  OrganizationIntegrationProviderState,
  'presetId' | 'transport' | 'authType' | 'timeoutMs' | 'batchSize' | 'payloadLimitKb'
>> = {
  splunk: {
    presetId: 'splunk_hec_cloud',
    transport: 'https_json',
    authType: 'splunk_hec',
    timeoutMs: 5000,
    batchSize: 100,
    payloadLimitKb: 512,
  },
  microsoftSentinel: {
    presetId: 'sentinel_log_analytics_dcr',
    transport: 'siem_ingest',
    authType: 'bearer',
    timeoutMs: 7000,
    batchSize: 250,
    payloadLimitKb: 1024,
  },
  elastic: {
    presetId: 'elastic_bulk',
    transport: 'https_ndjson',
    authType: 'api_key',
    timeoutMs: 5000,
    batchSize: 200,
    payloadLimitKb: 1024,
  },
  datadog: {
    presetId: 'datadog_events',
    transport: 'https_json',
    authType: 'api_key',
    timeoutMs: 5000,
    batchSize: 100,
    payloadLimitKb: 512,
  },
  customWebhook: {
    presetId: 'custom_webhook_json',
    transport: 'custom',
    authType: 'custom',
    timeoutMs: 5000,
    batchSize: 50,
    payloadLimitKb: 256,
  },
  auditExportApi: {
    presetId: 'audit_export_api_v1',
    transport: 'https_json',
    authType: 'bearer',
    timeoutMs: 5000,
    batchSize: 200,
    payloadLimitKb: 1024,
  },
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

function normalizeSlug(rawValue: string) {
  return String(rawValue || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function encodeBase64Utf8(value: string) {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function buildOrganizationGrantCiphertextEnvelopeV2(input: {
  organizationId: string;
  vaultId: string;
  memberId: string;
  grantVersion: number;
  provenance: OrganizationGrantProvenanceInput;
}) {
  const issuedAt = new Date().toISOString();
  return encodeBase64Utf8(JSON.stringify({
    v: 2,
    kind: 'organization-member-grant-envelope-v2',
    scope: 'organization-vault-grant',
    alg: 'AES-256-GCM',
    issuedAt,
    wrappedSharedVaultKeyHint: {
      mode: 'recipient-bound-wrap',
      encoding: 'base64-json',
    },
    provenance: {
      organizationId: input.organizationId,
      vaultId: input.vaultId,
      memberId: input.memberId,
      hierarchySchemaVersion: Math.max(1, toInt(input.provenance.hierarchySchemaVersion, 1)),
      organizationRootKeyVersion: Math.max(1, toInt(input.provenance.organizationRootKeyVersion, 1)),
      vaultKeyVersion: Math.max(1, toInt(input.provenance.vaultKeyVersion, 1)),
      grantVersion: Math.max(1, toInt(input.grantVersion, 1)),
      issuedByMemberId: String(input.provenance.issuedByMemberId || '').trim() || undefined,
      issuedAt,
    },
  }));
}

function decodeBase64Utf8(value: string) {
  if (!value) return '';
  try {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function toStrictBufferSource(bytes: Uint8Array) {
  const safe = new Uint8Array(bytes.byteLength);
  safe.set(bytes);
  return safe;
}

function hasWebCrypto() {
  return typeof globalThis !== 'undefined'
    && typeof globalThis.crypto?.getRandomValues === 'function'
    && typeof globalThis.crypto?.subtle !== 'undefined';
}

function randomBytes(length: number) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return toStrictBufferSource(bytes);
}

async function importAes256Key(rawKey: Uint8Array, usages: KeyUsage[]) {
  return crypto.subtle.importKey(
    'raw',
    toStrictBufferSource(rawKey),
    { name: 'AES-GCM', length: 256 },
    false,
    usages,
  );
}

async function sha256Base64(input: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', toStrictBufferSource(input));
  return bytesToBase64(new Uint8Array(digest));
}

async function encryptJsonEnvelope(input: {
  keyBytes: Uint8Array;
  payload: Record<string, unknown>;
  context: string;
}) {
  const iv = randomBytes(12);
  const aad = new TextEncoder().encode(`zerokey:org:v2:${input.context}`);
  const plaintext = new TextEncoder().encode(JSON.stringify(input.payload));
  const key = await importAes256Key(input.keyBytes, ['encrypt']);
  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toStrictBufferSource(iv),
      additionalData: toStrictBufferSource(aad),
      tagLength: 128,
    },
    key,
    toStrictBufferSource(plaintext),
  );
  return {
    v: 1,
    alg: 'AES-256-GCM',
    iv: bytesToBase64(iv),
    aad: bytesToBase64(aad),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
}

async function createOrganizationCryptoBootstrap(input: {
  name: string;
  slug: string;
  timezone: string;
  createdAt: string;
}) {
  const metadataFallback = encodeBase64Utf8(JSON.stringify({
    v: 1,
    name: input.name,
    timezone: input.timezone,
    createdAt: input.createdAt,
  }));
  const ownerGrantFallback = encodeBase64Utf8(JSON.stringify({
    v: 1,
    type: 'owner-bootstrap',
    createdAt: input.createdAt,
  }));
  const defaultVaultGrantFallback = encodeBase64Utf8(JSON.stringify({
    v: 1,
    grant: 'owner-default-vault',
    createdAt: input.createdAt,
  }));

  if (!hasWebCrypto()) {
    return {
      encryptedOrgMetadata: metadataFallback,
      ownerBootstrapGrantPackage: ownerGrantFallback,
      defaultVaultGrantCiphertext: defaultVaultGrantFallback,
      usedFallback: true,
    };
  }

  const organizationRootKey = randomBytes(32);
  const defaultVaultKey = randomBytes(32);
  const ownerGrantWrapKey = randomBytes(32);

  const metadataEnvelope = await encryptJsonEnvelope({
    keyBytes: organizationRootKey,
    context: 'organization-metadata',
    payload: {
      kind: 'organization-metadata',
      name: input.name,
      slug: input.slug,
      timezone: input.timezone,
      createdAt: input.createdAt,
    },
  });
  const wrappedOrganizationRootKeyEnvelope = await encryptJsonEnvelope({
    keyBytes: ownerGrantWrapKey,
    context: 'owner-bootstrap-ork-wrap',
    payload: {
      kind: 'organization-root-key',
      key: bytesToBase64(organizationRootKey),
      createdAt: input.createdAt,
    },
  });
  const wrappedDefaultVaultKeyEnvelope = await encryptJsonEnvelope({
    keyBytes: organizationRootKey,
    context: 'default-vault-svk-wrap',
    payload: {
      kind: 'shared-vault-key',
      key: bytesToBase64(defaultVaultKey),
      createdAt: input.createdAt,
    },
  });
  const ownerGrantKeyHash = await sha256Base64(ownerGrantWrapKey);

  return {
    encryptedOrgMetadata: encodeBase64Utf8(JSON.stringify({
      v: 1,
      kind: 'organization-metadata-envelope',
      createdAt: input.createdAt,
      envelope: metadataEnvelope,
    })),
    ownerBootstrapGrantPackage: encodeBase64Utf8(JSON.stringify({
      v: 1,
      kind: 'owner-bootstrap-grant',
      createdAt: input.createdAt,
      keyHint: ownerGrantKeyHash.slice(0, 24),
      wrappedOrganizationRootKey: wrappedOrganizationRootKeyEnvelope,
      scope: {
        role: 'owner',
      },
    })),
    defaultVaultGrantCiphertext: encodeBase64Utf8(JSON.stringify({
      v: 1,
      kind: 'default-vault-grant',
      createdAt: input.createdAt,
      wrappedSharedVaultKey: wrappedDefaultVaultKeyEnvelope,
      scope: {
        vault: 'default',
      },
    })),
    usedFallback: false,
  };
}

function toVaultEncryptedPayload(kind: 'name' | 'description', value: string) {
  return encodeBase64Utf8(JSON.stringify({
    v: 1,
    [kind]: value,
  }));
}

function extractEncryptedText(ciphertext: string, keys: string[]) {
  const decoded = decodeBase64Utf8(String(ciphertext || '').trim());
  if (!decoded) return '';
  try {
    const payload = JSON.parse(decoded) as Record<string, unknown>;
    for (const key of keys) {
      const value = payload[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  } catch {
    if (decoded.trim()) return decoded.trim();
  }
  return '';
}

const EMPTY_ORGANIZATION_ITEM_PAYLOAD: OrganizationItemPayload = {
  title: '',
  username: '',
  password: '',
  url: '',
  notes: '',
  totpSeed: '',
};

function fromItemCiphertextPayload(ciphertext: string): OrganizationItemPayload {
  const decoded = decodeBase64Utf8(String(ciphertext || '').trim());
  if (!decoded) return { ...EMPTY_ORGANIZATION_ITEM_PAYLOAD };
  try {
    const payload = JSON.parse(decoded) as Record<string, unknown>;
    // Versioned envelopes require their explicit reader, including unknown future formats.
    if (payload && typeof payload === 'object' && ('v' in payload || payload.scope === 'organization-item'
      || (typeof payload.kind === 'string' && payload.kind.includes('item-envelope')))) {
      return { ...EMPTY_ORGANIZATION_ITEM_PAYLOAD };
    }
    return {
      title: String(payload.title || payload.name || ''),
      username: String(payload.username || payload.user || ''),
      password: String(payload.password || payload.secret || ''),
      url: String(payload.url || payload.site || ''),
      notes: String(payload.notes || payload.note || ''),
      totpSeed: String(payload.totpSeed || payload.totp || ''),
    };
  } catch {
    return {
      ...EMPTY_ORGANIZATION_ITEM_PAYLOAD,
      notes: decoded,
    };
  }
}

function toStringOrEmpty(value: unknown) {
  return typeof value === 'string' ? value : '';
}

function toBoolean(value: unknown, fallback = false) {
  if (typeof value === 'boolean') return value;
  return fallback;
}

function toInt(value: unknown, fallback: number) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return parsed;
}

function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function toStringArray(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.map((entry: unknown) => String(entry || '').trim()).filter(Boolean);
}

function normalizeIntegrationCorrelationFields(value: unknown, fallback = ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS) {
  const source = toStringArray(value);
  const normalized = Array.from(
    new Set(
      source
        .map((entry) => String(entry || '').trim().slice(0, 64))
        .filter((entry) => ORG_INTEGRATION_CORRELATION_ALLOWED_FIELDS.has(entry)),
    ),
  ).slice(0, 12);
  if (normalized.length > 0) {
    return normalized;
  }
  return Array.from(
    new Set(
      (Array.isArray(fallback) ? fallback : ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS)
        .map((entry) => String(entry || '').trim().slice(0, 64))
        .filter((entry) => ORG_INTEGRATION_CORRELATION_ALLOWED_FIELDS.has(entry)),
    ),
  ).slice(0, 12);
}

function toStringArrayMap(value: unknown): Record<string, string[]> {
  const payload = toRecord(value);
  const mapped: Record<string, string[]> = {};
  Object.entries(payload).forEach(([key, entryValue]) => {
    const safeKey = toStringOrEmpty(key);
    if (!safeKey) return;
    const values = Array.from(new Set(toStringArray(entryValue))).slice(0, 20);
    if (values.length > 0) {
      mapped[safeKey] = values;
    }
  });
  return mapped;
}

function toStringMap(value: unknown): Record<string, string> {
  const payload = toRecord(value);
  const mapped: Record<string, string> = {};
  Object.entries(payload).forEach(([key, entryValue]) => {
    const safeKey = toStringOrEmpty(key);
    const safeValue = toStringOrEmpty(entryValue);
    if (!safeKey || !safeValue) return;
    mapped[safeKey] = safeValue;
  });
  return mapped;
}

function toIsoOrEmpty(value: unknown) {
  const safe = String(value || '').trim();
  if (!safe) return '';
  const date = new Date(safe);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString();
}

function toIntegrationProviderStatus(value: unknown): OrganizationIntegrationProviderStatus {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'connected' || safe === 'degraded') return safe;
  return 'not_connected';
}

function toIntegrationTransport(value: unknown): OrganizationIntegrationTransport {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'https_json' || safe === 'https_ndjson' || safe === 'siem_ingest') return safe;
  return 'custom';
}

function toIntegrationAuthType(value: unknown): OrganizationIntegrationAuthType {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'bearer' || safe === 'api_key' || safe === 'splunk_hec' || safe === 'custom') return safe;
  return 'none';
}

function toIntegrationSigningMode(value: unknown): OrganizationIntegrationSigningMode {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'hmac_sha256') return safe;
  return 'none';
}

function toIntegrationDeliveryStatus(value: unknown): OrganizationIntegrationDeliveryStatus {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'queued' || safe === 'delivered' || safe === 'replayed') return safe;
  return 'failed';
}

function toServiceAccountKeyStatus(value: unknown): OrganizationIntegrationSettings['serviceAccountKeyStatus'] {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'expired' || safe === 'expiring_soon') return safe;
  return 'healthy';
}

function toContinuityPackageStatus(value: unknown): OrganizationContinuityPackageStatus {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'pending' || safe === 'disabled' || safe === 'archived') return safe;
  return 'active';
}

function toOrganizationDeviceSessionStatus(value: unknown): OrganizationDeviceSessionStatus {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'expired' || safe === 'revoked') return safe;
  return 'active';
}

function toOrganizationVaultKeyStateStatus(value: unknown): OrganizationVaultKeyStateStatus {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'rotation_required' || safe === 'rotated' || safe === 'archived') return safe;
  return 'active';
}

function toVaultGovernanceSensitivity(value: unknown): OrganizationVaultGovernanceSensitivity {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'sensitive' || safe === 'critical') return safe;
  return 'standard';
}

function toVaultGovernanceToggleMode(value: unknown): OrganizationVaultGovernanceToggleMode {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'required' || safe === 'not_required') return safe;
  return 'inherit';
}

function toVaultAccessApprovalMode(value: unknown): OrganizationVaultAccessApprovalMode {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'standard' || safe === 'require_approval' || safe === 'require_owner') return safe;
  return 'inherit';
}

function toEffectiveVaultAccessApprovalMode(
  value: unknown,
  fallback: OrganizationEffectiveVaultAccessApprovalMode = 'standard',
): OrganizationEffectiveVaultAccessApprovalMode {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'require_approval' || safe === 'require_owner' || safe === 'standard') return safe;
  return fallback;
}

function toPolicyEngineScopeType(value: unknown): OrganizationPolicyEngineScopeType {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'role' || safe === 'group' || safe === 'vault') return safe;
  return 'organization';
}

function toPolicyEngineOperator(value: unknown): OrganizationPolicyEngineOperator {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'neq' || safe === 'in' || safe === 'not_in' || safe === 'contains' || safe === 'gt' || safe === 'lt') return safe;
  return 'eq';
}

function toPolicyEngineConditionField(value: unknown): OrganizationPolicyEngineConditionField {
  const safe = String(value || '').trim().toLowerCase();
  if (
    safe === 'member_status'
    || safe === 'group_id'
    || safe === 'vault_id'
    || safe === 'vault_sensitivity'
    || safe === 'action_type'
    || safe === 'risk_level'
    || safe === 'device_trust'
    || safe === 'session_age_minutes'
    || safe === 'geo_trust'
  ) {
    return safe as OrganizationPolicyEngineConditionField;
  }
  return 'member_role';
}

function toPolicyEngineActionType(value: unknown): OrganizationPolicyEngineActionType {
  const safe = String(value || '').trim().toLowerCase();
  if (
    safe === 'require_approval'
    || safe === 'block_action'
    || safe === 'limit_export'
    || safe === 'restrict_copy'
    || safe === 'restrict_reveal'
    || safe === 'session_reauth'
    || safe === 'flag_risk'
  ) {
    return safe as OrganizationPolicyEngineActionType;
  }
  return 'require_step_up';
}

function toProvisioningEventStatus(value: unknown): OrganizationProvisioningEventStatus {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'failed' || safe === 'warning' || safe === 'info') return safe;
  return 'success';
}

function toProvisioningEventProvider(value: unknown): OrganizationProvisioningEventProvider {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'sso' || safe === 'scim' || safe === 'directory' || safe === 'domain' || safe === 'provisioning') {
    return safe;
  }
  return 'identity';
}

function toApprovalRiskLevel(value: unknown): OrganizationApprovalRiskLevel {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'low' || safe === 'high' || safe === 'critical') return safe;
  return 'medium';
}

function toApprovalDecisionStatus(value: unknown): OrganizationApprovalQueueEntry['status'] {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'ready' || safe === 'denied' || safe === 'escalated' || safe === 'pending_owner') return safe;
  return 'pending';
}

function toReportTypeExtended(value: unknown): OrganizationReportTypeExtended {
  const safe = String(value || '').trim().toLowerCase();
  if (
    safe === 'member_access'
    || safe === 'vault_access'
    || safe === 'sensitive_actions'
    || safe === 'mfa_compliance'
    || safe === 'offboarding_impact'
    || safe === 'audit_events'
    || safe === 'policy_compliance'
  ) {
    return safe as OrganizationReportTypeExtended;
  }
  return 'admin_activity';
}

function toComplianceFramework(value: unknown): OrganizationReportComplianceFramework {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'soc2' || safe === 'iso27001' || safe === 'hipaa' || safe === 'pci_dss' || safe === 'gdpr') return safe;
  return 'custom';
}

function toComplianceControlMappingStatus(value: unknown): OrganizationReportComplianceControlMappingStatus {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'mapped' || safe === 'needs_review' || safe === 'approved' || safe === 'attested') return safe;
  return 'draft';
}

function toComplianceAttestationStatus(value: unknown): OrganizationReportComplianceAttestationStatus {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'approved' || safe === 'rejected') return safe;
  return 'pending_review';
}

function toComplianceAttestationDecision(value: unknown): OrganizationReportComplianceAttestationDecision {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'reject') return 'reject';
  return 'approve';
}

function toRoleOrAll(value: unknown, fallback: OrganizationRole = 'owner'): OrganizationRole | 'all' {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'all') return 'all';
  if (safe === 'owner' || safe === 'admin' || safe === 'manager' || safe === 'member' || safe === 'guest' || safe === 'auditor') {
    return safe;
  }
  return fallback;
}

function toRole(value: unknown, fallback: OrganizationRole = 'member'): OrganizationRole {
  const safe = String(value || '').trim().toLowerCase();
  if (safe === 'owner' || safe === 'admin' || safe === 'manager' || safe === 'member' || safe === 'guest' || safe === 'auditor') {
    return safe;
  }
  return fallback;
}

function normalizeApprovalMatrixEntryPayload(payload: Record<string, unknown>): OrganizationApprovalConfigMatrixEntry {
  const roleRows = Array.isArray(payload.allowedRoles) ? payload.allowedRoles : [];
  const allowedRoles = roleRows
    .map((entry) => String(entry || '').trim().toLowerCase())
    .filter((entry): entry is OrganizationRole => entry === 'owner' || entry === 'admin' || entry === 'manager' || entry === 'member' || entry === 'guest' || entry === 'auditor');
  return {
    id: toStringOrEmpty(payload.id),
    label: toStringOrEmpty(payload.label),
    riskLevel: toApprovalRiskLevel(payload.riskLevel),
    requiredApprovals: Math.max(1, Math.min(5, toInt(payload.requiredApprovals, 1))),
    allowedRoles: Array.from(new Set(allowedRoles)),
    escalateAfterMinutes: Math.max(5, Math.min(43200, toInt(payload.escalateAfterMinutes, 240))),
    requireOwner: toBoolean(payload.requireOwner, false),
  };
}

function normalizeReportTemplatePayload(payload: Record<string, unknown>): OrganizationReportTemplate {
  const roleFilterRaw = String(payload.roleFilter || '').trim().toLowerCase();
  const roleFilter: OrganizationRole | 'all' = roleFilterRaw === 'all'
    ? 'all'
    : (roleFilterRaw === 'owner' || roleFilterRaw === 'admin' || roleFilterRaw === 'manager' || roleFilterRaw === 'member' || roleFilterRaw === 'guest' || roleFilterRaw === 'auditor'
      ? roleFilterRaw
      : 'all');
  return {
    id: toStringOrEmpty(payload.id),
    name: toStringOrEmpty(payload.name),
    description: toStringOrEmpty(payload.description),
    type: toReportTypeExtended(payload.type),
    rangeDays: Math.max(1, Math.min(3650, toInt(payload.rangeDays, 30))),
    roleFilter,
    actionFilter: toStringOrEmpty(payload.actionFilter),
    targetTypeFilter: toStringOrEmpty(payload.targetTypeFilter),
    enabled: toBoolean(payload.enabled, true),
    createdAt: toIsoOrEmpty(payload.createdAt),
    updatedAt: toIsoOrEmpty(payload.updatedAt),
  };
}

function normalizeReportSchedulePayload(payload: Record<string, unknown>): OrganizationReportSchedule {
  const frequencyRaw = String(payload.frequency || '').trim().toLowerCase();
  const frequency: OrganizationReportSchedule['frequency'] = frequencyRaw === 'daily' || frequencyRaw === 'monthly' ? frequencyRaw : 'weekly';
  const emailRows = Array.isArray(payload.emails) ? payload.emails : [];
  return {
    id: toStringOrEmpty(payload.id),
    name: toStringOrEmpty(payload.name),
    templateId: toStringOrEmpty(payload.templateId),
    type: toReportTypeExtended(payload.type),
    frequency,
    timeOfDayUtc: toStringOrEmpty(payload.timeOfDayUtc),
    dayOfWeek: Math.max(0, Math.min(6, toInt(payload.dayOfWeek, 1))),
    dayOfMonth: Math.max(1, Math.min(28, toInt(payload.dayOfMonth, 1))),
    emails: emailRows.map((entry) => String(entry || '').trim()).filter(Boolean),
    enabled: toBoolean(payload.enabled, true),
    lastRunAt: toIsoOrEmpty(payload.lastRunAt),
    lastStatus: toStringOrEmpty(payload.lastStatus),
    createdAt: toIsoOrEmpty(payload.createdAt),
    updatedAt: toIsoOrEmpty(payload.updatedAt),
  };
}

function normalizeReportComplianceControlMappingPayload(payload: Record<string, unknown>): OrganizationReportComplianceControlMapping {
  const reportTypeRows = Array.isArray(payload.reportTypes) ? payload.reportTypes : [];
  const tags = Array.isArray(payload.tags) ? payload.tags : [];
  const linkedTemplateIds = Array.isArray(payload.linkedTemplateIds) ? payload.linkedTemplateIds : [];
  const linkedScheduleIds = Array.isArray(payload.linkedScheduleIds) ? payload.linkedScheduleIds : [];
  const linkedEvidencePackIds = Array.isArray(payload.linkedEvidencePackIds) ? payload.linkedEvidencePackIds : [];
  return {
    id: toStringOrEmpty(payload.id),
    framework: toComplianceFramework(payload.framework),
    controlId: toStringOrEmpty(payload.controlId),
    controlTitle: toStringOrEmpty(payload.controlTitle),
    description: toStringOrEmpty(payload.description),
    reportTypes: reportTypeRows.map((entry) => toReportTypeExtended(entry)),
    ownerRole: toRoleOrAll(payload.ownerRole, 'owner'),
    status: toComplianceControlMappingStatus(payload.status),
    reviewIntervalDays: Math.max(1, Math.min(730, toInt(payload.reviewIntervalDays, 90))),
    lastReviewedAt: toIsoOrEmpty(payload.lastReviewedAt),
    tags: tags.map((entry) => String(entry || '').trim()).filter(Boolean),
    linkedTemplateIds: linkedTemplateIds.map((entry) => String(entry || '').trim()).filter(Boolean),
    linkedScheduleIds: linkedScheduleIds.map((entry) => String(entry || '').trim()).filter(Boolean),
    linkedEvidencePackIds: linkedEvidencePackIds.map((entry) => String(entry || '').trim()).filter(Boolean),
    createdAt: toIsoOrEmpty(payload.createdAt),
    updatedAt: toIsoOrEmpty(payload.updatedAt),
  };
}

function normalizeReportComplianceReviewWorkflowPayload(payload: Record<string, unknown>): OrganizationReportComplianceReviewWorkflow {
  return {
    enabled: toBoolean(payload.enabled, true),
    autoCreateFromEvidencePacks: toBoolean(payload.autoCreateFromEvidencePacks, true),
    requireOwnerApproval: toBoolean(payload.requireOwnerApproval, false),
    minReviewerApprovals: Math.max(1, Math.min(5, toInt(payload.minReviewerApprovals, 1))),
    maxOpenAttestations: Math.max(1, Math.min(800, toInt(payload.maxOpenAttestations, 250))),
    updatedAt: toIsoOrEmpty(payload.updatedAt),
    updatedByMemberId: toStringOrEmpty(payload.updatedByMemberId),
  };
}

function normalizeReportComplianceAttestationReviewPayload(payload: Record<string, unknown>): OrganizationReportComplianceAttestationReview {
  return {
    actorMemberId: toStringOrEmpty(payload.actorMemberId),
    actorRole: toRole(payload.actorRole, 'member'),
    decision: toComplianceAttestationDecision(payload.decision),
    reason: toStringOrEmpty(payload.reason),
    decidedAt: toIsoOrEmpty(payload.decidedAt),
  };
}

function normalizeReportComplianceAttestationPayload(payload: Record<string, unknown>): OrganizationReportComplianceAttestation {
  const reviews = Array.isArray(payload.reviews) ? payload.reviews : [];
  return {
    id: toStringOrEmpty(payload.id),
    mappingId: toStringOrEmpty(payload.mappingId),
    framework: toComplianceFramework(payload.framework),
    controlId: toStringOrEmpty(payload.controlId),
    controlTitle: toStringOrEmpty(payload.controlTitle),
    reportType: toReportTypeExtended(payload.reportType),
    evidencePackId: toStringOrEmpty(payload.evidencePackId),
    evidencePackDigest: toStringOrEmpty(payload.evidencePackDigest),
    status: toComplianceAttestationStatus(payload.status),
    requiredApprovals: Math.max(1, Math.min(5, toInt(payload.requiredApprovals, 1))),
    approvalCount: Math.max(0, toInt(payload.approvalCount, 0)),
    ownerApprovalCaptured: toBoolean(payload.ownerApprovalCaptured, false),
    summary: toStringOrEmpty(payload.summary),
    reviews: reviews.map((entry) => normalizeReportComplianceAttestationReviewPayload(toRecord(entry))),
    createdByMemberId: toStringOrEmpty(payload.createdByMemberId),
    decidedByMemberId: toStringOrEmpty(payload.decidedByMemberId),
    decisionReason: toStringOrEmpty(payload.decisionReason),
    decidedAt: toIsoOrEmpty(payload.decidedAt),
    createdAt: toIsoOrEmpty(payload.createdAt),
    updatedAt: toIsoOrEmpty(payload.updatedAt),
  };
}

function normalizeReportComplianceStatsPayload(payload: Record<string, unknown>): OrganizationReportComplianceStats {
  return {
    controlMappingCount: Math.max(0, toInt(payload.controlMappingCount, 0)),
    mappedControlCount: Math.max(0, toInt(payload.mappedControlCount, 0)),
    attestationCount: Math.max(0, toInt(payload.attestationCount, 0)),
    pendingReviewCount: Math.max(0, toInt(payload.pendingReviewCount, 0)),
    approvedCount: Math.max(0, toInt(payload.approvedCount, 0)),
    rejectedCount: Math.max(0, toInt(payload.rejectedCount, 0)),
    attestedControlCount: Math.max(0, toInt(payload.attestedControlCount, 0)),
  };
}

function normalizePolicyEngineRulePayload(payload: Record<string, unknown>): OrganizationPolicyEngineRule {
  const scopePayload = toRecord(payload.scope);
  const conditionRows = Array.isArray(payload.conditions) ? payload.conditions : [];
  const actionRows = Array.isArray(payload.actions) ? payload.actions : [];
  return {
    id: toStringOrEmpty(payload.id),
    name: toStringOrEmpty(payload.name),
    description: toStringOrEmpty(payload.description),
    enabled: toBoolean(payload.enabled, true),
    priority: Math.max(1, Math.min(1000, toInt(payload.priority, 1))),
    scope: {
      scopeType: toPolicyEngineScopeType(scopePayload.scopeType),
      scopeId: toStringOrEmpty(scopePayload.scopeId),
    },
    conditions: conditionRows.map((row) => {
      const condition = toRecord(row);
      return {
        field: toPolicyEngineConditionField(condition.field),
        operator: toPolicyEngineOperator(condition.operator),
        value: toStringOrEmpty(condition.value),
      } as OrganizationPolicyEngineCondition;
    }),
    actions: actionRows.map((row) => {
      const action = toRecord(row);
      return {
        type: toPolicyEngineActionType(action.type),
        value: toStringOrEmpty(action.value),
      } as OrganizationPolicyEngineAction;
    }),
    createdAt: toIsoOrEmpty(payload.createdAt),
    updatedAt: toIsoOrEmpty(payload.updatedAt),
  };
}

function normalizeOrganizationKeyHierarchyPayload(payload: Record<string, unknown>): OrganizationKeyHierarchySnapshot {
  const itemEnvelopePayload = toRecord(payload.itemEnvelope);
  const envelopePolicyPayload = toRecord(payload.envelopePolicy);
  const organizationRootKeyPayload = toRecord(payload.organizationRootKey);
  const vaultKeyRows = Array.isArray(payload.vaultKeys) ? payload.vaultKeys : [];
  return {
    organizationId: toStringOrEmpty(payload.organizationId),
    schemaVersion: Math.max(1, toInt(payload.schemaVersion, 1)),
    updatedAt: toIsoOrEmpty(payload.updatedAt),
    itemEnvelope: {
      ciphertextVersion: Math.max(1, toInt(itemEnvelopePayload.ciphertextVersion, 2)),
      ciphertextKind: toStringOrEmpty(itemEnvelopePayload.ciphertextKind),
      wrapHintVersion: Math.max(1, toInt(itemEnvelopePayload.wrapHintVersion, 2)),
      wrapHintKind: toStringOrEmpty(itemEnvelopePayload.wrapHintKind),
    },
    envelopePolicy: {
      itemMinEnvelopeVersion: Math.max(2, toInt(envelopePolicyPayload.itemMinEnvelopeVersion, 2)),
      grantMinEnvelopeVersion: Math.max(2, toInt(envelopePolicyPayload.grantMinEnvelopeVersion, 2)),
      requireItemEnvelopeV3: toBoolean(
        envelopePolicyPayload.requireItemEnvelopeV3,
        Math.max(2, toInt(envelopePolicyPayload.itemMinEnvelopeVersion, 2)) >= 3,
      ),
      requireGrantEnvelopeV3: toBoolean(
        envelopePolicyPayload.requireGrantEnvelopeV3,
        Math.max(2, toInt(envelopePolicyPayload.grantMinEnvelopeVersion, 2)) >= 3,
      ),
    },
    organizationRootKey: {
      keyVersion: Math.max(1, toInt(organizationRootKeyPayload.keyVersion, 1)),
      status: toOrganizationVaultKeyStateStatus(organizationRootKeyPayload.status),
      bootstrapKind: toStringOrEmpty(organizationRootKeyPayload.bootstrapKind),
      bootstrapVersion: Math.max(1, toInt(organizationRootKeyPayload.bootstrapVersion, 1)),
      keyHint: toStringOrEmpty(organizationRootKeyPayload.keyHint),
      createdAt: toIsoOrEmpty(organizationRootKeyPayload.createdAt),
      lastRotatedAt: toIsoOrEmpty(organizationRootKeyPayload.lastRotatedAt),
      rotatedByMemberId: toStringOrEmpty(organizationRootKeyPayload.rotatedByMemberId),
      rotationReason: toStringOrEmpty(organizationRootKeyPayload.rotationReason),
    },
    vaultKeys: vaultKeyRows.map((row) => {
      const payloadRow = toRecord(row);
      return {
        vaultId: toStringOrEmpty(payloadRow.vaultId),
        keyVersion: Math.max(1, toInt(payloadRow.keyVersion, 1)),
        status: toOrganizationVaultKeyStateStatus(payloadRow.status),
        createdAt: toIsoOrEmpty(payloadRow.createdAt),
        updatedAt: toIsoOrEmpty(payloadRow.updatedAt),
        lastRotatedAt: toIsoOrEmpty(payloadRow.lastRotatedAt),
        rotationRequiredAt: toIsoOrEmpty(payloadRow.rotationRequiredAt),
        rotatedByMemberId: toStringOrEmpty(payloadRow.rotatedByMemberId),
        rotationReason: toStringOrEmpty(payloadRow.rotationReason),
        grantKind: toStringOrEmpty(payloadRow.grantKind),
        grantVersion: Math.max(1, toInt(payloadRow.grantVersion, 1)),
        grantProvenanceDigest: toStringOrEmpty(payloadRow.grantProvenanceDigest),
        grantProvenanceVersion: Math.max(1, toInt(payloadRow.grantProvenanceVersion, 2)),
        grantProvenanceIssuedAt: toIsoOrEmpty(payloadRow.grantProvenanceIssuedAt),
        grantProvenanceMemberId: toStringOrEmpty(payloadRow.grantProvenanceMemberId),
        grantProvenanceEnvelopeKind: toStringOrEmpty(payloadRow.grantProvenanceEnvelopeKind),
        grantProvenanceGrantVersion: Math.max(1, toInt(payloadRow.grantProvenanceGrantVersion, toInt(payloadRow.grantVersion, 1))),
        wrapHintKind: toStringOrEmpty(payloadRow.wrapHintKind),
        wrapHintVersion: Math.max(1, toInt(payloadRow.wrapHintVersion, 2)),
      } as OrganizationVaultKeyState;
    }).filter((entry) => Boolean(entry.vaultId)),
  };
}

export function getApiErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError(error)) {
    const message = String(error.response?.data?.error || '').trim();
    if (message) return message;
    if (error.message) return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export async function listOrganizations(): Promise<OrganizationSummary[]> {
  const response = await axios.get(apiUrl('/api/orgs'), getAuthConfigOrThrow());
  const rows: unknown = response.data?.organizations;
  if (!Array.isArray(rows) || rows.some(row => !toStringOrEmpty(toRecord(row).id))) {
    throw new Error('The organization list could not be read. Please try again.');
  }
  return rows.map((row: Record<string, unknown>) => ({
    id: toStringOrEmpty(row.id),
    name: toStringOrEmpty(row.name),
    slug: toStringOrEmpty(row.slug),
    status: toStringOrEmpty(row.status),
    role: (toStringOrEmpty(row.role) || 'member') as OrganizationRole,
    memberId: toStringOrEmpty(row.memberId),
    memberStatus: toStringOrEmpty(row.memberStatus),
    delegatedPersonas: toStringArray(row.delegatedPersonas).slice(0, 6),
    adminCapabilities: toStringArray(row.adminCapabilities).slice(0, 40),
    adminCapabilitySources: toStringArrayMap(row.adminCapabilitySources),
    createdAt: toStringOrEmpty(row.createdAt),
    updatedAt: toStringOrEmpty(row.updatedAt),
  }));
}

export async function createOrganizationWorkspace(
  input: OrganizationCreateInput,
): Promise<OrganizationCreateResult> {
  const name = String(input.name || '').trim();
  const slug = normalizeSlug(input.slug || name);
  if (!name) {
    throw new Error('Organization name is required.');
  }
  if (!slug || slug.length < 3) {
    throw new Error('Organization slug must be at least 3 characters.');
  }

  const timezone = String(input.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const now = new Date().toISOString();

  const bootstrapCrypto = await createOrganizationCryptoBootstrap({
    name,
    slug,
    timezone,
    createdAt: now,
  });
  const encryptedOrgMetadata = bootstrapCrypto.encryptedOrgMetadata;
  const ownerBootstrapGrantPackage = bootstrapCrypto.ownerBootstrapGrantPackage;
  const defaultVaultName = encodeBase64Utf8(JSON.stringify({
    v: 1,
    name: 'General Shared Vault',
  }));
  const defaultVaultDescription = encodeBase64Utf8(JSON.stringify({
    v: 1,
    description: 'Default organization vault',
  }));
  const defaultVaultGrantCiphertext = bootstrapCrypto.defaultVaultGrantCiphertext;

  const response = await axios.post(
    apiUrl('/api/orgs'),
    {
      name,
      slug,
      initialSettings: {
        timezone,
      },
      encryptedOrgMetadata,
      ownerBootstrapGrantPackage,
      defaultVaultBootstrap: {
        nameEncrypted: defaultVaultName,
        descriptionEncrypted: defaultVaultDescription,
        grantCiphertext: defaultVaultGrantCiphertext,
        grantVersion: 1,
      },
    },
    getAuthConfigOrThrow(),
  );

  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    ownerMemberId: toStringOrEmpty(response.data?.ownerMemberId),
    defaultVaultId: toStringOrEmpty(response.data?.defaultVaultId),
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function deleteOrganizationWorkspace(
  organizationId: string,
): Promise<{ organizationId: string; status: string }> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.delete(
    apiUrl(`/api/orgs/${safeOrgId}`),
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId) || safeOrgId,
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function listOrganizationVaults(organizationId: string): Promise<OrganizationVaultSummary[]> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) return [];
  const response = await axios.get(apiUrl(`/api/orgs/${safeOrgId}/vaults`), getAuthConfigOrThrow());
  if (!Array.isArray(response.data?.vaults)) throw new Error('Shared vault data is unavailable.');
  const rows = Array.isArray(response.data?.vaults) ? response.data.vaults : [];
  return rows.map((row: Record<string, unknown>) => {
    const nameEncrypted = toStringOrEmpty(row.nameEncrypted);
    const descriptionEncrypted = toStringOrEmpty(row.descriptionEncrypted);
    const departmentTagEncrypted = toStringOrEmpty(row.departmentTagEncrypted);
    const permissions = (row.permissions || {}) as Record<string, unknown>;
    const name = extractEncryptedText(nameEncrypted, ['name', 'vaultName', 'title']) || `vault-${toStringOrEmpty(row.id).slice(0, 8) || 'unknown'}`;
    const description = extractEncryptedText(descriptionEncrypted, ['description', 'desc', 'details']);
    const departmentTag = extractEncryptedText(departmentTagEncrypted, ['departmentTag', 'department', 'tag', 'functionTag']);
    return {
      id: toStringOrEmpty(row.id),
      name,
      description,
      departmentTag,
      nameEncrypted,
      descriptionEncrypted,
      departmentTagEncrypted,
      status: toStringOrEmpty(row.status),
      permissions: {
        canRead: toBoolean(permissions.canRead),
        canWrite: toBoolean(permissions.canWrite),
        canManage: toBoolean(permissions.canManage),
        canExport: toBoolean(permissions.canExport),
      },
      archivedAt: toStringOrEmpty(row.archivedAt),
      createdAt: toStringOrEmpty(row.createdAt),
      updatedAt: toStringOrEmpty(row.updatedAt),
    };
  }).filter((vault: OrganizationVaultSummary) => Boolean(vault.id));
}

export async function createOrganizationVault(
  organizationId: string,
  input: {
    name: string;
    description?: string;
    departmentTag?: string;
  },
): Promise<OrganizationVaultWriteResult> {
  const safeOrgId = String(organizationId || '').trim();
  const name = String(input.name || '').trim();
  const description = String(input.description || '').trim();
  const departmentTag = String(input.departmentTag || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  if (!name) {
    throw new Error('Vault name is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/vaults`),
    {
      nameEncrypted: toVaultEncryptedPayload('name', name),
      descriptionEncrypted: description ? toVaultEncryptedPayload('description', description) : undefined,
      departmentTagEncrypted: departmentTag ? encodeBase64Utf8(JSON.stringify({ v: 1, departmentTag })) : undefined,
    },
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    nameEncrypted: toStringOrEmpty(response.data?.nameEncrypted),
    descriptionEncrypted: toStringOrEmpty(response.data?.descriptionEncrypted),
    departmentTagEncrypted: toStringOrEmpty(response.data?.departmentTagEncrypted),
    status: toStringOrEmpty(response.data?.status),
    archivedAt: toStringOrEmpty(response.data?.archivedAt),
    createdAt: toStringOrEmpty(response.data?.createdAt) || undefined,
    updatedAt: toStringOrEmpty(response.data?.updatedAt) || undefined,
  };
}

export async function updateOrganizationVault(
  organizationId: string,
  vaultId: string,
  input: {
    name?: string;
    description?: string;
    departmentTag?: string;
    status?: 'active' | 'archived';
  },
): Promise<OrganizationVaultWriteResult> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  if (!safeOrgId || !safeVaultId) {
    throw new Error('Organization id and vault id are required.');
  }
  const payload: Record<string, unknown> = {};
  if (typeof input.name !== 'undefined') {
    const name = String(input.name || '').trim();
    if (!name) throw new Error('Vault name is required.');
    payload.nameEncrypted = toVaultEncryptedPayload('name', name);
  }
  if (typeof input.description !== 'undefined') {
    const description = String(input.description || '').trim();
    payload.descriptionEncrypted = description ? toVaultEncryptedPayload('description', description) : null;
  }
  if (typeof input.departmentTag !== 'undefined') {
    const departmentTag = String(input.departmentTag || '').trim();
    payload.departmentTagEncrypted = departmentTag
      ? encodeBase64Utf8(JSON.stringify({ v: 1, departmentTag }))
      : null;
  }
  if (typeof input.status !== 'undefined') {
    payload.status = input.status;
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}`),
    payload,
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    nameEncrypted: toStringOrEmpty(response.data?.nameEncrypted),
    descriptionEncrypted: toStringOrEmpty(response.data?.descriptionEncrypted),
    departmentTagEncrypted: toStringOrEmpty(response.data?.departmentTagEncrypted),
    status: toStringOrEmpty(response.data?.status),
    archivedAt: toStringOrEmpty(response.data?.archivedAt),
    updatedAt: toStringOrEmpty(response.data?.updatedAt) || undefined,
  };
}

export async function listOrganizationVaultPermissions(
  organizationId: string,
  vaultId: string,
): Promise<OrganizationVaultPermissionEntry[]> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  if (!safeOrgId || !safeVaultId) return [];
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}/permissions`),
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.permissions) ? response.data.permissions : [];
  return rows.map((row: Record<string, unknown>) => {
    const subject = toRecord(row.subject);
    const subjectKind = toStringOrEmpty(subject.kind);
    const mappedSubject = subjectKind === 'member'
      ? {
        kind: 'member' as const,
        memberId: toStringOrEmpty(subject.memberId),
        userId: toStringOrEmpty(subject.userId),
        role: (toStringOrEmpty(subject.role) || 'member') as OrganizationRole,
        status: toStringOrEmpty(subject.status),
        email: toStringOrEmpty(subject.email),
      }
      : subjectKind === 'group'
        ? {
          kind: 'group' as const,
          id: toStringOrEmpty(subject.id),
          name: toStringOrEmpty(subject.name),
          description: toStringOrEmpty(subject.description),
        }
        : null;
    const subjectLabel = mappedSubject?.kind === 'member'
      ? (mappedSubject.email || mappedSubject.userId || mappedSubject.memberId)
      : mappedSubject?.kind === 'group'
        ? (mappedSubject.name || mappedSubject.id)
        : `${toStringOrEmpty(row.subjectType)}:${toStringOrEmpty(row.subjectId)}`;
    return {
      id: toStringOrEmpty(row.id),
      subjectType: (toStringOrEmpty(row.subjectType) || 'member') as OrganizationVaultPermissionSubjectType,
      subjectId: toStringOrEmpty(row.subjectId),
      canRead: toBoolean(row.canRead, false),
      canWrite: toBoolean(row.canWrite, false),
      canManage: toBoolean(row.canManage, false),
      canExport: toBoolean(row.canExport, false),
      subjectLabel,
      subject: mappedSubject,
      createdAt: toStringOrEmpty(row.createdAt),
      updatedAt: toStringOrEmpty(row.updatedAt),
    };
  }).filter((entry: OrganizationVaultPermissionEntry) => Boolean(entry.id));
}

export async function upsertOrganizationVaultPermission(
  organizationId: string,
  vaultId: string,
  input: {
    subjectType: OrganizationVaultPermissionSubjectType;
    subjectId: string;
    canRead: boolean;
    canWrite: boolean;
    canManage: boolean;
    canExport: boolean;
  },
): Promise<OrganizationVaultPermissionEntry> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  const safeSubjectId = String(input.subjectId || '').trim();
  if (!safeOrgId || !safeVaultId || !safeSubjectId) {
    throw new Error('Organization id, vault id, and subject id are required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}/permissions`),
    {
      subjectType: input.subjectType,
      subjectId: safeSubjectId,
      canRead: toBoolean(input.canRead, true),
      canWrite: toBoolean(input.canWrite, false),
      canManage: toBoolean(input.canManage, false),
      canExport: toBoolean(input.canExport, false),
    },
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    subjectType: (toStringOrEmpty(response.data?.subjectType) || 'member') as OrganizationVaultPermissionSubjectType,
    subjectId: toStringOrEmpty(response.data?.subjectId),
    canRead: toBoolean(response.data?.canRead, false),
    canWrite: toBoolean(response.data?.canWrite, false),
    canManage: toBoolean(response.data?.canManage, false),
    canExport: toBoolean(response.data?.canExport, false),
    subjectLabel: `${toStringOrEmpty(response.data?.subjectType)}:${toStringOrEmpty(response.data?.subjectId)}`,
    subject: null,
    createdAt: '',
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function removeOrganizationVaultPermission(
  organizationId: string,
  vaultId: string,
  subjectType: OrganizationVaultPermissionSubjectType,
  subjectId: string,
): Promise<{ vaultId: string; subjectType: OrganizationVaultPermissionSubjectType; subjectId: string; status: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  const safeSubjectId = String(subjectId || '').trim();
  if (!safeOrgId || !safeVaultId || !safeSubjectId) {
    throw new Error('Organization id, vault id, and subject id are required.');
  }
  const response = await axios.delete(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}/permissions/${subjectType}/${safeSubjectId}`),
    getAuthConfigOrThrow(),
  );
  return {
    vaultId: toStringOrEmpty(response.data?.vaultId),
    subjectType: (toStringOrEmpty(response.data?.subjectType) || subjectType) as OrganizationVaultPermissionSubjectType,
    subjectId: toStringOrEmpty(response.data?.subjectId),
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function listOrganizationVaultItems(
  organizationId: string,
  vaultId: string,
  options?: { includeDeleted?: boolean; signal?: AbortSignal },
): Promise<OrganizationItemSummary[]> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  if (!safeOrgId || !safeVaultId) return [];
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}/items`),
    {
      ...getAuthConfigOrThrow(),
      params: options?.includeDeleted ? { includeDeleted: 'true' } : undefined,
      signal: options?.signal,
    },
  );
  const rows = Array.isArray(response.data?.items) ? response.data.items : [];
  return rows.map((row: Record<string, unknown>) => {
    const ciphertext = toStringOrEmpty(row.ciphertext);
    return {
      id: toStringOrEmpty(row.id),
      vaultId: toStringOrEmpty(row.vaultId) || safeVaultId,
      type: toStringOrEmpty(row.type) || 'login',
      ciphertext,
      wrappedItemKey: toStringOrEmpty(row.wrappedItemKey),
      itemVersion: toInt(row.itemVersion, 1),
      createdByMemberId: toStringOrEmpty(row.createdByMemberId),
      updatedByMemberId: toStringOrEmpty(row.updatedByMemberId),
      createdAt: toStringOrEmpty(row.createdAt),
      updatedAt: toStringOrEmpty(row.updatedAt),
      deletedAt: toStringOrEmpty(row.deletedAt),
      payload: fromItemCiphertextPayload(ciphertext),
    };
  }).filter((item: OrganizationItemSummary) => Boolean(item.id));
}

export async function createOrganizationVaultItem(
  organizationId: string,
  vaultId: string,
  input: {
    type: OrganizationItemType;
    ciphertext?: string;
    wrappedItemKey?: string;
  },
): Promise<{ itemId: string; itemVersion: number }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  const safeCiphertext = String(input.ciphertext || '').trim();
  const safeWrappedItemKey = String(input.wrappedItemKey || '').trim();
  if (!safeOrgId || !safeVaultId) {
    throw new Error('Organization id and vault id are required.');
  }
  if (!safeCiphertext || !safeWrappedItemKey) {
    throw new Error('Encrypted ciphertext and wrapped item key are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}/items`),
    {
      type: String(input.type || 'login').trim().toLowerCase(),
      ciphertext: safeCiphertext,
      wrappedItemKey: safeWrappedItemKey,
    },
    getAuthConfigOrThrow(),
  );
  return {
    itemId: toStringOrEmpty(response.data?.itemId),
    itemVersion: toInt(response.data?.itemVersion, 1),
  };
}

export async function fetchOrganizationItem(
  organizationId: string,
  itemId: string,
): Promise<OrganizationItemSummary> {
  const safeOrgId = String(organizationId || '').trim();
  const safeItemId = String(itemId || '').trim();
  if (!safeOrgId || !safeItemId) {
    throw new Error('Organization id and item id are required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/items/${safeItemId}`),
    getAuthConfigOrThrow(),
  );
  const payload = toRecord(response.data);
  const ciphertext = toStringOrEmpty(payload.ciphertext);
  return {
    id: toStringOrEmpty(payload.id),
    vaultId: toStringOrEmpty(payload.vaultId),
    type: toStringOrEmpty(payload.type) || 'login',
    ciphertext,
    wrappedItemKey: toStringOrEmpty(payload.wrappedItemKey),
    itemVersion: toInt(payload.itemVersion, 1),
    createdByMemberId: toStringOrEmpty(payload.createdByMemberId),
    updatedByMemberId: toStringOrEmpty(payload.updatedByMemberId),
    createdAt: toStringOrEmpty(payload.createdAt),
    updatedAt: toStringOrEmpty(payload.updatedAt),
    deletedAt: toStringOrEmpty(payload.deletedAt),
    payload: fromItemCiphertextPayload(ciphertext),
  };
}

export async function updateOrganizationItem(
  organizationId: string,
  itemId: string,
  input: {
    ciphertext?: string;
    wrappedItemKey?: string;
    itemVersion?: number;
  },
): Promise<{ id: string; itemVersion: number; updatedAt: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeItemId = String(itemId || '').trim();
  const safeCiphertext = String(input.ciphertext || '').trim();
  const safeWrappedItemKey = String(input.wrappedItemKey || '').trim();
  if (!safeOrgId || !safeItemId) {
    throw new Error('Organization id and item id are required.');
  }
  if (!safeCiphertext || !safeWrappedItemKey) {
    throw new Error('Encrypted ciphertext and wrapped item key are required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/items/${safeItemId}`),
    {
      ciphertext: safeCiphertext,
      wrappedItemKey: safeWrappedItemKey,
      itemVersion: Math.max(1, toInt(input.itemVersion, 1)),
    },
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    itemVersion: toInt(response.data?.itemVersion, 1),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function listOrganizationItemVersions(
  organizationId: string,
  itemId: string,
  signal?: AbortSignal,
): Promise<OrganizationItemVersionSummary[]> {
  const safeOrgId = String(organizationId || '').trim();
  const safeItemId = String(itemId || '').trim();
  if (!safeOrgId || !safeItemId) return [];
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/items/${safeItemId}/versions`),
    { ...getAuthConfigOrThrow(), signal },
  );
  const rows = Array.isArray(response.data?.versions) ? response.data.versions : [];
  return rows.map((row: Record<string, unknown>) => {
    const ciphertext = toStringOrEmpty(row.ciphertext);
    return {
      id: toStringOrEmpty(row.id),
      versionNumber: toInt(row.versionNumber, 1),
      ciphertext,
      wrappedItemKey: toStringOrEmpty(row.wrappedItemKey),
      createdByMemberId: toStringOrEmpty(row.createdByMemberId),
      createdAt: toStringOrEmpty(row.createdAt),
      payload: fromItemCiphertextPayload(ciphertext),
    };
  }).filter((version: OrganizationItemVersionSummary) => Boolean(version.id));
}

export async function deleteOrganizationItem(
  organizationId: string,
  itemId: string,
): Promise<{ id: string; status: string; deletedAt: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeItemId = String(itemId || '').trim();
  if (!safeOrgId || !safeItemId) {
    throw new Error('Organization id and item id are required.');
  }
  const response = await axios.delete(
    apiUrl(`/api/orgs/${safeOrgId}/items/${safeItemId}`),
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    status: toStringOrEmpty(response.data?.status),
    deletedAt: toStringOrEmpty(response.data?.deletedAt),
  };
}

export async function restoreOrganizationItem(
  organizationId: string,
  itemId: string,
): Promise<{ id: string; status: string; restoredAt: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeItemId = String(itemId || '').trim();
  if (!safeOrgId || !safeItemId) {
    throw new Error('Organization id and item id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/items/${safeItemId}/restore`),
    {},
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    status: toStringOrEmpty(response.data?.status),
    restoredAt: toStringOrEmpty(response.data?.restoredAt),
  };
}

export async function moveOrganizationItem(
  organizationId: string,
  itemId: string,
  input: {
    targetVaultId: string;
    wrappedItemKey?: string;
    ciphertext?: string;
    itemVersion?: number;
  },
): Promise<{ id: string; vaultId: string; updatedAt: string; status: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeItemId = String(itemId || '').trim();
  const safeTargetVaultId = String(input.targetVaultId || '').trim();
  if (!safeOrgId || !safeItemId || !safeTargetVaultId) {
    throw new Error('Organization id, item id, and target vault id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/items/${safeItemId}/move`),
    {
      targetVaultId: safeTargetVaultId,
      wrappedItemKey: String(input.wrappedItemKey || '').trim() || undefined,
      ciphertext: String(input.ciphertext || '').trim() || undefined,
      itemVersion: Number.isInteger(input.itemVersion) && Number(input.itemVersion) > 0
        ? Number(input.itemVersion)
        : undefined,
    },
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    vaultId: toStringOrEmpty(response.data?.vaultId),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function listOrganizationMembers(
  organizationId: string,
): Promise<{ members: OrganizationMemberSummary[]; stats: OrganizationMemberStats }> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    return {
      members: [],
      stats: { total: 0, active: 0, pending: 0, suspended: 0, removed: 0 },
    };
  }

  const response = await axios.get(apiUrl(`/api/orgs/${safeOrgId}/members`), getAuthConfigOrThrow());
  if (!Array.isArray(response.data?.members) || !response.data?.stats
    || ['total', 'active', 'pending', 'suspended', 'removed'].some(key => !Number.isSafeInteger(response.data.stats[key]) || response.data.stats[key] < 0)) {
    throw new Error('Membership data is unavailable.');
  }
  const rows = Array.isArray(response.data?.members) ? response.data.members : [];
  const statsPayload = toRecord(response.data?.stats);
  return {
    members: rows.map((row: Record<string, unknown>) => ({
      id: toStringOrEmpty(row.id),
      userId: toStringOrEmpty(row.userId),
      email: toStringOrEmpty(row.email),
      role: (toStringOrEmpty(row.role) || 'member') as OrganizationRole,
      status: toStringOrEmpty(row.status),
      joinedAt: toStringOrEmpty(row.joinedAt),
      lastActiveAt: toStringOrEmpty(row.lastActiveAt),
      groupCount: toInt(row.groupCount, 0),
      activeGrantCount: toInt(row.activeGrantCount, 0),
      createdAt: toStringOrEmpty(row.createdAt),
      updatedAt: toStringOrEmpty(row.updatedAt),
    })).filter((member: OrganizationMemberSummary) => Boolean(member.id)),
    stats: {
      total: toInt(statsPayload.total, 0),
      active: toInt(statsPayload.active, 0),
      pending: toInt(statsPayload.pending, 0),
      suspended: toInt(statsPayload.suspended, 0),
      removed: toInt(statsPayload.removed, 0),
    },
  };
}

export async function listOrganizationGroups(
  organizationId: string,
): Promise<OrganizationGroupSummary[]> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) return [];
  const response = await axios.get(apiUrl(`/api/orgs/${safeOrgId}/groups`), getAuthConfigOrThrow());
  if (!Array.isArray(response.data?.groups)) throw new Error('Organization team data is unavailable.');
  const rows = Array.isArray(response.data?.groups) ? response.data.groups : [];
  return rows.map((row: Record<string, unknown>) => {
    const membersPayload = Array.isArray(row.members) ? row.members : [];
    return {
      id: toStringOrEmpty(row.id),
      name: toStringOrEmpty(row.name),
      description: toStringOrEmpty(row.description),
      memberCount: toInt(row.memberCount, 0),
      members: membersPayload.map((entry: unknown) => {
        const member = toRecord(entry);
        return {
          memberId: toStringOrEmpty(member.memberId),
          userId: toStringOrEmpty(member.userId),
          email: toStringOrEmpty(member.email),
          role: (toStringOrEmpty(member.role) || 'member') as OrganizationRole,
          status: toStringOrEmpty(member.status),
        };
      }).filter((member: OrganizationGroupMemberRef) => Boolean(member.memberId)),
      createdAt: toStringOrEmpty(row.createdAt),
      updatedAt: toStringOrEmpty(row.updatedAt),
    };
  }).filter((group: OrganizationGroupSummary) => Boolean(group.id));
}

export async function listOrganizationRoleMatrix(
  organizationId: string,
): Promise<{ actorRole: OrganizationRole; roles: OrganizationRoleMatrixEntry[] }> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    return { actorRole: 'member', roles: [] };
  }
  const response = await axios.get(apiUrl(`/api/orgs/${safeOrgId}/roles/matrix`), getAuthConfigOrThrow());
  const rows = Array.isArray(response.data?.roles) ? response.data.roles : [];
  return {
    actorRole: (toStringOrEmpty(response.data?.actorRole) || 'member') as OrganizationRole,
    roles: rows.map((row: Record<string, unknown>) => {
      const canAssign = Array.isArray(row.canAssign)
        ? row.canAssign.map((entry: unknown) => String(entry || '') as OrganizationRole).filter(Boolean)
        : [];
      const capabilities = Array.isArray(row.capabilities)
        ? row.capabilities.map((entry: unknown) => String(entry || '')).filter(Boolean)
        : [];
      return {
        role: (toStringOrEmpty(row.role) || 'member') as OrganizationRole,
        canAssign,
        capabilities,
      };
    }).filter((entry: OrganizationRoleMatrixEntry) => Boolean(entry.role)),
  };
}

export async function updateOrganizationMemberRole(
  organizationId: string,
  memberId: string,
  role: OrganizationRole,
): Promise<OrganizationMemberRoleUpdateResult> {
  const safeOrgId = String(organizationId || '').trim();
  const safeMemberId = String(memberId || '').trim();
  if (!safeOrgId || !safeMemberId) {
    throw new Error('Organization id and member id are required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/members/${safeMemberId}/role`),
    {
      role,
    },
    getAuthConfigOrThrow(),
  );
  return {
    memberId: toStringOrEmpty(response.data?.memberId),
    role: (toStringOrEmpty(response.data?.role) || 'member') as OrganizationRole,
    status: toStringOrEmpty(response.data?.status),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationMemberStatus(
  organizationId: string,
  memberId: string,
  status: 'active' | 'suspended',
): Promise<OrganizationMemberStatusUpdateResult> {
  const safeOrgId = String(organizationId || '').trim();
  const safeMemberId = String(memberId || '').trim();
  if (!safeOrgId || !safeMemberId) {
    throw new Error('Organization id and member id are required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/members/${safeMemberId}/status`),
    {
      status,
    },
    getAuthConfigOrThrow(),
  );
  return {
    memberId: toStringOrEmpty(response.data?.memberId),
    status: toStringOrEmpty(response.data?.status),
    revokedOrgSessionCount: toInt(response.data?.revokedOrgSessionCount, 0),
    revokedUserSessionCount: toInt(response.data?.revokedUserSessionCount, 0),
  };
}

export async function listOrganizationPendingGrantQueue(
  organizationId: string,
): Promise<OrganizationPendingGrantQueueEntry[]> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) return [];
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/grants/pending-issuance`),
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.pending) ? response.data.pending : [];
  if (!Array.isArray(response.data?.pending)) throw new Error('Pending grant data is unavailable.');
  return rows.map((row: Record<string, unknown>) => {
    const permissions = toRecord(row.permissions);
    const vaultNameEncrypted = toStringOrEmpty(row.vaultNameEncrypted);
    const vaultDescriptionEncrypted = toStringOrEmpty(row.vaultDescriptionEncrypted);
    return {
      memberId: toStringOrEmpty(row.memberId),
      memberRole: (toStringOrEmpty(row.memberRole) || 'member') as OrganizationRole,
      memberEmail: toStringOrEmpty(row.memberEmail),
      vaultId: toStringOrEmpty(row.vaultId),
      vaultNameEncrypted,
      vaultDescriptionEncrypted,
      vaultName: extractEncryptedText(vaultNameEncrypted, ['name', 'vaultName', 'title']) || `vault-${toStringOrEmpty(row.vaultId).slice(0, 8)}`,
      vaultDescription: extractEncryptedText(vaultDescriptionEncrypted, ['description', 'desc', 'details']),
      vaultStatus: toStringOrEmpty(row.vaultStatus),
      permissions: {
        canRead: toBoolean(permissions.canRead, false),
        canWrite: toBoolean(permissions.canWrite, false),
        canManage: toBoolean(permissions.canManage, false),
        canExport: toBoolean(permissions.canExport, false),
      },
      reason: toStringOrEmpty(row.reason),
      v3GrantRuntimeExpectation: (() => {
        const raw = toRecord(row.v3GrantRuntimeExpectation);
        if (!toBoolean(raw.required, false)) return undefined;
        return {
          required: true,
          hierarchySchemaVersion: toInt(raw.hierarchySchemaVersion, 0),
          organizationRootKeyVersion: toInt(raw.organizationRootKeyVersion, 0),
          vaultKeyVersion: toInt(raw.vaultKeyVersion, 0),
          nextGrantVersion: toInt(raw.nextGrantVersion, 0),
          envelopeKind: toStringOrEmpty(raw.envelopeKind),
          executionMode: toStringOrEmpty(raw.executionMode),
          requireApprovalBinding: toBoolean(raw.requireApprovalBinding, false),
          requireRecipientKeyTransparency: toBoolean(raw.requireRecipientKeyTransparency, false),
          requireIssuerKeyTransparency: toBoolean(raw.requireIssuerKeyTransparency, false),
          recipientKeyPurpose: toStringOrEmpty(raw.recipientKeyPurpose),
          recipientKeyProofAvailable: toBoolean(raw.recipientKeyProofAvailable, false),
          recipientKeyFingerprint: toStringOrEmpty(raw.recipientKeyFingerprint),
        };
      })(),
    };
  }).filter((entry: OrganizationPendingGrantQueueEntry) => Boolean(entry.memberId) && Boolean(entry.vaultId));
}

export async function issueOrganizationAccessGrant(
  organizationId: string,
  input: {
    memberId: string;
    vaultId: string;
    grantCiphertext?: string;
    grantVersion?: number;
    recipientKeyFingerprint?: string;
    issuerKeyFingerprint?: string;
    recipientKeyPurpose?: 'encryption' | 'signing' | 'device';
    provenance: OrganizationGrantProvenanceInput;
  },
): Promise<OrganizationGrantIssueResult> {
  const safeOrgId = String(organizationId || '').trim();
  const safeMemberId = String(input.memberId || '').trim();
  const safeVaultId = String(input.vaultId || '').trim();
  if (!safeOrgId || !safeMemberId || !safeVaultId) {
    throw new Error('Organization id, member id, and vault id are required.');
  }
  if (!input.provenance || typeof input.provenance !== 'object') {
    throw new Error('Grant provenance is required.');
  }
  const safeGrantVersion = Number.isFinite(input.grantVersion) ? Math.max(1, Number(input.grantVersion)) : 1;

  const grantCiphertext = String(input.grantCiphertext || '').trim() || buildOrganizationGrantCiphertextEnvelopeV2({
    organizationId: safeOrgId,
    vaultId: safeVaultId,
    memberId: safeMemberId,
    grantVersion: safeGrantVersion,
    provenance: input.provenance,
  });

  const payload: Record<string, unknown> = {
    memberId: safeMemberId,
    vaultId: safeVaultId,
    grantCiphertext,
    grantVersion: safeGrantVersion,
  };
  if (input.recipientKeyFingerprint) payload.recipientKeyFingerprint = String(input.recipientKeyFingerprint).trim();
  if (input.issuerKeyFingerprint) payload.issuerKeyFingerprint = String(input.issuerKeyFingerprint).trim();
  if (input.recipientKeyPurpose) payload.recipientKeyPurpose = String(input.recipientKeyPurpose).trim();

  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/grants`),
    payload,
    getAuthConfigOrThrow(),
  );

  return {
    grantId: toStringOrEmpty(response.data?.grantId),
    status: toStringOrEmpty(response.data?.status),
    grantVersion: toInt(response.data?.grantVersion, 0),
  };
}

export async function denyOrganizationAccessGrant(
  organizationId: string,
  input: {
    memberId: string;
    vaultId: string;
    reason?: string;
    grantCiphertext?: string;
    grantVersion?: number;
    recipientKeyFingerprint?: string;
    issuerKeyFingerprint?: string;
    recipientKeyPurpose?: 'encryption' | 'signing' | 'device';
  },
): Promise<OrganizationGrantIssueResult> {
  const safeOrgId = String(organizationId || '').trim();
  const safeMemberId = String(input.memberId || '').trim();
  const safeVaultId = String(input.vaultId || '').trim();
  if (!safeOrgId || !safeMemberId || !safeVaultId) {
    throw new Error('Organization id, member id, and vault id are required.');
  }

  const payload: Record<string, unknown> = {
    memberId: safeMemberId,
    vaultId: safeVaultId,
    reason: String(input.reason || '').trim() || undefined,
  };
  if (input.grantCiphertext) payload.grantCiphertext = String(input.grantCiphertext).trim();
  if (Number.isFinite(input.grantVersion)) payload.grantVersion = Math.max(1, Number(input.grantVersion));
  if (input.recipientKeyFingerprint) payload.recipientKeyFingerprint = String(input.recipientKeyFingerprint).trim();
  if (input.issuerKeyFingerprint) payload.issuerKeyFingerprint = String(input.issuerKeyFingerprint).trim();
  if (input.recipientKeyPurpose) payload.recipientKeyPurpose = String(input.recipientKeyPurpose).trim();

  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/grants/deny`),
    payload,
    getAuthConfigOrThrow(),
  );

  return {
    grantId: toStringOrEmpty(response.data?.grantId),
    status: toStringOrEmpty(response.data?.status),
    grantVersion: toInt(response.data?.grantVersion, 0),
  };
}

export async function createOrganizationGroup(
  organizationId: string,
  input: {
    name: string;
    description?: string;
  },
): Promise<OrganizationGroupWriteResult> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/groups`),
    {
      name: String(input.name || '').trim(),
      description: String(input.description || '').trim(),
    },
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    name: toStringOrEmpty(response.data?.name),
    description: toStringOrEmpty(response.data?.description),
    createdAt: toStringOrEmpty(response.data?.createdAt) || undefined,
    updatedAt: toStringOrEmpty(response.data?.updatedAt) || undefined,
  };
}

export async function updateOrganizationGroup(
  organizationId: string,
  groupId: string,
  input: {
    name?: string;
    description?: string;
  },
): Promise<OrganizationGroupWriteResult> {
  const safeOrgId = String(organizationId || '').trim();
  const safeGroupId = String(groupId || '').trim();
  if (!safeOrgId || !safeGroupId) {
    throw new Error('Organization id and group id are required.');
  }
  const payload: Record<string, string> = {};
  if (typeof input.name !== 'undefined') payload.name = String(input.name || '').trim();
  if (typeof input.description !== 'undefined') payload.description = String(input.description || '').trim();
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/groups/${safeGroupId}`),
    payload,
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    name: toStringOrEmpty(response.data?.name),
    description: toStringOrEmpty(response.data?.description),
    updatedAt: toStringOrEmpty(response.data?.updatedAt) || undefined,
  };
}

export async function deleteOrganizationGroup(
  organizationId: string,
  groupId: string,
): Promise<{ id: string; status: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeGroupId = String(groupId || '').trim();
  if (!safeOrgId || !safeGroupId) {
    throw new Error('Organization id and group id are required.');
  }
  const response = await axios.delete(
    apiUrl(`/api/orgs/${safeOrgId}/groups/${safeGroupId}`),
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function addOrganizationGroupMember(
  organizationId: string,
  groupId: string,
  memberId: string,
): Promise<{ groupId: string; memberId: string; status: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeGroupId = String(groupId || '').trim();
  const safeMemberId = String(memberId || '').trim();
  if (!safeOrgId || !safeGroupId || !safeMemberId) {
    throw new Error('Organization id, group id, and member id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/groups/${safeGroupId}/members`),
    {
      memberId: safeMemberId,
    },
    getAuthConfigOrThrow(),
  );
  return {
    groupId: toStringOrEmpty(response.data?.groupId),
    memberId: toStringOrEmpty(response.data?.memberId),
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function removeOrganizationGroupMember(
  organizationId: string,
  groupId: string,
  memberId: string,
): Promise<{ groupId: string; memberId: string; status: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeGroupId = String(groupId || '').trim();
  const safeMemberId = String(memberId || '').trim();
  if (!safeOrgId || !safeGroupId || !safeMemberId) {
    throw new Error('Organization id, group id, and member id are required.');
  }
  const response = await axios.delete(
    apiUrl(`/api/orgs/${safeOrgId}/groups/${safeGroupId}/members/${safeMemberId}`),
    getAuthConfigOrThrow(),
  );
  return {
    groupId: toStringOrEmpty(response.data?.groupId),
    memberId: toStringOrEmpty(response.data?.memberId),
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function fetchOrganizationPolicies(organizationId: string): Promise<OrganizationPolicySnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(apiUrl(`/api/orgs/${safeOrgId}/policies`), getAuthConfigOrThrow());
  const policyPayload = toRecord(response.data?.policy);
  if (typeof policyPayload.requireMfa !== 'boolean' || typeof policyPayload.requireAdminPasskey !== 'boolean') {
    throw new Error('Organization policy data is unavailable.');
  }
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    policy: {
      requireMfa: toBoolean(policyPayload.requireMfa, true),
      requireAdminPasskey: toBoolean(policyPayload.requireAdminPasskey, false),
      requireStepUpForExport: toBoolean(policyPayload.requireStepUpForExport, true),
      restrictExternalSharing: toBoolean(policyPayload.restrictExternalSharing, false),
      restrictQuickUnlock: toBoolean(policyPayload.restrictQuickUnlock, true),
      sessionTimeoutMinutes: Math.max(5, Math.min(43200, toInt(policyPayload.sessionTimeoutMinutes, 30))),
      requireDeviceApproval: toBoolean(policyPayload.requireDeviceApproval, false),
    },
    vaultGovernanceDefaults: normalizeVaultGovernanceDefaultsPayload(response.data?.vaultGovernanceDefaults),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

function normalizeVaultGovernanceDefaultsPayload(payload: unknown): OrganizationVaultGovernanceDefaults {
  const defaultsPayload = toRecord(payload);
  const sensitivityPayload = toRecord(defaultsPayload.sensitivityAccessApprovalModes);
  return {
    exportStepUpMode: toVaultGovernanceToggleMode(defaultsPayload.exportStepUpMode),
    deviceApprovalMode: toVaultGovernanceToggleMode(defaultsPayload.deviceApprovalMode),
    accessApprovalMode: toVaultAccessApprovalMode(defaultsPayload.accessApprovalMode),
    sensitivityAccessApprovalModes: {
      standard: toEffectiveVaultAccessApprovalMode(sensitivityPayload.standard, 'standard'),
      sensitive: toEffectiveVaultAccessApprovalMode(sensitivityPayload.sensitive, 'require_approval'),
      critical: toEffectiveVaultAccessApprovalMode(sensitivityPayload.critical, 'require_owner'),
    },
    updatedAt: toIsoOrEmpty(defaultsPayload.updatedAt),
    updatedByMemberId: toStringOrEmpty(defaultsPayload.updatedByMemberId),
  };
}

function normalizeVaultGovernanceSnapshotPayload(payload: Record<string, unknown>): OrganizationVaultGovernanceSnapshot {
  const profilePayload = toRecord(payload.profile);
  const effectivePayload = toRecord(payload.effective);
  return {
    organizationId: toStringOrEmpty(payload.organizationId),
    vaultId: toStringOrEmpty(payload.vaultId),
    defaults: normalizeVaultGovernanceDefaultsPayload(payload.defaults),
    profile: {
      vaultId: toStringOrEmpty(profilePayload.vaultId),
      sensitivity: toVaultGovernanceSensitivity(profilePayload.sensitivity),
      exportStepUpMode: toVaultGovernanceToggleMode(profilePayload.exportStepUpMode),
      deviceApprovalMode: toVaultGovernanceToggleMode(profilePayload.deviceApprovalMode),
      accessApprovalMode: toVaultAccessApprovalMode(profilePayload.accessApprovalMode),
      notes: toStringOrEmpty(profilePayload.notes),
      updatedAt: toIsoOrEmpty(profilePayload.updatedAt),
      updatedByMemberId: toStringOrEmpty(profilePayload.updatedByMemberId),
    },
    effective: {
      sensitivity: toVaultGovernanceSensitivity(effectivePayload.sensitivity),
      accessApprovalMode: toEffectiveVaultAccessApprovalMode(effectivePayload.accessApprovalMode),
      requireStepUpForExport: toBoolean(effectivePayload.requireStepUpForExport, true),
      requireDeviceApproval: toBoolean(effectivePayload.requireDeviceApproval, false),
      effectiveApprovalRisk: toApprovalRiskLevel(effectivePayload.effectiveApprovalRisk),
      inheritedFields: toStringArray(effectivePayload.inheritedFields).slice(0, 10),
      sourceMap: toStringMap(effectivePayload.sourceMap),
      lineage: (Array.isArray(effectivePayload.lineage) ? effectivePayload.lineage : [])
        .map((entry) => {
          const row = toRecord(entry);
          const field = toStringOrEmpty(row.field);
          const source = toStringOrEmpty(row.source);
          const rawValue = row.value;
          const value = typeof rawValue === 'boolean'
            ? rawValue
            : toStringOrEmpty(rawValue);
          return {
            field,
            source,
            value,
          };
        })
        .filter((entry) => Boolean(entry.field) && Boolean(entry.source))
        .slice(0, 20),
    },
    updatedAt: toIsoOrEmpty(payload.updatedAt),
  };
}

export async function fetchOrganizationVaultGovernance(
  organizationId: string,
  vaultId: string,
): Promise<OrganizationVaultGovernanceSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  if (!safeOrgId || !safeVaultId) {
    throw new Error('Organization id and vault id are required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}/governance`),
    getAuthConfigOrThrow(),
  );
  return normalizeVaultGovernanceSnapshotPayload(toRecord(response.data));
}

export async function updateOrganizationVaultGovernance(
  organizationId: string,
  vaultId: string,
  profile: OrganizationVaultGovernanceProfile,
): Promise<OrganizationVaultGovernanceSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  if (!safeOrgId || !safeVaultId) {
    throw new Error('Organization id and vault id are required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}/governance`),
    {
      profile: {
        vaultId: safeVaultId,
        sensitivity: toVaultGovernanceSensitivity(profile.sensitivity),
        exportStepUpMode: toVaultGovernanceToggleMode(profile.exportStepUpMode),
        deviceApprovalMode: toVaultGovernanceToggleMode(profile.deviceApprovalMode),
        accessApprovalMode: toVaultAccessApprovalMode(profile.accessApprovalMode),
        notes: toStringOrEmpty(profile.notes),
      },
    },
    getAuthConfigOrThrow(),
  );
  return normalizeVaultGovernanceSnapshotPayload(toRecord(response.data));
}

function normalizeIdentitySettingsPayload(payload: Record<string, unknown>): OrganizationIdentitySettings {
  const protocolRaw = String(payload.ssoProtocol || '').trim().toLowerCase();
  const ssoProtocol: OrganizationIdentityProtocol = protocolRaw === 'saml' || protocolRaw === 'oidc' ? protocolRaw : 'none';
  const scimProviderPresetRaw = String(payload.scimProviderPreset || '').trim().toLowerCase();
  const scimProviderPreset: OrganizationScimProviderPreset = ORGANIZATION_SCIM_PROVIDER_PRESET_OPTIONS.some((preset) => preset.id === scimProviderPresetRaw)
    ? (scimProviderPresetRaw as OrganizationScimProviderPreset)
    : 'generic_scim';
  const mappingPayload = toRecord(payload.scimAttributeMapping);
  const scimAttributeMapping: OrganizationScimAttributeMapping = {
    userName: toStringOrEmpty(mappingPayload.userName) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.userName,
    externalId: toStringOrEmpty(mappingPayload.externalId) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.externalId,
    givenName: toStringOrEmpty(mappingPayload.givenName) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.givenName,
    familyName: toStringOrEmpty(mappingPayload.familyName) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.familyName,
    displayName: toStringOrEmpty(mappingPayload.displayName) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.displayName,
    active: toStringOrEmpty(mappingPayload.active) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.active,
    department: toStringOrEmpty(mappingPayload.department) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.department,
    title: toStringOrEmpty(mappingPayload.title) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.title,
    emailsWork: toStringOrEmpty(mappingPayload.emailsWork) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.emailsWork,
    groupDisplayName: toStringOrEmpty(mappingPayload.groupDisplayName) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.groupDisplayName,
    groupExternalId: toStringOrEmpty(mappingPayload.groupExternalId) || DEFAULT_ORGANIZATION_SCIM_ATTRIBUTE_MAPPING.groupExternalId,
  };
  return {
    ssoEnabled: toBoolean(payload.ssoEnabled, false),
    ssoProtocol,
    idpEntityId: toStringOrEmpty(payload.idpEntityId),
    scimEnabled: toBoolean(payload.scimEnabled, false),
    scimBaseUrl: toStringOrEmpty(payload.scimBaseUrl),
    scimProviderPreset,
    scimAttributeMapping,
    scimLastSyncAt: toIsoOrEmpty(payload.scimLastSyncAt),
    provisioningFailures: Math.max(0, toInt(payload.provisioningFailures, 0)),
    verifiedDomains: toStringArray(payload.verifiedDomains).slice(0, 200),
    breakGlassAccounts: toStringArray(payload.breakGlassAccounts).slice(0, 100),
  };
}

function buildDefaultIntegrationProviderState(
  providerKey: OrganizationIntegrationProviderKey = 'customWebhook',
): OrganizationIntegrationProviderState {
  const defaults = ORG_INTEGRATION_PROVIDER_DEFAULTS[providerKey] || ORG_INTEGRATION_PROVIDER_DEFAULTS.customWebhook;
  return {
    enabled: false,
    status: 'not_connected',
    endpoint: '',
    lastSuccessAt: '',
    lastFailureAt: '',
    lastError: '',
    presetId: defaults.presetId,
    transport: defaults.transport,
    authType: defaults.authType,
    timeoutMs: defaults.timeoutMs,
    batchSize: defaults.batchSize,
    payloadLimitKb: defaults.payloadLimitKb,
    signingMode: 'none',
    signatureVersion: 1,
    signingKeyId: providerKey || 'default',
    signingConfigured: false,
    signingSecretHint: '',
    signingAutoRotateEnabled: false,
    signingRotateEveryDays: 90,
    signingLastRotatedAt: '',
    authConfigured: false,
    authSecretHint: '',
  };
}

function buildDefaultIntegrationProviderCatalog() {
  return ORG_INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    acc[key] = [];
    return acc;
  }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderPreset[]>);
}

function buildDefaultIntegrationProviderObservability() {
  return ORG_INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    acc[key] = {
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
    return acc;
  }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderObservability>);
}

function normalizeIntegrationDeliveryEventPayload(payload: Record<string, unknown>): OrganizationIntegrationDeliveryEvent {
  const providerRaw = toStringOrEmpty(payload.provider);
  const provider = ORG_INTEGRATION_PROVIDER_KEYS.includes(providerRaw as OrganizationIntegrationProviderKey)
    ? (providerRaw as OrganizationIntegrationProviderKey)
    : 'customWebhook';
  return {
    id: toStringOrEmpty(payload.id),
    provider,
    status: toIntegrationDeliveryStatus(payload.status),
    endpoint: toStringOrEmpty(payload.endpoint),
    attempt: Math.max(1, toInt(payload.attempt, 1)),
    replayOfId: toStringOrEmpty(payload.replayOfId),
    httpStatus: Math.max(0, toInt(payload.httpStatus, 0)),
    latencyMs: Math.max(0, toInt(payload.latencyMs, 0)),
    error: toStringOrEmpty(payload.error),
    createdAt: toIsoOrEmpty(payload.createdAt),
  };
}

function normalizeIntegrationDeliveryQueueEntryPayload(payload: Record<string, unknown>): OrganizationIntegrationDeliveryQueueEntry {
  const providerRaw = toStringOrEmpty(payload.provider);
  const provider = ORG_INTEGRATION_PROVIDER_KEYS.includes(providerRaw as OrganizationIntegrationProviderKey)
    ? (providerRaw as OrganizationIntegrationProviderKey)
    : 'customWebhook';
  return {
    id: toStringOrEmpty(payload.id),
    provider,
    endpoint: toStringOrEmpty(payload.endpoint),
    sourceDeliveryId: toStringOrEmpty(payload.sourceDeliveryId),
    attempt: Math.max(1, toInt(payload.attempt, 1)),
    maxAttempts: Math.max(1, toInt(payload.maxAttempts, 5)),
    nextAttemptAt: toIsoOrEmpty(payload.nextAttemptAt),
    lastError: toStringOrEmpty(payload.lastError),
    lastHttpStatus: Math.max(0, toInt(payload.lastHttpStatus, 0)),
    createdAt: toIsoOrEmpty(payload.createdAt),
    updatedAt: toIsoOrEmpty(payload.updatedAt),
  };
}

function normalizeIntegrationProviderPresetPayload(payload: Record<string, unknown>): OrganizationIntegrationProviderPreset {
  return {
    id: toStringOrEmpty(payload.id),
    label: toStringOrEmpty(payload.label),
    endpointTemplate: toStringOrEmpty(payload.endpointTemplate),
    transport: toIntegrationTransport(payload.transport),
    authType: toIntegrationAuthType(payload.authType),
    timeoutMs: Math.max(1000, Math.min(15000, toInt(payload.timeoutMs, 5000))),
    batchSize: Math.max(1, Math.min(1000, toInt(payload.batchSize, 100))),
    payloadLimitKb: Math.max(64, Math.min(4096, toInt(payload.payloadLimitKb, 512))),
    signingMode: toIntegrationSigningMode(payload.signingMode),
    signatureVersion: Math.max(1, Math.min(10, toInt(payload.signatureVersion, 1))),
  };
}

function normalizeIntegrationProviderCatalogPayload(payload: Record<string, unknown>) {
  return ORG_INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    const rows = Array.isArray(payload[key]) ? payload[key] : [];
    acc[key] = rows
      .map((row: unknown) => normalizeIntegrationProviderPresetPayload(toRecord(row)))
      .filter((entry) => Boolean(entry.id));
    return acc;
  }, buildDefaultIntegrationProviderCatalog());
}

function normalizeIntegrationProviderObservabilityPayload(payload: Record<string, unknown>) {
  return ORG_INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    const row = toRecord(payload[key]);
    acc[key] = {
      queueDepth: Math.max(0, toInt(row.queueDepth, 0)),
      dueQueueCount: Math.max(0, toInt(row.dueQueueCount, 0)),
      totalEvents: Math.max(0, toInt(row.totalEvents, 0)),
      failedEvents: Math.max(0, toInt(row.failedEvents, 0)),
      replayedEvents: Math.max(0, toInt(row.replayedEvents, 0)),
      consecutiveFailures: Math.max(0, toInt(row.consecutiveFailures, 0)),
      lastStatus: toStringOrEmpty(row.lastStatus),
      lastHttpStatus: Math.max(0, toInt(row.lastHttpStatus, 0)),
      lastAttemptAt: toIsoOrEmpty(row.lastAttemptAt),
    };
    return acc;
  }, buildDefaultIntegrationProviderObservability());
}

function normalizeIntegrationSettingsPayload(payload: Record<string, unknown>): OrganizationIntegrationSettings {
  const providersPayload = toRecord(payload.providers);
  const retentionPolicyPayload = toRecord(payload.retentionPolicy);
  const providers = ORG_INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
    const defaults = buildDefaultIntegrationProviderState(key);
    const rawProvider = toRecord(providersPayload[key]);
    acc[key] = {
      enabled: toBoolean(rawProvider.enabled, defaults.enabled),
      status: toIntegrationProviderStatus(rawProvider.status),
      endpoint: toStringOrEmpty(rawProvider.endpoint),
      lastSuccessAt: toIsoOrEmpty(rawProvider.lastSuccessAt),
      lastFailureAt: toIsoOrEmpty(rawProvider.lastFailureAt),
      lastError: toStringOrEmpty(rawProvider.lastError),
      presetId: toStringOrEmpty(rawProvider.presetId) || defaults.presetId,
      transport: toIntegrationTransport(rawProvider.transport || defaults.transport),
      authType: toIntegrationAuthType(rawProvider.authType || defaults.authType),
      timeoutMs: Math.max(1000, Math.min(15000, toInt(rawProvider.timeoutMs, defaults.timeoutMs))),
      batchSize: Math.max(1, Math.min(1000, toInt(rawProvider.batchSize, defaults.batchSize))),
      payloadLimitKb: Math.max(64, Math.min(4096, toInt(rawProvider.payloadLimitKb, defaults.payloadLimitKb))),
      signingMode: toIntegrationSigningMode(rawProvider.signingMode || defaults.signingMode),
      signatureVersion: Math.max(1, Math.min(10, toInt(rawProvider.signatureVersion, defaults.signatureVersion))),
      signingKeyId: toStringOrEmpty(rawProvider.signingKeyId) || defaults.signingKeyId,
      signingConfigured: toBoolean(rawProvider.signingConfigured, defaults.signingConfigured),
      signingSecretHint: toStringOrEmpty(rawProvider.signingSecretHint) || defaults.signingSecretHint,
      signingAutoRotateEnabled: toBoolean(rawProvider.signingAutoRotateEnabled, defaults.signingAutoRotateEnabled),
      signingRotateEveryDays: Math.max(1, Math.min(3650, toInt(rawProvider.signingRotateEveryDays, defaults.signingRotateEveryDays))),
      signingLastRotatedAt: toIsoOrEmpty(rawProvider.signingLastRotatedAt),
      authConfigured: toBoolean(rawProvider.authConfigured, defaults.authConfigured),
      authSecretHint: toStringOrEmpty(rawProvider.authSecretHint) || defaults.authSecretHint,
    };
    return acc;
  }, {} as Record<OrganizationIntegrationProviderKey, OrganizationIntegrationProviderState>);
  const deliveryLog = (Array.isArray(payload.deliveryLog) ? payload.deliveryLog : [])
    .map((row: unknown) => normalizeIntegrationDeliveryEventPayload(toRecord(row)))
    .filter((entry) => Boolean(entry.id))
    .slice(0, 250);
  const deliveryQueue = (Array.isArray(payload.deliveryQueue) ? payload.deliveryQueue : [])
    .map((row: unknown) => normalizeIntegrationDeliveryQueueEntryPayload(toRecord(row)))
    .filter((entry) => Boolean(entry.id))
    .slice(0, 250);
  return {
    providers,
    webhookUrl: toStringOrEmpty(payload.webhookUrl),
    webhookSecretHint: toStringOrEmpty(payload.webhookSecretHint),
    failedDeliveries: Math.max(0, toInt(payload.failedDeliveries, 0)),
    lastSuccessfulExportAt: toIsoOrEmpty(payload.lastSuccessfulExportAt),
    serviceAccountKeyStatus: toServiceAccountKeyStatus(payload.serviceAccountKeyStatus),
    deliveryLog,
    deliveryQueue,
    retryEnabled: toBoolean(payload.retryEnabled, true),
    retryBaseDelaySeconds: Math.max(5, toInt(payload.retryBaseDelaySeconds, 30)),
    retryMaxDelaySeconds: Math.max(30, toInt(payload.retryMaxDelaySeconds, 900)),
    retryMaxAttempts: Math.max(1, toInt(payload.retryMaxAttempts, 5)),
    retentionPolicy: {
      deliveryLogDays: Math.max(1, Math.min(3650, toInt(retentionPolicyPayload.deliveryLogDays, 30))),
      deadLetterDays: Math.max(1, Math.min(3650, toInt(retentionPolicyPayload.deadLetterDays, 90))),
      queueMaxAgeDays: Math.max(1, Math.min(3650, toInt(retentionPolicyPayload.queueMaxAgeDays, 30))),
    },
    correlationFields: normalizeIntegrationCorrelationFields(payload.correlationFields),
  };
}

function normalizeIntegrationOnboardingChecklistItemPayload(
  payload: Record<string, unknown>,
): OrganizationIntegrationOnboardingChecklistItem {
  return {
    id: toStringOrEmpty(payload.id),
    label: toStringOrEmpty(payload.label),
    required: toBoolean(payload.required, true),
    pass: toBoolean(payload.pass, false),
  };
}

function normalizeIntegrationOnboardingRequiredHeaderPayload(
  payload: Record<string, unknown>,
): OrganizationIntegrationOnboardingRequiredHeader {
  return {
    name: toStringOrEmpty(payload.name),
    purpose: toStringOrEmpty(payload.purpose),
    required: toBoolean(payload.required, true),
    source: toStringOrEmpty(payload.source),
  };
}

function normalizeIntegrationProviderOnboardingContractPayload(
  payload: Record<string, unknown>,
): OrganizationIntegrationProviderOnboardingContract {
  const providerRaw = toStringOrEmpty(payload.provider);
  const provider = ORG_INTEGRATION_PROVIDER_KEYS.includes(providerRaw as OrganizationIntegrationProviderKey)
    ? (providerRaw as OrganizationIntegrationProviderKey)
    : 'customWebhook';
  const runtimePayload = toRecord(payload.runtime);
  const endpointPayload = toRecord(payload.endpoint);
  const endpointValidationPayload = toRecord(endpointPayload.validation);
  const authPayload = toRecord(payload.auth);
  const signingPayload = toRecord(payload.signing);
  const observabilityPayload = toRecord(payload.observability);
  const payloadSchemaPayload = toRecord(payload.payloadSchema);
  const presetPayload = toRecord(payload.preset);
  const payloadSchemaRequiredFields = toStringArray(payloadSchemaPayload.requiredFields).slice(0, 60);
  const payloadSchemaCorrelationFromRequired = payloadSchemaRequiredFields
    .filter((entry) => entry.startsWith('correlation.'))
    .map((entry) => entry.slice('correlation.'.length));
  const payloadSchemaCorrelationFields = normalizeIntegrationCorrelationFields(
    payloadSchemaPayload.correlationFields,
    payloadSchemaCorrelationFromRequired.length > 0
      ? payloadSchemaCorrelationFromRequired
      : ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS,
  );
  const providerRecommendedCorrelationFallback = ORG_INTEGRATION_CORRELATION_RECOMMENDED_FIELDS_BY_PROVIDER[provider]
    || ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS;
  const payloadSchemaRecommendedCorrelationFields = normalizeIntegrationCorrelationFields(
    payloadSchemaPayload.recommendedCorrelationFields,
    providerRecommendedCorrelationFallback,
  );

  const readinessRaw = toStringOrEmpty(payload.readiness);
  const readiness: OrganizationIntegrationProviderOnboardingContract['readiness'] =
    readinessRaw === 'ready' || readinessRaw === 'warning' || readinessRaw === 'blocked'
      ? readinessRaw
      : 'blocked';

  return {
    organizationId: toStringOrEmpty(payload.organizationId),
    provider,
    providerLabel: toStringOrEmpty(payload.providerLabel),
    generatedAt: toIsoOrEmpty(payload.generatedAt),
    contractVersion: toStringOrEmpty(payload.contractVersion),
    ready: toBoolean(payload.ready, false),
    readiness,
    blockers: toStringArray(payload.blockers).slice(0, 50),
    warnings: toStringArray(payload.warnings).slice(0, 50),
    preset: {
      id: toStringOrEmpty(presetPayload.id),
      label: toStringOrEmpty(presetPayload.label),
      endpointTemplate: toStringOrEmpty(presetPayload.endpointTemplate),
    },
    runtime: {
      enabled: toBoolean(runtimePayload.enabled, false),
      status: toIntegrationProviderStatus(runtimePayload.status),
      transport: toIntegrationTransport(runtimePayload.transport),
      timeoutMs: Math.max(1000, Math.min(15000, toInt(runtimePayload.timeoutMs, 5000))),
      batchSize: Math.max(1, Math.min(1000, toInt(runtimePayload.batchSize, 100))),
      payloadLimitKb: Math.max(64, Math.min(4096, toInt(runtimePayload.payloadLimitKb, 512))),
    },
    endpoint: {
      directEndpoint: toStringOrEmpty(endpointPayload.directEndpoint),
      globalFallbackEndpoint: toStringOrEmpty(endpointPayload.globalFallbackEndpoint),
      resolvedEndpoint: toStringOrEmpty(endpointPayload.resolvedEndpoint),
      resolvedEndpointMasked: toStringOrEmpty(endpointPayload.resolvedEndpointMasked),
      usingGlobalFallback: toBoolean(endpointPayload.usingGlobalFallback, false),
      validation: {
        valid: toBoolean(endpointValidationPayload.valid, false),
        code: toStringOrEmpty(endpointValidationPayload.code),
        reason: toStringOrEmpty(endpointValidationPayload.reason),
        hostIncludes: toStringArray(endpointValidationPayload.hostIncludes).slice(0, 20),
        pathIncludes: toStringArray(endpointValidationPayload.pathIncludes).slice(0, 20),
      },
    },
    auth: {
      type: toIntegrationAuthType(authPayload.type),
      requiresSecret: toBoolean(authPayload.requiresSecret, false),
      configured: toBoolean(authPayload.configured, false),
      secretHint: toStringOrEmpty(authPayload.secretHint),
      requiredHeaders: toStringArray(authPayload.requiredHeaders).slice(0, 20),
    },
    signing: {
      mode: toIntegrationSigningMode(signingPayload.mode),
      requiresSecret: toBoolean(signingPayload.requiresSecret, false),
      configured: toBoolean(signingPayload.configured, false),
      algorithm: toStringOrEmpty(signingPayload.algorithm),
      keyId: toStringOrEmpty(signingPayload.keyId),
      signatureVersion: Math.max(1, Math.min(10, toInt(signingPayload.signatureVersion, 1))),
      autoRotateEnabled: toBoolean(signingPayload.autoRotateEnabled, false),
      rotateEveryDays: Math.max(1, Math.min(3650, toInt(signingPayload.rotateEveryDays, 90))),
      lastRotatedAt: toIsoOrEmpty(signingPayload.lastRotatedAt),
      secretHint: toStringOrEmpty(signingPayload.secretHint),
      requiredHeaders: toStringArray(signingPayload.requiredHeaders).slice(0, 20),
    },
    requiredHeaders: (Array.isArray(payload.requiredHeaders) ? payload.requiredHeaders : [])
      .map((row: unknown) => normalizeIntegrationOnboardingRequiredHeaderPayload(toRecord(row)))
      .filter((entry) => Boolean(entry.name))
      .slice(0, 60),
    checklist: (Array.isArray(payload.checklist) ? payload.checklist : [])
      .map((row: unknown) => normalizeIntegrationOnboardingChecklistItemPayload(toRecord(row)))
      .filter((entry) => Boolean(entry.id))
      .slice(0, 30),
    observability: {
      queueDepth: Math.max(0, toInt(observabilityPayload.queueDepth, 0)),
      dueQueueCount: Math.max(0, toInt(observabilityPayload.dueQueueCount, 0)),
      deadLetterCount: Math.max(0, toInt(observabilityPayload.deadLetterCount, 0)),
      totalEvents: Math.max(0, toInt(observabilityPayload.totalEvents, 0)),
      failedEvents: Math.max(0, toInt(observabilityPayload.failedEvents, 0)),
      replayedEvents: Math.max(0, toInt(observabilityPayload.replayedEvents, 0)),
      consecutiveFailures: Math.max(0, toInt(observabilityPayload.consecutiveFailures, 0)),
      lastStatus: toStringOrEmpty(observabilityPayload.lastStatus),
      lastHttpStatus: Math.max(0, toInt(observabilityPayload.lastHttpStatus, 0)),
      lastAttemptAt: toIsoOrEmpty(observabilityPayload.lastAttemptAt),
    },
    payloadSchema: {
      eventType: toStringOrEmpty(payloadSchemaPayload.eventType),
      contractVersion: toStringOrEmpty(payloadSchemaPayload.contractVersion),
      requiredFields: payloadSchemaRequiredFields,
      correlationFields: payloadSchemaCorrelationFields,
      recommendedCorrelationFields: payloadSchemaRecommendedCorrelationFields,
    },
  };
}

export async function fetchOrganizationIdentitySettings(
  organizationId: string,
): Promise<OrganizationIdentitySettingsSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/settings/identity`),
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    settings: normalizeIdentitySettingsPayload(toRecord(response.data?.settings)),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationIdentitySettings(
  organizationId: string,
  settings: OrganizationIdentitySettings,
): Promise<OrganizationIdentitySettingsSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/settings/identity`),
    {
      settings,
    },
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    settings: normalizeIdentitySettingsPayload(toRecord(response.data?.settings)),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function fetchOrganizationIntegrationSettings(
  organizationId: string,
): Promise<OrganizationIntegrationSettingsSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/settings/integrations`),
    getAuthConfigOrThrow(),
  );
  const settingsPayload = toRecord(response.data?.settings);
  const normalized = normalizeIntegrationSettingsPayload({
    providers: ORG_INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
      acc[key] = toRecord(toRecord(settingsPayload.providers)[key] || buildDefaultIntegrationProviderState(key));
      return acc;
    }, {} as Record<OrganizationIntegrationProviderKey, Record<string, unknown>>),
    webhookUrl: settingsPayload.webhookUrl,
    webhookSecretHint: settingsPayload.webhookSecretHint,
    failedDeliveries: settingsPayload.failedDeliveries,
    lastSuccessfulExportAt: settingsPayload.lastSuccessfulExportAt,
    serviceAccountKeyStatus: settingsPayload.serviceAccountKeyStatus,
    deliveryLog: Array.isArray(settingsPayload.deliveryLog) ? settingsPayload.deliveryLog : [],
    deliveryQueue: Array.isArray(settingsPayload.deliveryQueue) ? settingsPayload.deliveryQueue : [],
    retryEnabled: settingsPayload.retryEnabled,
    retryBaseDelaySeconds: settingsPayload.retryBaseDelaySeconds,
    retryMaxDelaySeconds: settingsPayload.retryMaxDelaySeconds,
    retryMaxAttempts: settingsPayload.retryMaxAttempts,
    retentionPolicy: settingsPayload.retentionPolicy,
    correlationFields: settingsPayload.correlationFields,
  });
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    settings: normalized,
    providerCatalog: normalizeIntegrationProviderCatalogPayload(toRecord(response.data?.providerCatalog)),
    providerObservability: normalizeIntegrationProviderObservabilityPayload(toRecord(response.data?.providerObservability)),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function fetchOrganizationIntegrationOnboardingContract(
  organizationId: string,
  provider: OrganizationIntegrationProviderKey,
): Promise<OrganizationIntegrationProviderOnboardingContract> {
  const safeOrgId = String(organizationId || '').trim();
  const safeProvider = String(provider || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  if (!ORG_INTEGRATION_PROVIDER_KEYS.includes(safeProvider as OrganizationIntegrationProviderKey)) {
    throw new Error('Valid integration provider is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/settings/integrations/providers/${safeProvider}/onboarding-contract`),
    getAuthConfigOrThrow(),
  );
  return normalizeIntegrationProviderOnboardingContractPayload(toRecord(response.data?.contract));
}

export async function updateOrganizationIntegrationSettings(
  organizationId: string,
  settings: OrganizationIntegrationSettings,
): Promise<OrganizationIntegrationSettingsSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/settings/integrations`),
    {
      settings,
    },
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    settings: normalizeIntegrationSettingsPayload(toRecord(response.data?.settings)),
    providerCatalog: normalizeIntegrationProviderCatalogPayload(toRecord(response.data?.providerCatalog)),
    providerObservability: normalizeIntegrationProviderObservabilityPayload(toRecord(response.data?.providerObservability)),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function listOrganizationIntegrationDeliveries(
  organizationId: string,
  options?: {
    limit?: number;
    provider?: OrganizationIntegrationProviderKey | 'all';
    status?: OrganizationIntegrationDeliveryStatus | 'all';
  },
): Promise<OrganizationIntegrationDeliveryLogSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const params: Record<string, string | number> = {
    limit: Math.max(1, Math.min(200, toInt(options?.limit, 50))),
  };
  if (options?.provider && options.provider !== 'all') {
    params.provider = options.provider;
  }
  if (options?.status && options.status !== 'all') {
    params.status = options.status;
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/settings/integrations/deliveries`),
    {
      ...getAuthConfigOrThrow(),
      params,
    },
  );
  const rows = Array.isArray(response.data?.deliveries) ? response.data.deliveries : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    deliveries: rows
      .map((row: unknown) => normalizeIntegrationDeliveryEventPayload(toRecord(row)))
      .filter((entry: OrganizationIntegrationDeliveryEvent) => Boolean(entry.id)),
    total: Math.max(0, toInt(response.data?.total, rows.length)),
    failedBacklog: Math.max(0, toInt(response.data?.failedBacklog, 0)),
    queueDepth: Math.max(0, toInt(response.data?.queueDepth, 0)),
    dueQueueCount: Math.max(0, toInt(response.data?.dueQueueCount, 0)),
    lastSuccessfulExportAt: toIsoOrEmpty(response.data?.lastSuccessfulExportAt),
    providerObservability: normalizeIntegrationProviderObservabilityPayload(toRecord(response.data?.providerObservability)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function runOrganizationIntegrationDeliveryTest(
  organizationId: string,
  input: {
    provider: OrganizationIntegrationProviderKey;
    endpoint?: string;
    status?: 'delivered' | 'failed';
    httpStatus?: number;
    latencyMs?: number;
    error?: string;
  },
): Promise<OrganizationIntegrationDeliveryMutationResult> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/settings/integrations/deliveries/test`),
    {
      provider: input.provider,
      endpoint: toStringOrEmpty(input.endpoint),
      status: input.status || undefined,
      httpStatus: Number.isFinite(Number(input.httpStatus)) ? Number(input.httpStatus) : undefined,
      latencyMs: Number.isFinite(Number(input.latencyMs)) ? Number(input.latencyMs) : undefined,
      error: toStringOrEmpty(input.error),
    },
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    delivery: response.data?.delivery
      ? normalizeIntegrationDeliveryEventPayload(toRecord(response.data.delivery))
      : null,
    settings: normalizeIntegrationSettingsPayload(toRecord(response.data?.settings)),
    providerCatalog: normalizeIntegrationProviderCatalogPayload(toRecord(response.data?.providerCatalog)),
    providerObservability: normalizeIntegrationProviderObservabilityPayload(toRecord(response.data?.providerObservability)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function replayOrganizationIntegrationDelivery(
  organizationId: string,
  deliveryId: string,
  input?: {
    provider?: OrganizationIntegrationProviderKey;
    endpoint?: string;
    status?: 'replayed' | 'failed';
    httpStatus?: number;
    latencyMs?: number;
    error?: string;
  },
): Promise<OrganizationIntegrationDeliveryMutationResult> {
  const safeOrgId = String(organizationId || '').trim();
  const safeDeliveryId = String(deliveryId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  if (!safeDeliveryId) {
    throw new Error('Delivery id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/settings/integrations/deliveries/${safeDeliveryId}/replay`),
    {
      provider: input?.provider,
      endpoint: toStringOrEmpty(input?.endpoint),
      status: input?.status || undefined,
      httpStatus: Number.isFinite(Number(input?.httpStatus)) ? Number(input?.httpStatus) : undefined,
      latencyMs: Number.isFinite(Number(input?.latencyMs)) ? Number(input?.latencyMs) : undefined,
      error: toStringOrEmpty(input?.error),
    },
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    delivery: response.data?.delivery
      ? normalizeIntegrationDeliveryEventPayload(toRecord(response.data.delivery))
      : null,
    settings: normalizeIntegrationSettingsPayload(toRecord(response.data?.settings)),
    providerCatalog: normalizeIntegrationProviderCatalogPayload(toRecord(response.data?.providerCatalog)),
    providerObservability: normalizeIntegrationProviderObservabilityPayload(toRecord(response.data?.providerObservability)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function processOrganizationIntegrationDeliveryQueue(
  organizationId: string,
  input?: {
    limit?: number;
    mode?: 'simulate' | 'live';
    forceStatus?: 'failed' | 'replayed';
    timeoutMs?: number;
    includeFuture?: boolean;
  },
): Promise<OrganizationIntegrationQueueProcessResult> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/settings/integrations/deliveries/process-queue`),
    {
      limit: Math.max(1, Math.min(50, toInt(input?.limit, 10))),
      mode: input?.mode === 'simulate' ? 'simulate' : 'live',
      forceStatus: input?.forceStatus === 'failed' ? 'failed' : undefined,
      timeoutMs: Number.isFinite(Number(input?.timeoutMs)) ? Number(input?.timeoutMs) : undefined,
      includeFuture: Boolean(input?.includeFuture),
    },
    getAuthConfigOrThrow(),
  );
  const mode = String(response.data?.mode || '').trim().toLowerCase() === 'simulate' ? 'simulate' : 'live';
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    processedCount: Math.max(0, toInt(response.data?.processedCount, 0)),
    deliveredCount: Math.max(0, toInt(response.data?.deliveredCount, 0)),
    failedCount: Math.max(0, toInt(response.data?.failedCount, 0)),
    requeuedCount: Math.max(0, toInt(response.data?.requeuedCount, 0)),
    deadLetterCount: Math.max(0, toInt(response.data?.deadLetterCount, 0)),
    queueDepth: Math.max(0, toInt(response.data?.queueDepth, 0)),
    dueQueueCount: Math.max(0, toInt(response.data?.dueQueueCount, 0)),
    failedBacklog: Math.max(0, toInt(response.data?.failedBacklog, 0)),
    mode,
    settings: normalizeIntegrationSettingsPayload(toRecord(response.data?.settings)),
    providerCatalog: normalizeIntegrationProviderCatalogPayload(toRecord(response.data?.providerCatalog)),
    providerObservability: normalizeIntegrationProviderObservabilityPayload(toRecord(response.data?.providerObservability)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function listOrganizationActivity(
  organizationId: string,
  options?: {
    limit?: number;
    before?: string;
    signal?: AbortSignal;
    from?: string;
    to?: string;
    actionType?: string;
    targetType?: string;
    actorRole?: OrganizationRole | 'all';
    q?: string;
  },
): Promise<{ events: OrganizationActivityEvent[]; nextBefore: string }> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    return { events: [], nextBefore: '' };
  }

  const safeLimit = Math.max(1, Math.min(200, toInt(options?.limit, 50)));
  const params: Record<string, string | number> = { limit: safeLimit };
  if (options?.before) {
    params.before = String(options.before).trim();
  }
  if (options?.from) {
    params.from = String(options.from).trim();
  }
  if (options?.to) {
    params.to = String(options.to).trim();
  }
  if (options?.actionType) {
    params.actionType = String(options.actionType).trim();
  }
  if (options?.targetType) {
    params.targetType = String(options.targetType).trim();
  }
  if (options?.actorRole && options.actorRole !== 'all') {
    params.actorRole = String(options.actorRole).trim();
  }
  if (options?.q) {
    params.q = String(options.q).trim();
  }

  const response = await axios.get(apiUrl(`/api/orgs/${safeOrgId}/activity`), {
    ...getAuthConfigOrThrow(),
    signal: options?.signal,
    params,
  });
  if (!Array.isArray(response.data?.events)) throw new Error('Organization activity data is unavailable.');

  const rows = Array.isArray(response.data?.events) ? response.data.events : [];
  return {
    events: rows.map((row: Record<string, unknown>) => {
      const actorPayload = toRecord(row.actor);
      const metadata = row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
        ? (row.metadata as Record<string, unknown>)
        : null;
      return {
        id: toStringOrEmpty(row.id),
        actionType: toStringOrEmpty(row.actionType),
        targetType: toStringOrEmpty(row.targetType),
        targetId: toStringOrEmpty(row.targetId),
        metadata,
        createdAt: toStringOrEmpty(row.createdAt),
        actor: actorPayload.memberId ? {
          memberId: toStringOrEmpty(actorPayload.memberId),
          role: (toStringOrEmpty(actorPayload.role) || 'member') as OrganizationRole,
          email: toStringOrEmpty(actorPayload.email),
        } : null,
      };
    }).filter((event: OrganizationActivityEvent) => Boolean(event.id)),
    nextBefore: toStringOrEmpty(response.data?.nextBefore),
  };
}

export async function createOrganizationInvite(
  organizationId: string,
  input: OrganizationInviteInput,
): Promise<OrganizationInviteResult> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/invites`),
    {
      email: String(input.email || '').trim(),
      role: input.role,
      groupIds: Array.isArray(input.groupIds) ? input.groupIds : [],
      vaultAssignments: Array.isArray(input.vaultAssignments) ? input.vaultAssignments : [],
    },
    getAuthConfigOrThrow(),
  );

  return {
    inviteId: toStringOrEmpty(response.data?.inviteId),
    status: toStringOrEmpty(response.data?.status),
    expiresAt: toStringOrEmpty(response.data?.expiresAt),
    route: toStringOrEmpty(response.data?.route),
    openInviteWorkspaceUrl: toStringOrEmpty(response.data?.openInviteWorkspaceUrl),
    acceptByIdUrl: toStringOrEmpty(response.data?.acceptByIdUrl),
    acceptByTokenUrl: toStringOrEmpty(response.data?.acceptByTokenUrl),
    inviteToken: toStringOrEmpty(response.data?.inviteToken) || undefined,
  };
}

export async function listOrganizationPendingInvites(
  organizationId: string,
): Promise<OrganizationPendingInviteSummary[]> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/invites`),
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.invites) ? response.data.invites : [];
  return rows.map((row: Record<string, unknown>) => ({
    inviteId: toStringOrEmpty(row.inviteId),
    email: toStringOrEmpty(row.email),
    role: (toStringOrEmpty(row.role) || 'member') as OrganizationRole,
    status: toStringOrEmpty(row.status),
    createdAt: toStringOrEmpty(row.createdAt),
    expiresAt: toStringOrEmpty(row.expiresAt),
    createdByMemberId: toStringOrEmpty(row.createdByMemberId),
    createdByRole: (toStringOrEmpty(row.createdByRole) || 'member') as OrganizationRole,
    createdByEmail: toStringOrEmpty(row.createdByEmail),
    groupCount: Math.max(0, toInt(row.groupCount, 0)),
    vaultScopeCount: Math.max(0, toInt(row.vaultScopeCount, 0)),
  })).filter((invite: OrganizationPendingInviteSummary) => Boolean(invite.inviteId));
}

export async function cancelOrganizationInvite(
  organizationId: string,
  inviteId: string,
): Promise<{ inviteId: string; status: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeInviteId = String(inviteId || '').trim();
  if (!safeOrgId || !safeInviteId) {
    throw new Error('Organization id and invite id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/invites/${safeInviteId}/cancel`),
    {},
    getAuthConfigOrThrow(),
  );
  return {
    inviteId: toStringOrEmpty(response.data?.inviteId),
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function acceptOrganizationInvite(
  inviteToken: string,
): Promise<OrganizationInviteAcceptResult> {
  const safeInviteToken = String(inviteToken || '').trim();
  if (!safeInviteToken) {
    throw new Error('Invite token is required.');
  }
  const response = await axios.post(
    apiUrl('/api/orgs/invites/accept'),
    {
      inviteToken: safeInviteToken,
    },
    getAuthConfigOrThrow(),
  );

  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    memberId: toStringOrEmpty(response.data?.memberId),
    appliedGroupIds: toStringArray(response.data?.appliedGroupIds),
    appliedVaultPermissionCount: Math.max(0, toInt(response.data?.appliedVaultPermissionCount, 0)),
    grantFetchEligible: toBoolean(response.data?.grantFetchEligible, false),
  };
}

export async function listIncomingOrganizationInvites(): Promise<OrganizationIncomingInviteSummary[]> {
  const response = await axios.get(
    apiUrl('/api/orgs/invites/incoming'),
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.invites) ? response.data.invites : [];
  return rows.map((row: Record<string, unknown>) => ({
    inviteId: toStringOrEmpty(row.inviteId),
    organizationId: toStringOrEmpty(row.organizationId),
    organizationName: toStringOrEmpty(row.organizationName),
    organizationSlug: toStringOrEmpty(row.organizationSlug),
    role: (toStringOrEmpty(row.role) || 'member') as OrganizationRole,
    createdAt: toStringOrEmpty(row.createdAt),
    expiresAt: toStringOrEmpty(row.expiresAt),
    invitedByEmail: toStringOrEmpty(row.invitedByEmail),
    groupCount: Math.max(0, toInt(row.groupCount, 0)),
    vaultScopeCount: Math.max(0, toInt(row.vaultScopeCount, 0)),
  })).filter((invite: OrganizationIncomingInviteSummary) => Boolean(invite.inviteId && invite.organizationId));
}

export async function acceptOrganizationInviteById(
  inviteId: string,
): Promise<OrganizationInviteAcceptResult> {
  const safeInviteId = String(inviteId || '').trim();
  if (!safeInviteId) {
    throw new Error('Invite id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/invites/${safeInviteId}/accept`),
    {},
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    memberId: toStringOrEmpty(response.data?.memberId),
    appliedGroupIds: toStringArray(response.data?.appliedGroupIds),
    appliedVaultPermissionCount: Math.max(0, toInt(response.data?.appliedVaultPermissionCount, 0)),
    grantFetchEligible: toBoolean(response.data?.grantFetchEligible, false),
  };
}

export async function rejectOrganizationInvite(
  inviteId: string,
): Promise<{ inviteId: string; status: string }> {
  const safeInviteId = String(inviteId || '').trim();
  if (!safeInviteId) {
    throw new Error('Invite id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/invites/${safeInviteId}/reject`),
    {},
    getAuthConfigOrThrow(),
  );
  return {
    inviteId: toStringOrEmpty(response.data?.inviteId),
    status: toStringOrEmpty(response.data?.status),
  };
}

export async function updateOrganizationPolicies(
  organizationId: string,
  input: OrganizationPolicyState,
  options: OrganizationPolicyUpdateOptions = {},
): Promise<OrganizationPolicyUpdateResult> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const policyUpdatePayload: Record<string, unknown> = {
    requireMfa: toBoolean(input.requireMfa, true),
    requireAdminPasskey: toBoolean(input.requireAdminPasskey, false),
    requireStepUpForExport: toBoolean(input.requireStepUpForExport, true),
    restrictExternalSharing: toBoolean(input.restrictExternalSharing, false),
    restrictQuickUnlock: toBoolean(input.restrictQuickUnlock, true),
    sessionTimeoutMinutes: Math.max(5, Math.min(43200, toInt(input.sessionTimeoutMinutes, 30))),
    requireDeviceApproval: toBoolean(input.requireDeviceApproval, false),
  };
  const defaultsPatch = toRecord(options.vaultGovernanceDefaults);
  const defaultsPayload: Record<string, unknown> = {};
  if (Object.prototype.hasOwnProperty.call(defaultsPatch, 'exportStepUpMode')) {
    defaultsPayload.exportStepUpMode = toVaultGovernanceToggleMode(defaultsPatch.exportStepUpMode);
  }
  if (Object.prototype.hasOwnProperty.call(defaultsPatch, 'deviceApprovalMode')) {
    defaultsPayload.deviceApprovalMode = toVaultGovernanceToggleMode(defaultsPatch.deviceApprovalMode);
  }
  if (Object.prototype.hasOwnProperty.call(defaultsPatch, 'accessApprovalMode')) {
    defaultsPayload.accessApprovalMode = toVaultAccessApprovalMode(defaultsPatch.accessApprovalMode);
  }
  if (Object.prototype.hasOwnProperty.call(defaultsPatch, 'sensitivityAccessApprovalModes')) {
    const sensitivityPatch = toRecord(defaultsPatch.sensitivityAccessApprovalModes);
    const sensitivityPayload: Record<string, unknown> = {};
    if (Object.prototype.hasOwnProperty.call(sensitivityPatch, 'standard')) {
      sensitivityPayload.standard = toEffectiveVaultAccessApprovalMode(sensitivityPatch.standard, 'standard');
    }
    if (Object.prototype.hasOwnProperty.call(sensitivityPatch, 'sensitive')) {
      sensitivityPayload.sensitive = toEffectiveVaultAccessApprovalMode(sensitivityPatch.sensitive, 'require_approval');
    }
    if (Object.prototype.hasOwnProperty.call(sensitivityPatch, 'critical')) {
      sensitivityPayload.critical = toEffectiveVaultAccessApprovalMode(sensitivityPatch.critical, 'require_owner');
    }
    if (Object.keys(sensitivityPayload).length > 0) {
      defaultsPayload.sensitivityAccessApprovalModes = sensitivityPayload;
    }
  }
  if (Object.keys(defaultsPayload).length > 0) {
    policyUpdatePayload.vaultGovernanceDefaults = defaultsPayload;
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/policies`),
    policyUpdatePayload,
    getAuthConfigOrThrow(),
  );
  const policyPayload = toRecord(response.data?.policy);

  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    policy: {
      requireMfa: toBoolean(policyPayload.requireMfa, toBoolean(input.requireMfa, true)),
      requireAdminPasskey: toBoolean(policyPayload.requireAdminPasskey, toBoolean(input.requireAdminPasskey, false)),
      requireStepUpForExport: toBoolean(policyPayload.requireStepUpForExport, toBoolean(input.requireStepUpForExport, true)),
      restrictExternalSharing: toBoolean(policyPayload.restrictExternalSharing, toBoolean(input.restrictExternalSharing, false)),
      restrictQuickUnlock: toBoolean(policyPayload.restrictQuickUnlock, toBoolean(input.restrictQuickUnlock, true)),
      sessionTimeoutMinutes: Math.max(5, Math.min(43200, toInt(policyPayload.sessionTimeoutMinutes, input.sessionTimeoutMinutes || 30))),
      requireDeviceApproval: toBoolean(policyPayload.requireDeviceApproval, toBoolean(input.requireDeviceApproval, false)),
    },
    vaultGovernanceDefaults: normalizeVaultGovernanceDefaultsPayload(response.data?.vaultGovernanceDefaults),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function fetchOrganizationPolicyEngineRules(
  organizationId: string,
): Promise<OrganizationPolicyEngineSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/policy-engine/rules`),
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.rules) ? response.data.rules : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    rules: rows
      .map((row: unknown) => normalizePolicyEngineRulePayload(toRecord(row)))
      .filter((entry: OrganizationPolicyEngineRule) => Boolean(entry.id && entry.name)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationPolicyEngineRules(
  organizationId: string,
  rules: OrganizationPolicyEngineRule[],
): Promise<OrganizationPolicyEngineSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/policy-engine/rules`),
    {
      rules: Array.isArray(rules) ? rules : [],
    },
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.rules) ? response.data.rules : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    rules: rows
      .map((row: unknown) => normalizePolicyEngineRulePayload(toRecord(row)))
      .filter((entry: OrganizationPolicyEngineRule) => Boolean(entry.id && entry.name)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function listOrganizationProvisioningEvents(
  organizationId: string,
  options?: {
    limit?: number;
    provider?: OrganizationProvisioningEventProvider | 'all';
    status?: OrganizationProvisioningEventStatus | 'all';
    q?: string;
    from?: string;
    to?: string;
  },
): Promise<OrganizationProvisioningEvent[]> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) return [];
  const params: Record<string, string | number> = {
    limit: Math.max(1, Math.min(200, toInt(options?.limit, 50))),
  };
  if (options?.provider && options.provider !== 'all') {
    params.provider = options.provider;
  }
  if (options?.status && options.status !== 'all') {
    params.status = options.status;
  }
  if (options?.q) {
    params.q = String(options.q).trim();
  }
  if (options?.from) {
    params.from = String(options.from).trim();
  }
  if (options?.to) {
    params.to = String(options.to).trim();
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/identity/provisioning-events`),
    {
      ...getAuthConfigOrThrow(),
      params,
    },
  );
  const rows = Array.isArray(response.data?.events) ? response.data.events : [];
  return rows.map((row: Record<string, unknown>) => {
    const actorPayload = toRecord(row.actor);
    const metadata = row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata)
      ? (row.metadata as Record<string, unknown>)
      : null;
    return {
      id: toStringOrEmpty(row.id),
      actionType: toStringOrEmpty(row.actionType),
      targetType: toStringOrEmpty(row.targetType),
      targetId: toStringOrEmpty(row.targetId),
      provider: toProvisioningEventProvider(row.provider),
      status: toProvisioningEventStatus(row.status),
      summary: toStringOrEmpty(row.summary),
      details: toStringOrEmpty(row.details),
      metadata,
      createdAt: toIsoOrEmpty(row.createdAt),
      actor: actorPayload.memberId ? {
        memberId: toStringOrEmpty(actorPayload.memberId),
        role: (toStringOrEmpty(actorPayload.role) || 'member') as OrganizationRole,
        email: toStringOrEmpty(actorPayload.email),
      } : null,
    } as OrganizationProvisioningEvent;
  }).filter((event: OrganizationProvisioningEvent) => Boolean(event.id));
}

export async function triggerOrganizationScimSyncNow(
  organizationId: string,
  input?: {
    syncedMembers?: number;
    syncedGroups?: number;
    failedMembers?: number;
    connector?: OrganizationScimSyncConnectorInput;
  },
): Promise<{
  organizationId: string;
  settings: OrganizationIdentitySettings;
  sync: OrganizationScimSyncResult;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const connector = toRecord(input?.connector);
  const connectorPayload = Object.keys(connector).length > 0
    ? {
      endpoint: toStringOrEmpty(connector.endpoint),
      providerPreset: toStringOrEmpty(connector.providerPreset),
      attributeMapping: toRecord(connector.attributeMapping),
      authType: toStringOrEmpty(connector.authType),
      authorizationHeader: toStringOrEmpty(connector.authorizationHeader),
      bearerToken: toStringOrEmpty(connector.bearerToken),
      basicUsername: toStringOrEmpty(connector.basicUsername),
      basicPassword: toStringOrEmpty(connector.basicPassword),
      timeoutMs: Math.max(1000, Math.min(15000, toInt(connector.timeoutMs, 7000))),
      pageSize: Math.max(1, Math.min(500, toInt(connector.pageSize, 100))),
      maxPages: Math.max(1, Math.min(50, toInt(connector.maxPages, 10))),
      skipGroups: toBoolean(connector.skipGroups, false),
      headers: toRecord(connector.headers),
    }
    : undefined;
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/identity/scim-sync-now`),
    {
      syncedMembers: Math.max(0, toInt(input?.syncedMembers, 0)),
      syncedGroups: Math.max(0, toInt(input?.syncedGroups, 0)),
      failedMembers: Math.max(0, toInt(input?.failedMembers, 0)),
      ...(connectorPayload ? { connector: connectorPayload } : {}),
    },
    getAuthConfigOrThrow(),
  );
  const syncPayload = toRecord(response.data?.sync);
  const syncErrorPayload = toRecord(syncPayload.error);
  const syncWarnings = Array.isArray(syncPayload.warnings) ? syncPayload.warnings.map((row) => toStringOrEmpty(row)).filter(Boolean) : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    settings: normalizeIdentitySettingsPayload(toRecord(response.data?.settings)),
    sync: {
      provider: toProvisioningEventProvider(syncPayload.provider),
      status: toProvisioningEventStatus(syncPayload.status),
      mode: toStringOrEmpty(syncPayload.mode),
      scimProviderPreset: ORGANIZATION_SCIM_PROVIDER_PRESET_OPTIONS.some(
        (preset) => preset.id === toStringOrEmpty(syncPayload.scimProviderPreset),
      )
        ? (toStringOrEmpty(syncPayload.scimProviderPreset) as OrganizationScimProviderPreset)
        : undefined,
      syncedMembers: Math.max(0, toInt(syncPayload.syncedMembers, 0)),
      syncedGroups: Math.max(0, toInt(syncPayload.syncedGroups, 0)),
      discoveredMembers: Math.max(0, toInt(syncPayload.discoveredMembers, 0)),
      discoveredGroups: Math.max(0, toInt(syncPayload.discoveredGroups, 0)),
      failedMembers: Math.max(0, toInt(syncPayload.failedMembers, 0)),
      warningCount: Math.max(0, toInt(syncPayload.warningCount, syncWarnings.length)),
      warnings: syncWarnings,
      error: Object.keys(syncErrorPayload).length > 0 ? {
        code: toStringOrEmpty(syncErrorPayload.code) || undefined,
        message: toStringOrEmpty(syncErrorPayload.message) || undefined,
        httpStatus: Math.max(0, toInt(syncErrorPayload.httpStatus, 0)),
        statusText: toStringOrEmpty(syncErrorPayload.statusText) || undefined,
        resource: toStringOrEmpty(syncErrorPayload.resource) || undefined,
      } : null,
      latencyMs: Math.max(0, toInt(syncPayload.latencyMs, 0)),
      timestamp: toIsoOrEmpty(syncPayload.timestamp),
    },
  };
}

export async function testOrganizationIdentityProvider(
  organizationId: string,
  input: {
    provider: OrganizationProvisioningEventProvider | 'idp';
    endpoint: string;
    providerPreset?: OrganizationScimProviderPreset;
    method?: 'GET' | 'POST';
    timeoutMs?: number;
    authType?: OrganizationScimSyncConnectorInput['authType'];
    authorizationHeader?: string;
    bearerToken?: string;
    basicUsername?: string;
    basicPassword?: string;
    headers?: Record<string, string>;
  },
): Promise<OrganizationIdentityConnectivityTestResult> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const endpoint = String(input.endpoint || '').trim();
  if (!endpoint) {
    throw new Error('Provider endpoint is required.');
  }
  const method = input.method === 'POST' ? 'POST' : 'GET';
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/identity/providers/test`),
    {
      provider: input.provider,
      endpoint,
      providerPreset: toStringOrEmpty(input.providerPreset),
      method,
      timeoutMs: Math.max(1000, Math.min(15000, toInt(input.timeoutMs, 5000))),
      authType: toStringOrEmpty(input.authType),
      authorizationHeader: toStringOrEmpty(input.authorizationHeader),
      bearerToken: toStringOrEmpty(input.bearerToken),
      basicUsername: toStringOrEmpty(input.basicUsername),
      basicPassword: toStringOrEmpty(input.basicPassword),
      headers: toRecord(input.headers),
    },
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    provider: toProvisioningEventProvider(response.data?.provider),
    endpoint: toStringOrEmpty(response.data?.endpoint),
    method: String(response.data?.method || '').trim().toUpperCase() === 'POST' ? 'POST' : 'GET',
    scimProviderPreset: ORGANIZATION_SCIM_PROVIDER_PRESET_OPTIONS.some(
      (preset) => preset.id === toStringOrEmpty(response.data?.scimProviderPreset),
    )
      ? (toStringOrEmpty(response.data?.scimProviderPreset) as OrganizationScimProviderPreset)
      : undefined,
    status: toProvisioningEventStatus(response.data?.status),
    httpStatus: Math.max(0, toInt(response.data?.httpStatus, 0)),
    statusText: toStringOrEmpty(response.data?.statusText),
    latencyMs: Math.max(0, toInt(response.data?.latencyMs, 0)),
    error: toStringOrEmpty(response.data?.error) || null,
    testedAt: toIsoOrEmpty(response.data?.testedAt),
  };
}

export async function fetchOrganizationApprovalConfig(
  organizationId: string,
): Promise<{
  organizationId: string;
  config: OrganizationApprovalConfig;
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/approvals/config`),
    getAuthConfigOrThrow(),
  );
  const configPayload = toRecord(response.data?.config);
  const matrixRows = Array.isArray(configPayload.matrix) ? configPayload.matrix : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    config: {
      matrix: matrixRows
        .map((row) => normalizeApprovalMatrixEntryPayload(toRecord(row)))
        .filter((entry: OrganizationApprovalConfigMatrixEntry) => Boolean(entry.id)),
      autoDenyAfterMinutes: Math.max(15, Math.min(43200, toInt(configPayload.autoDenyAfterMinutes, 1440))),
      updatedAt: toIsoOrEmpty(configPayload.updatedAt),
    },
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationApprovalConfig(
  organizationId: string,
  config: OrganizationApprovalConfig,
): Promise<{
  organizationId: string;
  config: OrganizationApprovalConfig;
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/approvals/config`),
    {
      config,
    },
    getAuthConfigOrThrow(),
  );
  const configPayload = toRecord(response.data?.config);
  const matrixRows = Array.isArray(configPayload.matrix) ? configPayload.matrix : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    config: {
      matrix: matrixRows
        .map((row) => normalizeApprovalMatrixEntryPayload(toRecord(row)))
        .filter((entry: OrganizationApprovalConfigMatrixEntry) => Boolean(entry.id)),
      autoDenyAfterMinutes: Math.max(15, Math.min(43200, toInt(configPayload.autoDenyAfterMinutes, 1440))),
      updatedAt: toIsoOrEmpty(configPayload.updatedAt),
    },
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function listOrganizationApprovalQueue(
  organizationId: string,
  signal?: AbortSignal,
): Promise<{
  pending: OrganizationApprovalQueueEntry[];
  total: number;
  config: OrganizationApprovalConfig;
  generatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    return {
      pending: [],
      total: 0,
      config: {
        matrix: [],
        autoDenyAfterMinutes: 1440,
        updatedAt: '',
      },
      generatedAt: '',
    };
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/approvals/queue`),
    { ...getAuthConfigOrThrow(), signal },
  );
  const rows = Array.isArray(response.data?.pending) ? response.data.pending : [];
  const configPayload = toRecord(response.data?.config);
  const matrixRows = Array.isArray(configPayload.matrix) ? configPayload.matrix : [];
  return {
    pending: rows.map((row: Record<string, unknown>) => {
      const permissionsPayload = toRecord(row.permissions);
      const approvalRows = Array.isArray(row.approvals) ? row.approvals : [];
      const allowedRoleRows = Array.isArray(row.allowedRoles) ? row.allowedRoles : [];
      const vaultGovernancePayload = toRecord(row.vaultGovernance);
      return {
        memberId: toStringOrEmpty(row.memberId),
        memberRole: (toStringOrEmpty(row.memberRole) || 'member') as OrganizationRole,
        memberEmail: toStringOrEmpty(row.memberEmail),
        vaultId: toStringOrEmpty(row.vaultId),
        vaultNameEncrypted: toStringOrEmpty(row.vaultNameEncrypted),
        vaultDescriptionEncrypted: toStringOrEmpty(row.vaultDescriptionEncrypted),
        vaultName: extractEncryptedText(toStringOrEmpty(row.vaultNameEncrypted), ['name']) || toStringOrEmpty(row.vaultName),
        vaultDescription: extractEncryptedText(toStringOrEmpty(row.vaultDescriptionEncrypted), ['description']) || toStringOrEmpty(row.vaultDescription),
        vaultStatus: toStringOrEmpty(row.vaultStatus),
        permissions: {
          canRead: toBoolean(permissionsPayload.canRead, false),
          canWrite: toBoolean(permissionsPayload.canWrite, false),
          canManage: toBoolean(permissionsPayload.canManage, false),
          canExport: toBoolean(permissionsPayload.canExport, false),
        },
        reason: toStringOrEmpty(row.reason),
        requestKey: toStringOrEmpty(row.requestKey),
        riskLevel: toApprovalRiskLevel(row.riskLevel),
        requiredApprovals: Math.max(1, Math.min(5, toInt(row.requiredApprovals, 1))),
        approvedCount: Math.max(0, toInt(row.approvedCount, 0)),
        deniedCount: Math.max(0, toInt(row.deniedCount, 0)),
        ownerRequirementPending: toBoolean(row.ownerRequirementPending, false),
        readyForIssuance: toBoolean(row.readyForIssuance, false),
        status: toApprovalDecisionStatus(row.status),
        escalateAt: toIsoOrEmpty(row.escalateAt),
        canActorDecide: toBoolean(row.canActorDecide, false),
        allowedRoles: Array.from(new Set(
          allowedRoleRows
            .map((entry: unknown) => String(entry || '').trim().toLowerCase())
            .filter((entry): entry is OrganizationRole => entry === 'owner' || entry === 'admin' || entry === 'manager' || entry === 'member' || entry === 'guest' || entry === 'auditor'),
        )),
        approvals: approvalRows.map((approval) => {
          const payload = toRecord(approval);
          return {
            actorMemberId: toStringOrEmpty(payload.actorMemberId),
            actorRole: (toStringOrEmpty(payload.actorRole) || 'member') as OrganizationRole,
            decision: (toStringOrEmpty(payload.decision) === 'deny' ? 'deny' : 'approve') as 'approve' | 'deny',
            reason: toStringOrEmpty(payload.reason),
            decidedAt: toIsoOrEmpty(payload.decidedAt),
          };
        }),
        vaultGovernance: {
          sensitivity: toVaultGovernanceSensitivity(vaultGovernancePayload.sensitivity),
          accessApprovalMode: toEffectiveVaultAccessApprovalMode(vaultGovernancePayload.accessApprovalMode),
          effectiveApprovalRisk: toApprovalRiskLevel(vaultGovernancePayload.effectiveApprovalRisk),
        },
      } as OrganizationApprovalQueueEntry;
    }).filter((entry: OrganizationApprovalQueueEntry) => Boolean(entry.requestKey)),
    total: Math.max(0, toInt(response.data?.total, 0)),
    config: {
      matrix: matrixRows
        .map((row) => normalizeApprovalMatrixEntryPayload(toRecord(row)))
        .filter((entry: OrganizationApprovalConfigMatrixEntry) => Boolean(entry.id)),
      autoDenyAfterMinutes: Math.max(15, Math.min(43200, toInt(configPayload.autoDenyAfterMinutes, 1440))),
      updatedAt: toIsoOrEmpty(configPayload.updatedAt),
    },
    generatedAt: toIsoOrEmpty(response.data?.generatedAt),
  };
}

export async function decideOrganizationApproval(
  organizationId: string,
  input: {
    memberId: string;
    vaultId: string;
    decision: 'approve' | 'deny';
    reason?: string;
  },
): Promise<OrganizationApprovalDecisionResult> {
  const safeOrgId = String(organizationId || '').trim();
  const memberId = String(input.memberId || '').trim();
  const vaultId = String(input.vaultId || '').trim();
  if (!safeOrgId || !memberId || !vaultId) {
    throw new Error('Organization id, member id, and vault id are required.');
  }
  const decision = input.decision === 'deny' ? 'deny' : 'approve';
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/approvals/grants/${memberId}/${vaultId}/decision`),
    {
      decision,
      reason: String(input.reason || '').trim(),
    },
    getAuthConfigOrThrow(),
  );
  const approvalRows = Array.isArray(response.data?.approvals) ? response.data.approvals : [];
  return {
    requestKey: toStringOrEmpty(response.data?.requestKey),
    status: toApprovalDecisionStatus(response.data?.status),
    riskLevel: toApprovalRiskLevel(response.data?.riskLevel),
    requiredApprovals: Math.max(1, Math.min(5, toInt(response.data?.requiredApprovals, 1))),
    approvedCount: Math.max(0, toInt(response.data?.approvedCount, 0)),
    deniedCount: Math.max(0, toInt(response.data?.deniedCount, 0)),
    readyForIssuance: toBoolean(response.data?.readyForIssuance, false),
    ownerRequirementPending: toBoolean(response.data?.ownerRequirementPending, false),
    escalateAt: toIsoOrEmpty(response.data?.escalateAt),
    approvals: approvalRows.map((approval: unknown) => {
      const payload = toRecord(approval);
      return {
        actorMemberId: toStringOrEmpty(payload.actorMemberId),
        actorRole: (toStringOrEmpty(payload.actorRole) || 'member') as OrganizationRole,
        decision: (toStringOrEmpty(payload.decision) === 'deny' ? 'deny' : 'approve') as 'approve' | 'deny',
        reason: toStringOrEmpty(payload.reason),
        decidedAt: toIsoOrEmpty(payload.decidedAt),
      };
    }),
  };
}

export async function fetchOrganizationReportTemplates(
  organizationId: string,
): Promise<{
  organizationId: string;
  templates: OrganizationReportTemplate[];
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/reports/templates`),
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.templates) ? response.data.templates : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    templates: rows
      .map((row: unknown) => normalizeReportTemplatePayload(toRecord(row)))
      .filter((entry: OrganizationReportTemplate) => Boolean(entry.id)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationReportTemplates(
  organizationId: string,
  templates: OrganizationReportTemplate[],
): Promise<{
  organizationId: string;
  templates: OrganizationReportTemplate[];
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/reports/templates`),
    { templates },
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.templates) ? response.data.templates : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    templates: rows
      .map((row: unknown) => normalizeReportTemplatePayload(toRecord(row)))
      .filter((entry: OrganizationReportTemplate) => Boolean(entry.id)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function fetchOrganizationReportSchedules(
  organizationId: string,
): Promise<{
  organizationId: string;
  schedules: OrganizationReportSchedule[];
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/reports/schedules`),
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.schedules) ? response.data.schedules : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    schedules: rows
      .map((row: unknown) => normalizeReportSchedulePayload(toRecord(row)))
      .filter((entry: OrganizationReportSchedule) => Boolean(entry.id)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationReportSchedules(
  organizationId: string,
  schedules: OrganizationReportSchedule[],
): Promise<{
  organizationId: string;
  schedules: OrganizationReportSchedule[];
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/reports/schedules`),
    { schedules },
    getAuthConfigOrThrow(),
  );
  const rows = Array.isArray(response.data?.schedules) ? response.data.schedules : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    schedules: rows
      .map((row: unknown) => normalizeReportSchedulePayload(toRecord(row)))
      .filter((entry: OrganizationReportSchedule) => Boolean(entry.id)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function fetchOrganizationReportCompliance(
  organizationId: string,
  options?: {
    limit?: number;
    status?: OrganizationReportComplianceAttestationStatus | 'all';
  },
): Promise<OrganizationReportComplianceSnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/reports/compliance`),
    {
      ...getAuthConfigOrThrow(),
      params: {
        limit: Math.max(1, Math.min(300, toInt(options?.limit, 50))),
        status: options?.status && options.status !== 'all' ? options.status : undefined,
      },
    },
  );
  const mappingRows = Array.isArray(response.data?.controlMappings) ? response.data.controlMappings : [];
  const attestationRows = Array.isArray(response.data?.attestations) ? response.data.attestations : [];
  const workflowPayload = toRecord(response.data?.reviewWorkflow);
  const statsPayload = toRecord(response.data?.stats);
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    controlMappings: mappingRows
      .map((row: unknown) => normalizeReportComplianceControlMappingPayload(toRecord(row)))
      .filter((entry: OrganizationReportComplianceControlMapping) => Boolean(entry.id)),
    reviewWorkflow: normalizeReportComplianceReviewWorkflowPayload(workflowPayload),
    attestations: attestationRows
      .map((row: unknown) => normalizeReportComplianceAttestationPayload(toRecord(row)))
      .filter((entry: OrganizationReportComplianceAttestation) => Boolean(entry.id)),
    totalAttestations: Math.max(0, toInt(response.data?.totalAttestations, attestationRows.length)),
    stats: normalizeReportComplianceStatsPayload(statsPayload),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationReportComplianceControlMappings(
  organizationId: string,
  controlMappings: OrganizationReportComplianceControlMapping[],
): Promise<{
  organizationId: string;
  controlMappings: OrganizationReportComplianceControlMapping[];
  stats: OrganizationReportComplianceStats;
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/reports/compliance/control-mappings`),
    { controlMappings },
    getAuthConfigOrThrow(),
  );
  const mappingRows = Array.isArray(response.data?.controlMappings) ? response.data.controlMappings : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    controlMappings: mappingRows
      .map((row: unknown) => normalizeReportComplianceControlMappingPayload(toRecord(row)))
      .filter((entry: OrganizationReportComplianceControlMapping) => Boolean(entry.id)),
    stats: normalizeReportComplianceStatsPayload(toRecord(response.data?.stats)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function fetchOrganizationReportComplianceReviewWorkflow(
  organizationId: string,
): Promise<{
  organizationId: string;
  reviewWorkflow: OrganizationReportComplianceReviewWorkflow;
  stats: OrganizationReportComplianceStats;
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/reports/compliance/review-workflow`),
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    reviewWorkflow: normalizeReportComplianceReviewWorkflowPayload(toRecord(response.data?.reviewWorkflow)),
    stats: normalizeReportComplianceStatsPayload(toRecord(response.data?.stats)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationReportComplianceReviewWorkflow(
  organizationId: string,
  workflow: Partial<OrganizationReportComplianceReviewWorkflow>,
): Promise<{
  organizationId: string;
  reviewWorkflow: OrganizationReportComplianceReviewWorkflow;
  stats: OrganizationReportComplianceStats;
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/reports/compliance/review-workflow`),
    {
      reviewWorkflow: workflow,
    },
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    reviewWorkflow: normalizeReportComplianceReviewWorkflowPayload(toRecord(response.data?.reviewWorkflow)),
    stats: normalizeReportComplianceStatsPayload(toRecord(response.data?.stats)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function createOrganizationReportComplianceAttestation(
  organizationId: string,
  input: {
    mappingId?: string;
    evidencePackId?: string;
    reportType?: OrganizationReportTypeExtended;
    requiredApprovals?: number;
    summary?: string;
  },
): Promise<{
  organizationId: string;
  attestation: OrganizationReportComplianceAttestation;
  stats: OrganizationReportComplianceStats;
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/reports/compliance/attestations`),
    {
      attestation: {
        mappingId: String(input.mappingId || '').trim() || undefined,
        evidencePackId: String(input.evidencePackId || '').trim() || undefined,
        reportType: input.reportType,
        requiredApprovals: input.requiredApprovals,
        summary: String(input.summary || '').trim() || undefined,
      },
    },
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    attestation: normalizeReportComplianceAttestationPayload(toRecord(response.data?.attestation)),
    stats: normalizeReportComplianceStatsPayload(toRecord(response.data?.stats)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function decideOrganizationReportComplianceAttestation(
  organizationId: string,
  attestationId: string,
  input: {
    decision: OrganizationReportComplianceAttestationDecision;
    reason?: string;
  },
): Promise<{
  organizationId: string;
  attestation: OrganizationReportComplianceAttestation;
  stats: OrganizationReportComplianceStats;
  updatedAt: string;
}> {
  const safeOrgId = String(organizationId || '').trim();
  const safeAttestationId = String(attestationId || '').trim();
  if (!safeOrgId || !safeAttestationId) {
    throw new Error('Organization id and attestation id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/reports/compliance/attestations/${safeAttestationId}/decision`),
    {
      decision: input.decision,
      reason: String(input.reason || '').trim() || undefined,
    },
    getAuthConfigOrThrow(),
  );
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    attestation: normalizeReportComplianceAttestationPayload(toRecord(response.data?.attestation)),
    stats: normalizeReportComplianceStatsPayload(toRecord(response.data?.stats)),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function generateOrganizationReport(
  organizationId: string,
  input: {
    type: OrganizationReportTypeExtended;
    rangeDays?: number;
    roleFilter?: OrganizationRole | 'all';
    actionFilter?: string;
    targetTypeFilter?: string;
    limit?: number;
  },
): Promise<{
  organizationId: string;
  report: OrganizationGeneratedReport;
}> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/reports/generate`),
    {
      type: input.type,
      rangeDays: Math.max(1, Math.min(3650, toInt(input.rangeDays, 30))),
      roleFilter: input.roleFilter || 'all',
      actionFilter: String(input.actionFilter || '').trim(),
      targetTypeFilter: String(input.targetTypeFilter || '').trim(),
      limit: Math.max(1, Math.min(5000, toInt(input.limit, 1000))),
    },
    getAuthConfigOrThrow(),
  );
  const reportPayload = toRecord(response.data?.report);
  const rows = Array.isArray(reportPayload.rows) ? reportPayload.rows : [];
  const columns = Array.isArray(reportPayload.columns) ? reportPayload.columns : [];
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    report: {
      type: toReportTypeExtended(reportPayload.type),
      rangeDays: Math.max(1, Math.min(3650, toInt(reportPayload.rangeDays, 30))),
      roleFilter: (String(reportPayload.roleFilter || '').trim().toLowerCase() === 'all'
        ? 'all'
        : ((String(reportPayload.roleFilter || '').trim().toLowerCase() as OrganizationRole) || 'all')),
      actionFilter: toStringOrEmpty(reportPayload.actionFilter),
      targetTypeFilter: toStringOrEmpty(reportPayload.targetTypeFilter),
      generatedAt: toIsoOrEmpty(reportPayload.generatedAt),
      rowCount: Math.max(0, toInt(reportPayload.rowCount, rows.length)),
      columns: columns.map((entry: unknown) => String(entry || '')).filter(Boolean),
      rows: rows.map((row: unknown) => toRecord(row)),
    },
  };
}

export async function runOrganizationReportScheduleNow(
  organizationId: string,
  scheduleId: string,
): Promise<{
  organizationId: string;
  scheduleId: string;
  executedAt: string;
  rowCount: number;
  reportType: OrganizationReportTypeExtended;
  rangeDays: number;
  sampleRows: Array<Record<string, unknown>>;
  schedule: OrganizationReportSchedule | null;
}> {
  const safeOrgId = String(organizationId || '').trim();
  const safeScheduleId = String(scheduleId || '').trim();
  if (!safeOrgId || !safeScheduleId) {
    throw new Error('Organization id and schedule id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/reports/schedules/${safeScheduleId}/run-now`),
    {},
    getAuthConfigOrThrow(),
  );
  const sampleRows = Array.isArray(response.data?.sampleRows) ? response.data.sampleRows : [];
  const schedulePayload = response.data?.schedule ? toRecord(response.data.schedule) : null;
  return {
    organizationId: toStringOrEmpty(response.data?.organizationId),
    scheduleId: toStringOrEmpty(response.data?.scheduleId),
    executedAt: toIsoOrEmpty(response.data?.executedAt),
    rowCount: Math.max(0, toInt(response.data?.rowCount, 0)),
    reportType: toReportTypeExtended(response.data?.reportType),
    rangeDays: Math.max(1, Math.min(3650, toInt(response.data?.rangeDays, 30))),
    sampleRows: sampleRows.map((row: unknown) => toRecord(row)),
    schedule: schedulePayload ? normalizeReportSchedulePayload(schedulePayload) : null,
  };
}

export async function listOrganizationContinuityPackages(
  organizationId: string,
  options?: { includeArchived?: boolean },
): Promise<OrganizationContinuityPackageSummary[]> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) return [];
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/continuity/packages`),
    {
      ...getAuthConfigOrThrow(),
      params: options?.includeArchived ? { includeArchived: 'true' } : undefined,
    },
  );
  const rows = Array.isArray(response.data?.packages) ? response.data.packages : [];
  return rows.map((row: Record<string, unknown>) => ({
    id: toStringOrEmpty(row.id),
    policyType: toStringOrEmpty(row.policyType),
    status: toContinuityPackageStatus(row.status),
    packageCiphertext: toStringOrEmpty(row.packageCiphertext),
    createdAt: toStringOrEmpty(row.createdAt),
    updatedAt: toStringOrEmpty(row.updatedAt),
  })).filter((entry: OrganizationContinuityPackageSummary) => Boolean(entry.id));
}

export async function createOrganizationContinuityPackage(
  organizationId: string,
  input: {
    policyType: string;
    packageCiphertext?: string;
    status?: OrganizationContinuityPackageStatus;
  },
): Promise<OrganizationContinuityPackageSummary> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const policyType = String(input.policyType || '').trim().toLowerCase();
  if (!policyType) {
    throw new Error('Policy type is required.');
  }
  const fallbackCiphertext = encodeBase64Utf8(JSON.stringify({
    v: 1,
    type: 'continuity-package-fallback',
    policyType,
    createdAt: new Date().toISOString(),
  }));
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/continuity/packages`),
    {
      policyType,
      packageCiphertext: String(input.packageCiphertext || '').trim() || fallbackCiphertext,
      status: input.status || 'active',
    },
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    policyType: toStringOrEmpty(response.data?.policyType),
    status: toContinuityPackageStatus(response.data?.status),
    packageCiphertext: toStringOrEmpty(response.data?.packageCiphertext),
    createdAt: toStringOrEmpty(response.data?.createdAt),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function updateOrganizationContinuityPackageStatus(
  organizationId: string,
  packageId: string,
  status: OrganizationContinuityPackageStatus,
): Promise<OrganizationContinuityPackageSummary> {
  const safeOrgId = String(organizationId || '').trim();
  const safePackageId = String(packageId || '').trim();
  if (!safeOrgId || !safePackageId) {
    throw new Error('Organization id and package id are required.');
  }
  const response = await axios.put(
    apiUrl(`/api/orgs/${safeOrgId}/continuity/packages/${safePackageId}/status`),
    {
      status,
    },
    getAuthConfigOrThrow(),
  );
  return {
    id: toStringOrEmpty(response.data?.id),
    policyType: toStringOrEmpty(response.data?.policyType),
    status: toContinuityPackageStatus(response.data?.status),
    packageCiphertext: toStringOrEmpty(response.data?.packageCiphertext),
    createdAt: toStringOrEmpty(response.data?.createdAt),
    updatedAt: toStringOrEmpty(response.data?.updatedAt),
  };
}

export async function listOrganizationDeviceSessions(
  organizationId: string,
  options?: { includeRevoked?: boolean },
): Promise<{ sessions: OrganizationDeviceSessionSummary[]; stats: OrganizationDeviceSessionStats }> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    return {
      sessions: [],
      stats: {
        total: 0,
        active: 0,
        expired: 0,
        revoked: 0,
        uniqueDevices: 0,
        membersWithSessions: 0,
      },
    };
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/device-sessions`),
    {
      ...getAuthConfigOrThrow(),
      params: options?.includeRevoked ? { includeRevoked: 'true' } : undefined,
    },
  );
  const rows = Array.isArray(response.data?.sessions) ? response.data.sessions : [];
  const stats = toRecord(response.data?.stats);
  return {
    sessions: rows.map((row: Record<string, unknown>) => ({
      sessionId: toStringOrEmpty(row.sessionId),
      memberId: toStringOrEmpty(row.memberId),
      memberEmail: toStringOrEmpty(row.memberEmail),
      memberRole: (toStringOrEmpty(row.memberRole) || 'member') as OrganizationRole,
      memberStatus: toStringOrEmpty(row.memberStatus),
      status: toOrganizationDeviceSessionStatus(row.status),
      createdAt: toStringOrEmpty(row.createdAt),
      lastSeenAt: toStringOrEmpty(row.lastSeenAt),
      expiresAt: toStringOrEmpty(row.expiresAt),
      revokedAt: toStringOrEmpty(row.revokedAt),
      deviceId: toStringOrEmpty(row.deviceId),
      deviceLabel: toStringOrEmpty(row.deviceLabel),
      deviceNumber: row.deviceNumber === null || typeof row.deviceNumber === 'undefined' ? null : toInt(row.deviceNumber, 0),
      deviceLastSeenAt: toStringOrEmpty(row.deviceLastSeenAt),
      deviceKeyRegisteredAt: toStringOrEmpty(row.deviceKeyRegisteredAt),
      stepUpAt: toStringOrEmpty(row.stepUpAt),
      stepUpMethod: toStringOrEmpty(row.stepUpMethod),
    })).filter((entry: OrganizationDeviceSessionSummary) => Boolean(entry.sessionId)),
    stats: {
      total: Math.max(0, toInt(stats.total, 0)),
      active: Math.max(0, toInt(stats.active, 0)),
      expired: Math.max(0, toInt(stats.expired, 0)),
      revoked: Math.max(0, toInt(stats.revoked, 0)),
      uniqueDevices: Math.max(0, toInt(stats.uniqueDevices, 0)),
      membersWithSessions: Math.max(0, toInt(stats.membersWithSessions, 0)),
    },
  };
}

export async function revokeOrganizationDeviceSession(
  organizationId: string,
  sessionId: string,
  input?: { reason?: string },
): Promise<{ sessionId: string; memberId: string; memberRole: OrganizationRole; status: OrganizationDeviceSessionStatus; revokedAt: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeSessionId = String(sessionId || '').trim();
  if (!safeOrgId || !safeSessionId) {
    throw new Error('Organization id and session id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/device-sessions/${safeSessionId}/revoke`),
    {
      reason: String(input?.reason || '').trim() || undefined,
    },
    getAuthConfigOrThrow(),
  );
  return {
    sessionId: toStringOrEmpty(response.data?.sessionId),
    memberId: toStringOrEmpty(response.data?.memberId),
    memberRole: (toStringOrEmpty(response.data?.memberRole) || 'member') as OrganizationRole,
    status: toOrganizationDeviceSessionStatus(response.data?.status),
    revokedAt: toStringOrEmpty(response.data?.revokedAt),
  };
}

export async function fetchOrganizationKeyHierarchy(
  organizationId: string,
): Promise<OrganizationKeyHierarchySnapshot> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.get(
    apiUrl(`/api/orgs/${safeOrgId}/security/key-hierarchy`),
    getAuthConfigOrThrow(),
  );
  const keyHierarchyPayload = toRecord(response.data?.keyHierarchy);
  return normalizeOrganizationKeyHierarchyPayload({
    organizationId: toStringOrEmpty(response.data?.organizationId) || safeOrgId,
    ...keyHierarchyPayload,
  });
}

export async function rotateOrganizationVaultKeyState(
  organizationId: string,
  vaultId: string,
  input?: { reason?: string },
): Promise<{ vaultId: string; keyVersion: number; status: OrganizationVaultKeyStateStatus; lastRotatedAt: string; updatedAt: string }> {
  const safeOrgId = String(organizationId || '').trim();
  const safeVaultId = String(vaultId || '').trim();
  if (!safeOrgId || !safeVaultId) {
    throw new Error('Organization id and vault id are required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/vaults/${safeVaultId}/rotate-key-state`),
    {
      reason: String(input?.reason || '').trim() || undefined,
    },
    getAuthConfigOrThrow(),
  );
  return {
    vaultId: toStringOrEmpty(response.data?.vaultId),
    keyVersion: Math.max(1, toInt(response.data?.keyVersion, 1)),
    status: toOrganizationVaultKeyStateStatus(response.data?.status),
    lastRotatedAt: toIsoOrEmpty(response.data?.lastRotatedAt),
    updatedAt: toIsoOrEmpty(response.data?.updatedAt),
  };
}

export async function offboardOrganizationMember(
  organizationId: string,
  memberId: string,
  input: {
    reason: string;
    rotateAffectedVaults: boolean;
  },
): Promise<OrganizationOffboardResult> {
  const safeOrgId = String(organizationId || '').trim();
  const safeMemberId = String(memberId || '').trim();
  if (!safeOrgId || !safeMemberId) {
    throw new Error('Organization id and member id are required.');
  }

  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/members/${safeMemberId}/offboard`),
    {
      reason: String(input.reason || '').trim(),
      rotateAffectedVaults: toBoolean(input.rotateAffectedVaults, true),
    },
    getAuthConfigOrThrow(),
  );

  return {
    memberId: toStringOrEmpty(response.data?.memberId),
    status: toStringOrEmpty(response.data?.status),
    sessionsRevoked: toBoolean(response.data?.sessionsRevoked, false),
    grantFetchBlocked: toBoolean(response.data?.grantFetchBlocked, false),
    rotationRequiredVaultIds: Array.isArray(response.data?.rotationRequiredVaultIds)
      ? response.data.rotationRequiredVaultIds.map((entry: unknown) => String(entry || '')).filter(Boolean)
      : [],
    revokedGrantCount: toInt(response.data?.revokedGrantCount, 0),
    removedGroupMembershipCount: toInt(response.data?.removedGroupMembershipCount, 0),
    removedDirectVaultPermissionCount: toInt(response.data?.removedDirectVaultPermissionCount, 0),
    revokedOrgSessionCount: toInt(response.data?.revokedOrgSessionCount, 0),
    revokedUserSessionCount: toInt(response.data?.revokedUserSessionCount, 0),
  };
}

export async function leaveOrganizationMembership(
  organizationId: string,
  input: {
    reason: string;
    rotateAffectedVaults: boolean;
  },
): Promise<OrganizationOffboardResult> {
  const safeOrgId = String(organizationId || '').trim();
  if (!safeOrgId) {
    throw new Error('Organization id is required.');
  }
  const response = await axios.post(
    apiUrl(`/api/orgs/${safeOrgId}/members/leave`),
    {
      reason: String(input.reason || '').trim(),
      rotateAffectedVaults: toBoolean(input.rotateAffectedVaults, true),
    },
    getAuthConfigOrThrow(),
  );
  return {
    memberId: toStringOrEmpty(response.data?.memberId),
    status: toStringOrEmpty(response.data?.status),
    sessionsRevoked: toBoolean(response.data?.sessionsRevoked, false),
    grantFetchBlocked: toBoolean(response.data?.grantFetchBlocked, false),
    rotationRequiredVaultIds: Array.isArray(response.data?.rotationRequiredVaultIds)
      ? response.data.rotationRequiredVaultIds.map((entry: unknown) => String(entry || '')).filter(Boolean)
      : [],
    revokedGrantCount: toInt(response.data?.revokedGrantCount, 0),
    removedGroupMembershipCount: toInt(response.data?.removedGroupMembershipCount, 0),
    removedDirectVaultPermissionCount: toInt(response.data?.removedDirectVaultPermissionCount, 0),
    revokedOrgSessionCount: toInt(response.data?.revokedOrgSessionCount, 0),
    revokedUserSessionCount: toInt(response.data?.revokedUserSessionCount, 0),
  };
}
