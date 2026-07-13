const path = require('node:path');
const os = require('node:os');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const cors = require('cors');
const { applySecurityHeaders } = require('./middleware/securityHeaders');
const { csrfProtection } = require('./middleware/csrf');
const {
    resolveProductionMode,
    validateSecurityAlertConfig,
} = require('./lib/securityAlertConfig');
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

    const runTick = async () => {
        if (running) return;
        running = true;
        try {
            const result = await orgRoutes.processDueIntegrationDeliveryQueues({
                mode,
                organizationLimit,
                perOrganizationLimit,
                includeFuture: false,
                leaseOwnerId,
                leaseTtlSeconds,
            });
            if ((result?.processedOrganizations || 0) > 0 || (result?.failedOrganizations || 0) > 0) {
                console.log(
                    `[org-integration-worker] scanned=${result.scannedOrganizations} eligible=${result.eligibleOrganizations} processedOrgs=${result.processedOrganizations} processedEntries=${result.processedEntries} leaseSkipped=${result.leaseSkipped} failedOrgs=${result.failedOrganizations}`
                );
            }
        } catch (error) {
            console.error('[org-integration-worker] tick failed', error?.message || error);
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
    const enabled = parseBooleanEnv(process.env.ORG_ROTATION_WORKER_ENABLED, true);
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

    const runTick = async () => {
        if (running) return;
        running = true;
        try {
            const result = await orgRoutes.processDueVaultRotationJobs({
                mode,
                workerId,
                organizationLimit,
                perOrganizationVaultLimit,
                batchSize,
                autoCommitWhenComplete,
                includeExpired,
                includeArchivedVaults,
                processingDelayMs,
            });
            if ((result?.processedOrganizations || 0) > 0 || (result?.failedOrganizations || 0) > 0) {
                console.log(
                    `[org-rotation-worker] scanned=${result.scannedOrganizations} eligible=${result.eligibleOrganizations} processedOrgs=${result.processedOrganizations} processedJobs=${result.processedJobs} processedItems=${result.processedItemCount} autoCommitted=${result.autoCommittedJobs} failedOrgs=${result.failedOrganizations}`
                );
            }
        } catch (error) {
            console.error('[org-rotation-worker] tick failed', error?.message || error);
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

function enforceProductionSecurityAlertConfig() {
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

    if (configuredOrigins.some((origin) => !/^https:\/\/[^/]+/i.test(origin))) {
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
}

function createApp() {
    const app = express();


    const configuredOrigins = String(process.env.APP_ORIGINS || '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    const defaultOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://[::1]:5173'];
    const allowedOrigins = new Set(configuredOrigins.length > 0 ? configuredOrigins : defaultOrigins);

    const corsOptions = {
        credentials: true,
        origin(origin, callback) {
            if (!origin) return callback(null, true);
            if (allowedOrigins.has(origin)) return callback(null, true);
            return callback(new Error('CORS origin denied'));
        },
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: [
            'Content-Type',
            'X-CSRF-Token',
            'X-Device-Id',
            'X-Device-Assertion-Challenge-Id',
            'X-Device-Assertion-Signature',
        ],
    };

    app.use(cors(corsOptions));
    app.use(applySecurityHeaders);
    app.use(express.json({ limit: '1mb' }));
    app.use(csrfProtection);

    app.use('/api/auth', authRoutes);
    app.use('/api/vault', vaultRoutes);
    app.use('/api/breach', breachRoutes);
    app.use('/api/pwned', pwnedRoutes);
    app.use('/api/activity', activityRoutes);
    app.use('/api/devices', devicesRoutes);
    app.use('/api/preferences', preferencesRoutes);
    app.use('/api/billing', billingRoutes);
    app.use('/api/share', shareRoutes);
    app.use('/api/emergency-access', emergencyAccessRoutes);
    app.use('/api/notifications', notificationsRoutes);
    app.use('/api/orgs', orgRoutes);
    app.use('/api/admin', adminRoutes);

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

    return app;
}

function startServer(port = process.env.PORT || 5000, host = process.env.HOST || '0.0.0.0') {
    enforceProductionSecurityAlertConfig();
    const app = createApp();
    const integrationWorker = startOrgIntegrationQueueWorker();
    const rotationWorker = startOrgRotationWorker();
    const server = app.listen(port, host, () => {
        console.log(`Server running on http://${host}:${port}`);
    });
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
    return server;
}

if (require.main === module) {
    startServer();
}

module.exports = {
    createApp,
    startServer
};


