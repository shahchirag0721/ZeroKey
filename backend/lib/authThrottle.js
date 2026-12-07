const { requireSecret } = require('./secretSecurity');
const { createHmac, randomUUID } = require('node:crypto');
const path = require('node:path');
const { isPostgresqlUrl } = require('../prisma/databaseUrl');
const { toPositiveInt } = require('./attemptLimiter');

function hashBucket(key, scope, subject) {
    return createHmac('sha256', key).update(JSON.stringify([scope, subject])).digest('hex');
}

function nextAuthAttempt(row, now, policy) {
    const until = Number(row?.until_ms || 0);
    if (until > now) return { allowed: false, retryAfterMs: until - now };
    const previous = Number(row?.expires_ms || 0) > now ? row : null;
    const count = (previous?.count || 0) + 1;
    let tier = previous?.tier || 0;
    let penalty = 0;
    const windowEnd = Number(previous?.expires_ms || 0) || now + policy.baseMs;
    if (count >= policy.maxAttempts) {
        penalty = policy.fixedWindow ? windowEnd - now : Math.min(policy.maxMs, policy.baseMs * 2 ** tier);
        tier = Math.min(30, tier + 1);
    }
    const untilMs = penalty ? now + penalty : 0;
    return {
        allowed: true,
        retryAfterMs: penalty,
        count: penalty ? 0 : count,
        tier,
        untilMs,
        expiresMs: policy.fixedWindow ? windowEnd : Math.max(now, untilMs) + policy.forgetMs,
        revision: randomUUID(),
    };
}

function createAuthThrottle(db, { key, maxAttempts, baseMs, maxMs, forgetMs }) {
    db.exec(`
        CREATE TABLE IF NOT EXISTS auth_attempts (
            bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, tier INTEGER NOT NULL,
            until_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL, revision TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS auth_attempts_expiry ON auth_attempts(expires_ms);
    `);
    const read = db.prepare('SELECT * FROM auth_attempts WHERE bucket = ?');
    const write = db.prepare(`
        INSERT INTO auth_attempts VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(bucket) DO UPDATE SET count=excluded.count, tier=excluded.tier,
        until_ms=excluded.until_ms, expires_ms=excluded.expires_ms, revision=excluded.revision
    `);
    const clear = db.prepare('DELETE FROM auth_attempts WHERE bucket = ? AND revision = ?');
    const prune = db.prepare('DELETE FROM auth_attempts WHERE bucket IN (SELECT bucket FROM auth_attempts WHERE expires_ms <= ? LIMIT 500)');
    const bucketFor = (scope, subject) => hashBucket(key, scope, subject);
    let nextPruneMs = 0;
    const take = db.transaction((bucket, now, policy) => {
        if (now >= nextPruneMs) {
            prune.run(now);
            nextPruneMs = now + 60_000;
        }
        const result = nextAuthAttempt(read.get(bucket), now, policy);
        if (!result.allowed) return result;
        const { count, tier, untilMs, expiresMs, revision, retryAfterMs } = result;
        write.run(bucket, count, tier, untilMs, expiresMs, revision);
        return {
            allowed: true,
            retryAfterMs,
            // A valid response may not erase another, newer verification attempt.
            success: () => clear.run(bucket, revision),
        };
    });
    return {
        remaining(scope, subject, now = Date.now()) {
            return Math.max(0, (read.get(bucketFor(scope, subject))?.until_ms || 0) - now);
        },
        reserve(scope, subject, now = Date.now(), policy = { maxAttempts, baseMs, maxMs, forgetMs }) {
            return take.immediate(bucketFor(scope, subject), now, policy);
        },
        close() {
            db.close();
        },
    };
}

function createPostgresqlThrottle(prisma, { key, maxAttempts, baseMs, maxMs, forgetMs }) {
    const bucketFor = (scope, subject) => hashBucket(key, scope, subject);
    let nextPruneMs = 0;
    return {
        async remaining(scope, subject, now = Date.now()) {
            const [row] = await prisma.$queryRaw`
                SELECT until_ms FROM public.auth_attempts WHERE bucket = ${bucketFor(scope, subject)}
            `;
            return Math.max(0, Number(row?.until_ms || 0) - now);
        },
        async reserve(scope, subject, now = Date.now(), policy = { maxAttempts, baseMs, maxMs, forgetMs }) {
            const bucket = bucketFor(scope, subject);
            if (now >= nextPruneMs) {
                nextPruneMs = now + 60_000;
                await prisma.$executeRaw`
                    DELETE FROM public.auth_attempts
                    WHERE bucket IN (
                        SELECT bucket FROM public.auth_attempts WHERE expires_ms <= ${now}
                        ORDER BY expires_ms, bucket LIMIT 500 FOR UPDATE SKIP LOCKED
                    )
                `;
            }
            const result = await prisma.$transaction(async (tx) => {
                await tx.$executeRaw`
                    INSERT INTO public.auth_attempts (bucket, count, tier, until_ms, expires_ms, revision)
                    VALUES (${bucket}, 0, 0, 0, 0, '') ON CONFLICT (bucket) DO NOTHING
                `;
                const [row] = await tx.$queryRaw`
                    SELECT count, tier, until_ms, expires_ms FROM public.auth_attempts
                    WHERE bucket = ${bucket} FOR UPDATE
                `;
                // A concurrent successful request can remove the row after the insert finds it.
                if (!row) return null;
                const next = nextAuthAttempt(row, now, policy);
                if (!next.allowed) return next;
                await tx.$executeRaw`
                    UPDATE public.auth_attempts
                    SET count = ${next.count}, tier = ${next.tier}, until_ms = ${next.untilMs},
                        expires_ms = ${next.expiresMs}, revision = ${next.revision}
                    WHERE bucket = ${bucket}
                `;
                return next;
            });
            if (!result) {
                // A concurrent reset raced this reservation. Ask the caller to retry.
                return { allowed: false, retryAfterMs: 1000 };
            }
            if (!result.allowed) return result;
            return {
                allowed: true,
                retryAfterMs: result.retryAfterMs,
                success: () => prisma.$executeRaw`
                    DELETE FROM public.auth_attempts WHERE bucket = ${bucket} AND revision = ${result.revision}
                `,
            };
        },
    };
}

let sharedThrottle;
function getAuthThrottle() {
    if (sharedThrottle) return sharedThrottle;
    const key = requireSecret('AUTH_ATTEMPT_HASH_KEY', 'JWT_SECRET');
    const baseMs = toPositiveInt(process.env.AUTH_BLOCK_WINDOW_MS, 30_000);
    const policy = {
        key,
        maxAttempts: toPositiveInt(process.env.AUTH_MAX_FAILED_ATTEMPTS, 5),
        baseMs,
        maxMs: Math.max(baseMs, toPositiveInt(process.env.AUTH_MAX_BLOCK_MS, 900_000)),
        forgetMs: toPositiveInt(process.env.AUTH_FORGET_AFTER_MS, 3_600_000),
    };
    if (isPostgresqlUrl(process.env.DATABASE_URL)) {
        sharedThrottle = createPostgresqlThrottle(require('../prisma/client'), policy);
        return sharedThrottle;
    }
    const configuredPath = process.env.AUTH_ATTEMPT_DB_PATH?.trim();
    const databaseFile = String(process.env.DATABASE_URL || '').replace(/^file:/, '');
    if ((!configuredPath && (!databaseFile || databaseFile === ':memory:' || databaseFile.includes('://'))) || configuredPath === ':memory:') {
        throw new Error('A durable AUTH_ATTEMPT_DB_PATH is required.');
    }
    const filename = path.resolve(configuredPath || databaseFile + '.auth-attempts');
    const Database = require('better-sqlite3');
    const db = new Database(filename, { timeout: 2000 });
    try {
        db.pragma('journal_mode = WAL');
        sharedThrottle = createAuthThrottle(db, policy);
    } catch (error) {
        db.close();
        throw error;
    }
    return sharedThrottle;
}

function closeAuthThrottle() {
    sharedThrottle?.close?.();
    sharedThrottle = undefined;
}

module.exports = { createAuthThrottle, createPostgresqlThrottle, getAuthThrottle, closeAuthThrottle };
