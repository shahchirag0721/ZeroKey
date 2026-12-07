import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Session } from 'node:inspector/promises';
import { ORGANIZATION_ENVELOPE_V3 as policy } from '../../backend/org/v3/organizationEnvelopePolicy.mjs';
import envelopes from '../../backend/org/v3/itemEnvelopeV3.js';
import signatures from '../../backend/org/v3/signatureAdapter.js';

const [artifactPath, seed = 'dd4ee679'] = process.argv.slice(2);
assert.ok(artifactPath && /^[a-f\d]{8}$/i.test(seed));
let state = Number.parseInt(seed, 16);
function sample(limit) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor(state / 2 ** 32 * limit);
}

const bytes = await readFile(artifactPath);
const { instance } = await WebAssembly.instantiate(bytes);
const wire = instance.exports;
const input = new Uint8Array(wire.memory.buffer, wire.test_wire_input(), policy.maxItemEncodedLength);
const output = new Uint8Array(wire.memory.buffer, wire.test_wire_output(), input.length / 4 * 3);
const keys = generateKeyPairSync('ed25519');
const publicKeyBase64 = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const wrongIssuer = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
const expected = { organizationId: 'synthetic-org', vaultId: 'synthetic-vault', memberId: 'synthetic-reader',
  grantVersion: 2, vaultKeyVersion: 8, organizationRootKeyVersion: 4, hierarchySchemaVersion: 1 };
const { organizationId: orgId, vaultId, memberId, grantVersion, vaultKeyVersion, ...hierarchy } = expected;
const legacy = { v: 3, kind: policy.grantKind, scope: policy.grantScope, alg: policy.algorithm,
  orgId, vaultId, memberId, grantVersion, vaultKeyVersion,
  permissions: { canRead: true, canWrite: false, canManage: false, canExport: false },
  wrappedSharedVaultKey: Buffer.alloc(48).toString('base64'), aadDigest: 'synthetic_grant_digest',
  runtimeContext: { kind: policy.runtimeKind, executionMode: policy.executionMode,
    organizationId: orgId, vaultId, grantVersion, vaultKeyVersion, ...hierarchy, issuerMemberId: 'synthetic-issuer' } };
const signed = [legacy, { ...legacy, keyWrapFormat: policy.grantWrapFormat }].map(grant => ({ ...grant,
  issuerSignature: sign(null, Buffer.from(signatures.buildGrantEnvelopeSigningPayloadV3(grant)), keys.privateKey).toString('base64') }));
const signedPayloads = new Map(signed.map(grant => [grant.issuerSignature, signatures.buildGrantEnvelopeSigningPayloadV3(grant)]));
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64');
function verifyHistoricalAndCurrent() {
  let assertions = 0;
  for (const grant of signed) {
    const encoded = '\u00a0' + encode(grant).replace(/=+$/, '') + '\u2029';
    const valid = envelopes.validateOrganizationGrantEnvelopeV3(encoded, expected);
    assert.ok(valid.ok);
    assert.equal(envelopes.validateOrganizationGrantEnvelopeV3(encoded, { ...expected, requireSecureWrap: true }).ok,
      grant.keyWrapFormat === policy.grantWrapFormat);
    assertions += 2;
    for (const [field, value] of Object.entries({ organizationId: 'other-org', vaultId: 'other-vault', memberId: 'other-reader',
      grantVersion: 1, vaultKeyVersion: 7, organizationRootKeyVersion: 3, hierarchySchemaVersion: 2 })) {
      assert.equal(envelopes.validateOrganizationGrantEnvelopeV3(encoded, { ...expected, [field]: value }).ok, false);
      assertions++;
    }
    for (const record of [{ ...grant, permissions: { ...grant.permissions, canWrite: true } },
      { ...grant, runtimeContext: { ...grant.runtimeContext, issuerMemberId: 'other-issuer' } }]) {
      const parsed = envelopes.validateOrganizationGrantEnvelopeV3(encode(record), expected);
      assert.ok(parsed.ok);
      assert.equal(signatures.verifyOrganizationGrantEnvelopeSignatureV3({ parsedEnvelope: parsed.parsed, publicKeyBase64 }).ok, false);
      assertions += 2;
    }
  }
  return assertions;
}
const corpus = signed.map(grant => ({ grant, style: 0 }));
const admittedBranches = new Set();
const session = new Session();
session.connect();
await session.post('Profiler.enable');
await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
const fields = ['v', 'kind', 'scope', 'alg', 'orgId', 'vaultId', 'memberId', 'grantVersion', 'vaultKeyVersion',
  'keyWrapFormat', 'permissions', 'wrappedSharedVaultKey', 'aadDigest', 'issuerSignature'];
const values = [undefined, null, false, 0, 1, 1_000_001, 'synthetic-other', '読者 🗝', ''];
const start = performance.now();
let admitted = 0;
let signaturesAccepted = 0;
let guidedAdds = 0;
const rounds = 768;
try {
  for (let index = 0; index < rounds; index++) {
    const parent = index < signed.length ? corpus[index] : corpus[sample(corpus.length)];
    const grant = structuredClone(parent.grant);
    let style = parent.style;
    if (index >= signed.length) {
      const target = sample(3);
      if (target === 0) grant[fields[sample(fields.length)]] = values[sample(values.length)];
      else if (target === 1) {
        const runtime = grant.runtimeContext;
        const field = Object.keys(runtime)[sample(Object.keys(runtime).length)];
        runtime[field] = values[sample(values.length)];
      } else style = sample(3);
    }
    const base = encode(grant);
    const text = style === 2 ? ' \u00a0' + base.replace(/=+$/, '') + '===\u2029' : style === 1 ? base.replace(/=+$/, '') : base;
    const result = envelopes.validateOrganizationGrantEnvelopeV3(text, expected);
    if (index < signed.length) assert.ok(result.ok);
    if (result.ok) {
      admitted++;
      const inputBytes = Buffer.from(text);
      input.set(inputBytes);
      const length = wire.test_wire_decode(1, 2, inputBytes.length, output.length);
      assert.ok(length > 0, `Rust wire admission diverged at ${index}, seed ${seed}.`);
      assert.deepEqual(JSON.parse(Buffer.from(output.subarray(0, length)).toString('utf8')), result.parsed);
      assert.ok(input.subarray(0, inputBytes.length).every(byte => byte === 0));
      const params = { parsedEnvelope: result.parsed, publicKeyBase64 };
      const verified = signatures.verifyOrganizationGrantEnvelopeSignatureV3(params).ok;
      if (verified) signaturesAccepted++;
      assert.equal(verified, signatures.buildGrantEnvelopeSigningPayloadV3(result.parsed)
        === signedPayloads.get(result.parsed.issuerSignature));
      assert.equal(signatures.verifyOrganizationGrantEnvelopeSignatureV3({ ...params, publicKeyBase64: wrongIssuer }).ok, false);
    }
    const coverage = await session.post('Profiler.takePreciseCoverage');
    let novel = false;
    for (const script of coverage.result) {
      if (!/\/backend\/org\/v3\/(itemEnvelopeV3|signatureAdapter)\.js$/.test(script.url)) continue;
      for (const fn of script.functions) {
        for (const range of fn.ranges.filter(entry => entry.count > 0)) {
          const key = `${script.url}:${fn.ranges[0].startOffset}:${range.startOffset}:${range.endOffset}`;
          if (!admittedBranches.has(key)) { admittedBranches.add(key); novel = true; }
        }
      }
    }
    if (novel && index >= signed.length) { corpus.push({ grant, style }); guidedAdds++; }
  }
} finally {
  await session.post('Profiler.stopPreciseCoverage');
  session.disconnect();
}

const historicalAndCurrentAssertions = verifyHistoricalAndCurrent();
console.log(JSON.stringify({ seed, rounds, historicalAndCurrentAssertions, inputCorpus: signed.length, finalCorpus: corpus.length, guidedAdds,
  v8ExecutedRanges: admittedBranches.size, rustWireDifferentialCases: admitted, signaturesAccepted,
  uniqueFailures: 0, durationMs: Math.round(performance.now() - start),
  wasmSha256: createHash('sha256').update(bytes).digest('hex') }));
