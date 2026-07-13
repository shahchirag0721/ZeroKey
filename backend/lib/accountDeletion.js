const ACCOUNT_DELETION_CONFIRM_TEXT = 'DELETE MY ACCOUNT';
const ACCOUNT_DELETION_WAIT_DAYS = 7;
const ACCOUNT_DELETION_NOTIFICATION_TYPE = 'account_deletion_scheduled';
const ACCOUNT_DELETION_NOTIFICATION_CATEGORY = 'security';

function parseScheduledDeletionDate(payloadJson) {
    if (typeof payloadJson !== 'string' || !payloadJson.trim()) return null;
    try {
        const parsed = JSON.parse(payloadJson);
        const scheduledFor = typeof parsed?.scheduledFor === 'string' ? parsed.scheduledFor : '';
        if (!scheduledFor) return null;
        const date = new Date(scheduledFor);
        return Number.isNaN(date.getTime()) ? null : date;
    } catch {
        return null;
    }
}

async function getLatestAccountDeletionNotification(prisma, userId) {
    return prisma.notification.findFirst({
        where: {
            userId,
            type: ACCOUNT_DELETION_NOTIFICATION_TYPE,
        },
        orderBy: {
            createdAt: 'desc',
        },
    });
}

function getAccountDeletionStateFromNotification(record) {
    const scheduledAt = parseScheduledDeletionDate(record?.payloadJson || '');
    if (!record || !scheduledAt) {
        return {
            scheduledAt: null,
            pending: false,
            due: false,
            exists: false,
        };
    }
    const now = Date.now();
    const ts = scheduledAt.getTime();
    return {
        scheduledAt,
        pending: ts > now,
        due: ts <= now,
        exists: true,
    };
}

async function getAccountDeletionState(prisma, userId) {
    const notification = await getLatestAccountDeletionNotification(prisma, userId);
    return getAccountDeletionStateFromNotification(notification);
}

module.exports = {
    ACCOUNT_DELETION_CONFIRM_TEXT,
    ACCOUNT_DELETION_WAIT_DAYS,
    ACCOUNT_DELETION_NOTIFICATION_TYPE,
    ACCOUNT_DELETION_NOTIFICATION_CATEGORY,
    parseScheduledDeletionDate,
    getLatestAccountDeletionNotification,
    getAccountDeletionStateFromNotification,
    getAccountDeletionState,
};
