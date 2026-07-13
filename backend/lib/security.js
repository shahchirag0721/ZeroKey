const crypto = require('node:crypto');

const EMAIL_ENCRYPTION_IV_BYTES = 12;
const AT_REST_ENCRYPTION_IV_BYTES = 12;
const AT_REST_ENVELOPE_PREFIX = 'enc:v1:';
const SUPPORTED_KDF_ALGORITHMS = new Set(['argon2id', 'argon2id+account-key']);
const warnedFallbacks = new Set();
const LEGACY_EMAIL_LOOKUP_PEPPER_DEFAULTS = [
    'zerokey-email-lookup-pepper',
    'zerokey-email-lookup-pepper-dev',
    'zerokey-dev-email-pepper',
];

function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

function warnFallback(keyName, fallbackName) {
    const mapKey = `${keyName}:${fallbackName}`;
    if (warnedFallbacks.has(mapKey)) return;
    warnedFallbacks.add(mapKey);
    console.warn(`[security] ${keyName} is not set. Falling back to ${fallbackName}. Configure a dedicated secret.`);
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

    throw new Error(`[security] Missing required secret: ${keyName}${fallbackKeyName ? ` (or ${fallbackKeyName})` : ''}`);
}

function getEmailPepper() {
    return requireSecret('EMAIL_LOOKUP_PEPPER', 'JWT_SECRET', 16);
}

function getLegacySecretValues(keyName) {
    const aliases = [
        `${keyName}_LEGACY_VALUES`,
        `${keyName}_LEGACY_KEYS`,
    ];
    if (keyName.endsWith('_KEY')) {
        aliases.push(`${keyName.slice(0, -4)}_LEGACY_KEYS`);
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

function deriveEmailEncryptionKey() {
    const source = requireSecret('EMAIL_ENCRYPTION_KEY', 'JWT_SECRET', 16);
    return deriveKeyFromSecret(source);
}

function getEmailEncryptionKeys() {
    const primary = requireSecret('EMAIL_ENCRYPTION_KEY', 'JWT_SECRET', 16);
    return Array.from(new Set([
        primary,
        ...getLegacySecretValues('EMAIL_ENCRYPTION_KEY'),
    ])).map(deriveKeyFromSecret);
}

function deriveAtRestEncryptionKey() {
    const source = requireSecret('DATA_AT_REST_KEY', 'EMAIL_ENCRYPTION_KEY', 16);
    return deriveKeyFromSecret(source);
}

function getAtRestEncryptionKeys() {
    const primary = requireSecret('DATA_AT_REST_KEY', 'EMAIL_ENCRYPTION_KEY', 16);
    return Array.from(new Set([
        primary,
        ...getLegacySecretValues('DATA_AT_REST_KEY'),
    ])).map(deriveKeyFromSecret);
}

function getAtRestAad(context) {
    const safeContext = String(context || 'generic').trim().toLowerCase();
    return Buffer.from(`zerokey:at-rest:v1:${safeContext}`, 'utf8');
}

function hashEmailLookup(email) {
    const normalized = normalizeEmail(email);
    return hashEmailLookupWithPepper(normalized, getEmailPepper());
}

function hashEmailLookupWithPepper(email, pepper) {
    const normalized = normalizeEmail(email);
    const safePepper = String(pepper || '').trim();
    if (!safePepper) return '';
    return crypto.createHmac('sha256', safePepper).update(normalized).digest('hex');
}

function getEmailLookupHashCandidates(email) {
    const normalized = normalizeEmail(email);
    if (!normalized) return [];

    const uniqueHashes = new Set();
    const primaryHash = hashEmailLookup(normalized);
    if (primaryHash) uniqueHashes.add(primaryHash);

    const envLegacyPeppers = String(process.env.EMAIL_LOOKUP_LEGACY_PEPPERS || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

    const allLegacyPeppers = [
        ...envLegacyPeppers,
        ...LEGACY_EMAIL_LOOKUP_PEPPER_DEFAULTS,
    ];

    for (const pepper of allLegacyPeppers) {
        const legacyHash = hashEmailLookupWithPepper(normalized, pepper);
        if (legacyHash) uniqueHashes.add(legacyHash);
    }

    return Array.from(uniqueHashes);
}

function encryptEmail(email) {
    const normalized = normalizeEmail(email);
    const key = deriveEmailEncryptionKey();
    const iv = crypto.randomBytes(EMAIL_ENCRYPTION_IV_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(normalized, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([iv, authTag, ciphertext]).toString('base64');
}

function decryptEmail(encoded) {
    const input = String(encoded || '').trim();
    if (!input) return '';
    try {
        const payload = Buffer.from(input, 'base64');
        if (payload.length < EMAIL_ENCRYPTION_IV_BYTES + 16 + 1) {
            return normalizeEmail(input);
        }
        const iv = payload.subarray(0, EMAIL_ENCRYPTION_IV_BYTES);
        const authTag = payload.subarray(EMAIL_ENCRYPTION_IV_BYTES, EMAIL_ENCRYPTION_IV_BYTES + 16);
        const ciphertext = payload.subarray(EMAIL_ENCRYPTION_IV_BYTES + 16);
        for (const key of getEmailEncryptionKeys()) {
            try {
                const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
                decipher.setAuthTag(authTag);
                const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
                return normalizeEmail(plain.toString('utf8'));
            } catch {
                // Try the next legacy key.
            }
        }
        return normalizeEmail(input);
    } catch {
        // Legacy/plain rows are normalized as-is.
        return normalizeEmail(input);
    }
}

function encryptAtRest(value, context = 'generic') {
    const raw = String(value ?? '');
    if (!raw) return '';
    if (raw.startsWith(AT_REST_ENVELOPE_PREFIX)) return raw;
    const key = deriveAtRestEncryptionKey();
    const iv = crypto.randomBytes(AT_REST_ENCRYPTION_IV_BYTES);
    const aad = getAtRestAad(context);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const payload = Buffer.concat([iv, authTag, ciphertext]).toString('base64');
    return `${AT_REST_ENVELOPE_PREFIX}${payload}`;
}

function decryptAtRest(value, context = 'generic') {
    const input = String(value ?? '').trim();
    if (!input) return '';
    if (!input.startsWith(AT_REST_ENVELOPE_PREFIX)) return input;
    const encoded = input.slice(AT_REST_ENVELOPE_PREFIX.length);
    try {
        const payload = Buffer.from(encoded, 'base64');
        if (payload.length < AT_REST_ENCRYPTION_IV_BYTES + 16 + 1) {
            return input;
        }
        const iv = payload.subarray(0, AT_REST_ENCRYPTION_IV_BYTES);
        const authTag = payload.subarray(AT_REST_ENCRYPTION_IV_BYTES, AT_REST_ENCRYPTION_IV_BYTES + 16);
        const ciphertext = payload.subarray(AT_REST_ENCRYPTION_IV_BYTES + 16);
        const aad = getAtRestAad(context);
        for (const key of getAtRestEncryptionKeys()) {
            try {
                const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
                decipher.setAAD(aad);
                decipher.setAuthTag(authTag);
                const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
                return plain.toString('utf8');
            } catch {
                // Try the next legacy key.
            }
        }
        return input;
    } catch {
        // Preserve unreadable payload instead of crashing callers.
        return input;
    }
}

function getClientIp(req) {
    if (req.ip) {
        return req.ip;
    }
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
        return forwarded.split(',')[0].trim();
    }
    return req.socket?.remoteAddress || null;
}

function isBase64(value) {
    if (typeof value !== 'string' || value.length === 0) {
        return false;
    }
    try {
        const roundtrip = Buffer.from(value, 'base64').toString('base64');
        return roundtrip.replace(/=+$/, '') === value.replace(/=+$/, '');
    } catch {
        return false;
    }
}

function validateKdfMaterial(payload) {
    if (!payload || typeof payload !== 'object') {
        return { ok: false, message: 'kdfMaterial is required' };
    }

    const requiredBase64Fields = [
        'kdfSalt',
        'vaultKeyWrappedByMaster',
        'masterWrapNonce',
        'vaultKeyWrappedByRecovery',
        'recoveryWrapNonce',
    ];

    for (const field of requiredBase64Fields) {
        if (!isBase64(payload[field])) {
            return { ok: false, message: `kdfMaterial.${field} must be base64` };
        }
    }

    const intFields = ['argon2MemoryKib', 'argon2Iterations', 'argon2Parallelism', 'keyVersion'];
    for (const field of intFields) {
        if (!Number.isInteger(payload[field]) || payload[field] <= 0) {
            return { ok: false, message: `kdfMaterial.${field} must be a positive integer` };
        }
    }

    if (!SUPPORTED_KDF_ALGORITHMS.has(String(payload.kdfAlgorithm || ''))) {
        return { ok: false, message: 'kdfMaterial.kdfAlgorithm must be a supported algorithm' };
    }

    return { ok: true };
}

module.exports = {
    normalizeEmail,
    hashEmailLookup,
    hashEmailLookupWithPepper,
    getEmailLookupHashCandidates,
    encryptEmail,
    decryptEmail,
    encryptAtRest,
    decryptAtRest,
    getClientIp,
    isBase64,
    validateKdfMaterial,
};





