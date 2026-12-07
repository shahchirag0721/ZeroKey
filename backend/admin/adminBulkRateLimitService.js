const { AttemptLimiter, buildAttemptKey, toPositiveInt } = require('../lib/attemptLimiter');
const { getClientIp } = require('../lib/security');
const { ADMIN_STEP_UP_ACTIONS } = require('./adminStepUp');

const ADMIN_BULK_RATE_LIMIT_MODES = new Set(['off', 'monitor', 'enforce']);
const ADMIN_BULK_RATE_LIMIT_ACTIONS = Object.freeze({
    ...ADMIN_STEP_UP_ACTIONS,
});
const ADMIN_BULK_RATE_LIMIT_ACTION_IDS = new Set(Object.values(ADMIN_BULK_RATE_LIMIT_ACTIONS));

const ADMIN_BULK_RATE_LIMIT_SCOPE_DEFAULTS = Object.freeze({
    default: Object.freeze({
        maxAttempts: 15,
        blockWindowMs: 10 * 60 * 1000,
    }),
    persona_bulk: Object.freeze({
        maxAttempts: 25,
        blockWindowMs: 10 * 60 * 1000,
    }),
    billing_bulk: Object.freeze({
        maxAttempts: 6,
        blockWindowMs: 10 * 60 * 1000,
    }),
});

const limiterRegistry = new Map();

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

function clampInt(value, min, max, fallback = min) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function normalizeAdminBulkRateLimitMode(value) {
    const safe = sanitizeText(value, 32).toLowerCase();
    if (!ADMIN_BULK_RATE_LIMIT_MODES.has(safe)) return 'enforce';
    return safe;
}

function getAdminBulkRateLimitMode() {
    return normalizeAdminBulkRateLimitMode(process.env.ADMIN_BULK_RATE_LIMIT_MODE);
}

function resolveAdminBulkRateLimitAction(actionOrKey) {
    const asKey = sanitizeText(actionOrKey, 120);
    if (ADMIN_BULK_RATE_LIMIT_ACTIONS[asKey]) return ADMIN_BULK_RATE_LIMIT_ACTIONS[asKey];
    const safeAction = sanitizeText(actionOrKey, 120).toLowerCase();
    if (ADMIN_BULK_RATE_LIMIT_ACTION_IDS.has(safeAction)) return safeAction;
    return 'admin_sensitive_action';
}

function normalizeScope(value) {
    const safe = sanitizeText(value, 80).toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    if (!safe) return 'default';
    return safe;
}

function toEnvScopePrefix(scope) {
    return normalizeScope(scope).toUpperCase();
}

function resolveLimiterConfig(options = {}) {
    const scope = normalizeScope(options.scope || 'default');
    const scopeDefaults = ADMIN_BULK_RATE_LIMIT_SCOPE_DEFAULTS[scope]
        || ADMIN_BULK_RATE_LIMIT_SCOPE_DEFAULTS.default;
    const scopePrefix = toEnvScopePrefix(scope);

    const maxAttempts = clampInt(
        options.maxAttempts,
        1,
        5000,
        clampInt(
            toPositiveInt(
                process.env[`ADMIN_BULK_RATE_LIMIT_${scopePrefix}_MAX_ATTEMPTS`],
                toPositiveInt(
                    process.env.ADMIN_BULK_RATE_LIMIT_MAX_ATTEMPTS,
                    scopeDefaults.maxAttempts
                )
            ),
            1,
            5000,
            scopeDefaults.maxAttempts
        )
    );
    const blockWindowMs = clampInt(
        options.blockWindowMs,
        1000,
        24 * 60 * 60 * 1000,
        clampInt(
            toPositiveInt(
                process.env[`ADMIN_BULK_RATE_LIMIT_${scopePrefix}_WINDOW_MS`],
                toPositiveInt(
                    process.env.ADMIN_BULK_RATE_LIMIT_WINDOW_MS,
                    scopeDefaults.blockWindowMs
                )
            ),
            1000,
            24 * 60 * 60 * 1000,
            scopeDefaults.blockWindowMs
        )
    );
    const forgetAfterMs = clampInt(
        options.forgetAfterMs,
        blockWindowMs,
        30 * 24 * 60 * 60 * 1000,
        clampInt(
            toPositiveInt(
                process.env[`ADMIN_BULK_RATE_LIMIT_${scopePrefix}_FORGET_AFTER_MS`],
                toPositiveInt(
                    process.env.ADMIN_BULK_RATE_LIMIT_FORGET_AFTER_MS,
                    blockWindowMs * 4
                )
            ),
            blockWindowMs,
            30 * 24 * 60 * 60 * 1000,
            blockWindowMs * 4
        )
    );

    return {
        scope,
        maxAttempts,
        blockWindowMs,
        forgetAfterMs,
    };
}

function getLimiter(config = {}) {
    const key = [
        normalizeScope(config.scope || 'default'),
        clampInt(config.maxAttempts, 1, 5000, 15),
        clampInt(config.blockWindowMs, 1000, 24 * 60 * 60 * 1000, 10 * 60 * 1000),
        clampInt(config.forgetAfterMs, 1000, 30 * 24 * 60 * 60 * 1000, 40 * 60 * 1000),
    ].join('|');
    if (!limiterRegistry.has(key)) {
        limiterRegistry.set(key, new AttemptLimiter({
            maxAttempts: config.maxAttempts,
            blockWindowMs: config.blockWindowMs,
            forgetAfterMs: config.forgetAfterMs,
        }));
    }
    return limiterRegistry.get(key);
}

function buildAdminBulkRateLimitKey(req, actionId, options = {}) {
    const orgIdParam = sanitizeText(options.orgIdParam, 80) || 'orgId';
    const organizationId = sanitizeText(req.params?.[orgIdParam], 120) || 'unknown_org';
    const userId = sanitizeText(req.user?.user?.id, 120) || 'unknown_user';
    const sessionDeviceId = sanitizeText(req.user?.sessionDeviceId, 120) || 'unknown_device';
    const clientIp = sanitizeText(getClientIp(req), 120) || 'unknown_ip';
    const scope = normalizeScope(options.scope || 'default');
    return buildAttemptKey('admin_bulk_action', scope, actionId, organizationId, userId, sessionDeviceId, clientIp);
}

function requireAdminBulkActionRateLimit(actionIdOrKey, options = {}) {
    const resolvedAction = resolveAdminBulkRateLimitAction(actionIdOrKey);
    const explicitMode = options.mode
        ? normalizeAdminBulkRateLimitMode(options.mode)
        : '';

    return describeApiGuard(async (req, res, next) => {
        try {
            const mode = explicitMode || getAdminBulkRateLimitMode();
            const limiterConfig = resolveLimiterConfig(options);
            const limiter = getLimiter(limiterConfig);
            const attemptKey = buildAdminBulkRateLimitKey(req, resolvedAction, {
                orgIdParam: options.orgIdParam,
                scope: limiterConfig.scope,
            });
            const check = limiter.check(attemptKey);

            const decision = {
                mode,
                action: resolvedAction,
                scope: limiterConfig.scope,
                maxAttempts: limiterConfig.maxAttempts,
                blockWindowMs: limiterConfig.blockWindowMs,
                retryAfterMs: clampInt(check.retryAfterMs, 0, 7 * 24 * 60 * 60 * 1000, 0),
                blocked: Boolean(check.blocked),
            };
            req.adminBulkRateLimitDecision = decision;

            if (mode !== 'off' && decision.blocked) {
                if (decision.retryAfterMs > 0) {
                    const retryAfterSeconds = Math.max(1, Math.ceil(decision.retryAfterMs / 1000));
                    res.setHeader('Retry-After', String(retryAfterSeconds));
                    if (mode === 'enforce') {
                        return res.status(429).json({
                            error: `Too many ${decision.scope.replace(/_/g, ' ')} admin actions. Try again in ${retryAfterSeconds} seconds.`,
                            code: 'ADMIN_BULK_ACTION_RATE_LIMITED',
                            action: resolvedAction,
                            retryAfterSeconds,
                        });
                    }
                }
                if (mode === 'enforce') {
                    return res.status(429).json({
                        error: 'Too many admin actions. Try again later.',
                        code: 'ADMIN_BULK_ACTION_RATE_LIMITED',
                        action: resolvedAction,
                        retryAfterSeconds: 1,
                    });
                }
            }

            if (mode !== 'off') {
                limiter.fail(attemptKey);
            }
            return next();
        } catch (_error) {
            return res.status(500).json({
                error: 'Server error',
                code: 'ADMIN_BULK_ACTION_RATE_LIMITER_FAILED',
            });
        }
    }, 'requireAdminBulkActionRateLimit', actionIdOrKey);
}

module.exports = {
    ADMIN_BULK_RATE_LIMIT_ACTIONS,
    ADMIN_BULK_RATE_LIMIT_ACTION_IDS,
    normalizeAdminBulkRateLimitMode,
    getAdminBulkRateLimitMode,
    resolveAdminBulkRateLimitAction,
    requireAdminBulkActionRateLimit,
};

const { describeApiGuard } = require('../lib/apiGuardMetadata');

