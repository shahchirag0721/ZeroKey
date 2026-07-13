const prisma = require('../prisma/client');
const { STEP_UP_WINDOW_MS } = require('../middleware/stepUp');

const ADMIN_STEP_UP_ACTIONS = Object.freeze({
    DELEGATED_PERSONA_UPDATE: 'admin_delegated_persona_update',
    DELEGATED_PERSONA_TEMPLATE_SAVE: 'admin_delegated_persona_template_save',
    DELEGATED_PERSONA_TEMPLATE_DELETE: 'admin_delegated_persona_template_delete',
    DELEGATED_PERSONA_TEMPLATE_APPLY: 'admin_delegated_persona_template_apply',
    BILLING_SUBSCRIPTION_UPDATE: 'admin_billing_subscription_update',
    BILLING_INVOICE_CREATE: 'admin_billing_invoice_create',
    BILLING_INVOICE_STATUS_UPDATE: 'admin_billing_invoice_status_update',
    BILLING_PROVIDER_SYNC_IMPORT: 'admin_billing_provider_sync_import',
    BILLING_RECONCILIATION_RUN: 'admin_billing_reconciliation_run',
    BILLING_LIFECYCLE_PREVIEW: 'admin_billing_lifecycle_preview',
    BILLING_LIFECYCLE_APPLY: 'admin_billing_lifecycle_apply',
    BILLING_PROVIDER_ACTION_STATUS_UPDATE: 'admin_billing_provider_action_status_update',
    ADMIN_CRITICAL_APPROVAL_CREATE: 'admin_critical_approval_create',
    ADMIN_CRITICAL_APPROVAL_APPROVE: 'admin_critical_approval_approve',
    ADMIN_SECRET_UPSERT: 'admin_secret_upsert',
    ADMIN_SECRET_REVOKE: 'admin_secret_revoke',
    ADMIN_AUDIT_EXPORT: 'admin_audit_export',
    ADMIN_POLICY_UPDATE: 'admin_policy_update',
    ADMIN_IDENTITY_SETTINGS_UPDATE: 'admin_identity_settings_update',
    ADMIN_SCIM_SYNC_RUN: 'admin_scim_sync_run',
    ADMIN_IDENTITY_PROVIDER_TEST: 'admin_identity_provider_test',
    ADMIN_SIEM_DESTINATION_UPDATE: 'admin_siem_destination_update',
    ADMIN_SIEM_DELIVERY_TEST: 'admin_siem_delivery_test',
    ADMIN_SIEM_DELIVERY_REPLAY: 'admin_siem_delivery_replay',
    ADMIN_SIEM_QUEUE_PROCESS: 'admin_siem_queue_process',
    ADMIN_CONTINUITY_PACKAGE_CREATE: 'admin_continuity_package_create',
    ADMIN_CONTINUITY_PACKAGE_STATUS_UPDATE: 'admin_continuity_package_status_update',
    ADMIN_BREAK_GLASS_TEST: 'admin_break_glass_test',
    ADMIN_INCIDENT_CASE_CREATE: 'admin_incident_case_create',
    ADMIN_INCIDENT_CASE_ASSIGN: 'admin_incident_case_assign',
    ADMIN_INCIDENT_CASE_TIMELINE_APPEND: 'admin_incident_case_timeline_append',
    ADMIN_INCIDENT_CASE_STATUS_UPDATE: 'admin_incident_case_status_update',
    ADMIN_INCIDENT_CASE_EXPORT: 'admin_incident_case_export',
    ADMIN_REPORT_EVIDENCE_PACK_AUTOMATION_UPDATE: 'admin_report_evidence_pack_automation_update',
    ADMIN_REPORT_EVIDENCE_PACK_GENERATE: 'admin_report_evidence_pack_generate',
    ADMIN_REPORT_EVIDENCE_PACK_EXPORT: 'admin_report_evidence_pack_export',
    ADMIN_REPORT_GENERATE: 'admin_report_generate',
    ADMIN_REPORT_COMPLIANCE_CONTROL_MAPPINGS_UPDATE: 'admin_report_compliance_control_mappings_update',
    ADMIN_REPORT_COMPLIANCE_REVIEW_WORKFLOW_UPDATE: 'admin_report_compliance_review_workflow_update',
    ADMIN_REPORT_COMPLIANCE_ATTESTATION_CREATE: 'admin_report_compliance_attestation_create',
    ADMIN_REPORT_COMPLIANCE_ATTESTATION_DECISION: 'admin_report_compliance_attestation_decision',
    ADMIN_REPORT_COMPLIANCE_EXPORT: 'admin_report_compliance_export',
    ADMIN_ACCESS_REVIEW_CREATE: 'admin_access_review_create',
    ADMIN_ACCESS_REVIEW_DECISION: 'admin_access_review_decision',
    ADMIN_ACCESS_REVIEW_CLOSE: 'admin_access_review_close',
    ADMIN_ACCESS_REVIEW_EXPORT: 'admin_access_review_export',
});

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

function normalizeAdminStepUpMode(value) {
    const safe = sanitizeText(value, 32).toLowerCase();
    if (safe === 'off') return 'off';
    if (safe === 'enforce') return 'enforce';
    return 'monitor';
}

function getAdminStepUpMode() {
    return normalizeAdminStepUpMode(process.env.ADMIN_STEP_UP_MODE);
}

async function evaluateStepUp(req) {
    const sessionId = sanitizeText(req.user?.sessionId, 120);
    if (!sessionId) {
        return {
            ok: false,
            code: 401,
            reason: 'session_required',
            error: 'Session required.',
        };
    }

    const session = await prisma.userSession.findUnique({
        where: { id: sessionId },
        select: {
            id: true,
            stepUpAt: true,
            stepUpMethod: true,
            revokedAt: true,
            expiresAt: true,
        },
    });

    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
        return {
            ok: false,
            code: 401,
            reason: 'session_expired',
            error: 'Session expired. Please login again.',
        };
    }

    if (!session.stepUpAt || (Date.now() - session.stepUpAt.getTime()) > STEP_UP_WINDOW_MS) {
        return {
            ok: false,
            code: 403,
            reason: 'step_up_required',
            error: 'Step-up authentication required.',
        };
    }

    return {
        ok: true,
        code: 200,
        reason: '',
        stepUp: {
            at: session.stepUpAt,
            method: session.stepUpMethod || 'unknown',
        },
    };
}

function requireAdminStepUp(actionIdOrKey, options = {}) {
    const resolvedAction = ADMIN_STEP_UP_ACTIONS[actionIdOrKey] || sanitizeText(actionIdOrKey, 120) || 'admin_sensitive_action';
    const explicitMode = options.mode ? normalizeAdminStepUpMode(options.mode) : null;

    return async (req, res, next) => {
        try {
            const mode = explicitMode || getAdminStepUpMode();
            req.adminStepUp = {
                action: resolvedAction,
                mode,
                required: mode !== 'off',
                satisfied: false,
                reason: '',
            };

            if (mode === 'off') {
                req.adminStepUp.satisfied = true;
                return next();
            }

            const evaluation = await evaluateStepUp(req);
            if (evaluation.ok) {
                req.stepUp = evaluation.stepUp;
                req.adminStepUp.satisfied = true;
                return next();
            }

            req.adminStepUp.reason = evaluation.reason;
            if (mode === 'monitor') {
                return next();
            }

            return res.status(evaluation.code).json({
                error: evaluation.error,
                stepUpRequired: evaluation.code === 403,
                action: resolvedAction,
            });
        } catch (_error) {
            return res.status(500).json({ error: 'Server error' });
        }
    };
}

module.exports = {
    ADMIN_STEP_UP_ACTIONS,
    normalizeAdminStepUpMode,
    getAdminStepUpMode,
    requireAdminStepUp,
};
