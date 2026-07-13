const assert = require('node:assert/strict');
const {
    validateOrganizationItemRuntimeContractV3,
    validateOrganizationGrantRuntimeContractV3,
} = require('../org/v3/runtimeContract');

function buildValidInput() {
    return {
        organizationId: 'org_1',
        vaultId: 'vault_1',
        itemId: 'item_1',
        actorMemberId: 'mem_actor',
        createdByMemberId: 'mem_creator',
        expectedItemVersion: 4,
        hierarchySchemaVersion: 1,
        organizationRootKeyVersion: 2,
        vaultKeyVersion: 11,
        grantVersion: 13,
        itemBinding: {
            organizationId: 'org_1',
            vaultId: 'vault_1',
            itemId: 'item_1',
            actorMemberId: 'mem_actor',
            createdByMemberId: 'mem_creator',
            itemVersion: 4,
            vaultKeyVersion: 11,
            grantVersion: 13,
        },
        wrappedBinding: {
            organizationId: 'org_1',
            vaultId: 'vault_1',
            actorMemberId: 'mem_actor',
            hierarchySchemaVersion: 1,
            organizationRootKeyVersion: 2,
            vaultKeyVersion: 11,
            grantVersion: 13,
        },
        itemRuntimeContext: {
            organizationId: 'org_1',
            vaultId: 'vault_1',
            hierarchySchemaVersion: 1,
            organizationRootKeyVersion: 2,
            vaultKeyVersion: 11,
            grantVersion: 13,
        },
    };
}

function run() {
    const valid = validateOrganizationItemRuntimeContractV3(buildValidInput());
    assert.equal(valid.ok, true, 'runtime contract should pass with aligned bindings');
    assert.deepEqual(valid.errors, [], 'runtime contract should return empty errors for valid payload');

    const vaultMismatchInput = buildValidInput();
    vaultMismatchInput.itemBinding.vaultKeyVersion = 99;
    const vaultMismatch = validateOrganizationItemRuntimeContractV3(vaultMismatchInput);
    assert.equal(vaultMismatch.ok, false, 'vault key mismatch should fail');
    assert.ok(
        vaultMismatch.errors.some((entry) => entry.includes('ciphertext.vaultKeyVersion')),
        'vault mismatch should mention ciphertext.vaultKeyVersion'
    );

    const alignmentMismatchInput = buildValidInput();
    alignmentMismatchInput.wrappedBinding.grantVersion = 77;
    const alignmentMismatch = validateOrganizationItemRuntimeContractV3(alignmentMismatchInput);
    assert.equal(alignmentMismatch.ok, false, 'wrapped and ciphertext grant mismatch should fail');
    assert.ok(
        alignmentMismatch.errors.some((entry) => entry.includes('grantVersion alignment')),
        'alignment mismatch should mention grantVersion alignment'
    );

    const actorMismatchInput = buildValidInput();
    actorMismatchInput.itemBinding.actorMemberId = 'mem_other';
    const actorMismatch = validateOrganizationItemRuntimeContractV3(actorMismatchInput);
    assert.equal(actorMismatch.ok, false, 'actor binding mismatch should fail');
    assert.ok(
        actorMismatch.errors.some((entry) => entry.includes('actorMemberId')),
        'actor mismatch should include actorMemberId marker'
    );

    const runtimeMismatchInput = buildValidInput();
    runtimeMismatchInput.itemRuntimeContext.grantVersion = 99;
    const runtimeMismatch = validateOrganizationItemRuntimeContractV3(runtimeMismatchInput);
    assert.equal(runtimeMismatch.ok, false, 'runtime context mismatch should fail');
    assert.ok(
        runtimeMismatch.errors.some((entry) => entry.includes('runtime.grantVersion')),
        'runtime mismatch should include runtime.grantVersion marker'
    );

    const validGrant = validateOrganizationGrantRuntimeContractV3({
        organizationId: 'org_1',
        vaultId: 'vault_1',
        memberId: 'mem_target',
        issuerMemberId: 'mem_actor',
        hierarchySchemaVersion: 1,
        organizationRootKeyVersion: 2,
        vaultKeyVersion: 11,
        grantVersion: 14,
        grantBinding: {
            organizationId: 'org_1',
            vaultId: 'vault_1',
            memberId: 'mem_target',
            vaultKeyVersion: 11,
            grantVersion: 14,
        },
        grantRuntimeContext: {
            organizationId: 'org_1',
            vaultId: 'vault_1',
            hierarchySchemaVersion: 1,
            organizationRootKeyVersion: 2,
            vaultKeyVersion: 11,
            grantVersion: 14,
            issuerMemberId: 'mem_actor',
        },
    });
    assert.equal(validGrant.ok, true, 'grant runtime contract should pass with aligned bindings');

    const invalidGrant = validateOrganizationGrantRuntimeContractV3({
        organizationId: 'org_1',
        vaultId: 'vault_1',
        memberId: 'mem_target',
        issuerMemberId: 'mem_actor',
        hierarchySchemaVersion: 1,
        organizationRootKeyVersion: 2,
        vaultKeyVersion: 11,
        grantVersion: 14,
        grantBinding: {
            organizationId: 'org_1',
            vaultId: 'vault_1',
            memberId: 'mem_target',
            vaultKeyVersion: 11,
            grantVersion: 14,
        },
        grantRuntimeContext: {
            organizationId: 'org_1',
            vaultId: 'vault_1',
            hierarchySchemaVersion: 1,
            organizationRootKeyVersion: 2,
            vaultKeyVersion: 11,
            grantVersion: 14,
            issuerMemberId: 'mem_other',
        },
    });
    assert.equal(invalidGrant.ok, false, 'grant runtime contract should fail on issuer mismatch');
    assert.ok(
        invalidGrant.errors.some((entry) => entry.includes('runtime.issuerMemberId')),
        'grant runtime mismatch should include runtime.issuerMemberId marker'
    );

    console.log('PASS: organization v3 runtime contract checks verified');
}

run();
