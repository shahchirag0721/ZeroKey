function toPositiveInt(value, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
    return parsed;
}

class AttemptLimiter {
    constructor(options = {}) {
        this.maxAttempts = toPositiveInt(options.maxAttempts, 5);
        this.blockWindowMs = toPositiveInt(options.blockWindowMs, 10 * 60 * 1000);
        this.forgetAfterMs = toPositiveInt(options.forgetAfterMs, 4 * this.blockWindowMs);
        this.maxEntries = toPositiveInt(options.maxEntries, 50000);
        this.entries = new Map();
    }

    enforceMaxEntries() {
        while (this.entries.size > this.maxEntries) {
            const oldestKey = this.entries.keys().next().value;
            if (!oldestKey) break;
            this.entries.delete(oldestKey);
        }
    }

    prune(now = Date.now()) {
        for (const [key, entry] of this.entries.entries()) {
            if (!entry) {
                this.entries.delete(key);
                continue;
            }
            if (entry.blockedUntil > now) continue;
            if ((now - entry.updatedAt) > this.forgetAfterMs) {
                this.entries.delete(key);
            }
        }
    }

    check(key, now = Date.now()) {
        if (!key) return { blocked: false, retryAfterMs: 0 };
        this.prune(now);
        const entry = this.entries.get(key);
        if (!entry) return { blocked: false, retryAfterMs: 0 };

        if (entry.blockedUntil > now) {
            return { blocked: true, retryAfterMs: entry.blockedUntil - now };
        }

        if (entry.blockedUntil > 0) {
            entry.blockedUntil = 0;
            entry.count = 0;
            entry.updatedAt = now;
            this.entries.set(key, entry);
        }

        return { blocked: false, retryAfterMs: 0 };
    }

    fail(key, now = Date.now()) {
        if (!key) return;
        this.prune(now);
        const existing = this.entries.get(key);
        const entry = existing || {
            count: 0,
            blockedUntil: 0,
            lastFailureAt: 0,
            updatedAt: now,
        };

        if (entry.blockedUntil > now) {
            entry.updatedAt = now;
            this.entries.set(key, entry);
            return;
        }

        if (entry.lastFailureAt > 0 && (now - entry.lastFailureAt) > this.blockWindowMs) {
            entry.count = 0;
        }

        entry.count += 1;
        entry.lastFailureAt = now;
        entry.updatedAt = now;

        if (entry.count >= this.maxAttempts) {
            entry.blockedUntil = now + this.blockWindowMs;
            entry.count = 0;
        }

        this.entries.set(key, entry);
        this.enforceMaxEntries();
    }

    success(key) {
        if (!key) return;
        this.entries.delete(key);
    }
}

function buildAttemptKey(...parts) {
    const normalized = parts
        .map((part) => String(part ?? '').trim().toLowerCase())
        .map((part) => part.length > 0 ? part : 'unknown');
    return normalized.join('|');
}

module.exports = {
    AttemptLimiter,
    buildAttemptKey,
    toPositiveInt,
};
