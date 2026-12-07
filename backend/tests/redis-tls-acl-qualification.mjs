import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createClient } from '@redis/client';

const require = createRequire(import.meta.url);
const { createPwnedRangeRedisCache } = require('../lib/pwnedRangeRedisCache');
const { writeExclusiveSecretFile } = require('../lib/privateSecretFiles');
const host = '127.0.0.1';
const namespace = 'zerokey:pwned-range:v1:';
const capacityBytes = 4 * 1024 * 1024;
const checks = [];
let phase = 'Linux Redis and OpenSSL prerequisites';

function runOpenSSL(directory, args) {
    const result = spawnSync('openssl', args, { cwd: directory, stdio: 'ignore', timeout: 10_000 });
    assert.equal(result.status, 0, 'OpenSSL fixture generation failed.');
}

function generateCertificates(directory) {
    runOpenSSL(directory, [
        'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '1',
        '-subj', '/CN=ZeroKey qualification CA', '-keyout', 'ca.key', '-out', 'ca.pem',
        '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
    ]);
    runOpenSSL(directory, [
        'req', '-new', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-subj', '/CN=ZeroKey qualification Redis',
        '-keyout', 'redis.key', '-out', 'redis.csr',
    ]);
    writeExclusiveSecretFile(directory, 'redis.ext', [
        'basicConstraints=critical,CA:FALSE', 'keyUsage=critical,digitalSignature,keyEncipherment',
        'extendedKeyUsage=serverAuth', 'subjectAltName=IP:127.0.0.1', '',
    ].join('\n'));
    runOpenSSL(directory, [
        'x509', '-req', '-in', 'redis.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial',
        '-days', '1', '-sha256', '-extfile', 'redis.ext', '-out', 'redis.pem',
    ]);
}

async function reservePort() {
    const listener = createServer().listen(0, host);
    await once(listener, 'listening');
    const { port } = listener.address();
    await new Promise(resolve => listener.close(resolve));
    return port;
}

async function eventually(check, signal) {
    const end = performance.now() + 5_000;
    do {
        signal.throwIfAborted();
        if (await check()) return;
        await sleep(60, null, { signal });
    } while (performance.now() < end);
    assert.fail('Qualification condition timed out.');
}

function openClient(port, credentials, socketOptions) {
    const client = createClient({
        ...credentials, RESP: 2, disableClientInfo: true, disableOfflineQueue: true,
        commandOptions: { timeout: 1_000, rejectInFlight: true },
        socket: { host, port, tls: true, rejectUnauthorized: true, reconnectStrategy: false, connectTimeout: 600, ...socketOptions },
    });
    client.on('error', () => {});
    return client;
}

function destroy(client) {
    if (client?.isOpen) client.destroy();
}

async function stopServer(child) {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
    let terminated = false;
    const exited = new Promise(resolve => child.once('exit', () => { terminated = true; resolve(); }));
    child.kill('SIGTERM');
    await Promise.race([exited, sleep(2_000, null, { ref: false })]);
    if (!terminated) {
        child.kill('SIGKILL');
        await Promise.race([exited, sleep(1_000, null, { ref: false })]);
    }
    assert.ok(terminated, 'Disposable Redis process did not terminate.');
}

async function verifyOutageRoutes(url, caFile, signal) {
    process.env.REDIS_URL = url;
    process.env.REDIS_CA_FILE = caFile;
    process.env.DATABASE_URL = 'file::memory:';
    process.env.NODE_ENV = 'test';
    process.env.PWNED_PUBLIC_MAX_ATTEMPTS = '8';
    const express = require('express');
    const router = require('../routes/pwned');
    const app = express();
    app.use(express.json());
    app.use('/api/pwned', router);
    const previousFetch = globalThis.fetch;
    const suffix = 'A'.repeat(35);
    let providerCalls = 0;
    let provideRange = true;
    globalThis.fetch = async url => {
        assert.match(url, /^https:\/\/api\.pwnedpasswords\.com\/range\/(F1234|E1234)$/);
        providerCalls++;
        return provideRange ? new Response(`${suffix}:2\r\n`) : new Response(null, { status: 403 });
    };
    const server = app.listen(0, host);
    try {
        await once(server, 'listening');
        const request = (path, body) => previousFetch(`http://${host}:${server.address().port}/api/pwned/${path}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
            signal: AbortSignal.any([signal, AbortSignal.timeout(3_000)]),
        });
        assert.equal((await request('check', { prefix: 'F1234' })).status, 401);
        assert.equal((await request('batch', { prefixes: ['F1234'] })).status, 401);
        assert.equal(providerCalls, 0);
        const fallback = await request('public-check', { prefix: 'F1234' });
        assert.equal(fallback.status, 200);
        assert.deepEqual(await fallback.json(), { entries: [[suffix, 2]], unavailable: false, source: 'hibp' });
        provideRange = false;
        const unavailable = await request('public-check', { prefix: 'E1234' });
        assert.equal(unavailable.status, 200);
        assert.deepEqual(await unavailable.json(), { unavailable: true, source: 'unavailable' });
        assert.equal(providerCalls, 2);
    } finally {
        globalThis.fetch = previousFetch;
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        router.closeCache();
        await require('../prisma/client').$disconnect();
    }
}

async function main() {
    assert.equal(process.platform, 'linux');
    const versionCheck = spawnSync('redis-server', ['--version'], { encoding: 'utf8', timeout: 2_000 });
    const version = /\bv=(\d+)\.\d+\.\d+\b/.exec(versionCheck.stdout ?? '');
    assert.ok(versionCheck.status === 0 && Number(version?.[1]) >= 7, 'Redis 7+ with TLS support is required.');
    const directory = mkdtempSync(join(tmpdir(), 'zerokey-redis-qualification-'));
    let child, cache, client, observer;
    const cancellation = new AbortController();
    const { signal } = cancellation;
    const stopOnSignal = () => {
        cancellation.abort();
        child?.kill('SIGTERM');
    };
    process.once('SIGINT', stopOnSignal);
    process.once('SIGTERM', stopOnSignal);
    try {
        phase = 'disposable certificates and loopback server';
        generateCertificates(directory);
        const caFile = join(directory, 'ca.pem');
        const ca = readFileSync(caFile);
        const port = await reservePort();
        const makeCredentials = username => ({ username, password: randomBytes(32).toString('hex') });
        const service = makeCredentials('qualification-cache');
        const audit = makeCredentials('qualification-observer');
        const passwordHash = password => createHash('sha256').update(password).digest('hex');
        const rule = ({ username, password }, commands) => `user ${username} on #${passwordHash(password)} ~${namespace}* -@all ${commands}`;
        writeExclusiveSecretFile(directory, 'users.acl', [
            'user default off', rule(service, '+ping +get +set'), rule(audit, '+ping +get +pttl +info'), '',
        ].join('\n'));
        writeExclusiveSecretFile(directory, 'redis.conf', [
            `bind ${host}`, 'protected-mode yes', 'port 0', `tls-port ${port}`, 'tls-auth-clients no',
            'tls-cert-file redis.pem', 'tls-key-file redis.key', 'tls-ca-cert-file ca.pem',
            'aclfile users.acl', 'save ""', 'appendonly no', `maxmemory ${capacityBytes}`,
            'maxmemory-policy allkeys-lru', 'maxclients 16', 'databases 1', 'daemonize no', '',
        ].join('\n'));
        const launch = async () => {
            signal.throwIfAborted();
            child = spawn('redis-server', ['redis.conf'], { cwd: directory, stdio: 'ignore' });
            let unavailable = false;
            child.on('error', () => { unavailable = true; });
            await eventually(async () => {
                assert.ok(!unavailable && child.exitCode === null && child.signalCode === null);
                const probe = openClient(port, service, { ca });
                try {
                    await probe.connect();
                    return await probe.ping() === 'PONG';
                } catch {
                    return false;
                } finally {
                    destroy(probe);
                }
            }, signal);
        };
        await launch();

        phase = 'certificate and named ACL enforcement';
        const untrusted = openClient(port, service);
        const wrongName = openClient(port, service, { ca, servername: 'wrong-redis.example.test' });
        const unauthenticated = openClient(port, {}, { ca });
        const wrongPassword = openClient(port, { ...service, password: randomBytes(32).toString('hex') }, { ca });
        try {
            await assert.rejects(untrusted.connect(), error => [
                'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
            ].includes(error.code));
            await assert.rejects(wrongName.connect(), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
            await assert.rejects(wrongPassword.connect(), /WRONGPASS/);
            await unauthenticated.connect();
            await assert.rejects(unauthenticated.ping(), /NOAUTH/);
        } finally {
            for (const probe of [untrusted, wrongName, unauthenticated, wrongPassword]) destroy(probe);
        }
        client = openClient(port, service, { ca });
        observer = openClient(port, audit, { ca });
        await client.connect();
        await observer.connect();
        await assert.rejects(client.get('other:qualification'), /NOPERM/);
        await assert.rejects(client.set('other:qualification', 'synthetic'), /NOPERM/);
        await assert.rejects(client.info('memory'), /NOPERM/);
        await assert.rejects(observer.set(namespace + 'B1234', 'synthetic'), /NOPERM/);
        checks.push('verified TLS identity', 'untrusted certificate and wrong hostname rejection', 'named ACL authentication', 'command and namespace isolation');

        phase = 'application cache expiry, concurrency and eviction';
        const redisUrl = `rediss://${service.username}:${service.password}@${host}:${port}`;
        cache = createPwnedRangeRedisCache({ url: redisUrl, caFile, nodeEnv: 'production', ttlMs: 15_000 });
        const body = `${'C'.repeat(35)}:7\r\n`;
        const seed = async (prefix, ttl = 12_000) => {
            await eventually(async () => {
                await cache.set(prefix, { body, expiresAt: Date.now() + ttl });
                return (await cache.get(prefix))?.body === body;
            }, signal);
        };
        await seed('A1234', 1_000);
        assert.ok(await observer.pTTL(namespace + 'A1234') > 0);
        await eventually(async () => (await observer.get(namespace + 'A1234')) === null, signal);
        assert.equal(await cache.get('A1234'), null);
        const prefixes = Array.from({ length: 16 }, (_, i) => `B${i.toString(16).padStart(4, '0').toUpperCase()}`);
        await Promise.all(prefixes.map(prefix => cache.set(prefix, { body, expiresAt: Date.now() + 12_000 })));
        const results = await Promise.all(prefixes.map(prefix => cache.get(prefix)));
        assert.ok(results.every(entry => entry?.body === body));

        const evictionCount = async () => Number(/^evicted_keys:(\d+)\r?$/m.exec(await observer.info('stats'))?.[1]);
        const oldEvictions = await evictionCount();
        const boundedValue = 'x'.repeat(96 * 1024);
        for (let i = 0; i < 96 && await evictionCount() === oldEvictions; i++) {
            signal.throwIfAborted();
            await client.set(`${namespace}qualification-eviction-${i}`, boundedValue);
        }
        assert.ok(await evictionCount() > oldEvictions);
        const memory = await observer.info('memory');
        assert.equal(Number(/^maxmemory:(\d+)\r?$/m.exec(memory)?.[1]), capacityBytes);
        assert.match(memory, /^maxmemory_policy:allkeys-lru\r?$/m);
        checks.push('application cache hit and TTL expiry', 'sixteen concurrent application cache reads and writes', 'bounded Redis memory and observed eviction');

        phase = 'stopped-server and authentication behavior';
        await seed('C1234');
        destroy(client);
        destroy(observer);
        await stopServer(child);
        assert.equal(await cache.get('C1234'), null);
        await verifyOutageRoutes(redisUrl, caFile, signal);
        checks.push('stopped-server cache miss', 'stubbed provider fallback and unavailable response', 'authenticated routes reject missing session during outage');

        phase = 'restart and application reconnect';
        await launch();
        assert.equal(await cache.get('C1234'), null);
        await seed('D1234');
        checks.push('same application cache reconnects after a fresh nonpersistent Redis restart');
    } finally {
        cache?.close();
        destroy(client);
        destroy(observer);
        await stopServer(child);
        rmSync(directory, { recursive: true, force: true });
        process.removeListener('SIGINT', stopOnSignal);
        process.removeListener('SIGTERM', stopOnSignal);
    }
    console.log(JSON.stringify({ suite: 'disposable Redis TLS and ACL qualification', status: 'passed', redis: version[0].slice(2), checks }));
}

main().catch(() => {
    // Client and server errors can contain connection details. Only report the fixture phase.
    console.error(JSON.stringify({ suite: 'disposable Redis TLS and ACL qualification', status: 'failed', phase, checks }));
    process.exitCode = 1;
});
