const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const backendRoot = path.resolve(__dirname, '..');
const reportPath = path.join(os.tmpdir(), `zerokey-admin-readiness-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);

function runVerifier(args = [], env = {}) {
    return spawnSync(
        process.execPath,
        [
            path.join(backendRoot, 'scripts', 'verify-admin-console-readiness.js'),
            ...args,
        ],
        {
            cwd: backendRoot,
            encoding: 'utf8',
            env: {
                ...process.env,
                ...env,
            },
        }
    );
}

try {
    const defaultRun = runVerifier(['--json', reportPath]);
    assert.equal(defaultRun.status, 0, defaultRun.stderr || defaultRun.stdout);
    assert.equal(fs.existsSync(reportPath), true, 'readiness verifier should write JSON report');
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    assert.equal(report.passed, true, 'default admin readiness report should pass');
    assert.equal(report.strictMode, false);
    assert.equal(report.productionMode, false);
    assert.equal(Number(report.summary?.routeMarkers?.failed || 0), 0, 'all required admin route markers should be present');
    assert.equal(Number(report.summary?.schemaModelMarkers?.failed || 0), 0, 'all required admin schema models should be present');
    assert.equal(Number(report.summary?.scriptChecks?.failed || 0), 0, 'all required admin npm scripts should be present');
    assert.equal(Number(report.summary?.stepUpMarkers?.failed || 0), 0, 'all required admin step-up action markers should be present');

    const strictReportPath = reportPath.replace(/\.json$/, '-strict.json');
    const strictRun = runVerifier(['--production', '--strict', '--json', strictReportPath], {
        ADMIN_STEP_UP_MODE: 'enforce',
        ADMIN_ENDPOINT_POLICY_MODE: 'enforce',
        ADMIN_DUAL_CONTROL_MODE: 'enforce',
        ADMIN_BULK_RATE_LIMIT_MODE: 'enforce',
        ADMIN_SIEM_SIGNING_MODE: 'enforce',
        ADMIN_AUDIT_EXPORT_SIGNING_SECRET: 'admin-readiness-audit-signing-secret-v1',
        ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID: 'admin-readiness-audit-key-v1',
        ADMIN_SIEM_SIGNING_SECRET: 'admin-readiness-siem-signing-secret-v1',
        ADMIN_SIEM_SIGNING_KEY_ID: 'admin-readiness-siem-key-v1',
        BILLING_WEBHOOK_SIGNING_SECRET: 'admin-readiness-billing-webhook-secret-v1',
        ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET: 'admin-readiness-evidence-secret-v1',
        ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID: 'admin-readiness-evidence-key-v1',
    });
    assert.equal(strictRun.status, 0, strictRun.stderr || strictRun.stdout);
    const strictReport = JSON.parse(fs.readFileSync(strictReportPath, 'utf8'));
    assert.equal(strictReport.passed, true, 'strict production readiness report should pass with hardened env');
    assert.equal(strictReport.strictMode, true);
    assert.equal(strictReport.productionMode, true);
    assert.equal(Number(strictReport.summary?.envChecks?.failed || 0), 0, 'strict production env checks should pass');

    console.log('PASS: admin console readiness verifier checks');
} finally {
    fs.rmSync(reportPath, { force: true });
    fs.rmSync(reportPath.replace(/\.json$/, '-strict.json'), { force: true });
}
