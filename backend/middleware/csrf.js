const prisma = require('../prisma/client');
const {
    getCsrfTokenFromRequest,
    getSessionTokenFromRequest,
    hashSessionToken,
} = require('../lib/session');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PREFIXES = [
    '/api/auth/prelogin',
    '/api/auth/argon2/calibrate',
    '/api/auth/login',
    '/api/auth/register',
    '/api/auth/passkeys/login/options',
    '/api/auth/passkeys/login/verify',
    '/api/auth/recovery/unlock',
    '/api/auth/recovery/reset',
    '/api/auth/account-deletion/cancel',
    '/api/pwned/public-check',
    '/api/share/public/',
    '/api/billing/webhooks/provider',
];

function isCsrfExempt(pathname) {
    const path = String(pathname || '');
    return CSRF_EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix));
}

async function validateBoundSessionCsrf(req, csrfToken) {
    const sessionToken = getSessionTokenFromRequest(req);
    if (!sessionToken) return false;

    const session = await prisma.userSession.findUnique({
        where: { sessionTokenHash: hashSessionToken(sessionToken) },
        select: {
            csrfTokenHash: true,
            expiresAt: true,
            revokedAt: true,
        },
    });

    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) {
        return false;
    }

    return hashSessionToken(csrfToken) === session.csrfTokenHash;
}

async function csrfProtection(req, res, next) {
    const method = String(req.method || 'GET').toUpperCase();
    if (SAFE_METHODS.has(method)) {
        return next();
    }

    const path = String(req.path || req.originalUrl || '');
    if (isCsrfExempt(path)) {
        return next();
    }

    const cookieToken = getCsrfTokenFromRequest(req);
    const headerToken = String(req.headers['x-csrf-token'] || '').trim();

    if (!cookieToken || !headerToken || cookieToken !== headerToken) {
        return res.status(403).json({ error: 'CSRF token missing or invalid.' });
    }

    try {
        const valid = await validateBoundSessionCsrf(req, cookieToken);
        if (!valid) {
            return res.status(403).json({ error: 'CSRF token missing or invalid.' });
        }
        return next();
    } catch (error) {
        console.error(`[csrf] validation failed: ${error.message}`);
        return res.status(403).json({ error: 'CSRF token missing or invalid.' });
    }
}

module.exports = {
    csrfProtection,
};
