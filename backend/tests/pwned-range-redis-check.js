const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const net = require('node:net');
const { setTimeout: sleep } = require('node:timers/promises');
const express = require('express');
const { createClient } = require('@redis/client');
const { redisConnectionUrl } = require('../lib/pwnedRangeRedisCache');

const fixtureUrl = new URL(process.env.ZEROKEY_TEST_REDIS_URL);
if (fixtureUrl.protocol !== 'redis:' || fixtureUrl.hostname !== '127.0.0.1' || Number(fixtureUrl.port) <= 49151
    || !fixtureUrl.password || fixtureUrl.search || fixtureUrl.hash) {
    throw new Error('Use a password-protected disposable Redis server on an ephemeral IPv4 loopback port.');
}

const hash = randomBytes(20).toString('hex').toUpperCase();
const prefix = hash.slice(0, 5);
const suffix = hash.slice(5);
const key = 'zerokey:pwned-range:v1:' + prefix;
const originalFetch = global.fetch;
let upstreamCalls = 0;
let upstreamFailures = 0;
let providerStatus = 503;

async function withRouter(url, use) {
    process.env.REDIS_URL = url;
    process.env.NODE_ENV = 'test';
    const routerPath = require.resolve('../routes/pwned');
    delete require.cache[routerPath];
    const router = require(routerPath);
    const app = express();
    app.use(express.json());
    app.use('/api/pwned', router);
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const post = body => originalFetch('http://127.0.0.1:' + server.address().port + '/api/pwned/public-check', {
            method: 'POST', headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body), signal: AbortSignal.timeout(3000),
        });
        await use(async ({ unavailable = false } = {}) => {
            const response = await post({ prefix });
            assert.equal(response.status, 200);
            const value = await response.json();
            assert.equal(value.unavailable, unavailable);
            assert.deepEqual(value.entries, unavailable ? undefined : [[suffix, 12]]);
            assert.equal(value.sha1Hash, undefined);
            return value;
        }, post);
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
        router.closeCache();
    }
}

async function main() {
    assert.equal(redisConnectionUrl('', 'test'), null);
    assert.throws(() => redisConnectionUrl('redis://cache.example.test/0', 'test'), /requires TLS/);
    assert.throws(() => redisConnectionUrl('redis://127.0.0.1:6379', ' Production '), /requires TLS/);
    assert.equal(redisConnectionUrl('rediss://cache.example.test/0', 'production').protocol, 'rediss:');

    process.env.DATABASE_URL = 'file::memory:';
    global.fetch = async (url) => {
        assert.equal(url, 'https://api.pwnedpasswords.com/range/' + prefix);
        upstreamCalls++;
        await sleep(20);
        if (upstreamFailures > 0) {
            upstreamFailures--;
            return new Response('Synthetic provider unavailable', { status: providerStatus });
        }
        return new Response(suffix + ':12\r\n', { status: 200 });
    };
    const redis = createClient({ url: fixtureUrl.toString(), RESP: 2, disableClientInfo: true, socket: { reconnectStrategy: false } });
    redis.on('error', () => {});
    await redis.connect();
    try {
        await withRouter(fixtureUrl.toString(), async (request) => {
            await Promise.all(Array.from({ length: 32 }, request));
            assert.equal(upstreamCalls, 1);
        });
        process.env.PWNED_PUBLIC_MAX_ATTEMPTS = '3';
        await withRouter(fixtureUrl.toString(), async (request, post) => {
            for (const payload of [{ sha1Hash: hash }, { prefix, password: 'synthetic invalid field' }]) {
                const response = await post(payload);
                assert.equal(response.status, 400);
                const body = await response.text();
                assert.equal(body.includes(hash) || body.includes('synthetic invalid field'), false);
            }
            await request();
            const response = await post({ prefix });
            assert.equal(response.status, 429);
            assert.ok(Number(response.headers.get('Retry-After')) > 0);
            await response.body?.cancel();
        });
        delete process.env.PWNED_PUBLIC_MAX_ATTEMPTS;
        const cached = await redis.get(key);
        assert.equal(typeof cached, 'string');
        assert.equal(cached.includes(hash), false);
        assert.equal(JSON.parse(cached).body, suffix + ':12\r\n');
        const ttl = await redis.pTTL(key);
        assert.ok(ttl > 0 && ttl <= 600000);

        await withRouter(fixtureUrl.toString(), async (request) => {
            assert.equal((await request()).source, 'cache');
            assert.equal(upstreamCalls, 1);
        });

        await redis.set(key, 'malformed json', { PX: 1000 });
        await withRouter(fixtureUrl.toString(), async (request) => {
            assert.equal((await request()).source, 'hibp');
            assert.equal(upstreamCalls, 2);
        });

        const unavailable = net.createServer();
        unavailable.listen(0, '127.0.0.1');
        await once(unavailable, 'listening');
        const missingPort = unavailable.address().port;
        await new Promise((resolve) => unavailable.close(resolve));
        await withRouter('redis://127.0.0.1:' + missingPort, async (request) => {
            assert.equal((await request()).source, 'hibp');
            assert.equal(upstreamCalls, 3);
        });

        // A fresh router cannot use its previous in-memory range. Expire an
        // otherwise valid Redis entry and require the provider to be consulted.
        await redis.set(key, cached, { PX: 40 });
        await sleep(80);
        assert.equal(await redis.get(key), null);
        await withRouter(fixtureUrl.toString(), async (request) => {
            upstreamFailures = 1;
            assert.equal((await request()).source, 'hibp');
            assert.equal(upstreamCalls, 5);
        });

        await redis.del(key);
        await withRouter(fixtureUrl.toString(), async (request) => {
            upstreamFailures = 2;
            assert.equal((await request({ unavailable: true })).source, 'unavailable');
            assert.equal(upstreamCalls, 7);
            assert.equal(await redis.get(key), null);
            providerStatus = 429;
            upstreamFailures = 1;
            assert.equal((await request({ unavailable: true })).source, 'unavailable');
            assert.equal(upstreamCalls, 8);
            assert.equal((await request()).source, 'hibp');
            assert.equal(upstreamCalls, 9);
        });
        console.log('PASS Redis cross-router reuse, 32-way coalescing, expiry, corrupt entry and outage fallback. Transient retry is bounded and provider rate limits are respected.');
    } finally {
        await redis.del(key);
        redis.destroy();
        global.fetch = originalFetch;
        await require('../prisma/client').$disconnect();
    }
}

main().catch(error => {
    console.error('Redis range cache check failed: ' + error.message);
    process.exitCode = 1;
});
