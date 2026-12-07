import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { freemem } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const fixtureDirectory = fileURLToPath(new URL('.', import.meta.url));
const outputDirectory = resolve(fixtureDirectory, '../../runtime/shared-rust-core-authority');
const browserPath = process.env.ZEROKEY_TEST_CHROMIUM
  || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const available = () => Math.floor(freemem() / 1048576);
const memoryFloorMiB = 700;
const receipt = JSON.parse(await readFile(join(outputDirectory, 'qualification.json'), 'utf8'));
const adapter = await readFile(join(outputDirectory, 'browser-profile.wasm'));
assert.equal(createHash('sha256').update(adapter).digest('hex'), receipt.profileAdapter.sha256);

const entry = await build({
  stdin: {
    resolveDir: fixtureDirectory,
    contents: `
      import { loadRustProfileAdapter } from './fixtures/rust-profile-adapter.ts';
      import { isSupportedArgonProfile } from '../../backend/lib/vaultProfileContract.mjs';
      async function run() {
        const profiles = [8, 8193, 262144, 262145, -1, 0x100002000, 8.5, NaN].map(memoryKib => ({
          memoryKib, iterations: 3, parallelism: 1,
        }));
        const expected = profiles.map(profile => Number(isSupportedArgonProfile(profile)));
        if (String(expected) !== '1,1,1,0,0,0,0,0') throw new Error('Unexpected ESM policy output');
        const response = await fetch('/profile.wasm');
        if (!response.ok) throw new Error('Missing adapter artifact');
        const bytes = new Uint8Array(await response.arrayBuffer());
        const start = performance.now();
        const module = await loadRustProfileAdapter(bytes, ${JSON.stringify(receipt.profileAdapter.sha256)});
        const initializationMs = performance.now() - start;
        const results = new Uint8Array(profiles.length);
        module.admitBatch(profiles, results);
        if (String(results) !== String(expected) || String(profiles.map(profile => Number(module.admits(profile)))) !== String(expected)) {
          throw new Error('Profile admission mismatch');
        }
        return { checks: profiles.length * 2, memoryBytes: module.memoryBytes, initializationMs, userAgent: navigator.userAgent };
      }
      run().then(
        result => fetch('/result', { method: 'POST', body: JSON.stringify(result) }),
        error => fetch('/result', { method: 'POST', body: JSON.stringify({ error: error.message }) }),
      );`,
  },
  bundle: true, target: 'es2022', platform: 'browser', write: false,
});

let resolveResult;
const completed = new Promise(resolve => { resolveResult = resolve; });
const files = new Map([
  ['/', ['text/html; charset=utf-8', '<!doctype html><title>ZeroKey profile fixture</title><script src="/fixture.js" defer></script>']],
  ['/fixture.js', ['text/javascript; charset=utf-8', entry.outputFiles[0].contents]],
  ['/profile.wasm', ['application/wasm', adapter]],
]);
const server = createServer(async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'");
  if (request.method === 'POST' && request.url === '/result') {
    try {
      let body = '';
      for await (const chunk of request) {
        body += chunk;
        if (body.length > 4096) { response.writeHead(413).end(); return; }
      }
      const result = JSON.parse(body);
      response.writeHead(204).end();
      resolveResult(result);
    } catch {
      if (!response.headersSent) response.writeHead(400).end();
    }
    return;
  }
  const file = files.get(request.url);
  if (!file || request.method !== 'GET') { response.writeHead(404).end(); return; }
  response.setHeader('Content-Type', file[0]);
  response.end(file[1]);
});

let browser;
let guard;
let timeout;
const initialMiB = available();
let lowestMiB = initialMiB;
try {
  assert.ok(lowestMiB >= memoryFloorMiB, `Profile browser fixture refused at ${lowestMiB} MiB available`);
  const profile = await mkdtemp(join(outputDirectory, 'edge-profile-'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  browser = spawn(browserPath, ['--headless=new', '--disable-background-networking', '--disable-extensions', '--disable-sync',
    '--no-first-run', `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/`], { windowsHide: true, stdio: 'ignore' });
  const stopped = new Promise((_, reject) => {
    browser.once('error', reject);
    browser.once('exit', code => reject(new Error(`Profile fixture browser exited with ${code}`)));
    guard = setInterval(() => {
      lowestMiB = Math.min(lowestMiB, available());
      if (lowestMiB < memoryFloorMiB) reject(new Error(`Profile fixture stopped at ${lowestMiB} MiB available`));
    }, 50);
    timeout = setTimeout(() => reject(new Error('Profile browser fixture timed out')), 15000);
  });
  const result = await Promise.race([completed, stopped]);
  lowestMiB = Math.min(lowestMiB, available());
  assert.ok(lowestMiB >= memoryFloorMiB, `Profile fixture stopped at ${lowestMiB} MiB available`);
  assert.equal(result.error, undefined);
  assert.equal(result.checks, 16);
  assert.equal(result.memoryBytes, 131072);
  console.log(JSON.stringify({ status: 'pass', ...result, initialMiB, lowestMiB, memoryFloorMiB, artifact: receipt.profileAdapter.sha256 }));
} catch (error) {
  console.log(JSON.stringify({ status: lowestMiB < memoryFloorMiB ? 'resource-blocked' : 'failed',
    initialMiB, lowestMiB, memoryFloorMiB, artifact: receipt.profileAdapter.sha256 }));
  throw error;
} finally {
  clearInterval(guard);
  clearTimeout(timeout);
  if (browser && browser.exitCode === null) browser.kill();
  server.close();
  server.closeAllConnections();
}
