const DEFAULT_WEBHOOK_TIMEOUT_MS = 5000;

function parsePositiveInt(value, fallback) {
    const parsed = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(parsed) || parsed < 1) return fallback;
    return parsed;
}

function sanitizeText(value, maxLength = 1024) {
    return String(value || '').trim().slice(0, maxLength);
}

function toPath(value) {
    const safe = sanitizeText(value, 4096);
    if (!safe) return '/';
    return safe.startsWith('/') ? safe : `/${safe}`;
}

function tryParseUrl(value) {
    const safe = sanitizeText(value, 2048);
    if (!safe) return null;
    try {
        const parsed = new URL(safe);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        return parsed;
    } catch {
        return null;
    }
}

function resolvePublicAppOrigin() {
    const explicit = tryParseUrl(process.env.APP_PUBLIC_ORIGIN);
    if (explicit) {
        return explicit.origin;
    }

    const origins = String(process.env.APP_ORIGINS || '')
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
    for (const origin of origins) {
        const parsed = tryParseUrl(origin);
        if (parsed) return parsed.origin;
    }

    return 'http://localhost:5173';
}

function buildUrl(origin, path, params = {}) {
    const url = new URL(toPath(path), origin);
    for (const [key, value] of Object.entries(params)) {
        const safeValue = sanitizeText(value, 2048);
        if (!safeValue) continue;
        url.searchParams.set(key, safeValue);
    }
    return url.toString();
}

function buildOrganizationInviteLinks({ inviteId, inviteToken, includeTokenFallback = true }) {
    const safeInviteId = sanitizeText(inviteId, 140);
    const safeInviteToken = sanitizeText(inviteToken, 320);
    const origin = resolvePublicAppOrigin();
    const routePath = '/dashboard/organization';

    const openInviteWorkspaceUrl = buildUrl(origin, routePath, {
        tab: 'invite-revoke',
    });
    const acceptByIdUrl = safeInviteId
        ? buildUrl(origin, routePath, {
            tab: 'invite-revoke',
            acceptInviteId: safeInviteId,
        })
        : openInviteWorkspaceUrl;
    const acceptByTokenUrl = includeTokenFallback && safeInviteToken
        ? buildUrl(origin, routePath, {
            tab: 'invite-revoke',
            inviteToken: safeInviteToken,
        })
        : '';

    return {
        route: '/dashboard/organization?tab=invite-revoke',
        openInviteWorkspaceUrl,
        acceptByIdUrl,
        acceptByTokenUrl,
    };
}

function resolveInviteDeliveryMode() {
    const safe = sanitizeText(process.env.ORG_INVITE_DELIVERY_MODE, 64).toLowerCase();
    if (['off', 'none', 'disabled'].includes(safe)) return 'disabled';
    if (['webhook', 'http', 'https'].includes(safe)) return 'webhook';
    if (safe === 'log') return 'log';
    if (sanitizeText(process.env.ORG_INVITE_DELIVERY_WEBHOOK_URL, 2048)) return 'webhook';
    return String(process.env.NODE_ENV || '').toLowerCase() === 'production' ? 'disabled' : 'log';
}

async function postWebhookJson(url, body, options = {}) {
    if (typeof globalThis.fetch !== 'function') {
        throw new Error('Fetch API is unavailable in current runtime.');
    }

    const timeoutMs = Math.max(1000, parsePositiveInt(options.timeoutMs, DEFAULT_WEBHOOK_TIMEOUT_MS));
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;

    const headers = {
        'content-type': 'application/json',
    };
    const authHeader = sanitizeText(options.authorizationHeader, 2048);
    if (authHeader) {
        headers.authorization = authHeader;
    }

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: controller ? controller.signal : undefined,
        });

        if (!response.ok) {
            const text = await response.text().catch(() => '');
            const details = sanitizeText(text, 240);
            const error = new Error(
                details
                    ? `Invite webhook delivery failed with ${response.status}: ${details}`
                    : `Invite webhook delivery failed with ${response.status}.`
            );
            error.statusCode = response.status;
            throw error;
        }
        return true;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

async function dispatchOrganizationInviteDelivery(input) {
    const safeRecipientEmail = sanitizeText(input?.recipientEmail, 320);
    const safeInviteId = sanitizeText(input?.inviteId, 140);
    if (!safeRecipientEmail || !safeInviteId) {
        return {
            attempted: false,
            delivered: false,
            mode: 'invalid_input',
        };
    }

    const mode = resolveInviteDeliveryMode();
    const links = buildOrganizationInviteLinks({
        inviteId: safeInviteId,
        inviteToken: input?.inviteToken || '',
    });

    const payload = {
        type: 'organization_invite',
        recipientEmail: safeRecipientEmail,
        inviteId: safeInviteId,
        organizationId: sanitizeText(input?.organizationId, 140),
        organizationName: sanitizeText(input?.organizationName, 240) || 'organization',
        role: sanitizeText(input?.role, 64) || 'member',
        inviterEmail: sanitizeText(input?.inviterEmail, 320),
        expiresAt: sanitizeText(input?.expiresAt, 64),
        inviteToken: sanitizeText(input?.inviteToken, 320),
        links,
        createdAt: new Date().toISOString(),
    };

    if (mode === 'disabled') {
        return {
            attempted: false,
            delivered: false,
            mode,
            payload,
        };
    }

    if (mode === 'log') {
        console.log('[org-invite-delivery] simulated', {
            recipientEmail: payload.recipientEmail,
            inviteId: payload.inviteId,
            organizationId: payload.organizationId,
            role: payload.role,
            expiresAt: payload.expiresAt,
            openInviteWorkspaceUrl: links.openInviteWorkspaceUrl,
            acceptByIdUrl: links.acceptByIdUrl,
            acceptByTokenUrl: links.acceptByTokenUrl,
        });
        return {
            attempted: true,
            delivered: true,
            mode,
            payload,
        };
    }

    const webhookUrlRaw = sanitizeText(process.env.ORG_INVITE_DELIVERY_WEBHOOK_URL, 2048);
    const webhookUrl = tryParseUrl(webhookUrlRaw);
    if (!webhookUrl) {
        throw new Error('ORG_INVITE_DELIVERY_WEBHOOK_URL must be a valid HTTP/HTTPS URL for webhook mode.');
    }

    const authToken = sanitizeText(process.env.ORG_INVITE_DELIVERY_WEBHOOK_BEARER_TOKEN, 2048);
    const authorizationHeader = authToken ? `Bearer ${authToken}` : '';
    const timeoutMs = parsePositiveInt(process.env.ORG_INVITE_DELIVERY_TIMEOUT_MS, DEFAULT_WEBHOOK_TIMEOUT_MS);

    await postWebhookJson(webhookUrl.toString(), payload, {
        authorizationHeader,
        timeoutMs,
    });

    return {
        attempted: true,
        delivered: true,
        mode,
        payload,
    };
}

module.exports = {
    buildOrganizationInviteLinks,
    dispatchOrganizationInviteDelivery,
};
