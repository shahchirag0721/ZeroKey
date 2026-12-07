const crypto = require('node:crypto');
const { toObjectOrEmpty } = require('../../lib/normalization');
const { buildAdminSiemSequenceEnvelope } = require('../../admin/adminSiemSequenceService');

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

const latestFirst = [{ createdAt: 'desc' }, { id: 'desc' }];

async function appendOrganizationAuditEvent(tx, {
    organizationId, actorMemberId = null, actionType, targetType = null, targetId = null, metadata,
}, { signForSiem = false } = {}) {
    // Hold the org row's write lock while choosing and appending both chain heads.
    await tx.$executeRaw`UPDATE "Organization" SET "updatedAt" = "updatedAt" WHERE "id" = ${organizationId}`;

    const latest = await tx.organizationActivityLog.findFirst({
        where: { organizationId }, orderBy: latestFirst,
        select: { createdAt: true, metadataJson: true },
    });
    const lastChained = extractChainHashFromMetadata(latest?.metadataJson) ? latest : latest && (
        await tx.organizationActivityLog.findFirst({
            where: { organizationId, metadataJson: { contains: '"auditChain"' } },
            orderBy: latestFirst, select: { metadataJson: true },
        })
    );
    const payload = { ...toObjectOrEmpty(metadata) };
    delete payload.auditChain;
    delete payload.siemEvent;
    const event = { organizationId, actorMemberId, actionType, targetType, targetId };

    if (signForSiem) {
        const lastSigned = await tx.organizationActivityLog.findFirst({
            where: { organizationId, metadataJson: { contains: '"siemEvent"' } },
            orderBy: latestFirst, select: { metadataJson: true },
        });
        const previous = toObjectOrEmpty(parseMetadataJson(lastSigned?.metadataJson).siemEvent);
        const signed = buildAdminSiemSequenceEnvelope({
            ...event, metadata: payload,
            previousSequence: previous.sequence, previousEventDigest: previous.eventDigest,
        });
        if (!signed.ok && signed.enforce) throw new Error(signed.error || 'Admin SIEM signing is required.');
        if (signed.ok && signed.envelope) payload.siemEvent = signed.envelope;
    }

    const chain = buildAuditChainPayload({
        ...event, metadata: payload,
        previousChainHash: extractChainHashFromMetadata(lastChained?.metadataJson),
    });
    return tx.organizationActivityLog.create({
        data: {
            ...event,
            createdAt: new Date(Math.max(Date.now(), (latest?.createdAt.getTime() ?? -1) + 1)),
            metadataJson: JSON.stringify({ ...payload, auditChain: { v: 1, ...chain } }),
        },
    });
}

module.exports = {
    appendOrganizationAuditEvent,
    extractChainHashFromMetadata,
    buildAuditChainPayload,
};
