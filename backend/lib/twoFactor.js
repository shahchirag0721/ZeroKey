const crypto = require('node:crypto');
const { argon2id } = require('@noble/hashes/argon2.js');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;
// Allow +/- 2 time-steps (about 60s skew) to reduce false negatives on slightly drifted devices.
const TOTP_WINDOW_STEPS = 2;

function toPositiveInt(value, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return fallback;
    }
    return parsed;
}

const TWO_FACTOR_SETUP_TTL_MS = 10 * 60 * 1000;
const TWO_FACTOR_LOGIN_CHALLENGE_TTL_MS = toPositiveInt(
    process.env.TWO_FACTOR_LOGIN_CHALLENGE_TTL_MS,
    10 * 60 * 1000
);
const RECOVERY_CODE_ARGON2_PREFIX = 'a2id2fa';
const RECOVERY_CODE_ARGON2_VERSION = 19;
const RECOVERY_CODE_SALT_BYTES = 16;
const RECOVERY_CODE_HASH_BYTES = 32;
const warnedFallbacks = new Set();

function warnFallback(keyName, fallbackName) {
    const mapKey = `${keyName}:${fallbackName}`;
    if (warnedFallbacks.has(mapKey)) return;
    warnedFallbacks.add(mapKey);
    console.warn(`[2fa] ${keyName} is not set. Falling back to ${fallbackName}. Configure a dedicated secret.`);
}

function requireSecret(keyName, fallbackKeyName, minLength = 16) {
    const direct = String(process.env[keyName] || '').trim();
    if (direct.length >= minLength) return direct;

    if (fallbackKeyName) {
        const fallback = String(process.env[fallbackKeyName] || '').trim();
        if (fallback.length >= minLength) {
            warnFallback(keyName, fallbackKeyName);
            return fallback;
        }
    }

    throw new Error(`[2fa] Missing required secret: ${keyName}${fallbackKeyName ? ` (or ${fallbackKeyName})` : ''}`);
}

function getLegacySecretValues(keyName) {
    const aliases = [
        `${keyName}_LEGACY_VALUES`,
        `${keyName}_LEGACY_KEYS`,
    ];
    if (keyName.endsWith('_KEY')) {
        aliases.push(`${keyName.slice(0, -4)}_LEGACY_KEYS`);
    }
    if (keyName.endsWith('_PEPPER')) {
        aliases.push(`${keyName}_LEGACY_PEPPERS`);
    }
    return Array.from(new Set(aliases.flatMap((alias) => (
        String(process.env[alias] || '')
            .split(',')
            .map((item) => item.trim())
            .filter((item) => item.length >= 16)
    ))));
}

function deriveKeyFromSecret(source) {
    return crypto.createHash('sha256').update(String(source || '')).digest();
}

function deriveTwoFactorEncryptionKey() {
    const source = requireSecret('TWO_FACTOR_ENCRYPTION_KEY', 'JWT_SECRET', 16);
    return deriveKeyFromSecret(source);
}

function getTwoFactorEncryptionKeys() {
    const primary = requireSecret('TWO_FACTOR_ENCRYPTION_KEY', 'JWT_SECRET', 16);
    return Array.from(new Set([
        primary,
        ...getLegacySecretValues('TWO_FACTOR_ENCRYPTION_KEY'),
    ])).map(deriveKeyFromSecret);
}

function getRecoveryCodePepper() {
    return requireSecret('TWO_FACTOR_RECOVERY_PEPPER', 'JWT_SECRET', 16);
}

function getRecoveryCodePeppers() {
    return Array.from(new Set([
        getRecoveryCodePepper(),
        ...getLegacySecretValues('TWO_FACTOR_RECOVERY_PEPPER'),
    ]));
}

function readRecoveryCodeArgonProfile() {
    const parsePositive = (value, fallback) => {
        const parsed = Number.parseInt(String(value ?? ''), 10);
        if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
        return parsed;
    };
    return {
        memoryKib: parsePositive(process.env.TWO_FACTOR_RECOVERY_ARGON2_MEMORY_KIB, 19 * 1024),
        iterations: parsePositive(process.env.TWO_FACTOR_RECOVERY_ARGON2_ITERATIONS, 2),
        parallelism: parsePositive(process.env.TWO_FACTOR_RECOVERY_ARGON2_PARALLELISM, 1),
    };
}

function base32Encode(input) {
    const bytes = Buffer.from(input);
    let bits = 0;
    let value = 0;
    let output = '';

    for (const byte of bytes) {
        value = (value << 8) | byte;
        bits += 8;

        while (bits >= 5) {
            output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }

    if (bits > 0) {
        output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    }

    return output;
}

function base32Decode(input) {
    const clean = String(input || '')
        .toUpperCase()
        .replace(/=+$/g, '')
        .replace(/\s+/g, '');

    let bits = 0;
    let value = 0;
    const bytes = [];

    for (const char of clean) {
        const index = BASE32_ALPHABET.indexOf(char);
        if (index < 0) {
            throw new Error('Invalid base32 secret.');
        }
        value = (value << 5) | index;
        bits += 5;

        if (bits >= 8) {
            bytes.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }

    return Buffer.from(bytes);
}

function normalizeOtpCode(input) {
    return String(input || '').replace(/\D/g, '').slice(0, 8);
}

function normalizeRecoveryCode(input) {
    return String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function generateBase32Secret(byteLength = 20) {
    return base32Encode(crypto.randomBytes(byteLength));
}

function getHotpCode(secretBuffer, counter, digits = TOTP_DIGITS) {
    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigUInt64BE(BigInt(counter));
    const digest = crypto
        .createHmac('sha1', secretBuffer)
        .update(counterBuffer)
        .digest();

    const offset = digest[digest.length - 1] & 0x0f;
    const codeInt = (
        ((digest[offset] & 0x7f) << 24)
        | ((digest[offset + 1] & 0xff) << 16)
        | ((digest[offset + 2] & 0xff) << 8)
        | (digest[offset + 3] & 0xff)
    );
    const modulo = 10 ** digits;
    return String(codeInt % modulo).padStart(digits, '0');
}

function getCurrentCounter(timestampMs = Date.now(), stepSeconds = TOTP_STEP_SECONDS) {
    return Math.floor(timestampMs / 1000 / stepSeconds);
}

function generateTotpCode(secretBase32, timestampMs = Date.now()) {
    const secretBuffer = base32Decode(secretBase32);
    const counter = getCurrentCounter(timestampMs);
    return getHotpCode(secretBuffer, counter, TOTP_DIGITS);
}

function verifyTotpCode(secretBase32, code, options = {}) {
    const normalizedCode = normalizeOtpCode(code);
    if (!/^\d{6}$/.test(normalizedCode)) {
        return { valid: false, delta: null };
    }

    const secretBuffer = base32Decode(secretBase32);
    const timestampMs = Number(options.timestampMs) || Date.now();
    const windowSteps = Number.isInteger(options.windowSteps)
        ? options.windowSteps
        : TOTP_WINDOW_STEPS;
    const currentCounter = getCurrentCounter(timestampMs);

    for (let delta = -windowSteps; delta <= windowSteps; delta += 1) {
        const candidate = getHotpCode(secretBuffer, currentCounter + delta, TOTP_DIGITS);
        if (candidate === normalizedCode) {
            return { valid: true, delta };
        }
    }

    return { valid: false, delta: null };
}

function createOtpAuthUri({ issuer, accountName, secret }) {
    const safeIssuer = String(issuer || 'ZeroKey');
    const safeAccountName = String(accountName || 'account');
    const label = `${safeIssuer}:${safeAccountName}`;
    const params = new URLSearchParams({
        secret,
        issuer: safeIssuer,
        algorithm: 'SHA1',
        digits: String(TOTP_DIGITS),
        period: String(TOTP_STEP_SECONDS),
    });
    return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`;
}

function encryptTwoFactorSecret(secret) {
    const key = deriveTwoFactorEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(String(secret || ''), 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, ciphertext]).toString('base64');
}

function decryptTwoFactorSecret(encoded) {
    const payload = Buffer.from(String(encoded || ''), 'base64');
    if (payload.length < 12 + 16 + 1) {
        throw new Error('Invalid encrypted 2FA payload.');
    }
    const iv = payload.subarray(0, 12);
    const authTag = payload.subarray(12, 28);
    const ciphertext = payload.subarray(28);
    for (const key of getTwoFactorEncryptionKeys()) {
        try {
            const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
            decipher.setAuthTag(authTag);
            const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
            return plain.toString('utf8');
        } catch {
            // Try the next legacy key.
        }
    }
    throw new Error('Invalid encrypted 2FA payload.');
}

function formatRecoveryCode(raw) {
    const clean = normalizeRecoveryCode(raw).slice(0, 8);
    if (clean.length < 8) {
        return clean;
    }
    return `${clean.slice(0, 4)}-${clean.slice(4, 8)}`;
}

function generateRecoveryCodes(count = 8) {
    const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const codes = [];
    for (let i = 0; i < count; i += 1) {
        let raw = '';
        for (let j = 0; j < 8; j += 1) {
            raw += charset[crypto.randomInt(0, charset.length)];
        }
        codes.push(formatRecoveryCode(raw));
    }
    return codes;
}

function hashRecoveryCode(code) {
    const normalized = normalizeRecoveryCode(code);
    if (!normalized) {
        throw new Error('Recovery code is required.');
    }
    const profile = readRecoveryCodeArgonProfile();
    const salt = crypto.randomBytes(RECOVERY_CODE_SALT_BYTES);
    const input = `${normalized}\u241f${getRecoveryCodePepper()}`;
    const hashBytes = Buffer.from(argon2id(input, salt, {
        t: profile.iterations,
        m: profile.memoryKib,
        p: profile.parallelism,
        dkLen: RECOVERY_CODE_HASH_BYTES,
        version: 0x13,
    }));
    const params = `m=${profile.memoryKib},t=${profile.iterations},p=${profile.parallelism}`;
    return [
        RECOVERY_CODE_ARGON2_PREFIX,
        `v=${RECOVERY_CODE_ARGON2_VERSION}`,
        params,
        salt.toString('base64'),
        hashBytes.toString('base64'),
    ].join('$');
}

function hashRecoveryCodes(codes) {
    return (Array.isArray(codes) ? codes : []).map((code) => hashRecoveryCode(code));
}

function parseRecoveryHashes(rawJson) {
    try {
        const parsed = JSON.parse(String(rawJson || '[]'));
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map((entry) => String(entry || '').trim())
            .filter((entry) => (
                /^[a-f0-9]{64}$/i.test(entry)
                || entry.startsWith(`${RECOVERY_CODE_ARGON2_PREFIX}$`)
            ));
    } catch {
        return [];
    }
}

function parseArgon2RecoveryHash(value) {
    const input = String(value || '').trim();
    const parts = input.split('$');
    if (parts.length !== 5) return null;
    if (parts[0] !== RECOVERY_CODE_ARGON2_PREFIX) return null;

    const versionMatch = /^v=(\d+)$/.exec(parts[1]);
    if (!versionMatch || Number(versionMatch[1]) !== RECOVERY_CODE_ARGON2_VERSION) {
        return null;
    }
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

    try {
        const salt = Buffer.from(parts[3], 'base64');
        const hashBytes = Buffer.from(parts[4], 'base64');
        if (salt.length < 8 || hashBytes.length < 16) return null;
        return { profile, salt, hashBytes };
    } catch {
        return null;
    }
}

function verifyRecoveryCodeMatch(code, storedHash) {
    const normalized = normalizeRecoveryCode(code);
    const entry = String(storedHash || '').trim();
    if (!normalized || !entry) return false;

    if (entry.startsWith(`${RECOVERY_CODE_ARGON2_PREFIX}$`)) {
        const parsed = parseArgon2RecoveryHash(entry);
        if (!parsed) return false;
        for (const pepper of getRecoveryCodePeppers()) {
            const input = `${normalized}\u241f${pepper}`;
            const candidate = Buffer.from(argon2id(input, parsed.salt, {
                t: parsed.profile.iterations,
                m: parsed.profile.memoryKib,
                p: parsed.profile.parallelism,
                dkLen: parsed.hashBytes.length,
                version: 0x13,
            }));
            if (candidate.length === parsed.hashBytes.length && crypto.timingSafeEqual(candidate, parsed.hashBytes)) {
                return true;
            }
        }
        return false;
    }

    // Legacy compatibility with pre-migration HMAC-SHA256 hashes.
    return getRecoveryCodePeppers().some((pepper) => {
        const legacyHash = crypto
            .createHmac('sha256', pepper)
            .update(normalized)
            .digest('hex');
        return entry === legacyHash;
    });
}

function consumeRecoveryCode(inputCode, recoveryHashes) {
    const entries = Array.isArray(recoveryHashes) ? recoveryHashes : [];
    const nextHashes = [];
    let matched = false;

    for (const entry of entries) {
        if (!matched && verifyRecoveryCodeMatch(inputCode, entry)) {
            matched = true;
            continue;
        }
        nextHashes.push(entry);
    }

    return {
        valid: matched,
        nextHashes,
    };
}

module.exports = {
    TOTP_DIGITS,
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
};



