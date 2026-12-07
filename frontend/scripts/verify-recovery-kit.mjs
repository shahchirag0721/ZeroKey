import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { argon2Sync, createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { buildRecoveryKitReader } from './build-recovery-kit-reader.mjs';
import { createRecoveryKit, openRecoveryKit, recoveryKitMatches } from '../src/lib/recoveryKit.ts';

const keys = { accountKey: 'AK-' + Array(6).fill('AAAAA').join('-'), recoveryKey: 'AAAAAA-BBBBBB-CCCCCC-DDDDDD' };
const passphrase = ' marigold correct glacier orchard — 🗝️ ';
const wrongPassphrase = 'moonlight banana parcel example';
const expected = Buffer.from(keys.accountKey.replaceAll('-', '') + keys.recoveryKey);
const context = Buffer.from('zerokey:recovery-kit:v1');
const { values } = parseArgs({ options: {
  'firefox-playwright': { type: 'string' }, 'playwright-module': { type: 'string' },
  'playwright-engine': { type: 'string' }, reader: { type: 'string' },
} });
const playwrightModule = values['playwright-module'] || values['firefox-playwright'];
const playwrightEngine = values['playwright-engine'] || 'firefox';
assert.ok(!playwrightModule || ['firefox', 'webkit', 'chromium'].includes(playwrightEngine), 'Choose a known Playwright engine.');

function derive(header) {
  return argon2Sync('argon2id', { message: Buffer.from(passphrase), nonce: header.subarray(10, 26),
    memory: 65536, passes: 3, parallelism: 1, tagLength: 32, associatedData: context });
}

function nativeFixture(plaintext) {
  const header = Buffer.concat([Buffer.from('ZKRECKIT'), Buffer.from([1, 1]), randomBytes(28)]);
  const key = derive(header);
  try {
    const cipher = createCipheriv('aes-256-gcm', key, header.subarray(26));
    cipher.setAAD(header);
    return Buffer.concat([header, cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]);
  } finally {
    key.fill(0);
  }
}

const native = nativeFixture(expected);
const generated = Buffer.from(await (await createRecoveryKit(keys, passphrase)).arrayBuffer());
const key = derive(generated.subarray(0, 38));
try {
  const decipher = createDecipheriv('aes-256-gcm', key, generated.subarray(26, 38));
  decipher.setAAD(generated.subarray(0, 38));
  decipher.setAuthTag(generated.subarray(-16));
  assert.deepEqual(Buffer.concat([decipher.update(generated.subarray(38, -16)), decipher.final()]), expected);
} finally { key.fill(0); }
assert.equal(generated.length, 113);
assert.ok(!generated.includes(expected));
assert.deepEqual(await openRecoveryKit(new Blob([native]), passphrase), keys);
assert.equal(recoveryKitMatches(keys, { ...keys, recoveryKey: 'BBBBBB-BBBBBB-BBBBBB-BBBBBB' }), false);
assert.equal(recoveryKitMatches(keys, { ...keys, accountKey: 'AK-' + Array(6).fill('BBBBB').join('-') }), false);

const modified = index => { const file = Buffer.from(native); file[index] ^= 1; return new Blob([file]); };
const open = bytes => openRecoveryKit(bytes, passphrase);
for (const file of [modified(0), modified(8), modified(9), new Blob([native.subarray(0, -1)]), new Blob([native, Buffer.alloc(1)])]) {
  await assert.rejects(open(file), /not a supported/);
}
const oversized = { size: 8 * 1024 * 1024, arrayBuffer() { assert.fail('Oversized file was read'); } };
await assert.rejects(open(oversized), /not a supported/);

// The empty passphrase is an admission sentinel. A mutated frame that reaches
// passphrase validation produces a different error before any expensive work.
const invalidFrame = /not a supported ZeroKey Recovery Kit/;
for (let offset = 0; offset < 10; offset++) {
  for (let value = 0; value < 256; value++) {
    if (value === native[offset]) continue;
    const mutated = Buffer.from(native);
    mutated[offset] = value;
    await assert.rejects(openRecoveryKit(new Blob([mutated]), ''), invalidFrame);
  }
}
for (let length = 0; length < 178; length++) {
  if (length === native.length) continue;
  const resized = Buffer.alloc(length);
  native.copy(resized);
  await assert.rejects(openRecoveryKit(new Blob([resized]), ''), invalidFrame);
}
console.log('PASS Recovery Kit rejected 2,727 malformed magic/version/suite and size cases before passphrase validation.');

await assert.rejects(openRecoveryKit(new Blob([native]), wrongPassphrase), /incorrect or.*changed/);
await assert.rejects(open(modified(10)), /incorrect or.*changed/);
await assert.rejects(open(modified(26)), /incorrect or.*changed/);
await assert.rejects(open(modified(38)), /incorrect or.*changed/);
const malformed = Buffer.from(expected);
malformed[32] = 0xff;
await assert.rejects(open(new Blob([nativeFixture(malformed)])), /contains unsupported keys/);
console.log('PASS Recovery Kit interoperates with native Argon2id/AES-GCM and rejects unsupported, tampered, oversized and malformed files.');

const data = JSON.stringify({ file: [...native], keys, passphrase, wrongPassphrase });
const browserTest = `const d=${data};
const q = id => document.getElementById(id);
let violations = 0;
window.addEventListener('securitypolicyviolation', () => violations++);
async function tryOpen(password, shouldOpen, cancel = false) {
  const selection = new DataTransfer();
  selection.items.add(new File([new Uint8Array(d.file)], 'fixture.zkr'));
  q('kit-file').files = selection.files;
  q('kit-file').dispatchEvent(new Event('input'));
  q('protection-passphrase').value = password;
  await new Promise(resolve => {
    const observer = new MutationObserver(() => {
      if (!q('open-kit').disabled) { observer.disconnect(); resolve(); }
    });
    observer.observe(q('open-kit'), { attributes: true });
    q('open-kit').click();
    if (cancel) {
      q('clear-kit').click();
      if (!q('open-kit').disabled) throw new Error();
    }
  });
  if (q('protection-passphrase').value || q('kit-keys').hidden === shouldOpen) throw new Error();
  if (shouldOpen && (q('account-key').value !== d.keys.accountKey || q('recovery-key').value !== d.keys.recoveryKey)) throw new Error();
  if (!shouldOpen && (q('account-key').value || q('recovery-key').value)) throw new Error();
}
const storageLength = name => {
  try { return window[name].length; }
  catch (error) { if (error.name !== 'SecurityError') throw error; return 0; }
};
(async () => {
  await tryOpen(d.passphrase, true);
  window.dispatchEvent(new Event('pagehide'));
  if (!q('kit-keys').hidden || q('account-key').value || q('recovery-key').value || q('kit-file').value) throw new Error();
  await tryOpen(d.passphrase, false, true);
  await tryOpen(d.wrongPassphrase, false);
  if (storageLength('localStorage') || storageLength('sessionStorage') || performance.getEntriesByType('resource').length || violations) throw new Error();
  document.documentElement.dataset.kitTest = 'pass';
})().catch(() => { document.documentElement.dataset.kitTest = 'fail'; });`;

const testHash = createHash('sha256').update(browserTest).digest('base64');
const reader = values.reader ? readFileSync(values.reader, 'utf8') : await buildRecoveryKitReader();
const dir = mkdtempSync(fileURLToPath(new URL('../../runtime/milestone-02-recovery-kit-', import.meta.url)));
const testFile = join(dir, 'synthetic-offline-fixture.html');
writeFileSync(testFile, reader.replace('script-src ', `script-src 'sha256-${testHash}' `)
  .replace('</body>', `<script>${browserTest}</script></body>`));
const standalone = join(dir, 'ZeroKey-Offline-Recovery-Kit.html');
writeFileSync(standalone, reader, { flag: 'wx' });
const testUrl = pathToFileURL(testFile).href;
let engine = 'Chromium';
if (playwrightModule) {
  const engines = await import(pathToFileURL(playwrightModule).href);
  const browser = await engines[playwrightEngine].launch({ headless: true });
  try {
    // WebKit also blocks file navigation in its simulated offline mode.
    const page = await browser.newPage({ offline: playwrightEngine !== 'webkit' });
    const attemptedNetworkRequests = [];
    await page.route(/^https?:/, route => {
      attemptedNetworkRequests.push(route.request().resourceType());
      return route.abort();
    });
    await page.goto(pathToFileURL(standalone).href);
    await page.evaluate(`(() => { ${browserTest} })()`);
    const outcome = page.locator('html[data-kit-test]');
    await outcome.waitFor({ state: 'attached', timeout: 90_000 });
    assert.equal(await outcome.getAttribute('data-kit-test'), 'pass', 'Offline Recovery Kit browser check failed.');
    assert.equal(attemptedNetworkRequests.length, 0, 'The offline reader attempted a network request.');
    engine = playwrightEngine + ' ' + browser.version();
  } finally {
    await browser.close();
  }
} else {
  const browser = process.env.ZEROKEY_TEST_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const result = spawnSync(browser, ['--headless=new', '--disable-background-networking', '--disable-extensions', '--disable-sync',
    '--no-first-run', '--user-data-dir=' + join(dir, 'browser'), '--virtual-time-budget=70000', '--dump-dom', testUrl],
  { encoding: 'utf8', windowsHide: true, timeout: 120_000, maxBuffer: 2 * 1024 * 1024 });
  assert.equal(result.status, 0, 'Chromium did not finish the offline Recovery Kit check.');
  assert.match(result.stdout.match(/<html[^>]*>/)?.[0] || '', /data-kit-test="pass"/, 'Offline Recovery Kit browser check did not pass.');
}
console.log(`PASS offline ${engine} verified a native file, wrong passphrase, clear during a derivation, zero resource loads and key clearing on pagehide.`);
console.log('Standalone reader ' + standalone);
console.log('Reader SHA-256 ' + createHash('sha256').update(reader).digest('hex'));
