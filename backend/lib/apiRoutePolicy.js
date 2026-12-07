const { METHODS } = require('node:http');
const routePolicies = require('./apiRoutePolicies.json');
const { getApiGuard } = require('./apiGuardMetadata');

// Every session-free route has a separate admission review and, for writes,
// an exact CSRF exception. Session routes are never exempted by path prefix.
const publicAdmissions = Object.freeze({
    'GET /': 'Public health status',
    'GET /api/auth/passkeys/status': 'Public capability status',
    'POST /api/auth/passkeys/login/options': 'Unsupported ceremony',
    'POST /api/auth/passkeys/login/verify': 'Unsupported ceremony',
    'POST /api/auth/argon2/calibrate': 'Public KDF calibration budget',
    'POST /api/auth/prelogin': 'Public identity preflight budget',
    'POST /api/auth/register': 'Registration validation and admission budget',
    'POST /api/auth/login': 'Derived verifier and durable account/source budget',
    'POST /api/auth/login/2fa-verify': 'Device-bound login challenge and durable account/source budget',
    'POST /api/auth/recovery/unlock': 'Derived recovery proof and durable recovery budget',
    'POST /api/auth/recovery/reset': 'Recovery proof and applicable reset challenge',
    'POST /api/auth/account-deletion/cancel': 'Derived recovery proof and account/source budget',
    'GET /api/billing/context': 'Public billing context',
    'POST /api/billing/webhooks/provider': 'Billing provider signature over raw body',
    'POST /api/pwned/public-check': 'Public breach lookup budget',
    'GET /api/share/public/:token/meta': 'Share token and active-state metadata policy',
    'POST /api/share/public/:token/open/challenge': 'Share token, active-state policy and share budget',
    'POST /api/share/public/:token/open': 'Share token, single-use challenge and access policy',
});

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const knownMethods = new Set(METHODS);
const own = (object, key) => Object.hasOwn(object, key);
const normalizePath = value => value === '/' ? '/' : value.replace(/\/$/, '');
const joinPath = (prefix, route) => route === '/' ? prefix || '/' : normalizePath(prefix + route);
const signature = (method, path) => `${method.toUpperCase()} ${path}`;

function assertPolicyDefinitions(policies = routePolicies) {
    for (const [key, middleware] of Object.entries(policies)) {
        const [method, path] = key.split(' ');
        if (!knownMethods.has(method) || !/^\/(?:[\w/:-]+)?$/.test(path) || signature(method, normalizePath(path)) !== key) {
            throw new Error(`Invalid API policy key: ${key}`);
        }
        const isPublic = own(publicAdmissions, key);
        if (!Array.isArray(middleware) || (isPublic ? middleware.includes('auth') : middleware[0] !== 'auth')) {
            throw new Error(`API admission is missing or out of order: ${key}`);
        }
    }
    for (const key of Object.keys(publicAdmissions)) {
        if (!own(policies, key)) throw new Error(`Unregistered public API policy: ${key}`);
    }
}

function compilePath(path) {
    return new RegExp('^' + path.split('/').map(segment => segment.startsWith(':')
        ? '[^/]+'
        : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('/') + '/?$', 'i');
}

const publicWrites = Object.keys(publicAdmissions).flatMap(key => {
    const [method, path] = key.split(' ');
    return safeMethods.has(method) ? [] : [{ method, path: compilePath(path) }];
});

function requiresSessionCsrf(method, pathname) {
    return !safeMethods.has(method) && !publicWrites.some(policy => policy.method === method && policy.path.test(pathname));
}

function expandMiddleware(policy, prefix) {
    if (policy === 'auth') {
        return [{ kind: prefix === '/api/admin' || prefix === '/api/orgs' ? 'organizationSession' : 'auth', action: '' }];
    }
    if (policy === 'requireSignedDeviceAssertion') return [{ kind: policy, action: '' }];
    const call = /^(\.\.\.)?(\w+)\(['"]([^'"]+)['"](?:,|\))/.exec(policy);
    if (!call) throw new Error(`Unreviewed API middleware form: ${policy}`);
    const [, spread, kind, action] = call;
    if (!spread) return [{ kind, action }];
    if (kind === 'requireOrganizationGovernance') return [{ kind, action }, { kind: 'requireAdminEndpointPolicy', action }];
    throw new Error(`Unreviewed API middleware expansion: ${kind}`);
}

function assertApiRoutePolicy(app, mountedRouters, { auth, csrf, headers, json }) {
    assertPolicyDefinitions();
    const signatures = new Set();
    function inspectStack(stack, prefix) {
        for (const layer of stack) {
            if (!layer.route) {
                if (prefix && Array.isArray(layer.handle?.stack)) throw new Error(`Unreviewed nested API router under ${prefix}`);
                continue;
            }
            const { route } = layer;
            const paths = [].concat(route.path);
            for (const path of paths) {
                if (typeof path !== 'string') throw new Error(`Unreviewed API path under ${prefix || '/'}`);
                for (const [method, enabled] of Object.entries(route.methods)) {
                    if (!enabled) continue;
                    const key = signature(method, joinPath(prefix, path));
                    if (signatures.has(key) || !own(routePolicies, key)) throw new Error(`Unreviewed or duplicate API route: ${key}`);
                    signatures.add(key);
                    const handlers = route.stack.filter(entry => !entry.method || entry.method === method);
                    const expected = routePolicies[key].flatMap(policy => expandMiddleware(policy, prefix));
                    const matches = expected.every(({ kind, action }, index) => {
                        const handle = handlers[index]?.handle;
                        if (kind === 'auth') return handle === auth;
                        if (kind === 'requireSignedDeviceAssertion') return handle?.name === kind;
                        const guard = getApiGuard(handle);
                        return guard?.kind === kind && guard.action === action;
                    });
                    if (!matches || handlers.length !== expected.length + 1) {
                        throw new Error(`API route middleware changed: ${key}`);
                    }
                }
            }
        }
    }

    const stack = app.router.stack;
    const headerIndex = stack.findIndex(layer => layer.handle === headers);
    const jsonIndex = stack.findIndex(layer => layer.handle === json);
    const csrfIndex = stack.findIndex(layer => layer.handle === csrf);
    if (headerIndex < 0 || jsonIndex <= headerIndex || csrfIndex <= jsonIndex) throw new Error('API security middleware is out of order');
    const routerLayers = stack.filter(layer => Array.isArray(layer.handle?.stack));
    if (routerLayers.length !== mountedRouters.length) throw new Error('Unreviewed API router mount');
    for (const [index, [prefix, router]] of mountedRouters.entries()) {
        const layer = routerLayers[index];
        if (router !== layer.handle || stack.indexOf(layer) <= csrfIndex || !layer.match(prefix)) {
            throw new Error(`API router binding changed: ${prefix}`);
        }
        inspectStack(router.stack, prefix);
    }
    inspectStack(stack, '');
    if (signatures.size !== Object.keys(routePolicies).length) throw new Error('API route policy contains missing registrations');
    return [...signatures].sort();
}

module.exports = { assertApiRoutePolicy, assertPolicyDefinitions, publicAdmissions, requiresSessionCsrf };
