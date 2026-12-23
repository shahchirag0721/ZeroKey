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
const { captureSecurityRead, fetchSecurityPreferencesFromServer, fetchSecuritySyncSnapshot, saveSecurityPreferencesToServer } =
  await import('../src/lib/securityPreferencesApi.ts');

const { captureNotificationRead, fetchNotificationPreferencesFromServer, saveNotificationPreferencesToServer } =
  await import('../src/lib/notificationsApi.ts');
const requests = [];
axios.defaults.adapter = config => new Promise((resolve) => {
  requests.push({
    method: config.method,
    url: config.url,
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
// Omitted fields must stay absent on the wire even when another edit is queued.
requests.length = 0;
const first = saveSecurityPreferencesToServer({ autoLock: false });
await tick();
assert.deepEqual(requests[0].body, { autoLock: false });
const queued = saveSecurityPreferencesToServer({ autoLockMinutes: 7 });
const newest = saveSecurityPreferencesToServer({ clipboardClear: false });
requests[0].resolve({ preferences: currentServer });
assert.equal(await first, null);
await tick();
assert.equal(requests.length, 2);
assert.deepEqual(requests[1].body, { autoLockMinutes: 7, clipboardClear: false });
requests[1].resolve({ preferences: requests[1].body });
assert.equal(await queued, null);
assert.equal((await newest).autoLockMinutes, 7);

requests.length = 0;
const stale = fetchNotificationPreferencesFromServer();
const optOut = saveNotificationPreferencesToServer({ shareActivity: false });
await tick();
assert.equal(requests[1].url, '/api/preferences/notifications');
assert.deepEqual(requests[1].body, { shareActivity: false });
const oldNotice = saveNotificationPreferencesToServer({ vaultActivity: true });
const currentNotice = saveNotificationPreferencesToServer({ deviceSessions: false, vaultActivity: false });
requests[0].resolve({ preferences: { shareActivity: true } });
assert.equal(await stale, null);
requests[1].resolve({ preferences: { shareActivity: false } });
assert.equal(await optOut, null);
await tick();
assert.equal(requests.length, 3);
assert.deepEqual(requests[2].body, { vaultActivity: false, deviceSessions: false });
requests[2].resolve({ preferences: requests[2].body });
assert.equal(await oldNotice, null);
assert.equal((await currentNotice).deviceSessions, false);

const abandoned = saveNotificationPreferencesToServer({ shareActivity: true });
const abandonedSecurity = saveSecurityPreferencesToServer({ autoLock: false });
storeAuthToken();
assert.deepEqual(await Promise.all([abandoned, abandonedSecurity]), [null, null]);
assert.equal(requests.length, 3);
// The page can still be waiting for unrelated requests after its GET finishes.
// A newer focus refresh must supersede that group without invalidating its own GET.
for (const [capture, fetchPreferences, field] of [
  [captureSecurityRead, fetchSecurityPreferencesFromServer, 'autoLock'],
  [captureNotificationRead, fetchNotificationPreferencesFromServer, 'shareActivity'],
]) {
  requests.length = 0;
  const earlier = capture();
  const slow = fetchPreferences();
  const latest = capture();
  const fast = fetchPreferences();
  requests[1].resolve({ preferences: { [field]: false } });
  assert.equal((await fast)[field], false);
  assert.equal(latest(), true);
  requests[0].resolve({ preferences: { [field]: true } });
  await slow;
  assert.equal(earlier(), false, 'A superseded settings refresh must not be applied');
  assert.equal(latest(), true);
}
console.log('PASS: scoped preference writes, session changes and reversed refresh completion.');
