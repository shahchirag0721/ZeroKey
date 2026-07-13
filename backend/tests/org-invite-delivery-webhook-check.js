const assert = require('node:assert/strict');
const http = require('node:http');

const {
    dispatchOrganizationInviteDelivery,
} = require('../lib/organizationInviteDelivery');

async function run() {
    const previousEnv = {
        ORG_INVITE_DELIVERY_MODE: process.env.ORG_INVITE_DELIVERY_MODE,
        ORG_INVITE_DELIVERY_WEBHOOK_URL: process.env.ORG_INVITE_DELIVERY_WEBHOOK_URL,
        ORG_INVITE_DELIVERY_TIMEOUT_MS: process.env.ORG_INVITE_DELIVERY_TIMEOUT_MS,
        APP_PUBLIC_ORIGIN: process.env.APP_PUBLIC_ORIGIN,
    };

    let capturedRequest = null;
    const server = await new Promise((resolve) => {
        const instance = http.createServer((req, res) => {
            const chunks = [];
            req.on('data', (chunk) => chunks.push(chunk));
            req.on('end', () => {
                const rawBody = Buffer.concat(chunks).toString('utf8');
                let body = null;
                try {
                    body = JSON.parse(rawBody);
                } catch {
                    body = null;
                }
                capturedRequest = {
                    method: req.method,
                    url: req.url,
                    headers: req.headers || {},
                    body,
                };
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ ok: true }));
            });
        });
        instance.listen(0, () => resolve(instance));
    });

    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    const webhookUrl = `http://127.0.0.1:${port}/invite-webhook`;

    try {
        process.env.ORG_INVITE_DELIVERY_MODE = 'webhook';
        process.env.ORG_INVITE_DELIVERY_WEBHOOK_URL = webhookUrl;
        process.env.ORG_INVITE_DELIVERY_TIMEOUT_MS = '5000';
        process.env.APP_PUBLIC_ORIGIN = 'https://app.zerokey.test';

        const result = await dispatchOrganizationInviteDelivery({
            recipientEmail: 'member@example.com',
            inviteId: 'invite_abc123',
            inviteToken: 'token_xyz456',
            organizationId: 'org_123',
            organizationName: 'Acme Corp',
            role: 'member',
            inviterEmail: 'owner@example.com',
            expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
        });

        assert.equal(result.attempted, true, 'delivery should be attempted');
        assert.equal(result.delivered, true, 'delivery should be marked delivered');
        assert.equal(result.mode, 'webhook', 'webhook mode expected');
        assert.ok(capturedRequest, 'webhook receiver should capture request');
        assert.equal(capturedRequest.method, 'POST', 'delivery should use POST');
        assert.equal(capturedRequest.url, '/invite-webhook', 'delivery should target webhook path');
        assert.equal(
            String(capturedRequest.body?.recipientEmail || ''),
            'member@example.com',
            'payload should include recipient email'
        );
        assert.equal(
            String(capturedRequest.body?.type || ''),
            'organization_invite',
            'payload should include invite type'
        );
        assert.ok(
            String(capturedRequest.body?.links?.acceptByIdUrl || '').includes('acceptInviteId=invite_abc123'),
            'payload should include accept-by-id link'
        );
        assert.ok(
            String(capturedRequest.body?.links?.acceptByTokenUrl || '').includes('inviteToken=token_xyz456'),
            'payload should include token fallback link'
        );

        console.log('PASS: organization invite webhook delivery check');
    } finally {
        await new Promise((resolve, reject) => {
            server.close((error) => {
                if (error) reject(error);
                else resolve();
            });
        });
        process.env.ORG_INVITE_DELIVERY_MODE = previousEnv.ORG_INVITE_DELIVERY_MODE;
        process.env.ORG_INVITE_DELIVERY_WEBHOOK_URL = previousEnv.ORG_INVITE_DELIVERY_WEBHOOK_URL;
        process.env.ORG_INVITE_DELIVERY_TIMEOUT_MS = previousEnv.ORG_INVITE_DELIVERY_TIMEOUT_MS;
        process.env.APP_PUBLIC_ORIGIN = previousEnv.APP_PUBLIC_ORIGIN;
    }
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
