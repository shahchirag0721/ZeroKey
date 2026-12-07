import { spawn } from 'node:child_process';
import * as nodeCrypto from 'node:crypto';
import { existsSync, mkdtempSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { get as httpGet } from 'node:http';
import { freemem, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';
import { MAX_READBACK_ARTIFACT_BYTES } from '../src/lib/crypto/rustRecoveryReadback.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values } = parseArgs({ options: {
  'sdk-readback': { type: 'boolean' }, 'http-check': { type: 'boolean' },
  'sdk-artifact': { type: 'string' }, 'sdk-sha256': { type: 'string' },
  wasm: { type: 'boolean' }, 'corrupt-wasm': { type: 'boolean' },
  'missing-wasm': { type: 'boolean' }, 'scalar-wasm': { type: 'boolean' },
} });
const sdkReadback = Boolean(values['sdk-readback']);
const sdkHttpCheck = Boolean(values['http-check']);
const customArtifact = values['sdk-artifact'];
const customDigest = values['sdk-sha256'];
if ((!sdkReadback && (sdkHttpCheck || customArtifact || customDigest))
  || Boolean(customArtifact) !== Boolean(customDigest)) {
  throw new Error('Set --sdk-readback for SDK checks and supply an artifact and digest together.');
}
const availableMiB = () => Math.floor(freemem() / 1048576);
const memoryFloor = 700;
if (sdkReadback && !sdkHttpCheck && availableMiB() < memoryFloor) {
  throw new Error('SDK browser qualification requires 700 MiB available before startup.');
}
const baseline = new URL('../../runtime/shared-rust-core-workflow/', import.meta.url);
const sdkArtifactUrl = customArtifact ? pathToFileURL(path.resolve(customArtifact)) : new URL('browser-readback.wasm', baseline);
const sdkDigest = sdkReadback
  ? customDigest ?? JSON.parse(await readFile(new URL('recovery-workflow.json', baseline), 'utf8')).sha256 : '';
let sdkArtifact = null;
if (sdkReadback) {
  const file = await stat(sdkArtifactUrl);
  if (!file.isFile() || file.size === 0 || file.size > MAX_READBACK_ARTIFACT_BYTES || !/^[a-f0-9]{64}$/.test(sdkDigest)) {
    throw new Error('Invalid SDK artifact size or digest.');
  }
  sdkArtifact = await readFile(sdkArtifactUrl);
  if (sdkArtifact.length !== file.size || nodeCrypto.createHash('sha256').update(sdkArtifact).digest('hex') !== sdkDigest) {
    throw new Error('SDK artifact digest mismatch.');
  }
  if (!WebAssembly.validate(sdkArtifact)) throw new Error('SDK artifact is not a valid WASM binary.');
}
const browserPath = process.env.ZEROKEY_TEST_CHROMIUM
  || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!sdkHttpCheck && !existsSync(browserPath)) throw new Error('Set ZEROKEY_TEST_CHROMIUM to a Chromium executable.');
const qualifyWasm = !sdkReadback && Boolean(values.wasm);
const artifactMode = values['corrupt-wasm'] ? 'corrupt' : values['missing-wasm'] ? 'missing'
  : values['scalar-wasm'] ? 'scalar' : 'valid';
const recoveryContext = 'zerokey:root-key-wrap:v1:recovery';
const fixtureSecret = 'Synthetic browser worker boundary';
const native = qualifyWasm && ['valid', 'scalar'].includes(artifactMode) ? Array.from(nodeCrypto.argon2Sync('argon2id', {
  nonce: Buffer.alloc(16, 7), message: Buffer.from(fixtureSecret), associatedData: Buffer.from(recoveryContext),
  memory: 65536, parallelism: 1, passes: 3, tagLength: 32,
})) : [];
const otherProfiles = [
  { memoryKib: 32768, iterations: 2, parallelism: 1 },
  { memoryKib: 65536, iterations: 3, parallelism: 1, context: 'zerokey:recovery-kit:v1' },
  { memoryKib: 66560, iterations: 4, parallelism: 2, context: 'zerokey:root-key-wrap:v1:master' },
];
const nativeProfiles = native.length ? otherProfiles.map(({ memoryKib, iterations, parallelism, context }) => ({
  memoryKib, iterations, parallelism, context,
  expected: Array.from(nodeCrypto.argon2Sync('argon2id', { nonce: Buffer.alloc(16, 7), message: Buffer.from(fixtureSecret),
    associatedData: context ? Buffer.from(context) : undefined, memory: memoryKib, parallelism, passes: iterations, tagLength: 32 })),
})) : [];

const entry = `
import { generateAccountKey } from '/src/lib/accountKey.ts';
import { deriveBrowserArgon2id } from '/src/lib/crypto/browserArgon2.ts';
import { decryptVaultBackup, encryptVaultBackup } from '/src/lib/vaultBackup.ts';
import { connectRustReadbackWorker } from '/src/lib/crypto/rustReadbackWorkerClient.ts';
import { commitRecoveryReset } from '/src/lib/recoveryReset.ts';
import {
  createVaultBootstrap, createKdfProfileUpgradePayload, unwrapVaultKeyBytesWithMaster,
  getStoredVaultKdfMaterial, storeVaultKdfMaterial, createRecoveryResetPayload, prepareRecoveryReset, deriveAuthSecret,
} from '/src/lib/vaultCrypto.ts';

let workerResponses = 0;
let wasmResponses = 0;
let dispatched = 0;
let terminations = 0;
const BrowserWorker = window.Worker;
window.Worker = class extends BrowserWorker {
  constructor(...args) {
    super(...args);
    this.addEventListener('message', event => {
      if (event.data?.ok) workerResponses++;
      if (event.data?.provider === 'openpgp') wasmResponses++;
    });
  }
  postMessage(...args) { dispatched++; return super.postMessage(...args); }
  terminate() { terminations++; return super.terminate(); }
};

const master = 'Isolated browser fixture passphrase';
const recovery = 'ABCDEF-GHJKLM-NPQRST-UVWXYZ';
const replacement = 'Isolated browser replacement passphrase';
const fingerprint = async bytes =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].join(',');
async function checkStagedReadback() {
  async function requireMemory() {
    if (!(await fetch('/__sdk_memory', { cache: 'no-store' })).ok) throw new Error('SDK browser RAM admission blocked');
  }
  await requireMemory();
  const asset = await fetch('/__sdk_readback.wasm', { cache: 'no-store' });
  if (!asset.ok || asset.headers.get('content-type') !== 'application/wasm') throw new Error('SDK artifact unavailable');
  const bytes = new Uint8Array(await asset.arrayBuffer());
  const worker = new Worker('/src/workers/vaultReadbackWorker.ts', { type: 'module' });
  const sdk = await connectRustReadbackWorker(worker, bytes, ${JSON.stringify(sdkDigest)});
  try {
    const account = generateAccountKey();
    const previous = await createVaultBootstrap(master, recovery, account);
    await requireMemory();
    const original = await unwrapVaultKeyBytesWithMaster(master, previous, account);
    let expected;
    try { expected = await fingerprint(original); } finally { original.fill(0); }
    const prepared = await prepareRecoveryReset(recovery, replacement, previous, account);
    await requireMemory();
    const authProof = await deriveAuthSecret(replacement, previous.kdfSalt, undefined, account);
    const { payload } = prepared;
    const candidate = { ...previous, keyVersion: payload.expectedKeyVersion + 1,
      rootGeneration: payload.expectedRootGeneration, kdfAlgorithm: payload.nextKdfAlgorithm,
      vaultKeyWrappedByMaster: payload.newVaultKeyWrappedByMaster, masterWrapNonce: payload.newMasterWrapNonce,
      masterWrapProfile: payload.masterWrapProfile };
    const scope = { account: 'synthetic-browser-account', epoch: 1, operation: 1 };
    const selected = sdk.forOperation(scope, () => scope);
    let writes = 0, reads = 0;
    const confirmed = await commitRecoveryReset({
      previous, prepared, email: 'offline@example.test', recoverySecret: 'synthetic-browser-proof',
      recoveryResetChallengeId: 'synthetic-browser-challenge', newAuthSecret: authProof,
    }, async (url, body) => {
      if (url.endsWith('/reset')) {
        writes++;
        if (body.newPassword !== authProof) throw new Error('Unexpected recovery proof');
        throw Object.assign(new Error('Synthetic lost response'), { isAxiosError: true, code: 'ECONNABORTED' });
      }
      if (!url.endsWith('/unlock') || writes !== 1) throw new Error('Unexpected recovery readback');
      reads++;
      return { data: { kdfMaterial: candidate } };
    }, selected);
    await requireMemory();
    const reopened = await unwrapVaultKeyBytesWithMaster(replacement, confirmed, account);
    try {
      if (writes !== 1 || reads !== 1 || await fingerprint(reopened) !== expected) throw new Error('SDK recovery verification');
    } finally { reopened.fill(0); }
    if (!wasmResponses) throw new Error('Expected the existing OpenPGP worker to run');
    await fetch('/__profile_result/pass', { method: 'POST' });
  } finally { sdk.close(); }
}
async function check() {
  if (${sdkReadback}) return checkStagedReadback();
  const mode = ${JSON.stringify(artifactMode)};
  const qualify = ${qualifyWasm};
  const argumentsForRecovery = [${JSON.stringify(fixtureSecret)}, new Uint8Array(16).fill(7),
    { memoryKib: 65536, iterations: 3, parallelism: 1 }, 32, ${JSON.stringify(recoveryContext)}];
  if (qualify && mode === 'corrupt') {
    let failed = false;
    try { await deriveBrowserArgon2id(...argumentsForRecovery); } catch { failed = true; }
    if (!failed || dispatched || workerResponses) throw new Error('corrupt artifact admission ' + JSON.stringify({ failed, dispatched, workerResponses }));
    await fetch('/__profile_result/pass', { method: 'POST' });
    return;
  }
  if (qualify && mode === 'missing') {
    const result = await deriveBrowserArgon2id('Synthetic fallback', new Uint8Array(16).fill(7),
      { memoryKib: 2048, iterations: 2, parallelism: 1 }, 32);
    if (result.length !== 32 || workerResponses !== 1 || wasmResponses) throw new Error('missing artifact fallback');
    result.fill(0);
    await fetch('/__profile_result/pass', { method: 'POST' });
    return;
  }
  if (!sessionStorage.getItem('expected')) {
    if (qualify) {
      const output = await deriveBrowserArgon2id(...argumentsForRecovery);
      if (String(output) !== String(${JSON.stringify(native)}) || wasmResponses !== 1) {
        throw new Error('native provider comparison ' + JSON.stringify({ same: String(output) === String(${JSON.stringify(native)}), wasmResponses }));
      }
      output.fill(0);
      const controller = new AbortController();
      const started = dispatched;
      const pending = deriveBrowserArgon2id(...argumentsForRecovery, controller.signal).then(() => false, failure => failure.name === 'AbortError');
      while (started === dispatched) await new Promise(resolve => setTimeout(resolve, 5));
      controller.abort();
      if (!await pending || terminations !== 1) throw new Error('forced termination');
      const restarted = await deriveBrowserArgon2id(...argumentsForRecovery);
      if (String(restarted) !== String(${JSON.stringify(native)}) || wasmResponses !== 2) throw new Error('worker restart');
      restarted.fill(0);
      for (const { expected, context, ...profile } of ${JSON.stringify(nativeProfiles)}) {
        const prior = wasmResponses;
        const bytes = await deriveBrowserArgon2id(${JSON.stringify(fixtureSecret)}, argumentsForRecovery[1], profile, 32, context);
        if (String(bytes) !== String(expected) || wasmResponses !== prior + 1) throw new Error('approved profile parity');
        bytes.fill(0);
      }
      const beforeBackup = wasmResponses;
      const item = { itemType: 'note', title: 'Synthetic archive note', username: '', password: '', url: '', notes: 'Archive fixture' };
      const archive = await encryptVaultBackup(JSON.stringify({ format: 'zerokey-vault-export', version: 1, itemCount: 1, items: [item] }),
        ${JSON.stringify(fixtureSecret)});
      const [restored] = await decryptVaultBackup(JSON.stringify(archive), ${JSON.stringify(fixtureSecret)});
      if (restored.notes !== item.notes || wasmResponses !== beforeBackup + 2) throw new Error('encrypted archive provider parity');
    }
    const accountKey = generateAccountKey();
    const initial = await createVaultBootstrap(master, recovery, accountKey, { memoryKib: 2048, iterations: 2, parallelism: 1 });
    const root = await unwrapVaultKeyBytesWithMaster(master, initial, accountKey);
    const upgraded = await createKdfProfileUpgradePayload(master, initial, { memoryKib: 4096, iterations: 3, parallelism: 2 }, accountKey);
    storeVaultKdfMaterial({
      ...initial,
      ...upgraded,
      vaultKeyWrappedByMaster: upgraded.newVaultKeyWrappedByMaster,
      masterWrapNonce: upgraded.newMasterWrapNonce,
      keyVersion: initial.keyVersion + 1,
    });
    if (workerResponses < 4) throw new Error('worker');
    sessionStorage.setItem('expected', await fingerprint(root));
    sessionStorage.setItem('fixtureAccountKey', accountKey);
    location.reload();
    return;
  }
  const restored = getStoredVaultKdfMaterial();
  if (restored?.keyVersion !== 2 || restored.masterWrapProfile?.generation !== 2) throw new Error('reload');
  const accountKey = sessionStorage.getItem('fixtureAccountKey');
  const reset = await createRecoveryResetPayload(recovery, replacement, restored, accountKey);
  const unlocked = await unwrapVaultKeyBytesWithMaster(replacement, {
    ...restored, masterWrapProfile: reset.masterWrapProfile,
    vaultKeyWrappedByMaster: reset.newVaultKeyWrappedByMaster, masterWrapNonce: reset.newMasterWrapNonce,
  }, accountKey);
  if (workerResponses < 3 || await fingerprint(unlocked) !== sessionStorage.getItem('expected')) throw new Error('recovery');
  await fetch('/__profile_result/pass', { method: 'POST' });
}
check().catch(error => fetch('/__profile_result/fail', { method: 'POST', body: error.message }));
`;

let report;
const completed = new Promise(resolve => { report = resolve; });
const traffic = { document: false, entry: false, worker: false, artifact: false, lastAdmissionMiB: null };
const entryPath = '/@id/__x00__virtual:recovery-browser';
const vite = await createServer({
  configFile: false,
  root,
  mode: qualifyWasm || sdkReadback ? 'test' : 'crypto-noble-baseline',
  worker: { format: 'es' },
  optimizeDeps: sdkHttpCheck ? { noDiscovery: true, include: [] }
    : { include: ['@noble/hashes/argon2.js', '@noble/hashes/blake2.js'] },
  resolve: { alias: { '@': path.join(root, 'src') } },
  server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false, ...(sdkHttpCheck ? { watch: null } : {}),
    fs: { allow: [root, path.resolve(root, '../backend/lib/vaultProfileContract.mjs'),
      path.resolve(root, '../backend/org/v3/organizationEnvelopePolicy.mjs'),
      path.resolve(root, '../backend/org/v3/organizationSignatureContract.mjs'),
      path.resolve(root, '../crypto/policy/generated-v1.mjs')] } },
  plugins: [{
    name: 'isolated-recovery-browser-fixture',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url.split('?')[0];
        if (url === entryPath) traffic.entry = true;
        const csp = "default-src 'none'; script-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'";
        if (url.endsWith('/argon2Worker.ts') || (sdkReadback && url.endsWith('/vaultReadbackWorker.ts'))) {
          if (url.endsWith('/vaultReadbackWorker.ts')) traffic.worker = true;
          res.setHeader('Content-Security-Policy', csp.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'"));
        }
        if (sdkReadback && url === '/__sdk_memory') {
          traffic.lastAdmissionMiB = availableMiB();
          res.statusCode = traffic.lastAdmissionMiB >= memoryFloor ? 204 : 503;
          return res.end();
        }
        if (sdkReadback && url === '/__sdk_readback.wasm') {
          traffic.artifact = true;
          res.setHeader('Content-Type', 'application/wasm');
          res.setHeader('Cache-Control', 'no-store');
          return res.end(sdkArtifact);
        }
        if (url.endsWith('.wasm') && req.headers['sec-fetch-dest'] === 'empty') {
          if (artifactMode === 'missing' || (artifactMode === 'scalar' && url.endsWith('/simd.wasm'))) {
            res.statusCode = 404;
            return res.end();
          }
          if (artifactMode === 'corrupt') { res.setHeader('Content-Type', 'application/wasm'); return res.end('synthetic damage'); }
        }
        if (req.url === '/__profile_fixture') {
          traffic.document = true;
          res.setHeader('Content-Security-Policy', csp);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          return res.end(`<!doctype html><meta charset="utf-8"><title>Recovery check</title><script type="module" src="${entryPath}"></script>`);
        }
        if (req.method === 'POST' && ['/__profile_result/pass', '/__profile_result/fail'].includes(req.url)) {
          res.statusCode = 204;
          res.end();
          if (req.url.endsWith('/pass')) report(true);
          else {
            let message = '';
            req.on('data', chunk => { if (message.length < 80) message += chunk; });
            req.on('end', () => report(message || false));
          }
          return;
        }
        next();
      });
    },
    resolveId(id) {
      if (id === 'virtual:recovery-browser') return '\0' + id;
    },
    load(id) {
      if (id === '\0virtual:recovery-browser') return entry;
    },
  }],
});

let browser;
let limit;
try {
  await vite.listen();
  const { port } = vite.httpServer.address();
  if (sdkHttpCheck) {
    const get = url => new Promise((resolve, reject) => {
      const request = httpGet(`http://127.0.0.1:${port}${url}`, { agent: false }, response => {
        const digest = nodeCrypto.createHash('sha256');
        response.on('data', chunk => digest.update(chunk));
        response.once('error', reject);
        response.once('end', () => resolve({
          status: response.statusCode, headers: response.headers, digest: digest.digest('hex'),
        }));
      });
      request.once('error', reject);
      request.setTimeout(12_000, () => request.destroy(new Error('Staged fixture HTTP timed out')));
    });
    const [doc, entryResponse, worker, asset] = await Promise.all([
      get('/__profile_fixture'), get(entryPath), get('/src/workers/vaultReadbackWorker.ts'), get('/__sdk_readback.wasm'),
    ]);
    const docCsp = doc.headers['content-security-policy'] ?? '';
    if ([doc, entryResponse, worker, asset].some(response => response.status !== 200)
      || !docCsp.includes("script-src 'self'") || !docCsp.includes("worker-src 'self'") || docCsp.includes('wasm-unsafe-eval')
      || !worker.headers['content-security-policy']?.includes('wasm-unsafe-eval')
      || asset.headers['content-type'] !== 'application/wasm'
      || !/javascript/i.test(entryResponse.headers['content-type'] ?? '')
      || !/javascript/i.test(worker.headers['content-type'] ?? '')
      || asset.digest !== sdkDigest) {
      throw new Error(`Staged route mismatch (document ${doc.status}, entry ${entryResponse.status}, worker ${worker.status}, asset ${asset.status})`);
    }
    for (const file of ['../backend/lib/vaultProfileContract.mjs', '../backend/org/v3/organizationEnvelopePolicy.mjs',
      '../backend/org/v3/organizationSignatureContract.mjs', '../crypto/policy/generated-v1.mjs']) {
      const url = '/@fs/' + path.resolve(root, file).replaceAll('\\', '/');
      const response = await get(url);
      if (response.status !== 200 || !/javascript/i.test(response.headers['content-type'] ?? '')) {
        throw new Error(`Staged application crypto module could not load: ${file} (${response.status})`);
      }
    }
    console.log('PASS: staged HTTP entry, application crypto modules, worker-only CSP and pinned WASM artifact.');
  } else {
    if (sdkReadback && availableMiB() < memoryFloor) throw new Error('SDK browser RAM admission blocked before launch.');
    const profile = mkdtempSync(path.join(tmpdir(), 'zerokey-browser-fixture-'));
    browser = spawn(browserPath, [
      '--headless=new', '--no-first-run', '--disable-background-networking', '--disable-extensions', '--disable-sync',
      '--user-data-dir=' + profile, `http://127.0.0.1:${port}/__profile_fixture`,
    ], { windowsHide: true, stdio: 'ignore' });
    browser.once('error', () => report('Browser process failed to start'));
    browser.once('exit', code => report(`Browser exited before verification (exit ${code})`));
    limit = setTimeout(() => report('Timed out'), 90_000);
    const result = await completed;
    if (result !== true) throw new Error(`Browser fixture failed: ${String(result)} ${JSON.stringify(traffic)}`);
    console.log('PASS: ' + (sdkReadback ? 'Chromium staged recovery caller, worker-only SDK WASM, and OpenPGP/Web Crypto.'
      : qualifyWasm ? `OpenPGP worker, ${artifactMode} assets and native parity or controlled fallback` : 'actual Chromium reload, Argon2 worker, and recovery of the same upgraded root.'));
  }
} finally {
  clearTimeout(limit);
  browser?.kill();
  vite.httpServer?.closeAllConnections();
  await vite.close();
}
