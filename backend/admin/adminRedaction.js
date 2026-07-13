const DEFAULT_ADMIN_SECRET_KEYS = new Set([
    'password',
    'passphrase',
    'masterpassword',
    'totpsecret',
    'totpseed',
    'privatekey',
    'vaultkey',
    'rootkey',
    'sharedvaultkey',
    'wrappedsharedvaultkey',
    'wrappeditemkey',
    'rawsecret',
    'clientsecret',
    'apikey',
    'apitoken',
    'accesstoken',
    'refreshtoken',
    'authorization',
    'webhooksecret',
    'sctoken',
    'samlprivatekey',
    'oidcclientsecret',
    'billingproviderapikey',
    'recoverysecret',
    'seed',
    'secret',
    'token',
]);

function sanitizeText(value, maxLength = 200) {
    return String(value || '').trim().slice(0, maxLength);
}

function normalizeSensitiveKeyName(value) {
    return sanitizeText(value, 120).toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function isSensitiveKeyName(value) {
    const normalized = normalizeSensitiveKeyName(value);
    if (!normalized) return false;
    if (DEFAULT_ADMIN_SECRET_KEYS.has(normalized)) return true;
    if (normalized.endsWith('secret')) return true;
    if (normalized.endsWith('token')) return true;
    if (normalized.endsWith('key') && normalized !== 'id') return true;
    return false;
}

function redactAdminSensitivePayload(value) {
    if (Array.isArray(value)) {
        return value.map((row) => redactAdminSensitivePayload(row));
    }
    if (!value || typeof value !== 'object') {
        return value;
    }
    const output = {};
    for (const [key, child] of Object.entries(value)) {
        if (isSensitiveKeyName(key)) {
            output[key] = '[redacted]';
            continue;
        }
        output[key] = redactAdminSensitivePayload(child);
    }
    return output;
}

function collectAdminSensitiveKeyPaths(value, basePath = 'payload', sink = []) {
    if (!value || typeof value !== 'object') return sink;
    if (Array.isArray(value)) {
        value.forEach((row, index) => collectAdminSensitiveKeyPaths(row, `${basePath}[${index}]`, sink));
        return sink;
    }
    for (const [key, child] of Object.entries(value)) {
        const childPath = `${basePath}.${String(key || '')}`;
        if (isSensitiveKeyName(key)) {
            sink.push(childPath);
        }
        collectAdminSensitiveKeyPaths(child, childPath, sink);
    }
    return sink;
}

module.exports = {
    DEFAULT_ADMIN_SECRET_KEYS,
    normalizeSensitiveKeyName,
    isSensitiveKeyName,
    redactAdminSensitivePayload,
    collectAdminSensitiveKeyPaths,
};
