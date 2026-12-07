import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { cpus, freemem, platform, release, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build } from 'esbuild';

const { values } = parseArgs({ options: {
  scratch: { type: 'string' }, browser: { type: 'string' }, wasm: { type: 'string' }, openpgp: { type: 'string' },
  'wasm-sha256': { type: 'string' }, 'wasm-provider': { type: 'string' }, 'openpgp-scalar': { type: 'boolean' },
  'warm-profile': { type: 'string' }, samples: { type: 'string', default: '5' }, 'vectors-only': { type: 'boolean' },
  'openpgp-cleanup-only': { type: 'boolean' },
} });
const samples = values['vectors-only'] ? 0 : Number(values.samples);
assert.ok(values.scratch && (values['vectors-only'] || (Number.isInteger(samples) && samples >= 3 && samples <= 100)),
  'Supply a scratch prefix and between 3 and 100 samples, or select vectors-only mode.');
assert.equal(Boolean(values.wasm), Boolean(values['wasm-sha256']), 'A WASM candidate requires its reviewed SHA-256.');
assert.ok(!values['openpgp-cleanup-only'] || (values.openpgp && !values.wasm), 'Cleanup-only mode requires only the OpenPGP candidate.');
const candidate = values.wasm ? await readFile(resolve(values.wasm)) : null;
const candidateDigest = candidate ? createHash('sha256').update(candidate).digest('hex') : null;
if (candidate) assert.equal(candidateDigest, values['wasm-sha256'].toLowerCase(), 'Candidate file hash mismatch.');
const openPgpFiles = new Map();
const openPgpFileHashes = {};
const openPgpGlueHashes = {};
if (values.openpgp) {
  const directory = resolve(values.openpgp);
  const metadata = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
  assert.equal(metadata.name, 'argon2id');
  assert.equal(metadata.version, '1.0.1');
  for (const name of ['simd', 'no-simd']) {
    const wasm = await readFile(join(directory, 'dist', `${name}.wasm`));
    openPgpFileHashes[name] = createHash('sha256').update(wasm).digest('hex');
    openPgpFiles.set(`/openpgp/${name}.wasm`, ['application/wasm', wasm]);
  }
  for (const name of ['setup.js', 'argon2id.js', 'blake2b.js']) {
    const source = await readFile(join(directory, 'lib', name));
    openPgpGlueHashes[name] = createHash('sha256').update(source).digest('hex');
    openPgpFiles.set(`/openpgp/${name}`, ['text/javascript', source]);
  }
}
const current = dirname(fileURLToPath(import.meta.url));
const worker = await build({ entryPoints: [join(current, 'browser-argon2-benchmark-worker.mjs')], bundle: true,
  write: false, target: 'es2022', platform: 'browser', format: 'esm', external: ['/openpgp/*'] });
const settings = JSON.stringify({ samples, candidateDigest, openPgpFileHashes: values.openpgp ? openPgpFileHashes : null,
  forceScalar: values['openpgp-scalar'], warmProfile: values['warm-profile'], cleanupOnly: values['openpgp-cleanup-only'] });
const entry = `
  const start = performance.now();
  const worker = new Worker('/provider-worker.js', { type: 'module' });
  let workerStartupMs;
  worker.addEventListener('message', ({ data }) => {
    if (data.ready) {
      workerStartupMs = performance.now() - start;
      worker.postMessage(${settings});
      return;
    }
    window.result = { ...data, workerStartupMs, elapsedMs: performance.now() - start };
    worker.terminate();
  });
  worker.addEventListener('error', () => { window.result = { failure: 'The isolated worker did not start.' }; });
`;
const files = new Map([
  ['/', ['text/html; charset=utf-8', '<!doctype html><title>ZeroKey provider benchmark</title><script src="/fixture.js" defer></script>']],
  ['/fixture.js', ['text/javascript', entry]],
  ['/provider-worker.js', ['text/javascript', worker.outputFiles[0].contents]],
  ...openPgpFiles,
]);
if (candidate) files.set('/candidate.wasm', ['application/wasm', candidate]);
const csp = "default-src 'none'; script-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'";
const server = createServer((request, response) => {
  const file = files.get(request.url);
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', request.url === '/provider-worker.js' && (candidate || values.openpgp)
    ? csp.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'") : csp);
  if (!file) { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', file[0]);
  response.end(file[1]);
});

function summarizeCpu() {
  return cpus().reduce((total, cpu) => {
    total.idle += cpu.times.idle;
    total.elapsed += Object.values(cpu.times).reduce((sum, value) => sum + value, 0);
    return total;
  }, { idle: 0, elapsed: 0 });
}

async function waitFor(operation, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await operation();
    if (value) return value;
    await delay(250);
  }
  throw new Error('The isolated browser benchmark did not finish before its timeout.');
}

const scratch = await mkdtemp(resolve(values.scratch));
const browserPath = values.browser ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(browserPath, ['--headless=new', '--disable-background-networking', '--disable-extensions', '--disable-sync',
  '--no-first-run', '--remote-debugging-port=0', '--user-data-dir=' + join(scratch, 'profile'), origin],
{ windowsHide: true, stdio: 'ignore' });
let startError;
browser.once('error', error => { startError = error; });
let socket;
try {
  const port = await waitFor(async () => {
    if (startError) throw startError;
    return (await readFile(join(scratch, 'profile', 'DevToolsActivePort'), 'utf8').catch(() => '')).split(/\r?\n/)[0];
  }, 30000);
  const debug = `http://127.0.0.1:${port}`;
  const page = await waitFor(async () => (await (await fetch(debug + '/json/list')).json())
    .find(target => target.type === 'page' && target.url === origin + '/'), 30000);
  const info = await (await fetch(debug + '/json/version')).json();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((accept, reject) => { socket.addEventListener('open', accept); socket.addEventListener('error', reject); });
  const initialCpu = summarizeCpu();
  const initialFreeBytes = freemem();
  let next = 0;
  const observation = await waitFor(() => new Promise((resolveResult, rejectResult) => {
    const id = ++next;
    const timer = setTimeout(() => {
      socket.removeEventListener('message', receive);
      rejectResult(new Error('The isolated browser stopped answering DevTools.'));
    }, 10000);
    const receive = ({ data }) => {
      const message = JSON.parse(data);
      if (message.id !== id) return;
      clearTimeout(timer);
      socket.removeEventListener('message', receive);
      resolveResult(message.result?.result?.value);
    };
    socket.addEventListener('message', receive);
    socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: 'window.result', returnByValue: true } }));
  }), 240000);
  assert.ok(observation.result, observation.failure ?? 'No result from benchmark worker.');
  const finalCpu = summarizeCpu();
  for (const profile of observation.result.warm) {
    profile.p50Ms = Object.fromEntries(Object.entries(profile.byProvider).map(([name, values]) => {
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      return [name, sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2];
    }));
  }
  const report = { browser: info.Browser, node: process.version, os: `${platform()} ${release()}`,
    cpu: cpus()[0]?.model, logicalCpus: cpus().length, memoryBytes: totalmem(), initialFreeBytes, finalFreeBytes: freemem(),
    hostCpuUtilization: 1 - (finalCpu.idle - initialCpu.idle) / Math.max(1, finalCpu.elapsed - initialCpu.elapsed),
    providers: { noble: '2.0.1', ...(candidate ? { candidateDigest, candidateBytes: candidate.length,
      candidateProvider: values['wasm-provider'] ?? 'rustcrypto' } : {}),
      ...(values.openpgp ? { openpgp: { version: '1.0.1', wasmHashes: openPgpFileHashes, glueHashes: openPgpGlueHashes } } : {}) },
    workerStartupMs: observation.workerStartupMs, elapsedMs: observation.elapsedMs, ...observation.result };
  await writeFile(join(scratch, 'result.json'), JSON.stringify(report, null, 2), { flag: 'wx' });
  console.log(JSON.stringify({ evidence: join(scratch, 'result.json'), ...report }));
} finally {
  socket?.close();
  browser.kill();
  server.closeAllConnections();
  server.close();
}
