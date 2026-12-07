const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { IncomingMessage, ServerResponse } = require('node:http');
const { Socket } = require('node:net');

const appOrigin = 'https://app.example.test';
process.env.NODE_ENV = 'production';
process.env.APP_ORIGINS = appOrigin;
process.env.DATABASE_URL = 'file::memory:';
process.env.BILLING_WEBHOOK_SIGNING_SECRET = randomBytes(32).toString('hex');

const { createApp } = require('../server');

function request(app, method, path, headers = {}) {
    return new Promise((resolve, reject) => {
        const socket = new Socket();
        const req = new IncomingMessage(socket);
        req.method = method;
        req.url = path;
        req.headers = headers;
        const res = new ServerResponse(req);
        res.end = (body) => {
            socket.destroy();
            resolve({ status: res.statusCode, headers: res.getHeaders(), body });
        };
        app(req, res, (error) => {
            socket.destroy();
            reject(error ?? new Error(`No response from ${method} ${path}.`));
        });
    });
}

async function main() {
    const app = createApp();
    const preflight = await request(app, 'OPTIONS', '/api/admin/organizations/test/policies', {
        origin: appOrigin,
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'x-admin-approval-id,x-dual-control-approval-id',
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers['access-control-allow-origin'], appOrigin);
    assert.equal(preflight.headers['access-control-allow-credentials'], 'true');
    assert.equal(preflight.headers['x-content-type-options'], 'nosniff');
    assert.equal(preflight.headers['x-powered-by'], undefined);
    const headers = preflight.headers['access-control-allow-headers'].toLowerCase();
    assert.match(headers, /\bx-admin-approval-id\b/);
    assert.match(headers, /\bx-dual-control-approval-id\b/);

    const denied = await request(app, 'GET', '/', { origin: 'https://other.example.test' });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers['access-control-allow-origin'], undefined);
    assert.equal(denied.headers['x-content-type-options'], 'nosniff');
    assert.equal(denied.headers['cache-control'], 'no-store');

    const org = await request(app, 'GET', '/api/orgs');
    assert.equal(org.status, 401);
    assert.equal(org.headers['access-control-allow-origin'], undefined);

    const webhook = await request(app, 'POST', '/api/billing/webhooks/provider');
    assert.equal(webhook.status, 401);
    assert.equal(webhook.headers['access-control-allow-origin'], undefined);
    assert.match(JSON.parse(webhook.body).code, /^BILLING_WEBHOOK_/);

    console.log('PASS: production CORS preserves browser, organization and webhook transport contracts.');
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
