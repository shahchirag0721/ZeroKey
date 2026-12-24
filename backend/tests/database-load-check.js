const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { parseArgs } = require('node:util');
const { performance } = require('node:perf_hooks');
const Database = require('better-sqlite3');

const backend = path.resolve(__dirname, '..');
const disk = path.join(backend, 'runtime');
const day = 86400000;
const categories = ['auth', 'vault', 'security', 'organization'];
const changeAction = 'vault_password_changed';

function boundedCount(value, fallback, max) {
    const count = value === undefined ? fallback : Number(value);
    if (!Number.isInteger(count) || count < 1 || count > max) throw new Error('Invalid load-check request count or concurrency.');
    return count;
}

function setupSqlite(directory, schemaPath) {
    const filename = path.join(directory, 'fixture.sqlite');
    process.env.DATABASE_URL = 'file:' + filename.replaceAll('\\', '/');
    const sqlFilename = schemaPath || path.join(directory, 'schema.sql');
    if (!schemaPath) {
        const prismaCli = path.join(path.dirname(require.resolve('prisma/package.json')), 'build/index.js');
        const result = spawnSync(process.execPath, [prismaCli, 'migrate', 'diff', '--from-empty',
            '--to-schema', 'prisma/schema.prisma', '--script', '--output', sqlFilename],
        { cwd: backend, stdio: 'inherit' });
        if (result.error) throw result.error;
        if (result.status !== 0) throw new Error('Could not generate isolated SQLite schema.');
    }
    const db = new Database(filename);
    try {
        db.exec(fs.readFileSync(sqlFilename, 'utf8'));
    } finally {
        db.close();
    }
}

function setupPostgres() {
    const target = new URL(process.env.ZEROKEY_LOAD_POSTGRES_URL);
    if (!['postgresql:', 'postgres:'].includes(target.protocol) || target.hostname !== '127.0.0.1'
        || Number(target.port) <= 49151 || !/^\/zerokey_perf_[a-z0-9_]+$/.test(target.pathname)
        || target.searchParams.has('host') || target.searchParams.has('port')) {
        throw new Error('PostgreSQL load testing requires a disposable zerokey_perf database on a private ephemeral loopback port.');
    }
    process.env.DATABASE_URL = target.toString();
}

function loadApp() {
    // Test runs use generated credentials and never read a project environment file.
    const dotenv = require('dotenv');
    const configure = dotenv.config;
    dotenv.config = () => ({ parsed: {} });
    try {
        return require('../server').createApp();
    } finally {
        dotenv.config = configure;
    }
}

async function createRows(model, rows) {
    const batchSize = 200;
    for (let start = 0; start < rows.length; start += batchSize) {
        await model.createMany({ data: rows.slice(start, start + batchSize) });
    }
}

async function seed(prisma) {
    const { createSessionToken, hashSessionToken, SESSION_COOKIE_NAME } = require('../lib/session');
    assert.equal(await prisma.user.count(), 0, 'Load-test database must be fresh and empty.');
    const users = [];
    const now = Date.now();
    for (let index = 0; index < 4; index++) {
        const userId = 'fixture-user-' + index;
        const deviceId = 'fixture-device-' + index;
        const user = await prisma.user.create({ data: {
            id: userId, emailLookupHash: userId, emailEncrypted: 'synthetic-envelope', passwordHash: 'fixture', recoveryHash: 'fixture',
        } });
        const device = await prisma.userDevice.create({ data: {
            userId: user.id, deviceId, deviceNumber: 1, label: 'Load fixture',
        } });
        const token = createSessionToken();
        await prisma.userSession.create({ data: {
            userId, deviceId: device.id, sessionTokenHash: hashSessionToken(token),
            csrfTokenHash: 'fixture-csrf', expiresAt: new Date(now + day),
        } });
        const events = Array.from({ length: index === 0 ? 30000 : 3500 + 1000 * index }, (_, row) => ({
            id: userId + '-activity-' + String(row).padStart(6, '0'),
            userId,
            action: row % 8 === 1 ? changeAction : 'fixture_event',
            category: categories[row % categories.length],
            status: row % 19 === 0 ? 'warning' : row % 31 === 0 ? 'failed' : 'success',
            createdAt: new Date(now - row * 1200 - (row % 5 === 4 ? 32 * day : 0)),
        }));
        const notifications = Array.from({ length: 1800 + index * 200 }, (_, row) => ({
            id: userId + '-notice-' + String(row).padStart(6, '0'),
            userId,
            category: row % 3 ? 'vault' : 'security',
            type: 'fixture_notification',
            title: 'Synthetic notification',
            message: 'Synthetic notification',
            isRead: row % 7 !== 0,
            createdAt: new Date(now - row * 1000),
        }));
        const vaultRows = Array.from({ length: 70 + index * 10 }, (_, row) => ({
            id: userId + '-vault-' + String(row).padStart(6, '0'),
            userId,
            siteEncrypted: 'fixture-site', siteNonce: 'fixture-nonce',
            usernameEncrypted: 'fixture-username', usernameNonce: 'fixture-nonce',
            passwordEncrypted: 'fixture-ciphertext', passwordNonce: 'fixture-nonce',
            deletedAt: row % 12 === 11 ? new Date(now) : null,
            createdAt: new Date(now - row * 1000),
        }));
        await createRows(prisma.activityEvent, events);
        await createRows(prisma.notification, notifications);
        await createRows(prisma.vaultPassword, vaultRows);

        const recent = events.filter(event => event.createdAt >= now - 30 * day);
        const isAlert = (event) => event.status === 'warning' || event.status === 'failed';
        const latest = (rows) => rows.slice().sort((left, right) => right.createdAt - left.createdAt);
        users.push({
            headers: { cookie: SESSION_COOKIE_NAME + '=' + token, 'x-device-id': deviceId },
            notifications: latest(notifications).slice(0, 24).map(row => row.id),
            unreadCount: notifications.filter(row => !row.isRead).length,
            events: latest(events).slice(0, 24).map(row => row.id),
            latestAlert: latest(recent.filter(isAlert))[0]?.id ?? null,
            stats: {
                totalEvents: recent.length,
                accessLogs: recent.filter(row => row.category === 'auth').length,
                vaultActions: recent.filter(row => row.category === 'vault').length,
                alertFlags: recent.filter(isAlert).length,
                passwordChanges: recent.filter(row => row.action === changeAction).length,
            },
            vault: latest(vaultRows.filter(row => row.deletedAt === null)).map(row => row.id),
        });
    }
    return users;
}

const endpoints = [
    { route: '/api/activity/summary', validate(body, user) {
        assert.deepEqual(body.stats, user.stats);
        assert.equal(body.latestAlert?.id ?? null, user.latestAlert);
    } },
    { route: '/api/activity?limit=24', validate(body, user) {
        assert.deepEqual(body.events.map(row => row.id), user.events);
    } },
    { route: '/api/notifications?status=all&limit=24', validate(body, user) {
        assert.deepEqual(body.notifications.map(row => row.id), user.notifications);
        assert.equal(body.unreadCount, user.unreadCount);
    } },
    { route: '/api/vault', validate(body, user) {
        assert.deepEqual(body.map(row => row.id), user.vault);
    } },
];

function percentile(samples, fraction) {
    const ordered = [...samples].sort((a, b) => a - b);
    return ordered.length ? Math.round(ordered[Math.ceil(ordered.length * fraction) - 1] * 100) / 100 : null;
}

async function run(app, users, requestCount, concurrency) {
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
        const origin = 'http://127.0.0.1:' + server.address().port;
        async function request(index) {
            const endpoint = endpoints[index % endpoints.length];
            const user = users[Math.floor(index / endpoints.length) % users.length];
            const start = performance.now();
            const response = await fetch(origin + endpoint.route, { headers: user.headers, signal: AbortSignal.timeout(10000) });
            if (response.status !== 200) {
                await response.text();
                throw new Error('HTTP ' + response.status);
            }
            endpoint.validate(await response.json(), user);
            return performance.now() - start;
        }
        for (let index = 0; index < endpoints.length * users.length; index++) await request(index);

        const results = new Map(endpoints.map(({ route }) => [route, { samples: [], errors: 0, firstError: null }]));
        let cursor = 0;
        const start = performance.now();
        await Promise.all(Array.from({ length: concurrency }, async () => {
            while (cursor < requestCount) {
                const index = cursor++;
                const metrics = results.get(endpoints[index % endpoints.length].route);
                try {
                    metrics.samples.push(await request(index));
                } catch (error) {
                    metrics.errors++;
                    metrics.firstError ??= error.name + ': ' + error.message.split('\n')[0];
                }
            }
        }));
        const seconds = (performance.now() - start) / 1000;
        const reports = Array.from(results, ([route, metrics]) => ({
            route, passed: metrics.samples.length, errors: metrics.errors,
            p50Ms: percentile(metrics.samples, .50), p95Ms: percentile(metrics.samples, .95),
            p99Ms: percentile(metrics.samples, .99), firstError: metrics.firstError,
        }));
        console.log(JSON.stringify({
            provider: process.env.DATABASE_URL.startsWith('file:') ? 'sqlite' : 'postgresql',
            requestCount, concurrency, durationSeconds: Number(seconds.toFixed(3)),
            requestsPerSecond: Number((requestCount / seconds).toFixed(1)), reports,
        }, null, 2));
        assert.equal(reports.reduce((sum, report) => sum + report.errors, 0), 0);
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
}

async function main() {
    const { values } = parseArgs({ options: {
        requests: { type: 'string' }, concurrency: { type: 'string' },
        'sqlite-schema': { type: 'string' }, postgresql: { type: 'boolean' },
        'sqlite-indexes': { type: 'string' },
    } });
    const requestCount = boundedCount(values.requests, 3000, 10000);
    const concurrency = boundedCount(values.concurrency, 24, 48);
    fs.mkdirSync(disk, { recursive: true });
    const directory = fs.mkdtempSync(path.join(disk, 'database-load-'));
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.GLOBAL_RATE_LIMIT_MAX_ATTEMPTS = String(requestCount + 100);
    process.env.AUTH_ATTEMPT_DB_PATH = path.join(directory, 'attempts.sqlite');
    process.env.REDIS_URL = '';
    process.env.TRUST_PROXY = 'false';
    let prisma;
    try {
        if (values.postgresql) {
            setupPostgres();
        } else {
            setupSqlite(directory, values['sqlite-schema']);
            if (values['sqlite-indexes']) {
                const db = new Database(path.join(directory, 'fixture.sqlite'), { fileMustExist: true });
                try {
                    db.exec(fs.readFileSync(values['sqlite-indexes'], 'utf8'));
                } finally {
                    db.close();
                }
            }
        }
        prisma = require('../prisma/client');
        const app = loadApp();
        const users = await seed(prisma);
        await prisma.$executeRaw`ANALYZE`;
        await run(app, users, requestCount, concurrency);
    } finally {
        await prisma?.$disconnect();
        // The directory is freshly created above under the fixed test-only runtime root.
        if (path.dirname(directory) === disk && path.basename(directory).startsWith('database-load-')) {
            fs.rmSync(directory, { force: true, recursive: true });
        }
    }
}

main().catch(error => {
    console.error('Database load check failed: ' + error.message);
    process.exitCode = 1;
});
