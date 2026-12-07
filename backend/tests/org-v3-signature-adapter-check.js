const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { validateOrganizationItemCiphertextEnvelopeV3 } = require('../org/v3/itemEnvelopeV3');

const {
    buildItemEnvelopeSigningPayloadV3,
    buildGrantEnvelopeSigningPayloadV3,
    verifyOrganizationItemEnvelopeSignatureV3,
    verifyOrganizationGrantEnvelopeSignatureV3,
} = require('../org/v3/signatureAdapter');

function createEd25519Keypair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const publicDer = publicKey.export({ format: 'der', type: 'spki' });
    return {
        publicKeyBase64: Buffer.from(publicDer).toString('base64'),
        privateKey,
    };
}

function buildItemEnvelopeTemplate() {
    return {
        v: 3,
        kind: 'zerokey-org-item-envelope-v3',
        scope: 'organization-item',
        alg: 'AES-256-GCM',
        fields: {
            title: { ct: 'dA==', nonce: 'bg==' },
            username: { ct: 'dQ==', nonce: 'bg==' },
            password: { ct: 'cA==', nonce: 'bg==' },
            url: { ct: 'dQ==', nonce: 'bg==' },
            notes: { ct: 'bg==', nonce: 'bg==' },
            totpSeed: { ct: 'dA==', nonce: 'bg==' },
        },
        itemKeyEnvelope: {
            wrappedItemKey: 'd3JhcHBlZA==',
            nonce: 'bm9uY2U=',
            aadDigest: 'digest_ok_abcdefghijklmnopqrstuvwxyz',
        },
        binding: {
            orgId: 'org_1',
            vaultId: 'vault_1',
            itemId: 'item_1',
            itemType: 'login',
            itemVersion: 1,
            vaultKeyVersion: 1,
            keyVersion: 1,
            grantVersion: 1,
            actorMemberId: 'mem_1',
            createdByMemberId: 'mem_1',
        },
        replay: {
            sequenceNumber: 1,
            previousEnvelopeHash: '',
        },
        clientSignature: '',
    };
}

function buildGrantEnvelopeTemplate() {
    return {
        v: 3,
        kind: 'zerokey-org-vault-grant-v3',
        scope: 'organization-vault-grant',
        alg: 'AES-256-GCM',
        orgId: 'org_1',
        vaultId: 'vault_1',
        memberId: 'mem_2',
        vaultKeyVersion: 4,
        grantVersion: 8,
        permissions: {
            canRead: true,
            canWrite: false,
            canManage: false,
            canExport: false,
        },
        wrappedSharedVaultKey: 'd3JhcHBlZA==',
        aadDigest: 'digest_ok_abcdefghijklmnopqrstuvwxyz',
        issuerSignature: '',
    };
}

function run() {
    const itemSigner = createEd25519Keypair();
    const itemEnvelope = buildItemEnvelopeTemplate();
    const itemPayload = buildItemEnvelopeSigningPayloadV3(itemEnvelope);
    itemEnvelope.clientSignature = crypto.sign(null, Buffer.from(itemPayload, 'utf8'), itemSigner.privateKey).toString('base64');
    const itemVerify = verifyOrganizationItemEnvelopeSignatureV3({
        parsedEnvelope: itemEnvelope,
        publicKeyBase64: itemSigner.publicKeyBase64,
    });
    assert.equal(itemVerify.ok, true, 'item signature should verify with matching key');
    assert.equal(itemVerify.status, 'verified', 'item verification status should be verified');

    // Preserve the admitted wire range even when the canonical form exceeds
    // the 64 KiB bound used by the experimental SDK.
    const largeEnvelope = buildItemEnvelopeTemplate();
    const largeField = Buffer.alloc(12_000, 7).toString('base64');
    for (const field of Object.values(largeEnvelope.fields)) field.ct = largeField;
    largeEnvelope.runtimeContext = {
        kind: 'zerokey-org-runtime-v3', executionMode: 'organization_ork_svk_itemkey',
        organizationId: largeEnvelope.binding.orgId, vaultId: largeEnvelope.binding.vaultId,
        hierarchySchemaVersion: 1, organizationRootKeyVersion: 1,
        vaultKeyVersion: 1, grantVersion: 1, clientRuntime: 'browser',
    };
    const largePayload = Buffer.from(buildItemEnvelopeSigningPayloadV3(largeEnvelope));
    assert.ok(largePayload.length > 65_536);
    largeEnvelope.clientSignature = crypto.sign(null, largePayload, itemSigner.privateKey).toString('base64');
    const encodedLarge = Buffer.from(JSON.stringify(largeEnvelope)).toString('base64');
    assert.equal(validateOrganizationItemCiphertextEnvelopeV3(encodedLarge).ok, true);
    assert.equal(verifyOrganizationItemEnvelopeSignatureV3({
        parsedEnvelope: largeEnvelope,
        publicKeyBase64: itemSigner.publicKeyBase64,
    }).ok, true);

    const grantSigner = createEd25519Keypair();
    const grantEnvelope = buildGrantEnvelopeTemplate();
    const grantPayload = buildGrantEnvelopeSigningPayloadV3(grantEnvelope);
    grantEnvelope.issuerSignature = crypto.sign(null, Buffer.from(grantPayload, 'utf8'), grantSigner.privateKey).toString('base64');
    const grantVerify = verifyOrganizationGrantEnvelopeSignatureV3({
        parsedEnvelope: grantEnvelope,
        publicKeyBase64: grantSigner.publicKeyBase64,
    });
    assert.equal(grantVerify.ok, true, 'grant signature should verify with matching key');
    assert.equal(grantVerify.status, 'verified', 'grant verification status should be verified');

    const tamperedItem = {
        ...itemEnvelope,
        clientSignature: `rsa:${itemEnvelope.clientSignature}`,
    };
    const unsupported = verifyOrganizationItemEnvelopeSignatureV3({
        parsedEnvelope: tamperedItem,
        publicKeyBase64: itemSigner.publicKeyBase64,
    });
    assert.equal(unsupported.ok, false, 'unsupported algorithm must fail');
    assert.equal(unsupported.status, 'unsupported_algorithm', 'unsupported algorithm status expected');

    const wrongKey = createEd25519Keypair();
    const mismatch = verifyOrganizationGrantEnvelopeSignatureV3({
        parsedEnvelope: grantEnvelope,
        publicKeyBase64: wrongKey.publicKeyBase64,
    });
    assert.equal(mismatch.ok, false, 'grant signature should fail with wrong key');
    assert.equal(mismatch.status, 'invalid_signature', 'wrong key should produce invalid signature');

    console.log('PASS: organization v3 signature adapter checks verified');
}

run();
