const { logFailure } = require('../lib/secretSecurity');
const crypto = require('node:crypto');
const { channel } = require('node:diagnostics_channel');
const express = require('express');
const prisma = require('../prisma/client');
const { usesPostgresql } = require('../prisma/storeSql');
const { isDeepStrictEqual } = require('node:util');
const { parsePersonalItemEnvelope } = require('../lib/vaultProfileContract.mjs');
const {
    VaultCryptographicConflict, checkExpectedCryptographicState, getLegacyRecoveryProfile, historicalArgonProfile,
    assertKdfUpgradeReadback, isFixedBase64, isSupportedArgonProfile, lockAccountCryptography, nextRootWrapProfile, parseRootWrapProfile,
    readRootWrapProfiles, sameArgonProfile,
} = require('../lib/vaultRootProfiles');
const { AccountIdentityConflict, createAccount, findAccountByEmail } = require('../lib/accountIdentity');
const auth = require('../middleware/auth');
const { requireStepUp, storeStepUpGrant, evaluateStepUpGrant } = require('../middleware/stepUp');
const { ADMIN_STEP_UP_ACTIONS } = require('../admin/adminStepUp');
const { logActivityEvent, persistActivityEvent, emitOutOfBandSecurityAlert } = require('../lib/activityLogger');
const { toPositiveInt } = require('../lib/attemptLimiter');
const { getAuthThrottle } = require('../lib/authThrottle');
const {
    normalizeEmail,
    isValidEmailAddress,
    decryptEmail,
    getClientIp,
    isSecureRequest,
    isBase64,
    validateKdfMaterial,
} = require('../lib/security');
const {
    ACCOUNT_DELETION_NOTIFICATION_TYPE,
    getAccountDeletionState,
    getAccountDeletionStateFromNotification,
    getLatestAccountDeletionNotification,
} = require('../lib/accountDeletion');
const {
    TOTP_STEP_SECONDS,
    TWO_FACTOR_SETUP_TTL_MS,
    TWO_FACTOR_LOGIN_CHALLENGE_TTL_MS,
    normalizeOtpCode,
    normalizeRecoveryCode,
    generateBase32Secret,
    verifyTotpCode,
    createOtpAuthUri,
    encryptTwoFactorSecret,
    decryptTwoFactorSecret,
    generateRecoveryCodes,
    parseRecoveryHashes,
} = require('../lib/twoFactor');
const { createUserNotification } = require('../lib/notifications');
const {
    hashAuthVerifier,
    verifyAuthVerifier,
    hashRecoveryVerifier,
    recoveryHashing,
    hashRecoveryCodes,
    consumeRecoveryCode,
    respondToSecretHashBusy,
} = require('../lib/secretHashWorker');
const { isBcryptHash, verifierNeedsUpgrade } = require('../lib/secretHash');
const {
    CSRF_COOKIE_NAME,
    revokeCredentialSessions,
    revokeActiveSessions,
    createSessionToken,
    createCsrfToken,
    hashSessionToken,
    hashClientMetadata,
    setAuthCookies,
    clearAuthCookies,
    getCookieSameSite,
} = require('../lib/session');

const router = express.Router();
const recoveryTiming = channel('zerokey.recovery.timing');

async function timedRecoveryPhase(phase, run) {
    if (!recoveryTiming.hasSubscribers) return run();
    const start = performance.now();
    try {
        return await run();
    } finally {
        recoveryTiming.publish({ phase, milliseconds: performance.now() - start });
    }
}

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
const LEGACY_KDF_ALGORITHM = 'argon2id';
const DUAL_SECRET_KDF_ALGORITHM = 'argon2id+account-key';
const STEP_UP_CHALLENGE_TTL_MS = toPositiveInt(process.env.STEP_UP_CHALLENGE_TTL_MS, 5 * 60 * 1000);
const ROOT_KEY_KDF_VERSION = 2;
const INDEPENDENT_ROOT_WRAP_VERSION = 3;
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
const DEVICE_KEY_ALGORITHM = 'ecdsa-p256-sha256';
const DEVICE_PUBLIC_KEY_MIN_BYTES = 70;
const DEVICE_PUBLIC_KEY_MAX_BYTES = 512;
const DEVICE_PUBLIC_KEY_ID_MAX_LENGTH = 128;
const MAX_VAULT_ROOT_ROTATION_ITEMS = 20000;


class AuthStateChangedError extends Error {}
class LegacyVaultItemError extends Error {}

function looksLikeAuthSecret(value) {
    return typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value);
}

function looksLikeRecoverySecret(value) {
    return typeof value === 'string' && /^[A-Za-z0-9+/]{43}=$/.test(value);
}

function generateAuthSalt() {
    return crypto.randomBytes(AUTH_SALT_LENGTH_BYTES).toString('base64');
}

async function resolveRecoverySecret(recoverySecret) {
    const safeRecoverySecret = typeof recoverySecret === 'string' ? recoverySecret.trim() : '';
    if (!looksLikeRecoverySecret(safeRecoverySecret)) {
        return '';
    }
    return safeRecoverySecret;
}

async function upgradeUserVerifierHash(userId, field, existingHash, hashJob) {
    try {
        const nextHash = await hashJob;
        const result = await prisma.user.updateMany({
            where: { id: userId, [field]: existingHash },
            data: { [field]: nextHash },
        });
        return result.count === 1;
    } catch {
        // A verified credential remains usable when its optional migration cannot finish.
        return false;
    }
}

async function validateRecoveryCredential(user, recoverySecret, { upgrade = true } = {}) {
    const resolvedRecoverySecret = await resolveRecoverySecret(recoverySecret);
    if (!resolvedRecoverySecret) {
        return {
            valid: false,
            resolvedRecoverySecret: '',
        };
    }

    const secretMatch = await recoveryHashing.verifyRecoveryVerifier(resolvedRecoverySecret, user.recoveryHash);
    if (!secretMatch) {
        return {
            valid: false,
            resolvedRecoverySecret: '',
        };
    }

    let verifiedRecoveryHash = user.recoveryHash;
    if (upgrade && isBcryptHash(user.recoveryHash)) {
        // Only our successful conditional migration may replace the verified snapshot.
        const migration = recoveryHashing.hashRecoveryVerifier(resolvedRecoverySecret);
        if (await upgradeUserVerifierHash(user.id, 'recoveryHash', user.recoveryHash, migration)) {
            verifiedRecoveryHash = await migration;
        }
    }

    return {
        valid: true,
        verifiedRecoveryHash,
        resolvedRecoverySecret,
    };
}

function emailThrottleSubject(email) {
    return typeof email === 'string' && email.length <= 320 ? normalizeEmail(email) || 'unknown' : 'unknown';
}

function sourceThrottleSubject(req) {
    return String(getClientIp(req) || 'unknown').replace(/^::ffff:/i, '');
}

function buildRateLimitPayload(retryAfterMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    return {
        error: `Too many failed attempts. Try again in ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
    };
}

async function findUserByNormalizedEmail(normalizedEmail, include) {
    return findAccountByEmail(prisma, normalizedEmail, include);
}

function sendRateLimited(res, retryAfterMs) {
    const payload = buildRateLimitPayload(retryAfterMs);
    res.setHeader('Retry-After', String(payload.retryAfterSeconds));
    return res.status(429).json(payload);
}

// Account scopes are independent from IP budgets and challenge IDs.
async function guardAuthAttempt(res, scope, subject) {
    const attempt = await getAuthThrottle().reserve(scope, subject);
    if (!attempt.allowed) {
        sendRateLimited(res, attempt.retryAfterMs);
        return false;
    }
    const json = res.json.bind(res);
    const deadline = Date.now() + attempt.retryAfterMs;
    res.json = (body) => {
        if (res.statusCode < 300) {
            const reset = attempt.success();
            if (reset && typeof reset.then === 'function') {
                return reset.then(() => json(body), () => {
                    console.warn('[auth] Could not clear an authentication cooldown.');
                    return json(body);
                });
            }
        } else if (res.statusCode < 500 && attempt.retryAfterMs && deadline > Date.now()) {
            const limit = buildRateLimitPayload(deadline - Date.now());
            res.setHeader('Retry-After', String(limit.retryAfterSeconds));
            return json({ ...body, ...limit });
        }
        return json(body);
    };
    return true;
}

const sourceLimitedAuthPaths = new Set([
    '/prelogin', '/login', '/login/2fa-verify', '/passkeys/login/options', '/passkeys/login/verify',
    '/step-up/challenge', '/step-up/verify', '/passkeys/assertion/verify', '/argon2/calibrate',
    '/register', '/2fa/setup', '/2fa/enable', '/2fa/disable', '/2fa/recovery/regenerate',
    '/kdf/profile/upgrade', '/verifier/upgrade', '/master-key/rotate', '/vault-root-key/rotate',
    '/account-deletion/cancel', '/recovery/unlock', '/recovery/reset',
]);
router.use(async (req, res, next) => {
    const route = req.path.toLowerCase().replace(/\/+$/, '');
    if (req.method !== 'POST' || !sourceLimitedAuthPaths.has(route)) return next();
    try {
        const recovery = route.startsWith('/recovery/') || route === '/account-deletion/cancel';
        const source = await getAuthThrottle().reserve(recovery ? 'source-recovery' : 'source-auth', sourceThrottleSubject(req), Date.now(), {
            maxAttempts: toPositiveInt(process.env.AUTH_SOURCE_MAX_ATTEMPTS, 80),
            baseMs: 60_000, maxMs: 60_000, forgetMs: 60_000, fixedWindow: true,
        });
        if (!source.allowed) return sendRateLimited(res, source.retryAfterMs);
        return next();
    } catch {
        // A durable limiter outage must not turn authentication into unlimited attempts.
        return res.status(503).json({
            code: 'AUTH_THROTTLE_UNAVAILABLE',
            error: 'Authentication is temporarily unavailable. Please try again.',
        });
    }
});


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

function materialKdfVersion(material, envelope) {
    // Independent wraps are authoritative even when the migration row is missing or older.
    return material.masterWrapProfile != null ? INDEPENDENT_ROOT_WRAP_VERSION
        : toPositiveVersion(envelope?.kdfVersion, ROOT_KEY_KDF_VERSION);
}

function materialToKeyEnvelopeData(material, options = {}) {
    if (!material) return null;
    const wrapVersion = toPositiveVersion(
        options.wrapVersion ?? material.keyVersion ?? 1,
        1
    );

    return {
        kdfVersion: materialKdfVersion(material, options),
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

async function ensureUserKeyEnvelopeFromMaterial(tx, userId, material) {
    const envelopeData = materialToKeyEnvelopeData(material);
    return tx.userKeyEnvelope.create({ data: { userId, ...envelopeData } });
}

function buildKdfMaterialResponse(material, keyEnvelope = null) {
    if (!material) return null;

    const fallbackEnvelope = materialToKeyEnvelopeData(material);
    const resolvedEnvelope = keyEnvelope || fallbackEnvelope;

    const profiles = readRootWrapProfiles(material);
    const source = profiles.masterWrapProfile ? fallbackEnvelope : resolvedEnvelope;
    const wrappedByUnlock = source.wrappedRootKeyByUnlock || material.vaultKeyWrappedByMaster;
    const unlockNonce = source.unlockWrapNonce || material.masterWrapNonce;
    const wrappedByRecovery = source.wrappedRootKeyByRecovery || material.vaultKeyWrappedByRecovery;
    const recoveryNonce = source.recoveryWrapNonce || material.recoveryWrapNonce;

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
        kdfVersion: materialKdfVersion(material, resolvedEnvelope),
        argonProfileVersion: toPositiveVersion(resolvedEnvelope?.argonProfileVersion, ROOT_KEY_ARGON_PROFILE_VERSION),
        wrapVersion: toPositiveVersion(resolvedEnvelope?.wrapVersion, 1),
        migrationState: resolvedEnvelope?.migrationState || ROOT_KEY_MIGRATION_ACTIVE,
        keyVersion: material.keyVersion,
        rootGeneration: material.rootGeneration,
        ...profiles,
    };
}

// Call only after locking this account. A migration may update either
// record without changing the key version or root generation.
function requireUnchangedVaultProfile(current, previous) {
    if (!current || !isDeepStrictEqual(current.kdfMaterial, previous.kdfMaterial)
        || !isDeepStrictEqual(current.keyEnvelope, previous.keyEnvelope)) {
        throw new VaultCryptographicConflict();
    }
}

async function recheckLockedVaultProfile(tx, previous) {
    const current = await tx.user.findUnique({
        where: { id: previous.id },
        select: { passwordHash: true, recoveryHash: true, kdfMaterial: true, keyEnvelope: true },
    });
    requireUnchangedVaultProfile(current, previous);
    return current;
}

function requirePersistedVaultProfile(saved, envelope, expected, expectedEnvelope) {
    const fields = [
        'kdfAlgorithm', 'kdfSalt', 'argon2MemoryKib', 'argon2Iterations', 'argon2Parallelism',
        'keyVersion', 'rootGeneration', 'vaultKeyWrappedByMaster', 'masterWrapNonce',
        'vaultKeyWrappedByRecovery', 'recoveryWrapNonce', 'masterWrapProfile', 'recoveryWrapProfile',
    ];
    if (!saved || !envelope || fields.some(field => saved[field] !== expected[field])
        || Object.entries(expectedEnvelope).some(([key, value]) => envelope[key] !== value)) {
        throw new Error('Persisted vault profile differs from the expected profile.');
    }
}

function getEnvelopeArgonProfileVersion(user) {
    return toPositiveVersion(
        user?.keyEnvelope?.argonProfileVersion,
        ROOT_KEY_ARGON_PROFILE_VERSION
    );
}

function validateReplacementWrapProfiles(material, body, rotatesRecovery = false) {
    const previous = readRootWrapProfiles(material);
    if (!previous.masterWrapProfile) {
        return body.masterWrapProfile === undefined && body.recoveryWrapProfile === undefined ? {} : null;
    }
    const master = nextRootWrapProfile(body.masterWrapProfile, 'master', previous.masterWrapProfile,
        previous.masterWrapProfile, [material.kdfSalt, previous.masterWrapProfile.salt, previous.recoveryWrapProfile.salt]);
    if (!master || !isFixedBase64(body.newVaultKeyWrappedByMaster, 48)
        || !isFixedBase64(body.newMasterWrapNonce, 12) || body.newMasterWrapNonce === material.masterWrapNonce) return null;
    const data = { masterWrapProfile: JSON.stringify(master) };
    if (!rotatesRecovery) return body.recoveryWrapProfile === undefined ? data : null;

    const recovery = nextRootWrapProfile(body.recoveryWrapProfile, 'recovery', previous.recoveryWrapProfile,
        previous.recoveryWrapProfile, [material.kdfSalt, master.salt, previous.recoveryWrapProfile.salt]);
    if (!recovery || !isFixedBase64(body.newVaultKeyWrappedByRecovery, 48)
        || !isFixedBase64(body.newRecoveryWrapNonce, 12) || body.newRecoveryWrapNonce === material.recoveryWrapNonce) return null;
    return { ...data, recoveryWrapProfile: JSON.stringify(recovery) };
}

function getCurrentWrapArgonProfile(user) {
    return historicalArgonProfile(user.kdfMaterial);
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
    const legacyWrap = user.kdfMaterial.masterWrapProfile == null;
    if (!isSupportedArgonProfile(targetWrapProfile) || (legacyWrap && !getLegacyRecoveryProfile(user.kdfMaterial))) return null;
    if (!versionNeedsUpgrade && !wrapProfileNeedsUpgrade && !legacyWrap) {
        return null;
    }

    return {
        required: true,
        currentArgonProfileVersion: currentProfileVersion,
        targetArgonProfileVersion: versionNeedsUpgrade
            ? ROOT_KEY_TARGET_ARGON_PROFILE_VERSION
            : currentProfileVersion,
        targetWrapProfile,
        reason: legacyWrap ? 'legacy_wrap_format' : versionNeedsUpgrade ? 'argon_profile_version' : 'argon_wrap_profile',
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
    const targetArgonProfileVersion = Math.max(currentArgonProfileVersion, ROOT_KEY_TARGET_ARGON_PROFILE_VERSION);
    const currentWrapProfile = getCurrentWrapArgonProfile(user);
    const targetWrapProfile = buildTargetWrapArgonProfile(user);
    const hint = buildKdfUpgradeHint(user);
    const profileCreatedAt = toIsoOrNull(user?.kdfMaterial?.createdAt)
        || toIsoOrNull(user?.keyEnvelope?.createdAt);
    const profileUpdatedAt = toIsoOrNull(user?.keyEnvelope?.updatedAt)
        || toIsoOrNull(user?.kdfMaterial?.updatedAt);

    return {
        kdfAlgorithm: user.kdfMaterial.kdfAlgorithm || LEGACY_KDF_ALGORITHM,
        kdfVersion: materialKdfVersion(user.kdfMaterial, user.keyEnvelope),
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
        needsUpgrade: Boolean(hint),
        reason: hint?.reason ?? null,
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
        const { itemEncVersion, expectedWrappedItemKey, expectedItemKeyWrapNonce } = value;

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
        if (!parsePersonalItemEnvelope(value, { newWrap: true })
            || !parsePersonalItemEnvelope({ wrappedItemKey: expectedWrappedItemKey, itemKeyWrapNonce: expectedItemKeyWrapNonce, itemEncVersion })
            || wrappedItemKey === expectedWrappedItemKey || itemKeyWrapNonce === expectedItemKeyWrapNonce) {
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
            expectedWrappedItemKey,
            expectedItemKeyWrapNonce,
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

async function createUserSession(tx, userId, device, req, ttlMs) {
    const expiresAt = new Date(Date.now() + ttlMs);
    const sessionToken = createSessionToken();
    const csrfToken = createCsrfToken();
    const session = await tx.userSession.create({
        data: {
            userId,
            deviceId: device?.id || null,
            sessionTokenHash: hashSessionToken(sessionToken),
            csrfTokenHash: hashSessionToken(csrfToken),
            expiresAt,
            ipHash: hashClientMetadata(getClientIp(req)),
            uaHash: hashClientMetadata(getHeaderValue(req, 'user-agent')),
        },
    });

    return { session, cookies: { sessionToken, csrfToken, expiresAt } };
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
        verifierUpgradeRequired: verifierNeedsUpgrade(user.passwordHash),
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

async function touchUserDevice(tx, userId, email, req) {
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

    const existing = await tx.userDevice.findUnique({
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
        const device = await tx.userDevice.update({
            where: { id: existing.id },
            data: updateData,
        });
        return {
            device,
            isNewDevice: false,
        };
    }

    const maxDeviceNumber = await tx.userDevice.aggregate({
        where: { userId },
        _max: { deviceNumber: true },
    });
    const nextDeviceNumber = (maxDeviceNumber._max.deviceNumber || 0) + 1;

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
    const device = await tx.userDevice.create({
        data: createData,
    });
    return {
        device,
        isNewDevice: true,
    };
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
        logFailure('Recovery audit event');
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

async function createLoginTwoFactorChallenge(user, req) {
    await cleanupExpiredTwoFactorChallenges(user.id);
    return withCurrentLoginState(user, tx => tx.loginTwoFactorChallenge.create({
        data: {
            userId: user.id,
            purpose: 'login',
            expiresAt: new Date(Date.now() + TWO_FACTOR_LOGIN_CHALLENGE_TTL_MS),
            ipAddress: getClientIp(req),
            userAgent: getHeaderValue(req, 'user-agent'),
            deviceId: getDeviceIdFromRequest(req),
        },
    }));
}

async function createRecoveryResetChallenge(user, verifiedRecoveryHash, req) {
    const userId = user.id;
    await cleanupExpiredTwoFactorChallenges(userId);
    return prisma.$transaction(async tx => {
        await lockAccountCryptography(tx, userId);
        if ((await getAccountDeletionState(tx, userId)).exists) return null;
        const current = await recheckLockedVaultProfile(tx, user);
        if (current.recoveryHash !== verifiedRecoveryHash) throw new VaultCryptographicConflict();
        return tx.loginTwoFactorChallenge.create({
            data: {
                userId,
                purpose: 'recovery_reset',
                expiresAt: new Date(Date.now() + STEP_UP_CHALLENGE_TTL_MS),
                ipAddress: getClientIp(req),
                userAgent: getHeaderValue(req, 'user-agent'),
                deviceId: getDeviceIdFromRequest(req),
            },
        });
    });
}

async function validateRecoveryResetChallenge(userId, challengeId, req) {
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
    if (challenge.deviceId && challenge.deviceId !== incomingDeviceId) {
        return { valid: false, reason: 'device_mismatch' };
    }

    return { valid: true, reason: null, challengeId: challenge.id };
}

const TWO_FACTOR_MANAGEMENT_ACTIONS = new Set(['two_factor_disable', 'two_factor_regenerate_codes']);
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
    'upgrade_kdf_profile',
    'rotate_vault_root_key',
    'recovery_reset',
    'emergency_approve',
    'share_plaintext_reveal',
    'org_policy_update',
    'org_member_offboard',
    'org_continuity_update',
    'org_session_revoke',
    'org_member_role_update',
    'org_member_status_update',
    'org_member_key_register',
    'org_vault_key_rotate',
    'vault_maintenance',
    'remove_passkey',
    ...TWO_FACTOR_MANAGEMENT_ACTIONS,
    ...Object.values(ADMIN_STEP_UP_ACTIONS),
]);

function normalizeStepUpAction(value) {
    const safe = String(value || '').trim().toLowerCase();
    return STEP_UP_ACTIONS.has(safe) ? safe : '';
}

async function createStepUpChallenge(userId, sessionId, action) {
    const now = new Date();
    return prisma.$transaction(async (tx) => {
        await tx.stepUpChallenge.deleteMany({
            where: {
                sessionId,
                OR: [{ expiresAt: { lte: now } }, { consumedAt: { not: null } }, { action }],
            },
        });
        return tx.stepUpChallenge.create({
            data: {
                userId,
                sessionId,
                action,
                expiresAt: new Date(now.getTime() + STEP_UP_CHALLENGE_TTL_MS),
            },
        });
    });
}

async function withCurrentLoginState(user, complete) {
    return prisma.$transaction(async tx => {
        await lockAccountCryptography(tx, user.id);
        const current = await tx.user.findUnique({
            where: { id: user.id },
            include: { kdfMaterial: true, keyEnvelope: true },
        });
        if (!current?.kdfMaterial || current.passwordHash !== user.passwordHash
            || (await getAccountDeletionState(tx, user.id)).exists
            || current.kdfMaterial.keyVersion !== user.kdfMaterial.keyVersion
            || current.kdfMaterial.rootGeneration !== user.kdfMaterial.rootGeneration) {
            throw new AuthStateChangedError();
        }
        return complete(tx, current);
    });
}

async function completeLoginAndBuildResponse(user, normalizedEmail, req, res, options = {}) {
    const ttlMs = await resolveSessionTtlMs(user.id);
    const { device, isNewDevice, keyEnvelope, session, cookies } = await withCurrentLoginState(user, async (tx, current) => {
        if (options.consumeSecondFactor) await options.consumeSecondFactor(tx);
        const { device, isNewDevice } = await touchUserDevice(tx, user.id, normalizedEmail, req);
        const keyEnvelope = current.keyEnvelope || await ensureUserKeyEnvelopeFromMaterial(tx, user.id, current.kdfMaterial);
        await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
        return { device, isNewDevice, keyEnvelope, ...await createUserSession(tx, user.id, device, req, ttlMs) };
    });
    setAuthCookies(res, req, cookies);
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

async function verifyTwoFactorInput(record, { code, recoveryCode }) {
    const normalizedCode = normalizeOtpCode(code);
    const normalizedRecoveryCode = normalizeRecoveryCode(recoveryCode);

    if (!normalizedCode && !normalizedRecoveryCode) {
        return {
            valid: false,
            reason: 'missing_two_factor_proof',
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
                    reason: 'totp_enrollment_unavailable',
                    error: '2FA is not configured correctly for this account.',
                    method: null,
                    nextRecoveryHashes: null,
                };
            }
            const check = verifyTotpCode(secret, normalizedCode);
            if (check.valid && (record.lastUsedStep == null || check.step > record.lastUsedStep)) {
                return {
                    valid: true,
                    error: null,
                    method: 'totp',
                    step: check.step,
                };
            }
            if (check.valid && !normalizedRecoveryCode) {
                return {
                    valid: false,
                    code: 'TOTP_ALREADY_USED',
                    reason: 'totp_replayed',
                    error: 'This authenticator code was already used. Wait for the next code, or enter one unused 2FA recovery code.',
                };
            }
        }

        if (normalizedRecoveryCode) {
            const recoveryHashes = parseRecoveryHashes(record?.recoveryCodesHashJson);
            const recoveryCheck = await consumeRecoveryCode(normalizedRecoveryCode, recoveryHashes);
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
        if (error?.code === 'SECRET_HASH_BUSY') throw error;
        return {
            valid: false,
            reason: 'two_factor_verification_error',
            error: '2FA verification failed.',
            method: null,
            nextRecoveryHashes: null,
        };
    }

    return {
        valid: false,
        code: 'TWO_FACTOR_CODE_INVALID',
        reason: normalizedRecoveryCode ? 'recovery_code_mismatch' : 'totp_code_mismatch',
        error: normalizedRecoveryCode
            ? 'This recovery code could not be verified. Enter an unused saved recovery code.'
            : 'This code did not match. Check the ZeroKey entry in your authenticator and enter its current code.',
        method: null,
        nextRecoveryHashes: null,
    };
}

async function consumeTwoFactorInput(db, record, verification, changes = {}) {
    const totp = verification.method === 'totp';
    const result = await db.userTwoFactor.updateMany({
        where: {
            userId: record.userId,
            isEnabled: true,
            secretEncrypted: record.secretEncrypted,
            recoveryCodesHashJson: record.recoveryCodesHashJson,
            ...(totp ? { OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: verification.step } }] } : {}),
        },
        data: {
            ...(totp
                ? { lastUsedStep: verification.step }
                : { recoveryCodesHashJson: JSON.stringify(verification.nextRecoveryHashes) }),
            ...changes,
        },
    });
    if (result.count !== 1) throw new AuthStateChangedError();
}

async function consumeAuthChallenge(table, challengeId) {
    const consumedAt = new Date();
    const { count } = await table.updateMany({
        where: { id: challengeId, consumedAt: null, expiresAt: { gt: consumedAt } },
        data: { consumedAt },
    });
    if (count !== 1) throw new AuthStateChangedError();
}

async function applyTwoFactorManagement(req, record, verification, { disable, challengeId }) {
    const { id: userId } = req.user.user;
    const { sessionId } = req.user;
    const recoveryCodes = disable ? [] : generateRecoveryCodes(8);
    const recoveryHashes = disable ? null : JSON.stringify(await hashRecoveryCodes(recoveryCodes));
    const updated = await prisma.$transaction(async (tx) => {
        if (challengeId) await consumeAuthChallenge(tx.stepUpChallenge, challengeId);
        await consumeTwoFactorInput(tx, record, verification, disable ? {
            isEnabled: false,
            secretEncrypted: null,
            lastUsedStep: null,
            recoveryCodesHashJson: null,
            pendingSecretEncrypted: null,
            pendingExpiresAt: null,
            enabledAt: null,
        } : { recoveryCodesHashJson: recoveryHashes });

        if (challengeId) {
            const now = new Date();
            const session = await tx.userSession.updateMany({
                where: { id: sessionId, userId, revokedAt: null, expiresAt: { gt: now } },
                data: { stepUpAt: now, stepUpMethod: verification.method },
            });
            if (session.count !== 1) throw new AuthStateChangedError();
        }
        if (disable) {
            await tx.loginTwoFactorChallenge.deleteMany({ where: { userId, purpose: 'login' } });
            await revokeCredentialSessions(tx, userId, sessionId);
        }
        return tx.userTwoFactor.findUnique({ where: { userId } });
    });

    const action = disable ? 'two_factor_disabled' : 'two_factor_recovery_codes_regenerated';
    const metadata = disable ? undefined : { recoveryCodesCount: recoveryCodes.length };
    await logActivityEvent({ userId, category: 'security', action, status: disable ? 'warning' : 'info', req, metadata });
    if (!disable) {
        await logActivityEvent({
            userId, category: 'recovery', action: 'recovery_settings_changed', status: 'info',
            targetType: 'recovery', targetLabel: 'Recovery codes', req, metadata: { ...metadata, changeType: action },
        });
    }
    return { ...getTwoFactorPublicStatus(updated), ...(!disable && { recoveryCodes }) };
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
        logFailure('Authentication request');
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

        const cooldown = await getAuthThrottle().remaining('password', emailThrottleSubject(email));
        if (cooldown > 0) return sendRateLimited(res, cooldown);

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
        logFailure('Authentication request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.get('/session/status', auth, (_req, res) => {
    res.set('Cache-Control', 'no-store').status(204).end();
});

router.post('/verifier/upgrade', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const { authSecret } = req.body || {};
        if (!looksLikeAuthSecret(authSecret) || requestContainsRawAccountKey(req.body)) {
            return res.status(400).json({ error: 'A derived authentication verifier is required.' });
        }
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
        if (!user) return res.status(401).json({ error: 'Session expired. Please sign in again.' });
        if (!verifierNeedsUpgrade(user.passwordHash)) return res.json({ upgraded: false, current: true });
        if (!await guardAuthAttempt(res, 'verifier-upgrade', userId)) return;
        if (!await verifyAuthVerifier(authSecret, user.passwordHash)) {
            return res.status(400).json({ error: 'Invalid authentication verifier.' });
        }
        const upgraded = await upgradeUserVerifierHash(userId, 'passwordHash', user.passwordHash, hashAuthVerifier(authSecret));
        if (upgraded) return res.json({ upgraded, current: true });
        const latest = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
        return res.json({ upgraded: false, current: Boolean(latest && !verifierNeedsUpgrade(latest.passwordHash)) });
    } catch (error) {
        if (respondToSecretHashBusy(res, error)) return;
        logFailure('Authentication verifier upgrade');
        return res.status(503).json({ error: 'Verifier upgrade is temporarily unavailable.' });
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

        const secure = isSecureRequest(req);
        res.cookie(CSRF_COOKIE_NAME, nextToken, {
            httpOnly: false,
            secure,
            sameSite: getCookieSameSite(),
            path: '/',
            expires: updated.expiresAt,
        });
        return res.json({
            csrfToken: nextToken,
            expiresAt: updated.expiresAt,
        });
    } catch (err) {
        logFailure('Authentication request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/logout', auth, async (req, res) => {
    try {
        clearAuthCookies(res, req);
        const userId = req.user.user.id;
        const count = await prisma.$transaction(async tx => {
            await lockAccountCryptography(tx, userId);
            return revokeActiveSessions(tx, userId, { id: String(req.user.sessionId || '') });
        });
        if (count !== 1) return res.status(401).json({ error: 'Session expired. Please login again.' });
        return res.json({ message: 'Logged out successfully.' });
    } catch (err) {
        if (err instanceof VaultCryptographicConflict) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }
        logFailure('Authentication request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/session/rotate', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        const currentSessionId = String(req.user?.sessionId || '');
        const deviceId = String(req.user.sessionDeviceId || '');
        const ttlMs = await resolveSessionTtlMs(userId);
        const { session, cookies } = await prisma.$transaction(async tx => {
            await lockAccountCryptography(tx, userId);
            const device = await tx.userDevice.findFirst({
                where: { id: deviceId, userId, deviceId: getDeviceIdFromRequest(req) },
                select: { id: true },
            });
            if (!device) throw new AuthStateChangedError();
            const count = await revokeActiveSessions(tx, userId, { id: currentSessionId, deviceId });
            if (count !== 1) throw new AuthStateChangedError();
            return createUserSession(tx, userId, device, req, ttlMs);
        });
        setAuthCookies(res, req, cookies);
        return res.json({
            message: 'Session rotated.',
            session: {
                id: session.id,
                expiresAt: session.expiresAt,
            },
        });
    } catch (err) {
        if (err instanceof AuthStateChangedError || err instanceof VaultCryptographicConflict) {
            return res.status(401).json({ error: 'Session expired. Please sign in again.' });
        }
        logFailure('Authentication request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/kdf/profile/upgrade', auth, requireStepUp('upgrade_kdf_profile'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const {
            currentPassword, newVaultKeyWrappedByMaster, newMasterWrapNonce, expectedKeyVersion, expectedRootGeneration,
            targetArgonProfileVersion, masterWrapProfile,
        } = req.body || {};
        if (!looksLikeAuthSecret(currentPassword) || requestContainsRawAccountKey(req.body)
            || !isFixedBase64(newVaultKeyWrappedByMaster, KEY_LENGTH_BYTES + 16) || !isFixedBase64(newMasterWrapNonce, 12)) {
            return res.status(400).json({ error: 'Invalid KDF upgrade proof or root wrap.' });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: { kdfMaterial: true, keyEnvelope: true },
        });
        if (!user?.kdfMaterial) return res.status(409).json({ error: 'Vault cryptographic profile unavailable.' });
        const { kdfMaterial, keyEnvelope } = user;
        checkExpectedCryptographicState(kdfMaterial, expectedKeyVersion, expectedRootGeneration, true);
        const hint = buildKdfUpgradeHint(user);
        if (!hint || targetArgonProfileVersion !== hint.targetArgonProfileVersion) {
            return res.status(409).json({ error: 'Approved KDF target changed. Reload the vault profile and try again.' });
        }

        const profiles = readRootWrapProfiles(kdfMaterial);
        const recovery = profiles.recoveryWrapProfile ?? getLegacyRecoveryProfile(kdfMaterial);
        if (!recovery || (!profiles.masterWrapProfile && keyEnvelope && (
            keyEnvelope.wrappedRootKeyByRecovery !== kdfMaterial.vaultKeyWrappedByRecovery
            || keyEnvelope.recoveryWrapNonce !== kdfMaterial.recoveryWrapNonce
        ))) {
            return res.status(409).json({ error: 'Recovery wrap consistency could not be verified. The profile was left unchanged.' });
        }
        const master = nextRootWrapProfile(masterWrapProfile, 'master', profiles.masterWrapProfile, hint.targetWrapProfile,
            [kdfMaterial.kdfSalt, recovery.salt, profiles.masterWrapProfile?.salt]);
        if (!master || masterWrapProfile.version !== 1 || newMasterWrapNonce === kdfMaterial.masterWrapNonce) {
            return res.status(400).json({ error: 'Invalid or unapproved master wrap profile.' });
        }
        if (!await guardAuthAttempt(res, 'password', emailThrottleSubject(decryptEmail(user.emailEncrypted)))) return;
        if (!await verifyAuthVerifier(currentPassword, user.passwordHash)) {
            return res.status(400).json({ error: 'Current auth secret is invalid.' });
        }

        const { updatedMaterial, updatedKeyEnvelope } = await prisma.$transaction(async tx => {
            await lockAccountCryptography(tx, userId);
            const current = await tx.user.findUnique({
                where: { id: userId }, include: { kdfMaterial: true, keyEnvelope: true },
            });
            const session = await tx.userSession.findFirst({
                where: { id: req.user.sessionId, userId, revokedAt: null, expiresAt: { gt: new Date() } },
                select: { id: true },
            });
            if (!current?.kdfMaterial || current.passwordHash !== user.passwordHash || !session) {
                throw new VaultCryptographicConflict();
            }
            checkExpectedCryptographicState(current.kdfMaterial, expectedKeyVersion, expectedRootGeneration, true);
            requireUnchangedVaultProfile(current, user);
            const writtenMaterial = await tx.userKdfMaterial.update({
                where: { userId, keyVersion: expectedKeyVersion },
                data: {
                    argon2MemoryKib: master.memoryKib,
                    argon2Iterations: master.iterations,
                    argon2Parallelism: master.parallelism,
                    vaultKeyWrappedByMaster: newVaultKeyWrappedByMaster,
                    masterWrapNonce: newMasterWrapNonce,
                    masterWrapProfile: JSON.stringify(master),
                    recoveryWrapProfile: JSON.stringify(recovery),
                    keyVersion: { increment: 1 },
                },
            });

            const envelopeData = materialToKeyEnvelopeData(writtenMaterial, {
                argonProfileVersion: targetArgonProfileVersion,
                wrapVersion: (current.keyEnvelope?.wrapVersion ?? expectedKeyVersion) + 1,
            });
            await tx.userKeyEnvelope.upsert({
                where: { userId }, create: { userId, ...envelopeData }, update: envelopeData,
            });
            const persisted = await tx.user.findUniqueOrThrow({
                where: { id: userId }, select: { kdfMaterial: true, keyEnvelope: true },
            });
            const { kdfMaterial: updatedMaterial, keyEnvelope: updatedKeyEnvelope } = persisted;
            assertKdfUpgradeReadback(current.kdfMaterial, updatedMaterial, updatedKeyEnvelope, {
                master, recovery, envelopeData,
                masterCiphertext: newVaultKeyWrappedByMaster, masterNonce: newMasterWrapNonce,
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
            metadata: { targetArgonProfileVersion, keyVersion: updatedMaterial.keyVersion, rootGeneration: updatedMaterial.rootGeneration },
        });
        const updated = { kdfMaterial: updatedMaterial, keyEnvelope: updatedKeyEnvelope };
        return res.json({
            upgraded: true,
            kdfMaterial: buildKdfMaterialResponse(updatedMaterial, updatedKeyEnvelope),
            kdfProfileStatus: buildKdfProfileStatus(updated),
        });
    } catch (err) {
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof VaultCryptographicConflict || err?.code === 'P2034') {
            return res.status(409).json({ error: 'Vault cryptographic state changed. Reload before trying again.' });
        }
        logFailure('Authentication request');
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
        logFailure('Authentication request');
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

        const [twoFactor, material] = await Promise.all([
            prisma.userTwoFactor.findUnique({
                where: { userId },
                select: { isEnabled: true },
            }),
            prisma.userKdfMaterial.findUnique({
                where: { userId },
                select: { kdfSalt: true, kdfAlgorithm: true },
            }),
        ]);
        if (TWO_FACTOR_MANAGEMENT_ACTIONS.has(action) && !twoFactor?.isEnabled) {
            return res.status(409).json({ error: '2FA is already disabled.' });
        }
        if (!twoFactor?.isEnabled && (!material?.kdfSalt || !isBase64(material.kdfSalt))) {
            return res.status(409).json({ error: 'Account sign-in profile is unavailable.' });
        }

        const challenge = await createStepUpChallenge(userId, sessionId, action);
        return res.json({
            challengeId: challenge.id,
            action,
            expiresAt: challenge.expiresAt,
            methods: twoFactor?.isEnabled ? ['totp', 'recovery_code'] : ['password'],
            ...(!twoFactor?.isEnabled && {
                passwordProfile: {
                    authSalt: material.kdfSalt,
                    kdfAlgorithm: material.kdfAlgorithm,
                    ...AUTH_ARGON2_PROFILE,
                },
            }),
        });
    } catch (err) {
        logFailure('Authentication request');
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
        if (!challenge || challenge.userId !== userId || challenge.sessionId !== sessionId
            || !normalizeStepUpAction(challenge.action)) {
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
        const manageTwoFactor = TWO_FACTOR_MANAGEMENT_ACTIONS.has(challenge.action);
        if (manageTwoFactor && !record?.isEnabled) {
            return res.status(409).json({ error: '2FA is already disabled.' });
        }
        let verification;
        let passwordHash;
        if (record?.isEnabled) {
            if (!await guardAuthAttempt(res, 'otp-account', userId)) return;
            verification = await verifyTwoFactorInput(record, {
                code: req.body?.code,
                recoveryCode: req.body?.recoveryCode,
            });
            if (!verification.valid) {
                return res.status(400).json({ code: verification.code, error: verification.error || 'Invalid step-up verification code.' });
            }
        } else {
            const user = await prisma.user.findUnique({
                where: { id: userId },
                select: { passwordHash: true, emailEncrypted: true },
            });
            if (!user || !await guardAuthAttempt(res, 'password', emailThrottleSubject(decryptEmail(user.emailEncrypted)))) return;
            if (!looksLikeAuthSecret(req.body?.authSecret) || !await verifyAuthVerifier(req.body.authSecret, user.passwordHash)) {
                return res.status(400).json({ error: 'Master passphrase or Account Secret Key is invalid.' });
            }
            passwordHash = user.passwordHash;
        }

        const method = verification?.method || 'password';
        if (manageTwoFactor) {
            const result = await applyTwoFactorManagement(req, record, verification, {
                disable: challenge.action === 'two_factor_disable', challengeId: challenge.id,
            });
            return res.json({ ...result, verified: true, method, action: challenge.action });
        }
        await prisma.$transaction(async (tx) => {
            await consumeAuthChallenge(tx.stepUpChallenge, challenge.id);
            if (verification) {
                await consumeTwoFactorInput(tx, record, verification);
            } else {
                const [currentUser, currentTwoFactor] = await Promise.all([
                    tx.user.findUnique({ where: { id: userId }, select: { passwordHash: true } }),
                    tx.userTwoFactor.findUnique({ where: { userId }, select: { isEnabled: true } }),
                ]);
                if (currentUser?.passwordHash !== passwordHash || currentTwoFactor?.isEnabled) {
                    throw new AuthStateChangedError();
                }
            }
            if (!await storeStepUpGrant(tx, userId, sessionId, challenge.action, method)) {
                throw new AuthStateChangedError();
            }
        });

        return res.json({ verified: true, method, action: challenge.action });
    } catch (err) {
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof AuthStateChangedError) {
            return res.status(400).json({ error: 'Challenge or verification code expired or already used.' });
        }
        console.error('[auth] request failed', req.route.path);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Previously stored keys were enrolled without verified attestation and cannot
// authenticate a session. Keep metadata and removal available for account owners.
function passkeyVerificationUnavailable(_req, res) {
    return res.status(503).json({
        code: 'PASSKEY_VERIFICATION_UNAVAILABLE',
        error: 'Passkey sign-in and enrollment are unavailable. Use your master passphrase and configured MFA.',
    });
}

router.get('/passkeys/status', (_req, res) => res.json({ available: false }));
router.post([
    '/passkeys/login/options',
    '/passkeys/login/verify',
], passkeyVerificationUnavailable);
router.post([
    '/passkeys/register/options',
    '/passkeys/register/verify',
    '/passkeys/assertion/options',
    '/passkeys/assertion/verify',
], auth, passkeyVerificationUnavailable);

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
        logFailure('Authentication request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.delete('/passkeys/:passkeyId', auth, requireStepUp('remove_passkey'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        const passkeyId = typeof req.params?.passkeyId === 'string' ? req.params.passkeyId.trim() : '';
        if (!passkeyId) {
            return res.status(400).json({ error: 'Passkey id is required.' });
        }

        const existing = await prisma.userPasskey.findFirst({
            where: { id: passkeyId, userId },
            select: { id: true, credentialId: true, nickname: true },
        });
        if (!existing) {
            return res.status(404).json({ error: 'Passkey not found.' });
        }

        // Step-up has already consumed the one-use grant. Order the write
        // against logout and rotation, then check the original session again.
        const notify = await prisma.$transaction(async tx => {
            await lockAccountCryptography(tx, userId);
            const session = await tx.userSession.findFirst({
                where: { id: String(req.user.sessionId || ''), userId, revokedAt: null, expiresAt: { gt: new Date() } },
                select: { id: true },
            });
            if (!session) throw new AuthStateChangedError();
            const removed = await tx.userPasskey.deleteMany({
                where: { id: passkeyId, userId, credentialId: existing.credentialId },
            });
            if (removed.count !== 1) return null;
            return persistActivityEvent({
                prismaClient: tx,
                userId,
                category: 'security',
                action: 'passkey_removed',
                status: 'warning',
                targetType: 'passkey',
                targetId: existing.id,
                targetLabel: existing.nickname || 'Passkey',
                req,
            });
        });
        if (!notify) return res.status(404).json({ error: 'Passkey not found.' });
        notify();
        return res.json({ message: 'Passkey removed.' });
    } catch (err) {
        if (err instanceof AuthStateChangedError || err instanceof VaultCryptographicConflict) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }
        logFailure('Authentication request');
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
        if (!isValidEmailAddress(normalizedEmail) || !normalizedEmail.split('@')[1].includes('.') || !password) {
            return res.status(400).json({ error: 'A valid email address and auth secret are required.' });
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
        const hasIndependentProfiles = kdfMaterial.masterWrapProfile !== undefined || kdfMaterial.recoveryWrapProfile !== undefined;
        const profiles = {};
        if (hasIndependentProfiles) {
            const master = parseRootWrapProfile(kdfMaterial.masterWrapProfile, 'master');
            const recovery = parseRootWrapProfile(kdfMaterial.recoveryWrapProfile, 'recovery');
            if (!master || !recovery || master.generation !== 1 || recovery.generation !== 1
                || master.memoryKib < ARGON_CALIBRATION_MIN_MEMORY_KIB || master.iterations < ARGON_CALIBRATION_MIN_ITERATIONS
                || recovery.memoryKib < ARGON_CALIBRATION_MIN_MEMORY_KIB || recovery.iterations < ARGON_CALIBRATION_MIN_ITERATIONS
                || kdfMaterial.rootGeneration !== 1 || kdfMaterial.keyVersion !== 1
                || kdfMaterial.kdfAlgorithm !== DUAL_SECRET_KDF_ALGORITHM
                || !sameArgonProfile(master, historicalArgonProfile(kdfMaterial))
                || new Set([master.salt, recovery.salt, authSalt]).size !== 3 || !isFixedBase64(authSalt, 16)
                || !isFixedBase64(kdfMaterial.vaultKeyWrappedByMaster, 48)
                || !isFixedBase64(kdfMaterial.vaultKeyWrappedByRecovery, 48)
                || !isFixedBase64(kdfMaterial.masterWrapNonce, 12) || !isFixedBase64(kdfMaterial.recoveryWrapNonce, 12)) {
                return res.status(400).json({ error: 'Invalid independent vault root wrap profiles.' });
            }
            profiles.masterWrapProfile = JSON.stringify(master);
            profiles.recoveryWrapProfile = JSON.stringify(recovery);
        }

        const effectiveRecoverySecret = recoverySecret.trim();
        if (!looksLikeRecoverySecret(effectiveRecoverySecret)) {
            return res.status(400).json({ error: 'Invalid recovery secret format.' });
        }

        const existingUser = await findUserByNormalizedEmail(normalizedEmail);
        if (existingUser) {
            throw new AccountIdentityConflict();
        }

        const [passwordHash, recoveryHash] = await Promise.all([
            Promise.resolve(hashAuthVerifier(password)),
            Promise.resolve(hashRecoveryVerifier(effectiveRecoverySecret)),
        ]);

        const keyEnvelopeData = materialToKeyEnvelopeData({ ...kdfMaterial, ...profiles }, {
            argonProfileVersion: ROOT_KEY_TARGET_ARGON_PROFILE_VERSION,
            wrapVersion: kdfMaterial.keyVersion,
            migrationState: ROOT_KEY_MIGRATION_ACTIVE,
        });
        const createdUser = await createAccount(prisma, {
            email: normalizedEmail,
            postgresql: usesPostgresql(),
            select: { id: true, kdfMaterial: true, keyEnvelope: true },
            verifyCreated: hasIndependentProfiles ? ({ kdfMaterial: saved, keyEnvelope }) =>
                requirePersistedVaultProfile(saved, keyEnvelope, { ...kdfMaterial, ...profiles }, keyEnvelopeData) : undefined,
            data: {
                passwordHash,
                recoveryHash,
                kdfMaterial: {
                    create: {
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
                        ...profiles,
                    },
                },
                ...(keyEnvelopeData && { keyEnvelope: { create: keyEnvelopeData } }),
            },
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
            ...(hasIndependentProfiles && { kdfMaterial: buildKdfMaterialResponse(createdUser.kdfMaterial, createdUser.keyEnvelope) }),
        });
    } catch (err) {
        if (err instanceof AccountIdentityConflict) {
            return res.status(400).json({ error: 'Account registration is unavailable for this address.' });
        }
        if (respondToSecretHashBusy(res, err)) return;
        console.error('[auth] request failed', req.route.path);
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
        if (!await guardAuthAttempt(res, 'password', emailThrottleSubject(email))) return;

        if (typeof email !== 'string' || typeof password !== 'string') {
            return res.status(400).json({ error: 'Email and password are required.' });
        }
        if (
            Object.prototype.hasOwnProperty.call(req.body || {}, 'legacyPassword')
            || Object.prototype.hasOwnProperty.call(req.body || {}, 'rawPassword')
        ) {
            return res.status(400).json({ error: 'Legacy login fields are no longer supported.' });
        }
        if (!looksLikeAuthSecret(password)) {
            return res.status(400).json({ error: 'Invalid auth secret format.' });
        }
        if (!attachValidatedDeviceKeyRegistration(req, res)) {
            return;
        }

        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
            return res.status(400).json({ error: 'Invalid credentials' });
        }
        const user = await findUserByNormalizedEmail(normalizedEmail, {
            kdfMaterial: true,
            twoFactor: true,
            keyEnvelope: true,
        });

        if (!user) {
            return res.status(400).json({ error: 'Invalid credentials' });
        }

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            return res.status(403).json({ error: 'Account deletion waiting window has elapsed. Access is locked pending deletion processing.' });
        }
        if (deletionState.pending) {
            return res.status(403).json({ error: 'Account deletion is scheduled. Access is locked during grace window.' });
        }
        if (!user.kdfMaterial) {
            return res.status(400).json({ error: 'Account vault profile is missing. Please reset account.' });
        }

        const isMatch = await verifyAuthVerifier(password, user.passwordHash);

        if (!isMatch) {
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
        const twoFactorRecord = user.twoFactor;
        const twoFactorEnabled = Boolean(twoFactorRecord?.isEnabled && twoFactorRecord?.secretEncrypted);

        if (twoFactorEnabled) {
            const challenge = await createLoginTwoFactorChallenge(user, req);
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

        const loginResponse = await completeLoginAndBuildResponse(user, normalizedEmail, req, res, {
            action: 'login_success',
            status: 'success',
        });
        if (loginResponse.verifierUpgradeRequired) {
            const upgraded = await upgradeUserVerifierHash(user.id, 'passwordHash', user.passwordHash, hashAuthVerifier(password));
            loginResponse.verifierUpgradeRequired = !upgraded;
        }
        return res.json(loginResponse);
    } catch (err) {
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof AuthStateChangedError || err instanceof VaultCryptographicConflict) {
            return res.status(409).json({ error: 'Account security settings changed. Please sign in again.' });
        }
        console.error('[auth] request failed', req.route.path);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/login/2fa-verify', async (req, res) => {
    try {
        const { challengeId, code, recoveryCode } = req.body || {};

        if (typeof challengeId !== 'string' || challengeId.trim().length === 0) {
            return res.status(400).json({ error: 'challengeId is required.' });
        }
        if (!attachValidatedDeviceKeyRegistration(req, res)) {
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
            if (!await guardAuthAttempt(res, 'otp-invalid-source', sourceThrottleSubject(req))) return;
            return res.status(400).json({ error: 'Invalid login challenge.' });
        }
        const incomingDeviceId = getDeviceIdFromRequest(req);
        if (challenge.deviceId && challenge.deviceId !== incomingDeviceId) {
            return res.status(400).json({ error: 'Challenge does not match this device. Please sign in again.' });
        }
        if (challenge.consumedAt) {
            return res.status(400).json({ error: 'Login challenge already used.' });
        }
        if (challenge.expiresAt < new Date()) {
            return res.status(400).json({ error: 'Login challenge expired. Please sign in again.' });
        }

        const user = challenge.user;
        const deletionState = await getAccountDeletionState(prisma, challenge.userId);
        if (deletionState.due) {
            return res.status(403).json({ error: 'Account deletion waiting window has elapsed. Access is locked pending deletion processing.' });
        }
        if (deletionState.pending) {
            return res.status(403).json({ error: 'Account deletion is scheduled. Access is locked during grace window.' });
        }
        if (!user?.kdfMaterial) {
            return res.status(400).json({ error: 'Account vault profile is missing. Please reset account.' });
        }

        const twoFactorRecord = user.twoFactor;
        if (!twoFactorRecord?.isEnabled || !twoFactorRecord?.secretEncrypted) {
            return res.status(400).json({ error: '2FA is not enabled for this account.' });
        }

        if (!await guardAuthAttempt(res, 'otp-account', user.id)) return;
        const verification = await verifyTwoFactorInput(twoFactorRecord, { code, recoveryCode });
        if (!verification.valid) {
            await logActivityEvent({
                userId: user.id,
                category: 'auth',
                action: 'login_2fa_failed',
                status: 'failed',
                targetType: 'challenge',
                targetId: challenge.id,
                req,
                metadata: {
                    reason: verification.reason || 'invalid_two_factor',
                },
            });
            return res.status(400).json({ code: verification.code, error: verification.error || 'Invalid two-factor code.' });
        }

        const loginResponse = await completeLoginAndBuildResponse(
            user,
            decryptEmail(user.emailEncrypted) || '',
            req,
            res,
            {
            action: 'login_2fa_verified',
            status: 'success',
            consumeSecondFactor: async tx => {
                await consumeAuthChallenge(tx.loginTwoFactorChallenge, challenge.id);
                await consumeTwoFactorInput(tx, twoFactorRecord, verification);
            },
            metadata: {
                method: verification.method,
            },
            }
        );
        await cleanupExpiredTwoFactorChallenges(user.id);
        return res.json({
            ...loginResponse,
            twoFactor: {
                verified: true,
                method: verification.method,
            },
        });
    } catch (err) {
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof AuthStateChangedError || err instanceof VaultCryptographicConflict) {
            return res.status(400).json({ error: 'Challenge or verification code expired or already used.' });
        }
        console.error('[auth] request failed', req.route.path);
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
        logFailure('Authentication request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/2fa/setup', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        if (!await guardAuthAttempt(res, 'otp-enrollment', userId)) return;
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
        logFailure('Authentication request');
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/2fa/enable', auth, async (req, res) => {
    try {
        const userId = req.user.user.id;
        if (!await guardAuthAttempt(res, 'otp-enrollment', userId)) return;
        const code = normalizeOtpCode(req.body?.code);
        if (!/^\d{6}$/.test(code)) {
            return res.status(400).json({ error: 'Enter a valid 6-digit authenticator code.' });
        }

        const record = await prisma.userTwoFactor.findUnique({
            where: { userId },
        });
        if (record?.isEnabled || !record?.pendingSecretEncrypted || !record?.pendingExpiresAt) {
            return res.status(400).json({ error: '2FA setup is not initialized. Start setup first.' });
        }
        if (record.pendingExpiresAt < new Date()) {
            return res.status(400).json({ error: '2FA setup expired. Start setup again.' });
        }

        const pendingSecret = decryptTwoFactorSecret(record.pendingSecretEncrypted);
        const verification = verifyTotpCode(pendingSecret, code);
        if (!verification.valid) {
            return res.status(400).json({
                error: 'Invalid authenticator code. If you used Regenerate/Start setup again, your old app secret may now be invalid. Re-add the authenticator entry using the latest shown secret.',
            });
        }

        const recoveryCodes = generateRecoveryCodes(8);
        const recoveryHashes = await hashRecoveryCodes(recoveryCodes);

        const updated = await prisma.userTwoFactor.updateMany({
            where: {
                userId,
                isEnabled: false,
                pendingSecretEncrypted: record.pendingSecretEncrypted,
                pendingExpiresAt: { gt: new Date() },
            },
            data: {
                isEnabled: true,
                secretEncrypted: encryptTwoFactorSecret(pendingSecret),
                lastUsedStep: verification.step,
                recoveryCodesHashJson: JSON.stringify(recoveryHashes),
                pendingSecretEncrypted: null,
                pendingExpiresAt: null,
                enabledAt: new Date(),
            },
        });
        if (updated.count !== 1) {
            return res.status(409).json({ error: '2FA setup changed. Start setup again.' });
        }
        const enabledRecord = await prisma.userTwoFactor.findUnique({ where: { userId } });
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
            ...getTwoFactorPublicStatus(enabledRecord),
            recoveryCodes,
        });
    } catch (err) {
        if (respondToSecretHashBusy(res, err)) return;
        console.error('[auth] request failed', req.route.path);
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

        if (!await guardAuthAttempt(res, 'otp-account', userId)) return;
        const verification = await verifyTwoFactorInput(record, {
            code: req.body?.code,
            recoveryCode: req.body?.recoveryCode,
        });
        if (!verification.valid) {
            return res.status(400).json({ error: verification.error || 'Invalid verification code.' });
        }

        return res.json(await applyTwoFactorManagement(req, record, verification, { disable: false }));
    } catch (err) {
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof AuthStateChangedError) {
            return res.status(409).json({ error: '2FA state changed. Use a fresh verification code.' });
        }
        console.error('[auth] request failed', req.route.path);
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

        if (!await guardAuthAttempt(res, 'otp-account', userId)) return;
        const verification = await verifyTwoFactorInput(record, {
            code: req.body?.code,
            recoveryCode: req.body?.recoveryCode,
        });
        if (!verification.valid) {
            return res.status(400).json({ error: verification.error || 'Invalid verification code.' });
        }

        return res.json(await applyTwoFactorManagement(req, record, verification, { disable: true }));
    } catch (err) {
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof AuthStateChangedError) {
            return res.status(409).json({ error: '2FA state changed. Use a fresh verification code.' });
        }
        console.error('[auth] request failed', req.route.path);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/account-deletion/cancel', async (req, res) => {
    try {
        const { email, recoverySecret } = req.body || {};
        if (!await guardAuthAttempt(res, 'recovery', emailThrottleSubject(email))) return;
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

        // Capture the request identity before verification. Never use its state
        // in a response until the recovery credential has been verified.
        const observed = await getLatestAccountDeletionNotification(prisma, user.id);
        // Keep the verified hash stable until the transaction has checked it.
        const verification = await validateRecoveryCredential(user, recoverySecret, { upgrade: false });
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

        const removed = await prisma.$transaction(async tx => {
            await lockAccountCryptography(tx, user.id);
            const verifiedAccount = await tx.user.findFirst({
                where: { id: user.id, recoveryHash: user.recoveryHash }, select: { id: true },
            });
            if (!verifiedAccount) return { changed: true };
            const latest = await getLatestAccountDeletionNotification(tx, user.id);
            const state = getAccountDeletionStateFromNotification(latest);
            if (state.due) return { due: true };
            if (!state.pending || latest.id !== observed?.id) return { count: 0 };
            // Remove historical duplicates together so an old request cannot resurface.
            return tx.notification.deleteMany({
                where: { userId: user.id, type: ACCOUNT_DELETION_NOTIFICATION_TYPE },
            });
        });
        if (removed.changed) return res.status(400).json({ error: 'Invalid recovery credentials' });
        if (removed.due) {
            return res.status(403).json({ error: 'Account deletion waiting window has elapsed. Access is locked pending deletion processing.' });
        }
        if (!removed.count) {
            return res.status(400).json({ error: 'No pending account deletion request found.' });
        }
        if (isBcryptHash(user.recoveryHash)) {
            await upgradeUserVerifierHash(user.id, 'recoveryHash', user.recoveryHash,
                recoveryHashing.hashRecoveryVerifier(verification.resolvedRecoverySecret));
        }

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
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof VaultCryptographicConflict) {
            return res.status(400).json({ error: 'Invalid recovery credentials' });
        }
        console.error('[auth] request failed', req.route.path);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Recovery step 1: verify recovery key and return recovery-wrap material.
router.post('/recovery/unlock', async (req, res) => {
    try {
        const { email, recoverySecret } = req.body || {};
        if (!await guardAuthAttempt(res, 'recovery', emailThrottleSubject(email))) return;
        if (typeof email !== 'string' || typeof recoverySecret !== 'string') {
            return res.status(400).json({ error: 'Email and recovery secret are required.' });
        }
        const normalizedEmail = normalizeEmail(email);
        if (!normalizedEmail) {
            return res.status(400).json({ error: 'Email and recovery secret are required.' });
        }

        const user = await timedRecoveryPhase('unlock_account_lookup', () =>
            findUserByNormalizedEmail(normalizedEmail, { kdfMaterial: true, keyEnvelope: true }));

        if (!user) {
            return res.status(400).json({ error: 'Invalid recovery credentials' });
        }

        const verification = await timedRecoveryPhase('unlock_proof', () =>
            validateRecoveryCredential(user, recoverySecret));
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

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            return res.status(403).json({ error: 'Account deletion waiting window has elapsed. Access is locked pending deletion processing.' });
        }
        if (deletionState.pending) {
            return res.status(403).json({
                error: 'Account deletion is scheduled. Cancel deletion request first, then recover password.',
            });
        }
        const recoveryResetChallenge = await createRecoveryResetChallenge(user, verification.verifiedRecoveryHash, req);
        if (!recoveryResetChallenge) {
            return res.status(403).json({ error: 'Account deletion is scheduled. Access is locked.' });
        }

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
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof VaultCryptographicConflict) {
            return res.status(400).json({ error: 'Invalid recovery credentials' });
        }
        console.error('[auth] request failed', req.route.path);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Recovery step 2: set new password and rotate master-wrap.
router.post('/recovery/reset', async (req, res) => {
    let phase = 'input validation';
    try {
        if (requestContainsRawAccountKey(req.body)) {
            return res.status(400).json({ error: 'Raw account key must never be sent to the server.' });
        }
        if (Object.hasOwn(req.body || {}, 'newRecoveryKey')) {
            return res.status(400).json({ error: 'Derive the recovery verifier and vault key wrap on the client.' });
        }
        const {
            email,
            recoverySecret,
            recoveryResetChallengeId,
            newPassword,
            newVaultKeyWrappedByMaster,
            newMasterWrapNonce,
            nextKdfAlgorithm,
            newRecoverySecret,
            newVaultKeyWrappedByRecovery,
            newRecoveryWrapNonce,
            expectedKeyVersion,
            expectedRootGeneration,
        } = req.body || {};
        if (!await guardAuthAttempt(res, 'recovery', emailThrottleSubject(email))) return;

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
        const rotatesRecovery = [newRecoverySecret, newVaultKeyWrappedByRecovery, newRecoveryWrapNonce]
            .some((value) => value !== undefined);
        if (rotatesRecovery && (
            !looksLikeRecoverySecret(newRecoverySecret) || newRecoverySecret === recoverySecret.trim()
            || !isBase64(newVaultKeyWrappedByRecovery) || Buffer.from(newVaultKeyWrappedByRecovery, 'base64').length !== KEY_LENGTH_BYTES + 16
            || !isBase64(newRecoveryWrapNonce) || Buffer.from(newRecoveryWrapNonce, 'base64').length !== 12
        )) {
            return res.status(400).json({ error: 'Recovery rotation requires a new derived verifier, wrapped root key, and nonce.' });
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

        const user = await timedRecoveryPhase('reset_account_lookup', () =>
            findUserByNormalizedEmail(normalizedEmail, { kdfMaterial: true, keyEnvelope: true }));

        if (!user || !user.kdfMaterial) {
            return res.status(400).json({ error: 'Invalid recovery request' });
        }
        if (resolvedNextKdfAlgorithm === LEGACY_KDF_ALGORITHM && user.kdfMaterial.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM) {
            return res.status(400).json({ error: 'This vault profile requires its Account Secret Key.' });
        }

        phase = 'credential verification';
        const verification = await timedRecoveryPhase('reset_proof', () =>
            validateRecoveryCredential(user, recoverySecret, { upgrade: false }));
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

        const deletionState = await getAccountDeletionState(prisma, user.id);
        if (deletionState.due) {
            return res.status(403).json({ error: 'Account deletion waiting window has elapsed. Access is locked pending deletion processing.' });
        }
        if (deletionState.pending) {
            return res.status(403).json({
                error: 'Account deletion is scheduled. Cancel deletion request first, then recover password.',
            });
        }
        const challengeValidation = await timedRecoveryPhase('reset_challenge_lookup', () =>
            validateRecoveryResetChallenge(user.id, recoveryResetChallengeId, req));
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
        checkExpectedCryptographicState(user.kdfMaterial, expectedKeyVersion, expectedRootGeneration, true);
        const wrapProfiles = validateReplacementWrapProfiles(user.kdfMaterial, req.body, rotatesRecovery);
        if (!wrapProfiles) return res.status(400).json({ error: 'Invalid recovery root wrap profiles.' });

        const passwordHash = await timedRecoveryPhase('reset_new_auth_hash', () => recoveryHashing.hashAuthVerifier(newPassword));
        const recoveryHash = rotatesRecovery
            ? await recoveryHashing.hashRecoveryVerifier(newRecoverySecret)
            : user.recoveryHash;

        phase = 'profile transaction';
        const updated = await timedRecoveryPhase('reset_transaction', () => prisma.$transaction(async (tx) => {
            await timedRecoveryPhase('reset_lock_query', () => lockAccountCryptography(tx, user.id));
            await recheckLockedVaultProfile(tx, user);
            await consumeAuthChallenge(tx.loginTwoFactorChallenge, challengeValidation.challengeId);
            const updatedUser = await tx.user.updateMany({
                where: { id: user.id, passwordHash: user.passwordHash, recoveryHash: user.recoveryHash },
                data: {
                    passwordHash,
                    recoveryHash,
                },
            });
            if (updatedUser.count !== 1) throw new AuthStateChangedError();

            const nextWrapVersion = (
                toPositiveVersion(user.keyEnvelope?.wrapVersion, 0)
                || toPositiveVersion(user.kdfMaterial?.keyVersion, 1)
            ) + 1;

            const replacement = {
                vaultKeyWrappedByMaster: newVaultKeyWrappedByMaster,
                masterWrapNonce: newMasterWrapNonce,
                ...(rotatesRecovery ? {
                    vaultKeyWrappedByRecovery: newVaultKeyWrappedByRecovery,
                    recoveryWrapNonce: newRecoveryWrapNonce,
                } : {}),
                kdfAlgorithm: resolvedNextKdfAlgorithm || user.kdfMaterial.kdfAlgorithm || LEGACY_KDF_ALGORITHM,
                keyVersion: user.kdfMaterial.keyVersion + 1,
                ...wrapProfiles,
            };
            const updatedMaterial = await tx.userKdfMaterial.update({
                where: { userId: user.id, keyVersion: user.kdfMaterial.keyVersion },
                data: replacement,
            });

            const expectedMaterial = { ...user.kdfMaterial, ...replacement };
            const envelopeData = materialToKeyEnvelopeData(expectedMaterial, {
                kdfVersion: user.keyEnvelope?.kdfVersion || ROOT_KEY_KDF_VERSION,
                argonProfileVersion: user.keyEnvelope?.argonProfileVersion || ROOT_KEY_ARGON_PROFILE_VERSION,
                wrapVersion: nextWrapVersion,
                migrationState: ROOT_KEY_MIGRATION_ACTIVE,
                wrappedRootKeyByUnlock: newVaultKeyWrappedByMaster,
                unlockWrapNonce: newMasterWrapNonce,
                ...(!expectedMaterial.masterWrapProfile && !rotatesRecovery && {
                    wrappedRootKeyByRecovery: user.keyEnvelope?.wrappedRootKeyByRecovery || user.kdfMaterial.vaultKeyWrappedByRecovery,
                    recoveryWrapNonce: user.keyEnvelope?.recoveryWrapNonce || user.kdfMaterial.recoveryWrapNonce,
                }),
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

            if (expectedMaterial.masterWrapProfile) {
                const persisted = await timedRecoveryPhase('reset_profile_readback', () => tx.user.findUnique({
                    where: { id: user.id },
                    select: { kdfMaterial: true, keyEnvelope: true },
                }));
                requirePersistedVaultProfile(persisted?.kdfMaterial, persisted?.keyEnvelope, expectedMaterial, envelopeData);
            }
            await timedRecoveryPhase('reset_revoke_sessions', () => revokeCredentialSessions(tx, user.id));
            await tx.loginTwoFactorChallenge.deleteMany({ where: { userId: user.id, consumedAt: null } });
            return { updatedMaterial, updatedKeyEnvelope };
        }));

        phase = 'committed profile readback';
        await createRecoveryAuditLog(user.id, 'recovery_reset_success', req);
        await logActivityEvent({
            userId: user.id,
            category: 'recovery',
            action: 'recovery_reset_success',
            status: 'success',
            req,
            metadata: {
                rotatedRecoveryKey: rotatesRecovery,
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
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof AuthStateChangedError || err instanceof VaultCryptographicConflict || err?.code === 'P2025') {
            return res.status(409).json({ error: 'Account recovery state changed. Restart recovery.' });
        }
        const code = typeof err?.code === 'string' && /^P\d{4}$/.test(err.code) ? ' (' + err.code + ')' : '';
        logFailure('Account recovery reset during ' + phase + code);
        return res.status(500).json({ error: 'Server error' });
    }
});

// Recovery safety: allow authenticated user to cancel active recovery-reset challenges.
router.post('/recovery/cancel-active', auth, requireStepUp('recovery_settings_change'), async (req, res) => {
    try {
        const userId = req.user.user.id;
        // Settings sends an empty object to cancel all. A malformed selector
        // must never broaden a single cancellation to the entire account.
        const body = req.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)
            || Object.keys(body).some(key => key !== 'recoveryResetChallengeId')
            || (Object.hasOwn(body, 'recoveryResetChallengeId')
                && (typeof body.recoveryResetChallengeId !== 'string' || !body.recoveryResetChallengeId.trim()))) {
            return res.status(400).json({ error: 'Invalid recovery cancellation scope.' });
        }
        const safeChallengeId = body.recoveryResetChallengeId?.trim();
        const outcome = await prisma.$transaction(async tx => {
            // Serialize with logout, session rotation and recovery challenge
            // creation. The original grant may have expired while waiting.
            await lockAccountCryptography(tx, userId);
            const grant = await evaluateStepUpGrant(req, 'recovery_settings_change', { client: tx });
            if (!grant.ok) return { denied: grant };

            const currentUser = await tx.user.findUnique({
                where: { id: userId },
                select: { emailEncrypted: true },
            });
            const recipientEmail = currentUser?.emailEncrypted
                ? normalizeEmail(decryptEmail(currentUser.emailEncrypted))
                : '';
            const now = new Date();
            const cancelled = await tx.loginTwoFactorChallenge.updateMany({
                where: {
                    userId, purpose: 'recovery_reset', consumedAt: null, expiresAt: { gt: now },
                    ...(safeChallengeId ? { id: safeChallengeId } : {}),
                },
                data: { consumedAt: now },
            });
            return { cancelled, recipientEmail };
        });
        if (outcome.denied) {
            const { code, error } = outcome.denied;
            return res.status(code).json({ error, stepUpRequired: code === 403, action: 'recovery_settings_change' });
        }
        const { cancelled, recipientEmail } = outcome;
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
        if (err instanceof VaultCryptographicConflict) {
            return res.status(401).json({ error: 'Session expired. Please login again.' });
        }
        logFailure('Authentication request');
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
            expectedKeyVersion,
            expectedRootGeneration,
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

        if (!await guardAuthAttempt(res, 'password', emailThrottleSubject(decryptEmail(user.emailEncrypted)))) return;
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

        checkExpectedCryptographicState(user.kdfMaterial, expectedKeyVersion, expectedRootGeneration, true);
        const wrapProfiles = validateReplacementWrapProfiles(user.kdfMaterial, req.body);
        if (!wrapProfiles) return res.status(400).json({ error: 'Invalid master root wrap profile.' });
        const passwordHash = await hashAuthVerifier(newPassword);
        const updated = await prisma.$transaction(async (tx) => {
            await lockAccountCryptography(tx, userId);
            await recheckLockedVaultProfile(tx, user);
            const updatedUser = await tx.user.updateMany({
                where: { id: userId, passwordHash: user.passwordHash },
                data: { passwordHash },
            });
            if (updatedUser.count !== 1) throw new AuthStateChangedError();

            const nextWrapVersion = (
                toPositiveVersion(user.keyEnvelope?.wrapVersion, 0)
                || toPositiveVersion(user.kdfMaterial?.keyVersion, 1)
            ) + 1;

            const materialWrite = await tx.userKdfMaterial.updateMany({
                where: { userId, keyVersion: user.kdfMaterial.keyVersion },
                data: {
                    vaultKeyWrappedByMaster: newVaultKeyWrappedByMaster,
                    masterWrapNonce: newMasterWrapNonce,
                    keyVersion: user.kdfMaterial.keyVersion + 1,
                    ...wrapProfiles,
                },
            });
            if (materialWrite.count !== 1) throw new AuthStateChangedError();
            const updatedMaterial = await tx.userKdfMaterial.findUniqueOrThrow({ where: { userId } });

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

            await revokeCredentialSessions(tx, userId, req.user.sessionId);
            await tx.loginTwoFactorChallenge.deleteMany({ where: { userId, purpose: 'login' } });
            return { updatedMaterial, updatedKeyEnvelope };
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
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof AuthStateChangedError || err instanceof VaultCryptographicConflict) {
            return res.status(409).json({ error: 'Account keys changed. Reload your vault and try again.' });
        }
        console.error('[auth] request failed', req.route.path);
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
            expectedKeyVersion,
            expectedRootGeneration,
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
            !isFixedBase64(newVaultKeyWrappedByMaster, 48)
            || !isFixedBase64(newMasterWrapNonce, 12)
            || !isFixedBase64(newVaultKeyWrappedByRecovery, 48)
            || !isFixedBase64(newRecoveryWrapNonce, 12)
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
        checkExpectedCryptographicState(user.kdfMaterial, expectedKeyVersion, expectedRootGeneration, true);
        const wrapProfiles = validateReplacementWrapProfiles(user.kdfMaterial, req.body, true);
        if (!wrapProfiles) return res.status(400).json({ error: 'Invalid vault root wrap profiles.' });

        if (!await guardAuthAttempt(res, 'password', emailThrottleSubject(decryptEmail(user.emailEncrypted)))) return;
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
        const updated = await prisma.$transaction(async (tx) => {
            await lockAccountCryptography(tx, userId);
            const current = await recheckLockedVaultProfile(tx, user);
            if (current.passwordHash !== user.passwordHash) throw new VaultCryptographicConflict();
            checkExpectedCryptographicState(current.kdfMaterial, expectedKeyVersion, expectedRootGeneration, true);
            const vaultItems = await tx.vaultPassword.findMany({
                where: { userId },
                select: { id: true, deletedAt: true, itemKeyEnvelope: { select: { vaultItemId: true } } },
            });
            if (vaultItems.some(item => !item.itemKeyEnvelope)) throw new LegacyVaultItemError();
            const expectedItemIds = new Set(vaultItems.map(item => item.id));
            if (expectedItemIds.size !== parsedEnvelopeUpdates.updates.length) throw new VaultCryptographicConflict();
            const nextWrapVersion = (
                toPositiveVersion(user.keyEnvelope?.wrapVersion, 0)
                || toPositiveVersion(user.kdfMaterial?.keyVersion, 1)
            ) + 1;

            for (const update of parsedEnvelopeUpdates.updates) {
                if (!expectedItemIds.has(update.vaultItemId)) throw new VaultCryptographicConflict();
                const changed = await tx.vaultItemKeyEnvelope.updateMany({
                    where: {
                        vaultItemId: update.vaultItemId,
                        wrappedItemKey: update.expectedWrappedItemKey,
                        itemKeyWrapNonce: update.expectedItemKeyWrapNonce,
                        itemEncVersion: update.itemEncVersion,
                    },
                    data: {
                        wrappedItemKey: update.wrappedItemKey,
                        itemKeyWrapNonce: update.itemKeyWrapNonce,
                    },
                });
                if (changed.count !== 1) throw new VaultCryptographicConflict();
            }

            const updatedMaterial = await tx.userKdfMaterial.update({
                where: { userId, keyVersion: expectedKeyVersion },
                data: {
                    vaultKeyWrappedByMaster: newVaultKeyWrappedByMaster,
                    masterWrapNonce: newMasterWrapNonce,
                    vaultKeyWrappedByRecovery: newVaultKeyWrappedByRecovery,
                    recoveryWrapNonce: newRecoveryWrapNonce,
                    keyVersion: user.kdfMaterial.keyVersion + 1,
                    rootGeneration: { increment: 1 },
                    ...wrapProfiles,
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

            await revokeCredentialSessions(tx, userId, req.user.sessionId);
            return { updatedMaterial, updatedKeyEnvelope, includesDeletedItems: vaultItems.some(item => Boolean(item.deletedAt)) };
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
                includesDeletedItems: updated.includesDeletedItems,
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
        if (respondToSecretHashBusy(res, err)) return;
        if (err instanceof LegacyVaultItemError) {
            return res.status(400).json({ error: 'Vault root rotation requires an item key envelope for every item.' });
        }
        if (err instanceof VaultCryptographicConflict || err?.code === 'P2034') {
            return res.status(409).json({ error: 'Vault changed during rotation. Refresh the vault and prepare a new rotation.' });
        }
        console.error('[auth] request failed', req.route.path);
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;


