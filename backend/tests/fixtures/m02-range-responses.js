const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');

module.exports = async function rangeResponses({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    const user = await actor('range-reader');
    const check = (body, status = 200) => request(user, 'POST', '/api/pwned/check', status, body);
    const batch = (prefixes, status = 200) => request(user, 'POST', '/api/pwned/batch', status, { prefixes });
    const suffix = 'A'.repeat(35);
    const entries = [[suffix, 17]];
    const ok = suffix.toLowerCase() + ':17\r\n';
    const replies = new Map([
        ['ABCDE', [[503, 'busy'], [200, ok]]],
        ['01234', [[200, ok + suffix + ':5'], [200, suffix + ':9007199254740992'], [200, ok]]],
    ]);
    const blockedFetch = globalThis.fetch;
    const calls = [];
    const failures = [];
    // The HTTP harness holds a separate loopback-only reference. No provider traffic leaves this process.
    globalThis.fetch = async (url, options) => {
        try {
            const match = /^https:\/\/api\.pwnedpasswords\.com\/range\/([A-F0-9]{5})$/.exec(url);
            assert.ok(match && replies.has(match[1]));
            assert.equal(options.redirect, 'error');
            assert.equal(options.headers['Add-Padding'], 'true');
            assert.ok(options.signal instanceof AbortSignal && !options.signal.aborted);
            assert.ok(replies.get(match[1]).length);
            calls.push(match[1]);
            const [status, body] = replies.get(match[1]).shift();
            return new Response(body, { status });
        } catch (error) {
            // A soft provider failure must never hide a fixture contract failure.
            failures.push(error);
            throw error;
        }
    };

    try {
        await check({ prefix: 'ABCDE', extra: true }, 400);
        await check({ prefix: 12345 }, 400);
        await batch(['ABCDE', '1234Z'], 400);
        await batch(Array(13).fill('ABCDE'), 400);
        assert.equal(calls.length, 0);
        assert.deepEqual(await batch(['abcde', 'ABCDE', '01234']), {
            ranges: { ABCDE: entries }, unavailable: true,
        });
        assert.equal(calls.length, 3);
        assert.deepEqual(await check({ prefix: 'abcde' }), { entries, unavailable: false, source: 'cache' });
        assert.deepEqual(await check({ prefix: '01234' }), { unavailable: true, source: 'unavailable' });
        assert.deepEqual(await check({ prefix: '01234' }), { entries, unavailable: false, source: 'hibp' });
        assert.deepEqual(await batch(['01234', 'ABCDE']), {
            ranges: { '01234': entries, ABCDE: entries }, unavailable: false,
        });
        assert.deepEqual(calls.sort(), ['01234', '01234', '01234', 'ABCDE', 'ABCDE']);
        return { rejected: 4, simulatedResponses: calls.length, transientRetries: 1, invalidResponses: 2 };
    } finally {
        globalThis.fetch = blockedFetch;
        if (failures.length) throw failures[0];
    }
};
