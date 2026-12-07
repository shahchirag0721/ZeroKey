import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, argon2Sync } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { freemem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { preview } from 'vite';
import { createBrowserMemoryReader } from '../../backend/tests/windows-browser-memory-sampler.mjs';

const { positionals: [directory], values } = parseArgs({ allowPositionals: true, options: {
  'expect-noble': { type: 'boolean' }, 'expect-openpgp': { type: 'boolean' }, entry: { type: 'string' },
  'firefox-playwright': { type: 'string' },
  'resource-report': { type: 'string' },
  'cancel-only': { type: 'boolean' },
} });
assert.ok(directory, 'Provide the isolated release build directory.');
assert.ok(!(values['expect-noble'] && values['expect-openpgp']));
const dist = resolve(directory);
const resourceReport = values['resource-report'];
assert.ok(!(resourceReport && values['firefox-playwright']), 'Resource sampling uses an isolated Chromium browser.');
assert.ok(!values['cancel-only'] || resourceReport, 'Provide a resource report for cancellation evidence.');
const root = fileURLToPath(new URL('../', import.meta.url));
const assets = readdirSync(join(dist, 'assets'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const optimized = !values['expect-noble'];
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const entry = values.entry ?? /<script\b[^>]*type="module"[^>]*src="\/assets\/(index-[\w-]{8}\.js)"/.exec(html)?.[1];
assert.ok(entry && /^index-[\w-]{8}\.js$/.test(entry) && assets.includes(entry), 'Expected a built application entry.');
const application = readFileSync(join(dist, 'assets', entry), 'utf8');
const worker = /\/assets\/(argon2Worker-[\w-]{8}\.js)\b/.exec(application)?.[1];
assert.ok(worker && assets.includes(worker), 'The application entry does not reference a served Argon2 worker.');
assert.equal(/openPgpArgon2id-[\w-]{8}\.js/.test(readFileSync(join(dist, 'assets', worker), 'utf8')), optimized,
  'The application entry references a different provider.');
const message = 'Synthetic packaged worker qualification';
const nonce = Buffer.alloc(16, 7);
const personalization = 'zerokey:root-key-wrap:v1:recovery';
const expected = argon2Sync('argon2id', { message: Buffer.from(message), nonce, associatedData: Buffer.from(personalization),
  memory: 65536, parallelism: 1, passes: 3, tagLength: 32 });

const dispatch = `secret:${JSON.stringify(message)},salt:new Uint8Array(${JSON.stringify([...nonce])}),
  profile:{memoryKib:65536,iterations:3,parallelism:1},lengthBytes:32,personalization:${JSON.stringify(personalization)}`;
const expectedProvider = optimized ? 'openpgp' : 'noble';
const fixture = resourceReport ? `
  let worker, started;
  const state = window.fixtureState = { ready: false, result: null, error: false, replies: 0 };
  window.startFixtureWorker = () => {
    state.ready = false;
    state.error = false;
    worker = new Worker(${JSON.stringify('/assets/' + worker)}, { type: 'module' });
    worker.onmessage = ({data}) => {
      if (data.ready) { state.ready = true; return; }
      state.replies++;
      const output = data.ok ? new Uint8Array(data.bytes) : null;
      state.result = { passed: data.provider === ${JSON.stringify(expectedProvider)} && String(output) === String(${JSON.stringify([...expected])}),
        milliseconds: Math.round(performance.now() - started) };
      output?.fill(0);
    };
    worker.onerror = () => { state.error = true; };
  };
  window.dispatchFixture = id => {
    state.result = null;
    started = performance.now();
    worker.postMessage({ id, ${dispatch} });
  };
  window.terminateFixtureWorker = () => worker?.terminate();
` : `
  const worker = new Worker(${JSON.stringify('/assets/' + worker)}, { type: 'module' });
  worker.onmessage = ({data}) => {
    if (data.ready) worker.postMessage({id:1,${dispatch}});
    else {
      const output = data.ok ? new Uint8Array(data.bytes) : null;
      const pass = data.provider === ${JSON.stringify(optimized ? 'openpgp' : 'noble')} && String(output) === String(${JSON.stringify([...expected])});
      output?.fill(0); worker.terminate();
      void fetch('/__argon2_result', {method:'POST', body:pass?'pass':data.ok?'parity':'worker-result'});
    }
  };
  worker.onerror = () => void fetch('/__argon2_result', {method:'POST',body:'worker-load'});
`;

async function waitFor(check) {
  const deadline = performance.now() + 60_000;
  while (performance.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(150);
  }
  throw new Error('Isolated browser resource fixture timed out.');
}

async function measureWorker(profile) {
  const available = () => Math.floor(freemem() / 1048576);
  const result = { provider: expectedProvider, browser: null, node: process.version,
    argon2id: { version: 19, memoryKib: 65536, iterations: 3, parallelism: 1, outputBytes: 32 },
    shellSha256: digest(html), worker, operations: [], admissionStopped: null };
  let ws, reader, evaluate;
  try {
    const [port, socket] = await waitFor(() => {
      try { return readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split(/\r?\n/); }
      catch { return null; }
    });
    ws = new WebSocket(`ws://127.0.0.1:${port}${socket}`);
    await once(ws, 'open');
    let id = 0;
    const pending = new Map();
    ws.addEventListener('message', ({ data }) => {
      const reply = JSON.parse(data);
      const callbacks = pending.get(reply.id);
      if (!callbacks) return;
      pending.delete(reply.id);
      if (reply.error) callbacks.reject(new Error('Chromium resource probe failed.'));
      else callbacks.resolve(reply.result);
    });
    const send = (method, params, sessionId) => new Promise((resolveCommand, reject) => {
      const key = ++id;
      pending.set(key, { resolve: resolveCommand, reject });
      ws.send(JSON.stringify({ id: key, method, params, sessionId }));
    });
    const { targetInfos } = await send('Target.getTargets');
    const targetId = targetInfos.find(target => target.type === 'page')?.targetId;
    assert.ok(targetId);
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    evaluate = async expression => {
      const response = await send('Runtime.evaluate', { expression, returnByValue: true }, sessionId);
      assert.ok(!response.exceptionDetails, 'The resource probe could not evaluate the fixture.');
      return response.result.value;
    };
    result.browser = (await send('Browser.getVersion')).product;
    await waitFor(() => evaluate('Boolean(window.fixtureState)'));
    const guard = phase => {
      const availableMiB = available();
      if (availableMiB >= 700) return true;
      result.admissionStopped = { phase, availableMiB, minimumMiB: 700 };
      return false;
    };
    if (!guard('pre-sampler')) return;
    reader = createBrowserMemoryReader();
    const processes = new Map();
    const snapshot = async () => {
      const { processInfo } = await send('SystemInfo.getProcessInfo');
      for (const info of processInfo) processes.set(info.id, info.cpuTime);
      return { availableMiB: available(), observedCpuMs: Math.round(1000 * [...processes.values()].reduce((sum, value) => sum + value, 0)),
        ...await reader.read(processInfo) };
    };
    result.beforeWorker = await snapshot();
    if (!guard('worker-start')) return;
    await evaluate('window.startFixtureWorker()');
    await waitFor(() => evaluate('window.fixtureState.ready || window.fixtureState.error'));
    assert.equal(await evaluate('window.fixtureState.error'), false);
    result.readyWorker = await snapshot();
    if (values['cancel-only']) {
      if (!guard('cancellation-dispatch')) return;
      await evaluate('window.dispatchFixture(100)');
      await delay(50);
      assert.equal(await evaluate('window.fixtureState.result'), null, 'The cancellation sample settled before termination.');
      await evaluate('window.terminateFixtureWorker()');
      await delay(1000);
      assert.equal(await evaluate('window.fixtureState.replies'), 0, 'A terminated worker returned a stale result.');
      result.cancellation = { dispatched: true, staleReplies: 0, afterTermination: await snapshot(), restartVerified: false };
      if (!guard('replacement-worker-start')) return;
      await evaluate('window.startFixtureWorker()');
      await waitFor(() => evaluate('window.fixtureState.ready || window.fixtureState.error'));
      assert.equal(await evaluate('window.fixtureState.error'), false);
    }
    const sampleCount = values['cancel-only'] ? 1 : 3;
    for (let sample = 1; sample <= sampleCount; sample++) {
      const before = await snapshot();
      if (!guard(`derivation-${sample}`)) break;
      await evaluate(`window.dispatchFixture(${sample})`);
      const samples = [];
      const derivation = await waitFor(async () => {
        samples.push(await snapshot());
        return evaluate('window.fixtureState.result');
      });
      assert.ok(derivation.passed, 'Packaged worker output differs from the native reference.');
      result.operations.push({ ...derivation, before, samples, after: await snapshot() });
    }
    if (result.cancellation) result.cancellation.restartVerified = result.operations.length === 1;
    await evaluate('window.terminateFixtureWorker()');
    await delay(1500);
    result.afterTermination = await snapshot();
  } finally {
    reader?.close();
    ws?.close();
    writeFileSync(resourceReport, JSON.stringify(result, null, 2), { flag: 'wx' });
    console.log(`Packaged ${expectedProvider} worker: ${result.operations.length} derivations verified${result.admissionStopped
      ? `, stopped at ${result.admissionStopped.availableMiB} MiB free` : ''}.`);
  }
}

let report;
const completed = new Promise(resolve => { report = resolve; });
const app = await preview({ root, configFile: join(root, 'vite.config.ts'), configLoader: 'native',
  build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0, strictPort: true },
  plugins: [{ name: 'disposable-packaged-argon2-check', configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url === '/__argon2_check') {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; worker-src 'self'");
        res.end('<!doctype html><meta charset=utf-8><script type=module src=/__argon2_fixture.js></script>');
      } else if (req.url === '/__argon2_fixture.js') {
        res.setHeader('Content-Type', 'text/javascript');
        res.end(fixture);
      } else if (req.url === '/__argon2_result' && req.method === 'POST') {
        let result = '';
        req.on('data', part => { result = (result + part.toString()).slice(0, 24); });
        req.on('end', () => {
          res.end();
          report(['pass', 'parity', 'worker-result', 'worker-load'].includes(result) ? result : 'invalid-fixture-result');
        });
      } else next();
    });
  } }],
});
let browser;
let firefoxBrowser;
const timer = setTimeout(() => report('timeout'), 60_000);
try {
  const origin = 'http://127.0.0.1:' + app.httpServer.address().port;
  const response = await fetch(origin + '/assets/' + worker);
  assert.equal(/'wasm-unsafe-eval'/.test(response.headers.get('content-security-policy') || ''), optimized);
  assert.doesNotMatch(response.headers.get('content-security-policy') || '', /'unsafe-eval'/);
  const wasm = assets.filter(name => /^(?:simd|no-simd)-[\w-]{8}\.wasm$/.test(name));
  if (optimized) assert.equal(wasm.length, 2);
  for (const name of wasm) {
    const delivery = await fetch(origin + '/assets/' + name);
    assert.equal(delivery.headers.get('content-type'), 'application/wasm');
    assert.match(delivery.headers.get('cache-control') || '', /immutable/);
    assert.equal(digest(Buffer.from(await delivery.arrayBuffer())), digest(readFileSync(join(dist, 'assets', name))));
  }
  if (values['firefox-playwright']) {
    const { firefox } = await import(pathToFileURL(resolve(values['firefox-playwright'])).href);
    firefoxBrowser = await firefox.launch({ headless: true });
    const page = await firefoxBrowser.newPage();
    await page.goto(origin + '/__argon2_check');
  } else {
    const availableMiB = Math.floor(freemem() / 1048576);
    if (resourceReport && availableMiB < 700) {
      writeFileSync(resourceReport, JSON.stringify({ provider: expectedProvider, operations: [],
        admissionStopped: { phase: 'browser launch', availableMiB, minimumMiB: 700 } }, null, 2), { flag: 'wx' });
      console.log(`Packaged ${expectedProvider} browser launch deferred at ${availableMiB} MiB free.`);
    } else {
      const profile = mkdtempSync(join(resourceReport ? dirname(resolve(resourceReport)) : dirname(dist), 'built-argon2-profile-'));
      browser = spawn(process.env.ZEROKEY_TEST_CHROMIUM || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
        '--headless=new', '--no-first-run', '--disable-background-networking', '--disable-extensions', '--disable-sync',
        '--user-data-dir=' + profile, ...(resourceReport ? ['--remote-debugging-port=0'] : []), origin + '/__argon2_check',
      ], { windowsHide: true, stdio: 'ignore' });
      browser.once('error', () => report('browser-launch'));
      browser.once('exit', () => report('browser-exit'));
      if (resourceReport) await measureWorker(profile);
    }
  }
  if (!resourceReport) {
    assert.equal(await completed, 'pass', 'Built app worker did not match native under scoped CSP.');
    console.log(`PASS: ${entry} ${optimized ? 'OpenPGP' : 'Noble'} worker matched native with correct asset headers.`);
  }
} finally {
  clearTimeout(timer);
  browser?.kill();
  await firefoxBrowser?.close();
  await new Promise(resolve => { app.httpServer.close(resolve); app.httpServer.closeAllConnections(); });
}
