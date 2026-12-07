const crypto = require('node:crypto');
const { isUtf8 } = require('node:buffer');
const { deriveKeyFromSecret, legacyKeyRing, readLegacySecretValues, requireSecret, secretValue, validKeyVersion } = require('./secretSecurity');
const { isBoundedBase64, isSupportedArgonProfile, registrationEnvelopeSizes } = require('./vaultCryptoPolicy');

const { AT_REST_ENVELOPE_PREFIX, getAtRestAad, openEnvelope, readAtRestEnvelope, readVersionedEnvelope, sealAtRestEnvelope, sealEnvelope } = require('./serverEnvelope');

const SUPPORTED_KDF_ALGORITHMS = new Set(['argon2id', 'argon2id+account-key']);
const EMAIL_PREFIX = 'email:v1:';
function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

function isValidEmailAddress(value) {
    return typeof value === 'string' && value.length <= 254
        && /^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+$/.test(value);
}

function getEmailPepper() {
    return requireSecret('EMAIL_LOOKUP_PEPPER', 'JWT_SECRET');
}

function deriveEmailEncryptionKey() {
    return deriveKeyFromSecret(requireSecret('EMAIL_ENCRYPTION_KEY', 'JWT_SECRET'));
}

function getEmailEncryptionKeys() {
    return legacyKeyRing('EMAIL_ENCRYPTION_KEY', 'JWT_SECRET');
}

function emailKeyForGeneration(generation) {
    if (generation === secretValue('EMAIL_ENCRYPTION_KEY_VERSION')) return deriveEmailEncryptionKey();
    if (generation === secretValue('EMAIL_ENCRYPTION_KEY_PREVIOUS_VERSION')) {
        return readLegacySecretValues('EMAIL_ENCRYPTION_KEY').slice(0, 1).map(deriveKeyFromSecret)[0];
    }
    return undefined;
}

function openEmailEnvelope(value, { keys, keyForGeneration = emailKeyForGeneration } = {}) {
    if (!value.startsWith(EMAIL_PREFIX)) return openEnvelope(value, keys ?? getEmailEncryptionKeys());
    const envelope = readVersionedEnvelope(value, EMAIL_PREFIX);
    if (!envelope?.generation) return null;
    const { encoded, generation } = envelope;
    const key = keyForGeneration(generation);
    return key ? openEnvelope(encoded, [key], Buffer.from('zerokey:email:v1:' + generation)) : null;
}

function sealEmailEnvelope(plaintext, key, generation = '') {
    if (!generation) return sealEnvelope(plaintext, key);
    if (!validKeyVersion(generation)) throw new Error('Invalid email encryption key generation.');
    return EMAIL_PREFIX + generation + '$' + sealEnvelope(plaintext, key, Buffer.from('zerokey:email:v1:' + generation));
}

function deriveAtRestEncryptionKey() {
    return deriveKeyFromSecret(requireSecret('DATA_AT_REST_KEY', 'EMAIL_ENCRYPTION_KEY'));
}

function getAtRestEncryptionKeys(generation) {
    if (!generation) return legacyKeyRing('DATA_AT_REST_KEY', 'EMAIL_ENCRYPTION_KEY');
    if (generation === secretValue('DATA_AT_REST_KEY_VERSION')) return [deriveAtRestEncryptionKey()];
    if (generation === secretValue('DATA_AT_REST_KEY_PREVIOUS_VERSION')) {
        return readLegacySecretValues('DATA_AT_REST_KEY').slice(0, 1).map(deriveKeyFromSecret);
    }
    return [];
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

    for (const pepper of readLegacySecretValues('EMAIL_LOOKUP_PEPPER')) {
        const legacyHash = hashEmailLookupWithPepper(normalized, pepper);
        if (legacyHash) uniqueHashes.add(legacyHash);
    }

    return Array.from(uniqueHashes);
}

function encryptEmail(email) {
    const normalized = normalizeEmail(email);
    if (!isValidEmailAddress(normalized)) throw new Error('Invalid email address.');
    return sealEmailEnvelope(Buffer.from(normalized), deriveEmailEncryptionKey(), secretValue('EMAIL_ENCRYPTION_KEY_VERSION'));
}

function buildEmailIdentity(email) {
    const normalized = normalizeEmail(email);
    return { emailEncrypted: encryptEmail(normalized), emailLookupHash: hashEmailLookup(normalized) };
}

function inspectStoredEmail(value, { allowLegacyPlaintext = false, keys, keyForGeneration } = {}) {
    const input = typeof value === 'string' ? value.trim() : '';
    if (!input) return null;
    if (allowLegacyPlaintext && isValidEmailAddress(input)) {
        return { email: normalizeEmail(input), source: 'legacy_plaintext' };
    }
    const opened = openEmailEnvelope(input, { keys, keyForGeneration });
    if (!opened) return null;
    try {
        if (!isUtf8(opened)) return null;
        const email = normalizeEmail(opened.toString('utf8'));
        return isValidEmailAddress(email) ? { email, source: 'authenticated' } : null;
    } finally {
        opened.fill(0);
    }
}

function inspectEmailLookup(email, lookup) {
    if (!isValidEmailAddress(email)) return { status: 'unreadable', candidates: [] };
    const candidates = getEmailLookupHashCandidates(email);
    const index = candidates.indexOf(lookup);
    return { status: index < 0 ? 'unexplained' : index > 0 ? 'legacy' : 'current', candidates };
}

function decryptEmail(encoded) {
    const input = String(encoded || '').trim();
    if (!input || input.includes('@')) return normalizeEmail(input);
    return inspectStoredEmail(input)?.email ?? normalizeEmail(input);
}

function encryptAtRest(value, context = 'generic') {
    const raw = String(value ?? '');
    if (!raw || raw.startsWith(AT_REST_ENVELOPE_PREFIX)) return raw;
    return sealAtRestEnvelope(Buffer.from(raw), deriveAtRestEncryptionKey(), context, secretValue('DATA_AT_REST_KEY_VERSION'));
}

function decryptAtRest(value, context = 'generic') {
    const input = String(value ?? '').trim();
    if (!input.startsWith(AT_REST_ENVELOPE_PREFIX)) return input;
    const envelope = readAtRestEnvelope(input);
    if (!envelope) return input;
    const { encoded, generation } = envelope;
    const plaintext = openEnvelope(encoded, getAtRestEncryptionKeys(generation), getAtRestAad(context, generation));
    return plaintext?.toString('utf8') ?? input;
}

function decryptAtRestVerified(value, context) {
    const ciphertext = String(value ?? '').trim();
    const plaintext = decryptAtRest(ciphertext, context);
    if (ciphertext.startsWith(AT_REST_ENVELOPE_PREFIX) && plaintext === ciphertext) {
        throw Object.assign(new Error('Stored encrypted value failed verification.'), { code: 'DATA_AT_REST_INTEGRITY_ERROR' });
    }
    return plaintext;
}

function isTrustedProxyEnabled() {
    return ['1', 'true', 'yes'].includes(String(process.env.TRUST_PROXY || '').trim().toLowerCase());
}

function getForwardedHeader(req, headerName) {
    const value = req?.headers?.[headerName];
    if (Array.isArray(value)) {
        return String(value[0] || '').split(',')[0].trim();
    }
    return String(value || '').split(',')[0].trim();
}

function getForwardedProto(req) {
    if (!isTrustedProxyEnabled()) return '';
    return getForwardedHeader(req, 'x-forwarded-proto').toLowerCase();
}

function isSecureRequest(req) {
    if (req?.secure) return true;
    return getForwardedProto(req) === 'https';
}

function getClientIp(req) {
    if (req?.ip) {
        return req.ip;
    }
    if (isTrustedProxyEnabled()) {
        const forwarded = getForwardedHeader(req, 'x-forwarded-for');
        if (forwarded) return forwarded;
    }
    return req?.socket?.remoteAddress || null;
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

    for (const [field, sizes] of Object.entries(registrationEnvelopeSizes)) {
        if (!isBoundedBase64(payload[field], ...sizes)) {
            return { ok: false, message: `kdfMaterial.${field} has an invalid size or encoding` };
        }
    }

    if (!isSupportedArgonProfile({ memoryKib: payload.argon2MemoryKib, iterations: payload.argon2Iterations,
        parallelism: payload.argon2Parallelism })) {
        return { ok: false, message: 'kdfMaterial has an unsupported Argon2 profile' };
    }
    if (!Number.isSafeInteger(payload.keyVersion) || payload.keyVersion < 1) {
        return { ok: false, message: 'kdfMaterial.keyVersion must be a positive safe integer' };
    }

    if (!SUPPORTED_KDF_ALGORITHMS.has(String(payload.kdfAlgorithm || ''))) {
        return { ok: false, message: 'kdfMaterial.kdfAlgorithm must be a supported algorithm' };
    }

    return { ok: true };
}

module.exports = {
    normalizeEmail,
    isValidEmailAddress,
    hashEmailLookup,
    hashEmailLookupWithPepper,
    getEmailLookupHashCandidates,
    inspectEmailLookup,
    inspectStoredEmail,
    openEmailEnvelope,
    sealEmailEnvelope,
    buildEmailIdentity,
    encryptEmail,
    decryptEmail,
    encryptAtRest,
    decryptAtRest,
    decryptAtRestVerified,
    getClientIp,
    isTrustedProxyEnabled,
    isSecureRequest,
    isBase64,
    validateKdfMaterial,
};
