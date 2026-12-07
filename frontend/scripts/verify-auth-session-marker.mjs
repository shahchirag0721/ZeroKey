import assert from 'node:assert/strict';
import {
  clearAuthToken, getAuthSessionGeneration, getAuthToken, invalidateAuthSessionChecks, storeAuthToken,
} from '../src/lib/authToken.ts';

const document = { cookie: 'zk_csrf=rejected-cookie' };
globalThis.window = { document, localStorage: new Map(), sessionStorage: new Map() };

assert.equal(getAuthToken(), 'cookie-session', 'An existing session cookie is a startup hint.');
const rejectedGeneration = getAuthSessionGeneration();
clearAuthToken();
assert.ok(getAuthSessionGeneration() > rejectedGeneration, 'Old request checks must be invalidated.');
assert.equal(getAuthToken(), null, 'Refocus must not recover a rejected session from its stale CSRF cookie.');
assert.equal(getAuthToken(), null, 'Repeated focus must not re-enable it.');

document.cookie = 'zk_csrf=next-session';
assert.equal(getAuthToken(), 'cookie-session', 'A different cookie can be used as a new hint.');
const secondGeneration = getAuthSessionGeneration();
invalidateAuthSessionChecks();
assert.ok(getAuthSessionGeneration() > secondGeneration, 'A cross-tab account change must invalidate in-flight checks.');
storeAuthToken();
assert.ok(getAuthSessionGeneration() > secondGeneration + 1, 'Successful login starts a new generation.');

document.cookie = 'zk_csrf=malformed%';
clearAuthToken();
assert.equal(getAuthToken(), null, 'Malformed cookies must not crash or restore account state.');
console.log('PASS: stale-session cookies and old authentication requests cannot survive a session change.');
