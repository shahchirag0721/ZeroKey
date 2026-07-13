const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const {
    validateOrganizationItemCiphertextEnvelopeV3,
    validateOrganizationGrantEnvelopeV3,
} = require('../org/v3/itemEnvelopeV3');
const { runOrgSecuritySpine, OrgSecuritySpineError } = require('../org/v3/securitySpine');
const {
    buildAuditChainPayload,
    extractChainHashFromMetadata,
} = require('../org/v3/auditLedger');

function toBase64(value) {
    return Buffer.from(value, 'utf8').toString('base64');
}

function randomB64(bytes = 32) {
    return crypto.randomBytes(bytes).toString('base64');
}

function buildValidItemEnvelopeV3(overrides = {}) {
    const payload = {
        v: 3,
        kind: 'zerokey-org-item-envelope-v3',
        alg: 'AES-256-GCM',
        scope: 'organization-item',
        binding: {
            orgId: 'org_test',
            vaultId: 'vault_test',
            itemId: 'item_test',
            itemType: 'login',
            itemVersion: 2,
            vaultKeyVersion: 7,
            keyVersion: 3,
            grantVersion: 9,
            actorMemberId: 'mem_actor',
            createdByMemberId: 'mem_creator',
        },
        itemKeyEnvelope: {
            wrappedItemKey: randomB64(32),
            nonce: randomB64(12),
            aadDigest: crypto.randomBytes(32).toString('base64url'),
        },
        runtimeContext: {
            kind: 'zerokey-org-runtime-v3',
            executionMode: 'organization_ork_svk_itemkey',
            organizationId: 'org_test',
            vaultId: 'vault_test',
            hierarchySchemaVersion: 1,
            organizationRootKeyVersion: 2,
            vaultKeyVersion: 7,
            grantVersion: 9,
            clientRuntime: 'zerokey-web-org-runtime-v3',
        },
        fields: {
            title: { ct: randomB64(24), nonce: randomB64(12) },
            username: { ct: randomB64(24), nonce: randomB64(12) },
            password: { ct: randomB64(24), nonce: randomB64(12) },
            url: { ct: randomB64(24), nonce: randomB64(12) },
            notes: { ct: randomB64(24), nonce: randomB64(12) },
            totpSeed: { ct: randomB64(24), nonce: randomB64(12) },
        },
        replay: {
            sequenceNumber: 2,
            previousEnvelopeHash: crypto.randomBytes(32).toString('base64url'),
        },
        clientSignature: randomB64(64),
    };
    return toBase64(JSON.stringify({ ...payload, ...overrides }));
}

function buildValidGrantEnvelopeV3(overrides = {}) {
    const payload = {
        v: 3,
        kind: 'zerokey-org-vault-grant-v3',
        scope: 'organization-vault-grant',
        alg: 'AES-256-GCM',
        orgId: 'org_test',
        vaultId: 'vault_test',
        memberId: 'mem_target',
        vaultKeyVersion: 7,
        grantVersion: 10,
        permissions: {
            canRead: true,
            canWrite: true,
            canManage: false,
            canExport: false,
        },
        runtimeContext: {
            kind: 'zerokey-org-runtime-v3',
            executionMode: 'organization_ork_svk_itemkey',
            organizationId: 'org_test',
            vaultId: 'vault_test',
            hierarchySchemaVersion: 1,
            organizationRootKeyVersion: 2,
            vaultKeyVersion: 7,
            grantVersion: 10,
            issuerMemberId: 'mem_issuer',
        },
        wrappedSharedVaultKey: randomB64(32),
        aadDigest: crypto.randomBytes(32).toString('base64url'),
        issuerSignature: randomB64(64),
    };
    return toBase64(JSON.stringify({ ...payload, ...overrides }));
}

async function run() {
    const validItem = buildValidItemEnvelopeV3();
    const itemValidation = validateOrganizationItemCiphertextEnvelopeV3(validItem, {
        organizationId: 'org_test',
        vaultId: 'vault_test',
        itemId: 'item_test',
    });
    assert.equal(itemValidation.ok, true, 'v3 item envelope should validate');
    assert.equal(itemValidation.binding.itemVersion, 2, 'itemVersion binding mismatch');
    assert.equal(typeof itemValidation.replay.replayTupleDigest, 'string', 'replay tuple digest missing');

    const invalidItem = buildValidItemEnvelopeV3({
        binding: {
            orgId: 'org_test',
            vaultId: 'vault_test',
            itemId: 'item_test',
            itemType: 'login',
            itemVersion: 2,
            vaultKeyVersion: 7,
            keyVersion: 3,
            grantVersion: 9,
            actorMemberId: '',
            createdByMemberId: '',
        },
    });
    const invalidItemValidation = validateOrganizationItemCiphertextEnvelopeV3(invalidItem);
    assert.equal(invalidItemValidation.ok, false, 'invalid v3 item envelope should be rejected');

    const invalidRuntimeItem = buildValidItemEnvelopeV3({
        runtimeContext: {
            kind: 'zerokey-org-runtime-v3',
            executionMode: 'organization_ork_svk_itemkey',
            organizationId: 'org_test',
            vaultId: 'vault_test',
            hierarchySchemaVersion: 1,
            organizationRootKeyVersion: 2,
            vaultKeyVersion: 999,
            grantVersion: 9,
            clientRuntime: 'zerokey-web-org-runtime-v3',
        },
    });
    const invalidRuntimeItemValidation = validateOrganizationItemCiphertextEnvelopeV3(invalidRuntimeItem);
    assert.equal(invalidRuntimeItemValidation.ok, false, 'item envelope runtime key mismatch should fail');

    const validGrant = buildValidGrantEnvelopeV3();
    const grantValidation = validateOrganizationGrantEnvelopeV3(validGrant, {
        organizationId: 'org_test',
        vaultId: 'vault_test',
        memberId: 'mem_target',
        vaultKeyVersion: 7,
        grantVersion: 10,
    });
    assert.equal(grantValidation.ok, true, 'v3 grant envelope should validate');

    const invalidGrant = buildValidGrantEnvelopeV3({
        memberId: 'wrong_member',
    });
    const invalidGrantValidation = validateOrganizationGrantEnvelopeV3(invalidGrant, {
        organizationId: 'org_test',
        vaultId: 'vault_test',
        memberId: 'mem_target',
    });
    assert.equal(invalidGrantValidation.ok, false, 'grant envelope member mismatch should fail');

    const invalidRuntimeGrant = buildValidGrantEnvelopeV3({
        runtimeContext: {
            kind: 'zerokey-org-runtime-v3',
            executionMode: 'organization_ork_svk_itemkey',
            organizationId: 'org_test',
            vaultId: 'vault_test',
            hierarchySchemaVersion: 1,
            organizationRootKeyVersion: 2,
            vaultKeyVersion: 7,
            grantVersion: 1001,
            issuerMemberId: 'mem_issuer',
        },
    });
    const invalidRuntimeGrantValidation = validateOrganizationGrantEnvelopeV3(invalidRuntimeGrant);
    assert.equal(invalidRuntimeGrantValidation.ok, false, 'grant runtime version mismatch should fail');

    const spineResult = await runOrgSecuritySpine({
        context: { allowed: true },
        steps: [
            async ({ allowed }, { assert }) => {
                assert(allowed === true, 'allowed mismatch', { status: 403, code: 'ORG_FORBIDDEN' });
            },
        ],
    });
    assert.equal(spineResult.allowed, true, 'spine should preserve context');

    let spineFailed = false;
    try {
        await runOrgSecuritySpine({
            context: { allowed: false },
            steps: [
                async ({ allowed }, { assert }) => {
                    assert(allowed === true, 'not allowed', { status: 403, code: 'ORG_FORBIDDEN' });
                },
            ],
        });
    } catch (error) {
        spineFailed = error instanceof OrgSecuritySpineError;
    }
    assert.equal(spineFailed, true, 'spine should throw OrgSecuritySpineError on failed assert');

    const firstChain = buildAuditChainPayload({
        organizationId: 'org_test',
        actorMemberId: 'mem_actor',
        actionType: 'item_created',
        targetType: 'organization_item',
        targetId: 'item_test',
        metadata: { foo: 'bar' },
        previousChainHash: '',
    });
    const secondChain = buildAuditChainPayload({
        organizationId: 'org_test',
        actorMemberId: 'mem_actor',
        actionType: 'item_updated',
        targetType: 'organization_item',
        targetId: 'item_test',
        metadata: { baz: 'qux' },
        previousChainHash: firstChain.chainHash,
    });
    assert.notEqual(firstChain.chainHash, secondChain.chainHash, 'chain hashes should progress');

    const extracted = extractChainHashFromMetadata(JSON.stringify({
        hello: 'world',
        auditChain: {
            chainHash: secondChain.chainHash,
        },
    }));
    assert.equal(extracted, secondChain.chainHash, 'chain hash extraction should match');

    console.log('PASS: organization v3 security foundation checks verified');
}

run().catch((error) => {
    console.error('FAIL:', error);
    process.exitCode = 1;
});
