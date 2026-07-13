const prisma = require('../prisma/client');
const { getAccountDeletionState } = require('../lib/accountDeletion');
const {
    getSessionTokenFromRequest,
    hashSessionToken,
} = require('../lib/session');

function getHeaderValue(req, headerName) {
    const header = req?.headers?.[headerName];
    if (Array.isArray(header)) {
        return header[0] || null;
    }
    return typeof header === 'string' ? header : null;
}

function getDeviceIdFromRequest(req) {
    const headerValue = getHeaderValue(req, 'x-device-id');
    if (!headerValue) return '';
    return String(headerValue).trim().slice(0, 128);
}

module.exports = async function (req, res, next) {
    const sessionToken = getSessionTokenFromRequest(req);
    if (!sessionToken) {
        return res.status(401).json({ error: 'Access denied. Session cookie missing.' });
    }

    try {
        const tokenHash = hashSessionToken(sessionToken);
        const session = await prisma.userSession.findUnique({
            where: { sessionTokenHash: tokenHash },
            select: {
                id: true,
                userId: true,
                deviceId: true,
                createdAt: true,
                expiresAt: true,
                revokedAt: true,
                stepUpAt: true,
                stepUpMethod: true,
            },
        });

        if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }

        const deletionState = await getAccountDeletionState(prisma, session.userId);
        if (deletionState.due) {
            await prisma.user.delete({
                where: { id: session.userId },
            }).catch(() => null);
            return res.status(401).json({ error: 'Account permanently deleted after waiting window.' });
        }
        if (deletionState.pending) {
            return res.status(401).json({ error: 'Account deletion is scheduled. Access is locked during grace window.' });
        }

        const sessionDeviceId = typeof session.deviceId === 'string'
            ? session.deviceId.trim()
            : '';
        if (!sessionDeviceId) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }

        const activeDevice = await prisma.userDevice.findFirst({
            where: {
                id: sessionDeviceId,
                userId: session.userId,
            },
            select: {
                id: true,
                deviceId: true,
            },
        });
        if (!activeDevice) {
            await prisma.userSession.update({
                where: { id: session.id },
                data: { revokedAt: new Date() },
            }).catch(() => null);
            return res.status(401).json({ error: 'Session expired. This device session was revoked.' });
        }

        const incomingDeviceId = getDeviceIdFromRequest(req);
        if (!incomingDeviceId) {
            return res.status(401).json({ error: 'Session expired. Device binding is missing.' });
        }
        if (incomingDeviceId !== String(activeDevice.deviceId || '').trim()) {
            return res.status(401).json({ error: 'Session expired. Device binding mismatch.' });
        }

        await prisma.userSession.update({
            where: { id: session.id },
            data: { lastSeenAt: new Date() },
        }).catch(() => null);

        req.user = {
            user: { id: session.userId },
            sessionDeviceId,
            sessionId: session.id,
        };
        req.authSession = session;
        return next();
    } catch (_error) {
        return res.status(401).json({ error: 'Invalid session.' });
    }
};
