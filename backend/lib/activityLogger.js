const { logFailure, redactSensitiveText } = require('./secretSecurity');
const prisma = require('../prisma/client');
const { getClientIp } = require('./security');
const { normalizeSecurityAlertConfig } = require('./securityAlertConfig');
const { createSignedAlertHeaders } = require('./securityAlertSigning');
const { requestPublicHttps } = require('./publicHttpsRequest');

const SENSITIVE_METADATA_KEYS = [
    'password',
    'secret',
    'token',
    'privatekey',
    'recoverykey',
    'recoverycode',
    'otp',
    'passphrase',
    'seed',
    'mnemonic',
    'masterpassword',
    'authsecret',
    'vaultkey',
    'email',
    'ciphertext',
    'nonce',
];
const MAX_METADATA_DEPTH = 4;
const MAX_METADATA_KEYS = 40;
const MAX_METADATA_ARRAY_ITEMS = 25;
const MAX_METADATA_STRING_LENGTH = 220;
const SECURITY_ALERT_CONFIG = normalizeSecurityAlertConfig(process.env);
const SECURITY_ALERT_WEBHOOK_URL = SECURITY_ALERT_CONFIG.webhookUrl;
const SECURITY_ALERT_TIMEOUT_MS = SECURITY_ALERT_CONFIG.timeoutMs;
const SECURITY_ALERT_WEBHOOK_SECRET = SECURITY_ALERT_CONFIG.webhookSecret;
const SECURITY_ALERT_WEBHOOK_KEY_ID = SECURITY_ALERT_CONFIG.webhookKeyId;
const SECURITY_ALERT_WEBHOOK_ENABLED = (
    SECURITY_ALERT_CONFIG.webhookConfigured
    && SECURITY_ALERT_CONFIG.webhookIsHttps
    && SECURITY_ALERT_CONFIG.webhookSecretConfigured
    && SECURITY_ALERT_CONFIG.webhookSecretStrong
);

if (SECURITY_ALERT_CONFIG.webhookConfigured && !SECURITY_ALERT_CONFIG.webhookIsHttps) {
    console.warn('[activity] SECURITY_ALERT_WEBHOOK_URL ignored because it is not HTTPS.');
}
if (SECURITY_ALERT_CONFIG.webhookConfigured && !SECURITY_ALERT_CONFIG.webhookSecretConfigured) {
    console.warn('[activity] SECURITY_ALERT_WEBHOOK_URL configured but SECURITY_ALERT_WEBHOOK_SECRET is missing.');
}
if (SECURITY_ALERT_CONFIG.webhookConfigured && SECURITY_ALERT_CONFIG.webhookSecretConfigured && !SECURITY_ALERT_CONFIG.webhookSecretStrong) {
    console.warn('[activity] SECURITY_ALERT_WEBHOOK_SECRET is too short; alert delivery disabled.');
}
const ALERTABLE_CATEGORIES = new Set(['auth', 'security', 'recovery', 'share', 'emergency']);

function getHeaderValue(req, headerName) {
    const header = req?.headers?.[headerName];
    if (Array.isArray(header)) {
        return header[0] || null;
    }
    return typeof header === 'string' ? header : null;
}

function getDeviceIdFromRequest(req) {
    const headerValue = getHeaderValue(req, 'x-device-id');
    if (!headerValue) return null;
    const trimmed = headerValue.trim();
    if (!trimmed) return null;
    return trimmed.slice(0, 128);
}

function normalizeMetadataKey(input) {
    return String(input || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveMetadataKey(key) {
    const normalized = normalizeMetadataKey(key);
    return SENSITIVE_METADATA_KEYS.some((entry) => normalized.includes(entry));
}

function clampMetadataString(value) {
    const trimmed = redactSensitiveText(String(value || '')).trim();
    if (trimmed.length <= MAX_METADATA_STRING_LENGTH) return trimmed;
    return `${trimmed.slice(0, MAX_METADATA_STRING_LENGTH)}...`;
}

function sanitizeMetadataValue(value, depth = 0) {
    if (value === undefined || value === null) return null;
    if (depth >= MAX_METADATA_DEPTH) return '[truncated]';

    if (typeof value === 'string') return clampMetadataString(value);
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'boolean') return value;

    if (Array.isArray(value)) {
        return value
            .slice(0, MAX_METADATA_ARRAY_ITEMS)
            .map((entry) => sanitizeMetadataValue(entry, depth + 1));
    }

    if (typeof value === 'object') {
        const output = {};
        const entries = Object.entries(value).slice(0, MAX_METADATA_KEYS);
        for (const [key, entryValue] of entries) {
            output[key] = isSensitiveMetadataKey(key)
                ? '[redacted]'
                : sanitizeMetadataValue(entryValue, depth + 1);
        }
        return output;
    }

    return null;
}

function toMetadataJson(metadata) {
    if (metadata === undefined || metadata === null) return null;
    try {
        return JSON.stringify(sanitizeMetadataValue(metadata, 0));
    } catch {
        return null;
    }
}

function shouldEmitSecurityAlert({ category, status }) {
    if (!SECURITY_ALERT_WEBHOOK_ENABLED) return false;
    const safeCategory = String(category || '').trim().toLowerCase();
    const safeStatus = String(status || '').trim().toLowerCase();
    if (safeStatus === 'failed' || safeStatus === 'warning') {
        return true;
    }
    return ALERTABLE_CATEGORIES.has(safeCategory) && safeStatus === 'critical';
}

async function emitSecurityAlert(alertPayload) {
    if (!SECURITY_ALERT_WEBHOOK_ENABLED) return;

    const payloadBody = JSON.stringify(alertPayload);
    const signed = createSignedAlertHeaders({
        body: payloadBody,
        secret: SECURITY_ALERT_WEBHOOK_SECRET,
        keyId: SECURITY_ALERT_WEBHOOK_KEY_ID,
    });
    if (!signed.signature) {
        return;
    }

    const response = await requestPublicHttps(SECURITY_ALERT_WEBHOOK_URL, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...signed.headers,
        },
        body: payloadBody,
        signal: AbortSignal.timeout(SECURITY_ALERT_TIMEOUT_MS),
    });
    if (!response.ok) {
        throw new Error(`Security alert delivery failed with HTTP ${response.status}.`);
    }
}

async function emitOutOfBandSecurityAlert(alertPayload) {
    if (!SECURITY_ALERT_WEBHOOK_ENABLED) {
        return {
            delivered: false,
            reason: 'webhook_disabled',
        };
    }

    try {
        await emitSecurityAlert(alertPayload);
        return {
            delivered: true,
            reason: 'ok',
        };
    } catch (error) {
        return {
            delivered: false,
            reason: error?.message || 'delivery_failed',
        };
    }
}

function looksLikeEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim().toLowerCase());
}

function maskEmailValue(email) {
    const normalized = String(email || '').trim().toLowerCase();
    const [user, domain] = normalized.split('@');
    if (!user || !domain) return 'hidden-email';
    if (user.length <= 2) return `${user[0] || '*'}*@${domain}`;
    return `${user.slice(0, 2)}***@${domain}`;
}

function sanitizeTargetLabel(targetType, targetLabel) {
    if (typeof targetLabel !== 'string') return null;
    const trimmed = targetLabel.trim();
    if (!trimmed) return null;
    if (String(targetType || '').toLowerCase() === 'email' || looksLikeEmail(trimmed)) {
        return maskEmailValue(trimmed);
    }
    return trimmed.slice(0, 256);
}

async function persistActivityEvent({
    prismaClient = prisma,
    userId,
    category,
    action,
    status = 'success',
    targetType = null,
    targetId = null,
    targetLabel = null,
    metadata = null,
    req = null,
    emitAlert = true,
}) {
    if (!userId || !category || !action) throw new Error('Incomplete activity event.');

    const safeTargetLabel = sanitizeTargetLabel(targetType, targetLabel);
    const sanitizedMetadata = sanitizeMetadataValue(metadata, 0);
    await prismaClient.activityEvent.create({
        data: {
            userId,
            category,
            action,
            status,
            targetType,
            targetId,
            targetLabel: safeTargetLabel,
            ipAddress: getClientIp(req),
            userAgent: getHeaderValue(req, 'user-agent'),
            deviceId: getDeviceIdFromRequest(req),
            metadataJson: toMetadataJson(sanitizedMetadata),
        },
    });

    // A transactional caller must only dispatch its alert after commit.
    return () => {
        if (emitAlert && shouldEmitSecurityAlert({ category, status })) {
            void emitSecurityAlert({
                source: 'zerokey_activity',
                occurredAt: new Date().toISOString(),
                category,
                action,
                status,
                userId,
                targetType,
                targetId,
                targetLabel: safeTargetLabel,
                metadata: sanitizedMetadata,
            }).catch(() => {
                logFailure('[activity] alert hook failed');
            });
        }
    };
}

async function logActivityEvent(options) {
    if (!options?.userId || !options.category || !options.action) return;
    try {
        const notify = await persistActivityEvent(options);
        notify();
    } catch {
        logFailure('[activity] log failed');
    }
}

module.exports = {
    logActivityEvent,
    persistActivityEvent,
    emitOutOfBandSecurityAlert,
    getDeviceIdFromRequest,
    getHeaderValue,
};
