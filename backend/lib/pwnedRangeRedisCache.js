const { readFileSync } = require('node:fs');
const { createClient } = require('@redis/client');
const { setTimeout: wait } = require('node:timers/promises');

const KEY_PREFIX = 'zerokey:pwned-range:v1:';
const MAX_BODY_BYTES = 256 * 1024;
const CACHE_WAIT_MS = 80;

function redisConnectionUrl(value, nodeEnv) {
    if (!String(value || '').trim()) return null;
    const url = new URL(value);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    const development = String(nodeEnv || '').trim().toLowerCase() !== 'production';
    if (!url.hostname || url.search || url.hash || (url.pathname && !/^\/\d*$/.test(url.pathname))
        || !(url.protocol === 'rediss:'
        || (url.protocol === 'redis:' && loopback && development))) {
        throw new Error('REDIS_URL requires TLS except for local development.');
    }
    return url;
}

function createPwnedRangeRedisCache({ url, nodeEnv, ttlMs, caFile }) {
    let connectionUrl;
    let ca;
    try {
        connectionUrl = redisConnectionUrl(url, nodeEnv);
        if (connectionUrl?.protocol === 'rediss:' && String(caFile || '').trim()) {
            ca = readFileSync(String(caFile).trim());
        }
    } catch {
        connectionUrl = null;
        console.warn('[pwned-cache] Ignoring invalid Redis configuration.');
    }
    let client;
    let reportedUnavailable = false;

    async function readyClient() {
        if (!connectionUrl) return null;
        if (!client) {
            client = createClient({
                url: connectionUrl.toString(),
                RESP: 2,
                disableClientInfo: true,
                disableOfflineQueue: true,
                commandsQueueMaxLength: 128,
                commandOptions: { timeout: CACHE_WAIT_MS, rejectInFlight: true },
                socket: {
                    connectTimeout: 500,
                    reconnectStrategy: (attempt) => Math.min(500 * (attempt + 1), 10000),
                    ...(connectionUrl.protocol === 'rediss:' ? { tls: true, rejectUnauthorized: true, ca } : {}),
                },
            });
            client.on('error', () => {
                if (reportedUnavailable) return;
                reportedUnavailable = true;
                console.warn('[pwned-cache] Redis unavailable. Using the upstream lookup.');
            });
            client.on('ready', () => { reportedUnavailable = false; });
            await Promise.race([client.connect().catch(() => null), wait(CACHE_WAIT_MS, null, { ref: false })]);
        }
        return client?.isReady ? client : null;
    }

    async function get(prefix) {
        if (!/^[A-F0-9]{5}$/.test(prefix)) return null;
        try {
            const connection = await readyClient();
            if (!connection) return null;
            const value = await connection.get(KEY_PREFIX + prefix);
            if (!value || Buffer.byteLength(value) > MAX_BODY_BYTES + 128) return null;
            const entry = JSON.parse(value);
            if (typeof entry?.body !== 'string' || !Number.isSafeInteger(entry.expiresAt)) return null;
            const remaining = entry.expiresAt - Date.now();
            if (Buffer.byteLength(entry.body) > MAX_BODY_BYTES || remaining <= 0 || remaining > ttlMs) return null;
            return entry;
        } catch {
            return null;
        }
    }

    async function set(prefix, entry) {
        if (!/^[A-F0-9]{5}$/.test(prefix) || Buffer.byteLength(entry.body) > MAX_BODY_BYTES) return;
        try {
            const connection = await readyClient();
            const remaining = entry.expiresAt - Date.now();
            if (connection && remaining > 0 && remaining <= ttlMs) {
                const value = JSON.stringify(entry);
                if (Buffer.byteLength(value) <= MAX_BODY_BYTES + 128) {
                    await connection.set(KEY_PREFIX + prefix, value, { PX: remaining });
                }
            }
        } catch {
            // A cache outage does not prevent a fresh lookup from being returned.
        }
    }

    function close() {
        if (client?.isOpen) client.destroy();
        client = undefined;
    }

    return { get, set, close };
}

module.exports = { createPwnedRangeRedisCache, redisConnectionUrl, MAX_BODY_BYTES };
