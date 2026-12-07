import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import * as profiles from '../frontend/src/lib/crypto/argon2Policy.ts';
import { profileVectors, recoveryContext, roleProfiles } from '../crypto/policy/tests/v1-reference.mjs';
// Node's source-level TypeScript loader requires WASM. The application's
// generated ESM runs after this boundary without any WASM runtime.
Object.defineProperty(globalThis, 'WebAssembly', { value: undefined });
const [generated, vault, { ORGANIZATION_ENVELOPE_V3: organization, hasOrganizationRuntimeProfile },
  { ORGANIZATION_SIGNATURE_DOMAINS: signing }] = await Promise.all([
  import('../crypto/policy/generated-v1.mjs'), import('../backend/lib/vaultProfileContract.mjs'),
  import('../backend/org/v3/organizationEnvelopePolicy.mjs'), import('../backend/org/v3/organizationSignatureContract.mjs'),
]);

assert.equal(typeof WebAssembly, 'undefined');
assert.equal(generated.POLICY_SPEC_VERSION, 1);
assert.equal(vault.isSupportedArgonProfile, generated.isSupportedArgonProfile);
assert.equal(profiles.admitsHistoricalBrowserArgon2, generated.isSupportedArgonProfile);
assert.deepEqual([generated.LEGACY_KDF_ALGORITHM, generated.DUAL_SECRET_KDF_ALGORITHM, generated.WRAPPED_KEY_BYTES,
  generated.WRAP_SALT_BYTES, generated.WRAP_NONCE_BYTES, generated.ITEM_ENVELOPE_LEGACY, generated.ITEM_ENVELOPE_CURRENT],
[vault.LEGACY_KDF_ALGORITHM, vault.DUAL_SECRET_KDF_ALGORITHM, vault.WRAPPED_ROOT_BYTES,
  vault.WRAP_SALT_BYTES, vault.WRAP_NONCE_BYTES, vault.PERSONAL_ITEM_ENVELOPE_LEGACY, vault.PERSONAL_ITEM_ENVELOPE_CURRENT]);
assert.deepEqual({ legacySaltMin: generated.LEGACY_SALT_MIN_BYTES, legacySaltMax: generated.LEGACY_SALT_MAX_BYTES,
  legacyNonceMax: generated.LEGACY_NONCE_MAX_BYTES }, vault.ROOT_FORMAT_LIMITS);
assert.deepEqual([generated.VAULT_WRAP, generated.IDENTITY_PROOF, generated.BACKUP_V1, generated.MASTER_UPGRADE],
  [profiles.VAULT_WRAP_ARGON2, profiles.IDENTITY_PROOF_ARGON2, profiles.VAULT_ARCHIVE_V1_ARGON2, profiles.PROFILE_UPGRADE_ARGON2]);
assert.deepEqual([generated.ORG_ENVELOPE_VERSION, generated.ORG_ENVELOPE_ALGORITHM, generated.ORG_GRANT_KIND,
  generated.ORG_GRANT_SCOPE, generated.ORG_GRANT_WRAP_FORMAT, generated.ORG_RUNTIME_KIND, generated.ORG_EXECUTION_MODE],
[organization.version, organization.algorithm, organization.grantKind, organization.grantScope,
  organization.grantWrapFormat, organization.runtimeKind, organization.executionMode]);
assert.deepEqual([generated.ORG_ITEM_SIGNING_DOMAIN, generated.ORG_GRANT_SIGNING_DOMAIN, generated.ORG_MEMBER_SIGNING_DOMAIN],
  [signing.item, signing.grant, signing.memberKey]);
assert.deepEqual(Buffer.from(generated.RECOVERY_WRAP_CONTEXT), Buffer.from(recoveryContext));
assert.equal(Buffer.byteLength(generated.RECOVERY_WRAP_CONTEXT), 33);
assert.equal(generated.ARGON2ID_VERSION, 19);
for (const [role, expected] of Object.entries(roleProfiles)) assert.deepEqual(generated[role], expected, role);
for (const [label, memoryKib, iterations, parallelism, expected] of profileVectors) {
  const profile = { memoryKib, iterations, parallelism };
  assert.equal(vault.isSupportedArgonProfile(profile), expected, label);
  assert.equal(generated.isSupportedArgonProfile(profile), expected, label);
}

for (const hierarchySchemaVersion of [0, 1, 1000, 1001]) {
  for (const organizationRootKeyVersion of [0, 1, 1_000_000, 1_000_001]) {
    const expected = hierarchySchemaVersion > 0 && hierarchySchemaVersion <= 1000
      && organizationRootKeyVersion > 0 && organizationRootKeyVersion <= 1_000_000;
    assert.equal(hasOrganizationRuntimeProfile({ kind: generated.ORG_RUNTIME_KIND,
      executionMode: generated.ORG_EXECUTION_MODE, hierarchySchemaVersion, organizationRootKeyVersion }), expected);
  }
}

const cases = [null, undefined, 0, [], {}, { memoryKib: 8193 }];
const invalid = [NaN, Infinity, '2', false, null, 1.5, Number.MAX_SAFE_INTEGER + 1];
for (const parallelism of [-1, 0, 1, 2, 3, 4, 5, ...invalid]) {
  for (const iterations of [-1, 0, 1, 2, 3, 4, 5, 6, 7, ...invalid]) {
    const minimum = 8 * (typeof parallelism === 'number' ? parallelism : 0);
    for (const memoryKib of [minimum - 1, minimum, minimum + 1, 8193, 65536, 262143, 262144, 262145, ...invalid]) {
      cases.push({ memoryKib, iterations, parallelism });
    }
  }
}
// Independent pre-adoption behavior. Keep this test oracle separate from the
// generated limits and the active application imports.
function legacyAdmitsArgonProfile(value) {
  if (!value || typeof value !== 'object') return false;
  const { memoryKib, iterations, parallelism } = value;
  return Number.isSafeInteger(parallelism) && parallelism >= 1 && parallelism <= 4
    && Number.isSafeInteger(memoryKib) && memoryKib >= 8 * parallelism && memoryKib <= 256 * 1024
    && Number.isSafeInteger(iterations) && iterations >= 1 && iterations <= 6;
}
const expected = cases.map(legacyAdmitsArgonProfile);
assert.deepEqual(cases.map(vault.isSupportedArgonProfile), expected);

function benchmark(validator) {
  let count = 0;
  for (let repeat = 0; repeat < 256; repeat++) {
    for (const candidate of cases) count += validator(candidate) ? 1 : 0;
  }
  assert.equal(count, 256 * expected.filter(Boolean).length);
}
const samples = { legacy: [], active: [] };
const validators = { legacy: legacyAdmitsArgonProfile, active: vault.isSupportedArgonProfile };
for (const validator of Object.values(validators)) benchmark(validator);
for (let round = 0; round < 7; round++) {
  const order = round % 2 === 0 ? ['legacy', 'active'] : ['active', 'legacy'];
  for (const name of order) {
    const started = performance.now();
    benchmark(validators[name]);
    samples[name].push(performance.now() - started);
  }
}
const median = samples => samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];
console.log(JSON.stringify({ engine: process.version, wasmAvailable: typeof WebAssembly !== 'undefined',
  profileCases: cases.length, independentProfileCases: profileVectors.length,
  organizationRuntimeCases: 16, checksPerTimingSample: cases.length * 256,
  legacyMedianMs: median(samples.legacy), activeMedianMs: median(samples.active) }));
