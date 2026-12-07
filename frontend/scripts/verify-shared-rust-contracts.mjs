import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { transform } from 'esbuild';
import { formatAccountKey, normalizeAccountKeyForCrypto } from '../src/lib/accountKey.ts';
import { isGeneratedRecoveryKey, normalizeRecoveryKeyInput } from '../src/lib/recoveryKey.ts';
import { createArgon2Executor } from '../src/lib/crypto/argon2WorkerClient.ts';
import * as policy from '../src/lib/crypto/argon2Policy.ts';
import { isSupportedArgonProfile, matchesVaultProfileReadback, parsePersonalItemEnvelope, parseRootWrapProfile } from '../../backend/lib/vaultProfileContract.mjs';
import { ORGANIZATION_SIGNATURE_DOMAINS, organizationSigningText } from '../../backend/org/v3/organizationSignatureContract.mjs';
import { hasOrganizationRuntimeProfile, ORGANIZATION_ENVELOPE_V3 } from '../../backend/org/v3/organizationEnvelopePolicy.mjs';
import { isSupportedArgonProfile as generatedAdmitsProfile } from '../../crypto/policy/generated-v1.mjs';
import { profileVectors } from '../../crypto/policy/tests/v1-reference.mjs';
import { loadRustProfileAdapter } from './fixtures/rust-profile-adapter.ts';

assert.ok([3, 5, 6].includes(process.argv.length), 'Pass the shared WASM, optional profile adapter and digest, and optional wire WASM.');
const wasm = await readFile(process.argv[2]);
const { instance, module } = await WebAssembly.instantiate(wasm);
assert.equal(WebAssembly.Module.imports(module).length, 0);
const { memory, zerokey_test_shared_memory: getOffset, zerokey_test_shared_run: run } = instance.exports;
const { zerokey_test_envelope_output: envelopeOffset, zerokey_test_envelope_run: runEnvelope } = instance.exports;
const offset = getOffset();
const capacity = 4096;
const input = new Uint8Array(memory.buffer, offset, capacity);
const output = new Uint8Array(memory.buffer, offset + capacity, capacity);
const testCounts = {};

function invoke(command, payload) {
  assert.ok(payload.length <= capacity);
  input.set(payload);
  const status = run(command, payload.length);
  return { status, bytes: Buffer.from(output.subarray(0, Math.max(0, status))) };
}

function test(group, command, payload, expected) {
  const { status, bytes } = invoke(command, payload);
  if (Buffer.isBuffer(expected)) assert.deepEqual(bytes.length === status ? bytes : status, expected, group);
  else if (typeof expected === 'boolean') assert.equal(status >= 0, expected, group);
  else assert.equal(status, expected, group);
  testCounts[group] = (testCounts[group] || 0) + 1;
}

const pack = (...parts) => Buffer.concat(parts.flat(Infinity));
function u32(value) { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(Number(value) >>> 0); return bytes; }
function u64(value) { const bytes = Buffer.alloc(8); bytes.writeBigUInt64LE(BigInt.asUintN(64, BigInt(value))); return bytes; }
function text(value) { const bytes = Buffer.from(value); return pack(u32(bytes.length), bytes); }
function utf16(value) { return pack(u32(value.length), Buffer.from(value, 'utf16le')); }
const work = ({ memoryKib, iterations, parallelism }) => pack(u32(memoryKib), u32(iterations), u32(parallelism));
const maybe = (value, encode) => value === undefined ? u32(0) : pack(u32(1), encode(value));
const numberedPurpose = name => ({ master: 0, recovery: 1 })[name] ?? 2;
const encoded = count => Buffer.alloc(count).toString('base64');
const maxInteger = Number.MAX_SAFE_INTEGER;

for (const [label, memoryKib, iterations, parallelism, expected] of profileVectors) {
  const profile = { memoryKib, iterations, parallelism };
  assert.equal(isSupportedArgonProfile(profile), expected, label);
  test('independentProfileReference', 1, work(profile), expected);
}

for (const memoryKib of [0, 7, 8, 15, 16, 24, 32, 8193, 32768, 65536, 66560, 262143, 262144, 262145, -1]) {
  for (const iterations of [0, 1, 2, 3, 4, 6, 7, -1]) {
    for (const parallelism of [0, 1, 2, 3, 4, 5, -1]) {
      const profile = { memoryKib, iterations, parallelism };
      assert.equal(generatedAdmitsProfile(profile), isSupportedArgonProfile(profile));
      test('policy', 1, work(profile), isSupportedArgonProfile(profile));
    }
  }
}

const currentMaster = { version: 1, algorithm: 'argon2id', purpose: 'master', salt: encoded(16),
  ...policy.VAULT_WRAP_ARGON2, generation: 1 };
const currentRecovery = { ...currentMaster, purpose: 'recovery' };
const legacyRecovery = { ...currentRecovery, version: 0, generation: 0, salt: encoded(9) };
const root = profile => pack(u32(profile.version), u32(numberedPurpose(profile.purpose)), text(profile.algorithm),
  text(profile.salt), work(profile), u64(profile.generation));
for (const profile of [currentMaster, currentRecovery, legacyRecovery]) {
  for (const changed of [{}, { version: 2 }, { algorithm: 'argon2i' }, { purpose: 'other' }, { generation: 0 },
    { generation: maxInteger }, { generation: maxInteger + 1 }, { generation: -1 }, { memoryKib: 262145 },
    ...[7, 8, 15, 16, 17, 63, 64, 65].flatMap(size => [{ salt: encoded(size) }, { salt: encoded(size).replace(/=+$/, '') }]),
    { salt: 'A'.repeat(21) + 'B==' }, { salt: encoded(16) + '\n' }, { salt: '?' }]) {
    for (const purpose of ['master', 'recovery', 'other']) {
      for (const legacyRecovery of [false, true]) {
        const candidate = { ...profile, ...changed };
        const expected = parseRootWrapProfile(candidate, purpose, { legacyRecovery });
        test('rootEnvelope', 2, pack(root(candidate), u32(numberedPurpose(purpose)), u32(legacyRecovery)), expected ? Buffer.from(expected.salt) : false);
      }
    }
  }
}

for (const itemEncVersion of [0, 1, 2, 3]) {
  for (const newWrap of [false, true]) {
    for (const wrappedItemKey of [encoded(47), encoded(48), encoded(49), encoded(48) + '=', '_'.repeat(64)]) {
      for (const itemKeyWrapNonce of [encoded(11), encoded(12), encoded(13), encoded(32), encoded(33),
        encoded(13).replace(/=+$/, ''), `${'A'.repeat(17)}B==`, encoded(12) + ' ']) {
        const candidate = { itemEncVersion, wrappedItemKey, itemKeyWrapNonce };
        const expected = parsePersonalItemEnvelope(candidate, { newWrap });
        test('itemEnvelope', 3, pack(u32(itemEncVersion), text(wrappedItemKey), text(itemKeyWrapNonce), u32(newWrap)),
          expected ? Buffer.from(expected.itemKeyWrapNonce) : false);
      }
    }
  }
}

const accountBody = '23456'.repeat(6);
const accountUnicode = ['ß', 'ﬃ', 'ſ', 'ı', 'İ', 'K', '\uFEFF', 'ä', '🧪', 'Ü', '\u0085', 'ⱥ', 'ǰ', 'ὑ']
  .flatMap(character => {
    const asciiLength = character.toUpperCase().replace(/[^A-Z0-9]/g, '').length;
    return [character + accountBody, accountBody.slice(0, accountBody.length - asciiLength) + character];
  });
for (const candidate of [accountBody, 'AK-' + accountBody, accountBody.slice(1), 'a-k\n' + accountBody,
  'ak-0io1z' + accountBody.slice(5), 'AK-' + accountBody + '\0', 'XY' + accountBody, '',
  ...accountUnicode]) {
  const expected = normalizeAccountKeyForCrypto(candidate);
  test('accountCodec', 4, pack(u32(256), text(candidate)), expected ? Buffer.from(expected + formatAccountKey(expected)) : false);
}
test('accountCodec', 4, pack(u32(30), text(' ' + accountBody)), -6);

const recovery = 'AAAAAA-BBBBBB-CCCCCC-DDDDDD';
for (const candidate of [recovery, recovery.toLowerCase(), recovery + '\n', '\uFEFF' + recovery.toLowerCase(),
  '\u0085' + recovery.toLowerCase(), '\u202F' + recovery, 'RK-Legacy-🗝️', '  old KEY Ñ  ', '',
  '111111-AAAAAA-BBBBBB-CCCCCC', 'aaaaaa-Ibbbbb-cccccc-dddddd', 'abcdefgh', '\t\u3000', ' legacy \u200B ',
  ...['\u000B', '\u001C', '\u1680', '\u2007', '\u180E', '\u2028', '\u2029', '\u205F'].map(space => space + recovery.toLowerCase() + space)]) {
  const expected = normalizeRecoveryKeyInput(candidate);
  test('recoveryCodec', 5, pack(u32(256), text(candidate)), pack(Buffer.of(Number(isGeneratedRecoveryKey(expected))), Buffer.from(expected)));
}
test('recoveryCodec', 5, pack(u32(2), text(recovery)), -6);
test('recoveryCodec', 5, pack(u32(16), u32(1), Buffer.of(255)), -2);

const domains = Object.values(ORGANIZATION_SIGNATURE_DOMAINS);
for (const [index, domain] of domains.entries()) {
  for (const [first, second] of [['2', '10'], ['label', 'permissions'], ['🧪', '\uE000'], ['中', 'A'], ['é', 'e\u0301'], ['__proto__', 'constructor'], ['\n', '\u0000']]) {
    for (const number of [0, -0, -1, 3, maxInteger, -maxInteger]) {
      const label = '✨"\\\n\u0001\u2028' + first;
      const record = { [second]: [number, null, { read: true, label }], [first]: label };
      test('organizationCanon', 6, pack(u32(index), u32(capacity), text(first), text(second), text(label), u64(number)),
        Buffer.from(organizationSigningText(domain, record)));
    }
  }
}
test('organizationCanon', 6, pack(u32(0), u32(capacity), text('duplicate'), text('duplicate'), text('value'), u64(1)), -2);
test('organizationCanon', 6, pack(u32(0), u32(4), text('a'), text('b'), text('v'), u64(1)), -7);
test('organizationCanon', 6, pack(u32(0), u32(capacity), text('a'), text('b'), text('v'), u64(maxInteger + 1)), -2);
let nested = null;
for (let depth = 0; depth <= 18; depth++) {
  test('organizationCanon', 12, pack(u32(0), u32(depth)), depth <= 16
    ? Buffer.from(organizationSigningText(domains[0], nested)) : -6);
  nested = [nested];
}
test('organizationCanon', 12, pack(u32(1), u32(64)), -2);
test('organizationCanon', 12, pack(u32(1), u32(65)), -6);
test('organizationCanon', 12, pack(u32(2), u32(2048)), -6);
test('organizationCanon', 12, pack(u32(3), u32(65536)), -7);
test('organizationCanon', 12, pack(u32(3), u32(65537)), -6);

// Intercept only derivation in the exact current backup reader. Reaching this
// sentinel means its actual framing parser admitted the file, with no KDF run.
const backupUrl = new URL('../src/lib/vaultBackup.ts', import.meta.url).href;
const backupSentinel = 'zeroKeyFixtureFrameAdmitted';
const registration = registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL === backupUrl && specifier === './crypto/browserArgon2.ts') {
    return { url: `data:text/javascript,export%20function%20deriveBrowserArgon2id()%7Bthrow%20new%20Error(%22${backupSentinel}%22)%7D`, shortCircuit: true };
  }
  return nextResolve(specifier, context);
} });
const { decryptVaultBackup } = await import(backupUrl);
registration.deregister();
const currentBackup = { format: 'zerokey-encrypted-export', version: 1, algorithm: 'aes-256-gcm',
  kdf: { name: 'argon2id', ...policy.VAULT_ARCHIVE_V1_ARGON2, salt: encoded(16) }, iv: encoded(12), ciphertext: encoded(17) };
function backupArgs(backup, limit = 1024) {
  return pack(u32(limit), text(backup.format), u32(backup.version), text(backup.algorithm), text(backup.kdf.name), work(backup.kdf),
    text(backup.kdf.salt), text(backup.iv), text(backup.ciphertext));
}
for (const override of [{}, { version: 2 }, { format: 'zkx' }, { algorithm: 'aes-256-cbc' }, { kdf: { ...currentBackup.kdf, memoryKib: 1048576 } },
  { kdf: { ...currentBackup.kdf, name: 'argon2i' } }, { ciphertext: 'A' }, { ciphertext: encoded(16) }, { ciphertext: encoded(18) },
  { ciphertext: encoded(17).replace(/=+$/, '') }, { ciphertext: 'AA=A' }, { iv: ' ' + encoded(12) + '\x0c' },
  { iv: encoded(12) + '\v' }, { kdf: { ...currentBackup.kdf, salt: `${'A'.repeat(21)}B==` } },
  { kdf: { ...currentBackup.kdf, salt: encoded(16).replace(/=+$/, '\r\n') } }]) {
  const profile = { ...currentBackup, ...override };
  let admitted = false;
  await assert.rejects(decryptVaultBackup(JSON.stringify(profile), 'synthetic'), error => {
    admitted = error.message === backupSentinel;
    return admitted || /(?:Invalid|Unsupported) encrypted backup format/.test(error.message);
  });
  test('backupFrame', 7, backupArgs(profile), admitted ? u32(atob(profile.ciphertext).length) : false);
}
test('backupFrame', 7, backupArgs(currentBackup, 23), -6);

const wrap = (ciphertext, nonce) => pack(text(ciphertext), text(nonce));
const vault = data => pack(text(data.kdfAlgorithm), text(data.kdfSalt), work({ memoryKib: data.argon2MemoryKib,
  iterations: data.argon2Iterations, parallelism: data.argon2Parallelism }), u64(data.keyVersion), maybe(data.rootGeneration, u64),
  wrap(data.vaultKeyWrappedByMaster, data.masterWrapNonce), wrap(data.vaultKeyWrappedByRecovery, data.recoveryWrapNonce),
  maybe(data.masterWrapProfile, root), maybe(data.recoveryWrapProfile, root));
const original = { kdfAlgorithm: 'argon2id', kdfSalt: encoded(9), argon2MemoryKib: 8193, argon2Iterations: 3, argon2Parallelism: 1,
  keyVersion: 1, rootGeneration: 1, vaultKeyWrappedByMaster: encoded(48), masterWrapNonce: encoded(13).replace(/=+$/, ''),
  vaultKeyWrappedByRecovery: encoded(48), recoveryWrapNonce: encoded(13) };
const upgraded = { ...original, argon2MemoryKib: 65536, keyVersion: 2, masterWrapNonce: encoded(12),
  masterWrapProfile: currentMaster, recoveryWrapProfile: legacyRecovery };
for (const expected of [original, upgraded, { ...upgraded, rootGeneration: maxInteger }]) {
  for (const mutation of [{}, { keyVersion: 0 }, { keyVersion: maxInteger + 1 }, { kdfAlgorithm: 'argon2d' },
    { rootGeneration: 2 }, { rootGeneration: undefined }, { rootGeneration: maxInteger + 1 }, { recoveryWrapNonce: encoded(14) },
    { kdfSalt: encoded(10) }, { vaultKeyWrappedByMaster: encoded(47) }, { recoveryWrapProfile: undefined },
    { recoveryWrapProfile: currentRecovery }, { masterWrapProfile: { ...currentMaster, memoryKib: 65538 } }]) {
    for (const legacyGeneration of [false, true]) {
      const actual = { ...expected, ...mutation };
      const matched = matchesVaultProfileReadback(expected, actual, { legacyGeneration });
      test('migration', 8, pack(u32(legacyGeneration), vault(expected), vault(actual)), Buffer.of(Number(matched)));
    }
  }
}
for (const revision of [0, 1, 2147483647, maxInteger - 1, maxInteger, maxInteger + 1, -1]) {
  test('migration', 11, u64(revision), revision >= 0 && revision < maxInteger ? u64(revision + 1) : -5);
}

// Run the literal TS derive method with a provider sentinel. Its imports and
// approved profiles remain those used by the app. Startup and Argon2 itself
// have independent qualification receipts and are outside this bridge test.
const source = await readFile(new URL('../src/lib/crypto/openPgpArgon2id.ts', import.meta.url), 'utf8');
const start = source.indexOf('      derive(input: Input) {');
const end = source.indexOf('\n      },', start);
const contexts = source.split(/\r?\n/).find(line => line.startsWith('const contexts = new Set'));
assert.ok(contexts && start >= 0 && end > start, 'Locate existing pure OpenPGP eligibility logic');
const { code } = await transform(`export function probe(policy) {
  const { IDENTITY_PROOF_ARGON2, isRegisteredArgon2Profile, KIT_CONTEXT, MASTER_WRAP_CONTEXT, PROFILE_UPGRADE_ARGON2,
    RECOVERY_WRAP_CONTEXT, VAULT_ARCHIVE_V1_ARGON2, VAULT_WRAP_ARGON2 } = policy;
  ${contexts}
  const encoder = new TextEncoder(); const run = () => true;
  return ({${source.slice(start, end)}\n}}).derive;
}`, { loader: 'ts', format: 'esm' });
const { probe } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const openPgp = probe(policy);
const historicalContext = 'zerokey:root-key-wrap:v1:recovery';
assert.equal(Buffer.byteLength(historicalContext), 33);
for (const profile of [policy.VAULT_WRAP_ARGON2, policy.PROFILE_UPGRADE_ARGON2, policy.IDENTITY_PROOF_ARGON2, { ...policy.VAULT_WRAP_ARGON2, memoryKib: 65537 }]) {
  for (const personalization of [undefined, historicalContext, 'zerokey:root-key-wrap:v1:master', 'zerokey:recovery-kit:v1', '', 'foreign']) {
    for (const secret of ['short', 'abcdefgh', '🙂'.repeat(2049)]) {
      for (const [saltBytes, lengthBytes] of [[8, 32], [7, 32], [512, 32], [513, 32], [16, 48]]) {
        const enabled = openPgp({ profile, personalization, secret, salt: new Uint8Array(saltBytes), lengthBytes });
        test('providerRoute', 9, pack(u32(0), work(profile), u32(Buffer.byteLength(secret)), u32(saltBytes), u32(0), u32(lengthBytes), maybe(personalization, text)),
          Buffer.of(enabled ? 0 : 1));
      }
    }
  }
}
for (const state of [0, 1, 2, 3]) {
  test('providerRoute', 9, pack(u32(state), work(policy.VAULT_WRAP_ARGON2), u32(8), u32(16), u32(1), u32(32), u32(0)),
    Buffer.of(state > 1 ? 2 : 1));
  test('providerRoute', 9, pack(u32(state), work({ ...policy.VAULT_WRAP_ARGON2, memoryKib: 1048576 }),
    u32(8), u32(16), u32(0), u32(32), u32(0)), Buffer.of(2));
}
for (const adLimit of [32, 33, 64]) {
  for (const [password, salt, secret, ad] of [[8, 16, 0, 33], [8, 16, 8, 32], [8, 16, 64, 33], [8, 16, 65, 33],
    [0, 7, 0, 0], [8192, 512, 0, 64], [8193, 16, 0, 32], [8, 513, 8, 0]]) {
    const admitted = password <= 8192 && salt >= 8 && salt <= 512 && secret <= 64 && ad <= adLimit;
    test('providerRoute', 13, pack(u32(adLimit), u32(password), u32(salt), u32(secret), u32(ad)), admitted ? 0 : -2);
  }
}

for (const active of [false, true]) {
  for (const queued of [0, 1, 6, 7, 8, 9, 0xffffffff]) {
    for (const cancelled of [false, true]) {
      test('resourceErrors', 10, pack(u32(queued), u32(active), u32(cancelled)), cancelled ? -9 : queued + Number(active) >= 8 ? -8 : 0);
    }
  }
}
const executor = createArgon2Executor(() => ({ terminate() {}, postMessage() {} }), () => true);
const enqueue = signal => executor('synthetic', new Uint8Array(16), policy.VAULT_WRAP_ARGON2, 32, undefined, signal);
const pending = Array.from({ length: 8 }, () => enqueue().catch(error => error.name));
try {
  await assert.rejects(enqueue(), /Too many local cryptographic operations/);
  test('resourceErrors', 10, pack(u32(7), u32(true), u32(false)), -8);
  await assert.rejects(enqueue(AbortSignal.abort()), { name: 'AbortError' });
  test('resourceErrors', 10, pack(u32(7), u32(true), u32(true)), -9);
} finally {
  executor.cancelAll();
  await Promise.all(pending);
}

test('resourceErrors', 2, u32(1), -2);
test('resourceErrors', 5, pack(u32(32), text('synthetic')), pack(Buffer.of(0), Buffer.from('synthetic')));
assert.ok(output[1]);
assert.equal(run(1, capacity + 1), -6);
assert.ok(input.every(byte => byte === 0) && output.every(byte => byte === 0));

let profileAdapterMetrics;
let envelopeBudgetMetrics;
if (process.argv[3]) {
  const numeric = Buffer.alloc(8);
  const numberCases = [0, -0, NaN, Infinity, -Infinity, Number.MIN_VALUE, Number.MAX_VALUE, 1e-7, 1e-6, 1e20, 1e21,
    0.1 + 0.2, 1.0000000000000002, 1e23, 1000000000000000100, -9007199254740992];
  function sign(domain, bits, first, second, value) {
    const number = bits.readDoubleLE();
    const candidate = { [first]: value, [second]: number };
    const expected = organizationSigningText(domains[domain], candidate);
    test('ecmascriptNumbersAndUtf16', 14, pack(u32(domain), bits, utf16(first), utf16(second), utf16(value)), Buffer.from(expected));
  }
  const unicodeCases = ['\ud800', '\udc00', 'a\udfffz', '🧪', '\uE000', '\ud800x\udfff', '\0\\"\r\n', 'e\u0301', '\u2028\u2029'];
  for (const [index, sequence] of unicodeCases.entries()) {
    for (const number of numberCases) {
      numeric.writeDoubleLE(number);
      sign(index % domains.length, numeric, sequence, 'number', sequence);
    }
  }
  numeric.writeDoubleLE(-0);
  for (const [first, second] of [['\ud800', '\ud800x'], ['\ud83e\uddea', '\ue000'], ['\udc00', '\udfff'], ['9', '10'], ['\u00e9', 'e\u0301']]) {
    for (let domain = 0; domain < domains.length; domain++) sign(domain, numeric, first, second, first + second);
  }
  let state = 0x9e3779b97f4a7c15n;
  for (let index = 0; index < 4096; index++) {
    state ^= state >> 12n;
    state = BigInt.asUintN(64, state ^ (state << 25n));
    state ^= state >> 27n;
    numeric.writeBigUInt64LE(BigInt.asUintN(64, state * 0x2545f4914f6cdd1dn));
    const unit = String.fromCharCode(Number(state & 0xffffn));
    sign(index % domains.length, numeric, unit, 'number', unit + unicodeCases[index % unicodeCases.length]);
  }
  test('ecmascriptNumbersAndUtf16', 14, pack(u32(0), numeric, utf16('\ud800'), utf16('\ud800'), utf16('x')), -2);
  test('ecmascriptNumbersAndUtf16', 14, pack(u32(0), numeric, utf16('x'.repeat(129)), utf16('b'), utf16('x')), -6);
  test('ecmascriptNumbersAndUtf16', 14, pack(u32(0), numeric, u32(1), Buffer.of(0)), -2);

  const { default: signatures } = await import('../../backend/org/v3/signatureAdapter.js');
  const payloadNumber = Buffer.alloc(8);
  function signatureValue(value) {
    if (value === null) return u32(0);
    if (typeof value === 'boolean') return pack(u32(1), u32(value));
    if (typeof value === 'number') {
      payloadNumber.writeDoubleLE(value);
      return pack(u32(2), payloadNumber);
    }
    if (typeof value === 'string') {
      if (runEnvelope && value.length > 128 && /^A+$/.test(value)) return pack(u32(6), u32(value.length));
      return pack(u32(3), utf16(value));
    }
    if (Array.isArray(value)) return pack(u32(4), u32(value.length), value.map(signatureValue));
    const pairs = Object.entries(value);
    return pack(u32(5), u32(pairs.length), pairs.map(([key, entry]) => pack(utf16(key), signatureValue(entry))));
  }
  const organizationId = 'synthetic-tenant';
  const vaultId = 'synthetic-vault';
  const memberId = 'synthetic-member';
  const runtimeContext = { kind: ORGANIZATION_ENVELOPE_V3.runtimeKind, executionMode: ORGANIZATION_ENVELOPE_V3.executionMode,
    organizationId, vaultId, hierarchySchemaVersion: 1, organizationRootKeyVersion: 3, vaultKeyVersion: 2, grantVersion: 7 };
  const fields = Object.fromEntries(['title', 'username', 'password', 'url', 'notes', 'totpSeed'].map(name => [name,
    { ct: encoded(48), nonce: encoded(12) }]));
  const item = { v: 3, kind: ORGANIZATION_ENVELOPE_V3.itemKind, scope: ORGANIZATION_ENVELOPE_V3.itemScope,
    alg: ORGANIZATION_ENVELOPE_V3.algorithm, fields, runtimeContext: { ...runtimeContext, clientRuntime: 'browser' },
    binding: { orgId: organizationId, vaultId, itemId: 'synthetic-item', itemType: 'login', itemVersion: 4,
      vaultKeyVersion: 2, keyVersion: 1, grantVersion: 7, actorMemberId: memberId, createdByMemberId: memberId },
    itemKeyEnvelope: { wrappedItemKey: encoded(48), nonce: encoded(12), aadDigest: 'synthetic-wrap-digest' },
    replay: { sequenceNumber: 28, previousEnvelopeHash: 'synthetic-prior-envelope' }, createdAt: '2026-12-04T00:00:00.000Z' };
  const grant = { v: 3, kind: ORGANIZATION_ENVELOPE_V3.grantKind, scope: ORGANIZATION_ENVELOPE_V3.grantScope,
    alg: ORGANIZATION_ENVELOPE_V3.algorithm, keyWrapFormat: ORGANIZATION_ENVELOPE_V3.grantWrapFormat,
    orgId: organizationId, vaultId, memberId, vaultKeyVersion: 2, grantVersion: 7,
    permissions: { canRead: true, canWrite: false, canManage: false, canExport: false },
    recipientKeyFingerprint: 'synthetic-recipient-fingerprint', runtimeContext: { ...runtimeContext, issuerMemberId: 'synthetic-issuer' },
    wrappedSharedVaultKey: encoded(64), aadDigest: 'synthetic-grant-digest' };
  const member = { organizationId, memberId, keyPurpose: 'signing', publicKey: encoded(44), previousFingerprint: '' };
  const signaturesFromPayload = [
    ...['login', 'card', 'identity', 'note', 'sshkey'].map(itemType => {
      const payload = { ...item, binding: { ...item.binding, itemType } };
      return [0, payload, signatures.buildItemEnvelopeSigningPayloadV3({ ...payload, clientSignature: 'omitted' })];
    }),
    [1, grant, signatures.buildGrantEnvelopeSigningPayloadV3({ ...grant, issuerSignature: 'omitted' })],
    ...['signing', 'encryption'].map(keyPurpose => {
      const payload = { ...member, keyPurpose };
      return [2, payload, signatures.buildMemberKeyRegistrationSigningPayload(payload)];
    }),
  ];
  for (const [domain, payload, expectedSigning] of signaturesFromPayload) {
    test('organizationFullPayload', 18, pack(u32(domain), signatureValue(payload)), Buffer.from(expectedSigning));
  }
  let nested = { '\ud800': ['\udc00', null, true, -0, 1e-7] };
  for (let index = 0; index < 16; index++) {
    const bytes = pack(u32(0), signatureValue(nested));
    if (index + 2 <= 16) test('organizationFullPayload', 18, bytes, Buffer.from(organizationSigningText(domains[0], nested)));
    else test('organizationFullPayload', 18, bytes, -6);
    nested = [nested];
  }
  test('organizationFullPayload', 18, pack(u32(0), u32(5), u32(25)), -6);
  test('organizationFullPayload', 18, pack(u32(0), u32(5), u32(2), utf16('duplicate'), u32(0), utf16('duplicate'), u32(0)), -2);

  if (runEnvelope) {
    const { default: envelopes } = await import('../../backend/org/v3/itemEnvelopeV3.js');
    const { generateKeyPairSync, sign: signItem, verify: verifyBytes } = await import('node:crypto');
    const largeItem = { ...item, fields: Object.fromEntries(Object.entries(fields).map(([name, field]) =>
      [name, { ...field, ct: 'A'.repeat(16_000) }])), replay: { ...item.replay, sequenceNumber: item.binding.itemVersion } };
    const expected = Buffer.from(signatures.buildItemEnvelopeSigningPayloadV3(largeItem));
    const keys = generateKeyPairSync('ed25519');
    const clientSignature = signItem(null, expected, keys.privateKey).toString('base64');
    const signed = { ...largeItem, clientSignature };
    const encodedWire = Buffer.from(JSON.stringify(signed)).toString('base64');
    assert.ok(envelopes.validateOrganizationItemCiphertextEnvelopeV3(encodedWire).ok);
    const largeOutput = new Uint8Array(memory.buffer, envelopeOffset(), 128 * 1024);
    const payload = signatureValue(largeItem);
    function checkEnvelope(domain, size, record, expectedReply, requestedCapacity = largeOutput.length) {
      const args = pack(u32(domain), u32(size), record);
      assert.ok(args.length <= input.length);
      input.set(args);
      const status = runEnvelope(args.length, requestedCapacity);
      if (Buffer.isBuffer(expectedReply)) {
        assert.equal(status, expectedReply.length);
        assert.deepEqual(Buffer.from(largeOutput.subarray(0, status)), expectedReply);
      } else assert.equal(status, expectedReply);
      testCounts.organizationEnvelopeWireBudget = (testCounts.organizationEnvelopeWireBudget || 0) + 1;
    }
    assert.ok(expected.length > 65_536);
    checkEnvelope(0, encodedWire.length, payload, expected);
    checkEnvelope(0, encodedWire.length, payload, -7, expected.length - 1);
    assert.ok(largeOutput.subarray(0, expected.length).every(byte => byte === 0), 'Failed write must publish no retained signing bytes');
    checkEnvelope(0, encodedWire.length, payload, expected, expected.length);
    checkEnvelope(0, 0, payload, -6);
    checkEnvelope(0, 4, payload, -7);
    checkEnvelope(0, ORGANIZATION_ENVELOPE_V3.maxItemEncodedLength + 1, payload, -6);
    checkEnvelope(0, ORGANIZATION_ENVELOPE_V3.maxItemEncodedLength, payload, expected);
    checkEnvelope(0, encodedWire.replace(/=+$/, '').length, payload, expected);
    checkEnvelope(2, 128, signatureValue(member), -1);
    const grantValue = signatureValue(grant);
    const grantExpected = Buffer.from(signatures.buildGrantEnvelopeSigningPayloadV3(grant));
    checkEnvelope(1, ORGANIZATION_ENVELOPE_V3.maxGrantEncodedLength, grantValue, grantExpected);
    checkEnvelope(1, ORGANIZATION_ENVELOPE_V3.maxGrantEncodedLength + 1, grantValue, -6);
    checkEnvelope(1, 65536, pack(u32(3), utf16('truncated').subarray(0, 5)), -2);
    checkEnvelope(1, 65536, pack(u32(6), u32(16_385)), -6);
    checkEnvelope(1, 65536, pack(u32(5), u32(2), utf16('same'), u32(0), utf16('same'), u32(0)), -2);

    if (process.argv[5]) {
      const wireProbe = await WebAssembly.instantiate(await readFile(process.argv[5]));
      const wire = wireProbe.instance.exports;
      const wireInput = new Uint8Array(wire.memory.buffer, wire.test_wire_input(), ORGANIZATION_ENVELOPE_V3.maxItemEncodedLength);
      const wireOutput = new Uint8Array(wire.memory.buffer, wire.test_wire_output(), wireInput.length / 4 * 3);
      const historicalGrant = { ...grant };
      delete historicalGrant.keyWrapFormat;
      const signedExtension = { '\ud800': ['\udc00', 1e-7, 1e21, false, null] };
      const publicKeyBase64 = keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
      const vectors = [
        [0, largeItem, 'clientSignature', signatures.buildItemEnvelopeSigningPayloadV3,
          envelopes.validateOrganizationItemCiphertextEnvelopeV3, signatures.verifyOrganizationItemEnvelopeSignatureV3],
        ...[historicalGrant, grant].map(value => [1, value, 'issuerSignature', signatures.buildGrantEnvelopeSigningPayloadV3,
          envelopes.validateOrganizationGrantEnvelopeV3, signatures.verifyOrganizationGrantEnvelopeSignatureV3]),
      ];
      for (const [domain, value, signatureField, nodeSigningText, validate, verify] of vectors) {
        const signedValue = { ...value, extension: signedExtension };
        const oracle = Buffer.from(nodeSigningText(signedValue));
        const signature = signItem(null, oracle, keys.privateKey);
        const canonicalWire = Buffer.from(JSON.stringify({ ...signedValue, [signatureField]: signature.toString('base64') })).toString('base64');
        for (const historical of [false, true]) {
          const encodedWire = historical ? '\u00a0' + canonicalWire.replace(/=+$/, '') + '======\u2029' : canonicalWire;
          const admitted = validate(encodedWire, { requireSecureWrap: domain === 1 && value !== historicalGrant });
          assert.equal(admitted.ok, true, admitted.error);
          const encoded = Buffer.from(encodedWire);
          wireInput.set(encoded);
          const size = wire.test_wire_decode(domain, historical ? 2 : 0, encoded.length, wireOutput.length);
          assert.ok(size > 0);
          const parsed = JSON.parse(Buffer.from(wireOutput.subarray(0, size)).toString('utf8'));
          assert.deepEqual(parsed, admitted.parsed);
          assert.equal(verify({ parsedEnvelope: parsed, publicKeyBase64 }).ok, true);
          delete parsed[signatureField];
          checkEnvelope(domain, encodedWire.trim().length, signatureValue(parsed), oracle);
          assert.equal(verifyBytes(null, Buffer.from(largeOutput.subarray(0, oracle.length)), keys.publicKey, signature), true);
        }
      }
    }

    function median(operation) {
      operation();
      const samples = Array.from({ length: 11 }, () => {
        const start = performance.now();
        operation();
        return performance.now() - start;
      }).sort((left, right) => left - right);
      return samples[5];
    }
    const args = pack(u32(0), u32(encodedWire.length), payload);
    envelopeBudgetMetrics = { canonicalBytes: expected.length, encodedWireBytes: encodedWire.length,
      fixtureOutputBytes: largeOutput.length, samples: 11,
      nodeMedianMs: median(() => Buffer.from(signatures.buildItemEnvelopeSigningPayloadV3(signed))),
      fixtureWasmMedianMs: median(() => { input.set(args); assert.equal(runEnvelope(args.length, expected.length), expected.length); }) };
  }

  const { requestWithCommitReadback } = await import('../src/lib/commitReadback.ts');
  const personal = pack(u32(0), text('a'), u64(1), u64(2));
  const orgTicket = (account, tenant, vaultId, epoch, operation) => pack(u32(1), text(account), text(tenant), text(vaultId), u64(epoch), u64(operation));
  const organization = orgTicket('a', 'tenant', 'vault', 1, 2);
  if (runEnvelope) {
    const group = 'personalProfileReadback';
    const args = ({ expected = original, candidate = expected, initial = personal, before = initial, after = before,
      cancelBefore = false, cancelAfter = false, rootMatches = true, legacy = false } = {}) =>
      pack(u32(legacy), initial, before, after, u32(cancelBefore), u32(cancelAfter), u32(rootMatches),
        vault(expected), vault(candidate));
    for (const expected of [original, upgraded]) {
      for (const change of [{}, { rootGeneration: undefined }, { keyVersion: 0 }, { keyVersion: 3 },
        { kdfSalt: encoded(10) }, { recoveryWrapNonce: encoded(12) }, { kdfAlgorithm: 'argon2i' }]) {
        for (const legacy of [false, true]) {
          const candidate = { ...expected, ...change };
          const matches = matchesVaultProfileReadback(expected, candidate, { legacyGeneration: legacy });
          test(group, 20, args({ expected, candidate, legacy }), matches ? 0 : -5);
        }
      }
    }
    const otherAccount = pack(u32(0), text('b'), u64(1), u64(2));
    const newEpoch = pack(u32(0), text('a'), u64(2), u64(2));
    const newOperation = pack(u32(0), text('a'), u64(1), u64(3));
    for (const [options, status] of [
      [{ initial: organization }, -4], [{ before: organization }, -4], [{ after: organization }, -4],
      [{ before: otherAccount }, -4], [{ after: otherAccount }, -4],
      [{ before: newEpoch }, -5], [{ after: newEpoch }, -5], [{ after: newOperation }, -5],
      [{ cancelBefore: true }, -9], [{ cancelAfter: true }, -9],
      [{ rootMatches: false }, -3], [{ rootMatches: false, cancelAfter: true }, -9],
      [{ expected: { ...original, keyVersion: 0 } }, -3],
    ]) test(group, 20, args(options), status);
    test(group, 20, args().subarray(0, -1), -2);
    test(group, 20, pack(args(), u32(1)), -2);
  }
  for (const delivery of [0, 1, 2]) {
    for (const cancelled of [false, true]) {
      for (const match of [false, true]) {
        let reads = 0;
        let commits = 0;
        try {
          const persisted = await requestWithCommitReadback({
            commit: async () => { commits++; if (delivery === 1) throw new Error('Synthetic interrupted response');
              if (delivery === 2) throw new Error('Synthetic rejection'); return match; },
            readback: async () => { reads++; return match; },
            checkScope: () => { if (cancelled) throw new Error('Retired scope'); },
            uncertainMessage: 'Readback unavailable', readbackOnUnclassifiedError: delivery === 1,
          });
          assert.equal(persisted, match);
        } catch (error) {
          assert.ok(cancelled || delivery === 2, error.message);
        }
        assert.ok(commits <= 1);
        assert.equal(reads > 0, !cancelled && delivery === 1);
        test('operationAndReadback', 15, pack(personal, personal, u32(delivery), u32(cancelled), u32(match)),
          cancelled ? -9 : reads ? Buffer.of(1) : delivery === 0 && match ? Buffer.of(0) : -5);
      }
    }
  }
  for (const [candidate, expected] of [[personal, -4], [orgTicket('b', 'tenant', 'vault', 1, 2), -4],
    [orgTicket('a', 'new', 'vault', 1, 2), -4], [orgTicket('a', 'tenant', 'different', 1, 2), -4],
    [orgTicket('a', 'tenant', 'vault', 2, 2), -5], [orgTicket('a', 'tenant', 'vault', 1, 3), -5],
    [orgTicket('a', 'tenant', 'vault', 0, 2), -5], [orgTicket('a', 'tenant', 'vault', 1, maxInteger + 1), -5],
    [orgTicket('a'.repeat(129), 'tenant', 'vault', 1, 2), -4], [organization, Buffer.of(0)]]) {
    test('operationAndReadback', 15, pack(organization, candidate, u32(0), u32(0), u32(1)), expected);
  }

  const grantPolicy = ORGANIZATION_ENVELOPE_V3;
  const binding = { tenant: 'tenant', vault: 'vault', recipient: 'member', issuer: 'issuer', vaultGeneration: 1, grantGeneration: 2 };
  const identity = value => pack(text(value.tenant), text(value.vault), text(value.recipient), text(value.issuer), u64(value.vaultGeneration), u64(value.grantGeneration));
  const baseline = { version: grantPolicy.version, kind: grantPolicy.grantKind, scope: grantPolicy.grantScope,
    algorithm: grantPolicy.algorithm, wrap: grantPolicy.grantWrapFormat, identity: binding, read: true, manage: false,
    runtime: { ...binding, kind: grantPolicy.runtimeKind, executionMode: grantPolicy.executionMode, hierarchySchemaVersion: 1, organizationRootKeyVersion: 1 } };
  for (const change of [{}, { version: 2 }, { wrap: 'unsupported' }, { kind: 'foreign' }, { scope: 'foreign' }, { algorithm: 'AES-256-CBC' },
    { read: false }, { read: false, manage: true }, ...['tenant', 'vault', 'recipient', 'issuer', 'vaultGeneration', 'grantGeneration'].map(field =>
      ({ identity: { ...binding, [field]: typeof binding[field] === 'string' ? 'wrong' : binding[field] + 1 } })),
    ...[{ hierarchySchemaVersion: 0 }, { hierarchySchemaVersion: 1000 }, { hierarchySchemaVersion: 1001 },
      { organizationRootKeyVersion: 1_000_000 }, { organizationRootKeyVersion: 1_000_001 }, { tenant: 'wrong' },
      { vault: 'wrong' }, { issuer: 'wrong' }, { grantGeneration: 3 }, { kind: 'foreign' }, { executionMode: 'foreign' }]
      .map(changed => ({ runtime: { ...baseline.runtime, ...changed } }))]) {
    const grant = { ...baseline, ...change };
    const runtime = grant.runtime;
    const passed = hasOrganizationRuntimeProfile(runtime) && ['tenant', 'vault', 'issuer', 'vaultGeneration', 'grantGeneration']
      .every(key => runtime[key] === binding[key]) && Object.keys(binding).every(key => grant.identity[key] === binding[key])
      && ['version', 'kind', 'scope', 'algorithm', 'wrap'].every(key => grant[key] === baseline[key]) && (grant.read || grant.manage);
    test('grantBinding', 16, pack(identity(binding), u32(grant.version), text(grant.kind), text(grant.scope), text(grant.algorithm),
      text(grant.wrap), identity(grant.identity), text(runtime.kind), text(runtime.executionMode), u32(runtime.hierarchySchemaVersion),
      u32(runtime.organizationRootKeyVersion), text(runtime.tenant), text(runtime.vault), text(runtime.issuer),
      u64(runtime.vaultGeneration), u64(runtime.grantGeneration), u32(grant.read), u32(grant.manage)), passed);
  }
  for (const [fileLimit, fieldLimit, ciphertextLimit, size] of [[113, 24, 17, 113], [112, 24, 17, 113], [113, 23, 17, 113],
    [113, 24, 16, 113], [0xffffffff, 24, 17, 0xffffffff], [1, 24, 17, 0xffffffff]]) {
    const passed = size <= fileLimit && fieldLimit >= 24 && ciphertextLimit >= 17;
    test('backupBudgets', 17, pack(u32(fileLimit), u32(fieldLimit), u32(ciphertextLimit), u32(size), backupArgs(currentBackup).subarray(4)),
      passed ? u32(17) : -6);
  }
  for (let index = 0; index < 512; index++) {
    const bytes = Buffer.alloc(index % 96);
    for (let cursor = 0; cursor < bytes.length; cursor++) {
      state = BigInt.asUintN(64, state * 6364136223846793005n + 1n);
      bytes[cursor] = Number(state >> 56n);
    }
    const command = index % 18 + 1;
    const first = invoke(command, bytes);
    assert.deepEqual(invoke(command, bytes), first, `Malformed case ${index} is deterministic`);
    assert.ok(first.status >= -9 && first.status <= capacity);
    testCounts.deterministicMalformed = (testCounts.deterministicMalformed || 0) + 1;
  }

  const adapterBytes = await readFile(process.argv[3]);
  const digestOf = bytes => createHash('sha256').update(bytes).digest('hex');
  const invalidModule = new Uint8Array(adapterBytes.subarray(0, 7));
  await assert.rejects(loadRustProfileAdapter(invalidModule, digestOf(invalidModule)), WebAssembly.CompileError);
  const emptyModule = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0);
  await assert.rejects(loadRustProfileAdapter(emptyModule, digestOf(emptyModule)), /Unexpected profile adapter exports/);
  const expectedDigest = process.argv[4];
  await assert.rejects(loadRustProfileAdapter(adapterBytes, '0'.repeat(64)), /integrity check failed/);
  await assert.rejects(loadRustProfileAdapter(new Uint8Array(2049), expectedDigest), /artifact metadata/);
  // A caller modifying its input during asynchronous verification cannot swap the module bytes.
  const mutable = Buffer.from(adapterBytes);
  const pendingAdapter = loadRustProfileAdapter(mutable, expectedDigest);
  mutable.fill(0);
  assert.equal((await pendingAdapter).capacity, 256);
  const started = performance.now();
  const adapter = await loadRustProfileAdapter(adapterBytes, expectedDigest);
  const initializationMs = performance.now() - started;
  const profiles = Array.from({ length: adapter.capacity }, (_, index) => ({
    memoryKib: [16, 8193, 262144, -1, 0x1_0000_2000, NaN, 100.5, 32][index % 8],
    iterations: [2, 3, 7][index % 3], parallelism: [1, 2, 4][index % 3],
  }));
  const results = new Uint8Array(profiles.length);
  const expected = Uint8Array.from(profiles, profile => Number(isSupportedArgonProfile(profile)));
  adapter.admitBatch(profiles, results);
  assert.deepEqual(results, expected);
  assert.deepEqual(Uint8Array.from(profiles, profile => Number(adapter.admits(profile))), expected);
  assert.throws(() => adapter.admitBatch([...profiles, profiles[0]], results), RangeError);
  assert.throws(() => adapter.admitBatch(profiles, new Uint8Array(1)), RangeError);
  const samplesPerMethod = 9;
  const repeatsPerSample = 3500;
  function timeBatch(operation) {
    const samples = Array.from({ length: samplesPerMethod }, () => {
      const cpuStart = process.cpuUsage();
      const start = performance.now();
      for (let repeat = 0; repeat < repeatsPerSample; repeat++) operation();
      const elapsedMs = performance.now() - start;
      const cpu = process.cpuUsage(cpuStart);
      assert.deepEqual(results, expected);
      return { elapsedMs, cpuMs: (cpu.user + cpu.system) / 1000 };
    }).sort((first, second) => first.elapsedMs - second.elapsedMs);
    return { medianElapsedMs: samples[Math.floor(samples.length / 2)].elapsedMs,
      meanCpuMs: samples.reduce((total, sample) => total + sample.cpuMs, 0) / samples.length };
  }
  const scalarInputs = profiles.map(profile => ({ ...profile }));
  const rssBefore = process.memoryUsage().rss;
  profileAdapterMetrics = { bytes: adapterBytes.length, sha256: digestOf(adapterBytes),
    initializationMs, linearMemoryBytes: adapter.memoryBytes, samples: samplesPerMethod, checksPerSample: repeatsPerSample * profiles.length,
    esm: timeBatch(() => { for (let i = 0; i < scalarInputs.length; i++) results[i] = Number(isSupportedArgonProfile(scalarInputs[i])); }),
    wasmScalar: timeBatch(() => { for (let i = 0; i < scalarInputs.length; i++) results[i] = Number(adapter.admits(scalarInputs[i])); }),
    wasmBatch: timeBatch(() => adapter.admitBatch(profiles, results)), rssBeforeBytes: rssBefore, rssAfterBytes: process.memoryUsage().rss };

  // Exercise exotic JavaScript objects after measuring ordinary parsed profiles.
  let reads = 0;
  const checkedProfile = { get memoryKib() { reads++; return 8193; }, iterations: 2, parallelism: 2 };
  assert.equal(adapter.admits(checkedProfile), true);
  assert.equal(reads, 1);
  adapter.admitBatch([checkedProfile], results);
  assert.equal(results[0], 1);
  assert.equal(reads, 2);
  const interrupted = { get memoryKib() { throw new Error('profile read interrupted'); }, iterations: 2, parallelism: 2 };
  assert.throws(() => adapter.admitBatch([checkedProfile, interrupted], results), /profile read interrupted/);
  const reentrant = { get memoryKib() { adapter.admitBatch([], results); return 8193; }, iterations: 2, parallelism: 2 };
  assert.throws(() => adapter.admitBatch([checkedProfile, reentrant], results), /already active/);
  adapter.admitBatch(profiles, results);
  assert.deepEqual(results, expected);
  testCounts.profileAdapter = profiles.length * 2 + 14;
}

// Measure equivalent profile checks through the actual test binding. The input
// is prepacked, so the WASM measurement covers transfer, validation and return,
// while the ESM measurement uses the current in-process object API.
const benchmarkProfile = { memoryKib: 8193, iterations: 2, parallelism: 2 };
const parsed = work(benchmarkProfile);
function timing(verify) {
  const samples = Array.from({ length: 15 }, () => {
    const started = performance.now();
    let accepted = 0;
    for (let index = 0; index < 20_000; index++) accepted += Number(verify());
    const ms = performance.now() - started;
    assert.equal(accepted, 20_000);
    return ms;
  }).sort((a, b) => a - b);
  return samples[7];
}
const esmMs = timing(() => isSupportedArgonProfile(benchmarkProfile));
const wasmBridgeMs = timing(() => { input.set(parsed); return run(1, parsed.length) === 0; });
const serializedBridgeMs = timing(() => {
  const record = work(benchmarkProfile);
  input.set(record);
  return run(1, record.length) === 0;
});
console.log(JSON.stringify({ engine: process.version, testCounts, tests: Object.values(testCounts).reduce((a, b) => a + b, 0),
  wasmBytes: wasm.length, wasmSha256: createHash('sha256').update(wasm).digest('hex'), wasmLinearMemoryBytes: memory.buffer.byteLength,
  samples: 15, checksPerSample: 20_000, esmMedianMs: esmMs, fixtureBridgeMedianMs: wasmBridgeMs, serializedBridgeMedianMs: serializedBridgeMs,
  ...(profileAdapterMetrics ? { profileAdapter: profileAdapterMetrics } : {}),
  ...(envelopeBudgetMetrics ? { envelopeBudget: envelopeBudgetMetrics } : {}) }));
