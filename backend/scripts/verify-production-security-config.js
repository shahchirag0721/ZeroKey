const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { resolveProductionMode } = require('../lib/securityAlertConfig');
const { validateProductionSecurityConfig } = require('../lib/productionSecurityConfig');

function parseArgs(argv) {
    let forceProduction = false;
    let jsonPath = '';

    for (let index = 0; index < argv.length; index += 1) {
        const value = String(argv[index] || '').trim();
        if (!value) continue;

        if (value === '--production') {
            forceProduction = true;
            continue;
        }

        if (value === '--json') {
            const next = String(argv[index + 1] || '').trim();
            if (!next) {
                throw new Error('Missing value for --json');
            }
            jsonPath = next;
            index += 1;
            continue;
        }

        if (value.startsWith('--')) {
            throw new Error(`Unknown flag: ${value}`);
        }
    }

    return { forceProduction, jsonPath };
}

function writeJsonReport(outputPath, payload) {
    const resolved = path.resolve(outputPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return resolved;
}

function run() {
    const { forceProduction, jsonPath } = parseArgs(process.argv.slice(2));
    const productionMode = resolveProductionMode(process.env, forceProduction);
    const validation = validateProductionSecurityConfig({
        env: process.env,
        productionMode,
    });

    const summary = {
        generatedAt: new Date().toISOString(),
        productionMode,
        passed: validation.valid,
        config: validation.config,
        warnings: validation.warnings,
        failures: validation.failures,
    };

    if (jsonPath) {
        const reportPath = writeJsonReport(jsonPath, summary);
        console.log(`JSON_REPORT=${reportPath}`);
    }

    for (const warning of validation.warnings) {
        console.warn(`WARN: ${warning}`);
    }

    if (!validation.valid) {
        for (const failure of validation.failures) {
            console.error(`FAIL: ${failure}`);
        }
        process.exit(1);
    }

    console.log(`PASS: production security config validation passed (${productionMode ? 'production' : 'non-production'} mode).`);
}

try {
    run();
} catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exit(1);
}
