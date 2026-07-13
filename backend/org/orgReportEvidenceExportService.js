const crypto = require('node:crypto');
const { stableCanonicalize } = require('./v3/signatureAdapter');

const ORG_REPORT_EVIDENCE_EXPORT_SIGNING_ALGORITHM = 'hmac-sha256';

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 200) {
    return String(value || '').trim().slice(0, maxLength);
}

function normalizeEvidenceExportKeyId(value) {
    const safe = sanitizeText(value, 120);
    if (!safe) return 'org-evidence-export-local-v1';
    return safe;
}

function normalizeSigningSecret(value) {
    return String(value || '').trim();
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

function resolveOrgReportEvidenceExportSigningConfig() {
    const keyId = normalizeEvidenceExportKeyId(process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID);
    const currentSecret = normalizeSigningSecret(process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET);
    const previousSecrets = [
        process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_PREVIOUS_SECRET,
        ...String(process.env.ORG_REPORT_EVIDENCE_EXPORT_SIGNING_PREVIOUS_SECRETS || '')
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
        algorithm: ORG_REPORT_EVIDENCE_EXPORT_SIGNING_ALGORITHM,
        keyId,
        currentSecret,
        verifySecrets,
    };
}

function buildCanonicalEvidencePackExportPayload(payload) {
    return stableCanonicalize(toObjectOrEmpty(payload));
}

function createSignedEvidencePackExportEnvelope(payload, options = {}) {
    const config = options.config || resolveOrgReportEvidenceExportSigningConfig();
    const payloadObject = toObjectOrEmpty(payload);
    const canonicalPayload = buildCanonicalEvidencePackExportPayload(payloadObject);
    const payloadDigest = sha256Base64Url(canonicalPayload);

    const signingSecret = normalizeSigningSecret(options.signingSecret || config.currentSecret);
    if (!signingSecret) {
        return {
            ok: false,
            code: 'ORG_REPORT_EVIDENCE_EXPORT_SIGNING_NOT_CONFIGURED',
            error: 'Evidence-pack export signing secret is not configured.',
        };
    }

    const signature = hmacSha256Hex(signingSecret, canonicalPayload);
    const signedExport = {
        ...payloadObject,
        signature: {
            algorithm: ORG_REPORT_EVIDENCE_EXPORT_SIGNING_ALGORITHM,
            keyId: normalizeEvidenceExportKeyId(options.keyId || config.keyId),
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

function verifySignedEvidencePackExportEnvelope(input, options = {}) {
    const config = options.config || resolveOrgReportEvidenceExportSigningConfig();
    const signedExport = toObjectOrEmpty(input);
    const signature = toObjectOrEmpty(signedExport.signature);
    const algorithm = sanitizeText(signature.algorithm, 60).toLowerCase();
    const signatureValue = sanitizeText(signature.value, 4096).toLowerCase();
    const providedPayloadDigest = sanitizeText(signature.payloadDigest, 4096);
    const keyId = normalizeEvidenceExportKeyId(signature.keyId || config.keyId);

    const payload = { ...signedExport };
    delete payload.signature;
    const canonicalPayload = buildCanonicalEvidencePackExportPayload(payload);
    const computedPayloadDigest = sha256Base64Url(canonicalPayload);
    const digestValid = safeCompareStrings(providedPayloadDigest, computedPayloadDigest);

    const verifySecrets = Array.isArray(options.verifySecrets)
        ? options.verifySecrets.map((entry) => normalizeSigningSecret(entry)).filter(Boolean)
        : config.verifySecrets;

    let signatureValid = false;
    if (algorithm === ORG_REPORT_EVIDENCE_EXPORT_SIGNING_ALGORITHM && signatureValue && verifySecrets.length > 0) {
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
        && algorithm === ORG_REPORT_EVIDENCE_EXPORT_SIGNING_ALGORITHM
    );

    const reasons = [];
    if (algorithm !== ORG_REPORT_EVIDENCE_EXPORT_SIGNING_ALGORITHM) reasons.push('unsupported_algorithm');
    if (!signatureValue) reasons.push('missing_signature');
    if (!providedPayloadDigest) reasons.push('missing_payload_digest');
    if (!digestValid && providedPayloadDigest) reasons.push('payload_digest_mismatch');
    if (!signatureValid && signatureValue) reasons.push('signature_mismatch');
    if (verifySecrets.length < 1) reasons.push('no_verify_secret_configured');

    return {
        valid,
        algorithm: algorithm || ORG_REPORT_EVIDENCE_EXPORT_SIGNING_ALGORITHM,
        keyId,
        payloadDigest: providedPayloadDigest,
        computedPayloadDigest,
        signaturePresent: Boolean(signatureValue),
        reason: reasons.join('|'),
    };
}

module.exports = {
    ORG_REPORT_EVIDENCE_EXPORT_SIGNING_ALGORITHM,
    resolveOrgReportEvidenceExportSigningConfig,
    buildCanonicalEvidencePackExportPayload,
    createSignedEvidencePackExportEnvelope,
    verifySignedEvidencePackExportEnvelope,
};
