const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

process.env.ORG_ROTATION_WORKER_ENABLED = 'true';
process.env.ORG_ROTATION_WORKER_MODE = 'simulate';
process.env.ORG_ROTATION_WORKER_INTERVAL_MS = '60000';
process.env.ORG_ROTATION_WORKER_ORG_LIMIT = '2';
process.env.ORG_ROTATION_WORKER_PER_ORG_VAULT_LIMIT = '2';
process.env.ORG_ROTATION_WORKER_BATCH_SIZE = '50';
process.env.ORG_ROTATION_WORKER_AUTOCOMMIT = 'true';

const { createOrgRotationWorkerRunner } = require('../scripts/run-org-rotation-worker');
const prisma = require('../prisma/client');

function requestRaw(host, port, pathname) {
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                hostname: host,
                port,
                path: pathname,
                method: 'GET',
                headers: { Connection: 'close' },
            },
            (res) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => {
                    resolve({
                        status: res.statusCode || 0,
                        headers: res.headers,
                        body: Buffer.concat(chunks).toString('utf8'),
                    });
                });
            }
        );
        req.on('error', reject);
        req.end();
    });
}

async function sleep(ms) {
    await new Promise((resolve) => setTimeout(resolve, ms));
}

async function run() {
    const heartbeatFile = path.join(
        os.tmpdir(),
        `org-rotation-worker-heartbeat-${Date.now()}-${Math.random().toString(36).slice(2)}.json`
    );

    const runner = createOrgRotationWorkerRunner({
        mode: 'simulate',
        intervalMs: 60000,
        organizationLimit: 1,
        perOrganizationVaultLimit: 1,
        batchSize: 25,
        runOnStart: false,
        healthEnabled: true,
        healthHost: '127.0.0.1',
        healthPort: 0,
        heartbeatFile,
        maxTickStalenessMs: 100,
        healthEvaluationIntervalMs: 10,
        unhealthyAlertCooldownMs: 10,
    });

    try {
        assert.equal(runner.config.mode, 'simulate', 'external runner should inherit simulate mode');
        assert.equal(runner.config.organizationLimit, 1, 'external runner override should set org limit');
        assert.equal(runner.config.perOrganizationVaultLimit, 1, 'external runner override should set per-org vault limit');
        assert.equal(runner.config.healthHost, '127.0.0.1', 'external runner should inherit health host override');

        const started = await runner.start();
        assert.equal(started, true, 'external runner should start in enabled mode');

        const statusAfterStart = runner.getStatus();
        assert.equal(statusAfterStart.timerActive, true, 'timer should be active after start');
        assert.ok(Number(statusAfterStart.health.port) > 0, 'health server should bind an ephemeral local port');

        const healthResponse = await requestRaw('127.0.0.1', statusAfterStart.health.port, '/healthz');
        assert.equal(healthResponse.status, 200, 'health endpoint should return healthy status on boot');
        const healthPayload = JSON.parse(healthResponse.body);
        assert.equal(Boolean(healthPayload?.health?.ok), true, 'health payload should report ok=true on boot');

        const metricsResponse = await requestRaw('127.0.0.1', statusAfterStart.health.port, '/metrics');
        assert.equal(metricsResponse.status, 200, 'metrics endpoint should return 200');
        assert.ok(
            String(metricsResponse.headers['content-type'] || '').includes('text/plain'),
            'metrics endpoint should expose text/plain Prometheus output'
        );
        assert.ok(
            metricsResponse.body.includes('org_rotation_worker_total_ticks'),
            'Prometheus metrics output should include total ticks metric'
        );

        const metricsJsonResponse = await requestRaw('127.0.0.1', statusAfterStart.health.port, '/metrics?format=json');
        assert.equal(metricsJsonResponse.status, 200, 'metrics json endpoint should return 200');
        const metricsJsonPayload = JSON.parse(metricsJsonResponse.body);
        assert.equal(
            String(metricsJsonPayload?.status?.workerId || ''),
            String(runner.config.workerId || ''),
            'metrics json payload should expose current worker status'
        );

        const result = await runner.runTick();
        assert.ok(result && typeof result === 'object', 'external runner tick should return summary object');
        assert.equal(String(result.mode || ''), 'simulate', 'summary should preserve simulate mode');
        assert.ok(Number.isFinite(Number(result.scannedOrganizations || 0)), 'summary should include scannedOrganizations metric');
        assert.ok(Number.isFinite(Number(result.processedJobs || 0)), 'summary should include processedJobs metric');

        await sleep(180);

        const staleHealth = runner.evaluateHealth();
        assert.equal(Boolean(staleHealth.ok), false, 'health check should detect stale tick state under strict threshold');
        assert.equal(String(staleHealth.reason || ''), 'tick_stale', 'stale health should include tick_stale reason');

        const heartbeatRaw = await fs.readFile(heartbeatFile, 'utf8');
        const heartbeatPayload = JSON.parse(heartbeatRaw);
        assert.ok(heartbeatPayload && typeof heartbeatPayload === 'object', 'heartbeat should persist status payload');
        assert.ok(heartbeatPayload.status && heartbeatPayload.health, 'heartbeat payload should include status and health blocks');

        console.log('PASS: organization rotation external worker runner checks verified');
    } finally {
        await runner.stop().catch(() => null);
        await fs.rm(heartbeatFile, { force: true }).catch(() => null);
    }
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
}).finally(async () => {
    try {
        await prisma.$disconnect();
    } catch (_error) {
        // ignore disconnect failures
    }
});
