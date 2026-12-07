const assert = require('node:assert/strict');
const { mock } = require('node:test');
const publicHttps = require('../lib/publicHttpsRequest');

const webhookUrl = 'https://invites.example.test/invite-webhook';
const input = {
    recipientEmail: 'member@example.test', inviteId: 'fixture-invite', inviteToken: 'fixture-token',
    organizationId: 'fixture-org', organizationName: 'Test organization', role: 'member',
    inviterEmail: 'owner@example.test', expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
};

async function run() {
    const calls = [];
    const transport = mock.method(publicHttps, 'requestPublicHttps', async (url, request) => {
        calls.push({ url, method: request.method, body: JSON.parse(request.body) });
        return { ok: true, status: 200 };
    });
    const { dispatchOrganizationInviteDelivery } = require('../lib/organizationInviteDelivery');
    const env = {
        ORG_INVITE_DELIVERY_MODE: 'webhook', ORG_INVITE_DELIVERY_WEBHOOK_URL: webhookUrl,
        ORG_INVITE_DELIVERY_TIMEOUT_MS: '5000', APP_PUBLIC_ORIGIN: 'https://app.zerokey.test',
        ORG_INVITE_DELIVERY_WEBHOOK_BEARER_TOKEN: '',
    };
    const before = Object.keys(env).map(key => [key, process.env[key]]);
    Object.assign(process.env, env);
    try {
        const result = await dispatchOrganizationInviteDelivery(input);
        assert.equal(result.attempted, true);
        assert.equal(result.delivered, true);
        assert.equal(result.mode, 'webhook');
        assert.equal(calls.length, 1);
        const request = calls[0];
        assert.equal(request.url, webhookUrl);
        assert.equal(request.method, 'POST');
        assert.equal(request.body.recipientEmail, input.recipientEmail);
        assert.equal(request.body.type, 'organization_invite');
        assert.equal(new URL(request.body.links.acceptByIdUrl).searchParams.get('acceptInviteId'), input.inviteId);
        assert.equal(new URL(request.body.links.acceptByTokenUrl).searchParams.get('inviteToken'), input.inviteToken);

        process.env.ORG_INVITE_DELIVERY_WEBHOOK_URL = 'http://invites.example.test/invite-webhook';
        await assert.rejects(dispatchOrganizationInviteDelivery(input), /public HTTPS URL/);
        assert.equal(calls.length, 1, 'insecure addresses must be refused before transport');

        process.env.ORG_INVITE_DELIVERY_MODE = 'log';
        const logs = [];
        const capture = mock.method(console, 'log', (...args) => logs.push(args));
        try {
            assert.equal((await dispatchOrganizationInviteDelivery(input)).delivered, true);
        } finally {
            capture.mock.restore();
        }
        const output = JSON.stringify(logs);
        assert.equal(logs.length, 1);
        assert.equal(output.includes(input.inviteToken), false, 'logs must exclude invite tokens');
        assert.equal(output.includes(input.recipientEmail), false, 'logs must exclude recipient email');
        assert.equal(output.includes(input.inviterEmail), false, 'logs must exclude inviter email');
        console.log('PASS: organization invite HTTPS, payload and safe logs verified.');
    } finally {
        transport.mock.restore();
        for (const [key, value] of before) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
