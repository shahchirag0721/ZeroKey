const { createHash, randomBytes } = require('node:crypto');
const { looksLikePlaceholderSecret } = require('./securityAlertSigning');

const KEY_VERSION = /^[a-zA-Z0-9_-]{1,32}$/;
const MAX_LEGACY_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const warnedFallbacks = new Set();
const WEAK_SECRETS = new Set([
    'changeme', 'change-me', 'change_me', 'default', 'dev', 'dev-secret', 'development',
    'password', 'secret', 'supersecret', 'test', 'zerokey',
]);

function production(env = process.env) {
    return String(env.NODE_ENV || '').trim().toLowerCase() === 'production'
        || String(env.APP_ENV || '').trim().toLowerCase() === 'production';
}

function secretValue(name, env = process.env) {
    return String(env[name] || '').trim();
}

function requireSecret(name, fallback, minLength = 16) {
    const value = secretValue(name);
    if (value.length >= minLength) return value;
    if (!production() && fallback) {
        const legacy = secretValue(fallback);
        if (legacy.length >= minLength) {
            if (!warnedFallbacks.has(name)) {
                warnedFallbacks.add(name);
                console.warn('[security] Development fallback configured for ' + name);
            }
            return legacy;
        }
    }
    throw new Error('Missing required secret: ' + name);
}

function splitSecretList(value) {
    return String(value || '').split(',').map(item => item.trim()).filter(Boolean);
}

function legacySecretAliases(name) {
    const aliases = [name + '_LEGACY_VALUES', name + '_LEGACY_KEYS'];
    if (name.endsWith('_KEY')) aliases.push(name.slice(0, -4) + '_LEGACY_KEYS');
    if (name.endsWith('_PEPPER')) aliases.push(name + '_LEGACY_PEPPERS', name.slice(0, -7) + '_LEGACY_PEPPERS');
    return aliases;
}

function legacyWindowIsOpen(env = process.env, now = Date.now()) {
    const until = Date.parse(secretValue('SECRET_LEGACY_UNTIL', env));
    return Number.isFinite(until) && until > now && until - now <= MAX_LEGACY_WINDOW_MS;
}

function readLegacySecretValues(name, env = process.env, now = Date.now()) {
    const deadline = secretValue('SECRET_LEGACY_UNTIL', env);
    if ((deadline || production(env)) && !legacyWindowIsOpen(env, now)) return [];
    const values = legacySecretAliases(name).flatMap(alias => splitSecretList(env[alias]));
    return [...new Set(values.filter(value => value.length >= 16))].slice(0, 4);
}

function deriveKeyFromSecret(source) {
    return createHash('sha256').update(source).digest();
}

function legacyKeyRing(name, fallback) {
    return [...new Set([requireSecret(name, fallback), ...readLegacySecretValues(name)])].map(deriveKeyFromSecret);
}

function validKeyVersion(version) {
    return typeof version === 'string' && KEY_VERSION.test(version);
}

function looksLikeWeakSecret(value) {
    const normalized = String(value || '').trim().toLowerCase();
    return Boolean(normalized) && (WEAK_SECRETS.has(normalized) || /^supersecret[a-z0-9_-]{0,20}$/.test(normalized) || looksLikePlaceholderSecret(normalized));
}

function isStrongGeneratedSecret(value) {
    if (typeof value !== 'string' || looksLikeWeakSecret(value)) return false;
    const hex = /^[0-9a-f]{64,}$/i.test(value) && value.length % 2 === 0;
    const bytes = Buffer.from(value, hex ? 'hex' : 'base64');
    if (!hex && bytes.toString('base64') !== value && bytes.toString('base64url') !== value) return false;
    return bytes.length >= 32 && new Set(bytes).size >= 16;
}

function generateSecret() {
    return randomBytes(32).toString('base64');
}

function configuredCredentialValues(env = process.env) {
    const protectedValues = new Set();
    for (const [key, value] of Object.entries(env)) {
        if (typeof value !== 'string') continue;
        if (/(?:_KEY|_SECRET|_PEPPER|_PASSWORD|_TOKEN|_CREDENTIALS|_LEGACY_KEYS|_LEGACY_PEPPERS|_LEGACY_VALUES)$/.test(key)) {
            for (const candidate of splitSecretList(value)) {
                if (candidate.length >= 12) protectedValues.add(candidate);
            }
        }
        if (/^(?:DATABASE|REDIS|DIRECT|SHADOW_DATABASE|SMTP)_URL$/.test(key)) {
            try {
                const encoded = new URL(value).password;
                const decoded = decodeURIComponent(encoded);
                if (encoded.length >= 8 && decoded.length >= 8) {
                    protectedValues.add(encoded);
                    protectedValues.add(decoded);
                }
            } catch {
                // Invalid URLs are diagnosed separately.
            }
        }
    }
    return [...protectedValues];
}

function redactSensitiveText(value) {
    if (typeof value !== 'string') return '[redacted]';
    let result = value
        .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, '[redacted authorization]')
        .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@/gi, '[redacted connection]@')
        .replace(/[\w.!#$%&'*+/=?^_`{|}~-]+@[\w.-]+\.[a-z]{2,}/gi, '[redacted email]');
    for (const secret of configuredCredentialValues().sort((left, right) => right.length - left.length)) {
        result = result.replaceAll(secret, '[redacted]');
    }
    return result;
}

// Callers pass a fixed operation label. Never pass raw errors, request values, or payloads.
function logFailure(operation) {
    console.error('[zerokey] Operation failed', redactSensitiveText(operation));
}

module.exports = {
    configuredCredentialValues, deriveKeyFromSecret, generateSecret, isStrongGeneratedSecret, legacyKeyRing, legacySecretAliases,
    legacyWindowIsOpen, logFailure, looksLikeWeakSecret, production, readLegacySecretValues, redactSensitiveText, requireSecret,
    secretValue, splitSecretList, validKeyVersion,
};
