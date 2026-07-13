const DEFAULT_TIMEOUT_MS = 3000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 10000;
const MIN_SECRET_LENGTH = 24;

const {
    normalizeAlertSecret,
    looksLikePlaceholderSecret,
} = require('./securityAlertSigning');

function isHttpsUrl(value) {
    return /^https:\/\/.+/i.test(String(value || '').trim());
}

function parseHttpsUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:') return null;
        return parsed;
    } catch {
        return null;
    }
}

function isIpv4Host(hostname) {
    return /^\d{1,3}(\.\d{1,3}){3}$/.test(String(hostname || '').trim());
}

function isPrivateOrLocalIpv4(hostname) {
    if (!isIpv4Host(hostname)) return false;
    const octets = String(hostname || '')
        .split('.')
        .map((part) => Number.parseInt(part, 10));
    if (octets.length !== 4 || octets.some((part) => !Number.isFinite(part) || part < 0 || part > 255)) {
        return false;
    }

    const [a, b] = octets;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
}

function isLocalOrPrivateWebhookHost(hostname) {
    const host = String(hostname || '').trim().toLowerCase();
    if (!host) return true;
    if (host === 'localhost' || host === '::1') return true;
    if (host.endsWith('.local') || host.endsWith('.localhost')) return true;
    if (isPrivateOrLocalIpv4(host)) return true;
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return true;
    return false;
}

function looksLikePlaceholderWebhook(value) {
    const normalized = String(value || '').trim().toLowerCase();
    if (!normalized) return false;
    if (normalized.includes('hooks.example.com')) return true;
    if (normalized.includes('example.com')) return true;
    if (normalized.includes('replace')) return true;
    if (normalized.includes('<') || normalized.includes('>')) return true;
    if (normalized.includes('localhost') || normalized.includes('127.0.0.1')) return true;
    return false;
}

function isValidWebhookKeyId(value) {
    const normalized = String(value || '').trim();
    if (!normalized) return true;
    return /^[A-Za-z0-9._-]{1,64}$/.test(normalized);
}

function resolveProductionMode(env = process.env, forceProduction = false) {
    if (forceProduction) return true;
    const nodeEnv = String(env.NODE_ENV || '').trim().toLowerCase();
    return nodeEnv === 'production';
}

function normalizeSecurityAlertConfig(env = process.env) {
    const webhookUrl = String(env.SECURITY_ALERT_WEBHOOK_URL || '').trim();
    const webhookSecret = normalizeAlertSecret(env.SECURITY_ALERT_WEBHOOK_SECRET);
    const webhookKeyId = String(env.SECURITY_ALERT_WEBHOOK_KEY_ID || '').trim();
    const timeoutRaw = String(env.SECURITY_ALERT_TIMEOUT_MS || `${DEFAULT_TIMEOUT_MS}`).trim();
    const parsedTimeout = Number.parseInt(timeoutRaw, 10);
    const timeoutValid = Number.isFinite(parsedTimeout)
        && parsedTimeout >= MIN_TIMEOUT_MS
        && parsedTimeout <= MAX_TIMEOUT_MS;

    return {
        webhookUrl,
        webhookConfigured: webhookUrl.length > 0,
        webhookIsHttps: isHttpsUrl(webhookUrl),
        webhookSecret,
        webhookSecretConfigured: webhookSecret.length > 0,
        webhookSecretStrong: webhookSecret.length >= MIN_SECRET_LENGTH,
        webhookSecretLooksPlaceholder: looksLikePlaceholderSecret(webhookSecret),
        webhookKeyId,
        webhookKeyIdValid: isValidWebhookKeyId(webhookKeyId),
        timeoutMs: timeoutValid ? parsedTimeout : DEFAULT_TIMEOUT_MS,
        timeoutValid,
    };
}

function validateSecurityAlertConfig({ env = process.env, productionMode = false } = {}) {
    const config = normalizeSecurityAlertConfig(env);
    const failures = [];
    const warnings = [];

    if (!config.webhookConfigured) {
        if (productionMode) {
            failures.push('SECURITY_ALERT_WEBHOOK_URL missing in production mode.');
        } else {
            warnings.push('SECURITY_ALERT_WEBHOOK_URL is empty (non-production mode).');
        }
    } else if (!config.webhookIsHttps) {
        failures.push('SECURITY_ALERT_WEBHOOK_URL must be an HTTPS URL.');
    } else if (productionMode && looksLikePlaceholderWebhook(config.webhookUrl)) {
        failures.push('SECURITY_ALERT_WEBHOOK_URL looks like a placeholder. Use a real production webhook URL.');
    } else {
        const parsedWebhookUrl = parseHttpsUrl(config.webhookUrl);
        const host = parsedWebhookUrl?.hostname || '';
        if (productionMode && isLocalOrPrivateWebhookHost(host)) {
            failures.push('SECURITY_ALERT_WEBHOOK_URL must use a public non-local host in production mode.');
        } else if (!productionMode && isLocalOrPrivateWebhookHost(host)) {
            warnings.push('SECURITY_ALERT_WEBHOOK_URL points to a local/private host (allowed in non-production).');
        }
    }

    if (!config.timeoutValid) {
        if (productionMode) {
            failures.push('SECURITY_ALERT_TIMEOUT_MS must be an integer between 1000 and 10000 in production mode.');
        } else {
            warnings.push('SECURITY_ALERT_TIMEOUT_MS invalid for strict mode (expected 1000-10000).');
        }
    }

    if (!config.webhookSecretConfigured) {
        if (productionMode) {
            failures.push('SECURITY_ALERT_WEBHOOK_SECRET missing in production mode.');
        } else if (config.webhookConfigured) {
            warnings.push('SECURITY_ALERT_WEBHOOK_SECRET is empty; alerts will be unsigned/disabled.');
        }
    } else if (!config.webhookSecretStrong) {
        if (productionMode) {
            failures.push(`SECURITY_ALERT_WEBHOOK_SECRET must be at least ${MIN_SECRET_LENGTH} characters in production mode.`);
        } else {
            warnings.push(`SECURITY_ALERT_WEBHOOK_SECRET is shorter than ${MIN_SECRET_LENGTH} characters.`);
        }
    } else if (config.webhookSecretLooksPlaceholder) {
        if (productionMode) {
            failures.push('SECURITY_ALERT_WEBHOOK_SECRET looks like a placeholder. Use a real secret.');
        } else {
            warnings.push('SECURITY_ALERT_WEBHOOK_SECRET appears placeholder-like.');
        }
    }

    if (!config.webhookKeyIdValid) {
        if (productionMode) {
            failures.push('SECURITY_ALERT_WEBHOOK_KEY_ID is invalid. Use [A-Za-z0-9._-] and max length 64.');
        } else {
            warnings.push('SECURITY_ALERT_WEBHOOK_KEY_ID format invalid; expected [A-Za-z0-9._-], max 64 chars.');
        }
    }

    return {
        config,
        failures,
        warnings,
        valid: failures.length === 0,
    };
}

module.exports = {
    DEFAULT_TIMEOUT_MS,
    MIN_TIMEOUT_MS,
    MAX_TIMEOUT_MS,
    MIN_SECRET_LENGTH,
    isHttpsUrl,
    parseHttpsUrl,
    isLocalOrPrivateWebhookHost,
    looksLikePlaceholderWebhook,
    isValidWebhookKeyId,
    resolveProductionMode,
    normalizeSecurityAlertConfig,
    validateSecurityAlertConfig,
};
