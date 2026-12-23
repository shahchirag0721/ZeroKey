const assert = require('node:assert/strict');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');
const { generateSecret } = require('../../lib/secretSecurity');

module.exports = async function breachLifecycle({ actor, prisma, request }) {
    assertDisposableSqliteTarget();
    const owner = await actor('monitor-owner');
    const other = await actor('monitor-other');
    const addresses = ['first@example.test', 'second@example.test'];
    const finding = { Title: 'Synthetic service', BreachDate: '2024-01-15', DataClasses: ['Passwords'] };
    let responseMode = 'findings';
    const checked = [];
    let unexpected = 0;
    const previous = globalThis.fetch;
    assert.equal(process.env.HIBP_API_KEY, undefined);
    process.env.HIBP_API_KEY = generateSecret();
    // The HTTP client in the launcher is bound to loopback. This stub never performs I/O.
    globalThis.fetch = async (input, options) => {
        const address = addresses.find(value => String(input) ===
            'https://haveibeenpwned.com/api/v3/breachedaccount/' + encodeURIComponent(value) + '?truncateResponse=false');
        if (!address || options?.redirect !== 'error' || options.headers?.['hibp-api-key'] !== process.env.HIBP_API_KEY) {
            unexpected++;
            throw new Error('Unexpected provider call');
        }
        checked.push(address);
        if (responseMode === 'offline') return new Response(null, { status: 503 });
        if (address === addresses[1]) return new Response(null, { status: 404 });
        return Response.json([finding, finding]);
    };
    try {
        const call = (subject, method, path, status, body) => request(subject, method, '/api/breach' + path, status, body);
        const list = () => prisma.breachMonitoredEmail.findMany({ where: { userId: owner.userId }, orderBy: { id: 'asc' } });
        const first = await call(owner, 'POST', '/monitor', 201, { email: ' FIRST@example.test ' });
        assert.equal(first.scanCompleted, true);
        assert.equal(first.detectedBreaches.length, 1);
        const incident = first.detectedBreaches[0];
        assert.equal(incident.action, 'change_password');
        const id = first.monitoredEmails[0].id;
        const second = await call(owner, 'POST', '/monitor', 201, { email: addresses[1] });
        assert.deepEqual(second.stats, { monitoredIds: 2, activeLeaks: 1, atRisk: 1, safeAccounts: 1 });
        assert.deepEqual(checked, addresses);
        const initial = await list();
        assert.ok(initial.every(row => !addresses.includes(row.email)));
        const incidentPath = '/incidents/' + incident.id + '/resolve';
        const monitorPath = '/monitor/' + id;
        const scan = (body, status) => call(owner, 'POST', '/scan', status, body);
        await call(other, 'POST', incidentPath, 404, {});
        await call(other, 'DELETE', monitorPath, 404);
        await call(other, 'POST', '/scan', 400, { emailId: id });
        assert.deepEqual((await call(other, 'GET', '/summary', 200)).monitoredEmails, []);
        assert.deepEqual(await list(), initial);
        checked.length = 0;
        for (const emailId of [null, false, 0, '', '   ', [], {}]) {
            await scan({ emailId }, 400);
        }
        await scan([], 400);
        await scan({ emailID: id }, 400);
        await scan({ emailId: id, extra: true }, 400);
        await call(owner, 'POST', '/scan?emailId=' + id, 400, {});
        const plain = { ...owner, headers: { ...owner.headers, 'content-type': 'text/plain' } };
        await call(plain, 'POST', '/scan', 400, { emailId: id });
        assert.equal(checked.length, 0);
        assert.deepEqual(await list(), initial);
        responseMode = 'offline';
        const failed = await scan({ emailId: id }, 503);
        assert.equal(failed.code, 'HIBP_UNAVAILABLE');
        assert.deepEqual(checked, [addresses[0]]);
        assert.deepEqual(await list(), initial);
        assert.deepEqual((await call(owner, 'GET', '/summary', 200)).detectedBreaches, [incident]);
        const result = await call(owner, 'POST', incidentPath, 200, {});
        assert.equal(result.stats.activeLeaks, 0);
        assert.equal(result.detectedBreaches.length, 0);
        responseMode = 'findings';
        checked.length = 0;
        const rescanned = await scan({ emailId: id }, 200);
        assert.deepEqual(checked, [addresses[0]]);
        assert.equal(rescanned.detectedBreaches.length, 0);
        checked.length = 0;
        const full = await scan({}, 200);
        assert.deepEqual(checked.sort(), addresses);
        assert.equal(full.skippedScans, 0);
        assert.equal(full.stats.safeAccounts, 2);
        assert.equal(await prisma.breachIncident.count({ where: { monitoredEmailId: id, isResolved: true } }), 1);
        const removed = await call(owner, 'DELETE', monitorPath, 200);
        assert.deepEqual(removed.monitoredEmails.map(row => row.email), [addresses[1]]);
        assert.equal(await prisma.breachIncident.count({ where: { monitoredEmailId: id } }), 0);
        assert.equal(unexpected, 0);
        return { invalidSelectors: 12, provider: 'synthetic', isolatedUsers: 2, fullScanTargets: checked.length };
    } finally {
        globalThis.fetch = previous;
        delete process.env.HIBP_API_KEY;
    }
};
