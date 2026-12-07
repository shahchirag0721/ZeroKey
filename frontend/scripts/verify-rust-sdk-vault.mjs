import assert from 'node:assert/strict';
import { argon2Sync, createCipheriv, createDecipheriv, generateKeyPairSync, hkdfSync, randomBytes, sign, timingSafeEqual, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';

const resolution = registerHooks({ resolve(specifier, context, next) {
  return next(specifier.startsWith('@/') ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href : specifier, context);
} });
const client = await import('../src/lib/vaultCrypto.ts');
const { generateAccountKey, normalizeAccountKeyForCrypto } = await import('../src/lib/accountKey.ts');
resolution.deregister();

const u32 = value => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(value); return bytes; };
const u64 = value => { const bytes = Buffer.alloc(8); bytes.writeBigUInt64LE(BigInt(value)); return bytes; };
const text = value => { const bytes = Buffer.from(value); return Buffer.concat([u32(bytes.length), bytes]); };
const opt = (value, pack) => value === undefined ? u32(0) : Buffer.concat([u32(1), pack(value)]);
const wrap = (ciphertext, nonce) => Buffer.concat([text(ciphertext), text(nonce)]);
const rootProfile = profile => Buffer.concat([u32(profile.version), u32(profile.purpose === 'master' ? 0 : 1),
  text(profile.algorithm), text(profile.salt), u32(profile.memoryKib), u32(profile.iterations),
  u32(profile.parallelism), u64(profile.generation)]);
const vault = profile => Buffer.concat([
  text(profile.kdfAlgorithm), text(profile.kdfSalt), u32(profile.argon2MemoryKib),
  u32(profile.argon2Iterations), u32(profile.argon2Parallelism), u64(profile.keyVersion),
  opt(profile.rootGeneration, u64), wrap(profile.vaultKeyWrappedByMaster, profile.masterWrapNonce),
  wrap(profile.vaultKeyWrappedByRecovery, profile.recoveryWrapNonce),
  opt(profile.masterWrapProfile, rootProfile), opt(profile.recoveryWrapProfile, rootProfile),
]);
const { instance } = await WebAssembly.instantiate(await readFile(process.argv[2]), { env: {
  test_open_root(password, passwordLen, salt, saltLen, context, contextLen, nonce, nonceLen, ciphertext, aad, aadLen, mem, passes, lanes) {
    rootCalls++;
    const inputs = { message: bytes(password, passwordLen), nonce: bytes(salt, saltLen),
      associatedData: bytes(context, contextLen), memory: mem, passes, parallelism: lanes, tagLength: 32 };
    if (expectedContext !== undefined) assert.equal(inputs.associatedData.toString(), expectedContext);
    assert.deepEqual([mem, passes, lanes], [work.memoryKib, work.iterations, work.parallelism]);
    let wrappingKey;
    try {
      wrappingKey = argon2Sync('argon2id', inputs);
      providerRoot = open(wrappingKey, bytes(nonce, nonceLen), bytes(ciphertext, 48), bytes(aad, aadLen));
      return Number(timingSafeEqual(providerRoot, expectedRoot));
    } catch {
      return 0;
    } finally {
      wrappingKey?.fill(0);
    }
  },
  test_open_item(ciphertext, ciphertextLen, nonce, nonceLen, version) {
    itemCalls++;
    assert.equal(version, 2);
    const wrappingKey = Buffer.from(hkdfSync('sha256', providerRoot, 'zerokey:v2:hkdf-salt', 'zerokey:v2:domain:vault-item', 32));
    let key;
    let value;
    try {
      key = open(wrappingKey, Buffer.from(bytes(nonce, nonceLen).toString(), 'base64'),
        Buffer.from(bytes(ciphertext, ciphertextLen).toString(), 'base64'), Buffer.alloc(0));
      value = open(key, Buffer.from(field.nonce, 'base64'), Buffer.from(field.ciphertext, 'base64'), Buffer.from(itemAad));
      return Number(value.toString() === 'synthetic vault item');
    } catch {
      return 0;
    } finally {
      wrappingKey.fill(0);
      key?.fill(0);
      value?.fill(0);
    }
  },
  test_open_artifact(kind, address, length, nonce, nonceLen, aad, aadLen) {
    artifactCalls++;
    const iv = bytes(nonce, nonceLen);
    const encrypted = bytes(address, length);
    const data = kind === 0 ? Buffer.from(encrypted.toString(), 'base64') : encrypted;
    let payload;
    try {
      payload = open(artifactKey, kind === 0 ? Buffer.from(iv.toString(), 'base64') : iv, data, bytes(aad, aadLen));
      return Number(timingSafeEqual(payload, kind === 0 ? backupPayload : kitPayload));
    } catch {
      return 0;
    } finally {
      payload?.fill(0);
    }
  },
  test_password_proof(password, passwordLen, salt, saltLen, mem, passes, lanes) {
    proofCalls++;
    const output = argon2Sync('argon2id', { message: bytes(password, passwordLen), nonce: bytes(salt, saltLen),
      memory: mem, passes, parallelism: lanes, tagLength: 32 });
    try { return Number(timingSafeEqual(output, passwordProof)); } finally { output.fill(0); }
  },
  test_verify_grant(address, length) {
    grantCalls++;
    return Number(verify(null, bytes(address, length), grantPublicKey, grantSignature));
  },
} });
const { memory, zerokey_test_shared_memory: offset, zerokey_test_shared_run: run } = instance.exports;
const bytes = (address, length) => Buffer.from(memory.buffer, address, length);
function open(key, nonce, encrypted, aad) {
  const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  decipher.setAAD(aad);
  decipher.setAuthTag(encrypted.subarray(-16));
  const first = decipher.update(encrypted.subarray(0, -16));
  try { return Buffer.concat([first, decipher.final()]); } finally { first.fill(0); }
}

const work = { memoryKib: 1025, iterations: 2, parallelism: 2 };
const passphrase = '  Synthetic 🗝 "\\ \t\n café  ';
const accountKey = generateAccountKey();
const recovery = 'ABCDEF-GHJKLM-NPQRST-UVWXYZ';
const itemAad = 'synthetic-sdk-item-binding';
const master = (secret = passphrase, account = accountKey) => Buffer.concat([u32(0), text(secret), opt(account, text)]);
const recover = () => Buffer.concat([u32(1), text('\ufeff' + recovery.toLowerCase() + '\u2029')]);
let providerRoot;
let expectedRoot;
let expectedContext;
let field;
let rootCalls;
let itemCalls;
const cases = [];

function check(label, profile, credentials, envelope, { retire = 0, generation = 1, result = 0, roots = 1, items = 1, context } = {}) {
  expectedContext = context;
  rootCalls = itemCalls = 0;
  const frame = Buffer.concat([u32(retire), credentials, vault(profile), u64(generation), u32(envelope.itemEncVersion),
    wrap(envelope.wrappedItemKey, envelope.itemKeyWrapNonce)]);
  const input = bytes(offset(), 4096);
  assert.ok(frame.length <= input.length);
  input.set(frame);
  try {
    assert.equal(run(21, frame.length), result, label);
    assert.equal(rootCalls, roots, label);
    assert.equal(itemCalls, items, label);
    assert.ok(input.subarray(0, frame.length).every(byte => byte === 0));
    cases.push(label);
  } finally {
    frame.fill(0);
    credentials.fill(0);
    providerRoot?.fill(0);
  }
}

const current = await client.createVaultBootstrap(passphrase, recovery, accountKey, work);
expectedRoot = await client.unwrapVaultKeyBytesWithMaster(passphrase, current, accountKey);
const item = await client.createVaultItemCryptoContext(expectedRoot);
field = await client.encryptSecretWithKey('synthetic vault item', item.itemKey, itemAad);
check('current master and item', current, master(), item.envelope, { context: 'zerokey:root-key-wrap:v1:master' });
check('current recovery and item', current, recover(), item.envelope, { context: 'zerokey:root-key-wrap:v1:recovery' });
check('incorrect passphrase', current, master('incorrect'), item.envelope, { result: -3, items: 0 });
check('missing Account Key', current, master(passphrase, ''), item.envelope, { result: -2, roots: 0, items: 0 });
check('retired before dispatch', current, master(), item.envelope, { retire: 3, result: -9, roots: 0, items: 0 });
check('retired during root open', current, master(), item.envelope, { retire: 1, result: -9, items: 0 });
check('retired during item open', current, master(), item.envelope, { retire: 2, result: -9 });
check('wrong root generation', current, master(), item.envelope, { generation: 2, result: -5, items: 0 });
check('unsupported item version', current, master(), { ...item.envelope, itemEncVersion: 3 }, { result: -1, items: 0 });
check('corrupt item authentication', current, master(), { ...item.envelope, wrappedItemKey: Buffer.alloc(48).toString('base64') }, { result: -3 });

const historicalSalt = randomBytes(16);
function historicalWrap(secret) {
  const key = argon2Sync('argon2id', { message: Buffer.from(secret), nonce: historicalSalt,
    memory: work.memoryKib, passes: work.iterations, parallelism: work.parallelism, tagLength: 32 });
  const nonce = randomBytes(13);
  try {
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    return [Buffer.concat([cipher.update(expectedRoot), cipher.final(), cipher.getAuthTag()]).toString('base64'),
      nonce.toString('base64').replace(/=+$/, '')];
  } finally { key.fill(0); }
}
const [historicalMaster, masterNonce] = historicalWrap(passphrase + '\u241f' + normalizeAccountKeyForCrypto(accountKey));
const [historicalRecovery, recoveryNonce] = historicalWrap(recovery);
const historical = { ...current, rootGeneration: undefined, kdfSalt: historicalSalt.toString('base64').replace(/=+$/, ''),
  masterWrapProfile: undefined, recoveryWrapProfile: undefined, vaultKeyWrappedByMaster: historicalMaster,
  masterWrapNonce: masterNonce, vaultKeyWrappedByRecovery: historicalRecovery, recoveryWrapNonce: recoveryNonce };
const historicalJs = await client.unwrapVaultKeyBytesWithMaster(passphrase, historical, accountKey);
assert.ok(timingSafeEqual(historicalJs, expectedRoot));
historicalJs.fill(0);
check('historical master and item', historical, master(), item.envelope, { context: '' });
check('historical recovery and item', historical, recover(), item.envelope, { context: '' });
expectedRoot.fill(0);
const ticket = Buffer.concat([text('synthetic-sdk-mobile'), u64(1), u64(1)]);
const readback = Buffer.concat([u32(0), ticket, ticket, u32(0), vault(current), vault(current)]);
function bridge(version, phase, frame, expected) {
  const input = Buffer.concat([u32(version), u32(phase), u32(frame.length), frame]);
  bytes(offset(), input.length).set(input);
  assert.equal(run(22, input.length), 1);
  assert.equal(bytes(offset() + 4096, 1)[0], expected);
}
bridge(1, 0, readback, 0);
bridge(1, 1, readback, 0);
bridge(1, 2, readback, 2);
bridge(2, 0, readback, 1);
bridge(1, 9, readback, 1);
bridge(1, 0, readback.subarray(0, -1), 2);
bridge(1, 0, Buffer.alloc(2049), 4);
const historicalReadback = Buffer.concat([u32(0), ticket, ticket, u32(0), vault(historical), vault(historical)]);
const mixedReadback = Buffer.concat([u32(1), ticket, ticket, u32(0), vault({ ...historical, rootGeneration: 1 }), vault(historical)]);
for (const frame of [readback, historicalReadback, mixedReadback]) {
  bytes(offset(), frame.length).set(frame);
  assert.equal(run(25, frame.length), frame.length);
  assert.deepEqual(bytes(offset() + 4096, frame.length), frame);
  bridge(1, 1, frame, 0);
}

// A fixture key isolates AEAD verification and resource admission from the
// unchanged, higher-cost archive/kit KDFs qualified by their own suites.
const artifactKey = randomBytes(32);
const backupPayload = Buffer.from('{"format":"zerokey-vault-export","version":1,"items":[],"itemCount":0}');
const kitPayload = Buffer.concat([Buffer.from(normalizeAccountKeyForCrypto(accountKey)), Buffer.from(recovery)]);
let artifactCalls;
function seal(payload, iv, aad) {
  const cipher = createCipheriv('aes-256-gcm', artifactKey, iv, { authTagLength: 16 });
  cipher.setAAD(aad);
  return Buffer.concat([cipher.update(payload), cipher.final(), cipher.getAuthTag()]);
}
const backupNonce = randomBytes(12);
const backupCiphertext = seal(backupPayload, backupNonce, Buffer.alloc(0)).toString('base64');
const backup = ciphertext => Buffer.concat([
  text('zerokey-encrypted-export'), u32(1), text('aes-256-gcm'), text('argon2id'), u32(32768), u32(2), u32(1),
  text(randomBytes(16).toString('base64')), text(backupNonce.toString('base64')), text(ciphertext),
]);
const header = Buffer.concat([Buffer.from('ZKRECKIT\x01\x01'), randomBytes(16), randomBytes(12)]);
const kit = Buffer.concat([header, seal(kitPayload, header.subarray(26), header)]);
const modifiedKit = Buffer.from(kit);
modifiedKit[10] ^= 1; // A changed, structurally valid authenticated header.
function checkArtifact(format, retire, size, body, result, calls) {
  artifactCalls = 0;
  const request = Buffer.concat([u32(retire), u32(format), u32(size), body]);
  bytes(offset(), request.length).set(request);
  assert.equal(run(23, request.length), result);
  assert.equal(artifactCalls, calls);
  assert.ok(bytes(offset(), request.length).every(byte => byte === 0));
}
checkArtifact(0, 0, 512, backup(backupCiphertext), 0, 1);
checkArtifact(0, 0, 2049, backup(backupCiphertext), -6, 0);
checkArtifact(0, 0, 512, backup(Buffer.alloc(48).toString('base64')), -3, 1);
checkArtifact(1, 0, kit.length, kit, 0, 1);
checkArtifact(1, 0, kit.length, modifiedKit, -3, 1);
checkArtifact(1, 1, kit.length, kit, -9, 1);
artifactKey.fill(0);
kitPayload.fill(0);
const proofSalt = current.kdfSalt.replace(/=+$/, '');
const passwordProof = Buffer.from(await client.deriveAuthSecret(passphrase, proofSalt, work, accountKey), 'base64');
let proofCalls;
for (const [retire, salt, account, expected, calls] of [
  [0, proofSalt, accountKey, 0, 1], [1, proofSalt, accountKey, -9, 1], [3, proofSalt, accountKey, -9, 0],
  [0, 'AAAAAAAAAA', accountKey, -2, 0], [0, proofSalt, 'invalid', -2, 0],
]) {
  proofCalls = 0;
  const request = Buffer.concat([u32(retire), u32(work.memoryKib), u32(work.iterations), u32(work.parallelism),
    text(salt), text(passphrase), opt(account, text)]);
  bytes(offset(), request.length).set(request);
  try {
    assert.equal(run(24, request.length), expected);
    assert.equal(proofCalls, calls);
    assert.ok(bytes(offset(), request.length).every(byte => byte === 0));
  } finally { request.fill(0); }
}
passwordProof.fill(0);

// The scope tests use independent Ed25519 authentication of exact fixture
// bytes. The full application grant crypto has its own integration suite.
const { privateKey: grantPrivateKey, publicKey: grantPublicKey } = generateKeyPairSync('ed25519');
const grant = Buffer.from('{"fixture":"organization grant"}');
const grantSignature = sign(null, grant, grantPrivateKey);
const grantWire = grant.toString('base64');
const tamperedGrant = Buffer.from('{"fixture":"wrong signed grant"}').toString('base64');
let grantCalls;
const grants = [
  [0, 'account-1', 'tenant-1', 'vault-1', 3, grantWire, 0, 1],
  [0, 'account-1', 'tenant-1', 'vault-1', 3, tamperedGrant, -3, 1],
  [1, 'account-1', 'tenant-1', 'vault-1', 3, grantWire, -9, 1],
  [1, 'account-1', 'tenant-1', 'vault-1', 3, tamperedGrant, -9, 1],
  [2, 'account-1', 'tenant-1', 'vault-1', 3, grantWire, -9, 0],
  [0, 'account-2', 'tenant-1', 'vault-1', 3, grantWire, -4, 0],
  [0, 'account-1', 'tenant-2', 'vault-1', 3, grantWire, -4, 0],
  [0, 'account-1', 'tenant-1', 'vault-2', 3, grantWire, -4, 0],
  [0, 'account-1', 'tenant-1', 'vault-1', 0, grantWire, -5, 0],
  [0, 'account-1', 'tenant-1', 'vault-1', 3, ` ${grantWire}`, -2, 0],
];
for (const [retire, account, tenant, vault, generation, wire, expected, calls] of grants) {
  grantCalls = 0;
  const request = Buffer.concat([u32(retire), text(account), text(tenant), text(vault), u64(generation), text(wire)]);
  bytes(offset(), request.length).set(request);
  assert.equal(run(26, request.length), expected);
  assert.equal(grantCalls, calls);
}
console.log(JSON.stringify({ status: 'passed', sdk: 1, runtime: process.version,
  providers: 'Node Argon2id, AES-256-GCM and HKDF-SHA256 with application-generated fixture envelopes', cases,
  mobileStatusChecks: 7, scopedArtifactChecks: 6, scopedPasswordProofChecks: 5,
  readbackDifferentialFrames: 3, scopedOrganizationGrantChecks: grants.length }));
