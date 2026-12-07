const { isBase64 } = require('./security');

const MAX_ENCRYPTED_FIELD_LENGTH = Number(process.env.VAULT_MAX_ENCRYPTED_FIELD_LENGTH || (256 * 1024));
const MAX_ENCRYPTED_NONCE_LENGTH = Number(process.env.VAULT_MAX_ENCRYPTED_NONCE_LENGTH || 1024);
const VAULT_ENCRYPTED_FIELD_PAIRS = [
    { ciphertext: 'siteEncrypted', nonce: 'siteNonce', required: true },
    { ciphertext: 'usernameEncrypted', nonce: 'usernameNonce', required: true },
    { ciphertext: 'passwordEncrypted', nonce: 'passwordNonce', required: true },
    { ciphertext: 'totpSecretEncrypted', nonce: 'totpSecretNonce', required: false },
    { ciphertext: 'urlEncrypted', nonce: 'urlNonce', required: false },
    { ciphertext: 'notesEncrypted', nonce: 'notesNonce', required: false },
];
const VAULT_ENCRYPTED_FIELD_NAMES = VAULT_ENCRYPTED_FIELD_PAIRS.flatMap(({ ciphertext, nonce }) => [ciphertext, nonce]);

function hasValue(value) {
    return value !== undefined && value !== null && value !== '';
}

function validateEncryptedField(name, value, required = true) {
    if (!hasValue(value)) {
        return required ? `${name} is required` : null;
    }
    if (typeof value !== 'string' || !isBase64(value)) {
        return `${name} must be base64 encoded`;
    }
    const maxLength = name.toLowerCase().includes('nonce')
        ? MAX_ENCRYPTED_NONCE_LENGTH
        : MAX_ENCRYPTED_FIELD_LENGTH;
    return value.length > maxLength ? `${name} must be ${maxLength} characters or less` : null;
}

function getVaultEncryptedFieldErrors(payload, { create = false, existing = null, reencrypt = false } = {}) {
    const errors = [];
    for (const { ciphertext, nonce, required } of VAULT_ENCRYPTED_FIELD_PAIRS) {
        const containsCiphertext = Object.hasOwn(payload, ciphertext);
        const containsNonce = Object.hasOwn(payload, nonce);
        const existingPair = existing && (hasValue(existing[ciphertext]) || hasValue(existing[nonce]));
        const requiresReplacement = reencrypt && existingPair;
        if (!create && !containsCiphertext && !containsNonce && !requiresReplacement) continue;

        const nextCiphertext = payload[ciphertext];
        const nextNonce = payload[nonce];
        if ((!create && containsCiphertext !== containsNonce)
            || (requiresReplacement && !containsCiphertext)
            || hasValue(nextCiphertext) !== hasValue(nextNonce)) {
            errors.push(`${ciphertext} and ${nonce} must be supplied together`);
            continue;
        }

        const pairError = validateEncryptedField(ciphertext, nextCiphertext, required)
            || validateEncryptedField(nonce, nextNonce, required);
        if (pairError) {
            errors.push(pairError);
            continue;
        }
        if (!existingPair || !hasValue(nextCiphertext)) continue;

        const sameCiphertext = nextCiphertext === existing[ciphertext];
        const sameNonce = nextNonce === existing[nonce];
        if (sameCiphertext !== sameNonce || (requiresReplacement && sameCiphertext)) {
            errors.push(`${ciphertext} requires fresh ciphertext and a fresh ${nonce}`);
        }
    }
    return errors;
}

module.exports = { VAULT_ENCRYPTED_FIELD_NAMES, getVaultEncryptedFieldErrors, validateEncryptedField };
