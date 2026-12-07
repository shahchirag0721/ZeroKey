const { logFailure } = require('../lib/secretSecurity');
const crypto = require('node:crypto');
const express = require('express');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { requireStepUp } = require('../middleware/stepUp');
const { isBase64, getClientIp } = require('../lib/security');
const { logActivityEvent } = require('../lib/activityLogger');
const { createUserNotification } = require('../lib/notifications');
const { isArgon2Hash } = require('../lib/secretHash');
const { hashHumanCode, verifyHumanCode, respondToSecretHashBusy } = require('../lib/secretHashWorker');
const { AttemptLimiter, buildAttemptKey, toPositiveInt } = require('../lib/attemptLimiter');

const router = express.Router();

const MIN_EXPIRY_HOURS = 1;
const MAX_EXPIRY_HOURS = 168;
const MIN_VIEWS = 1;
const MAX_VIEWS = 50;
const MAX_SHARE_PAYLOAD_LENGTH = Number(process.env.SHARE_MAX_PAYLOAD_LENGTH || (512 * 1024));
const MAX_SHARE_NONCE_LENGTH = Number(process.env.SHARE_MAX_NONCE_LENGTH || 1024);
const MAX_SHARE_KEY_LENGTH = Number(process.env.SHARE_MAX_KEY_LENGTH || 8192);
const MAX_ACCESS_CODE_LENGTH = 128;
const MAX_CHALLENGE_ID_LENGTH = 128;
const LEGACY_SHARE_MODE_LINK_KEY = 'link_key';
const SHARE_MODE_RECIPIENT_KEY = 'recipient_key';
const SHARE_OPEN_CHALLENGE_TTL_MS = 2 * 60 * 1000;
const SHARE_OPEN_CHALLENGE_PURPOSE = 'share_open';
const SHARE_OPEN_MAX_ATTEMPTS = toPositiveInt(process.env.SHARE_OPEN_MAX_ATTEMPTS, 8);
const SHARE_OPEN_BLOCK_WINDOW_MS = toPositiveInt(process.env.SHARE_OPEN_BLOCK_WINDOW_MS, 10 * 60 * 1000);
const shareOpenAttemptLimiter = new AttemptLimiter({
    maxAttempts: SHARE_OPEN_MAX_ATTEMPTS,
    blockWindowMs: SHARE_OPEN_BLOCK_WINDOW_MS,
    forgetAfterMs: 4 * SHARE_OPEN_BLOCK_WINDOW_MS,
    maxEntries: toPositiveInt(process.env.SHARE_OPEN_LIMITER_MAX_ENTRIES, 50000),
});

function clampInteger(value, fallback, min, max) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

function normalizeItemType(value) {
    const trimmed = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!trimmed) return 'login';
    return trimmed.slice(0, 32);
}

function normalizeLabel(value, fallback = 'Vault item') {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) return fallback;
    return trimmed.slice(0, 160);
}

function normalizeToken(value) {
    const trimmed = String(value || '').trim();
    if (!/^[A-Za-z0-9_-]{12,128}$/.test(trimmed)) {
        return '';
    }
    return trimmed;
}

function isBase64Url(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{16,4096}$/.test(value);
}

function validateBase64Field(name, value, maxLength) {
    if (!isBase64(value)) {
        return `${name} must be base64.`;
    }
    if (String(value || '').length > maxLength) {
        return `${name} must be ${maxLength} characters or less.`;
    }
    return null;
}

function normalizeStoredShareMode(value) {
    const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (raw === SHARE_MODE_RECIPIENT_KEY) return SHARE_MODE_RECIPIENT_KEY;
    return SHARE_MODE_RECIPIENT_KEY;
}

function normalizeRequestedShareMode(value) {
    const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
    if (!raw || raw === SHARE_MODE_RECIPIENT_KEY) return SHARE_MODE_RECIPIENT_KEY;
    return '';
}

function isLegacyLinkShareMode(value) {
    const raw = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return raw === LEGACY_SHARE_MODE_LINK_KEY;
}

function respondLegacyShareUnsupported(res) {
    return res.status(410).json({
        error: 'Legacy link_key shares are no longer supported. Ask the sender to create a new recipient_key share link.',
    });
}

function buildShareToken() {
    return crypto
        .randomBytes(24)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

function getHeaderValue(req, headerName) {
    const header = req.headers[headerName];
    if (Array.isArray(header)) {
        return header[0] || null;
    }
    return typeof header === 'string' ? header : null;
}

function shortHash(value) {
    return crypto
        .createHash('sha256')
        .update(String(value || ''), 'utf8')
        .digest('hex')
        .slice(0, 32);
}

function buildShareOpenAttemptKey(token, req) {
    return buildAttemptKey(
        'share-open',
        shortHash(token),
        getClientIp(req),
        shortHash(getHeaderValue(req, 'user-agent'))
    );
}

function checkShareOpenAttempts(token, req) {
    return shareOpenAttemptLimiter.check(buildShareOpenAttemptKey(token, req));
}

function recordShareOpenFailure(token, req) {
    shareOpenAttemptLimiter.fail(buildShareOpenAttemptKey(token, req));
}

function recordShareOpenSuccess(token, req) {
    shareOpenAttemptLimiter.success(buildShareOpenAttemptKey(token, req));
}

function respondShareOpenRateLimited(res, check) {
    const retryAfterSeconds = Math.max(1, Math.ceil(Number(check.retryAfterMs || 0) / 1000));
    res.set('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
        error: 'Too many share open attempts. Please wait before trying again.',
        retryAfterSeconds,
    });
}

function buildShareOpenChallengeBinding(token, req) {
    const safeToken = String(token || '').trim();
    const safeIp = String(getClientIp(req) || '').trim();
    const safeUa = String(getHeaderValue(req, 'user-agent') || '').trim().slice(0, 256);
    return crypto
        .createHash('sha256')
        .update(`${safeToken}|${safeIp}|${safeUa}`, 'utf8')
        .digest('hex');
}

async function cleanupExpiredShareOpenChallenges(userId) {
    await prisma.loginTwoFactorChallenge.deleteMany({
        where: {
            userId,
            purpose: SHARE_OPEN_CHALLENGE_PURPOSE,
            OR: [
                { expiresAt: { lt: new Date() } },
                { consumedAt: { not: null } },
            ],
        },
    });
}

async function createShareOpenChallenge(link, req) {
    await cleanupExpiredShareOpenChallenges(link.userId);
    return prisma.loginTwoFactorChallenge.create({
        data: {
            userId: link.userId,
            purpose: SHARE_OPEN_CHALLENGE_PURPOSE,
            expiresAt: new Date(Date.now() + SHARE_OPEN_CHALLENGE_TTL_MS),
            ipAddress: getClientIp(req),
            userAgent: getHeaderValue(req, 'user-agent'),
            deviceId: buildShareOpenChallengeBinding(link.token, req),
        },
    });
}

async function consumeShareOpenChallenge(link, challengeId, req) {
    const safeChallengeId = String(challengeId || '').trim();
    if (!safeChallengeId) {
        return { valid: false, reason: 'missing_challenge' };
    }

    const challenge = await prisma.loginTwoFactorChallenge.findUnique({
        where: { id: safeChallengeId },
    });
    if (!challenge || challenge.userId !== link.userId || challenge.purpose !== SHARE_OPEN_CHALLENGE_PURPOSE) {
        return { valid: false, reason: 'invalid_challenge' };
    }
    if (challenge.consumedAt) {
        return { valid: false, reason: 'consumed_challenge' };
    }
    if (challenge.expiresAt.getTime() <= Date.now()) {
        return { valid: false, reason: 'expired_challenge' };
    }

    const expectedBinding = buildShareOpenChallengeBinding(link.token, req);
    const storedBinding = String(challenge.deviceId || '').trim();
    if (storedBinding && storedBinding !== expectedBinding) {
        return { valid: false, reason: 'context_mismatch' };
    }

    await prisma.loginTwoFactorChallenge.update({
        where: { id: challenge.id },
        data: { consumedAt: new Date() },
    });

    return { valid: true, reason: null };
}

function computeOwnerStatus(link, now = Date.now()) {
    if (isLegacyLinkShareMode(link.shareMode)) return 'revoked';
    if (link.revokedAt) return 'revoked';
    if (new Date(link.expiresAt).getTime() <= now) return 'expired';
    if ((Number(link.viewCount) || 0) >= (Number(link.maxViews) || 0)) return 'exhausted';
    return 'active';
}

function serializeOwnerLink(link) {
    const status = computeOwnerStatus(link);
    const shareMode = normalizeStoredShareMode(link.shareMode);
    return {
        id: link.id,
        token: link.token,
        itemType: link.itemType || 'login',
        itemLabel: link.itemLabel || 'Vault item',
        vaultItemId: link.vaultItemId,
        shareMode,
        shareCryptoVersion: Number(link.shareCryptoVersion) || 1,
        maxViews: Number(link.maxViews) || 0,
        viewCount: Number(link.viewCount) || 0,
        remainingViews: Math.max(0, (Number(link.maxViews) || 0) - (Number(link.viewCount) || 0)),
        expiresAt: link.expiresAt,
        revokedAt: link.revokedAt,
        lastViewedAt: link.lastViewedAt,
        createdAt: link.createdAt,
        updatedAt: link.updatedAt,
        status,
        active: status === 'active',
        hasAccessCode: Boolean(link.accessCodeHash),
        hasRecipientEnvelope: shareMode === SHARE_MODE_RECIPIENT_KEY
            && Boolean(link.sealedShareKey)
            && Boolean(link.sealedShareKeyNonce)
            && Boolean(link.senderEphemeralPublicKey),
    };
}

function serializePublicMeta(link) {
    return {
        token: link.token,
        itemType: link.itemType || 'login',
        itemLabel: link.itemLabel || 'Shared item',
        shareMode: normalizeStoredShareMode(link.shareMode),
        shareCryptoVersion: Number(link.shareCryptoVersion) || 1,
        expiresAt: link.expiresAt,
        maxViews: Number(link.maxViews) || 0,
        viewCount: Number(link.viewCount) || 0,
        remainingViews: Math.max(0, (Number(link.maxViews) || 0) - (Number(link.viewCount) || 0)),
        requiresAccessCode: Boolean(link.accessCodeHash),
        status: computeOwnerStatus(link),
    };
}

function respondUnavailable(res, link) {
    return res.status(410).json({
        error: 'This share link is no longer available.',
        share: serializePublicMeta(link),
    });
}

router.get('/public/:token/meta', async (req, res) => {
    try {
        const token = normalizeToken(req.params.token);
        if (!token) {
            return res.status(404).json({ error: 'Share link not found.' });
        }

        const link = await prisma.secretShareLink.findUnique({
            where: { token },
        });

        if (!link) {
            return res.status(404).json({ error: 'Share link not found.' });
        }
        if (isLegacyLinkShareMode(link.shareMode)) {
            return respondLegacyShareUnsupported(res);
        }

        const status = computeOwnerStatus(link);
        if (status !== 'active') {
            return respondUnavailable(res, link);
        }

        return res.json({
            share: serializePublicMeta(link),
        });
    } catch (error) {
        logFailure('[share] public meta failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/public/:token/open/challenge', async (req, res) => {
    try {
        const token = normalizeToken(req.params.token);
        if (!token) {
            return res.status(404).json({ error: 'Share link not found.' });
        }

        const link = await prisma.secretShareLink.findUnique({
            where: { token },
        });
        if (!link) {
            return res.status(404).json({ error: 'Share link not found.' });
        }
        if (isLegacyLinkShareMode(link.shareMode)) {
            return respondLegacyShareUnsupported(res);
        }

        const status = computeOwnerStatus(link);
        if (status !== 'active') {
            return respondUnavailable(res, link);
        }

        const attemptCheck = checkShareOpenAttempts(token, req);
        if (attemptCheck.blocked) {
            return respondShareOpenRateLimited(res, attemptCheck);
        }

        const challenge = await createShareOpenChallenge(link, req);
        return res.json({
            challengeId: challenge.id,
            expiresAt: challenge.expiresAt,
        });
    } catch (error) {
        logFailure('[share] public open challenge failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/public/:token/open', async (req, res) => {
    try {
        const token = normalizeToken(req.params.token);
        if (!token) {
            return res.status(404).json({ error: 'Share link not found.' });
        }

        const link = await prisma.secretShareLink.findUnique({
            where: { token },
        });

        if (!link) {
            return res.status(404).json({ error: 'Share link not found.' });
        }
        if (isLegacyLinkShareMode(link.shareMode)) {
            return respondLegacyShareUnsupported(res);
        }

        const status = computeOwnerStatus(link);
        if (status !== 'active') {
            return respondUnavailable(res, link);
        }

        const attemptCheck = checkShareOpenAttempts(token, req);
        if (attemptCheck.blocked) {
            return respondShareOpenRateLimited(res, attemptCheck);
        }

        const openChallengeId = typeof req.body?.openChallengeId === 'string'
            ? req.body.openChallengeId.trim().slice(0, MAX_CHALLENGE_ID_LENGTH)
            : '';
        const challengeCheck = await consumeShareOpenChallenge(link, openChallengeId, req);
        if (!challengeCheck.valid) {
            recordShareOpenFailure(token, req);
            return res.status(400).json({ error: 'Share open challenge is invalid or expired.' });
        }

        if (link.accessCodeHash) {
            const candidate = typeof req.body?.accessCode === 'string'
                ? req.body.accessCode.trim()
                : '';
            if (!candidate) {
                recordShareOpenFailure(token, req);
                return res.status(403).json({
                    error: 'Access code is required for this share.',
                    requiresAccessCode: true,
                });
            }
            if (candidate.length > MAX_ACCESS_CODE_LENGTH) {
                recordShareOpenFailure(token, req);
                return res.status(400).json({
                    error: 'Access code is too long.',
                    requiresAccessCode: true,
                });
            }
            const valid = await verifyHumanCode(candidate, link.accessCodeHash);
            if (!valid) {
                recordShareOpenFailure(token, req);
                return res.status(403).json({
                    error: 'Invalid access code.',
                    requiresAccessCode: true,
                });
            }
            if (!isArgon2Hash(link.accessCodeHash)) {
                await prisma.secretShareLink.update({
                    where: { id: link.id },
                    data: {
                        accessCodeHash: await hashHumanCode(candidate),
                    },
                }).catch(() => null);
            }
        }

        recordShareOpenSuccess(token, req);

        const now = new Date();
        const updatedBatch = await prisma.secretShareLink.updateMany({
            where: {
                id: link.id,
                revokedAt: null,
                expiresAt: { gt: now },
                viewCount: { lt: link.maxViews },
            },
            data: {
                viewCount: { increment: 1 },
                lastViewedAt: now,
            },
        });

        if (updatedBatch.count === 0) {
            const refreshed = await prisma.secretShareLink.findUnique({ where: { id: link.id } });
            if (!refreshed) {
                return res.status(404).json({ error: 'Share link not found.' });
            }
            return respondUnavailable(res, refreshed);
        }

        const updated = await prisma.secretShareLink.findUnique({
            where: { id: link.id },
        });
        if (!updated) {
            return res.status(404).json({ error: 'Share link not found.' });
        }

        await logActivityEvent({
            userId: updated.userId,
            category: 'share',
            action: 'secret_share_link_opened',
            status: 'info',
            targetType: updated.itemType || 'login',
            targetId: updated.id,
            targetLabel: updated.itemLabel,
            req,
            metadata: {
                viewCount: updated.viewCount,
                maxViews: updated.maxViews,
                hasAccessCode: Boolean(updated.accessCodeHash),
            },
        });

        await createUserNotification({
            userId: updated.userId,
            category: 'share',
            type: 'share_link_viewed',
            title: 'Shared Link Viewed',
            message: `Your shared item "${updated.itemLabel || 'Vault item'}" was opened.`,
            severity: 'info',
            entityType: updated.itemType || 'login',
            entityId: updated.id,
            payload: {
                route: '/dashboard/secret-sharing',
                shareId: updated.id,
                token: updated.token,
                viewCount: updated.viewCount,
                maxViews: updated.maxViews,
            },
        });

        return res.json({
            share: {
                ...serializePublicMeta(updated),
                encryptedPayload: updated.encryptedPayload,
                payloadNonce: updated.payloadNonce,
                sealedShareKey: updated.sealedShareKey || null,
                sealedShareKeyNonce: updated.sealedShareKeyNonce || null,
                recipientPublicKey: updated.recipientPublicKey || null,
                senderEphemeralPublicKey: updated.senderEphemeralPublicKey || null,
            },
        });
    } catch (error) {
        if (respondToSecretHashBusy(res, error)) return;
        console.error('[share] public open failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const links = await prisma.secretShareLink.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            take: 250,
        });

        return res.json({
            links: links.map(serializeOwnerLink),
        });
    } catch (error) {
        logFailure('[share] list failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/', auth, requireStepUp('share_plaintext_reveal'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const payload = req.body || {};
        const shareMode = normalizeRequestedShareMode(payload.shareMode);
        const shareCryptoVersion = clampInteger(payload.shareCryptoVersion, 1, 1, 10);

        if (!shareMode) {
            return res.status(400).json({
                error: 'Legacy link_key mode is no longer supported. Use recipient_key mode.',
            });
        }

        const vaultItemId = typeof payload.vaultItemId === 'string' && payload.vaultItemId.trim()
            ? payload.vaultItemId.trim()
            : null;

        const encryptedPayloadError = validateBase64Field('encryptedPayload', payload.encryptedPayload, MAX_SHARE_PAYLOAD_LENGTH);
        if (encryptedPayloadError) return res.status(400).json({ error: encryptedPayloadError });
        const payloadNonceError = validateBase64Field('payloadNonce', payload.payloadNonce, MAX_SHARE_NONCE_LENGTH);
        if (payloadNonceError) return res.status(400).json({ error: payloadNonceError });

        const itemType = normalizeItemType(payload.itemType);
        const itemLabel = normalizeLabel(payload.itemLabel, `${itemType} item`);
        const expiresInHours = clampInteger(payload.expiresInHours, 24, MIN_EXPIRY_HOURS, MAX_EXPIRY_HOURS);
        const maxViews = clampInteger(payload.maxViews, 5, MIN_VIEWS, MAX_VIEWS);
        const accessCode = typeof payload.accessCode === 'string' ? payload.accessCode.trim() : '';
        const recipientPublicKey = typeof payload.recipientPublicKey === 'string'
            ? payload.recipientPublicKey.trim()
            : '';
        const senderEphemeralPublicKey = typeof payload.senderEphemeralPublicKey === 'string'
            ? payload.senderEphemeralPublicKey.trim()
            : '';
        const sealedShareKey = typeof payload.sealedShareKey === 'string'
            ? payload.sealedShareKey.trim()
            : '';
        const sealedShareKeyNonce = typeof payload.sealedShareKeyNonce === 'string'
            ? payload.sealedShareKeyNonce.trim()
            : '';

        const sealedShareKeyError = validateBase64Field('sealedShareKey', sealedShareKey, MAX_SHARE_KEY_LENGTH);
        if (sealedShareKeyError) return res.status(400).json({ error: `${sealedShareKeyError} Required for recipient_key mode.` });
        const sealedShareKeyNonceError = validateBase64Field('sealedShareKeyNonce', sealedShareKeyNonce, MAX_SHARE_NONCE_LENGTH);
        if (sealedShareKeyNonceError) return res.status(400).json({ error: `${sealedShareKeyNonceError} Required for recipient_key mode.` });
        if (!isBase64Url(recipientPublicKey)) {
            return res.status(400).json({ error: 'recipientPublicKey must be base64url for recipient_key mode.' });
        }
        if (!isBase64Url(senderEphemeralPublicKey)) {
            return res.status(400).json({ error: 'senderEphemeralPublicKey must be base64url for recipient_key mode.' });
        }

        let resolvedVaultItemId = null;
        if (vaultItemId) {
            const existing = await prisma.vaultPassword.findUnique({
                where: { id: vaultItemId },
                select: { id: true, userId: true, deletedAt: true },
            });

            if (!existing || existing.userId !== userId || existing.deletedAt) {
                return res.status(404).json({ error: 'Vault item not found.' });
            }
            resolvedVaultItemId = existing.id;
        }

        if (accessCode && (accessCode.length < 4 || accessCode.length > MAX_ACCESS_CODE_LENGTH)) {
            return res.status(400).json({ error: `Access code must be between 4 and ${MAX_ACCESS_CODE_LENGTH} characters.` });
        }
        const accessCodeHash = accessCode ? await hashHumanCode(accessCode) : null;

        const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);
        const saved = await prisma.secretShareLink.create({
            data: {
                userId,
                vaultItemId: resolvedVaultItemId,
                token: buildShareToken(),
                itemType,
                itemLabel,
                shareMode,
                shareCryptoVersion,
                encryptedPayload: payload.encryptedPayload,
                payloadNonce: payload.payloadNonce,
                sealedShareKey,
                sealedShareKeyNonce,
                recipientPublicKey,
                senderEphemeralPublicKey,
                accessCodeHash,
                maxViews,
                expiresAt,
            },
        });

        await logActivityEvent({
            userId,
            category: 'share',
            action: 'secret_share_link_created',
            status: 'success',
            targetType: itemType,
            targetId: saved.id,
            targetLabel: itemLabel,
            req,
            metadata: {
                expiresInHours,
                maxViews,
                hasAccessCode: Boolean(accessCodeHash),
                shareMode,
            },
        });

        await createUserNotification({
            userId,
            category: 'share',
            type: 'share_link_created',
            title: 'Share Link Created',
            message: `New share link created for "${itemLabel}".`,
            severity: 'success',
            entityType: itemType,
            entityId: saved.id,
            payload: {
                route: '/dashboard/secret-sharing',
                shareId: saved.id,
                token: saved.token,
                maxViews,
                expiresAt: saved.expiresAt,
            },
        });

        return res.status(201).json({
            link: serializeOwnerLink(saved),
        });
    } catch (error) {
        if (respondToSecretHashBusy(res, error)) return;
        console.error('[share] create failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/:id/revoke', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
        if (!id) {
            return res.status(400).json({ error: 'Invalid share id.' });
        }

        const existing = await prisma.secretShareLink.findUnique({
            where: { id },
        });
        if (!existing || existing.userId !== userId) {
            return res.status(404).json({ error: 'Share link not found.' });
        }

        const revoked = existing.revokedAt
            ? existing
            : await prisma.secretShareLink.update({
                where: { id },
                data: { revokedAt: new Date() },
            });

        await logActivityEvent({
            userId,
            category: 'share',
            action: 'secret_share_link_revoked',
            status: 'warning',
            targetType: revoked.itemType || 'login',
            targetId: revoked.id,
            targetLabel: revoked.itemLabel,
            req,
            metadata: {
                viewCount: revoked.viewCount,
                maxViews: revoked.maxViews,
            },
        });

        return res.json({
            link: serializeOwnerLink(revoked),
        });
    } catch (error) {
        logFailure('[share] revoke failed');
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
