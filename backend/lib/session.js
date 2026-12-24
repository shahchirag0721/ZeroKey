const crypto = require('node:crypto');
const { isSecureRequest } = require('./security');
const { production, requireSecret, secretValue } = require('./secretSecurity');

const SESSION_COOKIE_NAME = 'zk_sid';
const CSRF_COOKIE_NAME = 'zk_csrf';
const SESSION_TOKEN_MAX_LENGTH = 512;
const COOKIE_HEADER_MAX_LENGTH = 8192;
const COOKIE_VALUE_MAX_LENGTH = 1024;

function toBase64Url(bytes) {
    return Buffer.from(bytes)
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function parseCookies(rawCookieHeader) {
    const source = String(rawCookieHeader || '');
    if (!source) return {};
    if (source.length > COOKIE_HEADER_MAX_LENGTH) return {};
    return source
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .reduce((acc, entry) => {
            const [key, ...rest] = entry.split('=');
            if (!key) return acc;
            const rawValue = rest.join('=');
            if (rawValue.length > COOKIE_VALUE_MAX_LENGTH) return acc;
            try {
                acc[key] = decodeURIComponent(rawValue);
            } catch {
                acc[key] = rawValue;
            }
            return acc;
        }, {});
}

function getCookieValue(req, name) {
    const cookies = parseCookies(req?.headers?.cookie);
    return typeof cookies[name] === 'string' ? cookies[name] : '';
}

function createSessionToken() {
    return toBase64Url(crypto.randomBytes(36));
}

function createCsrfToken() {
    return toBase64Url(crypto.randomBytes(24));
}

function hashSessionToken(token) {
    const serverKey = production() ? requireSecret('JWT_SECRET') : secretValue('JWT_SECRET');
    if (serverKey.length >= 16) {
        return crypto.createHmac('sha256', serverKey).update(String(token || ''), 'utf8').digest('hex');
    }
    return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

function hashClientMetadata(value) {
    const safe = String(value || '').trim();
    if (!safe) return null;
    return crypto.createHash('sha256').update(safe, 'utf8').digest('hex');
}

function isSecureCookieRequest(req) {
    return isSecureRequest(req);
}

function getCookieSameSite() {
    return String(process.env.COOKIE_SAME_SITE || 'strict').trim().toLowerCase() === 'lax'
        ? 'lax'
        : 'strict';
}

function setAuthCookies(res, req, { sessionToken, csrfToken, expiresAt }) {
    const secure = isSecureCookieRequest(req);
    const sameSite = getCookieSameSite();
    const cookieBase = {
        secure,
        sameSite,
        path: '/',
        expires: expiresAt,
    };

    res.cookie(SESSION_COOKIE_NAME, sessionToken, {
        ...cookieBase,
        httpOnly: true,
    });
    res.cookie(CSRF_COOKIE_NAME, csrfToken, {
        ...cookieBase,
        httpOnly: false,
    });
}

function clearAuthCookies(res, req) {
    const secure = isSecureCookieRequest(req);
    const sameSite = getCookieSameSite();
    const cookieBase = {
        secure,
        sameSite,
        path: '/',
    };
    res.clearCookie(SESSION_COOKIE_NAME, {
        ...cookieBase,
        httpOnly: true,
    });
    res.clearCookie(CSRF_COOKIE_NAME, {
        ...cookieBase,
        httpOnly: false,
    });
}

function getSessionTokenFromRequest(req) {
    const value = getCookieValue(req, SESSION_COOKIE_NAME);
    const safe = String(value || '').trim();
    if (!safe || safe.length > SESSION_TOKEN_MAX_LENGTH) return '';
    return safe;
}

function getCsrfTokenFromRequest(req) {
    const value = getCookieValue(req, CSRF_COOKIE_NAME);
    const safe = String(value || '').trim();
    if (!safe || safe.length > SESSION_TOKEN_MAX_LENGTH) return '';
    return safe;
}

// Call with the account lock held. Pair only the rows this transaction actually retired.
async function revokeActiveSessions(tx, userId, selection, revokedAt = new Date()) {
    const sessions = await tx.userSession.updateManyAndReturn({
        where: { ...selection, userId, revokedAt: null, expiresAt: { gt: revokedAt } },
        data: { revokedAt },
        select: { id: true },
    });
    if (sessions.length) {
        await tx.organizationSession.updateMany({
            where: {
                organizationMember: { userId },
                sessionId: { in: sessions.map(row => row.id) },
                revokedAt: null,
            },
            data: { status: 'revoked', revokedAt },
        });
    }
    return sessions.length;
}

async function revokeCredentialSessions(tx, userId, keepSessionId) {
    const revokedAt = new Date();
    const otherSessions = keepSessionId ? { not: keepSessionId } : undefined;
    const sessions = await tx.userSession.updateMany({
        where: { userId, revokedAt: null, ...(otherSessions ? { id: otherSessions } : {}) },
        data: { revokedAt },
    });
    await tx.organizationSession.updateMany({
        where: {
            organizationMember: { userId },
            revokedAt: null,
            ...(otherSessions ? { sessionId: otherSessions } : {}),
        },
        data: { status: 'revoked', revokedAt },
    });
    return sessions.count;
}

module.exports = {
    revokeCredentialSessions,
    revokeActiveSessions,
    SESSION_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    COOKIE_HEADER_MAX_LENGTH,
    COOKIE_VALUE_MAX_LENGTH,
    parseCookies,
    getCookieValue,
    createSessionToken,
    createCsrfToken,
    getCookieSameSite,
    hashSessionToken,
    hashClientMetadata,
    setAuthCookies,
    clearAuthCookies,
    getSessionTokenFromRequest,
    getCsrfTokenFromRequest,
};






