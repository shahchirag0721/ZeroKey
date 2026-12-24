const { logFailure } = require('../lib/secretSecurity');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { lockAccountCryptography, VaultCryptographicConflict } = require('../lib/vaultRootProfiles');
const { revokeCredentialSessions } = require('../lib/session');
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

// Write only the supplied settings. Another session may have committed a
// different setting between requests, including the first insert for a user.
function securityPreferenceChanges(input) {
    const changes = {};
    for (const key of ['darkMode', 'autoLock', 'clipboardClear', 'sessionExpiryEnabled']) {
        if (typeof input[key] === 'boolean') changes[key] = input[key];
    }
    const lock = clampAutoLockMinutes(input.autoLockMinutes, null);
    const expiry = clampSessionExpiryMinutes(input.sessionExpiryMinutes, null);
    if (lock !== null) changes.autoLockMinutes = lock;
    if (expiry !== null) changes.sessionExpiryMinutes = expiry;
    return changes;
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
        logFailure('[preferences] load security failed');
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
        logFailure('[preferences] load profile failed');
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
        logFailure('[preferences] load account deletion status failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/account-deletion/request', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const confirmText = typeof req.body?.confirmText === 'string'
            ? req.body.confirmText.trim().toUpperCase() : '';
        const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 400) : '';

        if (confirmText !== ACCOUNT_DELETION_CONFIRM_TEXT) {
            return res.status(400).json({
                error: `Type exactly "${ACCOUNT_DELETION_CONFIRM_TEXT}" to confirm deletion request.`,
            });
        }

        const scheduleResult = await prisma.$transaction(async (tx) => {
            // Serialize the decision with other account changes before reading
            // the latest schedule. Two sessions may have passed auth together.
            await lockAccountCryptography(tx, userId);
            const existing = await getLatestAccountDeletionNotification(tx, userId);
            if (getAccountDeletionStateFromNotification(existing).exists) {
                return { existing };
            }

            const now = new Date();
            const active = await tx.userSession.findFirst({
                where: {
                    id: req.user.sessionId, userId, deviceId: req.user.sessionDeviceId,
                    revokedAt: null, expiresAt: { gt: now },
                },
                select: { id: true },
            });
            const device = active && await tx.userDevice.findFirst({
                where: { id: req.user.sessionDeviceId, userId }, select: { id: true },
            });
            if (!device) return { expired: true };

            const scheduledFor = new Date(now.getTime() + ACCOUNT_DELETION_WAIT_DAYS * 86400000);
            const payload = JSON.stringify({
                requestedAt: now.toISOString(),
                scheduledFor: scheduledFor.toISOString(),
                reason: reason || null,
            });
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

            const revokedCount = await revokeCredentialSessions(tx, userId);
            await tx.userDevice.deleteMany({
                where: { userId },
            });

            await tx.loginTwoFactorChallenge.deleteMany({
                where: { userId },
            });

            return { created, scheduledFor, revokedCount };
        });

        if (scheduleResult.existing) {
            const status = serializeAccountDeletionStatus(scheduleResult.existing);
            if (!status.pending) return res.status(401).json({ error: 'Account deletion waiting window has elapsed.' });
            return res.json({ ok: true, alreadyScheduled: true, status });
        }
        if (scheduleResult.expired) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'account_deletion_scheduled',
            status: 'warning',
            targetType: 'account',
            targetLabel: 'Account deletion',
            req,
            metadata: {
                scheduledFor: scheduleResult.scheduledFor.toISOString(),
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
        if (error instanceof VaultCryptographicConflict) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }
        logFailure('[preferences] schedule account deletion failed');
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
        logFailure('[preferences] snapshot failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.put('/security', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const next = securityPreferenceChanges(req.body || {});

        const saved = await prisma.userSecurityPreference.upsert({
            where: { userId },
            update: next,
            create: { userId, ...DEFAULT_SECURITY_PREFERENCES, ...next },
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
        logFailure('[preferences] save security failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/notifications', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const preferences = await getNotificationPreferences(prisma, userId);
        return res.json({ preferences });
    } catch (error) {
        logFailure('[preferences] load notification prefs failed');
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
        logFailure('[preferences] save notification prefs failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
