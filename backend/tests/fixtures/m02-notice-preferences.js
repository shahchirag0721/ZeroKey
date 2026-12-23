const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');

module.exports = async function noticePreferences({ actor, session, request, prisma }) {
    await assertScenarioTarget(prisma);
    assert.equal(process.env.ORG_INVITE_DELIVERY_MODE, 'disabled');
    const recipient = await actor('notice-recipient');
    const second = await session(recipient, 'notice-second', 2);
    const firstOwner = await actor('notice-first-owner');
    const secondOwner = await actor('notice-second-owner');
    const notices = '/api/notifications';
    const toggle = async (user, shareActivity) => {
        const result = await request(user, 'PUT', '/api/preferences/notifications', 200, { shareActivity });
        assert.equal(result.preferences.shareActivity, shareActivity);
    };
    const invite = async owner => {
        const result = await request(owner, 'POST', '/api/orgs/' + owner.orgId + '/invites', 201, {
            email: 'notice-recipient@example.test', role: 'member',
        });
        assert.ok(result.inviteId);
        return result.inviteId;
    };
    const inbox = async user => (await request(user, 'GET', '/api/orgs/invites/incoming', 200)).invites;
    const count = async user => (await request(user, 'GET', notices + '/unread-count', 200)).unreadCount;
    const shares = (user, status) => request(user, 'GET', notices + '?category=share&status=' + status, 200);
    const where = { userId: recipient.userId, category: 'share', type: 'organization_invite_received' };

    // Suppression applies to the notification only. Invitations stay actionable.
    await toggle(recipient, false);
    const muted = await invite(firstOwner);
    assert.deepEqual((await inbox(second)).map(row => row.inviteId), [muted]);
    assert.equal((await shares(second, 'unread')).count, 0);
    assert.equal(await prisma.notification.count({ where }), 0);

    await toggle(second, true);
    const delivered = await invite(secondOwner);
    assert.deepEqual((await inbox(recipient)).map(row => row.inviteId).sort(), [muted, delivered].sort());
    const rows = await prisma.notification.findMany({ where, select: { id: true, entityId: true } });
    assert.deepEqual(rows.map(row => row.entityId), [delivered]);
    const id = rows[0].id;
    assert.equal(await count(recipient), 1);

    // Muting again must neither delete nor mark the previous notification read.
    await toggle(recipient, false);
    const visible = await shares(second, 'unread');
    assert.equal(visible.unreadCount, 1);
    assert.deepEqual(visible.notifications.map(row => row.id), [id]);
    assert.equal(visible.notifications[0].payload.inviteId, delivered);
    const read = (user, status) => request(user, 'POST', notices + '/' + id + '/read', status, {});
    assert.deepEqual(await read(secondOwner, 404), { error: 'Notification not found.' });
    const stored = () => prisma.notification.findUniqueOrThrow({
        where: { id }, select: { isRead: true, readAt: true },
    });
    assert.deepEqual(await stored(), { isRead: false, readAt: null });
    const first = (await read(second, 200)).notification;
    assert.equal(first.id, id);
    assert.equal(first.isRead, true);
    assert.ok(Number.isFinite(Date.parse(first.readAt)));
    assert.equal((await read(recipient, 200)).notification.readAt, first.readAt);
    assert.equal((await request(second, 'POST', notices + '/read-all', 200, {})).updated, 0);
    assert.equal(await count(recipient), 0);
    assert.deepEqual(await stored(), { isRead: true, readAt: new Date(first.readAt) });
    assert.equal((await shares(second, 'unread')).count, 0);
    assert.deepEqual((await shares(recipient, 'all')).notifications.map(row => row.id), [id]);
    return { invites: 2, suppressed: 1, delivered: 1, foreignDenied: 1, unread: 0 };
};
