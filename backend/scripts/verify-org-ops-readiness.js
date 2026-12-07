const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { parseBooleanEnv, REQUIRED_PRODUCTION_BOOLEAN_FLAGS } = require('../lib/productionSecurityConfig');

function sanitizeText(value, maxLength = 2048) {
    return String(value || '').trim().slice(0, maxLength);
}

function parsePositiveInt(value, fallback, min, max) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
}

function parseArgs(argv) {
    const args = {
        production: false,
        strict: false,
        healthUrl: '',
        timeoutMs: 3000,
        jsonPath: '',
    };

    for (let index = 0; index < argv.length; index += 1) {
        const value = sanitizeText(argv[index], 256);
        if (!value) continue;

        if (value === '--production') {
            args.production = true;
            continue;
        }
        if (value === '--strict') {
            args.strict = true;
            continue;
        }
        if (value === '--health-url') {
            const next = sanitizeText(argv[index + 1], 2048);
            if (!next) throw new Error('Missing value for --health-url');
            args.healthUrl = next;
            index += 1;
            continue;
        }
        if (value === '--timeout-ms') {
            const next = sanitizeText(argv[index + 1], 32);
            if (!next) throw new Error('Missing value for --timeout-ms');
            args.timeoutMs = parsePositiveInt(next, args.timeoutMs, 500, 30000);
            index += 1;
            continue;
        }
        if (value === '--json') {
            const next = sanitizeText(argv[index + 1], 2048);
            if (!next) throw new Error('Missing value for --json');
            args.jsonPath = next;
            index += 1;
            continue;
        }
        if (value.startsWith('--')) {
            throw new Error(`Unknown flag: ${value}`);
        }
    }
    return args;
}

function checkFileExists(label, absolutePath) {
    const exists = fs.existsSync(absolutePath);
    return {
        label,
        path: absolutePath,
        ok: exists,
        message: exists ? 'present' : 'missing',
    };
}

function resolveBackendRoot() {
    return path.resolve(__dirname, '..');
}

function resolveRepoRoot(backendRoot) {
    return path.resolve(backendRoot, '..');
}

function writeJsonReport(outputPath, payload) {
    const resolved = path.resolve(outputPath);
    const directory = path.dirname(resolved);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(resolved, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return resolved;
}

async function probeHealth(url, timeoutMs) {
    if (!url) {
        return {
            attempted: false,
            ok: true,
            status: 0,
            detail: 'health_url_not_set',
        };
    }
    if (typeof fetch !== 'function') {
        return {
            attempted: true,
            ok: false,
            status: 0,
            detail: 'fetch_unavailable',
        };
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetch(url, {
            method: 'GET',
            signal: controller.signal,
            headers: { Accept: 'application/json' },
        });
        return {
            attempted: true,
            ok: response.ok,
            status: response.status,
            detail: response.ok ? 'ok' : `http_${response.status}`,
        };
    } catch (error) {
        return {
            attempted: true,
            ok: false,
            status: 0,
            detail: sanitizeText(error?.message || 'health_probe_failed', 300),
        };
    } finally {
        clearTimeout(timeout);
    }
}

function resolveProductionMode(forceProduction) {
    if (forceProduction) return true;
    return String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

async function run() {
    const args = parseArgs(process.argv.slice(2));
    const backendRoot = resolveBackendRoot();
    const repoRoot = resolveRepoRoot(backendRoot);
    const productionMode = resolveProductionMode(args.production);

    const requiredFiles = [
        checkFileExists('rotation_worker_script', path.join(backendRoot, 'scripts', 'run-org-rotation-worker.js')),
        checkFileExists('backup_script', path.join(backendRoot, 'scripts', 'backup-org-root-contract-store.js')),
        checkFileExists('worker_service_unit', path.join(backendRoot, 'ops', 'systemd', 'org-rotation-worker.service')),
        checkFileExists('backup_service_unit', path.join(backendRoot, 'ops', 'systemd', 'org-root-contract-backup.service')),
        checkFileExists('backup_timer_unit', path.join(backendRoot, 'ops', 'systemd', 'org-root-contract-backup.timer')),
        checkFileExists('prometheus_scrape_template', path.join(backendRoot, 'ops', 'prometheus', 'org-rotation-worker-scrape.yml')),
        checkFileExists('prometheus_alert_rules', path.join(backendRoot, 'ops', 'prometheus', 'org-rotation-worker-alert-rules.yml')),
        checkFileExists('rollout_tracker_doc', path.join(repoRoot, 'docs', 'security', 'ORG_V3_PRODUCTION_ROLLOUT_TRACKER_2026-05-21.md')),
    ];

    const requiredTrue = new Set([
        ...REQUIRED_PRODUCTION_BOOLEAN_FLAGS,
        'ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS',
        'ORG_ROTATION_WORKER_ENABLED',
        'ORG_ROTATION_WORKER_HEALTH_ENABLED',
    ]);
    const requiredProductionEnv = [
        ...requiredTrue,
        'ORG_ROTATION_WORKER_MODE',
        'ORG_ROTATION_WORKER_HEALTH_PORT',
        'ORG_ROTATION_WORKER_HEARTBEAT_FILE',
        'ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_STORE_DIR',
        'ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_DIR',
        'ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_RETENTION_DAYS',
        'ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_MAX_PER_ORG',
    ];
    const envChecks = requiredProductionEnv.map((name) => {
        const value = sanitizeText(process.env[name], 2048);
        const configured = requiredTrue.has(name) ? parseBooleanEnv(value) : Boolean(value);
        const ok = !productionMode || configured;
        return {
            name,
            ok,
            configured,
            message: ok ? 'configured_or_not_required' : 'missing_or_disabled_in_production_mode',
        };
    });

    const healthProbe = await probeHealth(args.healthUrl, args.timeoutMs);
    const fileFailures = requiredFiles.filter((entry) => !entry.ok);
    const envFailures = envChecks.filter((entry) => !entry.ok);

    const failures = [];
    if (fileFailures.length > 0) {
        failures.push(`missing required artifacts: ${fileFailures.map((item) => item.label).join(', ')}`);
    }
    if (envFailures.length > 0) {
        failures.push(`missing or disabled production env vars: ${envFailures.map((item) => item.name).join(', ')}`);
    }
    if (healthProbe.attempted && !healthProbe.ok) {
        failures.push(`health probe failed: ${healthProbe.detail}`);
    }

    const warnings = [];
    if (!productionMode) {
        warnings.push('running in non-production mode; production env checks are informational only.');
    }
    if (!healthProbe.attempted) {
        warnings.push('health probe skipped; pass --health-url to validate active worker endpoint.');
    }

    const report = {
        generatedAt: new Date().toISOString(),
        productionMode,
        strictMode: args.strict,
        passed: failures.length === 0,
        backendRoot,
        fileChecks: requiredFiles,
        envChecks,
        healthProbe,
        warnings,
        failures,
    };

    if (args.jsonPath) {
        const reportPath = writeJsonReport(args.jsonPath, report);
        console.log(`JSON_REPORT=${reportPath}`);
    }

    for (const warning of warnings) {
        console.warn(`WARN: ${warning}`);
    }

    if (failures.length > 0) {
        for (const failure of failures) {
            console.error(`FAIL: ${failure}`);
        }
        process.exit(1);
    }

    if (args.strict && healthProbe.attempted && !healthProbe.ok) {
        console.error(`FAIL: strict mode requires healthy endpoint probe (${healthProbe.detail})`);
        process.exit(1);
    }

    console.log(`PASS: org ops readiness checks verified (${productionMode ? 'production' : 'non-production'} mode).`);
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exit(1);
});
