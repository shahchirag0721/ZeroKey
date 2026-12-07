const express = require('express');
const crypto = require('node:crypto');
const prisma = require('../prisma/client');
const authenticate = require('../middleware/auth');
const { requireOrganizationSession } = require('../middleware/organizationSession');
const auth = requireOrganizationSession(authenticate, prisma);
const { decryptAtRest, encryptAtRest } = require('../lib/security');
const { readLimitedResponseText } = require('../lib/responseBodyLimit');
const { parseOrganizationPrivateMetadata } = require('../org/privateMetadataStore');
const adminAccessResolver = require('../admin/adminAccessResolver');
const { requireAdminStepUp } = require('../admin/adminStepUp');
const {
    requireAdminEndpointPolicy,
    evaluateAdminEndpointPolicy,
} = require('../admin/adminPolicyService');
const { requireAdminBulkActionRateLimit } = require('../admin/adminBulkRateLimitService');
const adminSecretStore = require('../admin/adminSecretStore');
const adminDualControlStore = require('../admin/adminDualControlStore');
const adminPersonaStore = require('../admin/adminPersonaStore');
const adminIncidentService = require('../admin/adminIncidentService');
const adminAccessReviewService = require('../admin/adminAccessReviewService');
const { redactAdminSensitivePayload } = require('../admin/adminRedaction');
const adminAuditExportService = require('../admin/adminAuditExportService');
const adminBillingProviderAdapter = require('../admin/adminBillingProviderAdapter');
const adminBillingStore = require('../admin/adminBillingStore');
const adminBillingLifecycleService = require('../admin/adminBillingLifecycleService');
const {
    appendOrganizationAuditEvent,
    buildAuditChainPayload,
} = require('../org/v3/auditLedger');

const router = express.Router();

const ADMIN_DELEGATED_PERSONAS = new Set([
    'security_admin',
    'identity_admin',
    'helpdesk_admin',
    'auditor_admin',
    'billing_admin',
    'continuity_admin',
]);
const ADMIN_TAB_IDS = [
    'dashboard',
    'members-admin',
    'groups-admin',
    'policies',
    'approvals-exceptions',
    'identity-integrations',
    'audit-logs',
    'recovery-continuity',
    'billing',
    'integrations',
];
const ROLE_TAB_ACCESS = Object.freeze({
    owner: ADMIN_TAB_IDS,
    admin: ADMIN_TAB_IDS.filter((tabId) => tabId !== 'billing'),
    manager: ADMIN_TAB_IDS.filter((tabId) => tabId !== 'billing'),
    member: [],
    guest: [],
    auditor: [],
});
const PERSONA_TAB_ACCESS = Object.freeze({
    security_admin: ['dashboard', 'policies', 'approvals-exceptions', 'audit-logs', 'recovery-continuity', 'integrations'],
    identity_admin: ['dashboard', 'members-admin', 'groups-admin', 'identity-integrations'],
    helpdesk_admin: ['dashboard', 'members-admin', 'groups-admin'],
    auditor_admin: ['dashboard', 'approvals-exceptions', 'audit-logs', 'integrations'],
    billing_admin: ['dashboard', 'billing', 'audit-logs'],
    continuity_admin: ['dashboard', 'approvals-exceptions', 'recovery-continuity', 'audit-logs'],
});
const ROLE_ADMIN_CAPABILITY_MATRIX = Object.freeze({
    owner: new Set([
        'policy_read',
        'policy_write',
        'approval_read',
        'approval_write',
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
        'approval_read',
        'approval_write',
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
        'approval_read',
        'approval_write',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
    member: new Set(),
    guest: new Set(),
    auditor: new Set([
        'policy_read',
        'approval_read',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
});
const PERSONA_ADMIN_CAPABILITY_MATRIX = Object.freeze({
    security_admin: new Set([
        'policy_read',
        'policy_write',
        'approval_read',
        'approval_write',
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
        'approval_read',
        'identity_read',
        'integration_read',
        'audit_read',
        'continuity_read',
    ]),
    billing_admin: new Set([
        'audit_read',
    ]),
    continuity_admin: new Set([
        'approval_read',
        'approval_write',
        'audit_read',
        'continuity_read',
        'continuity_write',
    ]),
});
const ADMIN_PERSONA_METADATA_KEY = 'adminDelegatedPersonas';
const ADMIN_PERSONA_TEMPLATE_METADATA_KEY = 'adminDelegatedPersonaTemplates';
const ADMIN_BILLING_METADATA_KEY = 'adminBillingState';
const BILLING_PLAN_IDS = new Set(['starter', 'business', 'enterprise']);
const BILLING_SUBSCRIPTION_STATUSES = new Set(['trialing', 'active', 'past_due', 'canceled']);
const BILLING_CYCLES = new Set(['monthly', 'yearly']);
const BILLING_INVOICE_STATUSES = new Set(['draft', 'open', 'paid', 'void', 'uncollectible']);

const DEFAULT_PLAN_PRICING = Object.freeze({
    starter: 499,
    business: 999,
    enterprise: 1999,
});
const BILLING_RECONCILIATION_HISTORY_LIMIT = 30;
const BILLING_RECONCILIATION_STALE_WEBHOOK_WARNING_MINUTES = 240;
const BILLING_PROVIDER_SNAPSHOT_MAX_INVOICES = 200;
const ADMIN_SIEM_PROVIDER_KEYS = new Set([
    'splunk',
    'microsoftSentinel',
    'elastic',
    'datadog',
    'customWebhook',
    'auditExportApi',
]);
const ADMIN_SIEM_PROVIDER_ALIASES = Object.freeze({
    splunk: 'splunk',
    microsoftsentinel: 'microsoftSentinel',
    'microsoft-sentinel': 'microsoftSentinel',
    sentinel: 'microsoftSentinel',
    elastic: 'elastic',
    datadog: 'datadog',
    customwebhook: 'customWebhook',
    'custom-webhook': 'customWebhook',
    webhook: 'customWebhook',
    auditexportapi: 'auditExportApi',
    'audit-export-api': 'auditExportApi',
    'audit-export': 'auditExportApi',
});
const ADMIN_REPORT_COMPLIANCE_READ_ROLES = new Set(['owner', 'admin', 'manager', 'auditor']);
const ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPING_WRITE_ROLES = new Set(['owner', 'admin', 'manager']);
const ADMIN_REPORT_COMPLIANCE_REVIEW_WORKFLOW_WRITE_ROLES = new Set(['owner', 'admin']);
const ADMIN_REPORT_COMPLIANCE_ATTESTATION_DECISION_ROLES = new Set(['owner', 'admin', 'manager']);
const ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPING_FRAMEWORKS = new Set(['soc2', 'iso27001', 'hipaa', 'pci_dss', 'gdpr', 'custom']);
const ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPING_STATUSES = new Set(['draft', 'mapped', 'needs_review', 'approved', 'attested']);
const ADMIN_REPORT_COMPLIANCE_ATTESTATION_STATUSES = new Set(['pending_review', 'approved', 'rejected']);
const ADMIN_PERSONA_REASON_MIN_LENGTH = 8;
const ADMIN_PERSONA_ASSIGNMENT_MAX_EXPIRY_DAYS = Number(
    adminAccessResolver.ADMIN_PERSONA_ASSIGNMENT_MAX_EXPIRY_DAYS || 365
);
const ADMIN_SECRET_STORE_METADATA_KEY = adminSecretStore.ADMIN_SECRET_STORE_METADATA_KEY;
const ADMIN_SECRET_STORE_MAX_RECORDS = 200;
const ADMIN_INCIDENT_MAX_CASES = adminIncidentService.ADMIN_INCIDENT_MAX_CASES;
const ADMIN_DUAL_CONTROL_METADATA_KEY = 'adminDualControlApprovals';
const ADMIN_DUAL_CONTROL_REASON_MIN_LENGTH = 8;
const ADMIN_DUAL_CONTROL_MAX_RECORDS = 300;
const ADMIN_DUAL_CONTROL_DEFAULT_TTL_MINUTES = 30;
const ADMIN_DUAL_CONTROL_MAX_TTL_HOURS = 24 * 7;
const ADMIN_DUAL_CONTROL_ACTIONS = Object.freeze({
    DELEGATED_PERSONA_SECURITY_ASSIGNMENT: 'admin_delegated_persona_security_assignment',
    BILLING_PROVIDER_SYNC_IMPORT: 'admin_billing_provider_sync_import',
});
const ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS = new Set(Object.values(ADMIN_DUAL_CONTROL_ACTIONS));
const ADMIN_DUAL_CONTROL_ACTION_TABS = Object.freeze({
    [ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT]: 'members-admin',
    [ADMIN_DUAL_CONTROL_ACTIONS.BILLING_PROVIDER_SYNC_IMPORT]: 'billing',
});

function errorResponse(res, status, error, code, fields) {
    return res.status(status).json({ ...fields, error, code });
}

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function safeJsonParse(value) {
    const safe = String(value || '').trim();
    if (!safe) return null;
    try {
        return JSON.parse(safe);
    } catch {
        return null;
    }
}

function safeJsonString(value) {
    try {
        return JSON.stringify(value ?? {});
    } catch {
        return '{}';
    }
}

function sanitizeText(value, maxLength = 120) {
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

function normalizeAdminDualControlMode(value) {
    const safe = String(value || '').trim().toLowerCase();
    if (safe === 'off') return 'off';
    if (safe === 'enforce') return 'enforce';
    return 'monitor';
}

function getAdminDualControlMode() {
    return normalizeAdminDualControlMode(process.env.ADMIN_DUAL_CONTROL_MODE);
}

function isAdminDualControlEnforced() {
    return getAdminDualControlMode() === 'enforce';
}

function normalizeAdminDualControlAction(value) {
    const safe = sanitizeText(value, 120).toLowerCase();
    if (!ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS.has(safe)) return '';
    return safe;
}

function normalizeAdminDualControlStatus(value) {
    const safe = sanitizeText(value, 40).toLowerCase();
    if (safe === 'pending' || safe === 'approved' || safe === 'denied' || safe === 'consumed' || safe === 'expired') {
        return safe;
    }
    return 'pending';
}

function createAdminDualControlApprovalId() {
    return `adc_${crypto.randomBytes(12).toString('hex')}`;
}

function sha256Hex(value) {
    return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function createAdminDualControlSubjectDigest(action, subject) {
    const safeAction = normalizeAdminDualControlAction(action);
    if (!safeAction) return '';
    const encodedSubject = safeJsonString(toObjectOrEmpty(subject));
    return sha256Hex(`${safeAction}:${encodedSubject}`);
}

function buildAdminDualControlSubject(action, payload = {}) {
    const safeAction = normalizeAdminDualControlAction(action);
    const safePayload = toObjectOrEmpty(payload);
    if (safeAction === ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT) {
        return {
            targetMemberId: sanitizeText(safePayload.targetMemberId, 120),
            personas: normalizeDelegatedPersonaList(safePayload.personas || []).sort(),
        };
    }
    if (safeAction === ADMIN_DUAL_CONTROL_ACTIONS.BILLING_PROVIDER_SYNC_IMPORT) {
        return {
            organizationId: sanitizeText(safePayload.organizationId, 120),
        };
    }
    return {};
}

function normalizeAdminDualControlApprovalExpiresAt(value, nowMs = Date.now()) {
    if (value === null || value === undefined || String(value).trim() === '') {
        return new Date(nowMs + (ADMIN_DUAL_CONTROL_DEFAULT_TTL_MINUTES * 60 * 1000)).toISOString();
    }
    const iso = normalizeIsoDateOrEmpty(value);
    if (!iso) return null;
    const expiresAtMs = Date.parse(iso);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) return null;
    const maxMs = nowMs + (ADMIN_DUAL_CONTROL_MAX_TTL_HOURS * 60 * 60 * 1000);
    if (expiresAtMs > maxMs) return '__expiry_too_far__';
    return iso;
}

function normalizeAdminDualControlApprovalRecord(approvalId, value, nowIso = new Date().toISOString()) {
    const safeApprovalId = sanitizeText(approvalId || value?.id, 120);
    if (!safeApprovalId) return null;

    const payload = toObjectOrEmpty(value);
    const action = normalizeAdminDualControlAction(payload.action);
    if (!action) return null;
    const status = normalizeAdminDualControlStatus(payload.status);
    const requestedByMemberId = sanitizeText(payload.requestedByMemberId, 120);
    const requestedReason = sanitizeText(payload.requestedReason, 280);
    const createdAt = normalizeIsoDateOrEmpty(payload.createdAt) || nowIso;
    const expiresAt = normalizeIsoDateOrEmpty(payload.expiresAt);
    const approvedByMemberId = sanitizeText(payload.approvedByMemberId, 120);
    const approvedAt = normalizeIsoDateOrEmpty(payload.approvedAt);
    const deniedByMemberId = sanitizeText(payload.deniedByMemberId, 120);
    const deniedAt = normalizeIsoDateOrEmpty(payload.deniedAt);
    const deniedReason = sanitizeText(payload.deniedReason, 280);
    const consumedByMemberId = sanitizeText(payload.consumedByMemberId, 120);
    const consumedAt = normalizeIsoDateOrEmpty(payload.consumedAt);
    const targetType = sanitizeText(payload.targetType, 80);
    const targetId = sanitizeText(payload.targetId, 120);
    const subjectDigest = sanitizeText(payload.subjectDigest, 160);
    return {
        id: safeApprovalId,
        action,
        status,
        requestedByMemberId,
        requestedReason,
        createdAt,
        expiresAt,
        approvedByMemberId,
        approvedAt,
        deniedByMemberId,
        deniedAt,
        deniedReason,
        consumedByMemberId,
        consumedAt,
        targetType,
        targetId,
        subjectDigest,
    };
}

function resolveAdminDualControlApprovalsFromMetadata(metadata, options = {}) {
    const raw = toObjectOrEmpty(metadata?.[ADMIN_DUAL_CONTROL_METADATA_KEY]);
    const includeTerminal = Boolean(options.includeTerminal);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const approvals = {};
    for (const [approvalIdRaw, approvalValueRaw] of Object.entries(raw)) {
        const normalized = normalizeAdminDualControlApprovalRecord(approvalIdRaw, approvalValueRaw, nowIso);
        if (!normalized) continue;
        if (normalized.status === 'pending' && normalized.expiresAt) {
            const expiresAtMs = Date.parse(normalized.expiresAt);
            if (Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs) {
                normalized.status = 'expired';
            }
        }
        if (!includeTerminal) {
            if (normalized.status === 'consumed' || normalized.status === 'denied' || normalized.status === 'expired') {
                continue;
            }
        }
        approvals[normalized.id] = normalized;
    }
    return approvals;
}

function canWriteAdminApprovals(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('approval_write');
}

function canReadAdminApprovals(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('approval_read') || capabilities.includes('approval_write');
}

function canReadAdminSecrets(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('identity_read') || capabilities.includes('integration_read');
}

function canWriteAdminSecrets(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('identity_write') || capabilities.includes('integration_write');
}

function canReadAdminSiem(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('integration_read')
        || capabilities.includes('integration_write')
        || capabilities.includes('integration_ops');
}

function canWriteAdminSiem(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('integration_write') || capabilities.includes('integration_ops');
}

function canOperateAdminSiem(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('integration_ops');
}

function canReadAdminIdentity(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('identity_read') || capabilities.includes('identity_write');
}

function canWriteAdminIdentity(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('identity_write');
}

function canReadAdminPolicies(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('policy_read') || capabilities.includes('policy_write');
}

function canWriteAdminPolicies(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('policy_write');
}

function canReadAdminReports(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('audit_read') || capabilities.includes('policy_read') || capabilities.includes('policy_write');
}

function canWriteAdminReportAutomation(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('policy_write');
}

function canGenerateAdminReports(membership) {
    return canReadAdminReports(membership);
}

function hasAdminReportReadTab(membership) {
    const allowedTabs = Array.isArray(membership?.allowedTabs) ? membership.allowedTabs : [];
    return allowedTabs.includes('audit-logs') || allowedTabs.includes('policies');
}

function hasAdminPolicyTab(membership) {
    const allowedTabs = Array.isArray(membership?.allowedTabs) ? membership.allowedTabs : [];
    return allowedTabs.includes('policies');
}

function hasAdminComplianceRole(membership, allowedRoles) {
    const safeRole = normalizeRole(membership?.role);
    return allowedRoles.has(safeRole);
}

function canReadAdminReportCompliance(membership) {
    return hasAdminReportReadTab(membership)
        && canReadAdminReports(membership)
        && hasAdminComplianceRole(membership, ADMIN_REPORT_COMPLIANCE_READ_ROLES);
}

function canWriteAdminReportComplianceControlMappings(membership) {
    return hasAdminPolicyTab(membership)
        && canWriteAdminReportAutomation(membership)
        && hasAdminComplianceRole(membership, ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPING_WRITE_ROLES);
}

function canWriteAdminReportComplianceReviewWorkflow(membership) {
    return hasAdminPolicyTab(membership)
        && canWriteAdminReportAutomation(membership)
        && hasAdminComplianceRole(membership, ADMIN_REPORT_COMPLIANCE_REVIEW_WORKFLOW_WRITE_ROLES);
}

function canCreateAdminReportComplianceAttestation(membership) {
    return hasAdminReportReadTab(membership)
        && canGenerateAdminReports(membership)
        && hasAdminComplianceRole(membership, ADMIN_REPORT_COMPLIANCE_READ_ROLES);
}

function canDecideAdminReportComplianceAttestation(membership) {
    return hasAdminReportReadTab(membership)
        && canGenerateAdminReports(membership)
        && hasAdminComplianceRole(membership, ADMIN_REPORT_COMPLIANCE_ATTESTATION_DECISION_ROLES);
}

function normalizeAdminComplianceControlMappingFramework(value) {
    const safe = sanitizeText(value, 40).toLowerCase();
    return ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPING_FRAMEWORKS.has(safe) ? safe : '';
}

function normalizeAdminComplianceControlMappingStatus(value) {
    const safe = sanitizeText(value, 40).toLowerCase();
    return ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPING_STATUSES.has(safe) ? safe : '';
}

function normalizeAdminComplianceAttestationStatus(value) {
    const safe = sanitizeText(value, 40).toLowerCase();
    return ADMIN_REPORT_COMPLIANCE_ATTESTATION_STATUSES.has(safe) ? safe : '';
}

function normalizeAdminComplianceReportType(value) {
    return sanitizeText(value, 80).toLowerCase();
}

function normalizeAdminComplianceSearch(value) {
    return sanitizeText(value, 160).toLowerCase();
}

function matchesAdminComplianceSearch(entry, fields, query) {
    const needle = normalizeAdminComplianceSearch(query);
    if (!needle) return true;
    const haystack = fields
        .flatMap((field) => {
            const value = entry?.[field];
            if (Array.isArray(value)) return value;
            return [value];
        })
        .map((value) => String(value || '').toLowerCase())
        .join(' ');
    return haystack.includes(needle);
}

function filterAdminComplianceControlMappings(controlMappings, filters = {}) {
    const framework = normalizeAdminComplianceControlMappingFramework(filters.framework);
    const status = normalizeAdminComplianceControlMappingStatus(filters.status);
    const reportType = normalizeAdminComplianceReportType(filters.reportType);
    const query = normalizeAdminComplianceSearch(filters.query || filters.q);
    const limit = clampInt(filters.limit, 1, 400, 100);
    const rows = Array.isArray(controlMappings) ? controlMappings : [];
    const filtered = rows.filter((entry) => {
        if (framework && String(entry?.framework || '').toLowerCase() !== framework) return false;
        if (status && String(entry?.status || '').toLowerCase() !== status) return false;
        if (reportType) {
            const reportTypes = Array.isArray(entry?.reportTypes) ? entry.reportTypes : [];
            if (!reportTypes.map((item) => String(item || '').toLowerCase()).includes(reportType)) return false;
        }
        return matchesAdminComplianceSearch(entry, [
            'id',
            'framework',
            'controlId',
            'controlTitle',
            'description',
            'ownerRole',
            'tags',
            'linkedEvidencePackIds',
        ], query);
    });
    return {
        rows: filtered.slice(0, limit),
        total: filtered.length,
        filters: {
            framework,
            status,
            reportType,
            query,
            limit,
        },
    };
}

function filterAdminComplianceAttestations(attestations, filters = {}) {
    const status = normalizeAdminComplianceAttestationStatus(filters.status);
    const framework = normalizeAdminComplianceControlMappingFramework(filters.framework);
    const reportType = normalizeAdminComplianceReportType(filters.reportType);
    const mappingId = sanitizeText(filters.mappingId, 120);
    const controlId = sanitizeText(filters.controlId, 120);
    const evidencePackId = sanitizeText(filters.evidencePackId, 120);
    const query = normalizeAdminComplianceSearch(filters.query || filters.q);
    const limit = clampInt(filters.limit, 1, 300, 100);
    const rows = Array.isArray(attestations) ? attestations : [];
    const filtered = rows.filter((entry) => {
        if (status && String(entry?.status || '').toLowerCase() !== status) return false;
        if (framework && String(entry?.framework || '').toLowerCase() !== framework) return false;
        if (reportType && String(entry?.reportType || '').toLowerCase() !== reportType) return false;
        if (mappingId && String(entry?.mappingId || '') !== mappingId) return false;
        if (controlId && String(entry?.controlId || '') !== controlId) return false;
        if (evidencePackId && String(entry?.evidencePackId || '') !== evidencePackId) return false;
        return matchesAdminComplianceSearch(entry, [
            'id',
            'mappingId',
            'framework',
            'controlId',
            'controlTitle',
            'reportType',
            'summary',
            'status',
            'evidencePackId',
            'decisionReason',
        ], query);
    });
    return {
        rows: filtered.slice(0, limit),
        total: filtered.length,
        filters: {
            status,
            framework,
            reportType,
            mappingId,
            controlId,
            evidencePackId,
            query,
            limit,
        },
    };
}

function canReadAdminContinuity(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('continuity_read');
}

function canWriteAdminContinuity(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('continuity_write');
}

function canReadAdminIncidents(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('audit_read') || capabilities.includes('continuity_read');
}

function canWriteAdminIncidents(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    return capabilities.includes('continuity_write') || capabilities.includes('policy_write');
}

function canReadAdminAccessReviews(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    const allowedTabs = Array.isArray(membership?.allowedTabs) ? membership.allowedTabs : [];
    const hasTab = allowedTabs.includes('members-admin')
        || allowedTabs.includes('policies')
        || allowedTabs.includes('audit-logs');
    return hasTab && (
        capabilities.includes('identity_read')
        || capabilities.includes('identity_write')
        || capabilities.includes('policy_read')
        || capabilities.includes('policy_write')
        || capabilities.includes('audit_read')
    );
}

function canWriteAdminAccessReviews(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    const allowedTabs = Array.isArray(membership?.allowedTabs) ? membership.allowedTabs : [];
    const hasTab = allowedTabs.includes('members-admin') || allowedTabs.includes('policies');
    return hasTab && (
        capabilities.includes('identity_write')
        || capabilities.includes('policy_write')
    );
}

function canSubmitAdminAccessReviewDecision(membership, review) {
    if (canWriteAdminAccessReviews(membership)) return true;
    const reviewerIds = Array.isArray(review?.reviewerMemberIds) ? review.reviewerMemberIds : [];
    return reviewerIds.includes(sanitizeText(membership?.memberId, 120));
}

function normalizeAdminAccessReviewMemberIdList(value) {
    const rows = Array.isArray(value) ? value : [value];
    return Array.from(new Set(
        rows
            .map((entry) => sanitizeText(entry, 120))
            .filter(Boolean)
    )).slice(0, 50);
}

async function findMissingActiveAccessReviewMemberIds(organizationId, memberIds) {
    const safeMemberIds = normalizeAdminAccessReviewMemberIdList(memberIds);
    if (safeMemberIds.length < 1) return [];
    const activeRows = await prisma.organizationMember.findMany({
        where: {
            organizationId,
            id: {
                in: safeMemberIds,
            },
            status: 'active',
        },
        select: {
            id: true,
        },
    });
    const activeIds = new Set(activeRows.map((row) => row.id));
    return safeMemberIds.filter((memberId) => !activeIds.has(memberId));
}

function buildAdminAccessReviewRiskFlags(member, assignment, nowMs = Date.now()) {
    const flags = [];
    const role = normalizeRole(member?.role);
    if (role === 'owner' || role === 'admin') flags.push('privileged_role');
    const personas = normalizeDelegatedPersonaList(assignment?.personas || []);
    if (personas.includes('security_admin') || personas.includes('continuity_admin')) {
        flags.push('critical_persona');
    }
    const expiresAt = normalizeIsoDateOrEmpty(assignment?.expiresAt);
    if (expiresAt) {
        const expiresAtMs = Date.parse(expiresAt);
        if (Number.isFinite(expiresAtMs)) {
            if (expiresAtMs <= nowMs) {
                flags.push('expired_persona');
            } else if (expiresAtMs <= nowMs + (14 * 24 * 60 * 60 * 1000)) {
                flags.push('expiring_persona');
            }
        }
    }
    const lastActiveAt = normalizeIsoDateOrEmpty(member?.lastActiveAt);
    const joinedAt = normalizeIsoDateOrEmpty(member?.joinedAt);
    const activityAnchorMs = lastActiveAt ? Date.parse(lastActiveAt) : Date.parse(joinedAt || member?.createdAt || '');
    if (Number.isFinite(activityAnchorMs) && (nowMs - activityAnchorMs) > (45 * 24 * 60 * 60 * 1000)) {
        flags.push('stale_member');
    }
    return Array.from(new Set(flags));
}

async function buildAdminAccessReviewSnapshot(organizationId, metadata) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return [];
    const [members, assignmentRecords] = await Promise.all([
        prisma.organizationMember.findMany({
            where: {
                organizationId: orgId,
                status: 'active',
            },
            orderBy: [
                { role: 'asc' },
                { createdAt: 'asc' },
            ],
            take: adminAccessReviewService.ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES,
            select: {
                id: true,
                role: true,
                status: true,
                joinedAt: true,
                lastActiveAt: true,
                createdAt: true,
            },
        }),
        resolveDelegatedPersonaAssignmentRecordsForOrganization(orgId, metadata, {
            includeExpired: true,
            limit: adminAccessReviewService.ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES,
        }),
    ]);
    const nowMs = Date.now();
    return members.map((member) => {
        const assignment = assignmentRecords[member.id] || {};
        const delegatedPersonas = normalizeDelegatedPersonaList(assignment?.personas || []);
        const accessContext = resolveEffectiveAdminAccessContext(member.role, delegatedPersonas);
        return {
            memberId: member.id,
            role: normalizeRole(member.role),
            status: String(member.status || 'active').toLowerCase(),
            joinedAt: member.joinedAt ? member.joinedAt.toISOString() : '',
            lastActiveAt: member.lastActiveAt ? member.lastActiveAt.toISOString() : '',
            delegatedPersonas,
            personaAssignedAt: normalizeIsoDateOrEmpty(assignment?.assignedAt),
            personaExpiresAt: normalizeIsoDateOrEmpty(assignment?.expiresAt),
            personaAssignedByMemberId: sanitizeText(assignment?.assignedByMemberId, 120),
            personaReason: sanitizeText(assignment?.reason, 280),
            allowedTabs: accessContext.allowedTabs,
            adminCapabilities: accessContext.adminCapabilities,
            riskFlags: buildAdminAccessReviewRiskFlags(member, assignment, nowMs),
        };
    });
}

function normalizeAdminIncidentMemberIdList(value) {
    const rows = Array.isArray(value) ? value : [value];
    return Array.from(new Set(
        rows
            .map((entry) => sanitizeText(entry, 120))
            .filter(Boolean)
    )).slice(0, 50);
}

async function findMissingActiveIncidentMemberIds(organizationId, memberIds) {
    const safeMemberIds = normalizeAdminIncidentMemberIdList(memberIds);
    if (safeMemberIds.length < 1) return [];
    const activeRows = await prisma.organizationMember.findMany({
        where: {
            organizationId,
            id: {
                in: safeMemberIds,
            },
            status: 'active',
        },
        select: {
            id: true,
        },
    });
    const activeIds = new Set(activeRows.map((row) => row.id));
    return safeMemberIds.filter((memberId) => !activeIds.has(memberId));
}

function normalizeAdminSiemProviderKey(value) {
    const safe = sanitizeText(value, 80).toLowerCase();
    if (!safe) return '';
    return ADMIN_SIEM_PROVIDER_ALIASES[safe] || '';
}

function canReadAdminAuditLogs(membership) {
    const capabilities = Array.isArray(membership?.adminCapabilities) ? membership.adminCapabilities : [];
    const allowedTabs = Array.isArray(membership?.allowedTabs) ? membership.allowedTabs : [];
    return capabilities.includes('audit_read') && allowedTabs.includes('audit-logs');
}

function resolveInternalApiBaseUrl(req) {
    const explicit = String(process.env.ADMIN_INTERNAL_ORG_API_BASE_URL || '').trim();
    if (explicit) {
        try {
            const url = new URL(explicit);
            const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
            return loopback && ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
                && url.pathname === '/' && !url.search && !url.hash ? url.origin : '';
        } catch {
            return '';
        }
    }
    const localPort = Number(req?.socket?.localPort || 0);
    if (Number.isFinite(localPort) && localPort > 0) {
        return `http://127.0.0.1:${localPort}`;
    }
    return '';
}

function setProxyForwardHeader(headers, key, value, maxLength = 8192) {
    const safeValue = sanitizeText(value, maxLength);
    if (!safeValue) return;
    headers[key] = safeValue;
}

async function parseProxyResponseBody(response) {
    const rawBody = await readLimitedResponseText(response, 8 * 1024 * 1024);
    return JSON.parse(rawBody || '{}');
}

async function proxyOrgIntegrationsApiRequest(req, options = {}) {
    const organizationId = sanitizeText(options.organizationId, 120);
    const method = sanitizeText(options.method, 12).toUpperCase() || 'GET';
    const safePath = sanitizeText(options.path, 512);
    const safeBasePathRaw = sanitizeText(options.basePath, 512) || '/settings/integrations';
    const safeBasePath = safeBasePathRaw.startsWith('/') ? safeBasePathRaw : `/${safeBasePathRaw}`;
    const hasBody = options.body !== undefined;
    if (!organizationId) {
        return {
            ok: false,
            status: 400,
            body: {
                error: 'Organization id is required.',
                code: 'ADMIN_ORG_ID_REQUIRED',
            },
        };
    }

    const baseUrl = resolveInternalApiBaseUrl(req);
    if (!baseUrl) {
        return {
            ok: false,
            status: 502,
            body: {
                error: 'Organization integration service is unavailable.',
                code: 'ADMIN_SIEM_PROXY_FAILED',
            },
        };
    }
    const targetUrl = `${baseUrl}/api/orgs/${encodeURIComponent(organizationId)}${safeBasePath}${safePath}`;
    const headers = {
        Accept: 'application/json',
    };
    setProxyForwardHeader(headers, 'Cookie', req?.headers?.cookie, 8192);
    setProxyForwardHeader(headers, 'x-device-id', req?.headers?.['x-device-id'], 256);
    setProxyForwardHeader(headers, 'x-csrf-token', req?.headers?.['x-csrf-token'], 1024);
    if (hasBody) {
        headers['Content-Type'] = 'application/json';
    }

    try {
        const upstream = await fetch(targetUrl, {
            method,
            headers,
            body: hasBody ? safeJsonString(options.body) : undefined,
            redirect: 'error',
            signal: AbortSignal.timeout(15_000),
        });
        const body = await parseProxyResponseBody(upstream);
        return {
            ok: upstream.ok,
            status: upstream.status,
            body,
        };
    } catch (_error) {
        return {
            ok: false,
            status: 502,
            body: {
                error: 'Unable to reach organization integration service.',
                code: 'ADMIN_SIEM_PROXY_FAILED',
            },
        };
    }
}

function parseAuditMetadataJson(value) {
    const parsed = safeJsonParse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
    }
    return {};
}

function toAdminAuditLogResponse(row) {
    const metadata = parseAuditMetadataJson(row?.metadataJson);
    const chain = toObjectOrEmpty(metadata.auditChain);
    return {
        id: sanitizeText(row?.id, 120),
        actionType: sanitizeText(row?.actionType, 120),
        targetType: sanitizeText(row?.targetType, 120),
        targetId: sanitizeText(row?.targetId, 120),
        actorMemberId: sanitizeText(row?.actorMemberId, 120),
        actorRole: sanitizeText(row?.actorMember?.role, 40).toLowerCase(),
        createdAt: row?.createdAt instanceof Date
            ? row.createdAt.toISOString()
            : normalizeIsoDateOrEmpty(row?.createdAt),
        metadata,
        auditChain: {
            v: Number(chain.v || 0),
            previousChainHash: sanitizeText(chain.previousChainHash, 400),
            eventHash: sanitizeText(chain.eventHash, 400),
            chainHash: sanitizeText(chain.chainHash, 400),
        },
    };
}

function toAdminIncidentSiemCorrelationEventResponse(row) {
    const metadata = parseAuditMetadataJson(row?.metadataJson);
    const chain = toObjectOrEmpty(metadata.auditChain);
    const siemEvent = toObjectOrEmpty(metadata.siemEvent);
    const incidentCorrelation = toObjectOrEmpty(metadata.incidentCorrelation);
    return {
        id: sanitizeText(row?.id, 120),
        actionType: sanitizeText(row?.actionType, 120),
        targetType: sanitizeText(row?.targetType, 120),
        targetId: sanitizeText(row?.targetId, 120),
        actorMemberId: sanitizeText(row?.actorMemberId, 120),
        createdAt: row?.createdAt instanceof Date
            ? row.createdAt.toISOString()
            : normalizeIsoDateOrEmpty(row?.createdAt),
        incidentCorrelation: {
            v: Number(incidentCorrelation.v || 0),
            correlationId: sanitizeText(incidentCorrelation.correlationId, 160),
            incidentId: sanitizeText(incidentCorrelation.incidentId, 120),
            eventType: sanitizeText(incidentCorrelation.eventType, 80),
            status: sanitizeText(incidentCorrelation.status, 40),
            severity: sanitizeText(incidentCorrelation.severity, 40),
            category: sanitizeText(incidentCorrelation.category, 80),
            ownerMemberId: sanitizeText(incidentCorrelation.ownerMemberId, 120),
            responderCount: clampInt(incidentCorrelation.responderCount, 0, 100000, 0),
        },
        siemEvent: {
            v: Number(siemEvent.v || 0),
            mode: sanitizeText(siemEvent.mode, 40),
            sequence: clampInt(siemEvent.sequence, 0, 2147483647, 0),
            previousEventDigest: sanitizeText(siemEvent.previousEventDigest, 400),
            payloadDigest: sanitizeText(siemEvent.payloadDigest, 400),
            eventDigest: sanitizeText(siemEvent.eventDigest, 400),
            signatureApplied: Boolean(siemEvent.signatureApplied),
            signatureAlgorithm: sanitizeText(siemEvent.signatureAlgorithm, 80),
            signatureKeyId: sanitizeText(siemEvent.signatureKeyId, 120),
            signature: sanitizeText(siemEvent.signature, 4096),
            signedAt: sanitizeText(siemEvent.signedAt, 80),
        },
        auditChain: {
            v: Number(chain.v || 0),
            previousChainHash: sanitizeText(chain.previousChainHash, 400),
            eventHash: sanitizeText(chain.eventHash, 400),
            chainHash: sanitizeText(chain.chainHash, 400),
        },
    };
}

function resolveAuditDateRangeFilters(input = {}) {
    const from = normalizeIsoDateOrEmpty(input.from);
    const to = normalizeIsoDateOrEmpty(input.to);
    const where = {};
    if (from || to) {
        where.createdAt = {};
        if (from) where.createdAt.gte = new Date(from);
        if (to) where.createdAt.lte = new Date(to);
    }
    return {
        from,
        to,
        where,
    };
}

function buildAdminAuditExportIntegritySummary(exportRows = []) {
    const rows = Array.isArray(exportRows) ? exportRows : [];
    let previousChainHash = '';
    let verifiedCount = 0;
    let mismatchCount = 0;
    const mismatches = [];

    for (const row of rows) {
        const metadata = toObjectOrEmpty(row?.metadata);
        const metadataForHash = {
            ...metadata,
        };
        delete metadataForHash.auditChain;
        const expected = buildAuditChainPayload({
            organizationId: row.organizationId,
            actorMemberId: row.actorMemberId || null,
            actionType: row.actionType,
            targetType: row.targetType || null,
            targetId: row.targetId || null,
            metadata: metadataForHash,
            previousChainHash,
        });
        const chain = toObjectOrEmpty(metadata.auditChain);
        const actualEventHash = sanitizeText(chain.eventHash, 400);
        const actualChainHash = sanitizeText(chain.chainHash, 400);
        const actualPreviousChainHash = sanitizeText(chain.previousChainHash, 400);
        const valid = Number(chain.v || 0) === 1
            && actualPreviousChainHash === String(expected.previousChainHash || '')
            && actualEventHash === String(expected.eventHash || '')
            && actualChainHash === String(expected.chainHash || '');
        if (valid) {
            verifiedCount += 1;
        } else {
            mismatchCount += 1;
            if (mismatches.length < 25) {
                mismatches.push({
                    id: sanitizeText(row.id, 120),
                    reason: 'audit_chain_mismatch',
                    expectedPreviousChainHash: String(expected.previousChainHash || ''),
                    expectedEventHash: String(expected.eventHash || ''),
                    expectedChainHash: String(expected.chainHash || ''),
                    actualPreviousChainHash,
                    actualEventHash,
                    actualChainHash,
                });
            }
        }
        if (actualChainHash) {
            previousChainHash = actualChainHash;
        } else if (String(expected.chainHash || '')) {
            previousChainHash = String(expected.chainHash || '');
        }
    }

    return {
        checkedCount: rows.length,
        verifiedCount,
        mismatchCount,
        chainValid: mismatchCount === 0,
        lastChainHash: previousChainHash,
        mismatches,
    };
}

function toAdminDualControlApprovalResponse(record) {
    const safe = toObjectOrEmpty(record);
    return {
        id: sanitizeText(safe.id, 120),
        action: normalizeAdminDualControlAction(safe.action),
        status: normalizeAdminDualControlStatus(safe.status),
        targetType: sanitizeText(safe.targetType, 80),
        targetId: sanitizeText(safe.targetId, 120),
        requestedByMemberId: sanitizeText(safe.requestedByMemberId, 120),
        requestedReason: sanitizeText(safe.requestedReason, 280),
        createdAt: normalizeIsoDateOrEmpty(safe.createdAt),
        expiresAt: normalizeIsoDateOrEmpty(safe.expiresAt),
        approvedByMemberId: sanitizeText(safe.approvedByMemberId, 120),
        approvedAt: normalizeIsoDateOrEmpty(safe.approvedAt),
        deniedByMemberId: sanitizeText(safe.deniedByMemberId, 120),
        deniedAt: normalizeIsoDateOrEmpty(safe.deniedAt),
        deniedReason: sanitizeText(safe.deniedReason, 280),
        consumedByMemberId: sanitizeText(safe.consumedByMemberId, 120),
        consumedAt: normalizeIsoDateOrEmpty(safe.consumedAt),
    };
}

function resolveAdminDualControlApprovalIdFromRequest(req) {
    return sanitizeText(
        req.body?.approvalId
        || req.headers?.['x-admin-approval-id']
        || req.headers?.['x-dual-control-approval-id'],
        120
    );
}

function requiresDualControlForDelegatedPersonaUpdate(personas) {
    const safePersonas = normalizeDelegatedPersonaList(personas);
    return safePersonas.includes('security_admin');
}

function normalizeCurrencyCode(value) {
    const safe = String(value || '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(safe)) return 'USD';
    return safe;
}

function normalizeBillingPlanId(value, fallback = 'business') {
    const safe = String(value || '').trim().toLowerCase();
    if (!BILLING_PLAN_IDS.has(safe)) return fallback;
    return safe;
}

function normalizeBillingSubscriptionStatus(value, fallback = 'active') {
    const safe = String(value || '').trim().toLowerCase();
    if (!BILLING_SUBSCRIPTION_STATUSES.has(safe)) return fallback;
    return safe;
}

function normalizeBillingCycle(value, fallback = 'monthly') {
    const safe = String(value || '').trim().toLowerCase();
    if (!BILLING_CYCLES.has(safe)) return fallback;
    return safe;
}

function normalizeBillingInvoiceStatus(value, fallback = 'open') {
    const safe = String(value || '').trim().toLowerCase();
    if (!BILLING_INVOICE_STATUSES.has(safe)) return fallback;
    return safe;
}

function defaultUnitAmountCentsForPlan(planId) {
    return clampInt(DEFAULT_PLAN_PRICING[normalizeBillingPlanId(planId, 'business')] || 999, 100, 1000000, 999);
}

function createBillingInvoiceNumber(invoiceCount) {
    const safeIndex = Math.max(1, Number(invoiceCount || 0));
    return `ZK-INV-${safeIndex.toString().padStart(5, '0')}`;
}

function sanitizeBillingLineItems(value) {
    const rows = Array.isArray(value) ? value : [];
    return rows
        .map((row, index) => {
            const payload = toObjectOrEmpty(row);
            const quantity = clampInt(payload.quantity, 1, 100000, 1);
            const unitAmountCents = clampInt(payload.unitAmountCents, 0, 100000000, 0);
            return {
                id: sanitizeText(payload.id, 120) || `line_${index + 1}`,
                label: sanitizeText(payload.label, 160) || 'Billing line item',
                quantity,
                unitAmountCents,
                totalAmountCents: clampInt(
                    payload.totalAmountCents,
                    0,
                    100000000,
                    quantity * unitAmountCents
                ),
            };
        })
        .slice(0, 100);
}

function sanitizeBillingPaymentMethods(value) {
    const rows = Array.isArray(value) ? value : [];
    return rows
        .map((row, index) => {
            const payload = toObjectOrEmpty(row);
            const brand = sanitizeText(payload.brand, 40).toLowerCase();
            const status = sanitizeText(payload.status, 20).toLowerCase();
            return {
                id: sanitizeText(payload.id, 120) || `pm_${index + 1}`,
                brand: brand || 'card',
                last4: sanitizeText(payload.last4, 4).replace(/[^0-9]/g, '').slice(-4),
                expMonth: clampInt(payload.expMonth, 1, 12, 12),
                expYear: clampInt(payload.expYear, 2024, 2100, new Date().getFullYear() + 1),
                isDefault: Boolean(payload.isDefault),
                status: status || 'active',
            };
        })
        .slice(0, 25);
}

function sanitizeBillingWebhookEvents(value) {
    const rows = Array.isArray(value) ? value : [];
    return rows
        .map((row, index) => {
            const payload = toObjectOrEmpty(row);
            return {
                eventId: sanitizeText(payload.eventId, 180) || `evt_${index + 1}`,
                eventType: sanitizeText(payload.eventType, 60).toLowerCase(),
                invoiceId: sanitizeText(payload.invoiceId, 120),
                processedAt: normalizeIsoDateOrEmpty(payload.processedAt),
                result: sanitizeText(payload.result, 40).toLowerCase() || 'applied',
                provider: sanitizeText(payload.provider, 80).toLowerCase(),
                payloadDigest: sanitizeText(payload.payloadDigest, 180),
            };
        })
        .filter((entry) => Boolean(entry.eventId))
        .slice(0, 250);
}

function sanitizeBillingReconciliationHistory(value) {
    const rows = Array.isArray(value) ? value : [];
    return rows
        .map((row, index) => {
            const payload = toObjectOrEmpty(row);
            const findings = Array.isArray(payload.findings) ? payload.findings : [];
            return {
                runId: sanitizeText(payload.runId, 120) || `run_${index + 1}`,
                mode: sanitizeText(payload.mode, 20).toLowerCase() || 'preview',
                status: sanitizeText(payload.status, 20).toLowerCase() || 'healthy',
                generatedAt: normalizeIsoDateOrEmpty(payload.generatedAt) || new Date().toISOString(),
                seatLimit: clampInt(payload.seatLimit, 1, 100000, 25),
                occupiedSeats: clampInt(payload.occupiedSeats, 0, 100000, 0),
                overdueInvoices: clampInt(payload.overdueInvoices, 0, 100000, 0),
                staleWebhook: Boolean(payload.staleWebhook),
                autoActions: Array.isArray(payload.autoActions)
                    ? payload.autoActions
                        .map((action) => sanitizeText(action, 120))
                        .filter(Boolean)
                        .slice(0, 50)
                    : [],
                findings: findings
                    .map((finding) => {
                        const item = toObjectOrEmpty(finding);
                        return {
                            id: sanitizeText(item.id, 80),
                            severity: sanitizeText(item.severity, 20).toLowerCase() || 'info',
                            message: sanitizeText(item.message, 260),
                            autoFixable: Boolean(item.autoFixable),
                        };
                    })
                    .filter((entry) => Boolean(entry.id)),
            };
        })
        .slice(0, BILLING_RECONCILIATION_HISTORY_LIMIT);
}

function sanitizeBillingInvoiceEntry(value, index = 0) {
    const payload = toObjectOrEmpty(value);
    const amountDueCents = clampInt(payload.amountDueCents, 0, 100000000, 0);
    const status = normalizeBillingInvoiceStatus(payload.status, 'open');
    const amountPaidCents = status === 'paid'
        ? amountDueCents
        : clampInt(payload.amountPaidCents, 0, amountDueCents, 0);
    const issuedAt = normalizeIsoDateOrEmpty(payload.issuedAt) || new Date().toISOString();
    const dueAt = normalizeIsoDateOrEmpty(payload.dueAt);
    const paidAt = status === 'paid'
        ? (normalizeIsoDateOrEmpty(payload.paidAt) || new Date().toISOString())
        : '';
    return {
        id: sanitizeText(payload.id, 120) || `inv_${index + 1}`,
        number: sanitizeText(payload.number, 40) || createBillingInvoiceNumber(index + 1),
        status,
        amountDueCents,
        amountPaidCents,
        currencyCode: normalizeCurrencyCode(payload.currencyCode),
        issuedAt,
        dueAt,
        paidAt,
        periodStart: normalizeIsoDateOrEmpty(payload.periodStart),
        periodEnd: normalizeIsoDateOrEmpty(payload.periodEnd),
        notes: sanitizeText(payload.notes, 500),
        lineItems: sanitizeBillingLineItems(payload.lineItems),
    };
}

function sanitizeBillingInvoices(value) {
    const rows = Array.isArray(value) ? value : [];
    return rows
        .map((row, index) => sanitizeBillingInvoiceEntry(row, index))
        .slice(0, 200);
}

function sanitizeBillingSubscription(value, defaults = {}) {
    const payload = toObjectOrEmpty(value);
    const defaultPlanId = normalizeBillingPlanId(defaults.planId, 'business');
    const planId = normalizeBillingPlanId(payload.planId, defaultPlanId);
    const seatLimitFallback = clampInt(defaults.seatLimit, 1, 100000, 25);
    const currentPeriodStartFallback = normalizeIsoDateOrEmpty(defaults.currentPeriodStart)
        || new Date().toISOString();
    const currentPeriodEndFallback = normalizeIsoDateOrEmpty(defaults.currentPeriodEnd)
        || new Date(Date.now() + (30 * 24 * 60 * 60 * 1000)).toISOString();
    return {
        planId,
        status: normalizeBillingSubscriptionStatus(payload.status, normalizeBillingSubscriptionStatus(defaults.status, 'active')),
        billingCycle: normalizeBillingCycle(payload.billingCycle, normalizeBillingCycle(defaults.billingCycle, 'monthly')),
        seatLimit: clampInt(payload.seatLimit, 1, 100000, seatLimitFallback),
        unitAmountCents: clampInt(payload.unitAmountCents, 100, 100000000, defaultUnitAmountCentsForPlan(planId)),
        currencyCode: normalizeCurrencyCode(payload.currencyCode || defaults.currencyCode || 'USD'),
        autoRenew: typeof payload.autoRenew === 'boolean'
            ? payload.autoRenew
            : Boolean(defaults.autoRenew ?? true),
        currentPeriodStart: normalizeIsoDateOrEmpty(payload.currentPeriodStart) || currentPeriodStartFallback,
        currentPeriodEnd: normalizeIsoDateOrEmpty(payload.currentPeriodEnd) || currentPeriodEndFallback,
        trialEndsAt: normalizeIsoDateOrEmpty(payload.trialEndsAt || defaults.trialEndsAt),
        updatedAt: normalizeIsoDateOrEmpty(payload.updatedAt || defaults.updatedAt) || new Date().toISOString(),
    };
}

function buildSeatUsageFromMembers(members) {
    const rows = Array.isArray(members) ? members : [];
    const activeSeats = rows.filter((row) => String(row?.status || '').toLowerCase() === 'active').length;
    const pendingSeats = rows.filter((row) => String(row?.status || '').toLowerCase() === 'pending').length;
    const suspendedSeats = rows.filter((row) => String(row?.status || '').toLowerCase() === 'suspended').length;
    const removedSeats = rows.filter((row) => String(row?.status || '').toLowerCase() === 'removed').length;
    const occupiedSeats = activeSeats + pendingSeats;
    return {
        activeSeats,
        pendingSeats,
        suspendedSeats,
        removedSeats,
        occupiedSeats,
    };
}

function resolveBillingStateFromMetadata(metadata, options = {}) {
    const rawState = toObjectOrEmpty(metadata?.[ADMIN_BILLING_METADATA_KEY]);
    const seatBaseline = clampInt(options.seatBaseline, 1, 100000, 25);
    const createdAtIso = normalizeIsoDateOrEmpty(options.createdAt) || new Date().toISOString();
    const subscription = sanitizeBillingSubscription(rawState.subscription, {
        planId: 'business',
        status: 'active',
        billingCycle: 'monthly',
        seatLimit: seatBaseline,
        currencyCode: 'USD',
        autoRenew: true,
        currentPeriodStart: createdAtIso,
        currentPeriodEnd: normalizeIsoDateOrEmpty(options.defaultPeriodEnd) || new Date(Date.now() + (30 * 24 * 60 * 60 * 1000)).toISOString(),
    });
    const invoices = sanitizeBillingInvoices(rawState.invoices);
    const paymentMethods = sanitizeBillingPaymentMethods(rawState.paymentMethods);
    const webhookEvents = sanitizeBillingWebhookEvents(rawState.webhookEvents);
    const providerSync = toObjectOrEmpty(rawState.providerSync);
    const reconciliationHistory = sanitizeBillingReconciliationHistory(rawState.reconciliationHistory);
    return {
        subscription,
        invoices,
        paymentMethods,
        webhookEvents,
        providerSync,
        reconciliationHistory,
        updatedAt: normalizeIsoDateOrEmpty(rawState.updatedAt) || new Date().toISOString(),
    };
}

async function resolveBillingStateForOrganization(organization, metadata, options = {}) {
    const orgId = sanitizeText(organization?.id, 120);
    const fallbackState = resolveBillingStateFromMetadata(metadata, options);
    if (!orgId) return fallbackState;
    const storedState = await adminBillingStore.getAdminBillingStateFromStore(prisma, orgId).catch(() => null);
    if (storedState) {
        return resolveBillingStateFromMetadata({
            [ADMIN_BILLING_METADATA_KEY]: {
                ...fallbackState,
                ...storedState,
                paymentMethods: Array.isArray(storedState.paymentMethods) && storedState.paymentMethods.length > 0
                    ? storedState.paymentMethods
                    : fallbackState.paymentMethods,
            },
        }, options);
    }
    if (toObjectOrEmpty(metadata)[ADMIN_BILLING_METADATA_KEY]) {
        await prisma.$transaction(async (tx) => {
            await adminBillingStore.migrateMetadataBillingStateToStore(tx, {
                organizationId: orgId,
                state: fallbackState,
            });
        }).catch(() => null);
    }
    return fallbackState;
}

async function persistBillingStateToStore(tx, organizationId, state) {
    return adminBillingStore.upsertAdminBillingStateInStore(tx, organizationId, state);
}

const BILLING_PROVIDER_SUBSCRIPTION_FIELDS = [
    'planId', 'status', 'seatLimit', 'billingCycle', 'currencyCode',
    'unitAmountCents', 'currentPeriodStart', 'currentPeriodEnd', 'trialEndsAt', 'autoRenew',
];

function changesProviderBillingRecords(currentState, nextState) {
    if (BILLING_PROVIDER_SUBSCRIPTION_FIELDS.some((field) => (
        nextState.subscription[field] !== currentState.subscription[field]
    ))) return true;

    const currentInvoices = new Map(currentState.invoices.map((invoice) => [invoice.id, invoice]));
    return nextState.invoices.length !== currentInvoices.size || nextState.invoices.some((invoice) => {
        const previous = currentInvoices.get(invoice.id);
        return !previous || ['status', 'amountDueCents', 'amountPaidCents', 'currencyCode', 'paidAt']
            .some((field) => previous[field] !== invoice[field]);
    });
}

function deriveBillingReconciliationReport(state, seatUsage, options = {}) {
    const safeState = toObjectOrEmpty(state);
    const safeSubscription = toObjectOrEmpty(safeState.subscription);
    const invoices = Array.isArray(safeState.invoices) ? safeState.invoices : [];
    const paymentMethods = Array.isArray(safeState.paymentMethods) ? safeState.paymentMethods : [];
    const providerSync = toObjectOrEmpty(safeState.providerSync);
    const nowMs = Date.now();

    const seatLimit = clampInt(safeSubscription.seatLimit, 1, 100000, 25);
    const occupiedSeats = clampInt(seatUsage?.occupiedSeats, 0, 100000, 0);
    const seatOverage = Math.max(0, occupiedSeats - seatLimit);
    const seatUtilizationPercent = Math.max(0, Math.min(300, Math.round((occupiedSeats / seatLimit) * 100)));

    const overdueInvoices = invoices.filter((invoice) => {
        const status = String(invoice?.status || '').toLowerCase();
        if (status !== 'open') return false;
        const dueAtTs = new Date(String(invoice?.dueAt || '')).getTime();
        return Number.isFinite(dueAtTs) && dueAtTs < nowMs;
    });
    const overdueInvoicesCount = overdueInvoices.length;
    const overdueAmountCents = overdueInvoices.reduce((sum, invoice) => (
        sum + Math.max(0, clampInt(invoice?.amountDueCents, 0, 100000000, 0) - clampInt(invoice?.amountPaidCents, 0, 100000000, 0))
    ), 0);

    const defaultPaymentMethodPresent = paymentMethods.some((method) => (
        Boolean(method?.isDefault) && String(method?.status || '').toLowerCase() !== 'disabled'
    ));

    const lastWebhookAt = normalizeIsoDateOrEmpty(providerSync.lastWebhookAt);
    const lastWebhookLagMinutes = lastWebhookAt
        ? Math.max(0, Math.round((nowMs - new Date(lastWebhookAt).getTime()) / (60 * 1000)))
        : -1;
    const staleWebhook = lastWebhookLagMinutes < 0 || lastWebhookLagMinutes > clampInt(
        options.staleWebhookThresholdMinutes,
        30,
        24 * 60,
        BILLING_RECONCILIATION_STALE_WEBHOOK_WARNING_MINUTES
    );

    const findings = [];
    if (seatOverage > 0) {
        findings.push({
            id: 'seat_overage',
            severity: 'critical',
            message: `Occupied seats exceed limit by ${seatOverage}.`,
            autoFixable: true,
        });
    }
    if (overdueInvoicesCount > 0) {
        findings.push({
            id: 'overdue_invoices',
            severity: overdueInvoicesCount >= 3 ? 'critical' : 'warning',
            message: `${overdueInvoicesCount} overdue invoice(s) pending (${overdueAmountCents} cents).`,
            autoFixable: true,
        });
    }
    if (!defaultPaymentMethodPresent) {
        findings.push({
            id: 'missing_default_payment_method',
            severity: 'warning',
            message: 'Default active payment method is missing.',
            autoFixable: false,
        });
    }
    if (staleWebhook) {
        findings.push({
            id: 'stale_provider_sync',
            severity: 'warning',
            message: lastWebhookAt
                ? `No billing webhook sync in last ${lastWebhookLagMinutes} minutes.`
                : 'No billing webhook sync recorded yet.',
            autoFixable: false,
        });
    }
    const subscriptionStatus = sanitizeText(safeSubscription.status, 30).toLowerCase();
    if (subscriptionStatus === 'past_due') {
        findings.push({
            id: 'subscription_past_due',
            severity: 'critical',
            message: 'Subscription is currently in past_due status.',
            autoFixable: false,
        });
    }

    const hasCritical = findings.some((item) => item.severity === 'critical');
    const status = hasCritical
        ? 'critical'
        : findings.length > 0
            ? 'warning'
            : 'healthy';

    return {
        status,
        generatedAt: new Date().toISOString(),
        seatLimit,
        occupiedSeats,
        seatOverage,
        seatUtilizationPercent,
        overdueInvoicesCount,
        overdueAmountCents,
        defaultPaymentMethodPresent,
        staleWebhook,
        lastWebhookAt,
        lastWebhookLagMinutes,
        findings,
    };
}

function runBillingReconciliationJob(state, seatUsage, options = {}) {
    const safeState = toObjectOrEmpty(state);
    const previewReport = deriveBillingReconciliationReport(safeState, seatUsage, options);
    const autoSyncSeatLimit = Boolean(options.autoSyncSeatLimit);
    const autoMarkOverdue = Boolean(options.autoMarkOverdue);
    const nowIso = new Date().toISOString();
    const autoActions = [];

    let nextSubscription = {
        ...toObjectOrEmpty(safeState.subscription),
    };
    let nextInvoices = Array.isArray(safeState.invoices)
        ? safeState.invoices.map((invoice) => ({ ...toObjectOrEmpty(invoice) }))
        : [];

    if (autoSyncSeatLimit && previewReport.seatOverage > 0) {
        nextSubscription = {
            ...nextSubscription,
            seatLimit: previewReport.occupiedSeats,
            updatedAt: nowIso,
        };
        autoActions.push(`seat_limit_auto_synced:${previewReport.occupiedSeats}`);
    }

    if (autoMarkOverdue && previewReport.overdueInvoicesCount > 0) {
        nextInvoices = nextInvoices.map((invoice) => {
            const status = sanitizeText(invoice.status, 20).toLowerCase();
            const dueAtTs = new Date(String(invoice.dueAt || '')).getTime();
            const isOverdueOpen = status === 'open' && Number.isFinite(dueAtTs) && dueAtTs < Date.now();
            if (!isOverdueOpen) return invoice;
            autoActions.push(`invoice_marked_uncollectible:${sanitizeText(invoice.id, 120)}`);
            return {
                ...invoice,
                status: 'uncollectible',
            };
        });
    }

    const nextState = {
        ...safeState,
        subscription: sanitizeBillingSubscription(nextSubscription, safeState.subscription || {}),
        invoices: sanitizeBillingInvoices(nextInvoices),
        paymentMethods: sanitizeBillingPaymentMethods(safeState.paymentMethods),
        webhookEvents: sanitizeBillingWebhookEvents(safeState.webhookEvents),
        providerSync: {
            ...toObjectOrEmpty(safeState.providerSync),
            lastReconciliationAt: nowIso,
        },
        updatedAt: nowIso,
    };
    const report = deriveBillingReconciliationReport(nextState, seatUsage, options);
    const historyEntry = {
        runId: `recon_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
        mode: autoActions.length > 0 ? 'apply' : 'preview',
        status: report.status,
        generatedAt: report.generatedAt,
        seatLimit: report.seatLimit,
        occupiedSeats: report.occupiedSeats,
        overdueInvoices: report.overdueInvoicesCount,
        staleWebhook: report.staleWebhook,
        autoActions,
        findings: report.findings,
    };
    nextState.reconciliationHistory = [
        historyEntry,
        ...sanitizeBillingReconciliationHistory(safeState.reconciliationHistory),
    ].slice(0, BILLING_RECONCILIATION_HISTORY_LIMIT);
    nextState.providerSync = {
        ...nextState.providerSync,
        lastReconciliationStatus: report.status,
        lastReconciliationRunId: historyEntry.runId,
    };
    return {
        nextState,
        report: {
            ...report,
            autoActions,
            runId: historyEntry.runId,
            mode: historyEntry.mode,
        },
    };
}

function normalizeBillingProviderId(value, fallback = 'manual_import') {
    const safe = sanitizeText(value, 80)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');
    if (!safe) return fallback;
    return safe;
}

function normalizeBillingInvoiceMatchMode(value, fallback = 'either') {
    const safe = sanitizeText(value, 20).toLowerCase();
    if (safe === 'id' || safe === 'number' || safe === 'either') return safe;
    if (fallback === 'id' || fallback === 'number' || fallback === 'either') return fallback;
    return 'either';
}

function resolveMatchingInvoiceIndex(localInvoices, incomingInvoice, matchMode = 'either') {
    const safeMode = normalizeBillingInvoiceMatchMode(matchMode, 'either');
    const incomingId = sanitizeText(incomingInvoice?.id, 120).toLowerCase();
    const incomingNumber = sanitizeText(incomingInvoice?.number, 40).toLowerCase();

    const matchByIdIndex = incomingId
        ? localInvoices.findIndex((invoice) => sanitizeText(invoice?.id, 120).toLowerCase() === incomingId)
        : -1;
    const matchByNumberIndex = incomingNumber
        ? localInvoices.findIndex((invoice) => sanitizeText(invoice?.number, 40).toLowerCase() === incomingNumber)
        : -1;

    if (safeMode === 'id') return matchByIdIndex;
    if (safeMode === 'number') return matchByNumberIndex;
    if (matchByIdIndex >= 0) return matchByIdIndex;
    return matchByNumberIndex;
}

function applyBillingProviderSnapshot(state, input = {}, options = {}) {
    const safeState = toObjectOrEmpty(state);
    const payload = toObjectOrEmpty(input);
    const nowIso = new Date().toISOString();
    const importedAt = normalizeIsoDateOrEmpty(payload.importedAt || options.importedAt) || nowIso;
    const provider = normalizeBillingProviderId(
        payload.provider || toObjectOrEmpty(safeState.providerSync).provider || 'manual_import',
        'manual_import'
    );
    const applyInvoiceStatus = options.applyInvoiceStatus !== false;
    const applySubscriptionStatus = options.applySubscriptionStatus !== false;
    const createMissingInvoices = options.createMissingInvoices !== false;
    const matchMode = normalizeBillingInvoiceMatchMode(options.matchMode, 'either');
    const snapshotInvoices = sanitizeBillingInvoices(payload.invoices).slice(0, BILLING_PROVIDER_SNAPSHOT_MAX_INVOICES);

    const nextState = {
        ...safeState,
        subscription: sanitizeBillingSubscription(safeState.subscription, safeState.subscription || {}),
        invoices: sanitizeBillingInvoices(safeState.invoices),
        paymentMethods: sanitizeBillingPaymentMethods(safeState.paymentMethods),
        webhookEvents: sanitizeBillingWebhookEvents(safeState.webhookEvents),
        providerSync: {
            ...toObjectOrEmpty(safeState.providerSync),
        },
        updatedAt: nowIso,
    };

    const actions = [];
    let syncedCount = 0;
    let createdCount = 0;
    let skippedCount = 0;

    if (applySubscriptionStatus) {
        const requestedStatusRaw = sanitizeText(payload.subscriptionStatus || payload.status, 30).toLowerCase();
        if (requestedStatusRaw && BILLING_SUBSCRIPTION_STATUSES.has(requestedStatusRaw)) {
            const requestedStatus = requestedStatusRaw;
            const previousStatus = sanitizeText(nextState.subscription.status, 30).toLowerCase();
            nextState.subscription.status = requestedStatus;
            nextState.subscription.updatedAt = nowIso;
            if (previousStatus !== requestedStatus) {
                actions.push(`subscription_status_synced:${previousStatus}->${requestedStatus}`);
            }
        }

        const requestedSeatLimit = clampInt(payload.seatLimit, 1, 100000, -1);
        if (requestedSeatLimit >= 1) {
            const previousSeatLimit = clampInt(nextState.subscription.seatLimit, 1, 100000, 25);
            nextState.subscription.seatLimit = requestedSeatLimit;
            nextState.subscription.updatedAt = nowIso;
            if (previousSeatLimit !== requestedSeatLimit) {
                actions.push(`subscription_seat_limit_synced:${previousSeatLimit}->${requestedSeatLimit}`);
            }
        }
    }

    for (const incomingInvoice of snapshotInvoices) {
        const matchIndex = resolveMatchingInvoiceIndex(nextState.invoices, incomingInvoice, matchMode);
        if (matchIndex >= 0) {
            const currentInvoice = toObjectOrEmpty(nextState.invoices[matchIndex]);
            const previousStatus = normalizeBillingInvoiceStatus(currentInvoice.status, 'open');
            const targetStatus = applyInvoiceStatus
                ? normalizeBillingInvoiceStatus(incomingInvoice.status, previousStatus)
                : previousStatus;
            const merged = sanitizeBillingInvoiceEntry({
                ...currentInvoice,
                ...(applyInvoiceStatus
                    ? {
                        status: targetStatus,
                        amountPaidCents: incomingInvoice.amountPaidCents,
                        paidAt: incomingInvoice.paidAt,
                    }
                    : {}),
                amountDueCents: incomingInvoice.amountDueCents || currentInvoice.amountDueCents,
                dueAt: incomingInvoice.dueAt || currentInvoice.dueAt,
                periodStart: incomingInvoice.periodStart || currentInvoice.periodStart,
                periodEnd: incomingInvoice.periodEnd || currentInvoice.periodEnd,
                notes: incomingInvoice.notes || currentInvoice.notes,
                lineItems: Array.isArray(incomingInvoice.lineItems) && incomingInvoice.lineItems.length > 0
                    ? incomingInvoice.lineItems
                    : currentInvoice.lineItems,
                number: incomingInvoice.number || currentInvoice.number,
                currencyCode: incomingInvoice.currencyCode || currentInvoice.currencyCode,
            }, matchIndex);
            nextState.invoices[matchIndex] = merged;
            syncedCount += 1;
            if (previousStatus !== merged.status) {
                actions.push(`invoice_status_synced:${merged.id}:${previousStatus}->${merged.status}`);
            } else {
                actions.push(`invoice_synced:${merged.id}`);
            }
            continue;
        }

        if (!createMissingInvoices) {
            skippedCount += 1;
            continue;
        }

        const createdInvoice = sanitizeBillingInvoiceEntry({
            ...incomingInvoice,
            id: sanitizeText(incomingInvoice.id, 120)
                || `provider_${provider}_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
        }, nextState.invoices.length);
        nextState.invoices.unshift(createdInvoice);
        createdCount += 1;
        actions.push(`invoice_created_from_provider:${createdInvoice.id}`);
    }

    nextState.invoices = sanitizeBillingInvoices(nextState.invoices).slice(0, BILLING_PROVIDER_SNAPSHOT_MAX_INVOICES);
    nextState.providerSync = {
        ...toObjectOrEmpty(nextState.providerSync),
        provider,
        lastWebhookAt: importedAt,
        lastEventId: sanitizeText(payload.externalEventId || payload.referenceId || payload.runId, 180),
        lastEventType: 'provider_snapshot_import',
        lastResult: 'applied',
        importedAt,
    };
    nextState.updatedAt = nowIso;

    return {
        nextState,
        summary: {
            provider,
            importedAt,
            syncedCount,
            createdCount,
            skippedCount,
            inputInvoiceCount: snapshotInvoices.length,
            actions,
        },
    };
}

function buildBillingResponse(state, seatUsage) {
    const safeState = toObjectOrEmpty(state);
    const safeSubscription = toObjectOrEmpty(safeState.subscription);
    const seatLimit = clampInt(safeSubscription.seatLimit, 1, 100000, 1);
    const occupiedSeats = clampInt(seatUsage?.occupiedSeats, 0, 100000, 0);
    const utilizationPercent = Math.max(0, Math.min(200, Math.round((occupiedSeats / seatLimit) * 100)));
    const openInvoices = (Array.isArray(safeState.invoices) ? safeState.invoices : []).filter(
        (invoice) => String(invoice?.status || '').toLowerCase() === 'open'
            || String(invoice?.status || '').toLowerCase() === 'draft'
    ).length;
    const overdueInvoices = (Array.isArray(safeState.invoices) ? safeState.invoices : []).filter((invoice) => {
        const status = String(invoice?.status || '').toLowerCase();
        if (status !== 'open') return false;
        const dueAtTs = new Date(String(invoice?.dueAt || '')).getTime();
        return Number.isFinite(dueAtTs) && dueAtTs < Date.now();
    }).length;
    const reconciliation = deriveBillingReconciliationReport(safeState, seatUsage);
    return {
        subscription: safeState.subscription,
        invoices: safeState.invoices,
        paymentMethods: safeState.paymentMethods,
        webhookEvents: Array.isArray(safeState.webhookEvents) ? safeState.webhookEvents : [],
        providerSync: toObjectOrEmpty(safeState.providerSync),
        reconciliation,
        reconciliationHistory: sanitizeBillingReconciliationHistory(safeState.reconciliationHistory),
        updatedAt: safeState.updatedAt,
        seatUsage: {
            seatLimit,
            activeSeats: clampInt(seatUsage?.activeSeats, 0, 100000, 0),
            pendingSeats: clampInt(seatUsage?.pendingSeats, 0, 100000, 0),
            suspendedSeats: clampInt(seatUsage?.suspendedSeats, 0, 100000, 0),
            removedSeats: clampInt(seatUsage?.removedSeats, 0, 100000, 0),
            occupiedSeats,
            utilizationPercent,
        },
        invoiceSummary: {
            total: Array.isArray(safeState.invoices) ? safeState.invoices.length : 0,
            open: openInvoices,
            overdue: overdueInvoices,
            paid: (Array.isArray(safeState.invoices) ? safeState.invoices : []).filter(
                (invoice) => String(invoice?.status || '').toLowerCase() === 'paid'
            ).length,
        },
    };
}

function revealAtRest(value, context) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    return decryptAtRest(raw, `orgs.${context}`);
}

function protectAtRest(value, context) {
    const raw = String(value ?? '').trim();
    if (!raw) return '';
    return encryptAtRest(raw, `orgs.${context}`);
}

function normalizeRole(role) {
    const safe = String(role || '').trim().toLowerCase();
    if (
        safe === 'owner'
        || safe === 'admin'
        || safe === 'manager'
        || safe === 'member'
        || safe === 'guest'
        || safe === 'auditor'
    ) {
        return safe;
    }
    return 'member';
}

function normalizeAdminTabId(value) {
    const safe = String(value || '').trim().toLowerCase();
    if (!ADMIN_TAB_IDS.includes(safe)) return '';
    return safe;
}

function normalizeAdminDelegatedPersona(value) {
    const safe = String(value || '').trim().toLowerCase();
    if (!ADMIN_DELEGATED_PERSONAS.has(safe)) return '';
    return safe;
}

function normalizeDelegatedPersonaList(value) {
    const rows = Array.isArray(value) ? value : [value];
    return Array.from(new Set(
        rows
            .map((entry) => normalizeAdminDelegatedPersona(entry))
            .filter(Boolean)
    )).slice(0, 6);
}

function normalizeDelegatedPersonaAssignmentReason(value) {
    return sanitizeText(value, 280);
}

function normalizeDelegatedPersonaAssignmentExpiresAt(value) {
    if (value === null || value === undefined || String(value).trim() === '') return '';
    const safe = normalizeIsoDateOrEmpty(value);
    if (!safe) return null;
    const expiresAtMs = Date.parse(safe);
    if (!Number.isFinite(expiresAtMs)) return null;
    if (expiresAtMs <= Date.now()) return null;
    const maxExpiryMs = Date.now() + (ADMIN_PERSONA_ASSIGNMENT_MAX_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
    if (expiresAtMs > maxExpiryMs) return '__expiry_too_far__';
    return safe;
}

function normalizeDelegatedPersonaTemplateId(value) {
    const safe = String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64);
    return safe;
}

function normalizeDelegatedPersonaTemplateRecord(value, fallbackId = '', nowIso = new Date().toISOString()) {
    const payload = toObjectOrEmpty(value);
    const id = normalizeDelegatedPersonaTemplateId(payload.id || fallbackId);
    if (!id) return null;
    const personas = normalizeDelegatedPersonaList(payload.personas);
    if (personas.length < 1) return null;
    const name = sanitizeText(payload.name, 80)
        || id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
    const description = sanitizeText(payload.description, 240);
    const createdAt = normalizeIsoDateOrEmpty(payload.createdAt) || nowIso;
    const updatedAt = normalizeIsoDateOrEmpty(payload.updatedAt) || createdAt;
    return {
        id,
        name,
        description,
        personas,
        createdAt,
        updatedAt,
    };
}

function resolveDelegatedPersonaTemplatesFromMetadata(metadata) {
    const raw = metadata?.[ADMIN_PERSONA_TEMPLATE_METADATA_KEY];
    const nowIso = new Date().toISOString();
    const templates = [];
    if (Array.isArray(raw)) {
        for (const row of raw) {
            const normalized = normalizeDelegatedPersonaTemplateRecord(row, '', nowIso);
            if (!normalized) continue;
            templates.push(normalized);
        }
    } else {
        const rawMap = toObjectOrEmpty(raw);
        for (const [templateIdRaw, templateValueRaw] of Object.entries(rawMap)) {
            const normalized = normalizeDelegatedPersonaTemplateRecord(templateValueRaw, templateIdRaw, nowIso);
            if (!normalized) continue;
            templates.push(normalized);
        }
    }
    return templates
        .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
        .slice(0, 40);
}

function serializeDelegatedPersonaTemplatesToMetadata(templates) {
    const safeTemplates = Array.isArray(templates) ? templates : [];
    const encoded = {};
    for (const template of safeTemplates) {
        const normalized = normalizeDelegatedPersonaTemplateRecord(template);
        if (!normalized) continue;
        encoded[normalized.id] = {
            name: normalized.name,
            description: normalized.description,
            personas: normalized.personas,
            createdAt: normalized.createdAt,
            updatedAt: normalized.updatedAt,
        };
    }
    return encoded;
}

function resolveDelegatedPersonaTemplateById(metadata, templateId) {
    const safeTemplateId = normalizeDelegatedPersonaTemplateId(templateId);
    if (!safeTemplateId) return null;
    const templates = resolveDelegatedPersonaTemplatesFromMetadata(metadata);
    return templates.find((template) => template.id === safeTemplateId) || null;
}

function resolveDelegatedPersonaAssignmentsFromMetadata(metadata) {
    return adminAccessResolver.resolveDelegatedPersonaAssignmentsFromMetadata(metadata, { includeExpired: false });
}

function resolveDelegatedPersonaAssignmentRecordsFromMetadata(metadata, options = {}) {
    return adminAccessResolver.resolveDelegatedPersonaAssignmentRecordsFromMetadata(metadata, options);
}

function serializeDelegatedPersonaAssignmentRecordsToMetadata(records) {
    const safeRecords = toObjectOrEmpty(records);
    const encoded = {};
    for (const [memberIdRaw, recordRaw] of Object.entries(safeRecords)) {
        const memberId = sanitizeText(memberIdRaw, 120);
        if (!memberId) continue;
        const normalized = adminAccessResolver.normalizeDelegatedPersonaAssignmentRecord(memberId, recordRaw);
        if (!normalized) continue;
        encoded[memberId] = {
            personas: normalized.personas,
            reason: sanitizeText(normalized.reason, 280),
            assignedAt: normalizeIsoDateOrEmpty(normalized.assignedAt),
            assignedByMemberId: sanitizeText(normalized.assignedByMemberId, 120),
            expiresAt: normalizeIsoDateOrEmpty(normalized.expiresAt),
        };
    }
    return encoded;
}

function resolveMemberDelegatedPersonas(metadata, memberId) {
    return adminAccessResolver.resolveMemberDelegatedPersonas(metadata, memberId);
}

function resolveMemberDelegatedPersonaAssignmentFromMetadata(metadata, memberId, options = {}) {
    return adminAccessResolver.resolveMemberDelegatedPersonaAssignment(metadata, memberId, options);
}

async function resolveDelegatedPersonaAssignmentRecordsForOrganization(organizationId, metadata, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return {};
    const includeExpired = Boolean(options.includeExpired);
    const limit = Number.isFinite(Number(options.limit))
        ? Math.max(1, Math.min(adminAccessReviewService.ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES, Number(options.limit)))
        : 2000;
    let rows = await adminPersonaStore.listDelegatedPersonaAssignmentsFromStore(prisma, orgId, {
        includeExpired,
        limit,
    }).catch(() => []);
    if (rows.length < 1) {
        const legacyRecords = resolveDelegatedPersonaAssignmentRecordsFromMetadata(metadata, { includeExpired });
        const migratedRecords = Object.values(legacyRecords || {});
        if (migratedRecords.length > 0) {
            await prisma.$transaction(async (tx) => {
                await adminPersonaStore.migrateMetadataPersonaAssignmentsToStore(tx, {
                    organizationId: orgId,
                    records: legacyRecords,
                });
            }).catch(() => null);
            rows = await adminPersonaStore.listDelegatedPersonaAssignmentsFromStore(prisma, orgId, {
                includeExpired,
                limit,
            }).catch(() => []);
        }
    }
    if (rows.length < 1) {
        return resolveDelegatedPersonaAssignmentRecordsFromMetadata(metadata, { includeExpired });
    }
    const records = {};
    for (const row of rows) {
        const memberId = sanitizeText(row?.memberId, 120);
        if (!memberId) continue;
        records[memberId] = {
            memberId,
            personas: normalizeDelegatedPersonaList(row?.personas || []),
            reason: sanitizeText(row?.reason, 280),
            assignedAt: normalizeIsoDateOrEmpty(row?.assignedAt),
            assignedByMemberId: sanitizeText(row?.assignedByMemberId, 120),
            expiresAt: normalizeIsoDateOrEmpty(row?.expiresAt),
        };
    }
    return records;
}

async function resolveDelegatedPersonaTemplatesForOrganization(organizationId, metadata, options = {}) {
    const orgId = sanitizeText(organizationId, 120);
    if (!orgId) return [];
    const limit = Number.isFinite(Number(options.limit))
        ? Math.max(1, Math.min(200, Number(options.limit)))
        : 40;
    let rows = await adminPersonaStore.listDelegatedPersonaTemplatesFromStore(prisma, orgId, { limit }).catch(() => []);
    if (rows.length < 1) {
        const legacyTemplates = resolveDelegatedPersonaTemplatesFromMetadata(metadata);
        if (legacyTemplates.length > 0) {
            await prisma.$transaction(async (tx) => {
                await adminPersonaStore.migrateMetadataPersonaTemplatesToStore(tx, {
                    organizationId: orgId,
                    templates: legacyTemplates,
                });
            }).catch(() => null);
            rows = await adminPersonaStore.listDelegatedPersonaTemplatesFromStore(prisma, orgId, { limit }).catch(() => []);
        }
    }
    if (rows.length < 1) return resolveDelegatedPersonaTemplatesFromMetadata(metadata);
    return rows
        .map((row) => normalizeDelegatedPersonaTemplateRecord({
            id: row?.templateId,
            name: row?.name,
            description: row?.description,
            personas: row?.personas,
            createdAt: row?.createdAt,
            updatedAt: row?.updatedAt,
        }))
        .filter(Boolean)
        .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
        .slice(0, 40);
}

async function resolveDelegatedPersonaTemplateByIdForOrganization(organizationId, metadata, templateId) {
    const orgId = sanitizeText(organizationId, 120);
    const safeTemplateId = normalizeDelegatedPersonaTemplateId(templateId);
    if (!orgId || !safeTemplateId) return null;
    const fromStore = await adminPersonaStore.getDelegatedPersonaTemplateByIdFromStore(
        prisma,
        orgId,
        safeTemplateId
    ).catch(() => null);
    if (fromStore) {
        return normalizeDelegatedPersonaTemplateRecord({
            id: fromStore.templateId,
            name: fromStore.name,
            description: fromStore.description,
            personas: fromStore.personas,
            createdAt: fromStore.createdAt,
            updatedAt: fromStore.updatedAt,
        });
    }
    const legacyTemplate = resolveDelegatedPersonaTemplateById(metadata, safeTemplateId);
    if (!legacyTemplate) return null;
    await prisma.$transaction(async (tx) => {
        await adminPersonaStore.upsertDelegatedPersonaTemplateInStore(tx, {
            organizationId: orgId,
            templateId: legacyTemplate.id,
            name: legacyTemplate.name,
            description: legacyTemplate.description,
            personas: legacyTemplate.personas,
            createdAt: legacyTemplate.createdAt,
            updatedAt: legacyTemplate.updatedAt,
        });
    }).catch(() => null);
    return legacyTemplate;
}

function appendAccessSource(sourceMap, key, source) {
    const safeKey = sanitizeText(key, 120);
    const safeSource = sanitizeText(source, 120);
    if (!safeKey || !safeSource) return;
    if (!sourceMap[safeKey]) {
        sourceMap[safeKey] = new Set();
    }
    sourceMap[safeKey].add(safeSource);
}

function mergeAccessSourceMaps(...sourceMaps) {
    const merged = {};
    for (const sourceMap of sourceMaps) {
        const safeMap = toObjectOrEmpty(sourceMap);
        for (const [key, sources] of Object.entries(safeMap)) {
            const sourceRows = Array.isArray(sources) ? sources : Array.from(sources || []);
            for (const source of sourceRows) {
                appendAccessSource(merged, key, source);
            }
        }
    }
    const encoded = {};
    for (const [key, sourceSet] of Object.entries(merged)) {
        const rows = Array.from(sourceSet || [])
            .map((entry) => sanitizeText(entry, 120))
            .filter(Boolean)
            .sort();
        if (rows.length > 0) {
            encoded[key] = rows;
        }
    }
    return encoded;
}

function resolveRoleAllowedTabs(role) {
    const safeRole = normalizeRole(role);
    const roleSource = `role:${safeRole}`;
    const sourceMap = {};
    const tabs = (ROLE_TAB_ACCESS[safeRole] || [])
        .map((tabId) => normalizeAdminTabId(tabId))
        .filter(Boolean)
        .filter((tabId, index, list) => list.indexOf(tabId) === index);
    for (const tabId of tabs) {
        appendAccessSource(sourceMap, tabId, roleSource);
    }
    return {
        tabs,
        sourceMap: mergeAccessSourceMaps(sourceMap),
    };
}

function resolvePersonaAllowedTabs(personas) {
    return adminAccessResolver.resolvePersonaAllowedTabs(personas);
}

function resolveEffectiveAdminTabs(role, personas) {
    const roleTabs = resolveRoleAllowedTabs(role);
    const personaTabs = resolvePersonaAllowedTabs(personas);
    const sourceMap = mergeAccessSourceMaps(roleTabs.sourceMap, personaTabs.sourceMap);
    const orderedTabs = ADMIN_TAB_IDS.filter((tabId) => Array.isArray(sourceMap[tabId]) && sourceMap[tabId].length > 0);
    return {
        tabs: orderedTabs,
        sourceMap,
    };
}

function resolveRoleAdminCapabilities(role) {
    const safeRole = normalizeRole(role);
    const sourceMap = {};
    const capabilities = Array.from(ROLE_ADMIN_CAPABILITY_MATRIX[safeRole] || []);
    for (const capability of capabilities) {
        appendAccessSource(sourceMap, capability, `role:${safeRole}`);
    }
    return {
        capabilities,
        sourceMap: mergeAccessSourceMaps(sourceMap),
    };
}

function resolvePersonaAdminCapabilities(personas) {
    const safePersonas = normalizeDelegatedPersonaList(personas);
    const capabilities = new Set();
    const sourceMap = {};
    for (const persona of safePersonas) {
        const personaCapabilities = PERSONA_ADMIN_CAPABILITY_MATRIX[persona] || new Set();
        for (const capability of personaCapabilities) {
            const safeCapability = sanitizeText(capability, 80);
            if (!safeCapability) continue;
            capabilities.add(safeCapability);
            appendAccessSource(sourceMap, safeCapability, `persona:${persona}`);
        }
    }
    return {
        capabilities: Array.from(capabilities),
        sourceMap: mergeAccessSourceMaps(sourceMap),
    };
}

function resolveEffectiveAdminCapabilities(role, personas) {
    const roleCapabilities = resolveRoleAdminCapabilities(role);
    const personaCapabilities = resolvePersonaAdminCapabilities(personas);
    const sourceMap = mergeAccessSourceMaps(roleCapabilities.sourceMap, personaCapabilities.sourceMap);
    const capabilities = Object.keys(sourceMap).sort();
    return {
        capabilities,
        sourceMap,
    };
}

function resolveEffectiveAdminAccessContext(role, personas) {
    return adminAccessResolver.resolveEffectiveAdminAccessContext(role, personas);
}

function canManageDelegatedPersonas(role, personas) {
    return adminAccessResolver.canManageDelegatedPersonas(role, personas);
}

function hasBillingReadAccess(membership) {
    return adminAccessResolver.hasBillingReadAccess(membership);
}

function hasBillingWriteAccess(membership) {
    return adminAccessResolver.hasBillingWriteAccess(membership);
}

async function resolveAdminMembership(orgId, userId) {
    return adminAccessResolver.resolveAdminMembership({
        prisma,
        parseOrganizationPrivateMetadata,
        orgId,
        userId,
    });
}

function logAdminActivity(tx, event) {
    return appendOrganizationAuditEvent(tx, event, { signForSiem: true });
}

router.get('/organizations', auth, async (req, res) => {
    try {
        const userId = String(req.user?.user?.id || '');
        if (!userId) {
            return errorResponse(res, 401, 'Unauthorized.', 'ADMIN_UNAUTHORIZED');
        }

        const rows = await prisma.organizationMember.findMany({
            where: {
                userId,
                status: 'active',
            },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                role: true,
                status: true,
                organization: {
                    select: {
                        id: true,
                        name: true,
                        slug: true,
                        status: true,
                        createdAt: true,
                        updatedAt: true,
                        encryptedPrivateMetadata: true,
                    },
                },
            },
        });

        const organizationsRaw = await Promise.all(rows.map(async (row) => {
            const role = normalizeRole(row.role);
            const metadata = parseOrganizationPrivateMetadata(row.organization?.encryptedPrivateMetadata);
            const assignmentRecords = await resolveDelegatedPersonaAssignmentRecordsForOrganization(
                row.organization.id,
                metadata,
                { includeExpired: false }
            );
            const delegatedPersonas = normalizeDelegatedPersonaList(
                assignmentRecords?.[row.id]?.personas || resolveMemberDelegatedPersonas(metadata, row.id)
            );
            const accessContext = resolveEffectiveAdminAccessContext(role, delegatedPersonas);
            if (accessContext.allowedTabs.length < 1) return null;
            return {
                id: row.organization.id,
                name: row.organization.name,
                slug: row.organization.slug,
                status: row.organization.status,
                role,
                memberId: row.id,
                memberStatus: row.status,
                delegatedPersonas: accessContext.delegatedPersonas,
                allowedTabs: accessContext.allowedTabs,
                allowedTabSources: accessContext.allowedTabSources,
                adminCapabilities: accessContext.adminCapabilities,
                adminCapabilitySources: accessContext.adminCapabilitySources,
                adminAccess: true,
                createdAt: row.organization.createdAt.toISOString(),
                updatedAt: row.organization.updatedAt.toISOString(),
            };
        }));
        const organizations = organizationsRaw.filter(Boolean);

        return res.json({ organizations });
    } catch (error) {
        console.error('admin organizations list failed');
        return errorResponse(res, 500, 'Unable to load admin organizations.', 'ADMIN_ORGANIZATIONS_FAILED');
    }
});

router.get('/organizations/:orgId/overview', auth, async (req, res) => {
    try {
        const orgId = String(req.params.orgId || '').trim();
        const userId = String(req.user?.user?.id || '').trim();
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const membership = await resolveAdminMembership(orgId, userId);
        if (!membership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }

        const [
            members,
            groupsCount,
            vaults,
            pendingInvitesCount,
            activityTotalCount,
            recentActivity,
            continuityPackages,
            policies,
        ] = await Promise.all([
            prisma.organizationMember.findMany({
                where: { organizationId: orgId },
                select: { status: true, role: true },
            }),
            prisma.organizationGroup.count({
                where: { organizationId: orgId },
            }),
            prisma.organizationVault.findMany({
                where: { organizationId: orgId },
                select: { status: true },
            }),
            prisma.organizationInvite.count({
                where: {
                    organizationId: orgId,
                    status: 'pending',
                },
            }),
            prisma.organizationActivityLog.count({
                where: { organizationId: orgId },
            }),
            prisma.organizationActivityLog.findMany({
                where: { organizationId: orgId },
                orderBy: { createdAt: 'desc' },
                take: 20,
                select: {
                    id: true,
                    actionType: true,
                    targetType: true,
                    targetId: true,
                    createdAt: true,
                    actorMember: {
                        select: {
                            id: true,
                            role: true,
                        },
                    },
                },
            }),
            prisma.organizationContinuityPackage.findMany({
                where: { organizationId: orgId },
                select: { status: true },
            }),
            prisma.organizationPolicy.findUnique({
                where: { organizationId: orgId },
                select: {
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
        ]);

        const nowMs = Date.now();
        const activityLast24h = recentActivity.filter((entry) => (
            nowMs - new Date(entry.createdAt).getTime() <= 24 * 60 * 60 * 1000
        )).length;

        const memberCounts = {
            total: members.length,
            active: members.filter((entry) => entry.status === 'active').length,
            pending: members.filter((entry) => entry.status === 'pending').length,
            suspended: members.filter((entry) => entry.status === 'suspended').length,
            removed: members.filter((entry) => entry.status === 'removed').length,
            privileged: members.filter((entry) => entry.role === 'owner' || entry.role === 'admin' || entry.role === 'manager').length,
        };
        const vaultCounts = {
            total: vaults.length,
            active: vaults.filter((entry) => entry.status !== 'archived').length,
            archived: vaults.filter((entry) => entry.status === 'archived').length,
        };
        const continuityCounts = {
            total: continuityPackages.length,
            active: continuityPackages.filter((entry) => entry.status === 'active').length,
            pending: continuityPackages.filter((entry) => entry.status === 'pending').length,
            archived: continuityPackages.filter((entry) => entry.status === 'archived').length,
        };

        return res.json({
            organizationId: membership.organization.id,
            organization: membership.organization,
            roleContext: {
                role: membership.role,
                memberStatus: membership.memberStatus,
                delegatedPersonas: membership.delegatedPersonas,
                allowedTabs: membership.allowedTabs,
                allowedTabSources: membership.allowedTabSources,
                adminCapabilities: membership.adminCapabilities,
                adminCapabilitySources: membership.adminCapabilitySources,
                adminAccess: true,
            },
            members: memberCounts,
            groups: { total: groupsCount },
            vaults: vaultCounts,
            invites: { pending: pendingInvitesCount },
            activity: {
                total: activityTotalCount,
                last24h: activityLast24h,
                recent: recentActivity.map((entry) => ({
                    id: entry.id,
                    actionType: entry.actionType,
                    targetType: entry.targetType || '',
                    targetId: entry.targetId || '',
                    createdAt: entry.createdAt.toISOString(),
                    actor: entry.actorMember
                        ? {
                            memberId: entry.actorMember.id,
                            role: entry.actorMember.role,
                        }
                        : null,
                })),
            },
            continuity: continuityCounts,
            policies: policies
                ? {
                    requireMfa: policies.requireMfa,
                    requireAdminPasskey: policies.requireAdminPasskey,
                    requireStepUpForExport: policies.requireStepUpForExport,
                    restrictExternalSharing: policies.restrictExternalSharing,
                    restrictQuickUnlock: policies.restrictQuickUnlock,
                    sessionTimeoutMinutes: policies.sessionTimeoutMinutes,
                    requireDeviceApproval: policies.requireDeviceApproval,
                    updatedAt: policies.updatedAt.toISOString(),
                }
                : null,
            generatedAt: new Date().toISOString(),
        });
    } catch (error) {
        console.error('admin overview failed');
        return errorResponse(res, 500, 'Unable to load admin overview.', 'ADMIN_OVERVIEW_FAILED');
    }
});

router.get('/organizations/:orgId/audit', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminAuditLogs(actorMembership)) {
            return errorResponse(res, 403, 'Audit read scope required.', 'ADMIN_FORBIDDEN');
        }

        const limit = clampInt(req.query?.limit, 1, 500, 100);
        const before = normalizeIsoDateOrEmpty(req.query?.before);
        const range = resolveAuditDateRangeFilters({
            from: req.query?.from,
            to: req.query?.to,
        });
        const where = {
            organizationId: orgId,
        };
        if (range.where.createdAt) {
            where.createdAt = {
                ...range.where.createdAt,
            };
        }
        if (before) {
            where.createdAt = {
                ...(where.createdAt || {}),
                lt: new Date(before),
            };
        }

        const rows = await prisma.organizationActivityLog.findMany({
            where,
            orderBy: [
                { createdAt: 'desc' },
                { id: 'desc' },
            ],
            take: limit,
            select: {
                id: true,
                actorMemberId: true,
                actionType: true,
                targetType: true,
                targetId: true,
                metadataJson: true,
                createdAt: true,
                actorMember: {
                    select: {
                        role: true,
                    },
                },
            },
        });
        const events = rows.map((row) => toAdminAuditLogResponse(row));
        return res.json({
            organizationId: orgId,
            filters: {
                from: range.from,
                to: range.to,
                before,
                limit,
            },
            count: events.length,
            nextBefore: events.length === limit ? events[events.length - 1].createdAt : '',
            events,
        });
    } catch (error) {
        console.error('admin audit list failed');
        return errorResponse(res, 500, 'Unable to load audit events.', 'ADMIN_AUDIT_LIST_FAILED');
    }
});

router.get(
    '/organizations/:orgId/audit/export',
    auth,
    requireAdminStepUp('ADMIN_AUDIT_EXPORT'),
    requireAdminEndpointPolicy('ADMIN_AUDIT_EXPORT'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminAuditLogs(actorMembership)) {
            return errorResponse(res, 403, 'Audit export scope required.', 'ADMIN_FORBIDDEN');
        }

        const limit = clampInt(req.query?.limit, 1, 5000, 2000);
        const range = resolveAuditDateRangeFilters({
            from: req.query?.from,
            to: req.query?.to,
        });
        const where = {
            organizationId: orgId,
        };
        if (range.where.createdAt) {
            where.createdAt = {
                ...range.where.createdAt,
            };
        }

        const rows = await prisma.organizationActivityLog.findMany({
            where,
            orderBy: [
                { createdAt: 'asc' },
                { id: 'asc' },
            ],
            take: limit,
            select: {
                id: true,
                organizationId: true,
                actorMemberId: true,
                actionType: true,
                targetType: true,
                targetId: true,
                metadataJson: true,
                createdAt: true,
                actorMember: {
                    select: {
                        role: true,
                    },
                },
            },
        });

        const records = rows.map((row) => {
            const event = toAdminAuditLogResponse(row);
            return {
                id: event.id,
                organizationId: sanitizeText(row.organizationId, 120),
                actorMemberId: event.actorMemberId,
                actorRole: event.actorRole,
                actionType: event.actionType,
                targetType: event.targetType,
                targetId: event.targetId,
                createdAt: event.createdAt,
                metadata: event.metadata,
            };
        });
        const integrity = buildAdminAuditExportIntegritySummary(records);
        const exportId = `aexp_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
        const exportedAt = new Date().toISOString();
        const payload = {
            v: 1,
            organizationId: orgId,
            exportId,
            exportedAt,
            exportedByMemberId: actorMembership.memberId,
            filters: {
                from: range.from,
                to: range.to,
                limit,
            },
            recordCount: records.length,
            oldestCreatedAt: records.length > 0 ? records[0].createdAt : '',
            newestCreatedAt: records.length > 0 ? records[records.length - 1].createdAt : '',
            integrity,
            records,
        };

        const signResult = adminAuditExportService.createSignedAuditExportEnvelope(payload);
        if (!signResult.ok) {
            return errorResponse(
                res,
                503,
                signResult.error || 'Admin audit export signing is not configured.',
                signResult.code || 'ADMIN_AUDIT_EXPORT_SIGNING_NOT_CONFIGURED'
            );
        }

        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_audit_export_generated',
                targetType: 'organization_audit_export',
                targetId: exportId,
                metadata: {
                    exportId,
                    recordCount: records.length,
                    chainValid: integrity.chainValid,
                    mismatchCount: integrity.mismatchCount,
                    keyId: sanitizeText(signResult.signature?.keyId, 120),
                },
            });
        });

        return res.json({
            organizationId: orgId,
            signedExport: signResult.signedExport,
        });
    } catch (error) {
        console.error('admin audit export failed');
        return errorResponse(res, 500, 'Unable to export audit events.', 'ADMIN_AUDIT_EXPORT_FAILED');
    }
});

router.post('/organizations/:orgId/audit/verify', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminAuditLogs(actorMembership)) {
            return errorResponse(res, 403, 'Audit read scope required.', 'ADMIN_FORBIDDEN');
        }

        const signedExport = toObjectOrEmpty(req.body?.signedExport || req.body);
        if (!signedExport || Object.keys(signedExport).length < 1) {
            return errorResponse(res, 400, 'signedExport payload is required.', 'ADMIN_VALIDATION_FAILED');
        }
        const exportOrgId = sanitizeText(signedExport.organizationId, 120);
        if (exportOrgId && exportOrgId !== orgId) {
            return errorResponse(res, 400, 'signedExport organizationId does not match route orgId.', 'ADMIN_VALIDATION_FAILED');
        }

        const verification = adminAuditExportService.verifySignedAuditExportEnvelope(signedExport);

        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_audit_export_verified',
                targetType: 'organization_audit_export',
                targetId: sanitizeText(signedExport.exportId, 120),
                metadata: {
                    valid: Boolean(verification.valid),
                    keyId: sanitizeText(verification.keyId, 120),
                    reason: sanitizeText(verification.reason, 240),
                },
            });
        });

        return res.json({
            organizationId: orgId,
            verification,
        });
    } catch (error) {
        console.error('admin audit export verify failed');
        return errorResponse(res, 500, 'Unable to verify audit export signature.', 'ADMIN_AUDIT_VERIFY_FAILED');
    }
});

router.get('/organizations/:orgId/approvals', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminApprovals(actorMembership) || !actorMembership.allowedTabs.includes('approvals-exceptions')) {
            return errorResponse(res, 403, 'Approval read scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const includeTerminal = String(req.query?.includeTerminal || '').trim().toLowerCase() === 'true';
        let records = await adminDualControlStore.listAdminDualControlApprovalsFromStore(prisma, orgId, {
            includeTerminal,
            limit: ADMIN_DUAL_CONTROL_MAX_RECORDS,
            allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
        });
        if (records.length < 1) {
            const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            records = Object.values(resolveAdminDualControlApprovalsFromMetadata(metadata, { includeTerminal }))
                .sort((left, right) => String(right.createdAt || '').localeCompare(String(left.createdAt || '')));
        }
        const approvals = records.map((record) => toAdminDualControlApprovalResponse(record));

        return res.json({
            organizationId: organization.id,
            approvals,
            updatedAt: organization.updatedAt.toISOString(),
        });
    } catch (error) {
        console.error('admin approvals list failed');
        return errorResponse(res, 500, 'Unable to load admin approvals.', 'ADMIN_APPROVAL_LIST_FAILED');
    }
});

router.post(
    '/organizations/:orgId/approvals',
    auth,
    requireAdminStepUp('ADMIN_CRITICAL_APPROVAL_CREATE'),
    requireAdminEndpointPolicy('ADMIN_CRITICAL_APPROVAL_CREATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canWriteAdminApprovals(actorMembership) || !actorMembership.allowedTabs.includes('approvals-exceptions')) {
            return errorResponse(res, 403, 'Approval write scope required.', 'ADMIN_FORBIDDEN');
        }

        const action = normalizeAdminDualControlAction(req.body?.action);
        if (!action) {
            return errorResponse(res, 400, 'Valid dual-control approval action is required.', 'ADMIN_VALIDATION_FAILED');
        }

        const tabScope = sanitizeText(ADMIN_DUAL_CONTROL_ACTION_TABS[action], 80);
        if (tabScope && !actorMembership.allowedTabs.includes(tabScope)) {
            return errorResponse(res, 403, 'Approval action out of delegated tab scope.', 'ADMIN_FORBIDDEN');
        }

        const requestedReason = sanitizeText(req.body?.reason, 280);
        if (requestedReason.length < ADMIN_DUAL_CONTROL_REASON_MIN_LENGTH) {
            return errorResponse(
                res,
                400,
                `Dual-control approval reason is required (minimum ${ADMIN_DUAL_CONTROL_REASON_MIN_LENGTH} characters).`,
                'ADMIN_VALIDATION_FAILED'
            );
        }

        const nowMs = Date.now();
        const expiresAt = normalizeAdminDualControlApprovalExpiresAt(req.body?.expiresAt, nowMs);
        if (expiresAt === null) {
            return errorResponse(res, 400, 'Invalid dual-control approval expiry.', 'ADMIN_VALIDATION_FAILED');
        }
        if (expiresAt === '__expiry_too_far__') {
            return errorResponse(
                res,
                400,
                `Dual-control approval expiry cannot exceed ${ADMIN_DUAL_CONTROL_MAX_TTL_HOURS} hours.`,
                'ADMIN_VALIDATION_FAILED'
            );
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const targetMemberId = sanitizeText(req.body?.targetMemberId, 120);
        const targetType = action === ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT
            ? 'organization_member'
            : 'organization_billing';
        if (action === ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT && !targetMemberId) {
            return errorResponse(res, 400, 'targetMemberId is required for delegated persona security assignment approval.', 'ADMIN_VALIDATION_FAILED');
        }

        const subject = buildAdminDualControlSubject(action, {
            organizationId: orgId,
            targetMemberId,
            personas: req.body?.personas,
        });
        if (
            action === ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT
            && !Array.isArray(subject.personas || [])
        ) {
            return errorResponse(res, 400, 'Invalid delegated persona approval subject.', 'ADMIN_VALIDATION_FAILED');
        }
        if (
            action === ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT
            && !subject.personas.includes('security_admin')
        ) {
            return errorResponse(res, 400, 'Delegated persona dual-control approval must target security_admin assignment.', 'ADMIN_VALIDATION_FAILED');
        }

        const subjectDigest = createAdminDualControlSubjectDigest(action, subject);
        const approvalRecord = {
            id: createAdminDualControlApprovalId(),
            action,
            status: 'pending',
            targetType,
            targetId: targetMemberId || orgId,
            requestedByMemberId: actorMembership.memberId,
            requestedReason,
            createdAt: new Date(nowMs).toISOString(),
            expiresAt,
            subjectDigest,
        };

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const legacyAssignmentRecords = resolveDelegatedPersonaAssignmentRecordsFromMetadata(
            metadata,
            { includeExpired: true }
        );
        const metadataHasLegacyAssignments = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_PERSONA_METADATA_KEY]
        );
        const metadataHasLegacyApprovals = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_DUAL_CONTROL_METADATA_KEY]
        );
        let persistedApproval = null;

        await prisma.$transaction(async (tx) => {
            await adminDualControlStore.migrateMetadataApprovalsToStore(tx, {
                organizationId: orgId,
                approvals: resolveAdminDualControlApprovalsFromMetadata(metadata, { includeTerminal: true }),
                allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
            });
            persistedApproval = await adminDualControlStore.createAdminDualControlApprovalInStore(tx, {
                organizationId: orgId,
                record: approvalRecord,
                allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
            });
            if (metadataHasLegacyApprovals) {
                const nextMetadata = {
                    ...metadata,
                };
                delete nextMetadata[ADMIN_DUAL_CONTROL_METADATA_KEY];
                await tx.organization.update({
                    where: { id: orgId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
            }
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_critical_approval_requested',
                targetType,
                targetId: approvalRecord.id,
                metadata: {
                    action,
                    approvalId: approvalRecord.id,
                    targetId: approvalRecord.targetId,
                    expiresAt,
                },
            });
        });
        if (!persistedApproval) {
            return errorResponse(res, 500, 'Unable to create dual-control approval.', 'ADMIN_APPROVAL_CREATE_FAILED');
        }

        return res.status(201).json({
            organizationId: orgId,
            approval: toAdminDualControlApprovalResponse(persistedApproval),
        });
    } catch (error) {
        console.error('admin approval create failed');
        return errorResponse(res, 500, 'Unable to create dual-control approval.', 'ADMIN_APPROVAL_CREATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/approvals/:approvalId/approve',
    auth,
    requireAdminStepUp('ADMIN_CRITICAL_APPROVAL_APPROVE'),
    requireAdminEndpointPolicy('ADMIN_CRITICAL_APPROVAL_APPROVE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const approvalId = sanitizeText(req.params.approvalId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !approvalId) {
            return errorResponse(res, 400, 'orgId and approvalId are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canWriteAdminApprovals(actorMembership) || !actorMembership.allowedTabs.includes('approvals-exceptions')) {
            return errorResponse(res, 403, 'Approval write scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const metadataHasLegacyApprovals = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_DUAL_CONTROL_METADATA_KEY]
        );
        const decisionReason = sanitizeText(req.body?.reason, 280);
        let approveResult = null;

        await prisma.$transaction(async (tx) => {
            await adminDualControlStore.migrateMetadataApprovalsToStore(tx, {
                organizationId: orgId,
                approvals: resolveAdminDualControlApprovalsFromMetadata(metadata, { includeTerminal: true }),
                allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
            });
            approveResult = await adminDualControlStore.approveAdminDualControlApprovalInStore(tx, {
                organizationId: orgId,
                approvalId,
                actorMemberId: actorMembership.memberId,
                decisionReason,
                allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
            });
            if (!approveResult?.ok) {
                return;
            }
            if (metadataHasLegacyApprovals) {
                const nextMetadata = {
                    ...metadata,
                };
                delete nextMetadata[ADMIN_DUAL_CONTROL_METADATA_KEY];
                await tx.organization.update({
                    where: { id: orgId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
            }
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_critical_approval_approved',
                targetType: approveResult.approval?.targetType || 'organization_approval',
                targetId: approvalId,
                metadata: {
                    action: approveResult.approval?.action || '',
                    approvalId,
                    requestedByMemberId: approveResult.approval?.requestedByMemberId || '',
                },
            });
        });
        if (!approveResult?.ok) {
            return errorResponse(
                res,
                Number(approveResult?.statusCode || 409),
                String(approveResult?.error || 'Unable to approve dual-control request.'),
                String(approveResult?.code || 'ADMIN_APPROVAL_CONFLICT')
            );
        }

        return res.json({
            organizationId: orgId,
            approval: toAdminDualControlApprovalResponse(approveResult.approval || {}),
        });
    } catch (error) {
        console.error('admin approval approve failed');
        return errorResponse(res, 500, 'Unable to approve dual-control request.', 'ADMIN_APPROVAL_APPROVE_FAILED');
    }
});

router.get('/organizations/:orgId/policies', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('policies') || !canReadAdminPolicies(actorMembership)) {
            return errorResponse(res, 403, 'Policy read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/policies',
            path: '',
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin policy read failed');
        return errorResponse(res, 500, 'Unable to load policy settings.', 'ADMIN_POLICY_READ_FAILED');
    }
});

router.put(
    '/organizations/:orgId/policies',
    auth,
    requireAdminStepUp('ADMIN_POLICY_UPDATE'),
    requireAdminEndpointPolicy('ADMIN_POLICY_UPDATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('policies') || !canWriteAdminPolicies(actorMembership)) {
            return errorResponse(res, 403, 'Policy write scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'PUT',
            basePath: '/policies',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin policy update failed');
        return errorResponse(res, 500, 'Unable to update policy settings.', 'ADMIN_POLICY_UPDATE_FAILED');
    }
});

router.post('/organizations/:orgId/policies/evaluate', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('policies') || !canReadAdminPolicies(actorMembership)) {
            return errorResponse(res, 403, 'Policy read scope required.', 'ADMIN_FORBIDDEN');
        }

        const action = sanitizeText(req.body?.action, 120) || 'ADMIN_POLICY_UPDATE';
        const decision = await evaluateAdminEndpointPolicy({
            organizationId: orgId,
            userId,
            action,
            authSession: req.authSession,
            sessionDeviceId: req.user?.sessionDeviceId,
        });

        return res.json({
            organizationId: orgId,
            action: decision.action,
            decision,
            evaluatedAt: new Date().toISOString(),
        });
    } catch (error) {
        console.error('admin policy evaluate failed');
        return errorResponse(res, 500, 'Unable to evaluate policy requirements.', 'ADMIN_POLICY_EVALUATE_FAILED');
    }
});

router.get('/organizations/:orgId/reports/evidence-packs', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('audit-logs')
            || actorMembership.allowedTabs.includes('policies');
        if (!hasReadTab || !canReadAdminReports(actorMembership)) {
            return errorResponse(res, 403, 'Report evidence read scope required.', 'ADMIN_FORBIDDEN');
        }

        const query = new URLSearchParams();
        const limit = clampInt(req.query?.limit, 1, 100, 20);
        query.set('limit', String(limit));
        const reportType = sanitizeText(req.query?.type, 64).toLowerCase();
        if (reportType) query.set('type', reportType);
        const queryString = query.toString();

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/evidence-packs',
            path: queryString ? `?${queryString}` : '',
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report evidence-pack list failed');
        return errorResponse(res, 500, 'Unable to load evidence packs.', 'ADMIN_REPORT_EVIDENCE_LIST_FAILED');
    }
});

router.get(
    '/organizations/:orgId/reports/evidence-packs/:evidencePackId/export',
    auth,
    requireAdminStepUp('ADMIN_REPORT_EVIDENCE_PACK_EXPORT'),
    requireAdminEndpointPolicy('ADMIN_REPORT_EVIDENCE_PACK_EXPORT'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const evidencePackId = sanitizeText(req.params.evidencePackId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !evidencePackId) {
            return errorResponse(res, 400, 'Organization id and evidence pack id are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasAdminReportReadTab(actorMembership) || !canGenerateAdminReports(actorMembership)) {
            return errorResponse(res, 403, 'Evidence-pack export scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/evidence-packs',
            path: `/${encodeURIComponent(evidencePackId)}/export`,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report evidence-pack export failed');
        return errorResponse(res, 500, 'Unable to export evidence pack.', 'ADMIN_REPORT_EVIDENCE_EXPORT_FAILED');
    }
});

router.post('/organizations/:orgId/reports/evidence-packs/export/verify', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasAdminReportReadTab(actorMembership) || !canReadAdminReports(actorMembership)) {
            return errorResponse(res, 403, 'Evidence-pack verification read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            basePath: '/reports/evidence-packs/export/verify',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report evidence-pack export verify failed');
        return errorResponse(res, 500, 'Unable to verify evidence-pack export signature.', 'ADMIN_REPORT_EVIDENCE_EXPORT_VERIFY_FAILED');
    }
});

router.get('/organizations/:orgId/reports/evidence-packs/automation', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('audit-logs')
            || actorMembership.allowedTabs.includes('policies');
        if (!hasReadTab || !canReadAdminReports(actorMembership)) {
            return errorResponse(res, 403, 'Report evidence read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/evidence-packs/automation',
            path: '',
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report evidence-pack automation read failed');
        return errorResponse(res, 500, 'Unable to load evidence-pack automation settings.', 'ADMIN_REPORT_EVIDENCE_AUTOMATION_READ_FAILED');
    }
});

router.put(
    '/organizations/:orgId/reports/evidence-packs/automation',
    auth,
    requireAdminStepUp('ADMIN_REPORT_EVIDENCE_PACK_AUTOMATION_UPDATE'),
    requireAdminEndpointPolicy('ADMIN_REPORT_EVIDENCE_PACK_AUTOMATION_UPDATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('policies') || !canWriteAdminReportAutomation(actorMembership)) {
            return errorResponse(res, 403, 'Evidence-pack automation write scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'PUT',
            basePath: '/reports/evidence-packs/automation',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report evidence-pack automation update failed');
        return errorResponse(res, 500, 'Unable to update evidence-pack automation settings.', 'ADMIN_REPORT_EVIDENCE_AUTOMATION_UPDATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/reports/evidence-packs/generate',
    auth,
    requireAdminStepUp('ADMIN_REPORT_EVIDENCE_PACK_GENERATE'),
    requireAdminEndpointPolicy('ADMIN_REPORT_EVIDENCE_PACK_GENERATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasRunTab = actorMembership.allowedTabs.includes('audit-logs')
            || actorMembership.allowedTabs.includes('policies');
        if (!hasRunTab || !canGenerateAdminReports(actorMembership)) {
            return errorResponse(res, 403, 'Evidence-pack generation scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            basePath: '/reports/evidence-packs/generate',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report evidence-pack generate failed');
        return errorResponse(res, 500, 'Unable to generate evidence pack.', 'ADMIN_REPORT_EVIDENCE_GENERATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/reports/generate',
    auth,
    requireAdminStepUp('ADMIN_REPORT_GENERATE'),
    requireAdminEndpointPolicy('ADMIN_REPORT_GENERATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasRunTab = actorMembership.allowedTabs.includes('audit-logs')
            || actorMembership.allowedTabs.includes('policies');
        if (!hasRunTab || !canGenerateAdminReports(actorMembership)) {
            return errorResponse(res, 403, 'Report generation scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            basePath: '/reports/generate',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report generate failed');
        return errorResponse(res, 500, 'Unable to generate report.', 'ADMIN_REPORT_GENERATE_FAILED');
    }
});

router.get('/organizations/:orgId/reports/compliance', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminReportCompliance(actorMembership)) {
            return errorResponse(res, 403, 'Compliance-report read scope required.', 'ADMIN_FORBIDDEN');
        }

        const query = new URLSearchParams();
        const limit = clampInt(req.query?.limit, 1, 300, 50);
        query.set('limit', String(limit));
        const status = sanitizeText(req.query?.status, 64).toLowerCase();
        if (status) query.set('status', status);
        const queryString = query.toString();

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/compliance',
            path: queryString ? `?${queryString}` : '',
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report compliance read failed');
        return errorResponse(res, 500, 'Unable to load compliance report state.', 'ADMIN_REPORT_COMPLIANCE_READ_FAILED');
    }
});

router.get(
    '/organizations/:orgId/reports/compliance/export',
    auth,
    requireAdminStepUp('ADMIN_REPORT_COMPLIANCE_EXPORT'),
    requireAdminEndpointPolicy('ADMIN_REPORT_COMPLIANCE_EXPORT'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminReportCompliance(actorMembership)) {
            return errorResponse(res, 403, 'Compliance export scope required.', 'ADMIN_FORBIDDEN');
        }

        const filters = {
            framework: normalizeAdminComplianceControlMappingFramework(req.query?.framework),
            reportType: normalizeAdminComplianceReportType(req.query?.reportType || req.query?.type),
            query: normalizeAdminComplianceSearch(req.query?.query || req.query?.q),
            controlStatus: normalizeAdminComplianceControlMappingStatus(req.query?.controlStatus || req.query?.mappingStatus),
            attestationStatus: normalizeAdminComplianceAttestationStatus(req.query?.attestationStatus || req.query?.status),
            mappingId: sanitizeText(req.query?.mappingId, 120),
            controlId: sanitizeText(req.query?.controlId, 120),
            evidencePackId: sanitizeText(req.query?.evidencePackId, 120),
            controlLimit: clampInt(req.query?.controlLimit, 1, 400, 400),
            attestationLimit: clampInt(req.query?.attestationLimit, 1, 300, 300),
        };

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/compliance',
            path: '?limit=300',
        });
        if (proxyResult.status < 200 || proxyResult.status >= 300) {
            return res.status(proxyResult.status).json(proxyResult.body);
        }

        const mappedControls = filterAdminComplianceControlMappings(proxyResult.body?.controlMappings, {
            framework: filters.framework,
            status: filters.controlStatus,
            reportType: filters.reportType,
            query: filters.query,
            limit: filters.controlLimit,
        });
        const attestations = filterAdminComplianceAttestations(proxyResult.body?.attestations, {
            status: filters.attestationStatus,
            framework: filters.framework,
            reportType: filters.reportType,
            mappingId: filters.mappingId,
            controlId: filters.controlId,
            evidencePackId: filters.evidencePackId,
            query: filters.query,
            limit: filters.attestationLimit,
        });
        const exportId = `comp_exp_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
        const exportedAt = new Date().toISOString();
        const payload = {
            v: 1,
            kind: 'zerokey-admin-compliance-export-v1',
            exportId,
            organizationId: orgId,
            exportedAt,
            exportedByMemberId: actorMembership.memberId,
            filters,
            stats: proxyResult.body?.stats || {},
            reviewWorkflow: proxyResult.body?.reviewWorkflow || {},
            recordCount: {
                controlMappings: mappedControls.rows.length,
                attestations: attestations.rows.length,
            },
            sourceTotals: {
                controlMappings: mappedControls.total,
                attestations: attestations.total,
            },
            controlMappings: mappedControls.rows,
            attestations: attestations.rows,
        };
        const signResult = adminAuditExportService.createSignedAuditExportEnvelope(payload);
        if (!signResult.ok) {
            return errorResponse(
                res,
                500,
                signResult.error || 'Compliance export signing is not configured.',
                signResult.code || 'ADMIN_REPORT_COMPLIANCE_EXPORT_SIGNING_NOT_CONFIGURED'
            );
        }

        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_report_compliance_export_generated',
                targetType: 'organization_compliance_export',
                targetId: exportId,
                metadata: {
                    exportId,
                    filters,
                    controlMappingCount: mappedControls.rows.length,
                    attestationCount: attestations.rows.length,
                    signatureAlgorithm: sanitizeText(signResult.signature?.algorithm, 80),
                    signatureKeyId: sanitizeText(signResult.signature?.keyId, 120),
                    payloadDigest: sanitizeText(signResult.signature?.payloadDigest, 400),
                },
            });
        });

        return res.json({
            organizationId: orgId,
            signedExport: signResult.signedExport,
        });
    } catch (error) {
        console.error('admin report compliance export failed');
        return errorResponse(res, 500, 'Unable to export compliance workflow.', 'ADMIN_REPORT_COMPLIANCE_EXPORT_FAILED');
    }
});

router.post('/organizations/:orgId/reports/compliance/export/verify', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminReportCompliance(actorMembership)) {
            return errorResponse(res, 403, 'Compliance export verify scope required.', 'ADMIN_FORBIDDEN');
        }

        const signedExport = toObjectOrEmpty(req.body?.signedExport || req.body);
        if (!signedExport || Object.keys(signedExport).length < 1) {
            return errorResponse(res, 400, 'signedExport payload is required.', 'ADMIN_VALIDATION_FAILED');
        }
        const exportOrgId = sanitizeText(signedExport.organizationId, 120);
        if (exportOrgId && exportOrgId !== orgId) {
            return errorResponse(res, 400, 'signedExport organizationId does not match route orgId.', 'ADMIN_VALIDATION_FAILED');
        }
        if (sanitizeText(signedExport.kind, 120) !== 'zerokey-admin-compliance-export-v1') {
            return errorResponse(res, 400, 'signedExport kind is not a compliance export.', 'ADMIN_VALIDATION_FAILED');
        }

        const verification = adminAuditExportService.verifySignedAuditExportEnvelope(signedExport);
        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_report_compliance_export_verified',
                targetType: 'organization_compliance_export',
                targetId: sanitizeText(signedExport.exportId, 120),
                metadata: {
                    valid: Boolean(verification.valid),
                    reason: sanitizeText(verification.reason, 240),
                    payloadDigest: sanitizeText(verification.payloadDigest, 400),
                    keyId: sanitizeText(verification.keyId, 120),
                },
            });
        });

        return res.json({
            organizationId: orgId,
            verification,
        });
    } catch (error) {
        console.error('admin report compliance export verify failed');
        return errorResponse(res, 500, 'Unable to verify compliance export signature.', 'ADMIN_REPORT_COMPLIANCE_EXPORT_VERIFY_FAILED');
    }
});

router.get('/organizations/:orgId/reports/compliance/control-mappings', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminReportCompliance(actorMembership)) {
            return errorResponse(res, 403, 'Compliance control-mapping read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/compliance',
            path: '?limit=300',
        });
        if (proxyResult.status < 200 || proxyResult.status >= 300) {
            return res.status(proxyResult.status).json(proxyResult.body);
        }

        const filtered = filterAdminComplianceControlMappings(proxyResult.body?.controlMappings, {
            framework: req.query?.framework,
            status: req.query?.status,
            reportType: req.query?.reportType || req.query?.type,
            query: req.query?.query || req.query?.q,
            limit: req.query?.limit,
        });
        return res.json({
            organizationId: orgId,
            controlMappings: filtered.rows,
            total: filtered.total,
            filters: filtered.filters,
            stats: proxyResult.body?.stats || {},
            updatedAt: proxyResult.body?.updatedAt || '',
        });
    } catch (error) {
        console.error('admin report compliance control-mappings read failed');
        return errorResponse(res, 500, 'Unable to load compliance control mappings.', 'ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPINGS_READ_FAILED');
    }
});

router.put(
    '/organizations/:orgId/reports/compliance/control-mappings',
    auth,
    requireAdminStepUp('ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPINGS_UPDATE'),
    requireAdminEndpointPolicy('ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPINGS_UPDATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canWriteAdminReportComplianceControlMappings(actorMembership)) {
            return errorResponse(res, 403, 'Compliance control-mapping write scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'PUT',
            basePath: '/reports/compliance/control-mappings',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report compliance control-mappings update failed');
        return errorResponse(res, 500, 'Unable to update compliance control mappings.', 'ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPINGS_UPDATE_FAILED');
    }
});

router.get('/organizations/:orgId/reports/compliance/review-workflow', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminReportCompliance(actorMembership)) {
            return errorResponse(res, 403, 'Compliance review-workflow read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/compliance/review-workflow',
            path: '',
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report compliance review-workflow read failed');
        return errorResponse(res, 500, 'Unable to load compliance review workflow.', 'ADMIN_REPORT_COMPLIANCE_REVIEW_WORKFLOW_READ_FAILED');
    }
});

router.put(
    '/organizations/:orgId/reports/compliance/review-workflow',
    auth,
    requireAdminStepUp('ADMIN_REPORT_COMPLIANCE_REVIEW_WORKFLOW_UPDATE'),
    requireAdminEndpointPolicy('ADMIN_REPORT_COMPLIANCE_REVIEW_WORKFLOW_UPDATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canWriteAdminReportComplianceReviewWorkflow(actorMembership)) {
            return errorResponse(res, 403, 'Compliance review-workflow write scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'PUT',
            basePath: '/reports/compliance/review-workflow',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report compliance review-workflow update failed');
        return errorResponse(res, 500, 'Unable to update compliance review workflow.', 'ADMIN_REPORT_COMPLIANCE_REVIEW_WORKFLOW_UPDATE_FAILED');
    }
});

router.get('/organizations/:orgId/reports/compliance/attestations', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminReportCompliance(actorMembership)) {
            return errorResponse(res, 403, 'Compliance attestation read scope required.', 'ADMIN_FORBIDDEN');
        }

        const query = new URLSearchParams();
        query.set('limit', '300');
        const status = normalizeAdminComplianceAttestationStatus(req.query?.status);
        if (status) query.set('status', status);
        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/compliance',
            path: `?${query.toString()}`,
        });
        if (proxyResult.status < 200 || proxyResult.status >= 300) {
            return res.status(proxyResult.status).json(proxyResult.body);
        }

        const filtered = filterAdminComplianceAttestations(proxyResult.body?.attestations, {
            status,
            framework: req.query?.framework,
            reportType: req.query?.reportType || req.query?.type,
            mappingId: req.query?.mappingId,
            controlId: req.query?.controlId,
            evidencePackId: req.query?.evidencePackId,
            query: req.query?.query || req.query?.q,
            limit: req.query?.limit,
        });
        return res.json({
            organizationId: orgId,
            attestations: filtered.rows,
            total: filtered.total,
            filters: filtered.filters,
            stats: proxyResult.body?.stats || {},
            reviewWorkflow: proxyResult.body?.reviewWorkflow || {},
            updatedAt: proxyResult.body?.updatedAt || '',
        });
    } catch (error) {
        console.error('admin report compliance attestations read failed');
        return errorResponse(res, 500, 'Unable to load compliance attestations.', 'ADMIN_REPORT_COMPLIANCE_ATTESTATIONS_READ_FAILED');
    }
});

router.get('/organizations/:orgId/reports/compliance/attestations/:attestationId', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const attestationId = sanitizeText(req.params.attestationId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !attestationId) {
            return errorResponse(res, 400, 'Organization id and attestation id are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminReportCompliance(actorMembership)) {
            return errorResponse(res, 403, 'Compliance attestation read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/reports/compliance',
            path: '?limit=300',
        });
        if (proxyResult.status < 200 || proxyResult.status >= 300) {
            return res.status(proxyResult.status).json(proxyResult.body);
        }

        const attestation = (Array.isArray(proxyResult.body?.attestations) ? proxyResult.body.attestations : [])
            .find((entry) => String(entry?.id || '') === attestationId);
        if (!attestation) {
            return errorResponse(res, 404, 'Compliance attestation not found.', 'ADMIN_REPORT_COMPLIANCE_ATTESTATION_NOT_FOUND');
        }
        return res.json({
            organizationId: orgId,
            attestation,
            stats: proxyResult.body?.stats || {},
            reviewWorkflow: proxyResult.body?.reviewWorkflow || {},
            updatedAt: proxyResult.body?.updatedAt || '',
        });
    } catch (error) {
        console.error('admin report compliance attestation detail read failed');
        return errorResponse(res, 500, 'Unable to load compliance attestation.', 'ADMIN_REPORT_COMPLIANCE_ATTESTATION_READ_FAILED');
    }
});

router.post(
    '/organizations/:orgId/reports/compliance/attestations',
    auth,
    requireAdminStepUp('ADMIN_REPORT_COMPLIANCE_ATTESTATION_CREATE'),
    requireAdminEndpointPolicy('ADMIN_REPORT_COMPLIANCE_ATTESTATION_CREATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canCreateAdminReportComplianceAttestation(actorMembership)) {
            return errorResponse(res, 403, 'Compliance attestation create scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            basePath: '/reports/compliance/attestations',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report compliance attestation create failed');
        return errorResponse(res, 500, 'Unable to create compliance attestation.', 'ADMIN_REPORT_COMPLIANCE_ATTESTATION_CREATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/reports/compliance/attestations/:attestationId/decision',
    auth,
    requireAdminStepUp('ADMIN_REPORT_COMPLIANCE_ATTESTATION_DECISION'),
    requireAdminEndpointPolicy('ADMIN_REPORT_COMPLIANCE_ATTESTATION_DECISION'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const attestationId = sanitizeText(req.params.attestationId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !attestationId) {
            return errorResponse(res, 400, 'Organization id and attestation id are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canDecideAdminReportComplianceAttestation(actorMembership)) {
            return errorResponse(res, 403, 'Compliance attestation decision scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            basePath: '/reports/compliance/attestations',
            path: `/${encodeURIComponent(attestationId)}/decision`,
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin report compliance attestation decision failed');
        return errorResponse(res, 500, 'Unable to submit compliance attestation decision.', 'ADMIN_REPORT_COMPLIANCE_ATTESTATION_DECISION_FAILED');
    }
});

router.get('/organizations/:orgId/identity', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('identity-integrations') || !canReadAdminIdentity(actorMembership)) {
            return errorResponse(res, 403, 'Identity read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/settings/identity',
            path: '',
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin identity read failed');
        return errorResponse(res, 500, 'Unable to load identity settings.', 'ADMIN_IDENTITY_READ_FAILED');
    }
});

router.put(
    '/organizations/:orgId/identity',
    auth,
    requireAdminStepUp('ADMIN_IDENTITY_SETTINGS_UPDATE'),
    requireAdminEndpointPolicy('ADMIN_IDENTITY_SETTINGS_UPDATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('identity-integrations') || !canWriteAdminIdentity(actorMembership)) {
            return errorResponse(res, 403, 'Identity write scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'PUT',
            basePath: '/settings/identity',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin identity update failed');
        return errorResponse(res, 500, 'Unable to update identity settings.', 'ADMIN_IDENTITY_UPDATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/scim/sync',
    auth,
    requireAdminStepUp('ADMIN_SCIM_SYNC_RUN'),
    requireAdminEndpointPolicy('ADMIN_SCIM_SYNC_RUN'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('identity-integrations') || !canWriteAdminIdentity(actorMembership)) {
            return errorResponse(res, 403, 'SCIM sync write scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            basePath: '/identity/scim-sync-now',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin scim sync failed');
        return errorResponse(res, 500, 'Unable to run SCIM sync.', 'ADMIN_SCIM_SYNC_FAILED');
    }
});

router.post(
    '/organizations/:orgId/identity/test',
    auth,
    requireAdminStepUp('ADMIN_IDENTITY_PROVIDER_TEST'),
    requireAdminEndpointPolicy('ADMIN_IDENTITY_PROVIDER_TEST'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('identity-integrations') || !canWriteAdminIdentity(actorMembership)) {
            return errorResponse(res, 403, 'Identity provider test scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            basePath: '/identity/providers/test',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin identity provider test failed');
        return errorResponse(res, 500, 'Unable to run identity provider test.', 'ADMIN_IDENTITY_TEST_FAILED');
    }
});

router.get('/organizations/:orgId/continuity', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('recovery-continuity') || !canReadAdminContinuity(actorMembership)) {
            return errorResponse(res, 403, 'Continuity read scope required.', 'ADMIN_FORBIDDEN');
        }

        const query = new URLSearchParams();
        const includeArchivedRaw = String(req.query?.includeArchived || '').trim().toLowerCase();
        if (includeArchivedRaw === 'true') {
            query.set('includeArchived', 'true');
        }

        const queryString = query.toString();
        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/continuity/packages',
            path: queryString ? `?${queryString}` : '',
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin continuity read failed');
        return errorResponse(res, 500, 'Unable to load continuity packages.', 'ADMIN_CONTINUITY_READ_FAILED');
    }
});

router.post(
    '/organizations/:orgId/continuity/packages',
    auth,
    requireAdminStepUp('ADMIN_CONTINUITY_PACKAGE_CREATE'),
    requireAdminEndpointPolicy('ADMIN_CONTINUITY_PACKAGE_CREATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('recovery-continuity') || !canWriteAdminContinuity(actorMembership)) {
            return errorResponse(res, 403, 'Continuity write scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            basePath: '/continuity/packages',
            path: '',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin continuity create failed');
        return errorResponse(res, 500, 'Unable to create continuity package.', 'ADMIN_CONTINUITY_CREATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/continuity/packages/:packageId/status',
    auth,
    requireAdminStepUp('ADMIN_CONTINUITY_PACKAGE_STATUS_UPDATE'),
    requireAdminEndpointPolicy('ADMIN_CONTINUITY_PACKAGE_STATUS_UPDATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const packageId = sanitizeText(req.params.packageId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !packageId) {
            return errorResponse(res, 400, 'orgId and packageId are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('recovery-continuity') || !canWriteAdminContinuity(actorMembership)) {
            return errorResponse(res, 403, 'Continuity write scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'PUT',
            basePath: '/continuity/packages',
            path: `/${encodeURIComponent(packageId)}/status`,
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin continuity status update failed');
        return errorResponse(res, 500, 'Unable to update continuity package status.', 'ADMIN_CONTINUITY_STATUS_UPDATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/break-glass/test',
    auth,
    requireAdminStepUp('ADMIN_BREAK_GLASS_TEST'),
    requireAdminEndpointPolicy('ADMIN_BREAK_GLASS_TEST'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('recovery-continuity') || !canWriteAdminContinuity(actorMembership)) {
            return errorResponse(res, 403, 'Break-glass test requires continuity-write scope.', 'ADMIN_FORBIDDEN');
        }

        const minRequired = clampInt(req.body?.minRequired, 1, 10, 2);
        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/settings/identity',
            path: '',
        });
        if (!proxyResult.ok) {
            return res.status(proxyResult.status).json(proxyResult.body);
        }

        const identitySettings = toObjectOrEmpty(proxyResult.body?.settings);
        const breakGlassAccounts = Array.isArray(identitySettings.breakGlassAccounts)
            ? identitySettings.breakGlassAccounts
                .map((entry) => sanitizeText(entry, 255))
                .filter(Boolean)
            : [];
        const coverageCount = breakGlassAccounts.length;
        const passed = coverageCount >= minRequired;
        const status = passed ? 'pass' : (coverageCount > 0 ? 'warning' : 'fail');
        const testedAt = new Date().toISOString();

        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_break_glass_test_run',
                targetType: 'organization_identity_settings',
                targetId: orgId,
                metadata: {
                    status,
                    passed,
                    minRequired,
                    breakGlassCoverage: coverageCount,
                },
            });
        });

        return res.json({
            organizationId: orgId,
            status,
            passed,
            testedAt,
            minRequired,
            coverage: {
                required: minRequired,
                actual: coverageCount,
                accounts: breakGlassAccounts,
            },
            recommendations: passed
                ? []
                : [
                    `Configure at least ${minRequired} break-glass owner account(s) before enforcing strict continuity policy.`,
                ],
        });
    } catch (error) {
        console.error('admin break-glass test failed');
        return errorResponse(res, 500, 'Unable to run break-glass readiness test.', 'ADMIN_BREAK_GLASS_TEST_FAILED');
    }
});

router.get('/organizations/:orgId/incidents', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('recovery-continuity')
            || actorMembership.allowedTabs.includes('audit-logs');
        if (!hasReadTab || !canReadAdminIncidents(actorMembership)) {
            return errorResponse(res, 403, 'Incident read scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const includeClosed = String(req.query?.includeClosed || '').trim().toLowerCase() === 'true';
        const statusFilter = adminIncidentService.normalizeIncidentStatus(req.query?.status, '');
        const severityFilter = adminIncidentService.normalizeIncidentSeverity(req.query?.severity, '');
        const categoryFilter = adminIncidentService.normalizeIncidentCategory(req.query?.category, '');
        const ownerMemberIdFilter = sanitizeText(req.query?.ownerMemberId, 120);
        const responderMemberIdFilter = sanitizeText(req.query?.responderMemberId, 120);
        const queryFilter = sanitizeText(req.query?.q || req.query?.query, 120);
        const limit = clampInt(req.query?.limit, 1, ADMIN_INCIDENT_MAX_CASES, 50);
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        await prisma.$transaction(async (tx) => {
            await adminIncidentService.migrateMetadataIncidentCasesToTable(tx, {
                organizationId: organization.id,
                metadata,
            });
        });
        const incidents = await adminIncidentService.listAdminIncidentCasesFromStore(prisma, organization.id, {
            includeClosed,
            status: statusFilter,
            severity: severityFilter,
            category: categoryFilter,
            ownerMemberId: ownerMemberIdFilter,
            responderMemberId: responderMemberIdFilter,
            query: queryFilter,
            limit,
        });
        const summary = {
            total: incidents.length,
            open: incidents.filter((row) => String(row?.status || '') !== 'closed').length,
            critical: incidents.filter((row) => String(row?.severity || '') === 'critical').length,
        };

        return res.json({
            organizationId: organization.id,
            incidents,
            summary,
            filters: {
                includeClosed,
                status: statusFilter,
                severity: severityFilter,
                category: categoryFilter,
                ownerMemberId: ownerMemberIdFilter,
                responderMemberId: responderMemberIdFilter,
                q: queryFilter,
                limit,
            },
            updatedAt: organization.updatedAt.toISOString(),
        });
    } catch (error) {
        console.error('admin incident list failed');
        return errorResponse(res, 500, 'Unable to load incident cases.', 'ADMIN_INCIDENT_LIST_FAILED');
    }
});

router.get(
    '/organizations/:orgId/incidents/export',
    auth,
    requireAdminStepUp('ADMIN_INCIDENT_CASE_EXPORT'),
    requireAdminEndpointPolicy('ADMIN_INCIDENT_CASE_EXPORT'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('recovery-continuity')
            || actorMembership.allowedTabs.includes('audit-logs');
        if (!hasReadTab || !canReadAdminIncidents(actorMembership)) {
            return errorResponse(res, 403, 'Incident export scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const filters = {
            includeClosed: String(req.query?.includeClosed || '').trim().toLowerCase() === 'true',
            status: adminIncidentService.normalizeIncidentStatus(req.query?.status, ''),
            severity: adminIncidentService.normalizeIncidentSeverity(req.query?.severity, ''),
            category: adminIncidentService.normalizeIncidentCategory(req.query?.category, ''),
            ownerMemberId: sanitizeText(req.query?.ownerMemberId, 120),
            responderMemberId: sanitizeText(req.query?.responderMemberId, 120),
            q: sanitizeText(req.query?.q || req.query?.query, 120),
            limit: clampInt(req.query?.limit, 1, ADMIN_INCIDENT_MAX_CASES, 200),
        };
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        await prisma.$transaction(async (tx) => {
            await adminIncidentService.migrateMetadataIncidentCasesToTable(tx, {
                organizationId: orgId,
                metadata,
            });
        });
        const incidents = await adminIncidentService.listAdminIncidentCasesFromStore(prisma, orgId, {
            includeClosed: filters.includeClosed,
            status: filters.status,
            severity: filters.severity,
            category: filters.category,
            ownerMemberId: filters.ownerMemberId,
            responderMemberId: filters.responderMemberId,
            query: filters.q,
            limit: filters.limit,
        });
        const exportId = `inc_exp_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
        const exportedAt = new Date().toISOString();
        const payload = {
            v: 1,
            kind: 'zerokey-admin-incident-export-v1',
            exportId,
            organizationId: orgId,
            exportedAt,
            exportedByMemberId: actorMembership.memberId,
            filters,
            recordCount: incidents.length,
            records: incidents.map((incident) => ({
                id: incident.id,
                correlationId: incident.correlationId || adminIncidentService.buildIncidentCorrelationId(orgId, incident.id),
                title: incident.title,
                summary: incident.summary,
                status: incident.status,
                severity: incident.severity,
                category: incident.category,
                affectedScopes: incident.affectedScopes,
                tags: incident.tags,
                openedByMemberId: incident.openedByMemberId,
                ownerMemberId: incident.ownerMemberId,
                responderMemberIds: incident.responderMemberIds,
                createdAt: incident.createdAt,
                updatedAt: incident.updatedAt,
                resolvedAt: incident.resolvedAt,
                closedAt: incident.closedAt,
                timeline: incident.timeline,
            })),
        };
        const signResult = adminAuditExportService.createSignedAuditExportEnvelope(payload);
        if (!signResult.ok) {
            return errorResponse(
                res,
                500,
                signResult.error || 'Incident export signing is not configured.',
                signResult.code || 'ADMIN_INCIDENT_EXPORT_SIGNING_NOT_CONFIGURED'
            );
        }

        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_incident_export_generated',
                targetType: 'organization_incident_export',
                targetId: exportId,
                metadata: {
                    exportId,
                    recordCount: incidents.length,
                    filters,
                    signatureAlgorithm: sanitizeText(signResult.signature?.algorithm, 80),
                    signatureKeyId: sanitizeText(signResult.signature?.keyId, 120),
                    payloadDigest: sanitizeText(signResult.signature?.payloadDigest, 400),
                },
            });
        });

        return res.json({
            organizationId: orgId,
            signedExport: signResult.signedExport,
        });
    } catch (error) {
        console.error('admin incident export failed');
        return errorResponse(res, 500, 'Unable to export incident cases.', 'ADMIN_INCIDENT_EXPORT_FAILED');
    }
});

router.post('/organizations/:orgId/incidents/export/verify', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('recovery-continuity')
            || actorMembership.allowedTabs.includes('audit-logs');
        if (!hasReadTab || !canReadAdminIncidents(actorMembership)) {
            return errorResponse(res, 403, 'Incident export verify scope required.', 'ADMIN_FORBIDDEN');
        }

        const signedExport = toObjectOrEmpty(req.body?.signedExport || req.body);
        if (!signedExport || Object.keys(signedExport).length < 1) {
            return errorResponse(res, 400, 'signedExport payload is required.', 'ADMIN_VALIDATION_FAILED');
        }
        const exportOrgId = sanitizeText(signedExport.organizationId, 120);
        if (exportOrgId && exportOrgId !== orgId) {
            return errorResponse(res, 400, 'signedExport organizationId does not match route orgId.', 'ADMIN_VALIDATION_FAILED');
        }
        if (sanitizeText(signedExport.kind, 120) !== 'zerokey-admin-incident-export-v1') {
            return errorResponse(res, 400, 'signedExport kind is not an incident export.', 'ADMIN_VALIDATION_FAILED');
        }

        const verification = adminAuditExportService.verifySignedAuditExportEnvelope(signedExport);
        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_incident_export_verified',
                targetType: 'organization_incident_export',
                targetId: sanitizeText(signedExport.exportId, 120),
                metadata: {
                    valid: verification.valid,
                    reason: sanitizeText(verification.reason, 240),
                    payloadDigest: sanitizeText(verification.payloadDigest, 400),
                    keyId: sanitizeText(verification.keyId, 120),
                },
            });
        });

        return res.json({
            organizationId: orgId,
            verification,
        });
    } catch (error) {
        console.error('admin incident export verify failed');
        return errorResponse(res, 500, 'Unable to verify incident export signature.', 'ADMIN_INCIDENT_EXPORT_VERIFY_FAILED');
    }
});

router.get('/organizations/:orgId/incidents/:incidentId/siem-correlation', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const incidentId = sanitizeText(req.params.incidentId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !incidentId) {
            return errorResponse(res, 400, 'Organization id and incident id are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('recovery-continuity')
            || actorMembership.allowedTabs.includes('audit-logs')
            || actorMembership.allowedTabs.includes('integrations');
        if (!hasReadTab || !canReadAdminIncidents(actorMembership)) {
            return errorResponse(res, 403, 'Incident SIEM correlation read scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        await prisma.$transaction(async (tx) => {
            await adminIncidentService.migrateMetadataIncidentCasesToTable(tx, {
                organizationId: orgId,
                metadata,
            });
        });
        const incident = await adminIncidentService.findAdminIncidentCaseById(prisma, orgId, incidentId);
        if (!incident) {
            return errorResponse(res, 404, 'Incident not found.', 'ADMIN_INCIDENT_NOT_FOUND');
        }

        const rows = await prisma.organizationActivityLog.findMany({
            where: {
                organizationId: orgId,
                targetType: 'organization_incident_case',
                targetId: incidentId,
            },
            orderBy: [
                { createdAt: 'asc' },
                { id: 'asc' },
            ],
            select: {
                id: true,
                actionType: true,
                targetType: true,
                targetId: true,
                actorMemberId: true,
                createdAt: true,
                metadataJson: true,
            },
        });
        const events = rows.map((row) => toAdminIncidentSiemCorrelationEventResponse(row));
        const correlationId = adminIncidentService.buildIncidentCorrelationId(orgId, incident.id);
        const signedEventCount = events.filter((event) => Boolean(event?.siemEvent?.signatureApplied)).length;
        const lastEvent = events[events.length - 1] || null;

        return res.json({
            organizationId: orgId,
            incident: {
                id: incident.id,
                status: incident.status,
                severity: incident.severity,
                category: incident.category,
                ownerMemberId: incident.ownerMemberId,
                responderCount: Array.isArray(incident.responderMemberIds) ? incident.responderMemberIds.length : 0,
            },
            correlation: {
                v: 1,
                correlationId,
                eventCount: events.length,
                signedEventCount,
                firstSequence: events[0]?.siemEvent?.sequence || 0,
                lastSequence: lastEvent?.siemEvent?.sequence || 0,
                lastEventDigest: lastEvent?.siemEvent?.eventDigest || '',
                lastAuditChainHash: lastEvent?.auditChain?.chainHash || '',
            },
            events,
        });
    } catch (error) {
        console.error('admin incident SIEM correlation read failed');
        return errorResponse(res, 500, 'Unable to load incident SIEM correlation bundle.', 'ADMIN_INCIDENT_SIEM_CORRELATION_READ_FAILED');
    }
});

router.post(
    '/organizations/:orgId/incidents',
    auth,
    requireAdminStepUp('ADMIN_INCIDENT_CASE_CREATE'),
    requireAdminEndpointPolicy('ADMIN_INCIDENT_CASE_CREATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('recovery-continuity') || !canWriteAdminIncidents(actorMembership)) {
            return errorResponse(res, 403, 'Incident write scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const created = adminIncidentService.createIncidentFromInput(req.body, {
            actorMemberId: actorMembership.memberId,
        });
        if (!created.ok || !created.incident) {
            return errorResponse(
                res,
                400,
                created.error || 'Invalid incident payload.',
                created.code || 'ADMIN_VALIDATION_FAILED'
            );
        }

        const missingMemberIds = await findMissingActiveIncidentMemberIds(orgId, [
            created.incident.ownerMemberId,
            ...created.incident.responderMemberIds,
        ]);
        if (missingMemberIds.length > 0) {
            return errorResponse(res, 400, 'Incident assignees must be active organization members.',
                'ADMIN_VALIDATION_FAILED', { missingMemberIds });
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        let savedIncident = {
            ...created.incident,
            correlationId: adminIncidentService.buildIncidentCorrelationId(orgId, created.incident.id),
        };
        await prisma.$transaction(async (tx) => {
            await adminIncidentService.migrateMetadataIncidentCasesToTable(tx, {
                organizationId: orgId,
                metadata,
            });
            savedIncident = await adminIncidentService.upsertAdminIncidentCaseInStore(tx, orgId, savedIncident)
                || savedIncident;

            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_incident_case_created',
                targetType: 'organization_incident_case',
                targetId: savedIncident.id,
                metadata: {
                    incidentCorrelation: adminIncidentService.buildIncidentCorrelationPayload(savedIncident, {
                        organizationId: orgId,
                        eventType: 'created',
                    }),
                    status: savedIncident.status,
                    severity: savedIncident.severity,
                    category: savedIncident.category,
                    title: savedIncident.title,
                },
            });
        });

        return res.status(201).json({
            organizationId: orgId,
            incident: savedIncident,
        });
    } catch (error) {
        console.error('admin incident create failed');
        return errorResponse(res, 500, 'Unable to create incident case.', 'ADMIN_INCIDENT_CREATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/incidents/:incidentId/assign',
    auth,
    requireAdminStepUp('ADMIN_INCIDENT_CASE_ASSIGN'),
    requireAdminEndpointPolicy('ADMIN_INCIDENT_CASE_ASSIGN'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const incidentId = sanitizeText(req.params.incidentId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !incidentId) {
            return errorResponse(res, 400, 'Organization id and incident id are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('recovery-continuity') || !canWriteAdminIncidents(actorMembership)) {
            return errorResponse(res, 403, 'Incident assignment scope required.', 'ADMIN_FORBIDDEN');
        }

        const ownerMemberId = sanitizeText(req.body?.ownerMemberId, 120);
        const responderMemberIds = normalizeAdminIncidentMemberIdList(req.body?.responderMemberIds);
        const assignmentIds = normalizeAdminIncidentMemberIdList([
            ownerMemberId,
            ...responderMemberIds,
        ]);
        const missingMemberIds = await findMissingActiveIncidentMemberIds(orgId, assignmentIds);
        if (missingMemberIds.length > 0) {
            return errorResponse(
                res,
                400,
                'Incident assignees must be active organization members.',
                'ADMIN_INCIDENT_ASSIGNEE_INVALID',
                { missingMemberIds }
            );
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        await prisma.$transaction(async (tx) => {
            await adminIncidentService.migrateMetadataIncidentCasesToTable(tx, {
                organizationId: orgId,
                metadata,
            });
        });
        const currentIncident = await adminIncidentService.findAdminIncidentCaseById(prisma, orgId, incidentId);
        if (!currentIncident) {
            return errorResponse(res, 404, 'Incident not found.', 'ADMIN_INCIDENT_NOT_FOUND');
        }

        const nextIncidentResult = adminIncidentService.applyIncidentAssignmentUpdate(currentIncident, {
            ...toObjectOrEmpty(req.body),
            ownerMemberId,
            responderMemberIds,
        }, {
            actorMemberId: actorMembership.memberId,
        });
        if (!nextIncidentResult.ok || !nextIncidentResult.incident) {
            return errorResponse(
                res,
                400,
                nextIncidentResult.error || 'Unable to update incident assignment.',
                nextIncidentResult.code || 'ADMIN_VALIDATION_FAILED'
            );
        }

        const updatedIncident = nextIncidentResult.incident;
        let savedIncident = updatedIncident;
        await prisma.$transaction(async (tx) => {
            savedIncident = await adminIncidentService.upsertAdminIncidentCaseInStore(tx, orgId, updatedIncident)
                || updatedIncident;

            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_incident_case_assignment_updated',
                targetType: 'organization_incident_case',
                targetId: savedIncident.id,
                metadata: {
                    incidentCorrelation: adminIncidentService.buildIncidentCorrelationPayload(savedIncident, {
                        organizationId: orgId,
                        eventType: 'assignment_changed',
                    }),
                    ownerMemberId: savedIncident.ownerMemberId,
                    responderCount: savedIncident.responderMemberIds.length,
                    status: savedIncident.status,
                    severity: savedIncident.severity,
                },
            });
        });

        return res.json({
            organizationId: orgId,
            incident: savedIncident,
        });
    } catch (error) {
        console.error('admin incident assignment update failed');
        return errorResponse(res, 500, 'Unable to update incident assignment.', 'ADMIN_INCIDENT_ASSIGNMENT_UPDATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/incidents/:incidentId/events',
    auth,
    requireAdminStepUp('ADMIN_INCIDENT_CASE_TIMELINE_APPEND'),
    requireAdminEndpointPolicy('ADMIN_INCIDENT_CASE_TIMELINE_APPEND'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const incidentId = sanitizeText(req.params.incidentId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !incidentId) {
            return errorResponse(res, 400, 'Organization id and incident id are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('recovery-continuity') || !canWriteAdminIncidents(actorMembership)) {
            return errorResponse(res, 403, 'Incident timeline write scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        await prisma.$transaction(async (tx) => {
            await adminIncidentService.migrateMetadataIncidentCasesToTable(tx, {
                organizationId: orgId,
                metadata,
            });
        });
        const currentIncident = await adminIncidentService.findAdminIncidentCaseById(prisma, orgId, incidentId);
        if (!currentIncident) {
            return errorResponse(res, 404, 'Incident not found.', 'ADMIN_INCIDENT_NOT_FOUND');
        }

        const nextIncidentResult = adminIncidentService.appendIncidentTimelineNote(currentIncident, req.body, {
            actorMemberId: actorMembership.memberId,
        });
        if (!nextIncidentResult.ok || !nextIncidentResult.incident) {
            return errorResponse(
                res,
                400,
                nextIncidentResult.error || 'Unable to append incident timeline event.',
                nextIncidentResult.code || 'ADMIN_VALIDATION_FAILED'
            );
        }

        const updatedIncident = nextIncidentResult.incident;
        let savedIncident = updatedIncident;
        let timelineEvent = updatedIncident.timeline[updatedIncident.timeline.length - 1] || {};
        await prisma.$transaction(async (tx) => {
            savedIncident = await adminIncidentService.upsertAdminIncidentCaseInStore(tx, orgId, updatedIncident)
                || updatedIncident;
            timelineEvent = savedIncident.timeline[savedIncident.timeline.length - 1] || timelineEvent;

            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_incident_case_timeline_event_added',
                targetType: 'organization_incident_case',
                targetId: savedIncident.id,
                metadata: {
                    incidentCorrelation: adminIncidentService.buildIncidentCorrelationPayload(savedIncident, {
                        organizationId: orgId,
                        eventType: sanitizeText(timelineEvent.type, 80) || 'timeline_event_added',
                    }),
                    eventType: sanitizeText(timelineEvent.type, 80),
                    status: savedIncident.status,
                    severity: savedIncident.severity,
                },
            });
        });

        return res.status(201).json({
            organizationId: orgId,
            incident: savedIncident,
            event: timelineEvent,
        });
    } catch (error) {
        console.error('admin incident timeline append failed');
        return errorResponse(res, 500, 'Unable to append incident timeline event.', 'ADMIN_INCIDENT_TIMELINE_APPEND_FAILED');
    }
});

router.post(
    '/organizations/:orgId/incidents/:incidentId/status',
    auth,
    requireAdminStepUp('ADMIN_INCIDENT_CASE_STATUS_UPDATE'),
    requireAdminEndpointPolicy('ADMIN_INCIDENT_CASE_STATUS_UPDATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const incidentId = sanitizeText(req.params.incidentId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !incidentId) {
            return errorResponse(res, 400, 'Organization id and incident id are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('recovery-continuity') || !canWriteAdminIncidents(actorMembership)) {
            return errorResponse(res, 403, 'Incident write scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        await prisma.$transaction(async (tx) => {
            await adminIncidentService.migrateMetadataIncidentCasesToTable(tx, {
                organizationId: orgId,
                metadata,
            });
        });
        const currentIncident = await adminIncidentService.findAdminIncidentCaseById(prisma, orgId, incidentId);
        if (!currentIncident) {
            return errorResponse(res, 404, 'Incident not found.', 'ADMIN_INCIDENT_NOT_FOUND');
        }

        const nextIncidentResult = adminIncidentService.applyIncidentStatusUpdate(currentIncident, req.body, {
            actorMemberId: actorMembership.memberId,
        });
        if (!nextIncidentResult.ok || !nextIncidentResult.incident) {
            return errorResponse(
                res,
                400,
                nextIncidentResult.error || 'Unable to update incident status.',
                nextIncidentResult.code || 'ADMIN_VALIDATION_FAILED'
            );
        }

        const updatedIncident = nextIncidentResult.incident;
        let savedIncident = updatedIncident;
        await prisma.$transaction(async (tx) => {
            savedIncident = await adminIncidentService.upsertAdminIncidentCaseInStore(tx, orgId, updatedIncident)
                || updatedIncident;

            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_incident_case_status_updated',
                targetType: 'organization_incident_case',
                targetId: savedIncident.id,
                metadata: {
                    incidentCorrelation: adminIncidentService.buildIncidentCorrelationPayload(savedIncident, {
                        organizationId: orgId,
                        eventType: 'status_updated',
                    }),
                    previousStatus: currentIncident.status,
                    nextStatus: savedIncident.status,
                    severity: savedIncident.severity,
                },
            });
        });

        return res.json({
            organizationId: orgId,
            incident: savedIncident,
        });
    } catch (error) {
        console.error('admin incident status update failed');
        return errorResponse(res, 500, 'Unable to update incident status.', 'ADMIN_INCIDENT_STATUS_UPDATE_FAILED');
    }
});

router.get('/organizations/:orgId/siem/providers/:provider/onboarding-contract', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        const provider = normalizeAdminSiemProviderKey(req.params.provider);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        if (!provider || !ADMIN_SIEM_PROVIDER_KEYS.has(provider)) {
            return errorResponse(res, 400, 'Unsupported SIEM destination provider.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('integrations')
            || actorMembership.allowedTabs.includes('audit-logs');
        if (!hasReadTab || !canReadAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            basePath: '/settings/integrations/providers',
            path: `/${encodeURIComponent(provider)}/onboarding-contract`,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem provider onboarding contract read failed');
        return errorResponse(res, 500, 'Unable to load SIEM provider onboarding contract.', 'ADMIN_SIEM_PROVIDER_CONTRACT_READ_FAILED');
    }
});

router.get('/organizations/:orgId/siem', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('integrations')
            || actorMembership.allowedTabs.includes('audit-logs');
        if (!hasReadTab || !canReadAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM read scope required.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            path: '',
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem settings read failed');
        return errorResponse(res, 500, 'Unable to load SIEM settings.', 'ADMIN_SIEM_READ_FAILED');
    }
});

router.get('/organizations/:orgId/siem/deliveries', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('integrations')
            || actorMembership.allowedTabs.includes('audit-logs');
        if (!hasReadTab || !canReadAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM read scope required.', 'ADMIN_FORBIDDEN');
        }

        const query = new URLSearchParams();
        const provider = normalizeAdminSiemProviderKey(req.query?.provider);
        if (provider) query.set('provider', provider);
        const status = sanitizeText(req.query?.status, 40).toLowerCase();
        if (status) query.set('status', status);
        const limit = clampInt(req.query?.limit, 1, 200, 50);
        query.set('limit', String(limit));
        const queryString = query.toString();

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            path: `/deliveries${queryString ? `?${queryString}` : ''}`,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem deliveries read failed');
        return errorResponse(res, 500, 'Unable to load SIEM deliveries.', 'ADMIN_SIEM_DELIVERIES_READ_FAILED');
    }
});

router.get('/organizations/:orgId/siem/dead-letter', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('integrations')
            || actorMembership.allowedTabs.includes('audit-logs');
        if (!hasReadTab || !canReadAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM read scope required.', 'ADMIN_FORBIDDEN');
        }

        const query = new URLSearchParams();
        const provider = normalizeAdminSiemProviderKey(req.query?.provider);
        if (provider) query.set('provider', provider);
        const limit = clampInt(req.query?.limit, 1, 200, 50);
        query.set('limit', String(limit));
        const queryString = query.toString();

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'GET',
            path: `/deliveries/dead-letter${queryString ? `?${queryString}` : ''}`,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem dead-letter read failed');
        return errorResponse(res, 500, 'Unable to load SIEM dead-letter entries.', 'ADMIN_SIEM_DEAD_LETTER_READ_FAILED');
    }
});

router.put(
    '/organizations/:orgId/siem/destinations/:provider',
    auth,
    requireAdminStepUp('ADMIN_SIEM_DESTINATION_UPDATE'),
    requireAdminEndpointPolicy('ADMIN_SIEM_DESTINATION_UPDATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        const provider = normalizeAdminSiemProviderKey(req.params.provider);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        if (!provider || !ADMIN_SIEM_PROVIDER_KEYS.has(provider)) {
            return errorResponse(res, 400, 'Unsupported SIEM destination provider.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('integrations') || !canWriteAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM destination write scope required.', 'ADMIN_FORBIDDEN');
        }

        const rawInput = toObjectOrEmpty(req.body);
        const explicitSettings = toObjectOrEmpty(rawInput.settings);
        const explicitProviders = toObjectOrEmpty(explicitSettings.providers);
        const explicitProviderPatch = toObjectOrEmpty(explicitProviders[provider]);
        const directDestinationPatch = toObjectOrEmpty(rawInput.destination);
        const rootDestinationPatch = {
            ...rawInput,
        };
        delete rootDestinationPatch.settings;
        delete rootDestinationPatch.destination;
        delete rootDestinationPatch.provider;
        delete rootDestinationPatch.reason;
        delete rootDestinationPatch.updatedBy;

        const providerPatch = Object.keys(explicitProviderPatch).length > 0
            ? explicitProviderPatch
            : (Object.keys(directDestinationPatch).length > 0 ? directDestinationPatch : rootDestinationPatch);
        if (Object.keys(providerPatch).length < 1) {
            return errorResponse(res, 400, 'SIEM destination payload is required.', 'ADMIN_VALIDATION_FAILED');
        }

        const settingsPatch = {
            ...explicitSettings,
            providers: {
                ...explicitProviders,
                [provider]: providerPatch,
            },
        };
        if (!Object.prototype.hasOwnProperty.call(settingsPatch, 'retentionPolicy')
            && Object.prototype.hasOwnProperty.call(rawInput, 'retentionPolicy')
        ) {
            settingsPatch.retentionPolicy = rawInput.retentionPolicy;
        }
        if (!Object.prototype.hasOwnProperty.call(settingsPatch, 'correlationFields')
            && Object.prototype.hasOwnProperty.call(rawInput, 'correlationFields')
        ) {
            settingsPatch.correlationFields = rawInput.correlationFields;
        }
        if (!Object.prototype.hasOwnProperty.call(settingsPatch, 'webhookUrl')
            && Object.prototype.hasOwnProperty.call(rawInput, 'webhookUrl')
        ) {
            settingsPatch.webhookUrl = rawInput.webhookUrl;
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'PUT',
            path: '',
            body: {
                settings: settingsPatch,
            },
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem destination update failed');
        return errorResponse(res, 500, 'Unable to update SIEM destination.', 'ADMIN_SIEM_DESTINATION_UPDATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/siem/test',
    auth,
    requireAdminStepUp('ADMIN_SIEM_DELIVERY_TEST'),
    requireAdminEndpointPolicy('ADMIN_SIEM_DELIVERY_TEST'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('integrations') || !canWriteAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM delivery test scope required.', 'ADMIN_FORBIDDEN');
        }

        const requestBody = {
            ...toObjectOrEmpty(req.body),
        };
        const provider = normalizeAdminSiemProviderKey(requestBody.provider);
        if (!provider) {
            return errorResponse(res, 400, 'Valid SIEM provider is required.', 'ADMIN_VALIDATION_FAILED');
        }
        requestBody.provider = provider;

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            path: '/deliveries/test',
            body: requestBody,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem delivery test failed');
        return errorResponse(res, 500, 'Unable to run SIEM delivery test.', 'ADMIN_SIEM_TEST_FAILED');
    }
});

router.post(
    '/organizations/:orgId/siem/process-queue',
    auth,
    requireAdminStepUp('ADMIN_SIEM_QUEUE_PROCESS'),
    requireAdminEndpointPolicy('ADMIN_SIEM_QUEUE_PROCESS'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('integrations') || !canOperateAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM queue processing requires delegated integration-ops scope.', 'ADMIN_FORBIDDEN');
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            path: '/deliveries/process-queue',
            body: req.body,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem queue process failed');
        return errorResponse(res, 500, 'Unable to process SIEM delivery queue.', 'ADMIN_SIEM_QUEUE_PROCESS_FAILED');
    }
});

router.post(
    '/organizations/:orgId/siem/dead-letter/:deadLetterId/replay',
    auth,
    requireAdminStepUp('ADMIN_SIEM_DELIVERY_REPLAY'),
    requireAdminEndpointPolicy('ADMIN_SIEM_DELIVERY_REPLAY'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const deadLetterId = sanitizeText(req.params.deadLetterId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !deadLetterId) {
            return errorResponse(res, 400, 'orgId and deadLetterId are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('integrations') || !canWriteAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM replay scope required.', 'ADMIN_FORBIDDEN');
        }

        const requestBody = {
            ...toObjectOrEmpty(req.body),
        };
        if (Object.prototype.hasOwnProperty.call(requestBody, 'provider')) {
            const provider = normalizeAdminSiemProviderKey(requestBody.provider);
            if (!provider) {
                return errorResponse(res, 400, 'Unsupported SIEM provider for replay.', 'ADMIN_VALIDATION_FAILED');
            }
            requestBody.provider = provider;
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            path: `/deliveries/dead-letter/${encodeURIComponent(deadLetterId)}/replay`,
            body: requestBody,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem dead-letter replay failed');
        return errorResponse(res, 500, 'Unable to replay SIEM dead-letter entry.', 'ADMIN_SIEM_DEAD_LETTER_REPLAY_FAILED');
    }
});

router.post(
    '/organizations/:orgId/siem/replay/:deliveryId',
    auth,
    requireAdminStepUp('ADMIN_SIEM_DELIVERY_REPLAY'),
    requireAdminEndpointPolicy('ADMIN_SIEM_DELIVERY_REPLAY'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const deliveryId = sanitizeText(req.params.deliveryId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !deliveryId) {
            return errorResponse(res, 400, 'orgId and deliveryId are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('integrations') || !canWriteAdminSiem(actorMembership)) {
            return errorResponse(res, 403, 'SIEM replay scope required.', 'ADMIN_FORBIDDEN');
        }

        const requestBody = {
            ...toObjectOrEmpty(req.body),
        };
        if (Object.prototype.hasOwnProperty.call(requestBody, 'provider')) {
            const provider = normalizeAdminSiemProviderKey(requestBody.provider);
            if (!provider) {
                return errorResponse(res, 400, 'Unsupported SIEM provider for replay.', 'ADMIN_VALIDATION_FAILED');
            }
            requestBody.provider = provider;
        }

        const proxyResult = await proxyOrgIntegrationsApiRequest(req, {
            organizationId: orgId,
            method: 'POST',
            path: `/deliveries/${encodeURIComponent(deliveryId)}/replay`,
            body: requestBody,
        });
        return res.status(proxyResult.status).json(proxyResult.body);
    } catch (error) {
        console.error('admin siem delivery replay failed');
        return errorResponse(res, 500, 'Unable to replay SIEM delivery.', 'ADMIN_SIEM_REPLAY_FAILED');
    }
});

router.get('/organizations/:orgId/secrets', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasReadTab = actorMembership.allowedTabs.includes('identity-integrations')
            || actorMembership.allowedTabs.includes('integrations');
        if (!hasReadTab || !canReadAdminSecrets(actorMembership)) {
            return errorResponse(res, 403, 'Secret-reference read scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const includeRevoked = String(req.query?.includeRevoked || '').trim().toLowerCase() === 'true';
        let records = await adminSecretStore.listAdminSecretReferencesFromStore(prisma, orgId, {
            includeRevoked,
            limit: ADMIN_SECRET_STORE_MAX_RECORDS,
        });
        if (records.length < 1) {
            const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
            records = adminSecretStore.resolveAdminSecretStoreFromMetadata(metadata, { includeRevoked });
        }
        const secrets = records.map((row) => adminSecretStore.toAdminSecretReference(row));

        return res.json({
            organizationId: organization.id,
            secrets,
            updatedAt: organization.updatedAt.toISOString(),
        });
    } catch (error) {
        console.error('admin secret-reference list failed');
        return errorResponse(res, 500, 'Unable to load admin secret references.', 'ADMIN_SECRET_LIST_FAILED');
    }
});

router.post(
    '/organizations/:orgId/secrets',
    auth,
    requireAdminStepUp('ADMIN_SECRET_UPSERT'),
    requireAdminEndpointPolicy('ADMIN_SECRET_UPSERT'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasWriteTab = actorMembership.allowedTabs.includes('identity-integrations')
            || actorMembership.allowedTabs.includes('integrations');
        if (!hasWriteTab || !canWriteAdminSecrets(actorMembership)) {
            return errorResponse(res, 403, 'Secret-reference write scope required.', 'ADMIN_FORBIDDEN');
        }

        const purpose = adminSecretStore.normalizeAdminSecretPurpose(req.body?.purpose);
        if (!purpose) {
            return errorResponse(res, 400, 'Valid admin secret purpose is required.', 'ADMIN_VALIDATION_FAILED');
        }
        const secretPlaintext = adminSecretStore.normalizeAdminSecretPlaintext(
            req.body?.secret || req.body?.secretValue
        );
        if (!secretPlaintext) {
            return errorResponse(res, 400, 'Valid admin secret value is required.', 'ADMIN_VALIDATION_FAILED');
        }
        const keyId = sanitizeText(req.body?.keyId, 120);
        const nowIso = new Date().toISOString();

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const encryptedSecret = protectAtRest(secretPlaintext, `admin_secret.${orgId}.${purpose}`);
        const secretDigest = adminSecretStore.createSecretDigest(secretPlaintext);
        const maskedPreview = adminSecretStore.maskSecret(secretPlaintext);
        const metadataHasLegacySecretStore = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_SECRET_STORE_METADATA_KEY]
        );
        let targetRecord = null;
        let replacedSecretId = '';
        let created = false;

        await prisma.$transaction(async (tx) => {
            await adminSecretStore.migrateMetadataSecretStoreToTable(tx, {
                organizationId: orgId,
                metadata,
            });
            const upsertResult = await adminSecretStore.upsertAdminSecretReferenceInStore(tx, {
                organizationId: orgId,
                purpose,
                encryptedSecret,
                secretDigest,
                maskedPreview,
                createdByMemberId: actorMembership.memberId,
                keyId,
                nowIso,
            });
            targetRecord = upsertResult?.targetRecord || null;
            replacedSecretId = String(upsertResult?.replacedSecretId || '');
            created = Boolean(upsertResult?.created);
            if (metadataHasLegacySecretStore) {
                const nextMetadata = {
                    ...metadata,
                };
                delete nextMetadata[ADMIN_SECRET_STORE_METADATA_KEY];
                await tx.organization.update({
                    where: { id: orgId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
            }
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_secret_reference_upserted',
                targetType: 'organization_secret_reference',
                targetId: targetRecord?.id || '',
                metadata: redactAdminSensitivePayload({
                    purpose,
                    version: targetRecord?.version || 1,
                    keyId,
                    replacedSecretId,
                }),
            });
        });

        if (!targetRecord) {
            return errorResponse(res, 500, 'Unable to store admin secret reference.', 'ADMIN_SECRET_UPSERT_FAILED');
        }

        return res.status(created ? 201 : 200).json({
            organizationId: orgId,
            secretReference: adminSecretStore.toAdminSecretReference(targetRecord || {}),
            replacedSecretId,
        });
    } catch (error) {
        console.error('admin secret-reference upsert failed');
        return errorResponse(res, 500, 'Unable to store admin secret reference.', 'ADMIN_SECRET_UPSERT_FAILED');
    }
});

router.delete(
    '/organizations/:orgId/secrets/:secretId',
    auth,
    requireAdminStepUp('ADMIN_SECRET_REVOKE'),
    requireAdminEndpointPolicy('ADMIN_SECRET_REVOKE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const secretId = sanitizeText(req.params.secretId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !secretId) {
            return errorResponse(res, 400, 'orgId and secretId are required.', 'ADMIN_VALIDATION_FAILED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const hasWriteTab = actorMembership.allowedTabs.includes('identity-integrations')
            || actorMembership.allowedTabs.includes('integrations');
        if (!hasWriteTab || !canWriteAdminSecrets(actorMembership)) {
            return errorResponse(res, 403, 'Secret-reference write scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const nowIso = new Date().toISOString();
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const metadataHasLegacySecretStore = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_SECRET_STORE_METADATA_KEY]
        );
        let revokedRecord = null;

        await prisma.$transaction(async (tx) => {
            await adminSecretStore.migrateMetadataSecretStoreToTable(tx, {
                organizationId: orgId,
                metadata,
            });
            revokedRecord = await adminSecretStore.revokeAdminSecretReferenceInStore(tx, {
                organizationId: orgId,
                secretId,
                nowIso,
            });
            if (!revokedRecord) {
                return;
            }
            if (metadataHasLegacySecretStore) {
                const nextMetadata = {
                    ...metadata,
                };
                delete nextMetadata[ADMIN_SECRET_STORE_METADATA_KEY];
                await tx.organization.update({
                    where: { id: orgId },
                    data: {
                        encryptedPrivateMetadata: protectAtRest(
                            safeJsonString(nextMetadata),
                            'organization_private_metadata'
                        ),
                    },
                });
            }
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_secret_reference_revoked',
                targetType: 'organization_secret_reference',
                targetId: revokedRecord.id,
                metadata: redactAdminSensitivePayload({
                    purpose: revokedRecord.purpose,
                    version: revokedRecord.version,
                }),
            });
        });
        if (!revokedRecord) {
            return errorResponse(res, 404, 'Secret reference not found.', 'ORG_NOT_FOUND');
        }

        return res.json({
            organizationId: orgId,
            secretReference: adminSecretStore.toAdminSecretReference(revokedRecord),
            revoked: true,
        });
    } catch (error) {
        console.error('admin secret-reference revoke failed');
        return errorResponse(res, 500, 'Unable to revoke admin secret reference.', 'ADMIN_SECRET_REVOKE_FAILED');
    }
});

router.get('/organizations/:orgId/access-reviews', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminAccessReviews(actorMembership)) {
            return errorResponse(res, 403, 'Access-review read scope required.', 'ADMIN_FORBIDDEN');
        }

        const reviews = await adminAccessReviewService.listAdminAccessReviewsFromStore(prisma, orgId, {
            includeClosed: String(req.query?.includeClosed || '').trim().toLowerCase() === 'true',
            status: req.query?.status,
            reviewerMemberId: req.query?.reviewerMemberId,
            limit: req.query?.limit,
        });
        return res.json({
            organizationId: orgId,
            count: reviews.length,
            reviews,
        });
    } catch (error) {
        console.error('admin access-review list failed');
        return errorResponse(res, 500, 'Unable to load admin access reviews.', 'ADMIN_ACCESS_REVIEW_LIST_FAILED');
    }
});

router.post(
    '/organizations/:orgId/access-reviews',
    auth,
    requireAdminStepUp('ADMIN_ACCESS_REVIEW_CREATE'),
    requireAdminEndpointPolicy('ADMIN_ACCESS_REVIEW_CREATE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canWriteAdminAccessReviews(actorMembership)) {
            return errorResponse(res, 403, 'Access-review create scope required.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }
        const reviewerMemberIds = normalizeAdminAccessReviewMemberIdList(
            req.body?.reviewerMemberIds || req.body?.review?.reviewerMemberIds || [actorMembership.memberId]
        );
        const missingReviewerIds = await findMissingActiveAccessReviewMemberIds(orgId, reviewerMemberIds);
        if (missingReviewerIds.length > 0) {
            return errorResponse(res, 400, 'Access-review reviewer must be an active organization member.', 'ADMIN_VALIDATION_FAILED');
        }
        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const snapshot = await buildAdminAccessReviewSnapshot(orgId, metadata);
        const createResult = adminAccessReviewService.createAccessReviewFromInput(req.body?.review || req.body, {
            organizationId: orgId,
            createdByMemberId: actorMembership.memberId,
            reviewerMemberIds,
            snapshot,
        });
        if (!createResult.ok) {
            return errorResponse(res, 400, createResult.error, createResult.code);
        }
        let savedReview = null;
        await prisma.$transaction(async (tx) => {
            savedReview = await adminAccessReviewService.createAdminAccessReviewInStore(tx, createResult.review);
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_access_review_created',
                targetType: 'organization_access_review',
                targetId: savedReview?.id || createResult.review.id,
                metadata: {
                    reviewId: savedReview?.id || createResult.review.id,
                    reviewerMemberIds,
                    snapshotCount: savedReview?.summary?.snapshotCount || createResult.review.summary?.snapshotCount || 0,
                    delegatedPersonaCount: savedReview?.summary?.delegatedPersonaCount || 0,
                    criticalPersonaCount: savedReview?.summary?.criticalPersonaCount || 0,
                },
            });
        });
        return res.status(201).json({
            organizationId: orgId,
            review: savedReview,
        });
    } catch (error) {
        console.error('admin access-review create failed');
        return errorResponse(res, 500, 'Unable to create admin access review.', 'ADMIN_ACCESS_REVIEW_CREATE_FAILED');
    }
});

router.get('/organizations/:orgId/access-reviews/:reviewId', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const reviewId = sanitizeText(req.params.reviewId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !reviewId) {
            return errorResponse(res, 400, 'orgId and reviewId are required.', 'ADMIN_VALIDATION_FAILED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminAccessReviews(actorMembership)) {
            return errorResponse(res, 403, 'Access-review read scope required.', 'ADMIN_FORBIDDEN');
        }
        const review = await adminAccessReviewService.findAdminAccessReviewById(prisma, orgId, reviewId);
        if (!review) {
            return errorResponse(res, 404, 'Access review not found.', 'ADMIN_ACCESS_REVIEW_NOT_FOUND');
        }
        return res.json({
            organizationId: orgId,
            review,
        });
    } catch (error) {
        console.error('admin access-review detail failed');
        return errorResponse(res, 500, 'Unable to load admin access review.', 'ADMIN_ACCESS_REVIEW_READ_FAILED');
    }
});

router.get(
    '/organizations/:orgId/access-reviews/:reviewId/export',
    auth,
    requireAdminStepUp('ADMIN_ACCESS_REVIEW_EXPORT'),
    requireAdminEndpointPolicy('ADMIN_ACCESS_REVIEW_EXPORT'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const reviewId = sanitizeText(req.params.reviewId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !reviewId) {
            return errorResponse(res, 400, 'orgId and reviewId are required.', 'ADMIN_VALIDATION_FAILED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminAccessReviews(actorMembership)) {
            return errorResponse(res, 403, 'Access-review export scope required.', 'ADMIN_FORBIDDEN');
        }
        const review = await adminAccessReviewService.findAdminAccessReviewById(prisma, orgId, reviewId);
        if (!review) {
            return errorResponse(res, 404, 'Access review not found.', 'ADMIN_ACCESS_REVIEW_NOT_FOUND');
        }

        const exportId = `arev_exp_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`;
        const payload = {
            v: 1,
            kind: 'zerokey-admin-access-review-export-v1',
            exportId,
            organizationId: orgId,
            reviewId,
            exportedAt: new Date().toISOString(),
            exportedByMemberId: actorMembership.memberId,
            review,
        };
        const signResult = adminAuditExportService.createSignedAuditExportEnvelope(payload);
        if (!signResult.ok) {
            return errorResponse(
                res,
                500,
                signResult.error || 'Access review export signing is not configured.',
                signResult.code || 'ADMIN_ACCESS_REVIEW_EXPORT_SIGNING_NOT_CONFIGURED'
            );
        }

        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_access_review_export_generated',
                targetType: 'organization_access_review',
                targetId: reviewId,
                metadata: {
                    exportId,
                    reviewId,
                    status: review.status,
                    snapshotCount: review.summary?.snapshotCount || 0,
                    decisionCount: review.summary?.decisionCount || 0,
                    signatureAlgorithm: sanitizeText(signResult.signature?.algorithm, 80),
                    signatureKeyId: sanitizeText(signResult.signature?.keyId, 120),
                    payloadDigest: sanitizeText(signResult.signature?.payloadDigest, 400),
                },
            });
        });

        return res.json({
            organizationId: orgId,
            reviewId,
            signedExport: signResult.signedExport,
        });
    } catch (error) {
        console.error('admin access-review export failed');
        return errorResponse(res, 500, 'Unable to export admin access review.', 'ADMIN_ACCESS_REVIEW_EXPORT_FAILED');
    }
});

router.post('/organizations/:orgId/access-reviews/export/verify', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canReadAdminAccessReviews(actorMembership)) {
            return errorResponse(res, 403, 'Access-review export verify scope required.', 'ADMIN_FORBIDDEN');
        }

        const signedExport = toObjectOrEmpty(req.body?.signedExport || req.body);
        if (!signedExport || Object.keys(signedExport).length < 1) {
            return errorResponse(res, 400, 'signedExport payload is required.', 'ADMIN_VALIDATION_FAILED');
        }
        const exportOrgId = sanitizeText(signedExport.organizationId, 120);
        if (exportOrgId && exportOrgId !== orgId) {
            return errorResponse(res, 400, 'signedExport organizationId does not match route orgId.', 'ADMIN_VALIDATION_FAILED');
        }
        if (sanitizeText(signedExport.kind, 120) !== 'zerokey-admin-access-review-export-v1') {
            return errorResponse(res, 400, 'signedExport kind is not an access-review export.', 'ADMIN_VALIDATION_FAILED');
        }

        const verification = adminAuditExportService.verifySignedAuditExportEnvelope(signedExport);
        await prisma.$transaction(async (tx) => {
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_access_review_export_verified',
                targetType: 'organization_access_review',
                targetId: sanitizeText(signedExport.reviewId, 120),
                metadata: {
                    valid: Boolean(verification.valid),
                    reason: sanitizeText(verification.reason, 240),
                    payloadDigest: sanitizeText(verification.payloadDigest, 400),
                    keyId: sanitizeText(verification.keyId, 120),
                },
            });
        });

        return res.json({
            organizationId: orgId,
            verification,
        });
    } catch (error) {
        console.error('admin access-review export verify failed');
        return errorResponse(res, 500, 'Unable to verify admin access review export.', 'ADMIN_ACCESS_REVIEW_EXPORT_VERIFY_FAILED');
    }
});

router.post(
    '/organizations/:orgId/access-reviews/:reviewId/decisions',
    auth,
    requireAdminStepUp('ADMIN_ACCESS_REVIEW_DECISION'),
    requireAdminEndpointPolicy('ADMIN_ACCESS_REVIEW_DECISION'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const reviewId = sanitizeText(req.params.reviewId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !reviewId) {
            return errorResponse(res, 400, 'orgId and reviewId are required.', 'ADMIN_VALIDATION_FAILED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        const currentReview = await adminAccessReviewService.findAdminAccessReviewById(prisma, orgId, reviewId);
        if (!currentReview) {
            return errorResponse(res, 404, 'Access review not found.', 'ADMIN_ACCESS_REVIEW_NOT_FOUND');
        }
        if (!canSubmitAdminAccessReviewDecision(actorMembership, currentReview)) {
            return errorResponse(res, 403, 'Access-review decision scope required.', 'ADMIN_FORBIDDEN');
        }
        const nestedDecisionPayload = toObjectOrEmpty(req.body?.decision);
        const decisionPayload = Object.keys(nestedDecisionPayload).length > 0 ? nestedDecisionPayload : req.body;
        const decisionResult = adminAccessReviewService.applyAccessReviewDecision(currentReview, decisionPayload, {
            decidedByMemberId: actorMembership.memberId,
        });
        if (!decisionResult.ok) {
            return errorResponse(
                res,
                Number(decisionResult.statusCode || 400),
                decisionResult.error,
                decisionResult.code
            );
        }
        let savedReview = null;
        await prisma.$transaction(async (tx) => {
            savedReview = await adminAccessReviewService.updateAdminAccessReviewInStore(tx, currentReview, decisionResult.review);
            if (!savedReview) return;
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_access_review_decision_recorded',
                targetType: 'organization_access_review',
                targetId: reviewId,
                metadata: {
                    reviewId,
                    memberId: decisionResult.decision?.memberId || '',
                    decision: decisionResult.decision?.decision || '',
                    pendingCount: savedReview?.summary?.pendingCount || 0,
                    decisionCount: savedReview?.summary?.decisionCount || 0,
                },
            });
        });
        if (!savedReview) return errorResponse(res, 409, 'Access review changed. Refresh and try again.', 'ADMIN_ACCESS_REVIEW_CHANGED');
        return res.json({
            organizationId: orgId,
            review: savedReview,
            decision: decisionResult.decision,
        });
    } catch (error) {
        console.error('admin access-review decision failed');
        return errorResponse(res, 500, 'Unable to record admin access review decision.', 'ADMIN_ACCESS_REVIEW_DECISION_FAILED');
    }
});

router.post(
    '/organizations/:orgId/access-reviews/:reviewId/close',
    auth,
    requireAdminStepUp('ADMIN_ACCESS_REVIEW_CLOSE'),
    requireAdminEndpointPolicy('ADMIN_ACCESS_REVIEW_CLOSE'),
    async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const reviewId = sanitizeText(req.params.reviewId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId || !reviewId) {
            return errorResponse(res, 400, 'orgId and reviewId are required.', 'ADMIN_VALIDATION_FAILED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canWriteAdminAccessReviews(actorMembership)) {
            return errorResponse(res, 403, 'Access-review close scope required.', 'ADMIN_FORBIDDEN');
        }
        const currentReview = await adminAccessReviewService.findAdminAccessReviewById(prisma, orgId, reviewId);
        if (!currentReview) {
            return errorResponse(res, 404, 'Access review not found.', 'ADMIN_ACCESS_REVIEW_NOT_FOUND');
        }
        const closeResult = adminAccessReviewService.closeAccessReview(currentReview, req.body, {
            closedByMemberId: actorMembership.memberId,
        });
        if (!closeResult.ok) {
            return errorResponse(
                res,
                Number(closeResult.statusCode || 400),
                closeResult.error,
                closeResult.code
            );
        }
        let savedReview = null;
        await prisma.$transaction(async (tx) => {
            savedReview = await adminAccessReviewService.updateAdminAccessReviewInStore(tx, currentReview, closeResult.review);
            if (!savedReview) return;
            await logAdminActivity(tx, {
                organizationId: orgId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_access_review_closed',
                targetType: 'organization_access_review',
                targetId: reviewId,
                metadata: {
                    reviewId,
                    status: savedReview?.status || '',
                    pendingCount: savedReview?.summary?.pendingCount || 0,
                    decisionCount: savedReview?.summary?.decisionCount || 0,
                    revokeCount: savedReview?.summary?.decisions?.revoke || 0,
                    needsReviewCount: savedReview?.summary?.decisions?.needs_review || 0,
                },
            });
        });
        if (!savedReview) return errorResponse(res, 409, 'Access review changed. Refresh and try again.', 'ADMIN_ACCESS_REVIEW_CHANGED');
        return res.json({
            organizationId: orgId,
            review: savedReview,
        });
    } catch (error) {
        console.error('admin access-review close failed');
        return errorResponse(res, 500, 'Unable to close admin access review.', 'ADMIN_ACCESS_REVIEW_CLOSE_FAILED');
    }
});

router.get('/organizations/:orgId/delegated-personas', auth, async (req, res) => {
    try {
        const orgId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!orgId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(orgId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('members-admin')) {
            return errorResponse(res, 403, 'Members-admin delegated scope required.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: orgId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    updatedAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId: orgId },
                orderBy: { createdAt: 'asc' },
                select: {
                    id: true,
                    role: true,
                    status: true,
                },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const assignmentRecords = await resolveDelegatedPersonaAssignmentRecordsForOrganization(orgId, metadata, {
            includeExpired: false,
            limit: adminAccessReviewService.ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES,
        });
        const assignments = members.map((member) => {
            const memberAssignment = assignmentRecords[member.id]
                || resolveMemberDelegatedPersonaAssignmentFromMetadata(metadata, member.id, { includeExpired: false });
            const memberPersonas = normalizeDelegatedPersonaList(memberAssignment?.personas || []);
            const accessContext = resolveEffectiveAdminAccessContext(member.role, memberPersonas);
            return {
                memberId: member.id,
                role: normalizeRole(member.role),
                status: String(member.status || 'active').toLowerCase(),
                personas: memberPersonas,
                assignmentReason: sanitizeText(memberAssignment?.reason, 280),
                assignmentExpiresAt: normalizeIsoDateOrEmpty(memberAssignment?.expiresAt),
                assignmentGrantedAt: normalizeIsoDateOrEmpty(memberAssignment?.assignedAt),
                assignmentGrantedByMemberId: sanitizeText(memberAssignment?.assignedByMemberId, 120),
                allowedTabs: accessContext.allowedTabs,
                allowedTabSources: accessContext.allowedTabSources,
                adminCapabilities: accessContext.adminCapabilities,
                adminCapabilitySources: accessContext.adminCapabilitySources,
            };
        });

        return res.json({
            organizationId: organization.id,
            updatedAt: organization.updatedAt.toISOString(),
            assignments,
        });
    } catch (error) {
        console.error('admin delegated persona list failed');
        return errorResponse(res, 500, 'Unable to load delegated persona assignments.', 'ADMIN_PERSONA_LIST_FAILED');
    }
});

router.put(
    '/organizations/:orgId/delegated-personas/:memberId',
    auth,
    requireAdminStepUp('DELEGATED_PERSONA_UPDATE'),
    requireAdminEndpointPolicy('DELEGATED_PERSONA_UPDATE'),
    requireAdminBulkActionRateLimit('DELEGATED_PERSONA_UPDATE', {
        scope: 'persona_bulk',
    }),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const targetMemberId = sanitizeText(req.params.memberId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId || !targetMemberId) {
            return errorResponse(res, 400, 'orgId and memberId are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canManageDelegatedPersonas(actorMembership.role, actorMembership.delegatedPersonas)) {
            return errorResponse(res, 403, 'Delegated persona update requires owner/admin or identity-admin scope.', 'ADMIN_FORBIDDEN');
        }

        const requestedPersonas = normalizeDelegatedPersonaList(req.body?.personas || []);
        const assignmentReason = normalizeDelegatedPersonaAssignmentReason(req.body?.reason);
        const assignmentExpiresAt = normalizeDelegatedPersonaAssignmentExpiresAt(req.body?.expiresAt);
        if (requestedPersonas.length > 0 && assignmentReason.length < ADMIN_PERSONA_REASON_MIN_LENGTH) {
            return errorResponse(
                res,
                400,
                `Delegated persona assignment reason is required (minimum ${ADMIN_PERSONA_REASON_MIN_LENGTH} characters).`,
                'ADMIN_VALIDATION_FAILED'
            );
        }
        if (assignmentExpiresAt === null) {
            return errorResponse(res, 400, 'Invalid delegated persona assignment expiry.', 'ADMIN_VALIDATION_FAILED');
        }
        if (assignmentExpiresAt === '__expiry_too_far__') {
            return errorResponse(
                res,
                400,
                `Delegated persona assignment expiry cannot exceed ${ADMIN_PERSONA_ASSIGNMENT_MAX_EXPIRY_DAYS} days.`,
                'ADMIN_VALIDATION_FAILED'
            );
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
        const targetMembership = await prisma.organizationMember.findFirst({
            where: {
                id: targetMemberId,
                organizationId,
            },
            select: {
                id: true,
                role: true,
                status: true,
            },
        });
        if (!targetMembership) {
            return errorResponse(res, 404, 'Target member not found in organization.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const metadataHasLegacyAssignments = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_PERSONA_METADATA_KEY]
        );
        const legacyAssignmentRecords = resolveDelegatedPersonaAssignmentRecordsFromMetadata(
            metadata,
            { includeExpired: true }
        );
        const metadataHasLegacyApprovals = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_DUAL_CONTROL_METADATA_KEY]
        );
        const approvalId = resolveAdminDualControlApprovalIdFromRequest(req);
        const requiresDualControl = requiresDualControlForDelegatedPersonaUpdate(requestedPersonas) && isAdminDualControlEnforced();
        let dualControlSubjectDigest = '';
        if (requiresDualControl) {
            const dualControlSubject = buildAdminDualControlSubject(
                ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT,
                {
                    targetMemberId: targetMembership.id,
                    personas: requestedPersonas,
                }
            );
            dualControlSubjectDigest = createAdminDualControlSubjectDigest(
                ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT,
                dualControlSubject
            );
        }

        const currentAssignmentRecords = await resolveDelegatedPersonaAssignmentRecordsForOrganization(
            organizationId,
            metadata,
            { includeExpired: true, limit: adminAccessReviewService.ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES }
        );
        if (!adminAccessResolver.canChangeDelegatedPersonaAssignment(actorMembership, targetMembership, {
            currentPersonas: currentAssignmentRecords[targetMembership.id]?.personas,
            nextPersonas: requestedPersonas,
            expiresAt: assignmentExpiresAt,
        })) {
            return errorResponse(res, 403, 'Delegated persona assignment exceeds the actor’s authority.', 'ADMIN_FORBIDDEN');
        }
        const nextAssignments = {
            ...currentAssignmentRecords,
        };
        if (requestedPersonas.length > 0) {
            nextAssignments[targetMembership.id] = {
                memberId: targetMembership.id,
                personas: requestedPersonas,
                reason: assignmentReason,
                assignedAt: new Date().toISOString(),
                assignedByMemberId: actorMembership.memberId,
                expiresAt: assignmentExpiresAt || '',
            };
        } else {
            delete nextAssignments[targetMembership.id];
        }

        const nextMetadata = {
            ...metadata,
        };
        if (Object.keys(nextAssignments).length > 0) {
            nextMetadata[ADMIN_PERSONA_METADATA_KEY] = serializeDelegatedPersonaAssignmentRecordsToMetadata(nextAssignments);
        } else {
            delete nextMetadata[ADMIN_PERSONA_METADATA_KEY];
        }

        let consumedDualControl = null;
        const saved = await prisma.$transaction(async (tx) => {
            if (metadataHasLegacyAssignments) {
                await adminPersonaStore.migrateMetadataPersonaAssignmentsToStore(tx, {
                    organizationId,
                    records: legacyAssignmentRecords,
                });
            }
            if (metadataHasLegacyApprovals) {
                await adminDualControlStore.migrateMetadataApprovalsToStore(tx, {
                    organizationId,
                    approvals: resolveAdminDualControlApprovalsFromMetadata(metadata, { includeTerminal: true }),
                    allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                    maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
                });
            }
            if (requiresDualControl) {
                consumedDualControl = await adminDualControlStore.consumeAdminDualControlApprovalInStore(tx, {
                    organizationId,
                    approvalId,
                    actorMemberId: actorMembership.memberId,
                    action: ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT,
                    subjectDigest: dualControlSubjectDigest,
                    allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                    maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
                });
                if (!consumedDualControl.ok) {
                    return {
                        dualControlError: consumedDualControl,
                    };
                }
            }
            if (requestedPersonas.length > 0) {
                await adminPersonaStore.upsertDelegatedPersonaAssignmentInStore(tx, {
                    organizationId,
                    memberId: targetMembership.id,
                    personas: requestedPersonas,
                    reason: assignmentReason,
                    assignedAt: new Date().toISOString(),
                    assignedByMemberId: actorMembership.memberId,
                    expiresAt: assignmentExpiresAt || '',
                });
            } else {
                await adminPersonaStore.deleteDelegatedPersonaAssignmentInStore(
                    tx,
                    organizationId,
                    targetMembership.id
                );
            }
            const persistedMetadata = {
                ...nextMetadata,
            };
            if (metadataHasLegacyApprovals) {
                delete persistedMetadata[ADMIN_DUAL_CONTROL_METADATA_KEY];
            }
            const updated = await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(persistedMetadata),
                        'organization_private_metadata'
                    ),
                },
                select: {
                    updatedAt: true,
                },
            });

            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_delegated_persona_updated',
                targetType: 'organization_member',
                targetId: targetMembership.id,
                metadata: {
                    personas: requestedPersonas,
                    role: normalizeRole(targetMembership.role),
                    reason: assignmentReason,
                    expiresAt: assignmentExpiresAt || '',
                    dualControlApprovalId: consumedDualControl?.consumedApproval?.id || '',
                },
            });

            return updated;
        });
        if (saved?.dualControlError) {
            return res.status(saved.dualControlError.statusCode || 403).json({
                error: saved.dualControlError.error || 'Dual-control approval required.',
                code: saved.dualControlError.code || 'ADMIN_APPROVAL_REQUIRED',
                approvalRequired: Boolean(saved.dualControlError.approvalRequired),
                action: ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT,
            });
        }

        const targetRole = normalizeRole(targetMembership.role);
        const responseAssignment = resolveMemberDelegatedPersonaAssignmentFromMetadata(
            { [ADMIN_PERSONA_METADATA_KEY]: serializeDelegatedPersonaAssignmentRecordsToMetadata(nextAssignments) },
            targetMembership.id,
            { includeExpired: true }
        );
        const responsePersonas = normalizeDelegatedPersonaList(responseAssignment?.personas || []);
        const accessContext = resolveEffectiveAdminAccessContext(targetRole, responsePersonas);
        return res.json({
            organizationId,
            memberId: targetMembership.id,
            role: targetRole,
            status: String(targetMembership.status || 'active').toLowerCase(),
            personas: responsePersonas,
            assignmentReason: sanitizeText(responseAssignment?.reason, 280),
            assignmentExpiresAt: normalizeIsoDateOrEmpty(responseAssignment?.expiresAt),
            assignmentGrantedAt: normalizeIsoDateOrEmpty(responseAssignment?.assignedAt),
            assignmentGrantedByMemberId: sanitizeText(responseAssignment?.assignedByMemberId, 120),
            allowedTabs: accessContext.allowedTabs,
            allowedTabSources: accessContext.allowedTabSources,
            adminCapabilities: accessContext.adminCapabilities,
            adminCapabilitySources: accessContext.adminCapabilitySources,
            updatedAt: saved.updatedAt.toISOString(),
        });
    } catch (error) {
        console.error('admin delegated persona update failed');
        return errorResponse(res, 500, 'Unable to update delegated persona assignments.', 'ADMIN_PERSONA_UPDATE_FAILED');
    }
});

router.get('/organizations/:orgId/delegated-persona-templates', auth, async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!actorMembership.allowedTabs.includes('members-admin')) {
            return errorResponse(res, 403, 'Members-admin delegated scope required.', 'ADMIN_FORBIDDEN');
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
        const templates = (await resolveDelegatedPersonaTemplatesForOrganization(
            organizationId,
            metadata,
            { limit: 40 }
        )).map((template) => {
            const tabsState = resolvePersonaAllowedTabs(template.personas);
            const capabilitiesState = resolvePersonaAdminCapabilities(template.personas);
            return {
                ...template,
                allowedTabs: tabsState.tabs,
                allowedTabSources: tabsState.sourceMap,
                adminCapabilities: capabilitiesState.capabilities.sort(),
                adminCapabilitySources: capabilitiesState.sourceMap,
            };
        });

        return res.json({
            organizationId: organization.id,
            updatedAt: organization.updatedAt.toISOString(),
            templates,
        });
    } catch (error) {
        console.error('admin delegated persona template list failed');
        return errorResponse(res, 500, 'Unable to load delegated persona templates.', 'ADMIN_PERSONA_TEMPLATE_LIST_FAILED');
    }
});

router.put(
    '/organizations/:orgId/delegated-persona-templates/:templateId',
    auth,
    requireAdminStepUp('DELEGATED_PERSONA_TEMPLATE_SAVE'),
    requireAdminEndpointPolicy('DELEGATED_PERSONA_TEMPLATE_SAVE'),
    requireAdminBulkActionRateLimit('DELEGATED_PERSONA_TEMPLATE_SAVE', {
        scope: 'persona_bulk',
    }),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const templateId = normalizeDelegatedPersonaTemplateId(req.params.templateId);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId || !templateId) {
            return errorResponse(res, 400, 'orgId and templateId are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canManageDelegatedPersonas(actorMembership.role, actorMembership.delegatedPersonas)) {
            return errorResponse(res, 403, 'Delegated persona template update requires owner/admin or identity-admin scope.', 'ADMIN_FORBIDDEN');
        }

        const requestedName = sanitizeText(req.body?.name, 80);
        const requestedDescription = sanitizeText(req.body?.description, 240);
        const requestedPersonas = normalizeDelegatedPersonaList(req.body?.personas || []);
        if (!requestedName) {
            return errorResponse(res, 400, 'Template name is required.', 'ADMIN_VALIDATION_FAILED');
        }
        if (requestedPersonas.length < 1) {
            return errorResponse(res, 400, 'At least one delegated persona is required.', 'ADMIN_VALIDATION_FAILED');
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

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const metadataHasLegacyTemplates = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_PERSONA_TEMPLATE_METADATA_KEY]
        );
        const legacyTemplates = resolveDelegatedPersonaTemplatesFromMetadata(metadata);
        const currentTemplates = await resolveDelegatedPersonaTemplatesForOrganization(
            organizationId,
            metadata,
            { limit: 40 }
        );
        const nowIso = new Date().toISOString();
        const previousTemplate = currentTemplates.find((row) => row.id === templateId) || null;
        if (!adminAccessResolver.canDelegatePersonaSet(actorMembership, [...requestedPersonas, ...(previousTemplate?.personas || [])])) {
            return errorResponse(res, 403, 'Delegated persona template exceeds the actor’s authority.', 'ADMIN_FORBIDDEN');
        }
        const normalizedTemplate = normalizeDelegatedPersonaTemplateRecord(
            {
                id: templateId,
                name: requestedName,
                description: requestedDescription,
                personas: requestedPersonas,
                createdAt: previousTemplate?.createdAt || nowIso,
                updatedAt: nowIso,
            },
            templateId,
            nowIso
        );
        if (!normalizedTemplate) {
            return errorResponse(res, 400, 'Invalid delegated persona template payload.', 'ADMIN_VALIDATION_FAILED');
        }

        const nextTemplates = [
            normalizedTemplate,
            ...currentTemplates.filter((row) => row.id !== templateId),
        ];
        const nextMetadata = {
            ...metadata,
            [ADMIN_PERSONA_TEMPLATE_METADATA_KEY]: serializeDelegatedPersonaTemplatesToMetadata(nextTemplates),
        };

        let persistedTemplate = null;
        const saved = await prisma.$transaction(async (tx) => {
            if (metadataHasLegacyTemplates) {
                await adminPersonaStore.migrateMetadataPersonaTemplatesToStore(tx, {
                    organizationId,
                    templates: legacyTemplates,
                });
            }
            persistedTemplate = await adminPersonaStore.upsertDelegatedPersonaTemplateInStore(tx, {
                organizationId,
                templateId: normalizedTemplate.id,
                name: normalizedTemplate.name,
                description: normalizedTemplate.description,
                personas: normalizedTemplate.personas,
                createdAt: normalizedTemplate.createdAt,
                updatedAt: normalizedTemplate.updatedAt,
            });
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
            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_delegated_persona_template_saved',
                targetType: 'organization_role_template',
                targetId: templateId,
                metadata: {
                    templateId,
                    name: normalizedTemplate.name,
                    personas: normalizedTemplate.personas,
                },
            });
            return updated;
        });
        const responseTemplate = normalizeDelegatedPersonaTemplateRecord({
            id: persistedTemplate?.templateId || normalizedTemplate.id,
            name: persistedTemplate?.name || normalizedTemplate.name,
            description: persistedTemplate?.description || normalizedTemplate.description,
            personas: persistedTemplate?.personas || normalizedTemplate.personas,
            createdAt: persistedTemplate?.createdAt || normalizedTemplate.createdAt,
            updatedAt: persistedTemplate?.updatedAt || normalizedTemplate.updatedAt,
        });

        const templateTabsState = resolvePersonaAllowedTabs(responseTemplate?.personas || normalizedTemplate.personas);
        const templateCapabilitiesState = resolvePersonaAdminCapabilities(responseTemplate?.personas || normalizedTemplate.personas);
        return res.json({
            organizationId,
            template: {
                ...(responseTemplate || normalizedTemplate),
                allowedTabs: templateTabsState.tabs,
                allowedTabSources: templateTabsState.sourceMap,
                adminCapabilities: templateCapabilitiesState.capabilities.sort(),
                adminCapabilitySources: templateCapabilitiesState.sourceMap,
            },
            updatedAt: saved.updatedAt.toISOString(),
        });
    } catch (error) {
        console.error('admin delegated persona template save failed');
        return errorResponse(res, 500, 'Unable to save delegated persona template.', 'ADMIN_PERSONA_TEMPLATE_SAVE_FAILED');
    }
});

router.delete(
    '/organizations/:orgId/delegated-persona-templates/:templateId',
    auth,
    requireAdminStepUp('DELEGATED_PERSONA_TEMPLATE_DELETE'),
    requireAdminEndpointPolicy('DELEGATED_PERSONA_TEMPLATE_DELETE'),
    requireAdminBulkActionRateLimit('DELEGATED_PERSONA_TEMPLATE_DELETE', {
        scope: 'persona_bulk',
    }),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const templateId = normalizeDelegatedPersonaTemplateId(req.params.templateId);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId || !templateId) {
            return errorResponse(res, 400, 'orgId and templateId are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canManageDelegatedPersonas(actorMembership.role, actorMembership.delegatedPersonas)) {
            return errorResponse(res, 403, 'Delegated persona template delete requires owner/admin or identity-admin scope.', 'ADMIN_FORBIDDEN');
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

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const metadataHasLegacyTemplates = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_PERSONA_TEMPLATE_METADATA_KEY]
        );
        const legacyTemplates = resolveDelegatedPersonaTemplatesFromMetadata(metadata);
        const currentTemplates = await resolveDelegatedPersonaTemplatesForOrganization(
            organizationId,
            metadata,
            { limit: 40 }
        );
        const targetTemplate = currentTemplates.find((row) => row.id === templateId) || null;
        if (!targetTemplate) {
            return errorResponse(res, 404, 'Delegated persona template not found.', 'ORG_NOT_FOUND');
        }
        if (!adminAccessResolver.canDelegatePersonaSet(actorMembership, targetTemplate.personas)) {
            return errorResponse(res, 403, 'Delegated persona template exceeds the actor’s authority.', 'ADMIN_FORBIDDEN');
        }
        const nextTemplates = currentTemplates.filter((row) => row.id !== templateId);
        const nextMetadata = {
            ...metadata,
        };
        if (nextTemplates.length > 0) {
            nextMetadata[ADMIN_PERSONA_TEMPLATE_METADATA_KEY] = serializeDelegatedPersonaTemplatesToMetadata(nextTemplates);
        } else {
            delete nextMetadata[ADMIN_PERSONA_TEMPLATE_METADATA_KEY];
        }

        await prisma.$transaction(async (tx) => {
            if (metadataHasLegacyTemplates) {
                await adminPersonaStore.migrateMetadataPersonaTemplatesToStore(tx, {
                    organizationId,
                    templates: legacyTemplates,
                });
            }
            await adminPersonaStore.deleteDelegatedPersonaTemplateInStore(tx, organizationId, templateId);
            await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_delegated_persona_template_deleted',
                targetType: 'organization_role_template',
                targetId: templateId,
                metadata: {
                    templateId,
                    name: targetTemplate.name,
                },
            });
        });

        return res.json({
            organizationId,
            templateId,
            deleted: true,
        });
    } catch (error) {
        console.error('admin delegated persona template delete failed');
        return errorResponse(res, 500, 'Unable to delete delegated persona template.', 'ADMIN_PERSONA_TEMPLATE_DELETE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/delegated-personas/:memberId/apply-template',
    auth,
    requireAdminStepUp('DELEGATED_PERSONA_TEMPLATE_APPLY'),
    requireAdminEndpointPolicy('DELEGATED_PERSONA_TEMPLATE_APPLY'),
    requireAdminBulkActionRateLimit('DELEGATED_PERSONA_TEMPLATE_APPLY', {
        scope: 'persona_bulk',
    }),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const targetMemberId = sanitizeText(req.params.memberId, 120);
        const templateId = normalizeDelegatedPersonaTemplateId(req.body?.templateId);
        const assignmentReason = normalizeDelegatedPersonaAssignmentReason(req.body?.reason);
        const assignmentExpiresAt = normalizeDelegatedPersonaAssignmentExpiresAt(req.body?.expiresAt);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId || !targetMemberId || !templateId) {
            return errorResponse(res, 400, 'orgId, memberId and templateId are required.', 'ADMIN_VALIDATION_FAILED');
        }
        if (assignmentReason.length < ADMIN_PERSONA_REASON_MIN_LENGTH) {
            return errorResponse(
                res,
                400,
                `Delegated persona assignment reason is required (minimum ${ADMIN_PERSONA_REASON_MIN_LENGTH} characters).`,
                'ADMIN_VALIDATION_FAILED'
            );
        }
        if (assignmentExpiresAt === null) {
            return errorResponse(res, 400, 'Invalid delegated persona assignment expiry.', 'ADMIN_VALIDATION_FAILED');
        }
        if (assignmentExpiresAt === '__expiry_too_far__') {
            return errorResponse(
                res,
                400,
                `Delegated persona assignment expiry cannot exceed ${ADMIN_PERSONA_ASSIGNMENT_MAX_EXPIRY_DAYS} days.`,
                'ADMIN_VALIDATION_FAILED'
            );
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!canManageDelegatedPersonas(actorMembership.role, actorMembership.delegatedPersonas)) {
            return errorResponse(res, 403, 'Applying persona templates requires owner/admin or identity-admin scope.', 'ADMIN_FORBIDDEN');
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
        const targetMembership = await prisma.organizationMember.findFirst({
            where: {
                id: targetMemberId,
                organizationId,
            },
            select: {
                id: true,
                role: true,
                status: true,
            },
        });
        if (!targetMembership) {
            return errorResponse(res, 404, 'Target member not found in organization.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const metadataHasLegacyAssignments = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_PERSONA_METADATA_KEY]
        );
        const metadataHasLegacyTemplates = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_PERSONA_TEMPLATE_METADATA_KEY]
        );
        const metadataHasLegacyApprovals = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_DUAL_CONTROL_METADATA_KEY]
        );
        const legacyAssignmentRecords = resolveDelegatedPersonaAssignmentRecordsFromMetadata(
            metadata,
            { includeExpired: true }
        );
        const legacyTemplates = resolveDelegatedPersonaTemplatesFromMetadata(metadata);
        const targetTemplate = await resolveDelegatedPersonaTemplateByIdForOrganization(
            organizationId,
            metadata,
            templateId
        );
        if (!targetTemplate) {
            return errorResponse(res, 404, 'Delegated persona template not found.', 'ORG_NOT_FOUND');
        }

        const approvalId = resolveAdminDualControlApprovalIdFromRequest(req);
        const requiresDualControl = requiresDualControlForDelegatedPersonaUpdate(targetTemplate.personas) && isAdminDualControlEnforced();
        let dualControlSubjectDigest = '';
        if (requiresDualControl) {
            const dualControlSubject = buildAdminDualControlSubject(
                ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT,
                {
                    targetMemberId: targetMembership.id,
                    personas: targetTemplate.personas,
                }
            );
            dualControlSubjectDigest = createAdminDualControlSubjectDigest(
                ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT,
                dualControlSubject
            );
        }

        const currentAssignmentRecords = await resolveDelegatedPersonaAssignmentRecordsForOrganization(
            organizationId,
            metadata,
            { includeExpired: true, limit: adminAccessReviewService.ADMIN_ACCESS_REVIEW_MAX_SNAPSHOT_ENTRIES }
        );
        if (!adminAccessResolver.canChangeDelegatedPersonaAssignment(actorMembership, targetMembership, {
            currentPersonas: currentAssignmentRecords[targetMembership.id]?.personas,
            nextPersonas: targetTemplate.personas,
            expiresAt: assignmentExpiresAt,
        })) {
            return errorResponse(res, 403, 'Delegated persona assignment exceeds the actor’s authority.', 'ADMIN_FORBIDDEN');
        }
        const nextAssignments = {
            ...currentAssignmentRecords,
            [targetMembership.id]: {
                memberId: targetMembership.id,
                personas: targetTemplate.personas,
                reason: assignmentReason,
                assignedAt: new Date().toISOString(),
                assignedByMemberId: actorMembership.memberId,
                expiresAt: assignmentExpiresAt || '',
            },
        };
        const nextMetadata = {
            ...metadata,
            [ADMIN_PERSONA_METADATA_KEY]: serializeDelegatedPersonaAssignmentRecordsToMetadata(nextAssignments),
        };
        let consumedDualControl = null;
        const saved = await prisma.$transaction(async (tx) => {
            if (metadataHasLegacyAssignments) {
                await adminPersonaStore.migrateMetadataPersonaAssignmentsToStore(tx, {
                    organizationId,
                    records: legacyAssignmentRecords,
                });
            }
            if (metadataHasLegacyTemplates) {
                await adminPersonaStore.migrateMetadataPersonaTemplatesToStore(tx, {
                    organizationId,
                    templates: legacyTemplates,
                });
            }
            if (metadataHasLegacyApprovals) {
                await adminDualControlStore.migrateMetadataApprovalsToStore(tx, {
                    organizationId,
                    approvals: resolveAdminDualControlApprovalsFromMetadata(metadata, { includeTerminal: true }),
                    allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                    maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
                });
            }
            if (requiresDualControl) {
                consumedDualControl = await adminDualControlStore.consumeAdminDualControlApprovalInStore(tx, {
                    organizationId,
                    approvalId,
                    actorMemberId: actorMembership.memberId,
                    action: ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT,
                    subjectDigest: dualControlSubjectDigest,
                    allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                    maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
                });
                if (!consumedDualControl.ok) {
                    return {
                        dualControlError: consumedDualControl,
                    };
                }
            }
            await adminPersonaStore.upsertDelegatedPersonaAssignmentInStore(tx, {
                organizationId,
                memberId: targetMembership.id,
                personas: targetTemplate.personas,
                reason: assignmentReason,
                assignedAt: new Date().toISOString(),
                assignedByMemberId: actorMembership.memberId,
                expiresAt: assignmentExpiresAt || '',
            });
            const persistedMetadata = {
                ...nextMetadata,
            };
            if (metadataHasLegacyApprovals) {
                delete persistedMetadata[ADMIN_DUAL_CONTROL_METADATA_KEY];
            }
            const updated = await tx.organization.update({
                where: { id: organizationId },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(persistedMetadata),
                        'organization_private_metadata'
                    ),
                },
                select: {
                    updatedAt: true,
                },
            });
            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_delegated_persona_template_applied',
                targetType: 'organization_member',
                targetId: targetMembership.id,
                metadata: {
                    templateId,
                    personas: targetTemplate.personas,
                    role: normalizeRole(targetMembership.role),
                    reason: assignmentReason,
                    expiresAt: assignmentExpiresAt || '',
                    dualControlApprovalId: consumedDualControl?.consumedApproval?.id || '',
                },
            });
            return updated;
        });
        if (saved?.dualControlError) {
            return res.status(saved.dualControlError.statusCode || 403).json({
                error: saved.dualControlError.error || 'Dual-control approval required.',
                code: saved.dualControlError.code || 'ADMIN_APPROVAL_REQUIRED',
                approvalRequired: Boolean(saved.dualControlError.approvalRequired),
                action: ADMIN_DUAL_CONTROL_ACTIONS.DELEGATED_PERSONA_SECURITY_ASSIGNMENT,
            });
        }

        const targetRole = normalizeRole(targetMembership.role);
        const responseAssignment = resolveMemberDelegatedPersonaAssignmentFromMetadata(
            { [ADMIN_PERSONA_METADATA_KEY]: serializeDelegatedPersonaAssignmentRecordsToMetadata(nextAssignments) },
            targetMembership.id,
            { includeExpired: true }
        );
        const responsePersonas = normalizeDelegatedPersonaList(responseAssignment?.personas || []);
        const accessContext = resolveEffectiveAdminAccessContext(targetRole, responsePersonas);
        return res.json({
            organizationId,
            memberId: targetMembership.id,
            role: targetRole,
            status: String(targetMembership.status || 'active').toLowerCase(),
            personas: responsePersonas,
            assignmentReason: sanitizeText(responseAssignment?.reason, 280),
            assignmentExpiresAt: normalizeIsoDateOrEmpty(responseAssignment?.expiresAt),
            assignmentGrantedAt: normalizeIsoDateOrEmpty(responseAssignment?.assignedAt),
            assignmentGrantedByMemberId: sanitizeText(responseAssignment?.assignedByMemberId, 120),
            allowedTabs: accessContext.allowedTabs,
            allowedTabSources: accessContext.allowedTabSources,
            adminCapabilities: accessContext.adminCapabilities,
            adminCapabilitySources: accessContext.adminCapabilitySources,
            templateId,
            updatedAt: saved.updatedAt.toISOString(),
        });
    } catch (error) {
        console.error('admin delegated persona template apply failed');
        return errorResponse(res, 500, 'Unable to apply delegated persona template.', 'ADMIN_PERSONA_TEMPLATE_APPLY_FAILED');
    }
});

router.get('/organizations/:orgId/billing', auth, async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingReadAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing read scope required.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    createdAt: true,
                    updatedAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId },
                select: { status: true },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const seatUsage = buildSeatUsageFromMembers(members);
        const billingState = await resolveBillingStateForOrganization(organization, metadata, {
            seatBaseline: Math.max(25, seatUsage.occupiedSeats, members.length),
            createdAt: organization.createdAt,
        });
        const response = buildBillingResponse(billingState, seatUsage);

        return res.json({
            organizationId,
            ...response,
            generatedAt: new Date().toISOString(),
        });
    } catch (error) {
        console.error('admin billing fetch failed');
        return errorResponse(res, 500, 'Unable to load billing state.', 'ADMIN_BILLING_FETCH_FAILED');
    }
});

router.put(
    '/organizations/:orgId/billing/subscription',
    auth,
    requireAdminStepUp('BILLING_SUBSCRIPTION_UPDATE'),
    requireAdminEndpointPolicy('BILLING_SUBSCRIPTION_UPDATE'),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingWriteAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing write scope requires owner role.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
                createdAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            createdAt: organization.createdAt,
        });
        const subscriptionInput = toObjectOrEmpty(req.body?.subscription || req.body);
        const requestedSubscription = sanitizeBillingSubscription({
            ...currentState.subscription,
            ...subscriptionInput,
        }, currentState.subscription);
        if (BILLING_PROVIDER_SUBSCRIPTION_FIELDS.some((field) => requestedSubscription[field] !== currentState.subscription[field])) {
            return errorResponse(res, 409, 'Subscription changes require verified billing provider authorization.', 'ADMIN_BILLING_PROVIDER_REQUIRED');
        }
        const members = await prisma.organizationMember.findMany({
            where: { organizationId },
            select: { status: true },
        });
        const seatUsage = buildSeatUsageFromMembers(members);
        if (requestedSubscription.seatLimit < seatUsage.occupiedSeats) {
            return errorResponse(
                res,
                409,
                `Seat limit cannot be lower than occupied seats (${seatUsage.occupiedSeats}).`,
                'ADMIN_BILLING_SEAT_LIMIT_CONFLICT'
            );
        }

        const nextState = {
            ...currentState,
            subscription: {
                ...requestedSubscription,
                updatedAt: new Date().toISOString(),
            },
            updatedAt: new Date().toISOString(),
        };
        const nextMetadata = {
            ...metadata,
            [ADMIN_BILLING_METADATA_KEY]: nextState,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId, updatedAt: organization.updatedAt, encryptedPrivateMetadata: organization.encryptedPrivateMetadata },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await persistBillingStateToStore(tx, organizationId, nextState);

            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_billing_subscription_updated',
                targetType: 'organization_billing',
                targetId: organizationId,
                metadata: {
                    planId: requestedSubscription.planId,
                    status: requestedSubscription.status,
                    seatLimit: requestedSubscription.seatLimit,
                    billingCycle: requestedSubscription.billingCycle,
                    currencyCode: requestedSubscription.currencyCode,
                },
            });
        });

        const response = buildBillingResponse(nextState, seatUsage);
        return res.json({
            organizationId,
            ...response,
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing subscription update failed');
        return errorResponse(res, 500, 'Unable to update billing subscription.', 'ADMIN_BILLING_SUBSCRIPTION_UPDATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/billing/invoices',
    auth,
    requireAdminStepUp('BILLING_INVOICE_CREATE'),
    requireAdminEndpointPolicy('BILLING_INVOICE_CREATE'),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingWriteAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing write scope requires owner role.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
                createdAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            createdAt: organization.createdAt,
        });
        const members = await prisma.organizationMember.findMany({
            where: { organizationId },
            select: { status: true },
        });
        const seatUsage = buildSeatUsageFromMembers(members);
        const nowIso = new Date().toISOString();
        const lineItems = sanitizeBillingLineItems(req.body?.lineItems);
        const lineTotal = lineItems.reduce((sum, row) => sum + clampInt(row.totalAmountCents, 0, 100000000, 0), 0);
        const computedAmountDue = clampInt(
            req.body?.amountDueCents,
            0,
            100000000,
            lineTotal > 0
                ? lineTotal
                : currentState.subscription.unitAmountCents * Math.max(1, seatUsage.occupiedSeats)
        );
        const nextStatus = normalizeBillingInvoiceStatus(req.body?.status, 'open');
        if (!['draft', 'open'].includes(nextStatus) || Number(req.body?.amountPaidCents || 0) !== 0) {
            return errorResponse(res, 409, 'Payment and finalized invoice status require a verified billing provider event.', 'ADMIN_BILLING_PROVIDER_REQUIRED');
        }
        const invoiceId = crypto.randomUUID();
        const invoiceNumber = await adminBillingStore.nextAdminBillingInvoiceNumber(prisma, organizationId);
        const invoice = sanitizeBillingInvoiceEntry({
            id: invoiceId,
            number: invoiceNumber,
            status: nextStatus,
            amountDueCents: computedAmountDue,
            amountPaidCents: 0,
            currencyCode: currentState.subscription.currencyCode,
            issuedAt: req.body?.issuedAt || nowIso,
            dueAt: req.body?.dueAt || new Date(Date.now() + (15 * 24 * 60 * 60 * 1000)).toISOString(),
            paidAt: '',
            periodStart: req.body?.periodStart || currentState.subscription.currentPeriodStart,
            periodEnd: req.body?.periodEnd || currentState.subscription.currentPeriodEnd,
            notes: req.body?.notes,
            lineItems,
        }, (currentState.invoices || []).length);
        const nextInvoices = [
            invoice,
            ...(currentState.invoices || []).filter((row) => row.id !== invoice.id),
        ].slice(0, 200);
        const nextState = {
            ...currentState,
            invoices: nextInvoices,
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            [ADMIN_BILLING_METADATA_KEY]: nextState,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId, updatedAt: organization.updatedAt, encryptedPrivateMetadata: organization.encryptedPrivateMetadata },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await persistBillingStateToStore(tx, organizationId, nextState);

            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_billing_invoice_created',
                targetType: 'organization_billing_invoice',
                targetId: invoice.id,
                metadata: {
                    number: invoice.number,
                    status: invoice.status,
                    amountDueCents: invoice.amountDueCents,
                    currencyCode: invoice.currencyCode,
                },
            });
        });

        const response = buildBillingResponse(nextState, seatUsage);
        return res.status(201).json({
            organizationId,
            invoice,
            ...response,
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing invoice create failed');
        return errorResponse(res, 500, 'Unable to create billing invoice.', 'ADMIN_BILLING_INVOICE_CREATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/billing/invoices/:invoiceId/status',
    auth,
    requireAdminStepUp('BILLING_INVOICE_STATUS_UPDATE'),
    requireAdminEndpointPolicy('BILLING_INVOICE_STATUS_UPDATE'),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const invoiceId = sanitizeText(req.params.invoiceId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId || !invoiceId) {
            return errorResponse(res, 400, 'Organization id and invoice id are required.', 'ADMIN_VALIDATION_FAILED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingWriteAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing write scope requires owner role.', 'ADMIN_FORBIDDEN');
        }

        const organization = await prisma.organization.findUnique({
            where: { id: organizationId },
            select: {
                id: true,
                encryptedPrivateMetadata: true,
                updatedAt: true,
                createdAt: true,
            },
        });
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            createdAt: organization.createdAt,
        });
        const currentInvoices = Array.isArray(currentState.invoices) ? currentState.invoices : [];
        const currentInvoice = currentInvoices.find((row) => row.id === invoiceId);
        if (!currentInvoice) {
            return errorResponse(res, 404, 'Invoice not found.', 'ORG_NOT_FOUND');
        }

        const nextStatus = normalizeBillingInvoiceStatus(req.body?.status, '');
        if (!nextStatus) {
            return errorResponse(res, 400, 'Valid invoice status is required.', 'ADMIN_VALIDATION_FAILED');
        }
        const currentStatus = normalizeBillingInvoiceStatus(currentInvoice.status, 'open');
        const finalStatus = ['paid', 'void', 'uncollectible'];
        if (finalStatus.includes(nextStatus) || finalStatus.includes(currentStatus) || req.body?.amountPaidCents !== undefined) {
            return errorResponse(res, 409, 'Payment and finalized invoice status require a verified billing provider event.', 'ADMIN_BILLING_PROVIDER_REQUIRED');
        }
        const nowIso = new Date().toISOString();
        const updatedInvoice = sanitizeBillingInvoiceEntry({
            ...currentInvoice,
            status: nextStatus,
        }, 0);

        const nextInvoices = currentInvoices.map((row) => (
            row.id === invoiceId ? updatedInvoice : row
        ));
        const members = await prisma.organizationMember.findMany({
            where: { organizationId },
            select: { status: true },
        });
        const seatUsage = buildSeatUsageFromMembers(members);
        const nextState = {
            ...currentState,
            invoices: nextInvoices,
            updatedAt: nowIso,
        };
        const nextMetadata = {
            ...metadata,
            [ADMIN_BILLING_METADATA_KEY]: nextState,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId, updatedAt: organization.updatedAt, encryptedPrivateMetadata: organization.encryptedPrivateMetadata },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await persistBillingStateToStore(tx, organizationId, nextState);

            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_billing_invoice_status_updated',
                targetType: 'organization_billing_invoice',
                targetId: updatedInvoice.id,
                metadata: {
                    previousStatus: currentStatus,
                    nextStatus,
                    number: updatedInvoice.number,
                    amountDueCents: updatedInvoice.amountDueCents,
                    amountPaidCents: updatedInvoice.amountPaidCents,
                },
            });
        });

        const response = buildBillingResponse(nextState, seatUsage);
        return res.json({
            organizationId,
            invoice: updatedInvoice,
            ...response,
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing invoice status update failed');
        return errorResponse(res, 500, 'Unable to update invoice status.', 'ADMIN_BILLING_INVOICE_STATUS_UPDATE_FAILED');
    }
});

router.get('/organizations/:orgId/billing/reconciliation', auth, async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingReadAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing read scope required.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    createdAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId },
                select: { status: true },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const seatUsage = buildSeatUsageFromMembers(members);
        const billingState = await resolveBillingStateForOrganization(organization, metadata, {
            seatBaseline: Math.max(25, seatUsage.occupiedSeats, members.length),
            createdAt: organization.createdAt,
        });
        const report = deriveBillingReconciliationReport(billingState, seatUsage);
        return res.json({
            organizationId,
            report,
            history: sanitizeBillingReconciliationHistory(billingState.reconciliationHistory),
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing reconciliation preview failed');
        return errorResponse(res, 500, 'Unable to generate billing reconciliation preview.', 'ADMIN_BILLING_RECON_PREVIEW_FAILED');
    }
});

router.post(
    '/organizations/:orgId/billing/lifecycle/preview',
    auth,
    requireAdminEndpointPolicy('BILLING_LIFECYCLE_PREVIEW'),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingReadAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing read scope required.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    createdAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId },
                select: { status: true },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const seatUsage = buildSeatUsageFromMembers(members);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            seatBaseline: Math.max(25, seatUsage.occupiedSeats, members.length),
            createdAt: organization.createdAt,
        });
        const preview = adminBillingLifecycleService.buildBillingLifecyclePreview(
            currentState,
            seatUsage,
            req.body || {}
        );
        if (!preview.ok) {
            return errorResponse(res, 400, preview.error || 'Invalid billing lifecycle request.', preview.code || 'ADMIN_BILLING_LIFECYCLE_INVALID');
        }

        return res.json({
            organizationId,
            quote: preview.quote,
            seatUsage,
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing lifecycle preview failed');
        return errorResponse(res, 500, 'Unable to preview billing lifecycle change.', 'ADMIN_BILLING_LIFECYCLE_PREVIEW_FAILED');
    }
});

router.post(
    '/organizations/:orgId/billing/lifecycle/apply',
    auth,
    requireAdminStepUp('BILLING_LIFECYCLE_APPLY'),
    requireAdminEndpointPolicy('BILLING_LIFECYCLE_APPLY'),
    requireAdminBulkActionRateLimit('BILLING_LIFECYCLE_APPLY', {
        scope: 'billing_bulk',
    }),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingWriteAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing write scope requires owner role.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    updatedAt: true,
                    createdAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId },
                select: { status: true },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const seatUsage = buildSeatUsageFromMembers(members);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            seatBaseline: Math.max(25, seatUsage.occupiedSeats, members.length),
            createdAt: organization.createdAt,
        });
        const actionType = sanitizeText(req.body?.actionType || req.body?.action, 64).toLowerCase();
        if (['seat_change', 'plan_change', 'reactivate', 'cancel_immediate', 'cancel_at_period_end'].includes(actionType)) {
            return errorResponse(res, 409, 'Subscription changes require verified billing provider authorization.', 'ADMIN_BILLING_PROVIDER_REQUIRED');
        }
        if (actionType === 'refund_invoice') {
            const invoiceId = sanitizeText(req.body?.invoiceId, 120);
            if (invoiceId && (currentState.webhookEvents.some((event) => (
                event.eventType === 'billing.lifecycle.refund_invoice' && event.invoiceId === invoiceId
            )) || await adminBillingStore.hasAdminBillingRefundForInvoice(prisma, organizationId, invoiceId))) {
                return errorResponse(res, 409, 'A refund request already exists for this invoice.', 'ADMIN_BILLING_REFUND_EXISTS');
            }
        }
        const applied = adminBillingLifecycleService.applyBillingLifecycleChange(
            currentState,
            seatUsage,
            req.body || {}
        );
        if (!applied.ok) {
            return errorResponse(res, 400, applied.error || 'Invalid billing lifecycle request.', applied.code || 'ADMIN_BILLING_LIFECYCLE_INVALID');
        }

        const nextMetadata = {
            ...metadata,
            [ADMIN_BILLING_METADATA_KEY]: applied.nextState,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId, updatedAt: organization.updatedAt, encryptedPrivateMetadata: organization.encryptedPrivateMetadata },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await persistBillingStateToStore(tx, organizationId, applied.nextState);

            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_billing_lifecycle_applied',
                targetType: 'organization_billing_lifecycle',
                targetId: applied.quote.id,
                metadata: {
                    actionType: applied.quote.actionType,
                    providerActionRequired: Boolean(applied.quote.providerActionRequired),
                    amountDueCents: applied.quote.totals.amountDueCents,
                    creditCents: applied.quote.totals.creditCents,
                    refundCents: applied.quote.totals.refundCents,
                    adjustmentInvoiceId: applied.adjustmentInvoice?.id || '',
                },
            });
        });

        const response = buildBillingResponse(applied.nextState, seatUsage);
        return res.json({
            organizationId,
            quote: applied.quote,
            adjustmentInvoice: applied.adjustmentInvoice,
            lifecycleEvent: applied.lifecycleEvent,
            ...response,
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing lifecycle apply failed');
        return errorResponse(res, 500, 'Unable to apply billing lifecycle change.', 'ADMIN_BILLING_LIFECYCLE_APPLY_FAILED');
    }
});

router.get('/organizations/:orgId/billing/provider-actions', auth, async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingReadAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing read scope required.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    createdAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId },
                select: { status: true },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const seatUsage = buildSeatUsageFromMembers(members);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            seatBaseline: Math.max(25, seatUsage.occupiedSeats, members.length),
            createdAt: organization.createdAt,
        });
        const includeResolved = String(req.query.includeResolved || '').toLowerCase() !== 'false';
        const providerActions = adminBillingLifecycleService.buildProviderActionQueue(currentState, {
            includeResolved,
        });
        return res.json({
            organizationId,
            providerActions,
            pendingCount: providerActions.filter((entry) => entry.status === 'pending').length,
            generatedAt: new Date().toISOString(),
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing provider actions load failed');
        return errorResponse(res, 500, 'Unable to load billing provider actions.', 'ADMIN_BILLING_PROVIDER_ACTIONS_FETCH_FAILED');
    }
});

router.post(
    '/organizations/:orgId/billing/provider-actions/:eventId/status',
    auth,
    requireAdminStepUp('BILLING_PROVIDER_ACTION_STATUS_UPDATE'),
    requireAdminEndpointPolicy('BILLING_PROVIDER_ACTION_STATUS_UPDATE'),
    requireAdminBulkActionRateLimit('BILLING_PROVIDER_ACTION_STATUS_UPDATE', {
        scope: 'billing_bulk',
    }),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const eventId = sanitizeText(req.params.eventId, 180);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }
        if (!eventId) {
            return errorResponse(res, 400, 'Provider action event id is required.', 'ADMIN_BILLING_PROVIDER_ACTION_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingWriteAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing write scope requires owner role.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    updatedAt: true,
                    createdAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId },
                select: { status: true },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const seatUsage = buildSeatUsageFromMembers(members);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            seatBaseline: Math.max(25, seatUsage.occupiedSeats, members.length),
            createdAt: organization.createdAt,
        });
        const updated = adminBillingLifecycleService.updateProviderActionStatus(
            currentState,
            eventId,
            req.body || {}
        );
        if (!updated.ok) {
            return errorResponse(res, 400, updated.error || 'Invalid provider action status update.', updated.code || 'ADMIN_BILLING_PROVIDER_ACTION_STATUS_INVALID');
        }

        const nextMetadata = {
            ...metadata,
            [ADMIN_BILLING_METADATA_KEY]: updated.nextState,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId, updatedAt: organization.updatedAt, encryptedPrivateMetadata: organization.encryptedPrivateMetadata },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await persistBillingStateToStore(tx, organizationId, updated.nextState);

            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_billing_provider_action_status_updated',
                targetType: 'organization_billing_provider_action',
                targetId: eventId,
                metadata: {
                    status: updated.providerAction?.status || '',
                    actionType: updated.providerAction?.actionType || '',
                    statusEventId: updated.statusEvent?.eventId || '',
                    provider: updated.statusEvent?.provider || '',
                    invoiceId: updated.statusEvent?.invoiceId || '',
                },
            });
        });

        const response = buildBillingResponse(updated.nextState, seatUsage);
        return res.json({
            organizationId,
            providerAction: updated.providerAction,
            statusEvent: updated.statusEvent,
            providerActions: adminBillingLifecycleService.buildProviderActionQueue(updated.nextState),
            ...response,
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing provider action status update failed');
        return errorResponse(res, 500, 'Unable to update billing provider action status.', 'ADMIN_BILLING_PROVIDER_ACTION_STATUS_UPDATE_FAILED');
    }
});

router.post(
    '/organizations/:orgId/billing/provider-sync/import',
    auth,
    requireAdminStepUp('BILLING_PROVIDER_SYNC_IMPORT'),
    requireAdminEndpointPolicy('BILLING_PROVIDER_SYNC_IMPORT'),
    requireAdminBulkActionRateLimit('BILLING_PROVIDER_SYNC_IMPORT', {
        scope: 'billing_bulk',
    }),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingWriteAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing write scope requires owner role.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    updatedAt: true,
                    createdAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId },
                select: { status: true },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const metadataHasLegacyApprovals = Boolean(
            toObjectOrEmpty(metadata)[ADMIN_DUAL_CONTROL_METADATA_KEY]
        );
        const approvalId = resolveAdminDualControlApprovalIdFromRequest(req);
        const requiresDualControl = isAdminDualControlEnforced();
        if (requiresDualControl && !approvalId) {
            return res.status(403).json({
                error: 'Dual-control approval required.',
                code: 'ADMIN_APPROVAL_REQUIRED',
                approvalRequired: true,
                action: ADMIN_DUAL_CONTROL_ACTIONS.BILLING_PROVIDER_SYNC_IMPORT,
            });
        }
        let dualControlSubjectDigest = '';
        if (requiresDualControl) {
            const dualControlSubject = buildAdminDualControlSubject(
                ADMIN_DUAL_CONTROL_ACTIONS.BILLING_PROVIDER_SYNC_IMPORT,
                { organizationId }
            );
            dualControlSubjectDigest = createAdminDualControlSubjectDigest(
                ADMIN_DUAL_CONTROL_ACTIONS.BILLING_PROVIDER_SYNC_IMPORT,
                dualControlSubject
            );
        }

        const seatUsage = buildSeatUsageFromMembers(members);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            seatBaseline: Math.max(25, seatUsage.occupiedSeats, members.length),
            createdAt: organization.createdAt,
        });

        const importInputRaw = toObjectOrEmpty(req.body?.snapshot || req.body);
        const providerNormalize = adminBillingProviderAdapter.normalizeBillingProviderSnapshotInput(
            importInputRaw,
            {
                provider: req.body?.provider || importInputRaw.provider,
            }
        );
        if (!providerNormalize.ok) {
            return errorResponse(
                res,
                400,
                providerNormalize.error || 'Invalid provider snapshot payload.',
                providerNormalize.code || 'ADMIN_BILLING_PROVIDER_SNAPSHOT_INVALID'
            );
        }
        const imported = applyBillingProviderSnapshot(currentState, providerNormalize.snapshot, {
            applyInvoiceStatus: typeof req.body?.applyInvoiceStatus === 'boolean'
                ? req.body.applyInvoiceStatus
                : true,
            applySubscriptionStatus: typeof req.body?.applySubscriptionStatus === 'boolean'
                ? req.body.applySubscriptionStatus
                : true,
            createMissingInvoices: typeof req.body?.createMissingInvoices === 'boolean'
                ? req.body.createMissingInvoices
                : true,
            matchMode: req.body?.matchMode,
            importedAt: req.body?.importedAt,
        });
        const { nextState, report } = runBillingReconciliationJob(imported.nextState, seatUsage, {
            autoSyncSeatLimit: Boolean(req.body?.autoSyncSeatLimit),
            autoMarkOverdue: Boolean(req.body?.autoMarkOverdue),
        });
        if (changesProviderBillingRecords(currentState, nextState)) {
            return errorResponse(res, 409, 'Financial changes in a provider snapshot require verified provider authorization.', 'ADMIN_BILLING_PROVIDER_REQUIRED');
        }
        let consumedDualControl = null;
        const txResult = await prisma.$transaction(async (tx) => {
            if (metadataHasLegacyApprovals) {
                await adminDualControlStore.migrateMetadataApprovalsToStore(tx, {
                    organizationId,
                    approvals: resolveAdminDualControlApprovalsFromMetadata(metadata, { includeTerminal: true }),
                    allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                    maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
                });
            }
            if (requiresDualControl) {
                consumedDualControl = await adminDualControlStore.consumeAdminDualControlApprovalInStore(tx, {
                    organizationId,
                    approvalId,
                    actorMemberId: actorMembership.memberId,
                    action: ADMIN_DUAL_CONTROL_ACTIONS.BILLING_PROVIDER_SYNC_IMPORT,
                    subjectDigest: dualControlSubjectDigest,
                    allowedActions: ADMIN_DUAL_CONTROL_ALLOWED_ACTIONS,
                    maxRecords: ADMIN_DUAL_CONTROL_MAX_RECORDS,
                });
                if (!consumedDualControl.ok) {
                    return {
                        dualControlError: consumedDualControl,
                    };
                }
            }
            const nextMetadata = {
                ...metadata,
                [ADMIN_BILLING_METADATA_KEY]: nextState,
            };
            if (metadataHasLegacyApprovals) {
                delete nextMetadata[ADMIN_DUAL_CONTROL_METADATA_KEY];
            }
            await tx.organization.update({
                where: { id: organizationId, updatedAt: organization.updatedAt, encryptedPrivateMetadata: organization.encryptedPrivateMetadata },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await persistBillingStateToStore(tx, organizationId, nextState);

            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_billing_provider_snapshot_imported',
                targetType: 'organization_billing_reconciliation',
                targetId: report.runId,
                metadata: {
                    ...imported.summary,
                    providerSourceKind: providerNormalize.sourceKind || 'normalized_snapshot',
                    reconciliationRunId: report.runId,
                    reconciliationStatus: report.status,
                    autoActions: report.autoActions,
                    dualControlApprovalId: consumedDualControl?.consumedApproval?.id || '',
                },
            });
            return {
                ok: true,
            };
        });
        if (txResult?.dualControlError) {
            return res.status(txResult.dualControlError.statusCode || 403).json({
                error: txResult.dualControlError.error || 'Dual-control approval required.',
                code: txResult.dualControlError.code || 'ADMIN_APPROVAL_REQUIRED',
                approvalRequired: Boolean(txResult.dualControlError.approvalRequired),
                action: ADMIN_DUAL_CONTROL_ACTIONS.BILLING_PROVIDER_SYNC_IMPORT,
            });
        }

        const response = buildBillingResponse(nextState, seatUsage);
        return res.json({
            organizationId,
            importSummary: imported.summary,
            providerSourceKind: providerNormalize.sourceKind || 'normalized_snapshot',
            report,
            ...response,
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing provider snapshot import failed');
        return errorResponse(res, 500, 'Unable to import provider billing snapshot.', 'ADMIN_BILLING_PROVIDER_IMPORT_FAILED');
    }
});

router.post(
    '/organizations/:orgId/billing/reconciliation/run',
    auth,
    requireAdminStepUp('BILLING_RECONCILIATION_RUN'),
    requireAdminEndpointPolicy('BILLING_RECONCILIATION_RUN'),
    requireAdminBulkActionRateLimit('BILLING_RECONCILIATION_RUN', {
        scope: 'billing_bulk',
    }),
    async (req, res) => {
    try {
        const organizationId = sanitizeText(req.params.orgId, 120);
        const userId = sanitizeText(req.user?.user?.id, 120);
        if (!organizationId) {
            return errorResponse(res, 400, 'Organization id is required.', 'ADMIN_ORG_ID_REQUIRED');
        }

        const actorMembership = await resolveAdminMembership(organizationId, userId);
        if (!actorMembership) {
            return errorResponse(res, 403, 'Delegated admin role/persona required.', 'ADMIN_FORBIDDEN');
        }
        if (!hasBillingWriteAccess(actorMembership)) {
            return errorResponse(res, 403, 'Billing write scope requires owner role.', 'ADMIN_FORBIDDEN');
        }

        const [organization, members] = await Promise.all([
            prisma.organization.findUnique({
                where: { id: organizationId },
                select: {
                    id: true,
                    encryptedPrivateMetadata: true,
                    updatedAt: true,
                    createdAt: true,
                },
            }),
            prisma.organizationMember.findMany({
                where: { organizationId },
                select: { status: true },
            }),
        ]);
        if (!organization) {
            return errorResponse(res, 404, 'Organization not found.', 'ORG_NOT_FOUND');
        }

        const metadata = parseOrganizationPrivateMetadata(organization.encryptedPrivateMetadata);
        const seatUsage = buildSeatUsageFromMembers(members);
        const currentState = await resolveBillingStateForOrganization(organization, metadata, {
            seatBaseline: Math.max(25, seatUsage.occupiedSeats, members.length),
            createdAt: organization.createdAt,
        });
        const { nextState, report } = runBillingReconciliationJob(currentState, seatUsage, {
            autoSyncSeatLimit: Boolean(req.body?.autoSyncSeatLimit),
            autoMarkOverdue: Boolean(req.body?.autoMarkOverdue),
        });
        if (changesProviderBillingRecords(currentState, nextState)) {
            return errorResponse(res, 409, 'Financial reconciliation changes require verified provider authorization.', 'ADMIN_BILLING_PROVIDER_REQUIRED');
        }
        const nextMetadata = {
            ...metadata,
            [ADMIN_BILLING_METADATA_KEY]: nextState,
        };

        await prisma.$transaction(async (tx) => {
            await tx.organization.update({
                where: { id: organizationId, updatedAt: organization.updatedAt, encryptedPrivateMetadata: organization.encryptedPrivateMetadata },
                data: {
                    encryptedPrivateMetadata: protectAtRest(
                        safeJsonString(nextMetadata),
                        'organization_private_metadata'
                    ),
                },
            });
            await persistBillingStateToStore(tx, organizationId, nextState);

            await logAdminActivity(tx, {
                organizationId,
                actorMemberId: actorMembership.memberId,
                actionType: 'admin_billing_reconciliation_run',
                targetType: 'organization_billing_reconciliation',
                targetId: report.runId,
                metadata: {
                    mode: report.mode,
                    status: report.status,
                    autoActions: report.autoActions,
                    seatOverage: report.seatOverage,
                    overdueInvoicesCount: report.overdueInvoicesCount,
                },
            });
        });

        const response = buildBillingResponse(nextState, seatUsage);
        return res.json({
            organizationId,
            report,
            ...response,
        });
    } catch (error) {
        if (['P2025', 'P2034', 'BILLING_INVOICE_CONFLICT'].includes(error?.code)) {
            return errorResponse(res, 409, 'Billing changed. Refresh and retry.', 'ADMIN_BILLING_STATE_CONFLICT');
        }
        console.error('admin billing reconciliation run failed');
        return errorResponse(res, 500, 'Unable to run billing reconciliation.', 'ADMIN_BILLING_RECON_RUN_FAILED');
    }
});

module.exports = router;
