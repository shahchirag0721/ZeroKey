const assert = require('node:assert/strict');

const {
    ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH,
    resolveOrganizationKeyTransparencyFromMetadata,
    registerMemberPublicKeyInTransparency,
    revokeMemberPublicKeyInTransparency,
    listTransparencyDirectoryEntries,
    buildMemberPublicKeyProof,
    upsertOrganizationKeyTransparencyInMetadata,
} = require('../org/v3/keyTransparency');

function asBase64Json(payload) {
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
}

function run() {
    const nowIso = new Date('2026-05-20T12:00:00.000Z').toISOString();
    const memberId = 'mem_abc';
    const actorMemberId = 'mem_owner';
    const pubKeyV1 = asBase64Json({
        kty: 'EC',
        crv: 'P-256',
        x: 'a',
        y: 'b',
    });
    const pubKeyV2 = asBase64Json({
        kty: 'EC',
        crv: 'P-256',
        x: 'c',
        y: 'd',
    });

    const empty = resolveOrganizationKeyTransparencyFromMetadata({}, { nowIso });
    assert.equal(empty.log.length, 0, 'empty transparency state should start with no log entries');
    assert.equal(empty.rootHash, ORG_KEY_TRANSPARENCY_EMPTY_ROOT_HASH, 'empty state should expose empty root hash');

    const registered = registerMemberPublicKeyInTransparency(empty, {
        memberId,
        actorMemberId,
        keyPurpose: 'encryption',
        publicKey: pubKeyV1,
        reason: 'bootstrap',
        nowIso,
    });
    assert.equal(registered.ok, true, 'registration should succeed');
    assert.equal(registered.alreadyActive, false, 'first registration should not be already active');
    assert.equal(registered.state.log.length, 1, 'first registration should append one log entry');

    const duplicate = registerMemberPublicKeyInTransparency(registered.state, {
        memberId,
        actorMemberId,
        keyPurpose: 'encryption',
        publicKey: pubKeyV1,
        reason: 'duplicate',
        nowIso,
    });
    assert.equal(duplicate.ok, true, 'duplicate registration should still succeed');
    assert.equal(duplicate.alreadyActive, true, 'same key registration should be treated as already active');
    assert.equal(duplicate.state.log.length, 1, 'duplicate registration should not append new log entry');

    const rotated = registerMemberPublicKeyInTransparency(duplicate.state, {
        memberId,
        actorMemberId,
        keyPurpose: 'encryption',
        publicKey: pubKeyV2,
        reason: 'rotation',
        nowIso: new Date('2026-05-20T12:10:00.000Z').toISOString(),
    });
    assert.equal(rotated.ok, true, 'rotation should succeed');
    assert.equal(rotated.alreadyActive, false, 'rotation should not be marked already active');
    assert.equal(rotated.entry.event, 'rotate', 'second unique key should create rotate event');
    assert.equal(rotated.state.log.length, 2, 'rotation should append second log entry');

    const proof = buildMemberPublicKeyProof(rotated.state, {
        memberId,
        keyPurpose: 'encryption',
        nowIso,
    });
    assert.ok(proof, 'proof should resolve for active key');
    assert.equal(proof.transparencyIndex, 2, 'active key should point to latest index');
    assert.equal(proof.rootHash, rotated.state.rootHash, 'proof should share active root hash');
    assert.equal(proof.rootHashValid, true, 'proof should validate chain root');

    const list = listTransparencyDirectoryEntries(rotated.state, {
        memberIds: [memberId],
        nowIso,
    });
    assert.equal(list.entries.length, 1, 'directory should expose one active key entry');
    assert.equal(list.entries[0].memberId, memberId, 'directory entry should map to the member');
    assert.equal(list.entries[0].transparencyIndex, 2, 'directory should point to rotated key index');

    const revoked = revokeMemberPublicKeyInTransparency(rotated.state, {
        memberId,
        actorMemberId,
        reason: 'offboarded',
        nowIso: new Date('2026-05-20T12:20:00.000Z').toISOString(),
    });
    assert.equal(revoked.ok, true, 'revocation should succeed');
    assert.equal(revoked.alreadyRevoked, false, 'revocation should append revoke event when key exists');
    assert.equal(revoked.entries.length, 1, 'single-purpose revocation should append one revoke entry');
    const afterRevokeProof = buildMemberPublicKeyProof(revoked.state, {
        memberId,
        keyPurpose: 'encryption',
        nowIso,
    });
    assert.equal(afterRevokeProof, null, 'proof should not resolve after key revocation');

    const metadataRoundTrip = upsertOrganizationKeyTransparencyInMetadata({}, revoked.state);
    const normalized = resolveOrganizationKeyTransparencyFromMetadata(metadataRoundTrip, { nowIso });
    assert.equal(normalized.log.length, revoked.state.log.length, 'metadata upsert should retain log history');
    assert.equal(normalized.rootHash, revoked.state.rootHash, 'metadata upsert should retain root hash');

    console.log('PASS: organization v3 key transparency checks verified');
}

run();
