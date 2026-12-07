// Synthetic investigation only. Never accepts an owner profile, credentials or a database URL.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createDecipheriv, createHash } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { build } from 'esbuild';
import { argon2idAsync } from '@noble/hashes/argon2.js';

const frontend = fileURLToPath(new URL('../', import.meta.url));
const root = path.dirname(frontend);
const scratch = mkdtempSync(path.join(tmpdir(), 'zerokey-master-history-'));
const hash = text => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
const gitFile = file => execFileSync('git', ['show', `32210c8:frontend/${file}`], { cwd: root, encoding: 'utf8', windowsHide: true });
const versions = [
  { id: 'git-original', read: gitFile },
  { id: 'retained-source', directory: path.join(root, 'runtime/integrity-workspace-snapshot-c964b469-7772-4492-8c33-4c6741bf11e3/workspace/frontend') },
  { id: 'current', directory: frontend },
];
const entries = ['src/lib/vaultCrypto.ts', 'src/lib/accountKey.ts', 'src/workers/argon2Worker.ts'];
for (const version of versions) {
  version.read ||= file => readFileSync(path.join(version.directory, file), 'utf8');
  const folder = path.join(scratch, version.id);
  mkdirSync(path.join(folder, 'src/lib'), { recursive: true });
  mkdirSync(path.join(folder, 'src/workers'), { recursive: true });
  const fingerprints = {};
  for (const entry of entries) {
    const source = version.read(entry);
    fingerprints[entry] = hash(source);
    writeFileSync(path.join(folder, entry), source);
  }
  if (version.read('src/lib/vaultCrypto.ts').includes('@/lib/cryptoRandom')) {
    writeFileSync(path.join(folder, 'src/lib/cryptoRandom.ts'), version.read('src/lib/cryptoRandom.ts'));
  }
  const nobleVersion = JSON.parse(version.read('package-lock.json')).packages['node_modules/@noble/hashes'].version;
  assert.equal(nobleVersion, JSON.parse(readFileSync(path.join(frontend, 'node_modules/@noble/hashes/package.json'))).version);
  for (const [entry, output] of [['src/lib/vaultCrypto.ts', 'crypto.mjs'], ['src/lib/accountKey.ts', 'account.mjs'], ['src/workers/argon2Worker.ts', 'worker.mjs']]) {
    await build({
      entryPoints: [path.join(folder, entry)], outfile: path.join(folder, output), bundle: true,
      platform: 'browser', format: 'esm', nodePaths: [path.join(frontend, 'node_modules')],
      alias: { '@': path.join(folder, 'src') }, logLevel: 'silent',
      plugins: [{ name: 'fixture-worker-url', setup(builder) {
        builder.onLoad({ filter: /vaultCrypto\.ts$/ }, args => ({
          contents: readFileSync(args.path, 'utf8').replace("new URL('../workers/argon2Worker.ts', import.meta.url)", "new URL('./worker.mjs', import.meta.url)"), loader: 'ts',
        }));
      } }],
    });
  }
  version.crypto = await import(pathToFileURL(path.join(folder, 'crypto.mjs')).href);
  version.account = await import(pathToFileURL(path.join(folder, 'account.mjs')).href);
  console.log(JSON.stringify({ source: version.id, nobleVersion, fingerprints }));
}
const current = versions.at(-1).crypto;
const account = versions.at(-1).account;
const fixturePassword = '  Synthetic café e\u0301 🔐 密碼\u00a0  ';
const accountKey = account.generateAccountKey();
const recovery = 'ABCDEF-GHJKLM-NPQRST-UVWXYZ';
const small = { memoryKib: 1024, iterations: 2, parallelism: 1 };
let checked = 0;
for (const version of versions.slice(0, -1)) {
  for (const params of [small, { memoryKib: 2048, iterations: 1, parallelism: 2 }]) {
    const saved = await version.crypto.createVaultBootstrap(fixturePassword, recovery, accountKey, params);
    assert.equal(saved.masterWrapProfile, undefined);
    assert.equal(saved.kdfAlgorithm, 'argon2id+account-key');
    const originalRoot = await version.crypto.unwrapVaultKeyBytesWithMaster(fixturePassword, saved, accountKey);
    const currentRoot = await current.unwrapVaultKeyBytesWithMaster(fixturePassword, JSON.parse(JSON.stringify(saved)), accountKey);
    assert.deepEqual(currentRoot, originalRoot);
    // Independently exercise Node's native AES-GCM decoder and explicit UTF-8 Argon2 input.
    // Argon2 itself uses the lockfile-pinned noble implementation, not an independent implementation.
    const secret = new TextEncoder().encode(fixturePassword + '\u241f' + version.account.normalizeAccountKeyForCrypto(accountKey));
    const key = await argon2idAsync(secret, Buffer.from(saved.kdfSalt, 'base64'), {
      m: params.memoryKib, t: params.iterations, p: params.parallelism, dkLen: 32, version: 19,
    });
    const bytes = Buffer.from(saved.vaultKeyWrappedByMaster, 'base64');
    assert.equal(bytes.length, 48);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(saved.masterWrapNonce, 'base64'));
    decipher.setAuthTag(bytes.subarray(-16));
    assert.deepEqual(Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]), Buffer.from(originalRoot));
    key.fill(0); secret.fill(0);
    const keyForms = [accountKey.toLowerCase(), accountKey.replaceAll('-', ''), accountKey.replace(/^AK-/, ''), ` \n${accountKey}\t `];
    for (const form of keyForms) {
      assert.equal(version.account.normalizeAccountKeyForCrypto(form), account.normalizeAccountKeyForCrypto(form));
      assert.equal(await current.verifyOriginalRecoveryKey(fixturePassword, recovery, saved, form), true);
    }
    for (const altered of [fixturePassword.trim(), fixturePassword.normalize('NFC'), fixturePassword.normalize('NFKC'), fixturePassword + 'x']) {
      assert.notEqual(altered, fixturePassword);
      await assert.rejects(current.unwrapVaultKeyBytesWithMaster(altered, saved, accountKey));
    }
    await assert.rejects(current.unwrapVaultKeyBytesWithMaster(fixturePassword, saved, account.generateAccountKey()));
    const unpadded = Object.fromEntries(Object.entries(saved).map(([k, v]) => [k, typeof v === 'string' && /Salt|Nonce|Wrapped/.test(k) ? v.replace(/=+$/, '') : v]));
    assert.equal(await current.verifyOriginalRecoveryKey(fixturePassword, recovery, unpadded, accountKey), true);
    for (const field of ['kdfSalt', 'masterWrapNonce', 'vaultKeyWrappedByMaster']) {
      const changed = Buffer.from(saved[field], 'base64'); changed[changed.length - 1] ^= 1;
      await assert.rejects(current.unwrapVaultKeyBytesWithMaster(fixturePassword, { ...saved, [field]: changed.toString('base64') }, accountKey));
    }
    await assert.rejects(current.unwrapVaultKeyBytesWithMaster(fixturePassword, { ...saved, argon2Iterations: params.iterations + 1 }, accountKey));
    originalRoot.fill(0); currentRoot.fill(0); checked++;
  }
}
// A stale profile can unlock its own old root without authenticating a different snapshot.
const cached = await versions[0].crypto.createVaultBootstrap(fixturePassword, recovery, accountKey, small);
const serverProfile = await versions[0].crypto.createVaultBootstrap('Another synthetic passphrase', recovery, accountKey, small);
const storage = new Map();
globalThis.localStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
current.storeVaultKdfMaterial(cached);
const cachedRoot = await current.unwrapVaultKeyBytesWithMaster(fixturePassword, current.getStoredVaultKdfMaterial(), accountKey);
await assert.rejects(current.unwrapVaultKeyBytesWithMaster(fixturePassword, serverProfile, accountKey));
current.clearStoredVaultKdfMaterial();
assert.equal(current.getStoredVaultKdfMaterial(), null); cachedRoot.fill(0);
delete globalThis.localStorage;
console.log(`PASS: ${checked} historical source/profile combinations, exact Unicode input, Account Key forms, native AES-GCM layout, JSON/unpadded Base64, mutation rejection and cache divergence.`);

if (!process.argv.includes('--browser')) process.exit(0);
// Real browser workers, including the archived minified workers from the retained builds.
const archivedBuild = path.join(root, 'runtime/defensive-audit-b3702d2d25e14aada35f62d02df995cd');
const archivedWorkers = [];
for (const name of ['frontend-build', 'frontend-final', 'frontend-verified']) {
  const assets = path.join(archivedBuild, name, 'assets');
  const filename = readdirSync(assets).find(f => /^argon2Worker-.*\.js$/.test(f));
  assert.ok(filename, 'Retained worker artifact missing');
  const source = readFileSync(path.join(assets, filename), 'utf8');
  archivedWorkers.push({ name, hash: hash(source) });
  if (name === 'frontend-build') writeFileSync(path.join(scratch, 'archived-worker.mjs'), source);
}
assert.equal(new Set(archivedWorkers.map(x => x.hash)).size, 1);
console.log(JSON.stringify({ archivedWorkers }));
const browserFixture = `
import * as current from '/current/crypto.mjs';
import * as accounts from '/current/account.mjs';
const equal = (a,b) => a.length === b.length && a.every((v,i) => v === b[i]);
const need = (ok, label) => { if (!ok) throw new Error(label); };
const password = ${JSON.stringify(fixturePassword)}, recovery = ${JSON.stringify(recovery)}, account = accounts.generateAccountKey();
const small = ${JSON.stringify(small)};
const NativeWorker = globalThis.Worker;
let messages = 0;
globalThis.Worker = class extends NativeWorker { postMessage(...args) { messages++; return super.postMessage(...args); } };
async function check() {
  for (const id of ['git-original', 'retained-source', 'current']) {
    const api = await import('/' + id + '/crypto.mjs');
    const start = messages;
    const material = await api.createVaultBootstrap(password, recovery, account, small);
    const workerRoot = await api.unwrapVaultKeyBytesWithMaster(password, material, account);
    need(messages > start, 'worker path absent');
    globalThis.Worker = undefined;
    const localRoot = await api.unwrapVaultKeyBytesWithMaster(password, material, account);
    need(equal(workerRoot, localRoot), 'worker and non-worker differ');
    need(await current.verifyOriginalRecoveryKey(password, recovery, material, account), 'offline reader differs');
    workerRoot.fill(0); localRoot.fill(0);
    globalThis.Worker = NativeWorker;
    // Reinstall the counter for the next source.
    globalThis.Worker = class extends NativeWorker { postMessage(...args) { messages++; return super.postMessage(...args); } };
  }
  const original = await import('/git-original/crypto.mjs');
  // The actual archived worker and current source must agree at the owner's public work factors.
  const profile = {memoryKib:65536, iterations:3, parallelism:1};
  const material = await original.createVaultBootstrap(password, recovery, account, profile);
  const root = await current.unwrapVaultKeyBytesWithMaster(password, material, account);
  const oldWorker = new NativeWorker('/archived-worker.mjs', {type:'module'});
  const key = await new Promise((resolve,reject) => {
    oldWorker.onerror = () => reject(new Error('archived worker failed'));
    oldWorker.onmessage = ({data}) => data.ok ? resolve(new Uint8Array(data.bytes)) : reject(new Error('archived worker derivation failed'));
    oldWorker.postMessage({id:1,secret:password+'\\u241f'+accounts.normalizeAccountKeyForCrypto(account),saltBase64:material.kdfSalt,profile,lengthBytes:32});
  });
  oldWorker.terminate();
  const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const aes = await crypto.subtle.importKey('raw',key,'AES-GCM',false,['decrypt']);
  const archivedRoot = new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(material.masterWrapNonce)},aes,decode(material.vaultKeyWrappedByMaster)));
  need(equal(root,archivedRoot), 'archived worker root differs');
  root.fill(0); key.fill(0); archivedRoot.fill(0);
  // Constructor exceptions previously escaped the intended main-thread fallback.
  const blocked = await import('/current/crypto.mjs?blocked');
  globalThis.Worker = class { constructor() { throw new DOMException('Fixture worker blocked', 'SecurityError'); } };
  need(await blocked.verifyOriginalRecoveryKey(password,recovery,material,account), 'constructor fallback');
  globalThis.Worker = NativeWorker;
  document.documentElement.dataset.fixtureResult = 'passed';
}
check().catch(error => { document.documentElement.dataset.fixtureResult = 'failed'; document.documentElement.dataset.phase = error.name === 'SecurityError' ? 'worker-constructor' : 'fixture-assertion'; });
`;
writeFileSync(path.join(scratch, 'fixture.mjs'), browserFixture);
writeFileSync(path.join(scratch, 'index.html'), '<!doctype html><html><body>Synthetic Master Envelope verification<script type="module" src="/fixture.mjs"></script></body></html>');
const server = createServer((req, res) => {
  const requestPath = new URL(req.url, 'http://fixture').pathname;
  const filename = path.resolve(scratch, '.' + (requestPath === '/' ? '/index.html' : requestPath));
  if (!filename.startsWith(scratch + path.sep) || !existsSync(filename)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', filename.endsWith('.html') ? 'text/html' : 'text/javascript');
  res.setHeader('Cache-Control', 'no-store');
  res.end(readFileSync(filename));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = process.env.ZEROKEY_TEST_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const child = spawn(browser, ['--headless=new', '--disable-background-networking', '--no-first-run', '--disable-sync', '--disable-extensions',
  '--user-data-dir=' + path.join(scratch, 'browser'), '--remote-debugging-port=0', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const deadline = setTimeout(() => child.kill(), 180000);
let socket;
try {
  const until = Date.now() + 175000;
  const portFile = path.join(scratch, 'browser/DevToolsActivePort');
  while (!existsSync(portFile) && Date.now() < until && child.exitCode === null) await delay(100);
  assert.ok(existsSync(portFile), 'Browser debugging endpoint unavailable');
  const port = Number(readFileSync(portFile, 'utf8').split(/\r?\n/)[0]);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find(target => target.type === 'page');
  assert.ok(page, 'Browser page unavailable');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await once(socket, 'open');
  let requestId = 0;
  const pending = new Map();
  socket.addEventListener('message', ({data}) => {
    const reply = JSON.parse(data), request = pending.get(reply.id);
    if (!request) return;
    pending.delete(reply.id);
    if (reply.error) request.reject(new Error('Browser command failed'));
    else request.resolve(reply.result);
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = ++requestId; pending.set(id, {resolve, reject});
    socket.send(JSON.stringify({id, method, params}));
  });
  await send('Page.navigate', {url:`http://127.0.0.1:${server.address().port}/`});
  let result;
  while (Date.now() < until) {
    const reply = await send('Runtime.evaluate', {expression:'({result:document.documentElement.dataset.fixtureResult,phase:document.documentElement.dataset.phase})',returnByValue:true});
    result = reply.result?.value;
    if (result?.result) break;
    await delay(100);
  }
  assert.equal(result?.result, 'passed', `Browser Master Envelope check failed at ${result?.phase || 'incomplete'}`);
  console.log('PASS: historical/current real browser workers, main-thread reader, retained production worker, 64 MiB/3-pass legacy profile and constructor-failure fallback.');
} finally {
  clearTimeout(deadline); socket?.close(); child.kill(); server.close();
}
