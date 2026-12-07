import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ORGANIZATION_ENVELOPE_V3 as policy } from '../../backend/org/v3/organizationEnvelopePolicy.mjs';
import envelopes from '../../backend/org/v3/itemEnvelopeV3.js';
import signatures from '../../backend/org/v3/signatureAdapter.js';
import security from '../../backend/lib/security.js';

const artifact = await readFile(process.argv[2]);
const { instance, module } = await WebAssembly.instantiate(artifact);
assert.deepEqual(WebAssembly.Module.imports(module), []);
const { memory, test_wire_input, test_wire_output, test_wire_decode } = instance.exports;
const input = new Uint8Array(memory.buffer, test_wire_input(), policy.maxItemEncodedLength);
const output = new Uint8Array(memory.buffer, test_wire_output(), input.length / 4 * 3);
const strictUtf8 = new TextDecoder('utf-8', { fatal: true });
const historicalUtf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
let checked = 0;

function oracle(wire, historical) {
  const value = historical ? wire.trim() : wire;
  if (historical && !security.isBase64(value)) return null;
  try {
    const bytes = historical ? Buffer.from(value, 'base64') : Buffer.from(atob(value), 'latin1');
    if (bytes.length === 0 || (!historical && bytes.toString('base64') !== value)) return null;
    return (historical ? historicalUtf8 : strictUtf8).decode(bytes);
  } catch {
    return null;
  }
}

function run(wire, { kind = 0, historical = 0, capacity = output.length } = {}) {
  const bytes = Buffer.from(wire);
  assert.ok(bytes.length <= input.length);
  input.set(bytes);
  const size = test_wire_decode(kind, historical, bytes.length, capacity);
  assert.ok(input.subarray(0, bytes.length).every(byte => byte === 0));
  checked++;
  return { size, text: size >= 0 ? Buffer.from(output.subarray(0, size)).toString('utf8') : null };
}

for (const text of ['{}', '{"🧪":"\\ud800","notes":"値"}', '\ufeff{}', '{"v":3,"n":-0}', '{"x":"\\t\\r"}']) {
  const b64 = Buffer.from(text).toString('base64');
  for (const wire of [b64, b64.replace(/=+$/, ''), b64 + '===', '\ufeff\u00a0' + b64 + '\u2029',
    b64.slice(0, 2) + ' ' + b64.slice(2), b64.slice(0, 2) + '=' + b64.slice(2)]) {
    for (const historical of [0, 1]) assert.equal(run(wire, { historical }).text, oracle(wire, historical));
  }
}
for (const wire of ['', '=', 'Zg=', 'Zg==', 'Zh==', 'Zm8=', 'Zm9=', 'Z', 'Z-_=', '/w==', 'wK8=']) {
  for (const historical of [0, 1]) assert.equal(run(wire, { historical }).text, oracle(wire, historical));
}
for (let count = 1; count <= 120; count++) {
  const sample = Buffer.from(Array.from({ length: count }, (_, index) => 32 + ((count * 19 + index * 29) % 95)));
  const b64 = sample.toString('base64');
  for (const historical of [0, 1]) {
    for (const wire of [b64, b64.slice(0, -1), b64 + '==']) {
      assert.equal(run(wire, { historical }).text, oracle(wire, historical));
    }
  }
}

const grantBoundary = 'QkJC'.repeat(policy.maxGrantEncodedLength / 4);
assert.equal(run(grantBoundary, { kind: 1 }).size, policy.maxGrantEncodedLength / 4 * 3);
assert.equal(run(grantBoundary + 'A', { kind: 1 }).size, -6);
assert.ok(output.subarray(0, policy.maxGrantEncodedLength / 4 * 3).every(byte => byte === 0));
assert.equal(run('A'.repeat(input.length)).size, output.length);
assert.equal(test_wire_decode(0, 0, input.length + 1, output.length), -6);
checked++;
assert.equal(run('e30=', { capacity: 1 }).size, -7);
assert.equal(run('e30=', { capacity: 2 }).text, '{}');
assert.equal(run('/w==').size, -2);
assert.ok(output.subarray(0, 2).every(byte => byte === 0));
assert.equal(run('e30=', { kind: 2 }).size, -1);

const keypair = generateKeyPairSync('ed25519');
const publicKeyBase64 = keypair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const orgId = 'synthetic-organization';
const vaultId = 'synthetic-vault';
const memberId = 'synthetic-member';
const nonce = Buffer.alloc(12).toString('base64');
const runtimeContext = { kind: policy.runtimeKind, executionMode: policy.executionMode, organizationId: orgId, vaultId,
  hierarchySchemaVersion: 1, organizationRootKeyVersion: 1, vaultKeyVersion: 1, grantVersion: 1 };
const item = { v: 3, kind: policy.itemKind, scope: policy.itemScope, alg: policy.algorithm,
  fields: Object.fromEntries(['title', 'username', 'password', 'url', 'notes', 'totpSeed'].map(name =>
    [name, { ct: Buffer.alloc(12000, 7).toString('base64'), nonce }])),
  binding: { orgId, vaultId, itemId: 'synthetic-item', itemType: 'login', itemVersion: 1, keyVersion: 1,
    vaultKeyVersion: 1, grantVersion: 1, actorMemberId: memberId, createdByMemberId: memberId },
  itemKeyEnvelope: { wrappedItemKey: Buffer.alloc(48).toString('base64'), nonce },
  replay: { sequenceNumber: 1 }, runtimeContext: { ...runtimeContext, clientRuntime: 'browser' } };
const grant = { v: 3, kind: policy.grantKind, scope: policy.grantScope, alg: policy.algorithm, orgId, vaultId, memberId,
  vaultKeyVersion: 1, grantVersion: 1, permissions: { canRead: true, canWrite: false, canManage: false, canExport: false },
  wrappedSharedVaultKey: Buffer.alloc(48).toString('base64'), aadDigest: 'synthetic_grant_digest',
  runtimeContext: { ...runtimeContext, issuerMemberId: memberId } };
const modernGrant = { ...grant, keyWrapFormat: policy.grantWrapFormat };
const fixtures = [
  [0, item, 'clientSignature', signatures.buildItemEnvelopeSigningPayloadV3,
    envelopes.validateOrganizationItemCiphertextEnvelopeV3, signatures.verifyOrganizationItemEnvelopeSignatureV3],
  ...[grant, modernGrant].map(value => [1, value, 'issuerSignature', signatures.buildGrantEnvelopeSigningPayloadV3,
    envelopes.validateOrganizationGrantEnvelopeV3, signatures.verifyOrganizationGrantEnvelopeSignatureV3]),
];
const results = [];
const signedFixtures = [];
for (const [kind, record, sig, payload, validate, verify] of fixtures) {
  const canonical = payload(record);
  const signature = sign(null, Buffer.from(canonical), keypair.privateKey).toString('base64');
  const wire = Buffer.from(JSON.stringify({ ...record, [sig]: signature })).toString('base64');
  const variants = [wire, ' \u00a0' + wire.replace(/=+$/, '') + '==\u2029'];
  for (const historical of [0, 1]) {
    const variant = variants[historical];
    const admitted = validate(variant);
    assert.equal(admitted.ok, true, admitted.error);
    const parsed = JSON.parse(run(variant, { kind, historical }).text);
    assert.deepEqual(parsed, admitted.parsed);
    assert.equal(payload(parsed), canonical);
    assert.equal(verify({ parsedEnvelope: parsed, publicKeyBase64 }).ok, true);
  }
  results.push({ domain: kind === 0 ? 'item' : record.keyWrapFormat ? 'modern-grant' : 'historical-grant',
    wireBytes: wire.length, canonicalBytes: Buffer.byteLength(canonical) });
  signedFixtures.push({ kind, record, sig, payload, validate, verify, canonical, signature, wire });
}

const baselineChecks = checked;
for (const { kind, record, sig, payload, validate, verify, canonical, signature, wire } of signedFixtures) {
  const limit = kind === 0 ? policy.maxItemEncodedLength : policy.maxGrantEncodedLength;
  const atLimit = wire.padEnd(limit, '=');
  // At the raw ingress limit for both domains. Grant whitespace extends past
  // the encoded field limit while the inner field still fits it exactly.
  const atIngressLimit = '\ufeff' + atLimit.slice(0, -3).padEnd(input.length - 3, ' ');
  const atIngressAndFieldLimit = kind === 0 ? atIngressLimit : atLimit.padEnd(input.length, ' ');
  for (const variant of [wire, atLimit, atIngressAndFieldLimit]) {
    const admitted = validate(variant);
    assert.equal(admitted.ok, true, admitted.error);
    const parsed = JSON.parse(run(variant, { kind, historical: 2 }).text);
    assert.deepEqual(parsed, admitted.parsed);
    assert.equal(payload(parsed), canonical);
    assert.equal(verify({ parsedEnvelope: parsed, publicKeyBase64 }).ok, true);
  }
  if (kind === 1) {
    assert.equal(run(atIngressAndFieldLimit, { kind, historical: 1 }).size, -6);
    assert.equal(validate(atLimit + '=').ok, false);
    assert.equal(run(atLimit + '=', { kind, historical: 2 }).size, -6);
  }
  const unsignedVersion = Buffer.from(JSON.stringify({ ...record, v: 4, [sig]: signature })).toString('base64');
  assert.equal(JSON.parse(run(unsignedVersion, { kind, historical: 2 }).text).v, 4);
  assert.equal(validate(unsignedVersion).ok, false);
}

// Check the deliberate encoding difference without signing malformed input.
const malformedUtf8 = Buffer.from([0x22, 0xc0, 0xaf, 0x22]);
assert.equal(JSON.parse(malformedUtf8.toString('utf8')), '\ufffd\ufffd');
for (const historical of [0, 1, 2]) {
  assert.equal(run(malformedUtf8.toString('base64'), { historical }).size, -2);
  assert.ok(output.subarray(0, malformedUtf8.length).every(byte => byte === 0));
}
assert.equal(run(Buffer.from([0xff]), { historical: 2 }).size, -2);
assert.equal(run('\u0085e30=', { historical: 2 }).size, -2);
assert.equal(run('\u202fe30=\u3000', { historical: 2 }).text, '{}');
assert.equal(run('e30=\u00a0', { historical: 2, capacity: 1 }).size, -7);
assert.equal(test_wire_decode(1, 2, input.length + 1, output.length), -6);
checked++;

const priorWireChecks = checked;
// The historical reader uses ECMAScript trim, not a general Unicode
// whitespace predicate. Exercise both edges of the supported set.
for (const codePoint of [0x9, 0xa, 0xb, 0xc, 0xd, 0x20, 0xa0, 0x1680, 0x2000, 0x200a,
  0x2028, 0x2029, 0x202f, 0x205f, 0x3000, 0xfeff, 0x85, 0x180e, 0x200b, 0x2060]) {
  const boundary = String.fromCodePoint(codePoint);
  const wire = boundary + 'e30=' + boundary;
  assert.equal(run(wire, { historical: 2 }).text, oracle(wire, true));
  assert.equal(run(wire).size, -2);
}

console.log(JSON.stringify({ checks: checked, baselineChecks, priorWireChecks, additionalChecks: checked - baselineChecks,
  signedEnvelopes: results, wasmBytes: artifact.length,
  linearMemoryBytes: memory.buffer.byteLength, sha256: createHash('sha256').update(artifact).digest('hex') }));
