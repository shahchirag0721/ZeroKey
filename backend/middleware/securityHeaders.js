const { isSecureRequest } = require('../lib/security');
const ONE_YEAR_SECONDS = 31536000;

function buildCspHeader() {
    return [
        "default-src 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "object-src 'none'",
        "script-src 'self'",
        "style-src 'self' https://fonts.googleapis.com",
        "img-src 'self' data: https://quickchart.io https://icons.bitwarden.net https://www.google.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "connect-src 'self'",
        "trusted-types zerokey default dompurify",
        "require-trusted-types-for 'script'",
        "form-action 'self'",
        "upgrade-insecure-requests",
    ].join('; ');
}

function applySecurityHeaders(req, res, next) {
    res.setHeader('Content-Security-Policy', buildCspHeader());
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('X-Download-Options', 'noopen');
    res.setHeader('Cache-Control', 'no-store');

    if (isSecureRequest(req)) {
        res.setHeader('Strict-Transport-Security', `max-age=${ONE_YEAR_SECONDS}; includeSubDomains`);
    }

    next();
}

module.exports = {
    applySecurityHeaders,
};
