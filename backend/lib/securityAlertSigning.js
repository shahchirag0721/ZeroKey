const crypto = require('node:crypto');

const SIGNATURE_VERSION = 'v1';

function normalizeAlertSecret(value) {
    return String(value || '').trim();
}

function looksLikePlaceholderSecret(value) {
    const normalized = normalizeAlertSecret(value).toLowerCase();
    if (!normalized) return false;
    return (
        normalized.includes('changeme')
        || normalized.includes('replace')
        || normalized.includes('placeholder')
        || normalized.includes('<')
        || normalized.includes('>')
        || normalized.includes('example')
    );
}

function createAlertSignature({ body, timestamp, secret }) {
    const safeBody = String(body || '');
    const safeTimestamp = String(timestamp || '').trim();
    const safeSecret = normalizeAlertSecret(secret);
    if (!safeBody || !safeTimestamp || !safeSecret) return '';

    const message = `${safeTimestamp}.${safeBody}`;
    return crypto
        .createHmac('sha256', safeSecret)
        .update(message, 'utf8')
        .digest('hex');
}

function createSignedAlertHeaders({ body, secret, keyId, timestamp }) {
    const issuedAt = String(timestamp || Math.floor(Date.now() / 1000)).trim();
    const signatureHex = createAlertSignature({
        body,
        timestamp: issuedAt,
        secret,
    });
    if (!signatureHex) {
        return {
            timestamp: issuedAt,
            signature: '',
            headers: {},
        };
    }

    const headers = {
        'x-zerokey-alert-timestamp': issuedAt,
        'x-zerokey-alert-signature': `${SIGNATURE_VERSION}=${signatureHex}`,
    };
    const safeKeyId = String(keyId || '').trim();
    if (safeKeyId) {
        headers['x-zerokey-alert-key-id'] = safeKeyId;
    }

    return {
        timestamp: issuedAt,
        signature: signatureHex,
        headers,
    };
}

module.exports = {
    SIGNATURE_VERSION,
    normalizeAlertSecret,
    looksLikePlaceholderSecret,
    createAlertSignature,
    createSignedAlertHeaders,
};
