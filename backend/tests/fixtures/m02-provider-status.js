const assert = require('node:assert/strict');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');
const { generateSecret } = require('../../lib/secretSecurity');

module.exports = async function providerStatus({ actor, request, prisma }) {
    assertDisposableSqliteTarget();
    const user = await actor('provider-owner');
    const first = 'initial@example.test';
    const second = 'later@example.test';
    const previous = globalThis.fetch;
    assert.equal(process.env.HIBP_API_KEY, undefined);
    const add = email => request(user, 'POST', '/api/breach/monitor', 201, { email });
    const read = () => request(user, 'GET', '/api/breach/summary', 200);
    try {
        const pending = await add(first);
        assert.equal(pending.scanCompleted, false);
        assert.equal(pending.monitoredEmails[0].lastCheckedAt, null);
        assert.equal(pending.stats.safeAccounts, 0);
        assert.equal(pending.provider, 'unavailable');
        assert.equal((await read()).provider, pending.provider);
        const event = await prisma.activityEvent.findFirstOrThrow({ where: { userId: user.userId, action: 'breach_monitor_added' } });
        assert.equal(event.status, 'warning');
        process.env.HIBP_API_KEY = generateSecret();
        const calls = [];
        const endpoint = email => 'https://haveibeenpwned.com/api/v3/breachedaccount/'
            + encodeURIComponent(email) + '?truncateResponse=false';
        globalThis.fetch = async url => {
            calls.push(String(url));
            return new Response(null, { status: String(url) === endpoint(second) ? 404 : 503 });
        };
        const checked = await add(second);
        assert.equal(checked.provider, 'hibp');
        assert.equal(checked.scanCompleted, true);
        assert.equal((await read()).provider, checked.provider);
        const mixed = await request(user, 'POST', '/api/breach/scan', 200, {});
        assert.equal(mixed.skippedScans, 1);
        assert.equal(mixed.stats.safeAccounts, 1);
        assert.equal(mixed.monitoredEmails.find(row => row.email === first).lastCheckedAt, null);
        assert.deepEqual(calls.sort(), [endpoint(first), endpoint(second), endpoint(second)].sort());
        return { pending: 1, checked: 1, skipped: mixed.skippedScans };
    } finally {
        globalThis.fetch = previous;
        delete process.env.HIBP_API_KEY;
    }
};
