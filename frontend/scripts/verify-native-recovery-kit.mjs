import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { argon2Sync, createDecipheriv, createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { compileFunction } from 'node:vm';
import { createRecoveryKit, openRecoveryKit } from '../src/lib/recoveryKit.ts';
import { buildRecoveryKitReader } from './build-recovery-kit-reader.mjs';

const [, , executable, archivedFixture, output, stagedReader, stagedDigest] = process.argv;
assert.ok(executable && archivedFixture && output,
  'Supply the Rust example executable, archived synthetic offline fixture and output directory.');
assert.equal(Boolean(stagedReader), Boolean(stagedDigest), 'Supply the staged reader and its expected digest together.');

const keys = { accountKey: `AK-${Array(6).fill('AAAAA').join('-')}`, recoveryKey: 'AAAAAA-BBBBBB-CCCCCC-DDDDDD' };
const passphrase = ' marigold correct glacier orchard — 🗝️ ';
const wrongPassphrase = 'an independent incorrect passphrase';
const historicalHtml = readFileSync(archivedFixture, 'utf8');
const historicalPayload = historicalHtml.match(/<script>const d=(\{[^\r\n]+\});$/m);
assert.ok(historicalPayload, 'Expected the original synthetic standalone test fixture.');
const historical = JSON.parse(historicalPayload[1]);
assert.deepEqual(historical.keys, keys);
assert.ok(historical.passphrase === passphrase, 'Unexpected synthetic passphrase.');
assert.equal(historical.file.length, 113);

const directory = resolve(output);
mkdirSync(directory, { recursive: true });
const runDirectory = mkdtempSync(join(directory, 'kit-'));
const inbound = join(runDirectory, 'app-produced.zkr');
const legacy = join(runDirectory, 'archived-reference.zkr');
const outbound = join(runDirectory, 'native-produced.zkr');
writeFileSync(inbound, new Uint8Array(await (await createRecoveryKit(keys, passphrase)).arrayBuffer()));
writeFileSync(legacy, Buffer.from(historical.file));
const fixture = spawnSync(resolve(executable), [inbound, legacy, outbound], {
  encoding: 'utf8', windowsHide: true, timeout: 120_000,
});
if (fixture.error) throw fixture.error;
assert.equal(fixture.status, 0, `Native fixture failed with status ${fixture.status}\n${fixture.stderr}`);
const bytes = readFileSync(outbound);
assert.equal(bytes.length, 113);
assert.deepEqual(bytes.subarray(0, 10), Buffer.from('ZKRECKIT\x01\x01'));

// An independent Node/OpenSSL implementation admits the exact pinned costs,
// 38-byte AAD, 59-byte canonical payload and full 16-byte authentication tag.
const key = argon2Sync('argon2id', {
  message: Buffer.from(passphrase), nonce: bytes.subarray(10, 26), memory: 65536,
  passes: 3, parallelism: 1, tagLength: 32, associatedData: Buffer.from('zerokey:recovery-kit:v1'),
});
try {
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(26, 38));
  decipher.setAAD(bytes.subarray(0, 38));
  decipher.setAuthTag(bytes.subarray(-16));
  const decrypted = Buffer.concat([decipher.update(bytes.subarray(38, -16)), decipher.final()]);
  try {
    assert.ok(decrypted.equals(Buffer.from(keys.accountKey.replaceAll('-', '') + keys.recoveryKey)));
  } finally { decrypted.fill(0); }
} finally { key.fill(0); }

const kit = new Blob([bytes]);
assert.deepEqual(await openRecoveryKit(kit, passphrase), keys);
await assert.rejects(openRecoveryKit(kit, passphrase.trim()), /incorrect or.*changed/);
for (const offset of [10, 26, 38, 112]) {
  const changed = Buffer.from(bytes);
  changed[offset] ^= 1;
  await assert.rejects(openRecoveryKit(new Blob([changed]), passphrase), /incorrect or.*changed/);
}

// Execute the unmodified standalone script with real Web Crypto and a narrow
// file-picker adapter. The browser engine and CSP enforcement need their own run.
async function openInStandalone(html, exerciseFailures) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 1);
  const [, script] = scripts[0];
  const scriptHash = createHash('sha256').update(script).digest('base64');
  assert.ok(html.includes(`script-src 'sha256-${scriptHash}'`));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes("worker-src 'none'"));

  const elements = new Map();
  const listeners = new Map();
  function addListener(name, type, callback) {
    const event = `${name}/${type}`;
    const callbacks = listeners.get(event) ?? [];
    callbacks.push(callback);
    listeners.set(event, callbacks);
  }
  const emit = (name, type) => Promise.all((listeners.get(`${name}/${type}`) ?? []).map(callback => callback()));
  const window = { addEventListener: (type, callback) => addListener('window', type, callback) };
  window.top = window;
  const document = { querySelector(name) {
    assert.ok(name.startsWith('#'));
    if (!elements.has(name)) {
      elements.set(name, { value: '', disabled: false, hidden: false, files: [],
        addEventListener: (type, callback) => addListener(name, type, callback) });
    }
    return elements.get(name);
  } };
  let externalAttempts = 0;
  function denied() {
    externalAttempts += 1;
    throw new Error('The offline reader attempted an external capability.');
  }
  const platform = {
    window, document, location: { protocol: 'file:' }, crypto: globalThis.crypto,
    fetch: denied, XMLHttpRequest: denied, WebSocket: denied,
  };
  // Compile the original script in the host V8 realm so Argon2 indexed
  // operations use normal optimized intrinsics. Inject the file-only host.
  compileFunction(script, Object.keys(platform))(...Object.values(platform));

  const element = name => elements.get(`#${name}`);
  const results = element('kit-keys');
  const account = element('account-key');
  const recovery = element('recovery-key');
  const input = element('protection-passphrase');
  const file = element('kit-file');
  file.files = [kit];
  await emit('#kit-file', 'input');
  input.value = passphrase;
  await emit('#open-kit', 'click');
  assert.equal(results.hidden, false);
  assert.equal(account.value, keys.accountKey);
  assert.equal(recovery.value, keys.recoveryKey);
  assert.equal(input.value, '');
  await emit('window', 'pagehide');
  assert.equal(results.hidden, true);
  assert.equal(account.value, '');
  assert.equal(recovery.value, '');
  if (exerciseFailures) {
    file.files = [kit];
    input.value = passphrase;
    const pending = emit('#open-kit', 'click');
    await emit('#clear-kit', 'click');
    await pending;
    assert.equal(results.hidden, true);
    assert.equal(account.value, '');
    assert.equal(recovery.value, '');
    file.files = [kit];
    input.value = wrongPassphrase;
    await emit('#open-kit', 'click');
    assert.equal(results.hidden, true);
    assert.equal(input.value, '');
    assert.match(element('status').textContent, /Could not open/);
  }
  assert.equal(externalAttempts, 0);
  return scriptHash;
}

const archived = readFileSync(join(dirname(archivedFixture), 'ZeroKey-Offline-Recovery-Kit.html'), 'utf8');
const archivedScriptHash = await openInStandalone(archived, false);
const rebuilt = stagedReader ? readFileSync(stagedReader, 'utf8') : await buildRecoveryKitReader();
const rebuiltReaderSha256 = createHash('sha256').update(rebuilt).digest('hex');
if (stagedDigest) assert.equal(rebuiltReaderSha256, stagedDigest, 'Staged reader changed after packaging.');
const rebuiltScriptHash = await openInStandalone(rebuilt, true);
const report = {
  runtime: process.version,
  native: JSON.parse(fixture.stdout),
  liveWebModule: 'Node Web Crypto execution',
  offlineArtifact: 'unmodified inline scripts executed in a Node file-picker harness',
  historicalFixtureSha256: createHash('sha256').update(historicalHtml).digest('hex'),
  archivedReaderSha256: createHash('sha256').update(archived).digest('hex'),
  archivedScriptHash,
  rebuiltReaderSha256,
  rebuiltScriptHash,
  file: outbound,
};
writeFileSync(join(runDirectory, 'receipt.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
