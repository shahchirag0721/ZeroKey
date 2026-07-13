const crypto = require('node:crypto');

const {
    SIGNATURE_VERSION,
    createAlertSignature,
    normalizeAlertSecret,
} = require('./securityAlertSigning');

const HEADER_TIMESTAMP = 'x-zerokey-alert-timestamp';
const HEADER_SIGNATURE = 'x-zerokey-alert-signature';
const HEADER_KEY_ID = 'x-zerokey-alert-key-id';

const DEFAULT_MAX_SKEW_SECONDS = 5 * 60;
const DEFAULT_REPLAY_TTL_SECONDS = 5 * 60;
const DEFAULT_REPLAY_MAX_ENTRIES = 5000;

function getHeaderValue(headers, name) {
    if (!headers || typeof headers !== 'object') return '';
    const target = String(name || '').trim().toLowerCase();
    if (!target) return '';

    for (const [key, value] of Object.entries(headers)) {
        if (String(key || '').trim().toLowerCase() !== target) continue;
        if (Array.isArray(value)) {
            return String(value[0] || '').trim();
        }
        return String(value || '').trim();
    }

    return '';
}

function parseSignatureHeader(value) {
    const raw = String(value || '').trim();
    if (!raw) {
        return {
            ok: false,
            code: 'missing_signature',
            version: '',
            signatureHex: '',
        };
    }

    const match = raw.match(/^([a-z0-9]+)=([a-f0-9]{64})$/i);
    if (!match) {
        return {
            ok: false,
            code: 'invalid_signature_format',
            version: '',
            signatureHex: '',
        };
    }

    return {
        ok: true,
        code: 'ok',
        version: String(match[1] || '').toLowerCase(),
        signatureHex: String(match[2] || '').toLowerCase(),
    };
}

function normalizePositiveInteger(value, fallback, min, max) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed)) return fallback;
    if (parsed < min) return min;
    if (parsed > max) return max;
    return parsed;
}

function timingSafeHexEqual(leftHex, rightHex) {
    const left = String(leftHex || '').trim().toLowerCase();
    const right = String(rightHex || '').trim().toLowerCase();
    if (!left || !right || left.length !== right.length) return false;
    if (!/^[a-f0-9]+$/.test(left) || !/^[a-f0-9]+$/.test(right)) return false;

    try {
        const leftBytes = Buffer.from(left, 'hex');
        const rightBytes = Buffer.from(right, 'hex');
        if (leftBytes.length !== rightBytes.length) return false;
        return crypto.timingSafeEqual(leftBytes, rightBytes);
    } catch {
        return false;
    }
}

function buildReplayId({ timestamp, signatureHex, keyId }) {
    const safeTimestamp = String(timestamp || '').trim();
    const safeSignature = String(signatureHex || '').trim().toLowerCase();
    const safeKeyId = String(keyId || '').trim();
    if (!safeTimestamp || !safeSignature) return '';

    return crypto
        .createHash('sha256')
        .update(`${safeTimestamp}|${safeSignature}|${safeKeyId}`, 'utf8')
        .digest('hex');
}

function createInMemoryReplayGuard(options = {}) {
    const ttlSeconds = normalizePositiveInteger(
        options.ttlSeconds,
        DEFAULT_REPLAY_TTL_SECONDS,
        1,
        24 * 60 * 60
    );
    const maxEntries = normalizePositiveInteger(
        options.maxEntries,
        DEFAULT_REPLAY_MAX_ENTRIES,
        100,
        200000
    );
    const entries = new Map();

    function prune(nowMs = Date.now()) {
        for (const [id, expiresAtMs] of entries.entries()) {
            if (expiresAtMs <= nowMs) {
                entries.delete(id);
            }
        }
    }

    return {
        checkAndStore(id, nowMs = Date.now(), ttlOverrideSeconds = ttlSeconds) {
            const replayId = String(id || '').trim();
            if (!replayId) return false;

            const ttl = normalizePositiveInteger(
                ttlOverrideSeconds,
                ttlSeconds,
                1,
                24 * 60 * 60
            );

            prune(nowMs);
            const current = entries.get(replayId);
            if (typeof current === 'number' && current > nowMs) {
                return false;
            }

            while (entries.size >= maxEntries) {
                const oldestKey = entries.keys().next().value;
                if (!oldestKey) break;
                entries.delete(oldestKey);
            }

            entries.set(replayId, nowMs + (ttl * 1000));
            return true;
        },
        clear() {
            entries.clear();
        },
        size() {
            prune(Date.now());
            return entries.size;
        },
    };
}

function buildFailure(code, message, status, extra = {}) {
    return {
        ok: false,
        code,
        message,
        status,
        ...extra,
    };
}

function verifySignedSecurityAlertRequest(options = {}) {
    const headers = options.headers || {};
    const rawBody = String(options.rawBody || '');
    const expectedKeyId = String(options.expectedKeyId || '').trim();
    const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
    const maxSkewSeconds = normalizePositiveInteger(
        options.maxSkewSeconds,
        DEFAULT_MAX_SKEW_SECONDS,
        1,
        24 * 60 * 60
    );
    const replayTtlSeconds = normalizePositiveInteger(
        options.replayTtlSeconds,
        DEFAULT_REPLAY_TTL_SECONDS,
        1,
        24 * 60 * 60
    );
    const secret = normalizeAlertSecret(options.secret);

    const timestampRaw = getHeaderValue(headers, HEADER_TIMESTAMP);
    if (!timestampRaw) {
        return buildFailure('missing_timestamp', `${HEADER_TIMESTAMP} header is required.`, 400);
    }
    if (!/^\d{1,16}$/.test(timestampRaw)) {
        return buildFailure('invalid_timestamp', `${HEADER_TIMESTAMP} must be a unix timestamp in seconds.`, 400);
    }

    const timestampSeconds = Number.parseInt(timestampRaw, 10);
    if (!Number.isFinite(timestampSeconds) || timestampSeconds <= 0) {
        return buildFailure('invalid_timestamp', `${HEADER_TIMESTAMP} must be a positive unix timestamp.`, 400);
    }

    const nowSeconds = Math.floor(nowMs / 1000);
    const ageSeconds = Math.abs(nowSeconds - timestampSeconds);
    if (ageSeconds > maxSkewSeconds) {
        return buildFailure(
            'timestamp_out_of_range',
            `Timestamp outside allowed skew window (${maxSkewSeconds}s).`,
            401,
            { ageSeconds }
        );
    }

    const parsedSignature = parseSignatureHeader(getHeaderValue(headers, HEADER_SIGNATURE));
    if (!parsedSignature.ok) {
        const message = parsedSignature.code === 'missing_signature'
            ? `${HEADER_SIGNATURE} header is required.`
            : `${HEADER_SIGNATURE} must look like "${SIGNATURE_VERSION}=<hex>".`;
        return buildFailure(parsedSignature.code, message, 400);
    }

    if (parsedSignature.version !== SIGNATURE_VERSION) {
        return buildFailure(
            'unsupported_signature_version',
            `Unsupported signature version "${parsedSignature.version}".`,
            400
        );
    }

    const expectedSignature = createAlertSignature({
        body: rawBody,
        timestamp: timestampRaw,
        secret,
    });
    if (!expectedSignature) {
        return buildFailure(
            'missing_secret',
            'Receiver secret is missing or invalid.',
            500
        );
    }

    if (!timingSafeHexEqual(parsedSignature.signatureHex, expectedSignature)) {
        return buildFailure('signature_mismatch', 'Webhook signature verification failed.', 401);
    }

    const keyId = getHeaderValue(headers, HEADER_KEY_ID);
    if (expectedKeyId && keyId !== expectedKeyId) {
        return buildFailure('key_id_mismatch', `${HEADER_KEY_ID} mismatch.`, 401, {
            expectedKeyId,
            receivedKeyId: keyId || null,
        });
    }

    const replayId = buildReplayId({
        timestamp: timestampRaw,
        signatureHex: parsedSignature.signatureHex,
        keyId: keyId || expectedKeyId,
    });

    const replayGuard = options.replayGuard;
    if (replayGuard && typeof replayGuard.checkAndStore === 'function') {
        const accepted = replayGuard.checkAndStore(replayId, nowMs, replayTtlSeconds);
        if (!accepted) {
            return buildFailure('replay_detected', 'Replay request rejected.', 401, { replayId });
        }
    }

    return {
        ok: true,
        code: 'ok',
        status: 200,
        message: 'Signature verified.',
        timestamp: timestampRaw,
        ageSeconds,
        keyId: keyId || null,
        replayId,
        signatureVersion: parsedSignature.version,
    };
}

module.exports = {
    HEADER_TIMESTAMP,
    HEADER_SIGNATURE,
    HEADER_KEY_ID,
    DEFAULT_MAX_SKEW_SECONDS,
    DEFAULT_REPLAY_TTL_SECONDS,
    getHeaderValue,
    parseSignatureHeader,
    buildReplayId,
    createInMemoryReplayGuard,
    verifySignedSecurityAlertRequest,
};
