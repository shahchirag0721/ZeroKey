import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import {
  generateOrganizationPrivateKeys,
  importOrganizationPrivateKeys,
  openOrganizationVaultGrant,
  sealOrganizationVaultGrant,
} from '../src/lib/organizationSharedKeyCrypto.ts';
import envelopeValidators from '../../backend/org/v3/itemEnvelopeV3.js';
import signatureAdapter from '../../backend/org/v3/signatureAdapter.js';
import {
  ORGANIZATION_SIGNATURE_DOMAINS,
  organizationSigningText,
} from '../../backend/org/v3/organizationSignatureContract.mjs';

const [mode, output] = process.argv.slice(2);
assert.ok((mode === '--public-frame' && output) || (mode === '--isolated-native-fixture' && !output));

const [issuer, recipient] = await Promise.all([generateOrganizationPrivateKeys(), generateOrganizationPrivateKeys()]);
const [issuerKeys, recipientKeys] = await Promise.all([
  importOrganizationPrivateKeys(issuer), importOrganizationPrivateKeys(recipient),
]);
const binding = { organizationId: 'synthetic-tenant-Ω', vaultId: 'synthetic-vault-😀', memberId: 'synthetic-recipient', vaultKeyVersion: 3, grantVersion: 4 };
const issuerMemberId = 'synthetic-issuer';
const permissions = { canRead: true, canWrite: false, canManage: false, canExport: false };
const hierarchySchemaVersion = 2;
const organizationRootKeyVersion = 3;
const sharedVaultKey = randomBytes(32);
const fromWire = wire => JSON.parse(Buffer.from(wire, 'base64').toString('utf8'));
const toWire = value => Buffer.from(JSON.stringify(value)).toString('base64');

async function sign(unsigned) {
  const bytes = Buffer.from(organizationSigningText(ORGANIZATION_SIGNATURE_DOMAINS.grant, unsigned));
  const signature = await crypto.subtle.sign('Ed25519', issuerKeys.signingPrivateKey, bytes);
  return Buffer.from(signature).toString('base64');
}

async function resigned(unsigned) {
  return toWire({ ...unsigned, issuerSignature: await sign(unsigned) });
}

try {
  const wire = await sealOrganizationVaultGrant({
    ...binding, issuerMemberId, hierarchySchemaVersion, organizationRootKeyVersion, permissions,
    recipientPublicKey: recipient.encryptionPublicKey, signingKey: issuerKeys.signingPrivateKey, sharedVaultKey,
  });
  const envelope = fromWire(wire);
  const validation = envelopeValidators.validateOrganizationGrantEnvelopeV3(wire, { ...binding, requireSecureWrap: true });
  assert.equal(validation.ok, true, validation.error);
  const issuerResult = signatureAdapter.verifyOrganizationGrantEnvelopeSignatureV3({
    parsedEnvelope: envelope, publicKeyBase64: issuer.signingPublicKey,
  });
  assert.equal(issuerResult.ok, true, issuerResult.reason);
  const opened = await openOrganizationVaultGrant({
    grantCiphertext: wire, binding, recipientKeys, issuerMemberId, issuerSigningPublicKey: issuer.signingPublicKey,
  });
  try { assert.deepEqual(opened, Uint8Array.from(sharedVaultKey)); } finally { opened.fill(0); }

  if (mode === '--public-frame') {
    function lp(value) {
      const bytes = Buffer.from(value);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(bytes.length);
      return Buffer.concat([size, bytes]);
    }
    function version(value) {
      const bytes = Buffer.alloc(8);
      bytes.writeBigUInt64LE(BigInt(value));
      return bytes;
    }
    await writeFile(output, Buffer.concat([
      lp(binding.organizationId), lp(binding.vaultId), lp(binding.memberId), lp(issuerMemberId),
      version(binding.vaultKeyVersion), version(binding.grantVersion),
      lp(Buffer.from(issuer.signingPublicKey, 'base64')), lp(wire),
    ]));
    console.log('PASS: wrote a current, backend-verified synthetic grant public frame.');
  } else {
    const { issuerSignature, ...unsigned } = envelope;
    const { keyWrapFormat, ...legacy } = unsigned;
    assert.ok(keyWrapFormat);
    const wrapped = fromWire(unsigned.wrappedSharedVaultKey);
    const ephemeral = Buffer.from(wrapped.ephemeralPublicKey, 'base64');
    ephemeral.fill(0, ephemeral.length - 32);
    const ciphertext = Buffer.from(wrapped.ciphertext, 'base64');
    ciphertext[ciphertext.length - 1] ^= 1;
    const duplicate = Buffer.from(Buffer.from(wire, 'base64').toString('utf8').replace('{', '{"v":3,')).toString('base64');
    const negative = {
      legacy: await resigned(legacy),
      duplicate,
      unsignedMutation: toWire({ ...unsigned, permissions: { ...permissions, canWrite: true }, issuerSignature }),
      lowOrder: await resigned({
        ...unsigned, wrappedSharedVaultKey: toWire({ ...wrapped, ephemeralPublicKey: ephemeral.toString('base64') }),
      }),
      changedTag: await resigned({
        ...unsigned, wrappedSharedVaultKey: toWire({ ...wrapped, ciphertext: ciphertext.toString('base64') }),
      }),
      changedDigest: await resigned({ ...unsigned, aadDigest: Buffer.alloc(32).toString('base64url') }),
    };
    // This mode is captured in-process by the Rust test. All keys are synthetic.
    process.stdout.write(JSON.stringify({
      binding, issuerMemberId, permissions, hierarchySchemaVersion, organizationRootKeyVersion, wire, negative,
      issuerSpki: issuer.signingPublicKey, recipientPkcs8: recipient.encryptionPrivateKey,
      recipientSpki: recipient.encryptionPublicKey, wrongSpki: issuer.encryptionPublicKey,
      sharedVaultKey: sharedVaultKey.toString('base64'),
    }));
  }
} finally {
  sharedVaultKey.fill(0);
}
