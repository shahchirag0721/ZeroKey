const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { validKeyVersion } = require('./secretSecurity');

const IV_BYTES = 12;
const TAG_BYTES = 16;
const AT_REST_ENVELOPE_PREFIX = 'enc:v1:';

function getAtRestAad(context, generation = '') {
    const safeContext = String(context || 'generic').trim().toLowerCase();
    return Buffer.from('zerokey:at-rest:v1:' + safeContext + (generation ? ':generation:' + generation : ''), 'utf8');
}

function readVersionedEnvelope(value, prefix) {
    if (typeof value !== 'string' || !value.startsWith(prefix)) return null;
    const raw = value.slice(prefix.length);
    const marker = raw.indexOf('$');
    if (marker < 0) return { encoded: raw, generation: '' };
    const generation = raw.slice(0, marker);
    return validKeyVersion(generation) ? { encoded: raw.slice(marker + 1), generation } : null;
}

function readAtRestEnvelope(value) {
    return readVersionedEnvelope(value, AT_REST_ENVELOPE_PREFIX);
}

function sealAtRestEnvelope(plaintext, key, context, generation = '') {
    if (generation && !validKeyVersion(generation)) throw new Error('Invalid encryption key generation.');
    return AT_REST_ENVELOPE_PREFIX + (generation ? generation + '$' : '')
        + sealEnvelope(plaintext, key, getAtRestAad(context, generation));
}

function sealEnvelope(plaintext, key, aad) {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    if (aad) cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

function decodeCanonicalBase64(value) {
    const input = typeof value === 'string' ? value.trim() : '';
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(input)) return null;
    const payload = Buffer.from(input, 'base64');
    const canonical = payload.toString('base64');
    return canonical === input || canonical.replace(/=+$/, '') === input ? payload : null;
}

function openEnvelope(encoded, keys, aad) {
    const payload = decodeCanonicalBase64(encoded);
    if (!payload || payload.length <= IV_BYTES + TAG_BYTES) return null;
    const iv = payload.subarray(0, IV_BYTES);
    const tag = payload.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const ciphertext = payload.subarray(IV_BYTES + TAG_BYTES);
    for (const key of keys) {
        try {
            const decipher = createDecipheriv('aes-256-gcm', key, iv);
            if (aad) decipher.setAAD(aad);
            decipher.setAuthTag(tag);
            return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
        } catch {
            // Only return authenticated plaintext from a matching key.
        }
    }
    return null;
}

module.exports = { AT_REST_ENVELOPE_PREFIX, decodeCanonicalBase64, getAtRestAad, openEnvelope, readAtRestEnvelope, readVersionedEnvelope, sealAtRestEnvelope, sealEnvelope };
