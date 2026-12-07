const DEVICE_TRUST_ACTIONS = Object.freeze([
    'device_marked_trusted',
    'device_marked_untrusted',
]);

function sanitizeText(value, maxLength = 120) {
    return String(value || '').trim().slice(0, maxLength);
}

async function resolveAdminDeviceTrustState(prisma, options = {}) {
    const safeUserId = sanitizeText(options.userId, 120);
    const safeSessionDeviceId = sanitizeText(options.sessionDeviceId, 120);
    if (!safeUserId || !safeSessionDeviceId) {
        return {
            trusted: false,
            status: 'unknown',
            source: 'missing_session_device',
            sessionDeviceId: safeSessionDeviceId,
            keyBound: false,
            lastTrustEventAt: '',
        };
    }
    if (!prisma) {
        return {
            trusted: false,
            status: 'unknown',
            source: 'missing_prisma',
            sessionDeviceId: safeSessionDeviceId,
            keyBound: false,
            lastTrustEventAt: '',
        };
    }

    const [deviceRow, latestTrustEvent] = await Promise.all([
        prisma.userDevice.findFirst({
            where: {
                id: safeSessionDeviceId,
                userId: safeUserId,
            },
            select: {
                id: true,
                devicePublicKey: true,
                keyRegisteredAt: true,
            },
        }),
        prisma.activityEvent.findFirst({
            where: {
                userId: safeUserId,
                targetType: 'session',
                targetId: safeSessionDeviceId,
                action: {
                    in: [...DEVICE_TRUST_ACTIONS],
                },
            },
            orderBy: [
                { createdAt: 'desc' },
                { id: 'desc' },
            ],
            select: {
                action: true,
                createdAt: true,
            },
        }),
    ]);

    if (!deviceRow) {
        return {
            trusted: false,
            status: 'unknown',
            source: 'session_device_not_found',
            sessionDeviceId: safeSessionDeviceId,
            keyBound: false,
            lastTrustEventAt: '',
        };
    }

    const keyBound = Boolean(deviceRow.devicePublicKey || deviceRow.keyRegisteredAt);
    if (!latestTrustEvent) {
        return {
            trusted: false,
            status: 'unknown',
            source: 'no_trust_decision',
            sessionDeviceId: safeSessionDeviceId,
            keyBound,
            lastTrustEventAt: '',
        };
    }

    const trusted = String(latestTrustEvent.action || '').trim().toLowerCase() === 'device_marked_trusted';
    return {
        trusted,
        status: trusted ? 'trusted' : 'untrusted',
        source: `activity_event:${sanitizeText(latestTrustEvent.action, 120)}`,
        sessionDeviceId: safeSessionDeviceId,
        keyBound,
        lastTrustEventAt: latestTrustEvent.createdAt instanceof Date
            ? latestTrustEvent.createdAt.toISOString()
            : '',
    };
}

module.exports = {
    DEVICE_TRUST_ACTIONS,
    resolveAdminDeviceTrustState,
};
