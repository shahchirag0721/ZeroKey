const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const {
    buildMemberKeyRegistrationSigningPayload,
    verifyOrganizationMemberKeyRegistration,
} = require('../org/v3/signatureAdapter');

const signingKey = generateKeyPairSync('ed25519');
const encryptionKey = generateKeyPairSync('x25519');
const exportPublicKey = (key) => key.export({ format: 'der', type: 'spki' }).toString('base64');
const signingPublicKey = exportPublicKey(signingKey.publicKey);

const signingRegistration = {
    organizationId: 'organization-test',
    memberId: 'member-test',
    keyPurpose: 'signing',
    publicKey: signingPublicKey,
    previousFingerprint: '',
};
const signRegistration = (registration) => sign(
    null,
    Buffer.from(buildMemberKeyRegistrationSigningPayload(registration)),
    signingKey.privateKey,
).toString('base64');

assert.equal(verifyOrganizationMemberKeyRegistration({
    ...signingRegistration,
    signature: signRegistration(signingRegistration),
}).ok, true);
const unknownPurpose = { ...signingRegistration, keyPurpose: 'future-signature' };
assert.equal(verifyOrganizationMemberKeyRegistration({
    ...unknownPurpose, signingPublicKey, signature: signRegistration(unknownPurpose),
}).ok, false);

const encryptionRegistration = {
    ...signingRegistration,
    keyPurpose: 'encryption',
    publicKey: exportPublicKey(encryptionKey.publicKey),
    previousFingerprint: 'previous-encryption-fingerprint',
};
const encryptionProof = verifyOrganizationMemberKeyRegistration({
    ...encryptionRegistration,
    signingPublicKey,
    signature: signRegistration(encryptionRegistration),
});
assert.equal(encryptionProof.ok, true);
assert.match(encryptionProof.fingerprint, /^[\w-]{43}$/);
console.log('PASS: organization member key registration verifies native Ed25519 and X25519 keys');
