const crypto = require('node:crypto');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { requireStepUp, STEP_UP_WINDOW_MS } = require('../middleware/stepUp');
const {
    decryptEmail,
    encryptEmail,
    encryptAtRest,
    decryptAtRest,
    isBase64,
    normalizeEmail,
    hashEmailLookup,
} = require('../lib/security');
const { createUserNotification } = require('../lib/notifications');
const {
    buildOrganizationInviteLinks,
    dispatchOrganizationInviteDelivery,
} = require('../lib/organizationInviteDelivery');
const {
    ORG_ITEM_ENVELOPE_V3_KIND,
    ORG_GRANT_ENVELOPE_V3_KIND,
    validateOrganizationItemCiphertextEnvelopeV3,
    validateOrganizationGrantEnvelopeV3,
    enforceMonotonicVersionProgress,
    sha256Base64Url: sha256Base64UrlV3,
} = require('../org/v3/itemEnvelopeV3');
const { runOrgSecuritySpine, OrgSecuritySpineError } = require('../org/v3/securitySpine');
const {
    buildAuditChainPayload,
    extractChainHashFromMetadata,
} = require('../org/v3/auditLedger');
const {
    verifyOrganizationItemEnvelopeSignatureV3,
    verifyOrganizationGrantEnvelopeSignatureV3,
} = require('../org/v3/signatureAdapter');
const {
    validateOrganizationItemRuntimeContractV3,
    validateOrganizationGrantRuntimeContractV3,
} = require('../org/v3/runtimeContract');
const {
    normalizeApprovalBindingRecord,
    buildApprovalBindingDigest,
    isApprovalBindingReady,
} = require('../org/v3/approvalBinding');
const {
    ORG_KEY_PURPOSES,
    resolveOrganizationKeyTransparencyFromMetadata,
    upsertOrganizationKeyTransparencyInMetadata,
    resolveKeyTransparencyRootContractFromMetadata,
    upsertKeyTransparencyRootContractInMetadata,
    appendKeyTransparencyRootAnchor,
    registerMemberPublicKeyInTransparency,
    revokeMemberPublicKeyInTransparency,
    listTransparencyDirectoryEntries,
    buildMemberPublicKeyProof,
    verifyMemberPublicKeyProofAgainstTransparencyRootContract,
} = require('../org/v3/keyTransparency');
const {
    loadOrganizationRootContractFromExternalStore,
    appendOrganizationRootAnchorToExternalStore,
    buildRootContractInclusionProof,
} = require('../org/v3/keyTransparencyExternalStore');
const orgReportEvidenceExportService = require('../org/orgReportEvidenceExportService');

const router = express.Router();

const ORG_ROLES = new Set(['owner', 'admin', 'manager', 'member', 'guest', 'auditor']);
const PRIVILEGED_ROLES = new Set(['owner', 'admin']);
const INVITE_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager']);
const GROUP_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager']);
const VAULT_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager']);
const AUDIT_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager', 'auditor']);
const CONTINUITY_ALLOWED_ROLES = new Set(['owner', 'admin']);
const ADMIN_DELEGATED_PERSONAS = new Set([
    'security_admin',
    'identity_admin',
    'helpdesk_admin',
    'auditor_admin',
    'billing_admin',
    'continuity_admin',
]);
const ADMIN_PERSONA_METADATA_KEY = 'adminDelegatedPersonas';
const VAULT_PERMISSION_SUBJECT_TYPES = new Set(['member', 'group']);
const IDENTITY_PROTOCOLS = new Set(['none', 'saml', 'oidc']);
const INTEGRATION_PROVIDER_KEYS = ['splunk', 'microsoftSentinel', 'elastic', 'datadog', 'customWebhook', 'auditExportApi'];
const ORG_INTEGRATION_PROVIDER_LABELS = Object.freeze({
    splunk: 'Splunk',
    microsoftSentinel: 'Microsoft Sentinel',
    elastic: 'Elastic',
    datadog: 'Datadog',
    customWebhook: 'Custom Webhook',
    auditExportApi: 'Audit Export API',
});
const ORG_INTEGRATION_TRANSPORTS = new Set(['https_json', 'https_ndjson', 'siem_ingest', 'custom']);
const ORG_INTEGRATION_AUTH_TYPES = new Set(['none', 'bearer', 'api_key', 'splunk_hec', 'custom']);
const ORG_INTEGRATION_SIGNING_MODES = new Set(['none', 'hmac_sha256']);
const ORG_INTEGRATION_PROVIDER_PRESETS = Object.freeze({
    splunk: Object.freeze([
        Object.freeze({
            id: 'splunk_hec_cloud',
            label: 'Splunk HEC (Cloud)',
            endpointTemplate: 'https://http-inputs.<tenant>.splunkcloud.com/services/collector',
            transport: 'https_json',
            authType: 'splunk_hec',
            timeoutMs: 5000,
            batchSize: 100,
            payloadLimitKb: 512,
        }),
        Object.freeze({
            id: 'splunk_hec_enterprise',
            label: 'Splunk HEC (Enterprise)',
            endpointTemplate: 'https://<splunk-host>:8088/services/collector',
            transport: 'https_json',
            authType: 'splunk_hec',
            timeoutMs: 5000,
            batchSize: 100,
            payloadLimitKb: 512,
        }),
    ]),
    microsoftSentinel: Object.freeze([
        Object.freeze({
            id: 'sentinel_log_analytics_dcr',
            label: 'Log Analytics DCR',
            endpointTemplate: 'https://<workspace-id>.<region>.ingest.monitor.azure.com/dataCollectionRules/<dcr-id>/streams/<stream>?api-version=2023-01-01',
            transport: 'siem_ingest',
            authType: 'bearer',
            timeoutMs: 7000,
            batchSize: 250,
            payloadLimitKb: 1024,
        }),
        Object.freeze({
            id: 'sentinel_http_data_collector',
            label: 'HTTP Data Collector',
            endpointTemplate: 'https://<workspace-id>.ods.opinsights.azure.com/api/logs?api-version=2016-04-01',
            transport: 'https_json',
            authType: 'api_key',
            timeoutMs: 7000,
            batchSize: 200,
            payloadLimitKb: 1024,
        }),
    ]),
    elastic: Object.freeze([
        Object.freeze({
            id: 'elastic_bulk',
            label: 'Elastic Bulk API',
            endpointTemplate: 'https://<elastic-host>:9200/_bulk',
            transport: 'https_ndjson',
            authType: 'api_key',
            timeoutMs: 5000,
            batchSize: 200,
            payloadLimitKb: 1024,
        }),
        Object.freeze({
            id: 'elastic_ingest_pipeline',
            label: 'Elastic Ingest Pipeline',
            endpointTemplate: 'https://<elastic-host>:9200/<index>/_doc?pipeline=<pipeline-id>',
            transport: 'https_json',
            authType: 'api_key',
            timeoutMs: 5000,
            batchSize: 100,
            payloadLimitKb: 512,
        }),
    ]),
    datadog: Object.freeze([
        Object.freeze({
            id: 'datadog_events',
            label: 'Datadog Events API',
            endpointTemplate: 'https://api.datadoghq.com/api/v1/events',
            transport: 'https_json',
            authType: 'api_key',
            timeoutMs: 5000,
            batchSize: 100,
            payloadLimitKb: 512,
        }),
        Object.freeze({
            id: 'datadog_logs',
            label: 'Datadog Logs Intake',
            endpointTemplate: 'https://http-intake.logs.datadoghq.com/api/v2/logs',
            transport: 'https_json',
            authType: 'api_key',
            timeoutMs: 5000,
            batchSize: 200,
            payloadLimitKb: 1024,
        }),
    ]),
    customWebhook: Object.freeze([
        Object.freeze({
            id: 'custom_webhook_json',
            label: 'Custom Webhook (JSON)',
            endpointTemplate: 'https://hooks.example.com/zerokey',
            transport: 'custom',
            authType: 'custom',
            timeoutMs: 5000,
            batchSize: 50,
            payloadLimitKb: 256,
        }),
    ]),
    auditExportApi: Object.freeze([
        Object.freeze({
            id: 'audit_export_api_v1',
            label: 'Audit Export API v1',
            endpointTemplate: 'https://api.example.com/zerokey/audit/events',
            transport: 'https_json',
            authType: 'bearer',
            timeoutMs: 5000,
            batchSize: 200,
            payloadLimitKb: 1024,
        }),
    ]),
});
const ORG_INTEGRATION_PROVIDER_ENDPOINT_RULES = Object.freeze({
    splunk: Object.freeze({
        default: Object.freeze({
            pathIncludes: Object.freeze(['/services/collector']),
        }),
    }),
    microsoftSentinel: Object.freeze({
        presets: Object.freeze({
            sentinel_log_analytics_dcr: Object.freeze({
                hostIncludes: Object.freeze(['.ingest.monitor.azure.com']),
                pathIncludes: Object.freeze(['/datacollectionrules/', '/streams/']),
            }),
            sentinel_http_data_collector: Object.freeze({
                hostIncludes: Object.freeze(['.ods.opinsights.azure.com']),
                pathIncludes: Object.freeze(['/api/logs']),
            }),
        }),
    }),
    elastic: Object.freeze({
        presets: Object.freeze({
            elastic_bulk: Object.freeze({
                pathIncludes: Object.freeze(['/_bulk']),
            }),
            elastic_ingest_pipeline: Object.freeze({
                pathIncludes: Object.freeze(['/_doc']),
            }),
        }),
    }),
    datadog: Object.freeze({
        presets: Object.freeze({
            datadog_events: Object.freeze({
                hostIncludes: Object.freeze(['datadoghq', 'ddog-gov.com']),
                pathIncludes: Object.freeze(['/api/v1/events']),
            }),
            datadog_logs: Object.freeze({
                hostIncludes: Object.freeze(['datadoghq', 'ddog-gov.com']),
                pathIncludes: Object.freeze(['/api/v2/logs']),
            }),
        }),
    }),
});
const ORG_INTEGRATION_DELIVERY_STATUSES = new Set(['queued', 'delivered', 'failed', 'replayed']);
const ORG_INTEGRATION_DELIVERY_MAX_LOG = 250;
const ORG_INTEGRATION_DELIVERY_MAX_QUEUE = 250;
const ORG_INTEGRATION_DELIVERY_MAX_DEAD_LETTER = 250;
const ORG_INTEGRATION_DELIVERY_SIGNING_CONTRACT_VERSION = 'zerokey-hmac-v1';
const ORG_INTEGRATION_DELIVERY_SIGNING_ALGORITHM = 'hmac-sha256';
const ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH = 512;
const ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH = 512;
const ORG_INTEGRATION_RETRY_BASE_DELAY_DEFAULT_SECONDS = 30;
const ORG_INTEGRATION_RETRY_BASE_DELAY_MIN_SECONDS = 5;
const ORG_INTEGRATION_RETRY_BASE_DELAY_MAX_SECONDS = 1800;
const ORG_INTEGRATION_RETRY_MAX_DELAY_DEFAULT_SECONDS = 900;
const ORG_INTEGRATION_RETRY_MAX_DELAY_MIN_SECONDS = 30;
const ORG_INTEGRATION_RETRY_MAX_DELAY_MAX_SECONDS = 7200;
const ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_DEFAULT = 5;
const ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MIN = 1;
const ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX = 15;
const ORG_INTEGRATION_RETENTION_MIN_DAYS = 1;
const ORG_INTEGRATION_RETENTION_MAX_DAYS = 3650;
const ORG_INTEGRATION_RETENTION_DELIVERY_LOG_DEFAULT_DAYS = 30;
const ORG_INTEGRATION_RETENTION_DEAD_LETTER_DEFAULT_DAYS = 90;
const ORG_INTEGRATION_RETENTION_QUEUE_MAX_AGE_DEFAULT_DAYS = 30;
const ORG_INTEGRATION_CORRELATION_FIELD_MAX_LENGTH = 64;
const ORG_INTEGRATION_CORRELATION_MAX_FIELDS = 12;
const ORG_INTEGRATION_CORRELATION_ALLOWED_FIELDS = Object.freeze([
    'actorId',
    'actorType',
    'resourceId',
    'resourceType',
    'workflowId',
    'traceId',
]);
const ORG_INTEGRATION_CORRELATION_ALLOWED_FIELD_SET = new Set(ORG_INTEGRATION_CORRELATION_ALLOWED_FIELDS);
const ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS = Object.freeze([
    'actorId',
    'resourceId',
    'resourceType',
    'workflowId',
    'traceId',
]);
const ORG_INTEGRATION_CORRELATION_RECOMMENDED_FIELDS_BY_PROVIDER = Object.freeze({
    splunk: Object.freeze(['traceId', 'workflowId', 'resourceId', 'resourceType', 'actorId']),
    microsoftSentinel: Object.freeze(['traceId', 'resourceId', 'resourceType', 'actorId', 'actorType']),
    elastic: Object.freeze(['traceId', 'workflowId', 'actorId', 'resourceId', 'resourceType']),
    datadog: Object.freeze(['traceId', 'workflowId', 'resourceId', 'actorId']),
    customWebhook: Object.freeze(['actorId', 'resourceId', 'resourceType', 'workflowId', 'traceId']),
    auditExportApi: Object.freeze(['traceId', 'workflowId', 'resourceId', 'resourceType', 'actorId', 'actorType']),
});
const ORG_INTEGRATION_DELIVERY_PROCESS_LIMIT_DEFAULT = 10;
const ORG_INTEGRATION_DELIVERY_PROCESS_LIMIT_MAX = 50;
const ORG_INTEGRATION_WORKER_LEASE_TTL_DEFAULT_SECONDS = 180;
const ORG_INTEGRATION_WORKER_LEASE_TTL_MIN_SECONDS = 30;
const ORG_INTEGRATION_WORKER_LEASE_TTL_MAX_SECONDS = 3600;
const ORG_INTEGRATION_WORKER_LEASE_ACQUIRE_MAX_ATTEMPTS = 3;
const ORG_INTEGRATION_WORKER_LEASE_RELEASE_MAX_ATTEMPTS = 3;
const ORG_INTEGRATION_WORKER_LEASE_METADATA_KEY = 'integrationDeliveryWorkerLease';
const ORG_INTEGRATION_WORKER_PROCESSING_DELAY_MAX_MS = 30000;
const ORG_INTEGRATION_WORKER_INSTANCE_ID = `integration_worker_${process.pid}_${crypto.randomBytes(4).toString('hex')}`;
const ORG_ROTATION_WORKER_INSTANCE_ID = `rotation_worker_${process.pid}_${crypto.randomBytes(4).toString('hex')}`;
const CONTINUITY_STATUS = new Set(['active', 'pending', 'disabled', 'archived']);
const CONTINUITY_POLICY_TYPES = new Set(['multi_owner', 'recovery_admin', 'break_glass', 'time_delay', 'approval_quorum', 'organization_regrant', 'custom']);
const ROLE_ASSIGNMENT_POLICY = {
    owner: new Set(['owner', 'admin', 'manager', 'member', 'guest', 'auditor']),
    admin: new Set(['manager', 'member', 'guest', 'auditor']),
    manager: new Set(['member', 'guest']),
    member: new Set(),
    guest: new Set(),
    auditor: new Set(),
};
const ROLE_CAPABILITY_MATRIX = {
    owner: [
        'manage_organization',
        'assign_owner_admin',
        'manage_continuity',
        'manage_all_vaults',
        'revoke_any_member',
        'approve_sensitive_actions',
    ],
    admin: [
        'invite_remove_members',
        'manage_vault_access',
        'manage_groups',
        'view_audit_logs',
        'enforce_policies',
        'rotate_offboarding_access',
    ],
    manager: [
        'manage_assigned_groups',
        'manage_assigned_vault_permissions',
        'invite_limited_scope_members',
    ],
    member: [
        'access_assigned_vaults',
        'create_edit_items_with_scope',
        'use_org_credentials',
    ],
    guest: [
        'access_explicitly_shared_scope_only',
        'restricted_read_write_by_policy',
    ],
    auditor: [
        'view_audit_logs',
        'view_reports',
        'review_security_posture',
        'review_identity_posture',
        'review_continuity_posture',
    ],
};
const DEFAULT_ORG_IDENTITY_SETTINGS = Object.freeze({
    ssoEnabled: false,
    ssoProtocol: 'none',
    idpEntityId: '',
    scimEnabled: false,
    scimBaseUrl: '',
    scimProviderPreset: 'generic_scim',
    scimAttributeMapping: Object.freeze({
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
    }),
    scimLastSyncAt: '',
    provisioningFailures: 0,
    verifiedDomains: [],
    breakGlassAccounts: [],
});
const DEFAULT_ORG_INTEGRATION_SETTINGS = Object.freeze({
    providers: INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
        acc[key] = buildDefaultIntegrationProviderState(key);
        return acc;
    }, {}),
    webhookUrl: '',
    webhookSecretHint: '',
    failedDeliveries: 0,
    lastSuccessfulExportAt: '',
    serviceAccountKeyStatus: 'healthy',
    deliveryLog: [],
    deliveryQueue: [],
    deadLetterLog: [],
    deliverySignatureContractVersion: ORG_INTEGRATION_DELIVERY_SIGNING_CONTRACT_VERSION,
    retryEnabled: true,
    retryBaseDelaySeconds: ORG_INTEGRATION_RETRY_BASE_DELAY_DEFAULT_SECONDS,
    retryMaxDelaySeconds: ORG_INTEGRATION_RETRY_MAX_DELAY_DEFAULT_SECONDS,
    retryMaxAttempts: ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_DEFAULT,
    retentionPolicy: Object.freeze({
        deliveryLogDays: ORG_INTEGRATION_RETENTION_DELIVERY_LOG_DEFAULT_DAYS,
        deadLetterDays: ORG_INTEGRATION_RETENTION_DEAD_LETTER_DEFAULT_DAYS,
        queueMaxAgeDays: ORG_INTEGRATION_RETENTION_QUEUE_MAX_AGE_DEFAULT_DAYS,
    }),
    correlationFields: ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS,
});
const ORG_ITEM_ENVELOPE_V2_KIND = 'organization-item-envelope-v2';
const ORG_ITEM_WRAP_HINT_KIND = 'organization-item-wrap-hint';
const ORG_ITEM_ENVELOPE_FIELDS = ['title', 'username', 'password', 'url', 'notes', 'totpSeed'];
const ORG_ITEM_MIN_ENVELOPE_VERSION = Math.max(2, clampInt(process.env.ORG_ITEM_MIN_ENVELOPE_VERSION, 2, 3, 2));
const ORG_CRYPTO_PROFILE_SCHEMA_VERSION = 1;
const ORG_AUTO_LOCK_V3_ITEM_ENVELOPE = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.ORG_AUTO_LOCK_V3_ITEM_ENVELOPE || 'true').trim().toLowerCase());
const ORG_KEY_HIERARCHY_SCHEMA_VERSION = 1;
const ORG_KEY_STATE_STATUS = new Set(['active', 'rotation_required', 'rotating', 'rotated', 'archived']);
const ORG_GRANT_ENVELOPE_V2_KIND = 'organization-member-grant-envelope-v2';
const ORG_GRANT_ENVELOPE_SCOPE = 'organization-vault-grant';
const ORG_GRANT_MIN_ENVELOPE_VERSION = Math.max(2, clampInt(process.env.ORG_GRANT_MIN_ENVELOPE_VERSION, 2, 3, 2));
const ORG_AUTO_LOCK_V3_GRANT_ENVELOPE = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.ORG_AUTO_LOCK_V3_GRANT_ENVELOPE || 'true').trim().toLowerCase());
const ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS || '').trim().toLowerCase());
const ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY || '').trim().toLowerCase());
const ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY || '').trim().toLowerCase());
const ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING || 'true').trim().toLowerCase());
const ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER || 'true').trim().toLowerCase());
const ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS = ['1', 'true', 'yes', 'on']
    .includes(String(process.env.ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS || '').trim().toLowerCase());
const ORG_STRICT_ROOT_BINDING_NON_DEV_DEFAULT = ['production', 'staging', 'preprod', 'preview']
    .includes(String(process.env.NODE_ENV || '').trim().toLowerCase());
const ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS = ['1', 'true', 'yes', 'on']
    .includes(
        String(
            process.env.ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS
            || (ORG_STRICT_ROOT_BINDING_NON_DEV_DEFAULT ? 'true' : '')
        ).trim().toLowerCase()
    );
const ORG_VAULT_ROTATION_JOB_STATUSES = new Set(['pending_commit', 'committed', 'cancelled']);
const ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES = clampInt(
    parsePositiveInt(process.env.ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES, 60),
    5,
    43200,
    60
);
const ORG_VAULT_ROTATION_JOURNAL_CHECKPOINT_MAX = clampInt(
    parsePositiveInt(process.env.ORG_VAULT_ROTATION_JOURNAL_CHECKPOINT_MAX, 80),
    10,
    5000,
    80
);
const ORG_VAULT_ROTATION_EXECUTOR_DEFAULT_BATCH_SIZE = clampInt(
    parsePositiveInt(process.env.ORG_VAULT_ROTATION_EXECUTOR_DEFAULT_BATCH_SIZE, 250),
    1,
    5000,
    250
);
const ORG_VAULT_ROTATION_EXECUTOR_MAX_BATCH_SIZE = clampInt(
    parsePositiveInt(process.env.ORG_VAULT_ROTATION_EXECUTOR_MAX_BATCH_SIZE, 1000),
    50,
    10000,
    1000
);
const ORG_POLICY_ENGINE_SCOPE_TYPES = new Set(['organization', 'role', 'group', 'vault']);
const ORG_POLICY_ENGINE_OPERATORS = new Set(['eq', 'neq', 'in', 'not_in', 'contains', 'gt', 'lt']);
const ORG_POLICY_ENGINE_ACTIONS = new Set([
    'require_step_up',
    'require_approval',
    'block_action',
    'limit_export',
    'restrict_copy',
    'restrict_reveal',
    'session_reauth',
    'flag_risk',
]);
const ORG_POLICY_ENGINE_CONDITION_FIELDS = new Set([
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
]);
const ORG_PROVISIONING_EVENT_STATUSES = new Set(['success', 'warning', 'failed', 'info']);
const ORG_PROVISIONING_EVENT_PROVIDERS = new Set(['identity', 'sso', 'scim', 'directory', 'domain', 'provisioning']);
const SCIM_SYNC_AUTH_TYPES = new Set(['none', 'bearer', 'basic', 'authorization_header']);
const ORG_SCIM_PROVIDER_PRESETS = Object.freeze([
    Object.freeze({
        id: 'generic_scim',
        label: 'Generic SCIM 2.0',
        endpointHint: '/scim/v2',
        defaultAuthType: 'authorization_header',
    }),
    Object.freeze({
        id: 'okta_scim',
        label: 'Okta SCIM',
        endpointHint: '/scim/v2',
        defaultAuthType: 'authorization_header',
    }),
    Object.freeze({
        id: 'microsoft_entra_scim',
        label: 'Microsoft Entra ID SCIM',
        endpointHint: '/scim/v2',
        defaultAuthType: 'bearer',
    }),
    Object.freeze({
        id: 'google_workspace_scim',
        label: 'Google Workspace SCIM',
        endpointHint: '/scim/v2',
        defaultAuthType: 'authorization_header',
    }),
    Object.freeze({
        id: 'jumpcloud_scim',
        label: 'JumpCloud SCIM',
        endpointHint: '/scim/v2',
        defaultAuthType: 'bearer',
    }),
]);
const ORG_SCIM_PROVIDER_PRESET_IDS = new Set(ORG_SCIM_PROVIDER_PRESETS.map((preset) => preset.id));
const ORG_SCIM_PROVIDER_ENDPOINT_RULES = Object.freeze({
    okta_scim: Object.freeze({
        hostIncludes: Object.freeze(['okta.com', 'oktapreview.com']),
    }),
    microsoft_entra_scim: Object.freeze({
        hostIncludes: Object.freeze(['graph.microsoft.com']),
    }),
    google_workspace_scim: Object.freeze({
        hostIncludes: Object.freeze(['admin.googleapis.com']),
    }),
    jumpcloud_scim: Object.freeze({
        hostIncludes: Object.freeze(['jumpcloud.com']),
    }),
});
const ORG_SCIM_ATTRIBUTE_MAPPING_KEYS = Object.freeze([
    'userName',
    'externalId',
    'givenName',
    'familyName',
    'displayName',
    'active',
    'department',
    'title',
    'emailsWork',
    'groupDisplayName',
    'groupExternalId',
]);
const ORG_VAULT_GOVERNANCE_SENSITIVITIES = new Set(['standard', 'sensitive', 'critical']);
const ORG_VAULT_GOVERNANCE_TOGGLE_MODES = new Set(['inherit', 'required', 'not_required']);
const ORG_VAULT_ACCESS_APPROVAL_MODES = new Set(['inherit', 'standard', 'require_approval', 'require_owner']);
const ORG_VAULT_GOVERNANCE_DEFAULTS_METADATA_KEY = 'vaultGovernanceDefaults';
const SCIM_SYNC_TIMEOUT_MIN_MS = 1000;
const SCIM_SYNC_TIMEOUT_MAX_MS = 15000;
const SCIM_SYNC_TIMEOUT_DEFAULT_MS = 7000;
const SCIM_SYNC_PAGE_SIZE_DEFAULT = 100;
const SCIM_SYNC_PAGE_SIZE_MAX = 500;
const SCIM_SYNC_MAX_PAGES_DEFAULT = 10;
const SCIM_SYNC_MAX_PAGES_MAX = 50;
const APPROVAL_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager']);
const REPORT_READ_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager', 'auditor']);
const REPORT_TEMPLATE_WRITE_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager']);
const REPORT_RUN_ALLOWED_ROLES = new Set(['owner', 'admin', 'manager', 'auditor']);
const ORG_APPROVAL_RISK_LEVELS = new Set(['low', 'medium', 'high', 'critical']);
const ORG_APPROVAL_DECISIONS = new Set(['approve', 'deny']);
const ORG_REPORT_TYPES = new Set([
    'member_access',
    'vault_access',
    'sensitive_actions',
    'mfa_compliance',
    'offboarding_impact',
    'admin_activity',
    'audit_events',
    'policy_compliance',
]);
const ORG_REPORT_SCHEDULE_FREQUENCIES = new Set(['daily', 'weekly', 'monthly']);
const ORG_REPORT_EVIDENCE_PACK_TRIGGERS = new Set(['manual', 'schedule_run', 'report_generate']);
const ORG_REPORT_EVIDENCE_PACK_MAX_PACKS = 100;
const ORG_REPORT_EVIDENCE_PACK_MAX_SAMPLE_ROWS = 200;
const ORG_REPORT_EVIDENCE_PACK_MAX_COLUMN_VALUE_LENGTH = 400;
const ORG_REPORT_CONTROL_MAPPING_FRAMEWORKS = new Set(['soc2', 'iso27001', 'hipaa', 'pci_dss', 'gdpr', 'custom']);
const ORG_REPORT_CONTROL_MAPPING_STATUSES = new Set(['draft', 'mapped', 'needs_review', 'approved', 'attested']);
const ORG_REPORT_ATTESTATION_STATUSES = new Set(['pending_review', 'approved', 'rejected']);
const ORG_REPORT_ATTESTATION_DECISIONS = new Set(['approve', 'reject']);
const ORG_REPORT_CONTROL_MAPPING_MAX_ENTRIES = 400;
const ORG_REPORT_ATTESTATION_MAX_ENTRIES = 800;
const ORG_VAULT_TAGS_METADATA_KEYS = ['vaultDepartmentTags', 'vaultTagProfiles', 'vaultTags'];
const DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS = Object.freeze({
    exportStepUpMode: 'inherit',
    deviceApprovalMode: 'inherit',
    accessApprovalMode: 'inherit',
    sensitivityAccessApprovalModes: Object.freeze({
        standard: 'standard',
        sensitive: 'require_approval',
        critical: 'require_owner',
    }),
    updatedAt: '',
    updatedByMemberId: '',
});
const DEFAULT_ORG_APPROVALS = Object.freeze({
    config: {
        matrix: [
            {
                id: 'risk-low',
                label: 'Low Risk',
                riskLevel: 'low',
                requiredApprovals: 1,
                allowedRoles: ['manager', 'admin', 'owner'],
                escalateAfterMinutes: 480,
                requireOwner: false,
            },
            {
                id: 'risk-medium',
                label: 'Medium Risk',
                riskLevel: 'medium',
                requiredApprovals: 1,
                allowedRoles: ['admin', 'owner'],
                escalateAfterMinutes: 240,
                requireOwner: false,
            },
            {
                id: 'risk-high',
                label: 'High Risk',
                riskLevel: 'high',
                requiredApprovals: 2,
                allowedRoles: ['admin', 'owner'],
                escalateAfterMinutes: 90,
                requireOwner: false,
            },
            {
                id: 'risk-critical',
                label: 'Critical Risk',
                riskLevel: 'critical',
                requiredApprovals: 2,
                allowedRoles: ['owner', 'admin'],
                escalateAfterMinutes: 30,
                requireOwner: true,
            },
        ],
        autoDenyAfterMinutes: 1440,
        updatedAt: '',
    },
    decisions: {},
});
const DEFAULT_ORG_REPORTING = Object.freeze({
    templates: [],
    schedules: [],
    evidencePacks: [],
    controlMappings: [],
    attestations: [],
    complianceReviewWorkflow: Object.freeze({
        enabled: true,
        autoCreateFromEvidencePacks: true,
        requireOwnerApproval: false,
        minReviewerApprovals: 1,
        maxOpenAttestations: 250,
        updatedAt: '',
        updatedByMemberId: '',
    }),
    evidencePackAutomation: Object.freeze({
        enabled: true,
        autoGenerateOnScheduleRun: true,
        autoGenerateOnReportGenerate: false,
        maxPacks: 40,
        sampleRowLimit: 25,
        updatedAt: '',
        updatedByMemberId: '',
    }),
    updatedAt: '',
});
const ORG_TAG_COLUMN_SUPPORT_CACHE = new Map();
const ROLE_ADMIN_CAPABILITY_MATRIX = Object.freeze({
    owner: new Set([
        'policy_read',
        'policy_write',
        'identity_read',
        'identity_write',
        'integration_read',
        'integration_write',
        'integration_ops',
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
    admin: new Set([
        'policy_read',
        'policy_write',
        'identity_read',
        'identity_write',
        'integration_read',
        'integration_write',
        'integration_ops',
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
    manager: new Set([
        'policy_read',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
    member: new Set(),
    guest: new Set(),
    auditor: new Set([
        'policy_read',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
});
const ADMIN_PERSONA_CAPABILITY_MATRIX = Object.freeze({
    security_admin: new Set([
        'policy_read',
        'policy_write',
        'integration_read',
        'integration_write',
        'integration_ops',
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
    identity_admin: new Set([
        'identity_read',
        'identity_write',
        'audit_read',
    ]),
    helpdesk_admin: new Set([
        'identity_read',
        'audit_read',
    ]),
    auditor_admin: new Set([
        'policy_read',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
    billing_admin: new Set([
        'audit_read',
    ]),
    continuity_admin: new Set([
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
});

function errorResponse(res, status, error, code) {
    return res.status(status).json({ error, code });
}

function createOrgValidationError(message, code = 'ORG_VALIDATION_FAILED', statusCode = 400) {
    const error = new Error(String(message || 'Validation failed.'));
    error.code = code;
    error.statusCode = statusCode;
    error.expose = true;
    return error;
}

function normalizeRole(input) {
    const role = String(input || '').trim().toLowerCase();
    if (!ORG_ROLES.has(role)) return null;
    return role;
}

function normalizeAdminDelegatedPersona(value) {
    const safe = String(value || '').trim().toLowerCase();
    if (!ADMIN_DELEGATED_PERSONAS.has(safe)) return '';
    return safe;
}

function normalizeAdminDelegatedPersonaList(value) {
    const rows = Array.isArray(value) ? value : [value];
    return Array.from(new Set(
        rows
            .map((entry) => normalizeAdminDelegatedPersona(entry))
            .filter(Boolean)
    )).slice(0, 6);
}

function resolveDelegatedPersonaAssignmentsFromMetadata(metadata) {
    const rawAssignments = toObjectOrEmpty(metadata?.[ADMIN_PERSONA_METADATA_KEY]);
    const nowMs = Date.now();
    const assignments = {};
    for (const [memberIdRaw, assignmentRaw] of Object.entries(rawAssignments)) {
        const memberId = sanitizeText(memberIdRaw, 120);
        if (!memberId) continue;

        const payload = (assignmentRaw && typeof assignmentRaw === 'object' && !Array.isArray(assignmentRaw))
            ? assignmentRaw
            : { personas: assignmentRaw };
        const personas = normalizeAdminDelegatedPersonaList(payload.personas);
        if (personas.length < 1) continue;

        const expiresAt = toIsoDateOrEmpty(payload.expiresAt);
        if (expiresAt) {
            const expiresAtMs = Date.parse(expiresAt);
            if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
                continue;
            }
        }
        assignments[memberId] = personas;
    }
    return assignments;
}

function resolveMemberDelegatedPersonasFromMetadata(metadata, memberId) {
    const safeMemberId = sanitizeText(memberId, 120);
    if (!safeMemberId) return [];
    const assignments = resolveDelegatedPersonaAssignmentsFromMetadata(metadata);
    return normalizeAdminDelegatedPersonaList(assignments[safeMemberId] || []);
}

function appendMembershipAccessSource(sourceMap, capability, source) {
    const safeCapability = sanitizeText(capability, 80);
    const safeSource = sanitizeText(source, 120);
    if (!safeCapability || !safeSource) return;
    if (!sourceMap[safeCapability]) {
        sourceMap[safeCapability] = new Set();
    }
    sourceMap[safeCapability].add(safeSource);
}

function encodeMembershipAccessSources(sourceMap) {
    const encoded = {};
    for (const [capability, sourceSet] of Object.entries(toObjectOrEmpty(sourceMap))) {
        const sources = Array.from(sourceSet || [])
            .map((entry) => sanitizeText(entry, 120))
            .filter(Boolean)
            .sort();
        if (sources.length > 0) {
            encoded[capability] = sources;
        }
    }
    return encoded;
}

function resolveMembershipAdminCapabilitiesFromMetadata(membership, metadata) {
    const safeRole = normalizeRole(membership?.role) || 'member';
    const baseCapabilities = ROLE_ADMIN_CAPABILITY_MATRIX[safeRole] || new Set();
    const capabilitySourceMap = {};
    const capabilities = new Set(baseCapabilities);
    for (const capability of baseCapabilities) {
        appendMembershipAccessSource(capabilitySourceMap, capability, `role:${safeRole}`);
    }
    const delegatedPersonas = resolveMemberDelegatedPersonasFromMetadata(metadata, membership?.id);
    for (const persona of delegatedPersonas) {
        const personaCapabilities = ADMIN_PERSONA_CAPABILITY_MATRIX[persona] || new Set();
        for (const capability of personaCapabilities) {
            capabilities.add(capability);
            appendMembershipAccessSource(capabilitySourceMap, capability, `persona:${persona}`);
        }
    }
    return {
        role: safeRole,
        delegatedPersonas,
        capabilities,
        capabilitySources: encodeMembershipAccessSources(capabilitySourceMap),
    };
}

function hasMembershipAdminCapability(membership, metadata, capability) {
    const safeCapability = sanitizeText(capability, 80);
    if (!safeCapability) return false;
    const resolved = resolveMembershipAdminCapabilitiesFromMetadata(membership, metadata);
    return resolved.capabilities.has(safeCapability);
}

function canManageGroups(membership) {
    return GROUP_ALLOWED_ROLES.has(String(membership?.role || '').toLowerCase());
}

function canManageVaultRegistry(membership) {
    return VAULT_ALLOWED_ROLES.has(String(membership?.role || '').toLowerCase());
}

function normalizeVaultPermissionSubjectType(value) {
    const subjectType = String(value || '').trim().toLowerCase();
    if (!VAULT_PERMISSION_SUBJECT_TYPES.has(subjectType)) return null;
    return subjectType;
}

function normalizeVaultStatus(value) {
    const status = String(value || '').trim().toLowerCase();
    if (status === 'active' || status === 'archived') return status;
    return null;
}

function canAssignRole(actorRole, targetRole) {
    const safeActorRole = normalizeRole(actorRole);
    const safeTargetRole = normalizeRole(targetRole);
    if (!safeActorRole || !safeTargetRole) return false;
    const allowed = ROLE_ASSIGNMENT_POLICY[safeActorRole];
    return Boolean(allowed && allowed.has(safeTargetRole));
}

function slugify(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
}

function isValidSlug(value) {
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

function parseBoolean(value, fallback = false) {
    if (typeof value === 'boolean') return value;
    return fallback;
}

function parsePositiveInt(value, fallback = 1) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return parsed;
}

function parseSessionTimeoutMinutes(value, fallback = 30) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(5, Math.min(43200, parsed));
}

function hashInviteToken(token) {
    return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

function createInviteToken() {
    return crypto.randomBytes(32).toString('base64url');
}

function combinePermissionRows(rows) {
    return rows.reduce((acc, row) => ({
        canRead: acc.canRead || Boolean(row.canRead),
        canWrite: acc.canWrite || Boolean(row.canWrite),
        canManage: acc.canManage || Boolean(row.canManage),
        canExport: acc.canExport || Boolean(row.canExport),
    }), {
        canRead: false,
        canWrite: false,
        canManage: false,
        canExport: false,
    });
}

function isEmailValid(value) {
    const safe = String(value || '').trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safe);
}

function safeJsonString(value) {
    try {
        return JSON.stringify(value || {});
    } catch {
        return '{}';
    }
}

function safeJsonParse(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

function decodeBase64Utf8(value) {
    const safe = String(value || '').trim();
    if (!safe || !isBase64(safe)) return '';
    try {
        return Buffer.from(safe, 'base64').toString('utf8');
    } catch {
        return '';
    }
}

function parseBase64JsonObject(value) {
    const decoded = decodeBase64Utf8(value);
    if (!decoded) return null;
    try {
        const parsed = JSON.parse(decoded);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed;
        }
    } catch {
        return null;
    }
    return null;
}

function sanitizeVaultDepartmentTag(value) {
    return String(value || '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 80);
}

function decodeVaultDepartmentTagEnvelope(value) {
    const parsed = parseBase64JsonObject(value);
    if (!parsed) return '';
    return sanitizeVaultDepartmentTag(
        parsed.departmentTag
        || parsed.department
        || parsed.tag
        || parsed.functionTag
        || ''
    );
}

function resolveVaultDepartmentTagsFromMetadata(metadata) {
    const safeMetadata = toObjectOrEmpty(metadata);
    const tags = {};
    for (const key of ORG_VAULT_TAGS_METADATA_KEYS) {
        const source = toObjectOrEmpty(safeMetadata[key]);
        for (const [vaultIdRaw, encryptedValue] of Object.entries(source)) {
            const vaultId = sanitizeText(vaultIdRaw, 120);
            const safeEncryptedValue = String(encryptedValue || '').trim();
            if (!vaultId || !safeEncryptedValue || !isBase64(safeEncryptedValue)) continue;
            tags[vaultId] = safeEncryptedValue;
        }
    }
    return tags;
}

function upsertVaultDepartmentTagInMetadata(existingMetadata, vaultId, departmentTagEncrypted) {
    const safeVaultId = sanitizeText(vaultId, 120);
    if (!safeVaultId) {
        return toObjectOrEmpty(existingMetadata);
    }
    const safeEncryptedTag = String(departmentTagEncrypted || '').trim();
    const current = resolveVaultDepartmentTagsFromMetadata(existingMetadata);
    if (safeEncryptedTag && isBase64(safeEncryptedTag)) {
        current[safeVaultId] = safeEncryptedTag;
    } else {
        delete current[safeVaultId];
    }
    return {
        ...toObjectOrEmpty(existingMetadata),
        vaultDepartmentTags: current,
    };
}

function isEncryptedFieldEnvelope(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const ciphertext = String(value.ciphertext || '').trim();
    const nonce = String(value.nonce || '').trim();
    return Boolean(ciphertext && nonce && isBase64(ciphertext) && isBase64(nonce));
}

function validateOrganizationItemCiphertextEnvelopeV2(ciphertext) {
    const safeCiphertext = String(ciphertext || '').trim();
    if (!safeCiphertext || !isBase64(safeCiphertext)) {
        return {
            ok: false,
            error: 'ciphertext must be base64 encoded.',
        };
    }
    const parsed = parseBase64JsonObject(safeCiphertext);
    if (!parsed) {
        return {
            ok: false,
            error: 'ciphertext must be a base64 JSON envelope.',
        };
    }
    if (Number(parsed.v) !== 2 || String(parsed.kind || '').trim() !== ORG_ITEM_ENVELOPE_V2_KIND) {
        return {
            ok: false,
            error: 'ciphertext must be organization-item-envelope-v2.',
        };
    }
    if (String(parsed.scope || '').trim() !== 'organization-item') {
        return {
            ok: false,
            error: 'ciphertext scope must be organization-item.',
        };
    }
    if (String(parsed.alg || '').trim() !== 'AES-256-GCM') {
        return {
            ok: false,
            error: 'ciphertext alg must be AES-256-GCM.',
        };
    }
    const fields = parsed.fields;
    if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
        return {
            ok: false,
            error: 'ciphertext fields object is required.',
        };
    }
    for (const field of ORG_ITEM_ENVELOPE_FIELDS) {
        if (!isEncryptedFieldEnvelope(fields[field])) {
            return {
                ok: false,
                error: `ciphertext field "${field}" must include base64 ciphertext and nonce.`,
            };
        }
    }
    return {
        ok: true,
        parsed,
        ciphertextVersion: clampInt(parsed.v, 1, 10000, 2),
        ciphertextKind: sanitizeText(parsed.kind, 120) || ORG_ITEM_ENVELOPE_V2_KIND,
    };
}

function validateOrganizationItemCiphertextEnvelope(ciphertext, expected = {}) {
    const safeCiphertext = String(ciphertext || '').trim();
    const parsed = parseBase64JsonObject(safeCiphertext);
    const version = Number(parsed?.v || 0);
    const kind = String(parsed?.kind || '').trim();
    const minEnvelopeVersion = Math.max(
        2,
        clampInt(expected.minEnvelopeVersion, 2, 3, ORG_ITEM_MIN_ENVELOPE_VERSION)
    );

    if (version === 3 || kind === ORG_ITEM_ENVELOPE_V3_KIND) {
        const validation = validateOrganizationItemCiphertextEnvelopeV3(safeCiphertext, expected);
        if (validation.ok) {
            return {
                ...validation,
                envelopeFamily: 'v3',
            };
        }
        return validation;
    }

    if (minEnvelopeVersion >= 3) {
        return {
            ok: false,
            error: 'Organization item envelope v3 is required by policy.',
        };
    }

    const legacyValidation = validateOrganizationItemCiphertextEnvelopeV2(safeCiphertext);
    if (!legacyValidation.ok) return legacyValidation;
    return {
        ...legacyValidation,
        envelopeFamily: 'v2',
    };
}

function validateOrganizationWrappedItemKeyPayload(payload) {
    const safePayload = String(payload || '').trim();
    if (!safePayload || !isBase64(safePayload)) {
        return {
            ok: false,
            error: 'wrappedItemKey must be base64 encoded.',
        };
    }
    const parsed = parseBase64JsonObject(safePayload);
    if (!parsed) {
        return {
            ok: false,
            error: 'wrappedItemKey must be a base64 JSON payload.',
        };
    }
    const kind = String(parsed.kind || '').trim();
    const version = Number(parsed.v || 0);
    if (version === 2 && kind === ORG_ITEM_WRAP_HINT_KIND) {
        return {
            ok: true,
            format: 'v2',
            parsed,
        };
    }
    if (
        kind === 'wrapped-item-key-envelope'
        || kind === 'wrapped-item-key-fallback'
        || kind === 'legacy-wrapped-item-key'
    ) {
        return {
            ok: true,
            format: 'legacy',
            parsed,
        };
    }
    return {
        ok: false,
        error: 'wrappedItemKey must be organization-item-wrap-hint (v2) or supported legacy wrap envelope.',
    };
}

function sha256Base64Url(value) {
    return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('base64url');
}

function validateOrganizationGrantEnvelopeV2(grantCiphertext, expected = {}) {
    const safePayload = String(grantCiphertext || '').trim();
    if (!safePayload || !isBase64(safePayload)) {
        return {
            ok: false,
            error: 'grantCiphertext must be base64 encoded.',
        };
    }
    const parsed = parseBase64JsonObject(safePayload);
    if (!parsed) {
        return {
            ok: false,
            error: 'grantCiphertext must be a base64 JSON envelope.',
        };
    }
    if (Number(parsed.v || 0) !== 2 || String(parsed.kind || '').trim() !== ORG_GRANT_ENVELOPE_V2_KIND) {
        return {
            ok: false,
            error: `grantCiphertext must be ${ORG_GRANT_ENVELOPE_V2_KIND} (v2).`,
        };
    }
    if (String(parsed.scope || '').trim() !== ORG_GRANT_ENVELOPE_SCOPE) {
        return {
            ok: false,
            error: `grantCiphertext scope must be ${ORG_GRANT_ENVELOPE_SCOPE}.`,
        };
    }
    if (String(parsed.alg || '').trim() !== 'AES-256-GCM') {
        return {
            ok: false,
            error: 'grantCiphertext alg must be AES-256-GCM.',
        };
    }
    const provenance = toObjectOrEmpty(parsed.provenance);
    const organizationId = String(provenance.organizationId || '').trim();
    const vaultId = String(provenance.vaultId || '').trim();
    const memberId = String(provenance.memberId || '').trim();
    const hierarchySchemaVersion = clampInt(provenance.hierarchySchemaVersion, 1, 1000, 0);
    const organizationRootKeyVersion = clampInt(provenance.organizationRootKeyVersion, 1, 1000000, 0);
    const vaultKeyVersion = clampInt(provenance.vaultKeyVersion, 1, 1000000, 0);
    const grantVersion = clampInt(provenance.grantVersion, 1, 1000000, 0);
    if (!organizationId || !vaultId || !memberId) {
        return {
            ok: false,
            error: 'grantCiphertext provenance must include organizationId, vaultId, and memberId.',
        };
    }
    if (organizationId !== String(expected.organizationId || '').trim()) {
        return {
            ok: false,
            error: 'grantCiphertext provenance organizationId mismatch.',
        };
    }
    if (vaultId !== String(expected.vaultId || '').trim()) {
        return {
            ok: false,
            error: 'grantCiphertext provenance vaultId mismatch.',
        };
    }
    if (memberId !== String(expected.memberId || '').trim()) {
        return {
            ok: false,
            error: 'grantCiphertext provenance memberId mismatch.',
        };
    }
    if (hierarchySchemaVersion !== clampInt(expected.hierarchySchemaVersion, 1, 1000, 0)) {
        return {
            ok: false,
            error: 'grantCiphertext provenance hierarchy schema mismatch.',
        };
    }
    if (organizationRootKeyVersion !== clampInt(expected.organizationRootKeyVersion, 1, 1000000, 0)) {
        return {
            ok: false,
            error: 'grantCiphertext provenance organization root key version mismatch.',
        };
    }
    if (vaultKeyVersion !== clampInt(expected.vaultKeyVersion, 1, 1000000, 0)) {
        return {
            ok: false,
            error: 'grantCiphertext provenance vault key version mismatch.',
        };
    }
    if (grantVersion !== clampInt(expected.grantVersion, 1, 1000000, 0)) {
        return {
            ok: false,
            error: 'grantCiphertext provenance grantVersion mismatch.',
        };
    }
    return {
        ok: true,
        parsed,
        provenance,
        digest: sha256Base64Url(safePayload),
    };
}

function validateOrganizationGrantEnvelope(grantCiphertext, expected = {}) {
    const safePayload = String(grantCiphertext || '').trim();
    const parsed = parseBase64JsonObject(safePayload);
    const version = Number(parsed?.v || 0);
    const kind = String(parsed?.kind || '').trim();
    const minEnvelopeVersion = Math.max(
        2,
        clampInt(expected.minEnvelopeVersion, 2, 3, ORG_GRANT_MIN_ENVELOPE_VERSION)
    );

    if (version === 3 || kind === ORG_GRANT_ENVELOPE_V3_KIND) {
        const validation = validateOrganizationGrantEnvelopeV3(safePayload, expected);
        if (!validation.ok) return validation;
        return {
            ...validation,
            envelopeFamily: 'v3',
        };
    }

    if (minEnvelopeVersion >= 3) {
        return {
            ok: false,
            error: 'Organization grant envelope v3 is required by policy.',
        };
    }

    const legacyValidation = validateOrganizationGrantEnvelopeV2(safePayload, expected);
    if (!legacyValidation.ok) return legacyValidation;
    return {
        ...legacyValidation,
        envelopeFamily: 'v2',
    };
}

function validateOrganizationWrappedItemKeyBinding(payload, expected = {}) {
    const baseValidation = validateOrganizationWrappedItemKeyPayload(payload);
    if (!baseValidation.ok) return baseValidation;
    if (baseValidation.format !== 'v2') {
        if (parseBoolean(expected.allowLegacy, false)) return baseValidation;
        return {
            ok: false,
            error: 'wrappedItemKey must carry organization-item-wrap-hint v2 binding provenance.',
        };
    }
    const parsed = toObjectOrEmpty(baseValidation.parsed);
    if (String(parsed.scope || '').trim() !== 'organization-item') {
        return {
            ok: false,
            error: 'wrappedItemKey scope must be organization-item.',
        };
    }
    const binding = toObjectOrEmpty(parsed.binding);
    const organizationId = String(parsed.organizationId || binding.organizationId || '').trim();
    const vaultId = String(parsed.vaultId || binding.vaultId || '').trim();
    const hierarchySchemaVersion = clampInt(binding.hierarchySchemaVersion, 1, 1000, 0);
    const organizationRootKeyVersion = clampInt(binding.organizationRootKeyVersion, 1, 1000000, 0);
    const vaultKeyVersion = clampInt(binding.vaultKeyVersion, 1, 1000000, 0);
    const grantVersion = clampInt(binding.grantVersion, 1, 1000000, 0);
    const grantProvenanceDigest = String(binding.grantProvenanceDigest || '').trim();
    const actorMemberId = String(binding.actorMemberId || '').trim();
    if (!organizationId || !vaultId) {
        return {
            ok: false,
            error: 'wrappedItemKey binding must include organizationId and vaultId.',
        };
    }
    if (organizationId !== String(expected.organizationId || '').trim()) {
        return {
            ok: false,
            error: 'wrappedItemKey organizationId mismatch.',
        };
    }
    if (vaultId !== String(expected.vaultId || '').trim()) {
        return {
            ok: false,
            error: 'wrappedItemKey vaultId mismatch.',
        };
    }
    if (hierarchySchemaVersion !== clampInt(expected.hierarchySchemaVersion, 1, 1000, 0)) {
        return {
            ok: false,
            error: 'wrappedItemKey hierarchy schema mismatch.',
        };
    }
    if (organizationRootKeyVersion !== clampInt(expected.organizationRootKeyVersion, 1, 1000000, 0)) {
        return {
            ok: false,
            error: 'wrappedItemKey organization root key version mismatch.',
        };
    }
    if (vaultKeyVersion !== clampInt(expected.vaultKeyVersion, 1, 1000000, 0)) {
        return {
            ok: false,
            error: 'wrappedItemKey vault key version mismatch.',
        };
    }
    if (grantVersion !== clampInt(expected.grantVersion, 1, 1000000, 0)) {
        return {
            ok: false,
            error: 'wrappedItemKey grant version mismatch.',
        };
    }
    const expectedGrantProvenanceDigest = String(expected.grantProvenanceDigest || '').trim();
    if (expectedGrantProvenanceDigest && grantProvenanceDigest !== expectedGrantProvenanceDigest) {
        return {
            ok: false,
            error: 'wrappedItemKey grant provenance digest mismatch.',
        };
    }
    if (expected.actorMemberId && actorMemberId && actorMemberId !== String(expected.actorMemberId || '').trim()) {
        return {
            ok: false,
            error: 'wrappedItemKey actor member binding mismatch.',
        };
    }
    return {
        ok: true,
        format: 'v2',
        parsed,
        binding,
    };
}

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function toIsoDateOrEmpty(value) {
    const safe = String(value || '').trim();
    if (!safe) return '';
    const date = new Date(safe);
    if (Number.isNaN(date.getTime())) return '';
    return date.toISOString();
}

function clampInt(value, min, max, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function sanitizeText(value, maxLength = 1024) {
    return String(value || '').trim().slice(0, maxLength);
}

function protectAtRest(value, context) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    return encryptAtRest(raw, `orgs.${context}`);
}

function revealAtRest(value, context) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    return decryptAtRest(raw, `orgs.${context}`);
}

function normalizeDomain(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/+$/, '');
}

function canManageContinuity(membership) {
    return CONTINUITY_ALLOWED_ROLES.has(String(membership?.role || '').toLowerCase());
}

function normalizeContinuityPolicyType(value) {
    const safe = String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 64);
    if (!safe) return null;
    if (CONTINUITY_POLICY_TYPES.has(safe)) return safe;
    return safe;
}

function normalizeContinuityStatus(value, fallback = 'active') {
    const safe = String(value || '').trim().toLowerCase();
    if (CONTINUITY_STATUS.has(safe)) return safe;
    return CONTINUITY_STATUS.has(fallback) ? fallback : 'active';
}

function createPolicyRuleId() {
    try {
        if (typeof crypto.randomUUID === 'function') {
            return crypto.randomUUID();
        }
    } catch {
        // fallback below
    }
    return crypto.randomBytes(12).toString('hex');
}

function sanitizePolicyEngineScope(input) {
    const raw = toObjectOrEmpty(input);
    const scopeTypeRaw = String(raw.scopeType || '').trim().toLowerCase();
    const scopeType = ORG_POLICY_ENGINE_SCOPE_TYPES.has(scopeTypeRaw)
        ? scopeTypeRaw
        : 'organization';
    const scopeId = sanitizeText(raw.scopeId, 120);
    return {
        scopeType,
        scopeId: scopeType === 'organization' ? '' : scopeId,
    };
}

function sanitizePolicyEngineCondition(input) {
    const raw = toObjectOrEmpty(input);
    const fieldRaw = String(raw.field || '').trim().toLowerCase();
    const operatorRaw = String(raw.operator || '').trim().toLowerCase();
    const field = ORG_POLICY_ENGINE_CONDITION_FIELDS.has(fieldRaw) ? fieldRaw : '';
    const operator = ORG_POLICY_ENGINE_OPERATORS.has(operatorRaw) ? operatorRaw : 'eq';
    const value = sanitizeText(raw.value, 240);
    if (!field) return null;
    return {
        field,
        operator,
        value,
    };
}

function sanitizePolicyEngineAction(input) {
    const raw = toObjectOrEmpty(input);
    const typeRaw = String(raw.type || '').trim().toLowerCase();
    const type = ORG_POLICY_ENGINE_ACTIONS.has(typeRaw) ? typeRaw : '';
    if (!type) return null;
    return {
        type,
        value: sanitizeText(raw.value, 240),
    };
}

function sanitizePolicyEngineRule(input, index = 0) {
    const raw = toObjectOrEmpty(input);
    const id = sanitizeText(raw.id, 120) || createPolicyRuleId();
    const name = sanitizeText(raw.name, 160);
    if (!name) return null;
    const nowIso = new Date().toISOString();
    const createdAt = toIsoDateOrEmpty(raw.createdAt) || nowIso;
    const updatedAt = toIsoDateOrEmpty(raw.updatedAt) || nowIso;
    const conditions = (Array.isArray(raw.conditions) ? raw.conditions : [])
        .map((entry) => sanitizePolicyEngineCondition(entry))
        .filter(Boolean)
        .slice(0, 8);
    const actions = (Array.isArray(raw.actions) ? raw.actions : [])
        .map((entry) => sanitizePolicyEngineAction(entry))
        .filter(Boolean)
        .slice(0, 5);
    if (conditions.length === 0 || actions.length === 0) return null;
    return {
        id,
        name,
        description: sanitizeText(raw.description, 500),
        enabled: parseBoolean(raw.enabled, true),
        priority: clampInt(raw.priority, 1, 1000, Math.min(1000, Math.max(1, index + 1))),
        scope: sanitizePolicyEngineScope(raw.scope),
        conditions,
        actions,
        createdAt,
        updatedAt: nowIso || updatedAt,
    };
}

function sanitizePolicyEngineRules(input) {
    const rawRules = Array.isArray(input) ? input : [];
    const sanitized = [];
    const seenIds = new Set();
    for (let index = 0; index < rawRules.length; index += 1) {
        const rule = sanitizePolicyEngineRule(rawRules[index], index);
        if (!rule) continue;
        if (seenIds.has(rule.id)) {
            rule.id = createPolicyRuleId();
        }
        seenIds.add(rule.id);
        sanitized.push(rule);
        if (sanitized.length >= 100) break;
    }
    return sanitized.sort((a, b) => {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.name.localeCompare(b.name);
    });
}

function resolvePolicyEngineStateFromMetadata(metadata) {
    const source = toObjectOrEmpty(metadata?.policyEngine || metadata?.policyEngineRules);
    return {
        rules: sanitizePolicyEngineRules(source.rules),
        updatedAt: toIsoDateOrEmpty(source.updatedAt),
    };
}

function createApprovalRequestKey(memberId, vaultId) {
    return `${sanitizeText(memberId, 120)}:${sanitizeText(vaultId, 120)}`;
}

function normalizeApprovalRiskLevel(value, fallback = 'medium') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_APPROVAL_RISK_LEVELS.has(safe)) return safe;
    return ORG_APPROVAL_RISK_LEVELS.has(fallback) ? fallback : 'medium';
}

function inferApprovalRiskLevelFromPermissions(permissions = {}) {
    const canManage = Boolean(permissions.canManage);
    const canExport = Boolean(permissions.canExport);
    const canWrite = Boolean(permissions.canWrite);
    if (canManage && canExport) return 'critical';
    if (canManage || canExport) return 'high';
    if (canWrite) return 'medium';
    return 'low';
}

function normalizeVaultGovernanceSensitivity(value, fallback = 'standard') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_VAULT_GOVERNANCE_SENSITIVITIES.has(safe)) return safe;
    return ORG_VAULT_GOVERNANCE_SENSITIVITIES.has(fallback) ? fallback : 'standard';
}

function normalizeVaultGovernanceToggleMode(value, fallback = 'inherit') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_VAULT_GOVERNANCE_TOGGLE_MODES.has(safe)) return safe;
    return ORG_VAULT_GOVERNANCE_TOGGLE_MODES.has(fallback) ? fallback : 'inherit';
}

function normalizeVaultAccessApprovalMode(value, fallback = 'inherit') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_VAULT_ACCESS_APPROVAL_MODES.has(safe)) return safe;
    return ORG_VAULT_ACCESS_APPROVAL_MODES.has(fallback) ? fallback : 'inherit';
}

function normalizeEffectiveVaultAccessApprovalMode(value, fallback = 'standard') {
    const safe = String(value || '').trim().toLowerCase();
    if (safe === 'standard' || safe === 'require_approval' || safe === 'require_owner') return safe;
    if (fallback === 'standard' || fallback === 'require_approval' || fallback === 'require_owner') return fallback;
    return 'standard';
}

function sanitizeVaultGovernanceDefaults(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const safeFallback = toObjectOrEmpty(fallback);
    const fallbackSensitivityModes = toObjectOrEmpty(safeFallback.sensitivityAccessApprovalModes);
    const rawSensitivityModes = toObjectOrEmpty(raw.sensitivityAccessApprovalModes);
    return {
        exportStepUpMode: normalizeVaultGovernanceToggleMode(
            raw.exportStepUpMode,
            safeFallback.exportStepUpMode || DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS.exportStepUpMode
        ),
        deviceApprovalMode: normalizeVaultGovernanceToggleMode(
            raw.deviceApprovalMode,
            safeFallback.deviceApprovalMode || DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS.deviceApprovalMode
        ),
        accessApprovalMode: normalizeVaultAccessApprovalMode(
            raw.accessApprovalMode,
            safeFallback.accessApprovalMode || DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS.accessApprovalMode
        ),
        sensitivityAccessApprovalModes: {
            standard: normalizeEffectiveVaultAccessApprovalMode(
                rawSensitivityModes.standard,
                fallbackSensitivityModes.standard || DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS.sensitivityAccessApprovalModes.standard
            ),
            sensitive: normalizeEffectiveVaultAccessApprovalMode(
                rawSensitivityModes.sensitive,
                fallbackSensitivityModes.sensitive || DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS.sensitivityAccessApprovalModes.sensitive
            ),
            critical: normalizeEffectiveVaultAccessApprovalMode(
                rawSensitivityModes.critical,
                fallbackSensitivityModes.critical || DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS.sensitivityAccessApprovalModes.critical
            ),
        },
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || toIsoDateOrEmpty(safeFallback.updatedAt),
        updatedByMemberId: sanitizeText(raw.updatedByMemberId || safeFallback.updatedByMemberId, 120),
    };
}

function resolveVaultGovernanceDefaultsFromMetadata(metadata) {
    const source = toObjectOrEmpty(metadata?.[ORG_VAULT_GOVERNANCE_DEFAULTS_METADATA_KEY]);
    return sanitizeVaultGovernanceDefaults(source, DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS);
}

function sanitizeVaultGovernanceProfile(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    return {
        vaultId: sanitizeText(raw.vaultId || fallback.vaultId, 120),
        sensitivity: normalizeVaultGovernanceSensitivity(raw.sensitivity, fallback.sensitivity || 'standard'),
        exportStepUpMode: normalizeVaultGovernanceToggleMode(raw.exportStepUpMode, fallback.exportStepUpMode || 'inherit'),
        deviceApprovalMode: normalizeVaultGovernanceToggleMode(raw.deviceApprovalMode, fallback.deviceApprovalMode || 'inherit'),
        accessApprovalMode: normalizeVaultAccessApprovalMode(raw.accessApprovalMode, fallback.accessApprovalMode || 'inherit'),
        notes: sanitizeText(raw.notes || fallback.notes, 240),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || toIsoDateOrEmpty(fallback.updatedAt),
        updatedByMemberId: sanitizeText(raw.updatedByMemberId || fallback.updatedByMemberId, 120),
    };
}

function resolveVaultGovernanceProfilesFromMetadata(metadata) {
    const source = toObjectOrEmpty(metadata?.vaultGovernanceProfiles || metadata?.vaultGovernance);
    const profiles = {};
    for (const [vaultId, value] of Object.entries(source)) {
        const safeVaultId = sanitizeText(vaultId, 120);
        if (!safeVaultId) continue;
        profiles[safeVaultId] = sanitizeVaultGovernanceProfile(value, { vaultId: safeVaultId });
    }
    return profiles;
}

function riskLevelRank(level) {
    switch (normalizeApprovalRiskLevel(level, 'low')) {
        case 'critical':
            return 4;
        case 'high':
            return 3;
        case 'medium':
            return 2;
        default:
            return 1;
    }
}

function maxApprovalRiskLevel(...levels) {
    let selected = 'low';
    for (const level of levels) {
        const normalized = normalizeApprovalRiskLevel(level, 'low');
        if (riskLevelRank(normalized) > riskLevelRank(selected)) {
            selected = normalized;
        }
    }
    return selected;
}

function resolveEffectiveVaultGovernance(profile, organizationPolicy = {}, governanceDefaults = {}, options = {}) {
    const safeProfile = sanitizeVaultGovernanceProfile(profile);
    const safeDefaults = sanitizeVaultGovernanceDefaults(governanceDefaults, DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS);
    const safePolicyRules = sanitizePolicyEngineRules(options?.policyEngineRules);
    const hasDefaultExportOverride = safeDefaults.exportStepUpMode === 'required' || safeDefaults.exportStepUpMode === 'not_required';
    const hasDefaultDeviceOverride = safeDefaults.deviceApprovalMode === 'required' || safeDefaults.deviceApprovalMode === 'not_required';
    const hasDefaultAccessApprovalOverride = safeDefaults.accessApprovalMode !== 'inherit';
    const sensitivityDefaultMode = normalizeEffectiveVaultAccessApprovalMode(
        safeDefaults.sensitivityAccessApprovalModes[safeProfile.sensitivity],
        safeProfile.sensitivity === 'critical'
            ? 'require_owner'
            : safeProfile.sensitivity === 'sensitive'
                ? 'require_approval'
                : 'standard'
    );
    let exportStepUpModeSource = 'vault_profile.export_step_up_mode';
    let requireStepUpForExport = safeProfile.exportStepUpMode === 'required';
    if (safeProfile.exportStepUpMode === 'inherit') {
        if (hasDefaultExportOverride) {
            requireStepUpForExport = safeDefaults.exportStepUpMode === 'required';
            exportStepUpModeSource = 'organization_defaults.export_step_up_mode';
        } else {
            requireStepUpForExport = parseBoolean(organizationPolicy?.requireStepUpForExport, true);
            exportStepUpModeSource = 'organization_policy.require_step_up_for_export';
        }
    }
    let deviceApprovalModeSource = 'vault_profile.device_approval_mode';
    let requireDeviceApproval = safeProfile.deviceApprovalMode === 'required';
    if (safeProfile.deviceApprovalMode === 'inherit') {
        if (hasDefaultDeviceOverride) {
            requireDeviceApproval = safeDefaults.deviceApprovalMode === 'required';
            deviceApprovalModeSource = 'organization_defaults.device_approval_mode';
        } else {
            requireDeviceApproval = parseBoolean(organizationPolicy?.requireDeviceApproval, false);
            deviceApprovalModeSource = 'organization_policy.require_device_approval';
        }
    }
    let accessApprovalModeSource = 'vault_profile.access_approval_mode';
    let accessApprovalMode = safeProfile.accessApprovalMode;
    if (safeProfile.accessApprovalMode === 'inherit') {
        if (hasDefaultAccessApprovalOverride) {
            accessApprovalMode = safeDefaults.accessApprovalMode;
            accessApprovalModeSource = 'organization_defaults.access_approval_mode';
        } else {
            accessApprovalMode = sensitivityDefaultMode;
            accessApprovalModeSource = `organization_defaults.sensitivity_access_approval_modes.${safeProfile.sensitivity}`;
        }
    }
    const effectiveApprovalRisk = accessApprovalMode === 'require_owner'
        ? 'critical'
        : accessApprovalMode === 'require_approval'
            ? 'high'
            : safeProfile.sensitivity === 'critical'
                ? 'high'
                : safeProfile.sensitivity === 'sensitive'
                    ? 'medium'
                    : 'low';
    const effectiveApprovalRiskSource = accessApprovalMode === 'require_owner' || accessApprovalMode === 'require_approval'
        ? 'effective_access_approval_mode'
        : `vault_profile.sensitivity.${safeProfile.sensitivity}`;
    const inheritedFields = [];
    if (safeProfile.exportStepUpMode === 'inherit') inheritedFields.push('exportStepUpMode');
    if (safeProfile.deviceApprovalMode === 'inherit') inheritedFields.push('deviceApprovalMode');
    if (safeProfile.accessApprovalMode === 'inherit') inheritedFields.push('accessApprovalMode');
    if (safeProfile.exportStepUpMode === 'inherit' && hasDefaultExportOverride) {
        inheritedFields.push('organizationDefaults.exportStepUpMode');
    }
    if (safeProfile.deviceApprovalMode === 'inherit' && hasDefaultDeviceOverride) {
        inheritedFields.push('organizationDefaults.deviceApprovalMode');
    }
    if (safeProfile.accessApprovalMode === 'inherit' && hasDefaultAccessApprovalOverride) {
        inheritedFields.push('organizationDefaults.accessApprovalMode');
    }
    if (safeProfile.accessApprovalMode === 'inherit' && !hasDefaultAccessApprovalOverride) {
        inheritedFields.push('organizationDefaults.sensitivityAccessApprovalModes');
    }

    const policyRuleScopes = {
        organization: {
            count: 0,
            ruleIds: [],
        },
        role: {
            count: 0,
            scopeIds: [],
            rulesByScope: {},
        },
        group: {
            count: 0,
            scopeIds: [],
            rulesByScope: {},
        },
        vault: {
            count: 0,
            scopeIds: [],
            rulesByScope: {},
            matchedVaultRuleCount: 0,
            matchedVaultRuleIds: [],
        },
    };
    for (const rule of safePolicyRules) {
        const scopeType = String(rule?.scope?.scopeType || '').trim().toLowerCase();
        const scopeId = sanitizeText(rule?.scope?.scopeId, 120);
        const ruleId = sanitizeText(rule?.id, 120);
        if (!ruleId) continue;
        if (scopeType === 'organization') {
            policyRuleScopes.organization.count += 1;
            if (policyRuleScopes.organization.ruleIds.length < 50) {
                policyRuleScopes.organization.ruleIds.push(ruleId);
            }
            continue;
        }
        if (scopeType === 'role' || scopeType === 'group' || scopeType === 'vault') {
            const bucket = policyRuleScopes[scopeType];
            bucket.count += 1;
            if (scopeId && !bucket.scopeIds.includes(scopeId) && bucket.scopeIds.length < 100) {
                bucket.scopeIds.push(scopeId);
            }
            const mapKey = scopeId || '__all__';
            const existingBucket = toObjectOrEmpty(bucket.rulesByScope[mapKey]);
            const nextBucket = {
                count: clampInt(existingBucket.count, 0, 1000000, 0) + 1,
                ruleIds: Array.isArray(existingBucket.ruleIds) ? existingBucket.ruleIds.slice(0, 50) : [],
            };
            if (!nextBucket.ruleIds.includes(ruleId) && nextBucket.ruleIds.length < 50) {
                nextBucket.ruleIds.push(ruleId);
            }
            bucket.rulesByScope[mapKey] = nextBucket;
            if (scopeType === 'vault') {
                const isMatchedVaultRule = !scopeId || scopeId === safeProfile.vaultId;
                if (isMatchedVaultRule) {
                    bucket.matchedVaultRuleCount += 1;
                    if (!bucket.matchedVaultRuleIds.includes(ruleId) && bucket.matchedVaultRuleIds.length < 50) {
                        bucket.matchedVaultRuleIds.push(ruleId);
                    }
                }
            }
        }
    }
    const delegationTree = {
        resolutionOrder: [
            'organization_policy',
            'organization_defaults',
            'vault_profile',
            'effective_resolution',
        ],
        layers: [
            {
                layer: 'organization_policy',
                source: 'organization_policy',
                values: {
                    requireStepUpForExport: parseBoolean(organizationPolicy?.requireStepUpForExport, true),
                    requireDeviceApproval: parseBoolean(organizationPolicy?.requireDeviceApproval, false),
                },
            },
            {
                layer: 'organization_defaults',
                source: 'vaultGovernanceDefaults',
                values: {
                    exportStepUpMode: safeDefaults.exportStepUpMode,
                    deviceApprovalMode: safeDefaults.deviceApprovalMode,
                    accessApprovalMode: safeDefaults.accessApprovalMode,
                    sensitivityAccessApprovalModes: safeDefaults.sensitivityAccessApprovalModes,
                },
            },
            {
                layer: 'vault_profile',
                source: 'vaultGovernanceProfile',
                values: {
                    vaultId: safeProfile.vaultId,
                    sensitivity: safeProfile.sensitivity,
                    exportStepUpMode: safeProfile.exportStepUpMode,
                    deviceApprovalMode: safeProfile.deviceApprovalMode,
                    accessApprovalMode: safeProfile.accessApprovalMode,
                },
            },
            {
                layer: 'effective_resolution',
                source: 'resolved_effective_policy',
                values: {
                    accessApprovalMode,
                    requireStepUpForExport,
                    requireDeviceApproval,
                    effectiveApprovalRisk,
                },
            },
        ],
        policyRuleScopes,
        generatedAt: new Date().toISOString(),
    };
    return {
        sensitivity: safeProfile.sensitivity,
        accessApprovalMode,
        requireStepUpForExport,
        requireDeviceApproval,
        effectiveApprovalRisk,
        inheritedFields,
        sourceMap: {
            sensitivity: 'vault_profile.sensitivity',
            accessApprovalMode: accessApprovalModeSource,
            exportStepUpMode: exportStepUpModeSource,
            requireStepUpForExport: exportStepUpModeSource,
            deviceApprovalMode: deviceApprovalModeSource,
            requireDeviceApproval: deviceApprovalModeSource,
            effectiveApprovalRisk: effectiveApprovalRiskSource,
        },
        lineage: [
            {
                field: 'sensitivity',
                source: 'vault_profile.sensitivity',
                value: safeProfile.sensitivity,
            },
            {
                field: 'accessApprovalMode',
                source: accessApprovalModeSource,
                value: accessApprovalMode,
            },
            {
                field: 'requireStepUpForExport',
                source: exportStepUpModeSource,
                value: requireStepUpForExport,
            },
            {
                field: 'requireDeviceApproval',
                source: deviceApprovalModeSource,
                value: requireDeviceApproval,
            },
            {
                field: 'effectiveApprovalRisk',
                source: effectiveApprovalRiskSource,
                value: effectiveApprovalRisk,
            },
        ],
        delegationTree,
    };
}

function resolveVaultApprovalRiskState(metadata, vaultId, permissions = {}, organizationPolicy = {}) {
    const governanceProfiles = resolveVaultGovernanceProfilesFromMetadata(metadata);
    const governanceDefaults = resolveVaultGovernanceDefaultsFromMetadata(metadata);
    const policyEngineState = resolvePolicyEngineStateFromMetadata(metadata);
    const profile = sanitizeVaultGovernanceProfile(governanceProfiles[vaultId], { vaultId });
    const effective = resolveEffectiveVaultGovernance(profile, organizationPolicy, governanceDefaults, {
        policyEngineRules: policyEngineState.rules,
    });
    return {
        profile,
        effective,
        riskLevel: maxApprovalRiskLevel(
            inferApprovalRiskLevelFromPermissions(permissions),
            effective.effectiveApprovalRisk
        ),
    };
}

function toRuleValueList(value) {
    if (Array.isArray(value)) {
        return value
            .map((entry) => String(entry || '').trim().toLowerCase())
            .filter(Boolean);
    }
    return String(value || '')
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean);
}

function evaluatePolicyConditionMatch(condition, context) {
    const field = String(condition?.field || '').trim();
    const operator = String(condition?.operator || '').trim();
    const expectedRaw = String(condition?.value || '').trim();
    if (!field || !operator) return false;
    const actualRaw = context[field];
    const expectedLower = expectedRaw.toLowerCase();
    const actualList = Array.isArray(actualRaw)
        ? actualRaw.map((entry) => String(entry || '').trim().toLowerCase()).filter(Boolean)
        : [];
    const actualLower = Array.isArray(actualRaw)
        ? ''
        : String(actualRaw || '').trim().toLowerCase();
    const actualNumber = Number.parseFloat(Array.isArray(actualRaw) ? '' : String(actualRaw || ''));
    const expectedNumber = Number.parseFloat(expectedRaw);
    const expectedList = toRuleValueList(expectedRaw);
    const includesExpected = Array.isArray(actualRaw)
        ? actualList.includes(expectedLower)
        : actualLower === expectedLower;
    if (operator === 'eq') return includesExpected;
    if (operator === 'neq') return !includesExpected;
    if (operator === 'contains') {
        if (Array.isArray(actualRaw)) return actualList.includes(expectedLower);
        return actualLower.includes(expectedLower);
    }
    if (operator === 'in') {
        if (Array.isArray(actualRaw)) {
            return actualList.some((entry) => expectedList.includes(entry));
        }
        return expectedList.includes(actualLower);
    }
    if (operator === 'not_in') {
        if (Array.isArray(actualRaw)) {
            return actualList.every((entry) => !expectedList.includes(entry));
        }
        return !expectedList.includes(actualLower);
    }
    if (operator === 'gt') {
        if (!Number.isFinite(actualNumber) || !Number.isFinite(expectedNumber)) return false;
        return actualNumber > expectedNumber;
    }
    if (operator === 'lt') {
        if (!Number.isFinite(actualNumber) || !Number.isFinite(expectedNumber)) return false;
        return actualNumber < expectedNumber;
    }
    return false;
}

function doesPolicyRuleApplyToContext(rule, context) {
    const scopeType = String(rule?.scope?.scopeType || '').trim();
    const scopeId = String(rule?.scope?.scopeId || '').trim();
    if (scopeType === 'role') {
        return !scopeId || scopeId.toLowerCase() === String(context.member_role || '').toLowerCase();
    }
    if (scopeType === 'group') {
        if (!scopeId) return true;
        const groups = Array.isArray(context.group_id)
            ? context.group_id.map((entry) => String(entry || '').trim().toLowerCase())
            : [];
        return groups.includes(scopeId.toLowerCase());
    }
    if (scopeType === 'vault') {
        return !scopeId || scopeId.toLowerCase() === String(context.vault_id || '').toLowerCase();
    }
    return true;
}

function resolvePolicyActionsForContext(rules, context) {
    const actionSet = new Set();
    const matchedRuleNames = [];
    const safeRules = Array.isArray(rules) ? rules : [];
    for (const rule of safeRules) {
        if (!rule || !parseBoolean(rule.enabled, true)) continue;
        if (!doesPolicyRuleApplyToContext(rule, context)) continue;
        const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
        if (conditions.length === 0) continue;
        const allMatch = conditions.every((condition) => evaluatePolicyConditionMatch(condition, context));
        if (!allMatch) continue;
        matchedRuleNames.push(sanitizeText(rule.name, 160) || sanitizeText(rule.id, 120) || 'rule');
        const actions = Array.isArray(rule.actions) ? rule.actions : [];
        for (const action of actions) {
            const type = String(action?.type || '').trim().toLowerCase();
            if (type) actionSet.add(type);
        }
    }
    return {
        actionSet,
        matchedRuleNames,
    };
}

function hasFreshStepUp(authSession) {
    const stepUpAt = authSession?.stepUpAt;
    if (!stepUpAt) return false;
    const stepUpMs = stepUpAt instanceof Date ? stepUpAt.getTime() : new Date(stepUpAt).getTime();
    if (!Number.isFinite(stepUpMs)) return false;
    return (Date.now() - stepUpMs) <= STEP_UP_WINDOW_MS;
}

async function loadVaultSecurityContext(organizationId, vaultId) {
    const [organization, policy] = await Promise.all([
        prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        }),
        prisma.organizationPolicy.findUnique({
            where: { organizationId },
            select: {
                requireStepUpForExport: true,
                requireDeviceApproval: true,
            },
        }),
    ]);
    if (!organization) return null;
    const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
    const governanceProfiles = resolveVaultGovernanceProfilesFromMetadata(metadata);
    const governanceDefaults = resolveVaultGovernanceDefaultsFromMetadata(metadata);
    const policyEngine = resolvePolicyEngineStateFromMetadata(metadata);
    const profile = sanitizeVaultGovernanceProfile(governanceProfiles[vaultId], { vaultId });
    const effective = resolveEffectiveVaultGovernance(profile, policy || {}, governanceDefaults, {
        policyEngineRules: policyEngine.rules,
    });
    return {
        metadata,
        policyEngineRules: policyEngine.rules,
        governanceDefaults,
        governanceProfile: profile,
        governanceEffective: effective,
    };
}

async function enforceVaultPolicyAction({
    req,
    res,
    organizationId,
    vaultId,
    membership,
    permissions = null,
    actionType,
}) {
    const safeVaultId = sanitizeText(vaultId, 120);
    if (!safeVaultId) return true;
    const contextSnapshot = await loadVaultSecurityContext(organizationId, safeVaultId);
    if (!contextSnapshot) {
        return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
    }
    const role = String(membership?.role || '').toLowerCase();
    const isPrivileged = hasPrivilegedRole(membership);
    if (
        actionType === 'reveal'
        && !isPrivileged
        && contextSnapshot.governanceEffective.accessApprovalMode !== 'standard'
    ) {
        const activeGrant = await prisma.organizationAccessGrant.findFirst({
            where: {
                organizationId,
                organizationMemberId: membership.id,
                vaultId: safeVaultId,
                status: 'active',
            },
            select: {
                id: true,
            },
        });
        if (!activeGrant) {
            return errorResponse(
                res,
                403,
                'Reveal access is approval-gated for this vault. Request approval first.',
                'ORG_APPROVAL_REQUIRED'
            );
        }
    }
    if (actionType === 'export' && permissions && !permissions.canExport) {
        return errorResponse(res, 403, 'Export is not allowed on this vault scope.', 'ORG_FORBIDDEN');
    }
    if (actionType === 'export' && contextSnapshot.governanceEffective.requireStepUpForExport && !hasFreshStepUp(req.authSession)) {
        return res.status(403).json({
            error: 'Step-up authentication required.',
            stepUpRequired: true,
            action: 'org_export_policy',
        });
    }

    const groupIds = isPrivileged
        ? []
        : await getGroupIdsForMember(organizationId, membership.id);
    const sessionCreatedAt = req.authSession?.createdAt instanceof Date
        ? req.authSession.createdAt
        : new Date(req.authSession?.createdAt || 0);
    const sessionAgeMinutes = Number.isFinite(sessionCreatedAt.getTime())
        ? Math.max(0, Math.floor((Date.now() - sessionCreatedAt.getTime()) / 60000))
        : 0;
    const policyContext = {
        member_role: role,
        member_status: String(membership?.status || '').toLowerCase(),
        group_id: groupIds,
        vault_id: safeVaultId,
        vault_sensitivity: contextSnapshot.governanceEffective.sensitivity,
        action_type: actionType,
        risk_level: contextSnapshot.governanceEffective.effectiveApprovalRisk,
        device_trust: req.user?.sessionDeviceId ? 'trusted' : 'unknown',
        session_age_minutes: sessionAgeMinutes,
        geo_trust: 'unknown',
    };
    const evaluated = resolvePolicyActionsForContext(contextSnapshot.policyEngineRules, policyContext);
    const hasBlockAction = evaluated.actionSet.has('block_action');
    if (actionType === 'reveal' && (hasBlockAction || evaluated.actionSet.has('restrict_reveal'))) {
        return errorResponse(
            res,
            403,
            `Reveal blocked by policy engine rule: ${evaluated.matchedRuleNames[0] || 'policy_rule'}.`,
            'ORG_POLICY_RESTRICT_REVEAL'
        );
    }
    if (actionType === 'export' && (hasBlockAction || evaluated.actionSet.has('limit_export'))) {
        return errorResponse(
            res,
            403,
            `Export blocked by policy engine rule: ${evaluated.matchedRuleNames[0] || 'policy_rule'}.`,
            'ORG_POLICY_RESTRICT_EXPORT'
        );
    }
    return true;
}

async function enforceOrganizationExportPolicy({ req, res, organizationId, membership }) {
    const [organization, policy] = await Promise.all([
        prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        }),
        prisma.organizationPolicy.findUnique({
            where: { organizationId },
            select: {
                requireStepUpForExport: true,
            },
        }),
    ]);
    if (!organization) {
        return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
    }
    if (parseBoolean(policy?.requireStepUpForExport, true) && !hasFreshStepUp(req.authSession)) {
        return res.status(403).json({
            error: 'Step-up authentication required.',
            stepUpRequired: true,
            action: 'org_export_policy',
        });
    }
    const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
    const policyRules = resolvePolicyEngineStateFromMetadata(metadata).rules;
    const isPrivileged = hasPrivilegedRole(membership);
    const groupIds = isPrivileged
        ? []
        : await getGroupIdsForMember(organizationId, membership.id);
    const sessionCreatedAt = req.authSession?.createdAt instanceof Date
        ? req.authSession.createdAt
        : new Date(req.authSession?.createdAt || 0);
    const sessionAgeMinutes = Number.isFinite(sessionCreatedAt.getTime())
        ? Math.max(0, Math.floor((Date.now() - sessionCreatedAt.getTime()) / 60000))
        : 0;
    const policyContext = {
        member_role: String(membership?.role || '').toLowerCase(),
        member_status: String(membership?.status || '').toLowerCase(),
        group_id: groupIds,
        vault_id: '',
        vault_sensitivity: 'standard',
        action_type: 'export',
        risk_level: 'medium',
        device_trust: req.user?.sessionDeviceId ? 'trusted' : 'unknown',
        session_age_minutes: sessionAgeMinutes,
        geo_trust: 'unknown',
    };
    const evaluated = resolvePolicyActionsForContext(policyRules, policyContext);
    if (evaluated.actionSet.has('block_action') || evaluated.actionSet.has('limit_export')) {
        return errorResponse(
            res,
            403,
            `Export blocked by policy engine rule: ${evaluated.matchedRuleNames[0] || 'policy_rule'}.`,
            'ORG_POLICY_RESTRICT_EXPORT'
        );
    }
    return true;
}

function sanitizeApprovalMatrixEntry(input, index = 0) {
    const raw = toObjectOrEmpty(input);
    const riskLevel = normalizeApprovalRiskLevel(raw.riskLevel, 'medium');
    const label = sanitizeText(raw.label, 80) || `${riskLevel.charAt(0).toUpperCase()}${riskLevel.slice(1)} Risk`;
    const allowedRoles = (Array.isArray(raw.allowedRoles) ? raw.allowedRoles : [])
        .map((entry) => normalizeRole(entry))
        .filter(Boolean)
        .slice(0, 5);
    const normalizedAllowedRoles = allowedRoles.length > 0
        ? Array.from(new Set(allowedRoles))
        : (riskLevel === 'low'
            ? ['manager', 'admin', 'owner']
            : ['admin', 'owner']);
    return {
        id: sanitizeText(raw.id, 120) || `risk-${riskLevel}-${index + 1}`,
        label,
        riskLevel,
        requiredApprovals: clampInt(raw.requiredApprovals, 1, 5, riskLevel === 'low' ? 1 : 2),
        allowedRoles: normalizedAllowedRoles,
        escalateAfterMinutes: clampInt(raw.escalateAfterMinutes, 5, 43200, 240),
        requireOwner: parseBoolean(raw.requireOwner, riskLevel === 'critical'),
    };
}

function sanitizeApprovalConfig(input) {
    const raw = toObjectOrEmpty(input);
    const matrixRaw = Array.isArray(raw.matrix) ? raw.matrix : DEFAULT_ORG_APPROVALS.config.matrix;
    const byRisk = new Map();
    for (let index = 0; index < matrixRaw.length; index += 1) {
        const entry = sanitizeApprovalMatrixEntry(matrixRaw[index], index);
        byRisk.set(entry.riskLevel, entry);
        if (byRisk.size >= ORG_APPROVAL_RISK_LEVELS.size) break;
    }
    for (const riskLevel of ORG_APPROVAL_RISK_LEVELS) {
        if (!byRisk.has(riskLevel)) {
            byRisk.set(riskLevel, sanitizeApprovalMatrixEntry({
                riskLevel,
                label: `${riskLevel.charAt(0).toUpperCase()}${riskLevel.slice(1)} Risk`,
            }, byRisk.size));
        }
    }
    return {
        matrix: Array.from(byRisk.values()).sort((a, b) => {
            const rank = { low: 1, medium: 2, high: 3, critical: 4 };
            return (rank[a.riskLevel] || 10) - (rank[b.riskLevel] || 10);
        }),
        autoDenyAfterMinutes: clampInt(raw.autoDenyAfterMinutes, 15, 43200, 1440),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt),
    };
}

function sanitizeApprovalDecisionRecord(input, requestKey, nowIso) {
    const raw = toObjectOrEmpty(input);
    const approvals = (Array.isArray(raw.approvals) ? raw.approvals : [])
        .map((entry) => {
            const row = toObjectOrEmpty(entry);
            const actorMemberId = sanitizeText(row.actorMemberId, 120);
            const actorRole = normalizeRole(row.actorRole);
            const decision = String(row.decision || '').trim().toLowerCase();
            if (!actorMemberId || !actorRole || !ORG_APPROVAL_DECISIONS.has(decision)) return null;
            return {
                actorMemberId,
                actorRole,
                decision,
                reason: sanitizeText(row.reason, 300),
                decidedAt: toIsoDateOrEmpty(row.decidedAt) || nowIso,
            };
        })
        .filter(Boolean)
        .slice(0, 20);
    return {
        requestKey: sanitizeText(raw.requestKey, 240) || requestKey,
        memberId: sanitizeText(raw.memberId, 120),
        vaultId: sanitizeText(raw.vaultId, 120),
        riskLevel: normalizeApprovalRiskLevel(raw.riskLevel, 'medium'),
        requiredApprovals: clampInt(raw.requiredApprovals, 1, 5, 1),
        status: sanitizeText(raw.status, 40) || 'pending',
        createdAt: toIsoDateOrEmpty(raw.createdAt) || nowIso,
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || nowIso,
        escalateAt: toIsoDateOrEmpty(raw.escalateAt),
        approvals,
    };
}

function sanitizeApprovalDecisions(input, nowIso) {
    const raw = toObjectOrEmpty(input);
    const decisions = {};
    for (const [requestKeyRaw, value] of Object.entries(raw)) {
        const requestKey = sanitizeText(requestKeyRaw, 240);
        if (!requestKey || !requestKey.includes(':')) continue;
        decisions[requestKey] = sanitizeApprovalDecisionRecord(value, requestKey, nowIso);
        if (Object.keys(decisions).length >= 2000) break;
    }
    return decisions;
}

function resolveApprovalStateFromMetadata(metadata, nowIso = new Date().toISOString()) {
    const source = toObjectOrEmpty(metadata?.approvals);
    return {
        config: sanitizeApprovalConfig(toObjectOrEmpty(source.config)),
        decisions: sanitizeApprovalDecisions(source.decisions, nowIso),
    };
}

function resolveApprovalMatrixRule(config, riskLevel) {
    const safeRisk = normalizeApprovalRiskLevel(riskLevel, 'medium');
    const matrix = Array.isArray(config?.matrix) ? config.matrix : [];
    return matrix.find((entry) => entry.riskLevel === safeRisk) || matrix[0] || sanitizeApprovalMatrixEntry({
        riskLevel: safeRisk,
    }, 0);
}

function mergeApprovalDecision({
    existingRecord,
    memberId,
    vaultId,
    riskLevel,
    requiredApprovals,
    escalateAfterMinutes,
    actorMemberId,
    actorRole,
    decision,
    reason,
    nowIso,
}) {
    const requestKey = createApprovalRequestKey(memberId, vaultId);
    const record = sanitizeApprovalDecisionRecord(existingRecord, requestKey, nowIso);
    record.memberId = memberId;
    record.vaultId = vaultId;
    record.riskLevel = normalizeApprovalRiskLevel(riskLevel, record.riskLevel || 'medium');
    record.requiredApprovals = clampInt(requiredApprovals, 1, 5, record.requiredApprovals || 1);
    record.updatedAt = nowIso;
    if (!record.createdAt) {
        record.createdAt = nowIso;
    }
    if (!record.escalateAt) {
        const escalateAtTs = new Date(record.createdAt).getTime() + Math.max(5, Number(escalateAfterMinutes || 30)) * 60 * 1000;
        record.escalateAt = Number.isFinite(escalateAtTs) ? new Date(escalateAtTs).toISOString() : '';
    }
    const nextApprovals = (Array.isArray(record.approvals) ? record.approvals : [])
        .filter((entry) => sanitizeText(entry.actorMemberId, 120) !== actorMemberId);
    nextApprovals.push({
        actorMemberId,
        actorRole,
        decision,
        reason: sanitizeText(reason, 300),
        decidedAt: nowIso,
    });
    record.approvals = nextApprovals.slice(0, 20);

    const approvedCount = record.approvals.filter((entry) => entry.decision === 'approve').length;
    const deniedCount = record.approvals.filter((entry) => entry.decision === 'deny').length;
    if (deniedCount > 0) {
        record.status = 'denied';
    } else if (approvedCount >= record.requiredApprovals) {
        record.status = 'ready';
    } else {
        record.status = 'pending';
    }
    return {
        record,
        approvedCount,
        deniedCount,
        readyForIssuance: record.status === 'ready',
    };
}

function sanitizeReportTemplate(input, index = 0) {
    const raw = toObjectOrEmpty(input);
    const typeRaw = String(raw.type || '').trim().toLowerCase();
    const type = ORG_REPORT_TYPES.has(typeRaw) ? typeRaw : 'admin_activity';
    const roleFilterRaw = String(raw.roleFilter || '').trim().toLowerCase();
    const roleFilter = roleFilterRaw === 'all' ? 'all' : (normalizeRole(roleFilterRaw) || 'all');
    return {
        id: sanitizeText(raw.id, 120) || `report-template-${index + 1}`,
        name: sanitizeText(raw.name, 120) || `Template ${index + 1}`,
        description: sanitizeText(raw.description, 300),
        type,
        rangeDays: clampInt(raw.rangeDays, 1, 3650, 30),
        roleFilter,
        actionFilter: sanitizeText(raw.actionFilter, 120),
        targetTypeFilter: sanitizeText(raw.targetTypeFilter, 120),
        enabled: parseBoolean(raw.enabled, true),
        createdAt: toIsoDateOrEmpty(raw.createdAt),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt),
    };
}

function sanitizeReportSchedule(input, index = 0) {
    const raw = toObjectOrEmpty(input);
    const frequencyRaw = String(raw.frequency || '').trim().toLowerCase();
    const frequency = ORG_REPORT_SCHEDULE_FREQUENCIES.has(frequencyRaw) ? frequencyRaw : 'weekly';
    const emails = (Array.isArray(raw.emails) ? raw.emails : [])
        .map((entry) => normalizeEmail(entry))
        .filter((email) => isEmailValid(email))
        .slice(0, 30);
    return {
        id: sanitizeText(raw.id, 120) || `report-schedule-${index + 1}`,
        name: sanitizeText(raw.name, 120) || `Schedule ${index + 1}`,
        templateId: sanitizeText(raw.templateId, 120),
        type: ORG_REPORT_TYPES.has(String(raw.type || '').trim().toLowerCase())
            ? String(raw.type || '').trim().toLowerCase()
            : 'admin_activity',
        frequency,
        timeOfDayUtc: sanitizeText(raw.timeOfDayUtc, 10) || '09:00',
        dayOfWeek: clampInt(raw.dayOfWeek, 0, 6, 1),
        dayOfMonth: clampInt(raw.dayOfMonth, 1, 28, 1),
        emails,
        enabled: parseBoolean(raw.enabled, true),
        lastRunAt: toIsoDateOrEmpty(raw.lastRunAt),
        lastStatus: sanitizeText(raw.lastStatus, 40),
        createdAt: toIsoDateOrEmpty(raw.createdAt),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt),
    };
}

function sanitizeReportEvidencePackTrigger(value, fallback = 'manual') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_REPORT_EVIDENCE_PACK_TRIGGERS.has(safe)) return safe;
    return ORG_REPORT_EVIDENCE_PACK_TRIGGERS.has(fallback) ? fallback : 'manual';
}

function sanitizeReportEvidencePackAutomation(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const safeFallback = toObjectOrEmpty(fallback);
    return {
        enabled: parseBoolean(raw.enabled, parseBoolean(safeFallback.enabled, true)),
        autoGenerateOnScheduleRun: parseBoolean(
            raw.autoGenerateOnScheduleRun,
            parseBoolean(safeFallback.autoGenerateOnScheduleRun, true)
        ),
        autoGenerateOnReportGenerate: parseBoolean(
            raw.autoGenerateOnReportGenerate,
            parseBoolean(safeFallback.autoGenerateOnReportGenerate, false)
        ),
        maxPacks: clampInt(
            raw.maxPacks,
            1,
            ORG_REPORT_EVIDENCE_PACK_MAX_PACKS,
            clampInt(safeFallback.maxPacks, 1, ORG_REPORT_EVIDENCE_PACK_MAX_PACKS, 40)
        ),
        sampleRowLimit: clampInt(
            raw.sampleRowLimit,
            1,
            ORG_REPORT_EVIDENCE_PACK_MAX_SAMPLE_ROWS,
            clampInt(safeFallback.sampleRowLimit, 1, ORG_REPORT_EVIDENCE_PACK_MAX_SAMPLE_ROWS, 25)
        ),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || toIsoDateOrEmpty(safeFallback.updatedAt),
        updatedByMemberId: sanitizeText(raw.updatedByMemberId || safeFallback.updatedByMemberId, 120),
    };
}

function sanitizeReportEvidencePackSampleValue(value) {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') return sanitizeText(value, ORG_REPORT_EVIDENCE_PACK_MAX_COLUMN_VALUE_LENGTH);
    return sanitizeText(safeJsonString(value), ORG_REPORT_EVIDENCE_PACK_MAX_COLUMN_VALUE_LENGTH);
}

function sanitizeReportEvidencePackSampleRow(input) {
    const raw = toObjectOrEmpty(input);
    const row = {};
    for (const [key, value] of Object.entries(raw)) {
        const safeKey = sanitizeText(key, 80);
        if (!safeKey) continue;
        row[safeKey] = sanitizeReportEvidencePackSampleValue(value);
        if (Object.keys(row).length >= 50) break;
    }
    return row;
}

function sanitizeReportEvidencePackSignalSummary(input) {
    const raw = toObjectOrEmpty(input);
    return {
        failedDeliveries: clampInt(raw.failedDeliveries, 0, 1000000, 0),
        queueDepth: clampInt(raw.queueDepth, 0, 1000000, 0),
        deadLetterDepth: clampInt(raw.deadLetterDepth, 0, 1000000, 0),
        policyRuleCount: clampInt(raw.policyRuleCount, 0, 1000000, 0),
        enabledPolicyRuleCount: clampInt(raw.enabledPolicyRuleCount, 0, 1000000, 0),
    };
}

function sanitizeReportEvidencePack(input, index = 0, options = {}) {
    const raw = toObjectOrEmpty(input);
    const safeType = ORG_REPORT_TYPES.has(String(raw.reportType || '').trim().toLowerCase())
        ? String(raw.reportType || '').trim().toLowerCase()
        : 'admin_activity';
    const sampleRowLimit = clampInt(
        options.sampleRowLimit,
        1,
        ORG_REPORT_EVIDENCE_PACK_MAX_SAMPLE_ROWS,
        25
    );
    return {
        id: sanitizeText(raw.id, 120) || `evidence-pack-${index + 1}`,
        reportType: safeType,
        rangeDays: clampInt(raw.rangeDays, 1, 3650, 30),
        roleFilter: String(raw.roleFilter || '').trim().toLowerCase() === 'all'
            ? 'all'
            : (normalizeRole(raw.roleFilter) || 'all'),
        actionFilter: sanitizeText(raw.actionFilter, 120),
        targetTypeFilter: sanitizeText(raw.targetTypeFilter, 120),
        rowCount: clampInt(raw.rowCount, 0, 5000000, 0),
        trigger: sanitizeReportEvidencePackTrigger(raw.trigger, 'manual'),
        scheduleId: sanitizeText(raw.scheduleId, 120),
        templateId: sanitizeText(raw.templateId, 120),
        generatedAt: toIsoDateOrEmpty(raw.generatedAt) || new Date().toISOString(),
        generatedByMemberId: sanitizeText(raw.generatedByMemberId, 120),
        signalSummary: sanitizeReportEvidencePackSignalSummary(raw.signalSummary),
        sampleRows: (Array.isArray(raw.sampleRows) ? raw.sampleRows : [])
            .map((entry) => sanitizeReportEvidencePackSampleRow(entry))
            .slice(0, sampleRowLimit),
        digest: sanitizeText(raw.digest, 80),
    };
}

function appendReportEvidencePack(entries, nextEntry, options = {}) {
    const maxPacks = clampInt(options.maxPacks, 1, ORG_REPORT_EVIDENCE_PACK_MAX_PACKS, 40);
    const sampleRowLimit = clampInt(options.sampleRowLimit, 1, ORG_REPORT_EVIDENCE_PACK_MAX_SAMPLE_ROWS, 25);
    const normalizedRows = (Array.isArray(entries) ? entries : [])
        .map((entry, index) => sanitizeReportEvidencePack(entry, index, { sampleRowLimit }))
        .filter((entry) => Boolean(entry.id));
    const normalizedEntry = sanitizeReportEvidencePack(nextEntry, 0, { sampleRowLimit });
    const deduped = [
        normalizedEntry,
        ...normalizedRows.filter((entry) => entry.id !== normalizedEntry.id),
    ];
    return deduped
        .sort((left, right) => {
            const leftTs = new Date(String(right.generatedAt || '')).getTime();
            const rightTs = new Date(String(left.generatedAt || '')).getTime();
            return leftTs - rightTs;
        })
        .slice(0, maxPacks);
}

function buildReportEvidencePack({
    reportType,
    rangeDays,
    roleFilter,
    actionFilter,
    targetTypeFilter,
    rows,
    actorMemberId,
    trigger = 'manual',
    scheduleId = '',
    templateId = '',
    metadata = {},
    sampleRowLimit = 25,
}) {
    const safeRows = Array.isArray(rows) ? rows : [];
    const integrationSettings = resolveIntegrationSettingsFromMetadata(metadata);
    const policyEngine = resolvePolicyEngineStateFromMetadata(metadata);
    const signalSummary = sanitizeReportEvidencePackSignalSummary({
        failedDeliveries: integrationSettings.failedDeliveries,
        queueDepth: Array.isArray(integrationSettings.deliveryQueue) ? integrationSettings.deliveryQueue.length : 0,
        deadLetterDepth: Array.isArray(integrationSettings.deadLetterLog) ? integrationSettings.deadLetterLog.length : 0,
        policyRuleCount: Array.isArray(policyEngine.rules) ? policyEngine.rules.length : 0,
        enabledPolicyRuleCount: (Array.isArray(policyEngine.rules) ? policyEngine.rules : [])
            .filter((rule) => Boolean(rule.enabled))
            .length,
    });
    const generatedAt = new Date().toISOString();
    const digestSeed = safeJsonString({
        generatedAt,
        reportType,
        rangeDays,
        roleFilter,
        actionFilter,
        targetTypeFilter,
        rowCount: safeRows.length,
        trigger,
        scheduleId,
        templateId,
        signalSummary,
    });
    const digest = crypto.createHash('sha256').update(digestSeed, 'utf8').digest('hex');
    return sanitizeReportEvidencePack({
        id: `evidence_pack_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        reportType,
        rangeDays,
        roleFilter,
        actionFilter,
        targetTypeFilter,
        rowCount: safeRows.length,
        trigger,
        scheduleId,
        templateId,
        generatedAt,
        generatedByMemberId: sanitizeText(actorMemberId, 120),
        signalSummary,
        sampleRows: safeRows.slice(0, sampleRowLimit),
        digest,
    }, 0, { sampleRowLimit });
}

function sanitizeReportControlMappingFramework(value, fallback = 'custom') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_REPORT_CONTROL_MAPPING_FRAMEWORKS.has(safe)) return safe;
    return ORG_REPORT_CONTROL_MAPPING_FRAMEWORKS.has(fallback) ? fallback : 'custom';
}

function sanitizeReportControlMappingStatus(value, fallback = 'draft') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_REPORT_CONTROL_MAPPING_STATUSES.has(safe)) return safe;
    return ORG_REPORT_CONTROL_MAPPING_STATUSES.has(fallback) ? fallback : 'draft';
}

function sanitizeReportControlMapping(input, index = 0) {
    const raw = toObjectOrEmpty(input);
    const reportTypes = Array.from(new Set((Array.isArray(raw.reportTypes) ? raw.reportTypes : [])
        .map((entry) => String(entry || '').trim().toLowerCase())
        .filter((entry) => ORG_REPORT_TYPES.has(entry))));
    const ownerRoleRaw = String(raw.ownerRole || '').trim().toLowerCase();
    const ownerRole = ownerRoleRaw === 'all' ? 'all' : (normalizeRole(ownerRoleRaw) || 'owner');
    const tags = (Array.isArray(raw.tags) ? raw.tags : [])
        .map((entry) => sanitizeText(entry, 40).toLowerCase())
        .filter(Boolean)
        .slice(0, 30);
    const linkedTemplateIds = (Array.isArray(raw.linkedTemplateIds) ? raw.linkedTemplateIds : [])
        .map((entry) => sanitizeText(entry, 120))
        .filter(Boolean)
        .slice(0, 100);
    const linkedScheduleIds = (Array.isArray(raw.linkedScheduleIds) ? raw.linkedScheduleIds : [])
        .map((entry) => sanitizeText(entry, 120))
        .filter(Boolean)
        .slice(0, 100);
    const linkedEvidencePackIds = (Array.isArray(raw.linkedEvidencePackIds) ? raw.linkedEvidencePackIds : [])
        .map((entry) => sanitizeText(entry, 120))
        .filter(Boolean)
        .slice(0, 200);
    return {
        id: sanitizeText(raw.id, 120) || `control-mapping-${index + 1}`,
        framework: sanitizeReportControlMappingFramework(raw.framework, 'custom'),
        controlId: sanitizeText(raw.controlId, 120) || `control_${index + 1}`,
        controlTitle: sanitizeText(raw.controlTitle, 240) || `Control ${index + 1}`,
        description: sanitizeText(raw.description, 600),
        reportTypes: reportTypes.length > 0 ? reportTypes : ['audit_events'],
        ownerRole,
        status: sanitizeReportControlMappingStatus(raw.status, 'draft'),
        reviewIntervalDays: clampInt(raw.reviewIntervalDays, 1, 730, 90),
        lastReviewedAt: toIsoDateOrEmpty(raw.lastReviewedAt),
        tags,
        linkedTemplateIds,
        linkedScheduleIds,
        linkedEvidencePackIds,
        createdAt: toIsoDateOrEmpty(raw.createdAt),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt),
    };
}

function sanitizeReportComplianceReviewWorkflow(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const safeFallback = toObjectOrEmpty(fallback);
    return {
        enabled: parseBoolean(raw.enabled, parseBoolean(safeFallback.enabled, true)),
        autoCreateFromEvidencePacks: parseBoolean(
            raw.autoCreateFromEvidencePacks,
            parseBoolean(safeFallback.autoCreateFromEvidencePacks, true)
        ),
        requireOwnerApproval: parseBoolean(
            raw.requireOwnerApproval,
            parseBoolean(safeFallback.requireOwnerApproval, false)
        ),
        minReviewerApprovals: clampInt(
            raw.minReviewerApprovals,
            1,
            5,
            clampInt(safeFallback.minReviewerApprovals, 1, 5, 1)
        ),
        maxOpenAttestations: clampInt(
            raw.maxOpenAttestations,
            1,
            ORG_REPORT_ATTESTATION_MAX_ENTRIES,
            clampInt(safeFallback.maxOpenAttestations, 1, ORG_REPORT_ATTESTATION_MAX_ENTRIES, 250)
        ),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || toIsoDateOrEmpty(safeFallback.updatedAt),
        updatedByMemberId: sanitizeText(raw.updatedByMemberId || safeFallback.updatedByMemberId, 120),
    };
}

function sanitizeReportAttestationStatus(value, fallback = 'pending_review') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_REPORT_ATTESTATION_STATUSES.has(safe)) return safe;
    return ORG_REPORT_ATTESTATION_STATUSES.has(fallback) ? fallback : 'pending_review';
}

function sanitizeReportAttestationDecision(value, fallback = 'approve') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_REPORT_ATTESTATION_DECISIONS.has(safe)) return safe;
    return ORG_REPORT_ATTESTATION_DECISIONS.has(fallback) ? fallback : 'approve';
}

function sanitizeReportAttestationReviewEntry(input) {
    const raw = toObjectOrEmpty(input);
    return {
        actorMemberId: sanitizeText(raw.actorMemberId, 120),
        actorRole: normalizeRole(raw.actorRole) || 'member',
        decision: sanitizeReportAttestationDecision(raw.decision, 'approve'),
        reason: sanitizeText(raw.reason, 400),
        decidedAt: toIsoDateOrEmpty(raw.decidedAt) || new Date().toISOString(),
    };
}

function sanitizeReportAttestation(input, index = 0, options = {}) {
    const raw = toObjectOrEmpty(input);
    const workflow = toObjectOrEmpty(options.workflow);
    const reportType = ORG_REPORT_TYPES.has(String(raw.reportType || '').trim().toLowerCase())
        ? String(raw.reportType || '').trim().toLowerCase()
        : 'audit_events';
    const requiredApprovals = clampInt(
        raw.requiredApprovals,
        1,
        5,
        clampInt(options.defaultRequiredApprovals, 1, 5, 1)
    );
    const reviews = (Array.isArray(raw.reviews) ? raw.reviews : [])
        .map((entry) => sanitizeReportAttestationReviewEntry(entry))
        .filter((entry) => Boolean(entry.actorMemberId))
        .slice(0, 30);
    const hasRejection = reviews.some((entry) => entry.decision === 'reject');
    const approvalCount = reviews.filter((entry) => entry.decision === 'approve').length;
    const ownerApprovalCaptured = reviews.some((entry) => entry.decision === 'approve' && entry.actorRole === 'owner');
    const requireOwnerApproval = parseBoolean(workflow.requireOwnerApproval, false);
    let status = sanitizeReportAttestationStatus(raw.status, 'pending_review');
    if (hasRejection) {
        status = 'rejected';
    } else if (approvalCount >= requiredApprovals && (!requireOwnerApproval || ownerApprovalCaptured)) {
        status = 'approved';
    } else {
        status = 'pending_review';
    }
    const fallbackDecisionAt = reviews.length > 0
        ? reviews[reviews.length - 1].decidedAt
        : '';
    return {
        id: sanitizeText(raw.id, 120) || `attestation-${index + 1}`,
        mappingId: sanitizeText(raw.mappingId, 120),
        framework: sanitizeReportControlMappingFramework(raw.framework, 'custom'),
        controlId: sanitizeText(raw.controlId, 120),
        controlTitle: sanitizeText(raw.controlTitle, 240),
        reportType,
        evidencePackId: sanitizeText(raw.evidencePackId, 120),
        evidencePackDigest: sanitizeText(raw.evidencePackDigest, 80),
        status,
        requiredApprovals,
        approvalCount,
        ownerApprovalCaptured,
        summary: sanitizeText(raw.summary, 500),
        reviews,
        createdByMemberId: sanitizeText(raw.createdByMemberId, 120),
        decidedByMemberId: sanitizeText(raw.decidedByMemberId, 120),
        decisionReason: sanitizeText(raw.decisionReason, 400),
        decidedAt: toIsoDateOrEmpty(raw.decidedAt) || ((status === 'approved' || status === 'rejected') ? fallbackDecisionAt : ''),
        createdAt: toIsoDateOrEmpty(raw.createdAt) || new Date().toISOString(),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || new Date().toISOString(),
    };
}

function appendReportAttestation(entries, nextEntry, options = {}) {
    const maxEntries = clampInt(options.maxEntries, 1, ORG_REPORT_ATTESTATION_MAX_ENTRIES, 250);
    const workflow = toObjectOrEmpty(options.workflow);
    const defaultRequiredApprovals = clampInt(options.defaultRequiredApprovals, 1, 5, 1);
    const normalizedRows = (Array.isArray(entries) ? entries : [])
        .map((entry, index) => sanitizeReportAttestation(entry, index, {
            workflow,
            defaultRequiredApprovals,
        }))
        .filter((entry) => Boolean(entry.id));
    const normalizedEntry = sanitizeReportAttestation(nextEntry, 0, {
        workflow,
        defaultRequiredApprovals,
    });
    const deduped = [
        normalizedEntry,
        ...normalizedRows.filter((entry) => entry.id !== normalizedEntry.id),
    ];
    return deduped
        .sort((left, right) => {
            const leftTs = new Date(String(right.updatedAt || right.createdAt || '')).getTime();
            const rightTs = new Date(String(left.updatedAt || left.createdAt || '')).getTime();
            return leftTs - rightTs;
        })
        .slice(0, maxEntries);
}

function buildReportComplianceStats(reportingInput) {
    const reporting = toObjectOrEmpty(reportingInput);
    const controlMappings = Array.isArray(reporting.controlMappings) ? reporting.controlMappings : [];
    const attestations = Array.isArray(reporting.attestations) ? reporting.attestations : [];
    const mappedCount = controlMappings.filter((entry) => {
        const status = sanitizeReportControlMappingStatus(entry?.status, 'draft');
        return status === 'mapped' || status === 'approved' || status === 'attested';
    }).length;
    const pendingReviewCount = attestations.filter((entry) => {
        const status = sanitizeReportAttestationStatus(entry?.status, 'pending_review');
        return status === 'pending_review';
    }).length;
    const approvedCount = attestations.filter((entry) => {
        const status = sanitizeReportAttestationStatus(entry?.status, 'pending_review');
        return status === 'approved';
    }).length;
    const rejectedCount = attestations.filter((entry) => {
        const status = sanitizeReportAttestationStatus(entry?.status, 'pending_review');
        return status === 'rejected';
    }).length;
    const coveredControlIds = new Set(attestations
        .filter((entry) => sanitizeReportAttestationStatus(entry?.status, 'pending_review') === 'approved')
        .map((entry) => sanitizeText(entry?.mappingId, 120))
        .filter(Boolean));
    return {
        controlMappingCount: controlMappings.length,
        mappedControlCount: mappedCount,
        attestationCount: attestations.length,
        pendingReviewCount,
        approvedCount,
        rejectedCount,
        attestedControlCount: coveredControlIds.size,
    };
}

function buildComplianceAttestationsFromEvidencePack({
    reporting,
    evidencePack,
    actorMemberId,
    nowIso = new Date().toISOString(),
}) {
    const safeReporting = toObjectOrEmpty(reporting);
    const safeEvidencePack = toObjectOrEmpty(evidencePack);
    const workflow = sanitizeReportComplianceReviewWorkflow(
        safeReporting.complianceReviewWorkflow,
        DEFAULT_ORG_REPORTING.complianceReviewWorkflow
    );
    if (!workflow.enabled || !workflow.autoCreateFromEvidencePacks) {
        return [];
    }
    const reportType = ORG_REPORT_TYPES.has(String(safeEvidencePack.reportType || '').trim().toLowerCase())
        ? String(safeEvidencePack.reportType || '').trim().toLowerCase()
        : 'audit_events';
    const mappings = (Array.isArray(safeReporting.controlMappings) ? safeReporting.controlMappings : [])
        .map((entry, index) => sanitizeReportControlMapping(entry, index))
        .filter((entry) => {
            if (entry.status === 'draft') return false;
            return entry.reportTypes.includes(reportType);
        });
    if (mappings.length === 0) {
        return [];
    }
    const existingAttestations = (Array.isArray(safeReporting.attestations) ? safeReporting.attestations : [])
        .map((entry, index) => sanitizeReportAttestation(entry, index, {
            workflow,
            defaultRequiredApprovals: workflow.minReviewerApprovals,
        }));
    const openAttestations = existingAttestations.filter((entry) => entry.status === 'pending_review').length;
    const availableOpenSlots = Math.max(0, workflow.maxOpenAttestations - openAttestations);
    if (availableOpenSlots <= 0) {
        return [];
    }
    const created = [];
    for (const mapping of mappings) {
        if (created.length >= availableOpenSlots) break;
        const attestation = sanitizeReportAttestation({
            id: `attestation_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
            mappingId: mapping.id,
            framework: mapping.framework,
            controlId: mapping.controlId,
            controlTitle: mapping.controlTitle,
            reportType,
            evidencePackId: sanitizeText(safeEvidencePack.id, 120),
            evidencePackDigest: sanitizeText(safeEvidencePack.digest, 80),
            status: 'pending_review',
            requiredApprovals: workflow.minReviewerApprovals,
            summary: `${mapping.framework.toUpperCase()} ${mapping.controlId} evidence generated from ${reportType}.`,
            reviews: [],
            createdByMemberId: sanitizeText(actorMemberId, 120),
            createdAt: nowIso,
            updatedAt: nowIso,
        }, 0, {
            workflow,
            defaultRequiredApprovals: workflow.minReviewerApprovals,
        });
        created.push(attestation);
    }
    return created;
}

function sanitizeReportSettings(input) {
    const raw = toObjectOrEmpty(input);
    const templates = (Array.isArray(raw.templates) ? raw.templates : [])
        .map((entry, index) => sanitizeReportTemplate(entry, index))
        .slice(0, 100);
    const schedules = (Array.isArray(raw.schedules) ? raw.schedules : [])
        .map((entry, index) => sanitizeReportSchedule(entry, index))
        .slice(0, 100);
    const evidencePackAutomation = sanitizeReportEvidencePackAutomation(
        raw.evidencePackAutomation,
        DEFAULT_ORG_REPORTING.evidencePackAutomation
    );
    const complianceReviewWorkflow = sanitizeReportComplianceReviewWorkflow(
        raw.complianceReviewWorkflow,
        DEFAULT_ORG_REPORTING.complianceReviewWorkflow
    );
    const evidencePacks = (Array.isArray(raw.evidencePacks) ? raw.evidencePacks : [])
        .map((entry, index) => sanitizeReportEvidencePack(entry, index, {
            sampleRowLimit: evidencePackAutomation.sampleRowLimit,
        }))
        .sort((left, right) => {
            const leftTs = new Date(String(right.generatedAt || '')).getTime();
            const rightTs = new Date(String(left.generatedAt || '')).getTime();
            return leftTs - rightTs;
        })
        .slice(0, evidencePackAutomation.maxPacks);
    const controlMappings = (Array.isArray(raw.controlMappings) ? raw.controlMappings : [])
        .map((entry, index) => sanitizeReportControlMapping(entry, index))
        .slice(0, ORG_REPORT_CONTROL_MAPPING_MAX_ENTRIES);
    const attestations = (Array.isArray(raw.attestations) ? raw.attestations : [])
        .map((entry, index) => sanitizeReportAttestation(entry, index, {
            workflow: complianceReviewWorkflow,
            defaultRequiredApprovals: complianceReviewWorkflow.minReviewerApprovals,
        }))
        .sort((left, right) => {
            const leftTs = new Date(String(right.updatedAt || right.createdAt || '')).getTime();
            const rightTs = new Date(String(left.updatedAt || left.createdAt || '')).getTime();
            return leftTs - rightTs;
        })
        .slice(0, ORG_REPORT_ATTESTATION_MAX_ENTRIES);
    return {
        templates,
        schedules,
        evidencePacks,
        controlMappings,
        attestations,
        complianceReviewWorkflow,
        evidencePackAutomation,
        updatedAt: toIsoDateOrEmpty(raw.updatedAt),
    };
}

function resolveReportSettingsFromMetadata(metadata) {
    const source = toObjectOrEmpty(metadata?.reporting);
    return sanitizeReportSettings({
        ...DEFAULT_ORG_REPORTING,
        ...source,
    });
}

async function buildOrganizationReportRows({
    organizationId,
    reportType,
    rangeDays = 30,
    roleFilter = 'all',
    actionFilter = '',
    targetTypeFilter = '',
    limit = 5000,
}) {
    const safeType = ORG_REPORT_TYPES.has(String(reportType || '').trim().toLowerCase())
        ? String(reportType || '').trim().toLowerCase()
        : 'admin_activity';
    const safeRangeDays = clampInt(rangeDays, 1, 3650, 30);
    const safeLimit = clampInt(limit, 1, 5000, 5000);
    const sinceDate = new Date(Date.now() - safeRangeDays * 24 * 60 * 60 * 1000);
    const safeRoleFilter = roleFilter === 'all' ? 'all' : normalizeRole(roleFilter) || 'all';
    const safeActionFilter = sanitizeText(actionFilter, 120).toLowerCase();
    const safeTargetTypeFilter = sanitizeText(targetTypeFilter, 120).toLowerCase();

    if (safeType === 'member_access' || safeType === 'mfa_compliance') {
        const [members, policies] = await Promise.all([
            prisma.organizationMember.findMany({
                where: { organizationId },
                orderBy: { createdAt: 'desc' },
                take: safeLimit,
                select: {
                    id: true,
                    role: true,
                    status: true,
                    joinedAt: true,
                    lastActiveAt: true,
                    createdAt: true,
                    user: {
                        select: {
                            emailEncrypted: true,
                        },
                    },
                },
            }),
            prisma.organizationPolicy.findUnique({
                where: { organizationId },
                select: {
                    requireMfa: true,
                    requireAdminPasskey: true,
                },
            }),
        ]);
        const requireMfa = Boolean(policies?.requireMfa);
        const requireAdminPasskey = Boolean(policies?.requireAdminPasskey);
        const rows = members
            .filter((member) => safeRoleFilter === 'all' || member.role === safeRoleFilter)
            .map((member) => ({
                member_id: member.id,
                email: decryptEmail(member.user?.emailEncrypted || ''),
                role: member.role,
                status: member.status,
                joined_at: member.joinedAt ? member.joinedAt.toISOString() : '',
                last_active_at: member.lastActiveAt ? member.lastActiveAt.toISOString() : '',
                mfa_required: requireMfa,
                mfa_state: requireMfa ? 'required_by_policy' : 'optional_by_policy',
                admin_passkey_required: requireAdminPasskey && (member.role === 'owner' || member.role === 'admin'),
                report_type: safeType,
            }));
        return rows.slice(0, safeLimit);
    }

    if (safeType === 'vault_access') {
        const vaults = await prisma.organizationVault.findMany({
            where: {
                organizationId,
                deletedAt: null,
            },
            orderBy: {
                createdAt: 'desc',
            },
            take: safeLimit,
            select: {
                id: true,
                nameEncrypted: true,
                status: true,
                createdAt: true,
                updatedAt: true,
                _count: {
                    select: {
                        permissions: true,
                        items: true,
                    },
                },
            },
        });
        return vaults.map((vault) => ({
            vault_id: vault.id,
            vault_name: revealAtRest(vault.nameEncrypted, 'vault_name_encrypted'),
            status: vault.status,
            permission_rows: vault._count.permissions,
            item_count: vault._count.items,
            created_at: vault.createdAt.toISOString(),
            updated_at: vault.updatedAt.toISOString(),
        }));
    }

    const where = {
        organizationId,
        createdAt: {
            gte: sinceDate,
        },
    };
    if (safeActionFilter) {
        where.actionType = {
            contains: safeActionFilter,
        };
    }
    if (safeTargetTypeFilter) {
        where.targetType = {
            contains: safeTargetTypeFilter,
        };
    }
    if (safeRoleFilter !== 'all') {
        where.actorMember = {
            is: {
                role: safeRoleFilter,
            },
        };
    }
    const rows = await prisma.organizationActivityLog.findMany({
        where,
        orderBy: {
            createdAt: 'desc',
        },
        take: safeLimit,
        select: {
            id: true,
            actionType: true,
            targetType: true,
            targetId: true,
            metadataJson: true,
            createdAt: true,
            actorMember: {
                select: {
                    id: true,
                    role: true,
                    user: {
                        select: {
                            emailEncrypted: true,
                        },
                    },
                },
            },
        },
    });
    return rows.map((event) => ({
        event_id: event.id,
        action_type: event.actionType,
        target_type: event.targetType || '',
        target_id: event.targetId || '',
        actor_member_id: event.actorMember?.id || '',
        actor_role: event.actorMember?.role || '',
        actor_email: decryptEmail(event.actorMember?.user?.emailEncrypted || ''),
        metadata: safeJsonString(safeJsonParse(event.metadataJson) || {}),
        created_at: event.createdAt.toISOString(),
    }));
}

function inferProvisioningProvider(actionType, metadata = {}) {
    const metaProvider = String(metadata.provider || '').trim().toLowerCase();
    if (ORG_PROVISIONING_EVENT_PROVIDERS.has(metaProvider)) return metaProvider;
    const safeAction = String(actionType || '').trim().toLowerCase();
    if (safeAction.includes('scim')) return 'scim';
    if (safeAction.includes('sso')) return 'sso';
    if (safeAction.includes('domain')) return 'domain';
    if (safeAction.includes('provision')) return 'provisioning';
    if (safeAction.includes('identity')) return 'identity';
    return 'directory';
}

function inferProvisioningStatus(actionType, metadata = {}) {
    const metaStatus = String(metadata.status || '').trim().toLowerCase();
    if (ORG_PROVISIONING_EVENT_STATUSES.has(metaStatus)) return metaStatus;
    const safeAction = String(actionType || '').trim().toLowerCase();
    if (safeAction.includes('failed') || safeAction.includes('error')) return 'failed';
    if (safeAction.includes('warning') || safeAction.includes('degraded')) return 'warning';
    if (safeAction.includes('success') || safeAction.includes('completed') || safeAction.includes('enabled') || safeAction.includes('updated')) return 'success';
    return 'info';
}

function isProvisioningActionType(actionType) {
    const safeAction = String(actionType || '').trim().toLowerCase();
    if (!safeAction) return false;
    return (
        safeAction.includes('identity')
        || safeAction.includes('sso')
        || safeAction.includes('scim')
        || safeAction.includes('provision')
        || safeAction.includes('domain')
        || safeAction.includes('directory')
    );
}

function parseOrganizationPrivateMetadata(rawMetadata) {
    const revealed = revealAtRest(rawMetadata, 'organization_private_metadata');
    const parsed = safeJsonParse(revealed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
    }
    const legacy = String(revealed || '').trim();
    if (legacy) {
        return {
            encryptedOrgMetadata: legacy,
        };
    }
    return {};
}

async function resolveEffectiveKeyTransparencyRootContractFromStorage(
    organizationId,
    metadata,
    options = {}
) {
    const nowIso = toIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    const transparencyState = options.transparencyState
        || resolveOrganizationKeyTransparencyFromMetadata(metadata, { nowIso });
    const metadataRootContract = resolveKeyTransparencyRootContractFromMetadata(metadata, {
        nowIso,
        fallbackRootHash: sanitizeText(options.fallbackRootHash, 256)
            || sanitizeText(transparencyState.rootHash, 256),
    });
    const externalRootContract = await loadOrganizationRootContractFromExternalStore(organizationId, {
        nowIso,
        fallbackRootHash: sanitizeText(metadataRootContract.latestRootHash, 256),
    });

    let rootContract = metadataRootContract;
    let source = 'metadata';
    if (externalRootContract.ok && clampInt(externalRootContract.anchorCount, 0, 5_000_000, 0) > 0) {
        const metadataAnchorCount = clampInt(metadataRootContract.anchorCount, 0, 5_000_000, 0);
        const externalAnchorCount = clampInt(externalRootContract.anchorCount, 0, 5_000_000, 0);
        if (externalAnchorCount >= metadataAnchorCount) {
            rootContract = externalRootContract.rootContract;
            source = 'external';
        } else {
            source = 'metadata_newer_than_external';
        }
    } else if (externalRootContract.ok) {
        source = 'metadata_fallback_external_empty';
    } else {
        source = 'metadata_fallback_external_error';
    }

    return {
        rootContract,
        source,
        metadataRootContract,
        externalRootContract,
    };
}

async function mirrorOrganizationRootAnchorToExternalStore(
    organizationId,
    rootAnchoring,
    options = {}
) {
    const safeOrganizationId = sanitizeText(organizationId, 120);
    const anchor = toObjectOrEmpty(rootAnchoring).anchor;
    if (!safeOrganizationId || !toObjectOrEmpty(rootAnchoring).ok || !anchor) {
        return { ok: true, skipped: true };
    }
    const appendResult = await appendOrganizationRootAnchorToExternalStore(
        safeOrganizationId,
        anchor,
        {
            nowIso: toIsoDateOrEmpty(options.nowIso) || toIsoDateOrEmpty(anchor.createdAt) || new Date().toISOString(),
        }
    );
    if (!appendResult.ok) {
        console.warn(
            `[orgs] key transparency root-contract external mirror failed (orgId=${safeOrganizationId}): ${appendResult.error || appendResult.code || 'unknown_error'}`
        );
    }
    return appendResult;
}

function normalizeOrgKeyStatus(value, fallback = 'active') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_KEY_STATE_STATUS.has(safe)) return safe;
    return ORG_KEY_STATE_STATUS.has(fallback) ? fallback : 'active';
}

function normalizeVaultRotationJournalCheckpoint(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const at = toIsoDateOrEmpty(raw.at) || toIsoDateOrEmpty(fallback.at || '');
    if (!at) return null;

    return {
        at,
        source: sanitizeText(raw.source, 64) || sanitizeText(fallback.source, 64) || 'manual',
        actorMemberId: sanitizeText(raw.actorMemberId, 80) || sanitizeText(fallback.actorMemberId, 80),
        note: sanitizeText(raw.note, 220) || sanitizeText(fallback.note, 220),
        checkpointDigest: sanitizeText(raw.checkpointDigest, 256) || sanitizeText(fallback.checkpointDigest, 256),
        batchSize: clampInt(
            raw.batchSize,
            0,
            ORG_VAULT_ROTATION_EXECUTOR_MAX_BATCH_SIZE,
            clampInt(fallback.batchSize, 0, ORG_VAULT_ROTATION_EXECUTOR_MAX_BATCH_SIZE, 0)
        ),
        processedItems: clampInt(raw.processedItems, 0, 5_000_000, clampInt(fallback.processedItems, 0, 5_000_000, 0)),
        rewrappedItems: clampInt(raw.rewrappedItems, 0, 5_000_000, clampInt(fallback.rewrappedItems, 0, 5_000_000, 0)),
        failedItems: clampInt(raw.failedItems, 0, 5_000_000, clampInt(fallback.failedItems, 0, 5_000_000, 0)),
        startCursor: sanitizeText(raw.startCursor, 220) || sanitizeText(fallback.startCursor, 220),
        endCursor: sanitizeText(raw.endCursor, 220) || sanitizeText(fallback.endCursor, 220),
    };
}

function normalizeVaultRotationProgressJournal(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const nowIso = toIsoDateOrEmpty(fallback.nowIso || '') || '';
    const totalItemsInput = clampInt(raw.totalItems, 0, 5_000_000, clampInt(fallback.totalItems, 0, 5_000_000, 0));
    const processedItemsInput = clampInt(raw.processedItems, 0, 5_000_000, clampInt(fallback.processedItems, 0, 5_000_000, 0));
    const effectiveTotalItems = Math.max(totalItemsInput, processedItemsInput);
    const rewrappedItemsInput = clampInt(raw.rewrappedItems, 0, 5_000_000, clampInt(fallback.rewrappedItems, 0, 5_000_000, 0));
    const failedItemsInput = clampInt(raw.failedItems, 0, 5_000_000, clampInt(fallback.failedItems, 0, 5_000_000, 0));

    const rewrappedItems = Math.min(rewrappedItemsInput, processedItemsInput);
    const failedItems = Math.min(failedItemsInput, Math.max(processedItemsInput - rewrappedItems, 0));
    const pendingItems = Math.max(effectiveTotalItems - processedItemsInput, 0);
    const percentComplete = effectiveTotalItems > 0
        ? Math.max(0, Math.min(100, Number(((processedItemsInput / effectiveTotalItems) * 100).toFixed(2))))
        : 0;

    const checkpointsRaw = Array.isArray(raw.checkpoints) ? raw.checkpoints : [];
    const checkpoints = checkpointsRaw
        .map((entry) => normalizeVaultRotationJournalCheckpoint(entry, {}))
        .filter(Boolean)
        .slice(-ORG_VAULT_ROTATION_JOURNAL_CHECKPOINT_MAX);
    const lastCheckpoint = checkpoints.length > 0 ? checkpoints[checkpoints.length - 1] : null;

    return {
        totalItems: effectiveTotalItems,
        processedItems: processedItemsInput,
        rewrappedItems,
        failedItems,
        pendingItems,
        percentComplete,
        startedAt: toIsoDateOrEmpty(raw.startedAt) || toIsoDateOrEmpty(fallback.startedAt || '') || nowIso,
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || toIsoDateOrEmpty(fallback.updatedAt || '') || nowIso,
        lastCursor: sanitizeText(raw.lastCursor, 220) || sanitizeText(fallback.lastCursor, 220),
        lastCheckpointAt: toIsoDateOrEmpty(raw.lastCheckpointAt)
            || toIsoDateOrEmpty(lastCheckpoint?.at)
            || toIsoDateOrEmpty(fallback.lastCheckpointAt || ''),
        checkpoints,
    };
}

function appendVaultRotationProgressCheckpoint(journal, entry) {
    const base = normalizeVaultRotationProgressJournal(journal, {});
    const checkpoint = normalizeVaultRotationJournalCheckpoint(entry, {});
    const checkpoints = checkpoint
        ? [...base.checkpoints, checkpoint].slice(-ORG_VAULT_ROTATION_JOURNAL_CHECKPOINT_MAX)
        : [...base.checkpoints];
    const lastCheckpoint = checkpoints.length > 0 ? checkpoints[checkpoints.length - 1] : null;
    return normalizeVaultRotationProgressJournal({
        ...base,
        checkpoints,
        lastCheckpointAt: toIsoDateOrEmpty(lastCheckpoint?.at) || base.lastCheckpointAt,
    }, {
        totalItems: base.totalItems,
        processedItems: base.processedItems,
        rewrappedItems: base.rewrappedItems,
        failedItems: base.failedItems,
        startedAt: base.startedAt,
        updatedAt: base.updatedAt,
        lastCursor: base.lastCursor,
        lastCheckpointAt: base.lastCheckpointAt,
    });
}

function summarizeVaultRotationProgressJournal(journal) {
    const normalized = normalizeVaultRotationProgressJournal(journal, {});
    return {
        totalItems: normalized.totalItems,
        processedItems: normalized.processedItems,
        rewrappedItems: normalized.rewrappedItems,
        failedItems: normalized.failedItems,
        pendingItems: normalized.pendingItems,
        percentComplete: normalized.percentComplete,
        startedAt: normalized.startedAt,
        updatedAt: normalized.updatedAt,
        lastCursor: normalized.lastCursor,
        checkpointCount: normalized.checkpoints.length,
        lastCheckpointAt: normalized.lastCheckpointAt,
    };
}

function normalizeVaultRotationJobState(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const fallbackNowIso = toIsoDateOrEmpty(fallback.nowIso || '') || '';
    const jobId = sanitizeText(raw.jobId, 160);
    const statusRaw = sanitizeText(raw.status, 32).toLowerCase();
    const status = ORG_VAULT_ROTATION_JOB_STATUSES.has(statusRaw) ? statusRaw : '';
    const startedAt = toIsoDateOrEmpty(raw.startedAt);
    if (!jobId || !status || !startedAt) return null;
    return {
        jobId,
        status,
        startedAt,
        startedByMemberId: sanitizeText(raw.startedByMemberId, 80),
        reason: sanitizeText(raw.reason, 180),
        requestDigest: sanitizeText(raw.requestDigest, 256),
        lockToken: sanitizeText(raw.lockToken, 256),
        expectedKeyVersion: clampInt(raw.expectedKeyVersion, 1, 1_000_000, clampInt(fallback.expectedKeyVersion, 1, 1_000_000, 1)),
        expectedGrantVersion: clampInt(raw.expectedGrantVersion, 1, 1_000_000, clampInt(fallback.expectedGrantVersion, 1, 1_000_000, 1)),
        expectedAffectedItems: clampInt(raw.expectedAffectedItems, 0, 5_000_000, clampInt(fallback.expectedAffectedItems, 0, 5_000_000, 0)),
        committedAt: toIsoDateOrEmpty(raw.committedAt),
        committedByMemberId: sanitizeText(raw.committedByMemberId, 80),
        cancelledAt: toIsoDateOrEmpty(raw.cancelledAt),
        cancelledByMemberId: sanitizeText(raw.cancelledByMemberId, 80),
        commitDigest: sanitizeText(raw.commitDigest, 256),
        rotatedItemCount: clampInt(raw.rotatedItemCount, 0, 5_000_000, 0),
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || fallbackNowIso,
        progressJournal: normalizeVaultRotationProgressJournal(raw.progressJournal, {
            totalItems: clampInt(
                raw.expectedAffectedItems,
                0,
                5_000_000,
                clampInt(fallback.expectedAffectedItems, 0, 5_000_000, 0)
            ),
            startedAt,
            updatedAt: toIsoDateOrEmpty(raw.updatedAt) || fallbackNowIso,
            nowIso: fallbackNowIso,
        }),
    };
}

function isVaultRotationJobExpired(job, nowIso = new Date().toISOString()) {
    const normalized = normalizeVaultRotationJobState(job, {
        nowIso,
        expectedKeyVersion: 1,
        expectedGrantVersion: 1,
        expectedAffectedItems: 0,
    });
    if (!normalized || normalized.status !== 'pending_commit') return false;
    const startedTs = new Date(String(normalized.startedAt || '')).getTime();
    if (!Number.isFinite(startedTs)) return false;
    const nowTs = new Date(String(nowIso || '')).getTime();
    if (!Number.isFinite(nowTs)) return false;
    return nowTs > (startedTs + ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES * 60 * 1000);
}

function normalizeVaultKeyStateEntry(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const nowIso = toIsoDateOrEmpty(fallback.nowIso || '') || '';
    const fallbackGrantVersion = clampInt(fallback.grantVersion, 1, 10000, 1);
    return {
        keyVersion: clampInt(raw.keyVersion, 1, 1000000, clampInt(fallback.keyVersion, 1, 1000000, 1)),
        status: normalizeOrgKeyStatus(raw.status, String(fallback.status || 'active')),
        createdAt: toIsoDateOrEmpty(raw.createdAt) || toIsoDateOrEmpty(fallback.createdAt) || nowIso,
        updatedAt: toIsoDateOrEmpty(raw.updatedAt) || toIsoDateOrEmpty(fallback.updatedAt) || nowIso,
        lastRotatedAt: toIsoDateOrEmpty(raw.lastRotatedAt),
        rotationRequiredAt: toIsoDateOrEmpty(raw.rotationRequiredAt),
        rotatedByMemberId: sanitizeText(raw.rotatedByMemberId, 80),
        rotationReason: sanitizeText(raw.rotationReason, 180),
        grantKind: sanitizeText(raw.grantKind, 80),
        grantVersion: clampInt(raw.grantVersion, 1, 10000, fallbackGrantVersion),
        grantProvenanceDigest: sanitizeText(raw.grantProvenanceDigest, 160),
        grantProvenanceVersion: clampInt(raw.grantProvenanceVersion, 1, 10000, clampInt(fallback.grantProvenanceVersion, 1, 10000, 2)),
        grantProvenanceIssuedAt: toIsoDateOrEmpty(raw.grantProvenanceIssuedAt),
        grantProvenanceMemberId: sanitizeText(raw.grantProvenanceMemberId, 80),
        grantProvenanceEnvelopeKind: sanitizeText(raw.grantProvenanceEnvelopeKind, 120),
        grantProvenanceGrantVersion: clampInt(
            raw.grantProvenanceGrantVersion,
            1,
            10000,
            clampInt(fallback.grantProvenanceGrantVersion, 1, 10000, clampInt(raw.grantVersion, 1, 10000, fallbackGrantVersion))
        ),
        wrapHintKind: sanitizeText(raw.wrapHintKind, 80) || ORG_ITEM_WRAP_HINT_KIND,
        wrapHintVersion: clampInt(raw.wrapHintVersion, 1, 10000, 2),
        rotationJob: normalizeVaultRotationJobState(raw.rotationJob, {
            nowIso,
            expectedKeyVersion: clampInt(raw.keyVersion, 1, 1_000_000, clampInt(fallback.keyVersion, 1, 1_000_000, 1)),
            expectedGrantVersion: fallbackGrantVersion,
            expectedAffectedItems: 0,
        }),
    };
}

function normalizeOrganizationRootKeyState(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const nowIso = toIsoDateOrEmpty(fallback.nowIso || '') || '';
    return {
        keyVersion: clampInt(raw.keyVersion, 1, 1000000, clampInt(fallback.keyVersion, 1, 1000000, 1)),
        status: normalizeOrgKeyStatus(raw.status, String(fallback.status || 'active')),
        bootstrapKind: sanitizeText(raw.bootstrapKind, 80),
        bootstrapVersion: clampInt(raw.bootstrapVersion, 1, 10000, clampInt(fallback.bootstrapVersion, 1, 10000, 1)),
        keyHint: sanitizeText(raw.keyHint, 64),
        createdAt: toIsoDateOrEmpty(raw.createdAt) || toIsoDateOrEmpty(fallback.createdAt) || nowIso,
        lastRotatedAt: toIsoDateOrEmpty(raw.lastRotatedAt),
        rotatedByMemberId: sanitizeText(raw.rotatedByMemberId, 80),
        rotationReason: sanitizeText(raw.rotationReason, 180),
    };
}

function inferBase64EnvelopeHint(base64Payload) {
    const parsed = parseBase64JsonObject(base64Payload);
    if (!parsed) return null;
    return {
        version: clampInt(parsed.v, 1, 10000, 1),
        kind: sanitizeText(parsed.kind, 80),
        keyHint: sanitizeText(parsed.keyHint, 64),
    };
}

function inferGrantEnvelopeMetadata(grantCiphertext) {
    const parsed = parseBase64JsonObject(grantCiphertext);
    if (!parsed) {
        return {
            grantEnvelopeVersion: 1,
            grantEnvelopeKind: 'legacy-grant-envelope',
            grantEnvelopeScope: ORG_GRANT_ENVELOPE_SCOPE,
        };
    }
    const kind = typeof parsed.kind === 'string' ? parsed.kind : '';
    const scope = typeof parsed.scope === 'string' ? parsed.scope : '';
    return {
        grantEnvelopeVersion: clampInt(parsed.v, 1, 10000, 1),
        grantEnvelopeKind: sanitizeText(kind, 120) || 'legacy-grant-envelope',
        grantEnvelopeScope: sanitizeText(scope, 120) || ORG_GRANT_ENVELOPE_SCOPE,
    };
}

function inferWrapHintEnvelopeMetadata(wrappedItemKey, validationResult = null) {
    const parsed = validationResult?.parsed || parseBase64JsonObject(wrappedItemKey);
    if (!parsed) {
        return {
            wrapHintVersion: 1,
            wrapHintKind: 'legacy-wrapped-item-key',
        };
    }
    return {
        wrapHintVersion: clampInt(parsed.v, 1, 10000, validationResult?.format === 'v2' ? 2 : 1),
        wrapHintKind: sanitizeText(parsed.kind, 80) || 'legacy-wrapped-item-key',
    };
}

async function getOrganizationTableColumns(tx, tableName) {
    const safeTableName = String(tableName || '').trim();
    if (!safeTableName) return new Set();
    const cacheKey = safeTableName.toLowerCase();
    if (ORG_TAG_COLUMN_SUPPORT_CACHE.has(cacheKey)) {
        return ORG_TAG_COLUMN_SUPPORT_CACHE.get(cacheKey);
    }
    const rows = await tx.$queryRawUnsafe(`PRAGMA table_info(${safeTableName})`);
    const columns = new Set(
        (Array.isArray(rows) ? rows : [])
            .map((entry) => String(entry?.name || '').trim())
            .filter(Boolean)
    );
    ORG_TAG_COLUMN_SUPPORT_CACHE.set(cacheKey, columns);
    return columns;
}

function hasAllColumns(columnSet, requiredColumns = []) {
    return requiredColumns.every((column) => columnSet.has(column));
}

async function syncOrganizationItemEnvelopeTags(tx, itemId, metadata = {}) {
    const safeItemId = String(itemId || '').trim();
    if (!safeItemId) return false;
    const columns = await getOrganizationTableColumns(tx, 'OrganizationItem');
    if (!hasAllColumns(columns, ['ciphertextVersion', 'ciphertextKind', 'wrapHintVersion', 'wrapHintKind'])) {
        return false;
    }
    await tx.$executeRawUnsafe(
        'UPDATE OrganizationItem SET ciphertextVersion = ?, ciphertextKind = ?, wrapHintVersion = ?, wrapHintKind = ? WHERE id = ?',
        clampInt(metadata.ciphertextVersion, 1, 10000, 1),
        sanitizeText(metadata.ciphertextKind, 120) || 'legacy-organization-item-envelope',
        clampInt(metadata.wrapHintVersion, 1, 10000, 1),
        sanitizeText(metadata.wrapHintKind, 80) || 'legacy-wrapped-item-key',
        safeItemId
    );
    return true;
}

async function syncOrganizationItemWrapHintTags(tx, itemId, metadata = {}) {
    const safeItemId = String(itemId || '').trim();
    if (!safeItemId) return false;
    const columns = await getOrganizationTableColumns(tx, 'OrganizationItem');
    if (!hasAllColumns(columns, ['wrapHintVersion', 'wrapHintKind'])) {
        return false;
    }
    await tx.$executeRawUnsafe(
        'UPDATE OrganizationItem SET wrapHintVersion = ?, wrapHintKind = ? WHERE id = ?',
        clampInt(metadata.wrapHintVersion, 1, 10000, 1),
        sanitizeText(metadata.wrapHintKind, 80) || 'legacy-wrapped-item-key',
        safeItemId
    );
    return true;
}

async function syncOrganizationItemVersionEnvelopeTags(tx, itemVersionId, metadata = {}) {
    const safeItemVersionId = String(itemVersionId || '').trim();
    if (!safeItemVersionId) return false;
    const columns = await getOrganizationTableColumns(tx, 'OrganizationItemVersion');
    if (!hasAllColumns(columns, ['ciphertextVersion', 'ciphertextKind', 'wrapHintVersion', 'wrapHintKind'])) {
        return false;
    }
    await tx.$executeRawUnsafe(
        'UPDATE OrganizationItemVersion SET ciphertextVersion = ?, ciphertextKind = ?, wrapHintVersion = ?, wrapHintKind = ? WHERE id = ?',
        clampInt(metadata.ciphertextVersion, 1, 10000, 1),
        sanitizeText(metadata.ciphertextKind, 120) || 'legacy-organization-item-envelope',
        clampInt(metadata.wrapHintVersion, 1, 10000, 1),
        sanitizeText(metadata.wrapHintKind, 80) || 'legacy-wrapped-item-key',
        safeItemVersionId
    );
    return true;
}

async function syncOrganizationGrantEnvelopeTags(tx, grantId, metadata = {}) {
    const safeGrantId = String(grantId || '').trim();
    if (!safeGrantId) return false;
    const columns = await getOrganizationTableColumns(tx, 'OrganizationAccessGrant');
    if (!hasAllColumns(columns, ['grantEnvelopeVersion', 'grantEnvelopeKind', 'grantEnvelopeScope'])) {
        return false;
    }
    await tx.$executeRawUnsafe(
        'UPDATE OrganizationAccessGrant SET grantEnvelopeVersion = ?, grantEnvelopeKind = ?, grantEnvelopeScope = ? WHERE id = ?',
        clampInt(metadata.grantEnvelopeVersion, 1, 10000, 1),
        sanitizeText(metadata.grantEnvelopeKind, 120) || 'legacy-grant-envelope',
        sanitizeText(metadata.grantEnvelopeScope, 120) || ORG_GRANT_ENVELOPE_SCOPE,
        safeGrantId
    );
    return true;
}

function resolveOrganizationKeyHierarchyFromMetadata(metadata, options = {}) {
    const source = toObjectOrEmpty(toObjectOrEmpty(metadata).keyHierarchy);
    const knownVaultIds = Array.isArray(options.knownVaultIds)
        ? options.knownVaultIds.map((entry) => String(entry || '').trim()).filter(Boolean)
        : [];
    const nowIso = toIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    const vaultStateSource = toObjectOrEmpty(source.vaultKeys || source.vaults);
    const vaultKeys = {};
    for (const [vaultId, entry] of Object.entries(vaultStateSource)) {
        const safeVaultId = String(vaultId || '').trim();
        if (!safeVaultId) continue;
        vaultKeys[safeVaultId] = normalizeVaultKeyStateEntry(entry, { nowIso });
    }
    for (const vaultId of knownVaultIds) {
        if (!vaultKeys[vaultId]) {
            vaultKeys[vaultId] = normalizeVaultKeyStateEntry({}, {
                keyVersion: 1,
                status: 'active',
                createdAt: nowIso,
                updatedAt: nowIso,
                grantVersion: 1,
                nowIso,
            });
        }
    }
    return {
        schemaVersion: clampInt(source.schemaVersion, 1, 1000, ORG_KEY_HIERARCHY_SCHEMA_VERSION),
        itemEnvelope: {
            ciphertextVersion: clampInt(source?.itemEnvelope?.ciphertextVersion, 2, 1000, 2),
            ciphertextKind: sanitizeText(source?.itemEnvelope?.ciphertextKind, 80) || ORG_ITEM_ENVELOPE_V2_KIND,
            wrapHintVersion: clampInt(source?.itemEnvelope?.wrapHintVersion, 2, 1000, 2),
            wrapHintKind: sanitizeText(source?.itemEnvelope?.wrapHintKind, 80) || ORG_ITEM_WRAP_HINT_KIND,
        },
        organizationRootKey: normalizeOrganizationRootKeyState(source.organizationRootKey, {
            keyVersion: 1,
            status: 'active',
            bootstrapVersion: 1,
            createdAt: nowIso,
            nowIso,
        }),
        vaultKeys,
        updatedAt: toIsoDateOrEmpty(source.updatedAt) || nowIso,
    };
}

function buildBootstrapOrganizationKeyHierarchy({
    ownerBootstrapGrantPackage,
    defaultVaultGrantCiphertext,
    defaultVaultId,
    createdAt,
}) {
    const nowIso = toIsoDateOrEmpty(createdAt) || new Date().toISOString();
    const ownerHint = inferBase64EnvelopeHint(ownerBootstrapGrantPackage) || {};
    const vaultHint = inferBase64EnvelopeHint(defaultVaultGrantCiphertext) || {};
    const keyHierarchy = resolveOrganizationKeyHierarchyFromMetadata({}, {
        knownVaultIds: [defaultVaultId],
        nowIso,
    });
    keyHierarchy.organizationRootKey = {
        ...keyHierarchy.organizationRootKey,
        bootstrapKind: sanitizeText(ownerHint.kind, 80),
        bootstrapVersion: clampInt(ownerHint.version, 1, 10000, 1),
        keyHint: sanitizeText(ownerHint.keyHint, 64),
        createdAt: nowIso,
    };
    keyHierarchy.vaultKeys[defaultVaultId] = normalizeVaultKeyStateEntry(
        {
            ...keyHierarchy.vaultKeys[defaultVaultId],
            grantKind: sanitizeText(vaultHint.kind, 80),
            grantVersion: clampInt(vaultHint.version, 1, 10000, 1),
            createdAt: nowIso,
            updatedAt: nowIso,
            wrapHintKind: ORG_ITEM_WRAP_HINT_KIND,
            wrapHintVersion: 2,
        },
        { nowIso }
    );
    keyHierarchy.updatedAt = nowIso;
    return keyHierarchy;
}

function upsertOrganizationKeyHierarchyInMetadata(existingMetadata, nextKeyHierarchy) {
    return {
        ...toObjectOrEmpty(existingMetadata),
        keyHierarchy: resolveOrganizationKeyHierarchyFromMetadata(
            { keyHierarchy: nextKeyHierarchy },
            { nowIso: new Date().toISOString() }
        ),
    };
}

function resolveOrganizationCryptoProfileFromMetadata(metadata, options = {}) {
    const source = toObjectOrEmpty(toObjectOrEmpty(metadata).cryptoProfile);
    const nowIso = toIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    return {
        schemaVersion: clampInt(source.schemaVersion, 1, 1000, ORG_CRYPTO_PROFILE_SCHEMA_VERSION),
        requireItemEnvelopeV3: parseBoolean(source.requireItemEnvelopeV3, false),
        itemEnvelopeV3LockedAt: toIsoDateOrEmpty(source.itemEnvelopeV3LockedAt),
        itemEnvelopeV3LockedByMemberId: sanitizeText(source.itemEnvelopeV3LockedByMemberId, 120),
        itemEnvelopeV3LockReason: sanitizeText(source.itemEnvelopeV3LockReason, 180),
        requireGrantEnvelopeV3: parseBoolean(source.requireGrantEnvelopeV3, false),
        grantEnvelopeV3LockedAt: toIsoDateOrEmpty(source.grantEnvelopeV3LockedAt),
        grantEnvelopeV3LockedByMemberId: sanitizeText(source.grantEnvelopeV3LockedByMemberId, 120),
        grantEnvelopeV3LockReason: sanitizeText(source.grantEnvelopeV3LockReason, 180),
        updatedAt: toIsoDateOrEmpty(source.updatedAt) || nowIso,
    };
}

function upsertOrganizationCryptoProfileInMetadata(existingMetadata, nextProfile) {
    return {
        ...toObjectOrEmpty(existingMetadata),
        cryptoProfile: resolveOrganizationCryptoProfileFromMetadata(
            { cryptoProfile: nextProfile },
            { nowIso: new Date().toISOString() }
        ),
    };
}

function resolveEffectiveOrganizationEnvelopePolicy(metadata, options = {}) {
    const profile = resolveOrganizationCryptoProfileFromMetadata(metadata, options);
    return {
        profile,
        itemMinEnvelopeVersion: Math.max(
            ORG_ITEM_MIN_ENVELOPE_VERSION,
            profile.requireItemEnvelopeV3 ? 3 : 2
        ),
        grantMinEnvelopeVersion: Math.max(
            ORG_GRANT_MIN_ENVELOPE_VERSION,
            profile.requireGrantEnvelopeV3 ? 3 : 2
        ),
    };
}

function lockOrganizationItemEnvelopePolicyToV3(profileInput, options = {}) {
    const nowIso = toIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    const profile = resolveOrganizationCryptoProfileFromMetadata(
        { cryptoProfile: profileInput },
        { nowIso }
    );
    if (!ORG_AUTO_LOCK_V3_ITEM_ENVELOPE) {
        return {
            profile,
            changed: false,
        };
    }
    if (profile.requireItemEnvelopeV3) {
        return {
            profile: {
                ...profile,
                updatedAt: nowIso,
            },
            changed: false,
        };
    }
    return {
        profile: {
            ...profile,
            requireItemEnvelopeV3: true,
            itemEnvelopeV3LockedAt: profile.itemEnvelopeV3LockedAt || nowIso,
            itemEnvelopeV3LockedByMemberId: sanitizeText(options.actorMemberId, 120) || profile.itemEnvelopeV3LockedByMemberId,
            itemEnvelopeV3LockReason: sanitizeText(options.reason, 180) || profile.itemEnvelopeV3LockReason || 'v3_item_envelope_seen',
            updatedAt: nowIso,
        },
        changed: true,
    };
}

function lockOrganizationGrantEnvelopePolicyToV3(profileInput, options = {}) {
    const nowIso = toIsoDateOrEmpty(options.nowIso) || new Date().toISOString();
    const profile = resolveOrganizationCryptoProfileFromMetadata(
        { cryptoProfile: profileInput },
        { nowIso }
    );
    if (!ORG_AUTO_LOCK_V3_GRANT_ENVELOPE) {
        return {
            profile,
            changed: false,
        };
    }
    if (profile.requireGrantEnvelopeV3) {
        return {
            profile: {
                ...profile,
                updatedAt: nowIso,
            },
            changed: false,
        };
    }
    return {
        profile: {
            ...profile,
            requireGrantEnvelopeV3: true,
            grantEnvelopeV3LockedAt: profile.grantEnvelopeV3LockedAt || nowIso,
            grantEnvelopeV3LockedByMemberId: sanitizeText(options.actorMemberId, 120) || profile.grantEnvelopeV3LockedByMemberId,
            grantEnvelopeV3LockReason: sanitizeText(options.reason, 180) || profile.grantEnvelopeV3LockReason || 'v3_grant_envelope_seen',
            updatedAt: nowIso,
        },
        changed: true,
    };
}

function sanitizeOrganizationKeyPurpose(value, fallback = 'encryption') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_KEY_PURPOSES.has(safe)) return safe;
    return ORG_KEY_PURPOSES.has(fallback) ? fallback : 'encryption';
}

function sanitizeScimProviderPreset(value) {
    const safe = sanitizeText(value, 80).toLowerCase();
    if (ORG_SCIM_PROVIDER_PRESET_IDS.has(safe)) return safe;
    return 'generic_scim';
}

function sanitizeScimAttributeMapping(input) {
    const raw = toObjectOrEmpty(input);
    const defaults = toObjectOrEmpty(DEFAULT_ORG_IDENTITY_SETTINGS.scimAttributeMapping);
    return ORG_SCIM_ATTRIBUTE_MAPPING_KEYS.reduce((acc, key) => {
        const fallbackValue = sanitizeText(defaults[key], 240);
        const safeValue = sanitizeText(raw[key], 240);
        acc[key] = safeValue || fallbackValue;
        return acc;
    }, {});
}

function sanitizeIdentitySettings(input) {
    const raw = toObjectOrEmpty(input);
    const verifiedDomains = Array.isArray(raw.verifiedDomains)
        ? raw.verifiedDomains
            .map(normalizeDomain)
            .filter((domain) => domain && domain.includes('.'))
            .slice(0, 200)
        : [];
    const breakGlassAccounts = Array.isArray(raw.breakGlassAccounts)
        ? raw.breakGlassAccounts
            .map((entry) => normalizeEmail(entry))
            .filter((email) => isEmailValid(email))
            .slice(0, 100)
        : [];
    const ssoProtocolRaw = String(raw.ssoProtocol || '').trim().toLowerCase();
    const ssoProtocol = IDENTITY_PROTOCOLS.has(ssoProtocolRaw) ? ssoProtocolRaw : 'none';
    return {
        ssoEnabled: parseBoolean(raw.ssoEnabled, false),
        ssoProtocol,
        idpEntityId: sanitizeText(raw.idpEntityId, 512),
        scimEnabled: parseBoolean(raw.scimEnabled, false),
        scimBaseUrl: sanitizeText(raw.scimBaseUrl, 1024),
        scimProviderPreset: sanitizeScimProviderPreset(raw.scimProviderPreset),
        scimAttributeMapping: sanitizeScimAttributeMapping(raw.scimAttributeMapping),
        scimLastSyncAt: toIsoDateOrEmpty(raw.scimLastSyncAt),
        provisioningFailures: clampInt(raw.provisioningFailures, 0, 100000, 0),
        verifiedDomains,
        breakGlassAccounts,
    };
}

function normalizeScimEndpoint(value) {
    const safe = sanitizeText(value, 2048);
    if (!safe) return '';
    let parsed;
    try {
        parsed = new URL(safe);
    } catch {
        return '';
    }
    if (!['http:', 'https:'].includes(String(parsed.protocol || '').toLowerCase())) {
        return '';
    }
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    parsed.pathname = String(parsed.pathname || '').replace(/\/+$/, '');
    return parsed.toString().replace(/\/+$/, '');
}

function validateIdentityScimEndpointPreset(endpoint, presetId) {
    const safePresetId = sanitizeScimProviderPreset(presetId);
    if (safePresetId === 'generic_scim') {
        return { valid: true };
    }
    const rule = toObjectOrEmpty(ORG_SCIM_PROVIDER_ENDPOINT_RULES[safePresetId]);
    if (Object.keys(rule).length < 1) {
        return { valid: true };
    }
    const parsed = parseIntegrationEndpointForValidation(endpoint);
    if (!parsed.valid) {
        return parsed;
    }
    const hostIncludes = Array.isArray(rule.hostIncludes) ? rule.hostIncludes : [];
    if (hostIncludes.length > 0) {
        const hostMatched = hostIncludes.some((needle) => parsed.host.includes(String(needle || '').toLowerCase()));
        if (!hostMatched) {
            return {
                valid: false,
                code: 'endpoint_host_invalid',
                reason: `SCIM endpoint host does not match selected preset (${safePresetId}).`,
            };
        }
    }
    return { valid: true };
}

function collectIdentitySettingsValidationErrors(settingsInput) {
    const settings = sanitizeIdentitySettings(settingsInput);
    const errors = [];
    const scimEndpoint = normalizeScimEndpoint(settings.scimBaseUrl);
    if (settings.scimEnabled && !scimEndpoint) {
        errors.push({
            field: 'scimBaseUrl',
            code: 'endpoint_required',
            reason: 'SCIM base URL is required when SCIM is enabled.',
        });
    }
    if (scimEndpoint) {
        const endpointValidation = validateIdentityScimEndpointPreset(scimEndpoint, settings.scimProviderPreset);
        if (!endpointValidation.valid) {
            errors.push({
                field: 'scimBaseUrl',
                presetId: settings.scimProviderPreset,
                endpoint: maskEndpointForLogs(scimEndpoint),
                code: sanitizeText(endpointValidation.code, 80),
                reason: sanitizeText(endpointValidation.reason, 240),
            });
        }
    }
    return errors;
}

function areScimAttributeMappingsEqual(a, b) {
    const left = sanitizeScimAttributeMapping(a);
    const right = sanitizeScimAttributeMapping(b);
    return ORG_SCIM_ATTRIBUTE_MAPPING_KEYS.every((key) => left[key] === right[key]);
}

function sanitizeHeaderName(value) {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '')
        .slice(0, 80);
}

function sanitizeHeaderValue(value, maxLength = 4096) {
    return String(value || '')
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, maxLength);
}

function maskEndpointForLogs(value) {
    const safe = sanitizeText(value, 2048);
    if (!safe) return '';
    try {
        const parsed = new URL(safe);
        parsed.username = '';
        parsed.password = '';
        return parsed.toString();
    } catch {
        return safe;
    }
}

function resolveScimSyncConnectorInput(input, fallbackBaseUrl = '') {
    const raw = toObjectOrEmpty(input);
    const rawConnector = toObjectOrEmpty(raw.connector);
    const source = Object.keys(rawConnector).length > 0 ? rawConnector : raw;
    const hasProviderPreset = typeof source.providerPreset !== 'undefined'
        || typeof source.scimProviderPreset !== 'undefined';
    const authTypeRaw = String(source.authType || '').trim().toLowerCase();
    const authType = SCIM_SYNC_AUTH_TYPES.has(authTypeRaw) ? authTypeRaw : 'none';
    const headersInput = toObjectOrEmpty(source.headers);
    const headers = {};
    for (const [name, value] of Object.entries(headersInput)) {
        const safeName = sanitizeHeaderName(name);
        const safeValue = sanitizeHeaderValue(value, 2048);
        if (!safeName || !safeValue) continue;
        if (safeName === 'host' || safeName === 'content-length') continue;
        headers[safeName] = safeValue;
        if (Object.keys(headers).length >= 20) break;
    }
    return {
        endpoint: normalizeScimEndpoint(source.endpoint || source.baseUrl || fallbackBaseUrl),
        providerPreset: hasProviderPreset
            ? sanitizeScimProviderPreset(source.providerPreset || source.scimProviderPreset)
            : '',
        authType,
        authorizationHeader: sanitizeHeaderValue(source.authorizationHeader, 4096),
        bearerToken: sanitizeHeaderValue(source.bearerToken, 4096),
        basicUsername: sanitizeHeaderValue(source.basicUsername, 512),
        basicPassword: sanitizeHeaderValue(source.basicPassword, 1024),
        timeoutMs: clampInt(source.timeoutMs, SCIM_SYNC_TIMEOUT_MIN_MS, SCIM_SYNC_TIMEOUT_MAX_MS, SCIM_SYNC_TIMEOUT_DEFAULT_MS),
        pageSize: clampInt(source.pageSize, 1, SCIM_SYNC_PAGE_SIZE_MAX, SCIM_SYNC_PAGE_SIZE_DEFAULT),
        maxPages: clampInt(source.maxPages, 1, SCIM_SYNC_MAX_PAGES_MAX, SCIM_SYNC_MAX_PAGES_DEFAULT),
        skipGroups: parseBoolean(source.skipGroups, false),
        attributeMapping: sanitizeScimAttributeMapping(source.attributeMapping || source.scimAttributeMapping),
        headers,
    };
}

function buildScimRequestHeaders(connector) {
    const headers = {
        accept: 'application/scim+json, application/json',
    };
    const customHeaders = toObjectOrEmpty(connector?.headers);
    for (const [name, value] of Object.entries(customHeaders)) {
        const safeName = sanitizeHeaderName(name);
        const safeValue = sanitizeHeaderValue(value, 2048);
        if (!safeName || !safeValue) continue;
        headers[safeName] = safeValue;
    }
    const authType = String(connector?.authType || 'none').toLowerCase();
    if (authType === 'authorization_header') {
        const authHeader = sanitizeHeaderValue(connector?.authorizationHeader, 4096);
        if (authHeader) {
            headers.authorization = authHeader;
        }
    } else if (authType === 'bearer') {
        const token = sanitizeHeaderValue(connector?.bearerToken, 4096);
        if (token) {
            headers.authorization = token.toLowerCase().startsWith('bearer ')
                ? token
                : `Bearer ${token}`;
        }
    } else if (authType === 'basic') {
        const username = sanitizeHeaderValue(connector?.basicUsername, 512);
        const password = sanitizeHeaderValue(connector?.basicPassword, 1024);
        if (username && password) {
            const encoded = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
            headers.authorization = `Basic ${encoded}`;
        }
    }
    return headers;
}

async function fetchJsonWithTimeout(url, { method = 'GET', headers = {}, timeoutMs = SCIM_SYNC_TIMEOUT_DEFAULT_MS } = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(url, {
            method,
            headers,
            signal: controller.signal,
        });
        let body = null;
        try {
            body = await response.json();
        } catch {
            body = null;
        }
        return { response, body };
    } finally {
        clearTimeout(timeout);
    }
}

async function syncScimCollection({
    endpoint,
    resource,
    headers,
    timeoutMs,
    pageSize,
    maxPages,
}) {
    const safeEndpoint = String(endpoint || '').replace(/\/+$/, '');
    const safeResource = resource === 'Groups' ? 'Groups' : 'Users';
    const seenIds = new Set();
    let startIndex = 1;
    let totalResults = null;
    let pagesFetched = 0;
    let collectedCount = 0;
    while (pagesFetched < maxPages) {
        pagesFetched += 1;
        const pageUrl = new URL(`${safeEndpoint}/${safeResource}`);
        pageUrl.searchParams.set('startIndex', String(startIndex));
        pageUrl.searchParams.set('count', String(pageSize));
        const { response, body } = await fetchJsonWithTimeout(pageUrl.toString(), {
            method: 'GET',
            headers,
            timeoutMs,
        });
        if (!response.ok) {
            const error = new Error(`SCIM ${safeResource} request failed with HTTP ${response.status}.`);
            error.code = 'SCIM_HTTP_ERROR';
            error.httpStatus = response.status;
            error.statusText = sanitizeText(response.statusText, 160);
            error.resource = safeResource;
            throw error;
        }
        const payload = toObjectOrEmpty(body);
        const rows = Array.isArray(payload.Resources) ? payload.Resources : [];
        const normalizedRows = rows.filter((entry) => entry && typeof entry === 'object');
        for (const entry of normalizedRows) {
            const id = sanitizeText(entry.id, 180) || `row_${collectedCount + seenIds.size + 1}`;
            seenIds.add(id);
        }
        collectedCount = seenIds.size;
        const reportedTotal = clampInt(payload.totalResults, 0, 5000000, collectedCount);
        if (totalResults === null) {
            totalResults = reportedTotal;
        }
        const reportedItemsPerPage = clampInt(payload.itemsPerPage, 0, SCIM_SYNC_PAGE_SIZE_MAX, normalizedRows.length);
        const step = Math.max(1, reportedItemsPerPage || normalizedRows.length);
        if (normalizedRows.length === 0) {
            break;
        }
        startIndex += step;
        if (typeof totalResults === 'number' && totalResults >= 0 && collectedCount >= totalResults) {
            break;
        }
    }
    const safeTotalResults = typeof totalResults === 'number' ? totalResults : collectedCount;
    const truncated = pagesFetched >= maxPages && collectedCount < safeTotalResults;
    return {
        resource: safeResource,
        count: collectedCount,
        pagesFetched,
        totalResults: safeTotalResults,
        truncated,
    };
}

function isOptionalScimCollectionError(error) {
    const httpStatus = clampInt(error?.httpStatus, 0, 599, 0);
    return httpStatus === 404 || httpStatus === 405 || httpStatus === 501;
}

function toScimSyncErrorDetails(error) {
    return {
        code: sanitizeText(error?.code || 'scim_sync_failed', 80),
        message: sanitizeText(error?.message || 'SCIM sync failed.', 300),
        httpStatus: clampInt(error?.httpStatus, 0, 599, 0),
        statusText: sanitizeText(error?.statusText || '', 160),
        resource: sanitizeText(error?.resource || '', 40),
    };
}

function getIntegrationProviderPresets(providerKey) {
    const safeKey = normalizeIntegrationProviderKey(providerKey);
    if (!safeKey) return [];
    const presets = ORG_INTEGRATION_PROVIDER_PRESETS[safeKey];
    return Array.isArray(presets) ? presets : [];
}

function resolveIntegrationProviderPreset(providerKey, presetId = '') {
    const presets = getIntegrationProviderPresets(providerKey);
    if (presets.length === 0) {
        return {
            id: '',
            label: '',
            endpointTemplate: '',
            transport: 'custom',
            authType: 'none',
            timeoutMs: 5000,
            batchSize: 50,
            payloadLimitKb: 256,
        };
    }
    const safePresetId = sanitizeText(presetId, 80);
    const matched = presets.find((preset) => String(preset.id || '') === safePresetId);
    return matched || presets[0];
}

function resolveDefaultIntegrationSigningMode(providerKey) {
    const safeProviderKey = normalizeIntegrationProviderKey(providerKey);
    if (!safeProviderKey) return 'none';
    return 'none';
}

function toIntegrationProviderEnvToken(providerKey) {
    return String(providerKey || '')
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .toUpperCase();
}

function sanitizeIntegrationSigningSecretMap(input) {
    const raw = toObjectOrEmpty(input);
    return INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
        const value = sanitizeText(raw[key], ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH);
        if (value) {
            acc[key] = value;
        }
        return acc;
    }, {});
}

function resolveIntegrationProviderSigningSecret(providerKey, signingSecretByProvider = {}) {
    const safeProviderKey = normalizeIntegrationProviderKey(providerKey);
    if (!safeProviderKey) return '';

    const normalizedSecrets = sanitizeIntegrationSigningSecretMap(signingSecretByProvider);
    const directSecret = sanitizeText(normalizedSecrets[safeProviderKey], ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH);
    if (directSecret) return directSecret;

    const providerEnvKey = `ORG_INTEGRATION_SIGNING_SECRET_${toIntegrationProviderEnvToken(safeProviderKey)}`;
    const providerEnvSecret = sanitizeText(
        process.env[providerEnvKey],
        ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH
    );
    if (providerEnvSecret) return providerEnvSecret;

    return sanitizeText(
        process.env.ORG_INTEGRATION_SIGNING_SECRET,
        ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH
    );
}

function resolveIntegrationSigningSecretHint(secret) {
    const safeSecret = sanitizeText(secret, ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH);
    if (!safeSecret) return '';
    if (safeSecret.length <= 4) return 'configured';
    return `configured:${safeSecret.slice(-4)}`;
}

function extractIntegrationSigningSecretPatches(rawSettingsInput) {
    const rawSettings = toObjectOrEmpty(rawSettingsInput);
    const rawProviders = toObjectOrEmpty(rawSettings.providers);
    const patch = {};
    for (const key of INTEGRATION_PROVIDER_KEYS) {
        const providerRaw = toObjectOrEmpty(rawProviders[key]);
        if (!Object.prototype.hasOwnProperty.call(providerRaw, 'signingSecret')) {
            continue;
        }
        patch[key] = sanitizeText(providerRaw.signingSecret, ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH);
    }
    return patch;
}

function applyIntegrationSigningSecretPatches(existingSecrets, patch) {
    const nextSecrets = {
        ...sanitizeIntegrationSigningSecretMap(existingSecrets),
    };
    const safePatch = toObjectOrEmpty(patch);
    for (const key of INTEGRATION_PROVIDER_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(safePatch, key)) continue;
        const value = sanitizeText(safePatch[key], ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH);
        if (value) {
            nextSecrets[key] = value;
        } else {
            delete nextSecrets[key];
        }
    }
    return nextSecrets;
}

function sanitizeIntegrationAuthSecretMap(input) {
    const raw = toObjectOrEmpty(input);
    return INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
        const value = sanitizeText(raw[key], ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH);
        if (value) {
            acc[key] = value;
        }
        return acc;
    }, {});
}

function shouldIntegrationAuthTypeRequireSecret(authType) {
    const safeAuthType = String(authType || '').trim().toLowerCase();
    return safeAuthType === 'bearer'
        || safeAuthType === 'api_key'
        || safeAuthType === 'splunk_hec';
}

function resolveIntegrationProviderAuthSecret(providerKey, authType, authSecretByProvider = {}) {
    const safeProviderKey = normalizeIntegrationProviderKey(providerKey);
    if (!safeProviderKey) return '';
    const safeAuthType = String(authType || '').trim().toLowerCase();
    const shouldResolveFromStores = shouldIntegrationAuthTypeRequireSecret(safeAuthType) || safeAuthType === 'custom';
    if (!shouldResolveFromStores) return '';

    const normalizedSecrets = sanitizeIntegrationAuthSecretMap(authSecretByProvider);
    const directSecret = sanitizeText(normalizedSecrets[safeProviderKey], ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH);
    if (directSecret) return directSecret;

    const providerEnvKey = `ORG_INTEGRATION_AUTH_SECRET_${toIntegrationProviderEnvToken(safeProviderKey)}`;
    const providerEnvSecret = sanitizeText(
        process.env[providerEnvKey],
        ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH
    );
    if (providerEnvSecret) return providerEnvSecret;

    return sanitizeText(
        process.env.ORG_INTEGRATION_AUTH_SECRET,
        ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH
    );
}

function resolveIntegrationAuthSecretHint(secret) {
    const safeSecret = sanitizeText(secret, ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH);
    if (!safeSecret) return '';
    if (safeSecret.length <= 4) return 'configured';
    return `configured:${safeSecret.slice(-4)}`;
}

function extractIntegrationAuthSecretPatches(rawSettingsInput) {
    const rawSettings = toObjectOrEmpty(rawSettingsInput);
    const rawProviders = toObjectOrEmpty(rawSettings.providers);
    const patch = {};
    for (const key of INTEGRATION_PROVIDER_KEYS) {
        const providerRaw = toObjectOrEmpty(rawProviders[key]);
        if (!Object.prototype.hasOwnProperty.call(providerRaw, 'authSecret')) {
            continue;
        }
        patch[key] = sanitizeText(providerRaw.authSecret, ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH);
    }
    return patch;
}

function applyIntegrationAuthSecretPatches(existingSecrets, patch) {
    const nextSecrets = {
        ...sanitizeIntegrationAuthSecretMap(existingSecrets),
    };
    const safePatch = toObjectOrEmpty(patch);
    for (const key of INTEGRATION_PROVIDER_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(safePatch, key)) continue;
        const value = sanitizeText(safePatch[key], ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH);
        if (value) {
            nextSecrets[key] = value;
        } else {
            delete nextSecrets[key];
        }
    }
    return nextSecrets;
}

function maybeRotateProviderSigningKey(providerKey, providerState, signingSecretByProvider, nowMs = Date.now()) {
    const safeProviderKey = normalizeIntegrationProviderKey(providerKey);
    if (!safeProviderKey) {
        return {
            providerState: sanitizeIntegrationProvider(providerState || {}),
            signingSecretByProvider: sanitizeIntegrationSigningSecretMap(signingSecretByProvider),
            rotated: false,
        };
    }
    const safeSigningSecrets = sanitizeIntegrationSigningSecretMap(signingSecretByProvider);
    const normalizedProvider = sanitizeIntegrationProvider({
        ...toObjectOrEmpty(providerState),
        providerKey: safeProviderKey,
    }, {
        signingSecretByProvider: safeSigningSecrets,
    });
    if (!normalizedProvider.signingAutoRotateEnabled) {
        return {
            providerState: normalizedProvider,
            signingSecretByProvider: safeSigningSecrets,
            rotated: false,
        };
    }
    if (String(normalizedProvider.signingMode || '') !== 'hmac_sha256') {
        return {
            providerState: normalizedProvider,
            signingSecretByProvider: safeSigningSecrets,
            rotated: false,
        };
    }
    const rotateEveryDays = clampInt(normalizedProvider.signingRotateEveryDays, 1, 3650, 90);
    if (rotateEveryDays < 1) {
        return {
            providerState: normalizedProvider,
            signingSecretByProvider: safeSigningSecrets,
            rotated: false,
        };
    }
    const currentSecret = resolveIntegrationProviderSigningSecret(safeProviderKey, safeSigningSecrets);
    if (!currentSecret) {
        return {
            providerState: normalizedProvider,
            signingSecretByProvider: safeSigningSecrets,
            rotated: false,
        };
    }
    const lastRotatedTs = new Date(String(normalizedProvider.signingLastRotatedAt || '')).getTime();
    if (!Number.isFinite(lastRotatedTs)) {
        return {
            providerState: normalizedProvider,
            signingSecretByProvider: safeSigningSecrets,
            rotated: false,
        };
    }
    const rotationAgeMs = nowMs - lastRotatedTs;
    const thresholdMs = rotateEveryDays * 24 * 60 * 60 * 1000;
    if (rotationAgeMs < thresholdMs) {
        return {
            providerState: normalizedProvider,
            signingSecretByProvider: safeSigningSecrets,
            rotated: false,
        };
    }

    const nextSecret = crypto.randomBytes(32).toString('hex');
    const nextSigningSecrets = {
        ...safeSigningSecrets,
        [safeProviderKey]: nextSecret,
    };
    const nextProvider = sanitizeIntegrationProvider({
        ...normalizedProvider,
        providerKey: safeProviderKey,
        signatureVersion: clampInt(normalizedProvider.signatureVersion + 1, 1, 10, 1),
        signingKeyId: `${safeProviderKey}-k-${Date.now().toString(36)}`,
        signingLastRotatedAt: new Date(nowMs).toISOString(),
    }, {
        signingSecretByProvider: nextSigningSecrets,
    });
    return {
        providerState: nextProvider,
        signingSecretByProvider: nextSigningSecrets,
        rotated: true,
        rotatedAt: nextProvider.signingLastRotatedAt,
    };
}

function buildDefaultIntegrationProviderState(providerKey) {
    const preset = resolveIntegrationProviderPreset(providerKey);
    return {
        enabled: false,
        status: 'not_connected',
        endpoint: '',
        lastSuccessAt: '',
        lastFailureAt: '',
        lastError: '',
        presetId: sanitizeText(preset.id, 80),
        transport: ORG_INTEGRATION_TRANSPORTS.has(String(preset.transport || ''))
            ? String(preset.transport || '')
            : 'custom',
        authType: ORG_INTEGRATION_AUTH_TYPES.has(String(preset.authType || ''))
            ? String(preset.authType || '')
            : 'none',
        timeoutMs: clampInt(preset.timeoutMs, 1000, 15000, 5000),
        batchSize: clampInt(preset.batchSize, 1, 1000, 100),
        payloadLimitKb: clampInt(preset.payloadLimitKb, 64, 4096, 512),
        signingMode: resolveDefaultIntegrationSigningMode(providerKey),
        signatureVersion: 1,
        signingKeyId: sanitizeText(providerKey, 80) || 'default',
        signingConfigured: false,
        signingSecretHint: '',
        signingAutoRotateEnabled: false,
        signingRotateEveryDays: 90,
        signingLastRotatedAt: '',
        authConfigured: false,
        authSecretHint: '',
    };
}

function buildIntegrationProviderCatalog() {
    return INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
        const presets = getIntegrationProviderPresets(key)
            .map((preset) => ({
                id: sanitizeText(preset.id, 80),
                label: sanitizeText(preset.label, 120),
                endpointTemplate: sanitizeText(preset.endpointTemplate, 1024),
                transport: ORG_INTEGRATION_TRANSPORTS.has(String(preset.transport || ''))
                    ? String(preset.transport || '')
                    : 'custom',
                authType: ORG_INTEGRATION_AUTH_TYPES.has(String(preset.authType || ''))
                    ? String(preset.authType || '')
                    : 'none',
                timeoutMs: clampInt(preset.timeoutMs, 1000, 15000, 5000),
                batchSize: clampInt(preset.batchSize, 1, 1000, 100),
                payloadLimitKb: clampInt(preset.payloadLimitKb, 64, 4096, 512),
                signingMode: resolveDefaultIntegrationSigningMode(key),
                signatureVersion: 1,
            }))
            .filter((preset) => Boolean(preset.id));
        acc[key] = presets;
        return acc;
    }, {});
}

function buildIntegrationProviderObservability(settings, nowMs = Date.now()) {
    const safeSettings = sanitizeIntegrationSettings(settings);
    const deliveries = Array.isArray(safeSettings.deliveryLog) ? safeSettings.deliveryLog : [];
    const queueRows = Array.isArray(safeSettings.deliveryQueue) ? safeSettings.deliveryQueue : [];
    const deadLetterRows = Array.isArray(safeSettings.deadLetterLog) ? safeSettings.deadLetterLog : [];
    return INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
        const providerEvents = deliveries
            .filter((entry) => String(entry.provider || '') === key)
            .sort((left, right) => {
                const leftTs = new Date(String(right.createdAt || '')).getTime();
                const rightTs = new Date(String(left.createdAt || '')).getTime();
                return leftTs - rightTs;
            });
        const lastEvent = providerEvents[0] || null;
        let consecutiveFailures = 0;
        for (const event of providerEvents) {
            if (String(event.status || '') === 'failed') {
                consecutiveFailures += 1;
            } else {
                break;
            }
        }
        const providerQueueRows = queueRows
            .filter((entry) => String(entry.provider || '') === key);
        const providerDeadLetterRows = deadLetterRows
            .filter((entry) => String(entry.provider || '') === key);
        const dueCount = providerQueueRows.filter((entry) => {
            const dueTs = new Date(String(entry.nextAttemptAt || '')).getTime();
            return Number.isFinite(dueTs) && dueTs <= nowMs;
        }).length;
        acc[key] = {
            queueDepth: providerQueueRows.length,
            dueQueueCount: dueCount,
            deadLetterCount: providerDeadLetterRows.length,
            totalEvents: providerEvents.length,
            failedEvents: providerEvents.filter((entry) => String(entry.status || '') === 'failed').length,
            replayedEvents: providerEvents.filter((entry) => String(entry.status || '') === 'replayed').length,
            signedEvents: providerEvents.filter((entry) => Boolean(entry.signatureApplied)).length,
            consecutiveFailures,
            lastStatus: sanitizeText(lastEvent?.status || '', 24),
            lastHttpStatus: clampInt(lastEvent?.httpStatus, 0, 599, 0),
            lastAttemptAt: toIsoDateOrEmpty(lastEvent?.createdAt),
        };
        return acc;
    }, {});
}

function sanitizeIntegrationProvider(value, options = {}) {
    const raw = toObjectOrEmpty(value);
    const providerKey = normalizeIntegrationProviderKey(raw.providerKey);
    const defaults = buildDefaultIntegrationProviderState(providerKey);
    const statusRaw = String(raw.status || '').trim().toLowerCase();
    const normalizedStatus = ['connected', 'degraded', 'not_connected'].includes(statusRaw)
        ? statusRaw
        : 'not_connected';
    const preset = resolveIntegrationProviderPreset(providerKey, raw.presetId);
    const transportRaw = String(raw.transport || '').trim();
    const authTypeRaw = String(raw.authType || '').trim();
    const authType = ORG_INTEGRATION_AUTH_TYPES.has(authTypeRaw)
        ? authTypeRaw
        : (ORG_INTEGRATION_AUTH_TYPES.has(String(preset.authType || '')) ? String(preset.authType || '') : defaults.authType);
    const authSecretByProvider = sanitizeIntegrationAuthSecretMap(options?.authSecretByProvider);
    const hasAuthSecretContext = Object.prototype.hasOwnProperty.call(options || {}, 'authSecretByProvider');
    const authSecret = resolveIntegrationProviderAuthSecret(providerKey, authType, authSecretByProvider);
    const derivedAuthConfigured = shouldIntegrationAuthTypeRequireSecret(authType)
        ? Boolean(authSecret)
        : (authType === 'custom' ? Boolean(authSecret) : false);
    const resolvedAuthConfigured = hasAuthSecretContext
        ? derivedAuthConfigured
        : parseBoolean(raw.authConfigured, derivedAuthConfigured);
    const authSecretHint = hasAuthSecretContext
        ? resolveIntegrationAuthSecretHint(authSecret)
        : (sanitizeText(raw.authSecretHint, 64) || resolveIntegrationAuthSecretHint(authSecret));
    const signingModeRaw = String(raw.signingMode || '').trim().toLowerCase();
    const signingMode = ORG_INTEGRATION_SIGNING_MODES.has(signingModeRaw)
        ? signingModeRaw
        : defaults.signingMode;
    const signingSecretByProvider = sanitizeIntegrationSigningSecretMap(options?.signingSecretByProvider);
    const hasSigningSecretContext = Object.prototype.hasOwnProperty.call(options || {}, 'signingSecretByProvider');
    const signingSecret = resolveIntegrationProviderSigningSecret(providerKey, signingSecretByProvider);
    const derivedSigningConfigured = signingMode === 'hmac_sha256' ? Boolean(signingSecret) : false;
    const resolvedSigningConfigured = hasSigningSecretContext
        ? derivedSigningConfigured
        : parseBoolean(raw.signingConfigured, derivedSigningConfigured);
    const signingSecretHint = hasSigningSecretContext
        ? resolveIntegrationSigningSecretHint(signingSecret)
        : (sanitizeText(raw.signingSecretHint, 64) || resolveIntegrationSigningSecretHint(signingSecret));
    return {
        enabled: parseBoolean(raw.enabled, false),
        status: normalizedStatus,
        endpoint: sanitizeText(raw.endpoint, 1024),
        lastSuccessAt: toIsoDateOrEmpty(raw.lastSuccessAt),
        lastFailureAt: toIsoDateOrEmpty(raw.lastFailureAt),
        lastError: sanitizeText(raw.lastError, 300),
        presetId: sanitizeText(preset.id, 80) || defaults.presetId,
        transport: ORG_INTEGRATION_TRANSPORTS.has(transportRaw)
            ? transportRaw
            : (ORG_INTEGRATION_TRANSPORTS.has(String(preset.transport || '')) ? String(preset.transport || '') : defaults.transport),
        authType,
        timeoutMs: clampInt(
            raw.timeoutMs,
            1000,
            15000,
            clampInt(preset.timeoutMs, 1000, 15000, defaults.timeoutMs)
        ),
        batchSize: clampInt(
            raw.batchSize,
            1,
            1000,
            clampInt(preset.batchSize, 1, 1000, defaults.batchSize)
        ),
        payloadLimitKb: clampInt(
            raw.payloadLimitKb,
            64,
            4096,
            clampInt(preset.payloadLimitKb, 64, 4096, defaults.payloadLimitKb)
        ),
        signingMode,
        signatureVersion: clampInt(raw.signatureVersion, 1, 10, defaults.signatureVersion),
        signingKeyId: sanitizeText(raw.signingKeyId, 80) || defaults.signingKeyId,
        signingConfigured: resolvedSigningConfigured,
        signingSecretHint,
        signingAutoRotateEnabled: parseBoolean(raw.signingAutoRotateEnabled, defaults.signingAutoRotateEnabled),
        signingRotateEveryDays: clampInt(raw.signingRotateEveryDays, 1, 3650, defaults.signingRotateEveryDays),
        signingLastRotatedAt: toIsoDateOrEmpty(raw.signingLastRotatedAt),
        authConfigured: resolvedAuthConfigured,
        authSecretHint,
    };
}

function normalizeIntegrationProviderKey(value) {
    const safe = String(value || '').trim();
    return INTEGRATION_PROVIDER_KEYS.includes(safe) ? safe : '';
}

function isLocalIntegrationEndpointHost(hostname) {
    const safeHost = String(hostname || '').trim().toLowerCase();
    if (!safeHost) return false;
    return safeHost === 'localhost'
        || safeHost === '127.0.0.1'
        || safeHost === '::1'
        || safeHost.endsWith('.localhost');
}

function parseIntegrationEndpointForValidation(endpoint) {
    const safeEndpoint = sanitizeText(endpoint, 1024);
    if (!safeEndpoint) {
        return {
            valid: false,
            code: 'endpoint_required',
            reason: 'Endpoint is required.',
        };
    }
    let parsed;
    try {
        parsed = new URL(safeEndpoint);
    } catch {
        return {
            valid: false,
            code: 'endpoint_invalid_format',
            reason: 'Endpoint must be a valid URL.',
        };
    }
    const protocol = String(parsed.protocol || '').toLowerCase();
    const host = String(parsed.hostname || '').toLowerCase();
    const pathname = String(parsed.pathname || '').toLowerCase();
    const isHttps = protocol === 'https:';
    const isHttpLocal = protocol === 'http:' && isLocalIntegrationEndpointHost(host);
    if (!isHttps && !isHttpLocal) {
        return {
            valid: false,
            code: 'endpoint_protocol_invalid',
            reason: 'Endpoint must use HTTPS (HTTP allowed only for localhost testing).',
        };
    }
    return {
        valid: true,
        host,
        pathname,
    };
}

function resolveIntegrationEndpointRule(provider, presetId = '') {
    const safeProvider = normalizeIntegrationProviderKey(provider);
    if (!safeProvider) return null;
    const providerRules = toObjectOrEmpty(ORG_INTEGRATION_PROVIDER_ENDPOINT_RULES[safeProvider]);
    const safePresetId = sanitizeText(presetId, 80);
    const presetRules = toObjectOrEmpty(providerRules.presets);
    if (safePresetId && Object.prototype.hasOwnProperty.call(presetRules, safePresetId)) {
        return toObjectOrEmpty(presetRules[safePresetId]);
    }
    return toObjectOrEmpty(providerRules.default);
}

function validateIntegrationProviderEndpoint({ provider, presetId = '', endpoint = '', enabled = false } = {}) {
    const safeProvider = normalizeIntegrationProviderKey(provider) || 'customWebhook';
    const safeEndpoint = sanitizeText(endpoint, 1024);
    if (!safeEndpoint) {
        if (!enabled) return { valid: true };
        return {
            valid: false,
            code: 'endpoint_required',
            reason: `${safeProvider} endpoint is required when provider is enabled.`,
        };
    }

    const parsed = parseIntegrationEndpointForValidation(safeEndpoint);
    if (!parsed.valid) {
        return parsed;
    }

    const rule = resolveIntegrationEndpointRule(safeProvider, presetId);
    if (!rule || Object.keys(rule).length < 1) {
        return { valid: true };
    }
    const hostIncludes = Array.isArray(rule.hostIncludes) ? rule.hostIncludes : [];
    const pathIncludes = Array.isArray(rule.pathIncludes) ? rule.pathIncludes : [];

    if (hostIncludes.length > 0) {
        const hostMatched = hostIncludes.some((needle) => parsed.host.includes(String(needle || '').toLowerCase()));
        if (!hostMatched) {
            return {
                valid: false,
                code: 'endpoint_host_invalid',
                reason: `${safeProvider} endpoint host does not match expected provider format.`,
            };
        }
    }
    if (pathIncludes.length > 0) {
        const pathMatched = pathIncludes.every((needle) => parsed.pathname.includes(String(needle || '').toLowerCase()));
        if (!pathMatched) {
            return {
                valid: false,
                code: 'endpoint_path_invalid',
                reason: `${safeProvider} endpoint path does not match expected preset format.`,
            };
        }
    }
    return { valid: true };
}

function collectIntegrationProviderEndpointValidationErrors(providersInput) {
    const providers = toObjectOrEmpty(providersInput);
    const errors = [];
    for (const providerKey of INTEGRATION_PROVIDER_KEYS) {
        const providerState = sanitizeIntegrationProvider({
            ...toObjectOrEmpty(providers[providerKey]),
            providerKey,
        });
        const hasEndpoint = Boolean(sanitizeText(providerState.endpoint, 1024));
        if (!providerState.enabled && !hasEndpoint) continue;
        const validation = validateIntegrationProviderEndpoint({
            provider: providerKey,
            presetId: providerState.presetId,
            endpoint: providerState.endpoint,
            enabled: Boolean(providerState.enabled),
        });
        if (validation.valid) continue;
        errors.push({
            provider: providerKey,
            presetId: sanitizeText(providerState.presetId, 80),
            endpoint: maskEndpointForLogs(providerState.endpoint),
            code: sanitizeText(validation.code, 80),
            reason: sanitizeText(validation.reason, 240),
        });
    }
    return errors;
}

function buildIntegrationOnboardingRequiredHeaders({ authType = 'none', signingMode = 'none' } = {}) {
    const headers = [
        {
            name: 'content-type',
            purpose: 'application/json payload',
            required: true,
            source: 'system',
        },
        {
            name: 'x-zerokey-delivery-type',
            purpose: 'integration delivery classification',
            required: true,
            source: 'system',
        },
        {
            name: 'x-zerokey-provider',
            purpose: 'provider identifier',
            required: true,
            source: 'system',
        },
        {
            name: 'x-zerokey-delivery-contract',
            purpose: 'delivery contract version',
            required: true,
            source: 'system',
        },
    ];

    const safeAuthType = String(authType || '').trim().toLowerCase();
    if (safeAuthType === 'custom') {
        headers.push({
            name: 'x-zerokey-auth',
            purpose: 'custom provider auth secret',
            required: true,
            source: 'auth',
        });
    } else if (safeAuthType === 'bearer') {
        headers.push({
            name: 'authorization',
            purpose: 'Bearer <token>',
            required: true,
            source: 'auth',
        });
    } else if (safeAuthType === 'api_key') {
        headers.push({
            name: 'x-api-key',
            purpose: 'provider api key',
            required: true,
            source: 'auth',
        });
    } else if (safeAuthType === 'splunk_hec') {
        headers.push({
            name: 'authorization',
            purpose: 'Splunk <hec-token>',
            required: true,
            source: 'auth',
        });
    }

    const safeSigningMode = String(signingMode || '').trim().toLowerCase();
    if (safeSigningMode === 'hmac_sha256') {
        headers.push(
            {
                name: 'x-zerokey-signature',
                purpose: 'hmac signature',
                required: true,
                source: 'signing',
            },
            {
                name: 'x-zerokey-signature-alg',
                purpose: 'signature algorithm',
                required: true,
                source: 'signing',
            },
            {
                name: 'x-zerokey-signature-v',
                purpose: 'signature version',
                required: true,
                source: 'signing',
            },
            {
                name: 'x-zerokey-signature-ts',
                purpose: 'signature timestamp',
                required: true,
                source: 'signing',
            },
            {
                name: 'x-zerokey-signature-key-id',
                purpose: 'signing key identifier',
                required: true,
                source: 'signing',
            },
            {
                name: 'x-zerokey-payload-digest',
                purpose: 'sha256 payload digest',
                required: true,
                source: 'signing',
            }
        );
    }

    return headers;
}

function buildIntegrationProviderOnboardingContract({
    organizationId,
    providerKey,
    settings,
    signingSecretByProvider = {},
    authSecretByProvider = {},
    nowMs = Date.now(),
} = {}) {
    const safeProviderKey = normalizeIntegrationProviderKey(providerKey) || 'customWebhook';
    const safeSigningSecretByProvider = sanitizeIntegrationSigningSecretMap(signingSecretByProvider);
    const safeAuthSecretByProvider = sanitizeIntegrationAuthSecretMap(authSecretByProvider);
    const safeSettings = sanitizeIntegrationSettings(settings, {
        signingSecretByProvider: safeSigningSecretByProvider,
        authSecretByProvider: safeAuthSecretByProvider,
    });
    const providerState = sanitizeIntegrationProvider({
        ...toObjectOrEmpty(safeSettings.providers?.[safeProviderKey]),
        providerKey: safeProviderKey,
    }, {
        signingSecretByProvider: safeSigningSecretByProvider,
        authSecretByProvider: safeAuthSecretByProvider,
    });
    const providerPreset = resolveIntegrationProviderPreset(safeProviderKey, providerState.presetId);
    const directEndpoint = sanitizeText(providerState.endpoint, 1024);
    const globalFallbackEndpoint = sanitizeText(safeSettings.webhookUrl, 1024);
    const resolvedEndpoint = directEndpoint || globalFallbackEndpoint;
    const endpointValidation = validateIntegrationProviderEndpoint({
        provider: safeProviderKey,
        presetId: providerState.presetId,
        endpoint: resolvedEndpoint,
        enabled: Boolean(providerState.enabled),
    });
    const endpointRule = toObjectOrEmpty(resolveIntegrationEndpointRule(safeProviderKey, providerState.presetId));
    const ruleHostIncludes = (Array.isArray(endpointRule.hostIncludes) ? endpointRule.hostIncludes : [])
        .map((entry) => sanitizeText(entry, 160))
        .filter(Boolean);
    const rulePathIncludes = (Array.isArray(endpointRule.pathIncludes) ? endpointRule.pathIncludes : [])
        .map((entry) => sanitizeText(entry, 160))
        .filter(Boolean);
    const authType = sanitizeText(providerState.authType, 40) || 'none';
    const signingMode = sanitizeText(providerState.signingMode, 40) || 'none';
    const authRequiresSecret = shouldIntegrationAuthTypeRequireSecret(authType) || authType === 'custom';
    const signingRequired = signingMode === 'hmac_sha256';
    const requiredHeaders = buildIntegrationOnboardingRequiredHeaders({
        authType,
        signingMode,
    });
    const providerObservability = toObjectOrEmpty(buildIntegrationProviderObservability(safeSettings, nowMs)[safeProviderKey]);
    const blockers = [];
    const warnings = [];

    if (!providerState.enabled) {
        blockers.push('Provider is disabled. Enable provider before external onboarding validation.');
    }
    if (!resolvedEndpoint) {
        blockers.push('Endpoint is not configured.');
    } else if (!endpointValidation.valid) {
        blockers.push(sanitizeText(endpointValidation.reason, 240) || 'Endpoint validation failed.');
    }
    if (authRequiresSecret && !providerState.authConfigured) {
        blockers.push(`Auth secret is required for ${authType} but not configured.`);
    }
    if (signingRequired && !providerState.signingConfigured) {
        blockers.push('HMAC signing mode is enabled but signing secret is not configured.');
    }
    if (providerState.status === 'degraded') {
        warnings.push('Provider status is degraded; inspect failed deliveries before go-live.');
    }
    if (providerState.status === 'not_connected' && providerState.enabled) {
        warnings.push('Provider is enabled but not yet connected by successful delivery.');
    }
    if (signingRequired && !providerState.signingAutoRotateEnabled) {
        warnings.push('Signing auto-rotation is disabled; enable rotation for long-lived integrations.');
    }
    if (signingRequired && providerState.signingAutoRotateEnabled && providerState.signingRotateEveryDays > 365) {
        warnings.push('Signing rotation cadence is longer than 365 days.');
    }
    if (resolvedEndpoint.toLowerCase().startsWith('http://')) {
        warnings.push('Endpoint uses HTTP localhost mode. Use HTTPS for production onboarding.');
    }

    const readiness = blockers.length > 0 ? 'blocked' : (warnings.length > 0 ? 'warning' : 'ready');
    const checklist = [
        {
            id: 'provider_enabled',
            label: 'Provider enabled',
            required: true,
            pass: Boolean(providerState.enabled),
        },
        {
            id: 'endpoint_contract',
            label: 'Endpoint configured + valid',
            required: true,
            pass: Boolean(resolvedEndpoint) && endpointValidation.valid !== false,
        },
        {
            id: 'auth_secret',
            label: `Auth secret (${authType}) configured`,
            required: authRequiresSecret,
            pass: authRequiresSecret ? Boolean(providerState.authConfigured) : true,
        },
        {
            id: 'signing_secret',
            label: `Signing secret (${signingMode}) configured`,
            required: signingRequired,
            pass: signingRequired ? Boolean(providerState.signingConfigured) : true,
        },
    ];
    const correlationFields = sanitizeIntegrationCorrelationFields(
        safeSettings.correlationFields,
        DEFAULT_ORG_INTEGRATION_SETTINGS.correlationFields
    );
    const recommendedCorrelationFields = resolveIntegrationRecommendedCorrelationFields(
        safeProviderKey,
        correlationFields
    );

    return {
        organizationId: sanitizeText(organizationId, 120),
        provider: safeProviderKey,
        providerLabel: sanitizeText(ORG_INTEGRATION_PROVIDER_LABELS[safeProviderKey], 120) || safeProviderKey,
        generatedAt: new Date(nowMs).toISOString(),
        ready: readiness === 'ready',
        readiness,
        blockers: blockers.map((entry) => sanitizeText(entry, 260)).filter(Boolean),
        warnings: warnings.map((entry) => sanitizeText(entry, 260)).filter(Boolean),
        contractVersion: ORG_INTEGRATION_DELIVERY_SIGNING_CONTRACT_VERSION,
        preset: {
            id: sanitizeText(providerPreset.id, 80),
            label: sanitizeText(providerPreset.label, 120),
            endpointTemplate: sanitizeText(providerPreset.endpointTemplate, 1024),
        },
        runtime: {
            enabled: Boolean(providerState.enabled),
            status: sanitizeText(providerState.status, 40),
            transport: sanitizeText(providerState.transport, 40),
            timeoutMs: clampInt(providerState.timeoutMs, 1000, 15000, 5000),
            batchSize: clampInt(providerState.batchSize, 1, 1000, 100),
            payloadLimitKb: clampInt(providerState.payloadLimitKb, 64, 4096, 512),
        },
        endpoint: {
            directEndpoint,
            globalFallbackEndpoint,
            resolvedEndpoint,
            resolvedEndpointMasked: maskEndpointForLogs(resolvedEndpoint),
            usingGlobalFallback: Boolean(!directEndpoint && globalFallbackEndpoint),
            validation: {
                valid: endpointValidation.valid !== false,
                code: sanitizeText(endpointValidation.code, 80),
                reason: sanitizeText(endpointValidation.reason, 240),
                hostIncludes: ruleHostIncludes,
                pathIncludes: rulePathIncludes,
            },
        },
        auth: {
            type: authType,
            requiresSecret: authRequiresSecret,
            configured: Boolean(providerState.authConfigured),
            secretHint: sanitizeText(providerState.authSecretHint, 80),
            requiredHeaders: requiredHeaders
                .filter((header) => String(header.source || '').toLowerCase() === 'auth')
                .map((header) => sanitizeText(header.name, 120))
                .filter(Boolean),
        },
        signing: {
            mode: signingMode,
            requiresSecret: signingRequired,
            configured: Boolean(providerState.signingConfigured),
            algorithm: signingRequired ? ORG_INTEGRATION_DELIVERY_SIGNING_ALGORITHM : '',
            keyId: sanitizeText(providerState.signingKeyId, 80),
            signatureVersion: clampInt(providerState.signatureVersion, 1, 10, 1),
            autoRotateEnabled: Boolean(providerState.signingAutoRotateEnabled),
            rotateEveryDays: clampInt(providerState.signingRotateEveryDays, 1, 3650, 90),
            lastRotatedAt: toIsoDateOrEmpty(providerState.signingLastRotatedAt),
            secretHint: sanitizeText(providerState.signingSecretHint, 80),
            requiredHeaders: requiredHeaders
                .filter((header) => String(header.source || '').toLowerCase() === 'signing')
                .map((header) => sanitizeText(header.name, 120))
                .filter(Boolean),
        },
        requiredHeaders: requiredHeaders.map((entry) => ({
            name: sanitizeText(entry.name, 120),
            purpose: sanitizeText(entry.purpose, 200),
            required: parseBoolean(entry.required, true),
            source: sanitizeText(entry.source, 32),
        })),
        checklist,
        observability: {
            queueDepth: clampInt(providerObservability.queueDepth, 0, 1000000, 0),
            dueQueueCount: clampInt(providerObservability.dueQueueCount, 0, 1000000, 0),
            deadLetterCount: clampInt(providerObservability.deadLetterCount, 0, 1000000, 0),
            totalEvents: clampInt(providerObservability.totalEvents, 0, 1000000, 0),
            failedEvents: clampInt(providerObservability.failedEvents, 0, 1000000, 0),
            replayedEvents: clampInt(providerObservability.replayedEvents, 0, 1000000, 0),
            consecutiveFailures: clampInt(providerObservability.consecutiveFailures, 0, 1000000, 0),
            lastStatus: sanitizeText(providerObservability.lastStatus, 40),
            lastHttpStatus: clampInt(providerObservability.lastHttpStatus, 0, 599, 0),
            lastAttemptAt: toIsoDateOrEmpty(providerObservability.lastAttemptAt),
        },
        payloadSchema: {
            eventType: 'organization_integration_retry_delivery',
            contractVersion: ORG_INTEGRATION_DELIVERY_SIGNING_CONTRACT_VERSION,
            requiredFields: [
                'eventType',
                'contractVersion',
                'organizationId',
                'provider',
                'sourceDeliveryId',
                'deliveryId',
                'generatedAt',
                ...correlationFields.map((field) => `correlation.${field}`),
            ],
            correlationFields,
            recommendedCorrelationFields,
        },
    };
}

function normalizeIntegrationDeliveryStatus(value, fallback = 'failed') {
    const safe = String(value || '').trim().toLowerCase();
    if (ORG_INTEGRATION_DELIVERY_STATUSES.has(safe)) return safe;
    return ORG_INTEGRATION_DELIVERY_STATUSES.has(fallback) ? fallback : 'failed';
}

function sanitizeIntegrationDeliveryEntry(input, index = 0) {
    const raw = toObjectOrEmpty(input);
    const provider = normalizeIntegrationProviderKey(raw.provider) || 'customWebhook';
    return {
        id: sanitizeText(raw.id, 120) || `delivery-${index + 1}`,
        provider,
        status: normalizeIntegrationDeliveryStatus(raw.status, 'failed'),
        endpoint: sanitizeText(raw.endpoint, 1024),
        attempt: clampInt(raw.attempt, 1, 50, 1),
        replayOfId: sanitizeText(raw.replayOfId, 120),
        httpStatus: clampInt(raw.httpStatus, 0, 599, 0),
        latencyMs: clampInt(raw.latencyMs, 0, 120000, 0),
        error: sanitizeText(raw.error, 300),
        signatureApplied: parseBoolean(raw.signatureApplied, false),
        signatureAlgorithm: sanitizeText(raw.signatureAlgorithm, 40),
        signatureVersion: clampInt(raw.signatureVersion, 0, 10, 0),
        signatureKeyId: sanitizeText(raw.signatureKeyId, 80),
        signatureTimestamp: sanitizeText(raw.signatureTimestamp, 40),
        payloadDigest: sanitizeText(raw.payloadDigest, 80),
        authApplied: parseBoolean(raw.authApplied, false),
        authScheme: sanitizeText(raw.authScheme, 40),
        payloadFormat: sanitizeText(raw.payloadFormat, 80),
        contentType: sanitizeText(raw.contentType, 120),
        createdAt: toIsoDateOrEmpty(raw.createdAt),
    };
}

function sanitizeIntegrationDeliveryQueueEntry(input, index = 0) {
    const raw = toObjectOrEmpty(input);
    const createdAt = toIsoDateOrEmpty(raw.createdAt) || new Date().toISOString();
    const updatedAt = toIsoDateOrEmpty(raw.updatedAt) || createdAt;
    const attempt = clampInt(raw.attempt, 1, ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX, 1);
    const maxAttempts = clampInt(
        raw.maxAttempts,
        ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MIN,
        ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX,
        ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_DEFAULT
    );
    return {
        id: sanitizeText(raw.id, 120) || `delivery-queue-${index + 1}`,
        provider: normalizeIntegrationProviderKey(raw.provider) || 'customWebhook',
        endpoint: sanitizeText(raw.endpoint, 1024),
        sourceDeliveryId: sanitizeText(raw.sourceDeliveryId, 120),
        attempt,
        maxAttempts,
        nextAttemptAt: toIsoDateOrEmpty(raw.nextAttemptAt) || createdAt,
        lastError: sanitizeText(raw.lastError, 300),
        lastHttpStatus: clampInt(raw.lastHttpStatus, 0, 599, 0),
        createdAt,
        updatedAt,
    };
}

function sanitizeIntegrationDeadLetterEntry(input, index = 0) {
    const raw = toObjectOrEmpty(input);
    const deadLetteredAt = toIsoDateOrEmpty(raw.deadLetteredAt) || new Date().toISOString();
    const createdAt = toIsoDateOrEmpty(raw.createdAt) || deadLetteredAt;
    const updatedAt = toIsoDateOrEmpty(raw.updatedAt) || deadLetteredAt;
    return {
        id: sanitizeText(raw.id, 120) || `delivery-dead-letter-${index + 1}`,
        provider: normalizeIntegrationProviderKey(raw.provider) || 'customWebhook',
        endpoint: sanitizeText(raw.endpoint, 1024),
        sourceDeliveryId: sanitizeText(raw.sourceDeliveryId, 120),
        finalDeliveryId: sanitizeText(raw.finalDeliveryId, 120),
        attempt: clampInt(raw.attempt, 1, ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX, 1),
        maxAttempts: clampInt(
            raw.maxAttempts,
            ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MIN,
            ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX,
            ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_DEFAULT
        ),
        lastHttpStatus: clampInt(raw.lastHttpStatus, 0, 599, 0),
        lastError: sanitizeText(raw.lastError, 300),
        deadLetteredAt,
        createdAt,
        updatedAt,
    };
}

function appendIntegrationDeliveryQueue(entries, nextEntry) {
    const normalizedRows = (Array.isArray(entries) ? entries : [])
        .map((row, index) => sanitizeIntegrationDeliveryQueueEntry(row, index))
        .filter((entry) => Boolean(entry.id));
    const normalizedEntry = sanitizeIntegrationDeliveryQueueEntry(nextEntry, 0);
    const deduped = [
        normalizedEntry,
        ...normalizedRows.filter((entry) => entry.id !== normalizedEntry.id),
    ];
    return deduped.slice(0, ORG_INTEGRATION_DELIVERY_MAX_QUEUE);
}

function appendIntegrationDeadLetterLog(entries, nextEntry) {
    const normalizedRows = (Array.isArray(entries) ? entries : [])
        .map((row, index) => sanitizeIntegrationDeadLetterEntry(row, index))
        .filter((entry) => Boolean(entry.id));
    const normalizedEntry = sanitizeIntegrationDeadLetterEntry(nextEntry, 0);
    const deduped = [
        normalizedEntry,
        ...normalizedRows.filter((entry) => entry.id !== normalizedEntry.id),
    ];
    return deduped.slice(0, ORG_INTEGRATION_DELIVERY_MAX_DEAD_LETTER);
}

function removeIntegrationDeliveryQueueBySource(entries, sourceDeliveryId) {
    const safeSourceDeliveryId = sanitizeText(sourceDeliveryId, 120);
    if (!safeSourceDeliveryId) {
        return (Array.isArray(entries) ? entries : [])
            .map((row, index) => sanitizeIntegrationDeliveryQueueEntry(row, index));
    }
    return (Array.isArray(entries) ? entries : [])
        .map((row, index) => sanitizeIntegrationDeliveryQueueEntry(row, index))
        .filter((entry) => entry.sourceDeliveryId !== safeSourceDeliveryId);
}

function removeIntegrationDeadLetterById(entries, deadLetterId) {
    const safeDeadLetterId = sanitizeText(deadLetterId, 120);
    if (!safeDeadLetterId) {
        return (Array.isArray(entries) ? entries : [])
            .map((row, index) => sanitizeIntegrationDeadLetterEntry(row, index));
    }
    return (Array.isArray(entries) ? entries : [])
        .map((row, index) => sanitizeIntegrationDeadLetterEntry(row, index))
        .filter((entry) => entry.id !== safeDeadLetterId);
}

function countDueIntegrationDeliveryQueue(entries, nowMs = Date.now()) {
    return (Array.isArray(entries) ? entries : [])
        .map((row, index) => sanitizeIntegrationDeliveryQueueEntry(row, index))
        .filter((entry) => {
            const dueTs = new Date(String(entry.nextAttemptAt || '')).getTime();
            return Number.isFinite(dueTs) && dueTs <= nowMs;
        })
        .length;
}

function findOldestTimestampIso(entries = [], getIso) {
    let oldestTs = Number.POSITIVE_INFINITY;
    let oldestIso = '';
    for (const entry of entries) {
        const iso = sanitizeText(getIso(entry), 64);
        const ts = new Date(iso).getTime();
        if (!Number.isFinite(ts)) continue;
        if (ts < oldestTs) {
            oldestTs = ts;
            oldestIso = new Date(ts).toISOString();
        }
    }
    return oldestIso;
}

function buildIntegrationRetentionSummary(settingsInput, nowMs = Date.now()) {
    const settings = sanitizeIntegrationSettings(settingsInput);
    const retentionPolicy = sanitizeIntegrationRetentionPolicy(
        settings.retentionPolicy,
        DEFAULT_ORG_INTEGRATION_SETTINGS.retentionPolicy
    );
    const deliveryLog = Array.isArray(settings.deliveryLog) ? settings.deliveryLog : [];
    const deliveryQueue = Array.isArray(settings.deliveryQueue) ? settings.deliveryQueue : [];
    const deadLetterLog = Array.isArray(settings.deadLetterLog) ? settings.deadLetterLog : [];
    return {
        policy: retentionPolicy,
        deliveryLogEntries: deliveryLog.length,
        queueEntries: deliveryQueue.length,
        deadLetterEntries: deadLetterLog.length,
        oldestDeliveryAt: findOldestTimestampIso(deliveryLog, (entry) => entry?.createdAt),
        oldestQueueEntryAt: findOldestTimestampIso(deliveryQueue, (entry) => entry?.createdAt),
        oldestDeadLetterAt: findOldestTimestampIso(deadLetterLog, (entry) => entry?.deadLetteredAt || entry?.createdAt),
        generatedAt: new Date(nowMs).toISOString(),
    };
}

function computeIntegrationRetryDelaySeconds({
    baseDelaySeconds,
    maxDelaySeconds,
    attempt,
}) {
    const safeBase = clampInt(
        baseDelaySeconds,
        ORG_INTEGRATION_RETRY_BASE_DELAY_MIN_SECONDS,
        ORG_INTEGRATION_RETRY_BASE_DELAY_MAX_SECONDS,
        ORG_INTEGRATION_RETRY_BASE_DELAY_DEFAULT_SECONDS
    );
    const safeMax = clampInt(
        maxDelaySeconds,
        ORG_INTEGRATION_RETRY_MAX_DELAY_MIN_SECONDS,
        ORG_INTEGRATION_RETRY_MAX_DELAY_MAX_SECONDS,
        ORG_INTEGRATION_RETRY_MAX_DELAY_DEFAULT_SECONDS
    );
    const safeAttempt = clampInt(attempt, 1, ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX, 1);
    const multiplier = Math.pow(2, Math.max(0, safeAttempt - 1));
    return Math.max(safeBase, Math.min(safeMax, safeBase * multiplier));
}

function createIntegrationDeliveryQueueEntry(input) {
    const nowIso = new Date().toISOString();
    return sanitizeIntegrationDeliveryQueueEntry({
        ...toObjectOrEmpty(input),
        id: sanitizeText(input?.id, 120) || `delivery_queue_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        createdAt: sanitizeText(input?.createdAt, 64) || nowIso,
        updatedAt: nowIso,
    }, 0);
}

function createIntegrationDeadLetterEntry(input) {
    const nowIso = new Date().toISOString();
    return sanitizeIntegrationDeadLetterEntry({
        ...toObjectOrEmpty(input),
        id: sanitizeText(input?.id, 120) || `dead_letter_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        deadLetteredAt: sanitizeText(input?.deadLetteredAt, 64) || nowIso,
        createdAt: sanitizeText(input?.createdAt, 64) || nowIso,
        updatedAt: nowIso,
    }, 0);
}

function shouldQueueIntegrationDeliveryRetry(settings, delivery) {
    const safeSettings = sanitizeIntegrationSettings(settings);
    const safeDelivery = sanitizeIntegrationDeliveryEntry(delivery, 0);
    const endpoint = sanitizeText(safeDelivery.endpoint, 1024);
    if (!safeSettings.retryEnabled) return false;
    if (safeDelivery.status !== 'failed') return false;
    if (!endpoint) return false;
    if (safeDelivery.attempt >= safeSettings.retryMaxAttempts) return false;
    const queueRows = Array.isArray(safeSettings.deliveryQueue) ? safeSettings.deliveryQueue : [];
    return !queueRows.some((entry) => String(entry.sourceDeliveryId || '') === String(safeDelivery.id || ''));
}

function enqueueIntegrationDeliveryRetry(settings, delivery, options = {}) {
    const safeSettings = sanitizeIntegrationSettings(settings);
    const safeDelivery = sanitizeIntegrationDeliveryEntry(delivery, 0);
    if (!shouldQueueIntegrationDeliveryRetry(safeSettings, safeDelivery)) {
        return safeSettings.deliveryQueue;
    }
    const nowMs = Date.now();
    const nextAttempt = clampInt(safeDelivery.attempt + 1, 1, ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX, 2);
    const delaySeconds = computeIntegrationRetryDelaySeconds({
        baseDelaySeconds: safeSettings.retryBaseDelaySeconds,
        maxDelaySeconds: safeSettings.retryMaxDelaySeconds,
        attempt: nextAttempt,
    });
    const nextAttemptAt = new Date(nowMs + (delaySeconds * 1000)).toISOString();
    const queueEntry = createIntegrationDeliveryQueueEntry({
        provider: safeDelivery.provider,
        endpoint: safeDelivery.endpoint,
        sourceDeliveryId: safeDelivery.id,
        attempt: nextAttempt,
        maxAttempts: safeSettings.retryMaxAttempts,
        nextAttemptAt,
        lastError: sanitizeText(options.reason || safeDelivery.error || '', 300),
        lastHttpStatus: clampInt(options.httpStatus || safeDelivery.httpStatus, 0, 599, 0),
    });
    return appendIntegrationDeliveryQueue(safeSettings.deliveryQueue, queueEntry);
}

function buildIntegrationDeliveryCorrelationPayload({
    organizationId,
    provider,
    sourceDeliveryId,
    deliveryId,
    generatedAt,
    correlationFields,
}) {
    const safeOrganizationId = sanitizeText(organizationId, 120);
    const safeProvider = sanitizeText(provider, 80);
    const safeSourceDeliveryId = sanitizeText(sourceDeliveryId, 120);
    const safeDeliveryId = sanitizeText(deliveryId, 120);
    const safeGeneratedAt = toIsoDateOrEmpty(generatedAt) || new Date().toISOString();
    const safeCorrelationFields = sanitizeIntegrationCorrelationFields(
        correlationFields,
        resolveIntegrationRecommendedCorrelationFields(
            safeProvider,
            DEFAULT_ORG_INTEGRATION_SETTINGS.correlationFields
        )
    );
    const traceSeed = [
        safeOrganizationId || 'org',
        safeProvider || 'provider',
        safeSourceDeliveryId || 'source',
        safeDeliveryId || 'delivery',
        safeGeneratedAt,
    ].join(':');
    const correlationSeed = {
        actorId: safeOrganizationId ? `org:${safeOrganizationId}` : '',
        actorType: 'organization',
        resourceId: safeSourceDeliveryId || safeDeliveryId,
        resourceType: 'integration_delivery_retry',
        workflowId: safeDeliveryId,
        traceId: sanitizeText(traceSeed, 260),
    };
    return safeCorrelationFields.reduce((acc, field) => {
        acc[field] = sanitizeText(correlationSeed[field], 260);
        return acc;
    }, {});
}

function buildIntegrationDeliveryRequestPayload({
    organizationId,
    provider,
    sourceDeliveryId,
    deliveryId,
    correlationFields,
}) {
    const generatedAt = new Date().toISOString();
    return {
        eventType: 'organization_integration_retry_delivery',
        contractVersion: ORG_INTEGRATION_DELIVERY_SIGNING_CONTRACT_VERSION,
        organizationId: sanitizeText(organizationId, 120),
        provider: sanitizeText(provider, 80),
        sourceDeliveryId: sanitizeText(sourceDeliveryId, 120),
        deliveryId: sanitizeText(deliveryId, 120),
        generatedAt,
        correlation: buildIntegrationDeliveryCorrelationPayload({
            organizationId,
            provider,
            sourceDeliveryId,
            deliveryId,
            generatedAt,
            correlationFields,
        }),
    };
}

function resolveIntegrationDeliveryPayloadAdapter({
    provider,
    presetId = '',
    transport = 'custom',
    payload,
}) {
    const safeProvider = normalizeIntegrationProviderKey(provider) || 'customWebhook';
    const safePresetId = sanitizeText(presetId, 80);
    const safeTransport = ORG_INTEGRATION_TRANSPORTS.has(String(transport || '').trim())
        ? String(transport || '').trim()
        : 'custom';
    const safePayload = toObjectOrEmpty(payload);
    const envelope = {
        ...safePayload,
        providerAdapter: {
            provider: safeProvider,
            presetId: safePresetId,
            transport: safeTransport,
        },
    };

    if (safeProvider === 'splunk') {
        return {
            payloadFormat: 'splunk_hec_event',
            contentType: 'application/json',
            bodyText: safeJsonString({
                time: Math.floor(Date.now() / 1000),
                source: 'zerokey:integration',
                sourcetype: 'zerokey:audit',
                event: envelope,
            }),
        };
    }

    if (safeProvider === 'elastic' && safeTransport === 'https_ndjson') {
        const indexName = 'zerokey-audit-events';
        const metaLine = safeJsonString({ index: { _index: indexName } });
        const documentLine = safeJsonString(envelope);
        return {
            payloadFormat: 'elastic_bulk_ndjson',
            contentType: 'application/x-ndjson',
            bodyText: `${metaLine}\n${documentLine}\n`,
        };
    }

    if (safeProvider === 'microsoftSentinel') {
        if (safeTransport === 'siem_ingest') {
            return {
                payloadFormat: 'sentinel_dcr_records',
                contentType: 'application/json',
                bodyText: safeJsonString([{ ...envelope }]),
            };
        }
        return {
            payloadFormat: 'sentinel_json_batch',
            contentType: 'application/json',
            bodyText: safeJsonString({
                records: [{ ...envelope }],
            }),
        };
    }

    if (safeProvider === 'datadog') {
        if (safePresetId === 'datadog_events') {
            return {
                payloadFormat: 'datadog_event',
                contentType: 'application/json',
                bodyText: safeJsonString({
                    title: 'ZeroKey Integration Delivery Retry',
                    text: safeJsonString(envelope),
                    alert_type: 'info',
                    source_type_name: 'zerokey',
                    tags: [
                        `provider:${safeProvider}`,
                        `preset:${safePresetId || 'default'}`,
                    ],
                }),
            };
        }
        return {
            payloadFormat: 'datadog_logs',
            contentType: 'application/json',
            bodyText: safeJsonString([{
                ddsource: 'zerokey',
                service: 'zerokey-admin',
                status: 'info',
                message: safeJsonString(envelope),
                attributes: envelope,
            }]),
        };
    }

    if (safeProvider === 'auditExportApi') {
        return {
            payloadFormat: 'audit_export_batch_v1',
            contentType: 'application/json',
            bodyText: safeJsonString({
                schemaVersion: 'zerokey.audit.v1',
                generatedAt: new Date().toISOString(),
                events: [envelope],
            }),
        };
    }

    return {
        payloadFormat: 'generic_json_event',
        contentType: 'application/json',
        bodyText: safeProvider === 'customWebhook'
            ? safeJsonString(safePayload)
            : safeJsonString(envelope),
    };
}

function buildIntegrationDeliverySignatureHeaders({
    payloadText,
    signingSecret,
    signingKeyId,
    signatureVersion = 1,
}) {
    const safePayload = String(payloadText || '');
    const safeSecret = sanitizeText(signingSecret, ORG_INTEGRATION_SIGNING_SECRET_MAX_LENGTH);
    if (!safePayload || !safeSecret) {
        return null;
    }
    const safeSignatureVersion = clampInt(signatureVersion, 1, 10, 1);
    const timestampSeconds = Math.floor(Date.now() / 1000).toString();
    const canonical = `${timestampSeconds}.${safePayload}`;
    const signature = crypto
        .createHmac('sha256', safeSecret)
        .update(canonical, 'utf8')
        .digest('hex');
    const payloadDigest = crypto
        .createHash('sha256')
        .update(safePayload, 'utf8')
        .digest('hex');
    return {
        headers: {
            'x-zerokey-signature': signature,
            'x-zerokey-signature-alg': ORG_INTEGRATION_DELIVERY_SIGNING_ALGORITHM,
            'x-zerokey-signature-v': String(safeSignatureVersion),
            'x-zerokey-signature-ts': timestampSeconds,
            'x-zerokey-signature-key-id': sanitizeText(signingKeyId, 80) || 'default',
            'x-zerokey-payload-digest': payloadDigest,
        },
        signatureAlgorithm: ORG_INTEGRATION_DELIVERY_SIGNING_ALGORITHM,
        signatureVersion: safeSignatureVersion,
        signatureKeyId: sanitizeText(signingKeyId, 80) || 'default',
        signatureTimestamp: timestampSeconds,
        payloadDigest,
    };
}

function buildIntegrationDeliveryAuthHeaders(authType, authSecret) {
    const safeAuthType = String(authType || '').trim().toLowerCase();
    const safeSecret = sanitizeText(authSecret, ORG_INTEGRATION_AUTH_SECRET_MAX_LENGTH);
    if (safeAuthType === 'custom') {
        if (!safeSecret) {
            return {
                headers: {},
                authApplied: false,
                authScheme: 'custom',
            };
        }
        return {
            headers: {
                'x-zerokey-auth': safeSecret,
            },
            authApplied: true,
            authScheme: 'custom',
        };
    }
    if (!shouldIntegrationAuthTypeRequireSecret(safeAuthType)) {
        return {
            headers: {},
            authApplied: false,
            authScheme: safeAuthType || 'none',
        };
    }
    if (!safeSecret) {
        return {
            headers: {},
            authApplied: false,
            authScheme: safeAuthType || 'none',
            error: 'delivery_auth_secret_missing',
        };
    }

    if (safeAuthType === 'bearer') {
        return {
            headers: {
                authorization: `Bearer ${safeSecret}`,
            },
            authApplied: true,
            authScheme: 'bearer',
        };
    }
    if (safeAuthType === 'api_key') {
        return {
            headers: {
                'x-api-key': safeSecret,
            },
            authApplied: true,
            authScheme: 'api_key',
        };
    }
    if (safeAuthType === 'splunk_hec') {
        return {
            headers: {
                authorization: `Splunk ${safeSecret}`,
            },
            authApplied: true,
            authScheme: 'splunk_hec',
        };
    }
    return {
        headers: {},
        authApplied: false,
        authScheme: safeAuthType || 'none',
    };
}

async function executeIntegrationDeliveryAttempt({
    mode,
    endpoint,
    provider,
    presetId,
    transport,
    organizationId,
    deliveryId,
    sourceDeliveryId,
    timeoutMs,
    forceStatus,
    signingMode,
    signingSecret,
    signingKeyId,
    signatureVersion,
    authType,
    authSecret,
    correlationFields,
}) {
    const safeEndpoint = sanitizeText(endpoint, 1024);
    const normalizedMode = String(mode || 'live').trim().toLowerCase() === 'simulate' ? 'simulate' : 'live';
    const normalizedForceStatus = String(forceStatus || '').trim().toLowerCase() === 'failed' ? 'failed' : 'replayed';
    const normalizedSigningMode = ORG_INTEGRATION_SIGNING_MODES.has(String(signingMode || '').trim().toLowerCase())
        ? String(signingMode || '').trim().toLowerCase()
        : 'none';
    const payload = buildIntegrationDeliveryRequestPayload({
        organizationId,
        provider,
        sourceDeliveryId,
        deliveryId,
        correlationFields,
    });
    const deliveryPayload = resolveIntegrationDeliveryPayloadAdapter({
        provider,
        presetId,
        transport,
        payload,
    });
    const payloadText = String(deliveryPayload.bodyText || '');
    const contentType = sanitizeText(deliveryPayload.contentType, 120) || 'application/json';
    const payloadFormat = sanitizeText(deliveryPayload.payloadFormat, 80) || 'generic_json_event';
    const payloadDigest = crypto
        .createHash('sha256')
        .update(payloadText, 'utf8')
        .digest('hex');
    const signature = normalizedSigningMode === 'hmac_sha256'
        ? buildIntegrationDeliverySignatureHeaders({
            payloadText,
            signingSecret,
            signingKeyId,
            signatureVersion,
        })
        : null;
    const auth = buildIntegrationDeliveryAuthHeaders(authType, authSecret);
    if (normalizedSigningMode === 'hmac_sha256' && !signature) {
        return {
            status: 'failed',
            httpStatus: 0,
            latencyMs: 0,
            error: 'delivery_signing_secret_missing',
            mode: normalizedMode,
            signatureApplied: false,
            signatureAlgorithm: ORG_INTEGRATION_DELIVERY_SIGNING_ALGORITHM,
            signatureVersion: clampInt(signatureVersion, 1, 10, 1),
            signatureKeyId: sanitizeText(signingKeyId, 80) || 'default',
            signatureTimestamp: '',
            payloadDigest,
            authApplied: Boolean(auth?.authApplied),
            authScheme: sanitizeText(auth?.authScheme, 40) || 'none',
            payloadFormat,
            contentType,
        };
    }
    if (auth?.error) {
        return {
            status: 'failed',
            httpStatus: 0,
            latencyMs: 0,
            error: auth.error,
            mode: normalizedMode,
            signatureApplied: Boolean(signature),
            signatureAlgorithm: signature?.signatureAlgorithm || '',
            signatureVersion: signature?.signatureVersion || 0,
            signatureKeyId: signature?.signatureKeyId || '',
            signatureTimestamp: signature?.signatureTimestamp || '',
            payloadDigest: signature?.payloadDigest || payloadDigest,
            authApplied: Boolean(auth?.authApplied),
            authScheme: sanitizeText(auth?.authScheme, 40) || 'none',
            payloadFormat,
            contentType,
        };
    }
    const startedAt = Date.now();
    if (normalizedMode === 'simulate') {
        if (!safeEndpoint || normalizedForceStatus === 'failed') {
            return {
                status: 'failed',
                httpStatus: 502,
                latencyMs: clampInt(Date.now() - startedAt, 0, 120000, 0),
                error: !safeEndpoint ? 'endpoint_not_configured' : 'simulated_retry_delivery_failed',
                mode: normalizedMode,
                signatureApplied: Boolean(signature),
                signatureAlgorithm: signature?.signatureAlgorithm || '',
                signatureVersion: signature?.signatureVersion || 0,
                signatureKeyId: signature?.signatureKeyId || '',
                signatureTimestamp: signature?.signatureTimestamp || '',
                payloadDigest: signature?.payloadDigest || payloadDigest,
                authApplied: Boolean(auth?.authApplied),
                authScheme: sanitizeText(auth?.authScheme, 40) || 'none',
                payloadFormat,
                contentType,
            };
        }
        return {
            status: 'replayed',
            httpStatus: 202,
            latencyMs: clampInt(Date.now() - startedAt, 0, 120000, 0),
            error: '',
            mode: normalizedMode,
            signatureApplied: Boolean(signature),
            signatureAlgorithm: signature?.signatureAlgorithm || '',
            signatureVersion: signature?.signatureVersion || 0,
            signatureKeyId: signature?.signatureKeyId || '',
            signatureTimestamp: signature?.signatureTimestamp || '',
            payloadDigest: signature?.payloadDigest || payloadDigest,
            authApplied: Boolean(auth?.authApplied),
            authScheme: sanitizeText(auth?.authScheme, 40) || 'none',
            payloadFormat,
            contentType,
        };
    }
    if (!safeEndpoint) {
        return {
            status: 'failed',
            httpStatus: 0,
            latencyMs: clampInt(Date.now() - startedAt, 0, 120000, 0),
            error: 'endpoint_not_configured',
            mode: normalizedMode,
            signatureApplied: Boolean(signature),
            signatureAlgorithm: signature?.signatureAlgorithm || '',
            signatureVersion: signature?.signatureVersion || 0,
            signatureKeyId: signature?.signatureKeyId || '',
            signatureTimestamp: signature?.signatureTimestamp || '',
            payloadDigest: signature?.payloadDigest || payloadDigest,
            authApplied: Boolean(auth?.authApplied),
            authScheme: sanitizeText(auth?.authScheme, 40) || 'none',
            payloadFormat,
            contentType,
        };
    }
    const safeTimeoutMs = clampInt(timeoutMs, 1000, 15000, 5000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), safeTimeoutMs);
    try {
        const headers = {
            'content-type': contentType,
            'x-zerokey-delivery-type': 'integration_retry',
            'x-zerokey-provider': sanitizeText(provider, 80),
            'x-zerokey-provider-preset': sanitizeText(presetId, 80),
            'x-zerokey-provider-transport': sanitizeText(transport, 40),
            'x-zerokey-payload-format': payloadFormat,
            'x-zerokey-delivery-contract': ORG_INTEGRATION_DELIVERY_SIGNING_CONTRACT_VERSION,
        };
        if (signature?.headers) {
            Object.assign(headers, signature.headers);
        }
        if (auth?.headers) {
            Object.assign(headers, auth.headers);
        }
        const response = await fetch(safeEndpoint, {
            method: 'POST',
            headers,
            body: payloadText,
            signal: controller.signal,
        });
        const success = response.ok;
        const resolvedAt = Date.now();
        return {
            status: success ? 'replayed' : 'failed',
            httpStatus: clampInt(response.status, 0, 599, 0),
            latencyMs: clampInt(resolvedAt - startedAt, 0, 120000, 0),
            error: success ? '' : `delivery_http_${response.status}`,
            mode: normalizedMode,
            signatureApplied: Boolean(signature),
            signatureAlgorithm: signature?.signatureAlgorithm || '',
            signatureVersion: signature?.signatureVersion || 0,
            signatureKeyId: signature?.signatureKeyId || '',
            signatureTimestamp: signature?.signatureTimestamp || '',
            payloadDigest: signature?.payloadDigest || payloadDigest,
            authApplied: Boolean(auth?.authApplied),
            authScheme: sanitizeText(auth?.authScheme, 40) || 'none',
            payloadFormat,
            contentType,
        };
    } catch (error) {
        const resolvedAt = Date.now();
        const message = sanitizeText(error?.name === 'AbortError' ? 'delivery_timeout' : error?.message, 280)
            || 'delivery_transport_error';
        return {
            status: 'failed',
            httpStatus: 0,
            latencyMs: clampInt(resolvedAt - startedAt, 0, 120000, 0),
            error: message,
            mode: normalizedMode,
            signatureApplied: Boolean(signature),
            signatureAlgorithm: signature?.signatureAlgorithm || '',
            signatureVersion: signature?.signatureVersion || 0,
            signatureKeyId: signature?.signatureKeyId || '',
            signatureTimestamp: signature?.signatureTimestamp || '',
            payloadDigest: signature?.payloadDigest || payloadDigest,
            authApplied: Boolean(auth?.authApplied),
            authScheme: sanitizeText(auth?.authScheme, 40) || 'none',
            payloadFormat,
            contentType,
        };
    } finally {
        clearTimeout(timer);
    }
}

function appendIntegrationDeliveryLog(entries, nextEntry) {
    const normalizedRows = (Array.isArray(entries) ? entries : [])
        .map((row, index) => sanitizeIntegrationDeliveryEntry(row, index))
        .filter((entry) => Boolean(entry.id));
    const normalizedEntry = sanitizeIntegrationDeliveryEntry(nextEntry, 0);
    const deduped = [
        normalizedEntry,
        ...normalizedRows.filter((entry) => entry.id !== normalizedEntry.id),
    ];
    return deduped.slice(0, ORG_INTEGRATION_DELIVERY_MAX_LOG);
}

function createIntegrationDeliveryEntry(input) {
    const nowIso = new Date().toISOString();
    return sanitizeIntegrationDeliveryEntry({
        ...toObjectOrEmpty(input),
        id: sanitizeText(input?.id, 120) || `delivery_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
        createdAt: nowIso,
    }, 0);
}

function sanitizeIntegrationCorrelationFields(input, fallback = []) {
    const safeFallback = Array.isArray(fallback) ? fallback : [];
    const source = Array.isArray(input) ? input : safeFallback;
    const deduped = [];
    for (const entry of source) {
        const safeField = sanitizeText(entry, ORG_INTEGRATION_CORRELATION_FIELD_MAX_LENGTH);
        if (!safeField) continue;
        if (!ORG_INTEGRATION_CORRELATION_ALLOWED_FIELD_SET.has(safeField)) continue;
        if (deduped.includes(safeField)) continue;
        deduped.push(safeField);
        if (deduped.length >= ORG_INTEGRATION_CORRELATION_MAX_FIELDS) break;
    }
    if (deduped.length > 0) {
        return deduped;
    }
    return ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS.slice(0, ORG_INTEGRATION_CORRELATION_MAX_FIELDS);
}

function resolveIntegrationRecommendedCorrelationFields(providerKey, fallback = []) {
    const safeProviderKey = normalizeIntegrationProviderKey(providerKey) || 'customWebhook';
    const providerDefaults = ORG_INTEGRATION_CORRELATION_RECOMMENDED_FIELDS_BY_PROVIDER[safeProviderKey];
    if (Array.isArray(providerDefaults) && providerDefaults.length > 0) {
        return sanitizeIntegrationCorrelationFields(providerDefaults, fallback);
    }
    return sanitizeIntegrationCorrelationFields(fallback, ORG_INTEGRATION_CORRELATION_DEFAULT_FIELDS);
}

function sanitizeIntegrationRetentionPolicy(input, fallback = {}) {
    const raw = toObjectOrEmpty(input);
    const safeFallback = toObjectOrEmpty(fallback);
    return {
        deliveryLogDays: clampInt(
            raw.deliveryLogDays,
            ORG_INTEGRATION_RETENTION_MIN_DAYS,
            ORG_INTEGRATION_RETENTION_MAX_DAYS,
            clampInt(
                safeFallback.deliveryLogDays,
                ORG_INTEGRATION_RETENTION_MIN_DAYS,
                ORG_INTEGRATION_RETENTION_MAX_DAYS,
                ORG_INTEGRATION_RETENTION_DELIVERY_LOG_DEFAULT_DAYS
            )
        ),
        deadLetterDays: clampInt(
            raw.deadLetterDays,
            ORG_INTEGRATION_RETENTION_MIN_DAYS,
            ORG_INTEGRATION_RETENTION_MAX_DAYS,
            clampInt(
                safeFallback.deadLetterDays,
                ORG_INTEGRATION_RETENTION_MIN_DAYS,
                ORG_INTEGRATION_RETENTION_MAX_DAYS,
                ORG_INTEGRATION_RETENTION_DEAD_LETTER_DEFAULT_DAYS
            )
        ),
        queueMaxAgeDays: clampInt(
            raw.queueMaxAgeDays,
            ORG_INTEGRATION_RETENTION_MIN_DAYS,
            ORG_INTEGRATION_RETENTION_MAX_DAYS,
            clampInt(
                safeFallback.queueMaxAgeDays,
                ORG_INTEGRATION_RETENTION_MIN_DAYS,
                ORG_INTEGRATION_RETENTION_MAX_DAYS,
                ORG_INTEGRATION_RETENTION_QUEUE_MAX_AGE_DEFAULT_DAYS
            )
        ),
    };
}

function isIsoWithinRetentionWindow(isoValue, retentionDays, nowMs = Date.now()) {
    const ts = new Date(String(isoValue || '')).getTime();
    if (!Number.isFinite(ts)) return false;
    const retentionMs = clampInt(
        retentionDays,
        ORG_INTEGRATION_RETENTION_MIN_DAYS,
        ORG_INTEGRATION_RETENTION_MAX_DAYS,
        ORG_INTEGRATION_RETENTION_DELIVERY_LOG_DEFAULT_DAYS
    ) * 24 * 60 * 60 * 1000;
    return ts >= (nowMs - retentionMs);
}

function applyIntegrationRetentionPolicyToSettings(settingsInput, retentionPolicyInput, nowMs = Date.now()) {
    const retentionPolicy = sanitizeIntegrationRetentionPolicy(
        retentionPolicyInput,
        DEFAULT_ORG_INTEGRATION_SETTINGS.retentionPolicy
    );
    const settings = toObjectOrEmpty(settingsInput);
    const deliveryLog = (Array.isArray(settings.deliveryLog) ? settings.deliveryLog : [])
        .filter((entry) => isIsoWithinRetentionWindow(entry.createdAt, retentionPolicy.deliveryLogDays, nowMs))
        .slice(0, ORG_INTEGRATION_DELIVERY_MAX_LOG);
    const deliveryQueue = (Array.isArray(settings.deliveryQueue) ? settings.deliveryQueue : [])
        .filter((entry) => isIsoWithinRetentionWindow(entry.createdAt, retentionPolicy.queueMaxAgeDays, nowMs))
        .slice(0, ORG_INTEGRATION_DELIVERY_MAX_QUEUE);
    const deadLetterLog = (Array.isArray(settings.deadLetterLog) ? settings.deadLetterLog : [])
        .filter((entry) => isIsoWithinRetentionWindow(
            entry.deadLetteredAt || entry.updatedAt || entry.createdAt,
            retentionPolicy.deadLetterDays,
            nowMs
        ))
        .slice(0, ORG_INTEGRATION_DELIVERY_MAX_DEAD_LETTER);
    return {
        ...settings,
        deliveryLog,
        deliveryQueue,
        deadLetterLog,
        retentionPolicy,
    };
}

function sanitizeIntegrationSettings(input, options = {}) {
    const raw = toObjectOrEmpty(input);
    const providersRaw = toObjectOrEmpty(raw.providers);
    const signingSecretByProvider = sanitizeIntegrationSigningSecretMap(options?.signingSecretByProvider);
    const authSecretByProvider = sanitizeIntegrationAuthSecretMap(options?.authSecretByProvider);
    const providers = INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
        acc[key] = sanitizeIntegrationProvider({
            ...toObjectOrEmpty(providersRaw[key]),
            providerKey: key,
        }, {
            signingSecretByProvider,
            authSecretByProvider,
        });
        return acc;
    }, {});
    const deliveryLogRaw = Array.isArray(raw.deliveryLog) ? raw.deliveryLog : [];
    const deliveryLog = deliveryLogRaw
        .map((entry, index) => sanitizeIntegrationDeliveryEntry(entry, index))
        .slice(0, ORG_INTEGRATION_DELIVERY_MAX_LOG);
    const deliveryQueueRaw = Array.isArray(raw.deliveryQueue) ? raw.deliveryQueue : [];
    const deliveryQueue = deliveryQueueRaw
        .map((entry, index) => sanitizeIntegrationDeliveryQueueEntry(entry, index))
        .slice(0, ORG_INTEGRATION_DELIVERY_MAX_QUEUE);
    const deadLetterLogRaw = Array.isArray(raw.deadLetterLog) ? raw.deadLetterLog : [];
    const deadLetterLog = deadLetterLogRaw
        .map((entry, index) => sanitizeIntegrationDeadLetterEntry(entry, index))
        .slice(0, ORG_INTEGRATION_DELIVERY_MAX_DEAD_LETTER);
    const retentionPolicy = sanitizeIntegrationRetentionPolicy(
        raw.retentionPolicy,
        options?.retentionPolicy || DEFAULT_ORG_INTEGRATION_SETTINGS.retentionPolicy
    );
    const correlationFields = sanitizeIntegrationCorrelationFields(
        raw.correlationFields,
        options?.correlationFields || DEFAULT_ORG_INTEGRATION_SETTINGS.correlationFields
    );
    const serviceAccountKeyStatusRaw = String(raw.serviceAccountKeyStatus || '').trim().toLowerCase();
    const serviceAccountKeyStatus = ['healthy', 'expiring_soon', 'expired'].includes(serviceAccountKeyStatusRaw)
        ? serviceAccountKeyStatusRaw
        : 'healthy';
    const retryBaseDelaySeconds = clampInt(
        raw.retryBaseDelaySeconds,
        ORG_INTEGRATION_RETRY_BASE_DELAY_MIN_SECONDS,
        ORG_INTEGRATION_RETRY_BASE_DELAY_MAX_SECONDS,
        ORG_INTEGRATION_RETRY_BASE_DELAY_DEFAULT_SECONDS
    );
    const retryMaxDelaySeconds = clampInt(
        raw.retryMaxDelaySeconds,
        Math.max(retryBaseDelaySeconds, ORG_INTEGRATION_RETRY_MAX_DELAY_MIN_SECONDS),
        ORG_INTEGRATION_RETRY_MAX_DELAY_MAX_SECONDS,
        Math.max(retryBaseDelaySeconds, ORG_INTEGRATION_RETRY_MAX_DELAY_DEFAULT_SECONDS)
    );
    const baseSettings = {
        providers,
        webhookUrl: sanitizeText(raw.webhookUrl, 1024),
        webhookSecretHint: sanitizeText(raw.webhookSecretHint, 256),
        failedDeliveries: clampInt(raw.failedDeliveries, 0, 1000000, 0),
        lastSuccessfulExportAt: toIsoDateOrEmpty(raw.lastSuccessfulExportAt),
        serviceAccountKeyStatus,
        deliveryLog,
        deliveryQueue,
        deadLetterLog,
        deliverySignatureContractVersion: ORG_INTEGRATION_DELIVERY_SIGNING_CONTRACT_VERSION,
        retryEnabled: parseBoolean(raw.retryEnabled, true),
        retryBaseDelaySeconds,
        retryMaxDelaySeconds,
        retryMaxAttempts: clampInt(
            raw.retryMaxAttempts,
            ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MIN,
            ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX,
            ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_DEFAULT
        ),
        retentionPolicy,
        correlationFields,
    };
    return applyIntegrationRetentionPolicyToSettings(baseSettings, retentionPolicy);
}

function resolveIdentitySettingsFromMetadata(metadata) {
    return sanitizeIdentitySettings({
        ...DEFAULT_ORG_IDENTITY_SETTINGS,
        ...toObjectOrEmpty(metadata?.identitySettings),
    });
}

function resolveIntegrationSigningSecretsFromMetadata(metadata) {
    return sanitizeIntegrationSigningSecretMap(
        toObjectOrEmpty(metadata?.integrationSigningSecrets)
    );
}

function resolveIntegrationAuthSecretsFromMetadata(metadata) {
    return sanitizeIntegrationAuthSecretMap(
        toObjectOrEmpty(metadata?.integrationAuthSecrets)
    );
}

function resolveIntegrationSettingsFromMetadata(metadata) {
    const source = toObjectOrEmpty(metadata?.integrationSettings);
    const signingSecretByProvider = resolveIntegrationSigningSecretsFromMetadata(metadata);
    const authSecretByProvider = resolveIntegrationAuthSecretsFromMetadata(metadata);
    return sanitizeIntegrationSettings({
        ...DEFAULT_ORG_INTEGRATION_SETTINGS,
        ...source,
    }, {
        signingSecretByProvider,
        authSecretByProvider,
    });
}

function sanitizeIntegrationDeliveryWorkerLease(input) {
    const raw = toObjectOrEmpty(input);
    return {
        ownerId: sanitizeText(raw.ownerId, 120),
        token: sanitizeText(raw.token, 120),
        acquiredAt: toIsoDateOrEmpty(raw.acquiredAt),
        expiresAt: toIsoDateOrEmpty(raw.expiresAt),
    };
}

function resolveIntegrationDeliveryWorkerLeaseFromMetadata(metadata) {
    const lease = sanitizeIntegrationDeliveryWorkerLease(metadata?.[ORG_INTEGRATION_WORKER_LEASE_METADATA_KEY]);
    if (!lease.ownerId || !lease.token || !lease.expiresAt) {
        return null;
    }
    return lease;
}

function setIntegrationDeliveryWorkerLeaseInMetadata(metadata, leaseInput) {
    const safeMetadata = {
        ...toObjectOrEmpty(metadata),
    };
    const lease = sanitizeIntegrationDeliveryWorkerLease(leaseInput);
    if (lease.ownerId && lease.token && lease.expiresAt) {
        safeMetadata[ORG_INTEGRATION_WORKER_LEASE_METADATA_KEY] = lease;
        return safeMetadata;
    }
    delete safeMetadata[ORG_INTEGRATION_WORKER_LEASE_METADATA_KEY];
    return safeMetadata;
}

function hasActiveIntegrationDeliveryWorkerLease(lease, nowMs = Date.now()) {
    const safeLease = sanitizeIntegrationDeliveryWorkerLease(lease);
    if (!safeLease.ownerId || !safeLease.token) return false;
    const expiresTs = new Date(String(safeLease.expiresAt || '')).getTime();
    return Number.isFinite(expiresTs) && expiresTs > nowMs;
}

function waitMs(delayMs) {
    return new Promise((resolve) => {
        setTimeout(resolve, delayMs);
    });
}

async function acquireIntegrationDeliveryWorkerLease({
    organizationId,
    leaseOwnerId,
    leaseTtlSeconds = ORG_INTEGRATION_WORKER_LEASE_TTL_DEFAULT_SECONDS,
    maxAttempts = ORG_INTEGRATION_WORKER_LEASE_ACQUIRE_MAX_ATTEMPTS,
}) {
    const safeOrganizationId = sanitizeText(organizationId, 120);
    if (!safeOrganizationId) {
        return {
            acquired: false,
            reason: 'invalid_organization_id',
        };
    }
    const safeOwnerId = sanitizeText(leaseOwnerId, 120) || ORG_INTEGRATION_WORKER_INSTANCE_ID;
    const safeLeaseTtlSeconds = clampInt(
        parsePositiveInt(leaseTtlSeconds, ORG_INTEGRATION_WORKER_LEASE_TTL_DEFAULT_SECONDS),
        ORG_INTEGRATION_WORKER_LEASE_TTL_MIN_SECONDS,
        ORG_INTEGRATION_WORKER_LEASE_TTL_MAX_SECONDS,
        ORG_INTEGRATION_WORKER_LEASE_TTL_DEFAULT_SECONDS
    );
    const safeAttempts = clampInt(
        parsePositiveInt(maxAttempts, ORG_INTEGRATION_WORKER_LEASE_ACQUIRE_MAX_ATTEMPTS),
        1,
        10,
        ORG_INTEGRATION_WORKER_LEASE_ACQUIRE_MAX_ATTEMPTS
    );

    for (let attempt = 0; attempt < safeAttempts; attempt += 1) {
        const organization = await prisma.organization.findUnique({
            where: { id: safeOrganizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return {
                acquired: false,
                reason: 'organization_not_found',
            };
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const currentLease = resolveIntegrationDeliveryWorkerLeaseFromMetadata(metadata);
        const nowMs = Date.now();
        const hasActiveLease = hasActiveIntegrationDeliveryWorkerLease(currentLease, nowMs);
        if (hasActiveLease && currentLease.ownerId !== safeOwnerId) {
            return {
                acquired: false,
                reason: 'lease_held_by_other_worker',
                lease: currentLease,
            };
        }

        const leaseToken = (
            hasActiveLease && currentLease.ownerId === safeOwnerId
                ? sanitizeText(currentLease.token, 120)
                : ''
        ) || `lease_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
        const acquiredAt = (
            hasActiveLease && currentLease.ownerId === safeOwnerId
                ? toIsoDateOrEmpty(currentLease.acquiredAt)
                : ''
        ) || new Date(nowMs).toISOString();
        const lease = sanitizeIntegrationDeliveryWorkerLease({
            ownerId: safeOwnerId,
            token: leaseToken,
            acquiredAt,
            expiresAt: new Date(nowMs + (safeLeaseTtlSeconds * 1000)).toISOString(),
        });
        const nextMetadata = setIntegrationDeliveryWorkerLeaseInMetadata(metadata, lease);
        const updated = await prisma.organization.updateMany({
            where: {
                id: safeOrganizationId,
                updatedAt: organization.updatedAt,
            },
            data: {
                encryptedPrivateMetadata: protectAtRest(
                    safeJsonString(nextMetadata),
                    'organization_private_metadata'
                ),
            },
        });
        if ((updated?.count || 0) > 0) {
            return {
                acquired: true,
                lease,
            };
        }
    }

    return {
        acquired: false,
        reason: 'lease_conflict',
    };
}

async function releaseIntegrationDeliveryWorkerLease({
    organizationId,
    leaseOwnerId,
    leaseToken,
    maxAttempts = ORG_INTEGRATION_WORKER_LEASE_RELEASE_MAX_ATTEMPTS,
}) {
    const safeOrganizationId = sanitizeText(organizationId, 120);
    if (!safeOrganizationId) {
        return {
            released: false,
            reason: 'invalid_organization_id',
        };
    }
    const safeOwnerId = sanitizeText(leaseOwnerId, 120);
    const safeLeaseToken = sanitizeText(leaseToken, 120);
    const safeAttempts = clampInt(
        parsePositiveInt(maxAttempts, ORG_INTEGRATION_WORKER_LEASE_RELEASE_MAX_ATTEMPTS),
        1,
        10,
        ORG_INTEGRATION_WORKER_LEASE_RELEASE_MAX_ATTEMPTS
    );

    for (let attempt = 0; attempt < safeAttempts; attempt += 1) {
        const organization = await prisma.organization.findUnique({
            where: { id: safeOrganizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return {
                released: false,
                reason: 'organization_not_found',
            };
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const currentLease = resolveIntegrationDeliveryWorkerLeaseFromMetadata(metadata);
        if (!currentLease) {
            return {
                released: false,
                reason: 'missing_lease',
            };
        }
        if (safeOwnerId && currentLease.ownerId !== safeOwnerId) {
            return {
                released: false,
                reason: 'lease_owner_mismatch',
            };
        }
        if (safeLeaseToken && currentLease.token !== safeLeaseToken) {
            return {
                released: false,
                reason: 'lease_token_mismatch',
            };
        }

        const nextMetadata = setIntegrationDeliveryWorkerLeaseInMetadata(metadata, null);
        const updated = await prisma.organization.updateMany({
            where: {
                id: safeOrganizationId,
                updatedAt: organization.updatedAt,
            },
            data: {
                encryptedPrivateMetadata: protectAtRest(
                    safeJsonString(nextMetadata),
                    'organization_private_metadata'
                ),
            },
        });
        if ((updated?.count || 0) > 0) {
            return {
                released: true,
                reason: 'released',
            };
        }
    }

    return {
        released: false,
        reason: 'lease_conflict',
    };
}

async function logOrgActivity(tx, {
    organizationId,
    actorMemberId = null,
    actionType,
    targetType = null,
    targetId = null,
    metadata = null,
}) {
    const baseMetadata = toObjectOrEmpty(metadata);
    const metadataForHash = {
        ...baseMetadata,
    };
    delete metadataForHash.auditChain;
    const previousEntry = await tx.organizationActivityLog.findFirst({
        where: { organizationId },
        orderBy: [
            { createdAt: 'desc' },
            { id: 'desc' },
        ],
        select: {
            metadataJson: true,
        },
    });
    const previousChainHash = extractChainHashFromMetadata(previousEntry?.metadataJson);
    const auditChain = buildAuditChainPayload({
        organizationId,
        actorMemberId,
        actionType,
        targetType,
        targetId,
        metadata: metadataForHash,
        previousChainHash,
    });
    const mergedMetadata = {
        ...metadataForHash,
        auditChain: {
            v: 1,
            previousChainHash: auditChain.previousChainHash,
            eventHash: auditChain.eventHash,
            chainHash: auditChain.chainHash,
        },
    };
    await tx.organizationActivityLog.create({
        data: {
            organizationId,
            actorMemberId,
            actionType,
            targetType,
            targetId,
            metadataJson: safeJsonString(mergedMetadata),
        },
    });
}

async function getActiveMembership(organizationId, userId) {
    return prisma.organizationMember.findFirst({
        where: {
            organizationId,
            userId,
        },
    });
}

function isMembershipActive(membership) {
    return membership && membership.status === 'active';
}

function hasPrivilegedRole(membership) {
    return membership && PRIVILEGED_ROLES.has(String(membership.role || '').toLowerCase());
}

async function requireActiveMembership(req, res, organizationId) {
    const membership = await getActiveMembership(organizationId, req.user.user.id);
    if (!membership) {
        errorResponse(res, 404, 'Organization membership not found.', 'ORG_NOT_FOUND');
        return null;
    }
    if (!isMembershipActive(membership)) {
        errorResponse(res, 403, 'Membership is not active.', 'ORG_MEMBER_REVOKED');
        return null;
    }
    return membership;
}

async function getGroupIdsForMember(organizationId, organizationMemberId) {
    const rows = await prisma.organizationGroupMember.findMany({
        where: {
            organizationMemberId,
            group: {
                organizationId,
            },
        },
        select: { groupId: true },
    });
    return rows.map((row) => row.groupId);
}

async function resolveVaultPermissions(organizationId, vaultId, membership) {
    if (!membership || !isMembershipActive(membership)) {
        return {
            canRead: false,
            canWrite: false,
            canManage: false,
            canExport: false,
        };
    }

    if (hasPrivilegedRole(membership)) {
        return {
            canRead: true,
            canWrite: true,
            canManage: true,
            canExport: true,
        };
    }

    const groupIds = await getGroupIdsForMember(organizationId, membership.id);
    const OR = [{ subjectType: 'member', subjectId: membership.id }];
    for (const groupId of groupIds) {
        OR.push({ subjectType: 'group', subjectId: groupId });
    }

    const rows = await prisma.organizationVaultPermission.findMany({
        where: {
            vaultId,
            OR,
        },
        select: {
            canRead: true,
            canWrite: true,
            canManage: true,
            canExport: true,
        },
    });

    return combinePermissionRows(rows);
}

async function getAccessibleVaultMap(organizationId, membership, options = {}) {
    const includeArchived = Boolean(options?.includeArchived);
    if (hasPrivilegedRole(membership)) {
        const vaults = await prisma.organizationVault.findMany({
            where: {
                organizationId,
                ...(includeArchived ? {} : { status: 'active' }),
                deletedAt: null,
            },
            select: {
                id: true,
            },
        });
        const map = new Map();
        for (const vault of vaults) {
            map.set(vault.id, {
                canRead: true,
                canWrite: true,
                canManage: true,
                canExport: true,
            });
        }
        return map;
    }

    const groupIds = await getGroupIdsForMember(organizationId, membership.id);
    const OR = [{ subjectType: 'member', subjectId: membership.id }];
    for (const groupId of groupIds) {
        OR.push({ subjectType: 'group', subjectId: groupId });
    }

    const rows = await prisma.organizationVaultPermission.findMany({
        where: {
            vault: {
                organizationId,
                ...(includeArchived ? {} : { status: 'active' }),
                deletedAt: null,
            },
            OR,
        },
        select: {
            vaultId: true,
            canRead: true,
            canWrite: true,
            canManage: true,
            canExport: true,
        },
    });

    const map = new Map();
    for (const row of rows) {
        const existing = map.get(row.vaultId) || {
            canRead: false,
            canWrite: false,
            canManage: false,
            canExport: false,
        };
        map.set(row.vaultId, {
            canRead: existing.canRead || Boolean(row.canRead),
            canWrite: existing.canWrite || Boolean(row.canWrite),
            canManage: existing.canManage || Boolean(row.canManage),
            canExport: existing.canExport || Boolean(row.canExport),
        });
    }
    return map;
}

async function getPendingGrantIssuanceQueue(organizationId) {
    const activeMembers = await prisma.organizationMember.findMany({
        where: {
            organizationId,
            status: 'active',
        },
        select: {
            id: true,
            userId: true,
            role: true,
            user: {
                select: {
                    emailEncrypted: true,
                },
            },
        },
    });
    if (activeMembers.length === 0) return [];

    const memberIds = activeMembers.map((member) => member.id);
    const memberById = new Map(activeMembers.map((member) => [member.id, member]));

    const groupMembershipRows = await prisma.organizationGroupMember.findMany({
        where: {
            organizationMemberId: {
                in: memberIds,
            },
            group: {
                organizationId,
            },
        },
        select: {
            groupId: true,
            organizationMemberId: true,
        },
    });

    const membersByGroupId = new Map();
    for (const row of groupMembershipRows) {
        const list = membersByGroupId.get(row.groupId) || [];
        list.push(row.organizationMemberId);
        membersByGroupId.set(row.groupId, list);
    }

    const allGroupIds = Array.from(new Set(groupMembershipRows.map((row) => row.groupId)));
    const permissionOr = [];
    if (memberIds.length > 0) {
        permissionOr.push({
            subjectType: 'member',
            subjectId: { in: memberIds },
        });
    }
    if (allGroupIds.length > 0) {
        permissionOr.push({
            subjectType: 'group',
            subjectId: { in: allGroupIds },
        });
    }
    if (permissionOr.length === 0) return [];

    const permissionRows = await prisma.organizationVaultPermission.findMany({
        where: {
            vault: {
                organizationId,
                status: 'active',
                deletedAt: null,
            },
            OR: permissionOr,
        },
        select: {
            vaultId: true,
            subjectType: true,
            subjectId: true,
            canRead: true,
            canWrite: true,
            canManage: true,
            canExport: true,
        },
    });
    if (permissionRows.length === 0) return [];

    const effectivePermissionMap = new Map();
    for (const row of permissionRows) {
        const targetMemberIds = row.subjectType === 'member'
            ? [row.subjectId]
            : (membersByGroupId.get(row.subjectId) || []);
        for (const memberId of targetMemberIds) {
            let byVault = effectivePermissionMap.get(memberId);
            if (!byVault) {
                byVault = new Map();
                effectivePermissionMap.set(memberId, byVault);
            }
            const current = byVault.get(row.vaultId) || {
                canRead: false,
                canWrite: false,
                canManage: false,
                canExport: false,
            };
            byVault.set(row.vaultId, {
                canRead: current.canRead || Boolean(row.canRead),
                canWrite: current.canWrite || Boolean(row.canWrite),
                canManage: current.canManage || Boolean(row.canManage),
                canExport: current.canExport || Boolean(row.canExport),
            });
        }
    }

    const activeGrants = await prisma.organizationAccessGrant.findMany({
        where: {
            organizationId,
            status: 'active',
            organizationMember: {
                status: 'active',
            },
            vault: {
                status: 'active',
                deletedAt: null,
            },
        },
        select: {
            organizationMemberId: true,
            vaultId: true,
            id: true,
            grantVersion: true,
            createdAt: true,
        },
    });
    const deniedGrants = await prisma.organizationAccessGrant.findMany({
        where: {
            organizationId,
            status: 'denied',
            organizationMember: {
                status: 'active',
            },
            vault: {
                status: 'active',
                deletedAt: null,
            },
        },
        select: {
            organizationMemberId: true,
            vaultId: true,
            createdAt: true,
        },
    });

    const activeGrantPairMap = new Map();
    for (const grant of activeGrants) {
        const pair = `${grant.organizationMemberId}:${grant.vaultId}`;
        const existing = activeGrantPairMap.get(pair);
        if (!existing || new Date(existing.createdAt).getTime() < new Date(grant.createdAt).getTime()) {
            activeGrantPairMap.set(pair, grant);
        }
    }
    const deniedGrantPairMap = new Map();
    for (const grant of deniedGrants) {
        const pair = `${grant.organizationMemberId}:${grant.vaultId}`;
        const existing = deniedGrantPairMap.get(pair);
        if (!existing || new Date(existing.createdAt).getTime() < new Date(grant.createdAt).getTime()) {
            deniedGrantPairMap.set(pair, grant);
        }
    }

    const pendingRows = [];
    const pendingVaultIds = new Set();
    for (const [memberId, byVault] of effectivePermissionMap.entries()) {
        for (const [vaultId, permissions] of byVault.entries()) {
            if (!(permissions.canRead || permissions.canWrite || permissions.canManage || permissions.canExport)) {
                continue;
            }
            const pair = `${memberId}:${vaultId}`;
            if (activeGrantPairMap.has(pair)) continue;
            if (deniedGrantPairMap.has(pair)) continue;
            pendingRows.push({
                memberId,
                vaultId,
                permissions,
            });
            pendingVaultIds.add(vaultId);
        }
    }
    if (pendingRows.length === 0) return [];

    const vaults = await prisma.organizationVault.findMany({
        where: {
            organizationId,
            id: {
                in: Array.from(pendingVaultIds),
            },
            status: 'active',
            deletedAt: null,
        },
        select: {
            id: true,
            nameEncrypted: true,
            descriptionEncrypted: true,
            status: true,
            createdAt: true,
            updatedAt: true,
        },
    });
    const vaultMap = new Map(vaults.map((vault) => [vault.id, vault]));

    const queue = [];
    for (const row of pendingRows) {
        const member = memberById.get(row.memberId);
        const vault = vaultMap.get(row.vaultId);
        if (!member || !vault) continue;
        queue.push({
            memberId: member.id,
            memberRole: member.role,
            memberEmail: decryptEmail(member.user?.emailEncrypted || ''),
            vaultId: vault.id,
            vaultNameEncrypted: revealAtRest(vault.nameEncrypted, 'vault_name_encrypted'),
            vaultDescriptionEncrypted: revealAtRest(vault.descriptionEncrypted || '', 'vault_description_encrypted'),
            vaultStatus: vault.status,
            permissions: row.permissions,
            reason: 'no_active_grant',
        });
    }

    queue.sort((a, b) => {
        const emailCompare = String(a.memberEmail || '').localeCompare(String(b.memberEmail || ''));
        if (emailCompare !== 0) return emailCompare;
        return String(a.vaultId).localeCompare(String(b.vaultId));
    });
    return queue;
}

function normalizeVaultAssignmentEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const vaultId = String(entry.vaultId || '').trim();
    if (!vaultId) return null;
    return {
        vaultId,
        canRead: parseBoolean(entry.canRead, true),
        canWrite: parseBoolean(entry.canWrite, false),
        canManage: parseBoolean(entry.canManage, false),
        canExport: parseBoolean(entry.canExport, false),
    };
}

function normalizeInviteScope(input) {
    const groupIds = Array.isArray(input?.groupIds)
        ? input.groupIds
            .map((entry) => String(entry || '').trim())
            .filter(Boolean)
            .slice(0, 100)
        : [];
    const vaultAssignments = Array.isArray(input?.vaultAssignments)
        ? input.vaultAssignments
            .map(normalizeVaultAssignmentEntry)
            .filter(Boolean)
            .slice(0, 200)
        : [];
    return {
        groupIds,
        vaultAssignments,
    };
}

function summarizeInviteScope(scopeJson) {
    const parsed = normalizeInviteScope(safeJsonParse(scopeJson) || {});
    return {
        groupCount: parsed.groupIds.length,
        vaultScopeCount: parsed.vaultAssignments.length,
    };
}

async function resolveCurrentUserEmailLookupHash(userId) {
    const safeUserId = String(userId || '').trim();
    if (!safeUserId) return '';
    const user = await prisma.user.findUnique({
        where: { id: safeUserId },
        select: { emailLookupHash: true },
    });
    return String(user?.emailLookupHash || '').trim();
}

async function acceptOrganizationInviteForUser(invite, userId) {
    const parsedScope = normalizeInviteScope(safeJsonParse(invite.scopeJson) || {});
    const scopedGroupIds = Array.from(new Set(parsedScope.groupIds));
    const scopedVaultAssignments = Array.from(new Map(
        parsedScope.vaultAssignments.map((entry) => [entry.vaultId, entry])
    ).values());

    return prisma.$transaction(async (tx) => {
        const existingMembership = await tx.organizationMember.findFirst({
            where: {
                organizationId: invite.organizationId,
                userId,
            },
        });

        let membership;
        if (existingMembership) {
            membership = await tx.organizationMember.update({
                where: { id: existingMembership.id },
                data: {
                    role: invite.role,
                    status: 'active',
                    joinedAt: existingMembership.joinedAt || new Date(),
                    lastActiveAt: new Date(),
                },
            });
        } else {
            membership = await tx.organizationMember.create({
                data: {
                    organizationId: invite.organizationId,
                    userId,
                    role: invite.role,
                    status: 'active',
                    joinedAt: new Date(),
                    lastActiveAt: new Date(),
                },
            });
        }

        const [groups, vaults] = await Promise.all([
            scopedGroupIds.length > 0
                ? tx.organizationGroup.findMany({
                    where: {
                        organizationId: invite.organizationId,
                        id: { in: scopedGroupIds },
                    },
                    select: { id: true },
                })
                : Promise.resolve([]),
            scopedVaultAssignments.length > 0
                ? tx.organizationVault.findMany({
                    where: {
                        organizationId: invite.organizationId,
                        id: { in: scopedVaultAssignments.map((entry) => entry.vaultId) },
                        status: 'active',
                        deletedAt: null,
                    },
                    select: { id: true },
                })
                : Promise.resolve([]),
        ]);

        const validGroupIds = new Set(groups.map((group) => group.id));
        const validVaultIds = new Set(vaults.map((vault) => vault.id));
        const appliedGroupIds = [];
        let appliedVaultPermissionCount = 0;

        for (const groupId of scopedGroupIds) {
            if (!validGroupIds.has(groupId)) continue;
            await tx.organizationGroupMember.upsert({
                where: {
                    groupId_organizationMemberId: {
                        groupId,
                        organizationMemberId: membership.id,
                    },
                },
                create: {
                    groupId,
                    organizationMemberId: membership.id,
                },
                update: {},
            });
            appliedGroupIds.push(groupId);
        }

        for (const assignment of scopedVaultAssignments) {
            if (!validVaultIds.has(assignment.vaultId)) continue;
            if (!(assignment.canRead || assignment.canWrite || assignment.canManage || assignment.canExport)) continue;
            await tx.organizationVaultPermission.upsert({
                where: {
                    vaultId_subjectType_subjectId: {
                        vaultId: assignment.vaultId,
                        subjectType: 'member',
                        subjectId: membership.id,
                    },
                },
                create: {
                    vaultId: assignment.vaultId,
                    subjectType: 'member',
                    subjectId: membership.id,
                    canRead: assignment.canRead,
                    canWrite: assignment.canWrite,
                    canManage: assignment.canManage,
                    canExport: assignment.canExport,
                },
                update: {
                    canRead: assignment.canRead,
                    canWrite: assignment.canWrite,
                    canManage: assignment.canManage,
                    canExport: assignment.canExport,
                },
            });
            await logOrgActivity(tx, {
                organizationId: invite.organizationId,
                actorMemberId: membership.id,
                actionType: 'grant_issuance_queued',
                targetType: 'organization_member',
                targetId: membership.id,
                metadata: {
                    inviteId: invite.id,
                    vaultId: assignment.vaultId,
                    reason: 'invite_scope_accept',
                    permissions: {
                        canRead: assignment.canRead,
                        canWrite: assignment.canWrite,
                        canManage: assignment.canManage,
                        canExport: assignment.canExport,
                    },
                },
            });
            appliedVaultPermissionCount += 1;
        }

        await tx.organizationInvite.update({
            where: { id: invite.id },
            data: {
                status: 'accepted',
                acceptedAt: new Date(),
                acceptedByUserId: userId,
            },
        });

        await logOrgActivity(tx, {
            organizationId: invite.organizationId,
            actorMemberId: membership.id,
            actionType: 'invite_accepted',
            targetType: 'organization_invite',
            targetId: invite.id,
            metadata: {
                role: membership.role,
                appliedGroupIds,
                appliedVaultPermissionCount,
            },
        });

        const inviterMembership = invite.createdByMemberId
            ? await tx.organizationMember.findUnique({
                where: {
                    id: invite.createdByMemberId,
                },
                select: {
                    userId: true,
                },
            })
            : null;
        if (inviterMembership?.userId && inviterMembership.userId !== userId) {
            const [organization, acceptedByUser] = await Promise.all([
                tx.organization.findUnique({
                    where: { id: invite.organizationId },
                    select: {
                        name: true,
                    },
                }),
                tx.user.findUnique({
                    where: { id: userId },
                    select: {
                        emailEncrypted: true,
                    },
                }),
            ]);
            const organizationName = sanitizeText(
                revealAtRest(organization?.name || '', 'organization_name'),
                140
            ) || 'organization';
            const acceptedByEmail = sanitizeText(
                decryptEmail(acceptedByUser?.emailEncrypted || ''),
                120
            ) || 'member';
            await createUserNotification({
                prismaClient: tx,
                userId: inviterMembership.userId,
                category: 'share',
                type: 'organization_invite_accepted',
                title: 'Organization invite accepted',
                message: `${acceptedByEmail} accepted your invite to ${organizationName}.`,
                severity: 'success',
                entityType: 'organization_invite',
                entityId: invite.id,
                payload: {
                    route: '/dashboard/organization?tab=members',
                    organizationId: invite.organizationId,
                    inviteId: invite.id,
                    organizationName,
                    acceptedByEmail,
                    role: membership.role,
                },
            });
        }

        return {
            membership,
            appliedGroupIds,
            appliedVaultPermissionCount,
        };
    });
}

function handleOrgRouteError(res, error) {
    if (error?.expose && Number.isFinite(error?.statusCode)) {
        return errorResponse(
            res,
            Number(error.statusCode),
            String(error?.message || 'Request failed.'),
            String(error?.code || 'ORG_REQUEST_FAILED')
        );
    }
    const prismaCode = String(error?.code || '').trim();
    if (prismaCode === 'P2002') {
        return errorResponse(res, 409, 'Conflict with existing organization resource.', 'ORG_CONFLICT');
    }
    if (prismaCode === 'P2021') {
        return errorResponse(
            res,
            503,
            'Organization schema is not initialized. Apply Organization DB schema before using /api/orgs.',
            'ORG_SCHEMA_NOT_READY'
        );
    }
    console.error(`[orgs] ${error?.message || error}`);
    return errorResponse(res, 500, 'Server error', 'ORG_INTERNAL_ERROR');
}

router.get('/', auth, async (req, res) => {
    try {
        const memberships = await prisma.organizationMember.findMany({
            where: {
                userId: req.user.user.id,
                status: 'active',
            },
            orderBy: {
                createdAt: 'desc',
            },
            include: {
                organization: {
                    select: {
                        id: true,
                        name: true,
                        slug: true,
                        status: true,
                        encryptedPrivateMetadata: true,
                        createdAt: true,
                        updatedAt: true,
                    },
                },
            },
        });

        return res.json({
            organizations: memberships.map((membership) => {
                const orgRow = membership.organization || {};
                const metadata = parseOrganizationPrivateMetadata(orgRow.encryptedPrivateMetadata);
                const adminContext = resolveMembershipAdminCapabilitiesFromMetadata(membership, metadata);
                const {
                    encryptedPrivateMetadata: _encryptedPrivateMetadata,
                    ...safeOrganization
                } = orgRow;
                return {
                    ...safeOrganization,
                    name: revealAtRest(orgRow.name || '', 'organization_name'),
                    role: membership.role,
                    memberId: membership.id,
                    memberStatus: membership.status,
                    delegatedPersonas: adminContext.delegatedPersonas,
                    adminCapabilities: Array.from(adminContext.capabilities).sort(),
                    adminCapabilitySources: adminContext.capabilitySources,
                };
            }),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/', auth, async (req, res) => {
    const name = String(req.body?.name || '').trim();
    const slugInput = String(req.body?.slug || '').trim();
    const slug = slugInput || slugify(name);
    const encryptedOrgMetadata = String(req.body?.encryptedOrgMetadata || '').trim();
    const ownerBootstrapGrantPackage = String(req.body?.ownerBootstrapGrantPackage || '').trim();
    const defaultVaultBootstrap = req.body?.defaultVaultBootstrap || {};
    const vaultNameEncrypted = String(defaultVaultBootstrap?.nameEncrypted || '').trim();
    const vaultDescriptionEncrypted = String(defaultVaultBootstrap?.descriptionEncrypted || '').trim();
    const vaultGrantCiphertext = String(defaultVaultBootstrap?.grantCiphertext || '').trim();
    const vaultGrantVersion = parsePositiveInt(defaultVaultBootstrap?.grantVersion, 1);
    const ownerPublicKeyBootstrap = toObjectOrEmpty(req.body?.ownerPublicKeyBootstrap);
    const ownerPublicKey = String(ownerPublicKeyBootstrap.publicKey || '').trim();
    const ownerPublicKeyFingerprint = sanitizeText(ownerPublicKeyBootstrap.fingerprint, 256);
    const ownerPublicKeyPurpose = sanitizeOrganizationKeyPurpose(ownerPublicKeyBootstrap.keyPurpose, 'encryption');
    const ownerPublicKeySignature = String(ownerPublicKeyBootstrap.signature || '').trim();

    if (!name || name.length > 120) {
        return errorResponse(res, 400, 'Organization name is required and must be <= 120 chars.', 'ORG_VALIDATION_FAILED');
    }
    if (!slug || !isValidSlug(slug) || slug.length < 3) {
        return errorResponse(res, 400, 'slug must be lowercase kebab-case with minimum 3 chars.', 'ORG_VALIDATION_FAILED');
    }
    if (!encryptedOrgMetadata || !isBase64(encryptedOrgMetadata)) {
        return errorResponse(res, 400, 'encryptedOrgMetadata must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }
    if (!ownerBootstrapGrantPackage || !isBase64(ownerBootstrapGrantPackage)) {
        return errorResponse(res, 400, 'ownerBootstrapGrantPackage must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }
    if (!vaultNameEncrypted || !isBase64(vaultNameEncrypted)) {
        return errorResponse(res, 400, 'defaultVaultBootstrap.nameEncrypted must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }
    if (vaultDescriptionEncrypted && !isBase64(vaultDescriptionEncrypted)) {
        return errorResponse(res, 400, 'defaultVaultBootstrap.descriptionEncrypted must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }
    if (!vaultGrantCiphertext || !isBase64(vaultGrantCiphertext)) {
        return errorResponse(res, 400, 'defaultVaultBootstrap.grantCiphertext must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }
    if (ownerPublicKey && !isBase64(ownerPublicKey)) {
        return errorResponse(res, 400, 'ownerPublicKeyBootstrap.publicKey must be base64 encoded when provided.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const result = await prisma.$transaction(async (tx) => {
            const createdAtIso = new Date().toISOString();
            const organization = await tx.organization.create({
                data: {
                    name: protectAtRest(name, 'organization_name'),
                    slug,
                    status: 'active',
                    createdByUserId: req.user.user.id,
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString({
                            encryptedOrgMetadata,
                            keyHierarchy: resolveOrganizationKeyHierarchyFromMetadata({}, { nowIso: createdAtIso }),
                        }),
                        'organization_private_metadata'
                    ),
                },
            });

            const ownerMember = await tx.organizationMember.create({
                data: {
                    organizationId: organization.id,
                    userId: req.user.user.id,
                    role: 'owner',
                    status: 'active',
                    joinedAt: new Date(),
                    lastActiveAt: new Date(),
                },
            });

            const defaultVault = await tx.organizationVault.create({
                data: {
                    organizationId: organization.id,
                    nameEncrypted: protectAtRest(vaultNameEncrypted, 'vault_name_encrypted'),
                    descriptionEncrypted: vaultDescriptionEncrypted
                        ? protectAtRest(vaultDescriptionEncrypted, 'vault_description_encrypted')
                        : null,
                    status: 'active',
                    createdByMemberId: ownerMember.id,
                },
            });

            const nextMetadata = {
                encryptedOrgMetadata,
                keyHierarchy: buildBootstrapOrganizationKeyHierarchy({
                    ownerBootstrapGrantPackage,
                    defaultVaultGrantCiphertext: vaultGrantCiphertext,
                    defaultVaultId: defaultVault.id,
                    createdAt: createdAtIso,
                }),
            };
            let ownerRootAnchoring = null;
            if (ownerPublicKey) {
                const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(nextMetadata, { nowIso: createdAtIso });
                const registration = registerMemberPublicKeyInTransparency(transparencyState, {
                    memberId: ownerMember.id,
                    actorMemberId: ownerMember.id,
                    keyPurpose: ownerPublicKeyPurpose,
                    publicKey: ownerPublicKey,
                    fingerprint: ownerPublicKeyFingerprint,
                    signature: ownerPublicKeySignature,
                    reason: 'organization_bootstrap',
                    nowIso: createdAtIso,
                });
                if (!registration.ok) {
                    throw createOrgValidationError(
                        `owner public key bootstrap failed: ${registration.error}`,
                        'ORG_VALIDATION_FAILED',
                        400
                    );
                }
                Object.assign(
                    nextMetadata,
                    upsertOrganizationKeyTransparencyInMetadata(nextMetadata, registration.state)
                );
                const rootContractState = resolveKeyTransparencyRootContractFromMetadata(nextMetadata, {
                    nowIso: createdAtIso,
                    fallbackRootHash: sanitizeText(registration.state?.rootHash, 256),
                });
                const rootAnchoring = appendKeyTransparencyRootAnchor(rootContractState, {
                    rootHash: sanitizeText(registration.state?.rootHash, 256),
                    source: 'organization_bootstrap_key_register',
                    memberId: ownerMember.id,
                    actorMemberId: ownerMember.id,
                    keyPurpose: ownerPublicKeyPurpose,
                    reason: 'organization_bootstrap',
                    logLength: Array.isArray(registration.state?.log) ? registration.state.log.length : 0,
                    nowIso: createdAtIso,
                });
                if (!rootAnchoring.ok) {
                    throw createOrgValidationError(
                        `owner public key root anchor failed: ${rootAnchoring.error}`,
                        'ORG_VALIDATION_FAILED',
                        400
                    );
                }
                Object.assign(
                    nextMetadata,
                    upsertKeyTransparencyRootContractInMetadata(nextMetadata, rootAnchoring.contract)
                );
                ownerRootAnchoring = rootAnchoring;
            }
            await tx.organization.update({
                where: { id: organization.id },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            await tx.organizationAccessGrant.create({
                data: {
                    organizationId: organization.id,
                    vaultId: defaultVault.id,
                    organizationMemberId: ownerMember.id,
                    grantVersion: vaultGrantVersion,
                    grantCiphertext: protectAtRest(vaultGrantCiphertext, 'access_grant_ciphertext'),
                    status: 'active',
                },
            });

            await tx.organizationPolicy.create({
                data: {
                    organizationId: organization.id,
                    requireMfa: true,
                    requireAdminPasskey: false,
                    requireStepUpForExport: true,
                    restrictExternalSharing: false,
                    restrictQuickUnlock: true,
                    sessionTimeoutMinutes: 30,
                    requireDeviceApproval: false,
                    updatedByMemberId: ownerMember.id,
                },
            });

            await logOrgActivity(tx, {
                organizationId: organization.id,
                actorMemberId: ownerMember.id,
                actionType: 'organization_created',
                targetType: 'organization',
                targetId: organization.id,
                metadata: {
                    slug: organization.slug,
                    defaultVaultId: defaultVault.id,
                    ownerPublicKeyBootstrapped: Boolean(ownerPublicKey),
                    ownerPublicKeyPurpose: ownerPublicKey ? ownerPublicKeyPurpose : '',
                },
            });

            return {
                organization,
                ownerMember,
                defaultVault,
                ownerRootAnchoring,
            };
        });

        await mirrorOrganizationRootAnchorToExternalStore(
            result.organization.id,
            result.ownerRootAnchoring,
            {
                nowIso: result.ownerRootAnchoring?.anchor?.createdAt,
            }
        );

        return res.status(201).json({
            organizationId: result.organization.id,
            ownerMemberId: result.ownerMember.id,
            defaultVaultId: result.defaultVault.id,
            status: result.organization.status,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.delete('/:orgId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (String(actorMembership.role || '').toLowerCase() !== 'owner') {
            return errorResponse(res, 403, 'Organization delete requires owner role.', 'ORG_FORBIDDEN');
        }

        const existing = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: { id: true, name: true },
        });
        if (!existing) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        await prisma.organization.delete({
            where: { id: organizationId },
        });

        return res.json({
            organizationId,
            status: 'deleted',
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/members', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!INVITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Members listing requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        const [members, activeGrantCounts] = await Promise.all([
            prisma.organizationMember.findMany({
                where: {
                    organizationId,
                },
                orderBy: {
                    createdAt: 'desc',
                },
                select: {
                    id: true,
                    userId: true,
                    role: true,
                    status: true,
                    joinedAt: true,
                    lastActiveAt: true,
                    createdAt: true,
                    updatedAt: true,
                    user: {
                        select: {
                            emailEncrypted: true,
                        },
                    },
                    _count: {
                        select: {
                            groupMemberships: true,
                        },
                    },
                },
            }),
            prisma.organizationAccessGrant.groupBy({
                by: ['organizationMemberId'],
                where: {
                    organizationId,
                    status: 'active',
                },
                _count: {
                    _all: true,
                },
            }),
        ]);

        const activeGrantCountMap = new Map();
        for (const row of activeGrantCounts) {
            activeGrantCountMap.set(row.organizationMemberId, row._count._all);
        }

        const stats = {
            total: members.length,
            active: 0,
            pending: 0,
            suspended: 0,
            removed: 0,
        };

        const rows = members.map((row) => {
            const status = String(row.status || '').toLowerCase();
            if (status === 'active') stats.active += 1;
            else if (status === 'pending') stats.pending += 1;
            else if (status === 'suspended') stats.suspended += 1;
            else if (status === 'removed') stats.removed += 1;

            return {
                id: row.id,
                userId: row.userId,
                email: decryptEmail(row.user?.emailEncrypted || ''),
                role: row.role,
                status: row.status,
                joinedAt: row.joinedAt,
                lastActiveAt: row.lastActiveAt,
                groupCount: row._count.groupMemberships,
                activeGrantCount: Number(activeGrantCountMap.get(row.id) || 0),
                createdAt: row.createdAt,
                updatedAt: row.updatedAt,
            };
        });

        return res.json({
            members: rows,
            stats,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/roles/matrix', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const actorRole = normalizeRole(actorMembership.role) || 'member';
        return res.json({
            actorRole,
            roles: Array.from(ORG_ROLES).map((role) => ({
                role,
                canAssign: Array.from(ROLE_ASSIGNMENT_POLICY[role] || []),
                capabilities: Array.from(ROLE_CAPABILITY_MATRIX[role] || []),
            })),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/members/:memberId/role', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const memberId = String(req.params.memberId || '').trim();
    const nextRole = normalizeRole(req.body?.role);
    if (!organizationId || !memberId) {
        return errorResponse(res, 400, 'orgId and memberId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!nextRole) {
        return errorResponse(res, 400, 'role must be one of owner/admin/manager/member/guest/auditor.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!INVITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Role update requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        if (!canAssignRole(actorMembership.role, nextRole)) {
            return errorResponse(res, 403, 'Requested role assignment is not allowed for current actor role.', 'ORG_FORBIDDEN');
        }

        const targetMembership = await prisma.organizationMember.findFirst({
            where: {
                id: memberId,
                organizationId,
                status: {
                    in: ['active', 'pending', 'suspended'],
                },
            },
            select: {
                id: true,
                role: true,
                status: true,
                userId: true,
                updatedAt: true,
                user: {
                    select: {
                        emailEncrypted: true,
                    },
                },
            },
        });
        if (!targetMembership) {
            return errorResponse(res, 404, 'Target member not found.', 'ORG_NOT_FOUND');
        }
        if (targetMembership.id === actorMembership.id && targetMembership.role !== nextRole) {
            return errorResponse(res, 409, 'Self role change is blocked. Use another owner/admin account.', 'ORG_ROLE_SELF_CHANGE_BLOCKED');
        }
        if (targetMembership.role === 'owner' && actorMembership.role !== 'owner') {
            return errorResponse(res, 403, 'Only owner can modify owner role members.', 'ORG_FORBIDDEN');
        }
        if (targetMembership.role === nextRole) {
            return res.json({
                memberId: targetMembership.id,
                role: targetMembership.role,
                status: targetMembership.status,
                updatedAt: targetMembership.updatedAt,
            });
        }

        const updated = await prisma.$transaction(async (tx) => {
            if (targetMembership.role === 'owner' && nextRole !== 'owner') {
                const ownerCount = await tx.organizationMember.count({
                    where: {
                        organizationId,
                        role: 'owner',
                        status: 'active',
                    },
                });
                if (ownerCount <= 1) {
                    const conflictError = new Error('Cannot remove last active owner.');
                    conflictError.code = 'ORG_LAST_OWNER';
                    throw conflictError;
                }
            }

            const row = await tx.organizationMember.update({
                where: {
                    id: targetMembership.id,
                },
                data: {
                    role: nextRole,
                    lastActiveAt: new Date(),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'member_role_updated',
                targetType: 'organization_member',
                targetId: row.id,
                metadata: {
                    previousRole: targetMembership.role,
                    nextRole: row.role,
                    targetEmail: decryptEmail(targetMembership.user?.emailEncrypted || ''),
                },
            });

            return row;
        });

        return res.json({
            memberId: updated.id,
            role: updated.role,
            status: updated.status,
            updatedAt: updated.updatedAt,
        });
    } catch (error) {
        if (error?.code === 'ORG_LAST_OWNER') {
            return errorResponse(res, 409, 'At least one active owner is required.', 'ORG_LAST_OWNER');
        }
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/members/:memberId/status', auth, requireStepUp('org_member_status_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const memberId = String(req.params.memberId || '').trim();
    const nextStatusRaw = String(req.body?.status || '').trim().toLowerCase();
    const nextStatus = (nextStatusRaw === 'active' || nextStatusRaw === 'suspended')
        ? nextStatusRaw
        : '';
    if (!organizationId || !memberId) {
        return errorResponse(res, 400, 'orgId and memberId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!nextStatus) {
        return errorResponse(res, 400, 'status must be one of active/suspended.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!INVITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Member status update requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        const targetMembership = await prisma.organizationMember.findFirst({
            where: {
                id: memberId,
                organizationId,
                status: {
                    in: ['active', 'pending', 'suspended'],
                },
            },
            select: {
                id: true,
                role: true,
                status: true,
                userId: true,
                user: {
                    select: {
                        emailEncrypted: true,
                    },
                },
            },
        });
        if (!targetMembership) {
            return errorResponse(res, 404, 'Target member not found.', 'ORG_NOT_FOUND');
        }
        if (targetMembership.id === actorMembership.id) {
            return errorResponse(res, 409, 'Self status update is blocked. Use another owner/admin account.', 'ORG_STATUS_SELF_CHANGE_BLOCKED');
        }
        if (targetMembership.role === 'owner' && actorMembership.role !== 'owner') {
            return errorResponse(res, 403, 'Only owner can change owner member status.', 'ORG_FORBIDDEN');
        }
        if (targetMembership.status === 'removed') {
            return errorResponse(res, 409, 'Removed member status cannot be changed.', 'ORG_VALIDATION_FAILED');
        }

        const currentStatus = String(targetMembership.status || '').toLowerCase();
        if (currentStatus === nextStatus) {
            return res.json({
                memberId: targetMembership.id,
                status: currentStatus,
                revokedOrgSessionCount: 0,
                revokedUserSessionCount: 0,
            });
        }

        const result = await prisma.$transaction(async (tx) => {
            if (targetMembership.role === 'owner' && currentStatus === 'active' && nextStatus !== 'active') {
                const ownerCount = await tx.organizationMember.count({
                    where: {
                        organizationId,
                        role: 'owner',
                        status: 'active',
                    },
                });
                if (ownerCount <= 1) {
                    const conflictError = new Error('Cannot suspend last active owner.');
                    conflictError.code = 'ORG_LAST_OWNER';
                    throw conflictError;
                }
            }

            const revokedOrgSessions = nextStatus === 'suspended'
                ? await tx.organizationSession.updateMany({
                    where: {
                        organizationId,
                        organizationMemberId: targetMembership.id,
                        status: 'active',
                    },
                    data: {
                        status: 'revoked',
                        revokedAt: new Date(),
                    },
                })
                : { count: 0 };

            const revokedUserSessions = nextStatus === 'suspended'
                ? await tx.userSession.updateMany({
                    where: {
                        userId: targetMembership.userId,
                        revokedAt: null,
                        expiresAt: {
                            gt: new Date(),
                        },
                    },
                    data: {
                        revokedAt: new Date(),
                    },
                })
                : { count: 0 };

            const updated = await tx.organizationMember.update({
                where: {
                    id: targetMembership.id,
                },
                data: {
                    status: nextStatus,
                    lastActiveAt: new Date(),
                },
            });

            const actionType = nextStatus === 'suspended'
                ? 'member_suspended'
                : 'member_reactivated';
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType,
                targetType: 'organization_member',
                targetId: updated.id,
                metadata: {
                    previousStatus: currentStatus,
                    nextStatus,
                    targetEmail: decryptEmail(targetMembership.user?.emailEncrypted || ''),
                    revokedOrgSessionCount: revokedOrgSessions.count,
                    revokedUserSessionCount: revokedUserSessions.count,
                },
            });

            return {
                memberId: updated.id,
                status: updated.status,
                revokedOrgSessionCount: revokedOrgSessions.count,
                revokedUserSessionCount: revokedUserSessions.count,
            };
        });

        return res.json(result);
    } catch (error) {
        if (error?.code === 'ORG_LAST_OWNER') {
            return errorResponse(res, 409, 'At least one active owner is required.', 'ORG_LAST_OWNER');
        }
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/groups', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageGroups(actorMembership)) {
            return errorResponse(res, 403, 'Group visibility requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        const groups = await prisma.organizationGroup.findMany({
            where: {
                organizationId,
            },
            orderBy: {
                createdAt: 'desc',
            },
            select: {
                id: true,
                name: true,
                description: true,
                createdAt: true,
                updatedAt: true,
                members: {
                    select: {
                        organizationMember: {
                            select: {
                                id: true,
                                userId: true,
                                role: true,
                                status: true,
                                user: {
                                    select: {
                                        emailEncrypted: true,
                                    },
                                },
                            },
                        },
                    },
                },
            },
        });

        return res.json({
            groups: groups.map((group) => ({
                id: group.id,
                name: revealAtRest(group.name, 'group_name'),
                description: revealAtRest(group.description || '', 'group_description'),
                memberCount: group.members.length,
                members: group.members.map((entry) => ({
                    memberId: entry.organizationMember.id,
                    userId: entry.organizationMember.userId,
                    role: entry.organizationMember.role,
                    status: entry.organizationMember.status,
                    email: decryptEmail(entry.organizationMember.user?.emailEncrypted || ''),
                })),
                createdAt: group.createdAt,
                updatedAt: group.updatedAt,
            })),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/groups', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();

    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    if (!name || name.length > 120) {
        return errorResponse(res, 400, 'Group name is required and must be <= 120 chars.', 'ORG_VALIDATION_FAILED');
    }
    if (description.length > 500) {
        return errorResponse(res, 400, 'Group description must be <= 500 chars.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageGroups(actorMembership)) {
            return errorResponse(res, 403, 'Group create action is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const created = await prisma.$transaction(async (tx) => {
            const group = await tx.organizationGroup.create({
                data: {
                    organizationId,
                    name: protectAtRest(name, 'group_name'),
                    description: description ? protectAtRest(description, 'group_description') : null,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'group_created',
                targetType: 'organization_group',
                targetId: group.id,
                metadata: {
                    name,
                },
            });

            return group;
        });

        return res.status(201).json({
            id: created.id,
            name: revealAtRest(created.name, 'group_name'),
            description: revealAtRest(created.description || '', 'group_description'),
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/groups/:groupId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const groupId = String(req.params.groupId || '').trim();
    const hasName = typeof req.body?.name !== 'undefined';
    const hasDescription = typeof req.body?.description !== 'undefined';
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim();

    if (!organizationId || !groupId) {
        return errorResponse(res, 400, 'orgId and groupId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!hasName && !hasDescription) {
        return errorResponse(res, 400, 'At least one updatable field is required.', 'ORG_VALIDATION_FAILED');
    }
    if (hasName && (!name || name.length > 120)) {
        return errorResponse(res, 400, 'Group name must be between 1 and 120 chars.', 'ORG_VALIDATION_FAILED');
    }
    if (hasDescription && description.length > 500) {
        return errorResponse(res, 400, 'Group description must be <= 500 chars.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageGroups(actorMembership)) {
            return errorResponse(res, 403, 'Group update action is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const group = await prisma.organizationGroup.findFirst({
            where: {
                id: groupId,
                organizationId,
            },
            select: {
                id: true,
                name: true,
                description: true,
            },
        });
        if (!group) {
            return errorResponse(res, 404, 'Group not found.', 'ORG_NOT_FOUND');
        }

        const updated = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationGroup.update({
                where: { id: group.id },
                data: {
                    ...(hasName ? { name: protectAtRest(name, 'group_name') } : {}),
                    ...(hasDescription
                        ? { description: description ? protectAtRest(description, 'group_description') : null }
                        : {}),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'group_updated',
                targetType: 'organization_group',
                targetId: row.id,
                metadata: {
                    previousName: revealAtRest(group.name, 'group_name'),
                    nextName: revealAtRest(row.name, 'group_name'),
                },
            });

            return row;
        });

        return res.json({
            id: updated.id,
            name: revealAtRest(updated.name, 'group_name'),
            description: revealAtRest(updated.description || '', 'group_description'),
            updatedAt: updated.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.delete('/:orgId/groups/:groupId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const groupId = String(req.params.groupId || '').trim();
    if (!organizationId || !groupId) {
        return errorResponse(res, 400, 'orgId and groupId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageGroups(actorMembership)) {
            return errorResponse(res, 403, 'Group delete action is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const group = await prisma.organizationGroup.findFirst({
            where: {
                id: groupId,
                organizationId,
            },
            include: {
                _count: {
                    select: {
                        members: true,
                    },
                },
            },
        });
        if (!group) {
            return errorResponse(res, 404, 'Group not found.', 'ORG_NOT_FOUND');
        }

        await prisma.$transaction(async (tx) => {
            await tx.organizationGroup.delete({
                where: { id: group.id },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'group_deleted',
                targetType: 'organization_group',
                targetId: group.id,
                metadata: {
                    name: revealAtRest(group.name, 'group_name'),
                    removedMemberCount: group._count.members,
                },
            });
        });

        return res.json({
            id: group.id,
            status: 'deleted',
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/groups/:groupId/members', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const groupId = String(req.params.groupId || '').trim();
    const memberId = String(req.body?.memberId || '').trim();
    if (!organizationId || !groupId || !memberId) {
        return errorResponse(res, 400, 'orgId, groupId, and memberId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageGroups(actorMembership)) {
            return errorResponse(res, 403, 'Group member assignment is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const [group, targetMember] = await Promise.all([
            prisma.organizationGroup.findFirst({
                where: {
                    id: groupId,
                    organizationId,
                },
                select: {
                    id: true,
                    name: true,
                },
            }),
            prisma.organizationMember.findFirst({
                where: {
                    id: memberId,
                    organizationId,
                    status: 'active',
                },
                select: {
                    id: true,
                    role: true,
                },
            }),
        ]);

        if (!group) {
            return errorResponse(res, 404, 'Group not found.', 'ORG_NOT_FOUND');
        }
        if (!targetMember) {
            return errorResponse(res, 404, 'Target member not found or not active.', 'ORG_NOT_FOUND');
        }

        await prisma.$transaction(async (tx) => {
            await tx.organizationGroupMember.create({
                data: {
                    groupId: group.id,
                    organizationMemberId: targetMember.id,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'group_member_added',
                targetType: 'organization_group',
                targetId: group.id,
                metadata: {
                    memberId: targetMember.id,
                    groupName: revealAtRest(group.name, 'group_name'),
                },
            });
        });

        return res.status(201).json({
            groupId: group.id,
            memberId: targetMember.id,
            status: 'assigned',
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.delete('/:orgId/groups/:groupId/members/:memberId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const groupId = String(req.params.groupId || '').trim();
    const memberId = String(req.params.memberId || '').trim();
    if (!organizationId || !groupId || !memberId) {
        return errorResponse(res, 400, 'orgId, groupId, and memberId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageGroups(actorMembership)) {
            return errorResponse(res, 403, 'Group member removal is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const group = await prisma.organizationGroup.findFirst({
            where: {
                id: groupId,
                organizationId,
            },
            select: {
                id: true,
                name: true,
            },
        });
        if (!group) {
            return errorResponse(res, 404, 'Group not found.', 'ORG_NOT_FOUND');
        }

        const removed = await prisma.organizationGroupMember.deleteMany({
            where: {
                groupId: group.id,
                organizationMemberId: memberId,
            },
        });
        if (removed.count < 1) {
            return errorResponse(res, 404, 'Group membership mapping not found.', 'ORG_NOT_FOUND');
        }

        await prisma.organizationActivityLog.create({
            data: {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'group_member_removed',
                targetType: 'organization_group',
                targetId: group.id,
                metadataJson: safeJsonString({
                    memberId,
                    groupName: revealAtRest(group.name, 'group_name'),
                }),
            },
        });

        return res.json({
            groupId: group.id,
            memberId,
            status: 'removed',
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/settings/identity', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canReadIdentity = AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())
            || hasMembershipAdminCapability(actorMembership, metadata, 'identity_read');
        if (!canReadIdentity) {
            return errorResponse(res, 403, 'Identity settings access requires delegated identity scope.', 'ORG_FORBIDDEN');
        }
        const settings = resolveIdentitySettingsFromMetadata(metadata);
        return res.json({
            organizationId: organization.id,
            settings,
            scimProviderCatalog: ORG_SCIM_PROVIDER_PRESETS,
            updatedAt: organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/settings/identity', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canWriteIdentity = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, existingMetadata, 'identity_write');
        if (!canWriteIdentity) {
            return errorResponse(res, 403, 'Identity settings update requires delegated identity-write scope.', 'ORG_FORBIDDEN');
        }
        const previousSettings = resolveIdentitySettingsFromMetadata(existingMetadata);
        const nextSettings = sanitizeIdentitySettings(req.body?.settings || req.body);
        const identityValidationErrors = collectIdentitySettingsValidationErrors(nextSettings);
        if (identityValidationErrors.length > 0) {
            return res.status(400).json({
                error: 'Identity settings payload is invalid.',
                code: 'ORG_VALIDATION_FAILED',
                details: identityValidationErrors,
            });
        }
        const nextMetadata = {
            ...existingMetadata,
            identitySettings: nextSettings,
        };

        const saved = await prisma.$transaction(async (tx) => {
            const updated = await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
                select: {
                    updatedAt: true,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'identity_settings_updated',
                targetType: 'organization_identity_settings',
                targetId: organizationId,
                metadata: {
                    ssoEnabled: nextSettings.ssoEnabled,
                    ssoProtocol: nextSettings.ssoProtocol,
                    scimEnabled: nextSettings.scimEnabled,
                    scimProviderPreset: nextSettings.scimProviderPreset,
                    scimAttributeMappingKeys: ORG_SCIM_ATTRIBUTE_MAPPING_KEYS.filter((key) => Boolean(nextSettings.scimAttributeMapping?.[key])).length,
                    verifiedDomainCount: nextSettings.verifiedDomains.length,
                    breakGlassAccountCount: nextSettings.breakGlassAccounts.length,
                },
            });

            const changedSignals = [];
            const scimMappingChanged = !areScimAttributeMappingsEqual(
                previousSettings.scimAttributeMapping,
                nextSettings.scimAttributeMapping
            );
            if (previousSettings.ssoEnabled !== nextSettings.ssoEnabled || previousSettings.ssoProtocol !== nextSettings.ssoProtocol) {
                changedSignals.push('sso');
            }
            if (
                previousSettings.scimEnabled !== nextSettings.scimEnabled
                || previousSettings.scimBaseUrl !== nextSettings.scimBaseUrl
                || previousSettings.scimProviderPreset !== nextSettings.scimProviderPreset
                || scimMappingChanged
            ) {
                changedSignals.push('scim');
            }
            if (previousSettings.verifiedDomains.length !== nextSettings.verifiedDomains.length) {
                changedSignals.push('domain');
            }
            if (changedSignals.length > 0) {
                await logOrgActivity(tx, {
                    organizationId,
                    actorMemberId: actorMembership.id,
                    actionType: 'identity_provisioning_config_updated',
                    targetType: 'organization_identity',
                    targetId: organizationId,
                    metadata: {
                        provider: changedSignals.includes('scim')
                            ? 'scim'
                            : changedSignals.includes('sso')
                                ? 'sso'
                                : 'identity',
                        status: 'success',
                        summary: 'Identity provisioning configuration updated.',
                        details: `changed:${changedSignals.join(',')}`,
                        changedSignals,
                        ssoEnabled: nextSettings.ssoEnabled,
                        scimEnabled: nextSettings.scimEnabled,
                        scimProviderPreset: nextSettings.scimProviderPreset,
                        verifiedDomainCount: nextSettings.verifiedDomains.length,
                    },
                });
            }

            return updated;
        });

        return res.json({
            organizationId,
            settings: nextSettings,
            scimProviderCatalog: ORG_SCIM_PROVIDER_PRESETS,
            updatedAt: saved.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/settings/integrations', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canReadIntegrations = AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())
            || hasMembershipAdminCapability(actorMembership, metadata, 'integration_read');
        if (!canReadIntegrations) {
            return errorResponse(res, 403, 'Integration settings access requires delegated integration-read scope.', 'ORG_FORBIDDEN');
        }
        const settings = resolveIntegrationSettingsFromMetadata(metadata);
        const providerCatalog = buildIntegrationProviderCatalog();
        const providerObservability = buildIntegrationProviderObservability(settings, Date.now());
        return res.json({
            organizationId: organization.id,
            settings,
            providerCatalog,
            providerObservability,
            retentionSummary: buildIntegrationRetentionSummary(settings, Date.now()),
            updatedAt: organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/settings/integrations/providers/:provider/onboarding-contract', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    const providerKey = normalizeIntegrationProviderKey(req.params.provider);
    if (!providerKey) {
        return errorResponse(res, 400, 'Unsupported integration provider.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canReadIntegrations = AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())
            || hasMembershipAdminCapability(actorMembership, metadata, 'integration_read');
        if (!canReadIntegrations) {
            return errorResponse(res, 403, 'Integration settings access requires delegated integration-read scope.', 'ORG_FORBIDDEN');
        }

        const settings = resolveIntegrationSettingsFromMetadata(metadata);
        const signingSecretByProvider = resolveIntegrationSigningSecretsFromMetadata(metadata);
        const authSecretByProvider = resolveIntegrationAuthSecretsFromMetadata(metadata);
        const contract = buildIntegrationProviderOnboardingContract({
            organizationId: organization.id,
            providerKey,
            settings,
            signingSecretByProvider,
            authSecretByProvider,
            nowMs: Date.now(),
        });

        return res.json({
            organizationId: organization.id,
            provider: providerKey,
            contract,
            updatedAt: organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/settings/integrations', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canWriteIntegrations = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, existingMetadata, 'integration_write');
        if (!canWriteIntegrations) {
            return errorResponse(res, 403, 'Integration settings update requires delegated integration-write scope.', 'ORG_FORBIDDEN');
        }
        const existingSettings = resolveIntegrationSettingsFromMetadata(existingMetadata);
        const signingSecretByProvider = resolveIntegrationSigningSecretsFromMetadata(existingMetadata);
        const authSecretByProvider = resolveIntegrationAuthSecretsFromMetadata(existingMetadata);
        const incomingRaw = toObjectOrEmpty(req.body?.settings || req.body);
        const incomingHasDeliveryLog = Array.isArray(incomingRaw.deliveryLog);
        const incomingHasDeadLetterLog = Array.isArray(incomingRaw.deadLetterLog);
        const incomingHasRetentionPolicy = Object.keys(toObjectOrEmpty(incomingRaw.retentionPolicy)).length > 0;
        const incomingHasCorrelationFields = Array.isArray(incomingRaw.correlationFields);
        const incomingSigningSecretPatch = extractIntegrationSigningSecretPatches(incomingRaw);
        const incomingAuthSecretPatch = extractIntegrationAuthSecretPatches(incomingRaw);
        const nextSigningSecretByProvider = applyIntegrationSigningSecretPatches(
            signingSecretByProvider,
            incomingSigningSecretPatch
        );
        const nextAuthSecretByProvider = applyIntegrationAuthSecretPatches(
            authSecretByProvider,
            incomingAuthSecretPatch
        );
        const incomingSettings = sanitizeIntegrationSettings(incomingRaw, {
            signingSecretByProvider: nextSigningSecretByProvider,
            authSecretByProvider: nextAuthSecretByProvider,
            retentionPolicy: existingSettings.retentionPolicy,
            correlationFields: existingSettings.correlationFields,
        });
        const incomingProvidersRaw = toObjectOrEmpty(incomingRaw.providers);
        const mergedProviders = INTEGRATION_PROVIDER_KEYS.reduce((acc, key) => {
            const existingProvider = toObjectOrEmpty(existingSettings.providers?.[key]);
            const incomingProviderRaw = toObjectOrEmpty(incomingProvidersRaw[key]);
            const incomingProvider = {
                ...incomingProviderRaw,
            };
            if (Object.prototype.hasOwnProperty.call(incomingProvider, 'signingSecret')) {
                delete incomingProvider.signingSecret;
            }
            const mergedProvider = {
                ...existingProvider,
                ...incomingProvider,
                providerKey: key,
            };
            acc[key] = sanitizeIntegrationProvider(mergedProvider, {
                signingSecretByProvider: nextSigningSecretByProvider,
                authSecretByProvider: nextAuthSecretByProvider,
            });
            return acc;
        }, {});
        const nextSettings = sanitizeIntegrationSettings({
            ...existingSettings,
            ...incomingSettings,
            providers: mergedProviders,
            deliveryLog: incomingHasDeliveryLog ? incomingSettings.deliveryLog : existingSettings.deliveryLog,
            deliveryQueue: existingSettings.deliveryQueue,
            deadLetterLog: incomingHasDeadLetterLog ? incomingSettings.deadLetterLog : existingSettings.deadLetterLog,
            retentionPolicy: incomingHasRetentionPolicy ? incomingSettings.retentionPolicy : existingSettings.retentionPolicy,
            correlationFields: incomingHasCorrelationFields ? incomingSettings.correlationFields : existingSettings.correlationFields,
        }, {
            signingSecretByProvider: nextSigningSecretByProvider,
            authSecretByProvider: nextAuthSecretByProvider,
            retentionPolicy: existingSettings.retentionPolicy,
            correlationFields: existingSettings.correlationFields,
        });
        const endpointValidationErrors = collectIntegrationProviderEndpointValidationErrors(nextSettings.providers);
        if (endpointValidationErrors.length > 0) {
            return res.status(400).json({
                error: 'One or more integration provider endpoints are invalid.',
                code: 'ORG_VALIDATION_FAILED',
                details: endpointValidationErrors,
            });
        }
        const nextMetadata = {
            ...existingMetadata,
            integrationSettings: nextSettings,
        };
        if (Object.keys(nextSigningSecretByProvider).length > 0) {
            nextMetadata.integrationSigningSecrets = nextSigningSecretByProvider;
        } else {
            delete nextMetadata.integrationSigningSecrets;
        }
        if (Object.keys(nextAuthSecretByProvider).length > 0) {
            nextMetadata.integrationAuthSecrets = nextAuthSecretByProvider;
        } else {
            delete nextMetadata.integrationAuthSecrets;
        }

        const saved = await prisma.$transaction(async (tx) => {
            const updated = await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
                select: {
                    updatedAt: true,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'integration_settings_updated',
                targetType: 'organization_integration_settings',
                targetId: organizationId,
                metadata: {
                    enabledProviders: INTEGRATION_PROVIDER_KEYS.filter((key) => nextSettings.providers[key]?.enabled).length,
                    failedDeliveries: nextSettings.failedDeliveries,
                    queueDepth: Array.isArray(nextSettings.deliveryQueue) ? nextSettings.deliveryQueue.length : 0,
                    retryEnabled: nextSettings.retryEnabled,
                    retryMaxAttempts: nextSettings.retryMaxAttempts,
                    retentionPolicy: nextSettings.retentionPolicy,
                    hasWebhook: Boolean(nextSettings.webhookUrl),
                    serviceAccountKeyStatus: nextSettings.serviceAccountKeyStatus,
                    deliveryLogEntries: nextSettings.deliveryLog.length,
                    deadLetterEntries: Array.isArray(nextSettings.deadLetterLog) ? nextSettings.deadLetterLog.length : 0,
                    signingConfiguredProviders: INTEGRATION_PROVIDER_KEYS.filter((key) => Boolean(nextSettings.providers[key]?.signingConfigured)).length,
                    authConfiguredProviders: INTEGRATION_PROVIDER_KEYS.filter((key) => Boolean(nextSettings.providers[key]?.authConfigured)).length,
                },
            });

            return updated;
        });

        return res.json({
            organizationId,
            settings: nextSettings,
            providerCatalog: buildIntegrationProviderCatalog(),
            providerObservability: buildIntegrationProviderObservability(nextSettings, Date.now()),
            retentionSummary: buildIntegrationRetentionSummary(nextSettings, Date.now()),
            updatedAt: saved.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/settings/integrations/deliveries', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Integration delivery access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        const requestedLimit = parsePositiveInt(req.query?.limit, 50);
        const limit = Math.max(1, Math.min(200, requestedLimit));
        const providerFilter = normalizeIntegrationProviderKey(req.query?.provider);
        const statusFilterRaw = String(req.query?.status || '').trim().toLowerCase();
        const statusFilter = ORG_INTEGRATION_DELIVERY_STATUSES.has(statusFilterRaw) ? statusFilterRaw : '';

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const settings = resolveIntegrationSettingsFromMetadata(metadata);
        const filtered = (Array.isArray(settings.deliveryLog) ? settings.deliveryLog : [])
            .filter((entry) => (providerFilter ? entry.provider === providerFilter : true))
            .filter((entry) => (statusFilter ? entry.status === statusFilter : true))
            .sort((a, b) => {
                const left = new Date(String(b.createdAt || '')).getTime();
                const right = new Date(String(a.createdAt || '')).getTime();
                return left - right;
            });

        return res.json({
            organizationId,
            deliveries: filtered.slice(0, limit),
            total: filtered.length,
            failedBacklog: settings.failedDeliveries,
            queueDepth: Array.isArray(settings.deliveryQueue) ? settings.deliveryQueue.length : 0,
            dueQueueCount: countDueIntegrationDeliveryQueue(settings.deliveryQueue, Date.now()),
            deadLetterDepth: Array.isArray(settings.deadLetterLog) ? settings.deadLetterLog.length : 0,
            lastSuccessfulExportAt: settings.lastSuccessfulExportAt,
            retentionPolicy: settings.retentionPolicy,
            retentionSummary: buildIntegrationRetentionSummary(settings, Date.now()),
            providerObservability: buildIntegrationProviderObservability(settings, Date.now()),
            updatedAt: organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/settings/integrations/deliveries/dead-letter', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Dead-letter access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        const requestedLimit = parsePositiveInt(req.query?.limit, 50);
        const limit = Math.max(1, Math.min(200, requestedLimit));
        const providerFilter = normalizeIntegrationProviderKey(req.query?.provider);

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const settings = resolveIntegrationSettingsFromMetadata(metadata);
        const deadLetters = (Array.isArray(settings.deadLetterLog) ? settings.deadLetterLog : [])
            .map((entry, index) => sanitizeIntegrationDeadLetterEntry(entry, index))
            .filter((entry) => (providerFilter ? entry.provider === providerFilter : true))
            .sort((left, right) => {
                const leftTs = new Date(String(right.deadLetteredAt || right.updatedAt || right.createdAt || '')).getTime();
                const rightTs = new Date(String(left.deadLetteredAt || left.updatedAt || left.createdAt || '')).getTime();
                return leftTs - rightTs;
            });

        return res.json({
            organizationId,
            deadLetters: deadLetters.slice(0, limit),
            total: deadLetters.length,
            deadLetterDepth: deadLetters.length,
            queueDepth: Array.isArray(settings.deliveryQueue) ? settings.deliveryQueue.length : 0,
            dueQueueCount: countDueIntegrationDeliveryQueue(settings.deliveryQueue, Date.now()),
            failedBacklog: settings.failedDeliveries,
            retentionPolicy: settings.retentionPolicy,
            retentionSummary: buildIntegrationRetentionSummary(settings, Date.now()),
            providerObservability: buildIntegrationProviderObservability(settings, Date.now()),
            updatedAt: organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/settings/integrations/deliveries/dead-letter/:deadLetterId/replay', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const deadLetterId = sanitizeText(req.params.deadLetterId, 120);
    if (!organizationId || !deadLetterId) {
        return errorResponse(res, 400, 'orgId and deadLetterId are required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Dead-letter replay requires owner/admin role.', 'ORG_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const existingSettings = resolveIntegrationSettingsFromMetadata(existingMetadata);
        const deadLetters = (Array.isArray(existingSettings.deadLetterLog) ? existingSettings.deadLetterLog : [])
            .map((entry, index) => sanitizeIntegrationDeadLetterEntry(entry, index));
        const deadLetter = deadLetters.find((entry) => String(entry.id || '') === deadLetterId);
        if (!deadLetter) {
            return errorResponse(res, 404, 'Dead-letter entry not found.', 'ORG_NOT_FOUND');
        }

        const provider = normalizeIntegrationProviderKey(req.body?.provider)
            || normalizeIntegrationProviderKey(deadLetter.provider)
            || 'customWebhook';
        const currentProviderState = sanitizeIntegrationProvider({
            ...toObjectOrEmpty(existingSettings.providers?.[provider]),
            providerKey: provider,
        });
        const endpoint = sanitizeText(req.body?.endpoint, 1024)
            || sanitizeText(deadLetter.endpoint, 1024)
            || sanitizeText(currentProviderState.endpoint, 1024)
            || sanitizeText(existingSettings.webhookUrl, 1024)
            || '';
        if (!endpoint) {
            return errorResponse(
                res,
                400,
                'Dead-letter replay requires an endpoint in dead-letter row or integration provider settings.',
                'ORG_VALIDATION_FAILED'
            );
        }
        const endpointValidation = validateIntegrationProviderEndpoint({
            provider,
            presetId: currentProviderState.presetId,
            endpoint,
            enabled: true,
        });
        if (!endpointValidation.valid) {
            return res.status(400).json({
                error: endpointValidation.reason || 'Invalid integration provider endpoint.',
                code: 'ORG_VALIDATION_FAILED',
                details: [{
                    provider,
                    presetId: sanitizeText(currentProviderState.presetId, 80),
                    endpoint: maskEndpointForLogs(endpoint),
                    validationCode: sanitizeText(endpointValidation.code, 80),
                }],
            });
        }

        const sourceDeliveryId = sanitizeText(
            deadLetter.sourceDeliveryId || deadLetter.finalDeliveryId || deadLetter.id,
            120
        );
        const queueAfterSourceClear = removeIntegrationDeliveryQueueBySource(
            existingSettings.deliveryQueue,
            sourceDeliveryId
        );
        const queueEntry = createIntegrationDeliveryQueueEntry({
            provider,
            endpoint,
            sourceDeliveryId,
            attempt: 1,
            maxAttempts: clampInt(
                deadLetter.maxAttempts,
                ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MIN,
                ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX,
                existingSettings.retryMaxAttempts
            ),
            nextAttemptAt: new Date().toISOString(),
            lastError: deadLetter.lastError,
            lastHttpStatus: deadLetter.lastHttpStatus,
            createdAt: deadLetter.createdAt,
        });
        const queueNext = appendIntegrationDeliveryQueue(queueAfterSourceClear, queueEntry);
        const deadLetterLogNext = removeIntegrationDeadLetterById(existingSettings.deadLetterLog, deadLetterId);
        const nextProviderState = {
            ...currentProviderState,
            endpoint: endpoint || currentProviderState.endpoint,
        };
        const nextSettings = sanitizeIntegrationSettings({
            ...existingSettings,
            providers: {
                ...existingSettings.providers,
                [provider]: nextProviderState,
            },
            deliveryQueue: queueNext,
            deadLetterLog: deadLetterLogNext,
        });
        const nextMetadata = {
            ...existingMetadata,
            integrationSettings: nextSettings,
        };

        const saved = await prisma.$transaction(async (tx) => {
            const updated = await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
                select: {
                    updatedAt: true,
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'integration_dead_letter_replayed',
                targetType: 'organization_integration_settings',
                targetId: organizationId,
                metadata: {
                    provider,
                    deadLetterId: deadLetter.id,
                    sourceDeliveryId,
                    queueId: queueEntry.id,
                    queueDepth: Array.isArray(nextSettings.deliveryQueue) ? nextSettings.deliveryQueue.length : 0,
                    deadLetterDepth: Array.isArray(nextSettings.deadLetterLog) ? nextSettings.deadLetterLog.length : 0,
                },
            });
            return updated;
        });

        return res.json({
            organizationId,
            replayedDeadLetterId: deadLetter.id,
            queueEntry,
            settings: nextSettings,
            providerCatalog: buildIntegrationProviderCatalog(),
            providerObservability: buildIntegrationProviderObservability(nextSettings, Date.now()),
            retentionSummary: buildIntegrationRetentionSummary(nextSettings, Date.now()),
            updatedAt: saved.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/settings/integrations/deliveries/test', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const provider = normalizeIntegrationProviderKey(req.body?.provider);
        if (!provider) {
            return errorResponse(res, 400, 'provider is required.', 'ORG_VALIDATION_FAILED');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canOperateIntegrations = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, existingMetadata, 'integration_ops');
        if (!canOperateIntegrations) {
            return errorResponse(res, 403, 'Integration delivery test requires delegated integration-ops scope.', 'ORG_FORBIDDEN');
        }
        const existingSettings = resolveIntegrationSettingsFromMetadata(existingMetadata);
        const currentProviderState = sanitizeIntegrationProvider({
            ...toObjectOrEmpty(existingSettings.providers?.[provider]),
            providerKey: provider,
        });
        const endpoint = sanitizeText(req.body?.endpoint, 1024) || currentProviderState.endpoint || existingSettings.webhookUrl || '';
        const endpointValidation = validateIntegrationProviderEndpoint({
            provider,
            presetId: currentProviderState.presetId,
            endpoint,
            enabled: true,
        });
        if (!endpointValidation.valid) {
            return res.status(400).json({
                error: endpointValidation.reason || 'Invalid integration provider endpoint.',
                code: 'ORG_VALIDATION_FAILED',
                details: [{
                    provider,
                    presetId: sanitizeText(currentProviderState.presetId, 80),
                    endpoint: maskEndpointForLogs(endpoint),
                    validationCode: sanitizeText(endpointValidation.code, 80),
                }],
            });
        }
        const statusRaw = String(req.body?.status || '').trim().toLowerCase();
        const outcomeStatus = statusRaw === 'failed'
            ? 'failed'
            : statusRaw === 'delivered'
                ? 'delivered'
                : (endpoint ? 'delivered' : 'failed');
        const httpStatus = clampInt(req.body?.httpStatus, 0, 599, outcomeStatus === 'failed' ? 503 : 202);
        const latencyMs = clampInt(req.body?.latencyMs, 0, 120000, clampInt(Math.random() * 500, 10, 8000, 120));
        const errorText = outcomeStatus === 'failed'
            ? sanitizeText(req.body?.error, 300) || (endpoint ? 'simulated_delivery_failure' : 'endpoint_not_configured')
            : '';

        const delivery = createIntegrationDeliveryEntry({
            provider,
            status: outcomeStatus,
            endpoint,
            attempt: 1,
            httpStatus,
            latencyMs,
            error: errorText,
            replayOfId: '',
        });

        const backlogNext = outcomeStatus === 'failed'
            ? clampInt(existingSettings.failedDeliveries + 1, 0, 1000000, 0)
            : existingSettings.failedDeliveries;
        const queueNext = outcomeStatus === 'failed'
            ? enqueueIntegrationDeliveryRetry(existingSettings, delivery, {
                reason: errorText,
                httpStatus,
            })
            : removeIntegrationDeliveryQueueBySource(existingSettings.deliveryQueue, delivery.id);
        const nextProviderState = {
            ...currentProviderState,
            enabled: outcomeStatus === 'failed' ? currentProviderState.enabled : true,
            endpoint: endpoint || currentProviderState.endpoint,
            status: outcomeStatus === 'failed'
                ? (currentProviderState.enabled ? 'degraded' : 'not_connected')
                : 'connected',
            lastSuccessAt: outcomeStatus === 'failed' ? currentProviderState.lastSuccessAt : delivery.createdAt,
            lastFailureAt: outcomeStatus === 'failed' ? delivery.createdAt : currentProviderState.lastFailureAt,
            lastError: outcomeStatus === 'failed' ? errorText : '',
        };
        const nextSettings = sanitizeIntegrationSettings({
            ...existingSettings,
            providers: {
                ...existingSettings.providers,
                [provider]: nextProviderState,
            },
            failedDeliveries: backlogNext,
            lastSuccessfulExportAt: outcomeStatus === 'failed'
                ? existingSettings.lastSuccessfulExportAt
                : delivery.createdAt,
            deliveryLog: appendIntegrationDeliveryLog(existingSettings.deliveryLog, delivery),
            deliveryQueue: queueNext,
        });
        const nextMetadata = {
            ...existingMetadata,
            integrationSettings: nextSettings,
        };

        const saved = await prisma.$transaction(async (tx) => {
            const updated = await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
                select: {
                    updatedAt: true,
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'integration_delivery_tested',
                targetType: 'organization_integration_settings',
                targetId: organizationId,
                metadata: {
                    provider,
                    presetId: sanitizeText(nextProviderState.presetId, 80),
                    transport: sanitizeText(nextProviderState.transport, 40),
                    status: delivery.status,
                    deliveryId: delivery.id,
                    endpoint: delivery.endpoint,
                    httpStatus: delivery.httpStatus,
                    latencyMs: delivery.latencyMs,
                    failedDeliveries: nextSettings.failedDeliveries,
                    queueDepth: Array.isArray(nextSettings.deliveryQueue) ? nextSettings.deliveryQueue.length : 0,
                    deadLetterDepth: Array.isArray(nextSettings.deadLetterLog) ? nextSettings.deadLetterLog.length : 0,
                },
            });
            return updated;
        });

        return res.json({
            organizationId,
            delivery,
            settings: nextSettings,
            providerCatalog: buildIntegrationProviderCatalog(),
            providerObservability: buildIntegrationProviderObservability(nextSettings, Date.now()),
            retentionSummary: buildIntegrationRetentionSummary(nextSettings, Date.now()),
            updatedAt: saved.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/settings/integrations/deliveries/:deliveryId/replay', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const deliveryId = sanitizeText(req.params.deliveryId, 120);
    if (!organizationId || !deliveryId) {
        return errorResponse(res, 400, 'orgId and deliveryId are required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canOperateIntegrations = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, existingMetadata, 'integration_ops');
        if (!canOperateIntegrations) {
            return errorResponse(res, 403, 'Integration delivery replay requires delegated integration-ops scope.', 'ORG_FORBIDDEN');
        }
        const existingSettings = resolveIntegrationSettingsFromMetadata(existingMetadata);
        const previousDelivery = (Array.isArray(existingSettings.deliveryLog) ? existingSettings.deliveryLog : [])
            .find((entry) => String(entry.id || '') === deliveryId);
        if (!previousDelivery) {
            return errorResponse(res, 404, 'Delivery event not found.', 'ORG_NOT_FOUND');
        }

        const provider = normalizeIntegrationProviderKey(req.body?.provider)
            || normalizeIntegrationProviderKey(previousDelivery.provider)
            || 'customWebhook';
        const currentProviderState = sanitizeIntegrationProvider({
            ...toObjectOrEmpty(existingSettings.providers?.[provider]),
            providerKey: provider,
        });
        const endpoint = sanitizeText(req.body?.endpoint, 1024)
            || sanitizeText(previousDelivery.endpoint, 1024)
            || currentProviderState.endpoint
            || existingSettings.webhookUrl
            || '';
        const endpointValidation = validateIntegrationProviderEndpoint({
            provider,
            presetId: currentProviderState.presetId,
            endpoint,
            enabled: true,
        });
        if (!endpointValidation.valid) {
            return res.status(400).json({
                error: endpointValidation.reason || 'Invalid integration provider endpoint.',
                code: 'ORG_VALIDATION_FAILED',
                details: [{
                    provider,
                    presetId: sanitizeText(currentProviderState.presetId, 80),
                    endpoint: maskEndpointForLogs(endpoint),
                    validationCode: sanitizeText(endpointValidation.code, 80),
                }],
            });
        }
        const statusRaw = String(req.body?.status || '').trim().toLowerCase();
        const replayStatus = statusRaw === 'failed' ? 'failed' : 'replayed';
        const httpStatus = clampInt(req.body?.httpStatus, 0, 599, replayStatus === 'failed' ? 502 : 202);
        const latencyMs = clampInt(req.body?.latencyMs, 0, 120000, clampInt(Math.random() * 500, 10, 8000, 140));
        const errorText = replayStatus === 'failed'
            ? sanitizeText(req.body?.error, 300) || 'replay_delivery_failed'
            : '';
        const attempt = clampInt(previousDelivery.attempt, 1, 50, 1) + 1;
        const delivery = createIntegrationDeliveryEntry({
            provider,
            status: replayStatus,
            endpoint,
            attempt,
            httpStatus,
            latencyMs,
            error: errorText,
            replayOfId: deliveryId,
        });

        const previousStatus = String(previousDelivery.status || '').toLowerCase();
        const backlogDelta = replayStatus === 'failed'
            ? (previousStatus === 'failed' ? 0 : 1)
            : (previousStatus === 'failed' ? -1 : 0);
        const failedDeliveries = clampInt(existingSettings.failedDeliveries + backlogDelta, 0, 1000000, 0);
        const queueAfterSourceClear = removeIntegrationDeliveryQueueBySource(existingSettings.deliveryQueue, deliveryId);
        const queueNext = replayStatus === 'failed'
            ? enqueueIntegrationDeliveryRetry({
                ...existingSettings,
                deliveryQueue: queueAfterSourceClear,
                failedDeliveries,
            }, delivery, {
                reason: errorText,
                httpStatus,
            })
            : queueAfterSourceClear;
        const nextProviderState = {
            ...currentProviderState,
            enabled: replayStatus === 'failed' ? currentProviderState.enabled : true,
            endpoint: endpoint || currentProviderState.endpoint,
            status: replayStatus === 'failed'
                ? (currentProviderState.enabled ? 'degraded' : 'not_connected')
                : 'connected',
            lastSuccessAt: replayStatus === 'failed' ? currentProviderState.lastSuccessAt : delivery.createdAt,
            lastFailureAt: replayStatus === 'failed' ? delivery.createdAt : currentProviderState.lastFailureAt,
            lastError: replayStatus === 'failed' ? errorText : '',
        };
        const nextSettings = sanitizeIntegrationSettings({
            ...existingSettings,
            providers: {
                ...existingSettings.providers,
                [provider]: nextProviderState,
            },
            failedDeliveries,
            lastSuccessfulExportAt: replayStatus === 'failed'
                ? existingSettings.lastSuccessfulExportAt
                : delivery.createdAt,
            deliveryLog: appendIntegrationDeliveryLog(existingSettings.deliveryLog, delivery),
            deliveryQueue: queueNext,
        });
        const nextMetadata = {
            ...existingMetadata,
            integrationSettings: nextSettings,
        };

        const saved = await prisma.$transaction(async (tx) => {
            const updated = await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
                select: {
                    updatedAt: true,
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'integration_delivery_replayed',
                targetType: 'organization_integration_settings',
                targetId: organizationId,
                metadata: {
                    provider,
                    presetId: sanitizeText(nextProviderState.presetId, 80),
                    transport: sanitizeText(nextProviderState.transport, 40),
                    status: delivery.status,
                    deliveryId: delivery.id,
                    replayOfId: deliveryId,
                    endpoint: delivery.endpoint,
                    httpStatus: delivery.httpStatus,
                    latencyMs: delivery.latencyMs,
                    failedDeliveries: nextSettings.failedDeliveries,
                    queueDepth: Array.isArray(nextSettings.deliveryQueue) ? nextSettings.deliveryQueue.length : 0,
                    deadLetterDepth: Array.isArray(nextSettings.deadLetterLog) ? nextSettings.deadLetterLog.length : 0,
                },
            });
            return updated;
        });

        return res.json({
            organizationId,
            delivery,
            settings: nextSettings,
            providerCatalog: buildIntegrationProviderCatalog(),
            providerObservability: buildIntegrationProviderObservability(nextSettings, Date.now()),
            retentionSummary: buildIntegrationRetentionSummary(nextSettings, Date.now()),
            updatedAt: saved.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/settings/integrations/deliveries/process-queue', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const processLimit = clampInt(
            parsePositiveInt(req.body?.limit, ORG_INTEGRATION_DELIVERY_PROCESS_LIMIT_DEFAULT),
            1,
            ORG_INTEGRATION_DELIVERY_PROCESS_LIMIT_MAX,
            ORG_INTEGRATION_DELIVERY_PROCESS_LIMIT_DEFAULT
        );
        const mode = String(req.body?.mode || 'live').trim().toLowerCase() === 'simulate' ? 'simulate' : 'live';
        const forceStatus = String(req.body?.forceStatus || '').trim().toLowerCase() === 'failed' ? 'failed' : 'replayed';
        const requestedTimeoutRaw = Number.parseInt(String(req.body?.timeoutMs ?? ''), 10);
        const timeoutMs = Number.isFinite(requestedTimeoutRaw)
            ? clampInt(requestedTimeoutRaw, 1000, 15000, 5000)
            : 0;
        const includeFuture = parseBoolean(req.body?.includeFuture, false);
        const now = Date.now();

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canOperateIntegrations = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, existingMetadata, 'integration_ops');
        if (!canOperateIntegrations) {
            return errorResponse(res, 403, 'Integration delivery queue processing requires delegated integration-ops scope.', 'ORG_FORBIDDEN');
        }
        const existingSettings = resolveIntegrationSettingsFromMetadata(existingMetadata);
        const signingSecretByProvider = resolveIntegrationSigningSecretsFromMetadata(existingMetadata);
        let nextSigningSecretByProvider = sanitizeIntegrationSigningSecretMap(signingSecretByProvider);
        const authSecretByProvider = resolveIntegrationAuthSecretsFromMetadata(existingMetadata);
        const queueRows = (Array.isArray(existingSettings.deliveryQueue) ? existingSettings.deliveryQueue : [])
            .map((entry, index) => sanitizeIntegrationDeliveryQueueEntry(entry, index))
            .sort((left, right) => {
                const leftTs = new Date(String(left.nextAttemptAt || '')).getTime();
                const rightTs = new Date(String(right.nextAttemptAt || '')).getTime();
                return leftTs - rightTs;
            });
        const dueRows = (includeFuture
            ? queueRows
            : queueRows.filter((entry) => {
                const dueTs = new Date(String(entry.nextAttemptAt || '')).getTime();
                return Number.isFinite(dueTs) && dueTs <= now;
            }))
            .slice(0, processLimit);

        if (dueRows.length === 0) {
            return res.json({
                organizationId,
                processedCount: 0,
                deliveredCount: 0,
                failedCount: 0,
                requeuedCount: 0,
                deadLetterCount: 0,
                queueDepth: queueRows.length,
                dueQueueCount: countDueIntegrationDeliveryQueue(queueRows, now),
                deadLetterDepth: Array.isArray(existingSettings.deadLetterLog) ? existingSettings.deadLetterLog.length : 0,
                failedBacklog: existingSettings.failedDeliveries,
                mode,
                includeFuture,
                settings: existingSettings,
                providerCatalog: buildIntegrationProviderCatalog(),
                providerObservability: buildIntegrationProviderObservability(existingSettings, now),
                retentionSummary: buildIntegrationRetentionSummary(existingSettings, now),
            });
        }

        let nextQueue = queueRows;
        let nextDeliveryLog = Array.isArray(existingSettings.deliveryLog) ? existingSettings.deliveryLog : [];
        let nextDeadLetterLog = Array.isArray(existingSettings.deadLetterLog) ? existingSettings.deadLetterLog : [];
        let failedDeliveries = clampInt(existingSettings.failedDeliveries, 0, 1000000, 0);
        const nextProviders = {
            ...toObjectOrEmpty(existingSettings.providers),
        };
        let lastSuccessfulExportAt = existingSettings.lastSuccessfulExportAt;
        let deliveredCount = 0;
        let failedCount = 0;
        let requeuedCount = 0;
        let deadLetterCount = 0;
        const processedEntries = [];
        const rotatedSigningProviders = new Set();

        for (const queueEntry of dueRows) {
            nextQueue = nextQueue.filter((entry) => entry.id !== queueEntry.id);
            const providerRuntimeSeed = sanitizeIntegrationProvider({
                ...toObjectOrEmpty(nextProviders[queueEntry.provider]),
                providerKey: queueEntry.provider,
            }, {
                signingSecretByProvider: nextSigningSecretByProvider,
                authSecretByProvider,
            });
            const rotationResult = maybeRotateProviderSigningKey(
                queueEntry.provider,
                providerRuntimeSeed,
                nextSigningSecretByProvider,
                Date.now()
            );
            if (rotationResult.rotated) {
                nextSigningSecretByProvider = sanitizeIntegrationSigningSecretMap(rotationResult.signingSecretByProvider);
                rotatedSigningProviders.add(queueEntry.provider);
                nextProviders[queueEntry.provider] = sanitizeIntegrationProvider({
                    ...toObjectOrEmpty(rotationResult.providerState),
                    providerKey: queueEntry.provider,
                }, {
                    signingSecretByProvider: nextSigningSecretByProvider,
                    authSecretByProvider,
                });
            }
            const providerRuntimeSettings = sanitizeIntegrationProvider({
                ...toObjectOrEmpty(nextProviders[queueEntry.provider]),
                providerKey: queueEntry.provider,
            }, {
                signingSecretByProvider: nextSigningSecretByProvider,
                authSecretByProvider,
            });
            const attemptOutcome = await executeIntegrationDeliveryAttempt({
                mode,
                endpoint: queueEntry.endpoint,
                provider: queueEntry.provider,
                presetId: providerRuntimeSettings.presetId,
                transport: providerRuntimeSettings.transport,
                organizationId,
                deliveryId: queueEntry.id,
                sourceDeliveryId: queueEntry.sourceDeliveryId,
                timeoutMs: timeoutMs || providerRuntimeSettings.timeoutMs,
                forceStatus,
                signingMode: providerRuntimeSettings.signingMode,
                signingSecret: resolveIntegrationProviderSigningSecret(queueEntry.provider, nextSigningSecretByProvider),
                signingKeyId: providerRuntimeSettings.signingKeyId,
                signatureVersion: providerRuntimeSettings.signatureVersion,
                authType: providerRuntimeSettings.authType,
                authSecret: resolveIntegrationProviderAuthSecret(
                    queueEntry.provider,
                    providerRuntimeSettings.authType,
                    authSecretByProvider
                ),
                correlationFields: existingSettings.correlationFields,
            });
            const delivery = createIntegrationDeliveryEntry({
                provider: queueEntry.provider,
                status: attemptOutcome.status,
                endpoint: queueEntry.endpoint,
                attempt: queueEntry.attempt,
                replayOfId: queueEntry.sourceDeliveryId,
                httpStatus: attemptOutcome.httpStatus,
                latencyMs: attemptOutcome.latencyMs,
                error: attemptOutcome.error,
                signatureApplied: attemptOutcome.signatureApplied,
                signatureAlgorithm: attemptOutcome.signatureAlgorithm,
                signatureVersion: attemptOutcome.signatureVersion,
                signatureKeyId: attemptOutcome.signatureKeyId,
                signatureTimestamp: attemptOutcome.signatureTimestamp,
                payloadDigest: attemptOutcome.payloadDigest,
                authApplied: attemptOutcome.authApplied,
                authScheme: attemptOutcome.authScheme,
                payloadFormat: attemptOutcome.payloadFormat,
                contentType: attemptOutcome.contentType,
            });
            nextDeliveryLog = appendIntegrationDeliveryLog(nextDeliveryLog, delivery);

            const currentProviderState = sanitizeIntegrationProvider({
                ...toObjectOrEmpty(nextProviders[queueEntry.provider]),
                providerKey: queueEntry.provider,
            }, {
                signingSecretByProvider: nextSigningSecretByProvider,
                authSecretByProvider,
            });
            if (attemptOutcome.status === 'replayed') {
                deliveredCount += 1;
                failedDeliveries = clampInt(failedDeliveries - 1, 0, 1000000, 0);
                lastSuccessfulExportAt = delivery.createdAt || lastSuccessfulExportAt;
                nextProviders[queueEntry.provider] = {
                    ...currentProviderState,
                    enabled: true,
                    endpoint: queueEntry.endpoint || currentProviderState.endpoint,
                    status: 'connected',
                    lastSuccessAt: delivery.createdAt,
                    lastError: '',
                };
            } else {
                failedCount += 1;
                const canRetryAgain = queueEntry.attempt < queueEntry.maxAttempts;
                nextProviders[queueEntry.provider] = {
                    ...currentProviderState,
                    endpoint: queueEntry.endpoint || currentProviderState.endpoint,
                    status: currentProviderState.enabled ? 'degraded' : 'not_connected',
                    lastFailureAt: delivery.createdAt,
                    lastError: attemptOutcome.error || 'delivery_retry_failed',
                };
                if (canRetryAgain) {
                    const nextAttemptNumber = clampInt(
                        queueEntry.attempt + 1,
                        1,
                        ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX,
                        queueEntry.maxAttempts
                    );
                    const retryDelaySeconds = computeIntegrationRetryDelaySeconds({
                        baseDelaySeconds: existingSettings.retryBaseDelaySeconds,
                        maxDelaySeconds: existingSettings.retryMaxDelaySeconds,
                        attempt: nextAttemptNumber,
                    });
                    const retryEntry = createIntegrationDeliveryQueueEntry({
                        provider: queueEntry.provider,
                        endpoint: queueEntry.endpoint,
                        sourceDeliveryId: queueEntry.sourceDeliveryId || delivery.id,
                        attempt: nextAttemptNumber,
                        maxAttempts: queueEntry.maxAttempts,
                        nextAttemptAt: new Date(Date.now() + (retryDelaySeconds * 1000)).toISOString(),
                        lastError: attemptOutcome.error,
                        lastHttpStatus: attemptOutcome.httpStatus,
                        createdAt: queueEntry.createdAt,
                    });
                    nextQueue = appendIntegrationDeliveryQueue(nextQueue, retryEntry);
                    requeuedCount += 1;
                } else {
                    const deadLetterEntry = createIntegrationDeadLetterEntry({
                        provider: queueEntry.provider,
                        endpoint: queueEntry.endpoint,
                        sourceDeliveryId: queueEntry.sourceDeliveryId || delivery.id,
                        finalDeliveryId: delivery.id,
                        attempt: queueEntry.attempt,
                        maxAttempts: queueEntry.maxAttempts,
                        lastHttpStatus: attemptOutcome.httpStatus,
                        lastError: attemptOutcome.error,
                        deadLetteredAt: delivery.createdAt,
                        createdAt: queueEntry.createdAt,
                    });
                    nextDeadLetterLog = appendIntegrationDeadLetterLog(nextDeadLetterLog, deadLetterEntry);
                    deadLetterCount += 1;
                }
            }

            processedEntries.push({
                queueId: queueEntry.id,
                sourceDeliveryId: queueEntry.sourceDeliveryId,
                provider: queueEntry.provider,
                endpoint: queueEntry.endpoint,
                status: attemptOutcome.status,
                httpStatus: attemptOutcome.httpStatus,
                latencyMs: attemptOutcome.latencyMs,
                attempt: queueEntry.attempt,
                maxAttempts: queueEntry.maxAttempts,
                error: attemptOutcome.error,
                signatureApplied: attemptOutcome.signatureApplied,
                signatureAlgorithm: attemptOutcome.signatureAlgorithm,
                signatureVersion: attemptOutcome.signatureVersion,
                signatureKeyId: attemptOutcome.signatureKeyId,
                authApplied: attemptOutcome.authApplied,
                authScheme: attemptOutcome.authScheme,
                payloadFormat: attemptOutcome.payloadFormat,
                contentType: attemptOutcome.contentType,
                delivery,
                deadLettered: queueEntry.attempt >= queueEntry.maxAttempts && attemptOutcome.status === 'failed',
            });
        }

        const nextSettings = sanitizeIntegrationSettings({
            ...existingSettings,
            providers: {
                ...existingSettings.providers,
                ...nextProviders,
            },
            failedDeliveries,
            lastSuccessfulExportAt,
            deliveryLog: nextDeliveryLog,
            deliveryQueue: nextQueue,
            deadLetterLog: nextDeadLetterLog,
        }, {
            signingSecretByProvider: nextSigningSecretByProvider,
            authSecretByProvider,
        });
        const nextMetadata = {
            ...existingMetadata,
            integrationSettings: nextSettings,
        };
        if (Object.keys(nextSigningSecretByProvider).length > 0) {
            nextMetadata.integrationSigningSecrets = nextSigningSecretByProvider;
        } else {
            delete nextMetadata.integrationSigningSecrets;
        }

        const saved = await prisma.$transaction(async (tx) => {
            const updated = await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
                select: {
                    updatedAt: true,
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'integration_delivery_queue_processed',
                targetType: 'organization_integration_settings',
                targetId: organizationId,
                metadata: {
                    mode,
                    processedCount: processedEntries.length,
                    deliveredCount,
                    failedCount,
                    requeuedCount,
                    deadLetterCount,
                    queueDepth: Array.isArray(nextSettings.deliveryQueue) ? nextSettings.deliveryQueue.length : 0,
                    dueQueueCount: countDueIntegrationDeliveryQueue(nextSettings.deliveryQueue, Date.now()),
                    deadLetterDepth: Array.isArray(nextSettings.deadLetterLog) ? nextSettings.deadLetterLog.length : 0,
                    failedDeliveries: nextSettings.failedDeliveries,
                    retentionPolicy: nextSettings.retentionPolicy,
                    providerHealth: buildIntegrationProviderObservability(nextSettings, Date.now()),
                    rotatedSigningProviders: Array.from(rotatedSigningProviders),
                },
            });
            return updated;
        });

        return res.json({
            organizationId,
            processedCount: processedEntries.length,
            deliveredCount,
            failedCount,
            requeuedCount,
            deadLetterCount,
            queueDepth: Array.isArray(nextSettings.deliveryQueue) ? nextSettings.deliveryQueue.length : 0,
            dueQueueCount: countDueIntegrationDeliveryQueue(nextSettings.deliveryQueue, Date.now()),
            deadLetterDepth: Array.isArray(nextSettings.deadLetterLog) ? nextSettings.deadLetterLog.length : 0,
            failedBacklog: nextSettings.failedDeliveries,
            mode,
            includeFuture,
            entries: processedEntries,
            settings: nextSettings,
            providerCatalog: buildIntegrationProviderCatalog(),
            providerObservability: buildIntegrationProviderObservability(nextSettings, Date.now()),
            retentionSummary: buildIntegrationRetentionSummary(nextSettings, Date.now()),
            updatedAt: saved.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/identity/provisioning-events', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const organizationScope = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organizationScope) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const scopeMetadata = parseOrganizationPrivateMetadata(organizationScope.encryptedPrivateMetadata);
        const canReadProvisioningEvents = AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())
            || hasMembershipAdminCapability(actorMembership, scopeMetadata, 'identity_read');
        if (!canReadProvisioningEvents) {
            return errorResponse(res, 403, 'Provisioning event access requires delegated identity-read scope.', 'ORG_FORBIDDEN');
        }

        const requestedLimit = parsePositiveInt(req.query?.limit, 50);
        const limit = Math.max(1, Math.min(200, requestedLimit));
        const providerFilterRaw = String(req.query?.provider || '').trim().toLowerCase();
        const statusFilterRaw = String(req.query?.status || '').trim().toLowerCase();
        const providerFilter = ORG_PROVISIONING_EVENT_PROVIDERS.has(providerFilterRaw) ? providerFilterRaw : '';
        const statusFilter = ORG_PROVISIONING_EVENT_STATUSES.has(statusFilterRaw) ? statusFilterRaw : '';
        const searchFilter = sanitizeText(req.query?.q, 160).toLowerCase();

        const fromRaw = String(req.query?.from || '').trim();
        const toRaw = String(req.query?.to || '').trim();
        const fromDate = fromRaw ? new Date(fromRaw) : null;
        const toDate = toRaw ? new Date(toRaw) : null;
        const createdAtFilter = {};
        if (fromDate && !Number.isNaN(fromDate.getTime())) {
            createdAtFilter.gte = fromDate;
        }
        if (toDate && !Number.isNaN(toDate.getTime())) {
            createdAtFilter.lte = toDate;
        }

        const where = {
            organizationId,
            OR: [
                { actionType: { contains: 'identity' } },
                { actionType: { contains: 'sso' } },
                { actionType: { contains: 'scim' } },
                { actionType: { contains: 'provision' } },
                { actionType: { contains: 'domain' } },
                { actionType: { contains: 'directory' } },
            ],
        };
        if (Object.keys(createdAtFilter).length > 0) {
            where.createdAt = createdAtFilter;
        }

        const rows = await prisma.organizationActivityLog.findMany({
            where,
            orderBy: {
                createdAt: 'desc',
            },
            take: Math.max(limit * 2, 120),
            select: {
                id: true,
                actionType: true,
                targetType: true,
                targetId: true,
                metadataJson: true,
                createdAt: true,
                actorMember: {
                    select: {
                        id: true,
                        role: true,
                        user: {
                            select: {
                                emailEncrypted: true,
                            },
                        },
                    },
                },
            },
        });

        const events = rows
            .map((row) => {
                const metadata = toObjectOrEmpty(safeJsonParse(row.metadataJson));
                const provider = inferProvisioningProvider(row.actionType, metadata);
                const status = inferProvisioningStatus(row.actionType, metadata);
                const summary = sanitizeText(
                    metadata.summary
                    || metadata.message
                    || metadata.reason
                    || row.actionType,
                    220
                );
                const details = sanitizeText(
                    metadata.details
                    || metadata.note
                    || `${row.targetType || 'n/a'}:${row.targetId || 'n/a'}`,
                    420
                );
                return {
                    id: row.id,
                    actionType: row.actionType,
                    targetType: row.targetType || '',
                    targetId: row.targetId || '',
                    provider,
                    status,
                    summary,
                    details,
                    metadata,
                    createdAt: row.createdAt,
                    actor: row.actorMember ? {
                        memberId: row.actorMember.id,
                        role: row.actorMember.role,
                        email: decryptEmail(row.actorMember.user?.emailEncrypted || ''),
                    } : null,
                };
            })
            .filter((event) => isProvisioningActionType(event.actionType))
            .filter((event) => (providerFilter ? event.provider === providerFilter : true))
            .filter((event) => (statusFilter ? event.status === statusFilter : true))
            .filter((event) => {
                if (!searchFilter) return true;
                return `${event.actionType} ${event.summary} ${event.details} ${event.provider} ${event.status}`
                    .toLowerCase()
                    .includes(searchFilter);
            })
            .slice(0, limit);

        return res.json({
            events,
            filters: {
                provider: providerFilter || null,
                status: statusFilter || null,
                q: searchFilter || null,
            },
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/identity/scim-sync-now', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canRunScimSync = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, existingMetadata, 'identity_write');
        if (!canRunScimSync) {
            return errorResponse(res, 403, 'SCIM sync action requires delegated identity-write scope.', 'ORG_FORBIDDEN');
        }
        const currentSettings = resolveIdentitySettingsFromMetadata(existingMetadata);
        if (!currentSettings.scimEnabled) {
            return errorResponse(res, 409, 'SCIM is not enabled for this organization.', 'ORG_SCIM_NOT_ENABLED');
        }

        const connector = resolveScimSyncConnectorInput(req.body, currentSettings.scimBaseUrl);
        const resolvedScimProviderPreset = sanitizeScimProviderPreset(
            connector.providerPreset || currentSettings.scimProviderPreset
        );
        const hasLegacyCounters = req.body && (
            typeof req.body.syncedMembers !== 'undefined'
            || typeof req.body.syncedGroups !== 'undefined'
            || typeof req.body.failedMembers !== 'undefined'
        );
        if (!connector.endpoint && !hasLegacyCounters) {
            return errorResponse(
                res,
                400,
                'SCIM endpoint is required. Save scimBaseUrl in identity settings or provide connector.endpoint.',
                'ORG_SCIM_ENDPOINT_REQUIRED'
            );
        }
        if (connector.endpoint) {
            const endpointValidation = validateIdentityScimEndpointPreset(
                connector.endpoint,
                resolvedScimProviderPreset
            );
            if (!endpointValidation.valid) {
                return res.status(400).json({
                    error: 'SCIM connector endpoint does not match selected preset.',
                    code: 'ORG_VALIDATION_FAILED',
                    details: [{
                        field: 'connector.endpoint',
                        presetId: resolvedScimProviderPreset,
                        endpoint: maskEndpointForLogs(connector.endpoint),
                        code: sanitizeText(endpointValidation.code, 80),
                        reason: sanitizeText(endpointValidation.reason, 240),
                    }],
                });
            }
        }

        const nowIso = new Date().toISOString();
        const warningMessages = [];
        let status = 'success';
        let syncedMembers = 0;
        let syncedGroups = 0;
        let failedMembers = 0;
        let actionType = 'identity_scim_sync_completed';
        let mode = connector.endpoint ? 'live_connector' : 'fallback_payload';
        let latencyMs = 0;
        let syncError = null;

        if (connector.endpoint) {
            const startedAt = Date.now();
            try {
                const headers = buildScimRequestHeaders(connector);
                const membersSync = await syncScimCollection({
                    endpoint: connector.endpoint,
                    resource: 'Users',
                    headers,
                    timeoutMs: connector.timeoutMs,
                    pageSize: connector.pageSize,
                    maxPages: connector.maxPages,
                });
                syncedMembers = membersSync.count;
                if (membersSync.truncated) {
                    status = 'warning';
                    warningMessages.push(`Users sync truncated at ${membersSync.count} rows due to maxPages limit.`);
                }

                if (!connector.skipGroups) {
                    try {
                        const groupsSync = await syncScimCollection({
                            endpoint: connector.endpoint,
                            resource: 'Groups',
                            headers,
                            timeoutMs: connector.timeoutMs,
                            pageSize: connector.pageSize,
                            maxPages: connector.maxPages,
                        });
                        syncedGroups = groupsSync.count;
                        if (groupsSync.truncated) {
                            status = 'warning';
                            warningMessages.push(`Groups sync truncated at ${groupsSync.count} rows due to maxPages limit.`);
                        }
                    } catch (groupsError) {
                        if (isOptionalScimCollectionError(groupsError)) {
                            status = 'warning';
                            warningMessages.push('Groups endpoint not available on provider. User sync completed without group sync.');
                            syncedGroups = 0;
                        } else {
                            throw groupsError;
                        }
                    }
                }
                latencyMs = Date.now() - startedAt;
            } catch (liveSyncError) {
                status = 'failed';
                actionType = 'identity_scim_sync_failed';
                failedMembers = Math.max(1, failedMembers);
                syncError = toScimSyncErrorDetails(liveSyncError);
                warningMessages.push(syncError.message);
                latencyMs = Date.now() - startedAt;
            }
        } else {
            mode = 'fallback_payload';
            syncedMembers = clampInt(req.body?.syncedMembers, 0, 500000, 0);
            syncedGroups = clampInt(req.body?.syncedGroups, 0, 500000, 0);
            failedMembers = clampInt(req.body?.failedMembers, 0, 500000, 0);
            status = failedMembers > 0 ? 'warning' : 'success';
            if (failedMembers > 0) {
                warningMessages.push('Fallback payload includes failed members.');
            }
        }

        if (status === 'warning' && actionType !== 'identity_scim_sync_failed') {
            actionType = 'identity_scim_sync_warning';
        } else if (status === 'success') {
            actionType = 'identity_scim_sync_completed';
        }

        if (status !== 'failed' && failedMembers < 0) {
            failedMembers = 0;
        }

        const nextSettings = sanitizeIdentitySettings({
            ...currentSettings,
            scimLastSyncAt: nowIso,
            provisioningFailures: failedMembers,
        });

        const nextMetadata = {
            ...existingMetadata,
            identitySettings: nextSettings,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType,
                targetType: 'organization_identity_sync',
                targetId: organizationId,
                metadata: {
                    provider: 'scim',
                    status,
                    mode,
                    scimProviderPreset: resolvedScimProviderPreset,
                    endpoint: maskEndpointForLogs(connector.endpoint || currentSettings.scimBaseUrl),
                    authType: connector.authType,
                    timeoutMs: connector.timeoutMs,
                    pageSize: connector.pageSize,
                    maxPages: connector.maxPages,
                    syncedMembers,
                    syncedGroups,
                    failedMembers,
                    warningCount: warningMessages.length,
                    warnings: warningMessages,
                    syncError,
                    summary: status === 'failed'
                        ? 'SCIM sync failed.'
                        : status === 'warning'
                            ? 'SCIM sync completed with warnings.'
                            : 'SCIM sync completed successfully.',
                    details: `members:${syncedMembers} groups:${syncedGroups} failed:${failedMembers} mode:${mode}`,
                    latencyMs,
                },
            });
        });

        return res.json({
            organizationId,
            settings: nextSettings,
            sync: {
                provider: 'scim',
                status,
                mode,
                scimProviderPreset: resolvedScimProviderPreset,
                syncedMembers,
                syncedGroups,
                failedMembers,
                warningCount: warningMessages.length,
                warnings: warningMessages,
                error: syncError,
                latencyMs,
                timestamp: nowIso,
            },
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/identity/providers/test', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    const providerRaw = String(req.body?.provider || '').trim().toLowerCase();
    const connector = resolveScimSyncConnectorInput(req.body);
    const endpoint = connector.endpoint || normalizeScimEndpoint(req.body?.endpoint);
    const methodRaw = String(req.body?.method || '').trim().toUpperCase();
    const timeoutMs = clampInt(
        req.body?.timeoutMs,
        SCIM_SYNC_TIMEOUT_MIN_MS,
        SCIM_SYNC_TIMEOUT_MAX_MS,
        SCIM_SYNC_TIMEOUT_DEFAULT_MS
    );
    const provider = ORG_PROVISIONING_EVENT_PROVIDERS.has(providerRaw)
        ? providerRaw
        : (providerRaw === 'idp' ? 'sso' : '');
    const method = methodRaw === 'POST' ? 'POST' : 'GET';
    if (!provider || !endpoint) {
        return errorResponse(res, 400, 'provider and endpoint are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const organizationScope = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organizationScope) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const scopeMetadata = parseOrganizationPrivateMetadata(organizationScope.encryptedPrivateMetadata);
        const currentIdentitySettings = resolveIdentitySettingsFromMetadata(scopeMetadata);
        const requestedScimPresetId = sanitizeText(
            req.body?.providerPreset || req.body?.scimProviderPreset,
            80
        ).toLowerCase();
        const resolvedScimProviderPreset = sanitizeScimProviderPreset(
            requestedScimPresetId || currentIdentitySettings.scimProviderPreset
        );
        const canRunProviderTest = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, scopeMetadata, 'identity_write');
        if (!canRunProviderTest) {
            return errorResponse(res, 403, 'Identity provider test requires delegated identity-write scope.', 'ORG_FORBIDDEN');
        }
        if (provider === 'scim') {
            const endpointValidation = validateIdentityScimEndpointPreset(endpoint, resolvedScimProviderPreset);
            if (!endpointValidation.valid) {
                return res.status(400).json({
                    error: 'SCIM provider endpoint does not match selected preset.',
                    code: 'ORG_VALIDATION_FAILED',
                    details: [{
                        field: 'endpoint',
                        presetId: resolvedScimProviderPreset,
                        endpoint: maskEndpointForLogs(endpoint),
                        code: sanitizeText(endpointValidation.code, 80),
                        reason: sanitizeText(endpointValidation.reason, 240),
                    }],
                });
            }
        }

        const startedAt = Date.now();
        let status = 'failed';
        let httpStatus = 0;
        let statusText = '';
        let latencyMs = 0;
        let errorMessage = '';

        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), timeoutMs);
            const headers = buildScimRequestHeaders(connector);
            const response = await fetch(endpoint, {
                method,
                headers,
                signal: controller.signal,
            });
            clearTimeout(timeout);
            latencyMs = Date.now() - startedAt;
            httpStatus = Number(response.status || 0);
            statusText = sanitizeText(response.statusText, 120);
            status = response.ok ? 'success' : (response.status >= 500 ? 'failed' : 'warning');
        } catch (error) {
            latencyMs = Date.now() - startedAt;
            errorMessage = sanitizeText(error?.message || 'connectivity_test_failed', 300);
            status = 'failed';
        }

        const nowIso = new Date().toISOString();
        await prisma.$transaction(async (tx) => {
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: `identity_${provider}_connectivity_test`,
                targetType: 'organization_identity',
                targetId: organizationId,
                metadata: {
                    provider,
                    endpoint,
                    method,
                    status,
                    authType: connector.authType,
                    scimProviderPreset: provider === 'scim' ? resolvedScimProviderPreset : '',
                    httpStatus,
                    statusText,
                    latencyMs,
                    error: errorMessage || null,
                    timeoutMs,
                },
            });
        });

        return res.json({
            organizationId,
            provider,
            endpoint,
            method,
            status,
            httpStatus,
            statusText,
            latencyMs,
            scimProviderPreset: provider === 'scim' ? resolvedScimProviderPreset : '',
            error: errorMessage || null,
            testedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/continuity/packages', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const organizationScope = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organizationScope) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const scopeMetadata = parseOrganizationPrivateMetadata(organizationScope.encryptedPrivateMetadata);
        const canReadContinuity = AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())
            || hasMembershipAdminCapability(actorMembership, scopeMetadata, 'continuity_read');
        if (!canReadContinuity) {
            return errorResponse(res, 403, 'Continuity package access requires delegated continuity-read scope.', 'ORG_FORBIDDEN');
        }

        const includeArchived = String(req.query?.includeArchived || '').trim().toLowerCase() === 'true';
        const rows = await prisma.organizationContinuityPackage.findMany({
            where: {
                organizationId,
                ...(includeArchived ? {} : { status: { not: 'archived' } }),
            },
            orderBy: {
                updatedAt: 'desc',
            },
            take: 200,
            select: {
                id: true,
                policyType: true,
                status: true,
                packageCiphertext: true,
                createdAt: true,
                updatedAt: true,
            },
        });

        return res.json({
            packages: rows.map((row) => ({
                id: row.id,
                policyType: row.policyType,
                status: row.status,
                packageCiphertext: revealAtRest(row.packageCiphertext, 'continuity_package_ciphertext'),
                createdAt: row.createdAt,
                updatedAt: row.updatedAt,
            })),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/continuity/packages', auth, requireStepUp('org_continuity_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    const policyType = normalizeContinuityPolicyType(req.body?.policyType);
    const packageCiphertext = String(req.body?.packageCiphertext || '').trim();
    const status = normalizeContinuityStatus(req.body?.status, 'active');
    if (!policyType) {
        return errorResponse(res, 400, 'policyType is required.', 'ORG_VALIDATION_FAILED');
    }
    if (!packageCiphertext || packageCiphertext.length < 16) {
        return errorResponse(res, 400, 'packageCiphertext must be an encrypted payload.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const organizationScope = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: { encryptedPrivateMetadata: true },
        });
        if (!organizationScope) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const scopeMetadata = parseOrganizationPrivateMetadata(organizationScope.encryptedPrivateMetadata);
        const canWriteContinuity = canManageContinuity(actorMembership)
            || hasMembershipAdminCapability(actorMembership, scopeMetadata, 'continuity_write');
        if (!canWriteContinuity) {
            return errorResponse(res, 403, 'Continuity package update requires delegated continuity-write scope.', 'ORG_FORBIDDEN');
        }

        const created = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationContinuityPackage.create({
                data: {
                    organizationId,
                    packageCiphertext: protectAtRest(packageCiphertext, 'continuity_package_ciphertext'),
                    policyType,
                    status,
                },
                select: {
                    id: true,
                    policyType: true,
                    status: true,
                    packageCiphertext: true,
                    createdAt: true,
                    updatedAt: true,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'continuity_package_created',
                targetType: 'organization_continuity_package',
                targetId: row.id,
                metadata: {
                    policyType: row.policyType,
                    status: row.status,
                },
            });
            return row;
        });

        return res.status(201).json({
            id: created.id,
            policyType: created.policyType,
            status: created.status,
            packageCiphertext: revealAtRest(created.packageCiphertext, 'continuity_package_ciphertext'),
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/continuity/packages/:packageId/status', auth, requireStepUp('org_continuity_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const packageId = String(req.params.packageId || '').trim();
    if (!organizationId || !packageId) {
        return errorResponse(res, 400, 'orgId and packageId are required.', 'ORG_VALIDATION_FAILED');
    }

    const statusRaw = String(req.body?.status || '').trim().toLowerCase();
    const status = normalizeContinuityStatus(statusRaw, '');
    if (!status || !CONTINUITY_STATUS.has(statusRaw)) {
        return errorResponse(res, 400, 'Valid status is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const organizationScope = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: { encryptedPrivateMetadata: true },
        });
        if (!organizationScope) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const scopeMetadata = parseOrganizationPrivateMetadata(organizationScope.encryptedPrivateMetadata);
        const canWriteContinuity = canManageContinuity(actorMembership)
            || hasMembershipAdminCapability(actorMembership, scopeMetadata, 'continuity_write');
        if (!canWriteContinuity) {
            return errorResponse(res, 403, 'Continuity package update requires delegated continuity-write scope.', 'ORG_FORBIDDEN');
        }

        const current = await prisma.organizationContinuityPackage.findFirst({
            where: {
                id: packageId,
                organizationId,
            },
            select: {
                id: true,
                policyType: true,
                status: true,
            },
        });
        if (!current) {
            return errorResponse(res, 404, 'Continuity package not found.', 'ORG_NOT_FOUND');
        }

        const updated = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationContinuityPackage.update({
                where: { id: current.id },
                data: { status },
                select: {
                    id: true,
                    policyType: true,
                    status: true,
                    packageCiphertext: true,
                    createdAt: true,
                    updatedAt: true,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'continuity_package_status_updated',
                targetType: 'organization_continuity_package',
                targetId: row.id,
                metadata: {
                    policyType: row.policyType,
                    previousStatus: current.status,
                    nextStatus: row.status,
                },
            });
            return row;
        });

        return res.json({
            id: updated.id,
            policyType: updated.policyType,
            status: updated.status,
            packageCiphertext: revealAtRest(updated.packageCiphertext, 'continuity_package_ciphertext'),
            createdAt: updated.createdAt,
            updatedAt: updated.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/device-sessions', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Device/session visibility requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        const includeRevoked = String(req.query?.includeRevoked || '').trim().toLowerCase() === 'true';
        const members = await prisma.organizationMember.findMany({
            where: {
                organizationId,
                status: {
                    in: ['active', 'pending', 'suspended'],
                },
            },
            select: {
                id: true,
                userId: true,
                role: true,
                status: true,
                user: {
                    select: {
                        emailEncrypted: true,
                    },
                },
            },
        });
        if (members.length < 1) {
            return res.json({
                sessions: [],
                stats: {
                    total: 0,
                    active: 0,
                    expired: 0,
                    revoked: 0,
                    uniqueDevices: 0,
                    membersWithSessions: 0,
                },
            });
        }

        const memberByUserId = new Map(members.map((row) => [row.userId, row]));
        const memberIds = members.map((row) => row.id);
        const userIds = members.map((row) => row.userId);
        const now = new Date();

        const [userSessions, organizationSessions, userDevices] = await Promise.all([
            prisma.userSession.findMany({
                where: {
                    userId: {
                        in: userIds,
                    },
                    ...(includeRevoked
                        ? {}
                        : {
                            revokedAt: null,
                        }),
                },
                orderBy: {
                    lastSeenAt: 'desc',
                },
                take: 400,
                select: {
                    id: true,
                    userId: true,
                    deviceId: true,
                    createdAt: true,
                    lastSeenAt: true,
                    expiresAt: true,
                    revokedAt: true,
                    stepUpAt: true,
                    stepUpMethod: true,
                },
            }),
            prisma.organizationSession.findMany({
                where: {
                    organizationId,
                    organizationMemberId: {
                        in: memberIds,
                    },
                    ...(includeRevoked
                        ? {}
                        : {
                            status: {
                                not: 'revoked',
                            },
                        }),
                },
                select: {
                    organizationMemberId: true,
                    sessionId: true,
                    status: true,
                    revokedAt: true,
                },
            }),
            prisma.userDevice.findMany({
                where: {
                    userId: {
                        in: userIds,
                    },
                },
                select: {
                    userId: true,
                    deviceId: true,
                    deviceNumber: true,
                    label: true,
                    lastSeenAt: true,
                    keyRegisteredAt: true,
                },
            }),
        ]);

        const orgSessionMap = new Map();
        for (const row of organizationSessions) {
            orgSessionMap.set(`${row.organizationMemberId}:${row.sessionId}`, row);
        }
        const deviceMap = new Map();
        for (const row of userDevices) {
            deviceMap.set(`${row.userId}:${row.deviceId}`, row);
        }

        let activeCount = 0;
        let expiredCount = 0;
        let revokedCount = 0;
        const memberWithSessionSet = new Set();
        const uniqueDeviceSet = new Set();

        const sessions = userSessions
            .map((session) => {
                const membership = memberByUserId.get(session.userId);
                if (!membership) return null;

                const orgSession = orgSessionMap.get(`${membership.id}:${session.id}`);
                const deviceRow = session.deviceId
                    ? deviceMap.get(`${session.userId}:${session.deviceId}`) || null
                    : null;
                const baseStatus = session.revokedAt
                    ? 'revoked'
                    : (session.expiresAt.getTime() <= now.getTime() ? 'expired' : 'active');
                const status = orgSession?.status === 'revoked' ? 'revoked' : baseStatus;
                if (!includeRevoked && status === 'revoked') return null;

                memberWithSessionSet.add(membership.id);
                if (session.deviceId) uniqueDeviceSet.add(`${session.userId}:${session.deviceId}`);
                if (status === 'active') activeCount += 1;
                else if (status === 'expired') expiredCount += 1;
                else revokedCount += 1;

                return {
                    sessionId: session.id,
                    memberId: membership.id,
                    memberEmail: decryptEmail(membership.user?.emailEncrypted || ''),
                    memberRole: membership.role,
                    memberStatus: membership.status,
                    status,
                    createdAt: session.createdAt,
                    lastSeenAt: session.lastSeenAt,
                    expiresAt: session.expiresAt,
                    revokedAt: orgSession?.revokedAt || session.revokedAt || null,
                    deviceId: session.deviceId || '',
                    deviceLabel: deviceRow?.label || '',
                    deviceNumber: deviceRow?.deviceNumber || null,
                    deviceLastSeenAt: deviceRow?.lastSeenAt || null,
                    deviceKeyRegisteredAt: deviceRow?.keyRegisteredAt || null,
                    stepUpAt: session.stepUpAt || null,
                    stepUpMethod: session.stepUpMethod || '',
                };
            })
            .filter(Boolean);

        return res.json({
            sessions,
            stats: {
                total: sessions.length,
                active: activeCount,
                expired: expiredCount,
                revoked: revokedCount,
                uniqueDevices: uniqueDeviceSet.size,
                membersWithSessions: memberWithSessionSet.size,
            },
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/device-sessions/:sessionId/revoke', auth, requireStepUp('org_session_revoke'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const sessionId = String(req.params.sessionId || '').trim();
    if (!organizationId || !sessionId) {
        return errorResponse(res, 400, 'orgId and sessionId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Session revoke requires owner/admin role.', 'ORG_FORBIDDEN');
        }

        const session = await prisma.userSession.findUnique({
            where: { id: sessionId },
            select: {
                id: true,
                userId: true,
                deviceId: true,
                revokedAt: true,
                expiresAt: true,
            },
        });
        if (!session) {
            return errorResponse(res, 404, 'Session not found.', 'ORG_NOT_FOUND');
        }

        const targetMembership = await prisma.organizationMember.findFirst({
            where: {
                organizationId,
                userId: session.userId,
            },
            select: {
                id: true,
                role: true,
                status: true,
            },
        });
        if (!targetMembership || targetMembership.status === 'removed') {
            return errorResponse(res, 404, 'Session does not belong to an active organization member.', 'ORG_NOT_FOUND');
        }
        if (targetMembership.role === 'owner' && actorMembership.role !== 'owner') {
            return errorResponse(res, 403, 'Only owner can revoke owner session.', 'ORG_FORBIDDEN');
        }

        const revokedAt = session.revokedAt || new Date();
        const result = await prisma.$transaction(async (tx) => {
            if (!session.revokedAt) {
                await tx.userSession.update({
                    where: { id: session.id },
                    data: { revokedAt },
                });
            }

            await tx.organizationSession.upsert({
                where: {
                    id: `${organizationId}:${targetMembership.id}:${session.id}`,
                },
                update: {
                    status: 'revoked',
                    revokedAt,
                },
                create: {
                    id: `${organizationId}:${targetMembership.id}:${session.id}`,
                    organizationId,
                    organizationMemberId: targetMembership.id,
                    sessionId: session.id,
                    deviceId: session.deviceId || null,
                    status: 'revoked',
                    revokedAt,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'organization_session_revoked',
                targetType: 'user_session',
                targetId: session.id,
                metadata: {
                    memberId: targetMembership.id,
                    memberRole: targetMembership.role,
                    deviceId: session.deviceId || null,
                    previouslyRevoked: Boolean(session.revokedAt),
                    expiresAt: session.expiresAt,
                    reason: sanitizeText(req.body?.reason || 'manual_revoke', 160),
                },
            });

            return {
                memberId: targetMembership.id,
                memberRole: targetMembership.role,
            };
        });

        return res.json({
            sessionId: session.id,
            memberId: result.memberId,
            memberRole: result.memberRole,
            status: 'revoked',
            revokedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/policies', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const [policy, organizationScope] = await Promise.all([
            prisma.organizationPolicy.findUnique({
                where: { organizationId },
                select: {
                    organizationId: true,
                    requireMfa: true,
                    requireAdminPasskey: true,
                    requireStepUpForExport: true,
                    restrictExternalSharing: true,
                    restrictQuickUnlock: true,
                    sessionTimeoutMinutes: true,
                    requireDeviceApproval: true,
                    updatedAt: true,
                },
            }),
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            }),
        ]);

        const metadata = parseOrganizationPrivateMetadata(organizationScope?.encryptedPrivateMetadata);
        const vaultGovernanceDefaults = resolveVaultGovernanceDefaultsFromMetadata(metadata);

        if (!policy) {
            return res.json({
                organizationId,
                policy: {
                    requireMfa: true,
                    requireAdminPasskey: false,
                    requireStepUpForExport: true,
                    restrictExternalSharing: false,
                    restrictQuickUnlock: true,
                    sessionTimeoutMinutes: 30,
                    requireDeviceApproval: false,
                },
                vaultGovernanceDefaults,
                updatedAt: null,
            });
        }

        return res.json({
            organizationId: policy.organizationId,
            policy: {
                requireMfa: policy.requireMfa,
                requireAdminPasskey: policy.requireAdminPasskey,
                requireStepUpForExport: policy.requireStepUpForExport,
                restrictExternalSharing: policy.restrictExternalSharing,
                restrictQuickUnlock: policy.restrictQuickUnlock,
                sessionTimeoutMinutes: policy.sessionTimeoutMinutes,
                requireDeviceApproval: policy.requireDeviceApproval,
            },
            vaultGovernanceDefaults,
            updatedAt: policy.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/policy-engine/rules', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canReadPolicy = AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())
            || hasMembershipAdminCapability(actorMembership, metadata, 'policy_read');
        if (!canReadPolicy) {
            return errorResponse(res, 403, 'Policy engine access requires delegated policy-read scope.', 'ORG_FORBIDDEN');
        }
        const snapshot = resolvePolicyEngineStateFromMetadata(metadata);
        return res.json({
            organizationId: organization.id,
            rules: snapshot.rules,
            updatedAt: snapshot.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/policy-engine/rules', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const nextRules = sanitizePolicyEngineRules(req.body?.rules);
        const nowIso = new Date().toISOString();
        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const canWritePolicy = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, existingMetadata, 'policy_write');
        if (!canWritePolicy) {
            return errorResponse(res, 403, 'Policy engine update requires delegated policy-write scope.', 'ORG_FORBIDDEN');
        }
        const nextMetadata = {
            ...existingMetadata,
            policyEngine: {
                rules: nextRules,
                updatedAt: nowIso,
            },
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'policy_engine_rules_updated',
                targetType: 'organization_policy_engine',
                targetId: organizationId,
                metadata: {
                    ruleCount: nextRules.length,
                    enabledRuleCount: nextRules.filter((rule) => Boolean(rule.enabled)).length,
                    highPriorityRuleCount: nextRules.filter((rule) => Number(rule.priority) <= 10).length,
                },
            });
        });

        return res.json({
            organizationId,
            rules: nextRules,
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/approvals/config', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!APPROVAL_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Approval config access requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const approvals = resolveApprovalStateFromMetadata(metadata, new Date().toISOString());
        return res.json({
            organizationId,
            config: approvals.config,
            updatedAt: approvals.config.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/approvals/config', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Approval config update requires owner/admin role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const nowIso = new Date().toISOString();
        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const currentApprovals = resolveApprovalStateFromMetadata(existingMetadata, nowIso);
        const nextConfig = sanitizeApprovalConfig({
            ...currentApprovals.config,
            ...toObjectOrEmpty(req.body?.config),
            updatedAt: nowIso,
        });
        const nextMetadata = {
            ...existingMetadata,
            approvals: {
                config: nextConfig,
                decisions: currentApprovals.decisions,
            },
        };
        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'approval_config_updated',
                targetType: 'organization_approval_config',
                targetId: organizationId,
                metadata: {
                    matrixCount: nextConfig.matrix.length,
                    highRiskRequiredApprovals: resolveApprovalMatrixRule(nextConfig, 'high').requiredApprovals,
                    criticalRiskRequiredApprovals: resolveApprovalMatrixRule(nextConfig, 'critical').requiredApprovals,
                },
            });
        });
        return res.json({
            organizationId,
            config: nextConfig,
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/approvals/queue', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!APPROVAL_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Approval queue requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        let queue = await getPendingGrantIssuanceQueue(organizationId);
        if (!hasPrivilegedRole(actorMembership)) {
            const actorVaultMap = await getAccessibleVaultMap(organizationId, actorMembership);
            const manageableVaultIds = new Set(
                Array.from(actorVaultMap.entries())
                    .filter(([, permissions]) => permissions.canManage)
                    .map(([vaultId]) => vaultId)
            );
            queue = queue.filter((entry) => manageableVaultIds.has(entry.vaultId));
        }

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const nowIso = new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const approvalState = resolveApprovalStateFromMetadata(metadata, nowIso);

        const pending = queue.map((entry) => {
            const approvalRiskState = resolveVaultApprovalRiskState(metadata, entry.vaultId, entry.permissions);
            const riskLevel = approvalRiskState.riskLevel;
            const matrixRule = resolveApprovalMatrixRule(approvalState.config, riskLevel);
            const requestKey = createApprovalRequestKey(entry.memberId, entry.vaultId);
            const record = sanitizeApprovalDecisionRecord(
                approvalState.decisions[requestKey],
                requestKey,
                nowIso
            );
            const approvedCount = record.approvals.filter((event) => event.decision === 'approve').length;
            const deniedCount = record.approvals.filter((event) => event.decision === 'deny').length;
            const requiredApprovals = matrixRule.requiredApprovals;
            const ownerApprovals = record.approvals.filter(
                (event) => event.decision === 'approve' && event.actorRole === 'owner'
            ).length;
            const approvalRecord = normalizeApprovalBindingRecord(record, requestKey);
            const approvalBindingDigest = buildApprovalBindingDigest(approvalRecord, requestKey);
            const approvalBindingReady = isApprovalBindingReady(approvalRecord);
            const ownerRequirementPending = matrixRule.requireOwner && ownerApprovals < 1;
            const readyByCount = approvedCount >= requiredApprovals;
            const readyForIssuance = deniedCount === 0 && readyByCount && !ownerRequirementPending;
            const escalateAt = record.escalateAt || (() => {
                const baseTs = new Date(record.createdAt || nowIso).getTime();
                if (!Number.isFinite(baseTs)) return '';
                return new Date(baseTs + matrixRule.escalateAfterMinutes * 60 * 1000).toISOString();
            })();
            const isEscalated = Boolean(
                escalateAt
                && new Date(escalateAt).getTime() <= Date.now()
                && !readyForIssuance
                && deniedCount === 0
            );
            return {
                ...entry,
                requestKey,
                riskLevel,
                requiredApprovals,
                approvedCount,
                deniedCount,
                ownerRequirementPending,
                readyForIssuance,
                status: deniedCount > 0
                    ? 'denied'
                    : readyForIssuance
                        ? 'ready'
                        : isEscalated
                            ? 'escalated'
                            : 'pending',
                escalateAt,
                canActorDecide: matrixRule.allowedRoles.includes(String(actorMembership.role || '').toLowerCase())
                    && actorMembership.id !== entry.memberId,
                allowedRoles: matrixRule.allowedRoles,
                approvals: record.approvals,
                approvalBinding: {
                    requestKey,
                    digest: approvalBindingDigest,
                    ready: approvalBindingReady && !ownerRequirementPending,
                    status: approvalRecord.status,
                    requiredByPolicyForV3Grants: ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS,
                    rootContractBindingRequiredByPolicy: ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS,
                },
                vaultGovernance: {
                    sensitivity: approvalRiskState.effective.sensitivity,
                    accessApprovalMode: approvalRiskState.effective.accessApprovalMode,
                    effectiveApprovalRisk: approvalRiskState.effective.effectiveApprovalRisk,
                },
            };
        });

        return res.json({
            pending,
            total: pending.length,
            config: approvalState.config,
            generatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/approvals/grants/:memberId/:vaultId/decision', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const memberId = String(req.params.memberId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const decision = String(req.body?.decision || '').trim().toLowerCase();
    const reason = sanitizeText(req.body?.reason, 300);

    if (!organizationId || !memberId || !vaultId) {
        return errorResponse(res, 400, 'orgId, memberId, and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!ORG_APPROVAL_DECISIONS.has(decision)) {
        return errorResponse(res, 400, 'decision must be approve or deny.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!APPROVAL_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Approval decision requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        if (actorMembership.id === memberId) {
            return errorResponse(res, 403, 'Self-approval is not allowed.', 'ORG_FORBIDDEN');
        }

        let queue = await getPendingGrantIssuanceQueue(organizationId);
        if (!hasPrivilegedRole(actorMembership)) {
            const actorVaultMap = await getAccessibleVaultMap(organizationId, actorMembership);
            const manageableVaultIds = new Set(
                Array.from(actorVaultMap.entries())
                    .filter(([, permissions]) => permissions.canManage)
                    .map(([id]) => id)
            );
            queue = queue.filter((entry) => manageableVaultIds.has(entry.vaultId));
        }
        const target = queue.find((entry) => entry.memberId === memberId && entry.vaultId === vaultId);
        if (!target) {
            return errorResponse(res, 404, 'Approval request not found or already resolved.', 'ORG_NOT_FOUND');
        }

        const nowIso = new Date().toISOString();
        const requestKey = createApprovalRequestKey(memberId, vaultId);
        const result = await prisma.$transaction(async (tx) => {
            const organization = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            });
            if (!organization) {
                throw createOrgValidationError('Organization not found.', 'ORG_NOT_FOUND', 404);
            }
            const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const approvalState = resolveApprovalStateFromMetadata(existingMetadata, nowIso);
            const approvalRiskState = resolveVaultApprovalRiskState(existingMetadata, target.vaultId, target.permissions);
            const riskLevel = approvalRiskState.riskLevel;
            const matrixRule = resolveApprovalMatrixRule(approvalState.config, riskLevel);
            const actorRole = String(actorMembership.role || '').toLowerCase();
            if (!matrixRule.allowedRoles.includes(actorRole)) {
                throw createOrgValidationError(
                    `Current role cannot decide ${riskLevel} risk requests.`,
                    'ORG_FORBIDDEN',
                    403
                );
            }

            const merged = mergeApprovalDecision({
                existingRecord: approvalState.decisions[requestKey],
                memberId,
                vaultId,
                riskLevel,
                requiredApprovals: matrixRule.requiredApprovals,
                escalateAfterMinutes: matrixRule.escalateAfterMinutes,
                actorMemberId: actorMembership.id,
                actorRole,
                decision,
                reason: reason || `${decision}_from_approvals_queue`,
                nowIso,
            });

            const ownerApprovals = merged.record.approvals.filter(
                (event) => event.decision === 'approve' && event.actorRole === 'owner'
            ).length;
            const ownerRequirementPending = matrixRule.requireOwner && ownerApprovals < 1;
            const readyForIssuance = merged.readyForIssuance && !ownerRequirementPending;
            if (merged.record.status === 'ready' && ownerRequirementPending) {
                merged.record.status = 'pending_owner';
            }
            approvalState.decisions[requestKey] = merged.record;
            const approvalBindingRecord = normalizeApprovalBindingRecord(merged.record, requestKey);
            const approvalBindingDigest = buildApprovalBindingDigest(approvalBindingRecord, requestKey);
            const approvalBindingReady = isApprovalBindingReady(approvalBindingRecord) && !ownerRequirementPending;

            let deniedGrantId = '';
            let deniedGrantVersion = 0;
            if (decision === 'deny') {
                const latest = await tx.organizationAccessGrant.findFirst({
                    where: {
                        organizationId,
                        vaultId,
                        organizationMemberId: memberId,
                    },
                    orderBy: {
                        grantVersion: 'desc',
                    },
                    select: {
                        grantVersion: true,
                    },
                });
                deniedGrantVersion = Number(latest?.grantVersion || 0) + 1;
                const deniedGrantCiphertext = Buffer.from(JSON.stringify({
                    v: 1,
                    kind: 'grant-denied',
                    memberId,
                    vaultId,
                    deniedAt: nowIso,
                    reason: reason || 'approval_denied',
                }), 'utf8').toString('base64');
                const deniedGrant = await tx.organizationAccessGrant.create({
                    data: {
                        organizationId,
                        vaultId,
                        organizationMemberId: memberId,
                        grantVersion: deniedGrantVersion,
                        grantCiphertext: protectAtRest(deniedGrantCiphertext, 'access_grant_ciphertext'),
                        status: 'denied',
                        revokedAt: new Date(),
                    },
                    select: {
                        id: true,
                    },
                });
                deniedGrantId = deniedGrant.id;
            }

            const nextMetadata = {
                ...existingMetadata,
                approvals: {
                    config: approvalState.config,
                    decisions: approvalState.decisions,
                },
            };
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'approval_decision_recorded',
                targetType: 'organization_approval_request',
                targetId: requestKey,
                metadata: {
                    memberId,
                    vaultId,
                    riskLevel,
                    decision,
                    requiredApprovals: matrixRule.requiredApprovals,
                    approvedCount: merged.approvedCount,
                    deniedCount: merged.deniedCount,
                    readyForIssuance,
                    ownerRequirementPending,
                    approvalBindingDigest,
                    approvalBindingReady,
                    reason: reason || '',
                },
            });

            if (decision === 'deny' && deniedGrantId) {
                await logOrgActivity(tx, {
                    organizationId,
                    actorMemberId: actorMembership.id,
                    actionType: 'access_grant_denied',
                    targetType: 'organization_access_grant',
                    targetId: deniedGrantId,
                    metadata: {
                        vaultId,
                        memberId,
                        grantVersion: deniedGrantVersion,
                        reason: reason || 'approval_denied',
                    },
                });
            } else if (readyForIssuance) {
                await logOrgActivity(tx, {
                    organizationId,
                    actorMemberId: actorMembership.id,
                    actionType: 'approval_request_ready_for_issuance',
                    targetType: 'organization_approval_request',
                    targetId: requestKey,
                    metadata: {
                        memberId,
                        vaultId,
                        riskLevel,
                        requiredApprovals: matrixRule.requiredApprovals,
                        approvedCount: merged.approvedCount,
                    },
                });
            }

            return {
                requestKey,
                status: merged.record.status,
                riskLevel,
                requiredApprovals: matrixRule.requiredApprovals,
                approvedCount: merged.approvedCount,
                deniedCount: merged.deniedCount,
                readyForIssuance,
                ownerRequirementPending,
                approvals: merged.record.approvals,
                escalateAt: merged.record.escalateAt,
                approvalBinding: {
                    requestKey,
                    digest: approvalBindingDigest,
                    ready: approvalBindingReady,
                    status: approvalBindingRecord.status,
                    requiredByPolicyForV3Grants: ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS,
                    rootContractBindingRequiredByPolicy: ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS,
                },
            };
        });

        return res.json(result);
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/reports/templates', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_READ_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Report template access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        return res.json({
            organizationId,
            templates: reporting.templates,
            updatedAt: reporting.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/reports/templates', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_TEMPLATE_WRITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Report template update requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const nowIso = new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const nextTemplates = (Array.isArray(req.body?.templates) ? req.body.templates : [])
            .map((entry, index) => sanitizeReportTemplate(entry, index))
            .slice(0, 100)
            .map((entry) => ({
                ...entry,
                createdAt: entry.createdAt || nowIso,
                updatedAt: nowIso,
            }));
        const nextReporting = {
            ...reporting,
            templates: nextTemplates,
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            reporting: nextReporting,
        };
        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_templates_updated',
                targetType: 'organization_reporting',
                targetId: organizationId,
                metadata: {
                    templateCount: nextTemplates.length,
                },
            });
        });
        return res.json({
            organizationId,
            templates: nextTemplates,
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/reports/schedules', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_READ_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Report schedule access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        return res.json({
            organizationId,
            schedules: reporting.schedules,
            updatedAt: reporting.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/reports/schedules', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Report schedule update requires owner/admin role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const nowIso = new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const nextSchedules = (Array.isArray(req.body?.schedules) ? req.body.schedules : [])
            .map((entry, index) => sanitizeReportSchedule(entry, index))
            .slice(0, 100)
            .map((entry) => ({
                ...entry,
                createdAt: entry.createdAt || nowIso,
                updatedAt: nowIso,
            }));
        const nextReporting = {
            ...reporting,
            schedules: nextSchedules,
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            reporting: nextReporting,
        };
        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_schedules_updated',
                targetType: 'organization_reporting',
                targetId: organizationId,
                metadata: {
                    scheduleCount: nextSchedules.length,
                    enabledCount: nextSchedules.filter((entry) => Boolean(entry.enabled)).length,
                },
            });
        });
        return res.json({
            organizationId,
            schedules: nextSchedules,
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/reports/compliance', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_READ_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Compliance-report access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const requestedLimit = parsePositiveInt(req.query?.limit, 50);
        const limit = Math.max(1, Math.min(300, requestedLimit));
        const statusFilterRaw = String(req.query?.status || '').trim().toLowerCase();
        const statusFilter = ORG_REPORT_ATTESTATION_STATUSES.has(statusFilterRaw) ? statusFilterRaw : '';
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const allAttestations = Array.isArray(reporting.attestations) ? reporting.attestations : [];
        const filteredAttestations = allAttestations
            .filter((entry) => (statusFilter ? String(entry.status || '') === statusFilter : true));
        const attestations = filteredAttestations.slice(0, limit);
        return res.json({
            organizationId,
            controlMappings: reporting.controlMappings,
            reviewWorkflow: reporting.complianceReviewWorkflow,
            attestations,
            totalAttestations: filteredAttestations.length,
            stats: buildReportComplianceStats(reporting),
            updatedAt: reporting.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/reports/compliance/control-mappings', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_TEMPLATE_WRITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Control mapping update requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const nowIso = new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const previousById = new Map((Array.isArray(reporting.controlMappings) ? reporting.controlMappings : [])
            .map((entry) => [sanitizeText(entry.id, 120), entry]));
        const nextControlMappings = (Array.isArray(req.body?.controlMappings) ? req.body.controlMappings : [])
            .map((entry, index) => sanitizeReportControlMapping(entry, index))
            .slice(0, ORG_REPORT_CONTROL_MAPPING_MAX_ENTRIES)
            .map((entry) => {
                const previous = previousById.get(entry.id);
                return {
                    ...entry,
                    createdAt: entry.createdAt || toIsoDateOrEmpty(previous?.createdAt) || nowIso,
                    updatedAt: nowIso,
                };
            });
        const nextReporting = {
            ...reporting,
            controlMappings: nextControlMappings,
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            reporting: nextReporting,
        };
        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_compliance_control_mappings_updated',
                targetType: 'organization_reporting',
                targetId: organizationId,
                metadata: {
                    mappingCount: nextControlMappings.length,
                    frameworks: Array.from(new Set(nextControlMappings.map((entry) => entry.framework))).slice(0, 20),
                    mappedCount: nextControlMappings.filter((entry) => entry.status === 'mapped' || entry.status === 'approved' || entry.status === 'attested').length,
                },
            });
        });
        return res.json({
            organizationId,
            controlMappings: nextControlMappings,
            stats: buildReportComplianceStats(nextReporting),
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/reports/compliance/review-workflow', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_READ_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Compliance workflow access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        return res.json({
            organizationId,
            reviewWorkflow: reporting.complianceReviewWorkflow,
            stats: buildReportComplianceStats(reporting),
            updatedAt: reporting.complianceReviewWorkflow.updatedAt || reporting.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/reports/compliance/review-workflow', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Compliance workflow update requires owner/admin role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const nowIso = new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const incomingWorkflow = toObjectOrEmpty(req.body?.reviewWorkflow || req.body);
        const nextReviewWorkflow = sanitizeReportComplianceReviewWorkflow({
            ...reporting.complianceReviewWorkflow,
            ...incomingWorkflow,
            updatedAt: nowIso,
            updatedByMemberId: actorMembership.id,
        }, DEFAULT_ORG_REPORTING.complianceReviewWorkflow);
        const nextReporting = {
            ...reporting,
            complianceReviewWorkflow: nextReviewWorkflow,
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            reporting: nextReporting,
        };
        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_compliance_review_workflow_updated',
                targetType: 'organization_reporting',
                targetId: organizationId,
                metadata: {
                    enabled: nextReviewWorkflow.enabled,
                    autoCreateFromEvidencePacks: nextReviewWorkflow.autoCreateFromEvidencePacks,
                    requireOwnerApproval: nextReviewWorkflow.requireOwnerApproval,
                    minReviewerApprovals: nextReviewWorkflow.minReviewerApprovals,
                    maxOpenAttestations: nextReviewWorkflow.maxOpenAttestations,
                },
            });
        });
        return res.json({
            organizationId,
            reviewWorkflow: nextReviewWorkflow,
            stats: buildReportComplianceStats(nextReporting),
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/reports/compliance/attestations', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_RUN_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Attestation creation requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const nowIso = new Date().toISOString();
        const payload = toObjectOrEmpty(req.body?.attestation || req.body);
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const reviewWorkflow = sanitizeReportComplianceReviewWorkflow(
            reporting.complianceReviewWorkflow,
            DEFAULT_ORG_REPORTING.complianceReviewWorkflow
        );
        const mappingId = sanitizeText(payload.mappingId, 120);
        const evidencePackId = sanitizeText(payload.evidencePackId, 120);
        const controlMapping = mappingId
            ? reporting.controlMappings.find((entry) => entry.id === mappingId)
            : null;
        if (mappingId && !controlMapping) {
            return errorResponse(res, 404, 'Control mapping not found.', 'ORG_NOT_FOUND');
        }
        const evidencePack = evidencePackId
            ? reporting.evidencePacks.find((entry) => entry.id === evidencePackId)
            : null;
        if (evidencePackId && !evidencePack) {
            return errorResponse(res, 404, 'Evidence pack not found.', 'ORG_NOT_FOUND');
        }
        const reportTypeCandidate = String(
            payload.reportType
            || controlMapping?.reportTypes?.[0]
            || evidencePack?.reportType
            || ''
        ).trim().toLowerCase();
        if (!ORG_REPORT_TYPES.has(reportTypeCandidate)) {
            return errorResponse(res, 400, 'Valid reportType is required for attestation.', 'ORG_VALIDATION_FAILED');
        }
        const openCount = (Array.isArray(reporting.attestations) ? reporting.attestations : [])
            .map((entry, index) => sanitizeReportAttestation(entry, index, {
                workflow: reviewWorkflow,
                defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
            }))
            .filter((entry) => entry.status === 'pending_review')
            .length;
        if (openCount >= reviewWorkflow.maxOpenAttestations) {
            return errorResponse(res, 409, 'Open attestation limit reached. Review pending items before creating more.', 'ORG_CONFLICT');
        }
        const nextAttestation = sanitizeReportAttestation({
            id: sanitizeText(payload.id, 120) || `attestation_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
            mappingId: controlMapping?.id || mappingId,
            framework: controlMapping?.framework || payload.framework || 'custom',
            controlId: controlMapping?.controlId || payload.controlId || '',
            controlTitle: controlMapping?.controlTitle || payload.controlTitle || '',
            reportType: reportTypeCandidate,
            evidencePackId: evidencePack?.id || evidencePackId,
            evidencePackDigest: evidencePack?.digest || payload.evidencePackDigest || '',
            status: 'pending_review',
            requiredApprovals: payload.requiredApprovals || reviewWorkflow.minReviewerApprovals,
            summary: payload.summary || `Review ${reportTypeCandidate} evidence for compliance control.`,
            reviews: [],
            createdByMemberId: actorMembership.id,
            createdAt: nowIso,
            updatedAt: nowIso,
        }, 0, {
            workflow: reviewWorkflow,
            defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
        });
        const nextReporting = {
            ...reporting,
            attestations: appendReportAttestation(reporting.attestations, nextAttestation, {
                workflow: reviewWorkflow,
                defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
                maxEntries: ORG_REPORT_ATTESTATION_MAX_ENTRIES,
            }),
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            reporting: nextReporting,
        };
        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_compliance_attestation_created',
                targetType: 'organization_reporting',
                targetId: nextAttestation.id,
                metadata: {
                    mappingId: nextAttestation.mappingId,
                    framework: nextAttestation.framework,
                    controlId: nextAttestation.controlId,
                    reportType: nextAttestation.reportType,
                    evidencePackId: nextAttestation.evidencePackId,
                    requiredApprovals: nextAttestation.requiredApprovals,
                },
            });
        });
        return res.json({
            organizationId,
            attestation: nextAttestation,
            stats: buildReportComplianceStats(nextReporting),
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/reports/compliance/attestations/:attestationId/decision', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const attestationId = sanitizeText(req.params.attestationId, 120);
    if (!organizationId || !attestationId) {
        return errorResponse(res, 400, 'orgId and attestationId are required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_TEMPLATE_WRITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Attestation decision requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const decisionRaw = String(req.body?.decision || '').trim().toLowerCase();
        if (!ORG_REPORT_ATTESTATION_DECISIONS.has(decisionRaw)) {
            return errorResponse(res, 400, 'decision must be approve or reject.', 'ORG_VALIDATION_FAILED');
        }
        const decision = sanitizeReportAttestationDecision(decisionRaw, 'approve');
        const reason = sanitizeText(req.body?.reason, 400);
        const nowIso = new Date().toISOString();
        const result = await prisma.$transaction(async (tx) => {
            const organization = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            });
            if (!organization) {
                throw createOrgValidationError('Organization not found.', 'ORG_NOT_FOUND', 404);
            }
            const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const reporting = resolveReportSettingsFromMetadata(metadata);
            const reviewWorkflow = sanitizeReportComplianceReviewWorkflow(
                reporting.complianceReviewWorkflow,
                DEFAULT_ORG_REPORTING.complianceReviewWorkflow
            );
            const currentAttestation = (Array.isArray(reporting.attestations) ? reporting.attestations : [])
                .map((entry, index) => sanitizeReportAttestation(entry, index, {
                    workflow: reviewWorkflow,
                    defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
                }))
                .find((entry) => entry.id === attestationId);
            if (!currentAttestation) {
                throw createOrgValidationError('Attestation not found.', 'ORG_NOT_FOUND', 404);
            }
            const nextReviews = [
                ...(Array.isArray(currentAttestation.reviews) ? currentAttestation.reviews : [])
                    .filter((entry) => String(entry.actorMemberId || '') !== String(actorMembership.id || '')),
                {
                    actorMemberId: actorMembership.id,
                    actorRole: String(actorMembership.role || '').toLowerCase(),
                    decision,
                    reason,
                    decidedAt: nowIso,
                },
            ];
            const nextAttestation = sanitizeReportAttestation({
                ...currentAttestation,
                status: decision === 'reject' ? 'rejected' : currentAttestation.status,
                decisionReason: reason || currentAttestation.decisionReason,
                decidedByMemberId: actorMembership.id,
                decidedAt: nowIso,
                updatedAt: nowIso,
                reviews: nextReviews,
            }, 0, {
                workflow: reviewWorkflow,
                defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
            });
            let nextControlMappings = Array.isArray(reporting.controlMappings) ? reporting.controlMappings : [];
            if (nextAttestation.status === 'approved' && nextAttestation.mappingId) {
                nextControlMappings = nextControlMappings.map((entry, index) => {
                    const normalized = sanitizeReportControlMapping(entry, index);
                    if (normalized.id !== nextAttestation.mappingId) return normalized;
                    const linkedEvidencePackIds = Array.from(new Set([
                        ...(Array.isArray(normalized.linkedEvidencePackIds) ? normalized.linkedEvidencePackIds : []),
                        nextAttestation.evidencePackId,
                    ].filter(Boolean))).slice(0, 200);
                    return {
                        ...normalized,
                        status: 'attested',
                        lastReviewedAt: nowIso,
                        linkedEvidencePackIds,
                        updatedAt: nowIso,
                    };
                });
            }
            const nextReporting = {
                ...reporting,
                controlMappings: nextControlMappings,
                attestations: appendReportAttestation(reporting.attestations, nextAttestation, {
                    workflow: reviewWorkflow,
                    defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
                    maxEntries: ORG_REPORT_ATTESTATION_MAX_ENTRIES,
                }),
                updatedAt: nowIso,
            };
            const nextMetadata = {
                ...metadata,
                reporting: nextReporting,
            };
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_compliance_attestation_decided',
                targetType: 'organization_reporting',
                targetId: nextAttestation.id,
                metadata: {
                    decision,
                    reason,
                    status: nextAttestation.status,
                    approvalCount: nextAttestation.approvalCount,
                    requiredApprovals: nextAttestation.requiredApprovals,
                    ownerApprovalCaptured: nextAttestation.ownerApprovalCaptured,
                    mappingId: nextAttestation.mappingId,
                },
            });
            return {
                reporting: nextReporting,
                attestation: nextAttestation,
            };
        });
        return res.json({
            organizationId,
            attestation: result.attestation,
            stats: buildReportComplianceStats(result.reporting),
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/reports/evidence-packs', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_READ_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Evidence pack access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const requestedLimit = parsePositiveInt(req.query?.limit, 20);
        const limit = Math.max(1, Math.min(100, requestedLimit));
        const reportTypeFilterRaw = String(req.query?.type || '').trim().toLowerCase();
        const reportTypeFilter = ORG_REPORT_TYPES.has(reportTypeFilterRaw) ? reportTypeFilterRaw : '';

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const filteredPacks = (Array.isArray(reporting.evidencePacks) ? reporting.evidencePacks : [])
            .filter((entry) => (reportTypeFilter ? String(entry.reportType || '') === reportTypeFilter : true));
        const packs = filteredPacks.slice(0, limit);
        return res.json({
            organizationId,
            evidencePacks: packs,
            total: filteredPacks.length,
            automation: reporting.evidencePackAutomation,
            complianceStats: buildReportComplianceStats(reporting),
            reviewWorkflow: reporting.complianceReviewWorkflow,
            updatedAt: reporting.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/reports/evidence-packs/:evidencePackId/export', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const evidencePackId = sanitizeText(req.params.evidencePackId, 120);
    if (!organizationId || !evidencePackId) {
        return errorResponse(res, 400, 'orgId and evidencePackId are required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_READ_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Evidence-pack export requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const exportGate = await enforceOrganizationExportPolicy({
            req,
            res,
            organizationId,
            membership: actorMembership,
        });
        if (exportGate !== true) return exportGate;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const evidencePacks = Array.isArray(reporting.evidencePacks) ? reporting.evidencePacks : [];
        const evidencePack = evidencePacks.find((entry) => String(entry?.id || '') === evidencePackId);
        if (!evidencePack) {
            return errorResponse(res, 404, 'Evidence pack not found.', 'ORG_NOT_FOUND');
        }

        const linkedAttestations = (Array.isArray(reporting.attestations) ? reporting.attestations : [])
            .filter((entry) => String(entry?.evidencePackId || '') === evidencePackId)
            .slice(0, 800);
        const linkedMappingIds = new Set(linkedAttestations
            .map((entry) => sanitizeText(entry?.mappingId, 120))
            .filter(Boolean));
        const linkedControlMappings = (Array.isArray(reporting.controlMappings) ? reporting.controlMappings : [])
            .filter((entry) => {
                const mappingId = sanitizeText(entry?.id, 120);
                if (linkedMappingIds.has(mappingId)) return true;
                const linkedEvidencePackIds = Array.isArray(entry?.linkedEvidencePackIds) ? entry.linkedEvidencePackIds : [];
                return linkedEvidencePackIds.includes(evidencePackId);
            })
            .slice(0, ORG_REPORT_CONTROL_MAPPING_MAX_ENTRIES);

        const nowIso = new Date().toISOString();
        const exportPayload = {
            v: 1,
            kind: 'zerokey-org-evidence-pack-export-v1',
            organizationId,
            evidencePackId,
            exportedAt: nowIso,
            exportedByMemberId: actorMembership.id,
            evidencePack,
            compliance: {
                stats: buildReportComplianceStats(reporting),
                linkedAttestationCount: linkedAttestations.length,
                linkedControlMappingCount: linkedControlMappings.length,
                linkedAttestations,
                linkedControlMappings,
            },
        };
        const signedResult = orgReportEvidenceExportService.createSignedEvidencePackExportEnvelope(exportPayload);
        if (!signedResult.ok) {
            return errorResponse(
                res,
                503,
                signedResult.error || 'Evidence-pack export signing is not configured.',
                signedResult.code || 'ORG_REPORT_EVIDENCE_EXPORT_SIGNING_FAILED'
            );
        }

        await logOrgActivity(prisma, {
            organizationId,
            actorMemberId: actorMembership.id,
            actionType: 'report_evidence_pack_exported',
            targetType: 'organization_reporting',
            targetId: evidencePackId,
            metadata: {
                digest: sanitizeText(evidencePack.digest, 80),
                reportType: sanitizeText(evidencePack.reportType, 80),
                rowCount: clampInt(evidencePack.rowCount, 0, 5000000, 0),
                linkedAttestationCount: linkedAttestations.length,
                linkedControlMappingCount: linkedControlMappings.length,
                signatureAlgorithm: sanitizeText(signedResult.signature?.algorithm, 40),
                signatureKeyId: sanitizeText(signedResult.signature?.keyId, 80),
            },
        });

        return res.json({
            organizationId,
            evidencePackId,
            signedExport: signedResult.signedExport,
            exportedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/reports/evidence-packs/export/verify', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_READ_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Evidence-pack export verification requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        const signedExport = toObjectOrEmpty(req.body?.signedExport || req.body);
        const verification = orgReportEvidenceExportService.verifySignedEvidencePackExportEnvelope(signedExport);
        const exportOrgId = sanitizeText(signedExport.organizationId, 120);
        if (exportOrgId && exportOrgId !== organizationId) {
            return errorResponse(
                res,
                403,
                'Evidence-pack export belongs to a different organization.',
                'ORG_FORBIDDEN'
            );
        }

        return res.status(verification.valid ? 200 : 400).json({
            organizationId,
            verification,
            verifiedAt: new Date().toISOString(),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/reports/evidence-packs/automation', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_READ_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Evidence-pack automation access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        return res.json({
            organizationId,
            automation: reporting.evidencePackAutomation,
            updatedAt: reporting.evidencePackAutomation.updatedAt || reporting.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/reports/evidence-packs/automation', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Evidence-pack automation update requires owner/admin role.', 'ORG_FORBIDDEN');
        }
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const nowIso = new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const incomingAutomation = toObjectOrEmpty(req.body?.automation || req.body);
        const nextAutomation = sanitizeReportEvidencePackAutomation({
            ...reporting.evidencePackAutomation,
            ...incomingAutomation,
            updatedAt: nowIso,
            updatedByMemberId: actorMembership.id,
        }, DEFAULT_ORG_REPORTING.evidencePackAutomation);
        const nextReporting = {
            ...reporting,
            evidencePackAutomation: nextAutomation,
            evidencePacks: (Array.isArray(reporting.evidencePacks) ? reporting.evidencePacks : [])
                .slice(0, nextAutomation.maxPacks),
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            reporting: nextReporting,
        };
        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_evidence_pack_automation_updated',
                targetType: 'organization_reporting',
                targetId: organizationId,
                metadata: {
                    enabled: nextAutomation.enabled,
                    autoGenerateOnScheduleRun: nextAutomation.autoGenerateOnScheduleRun,
                    autoGenerateOnReportGenerate: nextAutomation.autoGenerateOnReportGenerate,
                    maxPacks: nextAutomation.maxPacks,
                    sampleRowLimit: nextAutomation.sampleRowLimit,
                },
            });
        });
        return res.json({
            organizationId,
            automation: nextAutomation,
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/reports/evidence-packs/generate', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_RUN_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Evidence-pack generation requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const exportGate = await enforceOrganizationExportPolicy({
            req,
            res,
            organizationId,
            membership: actorMembership,
        });
        if (exportGate !== true) return exportGate;

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const scheduleId = sanitizeText(req.body?.scheduleId, 120);
        const templateIdInput = sanitizeText(req.body?.templateId, 120);
        const schedule = scheduleId
            ? reporting.schedules.find((entry) => entry.id === scheduleId)
            : null;
        const templateId = templateIdInput || schedule?.templateId || '';
        const template = templateId
            ? reporting.templates.find((entry) => entry.id === templateId)
            : null;
        const reportType = ORG_REPORT_TYPES.has(String(req.body?.type || '').trim().toLowerCase())
            ? String(req.body?.type || '').trim().toLowerCase()
            : template?.type
                || schedule?.type
                || 'admin_activity';
        const rangeDays = clampInt(req.body?.rangeDays, 1, 3650, template?.rangeDays || 30);
        const roleFilter = String(req.body?.roleFilter || template?.roleFilter || 'all').trim().toLowerCase();
        const actionFilter = sanitizeText(req.body?.actionFilter || template?.actionFilter, 120);
        const targetTypeFilter = sanitizeText(req.body?.targetTypeFilter || template?.targetTypeFilter, 120);
        const limit = clampInt(req.body?.limit, 1, 5000, 2000);
        const rows = await buildOrganizationReportRows({
            organizationId,
            reportType,
            rangeDays,
            roleFilter,
            actionFilter,
            targetTypeFilter,
            limit,
        });
        const automation = sanitizeReportEvidencePackAutomation(
            reporting.evidencePackAutomation,
            DEFAULT_ORG_REPORTING.evidencePackAutomation
        );
        const reviewWorkflow = sanitizeReportComplianceReviewWorkflow(
            reporting.complianceReviewWorkflow,
            DEFAULT_ORG_REPORTING.complianceReviewWorkflow
        );
        const evidencePack = buildReportEvidencePack({
            reportType,
            rangeDays,
            roleFilter,
            actionFilter,
            targetTypeFilter,
            rows,
            actorMemberId: actorMembership.id,
            trigger: 'manual',
            scheduleId: schedule?.id || '',
            templateId: template?.id || '',
            metadata,
            sampleRowLimit: automation.sampleRowLimit,
        });
        const nowIso = new Date().toISOString();
        const autoCreatedAttestations = buildComplianceAttestationsFromEvidencePack({
            reporting,
            evidencePack,
            actorMemberId: actorMembership.id,
            nowIso,
        });
        let nextAttestations = Array.isArray(reporting.attestations) ? reporting.attestations : [];
        for (const attestation of autoCreatedAttestations) {
            nextAttestations = appendReportAttestation(nextAttestations, attestation, {
                workflow: reviewWorkflow,
                defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
                maxEntries: ORG_REPORT_ATTESTATION_MAX_ENTRIES,
            });
        }
        const nextReporting = {
            ...reporting,
            evidencePacks: appendReportEvidencePack(reporting.evidencePacks, evidencePack, {
                maxPacks: automation.maxPacks,
                sampleRowLimit: automation.sampleRowLimit,
            }),
            attestations: nextAttestations,
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            reporting: nextReporting,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_evidence_pack_generated',
                targetType: 'organization_reporting',
                targetId: evidencePack.id,
                metadata: {
                    reportType,
                    rangeDays,
                    rowCount: evidencePack.rowCount,
                    trigger: evidencePack.trigger,
                    scheduleId: evidencePack.scheduleId,
                    templateId: evidencePack.templateId,
                    digest: evidencePack.digest,
                },
            });
            if (autoCreatedAttestations.length > 0) {
                await logOrgActivity(tx, {
                    organizationId,
                    actorMemberId: actorMembership.id,
                    actionType: 'report_compliance_attestation_created',
                    targetType: 'organization_reporting',
                    targetId: autoCreatedAttestations[0].id,
                    metadata: {
                        source: 'evidence_pack_generate',
                        evidencePackId: evidencePack.id,
                        createdCount: autoCreatedAttestations.length,
                        mappingIds: autoCreatedAttestations.map((entry) => entry.mappingId).filter(Boolean).slice(0, 30),
                    },
                });
            }
        });

        return res.json({
            organizationId,
            evidencePack,
            total: nextReporting.evidencePacks.length,
            autoCreatedAttestations,
            autoCreatedAttestationCount: autoCreatedAttestations.length,
            complianceStats: buildReportComplianceStats(nextReporting),
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/reports/generate', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_RUN_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Report generation requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const exportGate = await enforceOrganizationExportPolicy({
            req,
            res,
            organizationId,
            membership: actorMembership,
        });
        if (exportGate !== true) return exportGate;

        const reportType = String(req.body?.type || '').trim().toLowerCase();
        if (!ORG_REPORT_TYPES.has(reportType)) {
            return errorResponse(res, 400, 'Unsupported report type.', 'ORG_VALIDATION_FAILED');
        }
        const rangeDays = clampInt(req.body?.rangeDays, 1, 3650, 30);
        const roleFilter = String(req.body?.roleFilter || 'all').trim().toLowerCase();
        const actionFilter = sanitizeText(req.body?.actionFilter, 120);
        const targetTypeFilter = sanitizeText(req.body?.targetTypeFilter, 120);
        const limit = clampInt(req.body?.limit, 1, 5000, 1000);
        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const reporting = resolveReportSettingsFromMetadata(metadata);
        const automation = sanitizeReportEvidencePackAutomation(
            reporting.evidencePackAutomation,
            DEFAULT_ORG_REPORTING.evidencePackAutomation
        );
        const shouldGenerateEvidencePack = parseBoolean(req.body?.generateEvidencePack, false)
            || (automation.enabled && automation.autoGenerateOnReportGenerate);

        const rows = await buildOrganizationReportRows({
            organizationId,
            reportType,
            rangeDays,
            roleFilter,
            actionFilter,
            targetTypeFilter,
            limit,
        });
        const generatedAt = new Date().toISOString();
        let generatedEvidencePack = null;
        let generatedAutoAttestations = [];
        let reportingSnapshot = reporting;
        await prisma.$transaction(async (tx) => {
            if (shouldGenerateEvidencePack) {
                generatedEvidencePack = buildReportEvidencePack({
                    reportType,
                    rangeDays,
                    roleFilter,
                    actionFilter,
                    targetTypeFilter,
                    rows,
                    actorMemberId: actorMembership.id,
                    trigger: 'report_generate',
                    metadata,
                    sampleRowLimit: automation.sampleRowLimit,
                });
                const reviewWorkflow = sanitizeReportComplianceReviewWorkflow(
                    reporting.complianceReviewWorkflow,
                    DEFAULT_ORG_REPORTING.complianceReviewWorkflow
                );
                generatedAutoAttestations = buildComplianceAttestationsFromEvidencePack({
                    reporting,
                    evidencePack: generatedEvidencePack,
                    actorMemberId: actorMembership.id,
                    nowIso: generatedAt,
                });
                let nextAttestations = Array.isArray(reporting.attestations) ? reporting.attestations : [];
                for (const attestation of generatedAutoAttestations) {
                    nextAttestations = appendReportAttestation(nextAttestations, attestation, {
                        workflow: reviewWorkflow,
                        defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
                        maxEntries: ORG_REPORT_ATTESTATION_MAX_ENTRIES,
                    });
                }
                const nextReporting = {
                    ...reporting,
                    evidencePacks: appendReportEvidencePack(reporting.evidencePacks, generatedEvidencePack, {
                        maxPacks: automation.maxPacks,
                        sampleRowLimit: automation.sampleRowLimit,
                    }),
                    attestations: nextAttestations,
                    updatedAt: generatedAt,
                };
                reportingSnapshot = nextReporting;
                const nextMetadata = {
                    ...metadata,
                    reporting: nextReporting,
                };
                await tx.organization.update({
                    where: { id: organizationId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
            }
            await tx.organizationActivityLog.create({
                data: {
                    organizationId,
                    actorMemberId: actorMembership.id,
                    actionType: 'report_generated',
                    targetType: 'organization_report',
                    targetId: reportType,
                    metadataJson: safeJsonString({
                        reportType,
                        rangeDays,
                        roleFilter,
                        actionFilter,
                        targetTypeFilter,
                        rowCount: rows.length,
                        generatedAt,
                        evidencePackId: generatedEvidencePack?.id || '',
                    }),
                },
            });
            if (generatedEvidencePack) {
                await logOrgActivity(tx, {
                    organizationId,
                    actorMemberId: actorMembership.id,
                    actionType: 'report_evidence_pack_generated',
                    targetType: 'organization_reporting',
                    targetId: generatedEvidencePack.id,
                    metadata: {
                        reportType,
                        rangeDays,
                        rowCount: generatedEvidencePack.rowCount,
                        trigger: generatedEvidencePack.trigger,
                        digest: generatedEvidencePack.digest,
                    },
                });
                if (generatedAutoAttestations.length > 0) {
                    await logOrgActivity(tx, {
                        organizationId,
                        actorMemberId: actorMembership.id,
                        actionType: 'report_compliance_attestation_created',
                        targetType: 'organization_reporting',
                        targetId: generatedAutoAttestations[0].id,
                        metadata: {
                            source: 'report_generate',
                            evidencePackId: generatedEvidencePack.id,
                            createdCount: generatedAutoAttestations.length,
                            mappingIds: generatedAutoAttestations.map((entry) => entry.mappingId).filter(Boolean).slice(0, 30),
                        },
                    });
                }
            }
        });
        return res.json({
            organizationId,
            report: {
                type: reportType,
                rangeDays,
                roleFilter,
                actionFilter,
                targetTypeFilter,
                generatedAt,
                rowCount: rows.length,
                columns: rows.length > 0 ? Object.keys(rows[0]) : [],
                rows,
            },
            evidencePack: generatedEvidencePack,
            autoCreatedAttestations: generatedAutoAttestations,
            autoCreatedAttestationCount: generatedAutoAttestations.length,
            complianceStats: buildReportComplianceStats(reportingSnapshot),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/reports/schedules/:scheduleId/run-now', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const scheduleId = sanitizeText(req.params.scheduleId, 120);
    if (!organizationId || !scheduleId) {
        return errorResponse(res, 400, 'orgId and scheduleId are required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!REPORT_TEMPLATE_WRITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Run-now requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }
        const exportGate = await enforceOrganizationExportPolicy({
            req,
            res,
            organizationId,
            membership: actorMembership,
        });
        if (exportGate !== true) return exportGate;

        const nowIso = new Date().toISOString();
        const result = await prisma.$transaction(async (tx) => {
            const organization = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            });
            if (!organization) {
                throw createOrgValidationError('Organization not found.', 'ORG_NOT_FOUND', 404);
            }
            const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const reporting = resolveReportSettingsFromMetadata(metadata);
            const automation = sanitizeReportEvidencePackAutomation(
                reporting.evidencePackAutomation,
                DEFAULT_ORG_REPORTING.evidencePackAutomation
            );
            const reviewWorkflow = sanitizeReportComplianceReviewWorkflow(
                reporting.complianceReviewWorkflow,
                DEFAULT_ORG_REPORTING.complianceReviewWorkflow
            );
            const schedule = reporting.schedules.find((entry) => entry.id === scheduleId);
            if (!schedule) {
                throw createOrgValidationError('Schedule not found.', 'ORG_NOT_FOUND', 404);
            }
            const template = reporting.templates.find((entry) => entry.id === schedule.templateId);
            const reportType = template?.type || schedule.type || 'admin_activity';
            const rangeDays = template?.rangeDays || 30;
            const roleFilter = template?.roleFilter || 'all';
            const actionFilter = template?.actionFilter || '';
            const targetTypeFilter = template?.targetTypeFilter || '';
            const rows = await buildOrganizationReportRows({
                organizationId,
                reportType,
                rangeDays,
                roleFilter,
                actionFilter,
                targetTypeFilter,
                limit: 2000,
            });
            const nextSchedules = reporting.schedules.map((entry) => {
                if (entry.id !== scheduleId) return entry;
                return {
                    ...entry,
                    lastRunAt: nowIso,
                    lastStatus: 'success',
                    updatedAt: nowIso,
                };
            });
            const evidencePack = (automation.enabled && automation.autoGenerateOnScheduleRun)
                ? buildReportEvidencePack({
                    reportType,
                    rangeDays,
                    roleFilter,
                    actionFilter,
                    targetTypeFilter,
                    rows,
                    actorMemberId: actorMembership.id,
                    trigger: 'schedule_run',
                    scheduleId: schedule.id,
                    templateId: template?.id || '',
                    metadata,
                    sampleRowLimit: automation.sampleRowLimit,
                })
                : null;
            const autoCreatedAttestations = evidencePack
                ? buildComplianceAttestationsFromEvidencePack({
                    reporting,
                    evidencePack,
                    actorMemberId: actorMembership.id,
                    nowIso,
                })
                : [];
            let nextAttestations = Array.isArray(reporting.attestations) ? reporting.attestations : [];
            for (const attestation of autoCreatedAttestations) {
                nextAttestations = appendReportAttestation(nextAttestations, attestation, {
                    workflow: reviewWorkflow,
                    defaultRequiredApprovals: reviewWorkflow.minReviewerApprovals,
                    maxEntries: ORG_REPORT_ATTESTATION_MAX_ENTRIES,
                });
            }
            const nextReporting = {
                ...reporting,
                schedules: nextSchedules,
                evidencePacks: evidencePack
                    ? appendReportEvidencePack(reporting.evidencePacks, evidencePack, {
                        maxPacks: automation.maxPacks,
                        sampleRowLimit: automation.sampleRowLimit,
                    })
                    : reporting.evidencePacks,
                attestations: nextAttestations,
                updatedAt: nowIso,
            };
            const nextMetadata = {
                ...metadata,
                reporting: nextReporting,
            };
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'report_schedule_run_now',
                targetType: 'organization_report_schedule',
                targetId: scheduleId,
                metadata: {
                    reportType,
                    rangeDays,
                    roleFilter,
                    actionFilter,
                    targetTypeFilter,
                    rowCount: rows.length,
                    evidencePackId: evidencePack?.id || '',
                },
            });
            if (evidencePack) {
                await logOrgActivity(tx, {
                    organizationId,
                    actorMemberId: actorMembership.id,
                    actionType: 'report_evidence_pack_generated',
                    targetType: 'organization_reporting',
                    targetId: evidencePack.id,
                    metadata: {
                        reportType,
                        rangeDays,
                        rowCount: evidencePack.rowCount,
                        trigger: evidencePack.trigger,
                        scheduleId: schedule.id,
                        templateId: template?.id || '',
                        digest: evidencePack.digest,
                    },
                });
                if (autoCreatedAttestations.length > 0) {
                    await logOrgActivity(tx, {
                        organizationId,
                        actorMemberId: actorMembership.id,
                        actionType: 'report_compliance_attestation_created',
                        targetType: 'organization_reporting',
                        targetId: autoCreatedAttestations[0].id,
                        metadata: {
                            source: 'schedule_run_now',
                            evidencePackId: evidencePack.id,
                            createdCount: autoCreatedAttestations.length,
                            mappingIds: autoCreatedAttestations.map((entry) => entry.mappingId).filter(Boolean).slice(0, 30),
                        },
                    });
                }
            }
            return {
                reportType,
                rangeDays,
                rowCount: rows.length,
                rows,
                schedule: nextSchedules.find((entry) => entry.id === scheduleId) || schedule,
                evidencePack,
                autoCreatedAttestations,
                complianceStats: buildReportComplianceStats(nextReporting),
            };
        });

        return res.json({
            organizationId,
            scheduleId,
            executedAt: nowIso,
            rowCount: result.rowCount,
            reportType: result.reportType,
            rangeDays: result.rangeDays,
            sampleRows: result.rows.slice(0, 20),
            schedule: result.schedule,
            evidencePack: result.evidencePack,
            autoCreatedAttestations: result.autoCreatedAttestations,
            autoCreatedAttestationCount: Array.isArray(result.autoCreatedAttestations) ? result.autoCreatedAttestations.length : 0,
            complianceStats: result.complianceStats,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/activity', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!AUDIT_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Activity log access requires auditor/manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        const requestedLimit = parsePositiveInt(req.query?.limit, 50);
        const limit = Math.max(1, Math.min(200, requestedLimit));
        const beforeRaw = String(req.query?.before || '').trim();
        const beforeDate = beforeRaw ? new Date(beforeRaw) : null;
        const fromRaw = String(req.query?.from || '').trim();
        const toRaw = String(req.query?.to || '').trim();
        const fromDate = fromRaw ? new Date(fromRaw) : null;
        const toDate = toRaw ? new Date(toRaw) : null;
        const actionTypeFilter = sanitizeText(req.query?.actionType, 120).toLowerCase();
        const targetTypeFilter = sanitizeText(req.query?.targetType, 120).toLowerCase();
        const actorRoleFilter = normalizeRole(req.query?.actorRole);
        const searchFilter = sanitizeText(req.query?.q, 160).toLowerCase();

        const createdAtFilter = {};
        if (beforeDate && !Number.isNaN(beforeDate.getTime())) {
            createdAtFilter.lt = beforeDate;
        }
        if (fromDate && !Number.isNaN(fromDate.getTime())) {
            createdAtFilter.gte = fromDate;
        }
        if (toDate && !Number.isNaN(toDate.getTime())) {
            createdAtFilter.lte = toDate;
        }
        const where = {
            organizationId,
        };
        if (Object.keys(createdAtFilter).length > 0) {
            where.createdAt = createdAtFilter;
        }
        if (actionTypeFilter) {
            where.actionType = {
                contains: actionTypeFilter,
            };
        }
        if (targetTypeFilter) {
            where.targetType = {
                contains: targetTypeFilter,
            };
        }
        if (actorRoleFilter) {
            where.actorMember = {
                is: {
                    role: actorRoleFilter,
                },
            };
        }

        const rows = await prisma.organizationActivityLog.findMany({
            where,
            orderBy: {
                createdAt: 'desc',
            },
            take: searchFilter ? Math.max(limit * 3, 150) : limit,
            select: {
                id: true,
                actionType: true,
                targetType: true,
                targetId: true,
                metadataJson: true,
                createdAt: true,
                actorMember: {
                    select: {
                        id: true,
                        role: true,
                        user: {
                            select: {
                                emailEncrypted: true,
                            },
                        },
                    },
                },
            },
        });

        const events = rows
            .map((event) => ({
                id: event.id,
                actionType: event.actionType,
                targetType: event.targetType,
                targetId: event.targetId,
                metadata: safeJsonParse(event.metadataJson),
                createdAt: event.createdAt,
                actor: event.actorMember ? {
                    memberId: event.actorMember.id,
                    role: event.actorMember.role,
                    email: decryptEmail(event.actorMember.user?.emailEncrypted || ''),
                } : null,
            }))
            .filter((event) => {
                if (!searchFilter) return true;
                const searchable = `${event.actionType || ''} ${event.targetType || ''} ${event.targetId || ''} ${event.actor?.email || ''} ${safeJsonString(event.metadata || {})}`
                    .toLowerCase();
                return searchable.includes(searchFilter);
            })
            .slice(0, limit);

        return res.json({
            events,
            nextBefore: events.length === limit ? events[events.length - 1].createdAt : null,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/invites', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const email = normalizeEmail(req.body?.email);
    const role = normalizeRole(req.body?.role);
    const rawScope = normalizeInviteScope(req.body || {});

    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    if (!email || !isEmailValid(email)) {
        return errorResponse(res, 400, 'Valid invite email is required.', 'ORG_VALIDATION_FAILED');
    }
    if (!role) {
        return errorResponse(res, 400, 'role must be one of owner/admin/manager/member/guest/auditor.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!INVITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Invite action is not allowed for this role.', 'ORG_FORBIDDEN');
        }
        if (!canAssignRole(actorMembership.role, role)) {
            return errorResponse(res, 403, 'Invited role is not allowed for current actor role.', 'ORG_FORBIDDEN');
        }

        const uniqueGroupIds = Array.from(new Set(rawScope.groupIds));
        const uniqueVaultAssignments = Array.from(new Map(
            rawScope.vaultAssignments.map((entry) => [entry.vaultId, entry])
        ).values());

        if (uniqueGroupIds.length > 0) {
            const groups = await prisma.organizationGroup.findMany({
                where: {
                    organizationId,
                    id: { in: uniqueGroupIds },
                },
                select: { id: true },
            });
            if (groups.length !== uniqueGroupIds.length) {
                return errorResponse(res, 404, 'One or more invited groups were not found in organization scope.', 'ORG_NOT_FOUND');
            }
        }

        if (uniqueVaultAssignments.length > 0) {
            const vaultIds = uniqueVaultAssignments.map((entry) => entry.vaultId);
            const vaults = await prisma.organizationVault.findMany({
                where: {
                    organizationId,
                    id: { in: vaultIds },
                    status: 'active',
                    deletedAt: null,
                },
                select: { id: true },
            });
            if (vaults.length !== vaultIds.length) {
                return errorResponse(res, 404, 'One or more invited vault assignments are invalid or not active.', 'ORG_NOT_FOUND');
            }

            if (!hasPrivilegedRole(actorMembership)) {
                const permissionRows = await Promise.all(
                    vaultIds.map((vaultId) => resolveVaultPermissions(organizationId, vaultId, actorMembership))
                );
                const hasMissingManagePermission = permissionRows.some((permissions) => !permissions.canManage);
                if (hasMissingManagePermission) {
                    return errorResponse(res, 403, 'Invite vault assignments require manage permission on each mapped vault.', 'ORG_FORBIDDEN');
                }
            }
        }

        const scope = {
            groupIds: uniqueGroupIds,
            vaultAssignments: uniqueVaultAssignments,
        };

        const inviteToken = createInviteToken();
        const inviteTokenHash = hashInviteToken(inviteToken);
        const inviteEmailLookupHash = hashEmailLookup(email);
        const expiresAt = new Date(Date.now() + (7 * 24 * 60 * 60 * 1000));
        const exposeInviteToken = String(process.env.NODE_ENV || '').toLowerCase() !== 'production';

        const created = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationInvite.create({
                data: {
                    organizationId,
                    email: encryptEmail(email),
                    emailLookupHash: inviteEmailLookupHash,
                    role,
                    inviteTokenHash,
                    scopeJson: safeJsonString(scope),
                    status: 'pending',
                    expiresAt,
                    createdByMemberId: actorMembership.id,
                },
            });
            const inviteLinks = buildOrganizationInviteLinks({
                inviteId: row.id,
                inviteToken,
                includeTokenFallback: exposeInviteToken,
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'member_invited',
                targetType: 'organization_invite',
                targetId: row.id,
                metadata: {
                    role,
                    hasGroupAssignments: scope.groupIds.length > 0,
                    hasVaultAssignments: scope.vaultAssignments.length > 0,
                },
            });

            const invitedUser = await tx.user.findFirst({
                where: {
                    emailLookupHash: inviteEmailLookupHash,
                },
                select: {
                    id: true,
                },
            });
            const organization = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    name: true,
                },
            });
            const organizationName = sanitizeText(
                revealAtRest(organization?.name || '', 'organization_name'),
                140
            ) || 'organization';
            if (invitedUser?.id && invitedUser.id !== req.user.user.id) {
                await createUserNotification({
                    prismaClient: tx,
                    userId: invitedUser.id,
                    category: 'share',
                    type: 'organization_invite_received',
                    title: 'Organization invite received',
                    message: `You were invited to ${organizationName} as ${role}.`,
                    severity: 'info',
                    entityType: 'organization_invite',
                    entityId: row.id,
                    payload: {
                        route: inviteLinks.route,
                        openInviteWorkspaceUrl: inviteLinks.openInviteWorkspaceUrl,
                        acceptByIdUrl: inviteLinks.acceptByIdUrl,
                        acceptByTokenUrl: inviteLinks.acceptByTokenUrl,
                        organizationId,
                        inviteId: row.id,
                        organizationName,
                        role,
                    },
                });
            }

            const inviterUser = await tx.user.findUnique({
                where: {
                    id: req.user.user.id,
                },
                select: {
                    emailEncrypted: true,
                },
            });

            return {
                row,
                organizationName,
                inviterEmail: decryptEmail(inviterUser?.emailEncrypted || ''),
                inviteLinks,
            };
        });

        const failOpenDelivery = !['0', 'false', 'no', 'off'].includes(
            String(process.env.ORG_INVITE_DELIVERY_FAIL_OPEN || 'true').trim().toLowerCase()
        );
        try {
            await dispatchOrganizationInviteDelivery({
                recipientEmail: email,
                inviteId: created.row.id,
                inviteToken,
                organizationId,
                organizationName: created.organizationName,
                role,
                inviterEmail: created.inviterEmail,
                expiresAt: created.row.expiresAt.toISOString(),
            });
        } catch (deliveryError) {
            console.warn(
                `[org-invite-delivery] failed inviteId=${created.row.id} orgId=${organizationId}: ${deliveryError.message}`
            );
            if (!failOpenDelivery) {
                return errorResponse(res, 502, 'Invite delivery failed. Try again later.', 'ORG_INVITE_DELIVERY_FAILED');
            }
        }

        const response = {
            inviteId: created.row.id,
            status: created.row.status,
            expiresAt: created.row.expiresAt,
            route: created.inviteLinks.route,
            openInviteWorkspaceUrl: created.inviteLinks.openInviteWorkspaceUrl,
            acceptByIdUrl: created.inviteLinks.acceptByIdUrl,
            acceptByTokenUrl: created.inviteLinks.acceptByTokenUrl,
        };

        if (exposeInviteToken) {
            response.inviteToken = inviteToken;
        }

        return res.status(201).json(response);
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/invites', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!INVITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Invite visibility is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        await prisma.organizationInvite.updateMany({
            where: {
                organizationId,
                status: 'pending',
                expiresAt: { lte: new Date() },
            },
            data: {
                status: 'expired',
            },
        }).catch(() => null);

        const invites = await prisma.organizationInvite.findMany({
            where: {
                organizationId,
                status: 'pending',
                expiresAt: { gt: new Date() },
            },
            orderBy: {
                createdAt: 'desc',
            },
            include: {
                createdByMember: {
                    select: {
                        id: true,
                        role: true,
                        user: {
                            select: {
                                emailEncrypted: true,
                            },
                        },
                    },
                },
            },
        });

        return res.json({
            invites: invites.map((invite) => {
                const scopeSummary = summarizeInviteScope(invite.scopeJson || '{}');
                return {
                    inviteId: invite.id,
                    email: decryptEmail(invite.email),
                    role: invite.role,
                    status: invite.status,
                    createdAt: invite.createdAt,
                    expiresAt: invite.expiresAt,
                    createdByMemberId: invite.createdByMemberId,
                    createdByRole: invite.createdByMember?.role || '',
                    createdByEmail: decryptEmail(invite.createdByMember?.user?.emailEncrypted || ''),
                    groupCount: scopeSummary.groupCount,
                    vaultScopeCount: scopeSummary.vaultScopeCount,
                };
            }),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/invites/:inviteId/cancel', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const inviteId = String(req.params.inviteId || '').trim();
    if (!organizationId || !inviteId) {
        return errorResponse(res, 400, 'orgId and inviteId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!INVITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Invite cancel is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const invite = await prisma.organizationInvite.findFirst({
            where: {
                id: inviteId,
                organizationId,
            },
            select: {
                id: true,
                status: true,
                role: true,
                email: true,
                createdByMemberId: true,
            },
        });
        if (!invite) {
            return errorResponse(res, 404, 'Invite not found.', 'ORG_NOT_FOUND');
        }
        if (invite.status !== 'pending') {
            return errorResponse(res, 409, 'Invite is no longer pending.', 'ORG_INVITE_INVALID');
        }

        const actorRole = String(actorMembership.role || '').toLowerCase();
        const canCancelAnyInvite = actorRole === 'owner' || actorRole === 'admin';
        if (!canCancelAnyInvite && invite.createdByMemberId !== actorMembership.id) {
            return errorResponse(res, 403, 'Managers can only cancel invites created by themselves.', 'ORG_FORBIDDEN');
        }
        if (!canAssignRole(actorMembership.role, invite.role)) {
            return errorResponse(res, 403, 'Cancel action is not allowed for invited role scope.', 'ORG_FORBIDDEN');
        }

        await prisma.$transaction(async (tx) => {
            await tx.organizationInvite.update({
                where: { id: invite.id },
                data: {
                    status: 'revoked',
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'invite_revoked',
                targetType: 'organization_invite',
                targetId: invite.id,
                metadata: {
                    role: invite.role,
                    invitedEmail: decryptEmail(invite.email),
                },
            });
        });

        return res.json({
            inviteId: invite.id,
            status: 'revoked',
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/invites/incoming', auth, async (req, res) => {
    try {
        const emailLookupHash = await resolveCurrentUserEmailLookupHash(req.user.user.id);
        if (!emailLookupHash) {
            return res.json({ invites: [] });
        }

        await prisma.organizationInvite.updateMany({
            where: {
                emailLookupHash,
                status: 'pending',
                expiresAt: { lte: new Date() },
            },
            data: {
                status: 'expired',
            },
        }).catch(() => null);

        const invites = await prisma.organizationInvite.findMany({
            where: {
                emailLookupHash,
                status: 'pending',
                expiresAt: { gt: new Date() },
            },
            orderBy: {
                createdAt: 'desc',
            },
            include: {
                organization: {
                    select: {
                        id: true,
                        name: true,
                        slug: true,
                    },
                },
                createdByMember: {
                    select: {
                        user: {
                            select: {
                                emailEncrypted: true,
                            },
                        },
                    },
                },
            },
        });

        return res.json({
            invites: invites.map((invite) => {
                const scopeSummary = summarizeInviteScope(invite.scopeJson || '');
                return {
                    inviteId: invite.id,
                    organizationId: invite.organizationId,
                    organizationName: revealAtRest(invite.organization?.name || '', 'organization_name'),
                    organizationSlug: invite.organization?.slug || '',
                    role: invite.role,
                    createdAt: invite.createdAt,
                    expiresAt: invite.expiresAt,
                    invitedByEmail: decryptEmail(invite.createdByMember?.user?.emailEncrypted || ''),
                    groupCount: scopeSummary.groupCount,
                    vaultScopeCount: scopeSummary.vaultScopeCount,
                };
            }),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/invites/:inviteId/accept', auth, async (req, res) => {
    const inviteId = String(req.params.inviteId || '').trim();
    if (!inviteId) {
        return errorResponse(res, 400, 'inviteId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const invite = await prisma.organizationInvite.findUnique({
            where: { id: inviteId },
        });
        if (!invite) {
            return errorResponse(res, 404, 'Invite not found.', 'ORG_INVITE_INVALID');
        }
        if (invite.status !== 'pending') {
            return errorResponse(res, 409, 'Invite is no longer pending.', 'ORG_INVITE_INVALID');
        }
        if (invite.expiresAt.getTime() <= Date.now()) {
            await prisma.organizationInvite.update({
                where: { id: invite.id },
                data: { status: 'expired' },
            }).catch(() => null);
            return errorResponse(res, 410, 'Invite expired.', 'ORG_INVITE_EXPIRED');
        }

        const currentEmailLookupHash = await resolveCurrentUserEmailLookupHash(req.user.user.id);
        if (!currentEmailLookupHash || currentEmailLookupHash !== String(invite.emailLookupHash || '').trim()) {
            return errorResponse(res, 403, 'Invite does not belong to current account.', 'ORG_INVITE_FORBIDDEN');
        }

        const result = await acceptOrganizationInviteForUser(invite, req.user.user.id);
        return res.json({
            organizationId: invite.organizationId,
            memberId: result.membership.id,
            appliedGroupIds: result.appliedGroupIds,
            appliedVaultPermissionCount: result.appliedVaultPermissionCount,
            grantFetchEligible: true,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/invites/:inviteId/reject', auth, async (req, res) => {
    const inviteId = String(req.params.inviteId || '').trim();
    if (!inviteId) {
        return errorResponse(res, 400, 'inviteId is required.', 'ORG_VALIDATION_FAILED');
    }
    try {
        const invite = await prisma.organizationInvite.findUnique({
            where: { id: inviteId },
        });
        if (!invite) {
            return errorResponse(res, 404, 'Invite not found.', 'ORG_INVITE_INVALID');
        }
        if (invite.status !== 'pending') {
            return errorResponse(res, 409, 'Invite is no longer pending.', 'ORG_INVITE_INVALID');
        }

        const currentEmailLookupHash = await resolveCurrentUserEmailLookupHash(req.user.user.id);
        if (!currentEmailLookupHash || currentEmailLookupHash !== String(invite.emailLookupHash || '').trim()) {
            return errorResponse(res, 403, 'Invite does not belong to current account.', 'ORG_INVITE_FORBIDDEN');
        }

        const isExpired = invite.expiresAt.getTime() <= Date.now();
        const nextStatus = isExpired ? 'expired' : 'rejected';

        await prisma.$transaction(async (tx) => {
            const actorMembership = await tx.organizationMember.findFirst({
                where: {
                    organizationId: invite.organizationId,
                    userId: req.user.user.id,
                    status: 'active',
                },
                select: { id: true },
            });
            await tx.organizationInvite.update({
                where: { id: invite.id },
                data: {
                    status: nextStatus,
                },
            });
            await logOrgActivity(tx, {
                organizationId: invite.organizationId,
                actorMemberId: actorMembership?.id || null,
                actionType: nextStatus === 'expired' ? 'invite_expired' : 'invite_rejected',
                targetType: 'organization_invite',
                targetId: invite.id,
                metadata: {
                    rejectedByUserId: req.user.user.id,
                },
            });

            if (nextStatus === 'rejected' && invite.createdByMemberId) {
                const inviterMembership = await tx.organizationMember.findUnique({
                    where: {
                        id: invite.createdByMemberId,
                    },
                    select: {
                        userId: true,
                    },
                });
                if (inviterMembership?.userId && inviterMembership.userId !== req.user.user.id) {
                    const [organization, rejectedByUser] = await Promise.all([
                        tx.organization.findUnique({
                            where: { id: invite.organizationId },
                            select: {
                                name: true,
                            },
                        }),
                        tx.user.findUnique({
                            where: { id: req.user.user.id },
                            select: {
                                emailEncrypted: true,
                            },
                        }),
                    ]);
                    const organizationName = sanitizeText(
                        revealAtRest(organization?.name || '', 'organization_name'),
                        140
                    ) || 'organization';
                    const rejectedByEmail = sanitizeText(
                        decryptEmail(rejectedByUser?.emailEncrypted || ''),
                        120
                    ) || 'member';
                    await createUserNotification({
                        prismaClient: tx,
                        userId: inviterMembership.userId,
                        category: 'share',
                        type: 'organization_invite_rejected',
                        title: 'Organization invite rejected',
                        message: `${rejectedByEmail} rejected your invite to ${organizationName}.`,
                        severity: 'warning',
                        entityType: 'organization_invite',
                        entityId: invite.id,
                        payload: {
                            route: '/dashboard/organization?tab=invite-revoke',
                            organizationId: invite.organizationId,
                            inviteId: invite.id,
                            organizationName,
                            rejectedByEmail,
                        },
                    });
                }
            }
        });

        return res.json({
            inviteId: invite.id,
            status: nextStatus,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/invites/accept', auth, async (req, res) => {
    const inviteToken = String(req.body?.inviteToken || '').trim();
    if (!inviteToken) {
        return errorResponse(res, 400, 'inviteToken is required.', 'ORG_VALIDATION_FAILED');
    }

    const inviteTokenHash = hashInviteToken(inviteToken);
    try {
        const invite = await prisma.organizationInvite.findFirst({
            where: {
                inviteTokenHash,
            },
        });

        if (!invite) {
            return errorResponse(res, 404, 'Invite not found.', 'ORG_INVITE_INVALID');
        }
        if (invite.status !== 'pending') {
            return errorResponse(res, 409, 'Invite is no longer pending.', 'ORG_INVITE_INVALID');
        }
        if (invite.expiresAt.getTime() <= Date.now()) {
            await prisma.organizationInvite.update({
                where: { id: invite.id },
                data: { status: 'expired' },
            }).catch(() => null);
            return errorResponse(res, 410, 'Invite expired.', 'ORG_INVITE_EXPIRED');
        }

        const currentEmailLookupHash = await resolveCurrentUserEmailLookupHash(req.user.user.id);
        if (!currentEmailLookupHash || currentEmailLookupHash !== String(invite.emailLookupHash || '').trim()) {
            return errorResponse(res, 403, 'Invite does not belong to current account.', 'ORG_INVITE_FORBIDDEN');
        }

        const result = await acceptOrganizationInviteForUser(invite, req.user.user.id);
        return res.json({
            organizationId: invite.organizationId,
            memberId: result.membership.id,
            appliedGroupIds: result.appliedGroupIds,
            appliedVaultPermissionCount: result.appliedVaultPermissionCount,
            grantFetchEligible: true,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/grants', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const memberId = String(req.body?.memberId || '').trim();
    const vaultId = String(req.body?.vaultId || '').trim();
    const requestedGrantVersion = parsePositiveInt(req.body?.grantVersion, 0);
    const grantCiphertext = String(req.body?.grantCiphertext || '').trim();
    const recipientKeyFingerprint = sanitizeText(req.body?.recipientKeyFingerprint, 256);
    const issuerKeyFingerprint = sanitizeText(req.body?.issuerKeyFingerprint, 256);
    const recipientRootHashInput = sanitizeText(
        req.body?.recipientKeyTransparencyRootHash || req.body?.recipientRootHash,
        256
    );
    const issuerRootHashInput = sanitizeText(
        req.body?.issuerKeyTransparencyRootHash || req.body?.issuerRootHash,
        256
    );
    const requestedRecipientKeyPurpose = String(req.body?.recipientKeyPurpose || '').trim().toLowerCase();
    const approvalRequestKeyInput = sanitizeText(req.body?.approvalRequestKey, 240);
    const approvalRequestDigestInput = sanitizeText(req.body?.approvalRequestDigest, 256);

    if (!organizationId || !memberId || !vaultId) {
        return errorResponse(res, 400, 'orgId, memberId, and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!grantCiphertext || !isBase64(grantCiphertext)) {
        return errorResponse(res, 400, 'grantCiphertext must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }
    if (requestedRecipientKeyPurpose && !ORG_KEY_PURPOSES.has(requestedRecipientKeyPurpose)) {
        return errorResponse(res, 400, 'recipientKeyPurpose must be one of: encryption, signing, device.', 'ORG_VALIDATION_FAILED');
    }
    if (approvalRequestKeyInput && approvalRequestKeyInput !== createApprovalRequestKey(memberId, vaultId)) {
        return errorResponse(res, 400, 'approvalRequestKey must match memberId:vaultId binding.', 'ORG_VALIDATION_FAILED');
    }
    const recipientKeyPurpose = sanitizeOrganizationKeyPurpose(requestedRecipientKeyPurpose || 'encryption', 'encryption');

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        if (!hasPrivilegedRole(actorMembership)) {
            const actorVaultPerm = await resolveVaultPermissions(organizationId, vaultId, actorMembership);
            if (!actorVaultPerm.canManage) {
                return errorResponse(res, 403, 'Grant issuance requires manage permission on vault.', 'ORG_FORBIDDEN');
            }
        }

        const [targetMember, vault] = await Promise.all([
            prisma.organizationMember.findFirst({
                where: {
                    id: memberId,
                    organizationId,
                    status: 'active',
                },
            }),
            prisma.organizationVault.findFirst({
                where: {
                    id: vaultId,
                    organizationId,
                    status: 'active',
                    deletedAt: null,
                },
            }),
        ]);

        if (!targetMember) {
            return errorResponse(res, 404, 'Target member not found or not active.', 'ORG_NOT_FOUND');
        }
        if (!vault) {
            return errorResponse(res, 404, 'Target vault not found or not active.', 'ORG_NOT_FOUND');
        }

        const created = await prisma.$transaction(async (tx) => {
            const organizationState = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                    updatedAt: true,
                },
            });
            if (!organizationState) {
                throw createOrgValidationError('Organization not found.', 'ORG_NOT_FOUND', 404);
            }

            const nowIso = new Date().toISOString();
            const existingMetadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
            const envelopePolicy = resolveEffectiveOrganizationEnvelopePolicy(existingMetadata, { nowIso });
            const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                knownVaultIds: [vaultId],
                nowIso,
            });
            const existingVaultState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vaultId], {
                keyVersion: 1,
                status: vault.status === 'archived' ? 'archived' : 'active',
                createdAt: toIsoDateOrEmpty(vault.createdAt) || nowIso,
                updatedAt: toIsoDateOrEmpty(organizationState.updatedAt) || nowIso,
                nowIso,
            });

            let grantVersion = requestedGrantVersion;
            if (grantVersion < 1) {
                const latest = await tx.organizationAccessGrant.findFirst({
                    where: {
                        organizationId,
                        vaultId,
                        organizationMemberId: memberId,
                    },
                    orderBy: {
                        grantVersion: 'desc',
                    },
                    select: {
                        grantVersion: true,
                    },
                });
                grantVersion = Number(latest?.grantVersion || 0) + 1;
            }
            grantVersion = Math.max(
                grantVersion,
                clampInt(existingVaultState.grantVersion, 1, 1000000, 1) + 1
            );
            const grantValidation = validateOrganizationGrantEnvelope(grantCiphertext, {
                organizationId,
                vaultId,
                memberId,
                grantVersion,
                minEnvelopeVersion: envelopePolicy.grantMinEnvelopeVersion,
                hierarchySchemaVersion: hierarchy.schemaVersion,
                organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                vaultKeyVersion: existingVaultState.keyVersion,
            });
            if (!grantValidation.ok) {
                throw createOrgValidationError(grantValidation.error);
            }
            const approvalRequestKey = approvalRequestKeyInput || createApprovalRequestKey(memberId, vaultId);
            const approvalState = resolveApprovalStateFromMetadata(existingMetadata, nowIso);
            const approvalDecisionRecord = normalizeApprovalBindingRecord(
                approvalState.decisions[approvalRequestKey],
                approvalRequestKey
            );
            const approvalBindingDigest = buildApprovalBindingDigest(approvalDecisionRecord, approvalRequestKey);
            const approvalBindingReady = isApprovalBindingReady(approvalDecisionRecord);
            let grantRecipientKeyProof = null;
            let grantRuntimeContractVerification = {
                required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
                status: 'skipped',
                errorCount: 0,
                errors: [],
            };
            let grantIssuerSignatureVerification = {
                required: ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY,
                status: 'skipped',
                reason: '',
                keyPurpose: '',
                keyFingerprint: '',
                keyTransparencyIndex: 0,
                keyTransparencyRootHash: '',
                algorithm: '',
                payloadDigest: '',
            };
            let grantRecipientRootContractVerification = {
                ok: false,
                anchored: false,
                isLatestRoot: false,
                reason: '',
                latestRootHash: '',
                anchorHash: '',
                anchorIndex: 0,
            };
            let grantIssuerRootContractVerification = {
                ok: false,
                anchored: false,
                isLatestRoot: false,
                reason: '',
                latestRootHash: '',
                anchorHash: '',
                anchorIndex: 0,
            };
            let grantRootContractBinding = {
                required: ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS,
                status: 'skipped',
                reason: '',
                recipientProvidedRootHash: recipientRootHashInput || '',
                issuerProvidedRootHash: issuerRootHashInput || '',
                recipientExpectedRootHash: '',
                issuerExpectedRootHash: '',
                latestRootHash: '',
            };
            if (grantValidation.envelopeFamily === 'v3') {
                const grantVersionGuard = enforceMonotonicVersionProgress(existingVaultState.grantVersion, grantVersion, 'grantVersion');
                if (!grantVersionGuard.ok) {
                    throw createOrgValidationError(grantVersionGuard.error, 'ORG_CONFLICT', 409);
                }
                if (approvalRequestDigestInput && approvalRequestDigestInput !== approvalBindingDigest) {
                    throw createOrgValidationError(
                        'approvalRequestDigest mismatch for grant issuance.',
                        'ORG_CONFLICT',
                        409
                    );
                }
                if (ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS) {
                    if (!approvalRequestDigestInput) {
                        throw createOrgValidationError(
                            'approvalRequestDigest is required for v3 grant issuance by policy.',
                            'ORG_APPROVAL_BINDING_REQUIRED',
                            409
                        );
                    }
                    if (!approvalBindingReady) {
                        throw createOrgValidationError(
                            `approval request is not ready for issuance (${approvalDecisionRecord.status || 'pending'}).`,
                            'ORG_APPROVAL_BINDING_REQUIRED',
                            409
                        );
                    }
                }

                const grantRuntimeContract = validateOrganizationGrantRuntimeContractV3({
                    organizationId,
                    vaultId,
                    memberId,
                    issuerMemberId: actorMembership.id,
                    hierarchySchemaVersion: hierarchy.schemaVersion,
                    organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                    vaultKeyVersion: existingVaultState.keyVersion,
                    grantVersion,
                    grantBinding: grantValidation.binding,
                    grantRuntimeContext: grantValidation.runtimeContext,
                });
                grantRuntimeContractVerification = {
                    required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
                    status: grantRuntimeContract.ok ? 'verified' : 'failed',
                    errorCount: grantRuntimeContract.errors.length,
                    errors: grantRuntimeContract.errors.slice(0, 16),
                };
                if (ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING && !grantRuntimeContract.ok) {
                    throw createOrgValidationError(
                        `v3 organization grant runtime contract failed: ${grantRuntimeContract.errors.join('; ')}.`,
                        'ORG_RUNTIME_CONTRACT_FAILED',
                        409
                    );
                }

                const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(existingMetadata, {
                    nowIso,
                });
                const proof = buildMemberPublicKeyProof(transparencyState, {
                    memberId,
                    keyPurpose: recipientKeyPurpose,
                    nowIso,
                });
                if (!proof && ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS) {
                    throw createOrgValidationError(
                        `Recipient key transparency proof is required for v3 grants (memberId=${memberId}, keyPurpose=${recipientKeyPurpose}).`,
                        'ORG_KEY_TRANSPARENCY_REQUIRED',
                        409
                    );
                }
                if (proof && recipientKeyFingerprint && sanitizeText(proof.fingerprint, 256) !== recipientKeyFingerprint) {
                    throw createOrgValidationError(
                        'recipientKeyFingerprint mismatch with key transparency directory.',
                        'ORG_VALIDATION_FAILED',
                        400
                    );
                }
                if (proof) {
                    grantRecipientKeyProof = {
                        keyPurpose: recipientKeyPurpose,
                        keyFingerprint: sanitizeText(proof.fingerprint, 256),
                        transparencyIndex: clampInt(proof.transparencyIndex, 1, 2_000_000_000, 1),
                        keyTransparencyRootHash: sanitizeText(proof.rootHash, 256),
                    };
                }
                const issuerSigningProof = buildMemberPublicKeyProof(transparencyState, {
                    memberId: actorMembership.id,
                    keyPurpose: 'signing',
                    nowIso,
                });
                const issuerEncryptionFallbackProof = issuerSigningProof ? null : buildMemberPublicKeyProof(transparencyState, {
                    memberId: actorMembership.id,
                    keyPurpose: 'encryption',
                    nowIso,
                });
                const resolvedIssuerProof = issuerSigningProof || issuerEncryptionFallbackProof;
                if (!resolvedIssuerProof && ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER) {
                    throw createOrgValidationError(
                        `Issuer key transparency proof is required for v3 grants (memberId=${actorMembership.id}).`,
                        'ORG_KEY_TRANSPARENCY_REQUIRED',
                        409
                    );
                }
                if (
                    resolvedIssuerProof
                    && issuerKeyFingerprint
                    && sanitizeText(resolvedIssuerProof.fingerprint, 256) !== issuerKeyFingerprint
                ) {
                    throw createOrgValidationError(
                        'issuerKeyFingerprint mismatch with key transparency directory.',
                        'ORG_VALIDATION_FAILED',
                        400
                    );
                }
                const rootContractResolution = await resolveEffectiveKeyTransparencyRootContractFromStorage(
                    organizationId,
                    existingMetadata,
                    {
                        nowIso,
                        transparencyState,
                        fallbackRootHash: sanitizeText(transparencyState.rootHash, 256),
                    }
                );
                const rootContractState = rootContractResolution.rootContract;
                const recipientRootVerification = proof
                    ? verifyMemberPublicKeyProofAgainstTransparencyRootContract(
                        proof,
                        rootContractState,
                        { nowIso }
                    )
                    : {
                        ok: false,
                        anchored: false,
                        isLatestRoot: false,
                        reason: 'proof_missing',
                        latestRootHash: sanitizeText(rootContractState.latestRootHash, 256),
                        anchor: null,
                    };
                const issuerRootVerification = resolvedIssuerProof
                    ? verifyMemberPublicKeyProofAgainstTransparencyRootContract(
                        resolvedIssuerProof,
                        rootContractState,
                        { nowIso }
                    )
                    : {
                        ok: false,
                        anchored: false,
                        isLatestRoot: false,
                        reason: 'proof_missing',
                        latestRootHash: sanitizeText(rootContractState.latestRootHash, 256),
                        anchor: null,
                    };
                grantRecipientRootContractVerification = {
                    ok: Boolean(recipientRootVerification.ok),
                    anchored: Boolean(recipientRootVerification.anchored),
                    isLatestRoot: Boolean(recipientRootVerification.isLatestRoot),
                    reason: sanitizeText(recipientRootVerification.reason, 120),
                    latestRootHash: sanitizeText(recipientRootVerification.latestRootHash, 256),
                    anchorHash: sanitizeText(recipientRootVerification.anchor?.anchorHash, 256),
                    anchorIndex: clampInt(recipientRootVerification.anchor?.index, 0, 2_000_000_000, 0),
                };
                grantIssuerRootContractVerification = {
                    ok: Boolean(issuerRootVerification.ok),
                    anchored: Boolean(issuerRootVerification.anchored),
                    isLatestRoot: Boolean(issuerRootVerification.isLatestRoot),
                    reason: sanitizeText(issuerRootVerification.reason, 120),
                    latestRootHash: sanitizeText(issuerRootVerification.latestRootHash, 256),
                    anchorHash: sanitizeText(issuerRootVerification.anchor?.anchorHash, 256),
                    anchorIndex: clampInt(issuerRootVerification.anchor?.index, 0, 2_000_000_000, 0),
                };
                const recipientProofRootHash = sanitizeText(proof?.rootHash, 256);
                const issuerProofRootHash = sanitizeText(resolvedIssuerProof?.rootHash, 256);
                const latestRootHash = sanitizeText(rootContractState.latestRootHash, 256);
                grantRootContractBinding = {
                    required: ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS,
                    status: 'verified',
                    reason: '',
                    recipientProvidedRootHash: recipientRootHashInput || '',
                    issuerProvidedRootHash: issuerRootHashInput || '',
                    recipientExpectedRootHash: recipientProofRootHash,
                    issuerExpectedRootHash: issuerProofRootHash,
                    latestRootHash,
                };
                const rootBindingDiagnostics = [];
                if (!proof) rootBindingDiagnostics.push('recipient_proof_missing');
                if (!resolvedIssuerProof) rootBindingDiagnostics.push('issuer_proof_missing');
                if (proof && !recipientRootVerification.ok) rootBindingDiagnostics.push('recipient_root_not_anchored');
                if (resolvedIssuerProof && !issuerRootVerification.ok) rootBindingDiagnostics.push('issuer_root_not_anchored');
                if (rootBindingDiagnostics.length > 0) {
                    grantRootContractBinding.status = 'degraded';
                    grantRootContractBinding.reason = rootBindingDiagnostics[0];
                }
                if (recipientRootHashInput && recipientProofRootHash && recipientRootHashInput !== recipientProofRootHash) {
                    throw createOrgValidationError(
                        'recipient root hash does not match recipient key transparency proof root.',
                        'ORG_VALIDATION_FAILED',
                        400
                    );
                }
                if (issuerRootHashInput && issuerProofRootHash && issuerRootHashInput !== issuerProofRootHash) {
                    throw createOrgValidationError(
                        'issuer root hash does not match issuer key transparency proof root.',
                        'ORG_VALIDATION_FAILED',
                        400
                    );
                }
                if (ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS) {
                    if (!recipientRootHashInput || !issuerRootHashInput) {
                        throw createOrgValidationError(
                            'recipientKeyTransparencyRootHash and issuerKeyTransparencyRootHash are required for v3 grant issuance by policy.',
                            'ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED',
                            409
                        );
                    }
                    if (!proof || !recipientRootVerification.ok || !recipientRootVerification.isLatestRoot) {
                        throw createOrgValidationError(
                            'Recipient key transparency proof must be bound to latest anchored root for v3 grant issuance.',
                            'ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED',
                            409
                        );
                    }
                    if (!resolvedIssuerProof || !issuerRootVerification.ok || !issuerRootVerification.isLatestRoot) {
                        throw createOrgValidationError(
                            'Issuer key transparency proof must be bound to latest anchored root for v3 grant issuance.',
                            'ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED',
                            409
                        );
                    }
                    if (
                        recipientRootHashInput !== recipientProofRootHash
                        || issuerRootHashInput !== issuerProofRootHash
                        || !latestRootHash
                        || recipientRootHashInput !== latestRootHash
                        || issuerRootHashInput !== latestRootHash
                    ) {
                        throw createOrgValidationError(
                            'v3 grant issuance root hash binding mismatch with latest key transparency root contract.',
                            'ORG_KEY_TRANSPARENCY_ROOT_BINDING_FAILED',
                            409
                        );
                    }
                }
                const issuerVerification = verifyOrganizationGrantEnvelopeSignatureV3({
                    parsedEnvelope: grantValidation.parsed,
                    publicKeyBase64: resolvedIssuerProof?.publicKey || '',
                });
                grantIssuerSignatureVerification = {
                    required: ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY,
                    status: issuerVerification.status,
                    reason: issuerVerification.reason || '',
                    keyPurpose: resolvedIssuerProof ? (issuerSigningProof ? 'signing' : 'encryption') : '',
                    keyFingerprint: sanitizeText(resolvedIssuerProof?.fingerprint, 256),
                    keyTransparencyIndex: clampInt(resolvedIssuerProof?.transparencyIndex, 0, 2_000_000_000, 0),
                    keyTransparencyRootHash: sanitizeText(resolvedIssuerProof?.rootHash, 256),
                    algorithm: sanitizeText(issuerVerification.algorithm, 32),
                    payloadDigest: sanitizeText(issuerVerification.payloadDigest, 256),
                };
                if (ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY) {
                    if (!resolvedIssuerProof) {
                        throw createOrgValidationError(
                            `Issuer signing key proof is required for v3 grants (memberId=${actorMembership.id}).`,
                            'ORG_KEY_TRANSPARENCY_REQUIRED',
                            409
                        );
                    }
                    if (!issuerVerification.ok) {
                        throw createOrgValidationError(
                            `v3 grant signature verification failed: ${issuerVerification.reason || issuerVerification.status}.`,
                            'ORG_SIGNATURE_VERIFY_FAILED',
                            409
                        );
                    }
                }
            }
            if (grantValidation.envelopeFamily !== 'v3' && approvalRequestDigestInput && approvalRequestDigestInput !== approvalBindingDigest) {
                throw createOrgValidationError(
                    'approvalRequestDigest mismatch for grant issuance.',
                    'ORG_CONFLICT',
                    409
                );
            }

            const row = await tx.organizationAccessGrant.create({
                data: {
                    organizationId,
                    vaultId,
                    organizationMemberId: memberId,
                    grantVersion,
                    grantCiphertext: protectAtRest(grantCiphertext, 'access_grant_ciphertext'),
                    status: 'active',
                },
            });
            await syncOrganizationGrantEnvelopeTags(
                tx,
                row.id,
                inferGrantEnvelopeMetadata(grantCiphertext)
            );
            hierarchy.vaultKeys[vaultId] = normalizeVaultKeyStateEntry({
                ...existingVaultState,
                status: vault.status === 'archived' ? 'archived' : 'active',
                grantKind: sanitizeText(grantValidation.parsed?.kind, 80),
                grantVersion,
                grantProvenanceDigest: sanitizeText(grantValidation.digest, 160),
                grantProvenanceVersion: clampInt(grantValidation.parsed?.v, 1, 10000, 2),
                grantProvenanceIssuedAt: nowIso,
                grantProvenanceMemberId: memberId,
                grantProvenanceEnvelopeKind: sanitizeText(grantValidation.parsed?.kind, 120),
                grantProvenanceGrantVersion: grantVersion,
                rotationRequiredAt: '',
                updatedAt: nowIso,
            }, { nowIso });
            hierarchy.updatedAt = nowIso;
            if (approvalState.decisions[approvalRequestKey]) {
                approvalState.decisions[approvalRequestKey] = {
                    ...approvalState.decisions[approvalRequestKey],
                    status: 'approved',
                    updatedAt: nowIso,
                };
            }
            const grantEnvelopeLock = grantValidation.envelopeFamily === 'v3'
                ? lockOrganizationGrantEnvelopePolicyToV3(envelopePolicy.profile, {
                    actorMemberId: actorMembership.id,
                    reason: 'v3_grant_issued',
                    nowIso,
                })
                : {
                    profile: envelopePolicy.profile,
                    changed: false,
                };
            const baseMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, hierarchy);
            let nextMetadata = {
                ...baseMetadata,
                approvals: {
                    config: approvalState.config,
                    decisions: approvalState.decisions,
                },
            };
            if (grantEnvelopeLock.changed) {
                nextMetadata = upsertOrganizationCryptoProfileInMetadata(nextMetadata, grantEnvelopeLock.profile);
            }
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'access_grant_issued',
                targetType: 'organization_access_grant',
                targetId: row.id,
                metadata: {
                    vaultId,
                    memberId,
                    grantVersion,
                    grantProvenanceDigest: grantValidation.digest,
                    grantEnvelopeVersion: clampInt(grantValidation.parsed?.v, 1, 10000, 2),
                    grantEnvelopeKind: sanitizeText(grantValidation.parsed?.kind, 120),
                    grantEnvelopeFamily: sanitizeText(grantValidation.envelopeFamily, 16) || 'v2',
                    grantEnvelopeMinVersionRequired: envelopePolicy.grantMinEnvelopeVersion,
                    grantEnvelopeV3AutoLockEnabled: ORG_AUTO_LOCK_V3_GRANT_ENVELOPE,
                    grantEnvelopeV3PolicyLocked: parseBoolean(grantEnvelopeLock.profile?.requireGrantEnvelopeV3, false),
                    grantEnvelopeV3PolicyLockChanged: grantEnvelopeLock.changed,
                    grantEnvelopeV3PolicyLockedAt: sanitizeText(grantEnvelopeLock.profile?.grantEnvelopeV3LockedAt, 64),
                    grantEnvelopeV3PolicyLockedByMemberId: sanitizeText(grantEnvelopeLock.profile?.grantEnvelopeV3LockedByMemberId, 120),
                    recipientKeyPurpose: grantRecipientKeyProof?.keyPurpose || '',
                    recipientKeyFingerprint: grantRecipientKeyProof?.keyFingerprint || '',
                    recipientKeyTransparencyIndex: clampInt(grantRecipientKeyProof?.transparencyIndex, 0, 2_000_000_000, 0),
                    recipientKeyTransparencyRootHash: grantRecipientKeyProof?.keyTransparencyRootHash || '',
                    recipientRootHashProvided: recipientRootHashInput || '',
                    recipientRootHashExpected: grantRootContractBinding.recipientExpectedRootHash || '',
                    recipientRootContractVerificationStatus: grantRecipientRootContractVerification.ok ? 'verified' : 'failed',
                    recipientRootContractAnchored: grantRecipientRootContractVerification.anchored,
                    recipientRootContractLatest: grantRecipientRootContractVerification.isLatestRoot,
                    recipientRootContractReason: grantRecipientRootContractVerification.reason,
                    recipientRootContractLatestRootHash: grantRecipientRootContractVerification.latestRootHash,
                    recipientRootContractAnchorHash: grantRecipientRootContractVerification.anchorHash,
                    recipientRootContractAnchorIndex: grantRecipientRootContractVerification.anchorIndex,
                    issuerSignatureRequired: grantIssuerSignatureVerification.required,
                    issuerSignatureStatus: grantIssuerSignatureVerification.status,
                    issuerSignatureReason: grantIssuerSignatureVerification.reason,
                    issuerSignatureAlgorithm: grantIssuerSignatureVerification.algorithm,
                    issuerSignaturePayloadDigest: grantIssuerSignatureVerification.payloadDigest,
                    issuerSignatureKeyPurpose: grantIssuerSignatureVerification.keyPurpose,
                    issuerSignatureKeyFingerprint: grantIssuerSignatureVerification.keyFingerprint,
                    issuerSignatureKeyTransparencyIndex: grantIssuerSignatureVerification.keyTransparencyIndex,
                    issuerSignatureKeyTransparencyRootHash: grantIssuerSignatureVerification.keyTransparencyRootHash,
                    issuerKeyFingerprintProvided: issuerKeyFingerprint || '',
                    issuerRootHashProvided: issuerRootHashInput || '',
                    issuerRootHashExpected: grantRootContractBinding.issuerExpectedRootHash || '',
                    issuerRootContractVerificationStatus: grantIssuerRootContractVerification.ok ? 'verified' : 'failed',
                    issuerRootContractAnchored: grantIssuerRootContractVerification.anchored,
                    issuerRootContractLatest: grantIssuerRootContractVerification.isLatestRoot,
                    issuerRootContractReason: grantIssuerRootContractVerification.reason,
                    issuerRootContractLatestRootHash: grantIssuerRootContractVerification.latestRootHash,
                    issuerRootContractAnchorHash: grantIssuerRootContractVerification.anchorHash,
                    issuerRootContractAnchorIndex: grantIssuerRootContractVerification.anchorIndex,
                    issuerKeyTransparencyRequired: ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER,
                    rootContractBindingRequired: grantRootContractBinding.required,
                    rootContractBindingStatus: grantRootContractBinding.status,
                    rootContractBindingReason: grantRootContractBinding.reason,
                    rootContractBindingLatestRootHash: grantRootContractBinding.latestRootHash,
                    grantRuntimeContractRequired: grantRuntimeContractVerification.required,
                    grantRuntimeContractStatus: grantRuntimeContractVerification.status,
                    grantRuntimeContractErrorCount: grantRuntimeContractVerification.errorCount,
                    grantRuntimeContractErrors: grantRuntimeContractVerification.errors,
                    approvalBindingKey: approvalRequestKey,
                    approvalBindingDigest: approvalBindingDigest,
                    approvalBindingDigestProvided: approvalRequestDigestInput || '',
                    approvalBindingReady: approvalBindingReady,
                    approvalBindingStatus: approvalDecisionRecord.status || 'pending',
                    approvalBindingPolicyRequired: ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'grant_issuance_resolved',
                targetType: 'organization_member',
                targetId: memberId,
                metadata: {
                    vaultId,
                    grantId: row.id,
                    grantVersion,
                },
            });

            return row;
        });

        return res.status(201).json({
            grantId: created.id,
            status: created.status,
            grantVersion: created.grantVersion,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/grants/deny', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const memberId = String(req.body?.memberId || '').trim();
    const vaultId = String(req.body?.vaultId || '').trim();
    const requestedGrantVersion = parsePositiveInt(req.body?.grantVersion, 0);
    const providedGrantCiphertext = String(req.body?.grantCiphertext || '').trim();
    const recipientKeyFingerprint = sanitizeText(req.body?.recipientKeyFingerprint, 256);
    const issuerKeyFingerprint = sanitizeText(req.body?.issuerKeyFingerprint, 256);
    const recipientRootHashInput = sanitizeText(
        req.body?.recipientKeyTransparencyRootHash || req.body?.recipientRootHash,
        256
    );
    const issuerRootHashInput = sanitizeText(
        req.body?.issuerKeyTransparencyRootHash || req.body?.issuerRootHash,
        256
    );
    const requestedRecipientKeyPurpose = String(req.body?.recipientKeyPurpose || '').trim().toLowerCase();
    const reason = sanitizeText(req.body?.reason, 256) || 'approval_denied';

    if (!organizationId || !memberId || !vaultId) {
        return errorResponse(res, 400, 'orgId, memberId, and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (providedGrantCiphertext && !isBase64(providedGrantCiphertext)) {
        return errorResponse(res, 400, 'grantCiphertext must be base64 encoded when provided.', 'ORG_VALIDATION_FAILED');
    }
    if (requestedRecipientKeyPurpose && !ORG_KEY_PURPOSES.has(requestedRecipientKeyPurpose)) {
        return errorResponse(res, 400, 'recipientKeyPurpose must be one of: encryption, signing, device.', 'ORG_VALIDATION_FAILED');
    }
    const recipientKeyPurpose = sanitizeOrganizationKeyPurpose(requestedRecipientKeyPurpose || 'encryption', 'encryption');

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        if (!hasPrivilegedRole(actorMembership)) {
            const actorVaultPerm = await resolveVaultPermissions(organizationId, vaultId, actorMembership);
            if (!actorVaultPerm.canManage) {
                return errorResponse(res, 403, 'Grant denial requires manage permission on vault.', 'ORG_FORBIDDEN');
            }
        }

        const [targetMember, vault] = await Promise.all([
            prisma.organizationMember.findFirst({
                where: {
                    id: memberId,
                    organizationId,
                    status: 'active',
                },
            }),
            prisma.organizationVault.findFirst({
                where: {
                    id: vaultId,
                    organizationId,
                    status: 'active',
                    deletedAt: null,
                },
            }),
        ]);
        if (!targetMember) {
            return errorResponse(res, 404, 'Target member not found or not active.', 'ORG_NOT_FOUND');
        }
        if (!vault) {
            return errorResponse(res, 404, 'Target vault not found or not active.', 'ORG_NOT_FOUND');
        }

        const deniedGrantCiphertext = providedGrantCiphertext || Buffer.from(JSON.stringify({
            v: 1,
            kind: 'grant-denied',
            memberId,
            vaultId,
            deniedAt: new Date().toISOString(),
            reason,
        }), 'utf8').toString('base64');

        const created = await prisma.$transaction(async (tx) => {
            const nowIso = new Date().toISOString();
            const organizationState = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                    updatedAt: true,
                },
            });
            if (!organizationState) {
                throw createOrgValidationError('Organization not found.', 'ORG_NOT_FOUND', 404);
            }
            const existingMetadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
            const envelopePolicy = resolveEffectiveOrganizationEnvelopePolicy(existingMetadata, { nowIso });
            const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                knownVaultIds: [vaultId],
                nowIso,
            });
            const existingVaultState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vaultId], {
                keyVersion: 1,
                status: vault.status === 'archived' ? 'archived' : 'active',
                createdAt: toIsoDateOrEmpty(vault.createdAt) || nowIso,
                updatedAt: toIsoDateOrEmpty(organizationState.updatedAt) || nowIso,
                nowIso,
            });

            let grantVersion = requestedGrantVersion;
            if (grantVersion < 1) {
                const latest = await tx.organizationAccessGrant.findFirst({
                    where: {
                        organizationId,
                        vaultId,
                        organizationMemberId: memberId,
                    },
                    orderBy: {
                        grantVersion: 'desc',
                    },
                    select: {
                        grantVersion: true,
                    },
                });
                grantVersion = Number(latest?.grantVersion || 0) + 1;
            }
            grantVersion = Math.max(
                grantVersion,
                clampInt(existingVaultState.grantVersion, 1, 1000000, 1) + 1
            );

            let denyGrantValidation = null;
            let denyGrantRecipientKeyProof = null;
            let denyGrantRuntimeContractVerification = {
                required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
                status: 'skipped',
                errorCount: 0,
                errors: [],
            };
            let denyGrantIssuerSignatureVerification = {
                required: ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY,
                status: 'skipped',
                reason: '',
                keyPurpose: '',
                keyFingerprint: '',
                keyTransparencyIndex: 0,
                keyTransparencyRootHash: '',
                algorithm: '',
                payloadDigest: '',
            };
            let denyGrantRecipientRootContractVerification = {
                ok: false,
                anchored: false,
                isLatestRoot: false,
                reason: '',
                latestRootHash: '',
                anchorHash: '',
                anchorIndex: 0,
            };
            let denyGrantIssuerRootContractVerification = {
                ok: false,
                anchored: false,
                isLatestRoot: false,
                reason: '',
                latestRootHash: '',
                anchorHash: '',
                anchorIndex: 0,
            };
            let denyGrantRootContractBinding = {
                required: ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS,
                status: 'skipped',
                reason: '',
                recipientProvidedRootHash: recipientRootHashInput || '',
                issuerProvidedRootHash: issuerRootHashInput || '',
                recipientExpectedRootHash: '',
                issuerExpectedRootHash: '',
                latestRootHash: '',
            };
            if (providedGrantCiphertext) {
                const validation = validateOrganizationGrantEnvelope(deniedGrantCiphertext, {
                    organizationId,
                    vaultId,
                    memberId,
                    grantVersion,
                    minEnvelopeVersion: envelopePolicy.grantMinEnvelopeVersion,
                    hierarchySchemaVersion: hierarchy.schemaVersion,
                    organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                    vaultKeyVersion: existingVaultState.keyVersion,
                });
                if (!validation.ok) {
                    throw createOrgValidationError(validation.error, 'ORG_VALIDATION_FAILED', 400);
                }
                denyGrantValidation = validation;
                if (validation.envelopeFamily === 'v3') {
                    const runtimeContract = validateOrganizationGrantRuntimeContractV3({
                        organizationId,
                        vaultId,
                        memberId,
                        issuerMemberId: actorMembership.id,
                        hierarchySchemaVersion: hierarchy.schemaVersion,
                        organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                        vaultKeyVersion: existingVaultState.keyVersion,
                        grantVersion,
                        grantBinding: validation.binding,
                        grantRuntimeContext: validation.runtimeContext,
                    });
                    denyGrantRuntimeContractVerification = {
                        required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
                        status: runtimeContract.ok ? 'verified' : 'failed',
                        errorCount: runtimeContract.errors.length,
                        errors: runtimeContract.errors.slice(0, 16),
                    };
                    if (ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING && !runtimeContract.ok) {
                        throw createOrgValidationError(
                            `v3 organization grant runtime contract failed: ${runtimeContract.errors.join('; ')}.`,
                            'ORG_RUNTIME_CONTRACT_FAILED',
                            409
                        );
                    }

                    const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(existingMetadata, {
                        nowIso,
                    });
                    const recipientProof = buildMemberPublicKeyProof(transparencyState, {
                        memberId,
                        keyPurpose: recipientKeyPurpose,
                        nowIso,
                    });
                    if (!recipientProof && ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS) {
                        throw createOrgValidationError(
                            `Recipient key transparency proof is required for v3 grants (memberId=${memberId}, keyPurpose=${recipientKeyPurpose}).`,
                            'ORG_KEY_TRANSPARENCY_REQUIRED',
                            409
                        );
                    }
                    if (recipientProof && recipientKeyFingerprint && sanitizeText(recipientProof.fingerprint, 256) !== recipientKeyFingerprint) {
                        throw createOrgValidationError(
                            'recipientKeyFingerprint mismatch with key transparency directory.',
                            'ORG_VALIDATION_FAILED',
                            400
                        );
                    }
                    if (recipientProof) {
                        denyGrantRecipientKeyProof = {
                            keyPurpose: recipientKeyPurpose,
                            keyFingerprint: sanitizeText(recipientProof.fingerprint, 256),
                            transparencyIndex: clampInt(recipientProof.transparencyIndex, 1, 2_000_000_000, 1),
                            keyTransparencyRootHash: sanitizeText(recipientProof.rootHash, 256),
                        };
                    }

                    const issuerSigningProof = buildMemberPublicKeyProof(transparencyState, {
                        memberId: actorMembership.id,
                        keyPurpose: 'signing',
                        nowIso,
                    });
                    const issuerEncryptionFallbackProof = issuerSigningProof ? null : buildMemberPublicKeyProof(transparencyState, {
                        memberId: actorMembership.id,
                        keyPurpose: 'encryption',
                        nowIso,
                    });
                    const resolvedIssuerProof = issuerSigningProof || issuerEncryptionFallbackProof;
                    if (!resolvedIssuerProof && ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER) {
                        throw createOrgValidationError(
                            `Issuer key transparency proof is required for v3 grants (memberId=${actorMembership.id}).`,
                            'ORG_KEY_TRANSPARENCY_REQUIRED',
                            409
                        );
                    }
                    if (
                        resolvedIssuerProof
                        && issuerKeyFingerprint
                        && sanitizeText(resolvedIssuerProof.fingerprint, 256) !== issuerKeyFingerprint
                    ) {
                        throw createOrgValidationError(
                            'issuerKeyFingerprint mismatch with key transparency directory.',
                            'ORG_VALIDATION_FAILED',
                            400
                        );
                    }
                    const rootContractResolution = await resolveEffectiveKeyTransparencyRootContractFromStorage(
                        organizationId,
                        existingMetadata,
                        {
                            nowIso,
                            transparencyState,
                            fallbackRootHash: sanitizeText(transparencyState.rootHash, 256),
                        }
                    );
                    const rootContractState = rootContractResolution.rootContract;
                    const recipientRootVerification = recipientProof
                        ? verifyMemberPublicKeyProofAgainstTransparencyRootContract(
                            recipientProof,
                            rootContractState,
                            { nowIso }
                        )
                        : {
                            ok: false,
                            anchored: false,
                            isLatestRoot: false,
                            reason: 'proof_missing',
                            latestRootHash: sanitizeText(rootContractState.latestRootHash, 256),
                            anchor: null,
                        };
                    const issuerRootVerification = resolvedIssuerProof
                        ? verifyMemberPublicKeyProofAgainstTransparencyRootContract(
                            resolvedIssuerProof,
                            rootContractState,
                            { nowIso }
                        )
                        : {
                            ok: false,
                            anchored: false,
                            isLatestRoot: false,
                            reason: 'proof_missing',
                            latestRootHash: sanitizeText(rootContractState.latestRootHash, 256),
                            anchor: null,
                        };
                    denyGrantRecipientRootContractVerification = {
                        ok: Boolean(recipientRootVerification.ok),
                        anchored: Boolean(recipientRootVerification.anchored),
                        isLatestRoot: Boolean(recipientRootVerification.isLatestRoot),
                        reason: sanitizeText(recipientRootVerification.reason, 120),
                        latestRootHash: sanitizeText(recipientRootVerification.latestRootHash, 256),
                        anchorHash: sanitizeText(recipientRootVerification.anchor?.anchorHash, 256),
                        anchorIndex: clampInt(recipientRootVerification.anchor?.index, 0, 2_000_000_000, 0),
                    };
                    denyGrantIssuerRootContractVerification = {
                        ok: Boolean(issuerRootVerification.ok),
                        anchored: Boolean(issuerRootVerification.anchored),
                        isLatestRoot: Boolean(issuerRootVerification.isLatestRoot),
                        reason: sanitizeText(issuerRootVerification.reason, 120),
                        latestRootHash: sanitizeText(issuerRootVerification.latestRootHash, 256),
                        anchorHash: sanitizeText(issuerRootVerification.anchor?.anchorHash, 256),
                        anchorIndex: clampInt(issuerRootVerification.anchor?.index, 0, 2_000_000_000, 0),
                    };
                    const recipientProofRootHash = sanitizeText(recipientProof?.rootHash, 256);
                    const issuerProofRootHash = sanitizeText(resolvedIssuerProof?.rootHash, 256);
                    const latestRootHash = sanitizeText(rootContractState.latestRootHash, 256);
                    denyGrantRootContractBinding = {
                        required: ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS,
                        status: 'verified',
                        reason: '',
                        recipientProvidedRootHash: recipientRootHashInput || '',
                        issuerProvidedRootHash: issuerRootHashInput || '',
                        recipientExpectedRootHash: recipientProofRootHash,
                        issuerExpectedRootHash: issuerProofRootHash,
                        latestRootHash,
                    };
                    const rootBindingDiagnostics = [];
                    if (!recipientProof) rootBindingDiagnostics.push('recipient_proof_missing');
                    if (!resolvedIssuerProof) rootBindingDiagnostics.push('issuer_proof_missing');
                    if (recipientProof && !recipientRootVerification.ok) rootBindingDiagnostics.push('recipient_root_not_anchored');
                    if (resolvedIssuerProof && !issuerRootVerification.ok) rootBindingDiagnostics.push('issuer_root_not_anchored');
                    if (rootBindingDiagnostics.length > 0) {
                        denyGrantRootContractBinding.status = 'degraded';
                        denyGrantRootContractBinding.reason = rootBindingDiagnostics[0];
                    }
                    if (recipientRootHashInput && recipientProofRootHash && recipientRootHashInput !== recipientProofRootHash) {
                        throw createOrgValidationError(
                            'recipient root hash does not match recipient key transparency proof root.',
                            'ORG_VALIDATION_FAILED',
                            400
                        );
                    }
                    if (issuerRootHashInput && issuerProofRootHash && issuerRootHashInput !== issuerProofRootHash) {
                        throw createOrgValidationError(
                            'issuer root hash does not match issuer key transparency proof root.',
                            'ORG_VALIDATION_FAILED',
                            400
                        );
                    }
                    if (ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS) {
                        if (!recipientRootHashInput || !issuerRootHashInput) {
                            throw createOrgValidationError(
                                'recipientKeyTransparencyRootHash and issuerKeyTransparencyRootHash are required for v3 grant denial by policy.',
                                'ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED',
                                409
                            );
                        }
                        if (!recipientProof || !recipientRootVerification.ok || !recipientRootVerification.isLatestRoot) {
                            throw createOrgValidationError(
                                'Recipient key transparency proof must be bound to latest anchored root for v3 grant denial.',
                                'ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED',
                                409
                            );
                        }
                        if (!resolvedIssuerProof || !issuerRootVerification.ok || !issuerRootVerification.isLatestRoot) {
                            throw createOrgValidationError(
                                'Issuer key transparency proof must be bound to latest anchored root for v3 grant denial.',
                                'ORG_KEY_TRANSPARENCY_ROOT_BINDING_REQUIRED',
                                409
                            );
                        }
                        if (
                            recipientRootHashInput !== recipientProofRootHash
                            || issuerRootHashInput !== issuerProofRootHash
                            || !latestRootHash
                            || recipientRootHashInput !== latestRootHash
                            || issuerRootHashInput !== latestRootHash
                        ) {
                            throw createOrgValidationError(
                                'v3 grant denial root hash binding mismatch with latest key transparency root contract.',
                                'ORG_KEY_TRANSPARENCY_ROOT_BINDING_FAILED',
                                409
                            );
                        }
                    }

                    const issuerVerification = verifyOrganizationGrantEnvelopeSignatureV3({
                        parsedEnvelope: validation.parsed,
                        publicKeyBase64: resolvedIssuerProof?.publicKey || '',
                    });
                    denyGrantIssuerSignatureVerification = {
                        required: ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY,
                        status: issuerVerification.status,
                        reason: issuerVerification.reason || '',
                        keyPurpose: resolvedIssuerProof ? (issuerSigningProof ? 'signing' : 'encryption') : '',
                        keyFingerprint: sanitizeText(resolvedIssuerProof?.fingerprint, 256),
                        keyTransparencyIndex: clampInt(resolvedIssuerProof?.transparencyIndex, 0, 2_000_000_000, 0),
                        keyTransparencyRootHash: sanitizeText(resolvedIssuerProof?.rootHash, 256),
                        algorithm: sanitizeText(issuerVerification.algorithm, 32),
                        payloadDigest: sanitizeText(issuerVerification.payloadDigest, 256),
                    };
                    if (ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY) {
                        if (!resolvedIssuerProof) {
                            throw createOrgValidationError(
                                `Issuer signing key proof is required for v3 grants (memberId=${actorMembership.id}).`,
                                'ORG_KEY_TRANSPARENCY_REQUIRED',
                                409
                            );
                        }
                        if (!issuerVerification.ok) {
                            throw createOrgValidationError(
                                `v3 grant signature verification failed: ${issuerVerification.reason || issuerVerification.status}.`,
                                'ORG_SIGNATURE_VERIFY_FAILED',
                                409
                            );
                        }
                    }
                }
            }

            const row = await tx.organizationAccessGrant.create({
                data: {
                    organizationId,
                    vaultId,
                    organizationMemberId: memberId,
                    grantVersion,
                    grantCiphertext: protectAtRest(deniedGrantCiphertext, 'access_grant_ciphertext'),
                    status: 'denied',
                    revokedAt: new Date(),
                },
            });
            await syncOrganizationGrantEnvelopeTags(
                tx,
                row.id,
                inferGrantEnvelopeMetadata(deniedGrantCiphertext)
            );

            const grantEnvelopeLock = denyGrantValidation?.envelopeFamily === 'v3'
                ? lockOrganizationGrantEnvelopePolicyToV3(envelopePolicy.profile, {
                    actorMemberId: actorMembership.id,
                    reason: 'v3_grant_denied',
                    nowIso,
                })
                : {
                    profile: envelopePolicy.profile,
                    changed: false,
                };
            const approvalState = resolveApprovalStateFromMetadata(existingMetadata, nowIso);
            const approvalRequestKey = createApprovalRequestKey(memberId, vaultId);
            let nextMetadata = existingMetadata;
            let metadataNeedsUpdate = false;
            if (approvalState.decisions[approvalRequestKey]) {
                approvalState.decisions[approvalRequestKey] = {
                    ...approvalState.decisions[approvalRequestKey],
                    status: 'denied',
                    updatedAt: nowIso,
                };
                nextMetadata = {
                    ...toObjectOrEmpty(nextMetadata),
                    approvals: {
                        config: approvalState.config,
                        decisions: approvalState.decisions,
                    },
                };
                metadataNeedsUpdate = true;
            }
            if (grantEnvelopeLock.changed) {
                nextMetadata = upsertOrganizationCryptoProfileInMetadata(nextMetadata, grantEnvelopeLock.profile);
                metadataNeedsUpdate = true;
            }
            if (metadataNeedsUpdate) {
                await tx.organization.update({
                    where: { id: organizationId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
            }

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'access_grant_denied',
                targetType: 'organization_access_grant',
                targetId: row.id,
                metadata: {
                    vaultId,
                    memberId,
                    grantVersion,
                    reason,
                    grantEnvelopeVersion: denyGrantValidation ? clampInt(denyGrantValidation.parsed?.v, 1, 10000, 1) : 1,
                    grantEnvelopeKind: denyGrantValidation ? sanitizeText(denyGrantValidation.parsed?.kind, 120) : 'grant-denied',
                    grantEnvelopeFamily: denyGrantValidation ? sanitizeText(denyGrantValidation.envelopeFamily, 16) : 'v1',
                    grantEnvelopeMinVersionRequired: envelopePolicy.grantMinEnvelopeVersion,
                    grantEnvelopeV3AutoLockEnabled: ORG_AUTO_LOCK_V3_GRANT_ENVELOPE,
                    grantEnvelopeV3PolicyLocked: parseBoolean(grantEnvelopeLock.profile?.requireGrantEnvelopeV3, false),
                    grantEnvelopeV3PolicyLockChanged: grantEnvelopeLock.changed,
                    grantEnvelopeV3PolicyLockedAt: sanitizeText(grantEnvelopeLock.profile?.grantEnvelopeV3LockedAt, 64),
                    grantEnvelopeV3PolicyLockedByMemberId: sanitizeText(grantEnvelopeLock.profile?.grantEnvelopeV3LockedByMemberId, 120),
                    grantProvenanceDigest: denyGrantValidation ? sanitizeText(denyGrantValidation.digest, 160) : '',
                    recipientKeyPurpose: denyGrantRecipientKeyProof?.keyPurpose || '',
                    recipientKeyFingerprint: denyGrantRecipientKeyProof?.keyFingerprint || '',
                    recipientKeyTransparencyIndex: clampInt(denyGrantRecipientKeyProof?.transparencyIndex, 0, 2_000_000_000, 0),
                    recipientKeyTransparencyRootHash: denyGrantRecipientKeyProof?.keyTransparencyRootHash || '',
                    recipientRootHashProvided: recipientRootHashInput || '',
                    recipientRootHashExpected: denyGrantRootContractBinding.recipientExpectedRootHash || '',
                    recipientRootContractVerificationStatus: denyGrantRecipientRootContractVerification.ok ? 'verified' : 'failed',
                    recipientRootContractAnchored: denyGrantRecipientRootContractVerification.anchored,
                    recipientRootContractLatest: denyGrantRecipientRootContractVerification.isLatestRoot,
                    recipientRootContractReason: denyGrantRecipientRootContractVerification.reason,
                    recipientRootContractLatestRootHash: denyGrantRecipientRootContractVerification.latestRootHash,
                    recipientRootContractAnchorHash: denyGrantRecipientRootContractVerification.anchorHash,
                    recipientRootContractAnchorIndex: denyGrantRecipientRootContractVerification.anchorIndex,
                    issuerSignatureRequired: denyGrantIssuerSignatureVerification.required,
                    issuerSignatureStatus: denyGrantIssuerSignatureVerification.status,
                    issuerSignatureReason: denyGrantIssuerSignatureVerification.reason,
                    issuerSignatureAlgorithm: denyGrantIssuerSignatureVerification.algorithm,
                    issuerSignaturePayloadDigest: denyGrantIssuerSignatureVerification.payloadDigest,
                    issuerSignatureKeyPurpose: denyGrantIssuerSignatureVerification.keyPurpose,
                    issuerSignatureKeyFingerprint: denyGrantIssuerSignatureVerification.keyFingerprint,
                    issuerSignatureKeyTransparencyIndex: denyGrantIssuerSignatureVerification.keyTransparencyIndex,
                    issuerSignatureKeyTransparencyRootHash: denyGrantIssuerSignatureVerification.keyTransparencyRootHash,
                    recipientKeyFingerprintProvided: recipientKeyFingerprint || '',
                    issuerKeyFingerprintProvided: issuerKeyFingerprint || '',
                    issuerRootHashProvided: issuerRootHashInput || '',
                    issuerRootHashExpected: denyGrantRootContractBinding.issuerExpectedRootHash || '',
                    issuerRootContractVerificationStatus: denyGrantIssuerRootContractVerification.ok ? 'verified' : 'failed',
                    issuerRootContractAnchored: denyGrantIssuerRootContractVerification.anchored,
                    issuerRootContractLatest: denyGrantIssuerRootContractVerification.isLatestRoot,
                    issuerRootContractReason: denyGrantIssuerRootContractVerification.reason,
                    issuerRootContractLatestRootHash: denyGrantIssuerRootContractVerification.latestRootHash,
                    issuerRootContractAnchorHash: denyGrantIssuerRootContractVerification.anchorHash,
                    issuerRootContractAnchorIndex: denyGrantIssuerRootContractVerification.anchorIndex,
                    issuerKeyTransparencyRequired: ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER,
                    rootContractBindingRequired: denyGrantRootContractBinding.required,
                    rootContractBindingStatus: denyGrantRootContractBinding.status,
                    rootContractBindingReason: denyGrantRootContractBinding.reason,
                    rootContractBindingLatestRootHash: denyGrantRootContractBinding.latestRootHash,
                    grantRuntimeContractRequired: denyGrantRuntimeContractVerification.required,
                    grantRuntimeContractStatus: denyGrantRuntimeContractVerification.status,
                    grantRuntimeContractErrorCount: denyGrantRuntimeContractVerification.errorCount,
                    grantRuntimeContractErrors: denyGrantRuntimeContractVerification.errors,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'grant_issuance_denied',
                targetType: 'organization_member',
                targetId: memberId,
                metadata: {
                    vaultId,
                    grantId: row.id,
                    grantVersion,
                    reason,
                },
            });

            return row;
        });

        return res.status(201).json({
            grantId: created.id,
            status: created.status,
            grantVersion: created.grantVersion,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/grants/pending-issuance', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!INVITE_ALLOWED_ROLES.has(String(actorMembership.role || '').toLowerCase())) {
            return errorResponse(res, 403, 'Pending grant queue requires manager/admin/owner role.', 'ORG_FORBIDDEN');
        }

        let queue = await getPendingGrantIssuanceQueue(organizationId);
        if (!hasPrivilegedRole(actorMembership)) {
            const actorVaultMap = await getAccessibleVaultMap(organizationId, actorMembership);
            const manageableVaultIds = new Set(
                Array.from(actorVaultMap.entries())
                    .filter(([, permissions]) => permissions.canManage)
                    .map(([vaultId]) => vaultId)
            );
            queue = queue.filter((entry) => manageableVaultIds.has(entry.vaultId));
        }

        const organizationState = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
            },
        });
        const nowIso = new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organizationState?.encryptedPrivateMetadata);
        const envelopePolicy = resolveEffectiveOrganizationEnvelopePolicy(metadata, { nowIso });
        const approvalState = resolveApprovalStateFromMetadata(metadata, nowIso);
        const queueVaultIds = Array.from(new Set(queue.map((entry) => String(entry.vaultId || '').trim()).filter(Boolean)));
        const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(metadata, {
            knownVaultIds: queueVaultIds,
            nowIso,
        });
        const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, { nowIso });
        const rootContractResolution = await resolveEffectiveKeyTransparencyRootContractFromStorage(
            organizationId,
            metadata,
            {
                nowIso,
                transparencyState,
                fallbackRootHash: sanitizeText(transparencyState.rootHash, 256),
            }
        );
        const rootContract = rootContractResolution.rootContract;
        const pending = queue.map((entry) => {
            const requestKey = createApprovalRequestKey(entry.memberId, entry.vaultId);
            const approvalRecord = normalizeApprovalBindingRecord(
                approvalState.decisions[requestKey],
                requestKey
            );
            const approvalBindingDigest = buildApprovalBindingDigest(approvalRecord, requestKey);
            const vaultKeyState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[entry.vaultId], {
                keyVersion: 1,
                status: 'active',
                nowIso,
            });
            const recipientProof = buildMemberPublicKeyProof(transparencyState, {
                memberId: entry.memberId,
                keyPurpose: 'encryption',
                nowIso,
            });
            const recipientRootContractVerification = recipientProof
                ? verifyMemberPublicKeyProofAgainstTransparencyRootContract(
                    recipientProof,
                    rootContract,
                    { nowIso }
                )
                : null;
            const issuerSigningProof = buildMemberPublicKeyProof(transparencyState, {
                memberId: actorMembership.id,
                keyPurpose: 'signing',
                nowIso,
            });
            const issuerEncryptionFallbackProof = issuerSigningProof ? null : buildMemberPublicKeyProof(transparencyState, {
                memberId: actorMembership.id,
                keyPurpose: 'encryption',
                nowIso,
            });
            const issuerProof = issuerSigningProof || issuerEncryptionFallbackProof;
            const issuerRootContractVerification = issuerProof
                ? verifyMemberPublicKeyProofAgainstTransparencyRootContract(
                    issuerProof,
                    rootContract,
                    { nowIso }
                )
                : null;
            return {
                ...entry,
                v3GrantRuntimeExpectation: {
                    required: true,
                    hierarchySchemaVersion: hierarchy.schemaVersion,
                    organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                    vaultKeyVersion: vaultKeyState.keyVersion,
                    nextGrantVersion: clampInt(vaultKeyState.grantVersion + 1, 1, 1_000_000, 1),
                    envelopeKind: ORG_GRANT_ENVELOPE_V3_KIND,
                    minGrantEnvelopeVersion: envelopePolicy.grantMinEnvelopeVersion,
                    requireGrantEnvelopeV3: envelopePolicy.grantMinEnvelopeVersion >= 3,
                    executionMode: 'organization_ork_svk_itemkey',
                    requireApprovalBinding: ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS,
                    requireRecipientKeyTransparency: ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS,
                    requireIssuerKeyTransparency: ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER,
                    requireRootContractBinding: ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS,
                    rootContractLatestRootHash: sanitizeText(rootContract.latestRootHash, 256),
                    recipientKeyPurpose: 'encryption',
                    recipientKeyProofAvailable: Boolean(recipientProof),
                    recipientKeyFingerprint: sanitizeText(recipientProof?.fingerprint, 256),
                    recipientKeyTransparencyRootHash: sanitizeText(recipientProof?.rootHash, 256),
                    recipientRootContractAnchored: Boolean(recipientRootContractVerification?.anchored),
                    recipientRootContractLatest: Boolean(recipientRootContractVerification?.isLatestRoot),
                    issuerKeyPurpose: issuerProof ? (issuerSigningProof ? 'signing' : 'encryption') : '',
                    issuerKeyProofAvailable: Boolean(issuerProof),
                    issuerKeyFingerprint: sanitizeText(issuerProof?.fingerprint, 256),
                    issuerKeyTransparencyRootHash: sanitizeText(issuerProof?.rootHash, 256),
                    issuerRootContractAnchored: Boolean(issuerRootContractVerification?.anchored),
                    issuerRootContractLatest: Boolean(issuerRootContractVerification?.isLatestRoot),
                },
                approvalBinding: {
                    requestKey,
                    digest: approvalBindingDigest,
                    ready: isApprovalBindingReady(approvalRecord),
                    status: approvalRecord.status,
                    requiredByPolicyForV3Grants: ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS,
                    rootContractBindingRequiredByPolicy: ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS,
                    grantEnvelopeMinVersionRequired: envelopePolicy.grantMinEnvelopeVersion,
                },
            };
        });

        return res.json({
            pending,
            total: pending.length,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/vaults', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const [permissionMap, organizationState] = await Promise.all([
            getAccessibleVaultMap(organizationId, membership, { includeArchived: true }),
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            }),
        ]);
        const vaultIds = Array.from(permissionMap.keys());
        if (vaultIds.length === 0) {
            return res.json({ vaults: [] });
        }
        const metadata = parseOrganizationPrivateMetadata(organizationState?.encryptedPrivateMetadata);
        const vaultDepartmentTags = resolveVaultDepartmentTagsFromMetadata(metadata);

        const vaults = await prisma.organizationVault.findMany({
            where: {
                id: { in: vaultIds },
                organizationId,
                status: {
                    in: ['active', 'archived'],
                },
                deletedAt: null,
            },
            orderBy: {
                createdAt: 'desc',
            },
            select: {
                id: true,
                nameEncrypted: true,
                descriptionEncrypted: true,
                status: true,
                archivedAt: true,
                createdAt: true,
                updatedAt: true,
            },
        });

        return res.json({
            vaults: vaults.map((vault) => ({
                id: vault.id,
                nameEncrypted: revealAtRest(vault.nameEncrypted, 'vault_name_encrypted'),
                descriptionEncrypted: revealAtRest(vault.descriptionEncrypted || '', 'vault_description_encrypted'),
                status: vault.status,
                departmentTagEncrypted: vaultDepartmentTags[vault.id] || '',
                permissions: permissionMap.get(vault.id) || {
                    canRead: false,
                    canWrite: false,
                    canManage: false,
                    canExport: false,
                },
                archivedAt: vault.archivedAt,
                createdAt: vault.createdAt,
                updatedAt: vault.updatedAt,
            })),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/vaults', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const nameEncrypted = String(req.body?.nameEncrypted || '').trim();
    const descriptionEncrypted = String(req.body?.descriptionEncrypted || '').trim();
    const hasDepartmentTagEncrypted = Object.prototype.hasOwnProperty.call(req.body || {}, 'departmentTagEncrypted');
    const departmentTagEncrypted = String(req.body?.departmentTagEncrypted || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    if (!nameEncrypted || !isBase64(nameEncrypted)) {
        return errorResponse(res, 400, 'nameEncrypted must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }
    if (descriptionEncrypted && !isBase64(descriptionEncrypted)) {
        return errorResponse(res, 400, 'descriptionEncrypted must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }
    if (hasDepartmentTagEncrypted && departmentTagEncrypted && !isBase64(departmentTagEncrypted)) {
        return errorResponse(res, 400, 'departmentTagEncrypted must be base64 encoded when provided.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageVaultRegistry(actorMembership)) {
            return errorResponse(res, 403, 'Vault create action is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const created = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationVault.create({
                data: {
                    organizationId,
                    nameEncrypted: protectAtRest(nameEncrypted, 'vault_name_encrypted'),
                    descriptionEncrypted: descriptionEncrypted
                        ? protectAtRest(descriptionEncrypted, 'vault_description_encrypted')
                        : null,
                    status: 'active',
                    createdByMemberId: actorMembership.id,
                },
            });

            const organizationState = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            });
            if (organizationState) {
                const existingMetadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
                const resolvedHierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                    knownVaultIds: [row.id],
                    nowIso: row.createdAt.toISOString(),
                });
                resolvedHierarchy.vaultKeys[row.id] = normalizeVaultKeyStateEntry(
                    {
                        ...resolvedHierarchy.vaultKeys[row.id],
                        keyVersion: 1,
                        status: 'active',
                        createdAt: row.createdAt.toISOString(),
                        updatedAt: row.createdAt.toISOString(),
                        grantKind: '',
                        grantVersion: 1,
                        wrapHintKind: ORG_ITEM_WRAP_HINT_KIND,
                        wrapHintVersion: 2,
                    },
                    { nowIso: row.createdAt.toISOString() }
                );
                resolvedHierarchy.updatedAt = row.createdAt.toISOString();
                let nextMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, resolvedHierarchy);
                if (hasDepartmentTagEncrypted) {
                    nextMetadata = upsertVaultDepartmentTagInMetadata(nextMetadata, row.id, departmentTagEncrypted);
                }
                await tx.organization.update({
                    where: { id: organizationId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
            }

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_created',
                targetType: 'organization_vault',
                targetId: row.id,
                metadata: {
                    createdByRole: actorMembership.role,
                    departmentTag: hasDepartmentTagEncrypted
                        ? decodeVaultDepartmentTagEnvelope(departmentTagEncrypted)
                        : '',
                },
            });

            return row;
        });

        return res.status(201).json({
            id: created.id,
            nameEncrypted: revealAtRest(created.nameEncrypted, 'vault_name_encrypted'),
            descriptionEncrypted: revealAtRest(created.descriptionEncrypted || '', 'vault_description_encrypted'),
            departmentTagEncrypted: hasDepartmentTagEncrypted ? departmentTagEncrypted : '',
            status: created.status,
            archivedAt: created.archivedAt,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/vaults/:vaultId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const hasNameEncrypted = Object.prototype.hasOwnProperty.call(req.body || {}, 'nameEncrypted');
    const hasDescriptionEncrypted = Object.prototype.hasOwnProperty.call(req.body || {}, 'descriptionEncrypted');
    const hasDepartmentTagEncrypted = Object.prototype.hasOwnProperty.call(req.body || {}, 'departmentTagEncrypted');
    const hasStatus = Object.prototype.hasOwnProperty.call(req.body || {}, 'status');

    const nameEncrypted = String(req.body?.nameEncrypted || '').trim();
    const descriptionRaw = req.body?.descriptionEncrypted;
    const descriptionEncrypted = descriptionRaw == null ? '' : String(descriptionRaw).trim();
    const departmentTagRaw = req.body?.departmentTagEncrypted;
    const departmentTagEncrypted = departmentTagRaw == null ? '' : String(departmentTagRaw).trim();
    const status = normalizeVaultStatus(req.body?.status);

    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!hasNameEncrypted && !hasDescriptionEncrypted && !hasDepartmentTagEncrypted && !hasStatus) {
        return errorResponse(res, 400, 'At least one updatable field is required.', 'ORG_VALIDATION_FAILED');
    }
    if (hasNameEncrypted && (!nameEncrypted || !isBase64(nameEncrypted))) {
        return errorResponse(res, 400, 'nameEncrypted must be non-empty base64.', 'ORG_VALIDATION_FAILED');
    }
    if (hasDescriptionEncrypted && descriptionEncrypted && !isBase64(descriptionEncrypted)) {
        return errorResponse(res, 400, 'descriptionEncrypted must be base64 when provided.', 'ORG_VALIDATION_FAILED');
    }
    if (hasDepartmentTagEncrypted && departmentTagEncrypted && !isBase64(departmentTagEncrypted)) {
        return errorResponse(res, 400, 'departmentTagEncrypted must be base64 when provided.', 'ORG_VALIDATION_FAILED');
    }
    if (hasStatus && !status) {
        return errorResponse(res, 400, 'status must be active or archived.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageVaultRegistry(actorMembership)) {
            return errorResponse(res, 403, 'Vault update action is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const [vault, organizationState] = await Promise.all([
            prisma.organizationVault.findFirst({
                where: {
                    id: vaultId,
                    organizationId,
                    deletedAt: null,
                },
                select: {
                    id: true,
                    status: true,
                    archivedAt: true,
                },
            }),
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            }),
        ]);
        if (!vault || !organizationState) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }
        const existingMetadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
        const existingVaultDepartmentTags = resolveVaultDepartmentTagsFromMetadata(existingMetadata);
        let responseDepartmentTagEncrypted = existingVaultDepartmentTags[vault.id] || '';

        if (!hasPrivilegedRole(actorMembership)) {
            const actorPermissions = await resolveVaultPermissions(organizationId, vault.id, actorMembership);
            if (!actorPermissions.canManage) {
                return errorResponse(res, 403, 'Vault update requires manage permission.', 'ORG_FORBIDDEN');
            }
        }

        const updated = await prisma.$transaction(async (tx) => {
            const data = {
                ...(hasNameEncrypted ? { nameEncrypted: protectAtRest(nameEncrypted, 'vault_name_encrypted') } : {}),
                ...(hasDescriptionEncrypted
                    ? {
                        descriptionEncrypted: descriptionEncrypted
                            ? protectAtRest(descriptionEncrypted, 'vault_description_encrypted')
                            : null,
                    }
                    : {}),
                ...(hasStatus ? {
                    status,
                    archivedAt: status === 'archived' ? new Date() : null,
                } : {}),
            };
            let metadataUpdated = false;
            if (hasDepartmentTagEncrypted) {
                const nextMetadata = upsertVaultDepartmentTagInMetadata(existingMetadata, vault.id, departmentTagEncrypted);
                await tx.organization.update({
                    where: { id: organizationId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
                responseDepartmentTagEncrypted = departmentTagEncrypted || '';
                metadataUpdated = true;
            }

            const row = await tx.organizationVault.update({
                where: { id: vault.id },
                data,
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_updated',
                targetType: 'organization_vault',
                targetId: row.id,
                metadata: {
                    statusBefore: vault.status,
                    statusAfter: row.status,
                    updatedFields: [
                        ...Object.keys(data),
                        ...(metadataUpdated ? ['departmentTagEncrypted'] : []),
                    ],
                    departmentTag: hasDepartmentTagEncrypted
                        ? decodeVaultDepartmentTagEnvelope(departmentTagEncrypted)
                        : decodeVaultDepartmentTagEnvelope(responseDepartmentTagEncrypted),
                },
            });

            return row;
        });

        return res.json({
            id: updated.id,
            nameEncrypted: revealAtRest(updated.nameEncrypted, 'vault_name_encrypted'),
            descriptionEncrypted: revealAtRest(updated.descriptionEncrypted || '', 'vault_description_encrypted'),
            departmentTagEncrypted: responseDepartmentTagEncrypted,
            status: updated.status,
            archivedAt: updated.archivedAt,
            updatedAt: updated.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/vaults/:vaultId/governance', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const [vault, organization, policy] = await Promise.all([
            prisma.organizationVault.findFirst({
                where: {
                    id: vaultId,
                    organizationId,
                    deletedAt: null,
                },
                select: {
                    id: true,
                    status: true,
                },
            }),
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                    updatedAt: true,
                },
            }),
            prisma.organizationPolicy.findUnique({
                where: { organizationId },
                select: {
                    requireStepUpForExport: true,
                    requireDeviceApproval: true,
                },
            }),
        ]);
        if (!vault || !organization) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        const actorRole = String(actorMembership.role || '').toLowerCase();
        if (!AUDIT_ALLOWED_ROLES.has(actorRole) && !hasPrivilegedRole(actorMembership)) {
            const actorPermissions = await resolveVaultPermissions(organizationId, vault.id, actorMembership);
            if (!actorPermissions.canRead && !actorPermissions.canManage) {
                return errorResponse(res, 403, 'Vault governance visibility requires read or manage access.', 'ORG_FORBIDDEN');
            }
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const profiles = resolveVaultGovernanceProfilesFromMetadata(metadata);
        const defaults = resolveVaultGovernanceDefaultsFromMetadata(metadata);
        const policyEngine = resolvePolicyEngineStateFromMetadata(metadata);
        const profile = sanitizeVaultGovernanceProfile(profiles[vault.id], { vaultId: vault.id });
        const effective = resolveEffectiveVaultGovernance(profile, policy || {}, defaults, {
            policyEngineRules: policyEngine.rules,
        });
        return res.json({
            organizationId,
            vaultId: vault.id,
            defaults,
            profile,
            effective,
            updatedAt: profile.updatedAt || organization.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/vaults/:vaultId/governance', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageVaultRegistry(actorMembership)) {
            return errorResponse(res, 403, 'Vault governance update is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const [vault, organization, policy] = await Promise.all([
            prisma.organizationVault.findFirst({
                where: {
                    id: vaultId,
                    organizationId,
                    deletedAt: null,
                },
                select: {
                    id: true,
                },
            }),
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            }),
            prisma.organizationPolicy.findUnique({
                where: { organizationId },
                select: {
                    requireStepUpForExport: true,
                    requireDeviceApproval: true,
                },
            }),
        ]);
        if (!vault || !organization) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        if (!hasPrivilegedRole(actorMembership)) {
            const actorPermissions = await resolveVaultPermissions(organizationId, vault.id, actorMembership);
            if (!actorPermissions.canManage) {
                return errorResponse(res, 403, 'Vault governance update requires manage permission.', 'ORG_FORBIDDEN');
            }
        }

        const nowIso = new Date().toISOString();
        const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const profiles = resolveVaultGovernanceProfilesFromMetadata(existingMetadata);
        const defaults = resolveVaultGovernanceDefaultsFromMetadata(existingMetadata);
        const policyEngine = resolvePolicyEngineStateFromMetadata(existingMetadata);
        const nextProfile = sanitizeVaultGovernanceProfile(
            {
                ...profiles[vault.id],
                ...toObjectOrEmpty(req.body?.profile || req.body),
                vaultId: vault.id,
                updatedAt: nowIso,
                updatedByMemberId: actorMembership.id,
            },
            { vaultId: vault.id, updatedAt: nowIso, updatedByMemberId: actorMembership.id }
        );
        profiles[vault.id] = nextProfile;
        const nextMetadata = {
            ...existingMetadata,
            vaultGovernanceProfiles: profiles,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_governance_updated',
                targetType: 'organization_vault',
                targetId: vault.id,
                metadata: {
                    sensitivity: nextProfile.sensitivity,
                    exportStepUpMode: nextProfile.exportStepUpMode,
                    deviceApprovalMode: nextProfile.deviceApprovalMode,
                    accessApprovalMode: nextProfile.accessApprovalMode,
                },
            });
        });

        return res.json({
            organizationId,
            vaultId: vault.id,
            defaults,
            profile: nextProfile,
            effective: resolveEffectiveVaultGovernance(nextProfile, policy || {}, defaults, {
                policyEngineRules: policyEngine.rules,
            }),
            updatedAt: nowIso,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/security/key-hierarchy', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const isPrivilegedActor = hasPrivilegedRole(actorMembership);
        let visibleVaultIds = [];
        if (!isPrivilegedActor) {
            const accessMap = await getAccessibleVaultMap(organizationId, actorMembership, { includeArchived: true });
            visibleVaultIds = Array.from(accessMap.keys());
        }

        const [organization, vaults] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    createdAt: true,
                    updatedAt: true,
                },
            }),
            prisma.organizationVault.findMany({
                where: {
                    organizationId,
                    ...(isPrivilegedActor ? {} : {
                        id: {
                            in: visibleVaultIds.length > 0 ? visibleVaultIds : ['__none__'],
                        },
                    }),
                    deletedAt: null,
                },
                select: {
                    id: true,
                    createdAt: true,
                    status: true,
                },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const knownVaultIds = vaults.map((entry) => entry.id);
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const envelopePolicy = resolveEffectiveOrganizationEnvelopePolicy(metadata, {
            nowIso: organization.updatedAt.toISOString(),
        });
        const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(metadata, {
            knownVaultIds,
            nowIso: organization.updatedAt.toISOString(),
        });
        const keyTransparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, {
            nowIso: organization.updatedAt.toISOString(),
        });
        const keyTransparencyDirectory = listTransparencyDirectoryEntries(keyTransparencyState, {
            memberIds: isPrivilegedActor ? null : [actorMembership.id],
            nowIso: organization.updatedAt.toISOString(),
        });
        for (const vault of vaults) {
            const state = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vault.id], {
                keyVersion: 1,
                status: vault.status === 'archived' ? 'archived' : 'active',
                createdAt: vault.createdAt.toISOString(),
                updatedAt: hierarchy.updatedAt,
                nowIso: hierarchy.updatedAt,
            });
            if (vault.status === 'archived') {
                state.status = 'archived';
            }
            hierarchy.vaultKeys[vault.id] = state;
        }

        return res.json({
            organizationId: organization.id,
            keyHierarchy: {
                schemaVersion: hierarchy.schemaVersion,
                itemEnvelope: hierarchy.itemEnvelope,
                envelopePolicy: {
                    itemMinEnvelopeVersion: envelopePolicy.itemMinEnvelopeVersion,
                    grantMinEnvelopeVersion: envelopePolicy.grantMinEnvelopeVersion,
                    requireItemEnvelopeV3: envelopePolicy.itemMinEnvelopeVersion >= 3,
                    requireGrantEnvelopeV3: envelopePolicy.grantMinEnvelopeVersion >= 3,
                },
                organizationRootKey: hierarchy.organizationRootKey,
                updatedAt: hierarchy.updatedAt,
                vaultKeys: Object.entries(hierarchy.vaultKeys).map(([vaultId, state]) => ({
                    vaultId,
                    ...state,
                })),
            },
            keyTransparency: {
                schemaVersion: keyTransparencyDirectory.schemaVersion,
                updatedAt: keyTransparencyDirectory.updatedAt,
                rootHash: keyTransparencyDirectory.rootHash,
                logLength: keyTransparencyDirectory.logLength,
                visibleKeyCount: keyTransparencyDirectory.entries.length,
            },
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/security/public-keys', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const isPrivilegedActor = hasPrivilegedRole(actorMembership);
        const queryMemberId = String(req.query?.memberId || '').trim();
        if (queryMemberId && queryMemberId !== actorMembership.id && !isPrivilegedActor) {
            return errorResponse(res, 403, 'Public-key directory visibility is limited to your own membership.', 'ORG_FORBIDDEN');
        }
        const memberIds = isPrivilegedActor
            ? (queryMemberId ? [queryMemberId] : null)
            : [actorMembership.id];

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, {
            nowIso: organization.updatedAt.toISOString(),
        });
        const directory = listTransparencyDirectoryEntries(transparencyState, {
            memberIds,
            nowIso: organization.updatedAt.toISOString(),
        });

        return res.json({
            organizationId,
            keyTransparency: {
                schemaVersion: directory.schemaVersion,
                updatedAt: directory.updatedAt,
                rootHash: directory.rootHash,
                logLength: directory.logLength,
                entries: directory.entries,
            },
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/security/public-keys', auth, requireStepUp('org_member_key_register'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }
    const requestedMemberId = String(req.body?.memberId || '').trim();
    const requestedPurpose = String(req.body?.keyPurpose || '').trim().toLowerCase();
    const keyPurpose = sanitizeOrganizationKeyPurpose(requestedPurpose || 'encryption', 'encryption');
    const publicKey = String(req.body?.publicKey || '').trim();
    const fingerprint = sanitizeText(req.body?.fingerprint, 256);
    const signature = String(req.body?.signature || '').trim();
    const reason = sanitizeText(req.body?.reason, 180) || 'manual_registration';
    if (requestedPurpose && !ORG_KEY_PURPOSES.has(requestedPurpose)) {
        return errorResponse(res, 400, 'keyPurpose must be one of: encryption, signing, device.', 'ORG_VALIDATION_FAILED');
    }
    if (!publicKey || !isBase64(publicKey)) {
        return errorResponse(res, 400, 'publicKey must be base64 encoded.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const memberId = requestedMemberId || actorMembership.id;
        if (memberId !== actorMembership.id && !hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Only owner/admin can register keys for another member.', 'ORG_FORBIDDEN');
        }

        const result = await prisma.$transaction(async (tx) => {
            const [organization, targetMember] = await Promise.all([
                tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                        updatedAt: true,
                    },
                }),
                tx.organizationMember.findFirst({
                    where: {
                        id: memberId,
                        organizationId,
                        status: 'active',
                    },
                    select: {
                        id: true,
                        role: true,
                    },
                }),
            ]);
            if (!organization) {
                throw createOrgValidationError('Organization not found.', 'ORG_NOT_FOUND', 404);
            }
            if (!targetMember) {
                throw createOrgValidationError('Target member not found or not active.', 'ORG_NOT_FOUND', 404);
            }

            const nowIso = new Date().toISOString();
            const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, {
                nowIso: toIsoDateOrEmpty(organization.updatedAt) || nowIso,
            });
            const registration = registerMemberPublicKeyInTransparency(transparencyState, {
                memberId: targetMember.id,
                actorMemberId: actorMembership.id,
                keyPurpose,
                publicKey,
                fingerprint,
                signature,
                reason,
                nowIso,
            });
            if (!registration.ok) {
                throw createOrgValidationError(registration.error, 'ORG_VALIDATION_FAILED', 400);
            }

            let nextMetadata = upsertOrganizationKeyTransparencyInMetadata(metadata, registration.state);
            const rootContractState = resolveKeyTransparencyRootContractFromMetadata(nextMetadata, {
                nowIso,
                fallbackRootHash: sanitizeText(registration.state?.rootHash, 256),
            });
            const rootAnchoring = appendKeyTransparencyRootAnchor(rootContractState, {
                rootHash: sanitizeText(registration.state?.rootHash, 256),
                source: registration.entry?.event === 'rotate'
                    ? 'member_key_rotate'
                    : registration.entry?.event === 'register'
                        ? 'member_key_register'
                        : 'member_key_verify',
                memberId: targetMember.id,
                actorMemberId: actorMembership.id,
                keyPurpose,
                reason,
                logLength: Array.isArray(registration.state?.log) ? registration.state.log.length : 0,
                nowIso,
            });
            if (!rootAnchoring.ok) {
                throw createOrgValidationError(rootAnchoring.error, 'ORG_VALIDATION_FAILED', 400);
            }
            nextMetadata = upsertKeyTransparencyRootContractInMetadata(nextMetadata, rootAnchoring.contract);
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            const actionType = registration.alreadyActive
                ? 'member_public_key_verified'
                : registration.entry?.event === 'rotate'
                    ? 'member_public_key_rotated'
                    : 'member_public_key_registered';
            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType,
                targetType: 'organization_member_public_key',
                targetId: targetMember.id,
                metadata: {
                    memberId: targetMember.id,
                    memberRole: targetMember.role,
                    keyPurpose,
                    keyFingerprint: sanitizeText(registration.entry?.fingerprint, 256),
                    transparencyIndex: clampInt(registration.entry?.index, 1, 2_000_000_000, 1),
                    rootHash: sanitizeText(registration.state?.rootHash, 256),
                    rootContractAnchorHash: sanitizeText(rootAnchoring.anchor?.anchorHash, 256),
                    rootContractAnchorCount: clampInt(rootAnchoring.contract?.anchorCount, 0, 5_000_000, 0),
                    alreadyActive: Boolean(registration.alreadyActive),
                    reason,
                },
            });

            return {
                targetMemberId: targetMember.id,
                memberRole: targetMember.role,
                registration,
                rootAnchoring,
            };
        });

        await mirrorOrganizationRootAnchorToExternalStore(organizationId, result.rootAnchoring, {
            nowIso: result.rootAnchoring?.anchor?.createdAt,
        });

        return res.status(201).json({
            organizationId,
            memberId: result.targetMemberId,
            memberRole: result.memberRole,
            keyPurpose,
            keyFingerprint: sanitizeText(result.registration.entry?.fingerprint, 256),
            transparencyIndex: clampInt(result.registration.entry?.index, 1, 2_000_000_000, 1),
            rootHash: sanitizeText(result.registration.state?.rootHash, 256),
            rootContractAnchorHash: sanitizeText(result.rootAnchoring?.anchor?.anchorHash, 256),
            rootContractAnchorCount: clampInt(result.rootAnchoring?.contract?.anchorCount, 0, 5_000_000, 0),
            updatedAt: toIsoDateOrEmpty(result.registration.state?.updatedAt) || new Date().toISOString(),
            alreadyActive: Boolean(result.registration.alreadyActive),
            event: sanitizeText(result.registration.entry?.event, 32) || 'register',
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/security/public-keys/root-contract', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const isPrivilegedActor = hasPrivilegedRole(actorMembership);
        const includeAnchors = parseBoolean(req.query?.includeAnchors, false);
        if (includeAnchors && !isPrivilegedActor) {
            return errorResponse(res, 403, 'Root contract anchors are limited to owner/admin roles.', 'ORG_FORBIDDEN');
        }
        const inclusionProofRootHash = sanitizeText(req.query?.includeInclusionProofForRootHash, 256);
        const limit = clampInt(parsePositiveInt(req.query?.limit, 50), 1, 500, 50);

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const nowIso = toIsoDateOrEmpty(organization.updatedAt) || new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, { nowIso });
        const rootContractResolution = await resolveEffectiveKeyTransparencyRootContractFromStorage(
            organizationId,
            metadata,
            {
                nowIso,
                transparencyState,
                fallbackRootHash: sanitizeText(transparencyState.rootHash, 256),
            }
        );
        const rootContract = rootContractResolution.rootContract;
        const anchors = includeAnchors
            ? rootContract.anchors.slice(-limit).map((entry) => ({
                index: clampInt(entry.index, 1, 2_000_000_000, 1),
                rootHash: sanitizeText(entry.rootHash, 256),
                previousRootHash: sanitizeText(entry.previousRootHash, 256),
                anchorHash: sanitizeText(entry.anchorHash, 256),
                previousAnchorHash: sanitizeText(entry.previousAnchorHash, 256),
                source: sanitizeText(entry.source, 64),
                memberId: sanitizeText(entry.memberId, 120),
                actorMemberId: sanitizeText(entry.actorMemberId, 120),
                keyPurpose: sanitizeText(entry.keyPurpose, 32),
                reason: sanitizeText(entry.reason, 180),
                logLength: clampInt(entry.logLength, 0, 10_000, 0),
                createdAt: toIsoDateOrEmpty(entry.createdAt),
            }))
            : [];
        const inclusionProof = inclusionProofRootHash
            ? buildRootContractInclusionProof(rootContract, inclusionProofRootHash, { nowIso })
            : null;

        return res.json({
            organizationId,
            rootContract: {
                schemaVersion: rootContract.schemaVersion,
                updatedAt: rootContract.updatedAt,
                latestRootHash: rootContract.latestRootHash,
                latestAnchorHash: rootContract.latestAnchorHash,
                anchorCount: clampInt(rootContract.anchorCount, 0, 5_000_000, 0),
                includeAnchors,
                anchors,
            },
            ...(inclusionProof
                ? {
                    inclusionProof,
                }
                : {}),
            storage: {
                source: sanitizeText(rootContractResolution.source, 64),
                externalStoreAvailable: Boolean(rootContractResolution.externalRootContract?.ok),
                externalAnchorCount: clampInt(rootContractResolution.externalRootContract?.anchorCount, 0, 5_000_000, 0),
                externalParseErrorCount: clampInt(rootContractResolution.externalRootContract?.parseErrorCount, 0, 1_000_000, 0),
                externalLatestRootHash: sanitizeText(rootContractResolution.externalRootContract?.latestRootHash, 256),
            },
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/security/public-keys/:memberId/proof', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const memberId = String(req.params.memberId || '').trim();
    if (!organizationId || !memberId) {
        return errorResponse(res, 400, 'orgId and memberId are required.', 'ORG_VALIDATION_FAILED');
    }
    const requestedPurpose = String(req.query?.keyPurpose || '').trim().toLowerCase();
    if (requestedPurpose && !ORG_KEY_PURPOSES.has(requestedPurpose)) {
        return errorResponse(res, 400, 'keyPurpose must be one of: encryption, signing, device.', 'ORG_VALIDATION_FAILED');
    }
    const keyPurpose = sanitizeOrganizationKeyPurpose(requestedPurpose || 'encryption', 'encryption');
    const includeRootContract = parseBoolean(req.query?.includeRootContract, true);
    const includeRootAnchors = parseBoolean(req.query?.includeRootAnchors, false);
    const includeRootInclusionProof = parseBoolean(req.query?.includeRootInclusionProof, true);

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const isPrivilegedActor = hasPrivilegedRole(actorMembership);
        if (memberId !== actorMembership.id && !hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Key proof visibility is limited to your own membership.', 'ORG_FORBIDDEN');
        }
        if (includeRootAnchors && !isPrivilegedActor) {
            return errorResponse(res, 403, 'Root contract anchors are limited to owner/admin roles.', 'ORG_FORBIDDEN');
        }
        const rootAnchorLimit = clampInt(parsePositiveInt(req.query?.rootAnchorLimit, 20), 1, 200, 20);

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, {
            nowIso: organization.updatedAt.toISOString(),
        });
        const proof = buildMemberPublicKeyProof(transparencyState, {
            memberId,
            keyPurpose,
            nowIso: organization.updatedAt.toISOString(),
        });
        if (!proof) {
            return errorResponse(res, 404, 'Public key proof not found for member and purpose.', 'ORG_NOT_FOUND');
        }
        const rootContractResolution = await resolveEffectiveKeyTransparencyRootContractFromStorage(
            organizationId,
            metadata,
            {
                nowIso: organization.updatedAt.toISOString(),
                transparencyState,
                fallbackRootHash: sanitizeText(transparencyState.rootHash, 256),
            }
        );
        const rootContract = rootContractResolution.rootContract;
        const rootContractVerification = verifyMemberPublicKeyProofAgainstTransparencyRootContract(
            proof,
            rootContract,
            {
                nowIso: organization.updatedAt.toISOString(),
            }
        );
        const rootContractInclusionProof = includeRootInclusionProof
            ? buildRootContractInclusionProof(
                rootContract,
                sanitizeText(proof.rootHash, 256),
                { nowIso: organization.updatedAt.toISOString() }
            )
            : null;

        return res.json({
            organizationId,
            proof,
            rootContractVerification: {
                ok: Boolean(rootContractVerification.ok),
                anchored: Boolean(rootContractVerification.anchored),
                isLatestRoot: Boolean(rootContractVerification.isLatestRoot),
                reason: sanitizeText(rootContractVerification.reason, 120),
                latestRootHash: sanitizeText(rootContractVerification.latestRootHash, 256),
                anchorHash: sanitizeText(rootContractVerification.anchor?.anchorHash, 256),
                anchorIndex: clampInt(rootContractVerification.anchor?.index, 0, 2_000_000_000, 0),
                source: sanitizeText(rootContractResolution.source, 64),
            },
            ...(rootContractInclusionProof
                ? {
                    rootContractInclusionProof,
                }
                : {}),
            ...(includeRootContract
                ? {
                    rootContract: {
                        schemaVersion: rootContract.schemaVersion,
                        updatedAt: rootContract.updatedAt,
                        latestRootHash: rootContract.latestRootHash,
                        latestAnchorHash: rootContract.latestAnchorHash,
                        anchorCount: clampInt(rootContract.anchorCount, 0, 5_000_000, 0),
                        anchors: includeRootAnchors
                            ? rootContract.anchors.slice(-rootAnchorLimit).map((entry) => ({
                                index: clampInt(entry.index, 1, 2_000_000_000, 1),
                                rootHash: sanitizeText(entry.rootHash, 256),
                                previousRootHash: sanitizeText(entry.previousRootHash, 256),
                                anchorHash: sanitizeText(entry.anchorHash, 256),
                                previousAnchorHash: sanitizeText(entry.previousAnchorHash, 256),
                                source: sanitizeText(entry.source, 64),
                                memberId: sanitizeText(entry.memberId, 120),
                                actorMemberId: sanitizeText(entry.actorMemberId, 120),
                                keyPurpose: sanitizeText(entry.keyPurpose, 32),
                                reason: sanitizeText(entry.reason, 180),
                                logLength: clampInt(entry.logLength, 0, 10_000, 0),
                                createdAt: toIsoDateOrEmpty(entry.createdAt),
                            }))
                            : [],
                    },
                }
                : {}),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/vaults/:vaultId/keys/rotate-status', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        const vault = await prisma.organizationVault.findFirst({
            where: {
                id: vaultId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
                status: true,
                createdAt: true,
            },
        });
        if (!vault) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        if (!hasPrivilegedRole(actorMembership)) {
            const actorPermissions = await resolveVaultPermissions(organizationId, vault.id, actorMembership);
            if (!actorPermissions.canManage) {
                return errorResponse(res, 403, 'Vault rotation status requires manage permission.', 'ORG_FORBIDDEN');
            }
        }

        const organizationState = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organizationState) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
        const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(metadata, {
            knownVaultIds: [vault.id],
            nowIso: new Date().toISOString(),
        });
        const vaultKeyState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vault.id], {
            keyVersion: 1,
            status: vault.status === 'archived' ? 'archived' : 'active',
            createdAt: toIsoDateOrEmpty(vault.createdAt),
            updatedAt: toIsoDateOrEmpty(organizationState.updatedAt),
            nowIso: new Date().toISOString(),
        });

        return res.json({
            organizationId,
            vaultId: vault.id,
            keyState: vaultKeyState,
            hierarchyUpdatedAt: hierarchy.updatedAt,
            rotationJob: {
                timeoutMinutes: ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES,
                expired: isVaultRotationJobExpired(vaultKeyState.rotationJob, new Date().toISOString()),
            },
            rotationProgress: summarizeVaultRotationProgressJournal(vaultKeyState.rotationJob?.progressJournal || {
                totalItems: clampInt(vaultKeyState.rotationJob?.expectedAffectedItems, 0, 5_000_000, 0),
            }),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/vaults/:vaultId/keys/rotate-resume', auth, requireStepUp('org_vault_key_rotate'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const rotateLockToken = parseBoolean(req.body?.rotateLockToken, true);
    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Vault key rotation resume requires owner/admin role.', 'ORG_FORBIDDEN');
        }

        const result = await prisma.$transaction(async (tx) => {
            const [organization, vault] = await Promise.all([
                tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                        updatedAt: true,
                    },
                }),
                tx.organizationVault.findFirst({
                    where: {
                        id: vaultId,
                        organizationId,
                        deletedAt: null,
                    },
                    select: {
                        id: true,
                        status: true,
                        createdAt: true,
                    },
                }),
            ]);
            if (!organization || !vault) return null;

            const nowIso = new Date().toISOString();
            const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                knownVaultIds: [vault.id],
                nowIso,
            });
            const existingVaultState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vault.id], {
                keyVersion: 1,
                status: vault.status === 'archived' ? 'archived' : 'active',
                createdAt: toIsoDateOrEmpty(vault.createdAt) || nowIso,
                updatedAt: toIsoDateOrEmpty(organization.updatedAt) || nowIso,
                nowIso,
            });
            const rotationJob = normalizeVaultRotationJobState(existingVaultState.rotationJob, {
                nowIso,
                expectedKeyVersion: existingVaultState.keyVersion + 1,
                expectedGrantVersion: existingVaultState.grantVersion + 1,
                expectedAffectedItems: 0,
            });
            if (!rotationJob || rotationJob.status !== 'pending_commit') {
                throw createOrgValidationError('No pending vault rotation job to resume.', 'ORG_CONFLICT', 409);
            }

            if (isVaultRotationJobExpired(rotationJob, nowIso)) {
                const cancelledJob = normalizeVaultRotationJobState({
                    ...rotationJob,
                    status: 'cancelled',
                    cancelledAt: nowIso,
                    cancelledByMemberId: actorMembership.id,
                    reason: sanitizeText(rotationJob.reason, 180) || 'rotation_job_expired',
                    updatedAt: nowIso,
                }, {
                    nowIso,
                    expectedKeyVersion: rotationJob.expectedKeyVersion,
                    expectedGrantVersion: rotationJob.expectedGrantVersion,
                    expectedAffectedItems: rotationJob.expectedAffectedItems,
                });
                hierarchy.vaultKeys[vault.id] = normalizeVaultKeyStateEntry({
                    ...existingVaultState,
                    status: vault.status === 'archived' ? 'archived' : 'rotation_required',
                    rotationRequiredAt: existingVaultState.rotationRequiredAt || nowIso,
                    rotationReason: 'rotation_job_expired',
                    updatedAt: nowIso,
                    rotationJob: cancelledJob,
                }, { nowIso });
                hierarchy.updatedAt = nowIso;

                const nextMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, hierarchy);
                await tx.organization.update({
                    where: { id: organizationId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });

                await logOrgActivity(tx, {
                    organizationId,
                    actorMemberId: actorMembership.id,
                    actionType: 'vault_key_rotation_job_expired',
                    targetType: 'organization_vault',
                    targetId: vault.id,
                    metadata: {
                        jobId: rotationJob.jobId,
                        previousStatus: rotationJob.status,
                    },
                });

                throw createOrgValidationError('Rotation job expired. Start a new rotation job.', 'ORG_CONFLICT', 409);
            }

            let resumedJob = rotationJob;
            let lockTokenRotated = false;
            if (rotateLockToken) {
                const rotatedLockToken = sha256Base64UrlV3([
                    organizationId,
                    vault.id,
                    actorMembership.id,
                    rotationJob.jobId,
                    nowIso,
                    crypto.randomBytes(12).toString('hex'),
                ].join(':'));
                resumedJob = normalizeVaultRotationJobState({
                    ...rotationJob,
                    lockToken: rotatedLockToken,
                    updatedAt: nowIso,
                }, {
                    nowIso,
                    expectedKeyVersion: rotationJob.expectedKeyVersion,
                    expectedGrantVersion: rotationJob.expectedGrantVersion,
                    expectedAffectedItems: rotationJob.expectedAffectedItems,
                });
                hierarchy.vaultKeys[vault.id] = normalizeVaultKeyStateEntry({
                    ...existingVaultState,
                    rotationJob: resumedJob,
                    updatedAt: nowIso,
                }, { nowIso });
                hierarchy.updatedAt = nowIso;

                const nextMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, hierarchy);
                await tx.organization.update({
                    where: { id: organizationId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
                lockTokenRotated = true;
            }

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_key_rotation_resumed',
                targetType: 'organization_vault',
                targetId: vault.id,
                metadata: {
                    jobId: resumedJob.jobId,
                    lockTokenRotated,
                    expectedKeyVersion: resumedJob.expectedKeyVersion,
                    expectedGrantVersion: resumedJob.expectedGrantVersion,
                    expectedAffectedItems: resumedJob.expectedAffectedItems,
                },
            });

            const startedTs = new Date(String(resumedJob.startedAt || '')).getTime();
            const expiresAt = Number.isFinite(startedTs)
                ? new Date(startedTs + ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES * 60 * 1000).toISOString()
                : '';

            return {
                organizationId,
                vaultId: vault.id,
                keyState: hierarchy.vaultKeys[vault.id] || existingVaultState,
                hierarchyUpdatedAt: hierarchy.updatedAt || toIsoDateOrEmpty(organization.updatedAt) || nowIso,
                rotationJob: {
                    jobId: resumedJob.jobId,
                    lockToken: sanitizeText(resumedJob.lockToken, 256),
                    expectedKeyVersion: resumedJob.expectedKeyVersion,
                    expectedGrantVersion: resumedJob.expectedGrantVersion,
                    expectedAffectedItems: resumedJob.expectedAffectedItems,
                    startedAt: resumedJob.startedAt,
                    expiresAt,
                    timeoutMinutes: ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES,
                    lockTokenRotated,
                    progress: summarizeVaultRotationProgressJournal(resumedJob.progressJournal),
                },
            };
        });

        if (!result) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }
        return res.json(result);
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/vaults/:vaultId/keys/rotate-start', auth, requireStepUp('org_vault_key_rotate'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const rotationReason = sanitizeText(req.body?.reason, 180) || 'manual_rotation';
    const requestDigest = sanitizeText(req.body?.requestDigest, 256);
    const expectedAffectedItemsInput = clampInt(req.body?.expectedAffectedItems, 0, 5_000_000, 0);
    const forceRestart = parseBoolean(req.body?.forceRestart, false);
    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Vault key rotation requires owner/admin role.', 'ORG_FORBIDDEN');
        }

        const result = await prisma.$transaction(async (tx) => {
            const [organization, vault] = await Promise.all([
                tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                        updatedAt: true,
                    },
                }),
                tx.organizationVault.findFirst({
                    where: {
                        id: vaultId,
                        organizationId,
                        deletedAt: null,
                    },
                    select: {
                        id: true,
                        status: true,
                        createdAt: true,
                    },
                }),
            ]);
            if (!organization || !vault) {
                return null;
            }

            const nowIso = new Date().toISOString();
            const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                knownVaultIds: [vault.id],
                nowIso,
            });
            const existingVaultState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vault.id], {
                keyVersion: 1,
                status: vault.status === 'archived' ? 'archived' : 'active',
                createdAt: toIsoDateOrEmpty(vault.createdAt) || nowIso,
                updatedAt: toIsoDateOrEmpty(organization.updatedAt) || nowIso,
                nowIso,
            });
            const discoveredAffectedItems = await tx.organizationItem.count({
                where: {
                    organizationId,
                    vaultId: vault.id,
                    deletedAt: null,
                },
            });
            const expectedAffectedItems = expectedAffectedItemsInput > 0
                ? expectedAffectedItemsInput
                : discoveredAffectedItems;
            const existingRotationJob = normalizeVaultRotationJobState(existingVaultState.rotationJob, {
                nowIso,
                expectedKeyVersion: existingVaultState.keyVersion + 1,
                expectedGrantVersion: existingVaultState.grantVersion + 1,
                expectedAffectedItems,
            });
            const existingPendingJobExpired = isVaultRotationJobExpired(existingRotationJob, nowIso);
            if (existingRotationJob?.status === 'pending_commit' && !forceRestart && !existingPendingJobExpired) {
                throw createOrgValidationError(
                    `rotation already pending commit for vault ${vault.id}.`,
                    'ORG_CONFLICT',
                    409
                );
            }
            if (existingRotationJob?.status === 'pending_commit' && existingPendingJobExpired) {
                const cancelledJob = normalizeVaultRotationJobState({
                    ...existingRotationJob,
                    status: 'cancelled',
                    cancelledAt: nowIso,
                    cancelledByMemberId: actorMembership.id,
                    reason: sanitizeText(existingRotationJob.reason, 180) || 'rotation_job_expired',
                    updatedAt: nowIso,
                }, {
                    nowIso,
                    expectedKeyVersion: existingRotationJob.expectedKeyVersion,
                    expectedGrantVersion: existingRotationJob.expectedGrantVersion,
                    expectedAffectedItems: existingRotationJob.expectedAffectedItems,
                });
                hierarchy.vaultKeys[vault.id] = normalizeVaultKeyStateEntry({
                    ...existingVaultState,
                    status: vault.status === 'archived' ? 'archived' : 'rotation_required',
                    rotationRequiredAt: existingVaultState.rotationRequiredAt || nowIso,
                    rotationReason: 'rotation_job_expired',
                    updatedAt: nowIso,
                    rotationJob: cancelledJob,
                }, { nowIso });
            }

            const expectedKeyVersion = clampInt(existingVaultState.keyVersion + 1, 1, 1_000_000, existingVaultState.keyVersion + 1);
            const expectedGrantVersion = clampInt(existingVaultState.grantVersion + 1, 1, 1_000_000, existingVaultState.grantVersion + 1);
            const jobSeed = [
                organizationId,
                vault.id,
                actorMembership.id,
                nowIso,
                expectedKeyVersion,
                expectedGrantVersion,
                requestDigest || '',
            ].join(':');
            const jobId = `rot_${sha256Base64UrlV3(jobSeed).slice(0, 40)}`;
            const lockToken = sha256Base64UrlV3(`${jobSeed}:lock:${crypto.randomBytes(16).toString('hex')}`);
            const rotationJob = normalizeVaultRotationJobState({
                jobId,
                status: 'pending_commit',
                startedAt: nowIso,
                startedByMemberId: actorMembership.id,
                reason: rotationReason,
                requestDigest,
                lockToken,
                expectedKeyVersion,
                expectedGrantVersion,
                expectedAffectedItems,
                progressJournal: {
                    totalItems: expectedAffectedItems,
                    processedItems: 0,
                    rewrappedItems: 0,
                    failedItems: 0,
                    pendingItems: expectedAffectedItems,
                    percentComplete: 0,
                    startedAt: nowIso,
                    updatedAt: nowIso,
                    checkpoints: [
                        {
                            at: nowIso,
                            source: 'rotation_start',
                            actorMemberId: actorMembership.id,
                            note: rotationReason,
                            checkpointDigest: requestDigest,
                            batchSize: 0,
                            processedItems: 0,
                            rewrappedItems: 0,
                            failedItems: 0,
                            startCursor: '',
                            endCursor: '',
                        },
                    ],
                },
                updatedAt: nowIso,
            }, {
                nowIso,
                expectedKeyVersion,
                expectedGrantVersion,
                expectedAffectedItems,
            });

            hierarchy.vaultKeys[vault.id] = normalizeVaultKeyStateEntry({
                ...existingVaultState,
                status: vault.status === 'archived' ? 'archived' : 'rotating',
                rotationRequiredAt: existingVaultState.rotationRequiredAt || nowIso,
                rotationReason,
                updatedAt: nowIso,
                rotationJob,
            }, { nowIso });
            hierarchy.updatedAt = nowIso;

            const nextMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, hierarchy);
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_key_rotation_started',
                targetType: 'organization_vault',
                targetId: vault.id,
                metadata: {
                    jobId,
                    rotationReason,
                    expectedKeyVersion,
                    expectedGrantVersion,
                    expectedAffectedItems,
                    forceRestart,
                    replacedExpiredPendingJob: Boolean(existingRotationJob?.status === 'pending_commit' && existingPendingJobExpired),
                    requestDigest,
                    discoveredAffectedItems,
                },
            });

            return {
                organizationId,
                vaultId: vault.id,
                keyState: hierarchy.vaultKeys[vault.id],
                hierarchyUpdatedAt: hierarchy.updatedAt,
                rotationJob: {
                    jobId,
                    lockToken,
                    expiresAt: new Date(new Date(nowIso).getTime() + ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES * 60 * 1000).toISOString(),
                    timeoutMinutes: ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES,
                    progress: summarizeVaultRotationProgressJournal(rotationJob.progressJournal),
                },
            };
        });

        if (!result) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        return res.status(201).json(result);
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/vaults/:vaultId/keys/rotate-executor/run', auth, requireStepUp('org_vault_key_rotate'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const jobId = sanitizeText(req.body?.jobId, 160);
    const lockTokenInput = sanitizeText(req.body?.lockToken, 256);
    const batchSize = clampInt(
        req.body?.batchSize,
        1,
        ORG_VAULT_ROTATION_EXECUTOR_MAX_BATCH_SIZE,
        ORG_VAULT_ROTATION_EXECUTOR_DEFAULT_BATCH_SIZE
    );
    const checkpointDigest = sanitizeText(req.body?.checkpointDigest, 256);
    const checkpointNote = sanitizeText(req.body?.note, 220);
    const checkpointSource = sanitizeText(req.body?.source, 64) || 'background_executor';
    const startCursorInput = sanitizeText(req.body?.startCursor, 220);
    const hasRewrappedInput = Object.prototype.hasOwnProperty.call(toObjectOrEmpty(req.body), 'rewrappedItemCount');
    const hasFailedInput = Object.prototype.hasOwnProperty.call(toObjectOrEmpty(req.body), 'failedItemCount');

    if (!organizationId || !vaultId || !jobId) {
        return errorResponse(res, 400, 'orgId, vaultId, and jobId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!lockTokenInput) {
        return errorResponse(res, 400, 'lockToken is required to run rotation executor.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Vault rotation executor requires owner/admin role.', 'ORG_FORBIDDEN');
        }

        const result = await prisma.$transaction(async (tx) => {
            const [organization, vault] = await Promise.all([
                tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                        updatedAt: true,
                    },
                }),
                tx.organizationVault.findFirst({
                    where: {
                        id: vaultId,
                        organizationId,
                        deletedAt: null,
                    },
                    select: {
                        id: true,
                        status: true,
                        createdAt: true,
                    },
                }),
            ]);
            if (!organization || !vault) return null;

            const nowIso = new Date().toISOString();
            const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                knownVaultIds: [vault.id],
                nowIso,
            });
            const existingVaultState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vault.id], {
                keyVersion: 1,
                status: vault.status === 'archived' ? 'archived' : 'active',
                createdAt: toIsoDateOrEmpty(vault.createdAt) || nowIso,
                updatedAt: toIsoDateOrEmpty(organization.updatedAt) || nowIso,
                nowIso,
            });
            const rotationJob = normalizeVaultRotationJobState(existingVaultState.rotationJob, {
                nowIso,
                expectedKeyVersion: existingVaultState.keyVersion + 1,
                expectedGrantVersion: existingVaultState.grantVersion + 1,
                expectedAffectedItems: 0,
            });
            if (!rotationJob || rotationJob.status !== 'pending_commit') {
                throw createOrgValidationError('No pending vault rotation job found for executor run.', 'ORG_CONFLICT', 409);
            }
            if (rotationJob.jobId !== jobId) {
                throw createOrgValidationError('Rotation jobId mismatch.', 'ORG_CONFLICT', 409);
            }
            if (isVaultRotationJobExpired(rotationJob, nowIso)) {
                throw createOrgValidationError('Rotation job expired. Start a new rotation job.', 'ORG_CONFLICT', 409);
            }
            if (sanitizeText(rotationJob.lockToken, 256) !== lockTokenInput) {
                throw createOrgValidationError('Rotation lockToken mismatch.', 'ORG_CONFLICT', 409);
            }

            const activeItemCount = await tx.organizationItem.count({
                where: {
                    organizationId,
                    vaultId: vault.id,
                    deletedAt: null,
                },
            });
            const baseJournal = normalizeVaultRotationProgressJournal(rotationJob.progressJournal, {
                totalItems: Math.max(rotationJob.expectedAffectedItems, activeItemCount),
                startedAt: rotationJob.startedAt,
                updatedAt: nowIso,
                nowIso,
            });
            const totalItems = Math.max(baseJournal.totalItems, rotationJob.expectedAffectedItems, activeItemCount);
            const startCursor = startCursorInput || sanitizeText(baseJournal.lastCursor, 220);

            const rows = await tx.organizationItem.findMany({
                where: {
                    organizationId,
                    vaultId: vault.id,
                    deletedAt: null,
                    ...(startCursor
                        ? {
                            id: {
                                gt: startCursor,
                            },
                        }
                        : {}),
                },
                orderBy: {
                    id: 'asc',
                },
                take: batchSize,
                select: {
                    id: true,
                },
            });

            const processedItemCount = rows.length;
            const defaultRewrappedCount = processedItemCount;
            const rewrappedItemCount = hasRewrappedInput
                ? clampInt(req.body?.rewrappedItemCount, 0, processedItemCount, defaultRewrappedCount)
                : defaultRewrappedCount;
            const defaultFailedCount = Math.max(processedItemCount - rewrappedItemCount, 0);
            const failedItemCount = hasFailedInput
                ? clampInt(req.body?.failedItemCount, 0, processedItemCount, defaultFailedCount)
                : defaultFailedCount;

            const nextProcessedItems = clampInt(
                baseJournal.processedItems + processedItemCount,
                0,
                5_000_000,
                baseJournal.processedItems + processedItemCount
            );
            const nextRewrappedItems = clampInt(
                Math.min(baseJournal.rewrappedItems + rewrappedItemCount, nextProcessedItems),
                0,
                5_000_000,
                0
            );
            const maxFailedItems = Math.max(nextProcessedItems - nextRewrappedItems, 0);
            const nextFailedItems = clampInt(
                Math.min(baseJournal.failedItems + failedItemCount, maxFailedItems),
                0,
                5_000_000,
                0
            );
            const endCursor = processedItemCount > 0
                ? sanitizeText(rows[rows.length - 1]?.id, 220)
                : startCursor;

            let progressJournal = normalizeVaultRotationProgressJournal({
                ...baseJournal,
                totalItems,
                processedItems: nextProcessedItems,
                rewrappedItems: nextRewrappedItems,
                failedItems: nextFailedItems,
                lastCursor: endCursor,
                updatedAt: nowIso,
            }, {
                totalItems,
                startedAt: baseJournal.startedAt || rotationJob.startedAt,
                updatedAt: nowIso,
                lastCursor: endCursor,
                nowIso,
            });
            progressJournal = appendVaultRotationProgressCheckpoint(progressJournal, {
                at: nowIso,
                source: checkpointSource,
                actorMemberId: actorMembership.id,
                note: checkpointNote,
                checkpointDigest,
                batchSize,
                processedItems: progressJournal.processedItems,
                rewrappedItems: progressJournal.rewrappedItems,
                failedItems: progressJournal.failedItems,
                startCursor,
                endCursor,
            });

            const nextExpectedAffectedItems = Math.max(rotationJob.expectedAffectedItems, totalItems);
            const nextRotationJob = normalizeVaultRotationJobState({
                ...rotationJob,
                expectedAffectedItems: nextExpectedAffectedItems,
                progressJournal,
                updatedAt: nowIso,
            }, {
                nowIso,
                expectedKeyVersion: rotationJob.expectedKeyVersion,
                expectedGrantVersion: rotationJob.expectedGrantVersion,
                expectedAffectedItems: nextExpectedAffectedItems,
            });
            hierarchy.vaultKeys[vault.id] = normalizeVaultKeyStateEntry({
                ...existingVaultState,
                status: vault.status === 'archived' ? 'archived' : 'rotating',
                rotationJob: nextRotationJob,
                updatedAt: nowIso,
            }, { nowIso });
            hierarchy.updatedAt = nowIso;

            const nextMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, hierarchy);
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            const progressSummary = summarizeVaultRotationProgressJournal(nextRotationJob.progressJournal);
            const hasMore = progressSummary.pendingItems > 0 && processedItemCount > 0;

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_key_rotation_progress_checkpoint',
                targetType: 'organization_vault',
                targetId: vault.id,
                metadata: {
                    jobId: nextRotationJob.jobId,
                    batchSize,
                    processedItemCount,
                    rewrappedItemCount,
                    failedItemCount,
                    startCursor,
                    endCursor,
                    checkpointDigest,
                    checkpointSource,
                    progress: progressSummary,
                    hasMore,
                    activeItemCount,
                },
            });

            return {
                organizationId,
                vaultId: vault.id,
                keyState: hierarchy.vaultKeys[vault.id],
                hierarchyUpdatedAt: hierarchy.updatedAt,
                rotationJob: {
                    jobId: nextRotationJob.jobId,
                    expectedKeyVersion: nextRotationJob.expectedKeyVersion,
                    expectedGrantVersion: nextRotationJob.expectedGrantVersion,
                    expectedAffectedItems: nextRotationJob.expectedAffectedItems,
                    startedAt: nextRotationJob.startedAt,
                    timeoutMinutes: ORG_VAULT_ROTATION_JOB_TIMEOUT_MINUTES,
                    progress: progressSummary,
                },
                executor: {
                    batchSize,
                    processedItemCount,
                    rewrappedItemCount,
                    failedItemCount,
                    startCursor,
                    endCursor,
                    hasMore,
                    checkpointAt: nowIso,
                    processedItemIds: rows.map((entry) => String(entry.id || '').trim()).filter(Boolean),
                },
                rotationProgress: progressSummary,
            };
        });

        if (!result) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }
        return res.json(result);
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/vaults/:vaultId/keys/rotate-commit', auth, requireStepUp('org_vault_key_rotate'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const jobId = sanitizeText(req.body?.jobId, 160);
    const commitDigest = sanitizeText(req.body?.commitDigest, 256);
    const lockTokenInput = sanitizeText(req.body?.lockToken, 256);
    const rotationReason = sanitizeText(req.body?.reason, 180) || 'manual_rotation_commit';
    const rotatedItemCount = clampInt(req.body?.rotatedItemCount, 0, 5_000_000, 0);
    const nextGrantVersionInput = parsePositiveInt(req.body?.nextGrantVersion, 0);
    const grantProvenanceDigest = sanitizeText(req.body?.grantProvenanceDigest, 160);
    const grantProvenanceEnvelopeKind = sanitizeText(req.body?.grantProvenanceEnvelopeKind, 120) || ORG_GRANT_ENVELOPE_V2_KIND;
    const grantProvenanceVersion = clampInt(req.body?.grantProvenanceVersion, 1, 10_000, 3);
    if (!organizationId || !vaultId || !jobId) {
        return errorResponse(res, 400, 'orgId, vaultId, and jobId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!grantProvenanceDigest) {
        return errorResponse(res, 400, 'grantProvenanceDigest is required to commit vault rotation.', 'ORG_VALIDATION_FAILED');
    }
    if (!lockTokenInput) {
        return errorResponse(res, 400, 'lockToken is required to commit vault rotation.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Vault key rotation requires owner/admin role.', 'ORG_FORBIDDEN');
        }

        const result = await prisma.$transaction(async (tx) => {
            const [organization, vault] = await Promise.all([
                tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                        updatedAt: true,
                    },
                }),
                tx.organizationVault.findFirst({
                    where: {
                        id: vaultId,
                        organizationId,
                        deletedAt: null,
                    },
                    select: {
                        id: true,
                        status: true,
                        createdAt: true,
                    },
                }),
            ]);
            if (!organization || !vault) return null;

            const nowIso = new Date().toISOString();
            const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                knownVaultIds: [vault.id],
                nowIso,
            });
            const existingVaultState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vault.id], {
                keyVersion: 1,
                status: vault.status === 'archived' ? 'archived' : 'active',
                createdAt: toIsoDateOrEmpty(vault.createdAt) || nowIso,
                updatedAt: toIsoDateOrEmpty(organization.updatedAt) || nowIso,
                nowIso,
            });
            const rotationJob = normalizeVaultRotationJobState(existingVaultState.rotationJob, {
                nowIso,
                expectedKeyVersion: existingVaultState.keyVersion + 1,
                expectedGrantVersion: existingVaultState.grantVersion + 1,
                expectedAffectedItems: 0,
            });
            if (!rotationJob || rotationJob.status !== 'pending_commit') {
                throw createOrgValidationError('No pending vault rotation job found for commit.', 'ORG_CONFLICT', 409);
            }
            if (rotationJob.jobId !== jobId) {
                throw createOrgValidationError('Rotation jobId mismatch.', 'ORG_CONFLICT', 409);
            }
            if (isVaultRotationJobExpired(rotationJob, nowIso)) {
                throw createOrgValidationError('Rotation job expired. Start a new rotation job.', 'ORG_CONFLICT', 409);
            }
            if (sanitizeText(rotationJob.lockToken, 256) !== lockTokenInput) {
                throw createOrgValidationError('Rotation lockToken mismatch.', 'ORG_CONFLICT', 409);
            }

            const nextKeyVersion = Math.max(
                clampInt(rotationJob.expectedKeyVersion, 1, 1_000_000, existingVaultState.keyVersion + 1),
                clampInt(existingVaultState.keyVersion + 1, 1, 1_000_000, existingVaultState.keyVersion + 1)
            );
            const nextGrantVersion = Math.max(
                nextGrantVersionInput > 0 ? nextGrantVersionInput : 0,
                clampInt(rotationJob.expectedGrantVersion, 1, 1_000_000, existingVaultState.grantVersion + 1),
                clampInt(existingVaultState.grantVersion + 1, 1, 1_000_000, existingVaultState.grantVersion + 1)
            );
            const baseProgressJournal = normalizeVaultRotationProgressJournal(rotationJob.progressJournal, {
                totalItems: Math.max(rotationJob.expectedAffectedItems, rotatedItemCount),
                startedAt: rotationJob.startedAt,
                updatedAt: nowIso,
                nowIso,
            });
            const totalProgressItems = Math.max(
                baseProgressJournal.totalItems,
                rotationJob.expectedAffectedItems,
                rotatedItemCount,
                baseProgressJournal.processedItems
            );
            const finalProcessedItems = Math.max(baseProgressJournal.processedItems, Math.min(rotatedItemCount, totalProgressItems));
            const finalRewrappedItems = Math.max(baseProgressJournal.rewrappedItems, Math.min(rotatedItemCount, finalProcessedItems));
            const finalFailedItems = Math.min(baseProgressJournal.failedItems, Math.max(finalProcessedItems - finalRewrappedItems, 0));
            let committedProgressJournal = normalizeVaultRotationProgressJournal({
                ...baseProgressJournal,
                totalItems: totalProgressItems,
                processedItems: finalProcessedItems,
                rewrappedItems: finalRewrappedItems,
                failedItems: finalFailedItems,
                updatedAt: nowIso,
            }, {
                totalItems: totalProgressItems,
                startedAt: baseProgressJournal.startedAt || rotationJob.startedAt,
                updatedAt: nowIso,
                nowIso,
            });
            committedProgressJournal = appendVaultRotationProgressCheckpoint(committedProgressJournal, {
                at: nowIso,
                source: 'rotation_commit',
                actorMemberId: actorMembership.id,
                note: rotationReason,
                checkpointDigest: commitDigest,
                batchSize: 0,
                processedItems: committedProgressJournal.processedItems,
                rewrappedItems: committedProgressJournal.rewrappedItems,
                failedItems: committedProgressJournal.failedItems,
                startCursor: sanitizeText(committedProgressJournal.lastCursor, 220),
                endCursor: sanitizeText(committedProgressJournal.lastCursor, 220),
            });
            const committedJob = normalizeVaultRotationJobState({
                ...rotationJob,
                status: 'committed',
                committedAt: nowIso,
                committedByMemberId: actorMembership.id,
                rotatedItemCount,
                commitDigest,
                expectedAffectedItems: totalProgressItems,
                progressJournal: committedProgressJournal,
                updatedAt: nowIso,
            }, {
                nowIso,
                expectedKeyVersion: nextKeyVersion,
                expectedGrantVersion: nextGrantVersion,
                expectedAffectedItems: totalProgressItems,
            });

            hierarchy.vaultKeys[vault.id] = normalizeVaultKeyStateEntry({
                ...existingVaultState,
                keyVersion: nextKeyVersion,
                grantVersion: nextGrantVersion,
                grantProvenanceDigest,
                grantProvenanceVersion,
                grantProvenanceIssuedAt: nowIso,
                grantProvenanceMemberId: actorMembership.id,
                grantProvenanceEnvelopeKind,
                grantProvenanceGrantVersion: nextGrantVersion,
                status: vault.status === 'archived' ? 'archived' : 'rotated',
                lastRotatedAt: nowIso,
                rotatedByMemberId: actorMembership.id,
                rotationReason,
                rotationRequiredAt: '',
                updatedAt: nowIso,
                rotationJob: committedJob,
            }, { nowIso });
            hierarchy.updatedAt = nowIso;

            const nextMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, hierarchy);
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_key_rotation_committed',
                targetType: 'organization_vault',
                targetId: vault.id,
                metadata: {
                    jobId: rotationJob.jobId,
                    keyVersionBefore: existingVaultState.keyVersion,
                    keyVersionAfter: nextKeyVersion,
                    grantVersionBefore: existingVaultState.grantVersion,
                    grantVersionAfter: nextGrantVersion,
                    rotationReason,
                    commitDigest,
                    rotatedItemCount,
                    grantProvenanceDigest,
                    progress: summarizeVaultRotationProgressJournal(committedJob.progressJournal),
                },
            });

            return {
                organizationId,
                vaultId: vault.id,
                keyState: hierarchy.vaultKeys[vault.id],
                hierarchyUpdatedAt: hierarchy.updatedAt,
                rotationProgress: summarizeVaultRotationProgressJournal(committedJob.progressJournal),
            };
        });

        if (!result) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }
        return res.json(result);
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/vaults/:vaultId/rotate-key-state', auth, requireStepUp('org_vault_key_rotate'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const rotationReason = sanitizeText(req.body?.reason, 180) || 'manual_rotation';
    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Vault key rotation requires owner/admin role.', 'ORG_FORBIDDEN');
        }

        const result = await prisma.$transaction(async (tx) => {
            const [organization, vault] = await Promise.all([
                tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                        updatedAt: true,
                    },
                }),
                tx.organizationVault.findFirst({
                    where: {
                        id: vaultId,
                        organizationId,
                        deletedAt: null,
                    },
                    select: {
                        id: true,
                        status: true,
                        createdAt: true,
                    },
                }),
            ]);
            if (!organization || !vault) {
                return null;
            }

            const nowIso = new Date().toISOString();
            const existingMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                knownVaultIds: [vault.id],
                nowIso,
            });
            const existingVaultState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vault.id], {
                keyVersion: 1,
                status: vault.status === 'archived' ? 'archived' : 'active',
                createdAt: vault.createdAt.toISOString(),
                updatedAt: nowIso,
                nowIso,
            });
            const nextKeyVersion = clampInt(existingVaultState.keyVersion + 1, 1, 1000000, existingVaultState.keyVersion + 1);
            hierarchy.vaultKeys[vault.id] = normalizeVaultKeyStateEntry({
                ...existingVaultState,
                keyVersion: nextKeyVersion,
                status: vault.status === 'archived' ? 'archived' : 'rotated',
                lastRotatedAt: nowIso,
                rotatedByMemberId: actorMembership.id,
                rotationReason,
                rotationRequiredAt: '',
                updatedAt: nowIso,
            }, { nowIso });
            hierarchy.updatedAt = nowIso;

            const nextMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, hierarchy);
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_key_state_rotated',
                targetType: 'organization_vault',
                targetId: vault.id,
                metadata: {
                    vaultId: vault.id,
                    keyVersionBefore: existingVaultState.keyVersion,
                    keyVersionAfter: nextKeyVersion,
                    rotationReason,
                },
            });

            return {
                vaultId: vault.id,
                keyVersion: nextKeyVersion,
                status: hierarchy.vaultKeys[vault.id].status,
                lastRotatedAt: hierarchy.vaultKeys[vault.id].lastRotatedAt,
                updatedAt: hierarchy.updatedAt,
            };
        });

        if (!result) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        return res.json(result);
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/vaults/:vaultId/permissions', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageVaultRegistry(actorMembership)) {
            return errorResponse(res, 403, 'Vault permission visibility is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const vault = await prisma.organizationVault.findFirst({
            where: {
                id: vaultId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
                status: true,
            },
        });
        if (!vault) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        if (!hasPrivilegedRole(actorMembership)) {
            const actorPermissions = await resolveVaultPermissions(organizationId, vault.id, actorMembership);
            if (!actorPermissions.canManage) {
                return errorResponse(res, 403, 'Vault permission visibility requires manage permission.', 'ORG_FORBIDDEN');
            }
        }

        const rows = await prisma.organizationVaultPermission.findMany({
            where: {
                vaultId: vault.id,
            },
            orderBy: {
                createdAt: 'desc',
            },
            select: {
                id: true,
                subjectType: true,
                subjectId: true,
                canRead: true,
                canWrite: true,
                canManage: true,
                canExport: true,
                createdAt: true,
                updatedAt: true,
            },
        });

        const memberIds = rows.filter((row) => row.subjectType === 'member').map((row) => row.subjectId);
        const groupIds = rows.filter((row) => row.subjectType === 'group').map((row) => row.subjectId);

        const [members, groups] = await Promise.all([
            memberIds.length
                ? prisma.organizationMember.findMany({
                    where: {
                        id: { in: memberIds },
                        organizationId,
                    },
                    select: {
                        id: true,
                        userId: true,
                        role: true,
                        status: true,
                        user: {
                            select: {
                                emailEncrypted: true,
                            },
                        },
                    },
                })
                : [],
            groupIds.length
                ? prisma.organizationGroup.findMany({
                    where: {
                        id: { in: groupIds },
                        organizationId,
                    },
                    select: {
                        id: true,
                        name: true,
                        description: true,
                    },
                })
                : [],
        ]);

        const memberMap = new Map(members.map((member) => [member.id, member]));
        const groupMap = new Map(groups.map((group) => [group.id, group]));

        return res.json({
            vaultId: vault.id,
            permissions: rows.map((row) => {
                const member = row.subjectType === 'member' ? memberMap.get(row.subjectId) : null;
                const group = row.subjectType === 'group' ? groupMap.get(row.subjectId) : null;
                return {
                    id: row.id,
                    subjectType: row.subjectType,
                    subjectId: row.subjectId,
                    canRead: row.canRead,
                    canWrite: row.canWrite,
                    canManage: row.canManage,
                    canExport: row.canExport,
                    subject: member
                        ? {
                            kind: 'member',
                            memberId: member.id,
                            userId: member.userId,
                            role: member.role,
                            status: member.status,
                            email: decryptEmail(member.user?.emailEncrypted || ''),
                        }
                        : group
                            ? {
                                kind: 'group',
                                id: group.id,
                                name: revealAtRest(group.name, 'group_name'),
                                description: revealAtRest(group.description || '', 'group_description'),
                            }
                            : null,
                    createdAt: row.createdAt,
                    updatedAt: row.updatedAt,
                };
            }),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/vaults/:vaultId/permissions', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const subjectType = normalizeVaultPermissionSubjectType(req.body?.subjectType);
    const subjectId = String(req.body?.subjectId || '').trim();
    const canRead = parseBoolean(req.body?.canRead, true);
    const canWrite = parseBoolean(req.body?.canWrite, false);
    const canManage = parseBoolean(req.body?.canManage, false);
    const canExport = parseBoolean(req.body?.canExport, false);

    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!subjectType || !subjectId) {
        return errorResponse(res, 400, 'subjectType and subjectId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (!(canRead || canWrite || canManage || canExport)) {
        return errorResponse(res, 400, 'At least one permission must be true.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageVaultRegistry(actorMembership)) {
            return errorResponse(res, 403, 'Vault permission update is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const vault = await prisma.organizationVault.findFirst({
            where: {
                id: vaultId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
            },
        });
        if (!vault) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        if (!hasPrivilegedRole(actorMembership)) {
            const actorPermissions = await resolveVaultPermissions(organizationId, vault.id, actorMembership);
            if (!actorPermissions.canManage) {
                return errorResponse(res, 403, 'Vault permission update requires manage permission.', 'ORG_FORBIDDEN');
            }
        }

        if (subjectType === 'member') {
            const member = await prisma.organizationMember.findFirst({
                where: {
                    id: subjectId,
                    organizationId,
                    status: 'active',
                },
                select: { id: true },
            });
            if (!member) {
                return errorResponse(res, 404, 'Target member not found or not active.', 'ORG_NOT_FOUND');
            }
        } else {
            const group = await prisma.organizationGroup.findFirst({
                where: {
                    id: subjectId,
                    organizationId,
                },
                select: { id: true },
            });
            if (!group) {
                return errorResponse(res, 404, 'Target group not found.', 'ORG_NOT_FOUND');
            }
        }

        const upserted = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationVaultPermission.upsert({
                where: {
                    vaultId_subjectType_subjectId: {
                        vaultId: vault.id,
                        subjectType,
                        subjectId,
                    },
                },
                create: {
                    vaultId: vault.id,
                    subjectType,
                    subjectId,
                    canRead,
                    canWrite,
                    canManage,
                    canExport,
                },
                update: {
                    canRead,
                    canWrite,
                    canManage,
                    canExport,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_permission_upserted',
                targetType: 'organization_vault',
                targetId: vault.id,
                metadata: {
                    subjectType,
                    subjectId,
                    canRead,
                    canWrite,
                    canManage,
                    canExport,
                },
            });

            return row;
        });

        return res.json({
            id: upserted.id,
            vaultId: upserted.vaultId,
            subjectType: upserted.subjectType,
            subjectId: upserted.subjectId,
            canRead: upserted.canRead,
            canWrite: upserted.canWrite,
            canManage: upserted.canManage,
            canExport: upserted.canExport,
            updatedAt: upserted.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.delete('/:orgId/vaults/:vaultId/permissions/:subjectType/:subjectId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const subjectType = normalizeVaultPermissionSubjectType(req.params.subjectType);
    const subjectId = String(req.params.subjectId || '').trim();
    if (!organizationId || !vaultId || !subjectType || !subjectId) {
        return errorResponse(res, 400, 'orgId, vaultId, subjectType, and subjectId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!canManageVaultRegistry(actorMembership)) {
            return errorResponse(res, 403, 'Vault permission removal is not allowed for this role.', 'ORG_FORBIDDEN');
        }

        const vault = await prisma.organizationVault.findFirst({
            where: {
                id: vaultId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
            },
        });
        if (!vault) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        if (!hasPrivilegedRole(actorMembership)) {
            const actorPermissions = await resolveVaultPermissions(organizationId, vault.id, actorMembership);
            if (!actorPermissions.canManage) {
                return errorResponse(res, 403, 'Vault permission removal requires manage permission.', 'ORG_FORBIDDEN');
            }
        }

        const deleted = await prisma.organizationVaultPermission.deleteMany({
            where: {
                vaultId: vault.id,
                subjectType,
                subjectId,
            },
        });
        if (deleted.count < 1) {
            return errorResponse(res, 404, 'Vault permission mapping not found.', 'ORG_NOT_FOUND');
        }

        await prisma.organizationActivityLog.create({
            data: {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'vault_permission_removed',
                targetType: 'organization_vault',
                targetId: vault.id,
                metadataJson: safeJsonString({
                    subjectType,
                    subjectId,
                }),
            },
        });

        return res.json({
            vaultId: vault.id,
            subjectType,
            subjectId,
            status: 'removed',
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/vaults/:vaultId/items', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const includeDeleted = String(req.query?.includeDeleted || '').trim().toLowerCase() === 'true';
    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const vault = await prisma.organizationVault.findFirst({
            where: {
                id: vaultId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
                status: true,
            },
        });
        if (!vault) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        const permissions = await resolveVaultPermissions(organizationId, vaultId, membership);
        if (!(permissions.canRead || permissions.canWrite || permissions.canManage)) {
            return errorResponse(res, 403, 'List items requires vault permission.', 'ORG_FORBIDDEN');
        }
        const revealGate = await enforceVaultPolicyAction({
            req,
            res,
            organizationId,
            vaultId,
            membership,
            permissions,
            actionType: 'reveal',
        });
        if (revealGate !== true) return revealGate;

        const rows = await prisma.organizationItem.findMany({
            where: {
                organizationId,
                vaultId,
                ...(includeDeleted ? {} : { deletedAt: null }),
            },
            orderBy: [
                { updatedAt: 'desc' },
                { createdAt: 'desc' },
            ],
            select: {
                id: true,
                vaultId: true,
                type: true,
                ciphertext: true,
                wrappedItemKey: true,
                itemVersion: true,
                createdByMemberId: true,
                updatedByMemberId: true,
                createdAt: true,
                updatedAt: true,
                deletedAt: true,
            },
        });

        return res.json({
            vaultId,
            includeDeleted,
            items: rows.map((row) => ({
                id: row.id,
                vaultId: row.vaultId,
                type: row.type,
                ciphertext: revealAtRest(row.ciphertext, 'item_ciphertext'),
                wrappedItemKey: revealAtRest(row.wrappedItemKey, 'item_wrapped_key'),
                itemVersion: row.itemVersion,
                createdByMemberId: row.createdByMemberId,
                updatedByMemberId: row.updatedByMemberId,
                createdAt: row.createdAt,
                updatedAt: row.updatedAt,
                deletedAt: row.deletedAt,
            })),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/vaults/:vaultId/items', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const vaultId = String(req.params.vaultId || '').trim();
    const type = String(req.body?.type || '').trim().toLowerCase() || 'login';
    const ciphertext = String(req.body?.ciphertext || '').trim();
    const wrappedItemKey = String(req.body?.wrappedItemKey || '').trim();

    if (!organizationId || !vaultId) {
        return errorResponse(res, 400, 'orgId and vaultId are required.', 'ORG_VALIDATION_FAILED');
    }
    const wrappedKeyValidation = validateOrganizationWrappedItemKeyPayload(wrappedItemKey);
    if (!wrappedKeyValidation.ok) {
        return errorResponse(res, 400, wrappedKeyValidation.error, 'ORG_VALIDATION_FAILED');
    }
    const wrapHintMetadata = inferWrapHintEnvelopeMetadata(wrappedItemKey, wrappedKeyValidation);

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const vault = await prisma.organizationVault.findFirst({
            where: {
                id: vaultId,
                organizationId,
                status: 'active',
                deletedAt: null,
            },
        });
        if (!vault) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }

        const permissions = await resolveVaultPermissions(organizationId, vaultId, membership);
        if (!(permissions.canWrite || permissions.canManage)) {
            return errorResponse(res, 403, 'Create item requires write or manage permission.', 'ORG_FORBIDDEN');
        }
        const organizationState = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organizationState) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
        const envelopePolicy = resolveEffectiveOrganizationEnvelopePolicy(metadata, {
            nowIso: new Date().toISOString(),
        });
        const ciphertextValidation = validateOrganizationItemCiphertextEnvelope(ciphertext, {
            organizationId,
            vaultId,
            minEnvelopeVersion: envelopePolicy.itemMinEnvelopeVersion,
        });
        if (!ciphertextValidation.ok) {
            return errorResponse(res, 400, ciphertextValidation.error, 'ORG_VALIDATION_FAILED');
        }
        const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(metadata, {
            knownVaultIds: [vaultId],
            nowIso: new Date().toISOString(),
        });
        const vaultKeyState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vaultId], {
            keyVersion: 1,
            status: vault.status === 'archived' ? 'archived' : 'active',
            createdAt: toIsoDateOrEmpty(vault.createdAt),
            updatedAt: toIsoDateOrEmpty(organizationState.updatedAt),
            nowIso: new Date().toISOString(),
        });
        const wrappedBindingValidation = validateOrganizationWrappedItemKeyBinding(wrappedItemKey, {
            organizationId,
            vaultId,
            hierarchySchemaVersion: hierarchy.schemaVersion,
            organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
            vaultKeyVersion: vaultKeyState.keyVersion,
            grantVersion: vaultKeyState.grantVersion,
            grantProvenanceDigest: vaultKeyState.grantProvenanceDigest,
            actorMemberId: membership.id,
            allowLegacy: false,
        });
        if (!wrappedBindingValidation.ok) {
            return errorResponse(res, 400, wrappedBindingValidation.error, 'ORG_VALIDATION_FAILED');
        }

        let runtimeContractVerification = {
            required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
            status: 'skipped',
            errorCount: 0,
            errors: [],
        };
        if (ciphertextValidation.envelopeFamily === 'v3') {
            const runtimeContract = validateOrganizationItemRuntimeContractV3({
                organizationId,
                vaultId,
                itemId: sanitizeText(ciphertextValidation.binding?.itemId, 120),
                actorMemberId: membership.id,
                createdByMemberId: membership.id,
                expectedItemVersion: 1,
                hierarchySchemaVersion: hierarchy.schemaVersion,
                organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                vaultKeyVersion: vaultKeyState.keyVersion,
                grantVersion: vaultKeyState.grantVersion,
                itemBinding: ciphertextValidation.binding,
                wrappedBinding: wrappedBindingValidation.binding,
                itemRuntimeContext: ciphertextValidation.runtimeContext,
            });
            runtimeContractVerification = {
                required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
                status: runtimeContract.ok ? 'verified' : 'failed',
                errorCount: runtimeContract.errors.length,
                errors: runtimeContract.errors.slice(0, 16),
            };
            if (ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING && !runtimeContract.ok) {
                return errorResponse(
                    res,
                    409,
                    `v3 organization crypto runtime contract failed: ${runtimeContract.errors.join('; ')}.`,
                    'ORG_RUNTIME_CONTRACT_FAILED'
                );
            }
        }

        let itemSignatureVerification = {
            required: ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY,
            status: 'skipped',
            reason: '',
            keyPurpose: '',
            keyFingerprint: '',
            keyTransparencyIndex: 0,
            keyTransparencyRootHash: '',
            algorithm: '',
            payloadDigest: '',
        };
        if (ciphertextValidation.envelopeFamily === 'v3') {
            const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, {
                nowIso: new Date().toISOString(),
            });
            const signingProof = buildMemberPublicKeyProof(transparencyState, {
                memberId: membership.id,
                keyPurpose: 'signing',
                nowIso: new Date().toISOString(),
            });
            const encryptionFallbackProof = signingProof ? null : buildMemberPublicKeyProof(transparencyState, {
                memberId: membership.id,
                keyPurpose: 'encryption',
                nowIso: new Date().toISOString(),
            });
            const resolvedProof = signingProof || encryptionFallbackProof;
            const verification = verifyOrganizationItemEnvelopeSignatureV3({
                parsedEnvelope: ciphertextValidation.parsed,
                publicKeyBase64: resolvedProof?.publicKey || '',
            });
            itemSignatureVerification = {
                required: ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY,
                status: verification.status,
                reason: verification.reason || '',
                keyPurpose: resolvedProof ? (signingProof ? 'signing' : 'encryption') : '',
                keyFingerprint: sanitizeText(resolvedProof?.fingerprint, 256),
                keyTransparencyIndex: clampInt(resolvedProof?.transparencyIndex, 0, 2_000_000_000, 0),
                keyTransparencyRootHash: sanitizeText(resolvedProof?.rootHash, 256),
                algorithm: sanitizeText(verification.algorithm, 32),
                payloadDigest: sanitizeText(verification.payloadDigest, 256),
            };
            if (ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY) {
                if (!resolvedProof) {
                    return errorResponse(
                        res,
                        409,
                        `Actor signing key proof is required for v3 item envelopes (memberId=${membership.id}).`,
                        'ORG_KEY_TRANSPARENCY_REQUIRED'
                    );
                }
                if (!verification.ok) {
                    return errorResponse(
                        res,
                        409,
                        `v3 item envelope signature verification failed: ${verification.reason || verification.status}.`,
                        'ORG_SIGNATURE_VERIFY_FAILED'
                    );
                }
            }
        }

        try {
            await runOrgSecuritySpine({
                context: {
                    organizationId,
                    vaultId,
                    membership,
                    ciphertextValidation,
                },
                steps: [
                    async ({ membership: actor, ciphertextValidation: validation }, { assert }) => {
                        if (validation.envelopeFamily !== 'v3') return;
                        assert(validation.binding?.organizationId === organizationId, 'Item envelope org binding mismatch.', {
                            status: 400,
                            code: 'ORG_VALIDATION_FAILED',
                        });
                        assert(validation.binding?.vaultId === vaultId, 'Item envelope vault binding mismatch.', {
                            status: 400,
                            code: 'ORG_VALIDATION_FAILED',
                        });
                        assert(validation.binding?.actorMemberId === actor.id, 'Item envelope actor binding mismatch.', {
                            status: 403,
                            code: 'ORG_FORBIDDEN',
                        });
                        assert(validation.binding?.createdByMemberId === actor.id, 'Item envelope creator binding mismatch.', {
                            status: 403,
                            code: 'ORG_FORBIDDEN',
                        });
                        const versionGuard = enforceMonotonicVersionProgress(0, validation.binding?.itemVersion, 'itemVersion');
                        assert(versionGuard.ok, versionGuard.error, {
                            status: 400,
                            code: 'ORG_VALIDATION_FAILED',
                        });
                        assert(Number(validation.binding?.itemVersion || 0) === 1, 'Item create must use itemVersion 1 in v3 envelope.', {
                            status: 400,
                            code: 'ORG_VALIDATION_FAILED',
                        });
                    },
                ],
            });
        } catch (error) {
            if (error instanceof OrgSecuritySpineError) {
                return errorResponse(res, error.status || 400, error.message, error.code || 'ORG_VALIDATION_FAILED');
            }
            throw error;
        }
        const itemEnvelopeLock = ciphertextValidation.envelopeFamily === 'v3'
            ? lockOrganizationItemEnvelopePolicyToV3(envelopePolicy.profile, {
                actorMemberId: membership.id,
                reason: 'v3_item_created',
                nowIso: new Date().toISOString(),
            })
            : {
                profile: envelopePolicy.profile,
                changed: false,
            };

        const created = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationItem.create({
                data: {
                    organizationId,
                    vaultId,
                    type,
                    ciphertext: protectAtRest(ciphertext, 'item_ciphertext'),
                    wrappedItemKey: protectAtRest(wrappedItemKey, 'item_wrapped_key'),
                    itemVersion: 1,
                    createdByMemberId: membership.id,
                    updatedByMemberId: membership.id,
                },
            });

            const versionRow = await tx.organizationItemVersion.create({
                data: {
                    organizationId,
                    itemId: row.id,
                    ciphertext: protectAtRest(ciphertext, 'item_ciphertext'),
                    wrappedItemKey: protectAtRest(wrappedItemKey, 'item_wrapped_key'),
                    versionNumber: 1,
                    createdByMemberId: membership.id,
                },
            });
            await syncOrganizationItemEnvelopeTags(tx, row.id, {
                ciphertextVersion: ciphertextValidation.ciphertextVersion,
                ciphertextKind: ciphertextValidation.ciphertextKind,
                wrapHintVersion: wrapHintMetadata.wrapHintVersion,
                wrapHintKind: wrapHintMetadata.wrapHintKind,
            });
            await syncOrganizationItemVersionEnvelopeTags(tx, versionRow.id, {
                ciphertextVersion: ciphertextValidation.ciphertextVersion,
                ciphertextKind: ciphertextValidation.ciphertextKind,
                wrapHintVersion: wrapHintMetadata.wrapHintVersion,
                wrapHintKind: wrapHintMetadata.wrapHintKind,
            });
            if (itemEnvelopeLock.changed) {
                const orgState = await tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                    },
                });
                if (orgState) {
                    const currentMetadata = parseOrganizationPrivateMetadata(orgState.encryptedPrivateMetadata);
                    const nextMetadata = upsertOrganizationCryptoProfileInMetadata(currentMetadata, itemEnvelopeLock.profile);
                    await tx.organization.update({
                        where: { id: organizationId },
                        data: {
                            encryptedPrivateMetadata: protectAtRest(
                                safeJsonString(nextMetadata),
                                'organization_private_metadata'
                            ),
                        },
                    });
                }
            }

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: membership.id,
                actionType: 'item_created',
                targetType: 'organization_item',
                targetId: row.id,
                metadata: {
                    vaultId,
                    itemType: type,
                    envelopeVersion: ciphertextValidation.ciphertextVersion,
                    envelopeKind: ciphertextValidation.ciphertextKind,
                    itemEnvelopeMinVersionRequired: envelopePolicy.itemMinEnvelopeVersion,
                    itemEnvelopeV3AutoLockEnabled: ORG_AUTO_LOCK_V3_ITEM_ENVELOPE,
                    itemEnvelopeV3PolicyLocked: parseBoolean(itemEnvelopeLock.profile?.requireItemEnvelopeV3, false),
                    itemEnvelopeV3PolicyLockChanged: itemEnvelopeLock.changed,
                    itemEnvelopeV3PolicyLockedAt: sanitizeText(itemEnvelopeLock.profile?.itemEnvelopeV3LockedAt, 64),
                    itemEnvelopeV3PolicyLockedByMemberId: sanitizeText(itemEnvelopeLock.profile?.itemEnvelopeV3LockedByMemberId, 120),
                    replayTupleDigest: ciphertextValidation.replay?.replayTupleDigest || undefined,
                    envelopeDigest: ciphertextValidation.digest || undefined,
                    signatureRequired: itemSignatureVerification.required,
                    signatureStatus: itemSignatureVerification.status,
                    signatureReason: itemSignatureVerification.reason,
                    signatureAlgorithm: itemSignatureVerification.algorithm,
                    signaturePayloadDigest: itemSignatureVerification.payloadDigest,
                    signatureKeyPurpose: itemSignatureVerification.keyPurpose,
                    signatureKeyFingerprint: itemSignatureVerification.keyFingerprint,
                    signatureKeyTransparencyIndex: itemSignatureVerification.keyTransparencyIndex,
                    signatureKeyTransparencyRootHash: itemSignatureVerification.keyTransparencyRootHash,
                    runtimeContractRequired: runtimeContractVerification.required,
                    runtimeContractStatus: runtimeContractVerification.status,
                    runtimeContractErrorCount: runtimeContractVerification.errorCount,
                    runtimeContractErrors: runtimeContractVerification.errors,
                },
            });

            return row;
        });

        return res.status(201).json({
            itemId: created.id,
            itemVersion: created.itemVersion,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/items/:itemId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const itemId = String(req.params.itemId || '').trim();
    if (!organizationId || !itemId) {
        return errorResponse(res, 400, 'orgId and itemId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const item = await prisma.organizationItem.findFirst({
            where: {
                id: itemId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
                vaultId: true,
                type: true,
                ciphertext: true,
                wrappedItemKey: true,
                itemVersion: true,
                updatedAt: true,
            },
        });
        if (!item) {
            return errorResponse(res, 404, 'Item not found.', 'ORG_NOT_FOUND');
        }

        const permissions = await resolveVaultPermissions(organizationId, item.vaultId, membership);
        if (!(permissions.canRead || permissions.canWrite || permissions.canManage)) {
            return errorResponse(res, 403, 'Read item requires vault permission.', 'ORG_FORBIDDEN');
        }
        const revealGate = await enforceVaultPolicyAction({
            req,
            res,
            organizationId,
            vaultId: item.vaultId,
            membership,
            permissions,
            actionType: 'reveal',
        });
        if (revealGate !== true) return revealGate;

        return res.json({
            id: item.id,
            vaultId: item.vaultId,
            type: item.type,
            ciphertext: revealAtRest(item.ciphertext, 'item_ciphertext'),
            wrappedItemKey: revealAtRest(item.wrappedItemKey, 'item_wrapped_key'),
            itemVersion: item.itemVersion,
            updatedAt: item.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.get('/:orgId/items/:itemId/versions', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const itemId = String(req.params.itemId || '').trim();
    if (!organizationId || !itemId) {
        return errorResponse(res, 400, 'orgId and itemId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const item = await prisma.organizationItem.findFirst({
            where: {
                id: itemId,
                organizationId,
            },
            select: {
                id: true,
                vaultId: true,
            },
        });
        if (!item) {
            return errorResponse(res, 404, 'Item not found.', 'ORG_NOT_FOUND');
        }

        const permissions = await resolveVaultPermissions(organizationId, item.vaultId, membership);
        if (!(permissions.canRead || permissions.canWrite || permissions.canManage)) {
            return errorResponse(res, 403, 'Read item versions requires vault permission.', 'ORG_FORBIDDEN');
        }
        const revealGate = await enforceVaultPolicyAction({
            req,
            res,
            organizationId,
            vaultId: item.vaultId,
            membership,
            permissions,
            actionType: 'reveal',
        });
        if (revealGate !== true) return revealGate;

        const versions = await prisma.organizationItemVersion.findMany({
            where: {
                organizationId,
                itemId: item.id,
            },
            orderBy: {
                versionNumber: 'desc',
            },
            select: {
                id: true,
                versionNumber: true,
                ciphertext: true,
                wrappedItemKey: true,
                createdByMemberId: true,
                createdAt: true,
            },
        });

        return res.json({
            itemId: item.id,
            versions: versions.map((version) => ({
                id: version.id,
                versionNumber: version.versionNumber,
                ciphertext: revealAtRest(version.ciphertext, 'item_ciphertext'),
                wrappedItemKey: revealAtRest(version.wrappedItemKey, 'item_wrapped_key'),
                createdByMemberId: version.createdByMemberId,
                createdAt: version.createdAt,
            })),
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/items/:itemId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const itemId = String(req.params.itemId || '').trim();
    const ciphertext = String(req.body?.ciphertext || '').trim();
    const wrappedItemKey = String(req.body?.wrappedItemKey || '').trim();
    const requestedItemVersion = parsePositiveInt(req.body?.itemVersion, 0);

    if (!organizationId || !itemId) {
        return errorResponse(res, 400, 'orgId and itemId are required.', 'ORG_VALIDATION_FAILED');
    }
    const wrappedKeyValidation = validateOrganizationWrappedItemKeyPayload(wrappedItemKey);
    if (!wrappedKeyValidation.ok) {
        return errorResponse(res, 400, wrappedKeyValidation.error, 'ORG_VALIDATION_FAILED');
    }
    const wrapHintMetadata = inferWrapHintEnvelopeMetadata(wrappedItemKey, wrappedKeyValidation);

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const existing = await prisma.organizationItem.findFirst({
            where: {
                id: itemId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
                vaultId: true,
                itemVersion: true,
                ciphertext: true,
                createdByMemberId: true,
            },
        });
        if (!existing) {
            return errorResponse(res, 404, 'Item not found.', 'ORG_NOT_FOUND');
        }

        const permissions = await resolveVaultPermissions(organizationId, existing.vaultId, membership);
        if (!(permissions.canWrite || permissions.canManage)) {
            return errorResponse(res, 403, 'Update item requires write or manage permission.', 'ORG_FORBIDDEN');
        }
        const organizationState = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organizationState) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const vault = await prisma.organizationVault.findFirst({
            where: {
                id: existing.vaultId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
                status: true,
                createdAt: true,
            },
        });
        if (!vault) {
            return errorResponse(res, 404, 'Vault not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
        const envelopePolicy = resolveEffectiveOrganizationEnvelopePolicy(metadata, {
            nowIso: new Date().toISOString(),
        });
        const ciphertextValidation = validateOrganizationItemCiphertextEnvelope(ciphertext, {
            organizationId,
            vaultId: existing.vaultId,
            itemId: existing.id,
            minEnvelopeVersion: envelopePolicy.itemMinEnvelopeVersion,
        });
        if (!ciphertextValidation.ok) {
            return errorResponse(res, 400, ciphertextValidation.error, 'ORG_VALIDATION_FAILED');
        }
        const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(metadata, {
            knownVaultIds: [existing.vaultId],
            nowIso: new Date().toISOString(),
        });
        const vaultKeyState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[existing.vaultId], {
            keyVersion: 1,
            status: vault.status === 'archived' ? 'archived' : 'active',
            createdAt: toIsoDateOrEmpty(vault.createdAt),
            updatedAt: toIsoDateOrEmpty(organizationState.updatedAt),
            nowIso: new Date().toISOString(),
        });
        const wrappedBindingValidation = validateOrganizationWrappedItemKeyBinding(wrappedItemKey, {
            organizationId,
            vaultId: existing.vaultId,
            hierarchySchemaVersion: hierarchy.schemaVersion,
            organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
            vaultKeyVersion: vaultKeyState.keyVersion,
            grantVersion: vaultKeyState.grantVersion,
            grantProvenanceDigest: vaultKeyState.grantProvenanceDigest,
            actorMemberId: membership.id,
            allowLegacy: false,
        });
        if (!wrappedBindingValidation.ok) {
            return errorResponse(res, 400, wrappedBindingValidation.error, 'ORG_VALIDATION_FAILED');
        }

        const nextVersion = Math.max(existing.itemVersion + 1, requestedItemVersion || 0);
        let runtimeContractVerification = {
            required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
            status: 'skipped',
            errorCount: 0,
            errors: [],
        };
        if (ciphertextValidation.envelopeFamily === 'v3') {
            const runtimeContract = validateOrganizationItemRuntimeContractV3({
                organizationId,
                vaultId: existing.vaultId,
                itemId: existing.id,
                actorMemberId: membership.id,
                createdByMemberId: existing.createdByMemberId,
                expectedItemVersion: nextVersion,
                hierarchySchemaVersion: hierarchy.schemaVersion,
                organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                vaultKeyVersion: vaultKeyState.keyVersion,
                grantVersion: vaultKeyState.grantVersion,
                itemBinding: ciphertextValidation.binding,
                wrappedBinding: wrappedBindingValidation.binding,
                itemRuntimeContext: ciphertextValidation.runtimeContext,
            });
            runtimeContractVerification = {
                required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
                status: runtimeContract.ok ? 'verified' : 'failed',
                errorCount: runtimeContract.errors.length,
                errors: runtimeContract.errors.slice(0, 16),
            };
            if (ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING && !runtimeContract.ok) {
                return errorResponse(
                    res,
                    409,
                    `v3 organization crypto runtime contract failed: ${runtimeContract.errors.join('; ')}.`,
                    'ORG_RUNTIME_CONTRACT_FAILED'
                );
            }
        }

        let itemSignatureVerification = {
            required: ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY,
            status: 'skipped',
            reason: '',
            keyPurpose: '',
            keyFingerprint: '',
            keyTransparencyIndex: 0,
            keyTransparencyRootHash: '',
            algorithm: '',
            payloadDigest: '',
        };
        if (ciphertextValidation.envelopeFamily === 'v3') {
            const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, {
                nowIso: new Date().toISOString(),
            });
            const signingProof = buildMemberPublicKeyProof(transparencyState, {
                memberId: membership.id,
                keyPurpose: 'signing',
                nowIso: new Date().toISOString(),
            });
            const encryptionFallbackProof = signingProof ? null : buildMemberPublicKeyProof(transparencyState, {
                memberId: membership.id,
                keyPurpose: 'encryption',
                nowIso: new Date().toISOString(),
            });
            const resolvedProof = signingProof || encryptionFallbackProof;
            const verification = verifyOrganizationItemEnvelopeSignatureV3({
                parsedEnvelope: ciphertextValidation.parsed,
                publicKeyBase64: resolvedProof?.publicKey || '',
            });
            itemSignatureVerification = {
                required: ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY,
                status: verification.status,
                reason: verification.reason || '',
                keyPurpose: resolvedProof ? (signingProof ? 'signing' : 'encryption') : '',
                keyFingerprint: sanitizeText(resolvedProof?.fingerprint, 256),
                keyTransparencyIndex: clampInt(resolvedProof?.transparencyIndex, 0, 2_000_000_000, 0),
                keyTransparencyRootHash: sanitizeText(resolvedProof?.rootHash, 256),
                algorithm: sanitizeText(verification.algorithm, 32),
                payloadDigest: sanitizeText(verification.payloadDigest, 256),
            };
            if (ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY) {
                if (!resolvedProof) {
                    return errorResponse(
                        res,
                        409,
                        `Actor signing key proof is required for v3 item envelopes (memberId=${membership.id}).`,
                        'ORG_KEY_TRANSPARENCY_REQUIRED'
                    );
                }
                if (!verification.ok) {
                    return errorResponse(
                        res,
                        409,
                        `v3 item envelope signature verification failed: ${verification.reason || verification.status}.`,
                        'ORG_SIGNATURE_VERIFY_FAILED'
                    );
                }
            }
        }
        try {
            await runOrgSecuritySpine({
                context: {
                    organizationId,
                    existing,
                    membership,
                    ciphertextValidation,
                    nextVersion,
                },
                steps: [
                    async ({ existing: source, membership: actor, ciphertextValidation: validation, nextVersion: resolvedNextVersion }, { assert }) => {
                        const versionGuard = enforceMonotonicVersionProgress(source.itemVersion, resolvedNextVersion, 'itemVersion');
                        assert(versionGuard.ok, versionGuard.error, {
                            status: 400,
                            code: 'ORG_VALIDATION_FAILED',
                        });
                        if (validation.envelopeFamily !== 'v3') return;
                        assert(validation.binding?.organizationId === organizationId, 'Item envelope org binding mismatch.', {
                            status: 400,
                            code: 'ORG_VALIDATION_FAILED',
                        });
                        assert(validation.binding?.vaultId === source.vaultId, 'Item envelope vault binding mismatch.', {
                            status: 400,
                            code: 'ORG_VALIDATION_FAILED',
                        });
                        assert(validation.binding?.itemId === source.id, 'Item envelope item binding mismatch.', {
                            status: 400,
                            code: 'ORG_VALIDATION_FAILED',
                        });
                        assert(validation.binding?.actorMemberId === actor.id, 'Item envelope actor binding mismatch.', {
                            status: 403,
                            code: 'ORG_FORBIDDEN',
                        });
                        assert(Number(validation.binding?.itemVersion || 0) === resolvedNextVersion, 'Item envelope version mismatch.', {
                            status: 409,
                            code: 'ORG_CONFLICT',
                        });
                        const expectedPreviousHash = sha256Base64UrlV3(revealAtRest(source.ciphertext || '', 'item_ciphertext'));
                        const safePreviousHash = String(validation.replay?.previousEnvelopeHash || '').trim();
                        if (Number(validation.replay?.sequenceNumber || 0) > 1) {
                            assert(Boolean(safePreviousHash), 'Item replay previous hash is required.', {
                                status: 400,
                                code: 'ORG_VALIDATION_FAILED',
                            });
                            assert(safePreviousHash === expectedPreviousHash, 'Item replay previous hash mismatch.', {
                                status: 409,
                                code: 'ORG_CONFLICT',
                            });
                        }
                    },
                ],
            });
        } catch (error) {
            if (error instanceof OrgSecuritySpineError) {
                return errorResponse(res, error.status || 400, error.message, error.code || 'ORG_VALIDATION_FAILED');
            }
            throw error;
        }
        const itemEnvelopeLock = ciphertextValidation.envelopeFamily === 'v3'
            ? lockOrganizationItemEnvelopePolicyToV3(envelopePolicy.profile, {
                actorMemberId: membership.id,
                reason: 'v3_item_updated',
                nowIso: new Date().toISOString(),
            })
            : {
                profile: envelopePolicy.profile,
                changed: false,
            };

        const updated = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationItem.update({
                where: { id: existing.id },
                data: {
                    ciphertext: protectAtRest(ciphertext, 'item_ciphertext'),
                    wrappedItemKey: protectAtRest(wrappedItemKey, 'item_wrapped_key'),
                    itemVersion: nextVersion,
                    updatedByMemberId: membership.id,
                },
            });

            const versionRow = await tx.organizationItemVersion.create({
                data: {
                    organizationId,
                    itemId: existing.id,
                    ciphertext: protectAtRest(ciphertext, 'item_ciphertext'),
                    wrappedItemKey: protectAtRest(wrappedItemKey, 'item_wrapped_key'),
                    versionNumber: nextVersion,
                    createdByMemberId: membership.id,
                },
            });
            await syncOrganizationItemEnvelopeTags(tx, row.id, {
                ciphertextVersion: ciphertextValidation.ciphertextVersion,
                ciphertextKind: ciphertextValidation.ciphertextKind,
                wrapHintVersion: wrapHintMetadata.wrapHintVersion,
                wrapHintKind: wrapHintMetadata.wrapHintKind,
            });
            await syncOrganizationItemVersionEnvelopeTags(tx, versionRow.id, {
                ciphertextVersion: ciphertextValidation.ciphertextVersion,
                ciphertextKind: ciphertextValidation.ciphertextKind,
                wrapHintVersion: wrapHintMetadata.wrapHintVersion,
                wrapHintKind: wrapHintMetadata.wrapHintKind,
            });
            if (itemEnvelopeLock.changed) {
                const orgState = await tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                    },
                });
                if (orgState) {
                    const currentMetadata = parseOrganizationPrivateMetadata(orgState.encryptedPrivateMetadata);
                    const nextMetadata = upsertOrganizationCryptoProfileInMetadata(currentMetadata, itemEnvelopeLock.profile);
                    await tx.organization.update({
                        where: { id: organizationId },
                        data: {
                            encryptedPrivateMetadata: protectAtRest(
                                safeJsonString(nextMetadata),
                                'organization_private_metadata'
                            ),
                        },
                    });
                }
            }

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: membership.id,
                actionType: 'item_updated',
                targetType: 'organization_item',
                targetId: existing.id,
                metadata: {
                    vaultId: existing.vaultId,
                    itemVersion: nextVersion,
                    envelopeVersion: ciphertextValidation.ciphertextVersion,
                    envelopeKind: ciphertextValidation.ciphertextKind,
                    itemEnvelopeMinVersionRequired: envelopePolicy.itemMinEnvelopeVersion,
                    itemEnvelopeV3AutoLockEnabled: ORG_AUTO_LOCK_V3_ITEM_ENVELOPE,
                    itemEnvelopeV3PolicyLocked: parseBoolean(itemEnvelopeLock.profile?.requireItemEnvelopeV3, false),
                    itemEnvelopeV3PolicyLockChanged: itemEnvelopeLock.changed,
                    itemEnvelopeV3PolicyLockedAt: sanitizeText(itemEnvelopeLock.profile?.itemEnvelopeV3LockedAt, 64),
                    itemEnvelopeV3PolicyLockedByMemberId: sanitizeText(itemEnvelopeLock.profile?.itemEnvelopeV3LockedByMemberId, 120),
                    replayTupleDigest: ciphertextValidation.replay?.replayTupleDigest || undefined,
                    envelopeDigest: ciphertextValidation.digest || undefined,
                    signatureRequired: itemSignatureVerification.required,
                    signatureStatus: itemSignatureVerification.status,
                    signatureReason: itemSignatureVerification.reason,
                    signatureAlgorithm: itemSignatureVerification.algorithm,
                    signaturePayloadDigest: itemSignatureVerification.payloadDigest,
                    signatureKeyPurpose: itemSignatureVerification.keyPurpose,
                    signatureKeyFingerprint: itemSignatureVerification.keyFingerprint,
                    signatureKeyTransparencyIndex: itemSignatureVerification.keyTransparencyIndex,
                    signatureKeyTransparencyRootHash: itemSignatureVerification.keyTransparencyRootHash,
                    runtimeContractRequired: runtimeContractVerification.required,
                    runtimeContractStatus: runtimeContractVerification.status,
                    runtimeContractErrorCount: runtimeContractVerification.errorCount,
                    runtimeContractErrors: runtimeContractVerification.errors,
                },
            });

            return row;
        });

        return res.json({
            id: updated.id,
            itemVersion: updated.itemVersion,
            updatedAt: updated.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.delete('/:orgId/items/:itemId', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const itemId = String(req.params.itemId || '').trim();
    if (!organizationId || !itemId) {
        return errorResponse(res, 400, 'orgId and itemId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const existing = await prisma.organizationItem.findFirst({
            where: {
                id: itemId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
                vaultId: true,
            },
        });
        if (!existing) {
            return errorResponse(res, 404, 'Item not found.', 'ORG_NOT_FOUND');
        }

        const permissions = await resolveVaultPermissions(organizationId, existing.vaultId, membership);
        if (!(permissions.canWrite || permissions.canManage)) {
            return errorResponse(res, 403, 'Delete item requires write or manage permission.', 'ORG_FORBIDDEN');
        }

        const deletedAt = new Date();
        await prisma.$transaction(async (tx) => {
            await tx.organizationItem.update({
                where: { id: existing.id },
                data: {
                    deletedAt,
                    updatedByMemberId: membership.id,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: membership.id,
                actionType: 'item_deleted',
                targetType: 'organization_item',
                targetId: existing.id,
                metadata: {
                    vaultId: existing.vaultId,
                    deletedAt: deletedAt.toISOString(),
                },
            });
        });

        return res.json({
            id: existing.id,
            status: 'deleted',
            deletedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/items/:itemId/restore', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const itemId = String(req.params.itemId || '').trim();
    if (!organizationId || !itemId) {
        return errorResponse(res, 400, 'orgId and itemId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const existing = await prisma.organizationItem.findFirst({
            where: {
                id: itemId,
                organizationId,
            },
            select: {
                id: true,
                vaultId: true,
                deletedAt: true,
            },
        });
        if (!existing) {
            return errorResponse(res, 404, 'Item not found.', 'ORG_NOT_FOUND');
        }
        if (!existing.deletedAt) {
            return res.json({
                id: existing.id,
                status: 'active',
                restoredAt: new Date(),
            });
        }

        const permissions = await resolveVaultPermissions(organizationId, existing.vaultId, membership);
        if (!(permissions.canWrite || permissions.canManage)) {
            return errorResponse(res, 403, 'Restore item requires write or manage permission.', 'ORG_FORBIDDEN');
        }

        const restoredAt = new Date();
        await prisma.$transaction(async (tx) => {
            await tx.organizationItem.update({
                where: { id: existing.id },
                data: {
                    deletedAt: null,
                    updatedByMemberId: membership.id,
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: membership.id,
                actionType: 'item_restored',
                targetType: 'organization_item',
                targetId: existing.id,
                metadata: {
                    vaultId: existing.vaultId,
                    restoredAt: restoredAt.toISOString(),
                },
            });
        });

        return res.json({
            id: existing.id,
            status: 'active',
            restoredAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/items/:itemId/move', auth, async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const itemId = String(req.params.itemId || '').trim();
    const targetVaultId = String(req.body?.targetVaultId || '').trim();
    const wrappedItemKey = String(req.body?.wrappedItemKey || '').trim();
    const ciphertext = String(req.body?.ciphertext || '').trim();
    const requestedItemVersion = parsePositiveInt(req.body?.itemVersion, 0);
    if (!organizationId || !itemId || !targetVaultId) {
        return errorResponse(res, 400, 'orgId, itemId, and targetVaultId are required.', 'ORG_VALIDATION_FAILED');
    }
    if (wrappedItemKey) {
        const wrappedKeyValidation = validateOrganizationWrappedItemKeyPayload(wrappedItemKey);
        if (!wrappedKeyValidation.ok) {
            return errorResponse(res, 400, wrappedKeyValidation.error, 'ORG_VALIDATION_FAILED');
        }
    }

    try {
        const membership = await requireActiveMembership(req, res, organizationId);
        if (!membership) return null;

        const existing = await prisma.organizationItem.findFirst({
            where: {
                id: itemId,
                organizationId,
                deletedAt: null,
            },
            select: {
                id: true,
                vaultId: true,
                wrappedItemKey: true,
                itemVersion: true,
                ciphertext: true,
                createdByMemberId: true,
            },
        });
        if (!existing) {
            return errorResponse(res, 404, 'Item not found.', 'ORG_NOT_FOUND');
        }
        if (existing.vaultId === targetVaultId) {
            return res.json({
                id: existing.id,
                vaultId: existing.vaultId,
                status: 'unchanged',
            });
        }

        const targetVault = await prisma.organizationVault.findFirst({
            where: {
                id: targetVaultId,
                organizationId,
                status: 'active',
                deletedAt: null,
            },
            select: {
                id: true,
                status: true,
                createdAt: true,
            },
        });
        if (!targetVault) {
            return errorResponse(res, 404, 'Target vault not found.', 'ORG_NOT_FOUND');
        }

        const sourcePermissions = await resolveVaultPermissions(organizationId, existing.vaultId, membership);
        if (!(sourcePermissions.canWrite || sourcePermissions.canManage)) {
            return errorResponse(res, 403, 'Move item requires write or manage permission on source vault.', 'ORG_FORBIDDEN');
        }
        const targetPermissions = await resolveVaultPermissions(organizationId, targetVault.id, membership);
        if (!(targetPermissions.canWrite || targetPermissions.canManage)) {
            return errorResponse(res, 403, 'Move item requires write or manage permission on target vault.', 'ORG_FORBIDDEN');
        }
        if (!wrappedItemKey) {
            return errorResponse(
                res,
                400,
                'wrappedItemKey is required for cross-vault move to enforce rewrap provenance.',
                'ORG_VALIDATION_FAILED'
            );
        }

        const organizationState = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organizationState) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const metadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
        const envelopePolicy = resolveEffectiveOrganizationEnvelopePolicy(metadata, {
            nowIso: new Date().toISOString(),
        });
        const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(metadata, {
            knownVaultIds: [existing.vaultId, targetVault.id],
            nowIso: new Date().toISOString(),
        });
        const sourceVaultKeyState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[existing.vaultId], {
            keyVersion: 1,
            status: 'active',
            createdAt: '',
            updatedAt: toIsoDateOrEmpty(organizationState.updatedAt),
            nowIso: new Date().toISOString(),
        });
        const targetVaultKeyState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[targetVault.id], {
            keyVersion: 1,
            status: 'active',
            createdAt: toIsoDateOrEmpty(targetVault.createdAt),
            updatedAt: toIsoDateOrEmpty(organizationState.updatedAt),
            nowIso: new Date().toISOString(),
        });

        const wrappedBindingValidation = validateOrganizationWrappedItemKeyBinding(wrappedItemKey, {
            organizationId,
            vaultId: targetVault.id,
            hierarchySchemaVersion: hierarchy.schemaVersion,
            organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
            vaultKeyVersion: targetVaultKeyState.keyVersion,
            grantVersion: targetVaultKeyState.grantVersion,
            grantProvenanceDigest: targetVaultKeyState.grantProvenanceDigest,
            actorMemberId: membership.id,
            allowLegacy: false,
        });
        if (!wrappedBindingValidation.ok) {
            return errorResponse(res, 400, wrappedBindingValidation.error, 'ORG_VALIDATION_FAILED');
        }

        const existingWrappedItemKey = revealAtRest(existing.wrappedItemKey || '', 'item_wrapped_key');
        if (existingWrappedItemKey && existingWrappedItemKey === wrappedItemKey) {
            return errorResponse(
                res,
                409,
                'wrappedItemKey must be rewrapped for the target vault during move.',
                'ORG_CONFLICT'
            );
        }

        const existingWrappedBindingValidation = existingWrappedItemKey
            ? validateOrganizationWrappedItemKeyBinding(existingWrappedItemKey, {
                organizationId,
                vaultId: existing.vaultId,
                hierarchySchemaVersion: hierarchy.schemaVersion,
                organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                vaultKeyVersion: sourceVaultKeyState.keyVersion,
                grantVersion: sourceVaultKeyState.grantVersion,
                grantProvenanceDigest: sourceVaultKeyState.grantProvenanceDigest,
                allowLegacy: true,
            })
            : { ok: true };
        if (!existingWrappedBindingValidation.ok) {
            return errorResponse(res, 409, existingWrappedBindingValidation.error, 'ORG_CONFLICT');
        }

        const existingCiphertext = revealAtRest(existing.ciphertext || '', 'item_ciphertext');
        const existingCiphertextValidation = validateOrganizationItemCiphertextEnvelope(existingCiphertext, {
            organizationId,
            vaultId: existing.vaultId,
            itemId: existing.id,
            minEnvelopeVersion: 2,
        });
        if (!existingCiphertextValidation.ok) {
            return errorResponse(
                res,
                409,
                `existing item envelope is invalid for move: ${existingCiphertextValidation.error}`,
                'ORG_CONFLICT'
            );
        }

        let nextCiphertext = existingCiphertext;
        let nextItemVersion = existing.itemVersion;
        let nextCiphertextValidation = existingCiphertextValidation;
        let itemSignatureVerification = {
            required: ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY,
            status: 'skipped',
            reason: '',
            keyPurpose: '',
            keyFingerprint: '',
            keyTransparencyIndex: 0,
            keyTransparencyRootHash: '',
            algorithm: '',
            payloadDigest: '',
        };
        let runtimeContractVerification = {
            required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
            status: 'skipped',
            errorCount: 0,
            errors: [],
        };
        if (existingCiphertextValidation.envelopeFamily === 'v3') {
            if (!ciphertext) {
                return errorResponse(
                    res,
                    400,
                    'ciphertext is required when moving v3 item envelopes across vaults.',
                    'ORG_VALIDATION_FAILED'
                );
            }
            const moveCiphertextValidation = validateOrganizationItemCiphertextEnvelope(ciphertext, {
                organizationId,
                vaultId: targetVault.id,
                itemId: existing.id,
                minEnvelopeVersion: envelopePolicy.itemMinEnvelopeVersion,
            });
            if (!moveCiphertextValidation.ok) {
                return errorResponse(res, 400, moveCiphertextValidation.error, 'ORG_VALIDATION_FAILED');
            }
            const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(metadata, {
                nowIso: new Date().toISOString(),
            });
            const signingProof = buildMemberPublicKeyProof(transparencyState, {
                memberId: membership.id,
                keyPurpose: 'signing',
                nowIso: new Date().toISOString(),
            });
            const encryptionFallbackProof = signingProof ? null : buildMemberPublicKeyProof(transparencyState, {
                memberId: membership.id,
                keyPurpose: 'encryption',
                nowIso: new Date().toISOString(),
            });
            const resolvedProof = signingProof || encryptionFallbackProof;
            const verification = verifyOrganizationItemEnvelopeSignatureV3({
                parsedEnvelope: moveCiphertextValidation.parsed,
                publicKeyBase64: resolvedProof?.publicKey || '',
            });
            itemSignatureVerification = {
                required: ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY,
                status: verification.status,
                reason: verification.reason || '',
                keyPurpose: resolvedProof ? (signingProof ? 'signing' : 'encryption') : '',
                keyFingerprint: sanitizeText(resolvedProof?.fingerprint, 256),
                keyTransparencyIndex: clampInt(resolvedProof?.transparencyIndex, 0, 2_000_000_000, 0),
                keyTransparencyRootHash: sanitizeText(resolvedProof?.rootHash, 256),
                algorithm: sanitizeText(verification.algorithm, 32),
                payloadDigest: sanitizeText(verification.payloadDigest, 256),
            };
            if (ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY) {
                if (!resolvedProof) {
                    return errorResponse(
                        res,
                        409,
                        `Actor signing key proof is required for v3 item move envelopes (memberId=${membership.id}).`,
                        'ORG_KEY_TRANSPARENCY_REQUIRED'
                    );
                }
                if (!verification.ok) {
                    return errorResponse(
                        res,
                        409,
                        `v3 move envelope signature verification failed: ${verification.reason || verification.status}.`,
                        'ORG_SIGNATURE_VERIFY_FAILED'
                    );
                }
            }

            const nextVersion = Math.max(existing.itemVersion + 1, requestedItemVersion || 0);
            const runtimeContract = validateOrganizationItemRuntimeContractV3({
                organizationId,
                vaultId: targetVault.id,
                itemId: existing.id,
                actorMemberId: membership.id,
                createdByMemberId: existing.createdByMemberId,
                expectedItemVersion: nextVersion,
                hierarchySchemaVersion: hierarchy.schemaVersion,
                organizationRootKeyVersion: hierarchy.organizationRootKey.keyVersion,
                vaultKeyVersion: targetVaultKeyState.keyVersion,
                grantVersion: targetVaultKeyState.grantVersion,
                itemBinding: moveCiphertextValidation.binding,
                wrappedBinding: wrappedBindingValidation.binding,
                itemRuntimeContext: moveCiphertextValidation.runtimeContext,
            });
            runtimeContractVerification = {
                required: ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING,
                status: runtimeContract.ok ? 'verified' : 'failed',
                errorCount: runtimeContract.errors.length,
                errors: runtimeContract.errors.slice(0, 16),
            };
            if (ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING && !runtimeContract.ok) {
                return errorResponse(
                    res,
                    409,
                    `v3 organization crypto runtime contract failed: ${runtimeContract.errors.join('; ')}.`,
                    'ORG_RUNTIME_CONTRACT_FAILED'
                );
            }

            try {
                await runOrgSecuritySpine({
                    context: {
                        organizationId,
                        existing,
                        membership,
                        moveCiphertextValidation,
                        nextVersion,
                    },
                    steps: [
                        async ({ existing: source, membership: actor, moveCiphertextValidation: validation, nextVersion: resolvedNextVersion }, { assert }) => {
                            assert(validation.envelopeFamily === 'v3', 'Move ciphertext must be v3 for v3 items.', {
                                status: 400,
                                code: 'ORG_VALIDATION_FAILED',
                            });
                            assert(validation.binding?.organizationId === organizationId, 'Move envelope org binding mismatch.', {
                                status: 400,
                                code: 'ORG_VALIDATION_FAILED',
                            });
                            assert(validation.binding?.vaultId === targetVault.id, 'Move envelope target vault binding mismatch.', {
                                status: 400,
                                code: 'ORG_VALIDATION_FAILED',
                            });
                            assert(validation.binding?.itemId === source.id, 'Move envelope item binding mismatch.', {
                                status: 400,
                                code: 'ORG_VALIDATION_FAILED',
                            });
                            assert(validation.binding?.actorMemberId === actor.id, 'Move envelope actor binding mismatch.', {
                                status: 403,
                                code: 'ORG_FORBIDDEN',
                            });
                            const versionGuard = enforceMonotonicVersionProgress(source.itemVersion, resolvedNextVersion, 'itemVersion');
                            assert(versionGuard.ok, versionGuard.error, {
                                status: 400,
                                code: 'ORG_VALIDATION_FAILED',
                            });
                            assert(Number(validation.binding?.itemVersion || 0) === resolvedNextVersion, 'Move envelope version mismatch.', {
                                status: 409,
                                code: 'ORG_CONFLICT',
                            });
                            const expectedPreviousHash = sha256Base64UrlV3(existingCiphertext);
                            const safePreviousHash = String(validation.replay?.previousEnvelopeHash || '').trim();
                            if (Number(validation.replay?.sequenceNumber || 0) > 1) {
                                assert(Boolean(safePreviousHash), 'Move replay previous hash is required.', {
                                    status: 400,
                                    code: 'ORG_VALIDATION_FAILED',
                                });
                                assert(safePreviousHash === expectedPreviousHash, 'Move replay previous hash mismatch.', {
                                    status: 409,
                                    code: 'ORG_CONFLICT',
                                });
                            }
                        },
                    ],
                });
            } catch (error) {
                if (error instanceof OrgSecuritySpineError) {
                    return errorResponse(res, error.status || 400, error.message, error.code || 'ORG_VALIDATION_FAILED');
                }
                throw error;
            }

            nextCiphertext = ciphertext;
            nextItemVersion = nextVersion;
            nextCiphertextValidation = moveCiphertextValidation;
        } else if (ciphertext) {
            return errorResponse(
                res,
                400,
                'ciphertext move payload is only supported when the source item uses v3 envelope.',
                'ORG_VALIDATION_FAILED'
            );
        }
        const itemEnvelopeLock = nextCiphertextValidation.envelopeFamily === 'v3'
            ? lockOrganizationItemEnvelopePolicyToV3(envelopePolicy.profile, {
                actorMemberId: membership.id,
                reason: 'v3_item_moved',
                nowIso: new Date().toISOString(),
            })
            : {
                profile: envelopePolicy.profile,
                changed: false,
            };

        const moved = await prisma.$transaction(async (tx) => {
            const updateData = {
                vaultId: targetVault.id,
                wrappedItemKey: protectAtRest(wrappedItemKey, 'item_wrapped_key'),
                updatedByMemberId: membership.id,
            };
            if (nextCiphertext !== existingCiphertext) {
                updateData.ciphertext = protectAtRest(nextCiphertext, 'item_ciphertext');
                updateData.itemVersion = nextItemVersion;
            }
            const row = await tx.organizationItem.update({
                where: { id: existing.id },
                data: updateData,
                select: {
                    id: true,
                    vaultId: true,
                    itemVersion: true,
                    updatedAt: true,
                },
            });

            const wrapHintMetadata = inferWrapHintEnvelopeMetadata(wrappedItemKey, wrappedBindingValidation);
            if (nextCiphertext !== existingCiphertext) {
                const versionRow = await tx.organizationItemVersion.create({
                    data: {
                        organizationId,
                        itemId: existing.id,
                        ciphertext: protectAtRest(nextCiphertext, 'item_ciphertext'),
                        wrappedItemKey: protectAtRest(wrappedItemKey, 'item_wrapped_key'),
                        versionNumber: nextItemVersion,
                        createdByMemberId: membership.id,
                    },
                });
                await syncOrganizationItemEnvelopeTags(tx, row.id, {
                    ciphertextVersion: nextCiphertextValidation.ciphertextVersion,
                    ciphertextKind: nextCiphertextValidation.ciphertextKind,
                    wrapHintVersion: wrapHintMetadata.wrapHintVersion,
                    wrapHintKind: wrapHintMetadata.wrapHintKind,
                });
                await syncOrganizationItemVersionEnvelopeTags(tx, versionRow.id, {
                    ciphertextVersion: nextCiphertextValidation.ciphertextVersion,
                    ciphertextKind: nextCiphertextValidation.ciphertextKind,
                    wrapHintVersion: wrapHintMetadata.wrapHintVersion,
                    wrapHintKind: wrapHintMetadata.wrapHintKind,
                });
            } else {
                await syncOrganizationItemWrapHintTags(tx, row.id, wrapHintMetadata);
            }
            if (itemEnvelopeLock.changed) {
                const orgState = await tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                    },
                });
                if (orgState) {
                    const currentMetadata = parseOrganizationPrivateMetadata(orgState.encryptedPrivateMetadata);
                    const nextMetadata = upsertOrganizationCryptoProfileInMetadata(currentMetadata, itemEnvelopeLock.profile);
                    await tx.organization.update({
                        where: { id: organizationId },
                        data: {
                            encryptedPrivateMetadata: protectAtRest(
                                safeJsonString(nextMetadata),
                                'organization_private_metadata'
                            ),
                        },
                    });
                }
            }

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: membership.id,
                actionType: 'item_moved',
                targetType: 'organization_item',
                targetId: existing.id,
                metadata: {
                    sourceVaultId: existing.vaultId,
                    targetVaultId: targetVault.id,
                    sourceVaultKeyVersion: sourceVaultKeyState.keyVersion,
                    targetVaultKeyVersion: targetVaultKeyState.keyVersion,
                    sourceGrantVersion: sourceVaultKeyState.grantVersion,
                    targetGrantVersion: targetVaultKeyState.grantVersion,
                    envelopeVersion: nextCiphertextValidation.ciphertextVersion,
                    envelopeKind: nextCiphertextValidation.ciphertextKind,
                    itemEnvelopeMinVersionRequired: envelopePolicy.itemMinEnvelopeVersion,
                    itemEnvelopeV3AutoLockEnabled: ORG_AUTO_LOCK_V3_ITEM_ENVELOPE,
                    itemEnvelopeV3PolicyLocked: parseBoolean(itemEnvelopeLock.profile?.requireItemEnvelopeV3, false),
                    itemEnvelopeV3PolicyLockChanged: itemEnvelopeLock.changed,
                    itemEnvelopeV3PolicyLockedAt: sanitizeText(itemEnvelopeLock.profile?.itemEnvelopeV3LockedAt, 64),
                    itemEnvelopeV3PolicyLockedByMemberId: sanitizeText(itemEnvelopeLock.profile?.itemEnvelopeV3LockedByMemberId, 120),
                    itemVersionBefore: existing.itemVersion,
                    itemVersionAfter: nextItemVersion,
                    movedWithCiphertextRebind: nextCiphertext !== existingCiphertext,
                    replayTupleDigest: nextCiphertextValidation.replay?.replayTupleDigest || undefined,
                    envelopeDigest: nextCiphertextValidation.digest || undefined,
                    signatureRequired: itemSignatureVerification.required,
                    signatureStatus: itemSignatureVerification.status,
                    signatureReason: itemSignatureVerification.reason,
                    signatureAlgorithm: itemSignatureVerification.algorithm,
                    signaturePayloadDigest: itemSignatureVerification.payloadDigest,
                    signatureKeyPurpose: itemSignatureVerification.keyPurpose,
                    signatureKeyFingerprint: itemSignatureVerification.keyFingerprint,
                    signatureKeyTransparencyIndex: itemSignatureVerification.keyTransparencyIndex,
                    signatureKeyTransparencyRootHash: itemSignatureVerification.keyTransparencyRootHash,
                    runtimeContractRequired: runtimeContractVerification.required,
                    runtimeContractStatus: runtimeContractVerification.status,
                    runtimeContractErrorCount: runtimeContractVerification.errorCount,
                    runtimeContractErrors: runtimeContractVerification.errors,
                },
            });

            return row;
        });

        return res.json({
            id: moved.id,
            vaultId: moved.vaultId,
            itemVersion: moved.itemVersion,
            updatedAt: moved.updatedAt,
            status: 'moved',
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/members/:memberId/offboard', auth, requireStepUp('org_member_offboard'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const memberId = String(req.params.memberId || '').trim();
    const rotateAffectedVaults = parseBoolean(req.body?.rotateAffectedVaults, true);
    const offboardReason = String(req.body?.reason || '').trim().slice(0, 160) || null;
    if (!organizationId || !memberId) {
        return errorResponse(res, 400, 'orgId and memberId are required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        if (!hasPrivilegedRole(actorMembership)) {
            return errorResponse(res, 403, 'Offboarding requires owner/admin role.', 'ORG_FORBIDDEN');
        }
        if (actorMembership.id === memberId) {
            return errorResponse(res, 400, 'Self-offboarding is not allowed.', 'ORG_VALIDATION_FAILED');
        }

        const targetMember = await prisma.organizationMember.findFirst({
            where: {
                id: memberId,
                organizationId,
            },
            select: {
                id: true,
                role: true,
                userId: true,
                status: true,
            },
        });
        if (!targetMember) {
            return errorResponse(res, 404, 'Member not found.', 'ORG_NOT_FOUND');
        }
        if (targetMember.role === 'owner' && actorMembership.role !== 'owner') {
            return errorResponse(res, 403, 'Only owner can offboard another owner.', 'ORG_FORBIDDEN');
        }

        const offboardResult = await prisma.$transaction(async (tx) => {
            const activeGrants = await tx.organizationAccessGrant.findMany({
                where: {
                    organizationId,
                    organizationMemberId: memberId,
                    status: 'active',
                },
                select: { vaultId: true },
            });

            const revokedGrants = await tx.organizationAccessGrant.updateMany({
                where: {
                    organizationId,
                    organizationMemberId: memberId,
                    status: { in: ['active', 'pending'] },
                },
                data: {
                    status: 'revoked',
                    revokedAt: new Date(),
                },
            });

            const removedGroupMemberships = await tx.organizationGroupMember.deleteMany({
                where: {
                    organizationMemberId: memberId,
                    group: { organizationId },
                },
            });

            const removedDirectVaultPermissions = await tx.organizationVaultPermission.deleteMany({
                where: {
                    subjectType: 'member',
                    subjectId: memberId,
                    vault: { organizationId },
                },
            });

            const revokedOrgSessions = await tx.organizationSession.updateMany({
                where: {
                    organizationId,
                    organizationMemberId: memberId,
                    status: 'active',
                },
                data: {
                    status: 'revoked',
                    revokedAt: new Date(),
                },
            });

            const revokedUserSessions = await tx.userSession.updateMany({
                where: {
                    userId: targetMember.userId,
                    revokedAt: null,
                    expiresAt: {
                        gt: new Date(),
                    },
                },
                data: {
                    revokedAt: new Date(),
                },
            });

            await tx.organizationMember.update({
                where: { id: memberId },
                data: {
                    status: 'removed',
                    lastActiveAt: new Date(),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'member_offboarded',
                targetType: 'organization_member',
                targetId: memberId,
                metadata: {
                    reason: offboardReason,
                    rotateAffectedVaults,
                    revokedGrantCount: revokedGrants.count,
                    removedGroupMembershipCount: removedGroupMemberships.count,
                    removedDirectVaultPermissionCount: removedDirectVaultPermissions.count,
                    revokedOrgSessionCount: revokedOrgSessions.count,
                    revokedUserSessionCount: revokedUserSessions.count,
                },
            });

            const uniqueVaultIds = Array.from(new Set(activeGrants.map((row) => row.vaultId)));
            const organizationState = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            });
            let revokedTransparencyKeyCount = 0;
            let revokedTransparencyRootAnchoring = null;
            if (organizationState) {
                const nowIso = new Date().toISOString();
                const existingMetadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
                let nextMetadata = existingMetadata;
                let metadataChanged = false;

                if (rotateAffectedVaults && uniqueVaultIds.length > 0) {
                    const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(nextMetadata, {
                        knownVaultIds: uniqueVaultIds,
                        nowIso,
                    });
                    for (const vaultId of uniqueVaultIds) {
                        const currentState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vaultId], {
                            keyVersion: 1,
                            status: 'active',
                            nowIso,
                        });
                        hierarchy.vaultKeys[vaultId] = normalizeVaultKeyStateEntry({
                            ...currentState,
                            status: 'rotation_required',
                            rotationRequiredAt: nowIso,
                            rotationReason: 'member_offboarded',
                            updatedAt: nowIso,
                        }, { nowIso });
                    }
                    hierarchy.updatedAt = nowIso;
                    nextMetadata = upsertOrganizationKeyHierarchyInMetadata(nextMetadata, hierarchy);
                    metadataChanged = true;
                }

                const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(nextMetadata, { nowIso });
                const keyRevokeResult = revokeMemberPublicKeyInTransparency(transparencyState, {
                    memberId,
                    actorMemberId: actorMembership.id,
                    reason: offboardReason || 'member_offboarded',
                    nowIso,
                });
                if (!keyRevokeResult.ok) {
                    throw createOrgValidationError(keyRevokeResult.error, 'ORG_VALIDATION_FAILED', 400);
                }
                if (!keyRevokeResult.alreadyRevoked) {
                    nextMetadata = upsertOrganizationKeyTransparencyInMetadata(nextMetadata, keyRevokeResult.state);
                    const rootContractState = resolveKeyTransparencyRootContractFromMetadata(nextMetadata, {
                        nowIso,
                        fallbackRootHash: sanitizeText(keyRevokeResult.state?.rootHash, 256),
                    });
                    const rootAnchoring = appendKeyTransparencyRootAnchor(rootContractState, {
                        rootHash: sanitizeText(keyRevokeResult.state?.rootHash, 256),
                        source: 'member_key_revoke_offboard',
                        memberId,
                        actorMemberId: actorMembership.id,
                        keyPurpose: 'encryption',
                        reason: offboardReason || 'member_offboarded',
                        logLength: Array.isArray(keyRevokeResult.state?.log) ? keyRevokeResult.state.log.length : 0,
                        nowIso,
                    });
                    if (!rootAnchoring.ok) {
                        throw createOrgValidationError(rootAnchoring.error, 'ORG_VALIDATION_FAILED', 400);
                    }
                    nextMetadata = upsertKeyTransparencyRootContractInMetadata(nextMetadata, rootAnchoring.contract);
                    revokedTransparencyKeyCount = keyRevokeResult.entries.length;
                    revokedTransparencyRootAnchoring = rootAnchoring;
                    metadataChanged = true;
                }

                if (metadataChanged) {
                    await tx.organization.update({
                        where: { id: organizationId },
                        data: {
                            encryptedPrivateMetadata: protectAtRest(
                                safeJsonString(nextMetadata),
                                'organization_private_metadata'
                            ),
                        },
                    });
                }
            }
            return {
                uniqueVaultIds,
                revokedGrantCount: revokedGrants.count,
                removedGroupMembershipCount: removedGroupMemberships.count,
                removedDirectVaultPermissionCount: removedDirectVaultPermissions.count,
                revokedOrgSessionCount: revokedOrgSessions.count,
                revokedUserSessionCount: revokedUserSessions.count,
                revokedTransparencyKeyCount,
                revokedTransparencyRootAnchoring,
            };
        });

        await mirrorOrganizationRootAnchorToExternalStore(
            organizationId,
            offboardResult.revokedTransparencyRootAnchoring,
            {
                nowIso: offboardResult.revokedTransparencyRootAnchoring?.anchor?.createdAt,
            }
        );

        return res.json({
            memberId,
            status: 'removed',
            sessionsRevoked: (offboardResult.revokedOrgSessionCount + offboardResult.revokedUserSessionCount) > 0,
            grantFetchBlocked: true,
            rotationRequiredVaultIds: offboardResult.uniqueVaultIds,
            revokedGrantCount: offboardResult.revokedGrantCount,
            removedGroupMembershipCount: offboardResult.removedGroupMembershipCount,
            removedDirectVaultPermissionCount: offboardResult.removedDirectVaultPermissionCount,
            revokedOrgSessionCount: offboardResult.revokedOrgSessionCount,
            revokedUserSessionCount: offboardResult.revokedUserSessionCount,
            revokedTransparencyKeyCount: offboardResult.revokedTransparencyKeyCount,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.post('/:orgId/members/leave', auth, requireStepUp('org_member_offboard'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    const rotateAffectedVaults = parseBoolean(req.body?.rotateAffectedVaults, true);
    const leaveReason = String(req.body?.reason || '').trim().slice(0, 160) || 'member_self_leave';
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;

        if (String(actorMembership.role || '').toLowerCase() === 'owner') {
            const ownerCount = await prisma.organizationMember.count({
                where: {
                    organizationId,
                    role: 'owner',
                    status: 'active',
                },
            });
            if (ownerCount <= 1) {
                return errorResponse(res, 409, 'At least one active owner is required.', 'ORG_LAST_OWNER');
            }
        }

        const leaveResult = await prisma.$transaction(async (tx) => {
            const activeGrants = await tx.organizationAccessGrant.findMany({
                where: {
                    organizationId,
                    organizationMemberId: actorMembership.id,
                    status: 'active',
                },
                select: { vaultId: true },
            });

            const revokedGrants = await tx.organizationAccessGrant.updateMany({
                where: {
                    organizationId,
                    organizationMemberId: actorMembership.id,
                    status: { in: ['active', 'pending'] },
                },
                data: {
                    status: 'revoked',
                    revokedAt: new Date(),
                },
            });

            const removedGroupMemberships = await tx.organizationGroupMember.deleteMany({
                where: {
                    organizationMemberId: actorMembership.id,
                    group: { organizationId },
                },
            });

            const removedDirectVaultPermissions = await tx.organizationVaultPermission.deleteMany({
                where: {
                    subjectType: 'member',
                    subjectId: actorMembership.id,
                    vault: { organizationId },
                },
            });

            const revokedOrgSessions = await tx.organizationSession.updateMany({
                where: {
                    organizationId,
                    organizationMemberId: actorMembership.id,
                    status: 'active',
                },
                data: {
                    status: 'revoked',
                    revokedAt: new Date(),
                },
            });

            await tx.organizationMember.update({
                where: { id: actorMembership.id },
                data: {
                    status: 'removed',
                    lastActiveAt: new Date(),
                },
            });

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'member_left',
                targetType: 'organization_member',
                targetId: actorMembership.id,
                metadata: {
                    reason: leaveReason,
                    rotateAffectedVaults,
                    revokedGrantCount: revokedGrants.count,
                    removedGroupMembershipCount: removedGroupMemberships.count,
                    removedDirectVaultPermissionCount: removedDirectVaultPermissions.count,
                    revokedOrgSessionCount: revokedOrgSessions.count,
                },
            });

            const uniqueVaultIds = Array.from(new Set(activeGrants.map((row) => row.vaultId)));
            const organizationState = await tx.organization.findUnique({
                where: { id: organizationId },
                select: {
                    encryptedPrivateMetadata: true,
                },
            });
            let revokedTransparencyKeyCount = 0;
            let revokedTransparencyRootAnchoring = null;
            if (organizationState) {
                const nowIso = new Date().toISOString();
                const existingMetadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
                let nextMetadata = existingMetadata;
                let metadataChanged = false;

                if (rotateAffectedVaults && uniqueVaultIds.length > 0) {
                    const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(nextMetadata, {
                        knownVaultIds: uniqueVaultIds,
                        nowIso,
                    });
                    for (const vaultId of uniqueVaultIds) {
                        const currentState = normalizeVaultKeyStateEntry(hierarchy.vaultKeys[vaultId], {
                            keyVersion: 1,
                            status: 'active',
                            nowIso,
                        });
                        hierarchy.vaultKeys[vaultId] = normalizeVaultKeyStateEntry({
                            ...currentState,
                            status: 'rotation_required',
                            rotationRequiredAt: nowIso,
                            rotationReason: 'member_left',
                            updatedAt: nowIso,
                        }, { nowIso });
                    }
                    hierarchy.updatedAt = nowIso;
                    nextMetadata = upsertOrganizationKeyHierarchyInMetadata(nextMetadata, hierarchy);
                    metadataChanged = true;
                }

                const transparencyState = resolveOrganizationKeyTransparencyFromMetadata(nextMetadata, { nowIso });
                const keyRevokeResult = revokeMemberPublicKeyInTransparency(transparencyState, {
                    memberId: actorMembership.id,
                    actorMemberId: actorMembership.id,
                    reason: leaveReason,
                    nowIso,
                });
                if (!keyRevokeResult.ok) {
                    throw createOrgValidationError(keyRevokeResult.error, 'ORG_VALIDATION_FAILED', 400);
                }
                if (!keyRevokeResult.alreadyRevoked) {
                    nextMetadata = upsertOrganizationKeyTransparencyInMetadata(nextMetadata, keyRevokeResult.state);
                    const rootContractState = resolveKeyTransparencyRootContractFromMetadata(nextMetadata, {
                        nowIso,
                        fallbackRootHash: sanitizeText(keyRevokeResult.state?.rootHash, 256),
                    });
                    const rootAnchoring = appendKeyTransparencyRootAnchor(rootContractState, {
                        rootHash: sanitizeText(keyRevokeResult.state?.rootHash, 256),
                        source: 'member_key_revoke_leave',
                        memberId: actorMembership.id,
                        actorMemberId: actorMembership.id,
                        keyPurpose: 'encryption',
                        reason: leaveReason || 'member_left',
                        logLength: Array.isArray(keyRevokeResult.state?.log) ? keyRevokeResult.state.log.length : 0,
                        nowIso,
                    });
                    if (!rootAnchoring.ok) {
                        throw createOrgValidationError(rootAnchoring.error, 'ORG_VALIDATION_FAILED', 400);
                    }
                    nextMetadata = upsertKeyTransparencyRootContractInMetadata(nextMetadata, rootAnchoring.contract);
                    revokedTransparencyKeyCount = keyRevokeResult.entries.length;
                    revokedTransparencyRootAnchoring = rootAnchoring;
                    metadataChanged = true;
                }

                if (metadataChanged) {
                    await tx.organization.update({
                        where: { id: organizationId },
                        data: {
                            encryptedPrivateMetadata: protectAtRest(
                                safeJsonString(nextMetadata),
                                'organization_private_metadata'
                            ),
                        },
                    });
                }
            }

            return {
                uniqueVaultIds,
                revokedGrantCount: revokedGrants.count,
                removedGroupMembershipCount: removedGroupMemberships.count,
                removedDirectVaultPermissionCount: removedDirectVaultPermissions.count,
                revokedOrgSessionCount: revokedOrgSessions.count,
                revokedTransparencyKeyCount,
                revokedTransparencyRootAnchoring,
            };
        });

        await mirrorOrganizationRootAnchorToExternalStore(
            organizationId,
            leaveResult.revokedTransparencyRootAnchoring,
            {
                nowIso: leaveResult.revokedTransparencyRootAnchoring?.anchor?.createdAt,
            }
        );

        return res.json({
            memberId: actorMembership.id,
            status: 'removed',
            sessionsRevoked: leaveResult.revokedOrgSessionCount > 0,
            grantFetchBlocked: true,
            rotationRequiredVaultIds: leaveResult.uniqueVaultIds,
            revokedGrantCount: leaveResult.revokedGrantCount,
            removedGroupMembershipCount: leaveResult.removedGroupMembershipCount,
            removedDirectVaultPermissionCount: leaveResult.removedDirectVaultPermissionCount,
            revokedOrgSessionCount: leaveResult.revokedOrgSessionCount,
            revokedUserSessionCount: 0,
            revokedTransparencyKeyCount: leaveResult.revokedTransparencyKeyCount,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

router.put('/:orgId/policies', auth, requireStepUp('org_policy_update'), async (req, res) => {
    const organizationId = String(req.params.orgId || '').trim();
    if (!organizationId) {
        return errorResponse(res, 400, 'orgId is required.', 'ORG_VALIDATION_FAILED');
    }

    try {
        const actorMembership = await requireActiveMembership(req, res, organizationId);
        if (!actorMembership) return null;
        const organizationScope = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: { encryptedPrivateMetadata: true },
        });
        if (!organizationScope) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const scopeMetadata = parseOrganizationPrivateMetadata(organizationScope.encryptedPrivateMetadata);
        const canWritePolicy = hasPrivilegedRole(actorMembership)
            || hasMembershipAdminCapability(actorMembership, scopeMetadata, 'policy_write');
        if (!canWritePolicy) {
            return errorResponse(res, 403, 'Policy update requires delegated policy-write scope.', 'ORG_FORBIDDEN');
        }

        const nextPolicy = {
            requireMfa: parseBoolean(req.body?.requireMfa, true),
            requireAdminPasskey: parseBoolean(req.body?.requireAdminPasskey, false),
            requireStepUpForExport: parseBoolean(req.body?.requireStepUpForExport, true),
            restrictExternalSharing: parseBoolean(req.body?.restrictExternalSharing, false),
            restrictQuickUnlock: parseBoolean(req.body?.restrictQuickUnlock, true),
            sessionTimeoutMinutes: parseSessionTimeoutMinutes(req.body?.sessionTimeoutMinutes, 30),
            requireDeviceApproval: parseBoolean(req.body?.requireDeviceApproval, false),
            updatedByMemberId: actorMembership.id,
        };
        const governanceDefaultsPatch = toObjectOrEmpty(req.body?.vaultGovernanceDefaults);
        const hasGovernanceDefaultsPatch = Object.keys(governanceDefaultsPatch).length > 0;
        const existingGovernanceDefaults = resolveVaultGovernanceDefaultsFromMetadata(scopeMetadata);
        const nowIso = new Date().toISOString();
        const requestedSensitivityModes = toObjectOrEmpty(governanceDefaultsPatch.sensitivityAccessApprovalModes);

        const saved = await prisma.$transaction(async (tx) => {
            const row = await tx.organizationPolicy.upsert({
                where: { organizationId },
                update: nextPolicy,
                create: {
                    organizationId,
                    ...nextPolicy,
                },
            });
            let savedGovernanceDefaults = existingGovernanceDefaults;
            if (hasGovernanceDefaultsPatch) {
                const organizationState = await tx.organization.findUnique({
                    where: { id: organizationId },
                    select: {
                        encryptedPrivateMetadata: true,
                    },
                });
                if (!organizationState) {
                    throw new Error('Organization not found.');
                }
                const existingMetadata = parseOrganizationPrivateMetadata(organizationState.encryptedPrivateMetadata);
                const currentDefaults = resolveVaultGovernanceDefaultsFromMetadata(existingMetadata);
                savedGovernanceDefaults = sanitizeVaultGovernanceDefaults(
                    {
                        ...currentDefaults,
                        ...governanceDefaultsPatch,
                        sensitivityAccessApprovalModes: {
                            ...toObjectOrEmpty(currentDefaults.sensitivityAccessApprovalModes),
                            ...requestedSensitivityModes,
                        },
                        updatedAt: nowIso,
                        updatedByMemberId: actorMembership.id,
                    },
                    DEFAULT_ORG_VAULT_GOVERNANCE_DEFAULTS
                );
                const nextMetadata = {
                    ...existingMetadata,
                    [ORG_VAULT_GOVERNANCE_DEFAULTS_METADATA_KEY]: savedGovernanceDefaults,
                };
                await tx.organization.update({
                    where: { id: organizationId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
            }

            await logOrgActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.id,
                actionType: 'policy_updated',
                targetType: 'organization_policy',
                targetId: organizationId,
                metadata: {
                    requireMfa: row.requireMfa,
                    requireAdminPasskey: row.requireAdminPasskey,
                    requireStepUpForExport: row.requireStepUpForExport,
                    restrictExternalSharing: row.restrictExternalSharing,
                    restrictQuickUnlock: row.restrictQuickUnlock,
                    sessionTimeoutMinutes: row.sessionTimeoutMinutes,
                    requireDeviceApproval: row.requireDeviceApproval,
                    vaultGovernanceDefaults: savedGovernanceDefaults,
                },
            });

            return {
                row,
                governanceDefaults: savedGovernanceDefaults,
            };
        });

        return res.json({
            organizationId,
            policy: {
                requireMfa: saved.row.requireMfa,
                requireAdminPasskey: saved.row.requireAdminPasskey,
                requireStepUpForExport: saved.row.requireStepUpForExport,
                restrictExternalSharing: saved.row.restrictExternalSharing,
                restrictQuickUnlock: saved.row.restrictQuickUnlock,
                sessionTimeoutMinutes: saved.row.sessionTimeoutMinutes,
                requireDeviceApproval: saved.row.requireDeviceApproval,
            },
            vaultGovernanceDefaults: saved.governanceDefaults,
            updatedAt: saved.row.updatedAt,
        });
    } catch (error) {
        return handleOrgRouteError(res, error);
    }
});

async function processDueIntegrationDeliveryQueues(options = {}) {
    const mode = String(options.mode || 'live').trim().toLowerCase() === 'simulate' ? 'simulate' : 'live';
    const forceStatus = String(options.forceStatus || '').trim().toLowerCase() === 'failed' ? 'failed' : 'replayed';
    const includeFuture = parseBoolean(options.includeFuture, false);
    const leaseOwnerId = sanitizeText(options.leaseOwnerId, 120) || ORG_INTEGRATION_WORKER_INSTANCE_ID;
    const leaseTtlSeconds = clampInt(
        parsePositiveInt(options.leaseTtlSeconds, ORG_INTEGRATION_WORKER_LEASE_TTL_DEFAULT_SECONDS),
        ORG_INTEGRATION_WORKER_LEASE_TTL_MIN_SECONDS,
        ORG_INTEGRATION_WORKER_LEASE_TTL_MAX_SECONDS,
        ORG_INTEGRATION_WORKER_LEASE_TTL_DEFAULT_SECONDS
    );
    const organizationLimit = clampInt(
        parsePositiveInt(options.organizationLimit, 25),
        1,
        250,
        25
    );
    const perOrganizationLimit = clampInt(
        parsePositiveInt(options.perOrganizationLimit, ORG_INTEGRATION_DELIVERY_PROCESS_LIMIT_DEFAULT),
        1,
        ORG_INTEGRATION_DELIVERY_PROCESS_LIMIT_MAX,
        ORG_INTEGRATION_DELIVERY_PROCESS_LIMIT_DEFAULT
    );
    const requestedTimeoutRaw = Number.parseInt(String(options.timeoutMs ?? ''), 10);
    const explicitTimeoutMs = Number.isFinite(requestedTimeoutRaw)
        ? clampInt(requestedTimeoutRaw, 1000, 15000, 5000)
        : 0;
    const requestedProcessingDelayRaw = Number.parseInt(String(options.processingDelayMs ?? ''), 10);
    const processingDelayMs = Number.isFinite(requestedProcessingDelayRaw)
        ? clampInt(requestedProcessingDelayRaw, 0, ORG_INTEGRATION_WORKER_PROCESSING_DELAY_MAX_MS, 0)
        : 0;
    const requestedOrganizationIds = Array.isArray(options.organizationIds) ? options.organizationIds : [];
    const filteredOrganizationIds = [...new Set(
        requestedOrganizationIds
            .map((value) => sanitizeText(value, 120))
            .filter(Boolean)
    )].slice(0, organizationLimit);
    const summary = {
        scannedOrganizations: 0,
        eligibleOrganizations: 0,
        processedOrganizations: 0,
        processedEntries: 0,
        deliveredCount: 0,
        failedCount: 0,
        requeuedCount: 0,
        deadLetterCount: 0,
        failedOrganizations: 0,
        leaseAcquired: 0,
        leaseSkipped: 0,
        leaseReleased: 0,
        leaseConflicts: 0,
        leaseReleaseFailures: 0,
        leaseOwnerId,
        leaseTtlSeconds,
        mode,
        includeFuture,
        perOrganizationLimit,
    };

    const where = filteredOrganizationIds.length > 0
        ? {
            id: {
                in: filteredOrganizationIds,
            },
        }
        : undefined;
    const organizations = await prisma.organization.findMany({
        ...(where ? { where } : {}),
        select: {
            id: true,
            encryptedPrivateMetadata: true,
        },
        orderBy: {
            createdAt: 'asc',
        },
        take: organizationLimit,
    });
    summary.scannedOrganizations = organizations.length;

    for (const organization of organizations) {
        let activeLease = null;
        let leaseReleasedInCommit = false;
        try {
            const discoveryMetadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const discoverySettings = resolveIntegrationSettingsFromMetadata(discoveryMetadata);
            const discoveryQueueRows = (Array.isArray(discoverySettings.deliveryQueue) ? discoverySettings.deliveryQueue : [])
                .map((entry, index) => sanitizeIntegrationDeliveryQueueEntry(entry, index));
            const now = Date.now();
            const hasDueQueueWork = includeFuture
                ? discoveryQueueRows.length > 0
                : discoveryQueueRows.some((entry) => {
                    const dueTs = new Date(String(entry.nextAttemptAt || '')).getTime();
                    return Number.isFinite(dueTs) && dueTs <= now;
                });
            if (!hasDueQueueWork) {
                continue;
            }
            summary.eligibleOrganizations += 1;

            const acquiredLease = await acquireIntegrationDeliveryWorkerLease({
                organizationId: organization.id,
                leaseOwnerId,
                leaseTtlSeconds,
            });
            if (!acquiredLease.acquired) {
                summary.leaseSkipped += 1;
                continue;
            }
            activeLease = acquiredLease.lease;
            summary.leaseAcquired += 1;

            if (processingDelayMs > 0) {
                await waitMs(processingDelayMs);
            }

            const organizationSnapshot = await prisma.organization.findUnique({
                where: { id: organization.id },
                select: {
                    encryptedPrivateMetadata: true,
                },
            });
            if (!organizationSnapshot) {
                summary.failedOrganizations += 1;
                continue;
            }

            const existingMetadata = parseOrganizationPrivateMetadata(organizationSnapshot.encryptedPrivateMetadata);
            const snapshotLease = resolveIntegrationDeliveryWorkerLeaseFromMetadata(existingMetadata);
            if (!snapshotLease || snapshotLease.ownerId !== activeLease.ownerId || snapshotLease.token !== activeLease.token) {
                summary.leaseConflicts += 1;
                continue;
            }

            const existingSettings = resolveIntegrationSettingsFromMetadata(existingMetadata);
            const signingSecretByProvider = resolveIntegrationSigningSecretsFromMetadata(existingMetadata);
            let nextSigningSecretByProvider = sanitizeIntegrationSigningSecretMap(signingSecretByProvider);
            const authSecretByProvider = resolveIntegrationAuthSecretsFromMetadata(existingMetadata);
            const queueRows = (Array.isArray(existingSettings.deliveryQueue) ? existingSettings.deliveryQueue : [])
                .map((entry, index) => sanitizeIntegrationDeliveryQueueEntry(entry, index))
                .sort((left, right) => {
                    const leftTs = new Date(String(left.nextAttemptAt || '')).getTime();
                    const rightTs = new Date(String(right.nextAttemptAt || '')).getTime();
                    return leftTs - rightTs;
                });
            const startedAt = Date.now();
            const dueRows = (includeFuture
                ? queueRows
                : queueRows.filter((entry) => {
                    const dueTs = new Date(String(entry.nextAttemptAt || '')).getTime();
                    return Number.isFinite(dueTs) && dueTs <= startedAt;
                }))
                .slice(0, perOrganizationLimit);

            if (dueRows.length === 0) {
                continue;
            }

            let nextQueue = queueRows;
            let nextDeliveryLog = Array.isArray(existingSettings.deliveryLog) ? existingSettings.deliveryLog : [];
            let nextDeadLetterLog = Array.isArray(existingSettings.deadLetterLog) ? existingSettings.deadLetterLog : [];
            let failedDeliveries = clampInt(existingSettings.failedDeliveries, 0, 1000000, 0);
            const nextProviders = {
                ...toObjectOrEmpty(existingSettings.providers),
            };
            let lastSuccessfulExportAt = existingSettings.lastSuccessfulExportAt;
            let deliveredCount = 0;
            let failedCount = 0;
            let requeuedCount = 0;
            let deadLetterCount = 0;
            const rotatedSigningProviders = new Set();

            for (const queueEntry of dueRows) {
                nextQueue = nextQueue.filter((entry) => entry.id !== queueEntry.id);
                const providerRuntimeSeed = sanitizeIntegrationProvider({
                    ...toObjectOrEmpty(nextProviders[queueEntry.provider]),
                    providerKey: queueEntry.provider,
                }, {
                    signingSecretByProvider: nextSigningSecretByProvider,
                    authSecretByProvider,
                });
                const rotationResult = maybeRotateProviderSigningKey(
                    queueEntry.provider,
                    providerRuntimeSeed,
                    nextSigningSecretByProvider,
                    Date.now()
                );
                if (rotationResult.rotated) {
                    nextSigningSecretByProvider = sanitizeIntegrationSigningSecretMap(rotationResult.signingSecretByProvider);
                    rotatedSigningProviders.add(queueEntry.provider);
                    nextProviders[queueEntry.provider] = sanitizeIntegrationProvider({
                        ...toObjectOrEmpty(rotationResult.providerState),
                        providerKey: queueEntry.provider,
                    }, {
                        signingSecretByProvider: nextSigningSecretByProvider,
                        authSecretByProvider,
                    });
                }
                const providerRuntimeSettings = sanitizeIntegrationProvider({
                    ...toObjectOrEmpty(nextProviders[queueEntry.provider]),
                    providerKey: queueEntry.provider,
                }, {
                    signingSecretByProvider: nextSigningSecretByProvider,
                    authSecretByProvider,
                });
                const attemptOutcome = await executeIntegrationDeliveryAttempt({
                    mode,
                    endpoint: queueEntry.endpoint,
                    provider: queueEntry.provider,
                    presetId: providerRuntimeSettings.presetId,
                    transport: providerRuntimeSettings.transport,
                    organizationId: organization.id,
                    deliveryId: queueEntry.id,
                    sourceDeliveryId: queueEntry.sourceDeliveryId,
                    timeoutMs: explicitTimeoutMs || providerRuntimeSettings.timeoutMs,
                    forceStatus,
                    signingMode: providerRuntimeSettings.signingMode,
                    signingSecret: resolveIntegrationProviderSigningSecret(queueEntry.provider, nextSigningSecretByProvider),
                    signingKeyId: providerRuntimeSettings.signingKeyId,
                    signatureVersion: providerRuntimeSettings.signatureVersion,
                    authType: providerRuntimeSettings.authType,
                    authSecret: resolveIntegrationProviderAuthSecret(
                        queueEntry.provider,
                        providerRuntimeSettings.authType,
                        authSecretByProvider
                    ),
                    correlationFields: existingSettings.correlationFields,
                });
                const delivery = createIntegrationDeliveryEntry({
                    provider: queueEntry.provider,
                    status: attemptOutcome.status,
                    endpoint: queueEntry.endpoint,
                    attempt: queueEntry.attempt,
                    replayOfId: queueEntry.sourceDeliveryId,
                    httpStatus: attemptOutcome.httpStatus,
                    latencyMs: attemptOutcome.latencyMs,
                    error: attemptOutcome.error,
                    signatureApplied: attemptOutcome.signatureApplied,
                    signatureAlgorithm: attemptOutcome.signatureAlgorithm,
                    signatureVersion: attemptOutcome.signatureVersion,
                    signatureKeyId: attemptOutcome.signatureKeyId,
                    signatureTimestamp: attemptOutcome.signatureTimestamp,
                    payloadDigest: attemptOutcome.payloadDigest,
                    authApplied: attemptOutcome.authApplied,
                    authScheme: attemptOutcome.authScheme,
                    payloadFormat: attemptOutcome.payloadFormat,
                    contentType: attemptOutcome.contentType,
                });
                nextDeliveryLog = appendIntegrationDeliveryLog(nextDeliveryLog, delivery);

                const currentProviderState = sanitizeIntegrationProvider({
                    ...toObjectOrEmpty(nextProviders[queueEntry.provider]),
                    providerKey: queueEntry.provider,
                }, {
                    signingSecretByProvider: nextSigningSecretByProvider,
                    authSecretByProvider,
                });
                if (attemptOutcome.status === 'replayed') {
                    deliveredCount += 1;
                    failedDeliveries = clampInt(failedDeliveries - 1, 0, 1000000, 0);
                    lastSuccessfulExportAt = delivery.createdAt || lastSuccessfulExportAt;
                    nextProviders[queueEntry.provider] = {
                        ...currentProviderState,
                        enabled: true,
                        endpoint: queueEntry.endpoint || currentProviderState.endpoint,
                        status: 'connected',
                        lastSuccessAt: delivery.createdAt,
                        lastError: '',
                    };
                } else {
                    failedCount += 1;
                    const canRetryAgain = queueEntry.attempt < queueEntry.maxAttempts;
                    nextProviders[queueEntry.provider] = {
                        ...currentProviderState,
                        endpoint: queueEntry.endpoint || currentProviderState.endpoint,
                        status: currentProviderState.enabled ? 'degraded' : 'not_connected',
                        lastFailureAt: delivery.createdAt,
                        lastError: attemptOutcome.error || 'delivery_retry_failed',
                    };
                    if (canRetryAgain) {
                        const nextAttemptNumber = clampInt(
                            queueEntry.attempt + 1,
                            1,
                            ORG_INTEGRATION_RETRY_MAX_ATTEMPTS_MAX,
                            queueEntry.maxAttempts
                        );
                        const retryDelaySeconds = computeIntegrationRetryDelaySeconds({
                            baseDelaySeconds: existingSettings.retryBaseDelaySeconds,
                            maxDelaySeconds: existingSettings.retryMaxDelaySeconds,
                            attempt: nextAttemptNumber,
                        });
                        const retryEntry = createIntegrationDeliveryQueueEntry({
                            provider: queueEntry.provider,
                            endpoint: queueEntry.endpoint,
                            sourceDeliveryId: queueEntry.sourceDeliveryId || delivery.id,
                            attempt: nextAttemptNumber,
                            maxAttempts: queueEntry.maxAttempts,
                            nextAttemptAt: new Date(Date.now() + (retryDelaySeconds * 1000)).toISOString(),
                            lastError: attemptOutcome.error,
                            lastHttpStatus: attemptOutcome.httpStatus,
                            createdAt: queueEntry.createdAt,
                        });
                        nextQueue = appendIntegrationDeliveryQueue(nextQueue, retryEntry);
                        requeuedCount += 1;
                    } else {
                        const deadLetterEntry = createIntegrationDeadLetterEntry({
                            provider: queueEntry.provider,
                            endpoint: queueEntry.endpoint,
                            sourceDeliveryId: queueEntry.sourceDeliveryId || delivery.id,
                            finalDeliveryId: delivery.id,
                            attempt: queueEntry.attempt,
                            maxAttempts: queueEntry.maxAttempts,
                            lastHttpStatus: attemptOutcome.httpStatus,
                            lastError: attemptOutcome.error,
                            deadLetteredAt: delivery.createdAt,
                            createdAt: queueEntry.createdAt,
                        });
                        nextDeadLetterLog = appendIntegrationDeadLetterLog(nextDeadLetterLog, deadLetterEntry);
                        deadLetterCount += 1;
                    }
                }
            }

            const nextSettings = sanitizeIntegrationSettings({
                ...existingSettings,
                providers: {
                    ...existingSettings.providers,
                    ...nextProviders,
                },
                failedDeliveries,
                lastSuccessfulExportAt,
                deliveryLog: nextDeliveryLog,
                deliveryQueue: nextQueue,
                deadLetterLog: nextDeadLetterLog,
            }, {
                signingSecretByProvider: nextSigningSecretByProvider,
                authSecretByProvider,
            });
            await prisma.$transaction(async (tx) => {
                const currentOrganization = await tx.organization.findUnique({
                    where: { id: organization.id },
                    select: {
                        encryptedPrivateMetadata: true,
                    },
                });
                if (!currentOrganization) {
                    throw createOrgValidationError(
                        'Organization not found while committing integration queue worker state.',
                        'ORG_NOT_FOUND',
                        404
                    );
                }
                const currentMetadata = parseOrganizationPrivateMetadata(currentOrganization.encryptedPrivateMetadata);
                const currentLease = resolveIntegrationDeliveryWorkerLeaseFromMetadata(currentMetadata);
                if (!currentLease || currentLease.ownerId !== activeLease.ownerId || currentLease.token !== activeLease.token) {
                    throw createOrgValidationError(
                        'Integration delivery queue worker lease was lost before commit.',
                        'ORG_INTEGRATION_WORKER_LEASE_LOST',
                        409
                    );
                }
                const metadataWithNextState = {
                    ...currentMetadata,
                    integrationSettings: nextSettings,
                };
                if (Object.keys(nextSigningSecretByProvider).length > 0) {
                    metadataWithNextState.integrationSigningSecrets = nextSigningSecretByProvider;
                } else {
                    delete metadataWithNextState.integrationSigningSecrets;
                }
                const metadataWithRelease = setIntegrationDeliveryWorkerLeaseInMetadata({
                    ...metadataWithNextState,
                }, null);
                await tx.organization.update({
                    where: { id: organization.id },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(metadataWithRelease),
                            'organization_private_metadata'
                        ),
                    },
                });
                await logOrgActivity(tx, {
                    organizationId: organization.id,
                    actorMemberId: null,
                    actionType: 'integration_delivery_queue_autoprocessed',
                    targetType: 'organization_integration_settings',
                    targetId: organization.id,
                    metadata: {
                        mode,
                        processedCount: dueRows.length,
                        deliveredCount,
                        failedCount,
                        requeuedCount,
                        deadLetterCount,
                        queueDepth: Array.isArray(nextSettings.deliveryQueue) ? nextSettings.deliveryQueue.length : 0,
                        dueQueueCount: countDueIntegrationDeliveryQueue(nextSettings.deliveryQueue, Date.now()),
                        deadLetterDepth: Array.isArray(nextSettings.deadLetterLog) ? nextSettings.deadLetterLog.length : 0,
                        failedDeliveries: nextSettings.failedDeliveries,
                        providerHealth: buildIntegrationProviderObservability(nextSettings, Date.now()),
                        worker: true,
                        leaseOwnerId: activeLease.ownerId,
                        rotatedSigningProviders: Array.from(rotatedSigningProviders),
                    },
                });
            });
            leaseReleasedInCommit = true;
            summary.leaseReleased += 1;

            summary.processedOrganizations += 1;
            summary.processedEntries += dueRows.length;
            summary.deliveredCount += deliveredCount;
            summary.failedCount += failedCount;
            summary.requeuedCount += requeuedCount;
            summary.deadLetterCount += deadLetterCount;
        } catch (error) {
            if (String(error?.code || '') === 'ORG_INTEGRATION_WORKER_LEASE_LOST') {
                summary.leaseConflicts += 1;
            }
            summary.failedOrganizations += 1;
        } finally {
            if (activeLease && !leaseReleasedInCommit) {
                try {
                    const releaseResult = await releaseIntegrationDeliveryWorkerLease({
                        organizationId: organization.id,
                        leaseOwnerId: activeLease.ownerId,
                        leaseToken: activeLease.token,
                    });
                    if (releaseResult.released) {
                        summary.leaseReleased += 1;
                    } else if (
                        releaseResult.reason === 'lease_owner_mismatch'
                        || releaseResult.reason === 'lease_token_mismatch'
                    ) {
                        summary.leaseConflicts += 1;
                    } else if (
                        releaseResult.reason !== 'missing_lease'
                        && releaseResult.reason !== 'organization_not_found'
                    ) {
                        summary.leaseReleaseFailures += 1;
                    }
                } catch {
                    summary.leaseReleaseFailures += 1;
                }
            }
        }
    }

    return summary;
}

async function processDueVaultRotationJobs(options = {}) {
    const mode = String(options.mode || 'live').trim().toLowerCase() === 'simulate' ? 'simulate' : 'live';
    const workerId = sanitizeText(options.workerId, 120) || ORG_ROTATION_WORKER_INSTANCE_ID;
    const autoCommitWhenComplete = parseBoolean(options.autoCommitWhenComplete, true);
    const includeExpired = parseBoolean(options.includeExpired, false);
    const includeArchivedVaults = parseBoolean(options.includeArchivedVaults, false);
    const organizationLimit = clampInt(parsePositiveInt(options.organizationLimit, 25), 1, 250, 25);
    const perOrganizationVaultLimit = clampInt(parsePositiveInt(options.perOrganizationVaultLimit, 10), 1, 500, 10);
    const batchSize = clampInt(
        parsePositiveInt(options.batchSize, ORG_VAULT_ROTATION_EXECUTOR_DEFAULT_BATCH_SIZE),
        1,
        ORG_VAULT_ROTATION_EXECUTOR_MAX_BATCH_SIZE,
        ORG_VAULT_ROTATION_EXECUTOR_DEFAULT_BATCH_SIZE
    );
    const requestedProcessingDelayRaw = Number.parseInt(String(options.processingDelayMs ?? ''), 10);
    const processingDelayMs = Number.isFinite(requestedProcessingDelayRaw)
        ? clampInt(requestedProcessingDelayRaw, 0, 30000, 0)
        : 0;
    const requestedOrganizationIds = Array.isArray(options.organizationIds) ? options.organizationIds : [];
    const filteredOrganizationIds = [...new Set(
        requestedOrganizationIds
            .map((value) => sanitizeText(value, 120))
            .filter(Boolean)
    )].slice(0, organizationLimit);

    const summary = {
        mode,
        workerId,
        organizationLimit,
        perOrganizationVaultLimit,
        batchSize,
        autoCommitWhenComplete,
        scannedOrganizations: 0,
        eligibleOrganizations: 0,
        processedOrganizations: 0,
        candidateVaults: 0,
        processedVaults: 0,
        processedJobs: 0,
        processedItemCount: 0,
        rewrappedItemCount: 0,
        failedItemCount: 0,
        autoCommittedJobs: 0,
        expiredJobs: 0,
        skippedNoPending: 0,
        skippedNoWork: 0,
        failedOrganizations: 0,
        failedJobs: 0,
    };

    const where = filteredOrganizationIds.length > 0
        ? {
            id: {
                in: filteredOrganizationIds,
            },
        }
        : undefined;
    const organizations = await prisma.organization.findMany({
        ...(where ? { where } : {}),
        select: {
            id: true,
            encryptedPrivateMetadata: true,
            updatedAt: true,
        },
        orderBy: {
            createdAt: 'asc',
        },
        take: organizationLimit,
    });
    summary.scannedOrganizations = organizations.length;

    for (const organization of organizations) {
        try {
            const nowIso = new Date().toISOString();
            const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            const hierarchy = resolveOrganizationKeyHierarchyFromMetadata(metadata, {
                knownVaultIds: [],
                nowIso: toIsoDateOrEmpty(organization.updatedAt) || nowIso,
            });
            const vaultRows = Object.entries(toObjectOrEmpty(hierarchy.vaultKeys))
                .map(([vaultId, state]) => ({
                    vaultId: sanitizeText(vaultId, 120),
                    state: normalizeVaultKeyStateEntry(state, { nowIso }),
                }))
                .filter((entry) => entry.vaultId);
            const candidateVaults = vaultRows
                .filter((entry) => {
                    const state = entry.state || {};
                    const rotationJob = normalizeVaultRotationJobState(state.rotationJob, {
                        nowIso,
                        expectedKeyVersion: clampInt(state.keyVersion, 1, 1_000_000, 1) + 1,
                        expectedGrantVersion: clampInt(state.grantVersion, 1, 1_000_000, 1) + 1,
                        expectedAffectedItems: 0,
                    });
                    if (!rotationJob || rotationJob.status !== 'pending_commit') return false;
                    const expired = isVaultRotationJobExpired(rotationJob, nowIso);
                    if (expired && !includeExpired) return false;
                    if (String(state.status || '').toLowerCase() === 'archived' && !includeArchivedVaults) return false;
                    return true;
                })
                .slice(0, perOrganizationVaultLimit);
            if (candidateVaults.length < 1) {
                summary.skippedNoPending += 1;
                continue;
            }

            summary.eligibleOrganizations += 1;
            summary.candidateVaults += candidateVaults.length;
            let organizationProcessed = false;

            for (const candidate of candidateVaults) {
                const result = await prisma.$transaction(async (tx) => {
                    const orgState = await tx.organization.findUnique({
                        where: { id: organization.id },
                        select: {
                            encryptedPrivateMetadata: true,
                            updatedAt: true,
                        },
                    });
                    if (!orgState) {
                        return { status: 'missing_organization' };
                    }
                    const vault = await tx.organizationVault.findFirst({
                        where: {
                            id: candidate.vaultId,
                            organizationId: organization.id,
                            ...(includeArchivedVaults ? {} : { status: { not: 'archived' } }),
                            deletedAt: null,
                        },
                        select: {
                            id: true,
                            status: true,
                            createdAt: true,
                        },
                    });
                    if (!vault) {
                        return { status: 'missing_vault' };
                    }

                    const nowTxIso = new Date().toISOString();
                    const existingMetadata = parseOrganizationPrivateMetadata(orgState.encryptedPrivateMetadata);
                    const activeHierarchy = resolveOrganizationKeyHierarchyFromMetadata(existingMetadata, {
                        knownVaultIds: [vault.id],
                        nowIso: nowTxIso,
                    });
                    const existingVaultState = normalizeVaultKeyStateEntry(activeHierarchy.vaultKeys[vault.id], {
                        keyVersion: 1,
                        status: vault.status === 'archived' ? 'archived' : 'active',
                        createdAt: toIsoDateOrEmpty(vault.createdAt) || nowTxIso,
                        updatedAt: toIsoDateOrEmpty(orgState.updatedAt) || nowTxIso,
                        nowIso: nowTxIso,
                    });
                    const rotationJob = normalizeVaultRotationJobState(existingVaultState.rotationJob, {
                        nowIso: nowTxIso,
                        expectedKeyVersion: existingVaultState.keyVersion + 1,
                        expectedGrantVersion: existingVaultState.grantVersion + 1,
                        expectedAffectedItems: 0,
                    });
                    if (!rotationJob || rotationJob.status !== 'pending_commit') {
                        return { status: 'missing_pending_job' };
                    }
                    if (isVaultRotationJobExpired(rotationJob, nowTxIso)) {
                        if (!includeExpired) {
                            return { status: 'expired_job' };
                        }
                        return { status: 'expired_job' };
                    }

                    const activeItemCount = await tx.organizationItem.count({
                        where: {
                            organizationId: organization.id,
                            vaultId: vault.id,
                            deletedAt: null,
                        },
                    });
                    const baseJournal = normalizeVaultRotationProgressJournal(rotationJob.progressJournal, {
                        totalItems: Math.max(rotationJob.expectedAffectedItems, activeItemCount),
                        startedAt: rotationJob.startedAt,
                        updatedAt: nowTxIso,
                        nowIso: nowTxIso,
                    });
                    const startCursor = sanitizeText(baseJournal.lastCursor, 220);
                    const rows = await tx.organizationItem.findMany({
                        where: {
                            organizationId: organization.id,
                            vaultId: vault.id,
                            deletedAt: null,
                            ...(startCursor
                                ? {
                                    id: {
                                        gt: startCursor,
                                    },
                                }
                                : {}),
                        },
                        orderBy: {
                            id: 'asc',
                        },
                        take: batchSize,
                        select: {
                            id: true,
                        },
                    });

                    const processedItemCount = rows.length;
                    const rewrappedItemCount = processedItemCount;
                    const failedItemCount = 0;
                    const endCursor = processedItemCount > 0
                        ? sanitizeText(rows[rows.length - 1]?.id, 220)
                        : startCursor;
                    const computedTotalItems = Math.max(
                        baseJournal.totalItems,
                        activeItemCount,
                        baseJournal.processedItems + processedItemCount
                    );
                    const nextProcessedItems = clampInt(
                        baseJournal.processedItems + processedItemCount,
                        0,
                        5_000_000,
                        baseJournal.processedItems + processedItemCount
                    );
                    const nextRewrappedItems = clampInt(
                        Math.min(baseJournal.rewrappedItems + rewrappedItemCount, nextProcessedItems),
                        0,
                        5_000_000,
                        0
                    );
                    const nextFailedItems = clampInt(
                        Math.min(baseJournal.failedItems + failedItemCount, Math.max(nextProcessedItems - nextRewrappedItems, 0)),
                        0,
                        5_000_000,
                        0
                    );

                    let nextJournal = normalizeVaultRotationProgressJournal({
                        ...baseJournal,
                        totalItems: computedTotalItems,
                        processedItems: nextProcessedItems,
                        rewrappedItems: nextRewrappedItems,
                        failedItems: nextFailedItems,
                        lastCursor: endCursor,
                        updatedAt: nowTxIso,
                    }, {
                        totalItems: computedTotalItems,
                        startedAt: baseJournal.startedAt || rotationJob.startedAt,
                        updatedAt: nowTxIso,
                        lastCursor: endCursor,
                        nowIso: nowTxIso,
                    });
                    nextJournal = appendVaultRotationProgressCheckpoint(nextJournal, {
                        at: nowTxIso,
                        source: 'rotation_background_worker',
                        actorMemberId: '',
                        note: 'auto_executor_checkpoint',
                        checkpointDigest: sha256Base64UrlV3([
                            organization.id,
                            vault.id,
                            rotationJob.jobId,
                            workerId,
                            nowTxIso,
                            String(nextProcessedItems),
                        ].join(':')),
                        batchSize,
                        processedItems: nextJournal.processedItems,
                        rewrappedItems: nextJournal.rewrappedItems,
                        failedItems: nextJournal.failedItems,
                        startCursor,
                        endCursor,
                    });

                    let nextRotationJob = normalizeVaultRotationJobState({
                        ...rotationJob,
                        expectedAffectedItems: Math.max(rotationJob.expectedAffectedItems, nextJournal.totalItems),
                        progressJournal: nextJournal,
                        updatedAt: nowTxIso,
                    }, {
                        nowIso: nowTxIso,
                        expectedKeyVersion: rotationJob.expectedKeyVersion,
                        expectedGrantVersion: rotationJob.expectedGrantVersion,
                        expectedAffectedItems: Math.max(rotationJob.expectedAffectedItems, nextJournal.totalItems),
                    });
                    let nextVaultState = normalizeVaultKeyStateEntry({
                        ...existingVaultState,
                        status: vault.status === 'archived' ? 'archived' : 'rotating',
                        rotationJob: nextRotationJob,
                        updatedAt: nowTxIso,
                    }, { nowIso: nowTxIso });
                    let autoCommitted = false;
                    const progressSummary = summarizeVaultRotationProgressJournal(nextRotationJob.progressJournal);
                    if (autoCommitWhenComplete && progressSummary.pendingItems <= 0) {
                        autoCommitted = true;
                        const nextKeyVersion = Math.max(
                            clampInt(rotationJob.expectedKeyVersion, 1, 1_000_000, existingVaultState.keyVersion + 1),
                            clampInt(existingVaultState.keyVersion + 1, 1, 1_000_000, existingVaultState.keyVersion + 1)
                        );
                        const nextGrantVersion = Math.max(
                            clampInt(rotationJob.expectedGrantVersion, 1, 1_000_000, existingVaultState.grantVersion + 1),
                            clampInt(existingVaultState.grantVersion + 1, 1, 1_000_000, existingVaultState.grantVersion + 1)
                        );
                        let committedJournal = nextRotationJob.progressJournal;
                        committedJournal = appendVaultRotationProgressCheckpoint(committedJournal, {
                            at: nowTxIso,
                            source: 'rotation_background_worker_commit',
                            actorMemberId: '',
                            note: 'auto_executor_commit',
                            checkpointDigest: sha256Base64UrlV3([
                                organization.id,
                                vault.id,
                                rotationJob.jobId,
                                workerId,
                                nowTxIso,
                                'commit',
                            ].join(':')),
                            batchSize: 0,
                            processedItems: committedJournal.processedItems,
                            rewrappedItems: committedJournal.rewrappedItems,
                            failedItems: committedJournal.failedItems,
                            startCursor: sanitizeText(committedJournal.lastCursor, 220),
                            endCursor: sanitizeText(committedJournal.lastCursor, 220),
                        });
                        nextRotationJob = normalizeVaultRotationJobState({
                            ...nextRotationJob,
                            status: 'committed',
                            committedAt: nowTxIso,
                            committedByMemberId: '',
                            rotatedItemCount: committedJournal.rewrappedItems,
                            commitDigest: sha256Base64UrlV3([
                                organization.id,
                                vault.id,
                                rotationJob.jobId,
                                workerId,
                                nowTxIso,
                                'autocommit',
                            ].join(':')),
                            expectedAffectedItems: committedJournal.totalItems,
                            progressJournal: committedJournal,
                            updatedAt: nowTxIso,
                        }, {
                            nowIso: nowTxIso,
                            expectedKeyVersion: nextKeyVersion,
                            expectedGrantVersion: nextGrantVersion,
                            expectedAffectedItems: committedJournal.totalItems,
                        });
                        nextVaultState = normalizeVaultKeyStateEntry({
                            ...existingVaultState,
                            keyVersion: nextKeyVersion,
                            grantVersion: nextGrantVersion,
                            grantProvenanceDigest: sha256Base64UrlV3([
                                organization.id,
                                vault.id,
                                rotationJob.jobId,
                                workerId,
                                nowTxIso,
                                'grant',
                            ].join(':')),
                            grantProvenanceVersion: 3,
                            grantProvenanceIssuedAt: nowTxIso,
                            grantProvenanceMemberId: '',
                            grantProvenanceEnvelopeKind: ORG_GRANT_ENVELOPE_V3_KIND,
                            grantProvenanceGrantVersion: nextGrantVersion,
                            status: vault.status === 'archived' ? 'archived' : 'rotated',
                            lastRotatedAt: nowTxIso,
                            rotatedByMemberId: '',
                            rotationReason: 'background_worker_autocommit',
                            rotationRequiredAt: '',
                            rotationJob: nextRotationJob,
                            updatedAt: nowTxIso,
                        }, { nowIso: nowTxIso });
                    }

                    if (mode !== 'simulate') {
                        activeHierarchy.vaultKeys[vault.id] = nextVaultState;
                        activeHierarchy.updatedAt = nowTxIso;
                        const nextMetadata = upsertOrganizationKeyHierarchyInMetadata(existingMetadata, activeHierarchy);
                        await tx.organization.update({
                            where: { id: organization.id },
                            data: {
                                encryptedPrivateMetadata: protectAtRest(
                                    safeJsonString(nextMetadata),
                                    'organization_private_metadata'
                                ),
                            },
                        });
                        await logOrgActivity(tx, {
                            organizationId: organization.id,
                            actorMemberId: null,
                            actionType: autoCommitted
                                ? 'vault_key_rotation_autocommitted'
                                : 'vault_key_rotation_progress_checkpoint',
                            targetType: 'organization_vault',
                            targetId: vault.id,
                            metadata: {
                                jobId: rotationJob.jobId,
                                workerId,
                                mode,
                                batchSize,
                                processedItemCount,
                                rewrappedItemCount,
                                failedItemCount,
                                startCursor,
                                endCursor,
                                progress: summarizeVaultRotationProgressJournal(nextRotationJob.progressJournal),
                                autoCommitted,
                            },
                        });
                    }

                    return {
                        status: 'processed',
                        autoCommitted,
                        processedItemCount,
                        rewrappedItemCount,
                        failedItemCount,
                        progress: summarizeVaultRotationProgressJournal(nextRotationJob.progressJournal),
                    };
                });

                if (result?.status === 'missing_pending_job') {
                    summary.skippedNoPending += 1;
                    continue;
                }
                if (result?.status === 'expired_job') {
                    summary.expiredJobs += 1;
                    continue;
                }
                if (result?.status === 'missing_organization' || result?.status === 'missing_vault') {
                    summary.failedJobs += 1;
                    continue;
                }
                if (result?.status !== 'processed') {
                    summary.skippedNoWork += 1;
                    continue;
                }
                organizationProcessed = true;
                summary.processedVaults += 1;
                summary.processedJobs += 1;
                summary.processedItemCount += Number(result.processedItemCount || 0);
                summary.rewrappedItemCount += Number(result.rewrappedItemCount || 0);
                summary.failedItemCount += Number(result.failedItemCount || 0);
                if (result.autoCommitted) {
                    summary.autoCommittedJobs += 1;
                }

                if (processingDelayMs > 0) {
                    await waitMs(processingDelayMs);
                }
            }

            if (organizationProcessed) {
                summary.processedOrganizations += 1;
            }
        } catch (_error) {
            summary.failedOrganizations += 1;
        }
    }

    return summary;
}

module.exports = router;
module.exports.processDueIntegrationDeliveryQueues = processDueIntegrationDeliveryQueues;
module.exports.processDueVaultRotationJobs = processDueVaultRotationJobs;
