import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import axios from 'axios';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/apiBase') {
    return { url: 'data:text/javascript,export const apiUrl = path => path;', shortCircuit: true };
  }
  if (!specifier.startsWith('@/')) return next(specifier, context);
  return next(new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href, context);
} });

const { storeAuthToken } = await import('../src/lib/authToken.ts');
const { fetchSecurityPreferencesFromServer, fetchSecuritySyncSnapshot, saveSecurityPreferencesToServer } =
  await import('../src/lib/securityPreferencesApi.ts');

const requests = [];
axios.defaults.adapter = config => new Promise((resolve) => {
  requests.push({
    method: config.method,
    body: config.data ? JSON.parse(config.data) : null,
    resolve: data => resolve({ config, data, headers: {}, status: 200, statusText: 'OK' }),
  });
});

const tick = () => new Promise(resolve => setImmediate(resolve));
const currentServer = { autoLock: true, autoLockMinutes: 15 };
const edited = { autoLock: false, autoLockMinutes: 1 };
storeAuthToken();

const staleRead = fetchSecurityPreferencesFromServer();
const staleSnapshot = fetchSecuritySyncSnapshot();
const save = saveSecurityPreferencesToServer(edited);
await tick();
assert.deepEqual(requests.map(request => request.method), ['get', 'get', 'put']);

requests[1].resolve({ preferences: currentServer, twoFactor: { enabled: true } });
const snapshot = await staleSnapshot;
assert.equal(snapshot.preferences, null);
assert.equal(snapshot.twoFactor.enabled, true);

requests[2].resolve({ preferences: edited });
assert.equal((await save).autoLock, false);
requests[0].resolve({ preferences: currentServer });
assert.equal(await staleRead, null);

const oldWrite = saveSecurityPreferencesToServer(currentServer);
await tick();
const newWrite = saveSecurityPreferencesToServer(edited);
await tick();
assert.equal(requests.length, 4, 'The newer PUT must wait for the older in-flight PUT.');
requests[3].resolve({ preferences: currentServer });
assert.equal(await oldWrite, null);
await tick();
assert.equal(requests[4].body.autoLock, false);
requests[4].resolve({ preferences: edited });
assert.equal((await newWrite).autoLock, false);

const previousAccountRead = fetchSecurityPreferencesFromServer();
storeAuthToken();
requests[5].resolve({ preferences: edited });
assert.equal(await previousAccountRead, null);
console.log('PASS: security preferences ignore stale reads across local edits and account changes, and serialize writes.');
