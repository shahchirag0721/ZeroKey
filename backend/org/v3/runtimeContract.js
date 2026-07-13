function toObjectOrEmpty(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value;
}

function sanitizeText(value, maxLength = 256) {
    return String(value || '').trim().slice(0, maxLength);
}

function clampInt(value, min, max, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function compareText(errors, label, actual, expected) {
    const safeActual = sanitizeText(actual, 256);
    const safeExpected = sanitizeText(expected, 256);
    if (!safeExpected) return;
    if (safeActual !== safeExpected) {
        errors.push(`${label} mismatch`);
    }
}

function compareInt(errors, label, actual, expected) {
    const safeExpected = clampInt(expected, -2_000_000_000, 2_000_000_000, 0);
    if (!safeExpected) return;
    const safeActual = clampInt(actual, -2_000_000_000, 2_000_000_000, 0);
    if (safeActual !== safeExpected) {
        errors.push(`${label} mismatch`);
    }
}

function validateOrganizationItemRuntimeContractV3(input = {}) {
    const itemBinding = toObjectOrEmpty(input.itemBinding);
    const wrappedBinding = toObjectOrEmpty(input.wrappedBinding);
    const itemRuntimeContext = toObjectOrEmpty(input.itemRuntimeContext);
    const errors = [];

    compareText(errors, 'orgId', itemBinding.organizationId, input.organizationId);
    compareText(errors, 'vaultId', itemBinding.vaultId, input.vaultId);
    compareText(errors, 'itemId', itemBinding.itemId, input.itemId);
    compareText(errors, 'actorMemberId', itemBinding.actorMemberId, input.actorMemberId);
    compareText(errors, 'createdByMemberId', itemBinding.createdByMemberId, input.createdByMemberId);
    compareInt(errors, 'itemVersion', itemBinding.itemVersion, input.expectedItemVersion);

    compareInt(errors, 'ciphertext.vaultKeyVersion', itemBinding.vaultKeyVersion, input.vaultKeyVersion);
    compareInt(errors, 'ciphertext.grantVersion', itemBinding.grantVersion, input.grantVersion);

    compareText(errors, 'wrapped.organizationId', wrappedBinding.organizationId, input.organizationId);
    compareText(errors, 'wrapped.vaultId', wrappedBinding.vaultId, input.vaultId);
    compareText(errors, 'wrapped.actorMemberId', wrappedBinding.actorMemberId, input.actorMemberId);
    compareInt(errors, 'wrapped.vaultKeyVersion', wrappedBinding.vaultKeyVersion, input.vaultKeyVersion);
    compareInt(errors, 'wrapped.grantVersion', wrappedBinding.grantVersion, input.grantVersion);
    compareInt(errors, 'wrapped.hierarchySchemaVersion', wrappedBinding.hierarchySchemaVersion, input.hierarchySchemaVersion);
    compareInt(errors, 'wrapped.organizationRootKeyVersion', wrappedBinding.organizationRootKeyVersion, input.organizationRootKeyVersion);

    compareInt(errors, 'vaultKeyVersion alignment', itemBinding.vaultKeyVersion, wrappedBinding.vaultKeyVersion);
    compareInt(errors, 'grantVersion alignment', itemBinding.grantVersion, wrappedBinding.grantVersion);
    compareText(errors, 'runtime.organizationId', itemRuntimeContext.organizationId, input.organizationId);
    compareText(errors, 'runtime.vaultId', itemRuntimeContext.vaultId, input.vaultId);
    compareInt(errors, 'runtime.hierarchySchemaVersion', itemRuntimeContext.hierarchySchemaVersion, input.hierarchySchemaVersion);
    compareInt(errors, 'runtime.organizationRootKeyVersion', itemRuntimeContext.organizationRootKeyVersion, input.organizationRootKeyVersion);
    compareInt(errors, 'runtime.vaultKeyVersion', itemRuntimeContext.vaultKeyVersion, input.vaultKeyVersion);
    compareInt(errors, 'runtime.grantVersion', itemRuntimeContext.grantVersion, input.grantVersion);
    compareInt(errors, 'runtime-vs-binding vaultKeyVersion alignment', itemRuntimeContext.vaultKeyVersion, itemBinding.vaultKeyVersion);
    compareInt(errors, 'runtime-vs-binding grantVersion alignment', itemRuntimeContext.grantVersion, itemBinding.grantVersion);
    compareInt(errors, 'runtime-vs-wrap vaultKeyVersion alignment', itemRuntimeContext.vaultKeyVersion, wrappedBinding.vaultKeyVersion);
    compareInt(errors, 'runtime-vs-wrap grantVersion alignment', itemRuntimeContext.grantVersion, wrappedBinding.grantVersion);

    return {
        ok: errors.length === 0,
        errors,
    };
}

function validateOrganizationGrantRuntimeContractV3(input = {}) {
    const grantBinding = toObjectOrEmpty(input.grantBinding);
    const grantRuntimeContext = toObjectOrEmpty(input.grantRuntimeContext);
    const errors = [];

    compareText(errors, 'grant.organizationId', grantBinding.organizationId, input.organizationId);
    compareText(errors, 'grant.vaultId', grantBinding.vaultId, input.vaultId);
    compareText(errors, 'grant.memberId', grantBinding.memberId, input.memberId);
    compareInt(errors, 'grant.vaultKeyVersion', grantBinding.vaultKeyVersion, input.vaultKeyVersion);
    compareInt(errors, 'grant.grantVersion', grantBinding.grantVersion, input.grantVersion);

    compareText(errors, 'runtime.organizationId', grantRuntimeContext.organizationId, input.organizationId);
    compareText(errors, 'runtime.vaultId', grantRuntimeContext.vaultId, input.vaultId);
    compareInt(errors, 'runtime.hierarchySchemaVersion', grantRuntimeContext.hierarchySchemaVersion, input.hierarchySchemaVersion);
    compareInt(errors, 'runtime.organizationRootKeyVersion', grantRuntimeContext.organizationRootKeyVersion, input.organizationRootKeyVersion);
    compareInt(errors, 'runtime.vaultKeyVersion', grantRuntimeContext.vaultKeyVersion, input.vaultKeyVersion);
    compareInt(errors, 'runtime.grantVersion', grantRuntimeContext.grantVersion, input.grantVersion);
    compareText(errors, 'runtime.issuerMemberId', grantRuntimeContext.issuerMemberId, input.issuerMemberId);

    compareInt(errors, 'runtime-vs-grant vaultKeyVersion alignment', grantRuntimeContext.vaultKeyVersion, grantBinding.vaultKeyVersion);
    compareInt(errors, 'runtime-vs-grant grantVersion alignment', grantRuntimeContext.grantVersion, grantBinding.grantVersion);

    return {
        ok: errors.length === 0,
        errors,
    };
}

module.exports = {
    validateOrganizationItemRuntimeContractV3,
    validateOrganizationGrantRuntimeContractV3,
};
