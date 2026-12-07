const { logFailure } = require('../lib/secretSecurity');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { requireStepUp } = require('../middleware/stepUp');
const { accountEmailLookups } = require('../lib/accountIdentity');
const {
    normalizeEmail,
    hashEmailLookup,
    getEmailLookupHashCandidates,
    encryptEmail,
    decryptEmail,
    inspectStoredEmail,
    isBase64,
    getClientIp,
} = require('../lib/security');
const { logActivityEvent, emitOutOfBandSecurityAlert } = require('../lib/activityLogger');
const { createUserNotification } = require('../lib/notifications');
const { AttemptLimiter, buildAttemptKey, toPositiveInt } = require('../lib/attemptLimiter');

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_WAIT_HOURS = 1;
const MAX_WAIT_HOURS = 720;
const DEFAULT_WAIT_HOURS = 24;
const REQUEST_VALIDITY_DAYS = 30;
const MAX_NOTE_LENGTH = 500;
const MIN_PACKAGE_VERSION = 1;
const MAX_PACKAGE_VERSION = 10;
const EMERGENCY_REQUEST_MAX_ATTEMPTS = toPositiveInt(process.env.EMERGENCY_REQUEST_MAX_ATTEMPTS, 10);
const EMERGENCY_REQUEST_BLOCK_WINDOW_MS = toPositiveInt(process.env.EMERGENCY_REQUEST_BLOCK_WINDOW_MS, 10 * 60 * 1000);
const emergencyRequestLimiter = new AttemptLimiter({
    maxAttempts: EMERGENCY_REQUEST_MAX_ATTEMPTS,
    blockWindowMs: EMERGENCY_REQUEST_BLOCK_WINDOW_MS,
    forgetAfterMs: 4 * EMERGENCY_REQUEST_BLOCK_WINDOW_MS,
});

function buildEmergencyRequestAttemptKey(req, userId) {
    return buildAttemptKey('emergency_access_request', userId, getClientIp(req));
}

function sendRateLimited(res, retryAfterMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
        error: `Too many emergency access requests. Try again in ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
    });
}

function clampWaitHours(value) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return DEFAULT_WAIT_HOURS;
    return Math.min(MAX_WAIT_HOURS, Math.max(MIN_WAIT_HOURS, parsed));
}

function normalizeNote(value) {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    return trimmed.slice(0, MAX_NOTE_LENGTH);
}

function normalizeBase64Url(value) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) return '';
    if (!/^[A-Za-z0-9_-]{16,4096}$/.test(trimmed)) return '';
    return trimmed;
}

function normalizeBase64(value) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) return '';
    if (!isBase64(trimmed)) return '';
    return trimmed;
}

function normalizePackageVersion(value) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return MIN_PACKAGE_VERSION;
    return Math.min(MAX_PACKAGE_VERSION, Math.max(MIN_PACKAGE_VERSION, parsed));
}

function parseEmergencyPackageInput(payload) {
    const emergencyPackageCiphertext = normalizeBase64(payload?.emergencyPackageCiphertext);
    const emergencyPackageNonce = normalizeBase64(payload?.emergencyPackageNonce);
    const ownerEphemeralPublicKey = normalizeBase64Url(payload?.ownerEphemeralPublicKey);
    const granteePublicKey = normalizeBase64Url(payload?.granteePublicKey);
    const packageVersion = normalizePackageVersion(payload?.packageVersion);

    const anyProvided = Boolean(
        emergencyPackageCiphertext
        || emergencyPackageNonce
        || ownerEphemeralPublicKey
        || granteePublicKey
        || payload?.packageVersion,
    );

    const allProvided = Boolean(
        emergencyPackageCiphertext
        && emergencyPackageNonce
        && ownerEphemeralPublicKey
        && granteePublicKey,
    );

    if (anyProvided && !allProvided) {
        return {
            ok: false,
            error: 'Emergency package requires ciphertext, nonce, ownerEphemeralPublicKey, and granteePublicKey.',
        };
    }

    return {
        ok: true,
        data: {
            packageVersion,
            emergencyPackageCiphertext: allProvided ? emergencyPackageCiphertext : null,
            emergencyPackageNonce: allProvided ? emergencyPackageNonce : null,
            ownerEphemeralPublicKey: allProvided ? ownerEphemeralPublicKey : null,
            granteePublicKey: allProvided ? granteePublicKey : null,
            emergencyPackagePreparedAt: allProvided ? new Date() : null,
        },
        provided: allProvided,
    };
}

function maskEmail(email) {
    const normalized = normalizeEmail(email);
    const [user, domain] = normalized.split('@');
    if (!user || !domain) return 'hidden-email';
    if (user.length <= 2) return `${user[0] || '*'}*@${domain}`;
    return `${user.slice(0, 2)}***@${domain}`;
}

function isValidEmail(email) {
    return EMAIL_REGEX.test(email);
}

function computeStatus(request, now = Date.now()) {
    if (request.revokedAt || request.status === 'revoked') return 'revoked';
    if (request.declinedAt || request.status === 'declined') return 'declined';
    if (new Date(request.expiresAt).getTime() <= now) return 'expired';
    if (request.approvedAt || request.status === 'approved') return 'approved';
    return 'pending';
}

function computeUnlockAt(request) {
    const createdMs = new Date(request.createdAt).getTime();
    const waitHours = clampWaitHours(request.waitHours);
    return new Date(createdMs + (waitHours * 60 * 60 * 1000));
}

function serializeOutgoing(request, now = Date.now()) {
    const status = computeStatus(request, now);
    const unlockAt = computeUnlockAt(request);
    const granteeEmail = decryptEmail(request.granteeEmailEncrypted);
    const hasEmergencyPackage = Boolean(
        request.emergencyPackageCiphertext
        && request.emergencyPackageNonce
        && request.ownerEphemeralPublicKey
        && request.granteePublicKey,
    );
    return {
        id: request.id,
        status,
        waitHours: clampWaitHours(request.waitHours),
        note: request.note || null,
        granteeUserId: request.granteeUserId || null,
        granteeLinked: Boolean(request.granteeUserId),
        granteeEmail,
        granteeEmailMasked: maskEmail(granteeEmail),
        ownerFingerprintPhrase: request.ownerFingerprintPhrase || null,
        approvedAt: request.approvedAt || null,
        declinedAt: request.declinedAt || null,
        revokedAt: request.revokedAt || null,
        packageVersion: Number(request.packageVersion) || 1,
        hasEmergencyPackage,
        emergencyPackagePreparedAt: request.emergencyPackagePreparedAt || null,
        emergencyPackageReleasedAt: request.emergencyPackageReleasedAt || null,
        unlockAt: unlockAt.toISOString(),
        expiresAt: request.expiresAt,
        createdAt: request.createdAt,
        updatedAt: request.updatedAt,
        canRevoke: status === 'pending' || status === 'approved',
        eligibleNow: status === 'approved' && unlockAt.getTime() <= now,
    };
}

function serializeIncoming(request, now = Date.now()) {
    const status = computeStatus(request, now);
    const unlockAt = computeUnlockAt(request);
    const ownerEmail = request.ownerUser?.emailEncrypted
        ? decryptEmail(request.ownerUser.emailEncrypted)
        : '';
    const hasEmergencyPackage = Boolean(
        request.emergencyPackageCiphertext
        && request.emergencyPackageNonce
        && request.ownerEphemeralPublicKey
        && request.granteePublicKey,
    );
    const eligibleNow = status === 'approved' && unlockAt.getTime() <= now;
    return {
        id: request.id,
        status,
        waitHours: clampWaitHours(request.waitHours),
        note: request.note || null,
        ownerUserId: request.ownerUserId,
        ownerFingerprintPhrase: request.ownerFingerprintPhrase || request.ownerUser?.fingerprintPhrase || null,
        ownerEmailMasked: ownerEmail ? maskEmail(ownerEmail) : null,
        approvedAt: request.approvedAt || null,
        declinedAt: request.declinedAt || null,
        revokedAt: request.revokedAt || null,
        packageVersion: Number(request.packageVersion) || 1,
        hasEmergencyPackage,
        emergencyPackagePreparedAt: request.emergencyPackagePreparedAt || null,
        emergencyPackageReleasedAt: request.emergencyPackageReleasedAt || null,
        unlockAt: unlockAt.toISOString(),
        expiresAt: request.expiresAt,
        createdAt: request.createdAt,
        updatedAt: request.updatedAt,
        canApprove: status === 'pending',
        canDecline: status === 'pending',
        eligibleNow,
        canFetchEmergencyPackage: eligibleNow && hasEmergencyPackage,
    };
}

async function getCurrentUser(userId) {
    return prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            emailLookupHash: true,
            emailEncrypted: true,
            fingerprintPhrase: true,
        },
    });
}

async function verifiedEmergencyEmailLookups(client, user) {
    const lookups = accountEmailLookups(user);
    if (!lookups.length) return [];
    const owners = await client.user.count({ where: { emailLookupHash: { in: lookups } } });
    return owners === 1 ? lookups : [];
}

function sameEmergencyEmail(user, request) {
    const email = inspectStoredEmail(user.emailEncrypted, { allowLegacyPlaintext: true })?.email;
    return Boolean(email && email === inspectStoredEmail(request.granteeEmailEncrypted, { allowLegacyPlaintext: true })?.email);
}

async function emergencyGranteeScope(client, user, requestId) {
    const scopes = [{ granteeUserId: user.id }];
    const lookups = await verifiedEmergencyEmailLookups(client, user);
    if (!lookups.length) return scopes;
    const candidate = await client.emergencyAccessRequest.findFirst({
        where: { id: requestId, ownerUserId: { not: user.id }, granteeUserId: null, granteeEmailLookupHash: { in: lookups } },
        select: { granteeEmailEncrypted: true, granteeEmailLookupHash: true },
    });
    if (candidate && sameEmergencyEmail(user, candidate)) scopes.push({ granteeUserId: null, ...candidate });
    return scopes;
}

function summarizeRequests(outgoing, incoming) {
    const stats = {
        outgoingPending: 0,
        incomingPending: 0,
        approved: 0,
        eligibleNow: 0,
    };

    const all = [...outgoing, ...incoming];
    all.forEach((record) => {
        if (record.status === 'approved') stats.approved += 1;
        if (record.eligibleNow) stats.eligibleNow += 1;
    });

    outgoing.forEach((record) => {
        if (record.status === 'pending') stats.outgoingPending += 1;
    });

    incoming.forEach((record) => {
        if (record.status === 'pending') stats.incomingPending += 1;
    });

    return stats;
}

function hasEmergencyPackage(request) {
    return Boolean(
        request?.emergencyPackageCiphertext
        && request?.emergencyPackageNonce
        && request?.ownerEphemeralPublicKey
        && request?.granteePublicKey,
    );
}

function canFetchEmergencyPackageNow(request, now = Date.now()) {
    if (!hasEmergencyPackage(request)) return false;
    const status = computeStatus(request, now);
    if (status !== 'approved') return false;
    const unlockAt = computeUnlockAt(request);
    return unlockAt.getTime() <= now;
}

router.get('/', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const currentUser = await getCurrentUser(userId);
        if (!currentUser) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const lookups = await verifiedEmergencyEmailLookups(prisma, currentUser);

        const [outgoingRows, incomingRows] = await Promise.all([
            prisma.emergencyAccessRequest.findMany({
                where: { ownerUserId: userId },
                orderBy: { createdAt: 'desc' },
                take: 250,
            }),
            prisma.emergencyAccessRequest.findMany({
                where: {
                    ownerUserId: { not: userId },
                    OR: [
                        { granteeUserId: userId },
                        {
                            granteeUserId: null,
                            granteeEmailLookupHash: { in: lookups },
                        },
                    ],
                },
                include: {
                    ownerUser: {
                        select: {
                            id: true,
                            emailEncrypted: true,
                            fingerprintPhrase: true,
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
                take: 250,
            }),
        ]);

        const now = Date.now();
        const outgoing = outgoingRows.map((row) => serializeOutgoing(row, now));
        const incoming = incomingRows.filter(row => row.granteeUserId === userId || sameEmergencyEmail(currentUser, row))
            .map(row => serializeIncoming(row, now));

        return res.json({
            outgoing,
            incoming,
            stats: summarizeRequests(outgoing, incoming),
            serverTime: new Date(now).toISOString(),
        });
    } catch (error) {
        logFailure('[emergency-access] list failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/request', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const attemptKey = buildEmergencyRequestAttemptKey(req, userId);
        const rateState = emergencyRequestLimiter.check(attemptKey);
        if (rateState.blocked) {
            return sendRateLimited(res, rateState.retryAfterMs);
        }

        const currentUser = await getCurrentUser(userId);
        if (!currentUser) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const granteeEmail = normalizeEmail(req.body?.granteeEmail);
        if (!granteeEmail || !isValidEmail(granteeEmail)) {
            return res.status(400).json({ error: 'Valid grantee email is required.' });
        }

        const ownerEmail = decryptEmail(currentUser.emailEncrypted);
        if (granteeEmail === normalizeEmail(ownerEmail)) {
            return res.status(400).json({ error: 'You cannot create emergency access for your own account.' });
        }

        const waitHours = clampWaitHours(req.body?.waitHours);
        const note = normalizeNote(req.body?.note);
        const packageInput = parseEmergencyPackageInput(req.body);
        if (!packageInput.ok) {
            return res.status(400).json({ error: packageInput.error });
        }
        const primaryLookupHash = hashEmailLookup(granteeEmail);
        const lookupCandidates = getEmailLookupHashCandidates(granteeEmail);
        const ownerMasked = maskEmail(decryptEmail(currentUser.emailEncrypted));

        const [existingRequest, granteeUser] = await Promise.all([
            prisma.emergencyAccessRequest.findFirst({
                where: {
                    ownerUserId: userId,
                    granteeEmailLookupHash: primaryLookupHash,
                    status: { in: ['pending', 'approved'] },
                    revokedAt: null,
                    expiresAt: { gt: new Date() },
                },
                select: { id: true },
            }),
            prisma.user.findFirst({
                where: {
                    emailLookupHash: { in: lookupCandidates },
                },
                select: { id: true },
            }),
        ]);

        if (existingRequest) {
            emergencyRequestLimiter.fail(attemptKey);
            return res.status(409).json({ error: 'An active emergency access request already exists for this email.' });
        }

        const expiresAt = new Date(Date.now() + (REQUEST_VALIDITY_DAYS * 24 * 60 * 60 * 1000));
        const saved = await prisma.emergencyAccessRequest.create({
            data: {
                ownerUserId: userId,
                granteeUserId: granteeUser?.id || null,
                granteeEmailEncrypted: encryptEmail(granteeEmail),
                granteeEmailLookupHash: primaryLookupHash,
                waitHours,
                note,
                ownerFingerprintPhrase: currentUser.fingerprintPhrase || null,
                packageVersion: packageInput.data.packageVersion,
                emergencyPackageCiphertext: packageInput.data.emergencyPackageCiphertext,
                emergencyPackageNonce: packageInput.data.emergencyPackageNonce,
                ownerEphemeralPublicKey: packageInput.data.ownerEphemeralPublicKey,
                granteePublicKey: packageInput.data.granteePublicKey,
                emergencyPackagePreparedAt: packageInput.data.emergencyPackagePreparedAt,
                status: 'pending',
                expiresAt,
            },
        });

        emergencyRequestLimiter.success(attemptKey);

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'emergency_access_requested',
            status: 'success',
            targetType: 'emergency_access',
            targetId: saved.id,
            targetLabel: maskEmail(granteeEmail),
            req,
            metadata: {
                waitHours,
                noteProvided: Boolean(note),
                linkedToExistingUser: Boolean(granteeUser?.id),
                hasEmergencyPackage: packageInput.provided,
            },
        });

        await createUserNotification({
            userId,
            category: 'emergency',
            type: 'emergency_request_created',
            title: 'Emergency Request Created',
            message: `Emergency request sent to ${maskEmail(granteeEmail)} with ${waitHours}h wait window.`,
            severity: 'info',
            entityType: 'emergency_access',
            entityId: saved.id,
            payload: {
                route: '/dashboard/emergency-access',
                requestId: saved.id,
                status: 'pending',
                waitHours,
            },
        });

        if (granteeUser?.id) {
            await createUserNotification({
                userId: granteeUser.id,
                category: 'emergency',
                type: 'emergency_request_received',
                title: 'Emergency Request Received',
                message: `${ownerMasked} requested emergency access. Wait window: ${waitHours} hour(s).`,
                severity: 'warning',
                entityType: 'emergency_access',
                entityId: saved.id,
                payload: {
                    route: '/dashboard/emergency-access',
                    requestId: saved.id,
                    owner: ownerMasked,
                    waitHours,
                    status: 'pending',
                },
            });
        }

        return res.status(201).json({
            request: serializeOutgoing(saved),
        });
    } catch (error) {
        logFailure('[emergency-access] create failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/package', auth, requireStepUp('emergency_approve'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const requestId = String(req.params.id || '').trim();
        if (!requestId) {
            return res.status(400).json({ error: 'Invalid request id.' });
        }

        const packageInput = parseEmergencyPackageInput(req.body);
        if (!packageInput.ok) {
            return res.status(400).json({ error: packageInput.error });
        }
        if (!packageInput.provided) {
            return res.status(400).json({ error: 'Emergency package payload is required.' });
        }

        const existing = await prisma.emergencyAccessRequest.findUnique({
            where: { id: requestId },
        });
        if (!existing || existing.ownerUserId !== userId) {
            return res.status(404).json({ error: 'Emergency request not found.' });
        }

        const status = computeStatus(existing);
        if (status === 'revoked' || status === 'declined' || status === 'expired') {
            return res.status(409).json({ error: 'Emergency request is not active.' });
        }

        const updated = await prisma.emergencyAccessRequest.update({
            where: { id: requestId, ownerUserId: userId, updatedAt: existing.updatedAt },
            data: {
                packageVersion: packageInput.data.packageVersion,
                emergencyPackageCiphertext: packageInput.data.emergencyPackageCiphertext,
                emergencyPackageNonce: packageInput.data.emergencyPackageNonce,
                ownerEphemeralPublicKey: packageInput.data.ownerEphemeralPublicKey,
                granteePublicKey: packageInput.data.granteePublicKey,
                emergencyPackagePreparedAt: packageInput.data.emergencyPackagePreparedAt || new Date(),
                ...(existing.packageVersion !== packageInput.data.packageVersion
                    || existing.emergencyPackageCiphertext !== packageInput.data.emergencyPackageCiphertext
                    || existing.emergencyPackageNonce !== packageInput.data.emergencyPackageNonce
                    || existing.ownerEphemeralPublicKey !== packageInput.data.ownerEphemeralPublicKey
                    || existing.granteePublicKey !== packageInput.data.granteePublicKey
                    ? { emergencyPackageReleasedAt: null }
                    : {}),
            },
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'emergency_package_updated',
            status: 'success',
            targetType: 'emergency_access',
            targetId: updated.id,
            targetLabel: maskEmail(decryptEmail(updated.granteeEmailEncrypted)),
            req,
            metadata: {
                packageVersion: updated.packageVersion,
            },
        });

        return res.json({
            request: serializeOutgoing(updated),
        });
    } catch (error) {
        if (error?.code === 'P2025') {
            return res.status(409).json({ error: 'Emergency request changed. Refresh and retry.' });
        }
        logFailure('[emergency-access] package update failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/:id/package', auth, requireStepUp('emergency_approve'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const requestId = String(req.params.id || '').trim();
        if (!requestId) {
            return res.status(400).json({ error: 'Invalid request id.' });
        }

        const release = await prisma.$transaction(async (tx) => {
            const request = await tx.emergencyAccessRequest.findUnique({ where: { id: requestId } });
            const isOwner = request?.ownerUserId === userId;
            let isGrantee = request?.granteeUserId === userId;
            if (!isOwner && request?.granteeUserId === null) {
                const account = await tx.user.findUnique({ where: { id: userId }, select: { id: true, emailLookupHash: true, emailEncrypted: true } });
                if (account) {
                    const lookups = await verifiedEmergencyEmailLookups(tx, account);
                    isGrantee = lookups.includes(request.granteeEmailLookupHash) && sameEmergencyEmail(account, request);
                }
            }
            if (!isOwner && !isGrantee) return { status: 404, error: 'Emergency request not found.' };
            if (!hasEmergencyPackage(request)) return { status: 404, error: 'Emergency package not prepared yet.' };
            if (isOwner) return { request, isOwner };

            const now = new Date();
            if (!canFetchEmergencyPackageNow(request, now.getTime())) {
                return { status: 409, error: 'Emergency package is locked until approval and wait window completion.' };
            }
            if (request.emergencyPackageReleasedAt) return { request, isOwner };

            const recorded = await tx.emergencyAccessRequest.updateMany({
                where: {
                    id: requestId, granteeUserId: request.granteeUserId, granteeEmailEncrypted: request.granteeEmailEncrypted,
                    granteeEmailLookupHash: request.granteeEmailLookupHash, updatedAt: request.updatedAt,
                    emergencyPackageReleasedAt: null,
                },
                data: { granteeUserId: userId, emergencyPackageReleasedAt: now },
            });
            if (!recorded.count) return { status: 409, error: 'Emergency request changed. Refresh and retry.' };

            const metadata = { packageVersion: request.packageVersion };
            await tx.activityEvent.create({
                data: {
                    userId: request.ownerUserId,
                    category: 'security',
                    action: 'emergency_package_released',
                    status: 'critical',
                    targetType: 'emergency_access',
                    targetId: requestId,
                    targetLabel: 'Emergency access package',
                    metadataJson: JSON.stringify(metadata),
                },
            });
            const notification = await createUserNotification({
                prismaClient: tx,
                userId: request.ownerUserId,
                category: 'emergency',
                type: 'emergency_package_released',
                title: 'Emergency access package released',
                message: 'Your trusted contact retrieved the encrypted emergency access package.',
                severity: 'critical',
                entityType: 'emergency_access',
                entityId: requestId,
                payload: { route: '/dashboard/emergency-access', requestId },
                force: true,
            });
            if (!notification) throw new Error('Could not record the emergency release notification.');
            return {
                request: { ...request, emergencyPackageReleasedAt: now },
                isOwner,
                alert: { category: 'security', action: 'emergency_package_released', status: 'critical',
                    userId: request.ownerUserId, targetType: 'emergency_access', targetId: requestId, metadata },
            };
        });
        if (release.error) return res.status(release.status).json({ error: release.error });
        const { request, isOwner, alert } = release;
        if (alert) void emitOutOfBandSecurityAlert({
            source: 'zerokey_activity',
            occurredAt: request.emergencyPackageReleasedAt.toISOString(),
            ...alert,
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'emergency_package_fetched',
            status: 'info',
            targetType: 'emergency_access',
            targetId: request.id,
            targetLabel: maskEmail(decryptEmail(request.granteeEmailEncrypted)),
            req,
            metadata: {
                asRole: isOwner ? 'owner' : 'grantee',
                packageVersion: request.packageVersion || 1,
            },
        });

        return res.json({
            package: {
                requestId: request.id,
                packageVersion: Number(request.packageVersion) || 1,
                emergencyPackageCiphertext: request.emergencyPackageCiphertext,
                emergencyPackageNonce: request.emergencyPackageNonce,
                ownerEphemeralPublicKey: request.ownerEphemeralPublicKey,
                granteePublicKey: request.granteePublicKey,
                preparedAt: request.emergencyPackagePreparedAt || null,
                releasedAt: request.emergencyPackageReleasedAt || null,
            },
        });
    } catch (error) {
        logFailure('[emergency-access] package fetch failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/approve', auth, requireStepUp('emergency_approve'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const requestId = String(req.params.id || '').trim();
        if (!requestId) {
            return res.status(400).json({ error: 'Invalid request id.' });
        }

        const currentUser = await getCurrentUser(userId);
        if (!currentUser) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const now = new Date();
        const granteeScope = await emergencyGranteeScope(prisma, currentUser, requestId);
        const updatedBatch = await prisma.emergencyAccessRequest.updateMany({
            where: {
                id: requestId,
                ownerUserId: { not: userId },
                status: 'pending',
                revokedAt: null,
                declinedAt: null,
                expiresAt: { gt: now },
                OR: granteeScope,
            },
            data: {
                status: 'approved',
                approvedAt: now,
                declinedAt: null,
                granteeUserId: userId,
            },
        });

        if (updatedBatch.count === 0) {
            const existing = await prisma.emergencyAccessRequest.findFirst({
                where: { id: requestId, ownerUserId: { not: userId }, OR: granteeScope },
                select: { id: true, status: true, expiresAt: true, revokedAt: true },
            });
            if (!existing) {
                return res.status(404).json({ error: 'Emergency request not found.' });
            }
            return res.status(409).json({ error: 'Emergency request cannot be approved in its current state.' });
        }

        const updated = await prisma.emergencyAccessRequest.findUnique({
            where: { id: requestId },
            include: {
                ownerUser: {
                    select: {
                        id: true,
                        emailEncrypted: true,
                        fingerprintPhrase: true,
                    },
                },
            },
        });

        if (!updated) {
            return res.status(404).json({ error: 'Emergency request not found.' });
        }

        const ownerMasked = updated.ownerUser?.emailEncrypted
            ? maskEmail(decryptEmail(updated.ownerUser.emailEncrypted))
            : 'owner';

        await Promise.all([
            logActivityEvent({
                userId,
                category: 'security',
                action: 'emergency_access_approved',
                status: 'success',
                targetType: 'emergency_access',
                targetId: updated.id,
                targetLabel: ownerMasked,
                req,
            }),
            logActivityEvent({
                userId: updated.ownerUserId,
                category: 'security',
                action: 'emergency_access_approved_by_grantee',
                status: 'success',
                targetType: 'emergency_access',
                targetId: updated.id,
                targetLabel: ownerMasked,
                req,
            }),
            createUserNotification({
                userId: updated.ownerUserId,
                category: 'emergency',
                type: 'emergency_request_approved',
                title: 'Emergency Request Approved',
                message: 'Your emergency access request was approved by trusted contact.',
                severity: 'success',
                entityType: 'emergency_access',
                entityId: updated.id,
                payload: {
                    route: '/dashboard/emergency-access',
                    requestId: updated.id,
                    status: 'approved',
                },
            }),
        ]);

        return res.json({
            request: serializeIncoming(updated),
        });
    } catch (error) {
        logFailure('[emergency-access] approve failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/decline', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const requestId = String(req.params.id || '').trim();
        if (!requestId) {
            return res.status(400).json({ error: 'Invalid request id.' });
        }

        const currentUser = await getCurrentUser(userId);
        if (!currentUser) {
            return res.status(404).json({ error: 'User not found.' });
        }

        const now = new Date();
        const granteeScope = await emergencyGranteeScope(prisma, currentUser, requestId);
        const updatedBatch = await prisma.emergencyAccessRequest.updateMany({
            where: {
                id: requestId,
                ownerUserId: { not: userId },
                status: 'pending',
                revokedAt: null,
                declinedAt: null,
                expiresAt: { gt: now },
                OR: granteeScope,
            },
            data: {
                status: 'declined',
                declinedAt: now,
                approvedAt: null,
                granteeUserId: userId,
            },
        });

        if (updatedBatch.count === 0) {
            const existing = await prisma.emergencyAccessRequest.findFirst({
                where: { id: requestId, ownerUserId: { not: userId }, OR: granteeScope },
                select: { id: true },
            });
            if (!existing) {
                return res.status(404).json({ error: 'Emergency request not found.' });
            }
            return res.status(409).json({ error: 'Emergency request cannot be declined in its current state.' });
        }

        const updated = await prisma.emergencyAccessRequest.findUnique({
            where: { id: requestId },
            include: {
                ownerUser: {
                    select: {
                        id: true,
                        emailEncrypted: true,
                        fingerprintPhrase: true,
                    },
                },
            },
        });
        if (!updated) {
            return res.status(404).json({ error: 'Emergency request not found.' });
        }

        const ownerMasked = updated.ownerUser?.emailEncrypted
            ? maskEmail(decryptEmail(updated.ownerUser.emailEncrypted))
            : 'owner';

        await Promise.all([
            logActivityEvent({
                userId,
                category: 'security',
                action: 'emergency_access_declined',
                status: 'warning',
                targetType: 'emergency_access',
                targetId: updated.id,
                targetLabel: ownerMasked,
                req,
            }),
            logActivityEvent({
                userId: updated.ownerUserId,
                category: 'security',
                action: 'emergency_access_declined_by_grantee',
                status: 'warning',
                targetType: 'emergency_access',
                targetId: updated.id,
                targetLabel: ownerMasked,
                req,
            }),
            createUserNotification({
                userId: updated.ownerUserId,
                category: 'emergency',
                type: 'emergency_request_declined',
                title: 'Emergency Request Declined',
                message: 'Your emergency access request was declined by trusted contact.',
                severity: 'warning',
                entityType: 'emergency_access',
                entityId: updated.id,
                payload: {
                    route: '/dashboard/emergency-access',
                    requestId: updated.id,
                    status: 'declined',
                },
            }),
        ]);

        return res.json({
            request: serializeIncoming(updated),
        });
    } catch (error) {
        logFailure('[emergency-access] decline failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/revoke', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const requestId = String(req.params.id || '').trim();
        if (!requestId) {
            return res.status(400).json({ error: 'Invalid request id.' });
        }

        const now = new Date();
        const updatedBatch = await prisma.emergencyAccessRequest.updateMany({
            where: {
                id: requestId,
                ownerUserId: userId,
                status: { in: ['pending', 'approved'] },
                revokedAt: null,
                expiresAt: { gt: now },
            },
            data: {
                status: 'revoked',
                revokedAt: now,
            },
        });

        if (updatedBatch.count === 0) {
            const existing = await prisma.emergencyAccessRequest.findUnique({
                where: { id: requestId },
                select: { id: true, ownerUserId: true },
            });
            if (!existing || existing.ownerUserId !== userId) {
                return res.status(404).json({ error: 'Emergency request not found.' });
            }
            return res.status(409).json({ error: 'Emergency request cannot be revoked in its current state.' });
        }

        const updated = await prisma.emergencyAccessRequest.findUnique({
            where: { id: requestId },
            include: {
                ownerUser: {
                    select: {
                        id: true,
                        emailEncrypted: true,
                        fingerprintPhrase: true,
                    },
                },
            },
        });
        if (!updated) {
            return res.status(404).json({ error: 'Emergency request not found.' });
        }

        const granteeMasked = maskEmail(decryptEmail(updated.granteeEmailEncrypted));
        const ownerMasked = updated.ownerUser?.emailEncrypted
            ? maskEmail(decryptEmail(updated.ownerUser.emailEncrypted))
            : 'owner';

        await Promise.all([
            logActivityEvent({
                userId,
                category: 'security',
                action: 'emergency_access_revoked',
                status: 'warning',
                targetType: 'emergency_access',
                targetId: updated.id,
                targetLabel: granteeMasked,
                req,
            }),
            updated.granteeUserId
                ? logActivityEvent({
                    userId: updated.granteeUserId,
                    category: 'security',
                    action: 'emergency_access_revoked_by_owner',
                    status: 'warning',
                    targetType: 'emergency_access',
                    targetId: updated.id,
                    targetLabel: granteeMasked,
                    req,
                })
                : Promise.resolve(),
            updated.granteeUserId
                ? createUserNotification({
                    userId: updated.granteeUserId,
                    category: 'emergency',
                    type: 'emergency_request_revoked',
                    title: 'Emergency Request Revoked',
                    message: `Emergency request from ${ownerMasked} was revoked by owner.`,
                    severity: 'warning',
                    entityType: 'emergency_access',
                    entityId: updated.id,
                    payload: {
                        route: '/dashboard/emergency-access',
                        requestId: updated.id,
                        status: 'revoked',
                    },
                })
                : Promise.resolve(),
        ]);

        return res.json({
            request: serializeOutgoing(updated),
        });
    } catch (error) {
        logFailure('[emergency-access] revoke failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
