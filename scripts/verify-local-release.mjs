import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [target, directory] = process.argv.slice(2);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

async function verify(origin, dist) {
  const request = (route, options) => fetch(new URL(route, origin), { signal: AbortSignal.timeout(10000), ...options });
  const index = readFileSync(path.join(dist, 'index.html'));
  const startupModule = /<script\s+type="module"[^>]*src="(\/assets\/[\w.-]+\.js)"/.exec(index.toString())?.[1];
  assert.ok(startupModule, 'Entry script is missing from the built HTML.');

  for (const route of ['/login', '/login/2fa', '/dashboard/vault', '/dashboard/organization', '/dashboard/admin']) {
    const response = await request(route, { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 200, route);
    assert.match(response.headers.get('content-type') || '', /^text\/html\b/, route);
    assert.match(response.headers.get('cache-control') || '', /\b(?:no-cache|no-store)\b/, route);
    assert.doesNotMatch(response.headers.get('content-security-policy') || '', /(?:wasm-)?unsafe-eval/, route);
    assert.equal(digest(Buffer.from(await response.arrayBuffer())), digest(index), route);
  }

  const families = [/^Vault-/, /^OrganizationsPage-/, /^AdminConsolePage-/, /^SettingsPage-/, /^(?:SignInPages|LoginTwoFactorPage)-/];
  const names = readdirSync(path.join(dist, 'assets')).filter((name) => name.endsWith('.js'));
  const releaseModules = new Set([path.basename(startupModule)]);
  for (const family of families) {
    const matching = names.filter((name) => family.test(name));
    assert.ok(matching.length, 'Required route asset is missing from the release directory.');
    matching.forEach((name) => releaseModules.add(name));
  }
  for (const name of releaseModules) {
    const route = '/assets/' + name;
    const response = await request(route);
    assert.equal(response.status, 200, route);
    assert.match(response.headers.get('content-type') || '', /^(?:text|application)\/javascript\b/, route);
    assert.match(response.headers.get('cache-control') || '', /max-age=31536000, immutable/, route);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff', route);
    assert.equal(digest(Buffer.from(await response.arrayBuffer())), digest(readFileSync(path.join(dist, route.slice(1)))), route);
  }

  const wasmAssets = readdirSync(path.join(dist, 'assets'))
    .filter(name => /^(?:simd|no-simd|personal-vault-readback)-[\w-]{8}\.wasm$/.test(name));
  for (const name of wasmAssets) {
    const response = await request('/assets/' + name);
    assert.equal(response.status, 200, name);
    assert.equal(response.headers.get('content-type'), 'application/wasm', name);
    assert.match(response.headers.get('cache-control') || '', /max-age=31536000, immutable/, name);
    assert.equal(digest(Buffer.from(await response.arrayBuffer())), digest(readFileSync(path.join(dist, 'assets', name))), name);
  }
  for (const name of names.filter(name => /^(?:argon2Worker|vaultReadbackWorker)-[\w-]{8}\.js$/.test(name))) {
    const file = readFileSync(path.join(dist, 'assets', name));
    const response = await request('/assets/' + name);
    assert.equal(response.status, 200, name);
    const policy = response.headers.get('content-security-policy') || '';
    assert.doesNotMatch(policy, /'unsafe-eval'/, name);
    if (name.startsWith('vaultReadbackWorker-') || /openPgpArgon2id-[\w-]{8}\.js/.test(file.toString())) {
      assert.match(policy, /'wasm-unsafe-eval'/, name);
      assert.match(policy, /connect-src 'self'/, name);
    }
    assert.equal(digest(Buffer.from(await response.arrayBuffer())), digest(file), name);
  }

  const readerName = 'recovery-kit-reader.html';
  const readerPath = path.join(dist, readerName);
  if (existsSync(readerPath)) {
    const response = await request('/' + readerName);
    assert.equal(response.status, 200, readerName);
    assert.match(response.headers.get('content-type') || '', /^text\/html\b/, readerName);
    assert.match(response.headers.get('content-disposition') || '', /^attachment\b/, readerName);
    assert.equal(response.headers.get('cache-control'), 'no-store', readerName);
    assert.equal(digest(Buffer.from(await response.arrayBuffer())), digest(readFileSync(readerPath)), readerName);
  }

  const missing = await request('/assets/zero-key-missing-file-00000000.js', { headers: { Accept: '*/*' } });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  assert.match(missing.headers.get('content-type') || '', /^text\/plain\b/);
  await missing.body?.cancel();

  const protectedRoutes = ['/api/auth/session/status', '/api/auth/2fa/status', '/api/activity', '/api/vault', '/api/orgs', '/api/admin/organizations'];
  for (const route of protectedRoutes) {
    const response = await request(route);
    assert.equal(response.status, 401, route);
    await response.body?.cancel();
  }
  console.log(JSON.stringify({ htmlRoutes: 5, verifiedModuleHashes: releaseModules.size, missingAssetStatus: 404, protectedRoutes: protectedRoutes.length }));
  }

if (target === '--staged') {
  const frontend = path.resolve(directory, 'frontend');
  const { preview } = await import(pathToFileURL(path.join(frontend, 'node_modules/vite/dist/node/index.js')));
  for (const relative of ['frontend/dist', 'rollback-dist']) {
    const dist = path.resolve(directory, relative);
    const server = await preview({ root: frontend, configFile: path.join(frontend, 'vite.config.ts'), configLoader: 'native',
      build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0, strictPort: true } });
    try {
      await verify('http://127.0.0.1:' + server.httpServer.address().port, dist);
    } finally {
      await new Promise((resolve, reject) => {
        server.httpServer.close((error) => error ? reject(error) : resolve());
        server.httpServer.closeAllConnections();
      });
    }
  }
} else {
  await verify(target, directory);
}
