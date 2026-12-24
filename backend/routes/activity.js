const { logFailure } = require('../lib/secretSecurity');
const express = require('express');
const prisma = require('../prisma/client');
const { usesPostgresql, readSnapshot } = require('../prisma/storeSql');
const auth = require('../middleware/auth');
const { persistActivityEvent } = require('../lib/activityLogger');

const router = express.Router();
const NEWEST_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }];
const DEFAULT_LIMIT = 120;
const MAX_LIMIT = 500;
const SERVER_ONLY_ACTIVITY_ACTIONS = new Set([
    'device_marked_trusted', 'device_marked_untrusted', 'emergency_package_released',
    'breach_scan_completed', 'breach_monitor_added',
    'login_success', 'login_2fa_challenge_issued', 'login_2fa_verified', 'login_2fa_failed',
    'two_factor_setup_started', 'two_factor_setup_regenerated', 'two_factor_secret_regenerated',
    'two_factor_enabled', 'two_factor_disabled', 'two_factor_recovery_codes_regenerated',
]);
const SENSITIVE_METADATA_KEYS = [
    'password',
    'secret',
    'token',
    'privatekey',
    'recoverykey',
    'recoverycode',
    'otp',
    'passphrase',
    'seed',
    'mnemonic',
    'masterpassword',
    'authsecret',
    'vaultkey',
    'email',
    'ciphertext',
    'nonce',
];

function toInt(value, fallback) {
    const parsed = Number.parseInt(String(value || ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return parsed;
}

function parseDate(value) {
    if (!value) return null;
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return null;
    return date;
}

function parseActionList(value) {
    if (typeof value !== 'string' || value.trim().length === 0) return [];
    return value
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
}

function parseMetadata(jsonValue) {
    if (typeof jsonValue !== 'string' || jsonValue.trim().length === 0) {
        return null;
    }
    try {
        const parsed = JSON.parse(jsonValue);
        return sanitizeMetadata(parsed, 0);
    } catch {
        return null;
    }
}

function normalizeMetadataKey(input) {
    return String(input || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveMetadataKey(key) {
    const normalized = normalizeMetadataKey(key);
    return SENSITIVE_METADATA_KEYS.some((entry) => normalized.includes(entry));
}

function sanitizeMetadata(value, depth = 0) {
    if (value === undefined || value === null) return null;
    if (depth >= 4) return '[truncated]';
    if (typeof value === 'string') return value.length > 220 ? `${value.slice(0, 220)}...` : value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'boolean') return value;
    if (Array.isArray(value)) return value.slice(0, 25).map((entry) => sanitizeMetadata(entry, depth + 1));
    if (typeof value === 'object') {
        const output = {};
        const entries = Object.entries(value).slice(0, 40);
        for (const [key, entryValue] of entries) {
            output[key] = isSensitiveMetadataKey(key)
                ? '[redacted]'
                : sanitizeMetadata(entryValue, depth + 1);
        }
        return output;
    }
    return null;
}

function sanitizeOptionalString(value, maxLength = 256) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.slice(0, maxLength);
}

function sanitizeStatus(value) {
    const normalized = sanitizeOptionalString(value, 32);
    if (!normalized) return 'info';
    return normalized.toLowerCase();
}

function sanitizeMetadataInput(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }
    return value;
}

function serializeEvent(event) {
    return {
        id: event.id,
        category: event.category,
        action: event.action,
        status: event.status,
        targetType: event.targetType,
        targetId: event.targetId,
        targetLabel: event.targetLabel,
        ipAddress: event.ipAddress,
        userAgent: event.userAgent,
        deviceId: event.deviceId,
        metadata: parseMetadata(event.metadataJson),
        createdAt: event.createdAt,
    };
}

router.get('/', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const limit = Math.min(Math.max(toInt(req.query.limit, DEFAULT_LIMIT), 1), MAX_LIMIT);
        const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
        const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
        const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
        const actions = parseActionList(req.query.actions);
        const from = parseDate(req.query.from);
        const to = parseDate(req.query.to);

        const where = {
            userId,
        };

        if (category && category !== 'all') {
            where.category = category;
        }
        if (status && status !== 'all') {
            where.status = status;
        }
        if (actions.length > 0) {
            where.action = { in: actions };
        }
        if (from || to) {
            where.createdAt = {};
            if (from) where.createdAt.gte = from;
            if (to) where.createdAt.lte = to;
        }
        if (query) {
            where.OR = [
                { action: { contains: query } },
                { category: { contains: query } },
                { targetType: { contains: query } },
                { targetLabel: { contains: query } },
                { status: { contains: query } },
                { ipAddress: { contains: query } },
                { userAgent: { contains: query } },
            ];
        }

        const events = await prisma.activityEvent.findMany({
            where,
            orderBy: NEWEST_FIRST,
            take: limit,
        });

        return res.json({
            events: events.map(serializeEvent),
            count: events.length,
        });
    } catch (error) {
        logFailure('[activity] list failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const payload = req.body || {};

        const category = sanitizeOptionalString(payload.category, 48);
        const action = sanitizeOptionalString(payload.action, 96)?.toLowerCase();
        if (!category || !action) {
            return res.status(400).json({ error: 'category and action are required' });
        }
        if (SERVER_ONLY_ACTIVITY_ACTIONS.has(action)) {
            return res.status(400).json({ error: 'This activity is recorded by the corresponding server workflow.' });
        }

        const notify = await persistActivityEvent({
            userId,
            category: category.toLowerCase(),
            action,
            status: sanitizeStatus(payload.status),
            targetType: sanitizeOptionalString(payload.targetType, 64),
            targetId: sanitizeOptionalString(payload.targetId, 128),
            targetLabel: sanitizeOptionalString(payload.targetLabel, 256),
            metadata: sanitizeMetadataInput(payload.metadata),
            req,
            emitAlert: false,
        });

        notify();
        return res.json({ ok: true });
    } catch (error) {
        logFailure('[activity] create failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

async function getActivityCounts(tx, userId, since) {
    if (usesPostgresql()) {
        // These predicates can use the existing per-category, action and status indexes.
        const window = { userId, createdAt: { gte: since } };
        const [totalEvents, accessLogs, vaultActions, alertFlags, passwordChanges] = await Promise.all([
            tx.activityEvent.count({ where: window }),
            tx.activityEvent.count({ where: { ...window, category: 'auth' } }),
            tx.activityEvent.count({ where: { ...window, category: 'vault' } }),
            tx.activityEvent.count({ where: { ...window, status: { in: ['failed', 'warning'] } } }),
            tx.activityEvent.count({ where: { ...window, action: 'vault_password_changed' } }),
        ]);
        return { totalEvents, accessLogs, vaultActions, alertFlags, passwordChanges };
    }

    const [counts] = await tx.$queryRaw`
        SELECT
            (SELECT COUNT(*) FROM "ActivityEvent"
             WHERE "userId" = ${userId} AND "createdAt" >= ${since}) AS "totalEvents",
            (SELECT COUNT(*) FROM "ActivityEvent"
             WHERE "userId" = ${userId} AND "createdAt" >= ${since}
             AND "category" = 'auth') AS "accessLogs",
            (SELECT COUNT(*) FROM "ActivityEvent"
             WHERE "userId" = ${userId} AND "createdAt" >= ${since}
             AND "category" = 'vault') AS "vaultActions",
            (SELECT COUNT(*) FROM "ActivityEvent"
             WHERE "userId" = ${userId} AND "createdAt" >= ${since}
             AND "status" IN ('failed', 'warning')) AS "alertFlags",
            (SELECT COUNT(*) FROM "ActivityEvent"
             WHERE "userId" = ${userId} AND "createdAt" >= ${since}
             AND "action" = 'vault_password_changed') AS "passwordChanges"
    `;
    return {
        totalEvents: Number(counts.totalEvents),
        accessLogs: Number(counts.accessLogs),
        vaultActions: Number(counts.vaultActions),
        alertFlags: Number(counts.alertFlags),
        passwordChanges: Number(counts.passwordChanges),
    };
}

router.get('/summary', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const thirtyDaysAgo = new Date(Date.now() - (30 * 24 * 60 * 60 * 1000));

        const { stats, latestAlert } = await readSnapshot(prisma, async tx => {
            const stats = await getActivityCounts(tx, userId, thirtyDaysAgo);
            const latestAlert = await tx.activityEvent.findFirst({
                where: {
                    userId,
                    createdAt: { gte: thirtyDaysAgo },
                    status: { in: ['failed', 'warning'] },
                },
                orderBy: NEWEST_FIRST,
            });
            return { stats, latestAlert };
        });

        return res.json({
            stats,
            latestAlert: latestAlert ? serializeEvent(latestAlert) : null,
            windowDays: 30,
        });
    } catch (error) {
        logFailure('[activity] summary failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/security-scan', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const payload = req.body || {};

        const toCount = (value) => {
            const parsed = Number.parseInt(String(value ?? 0), 10);
            if (!Number.isFinite(parsed) || parsed < 0) return 0;
            return parsed;
        };

        const total = toCount(payload.total);
        const strong = toCount(payload.strong);
        const medium = toCount(payload.medium);
        const weak = toCount(payload.weak);
        const reused = toCount(payload.reused);
        const compromised = toCount(payload.compromised);
        const oldPasswords = toCount(payload.oldPasswords);
        const missingTwoFactor = toCount(payload.missingTwoFactor);
        const inactiveAccounts = toCount(payload.inactiveAccounts);
        const duplicateDomains = toCount(payload.duplicateDomains);
        const unsecuredHttpUrls = toCount(payload.unsecuredHttpUrls);
        const scoreRaw = Number.parseInt(String(payload.score ?? 0), 10);
        const score = Number.isFinite(scoreRaw) ? Math.max(0, Math.min(100, scoreRaw)) : 0;
        const riskFlags = weak
            + reused
            + compromised
            + oldPasswords
            + missingTwoFactor
            + inactiveAccounts
            + duplicateDomains
            + unsecuredHttpUrls;

        const notify = await persistActivityEvent({
            userId,
            category: 'security',
            action: 'security_scan_completed',
            status: riskFlags > 0 ? 'warning' : 'success',
            targetType: 'vault',
            targetLabel: 'Deep scan',
            req,
            metadata: {
                total,
                strong,
                medium,
                weak,
                reused,
                compromised,
                oldPasswords,
                missingTwoFactor,
                inactiveAccounts,
                duplicateDomains,
                unsecuredHttpUrls,
                score,
                pwnedUnavailable: Boolean(payload.pwnedUnavailable),
                pwnedUnavailableReason: typeof payload.pwnedUnavailableReason === 'string'
                    ? payload.pwnedUnavailableReason
                    : null,
            },
        });

        notify();
        return res.json({ ok: true });
    } catch (error) {
        logFailure('[activity] security scan log failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
