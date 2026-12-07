const crypto = require('node:crypto');
const { isBase64 } = require('../../lib/security');
const { ORGANIZATION_SIGNATURE_DOMAINS, organizationSigningText, stableCanonicalize } = require('./organizationSignatureContract.mjs');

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
    return organizationSigningText(ORGANIZATION_SIGNATURE_DOMAINS.item, stripped);
}

function buildGrantEnvelopeSigningPayloadV3(parsedEnvelope) {
    const stripped = stripSignatureField(parsedEnvelope, 'issuerSignature');
    return organizationSigningText(ORGANIZATION_SIGNATURE_DOMAINS.grant, stripped);
}

function importCanonicalSpki(publicKey, algorithm) {
    if (typeof publicKey !== 'string' || publicKey.length > 128 || !isBase64(publicKey)) return null;
    try {
        const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
        if (key.asymmetricKeyType !== algorithm || key.export({ format: 'der', type: 'spki' }).toString('base64') !== publicKey) return null;
        return key;
    } catch {
        return null;
    }
}

function buildMemberKeyRegistrationSigningPayload({ organizationId, memberId, keyPurpose, publicKey, previousFingerprint }) {
    const registration = { organizationId, memberId, keyPurpose, publicKey, previousFingerprint };
    return organizationSigningText(ORGANIZATION_SIGNATURE_DOMAINS.memberKey, registration);
}

function verifyOrganizationMemberKeyRegistration(input) {
    const { keyPurpose, publicKey, signature, signingPublicKey } = input;
    if (keyPurpose !== 'encryption' && keyPurpose !== 'signing') {
        return { ok: false, error: 'Unsupported organization member key purpose.' };
    }
    const algorithm = keyPurpose === 'encryption' ? 'x25519' : 'ed25519';
    const key = importCanonicalSpki(publicKey, algorithm);
    if (!key) return { ok: false, error: `publicKey must be a canonical ${algorithm} SPKI key in base64.` };
    const verification = verifyDetachedEd25519Signature(
        buildMemberKeyRegistrationSigningPayload(input),
        signature,
        keyPurpose === 'signing' ? publicKey : signingPublicKey,
    );
    if (!verification.ok) return { ok: false, error: 'A valid member Ed25519 registration signature is required.' };
    return { ok: true, fingerprint: crypto.createHash('sha256').update(publicKey, 'utf8').digest('base64url') };
}

function verifyDetachedEd25519Signature(payloadText, signatureBase64, publicKeyBase64) {
    if (!payloadText) {
        return {
            ok: false,
            status: 'invalid_payload',
            reason: 'signature payload text is empty.',
        };
    }
    const publicKey = importCanonicalSpki(publicKeyBase64, 'ed25519');
    if (!publicKey) {
        return {
            ok: false,
            status: 'missing_key',
            reason: 'A canonical Ed25519 SPKI public key is required.',
        };
    }
    const signature = typeof signatureBase64 === 'string' && signatureBase64.length === 88 && isBase64(signatureBase64)
        ? Buffer.from(signatureBase64, 'base64')
        : null;
    if (!signature || signature.length !== 64 || signature.toString('base64') !== signatureBase64) {
        return {
            ok: false,
            status: 'invalid_signature',
            reason: 'A canonical Ed25519 signature in base64 is required.',
        };
    }
    try {
        const verified = crypto.verify(
            null,
            Buffer.from(payloadText, 'utf8'),
            publicKey,
            signature,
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
    buildMemberKeyRegistrationSigningPayload,
    verifyOrganizationMemberKeyRegistration,
    verifyOrganizationItemEnvelopeSignatureV3,
    verifyOrganizationGrantEnvelopeSignatureV3,
};
