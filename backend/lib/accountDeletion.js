const ACCOUNT_DELETION_CONFIRM_TEXT = 'DELETE MY ACCOUNT';
const ACCOUNT_DELETION_WAIT_DAYS = 7;
const ACCOUNT_DELETION_NOTIFICATION_TYPE = 'account_deletion_scheduled';
const ACCOUNT_DELETION_NOTIFICATION_CATEGORY = 'security';
const DEFAULT_ACCOUNT_DELETION_PURGE_SCAN_LIMIT = 1000;
const DEFAULT_ACCOUNT_DELETION_PURGE_MAX_USERS = 25;
const NEWEST_DELETION_FIRST = [{ createdAt: 'desc' }, { id: 'desc' }];
const OLDEST_DELETION_FIRST = [{ createdAt: 'asc' }, { id: 'asc' }];
const DELETION_USER_SELECT = {
    createdOrganizations: { select: { id: true }, take: 1 },
    organizationMemberships: {
        where: {
            OR: [
                { status: { not: 'removed' } },
                { createdVaults: { some: {} } },
                { createdItems: { some: {} } },
                { updatedItems: { some: {} } },
                { itemVersions: { some: {} } },
                { createdInvites: { some: {} } },
            ],
        },
        select: { id: true, status: true },
    },
};

function toPositiveInt(value, fallback, min = 1, max = 10000) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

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
        orderBy: NEWEST_DELETION_FIRST,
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

async function findDueAccountDeletionCandidates(prisma, options = {}) {
    const scanLimit = toPositiveInt(
        options.scanLimit,
        DEFAULT_ACCOUNT_DELETION_PURGE_SCAN_LIMIT,
        1,
        10000
    );
    const now = options.now instanceof Date ? options.now : new Date();
    const candidates = [];
    let lastRow;
    while (true) {
        const rows = await prisma.notification.findMany({
            where: {
                type: ACCOUNT_DELETION_NOTIFICATION_TYPE,
                createdAt: { lte: now },
                ...(lastRow ? {
                    OR: [
                        { createdAt: { gt: lastRow.createdAt } },
                        { createdAt: lastRow.createdAt, id: { gt: lastRow.id } },
                    ],
                } : {}),
            },
            orderBy: OLDEST_DELETION_FIRST,
            take: scanLimit,
            select: { id: true, userId: true, payloadJson: true, createdAt: true },
        });
        for (const row of rows) {
            const scheduledAt = parseScheduledDeletionDate(row.payloadJson);
            if (!scheduledAt || scheduledAt > now) continue;

            const latest = await getLatestAccountDeletionNotification(prisma, row.userId);
            if (latest?.id !== row.id) continue;

            const user = await prisma.user.findUnique({
                where: { id: row.userId },
                select: DELETION_USER_SELECT,
            });
            candidates.push({
                userId: row.userId,
                notificationId: row.id,
                requestedAt: row.createdAt,
                scheduledAt,
                blockers: getDeletionBlockers(user, options.includeOrganizationUsers === true),
            });
        }
        if (rows.length < scanLimit) break;
        lastRow = rows.at(-1);
    }

    return candidates;
}

function getDeletionBlockers(user, includeOrganizationUsers) {
    if (!user) return ['missing_user'];
    const blockers = [];
    if (user.createdOrganizations.length) blockers.push('created_organizations');
    if (!includeOrganizationUsers && user.organizationMemberships.some(({ status }) => status !== 'removed')) {
        blockers.push('organization_memberships');
    }
    if (user.organizationMemberships.some(({ status }) => status === 'removed')) {
        blockers.push('organization_resource_references');
    }
    return blockers;
}

async function purgeDueAccountDeletions(prisma, options = {}) {
    const dryRun = options.dryRun !== false;
    const includeOrganizationUsers = options.includeOrganizationUsers === true;
    const maxUsers = toPositiveInt(
        options.maxUsers,
        DEFAULT_ACCOUNT_DELETION_PURGE_MAX_USERS,
        1,
        500
    );
    const now = options.now instanceof Date ? options.now : new Date();
    const candidates = await findDueAccountDeletionCandidates(prisma, { ...options, now });
    const purged = [];
    const skipped = [];
    const failed = [];
    let consideredCandidates = 0;
    let processed = 0;

    for (const candidate of candidates) {
        if (processed >= maxUsers) break;
        consideredCandidates += 1;
        if (candidate.blockers.length > 0) {
            skipped.push(candidate);
            continue;
        }

        if (dryRun) {
            skipped.push({
                ...candidate,
                blockers: ['dry_run'],
            });
            processed += 1;
            continue;
        }

        try {
            const blockers = await prisma.$transaction(async (tx) => {
                const latest = await getLatestAccountDeletionNotification(tx, candidate.userId);
                const scheduledAt = parseScheduledDeletionDate(latest?.payloadJson);
                if (latest?.id !== candidate.notificationId || !scheduledAt || scheduledAt > now) {
                    return ['deletion_request_changed'];
                }
                const user = await tx.user.findUnique({
                    where: { id: candidate.userId },
                    select: DELETION_USER_SELECT,
                });
                const currentBlockers = getDeletionBlockers(user, includeOrganizationUsers);
                if (currentBlockers.length) return currentBlockers;
                await tx.user.delete({
                    where: { id: candidate.userId },
                });
                return [];
            });
            if (blockers.length) {
                skipped.push({ ...candidate, blockers });
                continue;
            }
            purged.push(candidate);
            processed += 1;
        } catch (error) {
            failed.push({
                ...candidate,
                error: error?.code || 'deletion_failed',
            });
        }
    }

    return {
        dryRun,
        includeOrganizationUsers,
        scannedCandidates: candidates.length,
        consideredCandidates,
        remainingCandidates: candidates.length - consideredCandidates,
        purged,
        skipped,
        failed,
    };
}

module.exports = {
    ACCOUNT_DELETION_CONFIRM_TEXT,
    ACCOUNT_DELETION_WAIT_DAYS,
    ACCOUNT_DELETION_NOTIFICATION_TYPE,
    ACCOUNT_DELETION_NOTIFICATION_CATEGORY,
    DEFAULT_ACCOUNT_DELETION_PURGE_SCAN_LIMIT,
    DEFAULT_ACCOUNT_DELETION_PURGE_MAX_USERS,
    parseScheduledDeletionDate,
    getLatestAccountDeletionNotification,
    getAccountDeletionStateFromNotification,
    getAccountDeletionState,
    findDueAccountDeletionCandidates,
    purgeDueAccountDeletions,
};
