const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const fs = require('node:fs/promises');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const orgRoutes = require('../routes/orgs');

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

function sanitizeText(value, maxLength = 2048) {
    return String(value || '').trim().slice(0, maxLength);
}

function toIsoDateOrEmpty(value) {
    const safe = String(value || '').trim();
    if (!safe) return '';
    const parsed = new Date(safe);
    if (Number.isNaN(parsed.getTime())) return '';
    return parsed.toISOString();
}

function toEpochSeconds(value) {
    const safe = String(value || '').trim();
    if (!safe) return 0;
    const parsed = Date.parse(safe);
    if (!Number.isFinite(parsed)) return 0;
    return Math.max(0, Math.floor(parsed / 1000));
}

function escapePrometheusLabelValue(value) {
    return String(value || '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\n/g, '\\n');
}

function renderPrometheusMetrics(snapshot, health) {
    const labels = `worker_id="${escapePrometheusLabelValue(snapshot.workerId)}",mode="${escapePrometheusLabelValue(snapshot.mode)}"`;
    const lines = [
        '# HELP org_rotation_worker_up Whether the organization rotation worker is enabled.',
        '# TYPE org_rotation_worker_up gauge',
        `org_rotation_worker_up{${labels}} ${snapshot.enabled ? 1 : 0}`,
        '# HELP org_rotation_worker_health Whether the organization rotation worker is healthy.',
        '# TYPE org_rotation_worker_health gauge',
        `org_rotation_worker_health{${labels}} ${health.ok ? 1 : 0}`,
        '# HELP org_rotation_worker_timer_active Whether the worker interval timer is active.',
        '# TYPE org_rotation_worker_timer_active gauge',
        `org_rotation_worker_timer_active{${labels}} ${snapshot.timerActive ? 1 : 0}`,
        '# HELP org_rotation_worker_running Whether a worker tick is currently running.',
        '# TYPE org_rotation_worker_running gauge',
        `org_rotation_worker_running{${labels}} ${snapshot.running ? 1 : 0}`,
        '# HELP org_rotation_worker_total_ticks Total worker tick attempts.',
        '# TYPE org_rotation_worker_total_ticks counter',
        `org_rotation_worker_total_ticks{${labels}} ${snapshot.totalTicks}`,
        '# HELP org_rotation_worker_successful_ticks Total successful worker ticks.',
        '# TYPE org_rotation_worker_successful_ticks counter',
        `org_rotation_worker_successful_ticks{${labels}} ${snapshot.successfulTicks}`,
        '# HELP org_rotation_worker_failed_ticks Total failed worker ticks.',
        '# TYPE org_rotation_worker_failed_ticks counter',
        `org_rotation_worker_failed_ticks{${labels}} ${snapshot.failedTicks}`,
        '# HELP org_rotation_worker_skipped_ticks Total skipped worker ticks because a tick was already in progress.',
        '# TYPE org_rotation_worker_skipped_ticks counter',
        `org_rotation_worker_skipped_ticks{${labels}} ${snapshot.skippedTicks}`,
        '# HELP org_rotation_worker_consecutive_failures Consecutive worker tick failures.',
        '# TYPE org_rotation_worker_consecutive_failures gauge',
        `org_rotation_worker_consecutive_failures{${labels}} ${snapshot.consecutiveFailures}`,
        '# HELP org_rotation_worker_last_tick_duration_ms Duration of last completed worker tick in milliseconds.',
        '# TYPE org_rotation_worker_last_tick_duration_ms gauge',
        `org_rotation_worker_last_tick_duration_ms{${labels}} ${snapshot.lastTickDurationMs}`,
        '# HELP org_rotation_worker_last_tick_completed_at_seconds Unix timestamp of last completed tick.',
        '# TYPE org_rotation_worker_last_tick_completed_at_seconds gauge',
        `org_rotation_worker_last_tick_completed_at_seconds{${labels}} ${toEpochSeconds(snapshot.lastTickCompletedAt)}`,
        '# HELP org_rotation_worker_unhealthy_transitions_total Total unhealthy state transitions.',
        '# TYPE org_rotation_worker_unhealthy_transitions_total counter',
        `org_rotation_worker_unhealthy_transitions_total{${labels}} ${snapshot.unhealthyTransitions}`,
        '# HELP org_rotation_worker_health_checks_total Total periodic health checks.',
        '# TYPE org_rotation_worker_health_checks_total counter',
        `org_rotation_worker_health_checks_total{${labels}} ${snapshot.healthChecks}`,
    ];
    return `${lines.join('\n')}\n`;
}

function createStatusSnapshot(config, state) {
    const now = Date.now();
    const startedTs = Date.parse(String(state.startedAt || ''));
    const uptimeMs = Number.isFinite(startedTs) ? Math.max(0, now - startedTs) : 0;
    return {
        workerId: config.workerId,
        mode: config.mode,
        enabled: config.enabled,
        timerActive: Boolean(state.timerActive),
        running: Boolean(state.running),
        startedAt: toIsoDateOrEmpty(state.startedAt),
        uptimeMs,
        totalTicks: Number(state.totalTicks || 0),
        successfulTicks: Number(state.successfulTicks || 0),
        failedTicks: Number(state.failedTicks || 0),
        skippedTicks: Number(state.skippedTicks || 0),
        consecutiveFailures: Number(state.consecutiveFailures || 0),
        lastTickStatus: sanitizeText(state.lastTickStatus, 32) || 'idle',
        lastTickStartedAt: toIsoDateOrEmpty(state.lastTickStartedAt),
        lastTickCompletedAt: toIsoDateOrEmpty(state.lastTickCompletedAt),
        lastTickDurationMs: Number(state.lastTickDurationMs || 0),
        lastError: sanitizeText(state.lastError, 400),
        lastSummary: state.lastSummary && typeof state.lastSummary === 'object'
            ? state.lastSummary
            : null,
        health: {
            enabled: Boolean(config.healthEnabled),
            host: sanitizeText(config.healthHost, 120),
            port: Number(state.healthPort || 0),
            serverActive: Boolean(state.healthServerActive),
            maxConsecutiveFailures: config.maxConsecutiveFailures,
            maxTickStalenessMs: config.maxTickStalenessMs,
            healthEvaluationIntervalMs: config.healthEvaluationIntervalMs,
            unhealthyAlertCooldownMs: config.unhealthyAlertCooldownMs,
        },
        healthChecks: Number(state.healthChecks || 0),
        healthyChecks: Number(state.healthyChecks || 0),
        unhealthyChecks: Number(state.unhealthyChecks || 0),
        unhealthyTransitions: Number(state.unhealthyTransitions || 0),
        lastHealthStatus: sanitizeText(state.lastHealthStatus, 32) || 'unknown',
        lastHealthReason: sanitizeText(state.lastHealthReason, 120),
        lastHealthCheckAt: toIsoDateOrEmpty(state.lastHealthCheckAt),
        lastUnhealthyAlertAt: toIsoDateOrEmpty(state.lastUnhealthyAlertAt),
        lastUnhealthyAlertReason: sanitizeText(state.lastUnhealthyAlertReason, 120),
    };
}

function evaluateHealth(config, snapshot) {
    if (!snapshot.enabled) {
        return {
            ok: false,
            reason: 'worker_disabled',
        };
    }
    if (!snapshot.timerActive) {
        return {
            ok: false,
            reason: 'timer_not_active',
        };
    }
    if (snapshot.consecutiveFailures >= config.maxConsecutiveFailures) {
        return {
            ok: false,
            reason: 'consecutive_failure_threshold_reached',
        };
    }
    const lastTickCompletedAt = Date.parse(String(snapshot.lastTickCompletedAt || ''));
    if (snapshot.totalTicks > 0 && Number.isFinite(lastTickCompletedAt)) {
        const stalenessMs = Date.now() - lastTickCompletedAt;
        if (stalenessMs > config.maxTickStalenessMs) {
            return {
                ok: false,
                reason: 'tick_stale',
                stalenessMs,
            };
        }
    }
    return {
        ok: true,
        reason: '',
    };
}

async function writeHeartbeatSnapshot(filePath, payload) {
    const safePath = sanitizeText(filePath, 4096);
    if (!safePath) return;
    const resolvedPath = path.resolve(safePath);
    const directory = path.dirname(resolvedPath);
    const tempPath = `${resolvedPath}.tmp-${process.pid}`;
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(tempPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    await fs.rename(tempPath, resolvedPath);
}

function resolveRotationWorkerConfig(overrides = {}) {
    const fallbackWorkerId = `org_rotation_worker_external_${os.hostname()}_${process.pid}`;
    const intervalMs = parseIntEnv(
        overrides.intervalMs ?? process.env.ORG_ROTATION_WORKER_INTERVAL_MS,
        45000,
        5000,
        600000
    );
    const maxTickStalenessMs = parseIntEnv(
        overrides.maxTickStalenessMs ?? process.env.ORG_ROTATION_WORKER_MAX_TICK_STALENESS_MS,
        Math.max(intervalMs * 3, 60000),
        100,
        86_400_000
    );

    return {
        enabled: parseBooleanEnv(overrides.enabled ?? process.env.ORG_ROTATION_WORKER_ENABLED, true),
        intervalMs,
        organizationLimit: parseIntEnv(
            overrides.organizationLimit ?? process.env.ORG_ROTATION_WORKER_ORG_LIMIT,
            25,
            1,
            250
        ),
        perOrganizationVaultLimit: parseIntEnv(
            overrides.perOrganizationVaultLimit ?? process.env.ORG_ROTATION_WORKER_PER_ORG_VAULT_LIMIT,
            10,
            1,
            500
        ),
        batchSize: parseIntEnv(
            overrides.batchSize ?? process.env.ORG_ROTATION_WORKER_BATCH_SIZE,
            250,
            1,
            5000
        ),
        mode: String(overrides.mode ?? process.env.ORG_ROTATION_WORKER_MODE ?? 'live').trim().toLowerCase() === 'simulate'
            ? 'simulate'
            : 'live',
        workerId: String(overrides.workerId ?? process.env.ORG_ROTATION_WORKER_ID ?? fallbackWorkerId)
            .trim()
            .slice(0, 120) || fallbackWorkerId.slice(0, 120),
        autoCommitWhenComplete: parseBooleanEnv(
            overrides.autoCommitWhenComplete ?? process.env.ORG_ROTATION_WORKER_AUTOCOMMIT,
            true
        ),
        includeExpired: parseBooleanEnv(
            overrides.includeExpired ?? process.env.ORG_ROTATION_WORKER_INCLUDE_EXPIRED,
            false
        ),
        includeArchivedVaults: parseBooleanEnv(
            overrides.includeArchivedVaults ?? process.env.ORG_ROTATION_WORKER_INCLUDE_ARCHIVED,
            false
        ),
        processingDelayMs: parseIntEnv(
            overrides.processingDelayMs ?? process.env.ORG_ROTATION_WORKER_PROCESSING_DELAY_MS,
            0,
            0,
            30000
        ),
        runOnStart: parseBooleanEnv(overrides.runOnStart, true),
        healthHost: sanitizeText(overrides.healthHost ?? process.env.ORG_ROTATION_WORKER_HEALTH_HOST, 120) || '127.0.0.1',
        healthEnabled: parseBooleanEnv(
            overrides.healthEnabled ?? process.env.ORG_ROTATION_WORKER_HEALTH_ENABLED,
            false
        ),
        healthPort: parseIntEnv(
            overrides.healthPort ?? process.env.ORG_ROTATION_WORKER_HEALTH_PORT,
            0,
            0,
            65535
        ),
        heartbeatFile: sanitizeText(
            overrides.heartbeatFile ?? process.env.ORG_ROTATION_WORKER_HEARTBEAT_FILE,
            4096
        ),
        maxConsecutiveFailures: parseIntEnv(
            overrides.maxConsecutiveFailures ?? process.env.ORG_ROTATION_WORKER_MAX_CONSECUTIVE_FAILURES,
            5,
            1,
            1000
        ),
        maxTickStalenessMs,
        healthEvaluationIntervalMs: parseIntEnv(
            overrides.healthEvaluationIntervalMs ?? process.env.ORG_ROTATION_WORKER_HEALTH_EVALUATION_INTERVAL_MS,
            15000,
            1000,
            300000
        ),
        unhealthyAlertCooldownMs: parseIntEnv(
            overrides.unhealthyAlertCooldownMs ?? process.env.ORG_ROTATION_WORKER_UNHEALTHY_ALERT_COOLDOWN_MS,
            60000,
            1000,
            86_400_000
        ),
        exitOnUnhealthy: parseBooleanEnv(
            overrides.exitOnUnhealthy ?? process.env.ORG_ROTATION_WORKER_EXIT_ON_UNHEALTHY,
            false
        ),
    };
}

function createOrgRotationWorkerRunner(overrides = {}) {
    if (typeof orgRoutes.processDueVaultRotationJobs !== 'function') {
        throw new Error('Organization rotation worker helper is not available.');
    }

    const config = resolveRotationWorkerConfig(overrides);
    let timer = null;
    let healthTimer = null;
    let healthServer = null;
    let organizationAfterId = null;

    const state = {
        startedAt: new Date().toISOString(),
        running: false,
        timerActive: false,
        totalTicks: 0,
        successfulTicks: 0,
        failedTicks: 0,
        skippedTicks: 0,
        consecutiveFailures: 0,
        lastTickStatus: 'idle',
        lastTickStartedAt: '',
        lastTickCompletedAt: '',
        lastTickDurationMs: 0,
        lastError: '',
        lastSummary: null,
        healthPort: 0,
        healthServerActive: false,
        healthChecks: 0,
        healthyChecks: 0,
        unhealthyChecks: 0,
        unhealthyTransitions: 0,
        lastHealthStatus: 'unknown',
        lastHealthReason: '',
        lastHealthCheckAt: '',
        lastUnhealthyAlertAt: '',
        lastUnhealthyAlertReason: '',
    };

    const getStatus = () => createStatusSnapshot(config, state);

    const persistHeartbeat = async () => {
        if (!config.heartbeatFile) return;
        const snapshot = getStatus();
        const health = evaluateHealth(config, snapshot);
        await writeHeartbeatSnapshot(config.heartbeatFile, {
            generatedAt: new Date().toISOString(),
            health,
            status: snapshot,
        });
    };

    const maybeExitOnUnhealthy = async (cachedHealth = null) => {
        if (!config.exitOnUnhealthy) return;
        const health = cachedHealth || evaluateHealth(config, getStatus());
        if (health.ok) return;
        console.error(
            `[org-rotation-worker:external] unhealthy state detected (${health.reason}), exiting for orchestrator restart`
        );
        await persistHeartbeat().catch(() => null);
        process.exitCode = 1;
        const timeout = setTimeout(() => process.exit(1), 50);
        if (typeof timeout.unref === 'function') {
            timeout.unref();
        }
    };

    const runHealthEvaluation = async () => {
        const snapshot = getStatus();
        const health = evaluateHealth(config, snapshot);
        const previousHealthStatus = state.lastHealthStatus;
        const previousHealthReason = state.lastHealthReason;

        state.lastHealthCheckAt = new Date().toISOString();
        state.healthChecks += 1;

        if (health.ok) {
            state.healthyChecks += 1;
            state.lastHealthStatus = 'healthy';
            state.lastHealthReason = '';
            if (previousHealthStatus === 'unhealthy') {
                console.log('[org-rotation-worker:external][health] recovered to healthy state');
            }
            return health;
        }

        state.unhealthyChecks += 1;
        state.lastHealthStatus = 'unhealthy';
        state.lastHealthReason = sanitizeText(health.reason || 'unknown_unhealthy', 120);
        if (previousHealthStatus !== 'unhealthy' || previousHealthReason !== state.lastHealthReason) {
            state.unhealthyTransitions += 1;
        }

        const now = Date.now();
        const lastAlertTs = Date.parse(String(state.lastUnhealthyAlertAt || ''));
        const alertDue = !Number.isFinite(lastAlertTs) || (now - lastAlertTs) >= config.unhealthyAlertCooldownMs;
        const reasonChanged = state.lastUnhealthyAlertReason !== state.lastHealthReason;
        if (alertDue || reasonChanged) {
            state.lastUnhealthyAlertAt = new Date(now).toISOString();
            state.lastUnhealthyAlertReason = state.lastHealthReason;
            console.error(
                `[org-rotation-worker:external][alert] unhealthy reason=${state.lastHealthReason} consecutiveFailures=${snapshot.consecutiveFailures} totalTicks=${snapshot.totalTicks}`
            );
        }

        await persistHeartbeat().catch(() => null);
        await maybeExitOnUnhealthy(health);
        return health;
    };

    const startHealthServer = async () => {
        if (!config.healthEnabled) return;
        await new Promise((resolve, reject) => {
            const server = http.createServer((req, res) => {
                const url = new URL(req.url || '/', 'http://127.0.0.1');
                const snapshot = getStatus();
                const health = evaluateHealth(config, snapshot);
                const payload = {
                    generatedAt: new Date().toISOString(),
                    health,
                    status: snapshot,
                };

                if (url.pathname === '/healthz' || url.pathname === '/readyz') {
                    res.writeHead(health.ok ? 200 : 503, { 'content-type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify(payload));
                    return;
                }

                if (url.pathname === '/metrics') {
                    const format = sanitizeText(url.searchParams.get('format') || '', 40).toLowerCase();
                    if (format === 'json') {
                        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
                        res.end(JSON.stringify(payload));
                        return;
                    }
                    res.writeHead(200, {
                        'content-type': 'text/plain; version=0.0.4; charset=utf-8',
                        'cache-control': 'no-store',
                    });
                    res.end(renderPrometheusMetrics(snapshot, health));
                    return;
                }

                if (url.pathname === '/status') {
                    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify(payload));
                    return;
                }

                res.writeHead(404, { 'content-type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: 'not_found' }));
            });

            server.on('error', reject);
            server.listen(config.healthPort, config.healthHost, () => {
                const address = server.address();
                state.healthPort = typeof address === 'object' && address
                    ? Number(address.port || config.healthPort)
                    : config.healthPort;
                state.healthServerActive = true;
                healthServer = server;
                console.log(
                    `[org-rotation-worker:external] health server listening on http://${config.healthHost}:${state.healthPort}`
                );
                resolve();
            });
        });
    };

    const runTick = async () => {
        if (state.running) {
            state.skippedTicks += 1;
            state.lastTickStatus = 'skipped_running';
            return null;
        }

        state.running = true;
        state.totalTicks += 1;
        state.lastTickStartedAt = new Date().toISOString();
        const startedAtMs = Date.now();

        try {
            const result = await orgRoutes.processDueVaultRotationJobs({
                mode: config.mode,
                workerId: config.workerId,
                organizationAfterId,
                organizationLimit: config.organizationLimit,
                perOrganizationVaultLimit: config.perOrganizationVaultLimit,
                batchSize: config.batchSize,
                autoCommitWhenComplete: config.autoCommitWhenComplete,
                includeExpired: config.includeExpired,
                includeArchivedVaults: config.includeArchivedVaults,
                processingDelayMs: config.processingDelayMs,
            });

            organizationAfterId = result?.nextOrganizationAfterId ?? null;
            const failedOrganizations = Number(result?.failedOrganizations || 0);
            const failedJobs = Number(result?.failedJobs || 0);
            if (failedOrganizations > 0 || failedJobs > 0) {
                state.failedTicks += 1;
                state.consecutiveFailures += 1;
                state.lastTickStatus = 'failed';
                state.lastError = 'Rotation tick completed with organization or job failures.';
            } else {
                state.successfulTicks += 1;
                state.consecutiveFailures = 0;
                state.lastTickStatus = 'ok';
                state.lastError = '';
            }
            state.lastSummary = result && typeof result === 'object' ? result : null;
            state.lastTickCompletedAt = new Date().toISOString();
            state.lastTickDurationMs = Math.max(0, Date.now() - startedAtMs);

            const processedOrganizations = Number(result?.processedOrganizations || 0);
            if (processedOrganizations > 0 || failedOrganizations > 0 || failedJobs > 0) {
                console.log(
                    `[org-rotation-worker:external] mode=${config.mode} scanned=${result.scannedOrganizations} eligible=${result.eligibleOrganizations} processedOrgs=${processedOrganizations} processedJobs=${result.processedJobs} processedItems=${result.processedItemCount} autoCommitted=${result.autoCommittedJobs} failedOrgs=${failedOrganizations}`
                );
            }

            await persistHeartbeat().catch(() => null);
            await runHealthEvaluation().catch(() => null);
            return result;
        } catch (error) {
            state.failedTicks += 1;
            state.consecutiveFailures += 1;
            state.lastTickStatus = 'failed';
            state.lastError = sanitizeText(error?.message || error, 400);
            state.lastTickCompletedAt = new Date().toISOString();
            state.lastTickDurationMs = Math.max(0, Date.now() - startedAtMs);

            console.error('[org-rotation-worker:external] tick failed', error?.message || error);
            await persistHeartbeat().catch(() => null);
            await runHealthEvaluation().catch(() => null);
            return null;
        } finally {
            state.running = false;
        }
    };

    const start = async () => {
        if (!config.enabled) {
            console.log('[org-rotation-worker:external] disabled by configuration');
            return false;
        }

        if (timer) return true;

        await startHealthServer();

        console.log(
            `[org-rotation-worker:external] starting mode=${config.mode} intervalMs=${config.intervalMs} orgLimit=${config.organizationLimit} perOrgVaultLimit=${config.perOrganizationVaultLimit} batchSize=${config.batchSize} autoCommit=${config.autoCommitWhenComplete} includeExpired=${config.includeExpired} includeArchived=${config.includeArchivedVaults} maxConsecutiveFailures=${config.maxConsecutiveFailures} maxTickStalenessMs=${config.maxTickStalenessMs} healthEnabled=${config.healthEnabled}`
        );

        timer = setInterval(() => {
            void runTick();
        }, config.intervalMs);
        state.timerActive = true;

        if (typeof timer.unref === 'function') {
            timer.unref();
        }

        healthTimer = setInterval(() => {
            void runHealthEvaluation();
        }, config.healthEvaluationIntervalMs);
        if (typeof healthTimer.unref === 'function') {
            healthTimer.unref();
        }

        await persistHeartbeat().catch(() => null);
        await runHealthEvaluation().catch(() => null);

        if (config.runOnStart) {
            await runTick();
        }

        return true;
    };

    const stop = async () => {
        if (timer) {
            clearInterval(timer);
            timer = null;
        }
        if (healthTimer) {
            clearInterval(healthTimer);
            healthTimer = null;
        }
        state.timerActive = false;

        if (healthServer) {
            const server = healthServer;
            healthServer = null;
            await new Promise((resolve) => server.close(resolve));
        }
        state.healthServerActive = false;

        await persistHeartbeat().catch(() => null);
        console.log('[org-rotation-worker:external] stopped');
    };

    return {
        config,
        runTick,
        start,
        stop,
        getStatus,
        evaluateHealth: () => evaluateHealth(config, getStatus()),
    };
}

async function runCli() {
    const runner = createOrgRotationWorkerRunner();
    const started = await runner.start();
    if (!started) return;

    const shutdown = async (signal) => {
        console.log(`[org-rotation-worker:external] received ${signal}, shutting down`);
        await runner.stop();
        process.exit(0);
    };

    process.on('SIGINT', () => {
        void shutdown('SIGINT');
    });
    process.on('SIGTERM', () => {
        void shutdown('SIGTERM');
    });
}

if (require.main === module) {
    runCli().catch((error) => {
        console.error('[org-rotation-worker:external] fatal', error?.message || error);
        process.exitCode = 1;
    });
}

module.exports = {
    resolveRotationWorkerConfig,
    createOrgRotationWorkerRunner,
    createStatusSnapshot,
    evaluateHealth,
    renderPrometheusMetrics,
};
