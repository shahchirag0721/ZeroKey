import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { registerHooks } from 'node:module';
import axios from 'axios';

registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/apiBase') {
    return { url: 'data:text/javascript,export const apiUrl = path => path;', shortCircuit: true };
  }
  if (specifier === '@/lib/authToken') {
    return { url: 'data:text/javascript,export const getAuthToken = () => true;', shortCircuit: true };
  }
  if (!specifier.startsWith('@/')) return next(specifier, context);
  return next(new URL('../src/' + specifier.slice(2) + '.ts', import.meta.url).href, context);
} });

const { evaluateMasterPasswordPolicy, MASTER_PASSWORD_POLICY_TIMEOUT_MS } =
  await import('../src/lib/security/masterPasswordPolicy.ts');
const { sha1Hex, checkPasswordWithPwned, checkPasswordsBatch, clearPwnedPasswordRuntimeCache } =
  await import('../src/lib/pwnedPasswords.ts');
const passphrase = 'Synthetic driftwood thimble cobalt ' + randomBytes(16).toString('hex');
const digest = await sha1Hex(passphrase);
const prefix = digest.slice(0, 5);
const suffix = digest.slice(5);
let requests = 0;
axios.defaults.adapter = async config => {
  requests++;
  assert.ok(config.timeout > 14000 && config.timeout < MASTER_PASSWORD_POLICY_TIMEOUT_MS);
  const body = JSON.parse(config.data);
  assert.equal(config.data.includes(passphrase), false);
  assert.equal(config.data.includes(digest), false);
  const entries = [[suffix, 5], ['0'.repeat(35), 0]];
  let data;
  if (requests <= 2) {
    assert.equal(config.url, '/api/pwned/public-check');
    assert.deepEqual(body, { prefix });
    data = requests === 1 ? { unavailable: true } : { entries, unavailable: false };
  } else if (config.url === '/api/pwned/check') {
    assert.deepEqual(body, { prefix });
    data = { entries: [[suffix, 0]], unavailable: false };
  } else {
    assert.equal(config.url, '/api/pwned/batch');
    assert.deepEqual(body, { prefixes: [prefix, otherDigest.slice(0, 5)] });
    data = { ranges: { [prefix]: entries, [otherDigest.slice(0, 5)]: [[otherDigest.slice(5), 0]] }, unavailable: false };
  }
  return {
    config, data,
    headers: {}, status: 200, statusText: 'OK',
  };
};

const unavailable = await evaluateMasterPasswordPolicy(passphrase);
assert.equal(unavailable.ok, false);
assert.equal(unavailable.reason, 'breach_check_unavailable');
const found = await evaluateMasterPasswordPolicy(passphrase);
assert.equal(found.ok, false);
assert.equal(found.reason, 'breached');
assert.equal(found.breachedCount, 5);
assert.equal(requests, 2, 'A confirmed provider failure must not pin the next signup attempt');
clearPwnedPasswordRuntimeCache();
assert.deepEqual(await checkPasswordWithPwned(passphrase), { pwned: false, count: 0, unavailable: false, reason: 'none' });
const otherPassword = '  significant whitespace Ά ' + randomBytes(16).toString('hex') + ' ';
const otherDigest = await sha1Hex(otherPassword);
clearPwnedPasswordRuntimeCache();
const batch = await checkPasswordsBatch([passphrase, otherPassword, passphrase]);
assert.equal(batch.unavailable, false);
assert.equal(batch.countsByPassword[passphrase], 5);
assert.equal(batch.countsByPassword[otherPassword], 0);
assert.equal(requests, 4);
console.log('PASS: public, authenticated and batch lookups send only prefixes, match suffixes locally and ignore padding. Signup rejects unavailable and breached results.');
