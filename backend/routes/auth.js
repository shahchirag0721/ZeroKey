const crypto = require('node:crypto');
const express = require('express');
const { argon2idAsync } = require('@noble/hashes/argon2.js');
const prisma = require('../prisma/client');
const auth = require('../middleware/auth');
const { requireStepUp } = require('../middleware/stepUp');
const { logActivityEvent, emitOutOfBandSecurityAlert } = require('../lib/activityLogger');
const { AttemptLimiter, buildAttemptKey, toPositiveInt } = require('../lib/attemptLimiter');
const {
    normalizeEmail,
    hashEmailLookup,
    getEmailLookupHashCandidates,
    encryptEmail,
    decryptEmail,
    getClientIp,
    isBase64,
    validateKdfMaterial,
} = require('../lib/security');
const {
    ACCOUNT_DELETION_NOTIFICATION_TYPE,
    getAccountDeletionState,
} = require('../lib/accountDeletion');
const {
    TOTP_STEP_SECONDS,
    TWO_FACTOR_SETUP_TTL_MS,
    TWO_FACTOR_LOGIN_CHALLENGE_TTL_MS,
    normalizeOtpCode,
    normalizeRecoveryCode,
    generateBase32Secret,
    generateTotpCode,
    verifyTotpCode,
    createOtpAuthUri,
    encryptTwoFactorSecret,
    decryptTwoFactorSecret,
    generateRecoveryCodes,
    hashRecoveryCodes,
    parseRecoveryHashes,
    consumeRecoveryCode,
} = require('../lib/twoFactor');
const { createUserNotification } = require('../lib/notifications');
const {
    hashAuthVerifier,
    verifyAuthVerifier,
    hashRecoveryVerifier,
    verifyRecoveryVerifier,
    isBcryptHash,
} = require('../lib/secretHash');
const {
    CSRF_COOKIE_NAME,
    createSessionToken,
    createCsrfToken,
    hashSessionToken,
    hashClientMetadata,
    setAuthCookies,
    clearAuthCookies,
} = require('../lib/session');

const router = express.Router();

const KEY_LENGTH_BYTES = 32;
const AUTH_SALT_LENGTH_BYTES = 16;
const AUTH_ARGON2_PROFILE = {
    memoryKib: 32 * 1024,
    iterations: 2,
    parallelism: 1,
};
const WRAP_ARGON2_PROFILE = {
    memoryKib: 64 * 1024,
    iterations: 3,
    parallelism: 1,
};
const SESSION_TTL = process.env.SESSION_TTL || '30m';
const SESSION_EXTENDED_TTL = process.env.SESSION_EXTENDED_TTL || '30d';
const DEFAULT_SESSION_EXPIRY_MINUTES = 30;
const AUTH_MAX_FAILED_ATTEMPTS = toPositiveInt(process.env.AUTH_MAX_FAILED_ATTEMPTS, 5);
const AUTH_BLOCK_WINDOW_MS = toPositiveInt(process.env.AUTH_BLOCK_WINDOW_MS, 10 * 60 * 1000);
const AUTH_FORGET_AFTER_MS = toPositiveInt(process.env.AUTH_FORGET_AFTER_MS, 4 * AUTH_BLOCK_WINDOW_MS);
const LEGACY_KDF_ALGORITHM = 'argon2id';
const DUAL_SECRET_KDF_ALGORITHM = 'argon2id+account-key';
const PASSKEY_CHALLENGE_TTL_MS = toPositiveInt(process.env.PASSKEY_CHALLENGE_TTL_MS, 3 * 60 * 1000);
const STEP_UP_CHALLENGE_TTL_MS = toPositiveInt(process.env.STEP_UP_CHALLENGE_TTL_MS, 5 * 60 * 1000);
const PASSKEY_RP_NAME = (process.env.PASSKEY_RP_NAME || 'ZeroKey').trim();
const ROOT_KEY_KDF_VERSION = 2;
const ROOT_KEY_ARGON_PROFILE_VERSION = 1;
const ROOT_KEY_MIGRATION_ACTIVE = 'root_key_active';
const ARGON_PROFILE_CALIBRATION_VERSION = 1;
const ARGON_CALIBRATION_DESKTOP_TARGET_MS = { min: 300, max: 800 };
const ARGON_CALIBRATION_MOBILE_TARGET_MS = { min: 250, max: 600 };
const ARGON_CALIBRATION_MIN_MEMORY_KIB = 32 * 1024;
const ARGON_CALIBRATION_MAX_MEMORY_KIB = 256 * 1024;
const ARGON_CALIBRATION_MIN_ITERATIONS = 2;
const ARGON_CALIBRATION_MAX_ITERATIONS = 6;
const ROOT_KEY_TARGET_ARGON_PROFILE_VERSION = Math.max(
    ROOT_KEY_ARGON_PROFILE_VERSION,
    toPositiveInt(process.env.ROOT_KEY_TARGET_ARGON_PROFILE_VERSION, ROOT_KEY_ARGON_PROFILE_VERSION + 1)
);
const ROOT_KEY_TARGET_WRAP_PROFILE = {
    memoryKib: clampArgonCalibrationInput(
        process.env.ROOT_KEY_TARGET_WRAP_MEMORY_KIB,
        WRAP_ARGON2_PROFILE.memoryKib,
        ARGON_CALIBRATION_MIN_MEMORY_KIB,
        ARGON_CALIBRATION_MAX_MEMORY_KIB
    ),
    iterations: clampArgonCalibrationInput(
        process.env.ROOT_KEY_TARGET_WRAP_ITERATIONS,
        WRAP_ARGON2_PROFILE.iterations,
        ARGON_CALIBRATION_MIN_ITERATIONS,
        ARGON_CALIBRATION_MAX_ITERATIONS
    ),
    parallelism: Math.max(1, Math.min(4, toPositiveInt(process.env.ROOT_KEY_TARGET_WRAP_PARALLELISM, WRAP_ARGON2_PROFILE.parallelism))),
};
const PASSKEY_ALLOWED_ORIGINS = String(process.env.PASSKEY_ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
const DEVICE_KEY_ALGORITHM = 'ecdsa-p256-sha256';
const DEVICE_PUBLIC_KEY_MIN_BYTES = 70;
const DEVICE_PUBLIC_KEY_MAX_BYTES = 512;
const DEVICE_PUBLIC_KEY_ID_MAX_LENGTH = 128;
const MAX_VAULT_ROOT_ROTATION_ITEMS = 20000;

const loginAttemptLimiter = new AttemptLimiter({
    maxAttempts: AUTH_MAX_FAILED_ATTEMPTS,
    blockWindowMs: AUTH_BLOCK_WINDOW_MS,
    forgetAfterMs: AUTH_FORGET_AFTER_MS,
});

const twoFactorAttemptLimiter = new AttemptLimiter({
    maxAttempts: AUTH_MAX_FAILED_ATTEMPTS,
    blockWindowMs: AUTH_BLOCK_WINDOW_MS,
    forgetAfterMs: AUTH_FORGET_AFTER_MS,
});
const TWO_FACTOR_LOGIN_WINDOW_STEPS_STRICT = Math.max(
    1,
    toPositiveInt(process.env.TWO_FACTOR_LOGIN_WINDOW_STEPS_STRICT, 10)
);
const TWO_FACTOR_LOGIN_WINDOW_STEPS_FALLBACK = Math.max(
    TWO_FACTOR_LOGIN_WINDOW_STEPS_STRICT,
    toPositiveInt(process.env.TWO_FACTOR_LOGIN_WINDOW_STEPS_FALLBACK, 20)
);

function looksLikeAuthSecret(value) {
    return typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value);
}

function looksLikeRecoverySecret(value) {
    return typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value);
}

function generateAuthSalt() {
    return crypto.randomBytes(AUTH_SALT_LENGTH_BYTES).toString('base64');
}

function buildRecoverySalt(normalizedEmail) {
    return new TextEncoder().encode(`recovery:${normalizedEmail}:zerokey:v2`);
}

async function deriveRecoverySecretForEmail(recoveryKey, normalizedEmail) {
    const bytes = await argon2idAsync(recoveryKey, buildRecoverySalt(normalizedEmail), {
        t: AUTH_ARGON2_PROFILE.iterations,
        m: AUTH_ARGON2_PROFILE.memoryKib,
        p: AUTH_ARGON2_PROFILE.parallelism,
        dkLen: KEY_LENGTH_BYTES,
        maxmem: (2 ** 32) - 1,
        asyncTick: 10,
        version: 19,
    });
    return Buffer.from(bytes).toString('base64');
}

async function resolveRecoverySecret(recoverySecret) {
    const safeRecoverySecret = typeof recoverySecret === 'string' ? recoverySecret.trim() : '';
    if (!looksLikeRecoverySecret(safeRecoverySecret)) {
        return '';
    }
    return safeRecoverySecret;
}

async function upgradeUserVerifierHash(userId, field, nextHash) {
    if (!userId || !field || !nextHash) return;
    await prisma.user.update({
        where: { id: userId },
        data: {
            [field]: nextHash,
        },
    }).catch(() => null);
}

async function validateRecoveryCredential(user, recoverySecret) {
    const resolvedRecoverySecret = await resolveRecoverySecret(recoverySecret);
    if (!resolvedRecoverySecret) {
        return {
            valid: false,
            resolvedRecoverySecret: '',
        };
    }

    const secretMatch = await verifyRecoveryVerifier(resolvedRecoverySecret, user.recoveryHash);
    if (!secretMatch) {
        return {
            valid: false,
            resolvedRecoverySecret: '',
        };
    }

    if (isBcryptHash(user.recoveryHash)) {
        await upgradeUserVerifierHash(user.id, 'recoveryHash', hashRecoveryVerifier(resolvedRecoverySecret));
    }

    return {
        valid: true,
        resolvedRecoverySecret,
    };
}

function buildLoginAttemptKey(req, email) {
    const normalizedEmail = normalizeEmail(typeof email === 'string' ? email : '');
    return buildAttemptKey('login', getClientIp(req), normalizedEmail || 'unknown');
}

function buildTwoFactorAttemptKey(req, challengeId) {
    return buildAttemptKey('2fa_login', getClientIp(req), typeof challengeId === 'string' ? challengeId.trim() : '');
}

function buildRateLimitPayload(retryAfterMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    return {
        error: `Too many failed attempts. Try again in ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
    };
}

async function updateEmailLookupHashIfNeeded(user, normalizedEmail, include) {
    if (!user?.id) return user;
    const canonicalHash = hashEmailLookup(normalizedEmail);
    if (!canonicalHash || user.emailLookupHash === canonicalHash) {
        return user;
    }

    try {
        const updateQuery = {
            where: { id: user.id },
            data: { emailLookupHash: canonicalHash },
        };
        if (include && typeof include === 'object') {
            updateQuery.include = include;
        }
        return await prisma.user.update(updateQuery);
    } catch (error) {
        // If another account already owns canonical hash, keep legacy row untouched.
        if (error && typeof error === 'object' && error.code === 'P2002') {
            return user;
        }
        throw error;
    }
}

async function findUserByLegacyEmailFallback(normalizedEmail, include) {
    const baseQuery = include && typeof include === 'object' ? { include } : {};

    // Fast path for very old rows that may still keep plaintext normalized email.
    const plainMatch = await prisma.user.findFirst({
        where: { emailEncrypted: normalizedEmail },
        ...baseQuery,
    });
    if (plainMatch) {
        return plainMatch;
    }

    // Last-resort compatibility scan for rows written with outdated email hash pepper.
    // Uses cursor pagination to avoid "first 5000 rows only" blind spots.
    const pageSize = 250;
    let cursorId = null;

    while (true) {
        const rows = await prisma.user.findMany({
            select: {
                id: true,
                emailEncrypted: true,
            },
            orderBy: { id: 'asc' },
            take: pageSize,
            ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
        });

        if (rows.length === 0) {
            return null;
        }

        const match = rows.find((row) => decryptEmail(row.emailEncrypted) === normalizedEmail);
        if (match?.id) {
            const byIdQuery = { where: { id: match.id } };
            if (include && typeof include === 'object') {
                byIdQuery.include = include;
            }
            return prisma.user.findUnique(byIdQuery);
        }

        cursorId = rows[rows.length - 1].id;
    }
}

async function findUserByNormalizedEmail(normalizedEmail, include) {
    const candidates = getEmailLookupHashCandidates(normalizedEmail);
    if (candidates.length === 0) return null;

    const query = {
        where: {
            emailLookupHash: {
                in: candidates,
            },
        },
    };
    if (include && typeof include === 'object') {
        query.include = include;
    }

    let user = await prisma.user.findFirst(query);

    // Fallback for legacy EMAIL_LOOKUP_PEPPER migrations where hash candidates miss.
    if (!user) {
        user = await findUserByLegacyEmailFallback(normalizedEmail, include);
    }

    if (!user) return null;
    return updateEmailLookupHashIfNeeded(user, normalizedEmail, include);
}

function sendRateLimited(res, retryAfterMs) {
    const payload = buildRateLimitPayload(retryAfterMs);
    res.setHeader('Retry-After', String(payload.retryAfterSeconds));
    return res.status(429).json(payload);
}

function buildAuthPreloginResponse(
    authSalt,
    kdfAlgorithm = LEGACY_KDF_ALGORITHM,
    authProfile = AUTH_ARGON2_PROFILE,
    argonProfileVersion = ROOT_KEY_ARGON_PROFILE_VERSION
) {
    const safeAuthProfile = {
        memoryKib: clampArgonCalibrationInput(
            authProfile?.memoryKib,
            AUTH_ARGON2_PROFILE.memoryKib,
            ARGON_CALIBRATION_MIN_MEMORY_KIB,
            ARGON_CALIBRATION_MAX_MEMORY_KIB
        ),
        iterations: clampArgonCalibrationInput(
            authProfile?.iterations,
            AUTH_ARGON2_PROFILE.iterations,
            ARGON_CALIBRATION_MIN_ITERATIONS,
            ARGON_CALIBRATION_MAX_ITERATIONS
        ),
        parallelism: Math.max(1, Math.min(4, toPositiveInt(authProfile?.parallelism, AUTH_ARGON2_PROFILE.parallelism))),
    };
    return {
        authSalt,
        argon2MemoryKib: safeAuthProfile.memoryKib,
        argon2Iterations: safeAuthProfile.iterations,
        argon2Parallelism: safeAuthProfile.parallelism,
        argonProfileVersion: toPositiveVersion(argonProfileVersion, ROOT_KEY_ARGON_PROFILE_VERSION),
        kdfAlgorithm,
        accountKeyRequired: kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM,
    };
}

function requestContainsRawAccountKey(body) {
    const payload = body && typeof body === 'object' ? body : {};
    const candidateFields = ['accountKey', 'accountSecretKey', 'rawAccountKey', 'secretKey'];
    for (const field of candidateFields) {
        if (!Object.prototype.hasOwnProperty.call(payload, field)) continue;
        const raw = String(payload[field] || '').trim();
        if (raw.length > 0) {
            return true;
        }
    }
    return false;
}

function clampArgonCalibrationInput(value, fallback, min, max) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function calibrateArgonProfile(baseProfile, benchmarkMs, targetRange) {
    const profile = {
        memoryKib: clampArgonCalibrationInput(
            baseProfile.memoryKib,
            baseProfile.memoryKib,
            ARGON_CALIBRATION_MIN_MEMORY_KIB,
            ARGON_CALIBRATION_MAX_MEMORY_KIB
        ),
        iterations: clampArgonCalibrationInput(
            baseProfile.iterations,
            baseProfile.iterations,
            ARGON_CALIBRATION_MIN_ITERATIONS,
            ARGON_CALIBRATION_MAX_ITERATIONS
        ),
        parallelism: 1,
    };

    const safeBenchmarkMs = clampArgonCalibrationInput(benchmarkMs, targetRange.min, 50, 5000);

    if (safeBenchmarkMs < targetRange.min) {
        if (profile.memoryKib < ARGON_CALIBRATION_MAX_MEMORY_KIB) {
            profile.memoryKib = Math.min(ARGON_CALIBRATION_MAX_MEMORY_KIB, profile.memoryKib * 2);
        } else if (profile.iterations < ARGON_CALIBRATION_MAX_ITERATIONS) {
            profile.iterations += 1;
        }
    } else if (safeBenchmarkMs > targetRange.max) {
        if (profile.iterations > ARGON_CALIBRATION_MIN_ITERATIONS) {
            profile.iterations -= 1;
        } else if (profile.memoryKib > ARGON_CALIBRATION_MIN_MEMORY_KIB) {
            profile.memoryKib = Math.max(ARGON_CALIBRATION_MIN_MEMORY_KIB, Math.floor(profile.memoryKib / 2));
        }
    }

    return profile;
}

function buildTwoFactorQrImageUrl(otpauthUri) {
    void otpauthUri;
    return null;
}

function toPositiveVersion(value, fallback) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
        return fallback;
    }
    return parsed;
}

function materialToKeyEnvelopeData(material, options = {}) {
    if (!material) return null;
    const wrapVersion = toPositiveVersion(
        options.wrapVersion ?? material.keyVersion ?? 1,
        1
    );

    return {
        kdfVersion: toPositiveVersion(options.kdfVersion ?? ROOT_KEY_KDF_VERSION, ROOT_KEY_KDF_VERSION),
        argonProfileVersion: toPositiveVersion(
            options.argonProfileVersion ?? ROOT_KEY_ARGON_PROFILE_VERSION,
            ROOT_KEY_ARGON_PROFILE_VERSION
        ),
        wrapVersion,
        migrationState: options.migrationState || ROOT_KEY_MIGRATION_ACTIVE,
        wrappedRootKeyByUnlock: options.wrappedRootKeyByUnlock ?? material.vaultKeyWrappedByMaster,
        unlockWrapNonce: options.unlockWrapNonce ?? material.masterWrapNonce,
        wrappedRootKeyByRecovery: options.wrappedRootKeyByRecovery ?? material.vaultKeyWrappedByRecovery,
        recoveryWrapNonce: options.recoveryWrapNonce ?? material.recoveryWrapNonce,
    };
}

async function ensureUserKeyEnvelopeFromMaterial(userId, material) {
    if (!userId || !material) return null;

    const existing = await prisma.userKeyEnvelope.findUnique({
        where: { userId },
    });
    if (existing) {
        return existing;
    }

    const envelopeData = materialToKeyEnvelopeData(material);
    if (!envelopeData) return null;

    try {
        return await prisma.userKeyEnvelope.create({
            data: {
                userId,
                ...envelopeData,
            },
        });
    } catch (error) {
        if (error && typeof error === 'object' && error.code === 'P2002') {
            return prisma.userKeyEnvelope.findUnique({
                where: { userId },
            });
        }
        throw error;
    }
}

function buildKdfMaterialResponse(material, keyEnvelope = null) {
    if (!material) return null;

    const fallbackEnvelope = materialToKeyEnvelopeData(material);
    const resolvedEnvelope = keyEnvelope || fallbackEnvelope;

    const wrappedByUnlock = resolvedEnvelope?.wrappedRootKeyByUnlock || material.vaultKeyWrappedByMaster;
    const unlockNonce = resolvedEnvelope?.unlockWrapNonce || material.masterWrapNonce;
    const wrappedByRecovery = resolvedEnvelope?.wrappedRootKeyByRecovery || material.vaultKeyWrappedByRecovery;
    const recoveryNonce = resolvedEnvelope?.recoveryWrapNonce || material.recoveryWrapNonce;

    return {
        kdfAlgorithm: material.kdfAlgorithm,
        kdfSalt: material.kdfSalt,
        argon2MemoryKib: material.argon2MemoryKib,
        argon2Iterations: material.argon2Iterations,
        argon2Parallelism: material.argon2Parallelism,
        vaultKeyWrappedByMaster: wrappedByUnlock,
        masterWrapNonce: unlockNonce,
        vaultKeyWrappedByRecovery: wrappedByRecovery,
        recoveryWrapNonce: recoveryNonce,
        wrappedRootKeyByUnlock: wrappedByUnlock,
        unlockWrapNonce: unlockNonce,
        wrappedRootKeyByRecovery: wrappedByRecovery,
        kdfVersion: toPositiveVersion(resolvedEnvelope?.kdfVersion, ROOT_KEY_KDF_VERSION),
        argonProfileVersion: toPositiveVersion(resolvedEnvelope?.argonProfileVersion, ROOT_KEY_ARGON_PROFILE_VERSION),
        wrapVersion: toPositiveVersion(resolvedEnvelope?.wrapVersion, 1),
        migrationState: resolvedEnvelope?.migrationState || ROOT_KEY_MIGRATION_ACTIVE,
        keyVersion: material.keyVersion,
    };
}

function getEnvelopeArgonProfileVersion(user) {
    return toPositiveVersion(
        user?.keyEnvelope?.argonProfileVersion,
        ROOT_KEY_ARGON_PROFILE_VERSION
    );
}

function getCurrentWrapArgonProfile(user) {
    return {
        memoryKib: clampArgonCalibrationInput(
            user?.kdfMaterial?.argon2MemoryKib,
            WRAP_ARGON2_PROFILE.memoryKib,
            ARGON_CALIBRATION_MIN_MEMORY_KIB,
            ARGON_CALIBRATION_MAX_MEMORY_KIB
        ),
        iterations: clampArgonCalibrationInput(
            user?.kdfMaterial?.argon2Iterations,
            WRAP_ARGON2_PROFILE.iterations,
            ARGON_CALIBRATION_MIN_ITERATIONS,
            ARGON_CALIBRATION_MAX_ITERATIONS
        ),
        parallelism: Math.max(1, Math.min(4, toPositiveInt(
            user?.kdfMaterial?.argon2Parallelism,
            WRAP_ARGON2_PROFILE.parallelism
        ))),
    };
}

function buildTargetWrapArgonProfile(user) {
    const current = getCurrentWrapArgonProfile(user);
    return {
        memoryKib: Math.max(current.memoryKib, ROOT_KEY_TARGET_WRAP_PROFILE.memoryKib),
        iterations: Math.max(current.iterations, ROOT_KEY_TARGET_WRAP_PROFILE.iterations),
        parallelism: Math.max(current.parallelism, ROOT_KEY_TARGET_WRAP_PROFILE.parallelism),
    };
}

function isWrapProfileWeaker(candidate, baseline) {
    return (
        Number(candidate?.memoryKib || 0) < Number(baseline?.memoryKib || 0)
        || Number(candidate?.iterations || 0) < Number(baseline?.iterations || 0)
        || Number(candidate?.parallelism || 0) < Number(baseline?.parallelism || 0)
    );
}

function buildKdfUpgradeHint(user) {
    if (!user?.kdfMaterial) return null;
    const currentProfileVersion = getEnvelopeArgonProfileVersion(user);
    const targetWrapProfile = buildTargetWrapArgonProfile(user);
    const currentWrapProfile = getCurrentWrapArgonProfile(user);
    const versionNeedsUpgrade = currentProfileVersion < ROOT_KEY_TARGET_ARGON_PROFILE_VERSION;
    const wrapProfileNeedsUpgrade = isWrapProfileWeaker(currentWrapProfile, targetWrapProfile);
    if (!versionNeedsUpgrade && !wrapProfileNeedsUpgrade) {
        return null;
    }

    return {
        required: true,
        currentArgonProfileVersion: currentProfileVersion,
        targetArgonProfileVersion: versionNeedsUpgrade
            ? ROOT_KEY_TARGET_ARGON_PROFILE_VERSION
            : currentProfileVersion,
        targetWrapProfile,
        reason: versionNeedsUpgrade ? 'argon_profile_version' : 'argon_wrap_profile',
    };
}

function toIsoOrNull(value) {
    if (!(value instanceof Date)) return null;
    const time = value.getTime();
    if (!Number.isFinite(time)) return null;
    return value.toISOString();
}

function buildKdfProfileStatus(user) {
    if (!user?.kdfMaterial) return null;

    const currentArgonProfileVersion = getEnvelopeArgonProfileVersion(user);
    const targetArgonProfileVersion = ROOT_KEY_TARGET_ARGON_PROFILE_VERSION;
    const currentWrapProfile = getCurrentWrapArgonProfile(user);
    const targetWrapProfile = buildTargetWrapArgonProfile(user);
    const wrapProfileNeedsUpgrade = isWrapProfileWeaker(currentWrapProfile, targetWrapProfile);
    const versionNeedsUpgrade = currentArgonProfileVersion < targetArgonProfileVersion;
    const needsUpgrade = versionNeedsUpgrade || wrapProfileNeedsUpgrade;
    const profileCreatedAt = toIsoOrNull(user?.kdfMaterial?.createdAt)
        || toIsoOrNull(user?.keyEnvelope?.createdAt);
    const profileUpdatedAt = toIsoOrNull(user?.keyEnvelope?.updatedAt)
        || toIsoOrNull(user?.kdfMaterial?.updatedAt);

    return {
        kdfAlgorithm: user.kdfMaterial.kdfAlgorithm || LEGACY_KDF_ALGORITHM,
        kdfVersion: toPositiveVersion(user?.keyEnvelope?.kdfVersion, ROOT_KEY_KDF_VERSION),
        currentArgonProfileVersion,
        targetArgonProfileVersion,
        currentWrapProfile,
        targetWrapProfile,
        wrapVersion: toPositiveVersion(
            user?.keyEnvelope?.wrapVersion,
            toPositiveVersion(user?.kdfMaterial?.keyVersion, 1)
        ),
        keyVersion: toPositiveVersion(user?.kdfMaterial?.keyVersion, 1),
        argonCalibrationVersion: ARGON_PROFILE_CALIBRATION_VERSION,
        needsUpgrade,
        reason: needsUpgrade
            ? (versionNeedsUpgrade ? 'argon_profile_version' : 'argon_wrap_profile')
            : null,
        profileCreatedAt,
        profileUpdatedAt,
    };
}

function parseVaultRootRotationEnvelopeUpdates(rawValue) {
    if (!Array.isArray(rawValue)) {
        return {
            error: 'vaultItemEnvelopeUpdates must be an array.',
            updates: null,
        };
    }
    if (rawValue.length > MAX_VAULT_ROOT_ROTATION_ITEMS) {
        return {
            error: `vaultItemEnvelopeUpdates exceeds maximum size (${MAX_VAULT_ROOT_ROTATION_ITEMS}).`,
            updates: null,
        };
    }

    const seenItemIds = new Set();
    const updates = [];

    for (const entry of rawValue) {
        const value = entry && typeof entry === 'object' ? entry : {};
        const vaultItemId = typeof value.vaultItemId === 'string'
            ? value.vaultItemId.trim()
            : '';
        const wrappedItemKey = typeof value.wrappedItemKey === 'string'
            ? value.wrappedItemKey
            : '';
        const itemKeyWrapNonce = typeof value.itemKeyWrapNonce === 'string'
            ? value.itemKeyWrapNonce
            : '';
        const itemEncVersion = toPositiveVersion(value.itemEncVersion, 1);

        if (!vaultItemId) {
            return {
                error: 'Each vault item update must include vaultItemId.',
                updates: null,
            };
        }
        if (seenItemIds.has(vaultItemId)) {
            return {
                error: `Duplicate vaultItemId in root key rotation payload: ${vaultItemId}`,
                updates: null,
            };
        }
        if (!isBase64(wrappedItemKey) || !isBase64(itemKeyWrapNonce)) {
            return {
                error: `Invalid envelope format for vault item: ${vaultItemId}`,
                updates: null,
            };
        }

        seenItemIds.add(vaultItemId);
        updates.push({
            vaultItemId,
            wrappedItemKey,
            itemKeyWrapNonce,
            itemEncVersion,
        });
    }

    return {
        error: null,
        updates,
    };
}

function clampSessionExpiryMinutes(value, fallback = DEFAULT_SESSION_EXPIRY_MINUTES) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(43200, Math.max(5, parsed));
}

async function resolveAccessTokenTtl(userId) {
    try {
        const pref = await prisma.userSecurityPreference.findUnique({
            where: { userId },
            select: {
                sessionExpiryEnabled: true,
                sessionExpiryMinutes: true,
            },
        });

        if (!pref) return SESSION_TTL;

        if (pref.sessionExpiryEnabled === false) {
            return SESSION_EXTENDED_TTL;
        }

        const minutes = clampSessionExpiryMinutes(pref.sessionExpiryMinutes);
        return `${minutes}m`;
    } catch {
        return SESSION_TTL;
    }
}

function parseDurationMs(value, fallbackMs) {
    const raw = String(value || '').trim().toLowerCase();
    const match = raw.match(/^(\d+)\s*([smhd])$/);
    if (!match) return fallbackMs;
    const amount = Number.parseInt(match[1], 10);
    if (!Number.isFinite(amount) || amount <= 0) return fallbackMs;
    const unit = match[2];
    if (unit === 's') return amount * 1000;
    if (unit === 'm') return amount * 60 * 1000;
    if (unit === 'h') return amount * 60 * 60 * 1000;
    if (unit === 'd') return amount * 24 * 60 * 60 * 1000;
    return fallbackMs;
}

async function resolveSessionTtlMs(userId) {
    const ttl = await resolveAccessTokenTtl(userId);
    const defaultMs = parseDurationMs(SESSION_TTL, 30 * 60 * 1000);
    return parseDurationMs(ttl, defaultMs);
}

async function createSessionForUser(user, device, req, res, options = {}) {
    const ttlMs = await resolveSessionTtlMs(user.id);
    const expiresAt = new Date(Date.now() + ttlMs);
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();
    const preservedStepUpAt = options.stepUpAt instanceof Date
        ? options.stepUpAt
        : null;
    const stepUpNow = Boolean(options.markStepUp);
    const effectiveStepUpAt = preservedStepUpAt || (stepUpNow ? new Date() : null);
    const effectiveStepUpMethod = effectiveStepUpAt
        ? (options.stepUpMethod || (stepUpNow ? 'login_2fa' : null))
        : null;

    const session = await prisma.userSession.create({
        data: {
            userId: user.id,
            deviceId: device?.id || null,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt,
            stepUpAt: effectiveStepUpAt,
            stepUpMethod: effectiveStepUpMethod,
            ipHash: hashClientMetadata(getClientIp(req)),
            uaHash: hashClientMetadata(getHeaderValue(req, 'user-agent')),
        },
    });

    setAuthCookies(res, req, { sessionToken, csrfToken, expiresAt });
    return session;
}

async function markSessionStepUp(sessionId, method = 'totp') {
    if (!sessionId) return;
    await prisma.userSession.update({
        where: { id: sessionId },
        data: {
            stepUpAt: new Date(),
            stepUpMethod: method,
        },
    }).catch(() => null);
}

async function revokeSessionById(sessionId) {
    if (!sessionId) return;
    await prisma.userSession.update({
        where: { id: sessionId },
        data: { revokedAt: new Date() },
    }).catch(() => null);
}

function buildLoginResponse({ user, device, session }) {
    const kdfUpgrade = buildKdfUpgradeHint(user);
    const kdfProfileStatus = buildKdfProfileStatus(user);
    return {
        user: {
            id: user.id,
            vaultCount: user.vaultCount,
        },
        fingerprintPhrase: null,
        device: device
            ? {
                id: device.id,
                deviceNumber: device.deviceNumber,
                label: device.label,
                keyBound: Boolean(device.devicePublicKey),
                keyAlgorithm: device.devicePublicKeyAlgorithm || null,
            }
            : null,
        session: session
            ? {
                id: session.id,
                expiresAt: session.expiresAt,
            }
            : null,
        kdfMaterial: buildKdfMaterialResponse(user.kdfMaterial, user.keyEnvelope),
        ...(kdfProfileStatus ? { kdfProfileStatus } : {}),
        ...(kdfUpgrade ? { kdfUpgrade } : {}),
    };
}

function createTwoFactorChallengeResponse(challenge) {
    return {
        requiresTwoFactor: true,
        challengeId: challenge.id,
        expiresAt: challenge.expiresAt,
        methods: ['totp', 'recovery_code'],
    };
}

function getTwoFactorPublicStatus(record) {
    const enabled = Boolean(record?.isEnabled && record?.secretEncrypted);
    const recoveryCount = enabled
        ? parseRecoveryHashes(record?.recoveryCodesHashJson).length
        : 0;

    return {
        enabled,
        method: enabled ? 'authenticator' : null,
        enabledAt: enabled ? record?.enabledAt || null : null,
        setupPending: Boolean(record?.pendingSecretEncrypted && record?.pendingExpiresAt && record.pendingExpiresAt > new Date()),
        recoveryCodesRemaining: recoveryCount,
    };
}

function getHeaderValue(req, headerName) {
    const header = req.headers[headerName];
    if (Array.isArray(header)) {
        return header[0] || null;
    }
    return typeof header === 'string' ? header : null;
}

function getDeviceIdFromRequest(req) {
    const headerValue = getHeaderValue(req, 'x-device-id');
    if (!headerValue) return null;
    const trimmed = headerValue.trim();
    if (!trimmed) return null;
    return trimmed.slice(0, 128);
}

function parseDeviceKeyRegistrationFromRequest(req) {
    const body = req?.body && typeof req.body === 'object' ? req.body : {};
    const rawPublicKey = typeof body.devicePublicKey === 'string'
        ? body.devicePublicKey.trim()
        : '';
    const rawAlgorithm = typeof body.devicePublicKeyAlgorithm === 'string'
        ? body.devicePublicKeyAlgorithm.trim().toLowerCase()
        : '';
    const rawKeyId = typeof body.devicePublicKeyId === 'string'
        ? body.devicePublicKeyId.trim()
        : '';

    const hasAnyField = Boolean(rawPublicKey || rawAlgorithm || rawKeyId);
    if (!hasAnyField) {
        return { value: null, error: null };
    }
    if (!rawPublicKey) {
        return { value: null, error: 'devicePublicKey is required when device key metadata is provided.' };
    }
    if (!isBase64(rawPublicKey)) {
        return { value: null, error: 'devicePublicKey must be base64 SPKI bytes.' };
    }

    const decodedPublicKey = Buffer.from(rawPublicKey, 'base64');
    if (decodedPublicKey.length < DEVICE_PUBLIC_KEY_MIN_BYTES || decodedPublicKey.length > DEVICE_PUBLIC_KEY_MAX_BYTES) {
        return { value: null, error: 'devicePublicKey size is invalid.' };
    }

    const algorithm = rawAlgorithm || DEVICE_KEY_ALGORITHM;
    if (algorithm !== DEVICE_KEY_ALGORITHM) {
        return { value: null, error: 'Unsupported devicePublicKeyAlgorithm.' };
    }

    const keyId = rawKeyId
        ? rawKeyId.slice(0, DEVICE_PUBLIC_KEY_ID_MAX_LENGTH)
        : crypto.createHash('sha256').update(decodedPublicKey).digest('hex').slice(0, 32);
    const fingerprint = crypto.createHash('sha256').update(decodedPublicKey).digest('hex');

    return {
        value: {
            publicKey: rawPublicKey,
            algorithm,
            keyId,
            fingerprint,
        },
        error: null,
    };
}

function attachValidatedDeviceKeyRegistration(req, res) {
    const parsed = parseDeviceKeyRegistrationFromRequest(req);
    if (parsed.error) {
        res.status(400).json({ error: parsed.error });
        return false;
    }
    req.deviceKeyRegistration = parsed.value;
    return true;
}

function buildDeviceLabel(email, deviceNumber) {
    const safeEmail = typeof email === 'string' ? email : '';
    const prefix = normalizeEmail(safeEmail).split('@')[0] || 'account';
    return `${prefix} account ${deviceNumber}`;
}

async function touchUserDevice(userId, email, req) {
    const deviceId = getDeviceIdFromRequest(req);
    if (!deviceId) {
        return {
            device: null,
            isNewDevice: false,
        };
    }

    const ipAddress = getClientIp(req);
    const userAgent = getHeaderValue(req, 'user-agent');
    const deviceKeyRegistration = req?.deviceKeyRegistration || null;

    const existing = await prisma.userDevice.findUnique({
        where: {
            userId_deviceId: {
                userId,
                deviceId,
            },
        },
    });

    if (existing) {
        const updateData = {
            ipAddress,
            userAgent,
            lastSeenAt: new Date(),
        };
        if (deviceKeyRegistration) {
            updateData.devicePublicKey = deviceKeyRegistration.publicKey;
            updateData.devicePublicKeyAlgorithm = deviceKeyRegistration.algorithm;
            updateData.devicePublicKeyFingerprint = deviceKeyRegistration.fingerprint;
            updateData.keyRegisteredAt = new Date();
        }
        const device = await prisma.userDevice.update({
            where: { id: existing.id },
            data: updateData,
        });
        return {
            device,
            isNewDevice: false,
        };
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
        const maxDeviceNumber = await prisma.userDevice.aggregate({
            where: { userId },
            _max: { deviceNumber: true },
        });
        const nextDeviceNumber = (maxDeviceNumber._max.deviceNumber || 0) + 1;

        try {
            const createData = {
                userId,
                deviceId,
                deviceNumber: nextDeviceNumber,
                label: buildDeviceLabel(email, nextDeviceNumber),
                ipAddress,
                userAgent,
            };
            if (deviceKeyRegistration) {
                createData.devicePublicKey = deviceKeyRegistration.publicKey;
                createData.devicePublicKeyAlgorithm = deviceKeyRegistration.algorithm;
                createData.devicePublicKeyFingerprint = deviceKeyRegistration.fingerprint;
                createData.keyRegisteredAt = new Date();
            }
            const device = await prisma.userDevice.create({
                data: createData,
            });
            return {
                device,
                isNewDevice: true,
            };
        } catch (error) {
            if (error && typeof error === 'object' && error.code === 'P2002') {
                continue;
            }
            throw error;
        }
    }

    throw new Error('Unable to register device');
}

async function createRecoveryAuditLog(userId, eventType, req) {
    try {
        await prisma.recoveryAuditLog.create({
            data: {
                userId,
                eventType,
                ipAddress: getClientIp(req),
                userAgent: req.headers['user-agent'] || null,
            },
        });
    } catch (error) {
        // Audit logging should not break auth flow.
        console.warn(`[auth] recovery audit log failed: ${error.message}`);
    }
}

async function createRecoverySecurityNotification({
    userId,
    type,
    title,
    message,
    severity = 'warning',
    payload = null,
    recipientEmail = null,
}) {
    if (!userId || !type) return;
    await createUserNotification({
        prismaClient: prisma,
        userId,
        category: 'security',
        type,
        title,
        message,
        severity,
        entityType: 'recovery',
        payload,
    });

    const safeSeverity = String(severity || 'warning').trim().toLowerCase();
    const mappedStatus = safeSeverity === 'critical'
        ? 'critical'
        : safeSeverity === 'warning'
            ? 'warning'
            : 'info';
    const safeRecipientEmail = typeof recipientEmail === 'string' ? recipientEmail.trim().toLowerCase() : '';
    void emitOutOfBandSecurityAlert({
        source: 'zerokey_recovery',
        occurredAt: new Date().toISOString(),
        category: 'recovery',
        action: type,
        status: mappedStatus,
        userId,
        targetType: 'recovery',
        targetId: null,
        targetLabel: 'Recovery flow',
        metadata: {
            severity: safeSeverity,
            title: String(title || '').trim(),
            message: String(message || '').trim(),
            payload: payload && typeof payload === 'object' ? payload : null,
            recipientEmail: safeRecipientEmail || null,
        },
    }).catch(() => null);
}

async function cleanupExpiredTwoFactorChallenges(userId) {
    const now = new Date();
    await prisma.loginTwoFactorChallenge.deleteMany({
        where: {
            userId,
            OR: [
                { expiresAt: { lt: now } },
                { consumedAt: { not: null } },
            ],
        },
    });
}

async function createLoginTwoFactorChallenge(userId, req) {
    await cleanupExpiredTwoFactorChallenges(userId);
    return prisma.loginTwoFactorChallenge.create({
        data: {
            userId,
            purpose: 'login',
            expiresAt: new Date(Date.now() + TWO_FACTOR_LOGIN_CHALLENGE_TTL_MS),
            ipAddress: getClientIp(req),
            userAgent: getHeaderValue(req, 'user-agent'),
            deviceId: getDeviceIdFromRequest(req),
        },
    });
}

async function createRecoveryResetChallenge(userId, req) {
    await cleanupExpiredTwoFactorChallenges(userId);
    return prisma.loginTwoFactorChallenge.create({
        data: {
            userId,
            purpose: 'recovery_reset',
            expiresAt: new Date(Date.now() + STEP_UP_CHALLENGE_TTL_MS),
            ipAddress: getClientIp(req),
            userAgent: getHeaderValue(req, 'user-agent'),
            deviceId: getDeviceIdFromRequest(req),
        },
    });
}

async function consumeRecoveryResetChallenge(userId, challengeId, req) {
    const safeChallengeId = String(challengeId || '').trim();
    if (!safeChallengeId) {
        return { valid: false, reason: 'missing_challenge' };
    }

    const challenge = await prisma.loginTwoFactorChallenge.findUnique({
        where: { id: safeChallengeId },
    });
    if (!challenge || challenge.userId !== userId || challenge.purpose !== 'recovery_reset') {
        return { valid: false, reason: 'invalid_challenge' };
    }
    if (challenge.consumedAt) {
        return { valid: false, reason: 'consumed_challenge' };
    }
    if (challenge.expiresAt.getTime() <= Date.now()) {
        return { valid: false, reason: 'expired_challenge' };
    }

    const incomingDeviceId = getDeviceIdFromRequest(req);
    if (challenge.deviceId && incomingDeviceId && challenge.deviceId !== incomingDeviceId) {
        return { valid: false, reason: 'device_mismatch' };
    }

    await prisma.loginTwoFactorChallenge.update({
        where: { id: challenge.id },
        data: { consumedAt: new Date() },
    });

    return { valid: true, reason: null };
}

const STEP_UP_ACTIONS = new Set([
    'export_vault',
    'import_vault_large',
    'vault_sensitive_reveal',
    'vault_bulk_delete',
    'vault_bulk_purge',
    'vault_item_delete',
    'vault_item_purge',
    'disable_mfa',
    'recovery_settings_change',
    'rotate_master_key',
    'rotate_vault_root_key',
    'recovery_reset',
    'emergency_approve',
    'share_plaintext_reveal',
    'org_policy_update',
    'org_member_offboard',
    'org_continuity_update',
    'org_session_revoke',
]);

function normalizeStepUpAction(value) {
    const safe = String(value || '').trim().toLowerCase();
    return STEP_UP_ACTIONS.has(safe) ? safe : '';
}

async function cleanupExpiredStepUpChallenges(sessionId) {
    const now = new Date();
    await prisma.stepUpChallenge.deleteMany({
        where: {
            sessionId,
            OR: [
                { expiresAt: { lt: now } },
                { consumedAt: { not: null } },
            ],
        },
    });
}

async function createStepUpChallenge(userId, sessionId, action) {
    await cleanupExpiredStepUpChallenges(sessionId);
    return prisma.stepUpChallenge.create({
        data: {
            userId,
            sessionId,
            action,
            expiresAt: new Date(Date.now() + STEP_UP_CHALLENGE_TTL_MS),
        },
    });
}

async function completeLoginAndBuildResponse(user, normalizedEmail, req, res, options = {}) {
    const keyEnvelope = user?.keyEnvelope
        || await ensureUserKeyEnvelopeFromMaterial(user?.id, user?.kdfMaterial);
    const [{ device, isNewDevice }] = await Promise.all([
        touchUserDevice(user.id, normalizedEmail, req),
        prisma.user.update({
            where: { id: user.id },
            data: { lastLoginAt: new Date() },
        }),
    ]);
    const session = await createSessionForUser(user, device, req, res, {
        markStepUp: Boolean(options.markStepUp),
        stepUpMethod: options.stepUpMethod || null,
    });
    await logActivityEvent({
        userId: user.id,
        category: 'auth',
        action: typeof options.action === 'string' ? options.action : 'login_success',
        status: typeof options.status === 'string' ? options.status : 'success',
        targetType: 'session',
        targetId: device?.id || null,
        targetLabel: device?.label || null,
        req,
        metadata: {
            deviceNumber: device?.deviceNumber || null,
            ...(options.metadata || {}),
        },
    });
    if (isNewDevice && device) {
        await logActivityEvent({
            userId: user.id,
            category: 'auth',
            action: 'new_device_login',
            status: 'warning',
            targetType: 'session',
            targetId: device.id || null,
            targetLabel: device.label || null,
            req,
            metadata: {
                deviceNumber: device.deviceNumber || null,
                firstSeenAt: device.createdAt instanceof Date
                    ? device.createdAt.toISOString()
                    : null,
            },
        });
    }

    return buildLoginResponse({
        user: {
            ...user,
            keyEnvelope,
        },
        device,
        session,
    });
}

function getEnabledTwoFactorSecret(record) {
    if (!record?.isEnabled || !record?.secretEncrypted) {
        return null;
    }
    return decryptTwoFactorSecret(record.secretEncrypted);
}

function verifyTwoFactorInput(record, { code, recoveryCode }) {
    const normalizedCode = normalizeOtpCode(code);
    const normalizedRecoveryCode = normalizeRecoveryCode(recoveryCode);

    if (!normalizedCode && !normalizedRecoveryCode) {
        return {
            valid: false,
            error: 'Enter authenticator code or recovery code.',
            method: null,
            nextRecoveryHashes: null,
        };
    }

    try {
        if (normalizedCode) {
            const secret = getEnabledTwoFactorSecret(record);
            if (!secret) {
                return {
                    valid: false,
                    error: '2FA is not configured correctly for this account.',
                    method: null,
                    nextRecoveryHashes: null,
                };
            }
            // Login verification tolerates larger clock drift than setup because this step is already
            // challenge-bound + rate-limited + password-protected.
            const check = verifyTotpCode(secret, normalizedCode, {
                windowSteps: TWO_FACTOR_LOGIN_WINDOW_STEPS_STRICT,
            });
            if (check.valid) {
                return {
                    valid: true,
                    error: null,
                    method: 'totp',
                    nextRecoveryHashes: null,
                };
            }

            if (TWO_FACTOR_LOGIN_WINDOW_STEPS_FALLBACK > TWO_FACTOR_LOGIN_WINDOW_STEPS_STRICT) {
                const fallbackCheck = verifyTotpCode(secret, normalizedCode, {
                    windowSteps: TWO_FACTOR_LOGIN_WINDOW_STEPS_FALLBACK,
                });
                if (fallbackCheck.valid) {
                    if (process.env.NODE_ENV !== 'production') {
                        console.warn(
                            `[2fa/login] accepted code in fallback window delta=${fallbackCheck.delta} strict=${TWO_FACTOR_LOGIN_WINDOW_STEPS_STRICT} fallback=${TWO_FACTOR_LOGIN_WINDOW_STEPS_FALLBACK}`
                        );
                    }
                    return {
                        valid: true,
                        error: null,
                        method: 'totp',
                        nextRecoveryHashes: null,
                    };
                }
            }

            if (process.env.NODE_ENV !== 'production') {
                const expectedNow = generateTotpCode(secret);
                const expectedNext = generateTotpCode(secret, Date.now() + (TOTP_STEP_SECONDS * 1000));
                console.warn(
                    `[2fa/login] invalid code expectedNow=${expectedNow} expectedNext=${expectedNext} at=${new Date().toISOString()}`
                );
            }
        }

        if (normalizedRecoveryCode) {
            const recoveryHashes = parseRecoveryHashes(record?.recoveryCodesHashJson);
            const recoveryCheck = consumeRecoveryCode(normalizedRecoveryCode, recoveryHashes);
            if (recoveryCheck.valid) {
                return {
                    valid: true,
                    error: null,
                    method: 'recovery_code',
                    nextRecoveryHashes: recoveryCheck.nextHashes,
                };
            }
        }
    } catch (error) {
        return {
            valid: false,
            error: error?.message || '2FA verification failed.',
            method: null,
            nextRecoveryHashes: null,
        };
    }

    return {
        valid: false,
        error: 'Invalid authenticator or recovery code. Sync your phone time and retry, or use a recovery code. If it keeps failing, re-add authenticator using latest setup secret.',
        method: null,
        nextRecoveryHashes: null,
    };
}

function toBase64Url(value) {
    const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value);
    return buffer
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function fromBase64Url(value) {
    const normalized = String(value || '')
        .replace(/-/g, '+')
        .replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4 || 4)) % 4);
    return Buffer.from(padded, 'base64');
}

function hashChallenge(value) {
    return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('hex');
}

function getPasskeyRpId(req) {
    const configured = String(process.env.PASSKEY_RP_ID || '').trim().toLowerCase();
    if (configured) return configured;

    const originHeader = String(req.headers.origin || '').trim();
    if (originHeader) {
        try {
            const originHostname = new URL(originHeader).hostname.trim().toLowerCase();
            if (originHostname) return originHostname;
        } catch {
            // Ignore malformed origin and continue with fallback headers.
        }
    }

    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
    if (forwardedHost) {
        return forwardedHost.split(':')[0] || 'localhost';
    }

    const hostHeader = String(req.headers.host || '').trim().toLowerCase();
    if (hostHeader) {
        return hostHeader.split(':')[0] || 'localhost';
    }

    const host = String(req.hostname || '').trim().toLowerCase();
    return host || 'localhost';
}

function getPasskeyAllowedOrigins(req) {
    if (PASSKEY_ALLOWED_ORIGINS.length > 0) {
        return PASSKEY_ALLOWED_ORIGINS.map((item) => item.toLowerCase());
    }

    const originHeader = String(req.headers.origin || '').trim().toLowerCase();
    if (!originHeader) return [];
    return [originHeader];
}

function decodeClientDataJson(base64UrlValue) {
    const bytes = fromBase64Url(base64UrlValue);
    const json = JSON.parse(bytes.toString('utf8'));
    if (!json || typeof json !== 'object') {
        throw new Error('Invalid clientDataJSON');
    }
    return { bytes, json };
}

function parseAuthenticatorData(base64UrlValue) {
    const data = fromBase64Url(base64UrlValue);
    if (data.length < 37) {
        throw new Error('Invalid authenticatorData');
    }

    const rpIdHash = data.subarray(0, 32);
    const flags = data[32];
    const counter = data.readUInt32BE(33);
    return {
        data,
        rpIdHash,
        flags,
        counter,
        userPresent: Boolean(flags & 0x01),
        userVerified: Boolean(flags & 0x04),
    };
}

function verifyRpIdHash(rpIdHashBuffer, rpId) {
    const expected = crypto.createHash('sha256').update(String(rpId || ''), 'utf8').digest();
    return Buffer.compare(expected, rpIdHashBuffer) === 0;
}

async function cleanupExpiredPasskeyChallenges(userId) {
    const now = new Date();
    await prisma.passkeyChallenge.deleteMany({
        where: {
            userId,
            OR: [
                { expiresAt: { lt: now } },
                { consumedAt: { not: null } },
            ],
        },
    });
}

async function createPasskeyChallenge({ userId, purpose, rpId }) {
    const challenge = toBase64Url(crypto.randomBytes(32));
    await cleanupExpiredPasskeyChallenges(userId);
    const record = await prisma.passkeyChallenge.create({
        data: {
            userId,
            challengeHash: hashChallenge(challenge),
            purpose,
            rpId,
            expiresAt: new Date(Date.now() + PASSKEY_CHALLENGE_TTL_MS),
        },
    });
    return { challengeId: record.id, challenge, expiresAt: record.expiresAt };
}

function buildAllowCredentials(passkeys) {
    return passkeys.map((entry) => {
        const transports = (() => {
            try {
                const parsed = JSON.parse(entry.transportsJson || '[]');
                return Array.isArray(parsed)
                    ? parsed.map((item) => String(item || '')).filter(Boolean)
                    : [];
            } catch {
                return [];
            }
        })();
        return {
            id: entry.credentialId,
            type: 'public-key',
            transports,
        };
    });
}

function verifyPasskeyAssertionSignature({ credentialPublicKeyBase64, authenticatorData, clientDataJsonBytes, signature }) {
    const verifier = crypto.createVerify('SHA256');
    verifier.update(authenticatorData);
    verifier.update(crypto.createHash('sha256').update(clientDataJsonBytes).digest());
    verifier.end();

    return verifier.verify(
        {
            key: Buffer.from(credentialPublicKeyBase64, 'base64'),
            format: 'der',
            type: 'spki',
        },
        signature
    );
}

function normalizeCredentialId(value) {
    const input = String(value || '').trim();
    if (!input) return '';
    try {
        return toBase64Url(fromBase64Url(input));
    } catch {
        return '';
    }
}

router.post('/argon2/calibrate', async (req, res) => {
    try {
        const safeDeviceClass = String(req.body?.deviceClass || '').trim().toLowerCase() === 'mobile'
            ? 'mobile'
            : 'desktop';
        const targetRange = safeDeviceClass === 'mobile'
            ? ARGON_CALIBRATION_MOBILE_TARGET_MS
            : ARGON_CALIBRATION_DESKTOP_TARGET_MS;
        const benchmarkMs = clampArgonCalibrationInput(
            req.body?.benchmarkMs,
            targetRange.min,
            50,
            5000
        );

        const authProfile = calibrateArgonProfile(AUTH_ARGON2_PROFILE, benchmarkMs, {
            min: Math.max(120, Math.floor(targetRange.min * 0.55)),
            max: Math.max(220, Math.floor(targetRange.max * 0.55)),
        });
        const vaultProfile = calibrateArgonProfile(WRAP_ARGON2_PROFILE, benchmarkMs, targetRange);

        return res.json({
            profileVersion: ROOT_KEY_TARGET_ARGON_PROFILE_VERSION,
            deviceClass: safeDeviceClass,
            benchmarkMs,
            authProfile,
            vaultProfile,
            targetMs: targetRange,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Prelogin: return auth-salt + Argon2 profile so client can derive authSecret locally.
router.post('/prelogin', async (req, res) => {
    try {
        const { email } = req.body || {};
        if (typeof email !== 'string') {
            return res.status(400).json({ error: 'Email is required.' });
        }

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
            return res.status(400).json({ error: 'Email is required.' });
        }

        const user = await findUserByNormalizedEmail(normalizedEmail, { kdfMaterial: true, keyEnvelope: true });

        // Return a random-looking salt even for unknown accounts to reduce enumeration signal.
        const authSalt = user?.kdfMaterial?.kdfSalt && isBase64(user.kdfMaterial.kdfSalt)
            ? user.kdfMaterial.kdfSalt
            : generateAuthSalt();
        const kdfAlgorithm = typeof user?.kdfMaterial?.kdfAlgorithm === 'string'
            ? user.kdfMaterial.kdfAlgorithm
            : LEGACY_KDF_ALGORITHM;

        return res.json(buildAuthPreloginResponse(
            authSalt,
            kdfAlgorithm,
            AUTH_ARGON2_PROFILE,
            user ? getEnvelopeArgonProfileVersion(user) : ROOT_KEY_TARGET_ARGON_PROFILE_VERSION
        ));
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/csrf', auth, async (req, res) => {
    try {
        const sessionId = String(req.user?.sessionId || '').trim();
        if (!sessionId) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }
        const nextToken = createCsrfToken();
        const updated = await prisma.userSession.update({
            where: { id: sessionId },
            data: {
                csrfTokenHash: hashSessionToken(nextToken),
            },
            select: {
                id: true,
                expiresAt: true,
            },
        });

        const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
        const secure = req.secure || forwardedProto === 'https' || String(process.env.NODE_ENV || '').toLowerCase() === 'production';
        res.cookie(CSRF_COOKIE_NAME, nextToken, {
            httpOnly: false,
            secure,
            sameSite: 'lax',
            path: '/',
            expires: updated.expiresAt,
        });
        return res.json({
            csrfToken: nextToken,
            expiresAt: updated.expiresAt,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/logout', auth, async (req, res) => {
    try {
        await revokeSessionById(String(req.user?.sessionId || ''));
        clearAuthCookies(res, req);
        return res.json({ message: 'Logged out successfully.' });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/session/rotate', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const currentSessionId = String(req.user?.sessionId || '');
        const currentSession = req.authSession || null;
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { kdfMaterial: true, keyEnvelope: true },
        });
        if (!user) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }
        const device = await prisma.userDevice.findUnique({
            where: { id: String(req.user?.sessionDeviceId || '') },
        });

        await revokeSessionById(currentSessionId);
        const session = await createSessionForUser(user, device, req, res, {
            stepUpAt: currentSession?.stepUpAt instanceof Date
                ? currentSession.stepUpAt
                : null,
            stepUpMethod: typeof currentSession?.stepUpMethod === 'string'
                ? currentSession.stepUpMethod
                : null,
        });
        return res.json({
            message: 'Session rotated.',
            session: {
                id: session.id,
                expiresAt: session.expiresAt,
            },
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/kdf/profile/upgrade', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const {
            currentPassword,
            newVaultKeyWrappedByMaster,
            newMasterWrapNonce,
            argon2MemoryKib,
            argon2Iterations,
            argon2Parallelism,
            targetArgonProfileVersion,
        } = req.body || {};

        if (
            typeof currentPassword !== 'string'
            || typeof newVaultKeyWrappedByMaster !== 'string'
            || typeof newMasterWrapNonce !== 'string'
        ) {
            return res.status(400).json({ error: 'Missing required KDF upgrade fields.' });
        }
        if (!looksLikeAuthSecret(currentPassword)) {
            return res.status(400).json({ error: 'Invalid auth secret format.' });
        }
        if (!isBase64(newVaultKeyWrappedByMaster) || !isBase64(newMasterWrapNonce)) {
            return res.status(400).json({ error: 'Invalid wrapped key format.' });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { kdfMaterial: true, keyEnvelope: true },
        });
        if (!user || !user.kdfMaterial) {
            return res.status(400).json({ error: 'Account vault profile is missing. Please reset account.' });
        }

        const isCurrentMatch = await verifyAuthVerifier(currentPassword, user.passwordHash);
        if (!isCurrentMatch) {
            return res.status(400).json({ error: 'Current auth secret is invalid.' });
        }
        if (isBcryptHash(user.passwordHash)) {
            await upgradeUserVerifierHash(userId, 'passwordHash', hashAuthVerifier(currentPassword));
        }

        const currentProfileVersion = getEnvelopeArgonProfileVersion(user);
        const parsedRequestedProfileVersion = Number.parseInt(
            String(targetArgonProfileVersion ?? ''),
            10
        );
        if (!Number.isFinite(parsedRequestedProfileVersion) || parsedRequestedProfileVersion < 1) {
            return res.status(400).json({ error: 'targetArgonProfileVersion is required.' });
        }
        const requestedProfileVersion = toPositiveVersion(parsedRequestedProfileVersion, currentProfileVersion);
        if (requestedProfileVersion < currentProfileVersion) {
            return res.status(400).json({ error: 'targetArgonProfileVersion cannot be lower than current profile version.' });
        }

        const currentWrapProfile = getCurrentWrapArgonProfile(user);
        const requestedWrapProfile = {
            memoryKib: clampArgonCalibrationInput(
                argon2MemoryKib,
                currentWrapProfile.memoryKib,
                ARGON_CALIBRATION_MIN_MEMORY_KIB,
                ARGON_CALIBRATION_MAX_MEMORY_KIB
            ),
            iterations: clampArgonCalibrationInput(
                argon2Iterations,
                currentWrapProfile.iterations,
                ARGON_CALIBRATION_MIN_ITERATIONS,
                ARGON_CALIBRATION_MAX_ITERATIONS
            ),
            parallelism: Math.max(1, Math.min(4, toPositiveInt(
                argon2Parallelism,
                currentWrapProfile.parallelism
            ))),
        };

        if (isWrapProfileWeaker(requestedWrapProfile, currentWrapProfile)) {
            return res.status(400).json({ error: 'Upgraded Argon profile cannot be weaker than current profile.' });
        }

        const versionNeedsUpgrade = requestedProfileVersion > currentProfileVersion;
        const wrapNeedsUpgrade = isWrapProfileWeaker(currentWrapProfile, requestedWrapProfile);
        if (!versionNeedsUpgrade && !wrapNeedsUpgrade) {
            return res.json({
                upgraded: false,
                message: 'KDF profile is already up to date.',
                kdfMaterial: buildKdfMaterialResponse(user.kdfMaterial, user.keyEnvelope),
                kdfProfileStatus: buildKdfProfileStatus(user),
            });
        }

        const updated = await prisma.$transaction(async (tx) => {
            const nextWrapVersion = (
                toPositiveVersion(user.keyEnvelope?.wrapVersion, 0)
                || toPositiveVersion(user.kdfMaterial?.keyVersion, 1)
            ) + 1;

            const updatedMaterial = await tx.userKdfMaterial.update({
                where: { userId },
                data: {
                    argon2MemoryKib: requestedWrapProfile.memoryKib,
                    argon2Iterations: requestedWrapProfile.iterations,
                    argon2Parallelism: requestedWrapProfile.parallelism,
                    vaultKeyWrappedByMaster: newVaultKeyWrappedByMaster,
                    masterWrapNonce: newMasterWrapNonce,
                    keyVersion: user.kdfMaterial.keyVersion + 1,
                },
            });

            const envelopeData = materialToKeyEnvelopeData(updatedMaterial, {
                kdfVersion: user.keyEnvelope?.kdfVersion || ROOT_KEY_KDF_VERSION,
                argonProfileVersion: versionNeedsUpgrade
                    ? requestedProfileVersion
                    : currentProfileVersion,
                wrapVersion: nextWrapVersion,
                migrationState: ROOT_KEY_MIGRATION_ACTIVE,
                wrappedRootKeyByUnlock: newVaultKeyWrappedByMaster,
                unlockWrapNonce: newMasterWrapNonce,
                wrappedRootKeyByRecovery: user.keyEnvelope?.wrappedRootKeyByRecovery
                    || user.kdfMaterial.vaultKeyWrappedByRecovery,
                recoveryWrapNonce: user.keyEnvelope?.recoveryWrapNonce
                    || user.kdfMaterial.recoveryWrapNonce,
            });

            const updatedKeyEnvelope = await tx.userKeyEnvelope.upsert({
                where: { userId },
                create: {
                    userId,
                    ...envelopeData,
                },
                update: {
                    ...envelopeData,
                },
            });

            return { updatedMaterial, updatedKeyEnvelope };
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'argon_profile_upgraded',
            status: 'success',
            targetType: 'account',
            targetLabel: 'Argon profile upgrade',
            req,
            metadata: {
                previousArgonProfileVersion: currentProfileVersion,
                targetArgonProfileVersion: requestedProfileVersion,
                versionUpgraded: versionNeedsUpgrade,
                wrapUpgraded: wrapNeedsUpgrade,
                argon2MemoryKib: requestedWrapProfile.memoryKib,
                argon2Iterations: requestedWrapProfile.iterations,
                argon2Parallelism: requestedWrapProfile.parallelism,
                keyVersion: updated.updatedMaterial.keyVersion,
                wrapVersion: updated.updatedKeyEnvelope.wrapVersion,
            },
        });

        const updatedSnapshot = {
            ...user,
            kdfMaterial: updated.updatedMaterial,
            keyEnvelope: updated.updatedKeyEnvelope,
        };
        const nextUpgradeHint = buildKdfUpgradeHint(updatedSnapshot);

        return res.json({
            upgraded: true,
            message: 'KDF profile upgraded successfully.',
            kdfMaterial: buildKdfMaterialResponse(updated.updatedMaterial, updated.updatedKeyEnvelope),
            kdfProfileStatus: buildKdfProfileStatus(updatedSnapshot),
            ...(nextUpgradeHint
                ? { kdfUpgrade: nextUpgradeHint }
                : {}),
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/kdf/profile/status', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { kdfMaterial: true, keyEnvelope: true },
        });
        if (!user || !user.kdfMaterial) {
            return res.status(404).json({ error: 'Vault KDF profile not found.' });
        }

        const status = buildKdfProfileStatus(user);
        const kdfUpgrade = buildKdfUpgradeHint(user);
        return res.json({
            status,
            ...(kdfUpgrade
                ? { kdfUpgrade }
                : {}),
            kdfMaterial: buildKdfMaterialResponse(user.kdfMaterial, user.keyEnvelope),
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/step-up/challenge', auth, async (req, res) => {
    try {
        const action = normalizeStepUpAction(req.body?.action);
        if (!action) {
            return res.status(400).json({ error: 'Invalid step-up action.' });
        }

        const userId = req.user.user.id;
        const sessionId = String(req.user?.sessionId || '').trim();
        if (!sessionId) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }

        const [twoFactor, passkeysCount, challenge] = await Promise.all([
            prisma.userTwoFactor.findUnique({
                where: { userId },
                select: {
                    isEnabled: true,
                    secretEncrypted: true,
                },
            }),
            prisma.userPasskey.count({ where: { userId } }),
            createStepUpChallenge(userId, sessionId, action),
        ]);

        const methods = [];
        if (twoFactor?.isEnabled && twoFactor?.secretEncrypted) {
            methods.push('totp', 'recovery_code');
        }
        if (passkeysCount > 0) {
            methods.push('passkey');
        }
        if (methods.length === 0) {
            return res.status(400).json({ error: 'No step-up method configured.' });
        }

        return res.json({
            challengeId: challenge.id,
            action,
            expiresAt: challenge.expiresAt,
            methods,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/step-up/verify', auth, async (req, res) => {
    try {
        const challengeId = String(req.body?.challengeId || '').trim();
        if (!challengeId) {
            return res.status(400).json({ error: 'challengeId is required.' });
        }
        const sessionId = String(req.user?.sessionId || '').trim();
        const userId = req.user.user.id;
        const challenge = await prisma.stepUpChallenge.findUnique({
            where: { id: challengeId },
        });
        if (!challenge || challenge.userId !== userId || challenge.sessionId !== sessionId) {
            return res.status(400).json({ error: 'Invalid step-up challenge.' });
        }
        if (challenge.consumedAt) {
            return res.status(400).json({ error: 'Step-up challenge already used.' });
        }
        if (challenge.expiresAt.getTime() < Date.now()) {
            return res.status(400).json({ error: 'Step-up challenge expired.' });
        }

        const record = await prisma.userTwoFactor.findUnique({
            where: { userId },
        });
        if (!record?.isEnabled || !record?.secretEncrypted) {
            return res.status(400).json({ error: 'TOTP step-up is not configured for this account.' });
        }

        const verification = verifyTwoFactorInput(record, {
            code: req.body?.code,
            recoveryCode: req.body?.recoveryCode,
        });
        if (!verification.valid) {
            return res.status(400).json({ error: verification.error || 'Invalid step-up verification code.' });
        }

        await prisma.$transaction(async (tx) => {
            await tx.stepUpChallenge.update({
                where: { id: challenge.id },
                data: { consumedAt: new Date() },
            });
            if (verification.method === 'recovery_code' && verification.nextRecoveryHashes) {
                await tx.userTwoFactor.update({
                    where: { userId },
                    data: {
                        recoveryCodesHashJson: JSON.stringify(verification.nextRecoveryHashes),
                    },
                });
            }
            await tx.userSession.update({
                where: { id: sessionId },
                data: {
                    stepUpAt: new Date(),
                    stepUpMethod: verification.method || 'totp',
                },
            });
        });

        return res.json({
            verified: true,
            method: verification.method,
            action: challenge.action,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/passkeys/login/options', async (req, res) => {
    try {
        const { email } = req.body || {};
        if (typeof email !== 'string') {
            return res.status(400).json({ error: 'Email is required.' });
        }

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
            return res.status(400).json({ error: 'Email is required.' });
        }

        const user = await findUserByNormalizedEmail(normalizedEmail, {
            passkeys: true,
            kdfMaterial: true,
            keyEnvelope: true,
        });

        if (!user || !Array.isArray(user.passkeys) || user.passkeys.length === 0) {
            return res.status(400).json({ error: 'No passkey is configured for this account.' });
        }

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            await prisma.user.delete({ where: { id: user.id } }).catch(() => null);
            return res.status(403).json({ error: 'Account permanently deleted after waiting window.' });
        }
        if (deletionState.pending) {
            return res.status(403).json({ error: 'Account deletion is scheduled. Access is locked during grace window.' });
        }

        const rpId = getPasskeyRpId(req);
        const challenge = await createPasskeyChallenge({
            userId: user.id,
            purpose: 'login_assertion',
            rpId,
        });

        return res.json({
            challengeId: challenge.challengeId,
            expiresAt: challenge.expiresAt,
            publicKey: {
                challenge: challenge.challenge,
                rpId,
                timeout: 60000,
                userVerification: 'preferred',
                allowCredentials: buildAllowCredentials(user.passkeys),
            },
            kdfAlgorithm: user?.kdfMaterial?.kdfAlgorithm || LEGACY_KDF_ALGORITHM,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/passkeys/login/verify', async (req, res) => {
    try {
        const {
            challengeId,
            credentialId,
            rawId,
            authenticatorData,
            clientDataJSON,
            signature,
        } = req.body || {};

        if (
            typeof challengeId !== 'string'
            || typeof authenticatorData !== 'string'
            || typeof clientDataJSON !== 'string'
            || typeof signature !== 'string'
        ) {
            return res.status(400).json({ error: 'Missing required passkey assertion fields.' });
        }
        if (!attachValidatedDeviceKeyRegistration(req, res)) {
            return;
        }

        const challenge = await prisma.passkeyChallenge.findUnique({
            where: { id: challengeId.trim() },
            include: {
                user: {
                    include: {
                        passkeys: true,
                        kdfMaterial: true,
                        keyEnvelope: true,
                    },
                },
            },
        });

        if (!challenge || challenge.purpose !== 'login_assertion') {
            return res.status(400).json({ error: 'Invalid passkey challenge.' });
        }
        if (challenge.consumedAt) {
            return res.status(400).json({ error: 'Passkey challenge already used.' });
        }
        if (challenge.expiresAt.getTime() < Date.now()) {
            return res.status(400).json({ error: 'Passkey challenge expired.' });
        }

        const user = challenge.user;
        if (!user?.kdfMaterial) {
            return res.status(400).json({ error: 'Account vault profile is missing. Please reset account.' });
        }

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            await prisma.user.delete({ where: { id: user.id } }).catch(() => null);
            return res.status(403).json({ error: 'Account permanently deleted after waiting window.' });
        }
        if (deletionState.pending) {
            return res.status(403).json({ error: 'Account deletion is scheduled. Access is locked during grace window.' });
        }

        const normalizedCredentialId = normalizeCredentialId(rawId || credentialId);
        if (!normalizedCredentialId) {
            return res.status(400).json({ error: 'Invalid credential id.' });
        }

        const passkey = (user.passkeys || []).find((entry) => entry.credentialId === normalizedCredentialId);
        if (!passkey) {
            return res.status(400).json({ error: 'Passkey not recognized for this account.' });
        }

        const { bytes: clientDataJsonBytes, json: clientData } = decodeClientDataJson(clientDataJSON);
        if (clientData.type !== 'webauthn.get') {
            return res.status(400).json({ error: 'Invalid passkey assertion type.' });
        }

        if (hashChallenge(clientData.challenge) !== challenge.challengeHash) {
            return res.status(400).json({ error: 'Passkey challenge mismatch.' });
        }

        const allowedOrigins = getPasskeyAllowedOrigins(req);
        if (allowedOrigins.length > 0) {
            const normalizedOrigin = String(clientData.origin || '').trim().toLowerCase();
            if (!allowedOrigins.includes(normalizedOrigin)) {
                return res.status(400).json({ error: 'Passkey origin mismatch.' });
            }
        }

        const parsedAuthData = parseAuthenticatorData(authenticatorData);
        if (!verifyRpIdHash(parsedAuthData.rpIdHash, challenge.rpId)) {
            return res.status(400).json({ error: 'Passkey RP mismatch.' });
        }
        if (!parsedAuthData.userPresent) {
            return res.status(400).json({ error: 'Passkey user presence check failed.' });
        }

        const signatureBytes = fromBase64Url(signature);
        const signatureValid = verifyPasskeyAssertionSignature({
            credentialPublicKeyBase64: passkey.credentialPublicKey,
            authenticatorData: parsedAuthData.data,
            clientDataJsonBytes,
            signature: signatureBytes,
        });
        if (!signatureValid) {
            return res.status(400).json({ error: 'Passkey signature validation failed.' });
        }

        const nextCounter = parsedAuthData.counter;
        const currentCounter = Number(passkey.counter) || 0;
        if (nextCounter !== 0 && currentCounter !== 0 && nextCounter <= currentCounter) {
            return res.status(400).json({ error: 'Passkey counter check failed.' });
        }

        await prisma.$transaction(async (tx) => {
            await tx.passkeyChallenge.update({
                where: { id: challenge.id },
                data: { consumedAt: new Date() },
            });
            await tx.userPasskey.update({
                where: { id: passkey.id },
                data: {
                    counter: nextCounter > currentCounter ? nextCounter : currentCounter,
                    lastUsedAt: new Date(),
                },
            });
        });

        const normalizedEmail = decryptEmail(user.emailEncrypted) || '';
        const loginResponse = await completeLoginAndBuildResponse(user, normalizedEmail, req, res, {
            action: 'login_passkey_success',
            markStepUp: true,
            stepUpMethod: 'passkey',
            metadata: {
                passkeyId: passkey.id,
            },
        });

        return res.json({
            ...loginResponse,
            passkeyVerified: true,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/passkeys', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const passkeys = await prisma.userPasskey.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                credentialId: true,
                transportsJson: true,
                nickname: true,
                createdAt: true,
                lastUsedAt: true,
            },
        });

        return res.json({
            passkeys: passkeys.map((entry) => ({
                id: entry.id,
                credentialId: entry.credentialId,
                nickname: entry.nickname || 'Passkey',
                transports: (() => {
                    try {
                        const parsed = JSON.parse(entry.transportsJson || '[]');
                        return Array.isArray(parsed) ? parsed.map((item) => String(item || '')).filter(Boolean) : [];
                    } catch {
                        return [];
                    }
                })(),
                createdAt: entry.createdAt,
                lastUsedAt: entry.lastUsedAt,
            })),
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/passkeys/register/options', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const nickname = typeof req.body?.nickname === 'string' && req.body.nickname.trim()
            ? req.body.nickname.trim()
            : 'ZeroKey Passkey';
        const rpId = getPasskeyRpId(req);
        const userPasskeys = await prisma.userPasskey.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
        });

        const challenge = await createPasskeyChallenge({
            userId,
            purpose: 'register',
            rpId,
        });

        return res.json({
            challengeId: challenge.challengeId,
            expiresAt: challenge.expiresAt,
            publicKey: {
                challenge: challenge.challenge,
                rp: {
                    id: rpId,
                    name: PASSKEY_RP_NAME,
                },
                user: {
                    id: toBase64Url(Buffer.from(String(userId), 'utf8')),
                    name: `${nickname.toLowerCase().replace(/\s+/g, '-')}.passkey@zerokey.local`,
                    displayName: nickname,
                },
                pubKeyCredParams: [
                    { type: 'public-key', alg: -7 },
                    { type: 'public-key', alg: -257 },
                ],
                timeout: 60000,
                attestation: 'none',
                authenticatorSelection: {
                    residentKey: 'preferred',
                    userVerification: 'preferred',
                },
                excludeCredentials: buildAllowCredentials(userPasskeys),
            },
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/passkeys/register/verify', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const {
            challengeId,
            credentialId,
            rawId,
            clientDataJSON,
            authenticatorData,
            publicKey,
            transports,
            nickname,
        } = req.body || {};

        if (
            typeof challengeId !== 'string'
            || typeof clientDataJSON !== 'string'
            || typeof authenticatorData !== 'string'
            || typeof publicKey !== 'string'
        ) {
            return res.status(400).json({ error: 'Missing required passkey registration fields.' });
        }

        const challenge = await prisma.passkeyChallenge.findUnique({
            where: { id: challengeId.trim() },
        });
        if (!challenge || challenge.userId !== userId || challenge.purpose !== 'register') {
            return res.status(400).json({ error: 'Invalid passkey registration challenge.' });
        }
        if (challenge.consumedAt) {
            return res.status(400).json({ error: 'Passkey challenge already used.' });
        }
        if (challenge.expiresAt.getTime() < Date.now()) {
            return res.status(400).json({ error: 'Passkey challenge expired.' });
        }

        const { json: clientData } = decodeClientDataJson(clientDataJSON);
        if (clientData.type !== 'webauthn.create') {
            return res.status(400).json({ error: 'Invalid passkey registration type.' });
        }
        if (hashChallenge(clientData.challenge) !== challenge.challengeHash) {
            return res.status(400).json({ error: 'Passkey challenge mismatch.' });
        }

        const allowedOrigins = getPasskeyAllowedOrigins(req);
        if (allowedOrigins.length > 0) {
            const normalizedOrigin = String(clientData.origin || '').trim().toLowerCase();
            if (!allowedOrigins.includes(normalizedOrigin)) {
                return res.status(400).json({ error: 'Passkey origin mismatch.' });
            }
        }

        const parsedAuthData = parseAuthenticatorData(authenticatorData);
        if (!verifyRpIdHash(parsedAuthData.rpIdHash, challenge.rpId)) {
            return res.status(400).json({ error: 'Passkey RP mismatch.' });
        }
        if (!parsedAuthData.userPresent) {
            return res.status(400).json({ error: 'Passkey user presence check failed.' });
        }

        const normalizedCredentialId = normalizeCredentialId(rawId || credentialId);
        if (!normalizedCredentialId) {
            return res.status(400).json({ error: 'Invalid credential id.' });
        }

        const publicKeyBytes = fromBase64Url(publicKey);
        if (!publicKeyBytes || publicKeyBytes.length === 0) {
            return res.status(400).json({ error: 'Invalid passkey public key.' });
        }

        const saved = await prisma.$transaction(async (tx) => {
            await tx.passkeyChallenge.update({
                where: { id: challenge.id },
                data: { consumedAt: new Date() },
            });

            const existing = await tx.userPasskey.findUnique({
                where: { credentialId: normalizedCredentialId },
            });

            if (existing) {
                if (existing.userId !== userId) {
                    throw new Error('Passkey is already linked to another account.');
                }
                return tx.userPasskey.update({
                    where: { id: existing.id },
                    data: {
                        credentialPublicKey: publicKeyBytes.toString('base64'),
                        counter: parsedAuthData.counter,
                        transportsJson: JSON.stringify(Array.isArray(transports) ? transports : []),
                        nickname: typeof nickname === 'string' && nickname.trim() ? nickname.trim() : existing.nickname,
                    },
                });
            }

            return tx.userPasskey.create({
                data: {
                    userId,
                    credentialId: normalizedCredentialId,
                    credentialPublicKey: publicKeyBytes.toString('base64'),
                    counter: parsedAuthData.counter,
                    transportsJson: JSON.stringify(Array.isArray(transports) ? transports : []),
                    nickname: typeof nickname === 'string' && nickname.trim() ? nickname.trim() : null,
                },
            });
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'passkey_registered',
            status: 'success',
            targetType: 'passkey',
            targetId: saved.id,
            targetLabel: saved.nickname || 'Passkey',
            req,
        });

        return res.json({
            passkey: {
                id: saved.id,
                credentialId: saved.credentialId,
                nickname: saved.nickname || 'Passkey',
                createdAt: saved.createdAt,
                lastUsedAt: saved.lastUsedAt,
            },
        });
    } catch (err) {
        const message = String(err?.message || '');
        if (message.includes('already linked to another account')) {
            return res.status(400).json({ error: message });
        }
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/passkeys/assertion/options', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const rpId = getPasskeyRpId(req);
        const userPasskeys = await prisma.userPasskey.findMany({
            where: { userId },
            orderBy: { createdAt: 'desc' },
        });

        if (userPasskeys.length === 0) {
            return res.status(400).json({ error: 'No passkeys are configured for this account.' });
        }

        const challenge = await createPasskeyChallenge({
            userId,
            purpose: 'assertion_verify',
            rpId,
        });

        return res.json({
            challengeId: challenge.challengeId,
            expiresAt: challenge.expiresAt,
            publicKey: {
                challenge: challenge.challenge,
                rpId,
                timeout: 60000,
                userVerification: 'preferred',
                allowCredentials: buildAllowCredentials(userPasskeys),
            },
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/passkeys/assertion/verify', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const {
            challengeId,
            credentialId,
            rawId,
            authenticatorData,
            clientDataJSON,
            signature,
        } = req.body || {};

        if (
            typeof challengeId !== 'string'
            || typeof authenticatorData !== 'string'
            || typeof clientDataJSON !== 'string'
            || typeof signature !== 'string'
        ) {
            return res.status(400).json({ error: 'Missing required passkey assertion fields.' });
        }

        const challenge = await prisma.passkeyChallenge.findUnique({
            where: { id: challengeId.trim() },
        });
        if (!challenge || challenge.userId !== userId || challenge.purpose !== 'assertion_verify') {
            return res.status(400).json({ error: 'Invalid passkey challenge.' });
        }
        if (challenge.consumedAt) {
            return res.status(400).json({ error: 'Passkey challenge already used.' });
        }
        if (challenge.expiresAt.getTime() < Date.now()) {
            return res.status(400).json({ error: 'Passkey challenge expired.' });
        }

        const normalizedCredentialId = normalizeCredentialId(rawId || credentialId);
        if (!normalizedCredentialId) {
            return res.status(400).json({ error: 'Invalid credential id.' });
        }

        const passkey = await prisma.userPasskey.findFirst({
            where: {
                userId,
                credentialId: normalizedCredentialId,
            },
        });
        if (!passkey) {
            return res.status(400).json({ error: 'Passkey not recognized for this account.' });
        }

        const { bytes: clientDataJsonBytes, json: clientData } = decodeClientDataJson(clientDataJSON);
        if (clientData.type !== 'webauthn.get') {
            return res.status(400).json({ error: 'Invalid passkey assertion type.' });
        }
        if (hashChallenge(clientData.challenge) !== challenge.challengeHash) {
            return res.status(400).json({ error: 'Passkey challenge mismatch.' });
        }

        const allowedOrigins = getPasskeyAllowedOrigins(req);
        if (allowedOrigins.length > 0) {
            const normalizedOrigin = String(clientData.origin || '').trim().toLowerCase();
            if (!allowedOrigins.includes(normalizedOrigin)) {
                return res.status(400).json({ error: 'Passkey origin mismatch.' });
            }
        }

        const parsedAuthData = parseAuthenticatorData(authenticatorData);
        if (!verifyRpIdHash(parsedAuthData.rpIdHash, challenge.rpId)) {
            return res.status(400).json({ error: 'Passkey RP mismatch.' });
        }
        if (!parsedAuthData.userPresent) {
            return res.status(400).json({ error: 'Passkey user presence check failed.' });
        }

        const signatureBytes = fromBase64Url(signature);
        const signatureValid = verifyPasskeyAssertionSignature({
            credentialPublicKeyBase64: passkey.credentialPublicKey,
            authenticatorData: parsedAuthData.data,
            clientDataJsonBytes,
            signature: signatureBytes,
        });
        if (!signatureValid) {
            return res.status(400).json({ error: 'Passkey signature validation failed.' });
        }

        const nextCounter = parsedAuthData.counter;
        const currentCounter = Number(passkey.counter) || 0;
        if (nextCounter !== 0 && currentCounter !== 0 && nextCounter <= currentCounter) {
            return res.status(400).json({ error: 'Passkey counter check failed.' });
        }

        await prisma.$transaction(async (tx) => {
            await tx.passkeyChallenge.update({
                where: { id: challenge.id },
                data: { consumedAt: new Date() },
            });
            await tx.userPasskey.update({
                where: { id: passkey.id },
                data: {
                    counter: nextCounter > currentCounter ? nextCounter : currentCounter,
                    lastUsedAt: new Date(),
                },
            });
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'passkey_verified',
            status: 'success',
            targetType: 'passkey',
            targetId: passkey.id,
            targetLabel: passkey.nickname || 'Passkey',
            req,
        });
        await markSessionStepUp(String(req.user?.sessionId || ''), 'passkey');

        return res.json({
            verified: true,
            passkeyId: passkey.id,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/passkeys/:passkeyId', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const passkeyId = typeof req.params?.passkeyId === 'string' ? req.params.passkeyId.trim() : '';
        if (!passkeyId) {
            return res.status(400).json({ error: 'Passkey id is required.' });
        }

        const existing = await prisma.userPasskey.findFirst({
            where: {
                id: passkeyId,
                userId,
            },
        });
        if (!existing) {
            return res.status(404).json({ error: 'Passkey not found.' });
        }

        await prisma.userPasskey.delete({ where: { id: passkeyId } });
        await logActivityEvent({
            userId,
            category: 'security',
            action: 'passkey_removed',
            status: 'warning',
            targetType: 'passkey',
            targetId: existing.id,
            targetLabel: existing.nickname || 'Passkey',
            req,
        });

        return res.json({ message: 'Passkey removed.' });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Register
router.post('/register', async (req, res) => {
    try {
        const { email, password, authSalt, recoverySecret, kdfMaterial } = req.body;
        if (requestContainsRawAccountKey(req.body)) {
            return res.status(400).json({ error: 'Raw account key must never be sent to the server.' });
        }

        if (
            typeof email !== 'string'
            || typeof password !== 'string'
            || typeof authSalt !== 'string'
            || typeof recoverySecret !== 'string'
        ) {
            return res.status(400).json({ error: 'Email, auth secret, auth salt, and recovery secret are required.' });
        }

        const normalizedEmail = normalizeEmail(email);
        if (normalizedEmail.length === 0 || password.length === 0) {
            return res.status(400).json({ error: 'Email and auth secret cannot be empty.' });
        }

        if (!looksLikeAuthSecret(password)) {
            return res.status(400).json({ error: 'Invalid auth secret format.' });
        }

        if (!isBase64(authSalt)) {
            return res.status(400).json({ error: 'authSalt must be base64.' });
        }

        const kdfValidation = validateKdfMaterial(kdfMaterial);
        if (!kdfValidation.ok) {
            return res.status(400).json({ error: kdfValidation.message });
        }
        if (authSalt !== kdfMaterial.kdfSalt) {
            return res.status(400).json({ error: 'authSalt must match kdfMaterial.kdfSalt' });
        }

        const effectiveRecoverySecret = recoverySecret.trim();
        if (!looksLikeRecoverySecret(effectiveRecoverySecret)) {
            return res.status(400).json({ error: 'Invalid recovery secret format.' });
        }

        const emailLookupHash = hashEmailLookup(normalizedEmail);
        const existingUser = await findUserByNormalizedEmail(normalizedEmail);
        if (existingUser) {
            return res.status(400).json({ error: 'User already exists' });
        }

        const [passwordHash, recoveryHash] = await Promise.all([
            Promise.resolve(hashAuthVerifier(password)),
            Promise.resolve(hashRecoveryVerifier(effectiveRecoverySecret)),
        ]);

        const createdUser = await prisma.$transaction(async (tx) => {
            const userId = crypto.randomUUID();
            const user = await tx.user.create({
                data: {
                    id: userId,
                    emailLookupHash,
                    emailEncrypted: encryptEmail(normalizedEmail),
                    passwordHash,
                    recoveryHash,
                },
            });

            await tx.userKdfMaterial.create({
                data: {
                    userId: user.id,
                    kdfAlgorithm: kdfMaterial.kdfAlgorithm,
                    kdfSalt: kdfMaterial.kdfSalt,
                    argon2MemoryKib: kdfMaterial.argon2MemoryKib,
                    argon2Iterations: kdfMaterial.argon2Iterations,
                    argon2Parallelism: kdfMaterial.argon2Parallelism,
                    vaultKeyWrappedByMaster: kdfMaterial.vaultKeyWrappedByMaster,
                    masterWrapNonce: kdfMaterial.masterWrapNonce,
                    vaultKeyWrappedByRecovery: kdfMaterial.vaultKeyWrappedByRecovery,
                    recoveryWrapNonce: kdfMaterial.recoveryWrapNonce,
                    keyVersion: kdfMaterial.keyVersion,
                },
            });

            const keyEnvelopeData = materialToKeyEnvelopeData(kdfMaterial, {
                argonProfileVersion: ROOT_KEY_TARGET_ARGON_PROFILE_VERSION,
                wrapVersion: kdfMaterial.keyVersion,
                migrationState: ROOT_KEY_MIGRATION_ACTIVE,
            });
            if (keyEnvelopeData) {
                await tx.userKeyEnvelope.create({
                    data: {
                        userId: user.id,
                        ...keyEnvelopeData,
                    },
                });
            }

            return user;
        });
        await logActivityEvent({
            userId: createdUser.id,
            category: 'auth',
            action: 'register_success',
            status: 'success',
            req,
            metadata: {
                hasGeneratedRecoveryKey: false,
            },
        });

        return res.status(201).json({
            message: 'User created successfully',
            userId: createdUser.id,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Login
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body || {};
        if (requestContainsRawAccountKey(req.body)) {
            return res.status(400).json({ error: 'Raw account key must never be sent to the server.' });
        }
        const loginAttemptKey = buildLoginAttemptKey(req, email);
        const loginRateState = loginAttemptLimiter.check(loginAttemptKey);
        if (loginRateState.blocked) {
            return sendRateLimited(res, loginRateState.retryAfterMs);
        }

        if (typeof email !== 'string' || typeof password !== 'string') {
            loginAttemptLimiter.fail(loginAttemptKey);
            return res.status(400).json({ error: 'Email and password are required.' });
        }
        if (
            Object.prototype.hasOwnProperty.call(req.body || {}, 'legacyPassword')
            || Object.prototype.hasOwnProperty.call(req.body || {}, 'rawPassword')
        ) {
            loginAttemptLimiter.fail(loginAttemptKey);
            return res.status(400).json({ error: 'Legacy login fields are no longer supported.' });
        }
        if (!looksLikeAuthSecret(password)) {
            loginAttemptLimiter.fail(loginAttemptKey);
            return res.status(400).json({ error: 'Invalid auth secret format.' });
        }
        if (!attachValidatedDeviceKeyRegistration(req, res)) {
            loginAttemptLimiter.fail(loginAttemptKey);
            return;
        }

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
            loginAttemptLimiter.fail(loginAttemptKey);
            return res.status(400).json({ error: 'Invalid credentials' });
        }
        const user = await findUserByNormalizedEmail(normalizedEmail, {
            kdfMaterial: true,
            twoFactor: true,
            keyEnvelope: true,
        });

        if (!user) {
            loginAttemptLimiter.fail(loginAttemptKey);
            return res.status(400).json({ error: 'Invalid credentials' });
        }

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            await prisma.user.delete({ where: { id: user.id } }).catch(() => null);
            loginAttemptLimiter.success(loginAttemptKey);
            return res.status(403).json({ error: 'Account permanently deleted after waiting window.' });
        }
        if (deletionState.pending) {
            loginAttemptLimiter.success(loginAttemptKey);
            return res.status(403).json({ error: 'Account deletion is scheduled. Access is locked during grace window.' });
        }
        if (!user.kdfMaterial) {
            loginAttemptLimiter.success(loginAttemptKey);
            return res.status(400).json({ error: 'Account vault profile is missing. Please reset account.' });
        }

        const isMatch = await verifyAuthVerifier(password, user.passwordHash);

        if (!isMatch) {
            loginAttemptLimiter.fail(loginAttemptKey);
            await logActivityEvent({
                userId: user.id,
                category: 'auth',
                action: 'login_failed',
                status: 'failed',
                req,
                metadata: { reason: 'invalid_credentials' },
            });
            return res.status(400).json({ error: 'Invalid credentials' });
        }
        if (isBcryptHash(user.passwordHash)) {
            await upgradeUserVerifierHash(user.id, 'passwordHash', hashAuthVerifier(password));
        }

        const twoFactorRecord = user.twoFactor;
        const twoFactorEnabled = Boolean(twoFactorRecord?.isEnabled && twoFactorRecord?.secretEncrypted);

        if (twoFactorEnabled) {
            loginAttemptLimiter.success(loginAttemptKey);
            const challenge = await createLoginTwoFactorChallenge(user.id, req);
            await logActivityEvent({
                userId: user.id,
                category: 'auth',
                action: 'login_2fa_challenge_issued',
                status: 'info',
                targetType: 'challenge',
                targetId: challenge.id,
                req,
                metadata: {
                    expiresAt: challenge.expiresAt,
                },
            });
            return res.json(createTwoFactorChallengeResponse(challenge));
        }

        loginAttemptLimiter.success(loginAttemptKey);
        const loginResponse = await completeLoginAndBuildResponse(user, normalizedEmail, req, res, {
            action: 'login_success',
            status: 'success',
        });
        return res.json(loginResponse);
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/login/2fa-verify', async (req, res) => {
    try {
        const { challengeId, code, recoveryCode } = req.body || {};
        const twoFactorAttemptKey = buildTwoFactorAttemptKey(req, challengeId);
        const twoFactorRateState = twoFactorAttemptLimiter.check(twoFactorAttemptKey);
        if (twoFactorRateState.blocked) {
            return sendRateLimited(res, twoFactorRateState.retryAfterMs);
        }

        if (typeof challengeId !== 'string' || challengeId.trim().length === 0) {
            twoFactorAttemptLimiter.fail(twoFactorAttemptKey);
            return res.status(400).json({ error: 'challengeId is required.' });
        }
        if (!attachValidatedDeviceKeyRegistration(req, res)) {
            twoFactorAttemptLimiter.fail(twoFactorAttemptKey);
            return;
        }

        const challenge = await prisma.loginTwoFactorChallenge.findUnique({
            where: { id: challengeId.trim() },
            include: {
                user: {
                    include: {
                        kdfMaterial: true,
                        twoFactor: true,
                        keyEnvelope: true,
                    },
                },
            },
        });

        if (!challenge || challenge.purpose !== 'login') {
            twoFactorAttemptLimiter.fail(twoFactorAttemptKey);
            return res.status(400).json({ error: 'Invalid login challenge.' });
        }
        const incomingDeviceId = getDeviceIdFromRequest(req);
        if (challenge.deviceId && incomingDeviceId && challenge.deviceId !== incomingDeviceId) {
            twoFactorAttemptLimiter.fail(twoFactorAttemptKey);
            return res.status(400).json({ error: 'Challenge does not match this device. Please sign in again.' });
        }
        if (challenge.consumedAt) {
            twoFactorAttemptLimiter.fail(twoFactorAttemptKey);
            return res.status(400).json({ error: 'Login challenge already used.' });
        }
        if (challenge.expiresAt < new Date()) {
            twoFactorAttemptLimiter.fail(twoFactorAttemptKey);
            return res.status(400).json({ error: 'Login challenge expired. Please sign in again.' });
        }

        const user = challenge.user;
        const deletionState = await getAccountDeletionState(prisma, challenge.userId);
        if (deletionState.due) {
            await prisma.user.delete({ where: { id: challenge.userId } }).catch(() => null);
            twoFactorAttemptLimiter.success(twoFactorAttemptKey);
            return res.status(403).json({ error: 'Account permanently deleted after waiting window.' });
        }
        if (deletionState.pending) {
            twoFactorAttemptLimiter.success(twoFactorAttemptKey);
            return res.status(403).json({ error: 'Account deletion is scheduled. Access is locked during grace window.' });
        }
        if (!user?.kdfMaterial) {
            twoFactorAttemptLimiter.success(twoFactorAttemptKey);
            return res.status(400).json({ error: 'Account vault profile is missing. Please reset account.' });
        }

        const twoFactorRecord = user.twoFactor;
        if (!twoFactorRecord?.isEnabled || !twoFactorRecord?.secretEncrypted) {
            twoFactorAttemptLimiter.fail(twoFactorAttemptKey);
            return res.status(400).json({ error: '2FA is not enabled for this account.' });
        }

        const verification = verifyTwoFactorInput(twoFactorRecord, { code, recoveryCode });
        if (!verification.valid) {
            twoFactorAttemptLimiter.fail(twoFactorAttemptKey);
            await logActivityEvent({
                userId: user.id,
                category: 'auth',
                action: 'login_2fa_failed',
                status: 'failed',
                targetType: 'challenge',
                targetId: challenge.id,
                req,
                metadata: {
                    reason: verification.error || 'invalid_two_factor',
                },
            });
            return res.status(400).json({ error: verification.error || 'Invalid two-factor code.' });
        }

        await prisma.$transaction(async (tx) => {
            await tx.loginTwoFactorChallenge.update({
                where: { id: challenge.id },
                data: { consumedAt: new Date() },
            });

            if (verification.method === 'recovery_code' && verification.nextRecoveryHashes) {
                await tx.userTwoFactor.update({
                    where: { userId: user.id },
                    data: {
                        recoveryCodesHashJson: JSON.stringify(verification.nextRecoveryHashes),
                    },
                });
            }
        });

        await cleanupExpiredTwoFactorChallenges(user.id);
        twoFactorAttemptLimiter.success(twoFactorAttemptKey);
        const loginResponse = await completeLoginAndBuildResponse(
            user,
            decryptEmail(user.emailEncrypted) || '',
            req,
            res,
            {
            action: 'login_2fa_verified',
            status: 'success',
            markStepUp: true,
            stepUpMethod: verification.method || 'totp',
            metadata: {
                method: verification.method,
            },
            }
        );
        return res.json({
            ...loginResponse,
            twoFactor: {
                verified: true,
                method: verification.method,
            },
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/2fa/status', auth, async (req, res) => {
    try {
        const record = await prisma.userTwoFactor.findUnique({
            where: { userId: req.user.user.id },
        });
        return res.json(getTwoFactorPublicStatus(record));
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/2fa/setup', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const forceRegenerate = Boolean(req.body?.forceRegenerate);
        const existing = await prisma.userTwoFactor.findUnique({
            where: { userId },
        });
        if (existing?.isEnabled && existing?.secretEncrypted) {
            return res.status(400).json({ error: '2FA is already enabled.' });
        }

        const requestedAccountName = typeof req.body?.accountName === 'string'
            ? req.body.accountName.trim()
            : '';
        const accountName = requestedAccountName || `user-${String(userId).slice(0, 8)}`;
        const issuer = String(process.env.TWO_FACTOR_ISSUER || 'ZeroKey');
        const canReusePending = Boolean(
            !forceRegenerate
            && existing?.pendingSecretEncrypted
            && existing?.pendingExpiresAt
            && existing.pendingExpiresAt > new Date()
        );

        let secret = '';
        let pendingExpiresAt = null;
        let nextRecord = existing;

        if (canReusePending) {
            try {
                secret = decryptTwoFactorSecret(existing.pendingSecretEncrypted);
                pendingExpiresAt = existing.pendingExpiresAt;
            } catch {
                secret = '';
                pendingExpiresAt = null;
            }
        }

        if (!secret || !pendingExpiresAt) {
            secret = generateBase32Secret();
            pendingExpiresAt = new Date(Date.now() + TWO_FACTOR_SETUP_TTL_MS);
            const encryptedPendingSecret = encryptTwoFactorSecret(secret);

            nextRecord = await prisma.userTwoFactor.upsert({
                where: { userId },
                update: {
                    pendingSecretEncrypted: encryptedPendingSecret,
                    pendingExpiresAt,
                },
                create: {
                    userId,
                    isEnabled: false,
                    pendingSecretEncrypted: encryptedPendingSecret,
                    pendingExpiresAt,
                },
            });
        }

        const otpauthUri = createOtpAuthUri({ issuer, accountName, secret });
        const qrImageUrl = buildTwoFactorQrImageUrl(otpauthUri);
        await logActivityEvent({
            userId,
            category: 'security',
            action: forceRegenerate ? 'two_factor_setup_regenerated' : 'two_factor_setup_started',
            status: 'info',
            req,
            metadata: {
                accountName,
                expiresAt: pendingExpiresAt,
            },
        });

        return res.json({
            ...getTwoFactorPublicStatus(nextRecord),
            secret,
            otpauthUri,
            qrImageUrl,
            issuer,
            accountName,
            expiresAt: pendingExpiresAt,
            periodSeconds: TOTP_STEP_SECONDS,
            digits: 6,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/2fa/enable', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const code = normalizeOtpCode(req.body?.code);
        if (!/^\d{6}$/.test(code)) {
            return res.status(400).json({ error: 'Enter a valid 6-digit authenticator code.' });
        }

        const record = await prisma.userTwoFactor.findUnique({
            where: { userId },
        });
        if (!record?.pendingSecretEncrypted || !record?.pendingExpiresAt) {
            return res.status(400).json({ error: '2FA setup is not initialized. Start setup first.' });
        }
        if (record.pendingExpiresAt < new Date()) {
            return res.status(400).json({ error: '2FA setup expired. Start setup again.' });
        }

        const pendingSecret = decryptTwoFactorSecret(record.pendingSecretEncrypted);
        // Setup phase is authenticated and one-time; allow wider skew for user devices with bad clock sync.
        const verification = verifyTotpCode(pendingSecret, code, { windowSteps: 10 });
        if (!verification.valid) {
            const expectedNow = generateTotpCode(pendingSecret);
            const expectedNext = generateTotpCode(pendingSecret, Date.now() + (TOTP_STEP_SECONDS * 1000));
            if (process.env.NODE_ENV !== 'production') {
                console.warn(
                    `[2fa/setup] invalid code user=${userId} code=${code} expectedNow=${expectedNow} expectedNext=${expectedNext} at=${new Date().toISOString()}`
                );
            }
            return res.status(400).json({
                error: 'Invalid authenticator code. If you used Regenerate/Start setup again, your old app secret may now be invalid. Re-add the authenticator entry using the latest shown secret.',
            });
        }

        const recoveryCodes = generateRecoveryCodes(8);
        const recoveryHashes = hashRecoveryCodes(recoveryCodes);

        const updated = await prisma.userTwoFactor.update({
            where: { userId },
            data: {
                isEnabled: true,
                secretEncrypted: encryptTwoFactorSecret(pendingSecret),
                recoveryCodesHashJson: JSON.stringify(recoveryHashes),
                pendingSecretEncrypted: null,
                pendingExpiresAt: null,
                enabledAt: new Date(),
            },
        });
        await logActivityEvent({
            userId,
            category: 'security',
            action: 'two_factor_enabled',
            status: 'success',
            req,
            metadata: {
                recoveryCodesCount: recoveryCodes.length,
            },
        });

        return res.json({
            ...getTwoFactorPublicStatus(updated),
            recoveryCodes,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/2fa/recovery/regenerate', auth, requireStepUp('recovery_settings_change'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const record = await prisma.userTwoFactor.findUnique({
            where: { userId },
        });
        if (!record?.isEnabled || !record?.secretEncrypted) {
            return res.status(400).json({ error: '2FA is not enabled.' });
        }

        const verification = verifyTwoFactorInput(record, {
            code: req.body?.code,
            recoveryCode: req.body?.recoveryCode,
        });
        if (!verification.valid) {
            return res.status(400).json({ error: verification.error || 'Invalid verification code.' });
        }

        const recoveryCodes = generateRecoveryCodes(8);
        const recoveryHashes = hashRecoveryCodes(recoveryCodes);

        const updated = await prisma.userTwoFactor.update({
            where: { userId },
            data: {
                recoveryCodesHashJson: JSON.stringify(recoveryHashes),
            },
        });
        await logActivityEvent({
            userId,
            category: 'security',
            action: 'two_factor_recovery_codes_regenerated',
            status: 'info',
            req,
            metadata: {
                recoveryCodesCount: recoveryCodes.length,
            },
        });
        await logActivityEvent({
            userId,
            category: 'recovery',
            action: 'recovery_settings_changed',
            status: 'info',
            targetType: 'recovery',
            targetLabel: 'Recovery codes',
            req,
            metadata: {
                changeType: 'two_factor_recovery_codes_regenerated',
                recoveryCodesCount: recoveryCodes.length,
            },
        });

        return res.json({
            ...getTwoFactorPublicStatus(updated),
            recoveryCodes,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/2fa/disable', auth, requireStepUp('disable_mfa'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const record = await prisma.userTwoFactor.findUnique({
            where: { userId },
        });
        if (!record?.isEnabled || !record?.secretEncrypted) {
            return res.status(400).json({ error: '2FA is already disabled.' });
        }

        const verification = verifyTwoFactorInput(record, {
            code: req.body?.code,
            recoveryCode: req.body?.recoveryCode,
        });
        if (!verification.valid) {
            return res.status(400).json({ error: verification.error || 'Invalid verification code.' });
        }

        const updated = await prisma.userTwoFactor.update({
            where: { userId },
            data: {
                isEnabled: false,
                secretEncrypted: null,
                recoveryCodesHashJson: null,
                pendingSecretEncrypted: null,
                pendingExpiresAt: null,
                enabledAt: null,
            },
        });

        await prisma.loginTwoFactorChallenge.deleteMany({
            where: { userId },
        });
        await logActivityEvent({
            userId,
            category: 'security',
            action: 'two_factor_disabled',
            status: 'warning',
            req,
        });

        return res.json(getTwoFactorPublicStatus(updated));
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/account-deletion/cancel', async (req, res) => {
    try {
        const { email, recoverySecret } = req.body || {};
        if (typeof email !== 'string' || typeof recoverySecret !== 'string') {
            return res.status(400).json({ error: 'Email and recovery secret are required.' });
        }

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
            return res.status(400).json({ error: 'Email and recovery secret are required.' });
        }

        const user = await findUserByNormalizedEmail(normalizedEmail, { kdfMaterial: true, keyEnvelope: true });
        if (!user) {
            return res.status(400).json({ error: 'Invalid recovery credentials' });
        }

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            await prisma.user.delete({ where: { id: user.id } }).catch(() => null);
            return res.status(403).json({ error: 'Account permanently deleted after waiting window.' });
        }
        if (!deletionState.pending) {
            return res.status(400).json({ error: 'No pending account deletion request found.' });
        }

        const verification = await validateRecoveryCredential(user, recoverySecret);
        if (!verification.valid) {
            await createRecoveryAuditLog(user.id, 'account_deletion_cancel_failed', req);
            await logActivityEvent({
                userId: user.id,
                category: 'security',
                action: 'account_deletion_cancel_failed',
                status: 'failed',
                req,
            });
            return res.status(400).json({ error: 'Invalid recovery credentials' });
        }

        const removed = await prisma.notification.deleteMany({
            where: {
                userId: user.id,
                type: ACCOUNT_DELETION_NOTIFICATION_TYPE,
            },
        });

        await createRecoveryAuditLog(user.id, 'account_deletion_cancel_success', req);
        await logActivityEvent({
            userId: user.id,
            category: 'security',
            action: 'account_deletion_cancelled',
            status: 'success',
            targetType: 'account',
            targetLabel: 'Account deletion',
            req,
            metadata: {
                removedRequests: removed.count || 0,
            },
        });

        return res.json({
            ok: true,
            message: 'Account deletion cancelled. You can login again.',
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Recovery step 1: verify recovery key and return recovery-wrap material.
router.post('/recovery/unlock', async (req, res) => {
    try {
        const { email, recoverySecret } = req.body || {};
        if (typeof email !== 'string' || typeof recoverySecret !== 'string') {
            return res.status(400).json({ error: 'Email and recovery secret are required.' });
        }
        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
            return res.status(400).json({ error: 'Email and recovery secret are required.' });
        }

        const user = await findUserByNormalizedEmail(normalizedEmail, { kdfMaterial: true, keyEnvelope: true });

        if (!user) {
            return res.status(400).json({ error: 'Invalid recovery credentials' });
        }

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            await prisma.user.delete({ where: { id: user.id } }).catch(() => null);
            return res.status(403).json({ error: 'Account permanently deleted after waiting window.' });
        }
        if (deletionState.pending) {
            return res.status(403).json({
                error: 'Account deletion is scheduled. Cancel deletion request first, then recover password.',
            });
        }

        const verification = await validateRecoveryCredential(user, recoverySecret);
        if (!verification.valid) {
            await createRecoveryAuditLog(user.id, 'recovery_attempt_failed', req);
            await logActivityEvent({
                userId: user.id,
                category: 'recovery',
                action: 'recovery_unlock_failed',
                status: 'failed',
                req,
            });
            await createRecoverySecurityNotification({
                userId: user.id,
                type: 'recovery_unlock_failed',
                title: 'Recovery attempt failed',
                message: 'A recovery unlock attempt failed. If this was not you, review account security immediately.',
                severity: 'warning',
                recipientEmail: normalizedEmail,
            });
            return res.status(400).json({ error: 'Invalid recovery credentials' });
        }
        const recoveryResetChallenge = await createRecoveryResetChallenge(user.id, req);

        await createRecoveryAuditLog(user.id, 'recovery_attempt_success', req);
        await logActivityEvent({
            userId: user.id,
            category: 'recovery',
            action: 'recovery_unlock_success',
            status: 'success',
            req,
        });
        await createRecoverySecurityNotification({
            userId: user.id,
            type: 'recovery_unlock_started',
            title: 'Recovery started',
            message: 'A recovery flow was started for your account. If this was not you, rotate credentials immediately.',
            severity: 'warning',
            payload: {
                challengeExpiresAt: recoveryResetChallenge.expiresAt,
            },
            recipientEmail: normalizedEmail,
        });
        return res.json({
            message: 'Recovery key verified',
            ...buildAuthPreloginResponse(
                user?.kdfMaterial?.kdfSalt && isBase64(user.kdfMaterial.kdfSalt)
                    ? user.kdfMaterial.kdfSalt
                    : generateAuthSalt(),
                typeof user?.kdfMaterial?.kdfAlgorithm === 'string'
                    ? user.kdfMaterial.kdfAlgorithm
                    : LEGACY_KDF_ALGORITHM,
                AUTH_ARGON2_PROFILE,
                getEnvelopeArgonProfileVersion(user)
            ),
            kdfMaterial: buildKdfMaterialResponse(user.kdfMaterial, user.keyEnvelope),
            recoveryResetChallengeId: recoveryResetChallenge.id,
            recoveryResetChallengeExpiresAt: recoveryResetChallenge.expiresAt,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Recovery step 2: set new password and rotate master-wrap.
router.post('/recovery/reset', async (req, res) => {
    try {
        if (requestContainsRawAccountKey(req.body)) {
            return res.status(400).json({ error: 'Raw account key must never be sent to the server.' });
        }
        const {
            email,
            recoverySecret,
            recoveryResetChallengeId,
            newPassword,
            newVaultKeyWrappedByMaster,
            newMasterWrapNonce,
            nextKdfAlgorithm,
            newRecoveryKey,
        } = req.body;

        if (
            typeof email !== 'string' ||
            typeof recoverySecret !== 'string' ||
            typeof recoveryResetChallengeId !== 'string' ||
            typeof newPassword !== 'string' ||
            typeof newVaultKeyWrappedByMaster !== 'string' ||
            typeof newMasterWrapNonce !== 'string'
        ) {
            return res.status(400).json({ error: 'Missing required recovery reset fields.' });
        }

        if (!isBase64(newVaultKeyWrappedByMaster) || !isBase64(newMasterWrapNonce)) {
            return res.status(400).json({ error: 'Invalid wrapped key format.' });
        }
        const resolvedNextKdfAlgorithm = typeof nextKdfAlgorithm === 'string'
            ? nextKdfAlgorithm.trim()
            : '';
        if (
            resolvedNextKdfAlgorithm
            && resolvedNextKdfAlgorithm !== LEGACY_KDF_ALGORITHM
            && resolvedNextKdfAlgorithm !== DUAL_SECRET_KDF_ALGORITHM
        ) {
            return res.status(400).json({ error: 'Unsupported kdf algorithm for recovery reset.' });
        }
        if (!looksLikeAuthSecret(newPassword)) {
            return res.status(400).json({ error: 'Invalid auth secret format.' });
        }

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
            return res.status(400).json({ error: 'Invalid recovery request' });
        }

        const user = await findUserByNormalizedEmail(normalizedEmail, { kdfMaterial: true, keyEnvelope: true });

        if (!user || !user.kdfMaterial) {
            return res.status(400).json({ error: 'Invalid recovery request' });
        }

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            await prisma.user.delete({ where: { id: user.id } }).catch(() => null);
            return res.status(403).json({ error: 'Account permanently deleted after waiting window.' });
        }
        if (deletionState.pending) {
            return res.status(403).json({
                error: 'Account deletion is scheduled. Cancel deletion request first, then recover password.',
            });
        }

        const verification = await validateRecoveryCredential(user, recoverySecret);
        if (!verification.valid) {
            await createRecoveryAuditLog(user.id, 'recovery_reset_failed', req);
            await logActivityEvent({
                userId: user.id,
                category: 'recovery',
                action: 'recovery_reset_failed',
                status: 'failed',
                req,
            });
            await createRecoverySecurityNotification({
                userId: user.id,
                type: 'recovery_reset_failed',
                title: 'Recovery reset failed',
                message: 'A recovery reset attempt failed. If this was not you, review login and recovery settings.',
                severity: 'warning',
                recipientEmail: normalizedEmail,
            });
            return res.status(400).json({ error: 'Invalid recovery request' });
        }
        const challengeValidation = await consumeRecoveryResetChallenge(
            user.id,
            recoveryResetChallengeId,
            req
        );
        if (!challengeValidation.valid) {
            await createRecoveryAuditLog(user.id, 'recovery_reset_failed', req);
            await logActivityEvent({
                userId: user.id,
                category: 'recovery',
                action: 'recovery_reset_failed',
                status: 'failed',
                req,
                metadata: {
                    reason: challengeValidation.reason || 'invalid_recovery_challenge',
                },
            });
            await createRecoverySecurityNotification({
                userId: user.id,
                type: 'recovery_reset_failed',
                title: 'Recovery reset blocked',
                message: 'A recovery reset was blocked due to an invalid or expired challenge.',
                severity: 'warning',
                payload: {
                    reason: challengeValidation.reason || 'invalid_recovery_challenge',
                },
                recipientEmail: normalizedEmail,
            });
            return res.status(400).json({ error: 'Recovery reset challenge is invalid or expired.' });
        }

        const passwordHash = hashAuthVerifier(newPassword);
        const trimmedNewRecoveryKey = typeof newRecoveryKey === 'string' ? newRecoveryKey.trim() : '';
        const rotatedRecoverySecret = trimmedNewRecoveryKey
            ? await deriveRecoverySecretForEmail(trimmedNewRecoveryKey, normalizedEmail)
            : '';
        const recoveryHash =
            rotatedRecoverySecret
                ? hashRecoveryVerifier(rotatedRecoverySecret)
                : user.recoveryHash;

        const updated = await prisma.$transaction(async (tx) => {
            const updatedUser = await tx.user.update({
                where: { id: user.id },
                data: {
                    passwordHash,
                    recoveryHash,
                },
            });

            const nextWrapVersion = (
                toPositiveVersion(user.keyEnvelope?.wrapVersion, 0)
                || toPositiveVersion(user.kdfMaterial?.keyVersion, 1)
            ) + 1;

            const updatedMaterial = await tx.userKdfMaterial.update({
                where: { userId: user.id },
                data: {
                    vaultKeyWrappedByMaster: newVaultKeyWrappedByMaster,
                    masterWrapNonce: newMasterWrapNonce,
                    kdfAlgorithm: resolvedNextKdfAlgorithm || user.kdfMaterial.kdfAlgorithm || LEGACY_KDF_ALGORITHM,
                    keyVersion: user.kdfMaterial.keyVersion + 1,
                },
            });

            const envelopeData = materialToKeyEnvelopeData(updatedMaterial, {
                kdfVersion: user.keyEnvelope?.kdfVersion || ROOT_KEY_KDF_VERSION,
                argonProfileVersion: user.keyEnvelope?.argonProfileVersion || ROOT_KEY_ARGON_PROFILE_VERSION,
                wrapVersion: nextWrapVersion,
                migrationState: ROOT_KEY_MIGRATION_ACTIVE,
                wrappedRootKeyByUnlock: newVaultKeyWrappedByMaster,
                unlockWrapNonce: newMasterWrapNonce,
                wrappedRootKeyByRecovery: user.keyEnvelope?.wrappedRootKeyByRecovery
                    || user.kdfMaterial.vaultKeyWrappedByRecovery,
                recoveryWrapNonce: user.keyEnvelope?.recoveryWrapNonce
                    || user.kdfMaterial.recoveryWrapNonce,
            });
            const updatedKeyEnvelope = await tx.userKeyEnvelope.upsert({
                where: { userId: user.id },
                create: {
                    userId: user.id,
                    ...envelopeData,
                },
                update: {
                    ...envelopeData,
                },
            });

            return { updatedUser, updatedMaterial, updatedKeyEnvelope };
        });

        await createRecoveryAuditLog(user.id, 'recovery_reset_success', req);
        await logActivityEvent({
            userId: user.id,
            category: 'recovery',
            action: 'recovery_reset_success',
            status: 'success',
            req,
            metadata: {
                rotatedRecoveryKey: typeof newRecoveryKey === 'string' && newRecoveryKey.trim().length > 0,
                keyVersion: updated.updatedMaterial.keyVersion,
                wrapVersion: updated.updatedKeyEnvelope.wrapVersion,
            },
        });
        await createRecoverySecurityNotification({
            userId: user.id,
            type: 'recovery_reset_completed',
            title: 'Recovery completed',
            message: 'Your master passphrase was reset through recovery. If you did not perform this action, secure your account now.',
            severity: 'critical',
            payload: {
                keyVersion: updated.updatedMaterial.keyVersion,
                wrapVersion: updated.updatedKeyEnvelope.wrapVersion,
            },
            recipientEmail: normalizedEmail,
        });

        return res.json({
            message: 'Master password reset successful',
            kdfMaterial: buildKdfMaterialResponse(updated.updatedMaterial, updated.updatedKeyEnvelope),
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Recovery safety: allow authenticated user to cancel active recovery-reset challenges.
router.post('/recovery/cancel-active', auth, requireStepUp('recovery_settings_change'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const currentUser = await prisma.user.findUnique({
            where: { id: userId },
            select: { emailEncrypted: true },
        });
        const recipientEmail = currentUser?.emailEncrypted
            ? normalizeEmail(decryptEmail(currentUser.emailEncrypted))
            : '';
        const safeChallengeId = typeof req.body?.recoveryResetChallengeId === 'string'
            ? req.body.recoveryResetChallengeId.trim()
            : '';
        const now = new Date();
        const updateWhere = {
            userId,
            purpose: 'recovery_reset',
            consumedAt: null,
            expiresAt: { gt: now },
            ...(safeChallengeId ? { id: safeChallengeId } : {}),
        };

        const cancelled = await prisma.loginTwoFactorChallenge.updateMany({
            where: updateWhere,
            data: { consumedAt: now },
        });

        if (cancelled.count > 0) {
            await createRecoveryAuditLog(userId, 'recovery_reset_cancelled', req);
            await logActivityEvent({
                userId,
                category: 'recovery',
                action: 'recovery_reset_cancelled',
                status: 'warning',
                targetType: 'recovery',
                targetLabel: 'Recovery reset challenge',
                req,
                metadata: {
                    cancelledChallenges: cancelled.count,
                    scope: safeChallengeId ? 'single' : 'all',
                },
            });
            await logActivityEvent({
                userId,
                category: 'recovery',
                action: 'recovery_settings_changed',
                status: 'warning',
                targetType: 'recovery',
                targetLabel: 'Recovery reset challenge',
                req,
                metadata: {
                    changeType: 'recovery_reset_cancelled',
                    cancelledChallenges: cancelled.count,
                    scope: safeChallengeId ? 'single' : 'all',
                },
            });
            await createRecoverySecurityNotification({
                userId,
                type: 'recovery_reset_cancelled',
                title: 'Recovery request cancelled',
                message: 'An active recovery request was cancelled from your authenticated settings session.',
                severity: 'info',
                payload: {
                    cancelledChallenges: cancelled.count,
                    scope: safeChallengeId ? 'single' : 'all',
                },
                recipientEmail,
            });
        }

        return res.json({
            ok: true,
            cancelledChallenges: cancelled.count,
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Authenticated master-key rotation from Settings page.
router.post('/master-key/rotate', auth, requireStepUp('rotate_master_key'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const {
            currentPassword,
            newPassword,
            newVaultKeyWrappedByMaster,
            newMasterWrapNonce,
        } = req.body || {};

        if (
            typeof currentPassword !== 'string'
            || typeof newPassword !== 'string'
            || typeof newVaultKeyWrappedByMaster !== 'string'
            || typeof newMasterWrapNonce !== 'string'
        ) {
            return res.status(400).json({ error: 'Missing required rotation fields.' });
        }

        if (!looksLikeAuthSecret(currentPassword) || !looksLikeAuthSecret(newPassword)) {
            return res.status(400).json({ error: 'Invalid auth secret format.' });
        }

        if (currentPassword === newPassword) {
            return res.status(400).json({ error: 'New master key must be different from current key.' });
        }

        if (!isBase64(newVaultKeyWrappedByMaster) || !isBase64(newMasterWrapNonce)) {
            return res.status(400).json({ error: 'Invalid wrapped key format.' });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { kdfMaterial: true, keyEnvelope: true },
        });

        if (!user || !user.kdfMaterial) {
            return res.status(400).json({ error: 'Account vault profile is missing. Please reset account.' });
        }

        const isCurrentMatch = await verifyAuthVerifier(currentPassword, user.passwordHash);
        if (!isCurrentMatch) {
            await logActivityEvent({
                userId,
                category: 'security',
                action: 'master_key_rotate_failed',
                status: 'failed',
                targetType: 'account',
                targetLabel: 'Master key rotation',
                req,
                metadata: {
                    reason: 'invalid_current_key',
                },
            });
            return res.status(400).json({ error: 'Current key is invalid.' });
        }

        const updated = await prisma.$transaction(async (tx) => {
            const updatedUser = await tx.user.update({
                where: { id: userId },
                data: {
                    passwordHash: hashAuthVerifier(newPassword),
                },
            });

            const nextWrapVersion = (
                toPositiveVersion(user.keyEnvelope?.wrapVersion, 0)
                || toPositiveVersion(user.kdfMaterial?.keyVersion, 1)
            ) + 1;

            const updatedMaterial = await tx.userKdfMaterial.update({
                where: { userId },
                data: {
                    vaultKeyWrappedByMaster: newVaultKeyWrappedByMaster,
                    masterWrapNonce: newMasterWrapNonce,
                    keyVersion: user.kdfMaterial.keyVersion + 1,
                },
            });

            const envelopeData = materialToKeyEnvelopeData(updatedMaterial, {
                kdfVersion: user.keyEnvelope?.kdfVersion || ROOT_KEY_KDF_VERSION,
                argonProfileVersion: user.keyEnvelope?.argonProfileVersion || ROOT_KEY_ARGON_PROFILE_VERSION,
                wrapVersion: nextWrapVersion,
                migrationState: ROOT_KEY_MIGRATION_ACTIVE,
                wrappedRootKeyByUnlock: newVaultKeyWrappedByMaster,
                unlockWrapNonce: newMasterWrapNonce,
                wrappedRootKeyByRecovery: user.keyEnvelope?.wrappedRootKeyByRecovery
                    || user.kdfMaterial.vaultKeyWrappedByRecovery,
                recoveryWrapNonce: user.keyEnvelope?.recoveryWrapNonce
                    || user.kdfMaterial.recoveryWrapNonce,
            });
            const updatedKeyEnvelope = await tx.userKeyEnvelope.upsert({
                where: { userId },
                create: {
                    userId,
                    ...envelopeData,
                },
                update: {
                    ...envelopeData,
                },
            });

            return { updatedUser, updatedMaterial, updatedKeyEnvelope };
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'master_key_rotated',
            status: 'success',
            targetType: 'account',
            targetLabel: 'Master key rotation',
            req,
            metadata: {
                keyVersion: updated.updatedMaterial.keyVersion,
                wrapVersion: updated.updatedKeyEnvelope.wrapVersion,
            },
        });

        return res.json({
            message: 'Master key rotated successfully',
            kdfMaterial: buildKdfMaterialResponse(updated.updatedMaterial, updated.updatedKeyEnvelope),
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Authenticated vault root-key rollover (re-wrap all item envelopes with a fresh root key).
router.post('/vault-root-key/rotate', auth, requireStepUp('rotate_vault_root_key'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const {
            currentPassword,
            newVaultKeyWrappedByMaster,
            newMasterWrapNonce,
            newVaultKeyWrappedByRecovery,
            newRecoveryWrapNonce,
            vaultItemEnvelopeUpdates,
        } = req.body || {};

        if (
            typeof currentPassword !== 'string'
            || typeof newVaultKeyWrappedByMaster !== 'string'
            || typeof newMasterWrapNonce !== 'string'
            || typeof newVaultKeyWrappedByRecovery !== 'string'
            || typeof newRecoveryWrapNonce !== 'string'
        ) {
            return res.status(400).json({ error: 'Missing required vault root key rotation fields.' });
        }
        if (!looksLikeAuthSecret(currentPassword)) {
            return res.status(400).json({ error: 'Invalid auth secret format.' });
        }
        if (
            !isBase64(newVaultKeyWrappedByMaster)
            || !isBase64(newMasterWrapNonce)
            || !isBase64(newVaultKeyWrappedByRecovery)
            || !isBase64(newRecoveryWrapNonce)
        ) {
            return res.status(400).json({ error: 'Invalid wrapped key format.' });
        }

        const parsedEnvelopeUpdates = parseVaultRootRotationEnvelopeUpdates(vaultItemEnvelopeUpdates);
        if (parsedEnvelopeUpdates.error || !parsedEnvelopeUpdates.updates) {
            return res.status(400).json({ error: parsedEnvelopeUpdates.error || 'Invalid vault item envelope updates.' });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { kdfMaterial: true, keyEnvelope: true },
        });
        if (!user || !user.kdfMaterial) {
            return res.status(400).json({ error: 'Account vault profile is missing. Please reset account.' });
        }

        const isCurrentMatch = await verifyAuthVerifier(currentPassword, user.passwordHash);
        if (!isCurrentMatch) {
            await logActivityEvent({
                userId,
                category: 'security',
                action: 'vault_root_key_rotate_failed',
                status: 'failed',
                targetType: 'account',
                targetLabel: 'Vault root key rotation',
                req,
                metadata: {
                    reason: 'invalid_current_key',
                },
            });
            return res.status(400).json({ error: 'Current key is invalid.' });
        }
        if (isBcryptHash(user.passwordHash)) {
            await upgradeUserVerifierHash(userId, 'passwordHash', hashAuthVerifier(currentPassword));
        }

        const vaultItems = await prisma.vaultPassword.findMany({
            where: { userId },
            select: {
                id: true,
                deletedAt: true,
                itemKeyEnvelope: {
                    select: {
                        itemEncVersion: true,
                    },
                },
            },
        });
        const legacyItemIds = vaultItems
            .filter((item) => !item.itemKeyEnvelope)
            .map((item) => item.id);
        if (legacyItemIds.length > 0) {
            return res.status(400).json({
                error: 'Vault root key rotation requires envelope migration for all items first.',
                legacyItemCount: legacyItemIds.length,
            });
        }

        const expectedItemIds = new Set(vaultItems.map((item) => item.id));
        if (expectedItemIds.size !== parsedEnvelopeUpdates.updates.length) {
            return res.status(400).json({
                error: 'Vault root key rotation payload must include all vault item envelopes.',
                expectedCount: expectedItemIds.size,
                providedCount: parsedEnvelopeUpdates.updates.length,
            });
        }
        for (const update of parsedEnvelopeUpdates.updates) {
            if (!expectedItemIds.has(update.vaultItemId)) {
                return res.status(400).json({
                    error: `Vault item envelope update contains unknown item id: ${update.vaultItemId}`,
                });
            }
        }

        const includesDeletedItems = vaultItems.some((item) => Boolean(item.deletedAt));

        const updated = await prisma.$transaction(async (tx) => {
            const nextWrapVersion = (
                toPositiveVersion(user.keyEnvelope?.wrapVersion, 0)
                || toPositiveVersion(user.kdfMaterial?.keyVersion, 1)
            ) + 1;

            for (const update of parsedEnvelopeUpdates.updates) {
                await tx.vaultItemKeyEnvelope.update({
                    where: { vaultItemId: update.vaultItemId },
                    data: {
                        wrappedItemKey: update.wrappedItemKey,
                        itemKeyWrapNonce: update.itemKeyWrapNonce,
                        itemEncVersion: toPositiveVersion(update.itemEncVersion, 1),
                    },
                });
            }

            const updatedMaterial = await tx.userKdfMaterial.update({
                where: { userId },
                data: {
                    vaultKeyWrappedByMaster: newVaultKeyWrappedByMaster,
                    masterWrapNonce: newMasterWrapNonce,
                    vaultKeyWrappedByRecovery: newVaultKeyWrappedByRecovery,
                    recoveryWrapNonce: newRecoveryWrapNonce,
                    keyVersion: user.kdfMaterial.keyVersion + 1,
                },
            });

            const envelopeData = materialToKeyEnvelopeData(updatedMaterial, {
                kdfVersion: user.keyEnvelope?.kdfVersion || ROOT_KEY_KDF_VERSION,
                argonProfileVersion: user.keyEnvelope?.argonProfileVersion || ROOT_KEY_ARGON_PROFILE_VERSION,
                wrapVersion: nextWrapVersion,
                migrationState: ROOT_KEY_MIGRATION_ACTIVE,
                wrappedRootKeyByUnlock: newVaultKeyWrappedByMaster,
                unlockWrapNonce: newMasterWrapNonce,
                wrappedRootKeyByRecovery: newVaultKeyWrappedByRecovery,
                recoveryWrapNonce: newRecoveryWrapNonce,
            });
            const updatedKeyEnvelope = await tx.userKeyEnvelope.upsert({
                where: { userId },
                create: {
                    userId,
                    ...envelopeData,
                },
                update: {
                    ...envelopeData,
                },
            });

            return { updatedMaterial, updatedKeyEnvelope };
        });

        await logActivityEvent({
            userId,
            category: 'security',
            action: 'vault_root_key_rotated',
            status: 'success',
            targetType: 'account',
            targetLabel: 'Vault root key rotation',
            req,
            metadata: {
                rotatedItemCount: parsedEnvelopeUpdates.updates.length,
                includesDeletedItems,
                keyVersion: updated.updatedMaterial.keyVersion,
                wrapVersion: updated.updatedKeyEnvelope.wrapVersion,
            },
        });

        return res.json({
            message: 'Vault root key rotated successfully.',
            rotatedItemCount: parsedEnvelopeUpdates.updates.length,
            kdfMaterial: buildKdfMaterialResponse(updated.updatedMaterial, updated.updatedKeyEnvelope),
        });
    } catch (err) {
        console.error(err.message);
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;


