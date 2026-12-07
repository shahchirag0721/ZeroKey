const { logFailure, production } = require('./lib/secretSecurity');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
if (require.main === module && process.env.NODE_ENV !== 'test' && !production()) {
    require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
}
const express = require('express');
const cors = require('cors');
const { applySecurityHeaders } = require('./middleware/securityHeaders');
const { csrfProtection } = require('./middleware/csrf');
const {
    resolveProductionMode,
    validateSecurityAlertConfig,
} = require('./lib/securityAlertConfig');
const { validateProductionSecurityConfig } = require('./lib/productionSecurityConfig');
const { ensureArgon2ProviderReady } = require('./lib/argon2Provider');
const authRoutes = require('./routes/auth');
const vaultRoutes = require('./routes/vault');
const breachRoutes = require('./routes/breach');
const pwnedRoutes = require('./routes/pwned');
const activityRoutes = require('./routes/activity');
const devicesRoutes = require('./routes/devices');
const preferencesRoutes = require('./routes/preferences');
const billingRoutes = require('./routes/billing');
const shareRoutes = require('./routes/share');
const emergencyAccessRoutes = require('./routes/emergency-access');
const notificationsRoutes = require('./routes/notifications');
const orgRoutes = require('./routes/orgs');
const adminRoutes = require('./routes/admin');
const { AttemptLimiter, buildAttemptKey, toPositiveInt } = require('./lib/attemptLimiter');
const { getAuthThrottle } = require('./lib/authThrottle');
const { usesPostgresql } = require('./prisma/storeSql');
const { getClientIp, isTrustedProxyEnabled } = require('./lib/security');
const auth = require('./middleware/auth');
const { assertApiRoutePolicy } = require('./lib/apiRoutePolicy');

const apiRouters = [
    ['/api/auth', authRoutes],
    ['/api/vault', vaultRoutes],
    ['/api/breach', breachRoutes],
    ['/api/pwned', pwnedRoutes],
    ['/api/activity', activityRoutes],
    ['/api/devices', devicesRoutes],
    ['/api/preferences', preferencesRoutes],
    ['/api/billing', billingRoutes],
    ['/api/share', shareRoutes],
    ['/api/emergency-access', emergencyAccessRoutes],
    ['/api/notifications', notificationsRoutes],
    ['/api/orgs', orgRoutes],
    ['/api/admin', adminRoutes],
];

function parseBooleanEnv(value, fallback) {
    if (typeof value === 'string') {
        const safe = value.trim().toLowerCase();
        if (safe === 'true' || safe === '1' || safe === 'yes' || safe === 'on') return true;
        if (safe === 'false' || safe === '0' || safe === 'no' || safe === 'off') return false;
    }
    if (typeof value === 'boolean') return value;
    return fallback;
}

function parseIntEnv(value, fallback, min, max) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function startOrgIntegrationQueueWorker() {
    if (typeof orgRoutes.processDueIntegrationDeliveryQueues !== 'function') {
        return null;
    }
    const enabled = parseBooleanEnv(process.env.ORG_INTEGRATION_QUEUE_WORKER_ENABLED, true);
    if (!enabled) {
        return null;
    }
    const intervalMs = parseIntEnv(process.env.ORG_INTEGRATION_QUEUE_WORKER_INTERVAL_MS, 30000, 5000, 600000);
    const organizationLimit = parseIntEnv(process.env.ORG_INTEGRATION_QUEUE_WORKER_ORG_LIMIT, 25, 1, 250);
    const perOrganizationLimit = parseIntEnv(
        process.env.ORG_INTEGRATION_QUEUE_WORKER_PER_ORG_LIMIT,
        10,
        1,
        50
    );
    const mode = String(process.env.ORG_INTEGRATION_QUEUE_WORKER_MODE || 'live').trim().toLowerCase() === 'simulate'
        ? 'simulate'
        : 'live';
    const fallbackLeaseOwnerId = `org_worker_${os.hostname()}_${process.pid}`;
    const leaseOwnerId = String(process.env.ORG_INTEGRATION_QUEUE_WORKER_OWNER_ID || fallbackLeaseOwnerId)
        .trim()
        .slice(0, 120) || fallbackLeaseOwnerId.slice(0, 120);
    const leaseTtlSeconds = parseIntEnv(
        process.env.ORG_INTEGRATION_QUEUE_WORKER_LEASE_TTL_SECONDS,
        180,
        30,
        3600
    );
    let timer = null;
    let running = false;
    let organizationAfterId = null;

    const runTick = async () => {
        if (running) return;
        running = true;
        try {
            const result = await orgRoutes.processDueIntegrationDeliveryQueues({
                mode,
                organizationAfterId,
                organizationLimit,
                perOrganizationLimit,
                includeFuture: false,
                leaseOwnerId,
                leaseTtlSeconds,
            });
            organizationAfterId = result?.nextOrganizationAfterId ?? null;
            if ((result?.processedOrganizations || 0) > 0 || (result?.failedOrganizations || 0) > 0) {
                console.log(
                    `[org-integration-worker] scanned=${result.scannedOrganizations} eligible=${result.eligibleOrganizations} processedOrgs=${result.processedOrganizations} processedEntries=${result.processedEntries} leaseSkipped=${result.leaseSkipped} failedOrgs=${result.failedOrganizations}`
                );
            }
        } catch (error) {
            logFailure('Organization integration worker');
        } finally {
            running = false;
        }
    };

    timer = setInterval(() => {
        void runTick();
    }, intervalMs);
    if (typeof timer.unref === 'function') {
        timer.unref();
    }
    void runTick();

    return {
        stop() {
            if (!timer) return;
            clearInterval(timer);
            timer = null;
        },
    };
}

function startOrgRotationWorker() {
    if (typeof orgRoutes.processDueVaultRotationJobs !== 'function') {
        return null;
    }
    const enabled = parseBooleanEnv(
        process.env.ORG_ROTATION_IN_PROCESS_WORKER_ENABLED,
        !resolveProductionMode(process.env) && parseBooleanEnv(process.env.ORG_ROTATION_WORKER_ENABLED, true)
    );
    if (!enabled) {
        return null;
    }
    const intervalMs = parseIntEnv(process.env.ORG_ROTATION_WORKER_INTERVAL_MS, 45000, 5000, 600000);
    const organizationLimit = parseIntEnv(process.env.ORG_ROTATION_WORKER_ORG_LIMIT, 25, 1, 250);
    const perOrganizationVaultLimit = parseIntEnv(
        process.env.ORG_ROTATION_WORKER_PER_ORG_VAULT_LIMIT,
        10,
        1,
        500
    );
    const batchSize = parseIntEnv(process.env.ORG_ROTATION_WORKER_BATCH_SIZE, 250, 1, 5000);
    const mode = String(process.env.ORG_ROTATION_WORKER_MODE || 'live').trim().toLowerCase() === 'simulate'
        ? 'simulate'
        : 'live';
    const fallbackWorkerId = `org_rotation_worker_${os.hostname()}_${process.pid}`;
    const workerId = String(process.env.ORG_ROTATION_WORKER_ID || fallbackWorkerId).trim().slice(0, 120) || fallbackWorkerId.slice(0, 120);
    const autoCommitWhenComplete = parseBooleanEnv(process.env.ORG_ROTATION_WORKER_AUTOCOMMIT, true);
    const includeExpired = parseBooleanEnv(process.env.ORG_ROTATION_WORKER_INCLUDE_EXPIRED, false);
    const includeArchivedVaults = parseBooleanEnv(process.env.ORG_ROTATION_WORKER_INCLUDE_ARCHIVED, false);
    const processingDelayMs = parseIntEnv(process.env.ORG_ROTATION_WORKER_PROCESSING_DELAY_MS, 0, 0, 30000);
    let timer = null;
    let running = false;
    let organizationAfterId = null;

    const runTick = async () => {
        if (running) return;
        running = true;
        try {
            const result = await orgRoutes.processDueVaultRotationJobs({
                mode,
                workerId,
                organizationAfterId,
                organizationLimit,
                perOrganizationVaultLimit,
                batchSize,
                autoCommitWhenComplete,
                includeExpired,
                includeArchivedVaults,
                processingDelayMs,
            });
            organizationAfterId = result?.nextOrganizationAfterId ?? null;
            if ((result?.processedOrganizations || 0) > 0 || (result?.failedOrganizations || 0) > 0) {
                console.log(
                    `[org-rotation-worker] scanned=${result.scannedOrganizations} eligible=${result.eligibleOrganizations} processedOrgs=${result.processedOrganizations} processedJobs=${result.processedJobs} processedItems=${result.processedItemCount} autoCommitted=${result.autoCommittedJobs} failedOrgs=${result.failedOrganizations}`
                );
            }
        } catch (error) {
            logFailure('Organization rotation worker');
        } finally {
            running = false;
        }
    };

    timer = setInterval(() => {
        void runTick();
    }, intervalMs);
    if (typeof timer.unref === 'function') {
        timer.unref();
    }
    void runTick();

    return {
        stop() {
            if (!timer) return;
            clearInterval(timer);
            timer = null;
        },
    };
}

function enforceProductionSecurityConfig() {
    const isProduction = resolveProductionMode(process.env);
    if (!isProduction) return;

    const configuredOrigins = String(process.env.APP_ORIGINS || '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);

    if (configuredOrigins.length === 0) {
        throw new Error('Production CORS config invalid: APP_ORIGINS must be set.');
    }

    if (configuredOrigins.some((origin) => origin === '*')) {
        throw new Error('Production CORS config invalid: wildcard origins are not allowed.');
    }

    if (configuredOrigins.some(origin => {
        try {
            const url = new URL(origin);
            return url.protocol !== 'https:' || url.origin !== origin;
        } catch {
            return true;
        }
    })) {
        throw new Error('Production CORS config invalid: APP_ORIGINS entries must be HTTPS origins.');
    }

    const validation = validateSecurityAlertConfig({
        env: process.env,
        productionMode: true,
    });

    if (!validation.valid) {
        const detail = validation.failures.join(' ');
        throw new Error(`Production security alert config invalid: ${detail}`);
    }

    const runtimeValidation = validateProductionSecurityConfig({
        env: process.env,
        productionMode: true,
    });

    if (!runtimeValidation.valid) {
        const detail = runtimeValidation.failures.join(' ');
        throw new Error(`Production security config invalid: ${detail}`);
    }
}

function buildCorsError(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function assignRequestId(req, res, next) {
    const incoming = String(req.headers['x-request-id'] || '').trim();
    const requestId = /^[A-Za-z0-9._:-]{1,128}$/.test(incoming)
        ? incoming
        : crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    return next();
}

const GLOBAL_RATE_LIMIT_MAX_ATTEMPTS = toPositiveInt(process.env.GLOBAL_RATE_LIMIT_MAX_ATTEMPTS, 600);
const GLOBAL_RATE_LIMIT_WINDOW_MS = toPositiveInt(process.env.GLOBAL_RATE_LIMIT_WINDOW_MS, 60 * 1000);
const globalRequestLimiter = new AttemptLimiter({
    maxAttempts: GLOBAL_RATE_LIMIT_MAX_ATTEMPTS,
    blockWindowMs: GLOBAL_RATE_LIMIT_WINDOW_MS,
    forgetAfterMs: 4 * GLOBAL_RATE_LIMIT_WINDOW_MS,
    maxEntries: toPositiveInt(process.env.GLOBAL_RATE_LIMIT_MAX_ENTRIES, 50000),
});

function globalRateLimit(req, res, next) {
    if (req.path === '/') return next();
    const attemptKey = buildAttemptKey('global_request', getClientIp(req));
    const state = globalRequestLimiter.check(attemptKey);
    if (state.blocked) {
        const retryAfterSeconds = Math.max(1, Math.ceil(state.retryAfterMs / 1000));
        res.setHeader('Retry-After', String(retryAfterSeconds));
        return res.status(429).json({
            error: `Too many requests. Try again in ${retryAfterSeconds} seconds.`,
            retryAfterSeconds,
        });
    }
    globalRequestLimiter.fail(attemptKey);
    return next();
}

function createApp() {
    const app = express();
    app.disable('x-powered-by');
    if (isTrustedProxyEnabled()) {
        app.set('trust proxy', 1);
    }

    const configuredOrigins = String(process.env.APP_ORIGINS || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    const defaultOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://[::1]:5173'];
    const allowedOrigins = new Set(configuredOrigins.length > 0 ? configuredOrigins : defaultOrigins);

    const corsOptions = {
        credentials: true,
        origin(origin, callback) {
            // Loopback requests and signed webhooks go through their existing route protections.
            if (origin === undefined) return callback(null, false);
            if (allowedOrigins.has(origin)) return callback(null, true);
            return callback(buildCorsError('CORS origin denied', 'CORS_ORIGIN_DENIED'));
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: [
            'Content-Type',
            'X-CSRF-Token',
            'X-Device-Id',
            'X-Device-Assertion-Challenge-Id',
            'X-Device-Assertion-Signature',
            'X-Admin-Approval-Id',
            'X-Dual-Control-Approval-Id',
        ],
    };

    app.use(assignRequestId);
    app.use(applySecurityHeaders);
    app.use((_req, res, next) => {
        res.vary('Origin');
        next();
    });
    app.use(cors(corsOptions));
    app.use(globalRateLimit);
    const json = express.json({
        limit: '1mb',
        inflate: false,
        verify(req, _res, body) {
            if (req.method === 'POST' && /^\/api\/billing\/webhooks\/provider\/?$/i.test(req.path)) {
                req.rawBody = body;
            }
        },
    });
    app.use(json);
    app.use(csrfProtection);

    for (const [prefix, router] of apiRouters) app.use(prefix, router);

    // Handle malformed JSON payloads gracefully (avoid noisy stack traces for bad client bodies).
    app.use((error, req, res, next) => {
        if (error && error instanceof SyntaxError && 'body' in error) {
            return res.status(400).json({ error: 'Invalid JSON payload.' });
        }
        return next(error);
    });

    app.get('/', (req, res) => {
        res.send('ZeroKey API is running');
    });

    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        if (error?.code === 'CORS_ORIGIN_DENIED') {
            return res.status(403).json({ error: 'CORS origin denied.' });
        }
        if (error?.type === 'entity.too.large') {
            return res.status(413).json({ error: 'Request payload too large.' });
        }
        const status = Number(error?.status ?? error?.statusCode);
        if (Number.isInteger(status) && status >= 400 && status < 500) {
            return res.status(status).json({ error: 'Request could not be processed.' });
        }
        logFailure('Unhandled HTTP request');
        return res.status(500).json({ error: 'Server error.' });
    });

    assertApiRoutePolicy(app, apiRouters, { auth, csrf: csrfProtection, headers: applySecurityHeaders, json });
    return app;
}

function registerGracefulShutdown(server, workers = []) {
    let shuttingDown = false;
    const shutdown = (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`[server] ${signal} received; shutting down gracefully.`);
        for (const worker of workers) {
            if (worker && typeof worker.stop === 'function') {
                worker.stop();
            }
        }
        const forceExit = setTimeout(() => {
            console.error('[server] graceful shutdown timed out.');
            process.exit(1);
        }, 10000);
        if (typeof forceExit.unref === 'function') {
            forceExit.unref();
        }
        server.close(() => {
            clearTimeout(forceExit);
            process.exit(0);
        });
    };
    process.once('SIGINT', () => shutdown('SIGINT'));
    process.once('SIGTERM', () => shutdown('SIGTERM'));
}

async function startServer(port = process.env.PORT || 5000, host = process.env.HOST || '0.0.0.0') {
    enforceProductionSecurityConfig();
    ensureArgon2ProviderReady();
    getAuthThrottle();
    if (usesPostgresql()) {
        const prisma = require('./prisma/client');
        if (resolveProductionMode(process.env) || process.env.ACCOUNT_IDENTITY_PEPPER?.trim()) {
            await require('./lib/accountIdentityRegistry').assertAccountIdentityRegistryReady(prisma, { runtimeRole: true });
        }
        await prisma.$queryRaw`SELECT bucket FROM public.auth_attempts LIMIT 0`;
        await prisma.$queryRaw`SELECT id FROM public."User" LIMIT 0`;
        await prisma.$queryRaw`SELECT "paymentMethodsJson" FROM public."AdminBillingSubscription" LIMIT 0`;
        await prisma.$queryRaw`SELECT "rootGeneration", "masterWrapProfile", "recoveryWrapProfile" FROM public."UserKdfMaterial" LIMIT 0`;
    }
    const app = createApp();
    const integrationWorker = startOrgIntegrationQueueWorker();
    const rotationWorker = startOrgRotationWorker();
    const server = app.listen(port, host, () => {
        console.log(`Server running on http://${host}:${port}`);
    });
    server.on('close', pwnedRoutes.closeCache);
    if (
        (integrationWorker && typeof integrationWorker.stop === 'function')
        || (rotationWorker && typeof rotationWorker.stop === 'function')
    ) {
        server.on('close', () => {
            if (integrationWorker && typeof integrationWorker.stop === 'function') {
                integrationWorker.stop();
            }
            if (rotationWorker && typeof rotationWorker.stop === 'function') {
                rotationWorker.stop();
            }
        });
    }
    registerGracefulShutdown(server, [integrationWorker, rotationWorker]);
    return server;
}

if (require.main === module) {
    startServer().catch(async () => {
        console.error('[server] Startup failed. Check database connectivity, migrations and server configuration.');
        await require('./prisma/client').$disconnect().catch(() => {});
        process.exitCode = 1;
    });
}

module.exports = {
    createApp,
    startServer
};


