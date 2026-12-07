const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { setTimeout: wait } = require('node:timers/promises');
const net = require('node:net');
const path = require('node:path');
const { createClient } = require('@redis/client');
const { createPwnedRangeRedisCache } = require('../lib/pwnedRangeRedisCache');
const { createPrivateDirectory, writeExclusiveSecretFile } = require('../lib/privateSecretFiles');
const { generateSecret } = require('../lib/secretSecurity');

function check(value, message) { if (!value) throw new Error(message); }

async function main() {
    const [binary, directory] = process.argv.slice(2);
    check(binary && directory, 'Supply a Redis executable and a new fixture directory.');
    const scratch = createPrivateDirectory(directory);
    const reservation = net.createServer().listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const { port } = reservation.address();
    await new Promise(resolve => reservation.close(resolve));
    const password = generateSecret();
    writeExclusiveSecretFile(scratch, 'redis.conf', [
        'bind 127.0.0.1', 'port ' + port, 'save ""', 'appendonly no', 'requirepass ' + password,
    ].join('\n') + '\n');
    const server = spawn(binary, [path.join(scratch, 'redis.conf')], { cwd: scratch, stdio: 'ignore', windowsHide: true });
    server.on('error', () => {});
    const url = 'redis://:' + encodeURIComponent(password) + '@127.0.0.1:' + port;
    const cache = createPwnedRangeRedisCache({ url, nodeEnv: 'test', ttlMs: 3000 });
    const wrongClient = createClient({
        url: 'redis://127.0.0.1:' + port, RESP: 2, disableClientInfo: true,
        socket: { reconnectStrategy: false, connectTimeout: 1000 },
    });
    wrongClient.on('error', () => {});
    try {
        let authenticated = false;
        const direct = createClient({ url, RESP: 2, disableClientInfo: true, socket: { reconnectStrategy: false } });
        direct.on('error', () => {});
        try {
            for (let attempt = 0; attempt < 20; attempt += 1) {
                try {
                    await direct.connect();
                    authenticated = await direct.ping() === 'PONG';
                    break;
                } catch {
                    await wait(100);
                }
            }
        } finally {
            if (direct.isOpen) direct.destroy();
        }
        check(authenticated, 'The authenticated fixture Redis instance did not answer.');
        let unauthenticatedAccepted = false;
        try {
            await wrongClient.connect();
            unauthenticatedAccepted = await wrongClient.ping() === 'PONG';
        } catch {
            // Authentication is required.
        }
        check(!unauthenticatedAccepted, 'Redis accepted an unauthenticated query.');
        const entry = { body: 'SYNTHETIC-PUBLIC-RANGE', expiresAt: Date.now() + 600 };
        await cache.set('12ABC', entry);
        check((await cache.get('12ABC'))?.body === entry.body, 'The application cache lookup did not use Redis.');
        await wait(650);
        check((await cache.get('12ABC')) === null, 'Redis cache entry did not expire.');

        const stopped = once(server, 'exit');
        server.kill();
        await stopped;
        check((await cache.get('12ABC')) === null, 'Cache outage did not produce a safe miss.');
        console.log('Disposable Redis authenticated connection, cache put/get, expiry, and stopped-server behavior passed.');
    } finally {
        cache.close();
        if (wrongClient.isOpen) wrongClient.destroy();
        if (server.exitCode === null && !server.killed && server.pid) {
            const stopped = once(server, 'exit');
            server.kill();
            await stopped;
        }
    }
}

main().catch(() => {
    console.error('Redis fixture verification did not finish.');
    process.exitCode = 1;
});
