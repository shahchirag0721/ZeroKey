const prisma = require('../prisma/client');
const { logFailure } = require('../lib/secretSecurity');
const { requiresSessionCsrf } = require('../lib/apiRoutePolicy');
const {
    getCsrfTokenFromRequest,
    getSessionTokenFromRequest,
    hashSessionToken,
} = require('../lib/session');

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
    const path = String(req.path || req.originalUrl || '').split('?')[0];
    if (!requiresSessionCsrf(method, path)) {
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
        logFailure('CSRF validation');
        return res.status(403).json({ error: 'CSRF token missing or invalid.' });
    }
}

module.exports = {
    csrfProtection,
};
