const crypto = require('node:crypto');
const { isBase64 } = require('../../lib/security');
const { ORGANIZATION_ENVELOPE_V3: policy, hasOrganizationRuntimeProfile } = require('./organizationEnvelopePolicy.mjs');

const ORG_ITEM_ENVELOPE_V3_KIND = policy.itemKind;
const ORG_ITEM_ENVELOPE_V3_SCOPE = policy.itemScope;
const ORG_ITEM_ENVELOPE_V3_ALG = policy.algorithm;
const ORG_ITEM_ENVELOPE_V3_FIELDS = ['title', 'username', 'password', 'url', 'notes', 'totpSeed'];
const ORG_V3_RUNTIME_CONTEXT_KIND = policy.runtimeKind;
const ORG_V3_RUNTIME_CONTEXT_EXECUTION_MODE = policy.executionMode;

const ORG_GRANT_ENVELOPE_V3_KIND = policy.grantKind;
const ORG_GRANT_ENVELOPE_V3_SCOPE = policy.grantScope;
const ORG_GRANT_ENVELOPE_V3_ALG = policy.algorithm;

function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 1024) {
    return String(value || '').trim().slice(0, maxLength);
}

function clampInt(value, min, max, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function parseBase64JsonObject(payload) {
    const safe = String(payload || '').trim();
    if (!safe || !isBase64(safe)) return null;
    try {
        const decoded = Buffer.from(safe, 'base64').toString('utf8');
        const parsed = JSON.parse(decoded);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
        return parsed;
    } catch {
        return null;
    }
}

function sha256Base64Url(value) {
    return crypto.createHash('sha256').update(String(value || ''), 'utf8').digest('base64url');
}

function isEncryptedFieldV3(field) {
    const safeField = toObjectOrEmpty(field);
    const ciphertext = sanitizeText(safeField.ct, 16_384);
    const nonce = sanitizeText(safeField.nonce, 1024);
    return Boolean(ciphertext && nonce && isBase64(ciphertext) && isBase64(nonce));
}

function validateOrganizationItemCiphertextEnvelopeV3(ciphertext, expected = {}) {
    const safeCiphertext = String(ciphertext || '').trim();
    if (!safeCiphertext || safeCiphertext.length > policy.maxItemEncodedLength || !isBase64(safeCiphertext)) {
        return {
            ok: false,
            error: 'ciphertext must be base64 encoded.',
        };
    }
    const parsed = parseBase64JsonObject(safeCiphertext);
    if (!parsed) {
        return {
            ok: false,
            error: 'ciphertext must be a base64 JSON envelope.',
        };
    }

    if (
        Number(parsed.v || 0) !== 3
        || sanitizeText(parsed.kind, 120) !== ORG_ITEM_ENVELOPE_V3_KIND
    ) {
        return {
            ok: false,
            error: `ciphertext must be ${ORG_ITEM_ENVELOPE_V3_KIND} (v3).`,
        };
    }
    if (sanitizeText(parsed.scope, 120) !== ORG_ITEM_ENVELOPE_V3_SCOPE) {
        return {
            ok: false,
            error: `ciphertext scope must be ${ORG_ITEM_ENVELOPE_V3_SCOPE}.`,
        };
    }
    if (sanitizeText(parsed.alg, 80) !== ORG_ITEM_ENVELOPE_V3_ALG) {
        return {
            ok: false,
            error: `ciphertext alg must be ${ORG_ITEM_ENVELOPE_V3_ALG}.`,
        };
    }

    const fields = toObjectOrEmpty(parsed.fields);
    for (const fieldName of ORG_ITEM_ENVELOPE_V3_FIELDS) {
        if (!isEncryptedFieldV3(fields[fieldName])) {
            return {
                ok: false,
                error: `ciphertext field "${fieldName}" must include base64 ct and nonce.`,
            };
        }
    }

    const itemKeyEnvelope = toObjectOrEmpty(parsed.itemKeyEnvelope);
    const wrappedItemKey = sanitizeText(itemKeyEnvelope.wrappedItemKey, 16_384);
    const itemKeyNonce = sanitizeText(itemKeyEnvelope.nonce, 1024);
    const itemKeyAadDigest = sanitizeText(itemKeyEnvelope.aadDigest, 512);
    if (!wrappedItemKey || !itemKeyNonce || !isBase64(wrappedItemKey) || !isBase64(itemKeyNonce)) {
        return {
            ok: false,
            error: 'ciphertext itemKeyEnvelope must include wrappedItemKey and nonce in base64.',
        };
    }
    if (itemKeyAadDigest && !/^[A-Za-z0-9_-]{20,512}$/.test(itemKeyAadDigest)) {
        return {
            ok: false,
            error: 'ciphertext itemKeyEnvelope.aadDigest format is invalid.',
        };
    }

    const binding = toObjectOrEmpty(parsed.binding);
    const organizationId = sanitizeText(binding.orgId || parsed.orgId, 120);
    const vaultId = sanitizeText(binding.vaultId || parsed.vaultId, 120);
    const itemId = sanitizeText(binding.itemId || parsed.itemId, 120);
    const itemType = sanitizeText(binding.itemType || parsed.itemType, 80);
    const itemVersion = clampInt(binding.itemVersion || parsed.itemVersion, 1, 1_000_000, 0);
    const vaultKeyVersion = clampInt(binding.vaultKeyVersion || parsed.vaultKeyVersion, 1, 1_000_000, 0);
    const keyVersion = clampInt(binding.keyVersion || parsed.keyVersion, 1, 1_000_000, 0);
    const grantVersion = clampInt(binding.grantVersion || parsed.grantVersion, 1, 1_000_000, 0);
    const actorMemberId = sanitizeText(binding.actorMemberId || parsed.actorMemberId, 120);
    const createdByMemberId = sanitizeText(binding.createdByMemberId || parsed.createdByMemberId, 120);
    if (!organizationId || !vaultId || !itemId || !itemType) {
        return {
            ok: false,
            error: 'ciphertext binding must include orgId, vaultId, itemId, and itemType.',
        };
    }
    if (!itemVersion || !vaultKeyVersion || !keyVersion || !grantVersion) {
        return {
            ok: false,
            error: 'ciphertext binding must include positive item/key/grant versions.',
        };
    }
    if (!actorMemberId || !createdByMemberId) {
        return {
            ok: false,
            error: 'ciphertext binding must include actorMemberId and createdByMemberId.',
        };
    }

    const expectedOrgId = sanitizeText(expected.organizationId, 120);
    const expectedVaultId = sanitizeText(expected.vaultId, 120);
    const expectedItemId = sanitizeText(expected.itemId, 120);
    if (expectedOrgId && expectedOrgId !== organizationId) {
        return { ok: false, error: 'ciphertext binding orgId mismatch.' };
    }
    if (expectedVaultId && expectedVaultId !== vaultId) {
        return { ok: false, error: 'ciphertext binding vaultId mismatch.' };
    }
    if (expectedItemId && expectedItemId !== itemId) {
        return { ok: false, error: 'ciphertext binding itemId mismatch.' };
    }

    const replay = toObjectOrEmpty(parsed.replay);
    const sequenceNumber = clampInt(replay.sequenceNumber, 1, 2_000_000_000, 0);
    const previousEnvelopeHash = sanitizeText(replay.previousEnvelopeHash, 512);
    if (!Number.isInteger(replay.sequenceNumber) || replay.sequenceNumber !== sequenceNumber) {
        return {
            ok: false,
            error: 'ciphertext replay.sequenceNumber must be a positive integer.',
        };
    }
    if (sequenceNumber !== itemVersion) {
        return {
            ok: false,
            error: 'ciphertext replay.sequenceNumber must match the item version.',
        };
    }
    if (sequenceNumber > 1 && !previousEnvelopeHash) {
        return {
            ok: false,
            error: 'ciphertext replay.previousEnvelopeHash is required for sequenceNumber > 1.',
        };
    }

    const clientSignature = sanitizeText(parsed.clientSignature, 4096);
    if (!clientSignature || !isBase64(clientSignature)) {
        return {
            ok: false,
            error: 'ciphertext clientSignature must be base64 encoded.',
        };
    }

    const runtimeContext = toObjectOrEmpty(parsed.runtimeContext);
    const runtimeKind = sanitizeText(runtimeContext.kind, 120);
    const runtimeExecutionMode = sanitizeText(runtimeContext.executionMode, 120);
    const runtimeOrganizationId = sanitizeText(runtimeContext.organizationId, 120);
    const runtimeVaultId = sanitizeText(runtimeContext.vaultId, 120);
    const runtimeHierarchySchemaVersion = clampInt(runtimeContext.hierarchySchemaVersion, 1, 1_000, 0);
    const runtimeOrganizationRootKeyVersion = clampInt(runtimeContext.organizationRootKeyVersion, 1, 1_000_000, 0);
    const runtimeVaultKeyVersion = clampInt(runtimeContext.vaultKeyVersion, 1, 1_000_000, 0);
    const runtimeGrantVersion = clampInt(runtimeContext.grantVersion, 1, 1_000_000, 0);
    const runtimeClient = sanitizeText(runtimeContext.clientRuntime, 120);
    if (runtimeKind !== ORG_V3_RUNTIME_CONTEXT_KIND) {
        return {
            ok: false,
            error: `ciphertext runtimeContext.kind must be ${ORG_V3_RUNTIME_CONTEXT_KIND}.`,
        };
    }
    if (runtimeExecutionMode !== ORG_V3_RUNTIME_CONTEXT_EXECUTION_MODE) {
        return {
            ok: false,
            error: `ciphertext runtimeContext.executionMode must be ${ORG_V3_RUNTIME_CONTEXT_EXECUTION_MODE}.`,
        };
    }
    if (
        !runtimeOrganizationId
        || !runtimeVaultId
        || !runtimeHierarchySchemaVersion
        || !runtimeOrganizationRootKeyVersion
        || !runtimeVaultKeyVersion
        || !runtimeGrantVersion
    ) {
        return {
            ok: false,
            error: 'ciphertext runtimeContext must include org/vault ids and key hierarchy versions.',
        };
    }
    if (!runtimeClient) {
        return {
            ok: false,
            error: 'ciphertext runtimeContext.clientRuntime is required.',
        };
    }
    if (runtimeOrganizationId !== organizationId || runtimeVaultId !== vaultId) {
        return {
            ok: false,
            error: 'ciphertext runtimeContext org/vault binding mismatch.',
        };
    }
    if (runtimeVaultKeyVersion !== vaultKeyVersion || runtimeGrantVersion !== grantVersion) {
        return {
            ok: false,
            error: 'ciphertext runtimeContext key versions mismatch with item binding.',
        };
    }

    const expectedHierarchySchemaVersion = clampInt(expected.hierarchySchemaVersion, 1, 1_000, 0);
    if (expectedHierarchySchemaVersion && expectedHierarchySchemaVersion !== runtimeHierarchySchemaVersion) {
        return {
            ok: false,
            error: 'ciphertext runtimeContext hierarchy schema mismatch.',
        };
    }
    const expectedOrganizationRootKeyVersion = clampInt(expected.organizationRootKeyVersion, 1, 1_000_000, 0);
    if (expectedOrganizationRootKeyVersion && expectedOrganizationRootKeyVersion !== runtimeOrganizationRootKeyVersion) {
        return {
            ok: false,
            error: 'ciphertext runtimeContext organization root key version mismatch.',
        };
    }
    const expectedVaultKeyVersion = clampInt(expected.vaultKeyVersion, 1, 1_000_000, 0);
    if (expectedVaultKeyVersion && expectedVaultKeyVersion !== runtimeVaultKeyVersion) {
        return {
            ok: false,
            error: 'ciphertext runtimeContext vault key version mismatch.',
        };
    }
    const expectedGrantVersion = clampInt(expected.grantVersion, 1, 1_000_000, 0);
    if (expectedGrantVersion && expectedGrantVersion !== runtimeGrantVersion) {
        return {
            ok: false,
            error: 'ciphertext runtimeContext grant version mismatch.',
        };
    }

    const replayTupleDigest = sha256Base64Url([
        organizationId,
        vaultId,
        itemId,
        itemType,
        `itemVersion:${itemVersion}`,
        `vaultKeyVersion:${vaultKeyVersion}`,
        `keyVersion:${keyVersion}`,
        `grantVersion:${grantVersion}`,
        `sequence:${sequenceNumber}`,
    ].join(':'));

    return {
        ok: true,
        parsed,
        ciphertextVersion: 3,
        ciphertextKind: ORG_ITEM_ENVELOPE_V3_KIND,
        binding: {
            organizationId,
            vaultId,
            itemId,
            itemType,
            itemVersion,
            vaultKeyVersion,
            keyVersion,
            grantVersion,
            actorMemberId,
            createdByMemberId,
        },
        replay: {
            sequenceNumber,
            previousEnvelopeHash,
            replayTupleDigest,
        },
        runtimeContext: {
            kind: runtimeKind,
            executionMode: runtimeExecutionMode,
            organizationId: runtimeOrganizationId,
            vaultId: runtimeVaultId,
            hierarchySchemaVersion: runtimeHierarchySchemaVersion,
            organizationRootKeyVersion: runtimeOrganizationRootKeyVersion,
            vaultKeyVersion: runtimeVaultKeyVersion,
            grantVersion: runtimeGrantVersion,
            clientRuntime: runtimeClient,
        },
        digest: sha256Base64Url(safeCiphertext),
    };
}

function validateOrganizationGrantEnvelopeV3(grantCiphertext, expected = {}) {
    const safePayload = String(grantCiphertext || '').trim();
    if (!safePayload || safePayload.length > policy.maxGrantEncodedLength || !isBase64(safePayload)) {
        return {
            ok: false,
            error: 'grantCiphertext must be base64 encoded.',
        };
    }

    const parsed = parseBase64JsonObject(safePayload);
    if (!parsed) {
        return {
            ok: false,
            error: 'grantCiphertext must be a base64 JSON envelope.',
        };
    }
    if (
        Number(parsed.v || 0) !== 3
        || sanitizeText(parsed.kind, 160) !== ORG_GRANT_ENVELOPE_V3_KIND
    ) {
        return {
            ok: false,
            error: `grantCiphertext must be ${ORG_GRANT_ENVELOPE_V3_KIND} (v3).`,
        };
    }
    if (sanitizeText(parsed.scope, 120) !== ORG_GRANT_ENVELOPE_V3_SCOPE) {
        return {
            ok: false,
            error: `grantCiphertext scope must be ${ORG_GRANT_ENVELOPE_V3_SCOPE}.`,
        };
    }
    if (sanitizeText(parsed.alg, 80) !== ORG_GRANT_ENVELOPE_V3_ALG) {
        return {
            ok: false,
            error: `grantCiphertext alg must be ${ORG_GRANT_ENVELOPE_V3_ALG}.`,
        };
    }

    // Historical metadata-only envelopes have no wrap-format field. Modern grants must name the exact suite.
    if ((expected.requireSecureWrap || parsed.keyWrapFormat !== undefined) && (parsed.keyWrapFormat !== policy.grantWrapFormat
        || parsed.v !== policy.version || parsed.kind !== policy.grantKind || parsed.scope !== policy.grantScope
        || parsed.alg !== policy.algorithm || !hasOrganizationRuntimeProfile(parsed.runtimeContext))) {
        return { ok: false, error: 'grantCiphertext uses an unsupported vault key wrapping profile.' };
    }

    const orgId = sanitizeText(parsed.orgId, 120);
    const vaultId = sanitizeText(parsed.vaultId, 120);
    const memberId = sanitizeText(parsed.memberId, 120);
    const vaultKeyVersion = clampInt(parsed.vaultKeyVersion, 1, 1_000_000, 0);
    const grantVersion = clampInt(parsed.grantVersion, 1, 1_000_000, 0);
    if (!orgId || !vaultId || !memberId || !vaultKeyVersion || !grantVersion) {
        return {
            ok: false,
            error: 'grantCiphertext must include orgId, vaultId, memberId, vaultKeyVersion, and grantVersion.',
        };
    }

    const permissions = toObjectOrEmpty(parsed.permissions);
    const permissionKeys = ['canRead', 'canWrite', 'canManage', 'canExport'];
    for (const key of permissionKeys) {
        if (typeof permissions[key] !== 'boolean') {
            return {
                ok: false,
                error: `grantCiphertext permissions.${key} must be boolean.`,
            };
        }
    }

    const wrappedSharedVaultKey = sanitizeText(parsed.wrappedSharedVaultKey, 32_768);
    if (!wrappedSharedVaultKey || !isBase64(wrappedSharedVaultKey)) {
        return {
            ok: false,
            error: 'grantCiphertext wrappedSharedVaultKey must be base64 encoded.',
        };
    }

    const aadDigest = sanitizeText(parsed.aadDigest, 512);
    if (!aadDigest || !/^[A-Za-z0-9_-]{20,512}$/.test(aadDigest)) {
        return {
            ok: false,
            error: 'grantCiphertext aadDigest format is invalid.',
        };
    }

    const issuerSignature = sanitizeText(parsed.issuerSignature, 4096);
    if (!issuerSignature || !isBase64(issuerSignature)) {
        return {
            ok: false,
            error: 'grantCiphertext issuerSignature must be base64 encoded.',
        };
    }

    const runtimeContext = toObjectOrEmpty(parsed.runtimeContext);
    const runtimeKind = sanitizeText(runtimeContext.kind, 120);
    const runtimeExecutionMode = sanitizeText(runtimeContext.executionMode, 120);
    const runtimeOrganizationId = sanitizeText(runtimeContext.organizationId, 120);
    const runtimeVaultId = sanitizeText(runtimeContext.vaultId, 120);
    const runtimeHierarchySchemaVersion = clampInt(runtimeContext.hierarchySchemaVersion, 1, 1_000, 0);
    const runtimeOrganizationRootKeyVersion = clampInt(runtimeContext.organizationRootKeyVersion, 1, 1_000_000, 0);
    const runtimeVaultKeyVersion = clampInt(runtimeContext.vaultKeyVersion, 1, 1_000_000, 0);
    const runtimeGrantVersion = clampInt(runtimeContext.grantVersion, 1, 1_000_000, 0);
    const runtimeIssuerMemberId = sanitizeText(runtimeContext.issuerMemberId, 120);
    if (runtimeKind !== ORG_V3_RUNTIME_CONTEXT_KIND) {
        return {
            ok: false,
            error: `grantCiphertext runtimeContext.kind must be ${ORG_V3_RUNTIME_CONTEXT_KIND}.`,
        };
    }
    if (runtimeExecutionMode !== ORG_V3_RUNTIME_CONTEXT_EXECUTION_MODE) {
        return {
            ok: false,
            error: `grantCiphertext runtimeContext.executionMode must be ${ORG_V3_RUNTIME_CONTEXT_EXECUTION_MODE}.`,
        };
    }
    if (
        !runtimeOrganizationId
        || !runtimeVaultId
        || !runtimeHierarchySchemaVersion
        || !runtimeOrganizationRootKeyVersion
        || !runtimeVaultKeyVersion
        || !runtimeGrantVersion
        || !runtimeIssuerMemberId
    ) {
        return {
            ok: false,
            error: 'grantCiphertext runtimeContext must include org/vault ids, key versions, and issuerMemberId.',
        };
    }
    if (runtimeOrganizationId !== orgId || runtimeVaultId !== vaultId) {
        return {
            ok: false,
            error: 'grantCiphertext runtimeContext org/vault binding mismatch.',
        };
    }
    if (runtimeVaultKeyVersion !== vaultKeyVersion || runtimeGrantVersion !== grantVersion) {
        return {
            ok: false,
            error: 'grantCiphertext runtimeContext key versions mismatch.',
        };
    }

    const expectedOrgId = sanitizeText(expected.organizationId, 120);
    const expectedVaultId = sanitizeText(expected.vaultId, 120);
    const expectedMemberId = sanitizeText(expected.memberId, 120);
    if (expectedOrgId && expectedOrgId !== orgId) {
        return { ok: false, error: 'grantCiphertext orgId mismatch.' };
    }
    if (expectedVaultId && expectedVaultId !== vaultId) {
        return { ok: false, error: 'grantCiphertext vaultId mismatch.' };
    }
    if (expectedMemberId && expectedMemberId !== memberId) {
        return { ok: false, error: 'grantCiphertext memberId mismatch.' };
    }
    if (expected.vaultKeyVersion && vaultKeyVersion !== clampInt(expected.vaultKeyVersion, 1, 1_000_000, 0)) {
        return { ok: false, error: 'grantCiphertext vaultKeyVersion mismatch.' };
    }
    if (expected.grantVersion && grantVersion !== clampInt(expected.grantVersion, 1, 1_000_000, 0)) {
        return { ok: false, error: 'grantCiphertext grantVersion mismatch.' };
    }
    const expectedHierarchySchemaVersion = clampInt(expected.hierarchySchemaVersion, 1, 1_000, 0);
    if (expectedHierarchySchemaVersion && runtimeHierarchySchemaVersion !== expectedHierarchySchemaVersion) {
        return { ok: false, error: 'grantCiphertext runtimeContext hierarchy schema mismatch.' };
    }
    const expectedOrganizationRootKeyVersion = clampInt(expected.organizationRootKeyVersion, 1, 1_000_000, 0);
    if (expectedOrganizationRootKeyVersion && runtimeOrganizationRootKeyVersion !== expectedOrganizationRootKeyVersion) {
        return { ok: false, error: 'grantCiphertext runtimeContext organization root key version mismatch.' };
    }

    return {
        ok: true,
        parsed,
        digest: sha256Base64Url(safePayload),
        grantVersion,
        vaultKeyVersion,
        binding: {
            organizationId: orgId,
            vaultId,
            memberId,
            vaultKeyVersion,
            grantVersion,
        },
        runtimeContext: {
            kind: runtimeKind,
            executionMode: runtimeExecutionMode,
            organizationId: runtimeOrganizationId,
            vaultId: runtimeVaultId,
            hierarchySchemaVersion: runtimeHierarchySchemaVersion,
            organizationRootKeyVersion: runtimeOrganizationRootKeyVersion,
            vaultKeyVersion: runtimeVaultKeyVersion,
            grantVersion: runtimeGrantVersion,
            issuerMemberId: runtimeIssuerMemberId,
        },
    };
}

function enforceMonotonicVersionProgress(currentVersion, nextVersion, context = 'version') {
    const current = clampInt(currentVersion, 0, 2_000_000_000, 0);
    const next = clampInt(nextVersion, 0, 2_000_000_000, 0);
    if (next <= current) {
        return {
            ok: false,
            error: `${context} must increase monotonically.`,
        };
    }
    return { ok: true };
}

module.exports = {
    ORG_ITEM_ENVELOPE_V3_KIND,
    ORG_GRANT_ENVELOPE_V3_KIND,
    validateOrganizationItemCiphertextEnvelopeV3,
    validateOrganizationGrantEnvelopeV3,
    enforceMonotonicVersionProgress,
    sha256Base64Url,
};
