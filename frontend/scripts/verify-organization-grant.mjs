import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  generateOrganizationPrivateKeys,
  importOrganizationPrivateKeys,
  openOrganizationVaultGrant,
  sealOrganizationVaultGrant,
} from '../src/lib/organizationSharedKeyCrypto.ts';
import signatureAdapter from '../../backend/org/v3/signatureAdapter.js';
import envelopeValidators from '../../backend/org/v3/itemEnvelopeV3.js';

const [issuer, recipient] = await Promise.all([
  generateOrganizationPrivateKeys().then(importOrganizationPrivateKeys),
  generateOrganizationPrivateKeys().then(importOrganizationPrivateKeys),
]);
const binding = {
  organizationId: 'fixture-organization', vaultId: 'fixture-vault', memberId: 'fixture-member',
  vaultKeyVersion: 2, grantVersion: 1,
};
const issuerMemberId = 'fixture-issuer';
const sharedVaultKey = randomBytes(32);
try {
  const grantCiphertext = await sealOrganizationVaultGrant({
    ...binding, issuerMemberId, hierarchySchemaVersion: 1, organizationRootKeyVersion: 1,
    permissions: { canRead: true, canWrite: false, canManage: false, canExport: false },
    recipientPublicKey: recipient.encryptionPublicKey, signingKey: issuer.signingPrivateKey, sharedVaultKey,
  });
  const parsedEnvelope = JSON.parse(Buffer.from(grantCiphertext, 'base64').toString());
  const secureBinding = { ...binding, requireSecureWrap: true };
  assert.equal(envelopeValidators.validateOrganizationGrantEnvelopeV3(grantCiphertext, secureBinding).ok, true);
  const { keyWrapFormat, ...legacyMetadata } = parsedEnvelope;
  assert.ok(keyWrapFormat);
  const legacy = Buffer.from(JSON.stringify(legacyMetadata)).toString('base64');
  assert.equal(envelopeValidators.validateOrganizationGrantEnvelopeV3(legacy, binding).ok, true);
  assert.equal(envelopeValidators.validateOrganizationGrantEnvelopeV3(legacy, secureBinding).ok, false);
  for (const override of [{ keyWrapFormat: 'future-kem' }, { v: '3' }, { alg: 'future-suite' },
    { runtimeContext: { ...parsedEnvelope.runtimeContext, hierarchySchemaVersion: 0 } }]) {
    const changed = Buffer.from(JSON.stringify({ ...parsedEnvelope, ...override })).toString('base64');
    assert.equal(envelopeValidators.validateOrganizationGrantEnvelopeV3(changed, binding).ok, false);
    await assert.rejects(openOrganizationVaultGrant({ grantCiphertext: changed, binding, recipientKeys: recipient,
      issuerMemberId, issuerSigningPublicKey: issuer.signingPublicKey }), /current secure/);
  }
  const signature = signatureAdapter.verifyOrganizationGrantEnvelopeSignatureV3({
    parsedEnvelope, publicKeyBase64: issuer.signingPublicKey,
  });
  assert.equal(signature.ok, true, signature.reason);
  const opened = await openOrganizationVaultGrant({
    grantCiphertext, binding, recipientKeys: recipient, issuerMemberId, issuerSigningPublicKey: issuer.signingPublicKey,
  });
  try {
    assert.deepEqual(Buffer.from(opened), sharedVaultKey);
  } finally {
    opened.fill(0);
  }
  for (const override of [{ organizationId: 'other-fixture-org' }, { vaultId: 'other-fixture-vault' },
    { memberId: 'other-fixture-member' }, { grantVersion: binding.grantVersion + 1 }]) {
    await assert.rejects(openOrganizationVaultGrant({ grantCiphertext, binding: { ...binding, ...override },
      recipientKeys: recipient, issuerMemberId, issuerSigningPublicKey: issuer.signingPublicKey }), /current secure/);
  }
} finally {
  sharedVaultKey.fill(0);
}
console.log('PASS: browser organization grant wrapping, recipient opening, and backend issuer verification.');
