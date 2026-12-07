const crypto = require('node:crypto');
const { isStrongGeneratedSecret, legacyWindowIsOpen, readLegacySecretValues, requireSecret, secretValue, validKeyVersion } = require('./secretSecurity');
const bcrypt = require('bcryptjs');
const { deriveArgon2id } = require('./argon2Provider');

const ARGON2_HASH_PREFIX = 'a2id';
const ARGON2_VERSION = 19;
const HASH_LENGTH_BYTES = 32;
const SALT_LENGTH_BYTES = 16;
const BCRYPT_PREFIXES = ['$2a$', '$2b$', '$2y$'];
const HUMAN_CODE_SCOPE = 'human-code';
const AUTH_VERIFIER_SCOPE = 'auth-verifier';
const RECOVERY_VERIFIER_SCOPE = 'recovery-verifier';
const AUTH_RECOVERY_BCRYPT_ROUNDS = Math.max(8, Math.min(14, toPositiveInt(process.env.AUTH_RECOVERY_BCRYPT_ROUNDS, 12)));

function toPositiveInt(value, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
    return parsed;
}

function readProfileFromEnv(prefix, defaults) {
    return {
        memoryKib: toPositiveInt(process.env[`${prefix}_MEMORY_KIB`], defaults.memoryKib),
        iterations: toPositiveInt(process.env[`${prefix}_ITERATIONS`], defaults.iterations),
        parallelism: toPositiveInt(process.env[`${prefix}_PARALLELISM`], defaults.parallelism),
    };
}

function normalizeSecret(value) {
    return typeof value === 'string' ? value : '';
}

function normalizeHash(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function getPepper(envName) {
    return requireSecret(envName, 'JWT_SECRET');
}

function getVerifierPeppers(envName, version) {
    const current = getPepper(envName);
    const activeVersion = secretValue(envName + '_VERSION');
    const previous = readLegacySecretValues(envName);
    if (envName === 'AUTH_VERIFIER_PEPPER' && secretValue('AUTH_VERIFIER_PREVIOUS_PEPPER')) {
        const transition = readAuthVerifierTransition();
        if (!version) return [...new Set([current, ...(transition?.pepper ? [transition.pepper] : []), ...previous])];
        if (version === activeVersion) return [current];
        return version === transition?.version && transition.pepper ? [transition.pepper] : [];
    }
    if (!version) return [...new Set([current, ...previous])];
    if (version === activeVersion) return [current];
    return version === secretValue(envName + '_PREVIOUS_VERSION') ? previous.slice(0, 1) : [];
}

function readAuthVerifierTransition(env = process.env) {
    const current = secretValue('AUTH_VERIFIER_PEPPER_VERSION', env);
    const version = secretValue('AUTH_VERIFIER_PEPPER_PREVIOUS_VERSION', env);
    const pepper = secretValue('AUTH_VERIFIER_PREVIOUS_PEPPER', env);
    const until = secretValue('AUTH_VERIFIER_PREVIOUS_PEPPER_UNTIL', env);
    if (!pepper || !isStrongGeneratedSecret(pepper) || !validKeyVersion(current) || !validKeyVersion(version)
        || current === version || pepper === secretValue('AUTH_VERIFIER_PEPPER', env)) return null;
    return { version, pepper: legacyWindowIsOpen({ SECRET_LEGACY_UNTIL: until }) ? pepper : null };
}

function classifyAuthVerifier(value, activeVersion = secretValue('AUTH_VERIFIER_PEPPER_VERSION')) {
    if (isBcryptHash(value)) return 'legacyBcrypt';
    const parsed = parseArgon2Hash(value);
    if (!parsed) return 'unrecognized';
    if (!parsed.pepperVersion) return 'legacyArgon2id';
    return parsed.pepperVersion === activeVersion ? 'current' : 'olderVersion';
}

function authVerifierTransitionStatus(env = process.env) {
    if (!secretValue('AUTH_VERIFIER_PREVIOUS_PEPPER', env) && !secretValue('AUTH_VERIFIER_PREVIOUS_PEPPER_UNTIL', env)) return 'inactive';
    const transition = readAuthVerifierTransition(env);
    return transition?.pepper ? 'active' : transition ? 'expired' : 'invalid';
}

function verifierNeedsUpgrade(value) {
    if (isBcryptHash(value)) return true;
    const version = secretValue('AUTH_VERIFIER_PEPPER_VERSION');
    const parsed = version && parseArgon2Hash(value);
    return Boolean(parsed && parsed.pepperVersion !== version);
}

function buildSecretInputWithPepper(secret, scope, pepper) {
    return `${String(scope || 'secret')}\u241f${normalizeSecret(secret)}\u241f${String(pepper || '')}`;
}

function buildSecretInput(secret, scope, pepperEnvName) {
    return buildSecretInputWithPepper(secret, scope, getPepper(pepperEnvName));
}

function encodeArgon2Hash({ profile, salt, hashBytes, pepperVersion }) {
    const params = `m=${profile.memoryKib},t=${profile.iterations},p=${profile.parallelism}`;
    const parts = [
        ARGON2_HASH_PREFIX,
        `v=${ARGON2_VERSION}`,
        params,
        salt.toString('base64'),
        Buffer.from(hashBytes).toString('base64'),
    ];
    if (pepperVersion) parts.push(`pver=${pepperVersion}`);
    return parts.join('$');
}

function parseArgon2Hash(value) {
    const input = normalizeHash(value);
    const parts = input.split('$');
    if (parts.length !== 5 && parts.length !== 6) return null;
    if (parts[0] !== ARGON2_HASH_PREFIX) return null;
    const pepperVersion = parts[5]?.slice(5);
    if (parts.length === 6 && (!parts[5].startsWith('pver=') || !validKeyVersion(pepperVersion))) return null;

    const versionMatch = /^v=(\d+)$/.exec(parts[1]);
    if (!versionMatch || Number(versionMatch[1]) !== ARGON2_VERSION) return null;

    const paramsMatch = /^m=(\d+),t=(\d+),p=(\d+)$/.exec(parts[2]);
    if (!paramsMatch) return null;

    const profile = {
        memoryKib: Number.parseInt(paramsMatch[1], 10),
        iterations: Number.parseInt(paramsMatch[2], 10),
        parallelism: Number.parseInt(paramsMatch[3], 10),
    };
    if (!Number.isFinite(profile.memoryKib) || profile.memoryKib <= 0) return null;
    if (!Number.isFinite(profile.iterations) || profile.iterations <= 0) return null;
    if (!Number.isFinite(profile.parallelism) || profile.parallelism <= 0) return null;

    let salt = null;
    let hashBytes = null;
    try {
        salt = Buffer.from(parts[3], 'base64');
        hashBytes = Buffer.from(parts[4], 'base64');
    } catch {
        return null;
    }

    if (!salt || salt.length < 8) return null;
    if (!hashBytes || hashBytes.length < 16) return null;

    return { profile, salt, hashBytes, pepperVersion };
}

function timingSafeEqual(left, right) {
    if (!Buffer.isBuffer(left) || !Buffer.isBuffer(right)) return false;
    if (left.length !== right.length) return false;
    return crypto.timingSafeEqual(left, right);
}

function hashScopedSecret(secret, options) {
    const normalized = normalizeSecret(secret);
    if (!normalized) {
        throw new Error('Secret value is required for hashing.');
    }

    const profile = options?.profile;
    const scope = String(options?.scope || 'secret');
    const pepperEnvName = String(options?.pepperEnvName || 'JWT_SECRET');
    const pepperVersion = secretValue(pepperEnvName + '_VERSION');
    if (pepperVersion && !validKeyVersion(pepperVersion)) throw new Error('Invalid verifier key version.');
    if (!profile) {
        throw new Error('Argon2 profile is required for hashing.');
    }
    const salt = crypto.randomBytes(SALT_LENGTH_BYTES);
    const hashBytes = deriveArgon2id(buildSecretInput(normalized, scope, pepperEnvName), salt, {
        t: profile.iterations,
        m: profile.memoryKib,
        p: profile.parallelism,
        dkLen: HASH_LENGTH_BYTES,
        version: 0x13,
    });

    return encodeArgon2Hash({ profile, salt, hashBytes, pepperVersion });
}

function isArgon2Hash(value) {
    return normalizeHash(value).startsWith(`${ARGON2_HASH_PREFIX}$`);
}

function isBcryptHash(value) {
    const encoded = normalizeHash(value);
    return BCRYPT_PREFIXES.some((prefix) => encoded.startsWith(prefix));
}

async function verifyScopedSecret(secret, storedHash, options) {
    const normalized = normalizeSecret(secret);
    const encoded = normalizeHash(storedHash);
    if (!normalized || !encoded) return false;

    if (isArgon2Hash(encoded)) {
        const parsed = parseArgon2Hash(encoded);
        if (!parsed) return false;
        const scope = String(options?.scope || 'secret');
        const pepperEnvName = String(options?.pepperEnvName || 'JWT_SECRET');
        for (const pepper of getVerifierPeppers(pepperEnvName, parsed.pepperVersion)) {
            const candidate = Buffer.from(deriveArgon2id(buildSecretInputWithPepper(
                normalized,
                scope,
                pepper
            ), parsed.salt, {
                t: parsed.profile.iterations,
                m: parsed.profile.memoryKib,
                p: parsed.profile.parallelism,
                dkLen: parsed.hashBytes.length,
                version: 0x13,
            }));
            if (timingSafeEqual(candidate, parsed.hashBytes)) return true;
        }
        return false;
    }

    // Compatibility path for pre-migration records.
    if (isBcryptHash(encoded)) {
        const scope = String(options?.scope || 'secret');
        const pepperEnvName = String(options?.pepperEnvName || 'JWT_SECRET');
        for (const pepper of getVerifierPeppers(pepperEnvName)) {
            try {
                if (await bcrypt.compare(buildSecretInputWithPepper(normalized, scope, pepper), encoded)) {
                    return true;
                }
            } catch {
                return false;
            }
        }

        try {
            return await bcrypt.compare(normalized, encoded);
        } catch {
            return false;
        }
    }

    return false;
}

function hashScopedSecretBcrypt(secret, options) {
    const normalized = normalizeSecret(secret);
    if (!normalized) {
        throw new Error('Secret value is required for hashing.');
    }
    const scope = String(options?.scope || 'secret');
    const pepperEnvName = String(options?.pepperEnvName || 'JWT_SECRET');
    const rounds = Math.max(8, Math.min(14, toPositiveInt(options?.rounds, AUTH_RECOVERY_BCRYPT_ROUNDS)));
    const scopedInput = buildSecretInput(normalized, scope, pepperEnvName);
    return bcrypt.hashSync(scopedInput, rounds);
}

async function verifyScopedSecretBcryptPreferred(secret, storedHash, options) {
    const normalized = normalizeSecret(secret);
    const encoded = normalizeHash(storedHash);
    if (!normalized || !encoded) return false;

    if (isBcryptHash(encoded)) {
        const scope = String(options?.scope || 'secret');
        const pepperEnvName = String(options?.pepperEnvName || 'JWT_SECRET');
        for (const pepper of getVerifierPeppers(pepperEnvName)) {
            try {
                if (await bcrypt.compare(buildSecretInputWithPepper(normalized, scope, pepper), encoded)) {
                    return true;
                }
            } catch {
                return false;
            }
        }

        // Compatibility with historical bcrypt rows that stored raw secret material.
        try {
            return await bcrypt.compare(normalized, encoded);
        } catch {
            return false;
        }
    }

    // Compatibility with older argon2 verifier rows.
    return verifyScopedSecret(normalized, encoded, options);
}

function readHumanCodeProfile() {
    return readProfileFromEnv('HUMAN_CODE_ARGON2', {
        memoryKib: 19 * 1024,
        iterations: 2,
        parallelism: 1,
    });
}

function readAuthVerifierProfile() {
    return readProfileFromEnv('AUTH_VERIFIER_ARGON2', {
        memoryKib: 64 * 1024,
        iterations: 3,
        parallelism: 1,
    });
}

function readRecoveryVerifierProfile() {
    return readProfileFromEnv('RECOVERY_VERIFIER_ARGON2', {
        memoryKib: 64 * 1024,
        iterations: 3,
        parallelism: 1,
    });
}

function hashHumanCode(secret) {
    return hashScopedSecret(secret, {
        scope: HUMAN_CODE_SCOPE,
        pepperEnvName: 'HUMAN_CODE_PEPPER',
        profile: readHumanCodeProfile(),
    });
}

async function verifyHumanCode(secret, storedHash) {
    return verifyScopedSecret(secret, storedHash, {
        scope: HUMAN_CODE_SCOPE,
        pepperEnvName: 'HUMAN_CODE_PEPPER',
    });
}

function hashAuthVerifier(secret) {
    return hashScopedSecret(secret, {
        scope: AUTH_VERIFIER_SCOPE,
        pepperEnvName: 'AUTH_VERIFIER_PEPPER',
        profile: readAuthVerifierProfile(),
    });
}

async function verifyAuthVerifier(secret, storedHash) {
    return verifyScopedSecretBcryptPreferred(secret, storedHash, {
        scope: AUTH_VERIFIER_SCOPE,
        pepperEnvName: 'AUTH_VERIFIER_PEPPER',
    });
}

function hashRecoveryVerifier(secret) {
    return hashScopedSecret(secret, {
        scope: RECOVERY_VERIFIER_SCOPE,
        pepperEnvName: 'RECOVERY_VERIFIER_PEPPER',
        profile: readRecoveryVerifierProfile(),
    });
}

async function verifyRecoveryVerifier(secret, storedHash) {
    return verifyScopedSecretBcryptPreferred(secret, storedHash, {
        scope: RECOVERY_VERIFIER_SCOPE,
        pepperEnvName: 'RECOVERY_VERIFIER_PEPPER',
    });
}

module.exports = {
    ARGON2_HASH_PREFIX,
    hashHumanCode,
    verifyHumanCode,
    isArgon2Hash,
    isBcryptHash,
    hashAuthVerifier,
    verifyAuthVerifier,
    verifierNeedsUpgrade,
    classifyAuthVerifier,
    authVerifierTransitionStatus,
    hashRecoveryVerifier,
    verifyRecoveryVerifier,
};








