const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

function sanitizeText(value, maxLength = 2048) {
    return String(value || '').trim().slice(0, maxLength);
}

function parseArgs(argv) {
    const args = {
        production: false,
        strict: false,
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

function resolveBackendRoot() {
    return path.resolve(__dirname, '..');
}

function resolveRepoRoot(backendRoot) {
    return path.resolve(backendRoot, '..');
}

function readTextFile(absolutePath) {
    try {
        return fs.readFileSync(absolutePath, 'utf8');
    } catch {
        return '';
    }
}

function readJsonFile(absolutePath) {
    try {
        return JSON.parse(fs.readFileSync(absolutePath, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
        return null;
    }
}

function checkFileExists(label, absolutePath) {
    const ok = fs.existsSync(absolutePath);
    return {
        label,
        path: absolutePath,
        ok,
        message: ok ? 'present' : 'missing',
    };
}

function checkContentMarker(label, sourceName, content, marker) {
    const safeMarker = String(marker || '');
    const ok = safeMarker.length > 0 && String(content || '').includes(safeMarker);
    return {
        label,
        source: sourceName,
        marker: safeMarker,
        ok,
        message: ok ? 'present' : 'missing',
    };
}

function checkPackageScript(packageJson, scriptName) {
    const scripts = packageJson?.scripts && typeof packageJson.scripts === 'object'
        ? packageJson.scripts
        : {};
    const ok = typeof scripts[scriptName] === 'string' && scripts[scriptName].trim().length > 0;
    return {
        label: scriptName,
        ok,
        message: ok ? scripts[scriptName] : 'missing',
    };
}

function checkEnvPresence(name, required) {
    const value = sanitizeText(process.env[name], 4096);
    const ok = !required || Boolean(value);
    return {
        name,
        ok,
        configured: Boolean(value),
        message: ok ? 'configured_or_not_required' : 'missing',
    };
}

function checkModeEnv(name, required, strict, allowedModes = ['monitor', 'enforce']) {
    const raw = sanitizeText(process.env[name], 64).toLowerCase();
    const configured = Boolean(raw);
    const allowed = allowedModes.includes(raw);
    const ok = (!required && !strict) || (configured && allowed && (!strict || raw === 'enforce'));
    return {
        name,
        ok,
        configured,
        value: raw || '',
        allowedModes,
        message: ok
            ? 'mode_ok'
            : strict
                ? 'strict_requires_enforce'
                : 'missing_or_unsupported_mode',
    };
}

function writeJsonReport(outputPath, payload) {
    const resolved = path.resolve(outputPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    return resolved;
}

function resolveProductionMode(forceProduction) {
    if (forceProduction) return true;
    return String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production';
}

function buildChecks({ backendRoot, repoRoot, productionMode, strictMode }) {
    const packageJsonPath = path.join(backendRoot, 'package.json');
    const adminRoutesPath = path.join(backendRoot, 'routes', 'admin.js');
    const adminStepUpPath = path.join(backendRoot, 'admin', 'adminStepUp.js');
    const schemaPath = path.join(backendRoot, 'prisma', 'schema.prisma');
    const roadmapPath = path.join(
        repoRoot,
        'docs',
        'security',
        'ADMIN_CONSOLE_V3_FINAL_SYSTEM_DESIGN_AND_ROADMAP_2026-05-21.md'
    );
    const packageJson = readJsonFile(packageJsonPath);
    const adminRoutes = readTextFile(adminRoutesPath);
    const adminStepUp = readTextFile(adminStepUpPath);
    const schema = readTextFile(schemaPath);
    const roadmap = readTextFile(roadmapPath);

    const fileChecks = [
        checkFileExists('admin_routes', adminRoutesPath),
        checkFileExists('admin_access_resolver', path.join(backendRoot, 'admin', 'adminAccessResolver.js')),
        checkFileExists('admin_step_up_wrapper', adminStepUpPath),
        checkFileExists('admin_policy_service', path.join(backendRoot, 'admin', 'adminPolicyService.js')),
        checkFileExists('admin_device_trust_service', path.join(backendRoot, 'admin', 'adminDeviceTrustService.js')),
        checkFileExists('admin_bulk_rate_limit_service', path.join(backendRoot, 'admin', 'adminBulkRateLimitService.js')),
        checkFileExists('admin_secret_store', path.join(backendRoot, 'admin', 'adminSecretStore.js')),
        checkFileExists('admin_audit_export_service', path.join(backendRoot, 'admin', 'adminAuditExportService.js')),
        checkFileExists('admin_siem_sequence_service', path.join(backendRoot, 'admin', 'adminSiemSequenceService.js')),
        checkFileExists('admin_billing_store', path.join(backendRoot, 'admin', 'adminBillingStore.js')),
        checkFileExists('admin_billing_lifecycle_service', path.join(backendRoot, 'admin', 'adminBillingLifecycleService.js')),
        checkFileExists('admin_persona_store', path.join(backendRoot, 'admin', 'adminPersonaStore.js')),
        checkFileExists('admin_access_review_service', path.join(backendRoot, 'admin', 'adminAccessReviewService.js')),
        checkFileExists('admin_incident_service', path.join(backendRoot, 'admin', 'adminIncidentService.js')),
        checkFileExists('admin_console_roadmap_doc', roadmapPath),
    ];

    const scriptChecks = [
        'test:admin:stepup',
        'test:admin:dual-control',
        'test:admin:policy',
        'test:admin:rate-limit',
        'test:admin:audit-export',
        'test:admin:siem-sequence',
        'test:admin:siem-endpoints',
        'test:admin:identity-endpoints',
        'test:admin:continuity-endpoints',
        'test:admin:access-review',
        'test:admin:incident-endpoints',
        'test:admin:policy-endpoints',
        'test:admin:report-evidence-endpoints',
        'test:admin:report-compliance-endpoints',
        'test:admin:large-tenant',
        'test:admin:billing',
        'test:admin:billing-lifecycle',
        'test:admin:billing-adapter',
        'test:admin:no-decrypt-all',
        'test:admin:secret-store',
        'test:admin:audit-chain',
    ].map((scriptName) => checkPackageScript(packageJson, scriptName));

    const routeMarkers = [
        '/organizations/:orgId/audit/export',
        '/organizations/:orgId/audit/verify',
        '/organizations/:orgId/policies',
        '/organizations/:orgId/reports/evidence-packs',
        '/organizations/:orgId/reports/compliance',
        '/organizations/:orgId/identity',
        '/organizations/:orgId/continuity',
        '/organizations/:orgId/incidents',
        '/organizations/:orgId/siem',
        '/organizations/:orgId/secrets',
        '/organizations/:orgId/access-reviews',
        '/organizations/:orgId/delegated-personas',
        '/organizations/:orgId/billing/lifecycle/preview',
        '/organizations/:orgId/billing/lifecycle/apply',
        '/organizations/:orgId/billing/provider-actions',
        '/organizations/:orgId/billing/provider-actions/:eventId/status',
    ].map((marker) => checkContentMarker(`route:${marker}`, 'backend/routes/admin.js', adminRoutes, marker));

    const stepUpMarkers = [
        'admin_delegated_persona_update',
        'admin_billing_subscription_update',
        'admin_billing_lifecycle_preview',
        'admin_billing_lifecycle_apply',
        'admin_billing_provider_action_status_update',
        'admin_critical_approval_create',
        'admin_secret_upsert',
        'admin_audit_export',
        'admin_policy_update',
        'admin_identity_settings_update',
        'admin_siem_destination_update',
        'admin_continuity_package_create',
        'admin_break_glass_test',
        'admin_incident_case_create',
        'admin_report_evidence_pack_generate',
        'admin_report_compliance_export',
        'admin_access_review_create',
        'admin_access_review_export',
    ].map((marker) => checkContentMarker(`step_up:${marker}`, 'backend/admin/adminStepUp.js', adminStepUp, marker));

    const schemaModelMarkers = [
        'model AdminSecretReference',
        'model AdminDualControlApproval',
        'model AdminDelegatedPersonaAssignment',
        'model AdminDelegatedPersonaTemplate',
        'model AdminIncidentCase',
        'model AdminAccessReview',
        'model AdminBillingSubscription',
        'model AdminBillingInvoice',
        'model AdminBillingWebhookEvent',
        'model AdminBillingReconciliationRun',
        'model AdminBillingProviderSync',
    ].map((marker) => checkContentMarker(`schema:${marker}`, 'backend/prisma/schema.prisma', schema, marker));

    const roadmapMarkers = [
        'No Decrypt-All Invariant',
        'Admin Secret Store',
        'Tamper-Evident Audit Ledger',
        'SIEM / Monitoring Maturity',
        'Continuity / Break-Glass Governance',
        'Large-tenant load testing',
    ].map((marker) => checkContentMarker(`roadmap:${marker}`, 'admin roadmap doc', roadmap, marker));

    const envChecks = [
        checkModeEnv('ADMIN_STEP_UP_MODE', productionMode, strictMode),
        checkModeEnv('ADMIN_ENDPOINT_POLICY_MODE', productionMode, strictMode),
        checkModeEnv('ADMIN_DUAL_CONTROL_MODE', productionMode, strictMode),
        checkModeEnv('ADMIN_BULK_RATE_LIMIT_MODE', false, strictMode),
        checkModeEnv('ADMIN_SIEM_SIGNING_MODE', false, strictMode, ['off', 'monitor', 'enforce']),
        checkEnvPresence('ADMIN_AUDIT_EXPORT_SIGNING_SECRET', productionMode || strictMode),
        checkEnvPresence('ADMIN_AUDIT_EXPORT_SIGNING_KEY_ID', productionMode || strictMode),
        checkEnvPresence('ADMIN_SIEM_SIGNING_SECRET', strictMode),
        checkEnvPresence('ADMIN_SIEM_SIGNING_KEY_ID', strictMode),
        checkEnvPresence('BILLING_WEBHOOK_SIGNING_SECRET', strictMode),
        checkEnvPresence('ORG_REPORT_EVIDENCE_EXPORT_SIGNING_SECRET', strictMode),
        checkEnvPresence('ORG_REPORT_EVIDENCE_EXPORT_SIGNING_KEY_ID', strictMode),
    ];

    return {
        fileChecks,
        scriptChecks,
        routeMarkers,
        stepUpMarkers,
        schemaModelMarkers,
        roadmapMarkers,
        envChecks,
    };
}

async function run() {
    const args = parseArgs(process.argv.slice(2));
    const backendRoot = resolveBackendRoot();
    const repoRoot = resolveRepoRoot(backendRoot);
    const productionMode = resolveProductionMode(args.production);
    const checks = buildChecks({
        backendRoot,
        repoRoot,
        productionMode,
        strictMode: args.strict,
    });

    const allEntries = Object.values(checks).flat();
    const failures = allEntries
        .filter((entry) => !entry.ok)
        .map((entry) => `${entry.label || entry.name}: ${entry.message || 'failed'}`);

    const warnings = [];
    if (!productionMode) {
        warnings.push('running in non-production mode; production env checks are informational only.');
    }
    if (!args.strict) {
        warnings.push('strict env enforcement skipped; pass --strict for external-audit gate mode.');
    }

    const summary = Object.fromEntries(
        Object.entries(checks).map(([key, entries]) => [
            key,
            {
                passed: entries.filter((entry) => entry.ok).length,
                failed: entries.filter((entry) => !entry.ok).length,
                total: entries.length,
            },
        ])
    );
    const report = {
        generatedAt: new Date().toISOString(),
        productionMode,
        strictMode: args.strict,
        passed: failures.length === 0,
        backendRoot,
        summary,
        warnings,
        failures,
        checks,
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

    console.log(`PASS: admin console readiness checks verified (${productionMode ? 'production' : 'non-production'}${args.strict ? ', strict' : ''} mode).`);
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exit(1);
});
