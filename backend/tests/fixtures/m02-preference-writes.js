const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');

module.exports = async function preferenceWrites({ actor, session, request, prisma }) {
    await assertScenarioTarget(prisma);
    const user = await actor('pref-owner');
    const second = await session(user, 'pref-second', 2);
    const other = await actor('pref-foreign');
    const route = '/api/preferences/';
    const read = (subject, name) => request(subject, 'GET', route + name, 200);
    const put = async (subject, name, body) =>
        (await request(subject, 'PUT', route + name, 200, body)).preferences;

    // Commit an independent update in session two just before session one's
    // actual upsert. Both writes use the API, its CSRF check and the real database.
    async function interleave(table, name, first, next) {
        const upsert = table.upsert;
        let inserted = false;
        table.upsert = async args => {
            if (!inserted && args.where.userId === user.userId) {
                inserted = true;
                await put(second, name, next);
            }
            return upsert.call(table, args);
        };
        try {
            const result = await put(user, name, first);
            assert.ok(inserted);
            return result;
        } finally {
            table.upsert = upsert;
        }
    }
    const security = await interleave(prisma.userSecurityPreference, 'security',
        { darkMode: false, sessionExpiryEnabled: 'false' }, { autoLockMinutes: 7 });
    const notices = await interleave(prisma.userNotificationPreference, 'notifications',
        { vaultActivity: true, shareActivity: 'invalid' }, { shareActivity: false });
    const firstRead = await read(second, 'snapshot');
    console.log('Partial writes preserved', firstRead.preferences.autoLockMinutes === 7,
        firstRead.notifications.shareActivity === false);
    assert.equal(firstRead.preferences.autoLockMinutes, 7);
    assert.equal(firstRead.notifications.shareActivity, false);
    assert.deepEqual(firstRead.preferences, security);
    assert.deepEqual(firstRead.notifications, notices);
    assert.equal(security.sessionExpiryEnabled, true);
    assert.equal(security.darkMode, false);
    assert.equal(notices.vaultActivity, true);

    const updated = await interleave(prisma.userSecurityPreference, 'security',
        { autoLockMinutes: 'invalid', sessionExpiryMinutes: 1, userId: other.userId },
        { autoLockMinutes: 8, darkMode: true });
    const modified = await interleave(prisma.userNotificationPreference, 'notifications',
        { deviceSessions: true, vaultActivity: null, userId: other.userId },
        { vaultActivity: false, shareActivity: true });
    assert.equal(updated.sessionExpiryMinutes, 5);
    assert.equal(updated.autoLockMinutes, 8);
    assert.equal(updated.darkMode, true);
    assert.equal(modified.shareActivity, true);
    assert.equal(modified.vaultActivity, false);
    const snapshot = await read(user, 'snapshot');
    assert.deepEqual(snapshot.preferences, updated);
    assert.deepEqual(snapshot.notifications, modified);
    assert.deepEqual((await read(second, 'security')).preferences, updated);
    assert.deepEqual((await read(second, 'notifications')).preferences, modified);
    const peer = await read(other, 'snapshot');
    assert.equal(peer.preferences.updatedAt, null);
    assert.equal(peer.notifications.updatedAt, null);
    for (const table of [prisma.userSecurityPreference, prisma.userNotificationPreference]) {
        assert.equal(await table.count({ where: { userId: user.userId } }), 1);
        assert.equal(await table.count({ where: { userId: other.userId } }), 0);
    }
    for (const action of ['security_preferences_updated', 'notification_preferences_updated']) {
        assert.equal(await prisma.activityEvent.count({ where: { userId: user.userId, action } }), 4);
    }
    return { sessions: 2, interleavings: 4, preferenceEvents: 8, foreignWrites: 0 };
};
