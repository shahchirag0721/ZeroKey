const assert = require('node:assert/strict');
const { mkdtempSync } = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const Database = require('better-sqlite3');
const express = require('express');
const { createAuthThrottle } = require('../lib/authThrottle');

const directory = mkdtempSync(path.join(__dirname, '../runtime/auth-throttle-test-'));
const filename = path.join(directory, 'attempts.sqlite');
const policy = { key: require('node:crypto').randomBytes(32), maxAttempts: 2, baseMs: 100, maxMs: 400, forgetMs: 900 };

let db = new Database(filename);
let limiter = createAuthThrottle(db, policy);
const early = limiter.reserve('password', 'test-a', 1000);
assert.equal(early.retryAfterMs, 0);
assert.equal(limiter.reserve('password', 'test-a', 1001).retryAfterMs, 100);
early.success();
assert.equal(limiter.remaining('password', 'test-a', 1002), 99, 'late success cannot erase a newer attempt');
db.close();
db = new Database(filename);
limiter = createAuthThrottle(db, policy);
assert.equal(limiter.reserve('password', 'test-a', 1005).allowed, false, 'restart preserves cooldown');
assert.equal(limiter.reserve('recovery', 'test-a', 1005).allowed, true, 'recovery is independently available');
assert.equal(limiter.reserve('password', 'test-b', 1005).allowed, true, 'another account is unaffected');
assert.equal(limiter.reserve('password', 'test-a', 1101).retryAfterMs, 0);
assert.equal(limiter.reserve('password', 'test-a', 1102).retryAfterMs, 200);
assert.equal(limiter.reserve('password', 'test-a', 1302).retryAfterMs, 0);
assert.equal(limiter.reserve('password', 'test-a', 1303).retryAfterMs, 400);
assert.equal(limiter.reserve('password', 'test-a', 1703).retryAfterMs, 0);
const admitted = limiter.reserve('password', 'test-a', 1704);
assert.equal(admitted.retryAfterMs, 400, 'cooldown is bounded');
admitted.success();
assert.equal(limiter.remaining('password', 'test-a', 1705), 0, 'successful credentials reset the latest reservation');
limiter.reserve('password', 'test-expiry', 2000);
assert.equal(limiter.reserve('password', 'test-expiry', 2901).retryAfterMs, 0, 'inactive counters expire');
db.close();

process.env.DATABASE_URL = 'file:' + path.join(directory, 'unused.sqlite');
process.env.AUTH_ATTEMPT_DB_PATH = path.join(directory, 'route-attempts.sqlite');
process.env.AUTH_ATTEMPT_HASH_KEY = policy.key.toString('hex');
process.env.AUTH_MAX_FAILED_ATTEMPTS = '3';
process.env.AUTH_BLOCK_WINDOW_MS = '2000';
const app = express();
app.set('trust proxy', 1); // Isolated test proxy with explicit synthetic source addresses.
app.use(express.json());
app.use('/api/auth', require('../routes/auth'));

async function main() {
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const request = (route, email, source) => fetch('http://127.0.0.1:' + server.address().port + '/api/auth/' + route, {
            method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': source },
            body: JSON.stringify({ email, password: 'invalid test input' }),
        });
        const attempts = await Promise.all(Array.from({ length: 6 }, (_, index) => request('login', 'fixture@example.test', '192.0.2.' + (index + 1))));
        assert.equal(attempts.filter(response => response.status === 400).length, 3);
        assert.equal(attempts.filter(response => response.status === 429).length, 3);
        const limited = await request('prelogin', ' FIXTURE@example.test ', '198.51.100.1');
        assert.equal(limited.status, 429);
        assert.ok(Number(limited.headers.get('retry-after')) > 0);
        assert.ok((await limited.json()).retryAfterSeconds > 0);
        const other = await request('login', 'unrelated@example.test', '198.51.100.1');
        assert.equal(other.status, 400);
        console.log('PASS durable escalation, expiry, recovery isolation, concurrent HTTP admissions, account normalization, and Retry-After');
    } finally {
        await new Promise(resolve => server.close(resolve));
    }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
