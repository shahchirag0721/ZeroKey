const crypto = require('node:crypto');

const ADMIN_AUDIT_EXPORT_SIGNING_ALGORITHM = 'hmac-sha256';

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 200) {
    return String(value || '').trim().slice(0, maxLength);
}

function stableCanonicalize(value) {
    if (Array.isArray(value)) {
        return value.map((entry) => stableCanonicalize(entry));
    }
    if (!value || typeof value !== 'object') {
        return value;
    }
    const output = {};
    const input = toObjectOrEmpty(value);
    Object.keys(input)
        .sort((left, right) => left.localeCompare(right))
        .forEach((key) => {
            output[key] = stableCanonicalize(input[key]);
        });
    return output;
}

function safeJsonString(value) {
    try {
        return JSON.stringify(value ?? {});
    } catch {
        return '{}';
    }
}

function sha256Base64Url(value) {
    return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('base64url');
}

function hmacSha256Hex(secret, value) {
    return crypto.createHmac('sha256', String(secret || '')).update(String(value || ''), 'utf8').digest('hex');
}

function safeCompareStrings(left, right) {
    const a = String(left || '');
    const b = String(right || '');
    if (!a || !b) return false;
    const aBuffer = Buffer.from(a, 'utf8');
    const bBuffer = Buffer.from(b, 'utf8');
    if (aBuffer.length !== bBuffer.length) return false;
    return crypto.timingSafeEqual(aBuffer, bBuffer);
}

function normalizeAuditExportKeyId(value) {
    const safe = sanitizeText(value, 120);
    if (!safe) return 'admin-audit-export-local-v1';
    return safe;
}

function normalizeSigningSecret(value) {
    return String(value || '').trim();
}

function resolveAdminAuditExportSigningConfig() {
    const keyId = normalizeAuditExportKeyId(process.env.ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID);
    const currentSecret = normalizeSigningSecret(process.env.ADMIN_AUDIT_EXPORT_SIGNING_SECRET);
    const previousSecrets = [
        process.env.ADMIN_AUDIT_EXPORT_SIGNING_PREVIOUS_SECRET,
        ...String(process.env.ADMIN_AUDIT_EXPORT_SIGNING_PREVIOUS_SECRETS || '')
            .split(',')
            .map((entry) => normalizeSigningSecret(entry))
            .filter(Boolean),
    ]
        .map((entry) => normalizeSigningSecret(entry))
        .filter(Boolean);
    const verifySecrets = [currentSecret, ...previousSecrets]
        .map((entry) => normalizeSigningSecret(entry))
        .filter(Boolean);
    return {
        algorithm: ADMIN_AUDIT_EXPORT_SIGNING_ALGORITHM,
        keyId,
        currentSecret,
        verifySecrets,
    };
}

function buildCanonicalAuditExportPayload(payload) {
    return safeJsonString(stableCanonicalize(payload));
}

function createSignedAuditExportEnvelope(payload, options = {}) {
    const config = options.config || resolveAdminAuditExportSigningConfig();
    const payloadObject = toObjectOrEmpty(payload);
    const canonicalPayload = buildCanonicalAuditExportPayload(payloadObject);
    const payloadDigest = sha256Base64Url(canonicalPayload);

    const signingSecret = normalizeSigningSecret(options.signingSecret || config.currentSecret);
    if (!signingSecret) {
        return {
            ok: false,
            code: 'ADMIN_AUDIT_EXPORT_SIGNING_NOT_CONFIGURED',
            error: 'Admin audit export signing secret is not configured.',
        };
    }

    const signature = hmacSha256Hex(signingSecret, canonicalPayload);
    const signedExport = {
        ...payloadObject,
        signature: {
            algorithm: ADMIN_AUDIT_EXPORT_SIGNING_ALGORITHM,
            keyId: normalizeAuditExportKeyId(options.keyId || config.keyId),
            payloadDigest,
            value: signature,
        },
    };
    return {
        ok: true,
        signedExport,
        signature: signedExport.signature,
    };
}

function verifySignedAuditExportEnvelope(input, options = {}) {
    const config = options.config || resolveAdminAuditExportSigningConfig();
    const signedExport = toObjectOrEmpty(input);
    const signature = toObjectOrEmpty(signedExport.signature);
    const algorithm = sanitizeText(signature.algorithm, 60).toLowerCase();
    const signatureValue = sanitizeText(signature.value, 4096).toLowerCase();
    const providedPayloadDigest = sanitizeText(signature.payloadDigest, 4096);
    const keyId = normalizeAuditExportKeyId(signature.keyId || config.keyId);

    const payload = { ...signedExport };
    delete payload.signature;
    const canonicalPayload = buildCanonicalAuditExportPayload(payload);
    const computedPayloadDigest = sha256Base64Url(canonicalPayload);
    const digestValid = safeCompareStrings(providedPayloadDigest, computedPayloadDigest);

    const verifySecrets = Array.isArray(options.verifySecrets)
        ? options.verifySecrets.map((entry) => normalizeSigningSecret(entry)).filter(Boolean)
        : config.verifySecrets;

    let signatureValid = false;
    if (algorithm === ADMIN_AUDIT_EXPORT_SIGNING_ALGORITHM && signatureValue && verifySecrets.length > 0) {
        for (const secret of verifySecrets) {
            const expected = hmacSha256Hex(secret, canonicalPayload);
            if (safeCompareStrings(signatureValue, expected)) {
                signatureValid = true;
                break;
            }
        }
    }

    const valid = Boolean(
        signatureValid
        && digestValid
        && algorithm === ADMIN_AUDIT_EXPORT_SIGNING_ALGORITHM
    );

    const reasons = [];
    if (algorithm !== ADMIN_AUDIT_EXPORT_SIGNING_ALGORITHM) reasons.push('unsupported_algorithm');
    if (!signatureValue) reasons.push('missing_signature');
    if (!providedPayloadDigest) reasons.push('missing_payload_digest');
    if (!digestValid && providedPayloadDigest) reasons.push('payload_digest_mismatch');
    if (!signatureValid && signatureValue) reasons.push('signature_mismatch');
    if (verifySecrets.length < 1) reasons.push('no_verify_secret_configured');

    return {
        valid,
        algorithm: algorithm || ADMIN_AUDIT_EXPORT_SIGNING_ALGORITHM,
        keyId,
        payloadDigest: providedPayloadDigest,
        computedPayloadDigest,
        signaturePresent: Boolean(signatureValue),
        reason: reasons.join('|'),
    };
}

module.exports = {
    ADMIN_AUDIT_EXPORT_SIGNING_ALGORITHM,
    resolveAdminAuditExportSigningConfig,
    buildCanonicalAuditExportPayload,
    createSignedAuditExportEnvelope,
    verifySignedAuditExportEnvelope,
};

