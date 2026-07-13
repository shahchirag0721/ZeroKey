const express = require('express');
const auth = require('../middleware/auth');
const { getClientIp } = require('../lib/security');
const { AttemptLimiter, buildAttemptKey, toPositiveInt } = require('../lib/attemptLimiter');

const router = express.Router();

const PWNED_RANGE_URL = 'https://api.pwnedpasswords.com/range/';
const CACHE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
const RANGE_CACHE = new Map();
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

function normalizeHash(value) {
    return String(value || '').trim().toUpperCase();
}

function isValidSha1Hash(value) {
    return /^[A-F0-9]{40}$/.test(value);
}

function parseRangeBody(body) {
    const parsed = new Map();
    const lines = String(body || '').split('\n');
    for (const line of lines) {
        const [suffixRaw, countRaw] = line.trim().split(':');
        const suffix = String(suffixRaw || '').trim().toUpperCase();
        const count = Number.parseInt(String(countRaw || '').trim(), 10);
        if (/^[A-F0-9]{35}$/.test(suffix) && Number.isFinite(count)) {
            parsed.set(suffix, count);
        }
    }
    return parsed;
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

function getCachedRange(prefix) {
    const cached = RANGE_CACHE.get(prefix);
    if (!cached) return null;
    if (Date.now() - cached.cachedAt > CACHE_TTL_MS) {
        RANGE_CACHE.delete(prefix);
        return null;
    }
    return cached.data;
}

async function fetchPwnedRange(prefix) {
    const cached = getCachedRange(prefix);
    if (cached) return { data: cached, source: 'cache' };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        const res = await fetch(`${PWNED_RANGE_URL}${prefix}`, {
            headers: {
                'Add-Padding': 'true',
                'User-Agent': 'ZeroKey-PwnedPasswords/1.0',
            },
            signal: controller.signal,
        });

        if (!res.ok) {
            throw new Error(`Range request failed (${res.status})`);
        }

        const text = await res.text();
        const parsed = parseRangeBody(text);
        RANGE_CACHE.set(prefix, { cachedAt: Date.now(), data: parsed });
        return { data: parsed, source: 'hibp' };
    } finally {
        clearTimeout(timeout);
    }
}

async function resolveSingleHash(sha1Hash) {
    const normalizedHash = normalizeHash(sha1Hash);
    const prefix = normalizedHash.slice(0, 5);
    const suffix = normalizedHash.slice(5);
    const { data, source } = await fetchPwnedRange(prefix);
    const count = data.get(suffix) || 0;
    return {
        sha1Hash: normalizedHash,
        pwned: count > 0,
        count,
        source,
    };
}

router.post('/check', auth, async (req, res) => {
    try {
        const sha1Hash = normalizeHash(req.body?.sha1Hash);
        if (!isValidSha1Hash(sha1Hash)) {
            return res.status(400).json({ error: 'sha1Hash must be a valid 40-char SHA-1 hex string.' });
        }

        try {
            const result = await resolveSingleHash(sha1Hash);
            return res.json({
                ...result,
                unavailable: false,
                checkedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.warn(`[pwned] check failed: ${error.message}`);
            return res.json({
                sha1Hash,
                pwned: false,
                count: 0,
                source: 'unavailable',
                unavailable: true,
                checkedAt: new Date().toISOString(),
            });
        }
    } catch (error) {
        console.error(`[pwned] unexpected error: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/public-check', async (req, res) => {
    try {
        const attemptKey = buildPublicCheckAttemptKey(req);
        const state = publicCheckLimiter.check(attemptKey);
        if (state.blocked) {
            return sendRateLimited(res, state.retryAfterMs);
        }

        const sha1Hash = normalizeHash(req.body?.sha1Hash);
        if (!isValidSha1Hash(sha1Hash)) {
            publicCheckLimiter.fail(attemptKey);
            return res.status(400).json({ error: 'sha1Hash must be a valid 40-char SHA-1 hex string.' });
        }

        try {
            const result = await resolveSingleHash(sha1Hash);
            publicCheckLimiter.success(attemptKey);
            return res.json({
                ...result,
                unavailable: false,
                checkedAt: new Date().toISOString(),
            });
        } catch (error) {
            console.warn(`[pwned] public-check failed: ${error.message}`);
            publicCheckLimiter.fail(attemptKey);
            return res.json({
                sha1Hash,
                pwned: false,
                count: 0,
                source: 'unavailable',
                unavailable: true,
                checkedAt: new Date().toISOString(),
            });
        }
    } catch (error) {
        console.error(`[pwned] public-check unexpected error: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

router.post('/batch', auth, async (req, res) => {
    try {
        const input = Array.isArray(req.body?.sha1Hashes) ? req.body.sha1Hashes : [];
        const normalized = Array.from(new Set(input.map(normalizeHash))).filter(Boolean);
        if (normalized.length === 0) {
            return res.json({ results: {}, unavailable: false, source: 'hibp' });
        }
        if (normalized.length > 200) {
            return res.status(400).json({ error: 'Maximum 200 hashes per batch request.' });
        }
        if (normalized.some((hash) => !isValidSha1Hash(hash))) {
            return res.status(400).json({ error: 'All entries in sha1Hashes must be valid 40-char SHA-1 hex strings.' });
        }

        const results = {};
        let unavailable = false;
        let source = 'hibp';

        const prefixes = Array.from(new Set(normalized.map((hash) => hash.slice(0, 5))));
        const rangeMap = new Map();
        for (const prefix of prefixes) {
            try {
                const range = await fetchPwnedRange(prefix);
                rangeMap.set(prefix, range.data);
                if (range.source === 'cache' && source !== 'hibp') {
                    source = 'cache';
                }
            } catch (error) {
                unavailable = true;
                source = 'unavailable';
                console.warn(`[pwned] batch range fetch failed for ${prefix}: ${error.message}`);
                break;
            }
        }

        for (const hash of normalized) {
            if (unavailable) {
                results[hash] = { pwned: false, count: 0 };
                continue;
            }
            const rangeData = rangeMap.get(hash.slice(0, 5));
            const count = rangeData?.get(hash.slice(5)) || 0;
            results[hash] = { pwned: count > 0, count };
        }

        return res.json({
            results,
            unavailable,
            source,
            checkedAt: new Date().toISOString(),
        });
    } catch (error) {
        console.error(`[pwned] batch error: ${error.message}`);
        return res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
