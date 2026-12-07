const fs = require('node:fs');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const {
  resolveProductionMode,
  validateSecurityAlertConfig,
} = require('../lib/securityAlertConfig');
const { createSignedAlertHeaders } = require('../lib/securityAlertSigning');
const { requestPublicHttps } = require('../lib/publicHttpsRequest');

function parseArgs(argv) {
  let forceProduction = false;
  let smokeCheck = false;
  let jsonPath = '';
  let webhookUrlOverride = '';
  let webhookSecretOverride = '';
  let webhookKeyIdOverride = '';
  let timeoutOverride = '';

  for (let index = 0; index < argv.length; index += 1) {
    const value = String(argv[index] || '').trim();
    if (!value) continue;

    if (value === '--production') {
      forceProduction = true;
      continue;
    }

    if (value === '--smoke') {
      smokeCheck = true;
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

    if (value === '--webhook-url') {
      const next = String(argv[index + 1] || '').trim();
      if (!next) {
        throw new Error('Missing value for --webhook-url');
      }
      webhookUrlOverride = next;
      index += 1;
      continue;
    }

    if (value === '--timeout-ms') {
      const next = String(argv[index + 1] || '').trim();
      if (!next) {
        throw new Error('Missing value for --timeout-ms');
      }
      timeoutOverride = next;
      index += 1;
      continue;
    }

    if (value === '--webhook-secret') {
      const next = String(argv[index + 1] || '').trim();
      if (!next) {
        throw new Error('Missing value for --webhook-secret');
      }
      webhookSecretOverride = next;
      index += 1;
      continue;
    }

    if (value === '--webhook-key-id') {
      const next = String(argv[index + 1] || '').trim();
      if (!next) {
        throw new Error('Missing value for --webhook-key-id');
      }
      webhookKeyIdOverride = next;
      index += 1;
      continue;
    }

    if (value.startsWith('--')) {
      throw new Error(`Unknown flag: ${value}`);
    }
  }

  return {
    forceProduction,
    smokeCheck,
    jsonPath,
    webhookUrlOverride,
    webhookSecretOverride,
    webhookKeyIdOverride,
    timeoutOverride,
  };
}

function writeJsonReport(outputPath, payload) {
  const resolved = path.resolve(outputPath);
  const directory = path.dirname(resolved);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return resolved;
}

async function run() {
  const {
    forceProduction,
    smokeCheck,
    jsonPath,
    webhookUrlOverride,
    webhookSecretOverride,
    webhookKeyIdOverride,
    timeoutOverride,
  } = parseArgs(process.argv.slice(2));

  const effectiveEnv = { ...process.env };
  if (webhookUrlOverride) {
    effectiveEnv.SECURITY_ALERT_WEBHOOK_URL = webhookUrlOverride;
  }
  if (webhookSecretOverride) {
    effectiveEnv.SECURITY_ALERT_WEBHOOK_SECRET = webhookSecretOverride;
  }
  if (webhookKeyIdOverride) {
    effectiveEnv.SECURITY_ALERT_WEBHOOK_KEY_ID = webhookKeyIdOverride;
  }
  if (timeoutOverride) {
    effectiveEnv.SECURITY_ALERT_TIMEOUT_MS = timeoutOverride;
  }

  const isProduction = resolveProductionMode(effectiveEnv, forceProduction);

  const validation = validateSecurityAlertConfig({
    env: effectiveEnv,
    productionMode: isProduction,
  });
  const failures = [...validation.failures];
  const warnings = [...validation.warnings];
  const webhookUrl = validation.config.webhookUrl;
  const webhookSecret = validation.config.webhookSecret;
  const webhookKeyId = validation.config.webhookKeyId;
  const effectiveTimeout = validation.config.timeoutMs;
  let smoke = {
    attempted: smokeCheck,
    passed: false,
    detail: null,
  };

  if (smokeCheck) {
    if (failures.length > 0) {
      smoke.detail = 'skipped_validation_failed';
    } else if (!webhookUrl) {
      failures.push('--smoke requested but SECURITY_ALERT_WEBHOOK_URL is empty.');
      smoke.detail = 'webhook_missing';
    } else if (!validation.config.webhookSecretConfigured) {
      failures.push('--smoke requested but SECURITY_ALERT_WEBHOOK_SECRET is empty.');
      smoke.detail = 'secret_missing';
    } else if (typeof fetch !== 'function') {
      failures.push('Global fetch is unavailable in this Node runtime.');
      smoke.detail = 'fetch_unavailable';
    } else {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), effectiveTimeout);
      try {
        const body = JSON.stringify({
          source: 'zerokey_security_alert_env_verify',
          occurredAt: new Date().toISOString(),
          severity: 'info',
          message: 'Security alert webhook smoke test.',
        });
        const signed = createSignedAlertHeaders({
          body,
          secret: webhookSecret,
          keyId: webhookKeyId,
        });
        if (!signed.signature) {
          failures.push('Smoke check signing failed: invalid SECURITY_ALERT_WEBHOOK_SECRET.');
          smoke.detail = 'signature_failed';
        } else {
          const response = await requestPublicHttps(webhookUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...signed.headers,
            },
            body,
            signal: controller.signal,
          });
          if (!response.ok) {
            failures.push(`Smoke check failed with HTTP ${response.status}.`);
            smoke.detail = `http_${response.status}`;
          } else {
            smoke.passed = true;
            smoke.detail = `http_${response.status}`;
          }
        }
      } catch (error) {
        failures.push(`Smoke check failed: ${error.message}`);
        smoke.detail = error.message;
      } finally {
        clearTimeout(timeout);
      }
    }
  }

  for (const warning of warnings) {
    console.warn(`WARN: ${warning}`);
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    productionMode: isProduction,
    passed: failures.length === 0,
    smoke,
    config: {
      webhookConfigured: Boolean(validation.config.webhookConfigured),
      webhookIsHttps: Boolean(validation.config.webhookIsHttps),
      webhookSecretConfigured: Boolean(validation.config.webhookSecretConfigured),
      webhookSecretStrong: Boolean(validation.config.webhookSecretStrong),
      webhookKeyId: validation.config.webhookKeyId || null,
      webhookKeyIdValid: Boolean(validation.config.webhookKeyIdValid),
      timeoutMs: validation.config.timeoutMs,
      timeoutValid: Boolean(validation.config.timeoutValid),
    },
    overrides: {
      webhookUrlOverrideApplied: Boolean(webhookUrlOverride),
      webhookSecretOverrideApplied: Boolean(webhookSecretOverride),
      webhookKeyIdOverrideApplied: Boolean(webhookKeyIdOverride),
      timeoutOverrideApplied: Boolean(timeoutOverride),
    },
    warnings,
    failures,
  };

  if (jsonPath) {
    const reportPath = writeJsonReport(jsonPath, summary);
    console.log(`JSON_REPORT=${reportPath}`);
  }

  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAIL: ${failure}`);
    }
    process.exit(1);
  }

  console.log(
    `PASS: security alert env validation passed (${isProduction ? 'production' : 'non-production'} mode).`
  );
}

run().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
});
