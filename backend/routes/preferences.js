const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { logActivityEvent } = require('../lib/activityLogger');
const { parseRecoveryHashes } = require('../lib/twoFactor');
const { decryptEmail } = require('../lib/security');
const {
    ACCOUNT_DELETION_CONFIRM_TEXT,
    ACCOUNT_DELETION_WAIT_DAYS,
    ACCOUNT_DELETION_NOTIFICATION_TYPE,
    ACCOUNT_DELETION_NOTIFICATION_CATEGORY,
    getLatestAccountDeletionNotification,
    getAccountDeletionStateFromNotification,
} = require('../lib/accountDeletion');
const {
    DEFAULT_NOTIFICATION_PREFERENCES,
    getNotificationPreferences,
    upsertNotificationPreferences,
} = require('../lib/notifications');

const router = express.Router();

const DEFAULT_SECURITY_PREFERENCES = {
    darkMode: true,
    autoLock: true,
    autoLockMinutes: 15,
    clipboardClear: true,
    sessionExpiryEnabled: true,
    sessionExpiryMinutes: 30,
};

function serializeAccountDeletionStatus(record) {
    const deletionState = getAccountDeletionStateFromNotification(record);
    if (!deletionState.exists || !deletionState.scheduledAt) {
        return {
            pending: false,
            requestedAt: null,
            scheduledFor: null,
            waitDays: ACCOUNT_DELETION_WAIT_DAYS,
            confirmText: ACCOUNT_DELETION_CONFIRM_TEXT,
        };
    }

    const requestedAt = record.createdAt instanceof Date
        ? record.createdAt
        : new Date(record.createdAt);

    return {
        pending: deletionState.pending,
        requestedAt: Number.isNaN(requestedAt.getTime()) ? null : requestedAt.toISOString(),
        scheduledFor: deletionState.scheduledAt.toISOString(),
        waitDays: ACCOUNT_DELETION_WAIT_DAYS,
        confirmText: ACCOUNT_DELETION_CONFIRM_TEXT,
    };
}

function clampAutoLockMinutes(value, fallback = DEFAULT_SECURITY_PREFERENCES.autoLockMinutes) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(120, Math.max(1, parsed));
}

function clampSessionExpiryMinutes(value, fallback = DEFAULT_SECURITY_PREFERENCES.sessionExpiryMinutes) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(43200, Math.max(5, parsed));
}

function normalizeSecurityPreferences(input = {}, fallback = DEFAULT_SECURITY_PREFERENCES) {
    return {
        darkMode: typeof input.darkMode === 'boolean' ? input.darkMode : Boolean(fallback.darkMode),
        autoLock: typeof input.autoLock === 'boolean' ? input.autoLock : Boolean(fallback.autoLock),
        autoLockMinutes: clampAutoLockMinutes(input.autoLockMinutes, clampAutoLockMinutes(fallback.autoLockMinutes)),
        clipboardClear: typeof input.clipboardClear === 'boolean'
            ? input.clipboardClear
            : Boolean(fallback.clipboardClear),
        sessionExpiryEnabled: typeof input.sessionExpiryEnabled === 'boolean'
            ? input.sessionExpiryEnabled
            : Boolean(fallback.sessionExpiryEnabled),
        sessionExpiryMinutes: clampSessionExpiryMinutes(
            input.sessionExpiryMinutes,
            clampSessionExpiryMinutes(fallback.sessionExpiryMinutes)
        ),
    };
}

function serializeSecurityPreferences(record) {
    if (!record) {
        return {
            ...DEFAULT_SECURITY_PREFERENCES,
            updatedAt: null,
        };
    }
    return {
        darkMode: Boolean(record.darkMode),
        autoLock: Boolean(record.autoLock),
        autoLockMinutes: clampAutoLockMinutes(record.autoLockMinutes),
        clipboardClear: Boolean(record.clipboardClear),
        sessionExpiryEnabled: Boolean(record.sessionExpiryEnabled),
        sessionExpiryMinutes: clampSessionExpiryMinutes(record.sessionExpiryMinutes),
        updatedAt: record.updatedAt,
    };
}

function serializeTwoFactorStatus(record) {
    const enabled = Boolean(record?.isEnabled && record?.secretEncrypted);
    const recoveryCodesRemaining = enabled
        ? parseRecoveryHashes(record?.recoveryCodesHashJson).length
        : 0;
    return {
        enabled,
        method: enabled ? 'authenticator' : null,
        enabledAt: enabled ? record?.enabledAt || null : null,
        setupPending: Boolean(
            record?.pendingSecretEncrypted
            && record?.pendingExpiresAt
            && record.pendingExpiresAt > new Date()
        ),
        recoveryCodesRemaining,
    };
}

router.get('/security', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const record = await prisma.userSecurityPreference.findUnique({
            where: { userId },
        });
        return res.json({
            preferences: serializeSecurityPreferences(record),
        });
    } catch (error) {
        console.error(`[preferences] load security failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/profile', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: {
                emailEncrypted: true,
                createdAt: true,
            },
        });

        if (!user) {
            return res.status(404).json({ error: 'User not found.' });
        }

        return res.json({
            profile: {
                email: decryptEmail(user.emailEncrypted),
                emailEditable: false,
                createdAt: user.createdAt,
            },
        });
    } catch (error) {
        console.error(`[preferences] load profile failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/account-deletion/status', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const latestNotification = await getLatestAccountDeletionNotification(prisma, userId);
        return res.json({
            status: serializeAccountDeletionStatus(latestNotification),
            serverTime: new Date().toISOString(),
        });
    } catch (error) {
        console.error(`[preferences] load account deletion status failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/account-deletion/request', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const confirmText = String(req.body?.confirmText || '').trim().toUpperCase();
        const reason = String(req.body?.reason || '').trim().slice(0, 400);

        if (confirmText !== ACCOUNT_DELETION_CONFIRM_TEXT) {
            return res.status(400).json({
                error: `Type exactly "${ACCOUNT_DELETION_CONFIRM_TEXT}" to confirm deletion request.`,
            });
        }

        const existing = await getLatestAccountDeletionNotification(prisma, userId);
        const existingStatus = serializeAccountDeletionStatus(existing);
        if (existingStatus.pending) {
            return res.json({
                ok: true,
                alreadyScheduled: true,
                status: existingStatus,
            });
        }

        const now = new Date();
        const scheduledFor = new Date(now.getTime() + (ACCOUNT_DELETION_WAIT_DAYS * 24 * 60 * 60 * 1000));
        const payload = JSON.stringify({
            requestedAt: now.toISOString(),
            scheduledFor: scheduledFor.toISOString(),
            reason: reason || null,
        });

        const scheduleResult = await prisma.$transaction(async (tx) => {
            const created = await tx.notification.create({
                data: {
                    userId,
                    category: ACCOUNT_DELETION_NOTIFICATION_CATEGORY,
                    type: ACCOUNT_DELETION_NOTIFICATION_TYPE,
                    title: 'Account deletion scheduled',
                    message: `Your account is scheduled for permanent deletion in ${ACCOUNT_DELETION_WAIT_DAYS} days.`,
                    severity: 'warning',
                    payloadJson: payload,
                },
            });

            const revokedSessions = await tx.userDevice.deleteMany({
                where: { userId },
            });

            await tx.loginTwoFactorChallenge.deleteMany({
                where: { userId },
            });

            return {
                created,
                revokedCount: revokedSessions.count || 0,
            };
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'account_deletion_scheduled',
            status: 'warning',
            targetType: 'account',
            targetLabel: 'Account deletion',
            req,
            metadata: {
                scheduledFor: scheduledFor.toISOString(),
                waitDays: ACCOUNT_DELETION_WAIT_DAYS,
                hasReason: Boolean(reason),
                revokedSessions: scheduleResult.revokedCount,
            },
        });

        return res.json({
            ok: true,
            status: serializeAccountDeletionStatus(scheduleResult.created),
            revokedSessions: scheduleResult.revokedCount,
        });
    } catch (error) {
        console.error(`[preferences] schedule account deletion failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/snapshot', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const [pref, twoFactor, notifications] = await Promise.all([
            prisma.userSecurityPreference.findUnique({
                where: { userId },
            }),
            prisma.userTwoFactor.findUnique({
                where: { userId },
            }),
            getNotificationPreferences(prisma, userId),
        ]);

        return res.json({
            preferences: serializeSecurityPreferences(pref),
            twoFactor: serializeTwoFactorStatus(twoFactor),
            notifications,
            serverTime: new Date().toISOString(),
        });
    } catch (error) {
        console.error(`[preferences] snapshot failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.put('/security', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const existing = await prisma.userSecurityPreference.findUnique({
            where: { userId },
        });

        const next = normalizeSecurityPreferences(req.body || {}, existing || DEFAULT_SECURITY_PREFERENCES);

        const saved = await prisma.userSecurityPreference.upsert({
            where: { userId },
            update: next,
            create: {
                userId,
                ...next,
            },
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'security_preferences_updated',
            status: 'info',
            targetType: 'settings',
            targetLabel: 'Security preferences',
            req,
            metadata: {
                autoLock: saved.autoLock,
                autoLockMinutes: saved.autoLockMinutes,
                clipboardClear: saved.clipboardClear,
                darkMode: saved.darkMode,
                sessionExpiryEnabled: saved.sessionExpiryEnabled,
                sessionExpiryMinutes: saved.sessionExpiryMinutes,
            },
        });

        return res.json({
            ok: true,
            preferences: serializeSecurityPreferences(saved),
        });
    } catch (error) {
        console.error(`[preferences] save security failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/notifications', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const preferences = await getNotificationPreferences(prisma, userId);
        return res.json({ preferences });
    } catch (error) {
        console.error(`[preferences] load notification prefs failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.put('/notifications', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const input = req.body || {};
        const saved = await upsertNotificationPreferences(prisma, userId, input);

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'notification_preferences_updated',
            status: 'info',
            targetType: 'settings',
            targetLabel: 'Notification preferences',
            req,
            metadata: {
                ...DEFAULT_NOTIFICATION_PREFERENCES,
                ...saved,
            },
        });

        return res.json({
            ok: true,
            preferences: saved,
        });
    } catch (error) {
        console.error(`[preferences] save notification prefs failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
