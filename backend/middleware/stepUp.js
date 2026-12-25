const prisma = require('../prisma/client');
const { describeApiGuard } = require('../lib/apiGuardMetadata');

const configuredWindow = Number(process.env.STEP_UP_WINDOW_MS);
const STEP_UP_WINDOW_MS = Number.isSafeInteger(configuredWindow) && configuredWindow > 0
    ? Math.min(configuredWindow, 30 * 60 * 1000)
    : 10 * 60 * 1000;
const SINGLE_USE_ACTIONS = new Set([
    'vault_bulk_delete',
    'vault_bulk_purge',
    'vault_item_delete',
    'vault_item_purge',
    'disable_mfa',
    'rotate_master_key',
    'upgrade_kdf_profile',
    'rotate_vault_root_key',
    'remove_passkey',
]);

function grantActionPrefix(action) {
    return `grant:${action}:`;
}

async function storeStepUpGrant(tx, userId, sessionId, action, method) {
    const now = new Date();
    const sessionUpdate = await tx.userSession.updateMany({
        where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: now } },
        data: { stepUpAt: now, stepUpMethod: method },
    });
    if (sessionUpdate.count !== 1) return false;

    const prefix = grantActionPrefix(action);
    await tx.stepUpChallenge.deleteMany({ where: { sessionId, action: { startsWith: prefix } } });
    await tx.stepUpChallenge.create({
        data: {
            userId,
            sessionId,
            action: `${prefix}${method}`,
            createdAt: now,
            expiresAt: new Date(now.getTime() + STEP_UP_WINDOW_MS),
        },
    });
    return true;
}

async function evaluateStepUpGrant(req, action, { consume = false, client = prisma } = {}) {
    const sessionId = String(req.user?.sessionId || '').trim();
    const userId = req.user?.user?.id;
    if (!sessionId || !userId) {
        return { ok: false, code: 401, reason: 'session_required', error: 'Session required.' };
    }
    const now = new Date();
    const session = await client.userSession.findFirst({
        where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: now } },
        select: { id: true },
    });
    if (!session) {
        return { ok: false, code: 401, reason: 'session_expired', error: 'Session expired. Please login again.' };
    }

    const prefix = grantActionPrefix(action);
    const grantWhere = {
        sessionId,
        userId,
        action: { startsWith: prefix },
        consumedAt: null,
        createdAt: { gte: new Date(now.getTime() - STEP_UP_WINDOW_MS), lte: now },
        expiresAt: { gt: now },
    };
    const denial = { ok: false, code: 403, reason: 'step_up_required', error: 'Step-up authentication required.' };
    const grant = await client.stepUpChallenge.findFirst({
        where: grantWhere,
        orderBy: { createdAt: 'desc' },
        select: { id: true, action: true, createdAt: true },
    });
    if (!grant) return denial;

    if (consume) {
        const result = await client.stepUpChallenge.deleteMany({ where: { id: grant.id, ...grantWhere } });
        if (result.count !== 1) return denial;
    }
    return { ok: true, code: 200, reason: '', stepUp: { at: grant.createdAt, method: grant.action.slice(prefix.length) } };
}

function requireStepUp(action = 'sensitive_action') {
    return describeApiGuard(async (req, res, next) => {
        try {
            const grant = await evaluateStepUpGrant(req, action, { consume: SINGLE_USE_ACTIONS.has(action) });
            if (!grant.ok) {
                return res.status(grant.code).json({
                    error: grant.error,
                    stepUpRequired: grant.code === 403,
                    action,
                });
            }

            req.stepUp = grant.stepUp;
            return next();
        } catch (error) {
            return res.status(500).json({ error: 'Server error' });
        }
    }, 'requireStepUp', action);
}

module.exports = {
    requireStepUp,
    evaluateStepUpGrant,
    storeStepUpGrant,
    STEP_UP_WINDOW_MS,
};
