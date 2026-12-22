// Compatibility with a549135:frontend/src/pages/dashboard/ImportExport.tsx.
// Synthetic, local, independent of the current writer. No user file or passphrase input.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { decryptVaultBackup } from '../src/lib/vaultBackup.ts';
import { parseRootWrapProfile } from '../../backend/lib/vaultProfileContract.mjs';
import { ORGANIZATION_ENVELOPE_V3 as policy } from '../../backend/org/v3/organizationEnvelopePolicy.mjs';
import envelopes from '../../backend/org/v3/itemEnvelopeV3.js';
import signatures from '../../backend/org/v3/signatureAdapter.js';

const bytes = length => Buffer.from(Array.from({ length }, (_, i) => i));
const base64 = value => Buffer.from(value).toString('base64');

function recoveryProfiles() {
  const legacy = { purpose: 'recovery', algorithm: 'argon2id', version: 0, generation: 0,
    iterations: 2, memoryKib: 8193, parallelism: 2 };
  for (const length of [7, 8, 13, 64, 65]) {
    const profile = { ...legacy, salt: base64(bytes(length)).replace(/=+$/, '') };
    assert.deepEqual(parseRootWrapProfile(profile, 'recovery', { legacyRecovery: true }),
      length >= 8 && length <= 64 ? profile : null);
    assert.equal(parseRootWrapProfile(profile, 'master', { legacyRecovery: true }), null);
    assert.equal(parseRootWrapProfile(profile, 'recovery'), null);
  }
  const current = { ...legacy, salt: base64(bytes(16)), generation: 1, version: 1, memoryKib: 262144 };
  assert.deepEqual(parseRootWrapProfile(current, 'recovery'), current);
  assert.equal(parseRootWrapProfile({ ...current, memoryKib: 262145 }, 'recovery'), null);
  assert.equal(parseRootWrapProfile({ ...current, version: 2 }, 'recovery'), null);
  for (const profile of [{ ...legacy, salt: current.salt, generation: 1 }, { ...current, generation: 0 }]) {
    assert.equal(parseRootWrapProfile(profile, 'recovery', { legacyRecovery: true }), null);
  }
}

function archivedGrants() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyBase64 = base64(publicKey.export({ type: 'spki', format: 'der' }));
  const orgId = 'fixture-org';
  const memberId = 'fixture-recipient';
  const vaultId = 'fixture-vault';
  const binding = { organizationId: orgId, vaultId, memberId };
  for (const current of [false, true]) {
    const grant = { v: 3, kind: policy.grantKind, scope: policy.grantScope, alg: policy.algorithm,
      ...(current && { keyWrapFormat: policy.grantWrapFormat }), orgId, vaultId, memberId,
      vaultKeyVersion: 1, grantVersion: 1,
      permissions: { canRead: true, canWrite: false, canManage: false, canExport: false },
      wrappedSharedVaultKey: base64(bytes(48)), aadDigest: 'synthetic_grant_digest',
      runtimeContext: { ...binding, kind: policy.runtimeKind, executionMode: policy.executionMode,
        hierarchySchemaVersion: 1, organizationRootKeyVersion: 1, vaultKeyVersion: 1, grantVersion: 1,
        issuerMemberId: 'fixture-issuer' },
      label: 'e\u0301 ≠ é · 🔑 · 日本語', metadata: { '\ue000': 'a', '🔐': 'b', '\ud800': '\udfff' } };
    const message = signatures.buildGrantEnvelopeSigningPayloadV3(grant);
    const issuerSignature = base64(sign(null, Buffer.from(message), privateKey));
    const archived = JSON.stringify({ ...grant, issuerSignature });
    const wire = '\u00a0' + base64(archived).replace(/=+$/, '') + '\u2029';
    const admitted = envelopes.validateOrganizationGrantEnvelopeV3(wire, binding);
    assert.equal(admitted.ok, true, admitted.error);
    assert.equal(signatures.verifyOrganizationGrantEnvelopeSignatureV3({
      publicKeyBase64, parsedEnvelope: admitted.parsed,
    }).ok, true);
    assert.equal(JSON.stringify(admitted.parsed), archived);
    const normalized = { ...admitted.parsed, label: admitted.parsed.label.normalize('NFC') };
    assert.notEqual(normalized.label, admitted.parsed.label);
    assert.equal(signatures.verifyOrganizationGrantEnvelopeSignatureV3({
      publicKeyBase64, parsedEnvelope: normalized,
    }).ok, false);
    // Observe the existing host conversion on a damaged copy without changing stored bytes.
    const damaged = Buffer.from(archived);
    const offset = damaged.indexOf(Buffer.from('e\u0301'));
    assert.ok(offset > 0);
    damaged[offset] = 0xff;
    const stored = base64(damaged);
    const parsed = envelopes.validateOrganizationGrantEnvelopeV3(stored, binding).parsed;
    assert.ok(parsed.label.startsWith('\ufffd'));
    assert.equal(signatures.verifyOrganizationGrantEnvelopeSignatureV3({
      publicKeyBase64, parsedEnvelope: parsed,
    }).ok, false);
    assert.equal(base64(damaged), stored);
    assert.equal(envelopes.validateOrganizationGrantEnvelopeV3(wire, { ...binding, requireSecureWrap: true }).ok, current);
    for (const field of Object.keys(binding)) {
      assert.equal(envelopes.validateOrganizationGrantEnvelopeV3(wire, { ...binding, [field]: 'other' }).ok, false);
    }
  }
}

async function archivedBackup() {
  const passphrase = 'Synthetic archive e\u0301 · 東京 · 🔐';
  const items = ['login', 'card', 'identity', 'note', 'sshkey'].map((itemType, i) => ({
    id: String(i), itemType, title: 'e\u0301 / é', username: '例', password: '', url: '', notes: '🔒\nنص',
    createdAt: '2025-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z',
  }));
  const payload = { format: 'zerokey-vault-export', version: 1, watermark: 'fixture',
    exportedAt: items[0].createdAt, itemCount: items.length, items };
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = await argon2idAsync(passphrase, salt, {
    t: 2, m: 32768, p: 1, dkLen: 32, asyncTick: 10, version: 0x13, maxmem: 2 ** 32 - 1,
  });
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']).finally(() => raw.fill(0));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, Buffer.from(JSON.stringify(payload)));
  const archive = { format: 'zerokey-encrypted-export', version: 1, algorithm: 'aes-256-gcm',
    kdf: { name: 'argon2id', memoryKib: 32768, iterations: 2, parallelism: 1, salt: base64(salt) },
    iv: base64(iv), ciphertext: base64(encrypted), createdAt: payload.exportedAt };
  const decoded = await decryptVaultBackup(JSON.stringify(archive), passphrase);
  assert.deepEqual(decoded, items);
  await assert.rejects(decryptVaultBackup(JSON.stringify({ ...archive, version: 2 }), passphrase),
    /Unsupported encrypted backup format/);
}

const checks = { recoveryProfiles, archivedGrants, archivedBackup };
const selected = process.argv.slice(2);
for (const name of selected.length ? selected : Object.keys(checks)) {
  assert.ok(Object.hasOwn(checks, name));
  await checks[name]();
  console.log('PASS synthetic compatibility: ' + name);
}
