const assert = require('node:assert/strict');

const {
    resolveOrganizationKeyTransparencyFromMetadata,
    upsertOrganizationKeyTransparencyInMetadata,
    registerMemberPublicKeyInTransparency,
    revokeMemberPublicKeyInTransparency,
    buildMemberPublicKeyProof,
    resolveKeyTransparencyRootContractFromMetadata,
    appendKeyTransparencyRootAnchor,
    upsertKeyTransparencyRootContractInMetadata,
    verifyMemberPublicKeyProofAgainstTransparencyRootContract,
} = require('../org/v3/keyTransparency');

function asBase64Json(payload) {
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

function run() {
    const memberId = 'mem_root_contract';
    const actorMemberId = 'mem_owner';
    const nowA = new Date('2026-05-20T10:00:00.000Z').toISOString();
    const nowB = new Date('2026-05-20T10:05:00.000Z').toISOString();
    const nowC = new Date('2026-05-20T10:10:00.000Z').toISOString();

    const keyV1 = asBase64Json({ kty: 'EC', crv: 'P-256', x: 'aa', y: 'bb' });
    const keyV2 = asBase64Json({ kty: 'EC', crv: 'P-256', x: 'cc', y: 'dd' });

    const emptyTransparency = resolveOrganizationKeyTransparencyFromMetadata({}, { nowIso: nowA });
    const registerV1 = registerMemberPublicKeyInTransparency(emptyTransparency, {
        memberId,
        actorMemberId,
        keyPurpose: 'encryption',
        publicKey: keyV1,
        reason: 'initial_register',
        nowIso: nowA,
    });
    assert.equal(registerV1.ok, true, 'v1 key registration should succeed');

    let metadata = upsertOrganizationKeyTransparencyInMetadata({}, registerV1.state);
    const contractBeforeAnchor = resolveKeyTransparencyRootContractFromMetadata(metadata, {
        nowIso: nowA,
        fallbackRootHash: registerV1.state.rootHash,
    });
    const anchorV1 = appendKeyTransparencyRootAnchor(contractBeforeAnchor, {
        rootHash: registerV1.state.rootHash,
        source: 'member_key_register',
        memberId,
        actorMemberId,
        keyPurpose: 'encryption',
        reason: 'initial_register',
        logLength: registerV1.state.log.length,
        nowIso: nowA,
    });
    assert.equal(anchorV1.ok, true, 'root anchor for v1 should succeed');
    assert.equal(anchorV1.alreadyAnchored, false, 'first root should not be pre-anchored');
    assert.equal(anchorV1.contract.anchorCount, 1, 'anchor chain should contain first anchor');
    metadata = upsertKeyTransparencyRootContractInMetadata(metadata, anchorV1.contract);

    const proofV1 = buildMemberPublicKeyProof(registerV1.state, {
        memberId,
        keyPurpose: 'encryption',
        nowIso: nowA,
    });
    assert.ok(proofV1, 'proof should exist for registered key');
    const verifyV1 = verifyMemberPublicKeyProofAgainstTransparencyRootContract(
        proofV1,
        resolveKeyTransparencyRootContractFromMetadata(metadata, { nowIso: nowA })
    );
    assert.equal(verifyV1.ok, true, 'proof should verify against anchored root');
    assert.equal(verifyV1.anchored, true, 'proof root should map to explicit anchor');
    assert.equal(verifyV1.isLatestRoot, true, 'v1 anchor should be latest before rotation');

    const registerV2 = registerMemberPublicKeyInTransparency(registerV1.state, {
        memberId,
        actorMemberId,
        keyPurpose: 'encryption',
        publicKey: keyV2,
        reason: 'rotate_key',
        nowIso: nowB,
    });
    assert.equal(registerV2.ok, true, 'v2 key rotation should succeed');
    metadata = upsertOrganizationKeyTransparencyInMetadata(metadata, registerV2.state);
    const anchorV2 = appendKeyTransparencyRootAnchor(
        resolveKeyTransparencyRootContractFromMetadata(metadata, {
            nowIso: nowB,
            fallbackRootHash: registerV2.state.rootHash,
        }),
        {
            rootHash: registerV2.state.rootHash,
            source: 'member_key_rotate',
            memberId,
            actorMemberId,
            keyPurpose: 'encryption',
            reason: 'rotate_key',
            logLength: registerV2.state.log.length,
            nowIso: nowB,
        }
    );
    assert.equal(anchorV2.ok, true, 'root anchor for v2 should succeed');
    assert.equal(anchorV2.contract.anchorCount, 2, 'anchor chain should include rotated root');
    metadata = upsertKeyTransparencyRootContractInMetadata(metadata, anchorV2.contract);

    const verifyOldProofAfterRotate = verifyMemberPublicKeyProofAgainstTransparencyRootContract(
        proofV1,
        resolveKeyTransparencyRootContractFromMetadata(metadata, { nowIso: nowB })
    );
    assert.equal(verifyOldProofAfterRotate.ok, true, 'old proof root should remain anchored in history');
    assert.equal(verifyOldProofAfterRotate.isLatestRoot, false, 'old proof should not be latest after rotation');

    const revoke = revokeMemberPublicKeyInTransparency(registerV2.state, {
        memberId,
        actorMemberId,
        reason: 'member_removed',
        nowIso: nowC,
    });
    assert.equal(revoke.ok, true, 'revoke should succeed');
    metadata = upsertOrganizationKeyTransparencyInMetadata(metadata, revoke.state);
    const anchorRevoke = appendKeyTransparencyRootAnchor(
        resolveKeyTransparencyRootContractFromMetadata(metadata, {
            nowIso: nowC,
            fallbackRootHash: revoke.state.rootHash,
        }),
        {
            rootHash: revoke.state.rootHash,
            source: 'member_key_revoke',
            memberId,
            actorMemberId,
            keyPurpose: 'encryption',
            reason: 'member_removed',
            logLength: revoke.state.log.length,
            nowIso: nowC,
        }
    );
    assert.equal(anchorRevoke.ok, true, 'revoke root anchor should succeed');
    assert.equal(anchorRevoke.contract.anchorCount, 3, 'anchor chain should include revoke root');
    metadata = upsertKeyTransparencyRootContractInMetadata(metadata, anchorRevoke.contract);

    const revokedProof = buildMemberPublicKeyProof(revoke.state, {
        memberId,
        keyPurpose: 'encryption',
        nowIso: nowC,
    });
    assert.equal(revokedProof, null, 'proof should be absent after revoke');

    const finalContract = resolveKeyTransparencyRootContractFromMetadata(metadata, { nowIso: nowC });
    assert.equal(finalContract.anchorCount, 3, 'round-trip metadata should preserve anchor chain length');
    assert.equal(finalContract.latestRootHash, revoke.state.rootHash, 'latest root should track current transparency root');

    console.log('PASS: organization v3 key transparency root-contract checks verified');
}

run();
