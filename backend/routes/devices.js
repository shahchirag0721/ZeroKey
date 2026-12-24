const { logFailure } = require('../lib/secretSecurity');
const crypto = require('node:crypto');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { lockAccountCryptography, VaultCryptographicConflict } = require('../lib/vaultRootProfiles');
const { revokeActiveSessions } = require('../lib/session');
const { logActivityEvent, persistActivityEvent, getDeviceIdFromRequest } = require('../lib/activityLogger');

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

async function readDeviceTrust(userId, deviceIds) {
    if (!deviceIds.length) return new Map();
    // Return at most two timestamps per device. A shared event limit lets one
    // device's history hide another device's last explicit trust decision.
    const decisions = await prisma.activityEvent.groupBy({
        by: ['targetId', 'action'],
        where: {
            userId, targetType: 'session', targetId: { in: deviceIds }, action: { in: TRUST_ACTIONS },
        },
        _max: { createdAt: true },
    });
    const latest = new Map();
    for (const { targetId, action, _max } of decisions) {
        const time = _max.createdAt.getTime();
        const trusted = action === 'device_marked_trusted';
        const prior = latest.get(targetId);
        // On equal timestamps the relative order is unknown. Prefer untrusted.
        if (!prior || time > prior.time || (time === prior.time && !trusted)) {
            latest.set(targetId, { time, trusted });
        }
    }
    return latest;
}

function serializeDevice(device, currentDeviceId, currentSessionDeviceId, trustedById) {
    const trusted = trustedById.get(device.id)?.trusted ?? true;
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
        logFailure('[devices] assertion verify failed');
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

        const trustedById = await readDeviceTrust(userId, devices.map(device => device.id));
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
        logFailure('[devices] list failed');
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
        logFailure('[devices] assertion challenge failed');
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

        const result = await withCurrentDevice(req, async tx => {
            const device = await tx.userDevice.findFirst({
                where: { id: req.params.id, userId },
                select: { id: true, label: true, deviceNumber: true },
            });
            if (!device) return { code: 404, error: 'Device not found' };

            // The roster derives trust from this event. It is a required write.
            const notify = await persistActivityEvent({
                prismaClient: tx,
                userId,
                category: 'security',
                action: trusted ? 'device_marked_trusted' : 'device_marked_untrusted',
                status: trusted ? 'success' : 'warning',
                targetType: 'session',
                targetId: device.id,
                targetLabel: device.label,
                req,
                metadata: { deviceNumber: device.deviceNumber, trusted },
            });
            return { id: device.id, notify };
        });
        if (result.error) return res.status(result.code).json({ error: result.error });
        result.notify();
        return res.json({ ok: true, device: { id: result.id, trusted } });
    } catch (error) {
        logFailure('[devices] trust update failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

async function withCurrentDevice(req, work) {
    const userId = req.user.user.id;
    const sessionId = String(req.user.sessionId || '');
    const deviceId = String(req.user.sessionDeviceId || '');
    const binding = getDeviceIdFromRequest(req);
    const expired = { code: 401, error: 'Session expired. Current session context missing.' };
    if (!sessionId || !deviceId || !binding) return expired;
    return prisma.$transaction(async tx => {
        try {
            await lockAccountCryptography(tx, userId);
        } catch (error) {
            if (error instanceof VaultCryptographicConflict) return expired;
            throw error;
        }
        const now = new Date();
        const current = await tx.userSession.findFirst({
            where: { id: sessionId, userId, deviceId, revokedAt: null, expiresAt: { gt: now } },
            select: { id: true },
        });
        if (!current || !await tx.userDevice.findFirst({
            where: { id: deviceId, userId, deviceId: binding }, select: { id: true },
        })) return expired;
        return work(tx, { sessionId, deviceId, binding, now });
    });
}

router.delete('/:id', auth, requireSignedDeviceAssertion, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const result = await withCurrentDevice(req, async (tx, current) => {
            const device = await tx.userDevice.findFirst({
                where: { id: req.params.id, userId },
                select: { id: true, deviceId: true, deviceNumber: true, label: true },
            });
            if (!device) return { code: 404, error: 'Device not found' };
            if (device.id === current.deviceId || device.deviceId === current.binding) {
                return { code: 400, error: 'Current device session cannot be terminated here.' };
            }
            const revokedSessionCount = await revokeActiveSessions(tx, userId, {
                deviceId: device.id, id: { not: current.sessionId },
            }, current.now);
            await tx.userDevice.delete({ where: { id: device.id, userId } });
            return { device, revokedSessionCount };
        });
        if (result.error) return res.status(result.code).json({ error: result.error });
        const { device, revokedSessionCount } = result;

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
                revokedSessionCount,
            },
        });

        return res.json({
            ok: true,
            revokedSessionCount,
            deviceRemoved: true,
        });
    } catch (error) {
        logFailure('[devices] revoke failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/revoke-remote', auth, requireSignedDeviceAssertion, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const result = await withCurrentDevice(req, async (tx, current) => {
            const revokedCount = await revokeActiveSessions(tx, userId, {
                id: { not: current.sessionId },
                OR: [{ deviceId: null }, { deviceId: { not: current.deviceId } }],
            }, current.now);
            if (!revokedCount) return { revokedCount };
            const active = await tx.userSession.findMany({
                where: { userId, revokedAt: null, expiresAt: { gt: current.now } },
                select: { deviceId: true },
            });
            const retained = new Set([current.deviceId, ...active.map(row => row.deviceId).filter(Boolean)]);
            await tx.userDevice.deleteMany({
                where: { userId, id: { notIn: [...retained] }, deviceId: { not: current.binding } },
            });
            return { revokedCount };
        });
        if (result.error) return res.status(result.code).json({ error: result.error });
        const { revokedCount } = result;
        if (!revokedCount) return res.json({ ok: true, revokedCount });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'all_remote_sessions_terminated',
            status: 'warning',
            targetType: 'session',
            targetLabel: 'All remote sessions',
            req,
            metadata: {
                revokedCount,
            },
        });

        return res.json({
            ok: true,
            revokedCount,
        });
    } catch (error) {
        logFailure('[devices] revoke remote failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
