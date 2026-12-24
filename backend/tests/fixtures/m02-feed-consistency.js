const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');
const { failWrite } = require('./m02-session-lifecycle');

async function activitywrites({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('event-retry');
    const samples = [
        ['/api/activity', { category: 'vault', action: 'synthetic_view', metadata: { token: 'private-fixture' } },
            'synthetic_view'],
        ['/api/activity/security-scan', { total: 3, strong: 2, weak: 1, score: 67 }, 'security_scan_completed'],
    ];
    for (const [path, body, action] of samples) {
        const send = code => request(owner, 'POST', path, code, body);
        await failWrite(prisma, 'activityEvent', 'create', () => send(500));
        const where = { userId: owner.userId, action };
        assert.equal(await prisma.activityEvent.count({ where }), 0);
        assert.deepEqual(await send(200), { ok: true });
        const saved = await prisma.activityEvent.findMany({ where });
        assert.equal(saved.length, 1);
        assert.ok(!saved[0].metadataJson.includes('private-fixture'));
        if (action === 'security_scan_completed') {
            assert.equal(saved[0].status, 'warning');
            assert.equal(JSON.parse(saved[0].metadataJson).score, 67);
        }
    }
    return { failedWritesRejected: 2, persistedRetries: 2 };
}

async function activitywindow({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('event-window');
    const other = await actor('event-foreign');
    const summary = () => request(owner, 'GET', '/api/activity/summary', 200);
    const now = Date.now();
    const event = (id, ago, status, userId = owner.userId) => ({
        id, userId, category: 'auth', action: 'synthetic_window', createdAt: new Date(now - ago), status,
    });
    await prisma.activityEvent.createMany({ data: [
        event('old', 31 * 86400000, 'warning'), event('recent', 10000, 'success'),
        event('foreign', 500, 'failed', other.userId),
    ] });
    const before = await summary();
    assert.equal(before.windowDays, 30);
    assert.deepEqual(before.stats, { totalEvents: 1, accessLogs: 1, vaultActions: 0, alertFlags: 0, passwordChanges: 0 });
    assert.equal(before.latestAlert, null);
    await prisma.activityEvent.createMany({ data: [
        event('fixture-a', 1000, 'warning'), event('fixture-z', 1000, 'failed'),
    ] });
    const after = await summary();
    assert.equal(after.stats.totalEvents, 3);
    assert.equal(after.stats.alertFlags, 2);
    assert.equal(after.latestAlert.id, 'fixture-z');
    const first = await request(owner, 'GET', '/api/activity?limit=1', 200);
    assert.deepEqual(first.events, [after.latestAlert]);
    const all = await request(owner, 'GET', '/api/activity?limit=4', 200);
    assert.deepEqual(all.events.map(row => row.id), ['fixture-z', 'fixture-a', 'recent', 'old']);
    return { expiredAlertExcluded: true, tiedOrder: true, fullHistoryRetained: true };
}

async function inbox({ actor, session, request, prisma }) {
    const engine = await assertScenarioTarget(prisma);
    const owner = await actor('inbox-snapshot');
    const second = await session(owner, 'other-reader', 2);
    const foreign = await actor('other-inbox');
    const notice = (userId, category) => ({
        userId, category, type: 'synthetic', title: 'Fixture', message: 'Unread',
    });
    await prisma.notification.createMany({ data: [
        notice(owner.userId, 'share'), notice(owner.userId, 'account'), notice(foreign.userId, 'share'),
    ] });
    const path = '/api/notifications';
    const page = () => request(owner, 'GET', path + '?status=unread&category=share&limit=1', 200);
    const markAll = () => request(second, 'POST', path + '/read-all', 200, {});
    const transaction = prisma.$transaction;
    let updated;
    let captured = false;
    let pending;
    const intercept = async (tx, table, args) => {
        const rows = await table.findMany(args);
        if (engine === 'postgresql') {
            const state = await tx.$queryRaw`SELECT current_setting('transaction_isolation') AS level`;
            assert.equal(state[0].level, 'repeatable read');
        }
        if (captured || args.where.userId !== owner.userId || !args.where.category) return rows;
        captured = true;
        // SQLite has one writer. Start the competing request now but never
        // await it while the read transaction holds the connection.
        if (engine === 'sqlite') {
            pending = markAll().then(value => ({ value }), error => ({ error }));
        } else {
            updated = await markAll();
        }
        return rows;
    };
    let result;
    try {
        prisma.$transaction = (work, ...options) => transaction.call(prisma, async tx => {
            const expected = engine === 'postgresql' ? 'RepeatableRead' : 'Serializable';
            assert.equal(options[0]?.isolationLevel, expected);
            const table = tx.notification;
            const wrapped = new Proxy(table, { get(target, key) {
                return key === 'findMany' ? args => intercept(tx, target, args) : Reflect.get(target, key);
            } });
            return work(new Proxy(tx, { get: (target, key) => key === 'notification' ? wrapped : Reflect.get(target, key) }));
        }, ...options);
        result = await page();
    } finally {
        prisma.$transaction = transaction;
        if (pending) {
            const settled = await pending;
            if (settled.error) throw settled.error;
            updated = settled.value;
        }
    }
    assert.ok(captured);
    assert.deepEqual(updated, { ok: true, updated: 2 });
    assert.equal(result.count, 1);
    assert.equal(result.notifications[0].isRead, false);
    assert.equal(result.unreadCount, 2);
    assert.deepEqual(await page(), { notifications: [], unreadCount: 0, count: 0 });
    assert.deepEqual(await request(foreign, 'GET', path + '/unread-count', 200), { unreadCount: 1 });
    return { pageAndGlobalCountAgree: true, otherInboxUnchanged: true };
}

module.exports = { activitywrites, activitywindow, inbox };
