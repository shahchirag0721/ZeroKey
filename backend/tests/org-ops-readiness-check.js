const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');

async function runScript(args = [], envOverrides = {}) {
    return await new Promise((resolve, reject) => {
        const scriptPath = path.resolve(__dirname, '../scripts/verify-org-ops-readiness.js');
        const child = spawn(process.execPath, [scriptPath, ...args], {
            cwd: path.resolve(__dirname, '..'),
            env: { ...process.env, ...envOverrides },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        const stdoutChunks = [];
        const stderrChunks = [];
        child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
        child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
        child.on('error', reject);
        child.on('close', (code) => {
            resolve({
                code,
                stdout: Buffer.concat(stdoutChunks).toString('utf8'),
                stderr: Buffer.concat(stderrChunks).toString('utf8'),
            });
        });
    });
}

async function run() {
    const nonProduction = await runScript([], { NODE_ENV: 'test' });
    assert.equal(nonProduction.code, 0, `non-production readiness check should pass.\nstdout:\n${nonProduction.stdout}\nstderr:\n${nonProduction.stderr}`);
    assert.ok(nonProduction.stdout.includes('PASS: org ops readiness checks verified'), 'non-production readiness output should include PASS summary');

    const enabledProductionEnv = {
        ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS: 'true',
        ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER: 'true',
        ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS: 'true',
        ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY: 'true',
        ORG_ENFORCE_V3_GRANT_SIGNATURE_VERIFY: 'true',
        ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING: 'true',
        ORG_REQUIRE_APPROVAL_BINDING_FOR_V3_GRANTS: 'true',
        ORG_ROTATION_WORKER_ENABLED: 'true',
        ORG_ROTATION_WORKER_MODE: 'live',
        ORG_ROTATION_WORKER_HEALTH_ENABLED: 'true',
        ORG_ROTATION_WORKER_HEALTH_PORT: '9715',
        ORG_ROTATION_WORKER_HEARTBEAT_FILE: '/var/run/zerokey/org-rotation-worker-heartbeat.json',
        ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_STORE_DIR: '/var/lib/zerokey/org-root-contract-store',
        ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_DIR: '/var/backups/zerokey/org-root-contract-store',
        ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_RETENTION_DAYS: '30',
        ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_MAX_PER_ORG: '60',
    };
    const production = await runScript(['--production'], enabledProductionEnv);
    assert.equal(production.code, 0, `production readiness check should pass with required env vars.\nstdout:\n${production.stdout}\nstderr:\n${production.stderr}`);
    assert.ok(production.stdout.includes('PASS: org ops readiness checks verified'), 'production readiness output should include PASS summary');

    for (const disabled of ['false', 'off', 'invalid']) {
        const rejected = await runScript(['--production'], {
            ...enabledProductionEnv,
            ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY: disabled,
        });
        assert.equal(rejected.code, 1, 'disabled or invalid production boolean flags must fail readiness');
        assert.ok(rejected.stderr.includes('ORG_ENFORCE_V3_ITEM_SIGNATURE_VERIFY'), 'failure should identify the affected flag');
    }

    console.log('PASS: org ops readiness verification checks');
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
});
