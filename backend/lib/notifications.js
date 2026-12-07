const { logFailure } = require('./secretSecurity');
const prisma = require('../prisma/client');

const DEFAULT_NOTIFICATION_PREFERENCES = {
    securityIncidents: true,
    breachRadar: true,
    systemUpgrades: true,
    emergencyAccess: true,
    shareActivity: true,
    deviceSessions: true,
    vaultActivity: false,
};

const CATEGORY_TO_PREFERENCE_KEY = {
    security: 'securityIncidents',
    breach: 'breachRadar',
    system: 'systemUpgrades',
    emergency: 'emergencyAccess',
    share: 'shareActivity',
    device: 'deviceSessions',
    vault: 'vaultActivity',
};

function normalizePreferenceInput(input = {}, fallback = DEFAULT_NOTIFICATION_PREFERENCES) {
    return {
        securityIncidents: typeof input.securityIncidents === 'boolean'
            ? input.securityIncidents
            : Boolean(fallback.securityIncidents),
        breachRadar: typeof input.breachRadar === 'boolean'
            ? input.breachRadar
            : Boolean(fallback.breachRadar),
        systemUpgrades: typeof input.systemUpgrades === 'boolean'
            ? input.systemUpgrades
            : Boolean(fallback.systemUpgrades),
        emergencyAccess: typeof input.emergencyAccess === 'boolean'
            ? input.emergencyAccess
            : Boolean(fallback.emergencyAccess),
        shareActivity: typeof input.shareActivity === 'boolean'
            ? input.shareActivity
            : Boolean(fallback.shareActivity),
        deviceSessions: typeof input.deviceSessions === 'boolean'
            ? input.deviceSessions
            : Boolean(fallback.deviceSessions),
        vaultActivity: typeof input.vaultActivity === 'boolean'
            ? input.vaultActivity
            : Boolean(fallback.vaultActivity),
    };
}

function serializeNotificationPreferences(record) {
    if (!record) {
        return {
            ...DEFAULT_NOTIFICATION_PREFERENCES,
            updatedAt: null,
        };
    }

    return {
        securityIncidents: Boolean(record.securityIncidents),
        breachRadar: Boolean(record.breachRadar),
        systemUpgrades: Boolean(record.systemUpgrades),
        emergencyAccess: Boolean(record.emergencyAccess),
        shareActivity: Boolean(record.shareActivity),
        deviceSessions: Boolean(record.deviceSessions),
        vaultActivity: Boolean(record.vaultActivity),
        updatedAt: record.updatedAt || null,
    };
}

function sanitizeText(value, fallback, maxLength = 220) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) return fallback;
    return trimmed.slice(0, maxLength);
}

function sanitizeSeverity(value) {
    const normalized = sanitizeText(value, 'info', 24).toLowerCase();
    if (['info', 'success', 'warning', 'critical'].includes(normalized)) {
        return normalized;
    }
    return 'info';
}

function toPayloadJson(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    try {
        return JSON.stringify(payload);
    } catch {
        return null;
    }
}

async function getNotificationPreferences(prismaClient, userId) {
    const found = await prismaClient.userNotificationPreference.findUnique({
        where: { userId },
    });
    return found ? serializeNotificationPreferences(found) : { ...DEFAULT_NOTIFICATION_PREFERENCES, updatedAt: null };
}

async function upsertNotificationPreferences(prismaClient, userId, input = {}) {
    const existing = await prismaClient.userNotificationPreference.findUnique({
        where: { userId },
    });
    const next = normalizePreferenceInput(input, existing || DEFAULT_NOTIFICATION_PREFERENCES);
    const saved = await prismaClient.userNotificationPreference.upsert({
        where: { userId },
        update: next,
        create: {
            userId,
            ...next,
        },
    });
    return serializeNotificationPreferences(saved);
}

async function isNotificationAllowed(prismaClient, userId, category) {
    const preferenceKey = CATEGORY_TO_PREFERENCE_KEY[String(category || '').trim().toLowerCase()];
    if (!preferenceKey) return true;
    const preferences = await getNotificationPreferences(prismaClient, userId);
    return Boolean(preferences[preferenceKey]);
}

async function createUserNotification({
    prismaClient = prisma,
    userId,
    category,
    type,
    title,
    message,
    severity = 'info',
    entityType = null,
    entityId = null,
    payload = null,
    force = false,
}) {
    if (!userId || !category || !type) return null;

    const safeCategory = sanitizeText(category, 'system', 32).toLowerCase();
    if (!force) {
        const allowed = await isNotificationAllowed(prismaClient, userId, safeCategory);
        if (!allowed) return null;
    }

    try {
        return await prismaClient.notification.create({
            data: {
                userId,
                category: safeCategory,
                type: sanitizeText(type, 'event', 96).toLowerCase(),
                title: sanitizeText(title, 'Notification', 180),
                message: sanitizeText(message, 'You have a new notification.', 500),
                severity: sanitizeSeverity(severity),
                entityType: entityType ? sanitizeText(entityType, '', 64) || null : null,
                entityId: entityId ? sanitizeText(entityId, '', 128) || null : null,
                payloadJson: toPayloadJson(payload),
            },
        });
    } catch (error) {
        logFailure('[notifications] create failed');
        return null;
    }
}

module.exports = {
    DEFAULT_NOTIFICATION_PREFERENCES,
    normalizePreferenceInput,
    serializeNotificationPreferences,
    getNotificationPreferences,
    upsertNotificationPreferences,
    createUserNotification,
};
