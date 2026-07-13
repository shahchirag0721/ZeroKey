const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'zk_sid';
const CSRF_COOKIE_NAME = 'zk_csrf';
const SESSION_TOKEN_MAX_LENGTH = 512;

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
    return source
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .reduce((acc, entry) => {
            const [key, ...rest] = entry.split('=');
            if (!key) return acc;
            acc[key] = decodeURIComponent(rest.join('=') || '');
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
    const serverKey = String(process.env.JWT_SECRET || '').trim();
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
    const forwardedProto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
    if (req?.secure || forwardedProto === 'https') return true;
    return String(process.env.NODE_ENV || '').toLowerCase() === 'production';
}

function setAuthCookies(res, req, { sessionToken, csrfToken, expiresAt }) {
    const secure = isSecureCookieRequest(req);
    const sameSite = String(process.env.COOKIE_SAME_SITE || 'strict').trim().toLowerCase() === 'lax'
        ? 'lax'
        : 'strict';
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
    const sameSite = String(process.env.COOKIE_SAME_SITE || 'strict').trim().toLowerCase() === 'lax'
        ? 'lax'
        : 'strict';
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
    return String(value || '').trim();
}

module.exports = {
    SESSION_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    parseCookies,
    getCookieValue,
    createSessionToken,
    createCsrfToken,
    hashSessionToken,
    hashClientMetadata,
    setAuthCookies,
    clearAuthCookies,
    getSessionTokenFromRequest,
    getCsrfTokenFromRequest,
};






