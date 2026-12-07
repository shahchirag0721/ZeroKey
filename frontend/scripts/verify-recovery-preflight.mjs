import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { buildRecoveryPreflight } from './build-recovery-preflight.mjs';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { createVaultBootstrap, deriveRecoverySecret, normalizeRecoveryKeyInput, matchesRegisteredVaultProfile, verifyOriginalRecoveryKey } = await import('../src/lib/vaultCrypto.ts');
const { generateAccountKey } = await import('../src/lib/accountKey.ts');
const master = 'Disposable recovery verification passphrase';
const account = generateAccountKey();
const recovery = 'ABCDEF-GHJKLM-NPQRST-UVWXYZ';
const params = { memoryKib: 1024, iterations: 2, parallelism: 1 };
const material = await createVaultBootstrap(master, recovery, account, params);
assert.equal(await verifyOriginalRecoveryKey(master, recovery, material, account), true);
assert.equal(await verifyOriginalRecoveryKey(master, ' ' + recovery.toLowerCase() + ' ', material, account), true);
assert.equal(normalizeRecoveryKeyInput(' legacy+Key/Example= '), 'legacy+Key/Example=');
assert.equal(await deriveRecoverySecret(recovery.toLowerCase(), 'fixture@example.test'),
  await deriveRecoverySecret(recovery, 'fixture@example.test'));
assert.equal(matchesRegisteredVaultProfile(material, JSON.parse(JSON.stringify(material))), true);
assert.equal(matchesRegisteredVaultProfile(material, { ...material, rootGeneration: 2 }), false);
assert.equal(matchesRegisteredVaultProfile(material, { ...material, recoveryWrapNonce: material.masterWrapNonce }), false);
assert.equal(matchesRegisteredVaultProfile(material, {
  ...material, recoveryWrapProfile: { ...material.recoveryWrapProfile, generation: 2 },
}), false);
const other = await createVaultBootstrap(master, recovery, account, params);
// For version-one envelopes the auth salt is also bound into AAD; compare two
// individually authenticated historical wraps using a common salt instead.
const { randomBytes, createCipheriv } = await import('node:crypto');
const { argon2id } = await import('@noble/hashes/argon2.js');
const salt = randomBytes(16);
function historicWrap(secret, root) {
  const nonce = randomBytes(12);
  const key = argon2id(secret, salt, { m: params.memoryKib, t: params.iterations, p: params.parallelism, dkLen: 32 });
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const bytes = Buffer.concat([cipher.update(root), cipher.final(), cipher.getAuthTag()]);
  return [bytes.toString('base64'), nonce.toString('base64')];
}
const { normalizeAccountKeyForCrypto } = await import('../src/lib/accountKey.ts');
const first = randomBytes(32);
const [vaultKeyWrappedByMaster, masterWrapNonce] = historicWrap(master + '\u241f' + normalizeAccountKeyForCrypto(account), first);
const [vaultKeyWrappedByRecovery, recoveryWrapNonce] = historicWrap(recovery, first);
const legacy = {
  kdfAlgorithm: material.kdfAlgorithm, kdfSalt: salt.toString('base64').replace(/=+$/, ''),
  argon2MemoryKib: params.memoryKib, argon2Iterations: params.iterations, argon2Parallelism: params.parallelism,
  vaultKeyWrappedByMaster, masterWrapNonce, vaultKeyWrappedByRecovery, recoveryWrapNonce, keyVersion: 1,
};
assert.equal(await verifyOriginalRecoveryKey(master, recovery, legacy, account), true);
const [wrongRootWrap, wrongRootNonce] = historicWrap(recovery, randomBytes(32));
const envelopePhases = [];
assert.equal(await verifyOriginalRecoveryKey(master, recovery,
  { ...legacy, vaultKeyWrappedByRecovery: wrongRootWrap, recoveryWrapNonce: wrongRootNonce },
  account, phase => envelopePhases.push(phase)), false);
assert.deepEqual(envelopePhases, ['master-envelope', 'recovery-envelope']);
await assert.rejects(verifyOriginalRecoveryKey('wrong', recovery, other, account));
await assert.rejects(verifyOriginalRecoveryKey(master, 'wrong', legacy, account));
await assert.rejects(verifyOriginalRecoveryKey(master, recovery, legacy, generateAccountKey()));

// A browser/CSP Worker constructor failure must use the same local Argon2 path.
// This exercises both version-zero and independent version-one root envelopes.
const nativeWorker = globalThis.Worker;
try {
  globalThis.Worker = class {
    constructor() { throw new DOMException('Synthetic worker unavailable', 'SecurityError'); }
  };
  assert.equal(await verifyOriginalRecoveryKey(master, recovery, legacy, account), true);
  assert.equal(await verifyOriginalRecoveryKey(master, recovery, material, account), true);
  await assert.rejects(verifyOriginalRecoveryKey('wrong', recovery, material, account));
} finally {
  if (nativeWorker === undefined) delete globalThis.Worker;
  else globalThis.Worker = nativeWorker;
}

if (process.argv.includes('--historical')) {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const historical = execFileSync('git', ['show', '32210c8:frontend/src/lib/vaultCrypto.ts'], { cwd: root, encoding: 'utf8' });
  const { outputFiles } = await build({
    stdin: { contents: historical, loader: 'ts', resolveDir: path.join(root, 'frontend/src/lib') },
    alias: { '@': path.join(root, 'frontend/src') },
    bundle: true, format: 'esm', platform: 'browser', write: false,
  });
  const original = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
  const historicalPassphrase = '  synthetic passphrase é Ω  ';
  const saved = await original.createVaultBootstrap(historicalPassphrase, recovery, account, params);
  assert.equal(saved.masterWrapProfile, undefined);
  assert.equal(await verifyOriginalRecoveryKey(historicalPassphrase, recovery, saved, account.toLowerCase()), true);
  await assert.rejects(verifyOriginalRecoveryKey(historicalPassphrase.trim(), recovery, saved, account));
  console.log('PASS: historical registration implementation produced an envelope both current readers can open with the exact Unicode passphrase.');
}

if (process.argv.includes('--crypto-only')) {
  console.log('PASS: registration profile comparison, Recovery Key normalization and authenticated root checks.');
  process.exit(0);
}

const privateFixture = mkdtempSync(path.join(tmpdir(), 'zerokey-offline-proof-'));
const json = JSON.stringify(legacy);
const envelope = path.join(privateFixture, 'synthetic-profile.json');
const output = path.join(privateFixture, 'synthetic-recovery.html');
writeFileSync(envelope, json);
const testData = JSON.stringify({ json, master, account, recovery, wrongAccount: generateAccountKey() });
await buildRecoveryPreflight(envelope, output, `
const d = ${testData};
let violation = false;
window.addEventListener('securitypolicyviolation', () => { violation = true; });
async function test({content = d.json, master = d.master, account = d.account, recovery = d.recovery,
  diagnostic, recoveryOnly = false, wanted = diagnostic ? 'failed' : 'verified'} = {}) {
  const file = document.querySelector('#snapshot');
  const transfer = new DataTransfer();
  if (content !== null) transfer.items.add(new File([content], 'synthetic-profile.json', {type: 'application/json'}));
  file.files = transfer.files;
  document.querySelector('#master').value = master;
  document.querySelector('#account').value = account;
  document.querySelector('#recovery').value = recovery;
  const output = document.querySelector('#status');
  await new Promise((resolve, reject) => {
    const changes = new MutationObserver(() => {
      if (output.dataset.result === 'checking') return;
      changes.disconnect();
      if (output.dataset.result === wanted && output.dataset.diagnostic === diagnostic) resolve();
      else reject(new Error());
    });
    changes.observe(output, {attributes: true});
    document.querySelector(recoveryOnly ? '#verify-recovery' : '#verify').click();
  });
  if (file.value || [...document.querySelectorAll('input[type=password]')].some(input => input.value)) throw new Error();
}
(async () => {
  await test();
  await test({recovery: ' ' + d.recovery.toLowerCase() + ' '});
  await test({content: null, diagnostic: 'snapshot-required'});
  await test({content: ' '.repeat(8193), diagnostic: 'snapshot-read'});
  await test({content: d.json + ' ', diagnostic: 'snapshot-mismatch'});
  await test({master: '', diagnostic: 'credentials-required'});
  await test({account: 'invalid', diagnostic: 'account-key-format'});
  await test({master: 'wrong', diagnostic: 'master-envelope'});
  await test({account: d.wrongAccount, diagnostic: 'master-envelope'});
  await test({recovery: 'wrong', diagnostic: 'recovery-envelope'});
  await test({master: '', account: '', recoveryOnly: true, diagnostic: 'recovery-envelope-opened', wanted: 'partial'});
  await test({master: '', account: '', recoveryOnly: true, recovery: 'wrong', diagnostic: 'recovery-envelope'});
  if (violation || localStorage.length || sessionStorage.length || performance.getEntriesByType('resource').length) throw new Error();
  document.documentElement.dataset.fixtureResult = 'passed';
})().catch(() => { document.documentElement.dataset.fixtureResult = 'failed'; });
`);
const browser = process.env.ZEROKEY_TEST_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const result = spawnSync(browser, [
  '--headless=new', '--disable-background-networking', '--no-first-run', '--disable-sync', '--disable-extensions',
  '--user-data-dir=' + path.join(privateFixture, 'chromium'), '--virtual-time-budget=15000', '--dump-dom', pathToFileURL(output).href,
], { encoding: 'utf8', windowsHide: true, timeout: 45_000, maxBuffer: 2 * 1024 * 1024 });
assert.equal(result.status, 0, 'Chromium offline fixture did not run.');
assert.ok(/<html[^>]+data-fixture-result="passed"/.test(result.stdout), 'Chromium did not verify the offline recovery procedure.');
console.log('PASS: offline Chromium recovery, failure stages, wrong credentials, mismatched roots, snapshot binding and cleared inputs.');
