const crypto = require('node:crypto');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { logActivityEvent, getDeviceIdFromRequest } = require('../lib/activityLogger');

const router = express.Router();

const TRUST_ACTIONS = ['device_marked_trusted', 'device_marked_untrusted'];
const DEVICE_ASSERTION_ACTION_PREFIX = 'device_assertion';
const DEVICE_ASSERTION_TTL_MS = Math.max(
    15 * 1000,
    Math.min(5 * 60 * 1000, Number.parseInt(process.env.DEVICE_ASSERTION_TTL_MS || '', 10) || (2 * 60 * 1000))
);
const DEVICE_ASSERTION_CHALLENGE_HEADER = 'x-device-assertion-challenge-id';
const DEVICE_ASSERTION_SIGNATURE_HEADER = 'x-device-assertion-signature';
const DEVICE_ASSERTION_ALLOWED_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const DEVICE_KEY_ALGORITHM = 'ecdsa-p256-sha256';

function getHeaderValue(req, headerName) {
    const header = req?.headers?.[headerName];
    if (Array.isArray(header)) {
        return header[0] || '';
    }
    return typeof header === 'string' ? header : '';
}

function normalizeAssertionMethod(value) {
    const safe = String(value || '').trim().toUpperCase();
    return DEVICE_ASSERTION_ALLOWED_METHODS.has(safe) ? safe : '';
}

function normalizeAssertionPath(value) {
    const safeValue = String(value || '').trim();
    if (!safeValue) return '';
    try {
        const parsed = new URL(safeValue, 'http://localhost');
        const normalized = parsed.pathname.replace(/\/{2,}/g, '/');
        return normalized.length > 1 && normalized.endsWith('/')
            ? normalized.slice(0, -1)
            : normalized;
    } catch (_error) {
        return '';
    }
}

function getRequestPath(req) {
    const source = typeof req?.originalUrl === 'string' ? req.originalUrl : req?.url;
    return normalizeAssertionPath(source);
}

function buildDeviceAssertionAction(method, path) {
    return `${DEVICE_ASSERTION_ACTION_PREFIX}:${method}:${path}`;
}

function buildDeviceAssertionMessage(challengeId, deviceId, method, path) {
    return `zk-device-assertion:v1:${challengeId}:${deviceId}:${method}:${path}`;
}

function verifyDeviceAssertionSignature(publicKeyBase64, message, signatureBase64) {
    const key = {
        key: Buffer.from(publicKeyBase64, 'base64'),
        format: 'der',
        type: 'spki',
    };
    const signature = Buffer.from(signatureBase64, 'base64');
    // WebCrypto (browser) emits IEEE-P1363 for ECDSA, while some server tests use DER.
    const encodings = ['ieee-p1363', 'der'];
    for (const dsaEncoding of encodings) {
        try {
            const verify = crypto.createVerify('sha256');
            verify.update(message);
            verify.end();
            if (verify.verify({ ...key, dsaEncoding }, signature)) {
                return true;
            }
        } catch (_error) {
            // Try next encoding variant.
        }
    }
    return false;
}

function isAllowedAssertionTarget(method, path) {
    if (!method || !path) return false;
    if (!DEVICE_ASSERTION_ALLOWED_METHODS.has(method)) return false;
    if (!path.startsWith('/api/devices/')) return false;
    if (path === '/api/devices/assertion/challenge') return false;
    return true;
}

async function cleanupDeviceAssertionChallenges(sessionId) {
    const now = new Date();
    await prisma.stepUpChallenge.deleteMany({
        where: {
            sessionId,
            action: { startsWith: `${DEVICE_ASSERTION_ACTION_PREFIX}:` },
            OR: [
                { consumedAt: { not: null } },
                { expiresAt: { lt: now } },
            ],
        },
    });
}

function toTrustedStateByDeviceId(events) {
    const state = new Map();
    for (const event of events) {
        if (!event.targetId || state.has(event.targetId)) continue;
        state.set(event.targetId, event.action === 'device_marked_trusted');
    }
    return state;
}

function serializeDevice(device, currentDeviceId, currentSessionDeviceId, trustedById) {
    const trusted = trustedById.has(device.id) ? Boolean(trustedById.get(device.id)) : true;
    const current = (Boolean(currentSessionDeviceId) && device.id === currentSessionDeviceId)
        || (Boolean(currentDeviceId) && device.deviceId === currentDeviceId);
    const status = current ? 'current' : trusted ? 'trusted' : 'unverified';

    return {
        id: device.id,
        deviceId: device.deviceId,
        deviceNumber: device.deviceNumber,
        label: device.label,
        userAgent: device.userAgent || null,
        ipAddress: device.ipAddress || null,
        firstSeenAt: device.firstSeenAt,
        lastSeenAt: device.lastSeenAt,
        keyBound: Boolean(device.devicePublicKey),
        keyAlgorithm: device.devicePublicKeyAlgorithm || null,
        keyFingerprint: device.devicePublicKeyFingerprint || null,
        keyRegisteredAt: device.keyRegisteredAt || null,
        current,
        trusted,
        status,
    };
}

async function requireSignedDeviceAssertion(req, res, next) {
    try {
        const userId = req.user.user.id;
        const sessionId = String(req.user?.sessionId || '').trim();
        const sessionDeviceId = String(req.user?.sessionDeviceId || '').trim();
        if (!sessionId || !sessionDeviceId) {
            return res.status(401).json({ error: 'Session expired. Device context missing.' });
        }

        const challengeId = String(getHeaderValue(req, DEVICE_ASSERTION_CHALLENGE_HEADER) || '').trim();
        const signatureBase64 = String(getHeaderValue(req, DEVICE_ASSERTION_SIGNATURE_HEADER) || '').trim();
        if (!challengeId || !signatureBase64) {
            return res.status(401).json({ error: 'Missing signed device assertion headers.' });
        }
        if (!/^[A-Za-z0-9+/=]+$/.test(signatureBase64)) {
            return res.status(400).json({ error: 'Device assertion signature is not valid base64.' });
        }

        const method = normalizeAssertionMethod(req.method);
        const path = getRequestPath(req);
        const action = buildDeviceAssertionAction(method, path);

        const [challenge, device] = await Promise.all([
            prisma.stepUpChallenge.findUnique({
                where: { id: challengeId },
            }),
            prisma.userDevice.findFirst({
                where: {
                    id: sessionDeviceId,
                    userId,
                },
                select: {
                    id: true,
                    deviceId: true,
                    devicePublicKey: true,
                    devicePublicKeyAlgorithm: true,
                },
            }),
        ]);

        if (!challenge || challenge.userId !== userId || challenge.sessionId !== sessionId || challenge.action !== action) {
            return res.status(401).json({ error: 'Invalid device assertion challenge.' });
        }
        if (challenge.consumedAt) {
            return res.status(401).json({ error: 'Device assertion challenge already consumed.' });
        }
        if (challenge.expiresAt.getTime() <= Date.now()) {
            return res.status(401).json({ error: 'Device assertion challenge expired.' });
        }
        if (!device) {
            return res.status(401).json({ error: 'Session device not found.' });
        }
        if (!device.devicePublicKey || device.devicePublicKeyAlgorithm !== DEVICE_KEY_ALGORITHM) {
            return res.status(412).json({ error: 'Device key binding is missing. Re-login with a key-capable client.' });
        }

        const message = buildDeviceAssertionMessage(challenge.id, device.deviceId, method, path);
        const isValidSignature = verifyDeviceAssertionSignature(
            device.devicePublicKey,
            message,
            signatureBase64
        );
        if (!isValidSignature) {
            return res.status(401).json({ error: 'Invalid device assertion signature.' });
        }

        const consumeResult = await prisma.stepUpChallenge.updateMany({
            where: {
                id: challenge.id,
                consumedAt: null,
            },
            data: {
                consumedAt: new Date(),
            },
        });
        if (consumeResult.count !== 1) {
            return res.status(401).json({ error: 'Device assertion challenge is no longer valid.' });
        }

        return next();
    } catch (error) {
        console.error(`[devices] assertion verify failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
}

router.get('/', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const currentDeviceId = getDeviceIdFromRequest(req);
        const currentSessionDeviceId = typeof req.user?.sessionDeviceId === 'string'
            ? req.user.sessionDeviceId
            : '';

        const devices = await prisma.userDevice.findMany({
            where: { userId },
            orderBy: { lastSeenAt: 'desc' },
        });

        const deviceIds = devices.map((device) => device.id);
        let trustEvents = [];
        if (deviceIds.length > 0) {
            trustEvents = await prisma.activityEvent.findMany({
                where: {
                    userId,
                    targetType: 'session',
                    targetId: { in: deviceIds },
                    action: { in: TRUST_ACTIONS },
                },
                orderBy: { createdAt: 'desc' },
                take: 1000,
            });
        }

        const trustedById = toTrustedStateByDeviceId(trustEvents);
        const serialized = devices.map((device) => serializeDevice(
            device,
            currentDeviceId,
            currentSessionDeviceId,
            trustedById,
        ));
        const stats = {
            total: serialized.length,
            trusted: serialized.filter((device) => device.trusted).length,
            unverified: serialized.filter((device) => !device.current && !device.trusted).length,
            remote: serialized.filter((device) => !device.current).length,
        };

        return res.json({
            devices: serialized,
            stats,
        });
    } catch (error) {
        console.error(`[devices] list failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/assertion/challenge', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const sessionId = String(req.user?.sessionId || '').trim();
        const sessionDeviceId = String(req.user?.sessionDeviceId || '').trim();
        if (!sessionId || !sessionDeviceId) {
            return res.status(401).json({ error: 'Session expired. Device context is missing.' });
        }

        const method = normalizeAssertionMethod(req.body?.method);
        const path = normalizeAssertionPath(req.body?.path);
        if (!isAllowedAssertionTarget(method, path)) {
            return res.status(400).json({ error: 'Invalid assertion target.' });
        }

        const device = await prisma.userDevice.findFirst({
            where: {
                id: sessionDeviceId,
                userId,
            },
            select: {
                id: true,
                deviceId: true,
                devicePublicKey: true,
                devicePublicKeyAlgorithm: true,
            },
        });
        if (!device) {
            return res.status(401).json({ error: 'Session device not found.' });
        }
        if (!device.devicePublicKey || device.devicePublicKeyAlgorithm !== DEVICE_KEY_ALGORITHM) {
            return res.status(412).json({ error: 'Device key binding is required before sensitive device actions.' });
        }

        await cleanupDeviceAssertionChallenges(sessionId);
        const challenge = await prisma.stepUpChallenge.create({
            data: {
                userId,
                sessionId,
                action: buildDeviceAssertionAction(method, path),
                expiresAt: new Date(Date.now() + DEVICE_ASSERTION_TTL_MS),
            },
        });
        const challengeMessage = buildDeviceAssertionMessage(challenge.id, device.deviceId, method, path);

        return res.json({
            challengeId: challenge.id,
            challenge: challengeMessage,
            method,
            path,
            algorithm: DEVICE_KEY_ALGORITHM,
            expiresAt: challenge.expiresAt,
        });
    } catch (error) {
        console.error(`[devices] assertion challenge failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.patch('/:id/trust', auth, requireSignedDeviceAssertion, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const trusted = req.body?.trusted;

        if (typeof trusted !== 'boolean') {
            return res.status(400).json({ error: 'trusted must be boolean' });
        }

        const device = await prisma.userDevice.findFirst({
            where: {
                id: req.params.id,
                userId,
            },
        });
        if (!device) {
            return res.status(404).json({ error: 'Device not found' });
        }

        await logActivityEvent({
            userId,
            category: 'security',
            action: trusted ? 'device_marked_trusted' : 'device_marked_untrusted',
            status: trusted ? 'success' : 'warning',
            targetType: 'session',
            targetId: device.id,
            targetLabel: device.label,
            req,
            metadata: {
                deviceNumber: device.deviceNumber,
                trusted,
            },
        });

        return res.json({
            ok: true,
            device: {
                id: device.id,
                trusted,
            },
        });
    } catch (error) {
        console.error(`[devices] trust update failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/:id', auth, requireSignedDeviceAssertion, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const currentSessionId = String(req.user?.sessionId || '').trim();
        const currentDeviceId = getDeviceIdFromRequest(req);
        const currentSessionDeviceId = typeof req.user?.sessionDeviceId === 'string'
            ? req.user.sessionDeviceId
            : '';
        if (!currentSessionId) {
            return res.status(401).json({ error: 'Session expired. Current session context missing.' });
        }

        const device = await prisma.userDevice.findFirst({
            where: {
                id: req.params.id,
                userId,
            },
        });
        if (!device) {
            return res.status(404).json({ error: 'Device not found' });
        }

        if ((currentDeviceId && device.deviceId === currentDeviceId) || (currentSessionDeviceId && device.id === currentSessionDeviceId)) {
            return res.status(400).json({ error: 'Current device session cannot be terminated here.' });
        }

        const activeSessions = await prisma.userSession.findMany({
            where: {
                userId,
                deviceId: device.id,
                revokedAt: null,
                expiresAt: { gt: new Date() },
            },
            select: {
                id: true,
            },
        });
        const sessionsToRevoke = activeSessions
            .map((entry) => entry.id)
            .filter((sessionId) => sessionId && sessionId !== currentSessionId);

        if (sessionsToRevoke.length > 0) {
            await prisma.userSession.updateMany({
                where: {
                    id: { in: sessionsToRevoke },
                    userId,
                    revokedAt: null,
                },
                data: {
                    revokedAt: new Date(),
                },
            });
        }

        const remainingActiveSessions = await prisma.userSession.count({
            where: {
                userId,
                deviceId: device.id,
                revokedAt: null,
                expiresAt: { gt: new Date() },
            },
        });

        if (remainingActiveSessions < 1) {
            await prisma.userDevice.delete({
                where: { id: device.id },
            }).catch(() => null);
        }

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'session_terminated',
            status: 'warning',
            targetType: 'session',
            targetId: device.id,
            targetLabel: device.label,
            req,
            metadata: {
                deviceNumber: device.deviceNumber,
                revokedSessionCount: sessionsToRevoke.length,
            },
        });

        return res.json({
            ok: true,
            revokedSessionCount: sessionsToRevoke.length,
            deviceRemoved: remainingActiveSessions < 1,
        });
    } catch (error) {
        console.error(`[devices] revoke failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/revoke-remote', auth, requireSignedDeviceAssertion, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const currentSessionId = String(req.user?.sessionId || '').trim();
        const currentDeviceId = getDeviceIdFromRequest(req);
        const currentSessionDeviceId = typeof req.user?.sessionDeviceId === 'string'
            ? req.user.sessionDeviceId
            : '';
        if (!currentSessionId) {
            return res.status(401).json({ error: 'Session expired. Current session context missing.' });
        }

        const sessions = await prisma.userSession.findMany({
            where: { userId },
            select: {
                id: true,
                deviceId: true,
                revokedAt: true,
                expiresAt: true,
            },
        });

        const now = Date.now();
        const remoteSessionIds = sessions
            .filter((session) => !session.revokedAt && session.expiresAt.getTime() > now)
            .filter((session) => session.id !== currentSessionId)
            .filter((session) => currentSessionDeviceId ? session.deviceId !== currentSessionDeviceId : true)
            .map((session) => session.id);

        if (remoteSessionIds.length === 0) {
            return res.json({ ok: true, revokedCount: 0 });
        }

        await prisma.userSession.updateMany({
            where: {
                userId,
                id: { in: remoteSessionIds },
                revokedAt: null,
            },
            data: {
                revokedAt: new Date(),
            },
        });

        const activeDeviceRows = await prisma.userSession.findMany({
            where: {
                userId,
                revokedAt: null,
                expiresAt: { gt: new Date() },
            },
            select: { deviceId: true },
        });
        const activeDeviceIdSet = new Set(activeDeviceRows.map((entry) => String(entry.deviceId || '').trim()).filter(Boolean));
        const allDevices = await prisma.userDevice.findMany({
            where: { userId },
            select: {
                id: true,
                deviceId: true,
            },
        });
        const removableDeviceIds = allDevices
            .filter((device) => {
                if (currentSessionDeviceId && device.id === currentSessionDeviceId) return false;
                if (currentDeviceId && device.deviceId === currentDeviceId) return false;
                return !activeDeviceIdSet.has(device.id);
            })
            .map((device) => device.id);

        if (removableDeviceIds.length > 0) {
            await prisma.userDevice.deleteMany({
                where: {
                    userId,
                    id: { in: removableDeviceIds },
                },
            });
        }

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'all_remote_sessions_terminated',
            status: 'warning',
            targetType: 'session',
            targetLabel: 'All remote sessions',
            req,
            metadata: {
                revokedCount: remoteSessionIds.length,
            },
        });

        return res.json({
            ok: true,
            revokedCount: remoteSessionIds.length,
        });
    } catch (error) {
        console.error(`[devices] revoke remote failed: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
