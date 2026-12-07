const crypto = require('node:crypto');

const ADMIN_SIEM_SIGNING_MODES = new Set(['off', 'monitor', 'enforce']);
const ADMIN_SIEM_SIGNING_ALGORITHM = 'hmac-sha256';

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 240) {
    return String(value || '').trim().slice(0, maxLength);
}

function clampInt(value, min, max, fallback = min) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function normalizeSigningMode(value) {
    const safe = sanitizeText(value, 32).toLowerCase();
    if (!ADMIN_SIEM_SIGNING_MODES.has(safe)) return 'monitor';
    return safe;
}

function resolveAdminSiemSigningMode() {
    return normalizeSigningMode(process.env.ADMIN_SIEM_SIGNING_MODE);
}

function normalizeSigningSecret(value) {
    return String(value || '').trim();
}

function normalizeSigningKeyId(value) {
    const safe = sanitizeText(value, 120);
    return safe || 'admin-siem-default-v1';
}

function resolveAdminSiemSigningConfig() {
    const currentSecret = normalizeSigningSecret(process.env.ADMIN_SIEM_SIGNING_SECRET);
    const previousSecrets = [
        process.env.ADMIN_SIEM_SIGNING_PREVIOUS_SECRET,
        ...String(process.env.ADMIN_SIEM_SIGNING_PREVIOUS_SECRETS || '')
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
        mode: resolveAdminSiemSigningMode(),
        keyId: normalizeSigningKeyId(process.env.ADMIN_SIEM_SIGNING_KEY_ID),
        currentSecret,
        verifySecrets,
    };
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

function hmacSha256Hex(secret, payload) {
    return crypto.createHmac('sha256', String(secret || '')).update(String(payload || ''), 'utf8').digest('hex');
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

function buildCanonicalEventPayload(input = {}) {
    const payload = {
        v: 1,
        organizationId: sanitizeText(input.organizationId, 120),
        actorMemberId: sanitizeText(input.actorMemberId, 120),
        actionType: sanitizeText(input.actionType, 120),
        targetType: sanitizeText(input.targetType, 120),
        targetId: sanitizeText(input.targetId, 120),
        sequence: clampInt(input.sequence, 1, 2147483647, 1),
        previousEventDigest: sanitizeText(input.previousEventDigest, 400),
        metadata: toObjectOrEmpty(input.metadata),
    };
    return safeJsonString(stableCanonicalize(payload));
}

function buildAdminSiemSequenceEnvelope(input = {}) {
    const config = input.config || resolveAdminSiemSigningConfig();
    const mode = normalizeSigningMode(input.mode || config.mode);
    if (mode === 'off') {
        return {
            ok: true,
            mode,
            envelope: null,
            canonicalPayload: '',
        };
    }

    const previousSequence = clampInt(input.previousSequence, 0, 2147483646, 0);
    const nextSequence = Number.isFinite(Number(input.sequence))
        ? clampInt(input.sequence, 1, 2147483647, previousSequence + 1)
        : clampInt(previousSequence + 1, 1, 2147483647, 1);
    const previousEventDigest = sanitizeText(input.previousEventDigest, 400);
    const canonicalPayload = buildCanonicalEventPayload({
        organizationId: input.organizationId,
        actorMemberId: input.actorMemberId,
        actionType: input.actionType,
        targetType: input.targetType,
        targetId: input.targetId,
        sequence: nextSequence,
        previousEventDigest,
        metadata: input.metadata,
    });
    const payloadDigest = sha256Base64Url(canonicalPayload);
    const eventDigest = sha256Base64Url(`${previousEventDigest || 'genesis'}:${payloadDigest}`);
    const signingSecret = normalizeSigningSecret(input.signingSecret || config.currentSecret);
    const keyId = normalizeSigningKeyId(input.keyId || config.keyId);
    const nowIso = sanitizeText(input.signedAt, 64) || new Date().toISOString();

    if (!signingSecret) {
        if (mode === 'enforce') {
            return {
                ok: false,
                enforce: true,
                mode,
                code: 'ADMIN_SIEM_SIGNING_NOT_CONFIGURED',
                error: 'Admin SIEM signing secret is not configured.',
            };
        }
        return {
            ok: true,
            mode,
            envelope: {
                v: 1,
                mode,
                sequence: nextSequence,
                previousEventDigest,
                payloadDigest,
                eventDigest,
                signatureApplied: false,
                signatureAlgorithm: ADMIN_SIEM_SIGNING_ALGORITHM,
                signatureKeyId: keyId,
                signature: '',
                signedAt: nowIso,
            },
            canonicalPayload,
        };
    }

    const signature = hmacSha256Hex(signingSecret, canonicalPayload);
    return {
        ok: true,
        mode,
        envelope: {
            v: 1,
            mode,
            sequence: nextSequence,
            previousEventDigest,
            payloadDigest,
            eventDigest,
            signatureApplied: true,
            signatureAlgorithm: ADMIN_SIEM_SIGNING_ALGORITHM,
            signatureKeyId: keyId,
            signature,
            signedAt: nowIso,
        },
        canonicalPayload,
    };
}

function verifyAdminSiemSequenceEnvelope(input = {}) {
    const config = input.config || resolveAdminSiemSigningConfig();
    const envelope = toObjectOrEmpty(input.envelope);
    const mode = normalizeSigningMode(config.mode);
    const sequence = clampInt(envelope.sequence, 1, 2147483647, 1);
    const previousEventDigest = sanitizeText(envelope.previousEventDigest, 400);
    const payloadDigest = sanitizeText(envelope.payloadDigest, 400);
    const eventDigest = sanitizeText(envelope.eventDigest, 400);
    const signatureApplied = envelope.signatureApplied === true;
    const signatureAlgorithm = sanitizeText(envelope.signatureAlgorithm, 60).toLowerCase();
    const signatureKeyId = normalizeSigningKeyId(envelope.signatureKeyId || config.keyId);
    const signature = sanitizeText(envelope.signature, 4096).toLowerCase();

    const canonicalPayload = buildCanonicalEventPayload({
        organizationId: input.organizationId,
        actorMemberId: input.actorMemberId,
        actionType: input.actionType,
        targetType: input.targetType,
        targetId: input.targetId,
        sequence,
        previousEventDigest,
        metadata: input.metadata,
    });
    const computedPayloadDigest = sha256Base64Url(canonicalPayload);
    const computedEventDigest = sha256Base64Url(`${previousEventDigest || 'genesis'}:${computedPayloadDigest}`);

    const configuredSecrets = Array.isArray(input.verifySecrets) ? input.verifySecrets : config.verifySecrets;
    const verifySecrets = Array.isArray(configuredSecrets)
        ? configuredSecrets.map((entry) => normalizeSigningSecret(entry)).filter(Boolean)
        : [];

    let signatureValid = false;
    if (signatureApplied && signatureAlgorithm === ADMIN_SIEM_SIGNING_ALGORITHM && /^[a-f0-9]{64}$/.test(signature)) {
        for (const secret of verifySecrets) {
            const expected = hmacSha256Hex(secret, canonicalPayload);
            if (safeCompareStrings(signature, expected)) {
                signatureValid = true;
                break;
            }
        }
    }

    const payloadDigestValid = safeCompareStrings(payloadDigest, computedPayloadDigest);
    const eventDigestValid = safeCompareStrings(eventDigest, computedEventDigest);
    const signatureExpected = mode === 'enforce' || signatureApplied;
    const valid = payloadDigestValid && eventDigestValid && (signatureExpected ? signatureValid : !signature);

    const reasons = [];
    if (!payloadDigestValid) reasons.push('payload_digest_mismatch');
    if (!eventDigestValid) reasons.push('event_digest_mismatch');
    if (signatureExpected && !signatureApplied) reasons.push('signature_missing');
    if (!signatureApplied && signature) reasons.push('unexpected_signature');
    if (signatureApplied && signatureAlgorithm !== ADMIN_SIEM_SIGNING_ALGORITHM) reasons.push('unsupported_algorithm');
    if (signatureApplied && !signature) reasons.push('signature_missing');
    if (signatureApplied && !signatureValid) reasons.push('signature_mismatch');
    if (signatureApplied && verifySecrets.length < 1) reasons.push('no_verify_secret_configured');

    return {
        valid,
        mode,
        sequence,
        previousEventDigest,
        signatureApplied,
        signatureAlgorithm: signatureAlgorithm || ADMIN_SIEM_SIGNING_ALGORITHM,
        signatureKeyId,
        payloadDigest,
        computedPayloadDigest,
        eventDigest,
        computedEventDigest,
        reason: reasons.join('|'),
    };
}

module.exports = {
    ADMIN_SIEM_SIGNING_ALGORITHM,
    resolveAdminSiemSigningMode,
    resolveAdminSiemSigningConfig,
    buildAdminSiemSequenceEnvelope,
    verifyAdminSiemSequenceEnvelope,
};

