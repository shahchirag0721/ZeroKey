const crypto = require('node:crypto');
const { isBase64 } = require('../../lib/security');

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 4096) {
    return String(value || '').trim().slice(0, maxLength);
}

function normalizeSignatureValue(input) {
    const safe = sanitizeText(input, 8192);
    if (!safe) {
        return {
            algorithm: 'unknown',
            signature: '',
            raw: '',
        };
    }
    const separatorIndex = safe.indexOf(':');
    if (separatorIndex > 0 && separatorIndex < safe.length - 1) {
        const algorithm = sanitizeText(safe.slice(0, separatorIndex), 64).toLowerCase();
        const signature = sanitizeText(safe.slice(separatorIndex + 1), 8192);
        return {
            algorithm,
            signature,
            raw: safe,
        };
    }
    return {
        algorithm: 'ed25519',
        signature: safe,
        raw: safe,
    };
}

function stableCanonicalize(value) {
    if (value === null || value === undefined) return 'null';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) return 'null';
        return JSON.stringify(value);
    }
    if (typeof value === 'string') return JSON.stringify(value);
    if (Array.isArray(value)) {
        return `[${value.map((entry) => stableCanonicalize(entry)).join(',')}]`;
    }
    if (typeof value === 'object') {
        const keys = Object.keys(value).sort();
        const pairs = [];
        for (const key of keys) {
            pairs.push(`${JSON.stringify(key)}:${stableCanonicalize(value[key])}`);
        }
        return `{${pairs.join(',')}}`;
    }
    return 'null';
}

function stripSignatureField(payload, fieldName) {
    const source = toObjectOrEmpty(payload);
    const clone = JSON.parse(JSON.stringify(source));
    if (clone && typeof clone === 'object' && !Array.isArray(clone)) {
        delete clone[fieldName];
    }
    return clone;
}

function buildItemEnvelopeSigningPayloadV3(parsedEnvelope) {
    const stripped = stripSignatureField(parsedEnvelope, 'clientSignature');
    return `zerokey-org-item-envelope-v3-signature\n${stableCanonicalize(stripped)}`;
}

function buildGrantEnvelopeSigningPayloadV3(parsedEnvelope) {
    const stripped = stripSignatureField(parsedEnvelope, 'issuerSignature');
    return `zerokey-org-vault-grant-v3-signature\n${stableCanonicalize(stripped)}`;
}

function verifyDetachedEd25519Signature(payloadText, signatureBase64, publicKeyBase64) {
    if (!payloadText) {
        return {
            ok: false,
            status: 'invalid_payload',
            reason: 'signature payload text is empty.',
        };
    }
    const safePublicKey = sanitizeText(publicKeyBase64, 32768);
    if (!safePublicKey || !isBase64(safePublicKey)) {
        return {
            ok: false,
            status: 'missing_key',
            reason: 'public key is not available in base64 format.',
        };
    }
    const safeSignature = sanitizeText(signatureBase64, 8192);
    if (!safeSignature || !isBase64(safeSignature)) {
        return {
            ok: false,
            status: 'invalid_signature',
            reason: 'signature must be base64 encoded.',
        };
    }
    try {
        const verified = crypto.verify(
            null,
            Buffer.from(payloadText, 'utf8'),
            {
                key: Buffer.from(safePublicKey, 'base64'),
                format: 'der',
                type: 'spki',
            },
            Buffer.from(safeSignature, 'base64')
        );
        return {
            ok: Boolean(verified),
            status: verified ? 'verified' : 'invalid_signature',
            reason: verified ? '' : 'signature verification failed.',
        };
    } catch (error) {
        return {
            ok: false,
            status: 'verification_error',
            reason: sanitizeText(error?.message, 256) || 'signature verification error.',
        };
    }
}

function verifyOrganizationItemEnvelopeSignatureV3(input = {}) {
    const parsedEnvelope = toObjectOrEmpty(input.parsedEnvelope);
    const normalized = normalizeSignatureValue(parsedEnvelope.clientSignature);
    if (!normalized.signature) {
        return {
            ok: false,
            status: 'missing_signature',
            reason: 'item envelope clientSignature is missing.',
            algorithm: 'unknown',
        };
    }
    if (!['ed25519'].includes(normalized.algorithm)) {
        return {
            ok: false,
            status: 'unsupported_algorithm',
            reason: `unsupported signature algorithm: ${normalized.algorithm}.`,
            algorithm: normalized.algorithm,
        };
    }
    const payload = buildItemEnvelopeSigningPayloadV3(parsedEnvelope);
    const verification = verifyDetachedEd25519Signature(payload, normalized.signature, input.publicKeyBase64);
    return {
        ...verification,
        algorithm: normalized.algorithm,
        payloadDigest: crypto.createHash('sha256').update(payload, 'utf8').digest('base64url'),
    };
}

function verifyOrganizationGrantEnvelopeSignatureV3(input = {}) {
    const parsedEnvelope = toObjectOrEmpty(input.parsedEnvelope);
    const normalized = normalizeSignatureValue(parsedEnvelope.issuerSignature);
    if (!normalized.signature) {
        return {
            ok: false,
            status: 'missing_signature',
            reason: 'grant envelope issuerSignature is missing.',
            algorithm: 'unknown',
        };
    }
    if (!['ed25519'].includes(normalized.algorithm)) {
        return {
            ok: false,
            status: 'unsupported_algorithm',
            reason: `unsupported signature algorithm: ${normalized.algorithm}.`,
            algorithm: normalized.algorithm,
        };
    }
    const payload = buildGrantEnvelopeSigningPayloadV3(parsedEnvelope);
    const verification = verifyDetachedEd25519Signature(payload, normalized.signature, input.publicKeyBase64);
    return {
        ...verification,
        algorithm: normalized.algorithm,
        payloadDigest: crypto.createHash('sha256').update(payload, 'utf8').digest('base64url'),
    };
}

module.exports = {
    normalizeSignatureValue,
    stableCanonicalize,
    buildItemEnvelopeSigningPayloadV3,
    buildGrantEnvelopeSigningPayloadV3,
    verifyOrganizationItemEnvelopeSignatureV3,
    verifyOrganizationGrantEnvelopeSignatureV3,
};
