const crypto = require('node:crypto');

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function canonicalize(value) {
    if (Array.isArray(value)) {
        return value.map((entry) => canonicalize(entry));
    }
    if (!value || typeof value !== 'object') {
        return value;
    }
    const input = toObjectOrEmpty(value);
    const output = {};
    Object.keys(input)
        .sort((left, right) => left.localeCompare(right))
        .forEach((key) => {
            output[key] = canonicalize(input[key]);
        });
    return output;
}

function safeJsonString(value) {
    try {
        return JSON.stringify(value);
    } catch {
        return '{}';
    }
}

function hashBase64Url(input) {
    return crypto.createHash('sha256').update(String(input || ''), 'utf8').digest('base64url');
}

function parseMetadataJson(value) {
    const raw = String(value || '').trim();
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        return toObjectOrEmpty(parsed);
    } catch {
        return {};
    }
}

function extractChainHashFromMetadata(metadataJson) {
    const parsed = parseMetadataJson(metadataJson);
    const chain = toObjectOrEmpty(parsed.auditChain);
    return String(chain.chainHash || '').trim();
}

function buildAuditChainPayload({
    organizationId,
    actorMemberId,
    actionType,
    targetType,
    targetId,
    metadata,
    previousChainHash,
}) {
    const safeMetadata = toObjectOrEmpty(metadata);
    const canonicalEvent = canonicalize({
        organizationId: String(organizationId || '').trim(),
        actorMemberId: actorMemberId ? String(actorMemberId || '').trim() : '',
        actionType: String(actionType || '').trim(),
        targetType: targetType ? String(targetType || '').trim() : '',
        targetId: targetId ? String(targetId || '').trim() : '',
        metadata: safeMetadata,
    });
    const eventHash = hashBase64Url(safeJsonString(canonicalEvent));
    const previous = String(previousChainHash || '').trim();
    const chainHash = hashBase64Url(`${previous || 'genesis'}:${eventHash}`);
    return {
        eventHash,
        chainHash,
        previousChainHash: previous,
    };
}

module.exports = {
    extractChainHashFromMetadata,
    buildAuditChainPayload,
};
