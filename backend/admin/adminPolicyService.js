const prisma = require('../prisma/client');
const { STEP_UP_WINDOW_MS } = require('../middleware/stepUp');
const { ADMIN_STEP_UP_ACTIONS } = require('./adminStepUp');
const adminDeviceTrustService = require('./adminDeviceTrustService');

const ADMIN_POLICY_MODES = new Set(['off', 'monitor', 'enforce']);
const MFA_STEP_UP_METHODS = new Set(['totp', 'passkey', 'webauthn', 'security_key']);
const PASSKEY_STEP_UP_METHODS = new Set(['passkey', 'webauthn', 'security_key']);

const ADMIN_POLICY_ACTIONS = Object.freeze({
    ...ADMIN_STEP_UP_ACTIONS,
});
const ADMIN_POLICY_ACTION_IDS = new Set(Object.values(ADMIN_POLICY_ACTIONS));

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

function normalizeRole(role) {
    const safe = sanitizeText(role, 40).toLowerCase();
    if (safe === 'owner' || safe === 'admin' || safe === 'manager' || safe === 'member' || safe === 'guest' || safe === 'auditor') {
        return safe;
    }
    return 'member';
}

function parseBoolean(value, fallback = false) {
    if (value === undefined || value === null || value === '') return Boolean(fallback);
    if (typeof value === 'boolean') return value;
    const safe = sanitizeText(value, 24).toLowerCase();
    if (safe === 'true' || safe === '1' || safe === 'yes' || safe === 'on') return true;
    if (safe === 'false' || safe === '0' || safe === 'no' || safe === 'off') return false;
    return Boolean(fallback);
}

function normalizePolicyMode(value) {
    const safe = sanitizeText(value, 24).toLowerCase();
    if (!ADMIN_POLICY_MODES.has(safe)) return 'monitor';
    return safe;
}

function getAdminEndpointPolicyMode() {
    return normalizePolicyMode(process.env.ADMIN_ENDPOINT_POLICY_MODE);
}

function resolveAdminPolicyAction(actionOrKey) {
    const asKey = sanitizeText(actionOrKey, 120);
    if (ADMIN_POLICY_ACTIONS[asKey]) return ADMIN_POLICY_ACTIONS[asKey];
    const safeAction = sanitizeText(actionOrKey, 120).toLowerCase();
    if (ADMIN_POLICY_ACTION_IDS.has(safeAction)) return safeAction;
    return 'admin_sensitive_action';
}

function normalizeStepUpMethod(value) {
    return sanitizeText(value, 64).toLowerCase();
}

function hasFreshStepUp(authSession, nowMs = Date.now()) {
    const stepUpAtValue = authSession?.stepUpAt;
    if (!stepUpAtValue) return false;
    const stepUpAtMs = new Date(stepUpAtValue).getTime();
    if (!Number.isFinite(stepUpAtMs)) return false;
    return stepUpAtMs <= nowMs && (nowMs - stepUpAtMs) <= STEP_UP_WINDOW_MS;
}

function normalizeOrganizationPolicy(policyRow) {
    return {
        requireMfa: parseBoolean(policyRow?.requireMfa, true),
        requireAdminPasskey: parseBoolean(policyRow?.requireAdminPasskey, false),
        requireDeviceApproval: parseBoolean(policyRow?.requireDeviceApproval, false),
        requireStepUpForExport: parseBoolean(policyRow?.requireStepUpForExport, true),
        restrictQuickUnlock: parseBoolean(policyRow?.restrictQuickUnlock, true),
        sessionTimeoutMinutes: Number.isFinite(Number(policyRow?.sessionTimeoutMinutes))
            ? Math.max(1, Math.min(1440, Number(policyRow.sessionTimeoutMinutes)))
            : 30,
    };
}

function evaluatePolicyViolations({
    policy,
    action,
    authSession,
    sessionDeviceId,
    deviceTrust,
}) {
    const nowMs = Date.now();
    const stepUpFresh = hasFreshStepUp(authSession, nowMs);
    const stepUpMethod = normalizeStepUpMethod(authSession?.stepUpMethod);
    const isSensitiveAction = ADMIN_POLICY_ACTION_IDS.has(action);
    const violations = [];

    if (isSensitiveAction && policy.requireMfa) {
        if (!stepUpFresh || !MFA_STEP_UP_METHODS.has(stepUpMethod)) {
            violations.push({
                key: 'require_mfa',
                code: 'ADMIN_POLICY_REQUIRE_MFA',
                error: 'Admin action blocked by policy. MFA step-up is required.',
            });
        }
    }

    if (isSensitiveAction && policy.requireAdminPasskey) {
        if (!stepUpFresh || !PASSKEY_STEP_UP_METHODS.has(stepUpMethod)) {
            violations.push({
                key: 'require_admin_passkey',
                code: 'ADMIN_POLICY_REQUIRE_ADMIN_PASSKEY',
                error: 'Admin action blocked by policy. Passkey step-up is required.',
            });
        }
    }

    if (isSensitiveAction && policy.requireDeviceApproval) {
        if (!sanitizeText(sessionDeviceId, 128) || deviceTrust?.trusted !== true) {
            violations.push({
                key: 'require_trusted_device',
                code: 'ADMIN_POLICY_REQUIRE_TRUSTED_DEVICE',
                error: 'Admin action blocked by policy. Trusted device is required.',
            });
        }
    }

    return {
        violations,
        stepUpFresh,
        stepUpMethod,
    };
}

async function evaluateAdminEndpointPolicy({
    organizationId,
    userId,
    action,
    authSession,
    sessionDeviceId,
}) {
    const safeOrganizationId = sanitizeText(organizationId, 120);
    const safeUserId = sanitizeText(userId, 120);
    const resolvedAction = resolveAdminPolicyAction(action);
    const mode = getAdminEndpointPolicyMode();
    const baseDecision = {
        mode,
        action: resolvedAction,
        organizationId: safeOrganizationId,
        userId: safeUserId,
        role: 'member',
        membershipActive: false,
        policy: normalizeOrganizationPolicy(null),
        deviceTrust: {
            trusted: false,
            status: 'unknown',
            source: 'not_evaluated',
            sessionDeviceId: sanitizeText(sessionDeviceId, 120),
            keyBound: false,
            lastTrustEventAt: '',
        },
        violations: [],
        blocked: false,
        ok: true,
        code: '',
        error: '',
    };

    if (mode === 'off') {
        return baseDecision;
    }
    if (!safeOrganizationId || !safeUserId) {
        return baseDecision;
    }

    const [membership, organizationPolicy] = await Promise.all([
        prisma.organizationMember.findFirst({
            where: {
                organizationId: safeOrganizationId,
                userId: safeUserId,
                status: 'active',
            },
            select: {
                id: true,
                role: true,
            },
        }),
        prisma.organizationPolicy.findUnique({
            where: { organizationId: safeOrganizationId },
            select: {
                requireMfa: true,
                requireAdminPasskey: true,
                requireDeviceApproval: true,
                requireStepUpForExport: true,
                restrictQuickUnlock: true,
                sessionTimeoutMinutes: true,
            },
        }),
    ]);

    if (!membership) {
        return baseDecision;
    }

    const role = normalizeRole(membership.role);
    const policy = normalizeOrganizationPolicy(organizationPolicy);
    const deviceTrust = await adminDeviceTrustService.resolveAdminDeviceTrustState(prisma, {
        userId: safeUserId,
        sessionDeviceId,
    });
    const evaluated = evaluatePolicyViolations({
        policy,
        action: resolvedAction,
        authSession,
        sessionDeviceId,
        deviceTrust,
    });
    const firstViolation = evaluated.violations[0] || null;
    const blocked = mode === 'enforce' && Boolean(firstViolation);

    return {
        mode,
        action: resolvedAction,
        organizationId: safeOrganizationId,
        userId: safeUserId,
        role,
        membershipActive: true,
        policy,
        deviceTrust,
        stepUpFresh: evaluated.stepUpFresh,
        stepUpMethod: evaluated.stepUpMethod,
        violations: evaluated.violations,
        blocked,
        ok: !blocked,
        code: firstViolation?.code || '',
        error: firstViolation?.error || '',
    };
}

function requireAdminEndpointPolicy(actionOrKey, options = {}) {
    const resolvedAction = resolveAdminPolicyAction(actionOrKey);
    const orgIdParam = sanitizeText(options.orgIdParam, 80) || 'orgId';

    return describeApiGuard(async (req, res, next) => {
        try {
            const organizationId = sanitizeText(req.params?.[orgIdParam], 120);
            const userId = sanitizeText(req.user?.user?.id, 120);
            if (!organizationId || !userId) {
                return next();
            }
            const decision = await evaluateAdminEndpointPolicy({
                organizationId,
                userId,
                action: resolvedAction,
                authSession: req.adminStepUp?.satisfied && req.stepUp?.at
                    ? { ...req.authSession, stepUpAt: req.stepUp.at, stepUpMethod: req.stepUp.method }
                    : req.authSession,
                sessionDeviceId: req.user?.sessionDeviceId,
            });
            req.adminPolicyDecision = decision;
            if (!decision.blocked) {
                return next();
            }
            return res.status(403).json({
                error: decision.error || 'Admin action blocked by policy.',
                code: decision.code || 'ADMIN_POLICY_RESTRICTED',
                action: decision.action,
                policy: decision.policy,
                deviceTrust: decision.deviceTrust,
                violations: decision.violations,
                stepUpRequired: decision.violations.some((violation) => (
                    violation.code === 'ADMIN_POLICY_REQUIRE_MFA'
                    || violation.code === 'ADMIN_POLICY_REQUIRE_ADMIN_PASSKEY'
                )),
            });
        } catch (_error) {
            const mode = getAdminEndpointPolicyMode();
            if (mode === 'enforce') {
                return res.status(500).json({
                    error: 'Unable to evaluate admin policy requirements.',
                    code: 'ADMIN_POLICY_EVALUATION_FAILED',
                    action: resolvedAction,
                });
            }
            return next();
        }
    }, 'requireAdminEndpointPolicy', actionOrKey);
}

module.exports = {
    ADMIN_POLICY_ACTIONS,
    ADMIN_POLICY_ACTION_IDS,
    normalizePolicyMode,
    getAdminEndpointPolicyMode,
    resolveAdminPolicyAction,
    evaluateAdminEndpointPolicy,
    requireAdminEndpointPolicy,
};
const { describeApiGuard } = require('../lib/apiGuardMetadata');
