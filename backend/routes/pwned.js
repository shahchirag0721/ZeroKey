const { logFailure } = require('../lib/secretSecurity');
const express = require('express');
const auth = require('../middleware/auth');
const { getClientIp } = require('../lib/security');
const { AttemptLimiter, buildAttemptKey, toPositiveInt } = require('../lib/attemptLimiter');
const { TtlCache } = require('../lib/ttlCache');
const { createPwnedRangeRedisCache, MAX_BODY_BYTES } = require('../lib/pwnedRangeRedisCache');
const { readLimitedResponseText, discardResponseBody } = require('../lib/responseBodyLimit');

const router = express.Router();

const PWNED_RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 14_000;
const RETRY_WINDOW_MS = 3_000;
const TRANSIENT_UPSTREAM_STATUSES = new Set([502, 503, 504]);
const RANGE_CACHE = new TtlCache({ ttlMs: CACHE_TTL_MS, maxEntries: 500 });
const sharedRangeCache = createPwnedRangeRedisCache({
    url: process.env.REDIS_URL,
    caFile: process.env.REDIS_CA_FILE,
    nodeEnv: process.env.NODE_ENV,
    ttlMs: CACHE_TTL_MS,
});
const pendingRanges = new Map();
const PUBLIC_CHECK_MAX_ATTEMPTS = toPositiveInt(process.env.PWNED_PUBLIC_MAX_ATTEMPTS, 80);
const PUBLIC_CHECK_BLOCK_WINDOW_MS = toPositiveInt(process.env.PWNED_PUBLIC_BLOCK_WINDOW_MS, 60 * 1000);
const PUBLIC_CHECK_FORGET_AFTER_MS = toPositiveInt(
    process.env.PWNED_PUBLIC_FORGET_AFTER_MS,
    10 * PUBLIC_CHECK_BLOCK_WINDOW_MS
);
const publicCheckLimiter = new AttemptLimiter({
    maxAttempts: PUBLIC_CHECK_MAX_ATTEMPTS,
    blockWindowMs: PUBLIC_CHECK_BLOCK_WINDOW_MS,
    forgetAfterMs: PUBLIC_CHECK_FORGET_AFTER_MS,
});

const MAX_BATCH_PREFIXES = 12;
const PREFIX_PATTERN = /^[A-F0-9]{5}$/i;

function readPrefixes(body, batch) {
    const field = batch ? 'prefixes' : 'prefix';
    if (!body || Object.keys(body).length !== 1 || !Object.hasOwn(body, field)) return null;
    const input = batch ? body.prefixes : [body.prefix];
    if (!Array.isArray(input) || !input.length || input.length > MAX_BATCH_PREFIXES
        || input.some(value => typeof value !== 'string' || value.length !== 5 || !PREFIX_PATTERN.test(value))) return null;
    return Array.from(new Set(input.map(value => value.toUpperCase())));
}

function parseRangeBody(body) {
    const parsed = new Map();
    for (const line of body.split('\n')) {
        if (!line.trim()) continue;
        const match = /^([A-F0-9]{35}):(\d+)$/i.exec(line.trim());
        if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
        const suffix = match[1].toUpperCase();
        if (parsed.has(suffix)) return null;
        parsed.set(suffix, Number(match[2]));
    }
    return parsed.size ? parsed : null;
}

function buildPublicCheckAttemptKey(req) {
    return buildAttemptKey('pwned_public_check', getClientIp(req));
}

function sendRateLimited(res, retryAfterMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
        error: `Too many password-breach checks. Try again in ${retryAfterSeconds} seconds.`,
        retryAfterSeconds,
    });
}

async function loadPwnedRange(prefix) {
    const shared = await sharedRangeCache.get(prefix);
    if (shared) {
        const data = parseRangeBody(shared.body);
        if (data) {
            RANGE_CACHE.set(prefix, { data, expiresAt: shared.expiresAt });
            return { data, source: 'cache' };
        }
    }

    const startedAt = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const request = () => fetch(`${PWNED_RANGE_URL}${prefix}`, {
            headers: {
                'Add-Padding': 'true',
                'User-Agent': 'ZeroKey-PwnedPasswords/1.0',
            },
            redirect: 'error',
            signal: controller.signal,
        });
        let res;
        try {
            res = await request();
        } catch (error) {
            // Retry an early transport failure once within the same total deadline.
            if (!(error instanceof TypeError) || controller.signal.aborted ||
                performance.now() - startedAt >= RETRY_WINDOW_MS) throw error;
        }
        if (!res) {
            res = await request();
        } else if (TRANSIENT_UPSTREAM_STATUSES.has(res.status) &&
            performance.now() - startedAt < RETRY_WINDOW_MS) {
            await discardResponseBody(res);
            res = await request();
        }

        if (!res.ok) {
            await discardResponseBody(res);
            throw new Error(`Range request failed (${res.status})`);
        }

        const text = await readLimitedResponseText(res, MAX_BODY_BYTES);
        const parsed = parseRangeBody(text);
        if (!parsed) throw new Error('Password breach provider returned an invalid range.');
        const expiresAt = Date.now() + CACHE_TTL_MS;
        RANGE_CACHE.set(prefix, { data: parsed, expiresAt });
        await sharedRangeCache.set(prefix, { body: text, expiresAt });
        return { data: parsed, source: 'hibp' };
    } finally {
        clearTimeout(timeout);
    }
}

async function fetchPwnedRange(prefix) {
    const local = RANGE_CACHE.get(prefix);
    if (local && local.expiresAt > Date.now()) return { data: local.data, source: 'cache' };
    const pending = pendingRanges.get(prefix);
    if (pending) return pending;
    if (pendingRanges.size >= 128) throw new Error('Password breach lookup capacity reached.');
    const loading = loadPwnedRange(prefix);
    pendingRanges.set(prefix, loading);
    try {
        return await loading;
    } finally {
        pendingRanges.delete(prefix);
    }
}

async function sendRange(req, res) {
    const prefixes = readPrefixes(req.body, false);
    if (!prefixes) return res.status(400).json({ error: 'Provide one five-character hexadecimal prefix.' });
    res.setHeader('Cache-Control', 'no-store');
    try {
        const { data, source } = await fetchPwnedRange(prefixes[0]);
        return res.json({ entries: Array.from(data), unavailable: false, source });
    } catch {
        logFailure('[pwned] range lookup failed');
        return res.json({ unavailable: true, source: 'unavailable' });
    }
}

router.post('/check', auth, sendRange);

router.post('/public-check', (req, res) => {
    const attemptKey = buildPublicCheckAttemptKey(req);
    const state = publicCheckLimiter.check(attemptKey);
    if (state.blocked) return sendRateLimited(res, state.retryAfterMs);
    publicCheckLimiter.fail(attemptKey);
    return sendRange(req, res);
});

router.post('/batch', auth, async (req, res) => {
    const prefixes = readPrefixes(req.body, true);
    if (!prefixes) return res.status(400).json({ error: 'Provide 1 to 12 five-character hexadecimal prefixes.' });
    res.setHeader('Cache-Control', 'no-store');
    const settled = await Promise.allSettled(prefixes.map(async prefix => {
        const { data } = await fetchPwnedRange(prefix);
        return [prefix, Array.from(data)];
    }));
    const ranges = Object.fromEntries(settled.filter(result => result.status === 'fulfilled').map(result => result.value));
    const unavailable = Object.keys(ranges).length !== prefixes.length;
    if (unavailable) logFailure('[pwned] batch range lookup failed');
    return res.json({ ranges, unavailable });
});

router.closeCache = sharedRangeCache.close;
module.exports = router;
