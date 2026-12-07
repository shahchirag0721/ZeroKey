import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker as NodeWorker } from 'node:worker_threads';
import { preview } from 'vite';

const [, , directory, mode] = process.argv;
assert.ok(directory && (mode === undefined || mode === '--esm'), 'Supply a website build directory and optional --esm.');
const dist = resolve(directory);
const root = fileURLToPath(new URL('../', import.meta.url));
const files = await readdir(join(dist, 'assets'));
function asset(prefix, extension = 'js') {
  const matches = files.filter(name => new RegExp(`^${prefix}-[\\w-]{8}\\.${extension}$`).test(name));
  assert.equal(matches.length, 1, prefix);
  return matches[0];
}
const harness = asset('websiteVaultReadback');
const routes = [asset('SignInPages'), asset('SettingsPage')];
const readAsset = name => readFile(join(dist, 'assets', name));
for (const route of routes) assert.ok((await readAsset(route)).includes(harness), route);
if (mode === '--esm') {
  const harnessSource = (await readAsset(harness)).toString();
  assert.doesNotMatch(harnessSource, /websiteRustReadback|vaultReadbackWorker|personal-vault-readback/);
  assert.ok(!files.some(name => /^websiteRustReadback-[\w-]{8}\.js$/.test(name)));
  console.log(JSON.stringify({ routeChunks: routes, harness, selection: 'ESM', rustLoaderReachable: false,
    retainedReadbackAssets: files.filter(name => /^(?:vaultReadbackWorker|personal-vault-readback)-/.test(name)) }));
  process.exit(0);
}
const loader = asset('websiteRustReadback');
const wasm = asset('personal-vault-readback', 'wasm');
const worker = asset('vaultReadbackWorker');
assert.ok((await readAsset(harness)).includes(loader));
assert.ok((await readAsset(loader)).includes(worker));
assert.ok((await readAsset(loader)).includes(wasm));

const productionHeaders = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8')).headers[0].headers;
const documentPolicy = productionHeaders.find(header => header.key === 'Content-Security-Policy').value;
const website = await preview({
  root, configLoader: 'native', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'verify-production-document-policy',
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.headers.accept === 'text/html') res.setHeader('Content-Security-Policy', documentPolicy);
        next();
      });
    },
  }],
});
const origin = `http://127.0.0.1:${website.httpServer.address().port}`;
const expected = '749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1';
const actualFetch = globalThis.fetch;
const workers = new Set();
const bootstrap = new URL(`data:text/javascript,${encodeURIComponent(`
  import { parentPort, workerData } from 'node:worker_threads';
  globalThis.WorkerGlobalScope = class {};
  globalThis.self = new WorkerGlobalScope();
  await import(workerData);
  parentPort.on('message', data => self.onmessage({ data }));
`)}`);
try {
  const reasons = ['normal', 'altered-bytes', 'incorrect-type'];
  const routePaths = ['/login', '/dashboard/settings'];
  for (const path of routePaths) {
    const document = await fetch(origin + path, { headers: { Accept: 'text/html' } });
    assert.equal(document.status, 200);
    assert.equal(document.headers.get('Content-Security-Policy'), documentPolicy);
    assert.doesNotMatch(documentPolicy, /wasm-unsafe-eval/);
    assert.deepEqual(Buffer.from(await document.arrayBuffer()), await readFile(join(dist, 'index.html')));
  }
  const workerResponse = await fetch(`${origin}/assets/${worker}`);
  assert.equal(workerResponse.status, 200);
  assert.match(workerResponse.headers.get('Content-Type'), /^text\/javascript/);
  assert.match(workerResponse.headers.get('Content-Security-Policy'), /'wasm-unsafe-eval'/);
  assert.deepEqual(Buffer.from(await workerResponse.arrayBuffer()), await readAsset(worker));
  const artifact = await fetch(`${origin}/assets/${wasm}`);
  assert.equal(artifact.status, 200);
  assert.equal(artifact.headers.get('Content-Type'), 'application/wasm');
  assert.equal(createHash('sha256').update(Buffer.from(await artifact.arrayBuffer())).digest('hex'), expected);

  globalThis.window = { location: new URL(origin) };
  globalThis.Worker = class {
    constructor(url) {
      assert.ok(url.pathname.endsWith(`/assets/${worker}`));
      this.thread = new NodeWorker(bootstrap, { workerData: pathToFileURL(join(dist, 'assets', worker)).href });
      workers.add(this.thread);
    }
    addEventListener(name, listener) { this.thread.on(name, listener); }
    removeEventListener(name, listener) { this.thread.off(name, listener); }
    postMessage(message, transfer) { this.thread.postMessage(message, transfer); }
    terminate() { void this.thread.terminate(); }
  };
  const { openPinnedPersonalVaultReadback } = await import(pathToFileURL(join(dist, 'assets', loader)));
  for (const reason of reasons) {
    globalThis.fetch = async (url, options) => {
      const response = await actualFetch(url, options);
      if (reason === 'normal') return response;
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (reason === 'altered-bytes') bytes[0] ^= 1;
      return new Response(bytes, { headers: { 'Content-Type': reason === 'incorrect-type' ? 'text/plain' : 'application/wasm' } });
    };
    const lifetime = new AbortController();
    if (reason === 'normal') {
      const binding = await openPinnedPersonalVaultReadback(lifetime.signal);
      const ticket = { account: 'synthetic-website-ticket', epoch: 1, operation: 1 };
      const verifier = binding.forOperation(ticket, () => ticket);
      lifetime.abort();
      assert.throws(verifier.assertCurrent, /worker stopped/);
    } else {
      await assert.rejects(openPinnedPersonalVaultReadback(lifetime.signal),
        reason === 'altered-bytes' ? /integrity or startup failed/ : /Unable to load the vault verifier/);
    }
  }
  console.log(JSON.stringify({ routePaths, routeChunks: routes, harness, loader, worker, wasm, sha256: expected,
    suite: 'packaged HTTP and compiled loader with isolated Node worker', tested: reasons, abortRetiresVerifier: true }));
} finally {
  await Promise.all([...workers].map(thread => thread.terminate()));
  website.httpServer.closeAllConnections();
  await new Promise(resolve => website.httpServer.close(resolve));
}
