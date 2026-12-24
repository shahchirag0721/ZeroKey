// Standalone process. Both HTTP delivery and the database are in-memory test doubles.
const assert = require('node:assert/strict');
const { generateSecret } = require('../lib/secretSecurity');

async function main() {
    const deliveries = [];
    const rows = [];
    const transport = require('../lib/publicHttpsRequest');
    const clientPath = require.resolve('../prisma/client');
    const loggerPath = require.resolve('../lib/activityLogger');
    assert.ok(!require.cache[loggerPath] && !require.cache[clientPath], 'Run the activity test in a fresh process.');
    const previous = transport.requestPublicHttps;
    const env = process.env;
    const prismaClient = { activityEvent: { create: async ({ data }) => rows.push(data) } };
    try {
        process.env = { ...env, NODE_ENV: 'test', SECURITY_ALERT_WEBHOOK_URL: 'https://alert.invalid/m02',
            SECURITY_ALERT_WEBHOOK_SECRET: generateSecret(), SECURITY_ALERT_WEBHOOK_KEY_ID: 'fixture' };
        const capture = async (_url, { body }) => {
            deliveries.push(JSON.parse(body));
            return { ok: true };
        };
        transport.requestPublicHttps = capture;
        assert.equal(transport.requestPublicHttps, capture);
        require.cache[clientPath] = { loaded: true, exports: prismaClient };
        const { persistActivityEvent, logActivityEvent } = require(loggerPath);
        const options = {
            userId: 'synthetic-owner', category: 'security', action: 'device_marked_untrusted',
            status: 'warning', targetType: 'session', targetId: 'synthetic-device',
            targetLabel: 'person@example.test', metadata: { trusted: false, token: 'sensitive-fixture-value' },
            req: { headers: {}, socket: { remoteAddress: '127.0.0.1' } },
        };
        const notify = await persistActivityEvent({ ...options, prismaClient });
        assert.equal(rows.length, 1);
        assert.equal(deliveries.length, 0);
        notify();
        assert.equal(deliveries.length, 1);
        assert.equal(deliveries[0].action, options.action);
        assert.equal(deliveries[0].metadata.trusted, false);
        assert.ok(!JSON.stringify([rows, deliveries]).includes('sensitive-fixture-value'));
        assert.ok(!JSON.stringify([rows, deliveries]).includes(options.targetLabel));

        // Dropping the callback on rollback must leave the transport untouched.
        await persistActivityEvent({ ...options, prismaClient });
        rows.pop();
        assert.equal(deliveries.length, 1);
        const unavailable = { activityEvent: { create: async () => { throw new Error('Synthetic write error'); } } };
        await assert.rejects(persistActivityEvent({ ...options, prismaClient: unavailable }), /Synthetic write error/);
        await logActivityEvent({ ...options, prismaClient: unavailable });
        assert.equal(deliveries.length, 1);
        await logActivityEvent(options);
        assert.equal(rows.length, 2);
        assert.equal(deliveries.length, 2);
        console.log('PASS deferred activity alerts, redaction, required and best-effort writes.');
    } finally {
        process.env = env;
        transport.requestPublicHttps = previous;
        delete require.cache[clientPath];
        delete require.cache[loggerPath];
    }
}

main().catch(error => {
    console.error('Activity dispatch check failed', error.code || error.name,
        error.stack?.match(/activity-dispatch-check\.js:\d+/g));
    process.exitCode = 1;
});
