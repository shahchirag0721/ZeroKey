const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { hashEmailLookupWithPepper } = require('../../lib/security');
const { assertScenarioTarget } = require('./m02-target');

function invite(request, owner, email) {
    return request(owner, 'POST', '/api/orgs/' + owner.orgId + '/invites', 201, { email, role: 'member' });
}

async function invitehistory({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    assert.equal(process.env.ORG_INVITE_DELIVERY_MODE, 'disabled');
    const previous = process.env.EMAIL_LOOKUP_LEGACY_PEPPERS;
    const legacy = randomBytes(32).toString('base64');
    const email = 'history-recipient@example.test';
    const recipient = await actor('history-recipient');
    const owner = await actor('history-owner');
    const alternate = await actor('history-alternate');
    const other = await actor('history-other');
    const user = id => ({ id });
    const stored = id => prisma.user.findUniqueOrThrow({
        where: user(id), select: { emailLookupHash: true, emailEncrypted: true },
    });
    const changeLookup = (id, emailLookupHash) => prisma.user.update({
        where: user(id), data: { emailLookupHash }, select: { id: true },
    });
    const notices = entityId => prisma.notification.findMany({
        where: { entityId, type: 'organization_invite_received' }, select: { userId: true },
    });
    const inbox = async () => (await request(recipient, 'GET', '/api/orgs/invites/incoming', 200))
        .invites.map(row => row.inviteId).sort();
    const toggle = async shareActivity => {
        const result = await request(recipient, 'PUT', '/api/preferences/notifications', 200, { shareActivity });
        assert.equal(result.preferences.shareActivity, shareActivity);
    };
    try {
        process.env.EMAIL_LOOKUP_LEGACY_PEPPERS = legacy;
        const original = await stored(recipient.userId);
        const oldHash = hashEmailLookupWithPepper(email, legacy);
        assert.notEqual(original.emailLookupHash, oldHash);
        await changeLookup(recipient.userId, oldHash);
        await toggle(true);
        const first = await invite(request, owner, email.toUpperCase());
        assert.deepEqual(await inbox(), [first.inviteId]);
        const delivered = await notices(first.inviteId);
        assert.equal(delivered.length, 1);
        assert.equal(delivered[0].userId, recipient.userId);
        const feed = await request(recipient, 'GET', '/api/notifications?category=share', 200);
        assert.deepEqual(feed.notifications.map(n => n.payload.inviteId), [first.inviteId]);

        await toggle(false);
        const muted = await invite(request, alternate, email);
        assert.deepEqual(await inbox(), [muted.inviteId, first.inviteId].sort());
        assert.deepEqual(await notices(muted.inviteId), []);
        assert.deepEqual(await stored(recipient.userId), { ...original, emailLookupHash: oldHash });

        // Even a matching current hash must not route private details to a different account.
        await toggle(true);
        await changeLookup(other.userId, original.emailLookupHash);
        const ambiguous = await invite(request, owner, email);
        assert.deepEqual(await notices(ambiguous.inviteId), []);
        await changeLookup(recipient.userId, hashEmailLookupWithPepper('unused@example.test', legacy));
        const mismatch = await invite(request, alternate, email);
        assert.deepEqual(await notices(mismatch.inviteId), []);
        return { historicalDelivered: 1, muted: 1, ambiguousSuppressed: 1, mismatchedSuppressed: 1 };
    } finally {
        if (previous === undefined) delete process.env.EMAIL_LOOKUP_LEGACY_PEPPERS;
        else process.env.EMAIL_LOOKUP_LEGACY_PEPPERS = previous;
    }
}

async function invitedeadline({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    assert.equal(process.env.ORG_INVITE_DELIVERY_MODE, 'disabled');
    const recipient = await actor('deadline-recipient');
    const owner = await actor('deadline-owner');
    const email = 'deadline-recipient@example.test';
    const reject = id => request(recipient, 'POST', '/api/orgs/invites/' + id + '/reject', 200, {});
    const { inviteId } = await invite(request, owner, email);
    const expiresAt = new Date(Date.now() + 60000);
    await prisma.organizationInvite.update({ where: { id: inviteId }, data: { expiresAt } });
    const transaction = prisma.$transaction;
    const now = Date.now;
    let advanced = false;
    let result;
    try {
        // Advance only this fixture's clock once the transaction has actually begun.
        prisma.$transaction = (work, ...options) => transaction.call(prisma, async tx => {
            assert.ok(now() < expiresAt.getTime());
            Date.now = () => expiresAt.getTime();
            advanced = true;
            try { return await work(tx); } finally { Date.now = now; }
        }, ...options);
        result = await reject(inviteId);
    } finally {
        Date.now = now;
        prisma.$transaction = transaction;
    }
    assert.ok(advanced);
    assert.equal(result.status, 'expired');
    const check = async (id, status) => {
        const row = await prisma.organizationInvite.findUniqueOrThrow({ where: { id } });
        assert.equal(row.status, status);
        assert.equal(row.acceptedByUserId, null);
        const events = await prisma.organizationActivityLog.findMany({
            where: { organizationId: owner.orgId, targetId: id, actionType: { in: ['invite_expired', 'invite_rejected'] } },
            select: { actionType: true },
        });
        assert.deepEqual(events, [{ actionType: 'invite_' + status }]);
        const notices = await prisma.notification.findMany({
            where: { entityId: id, type: 'organization_invite_rejected' }, select: { userId: true },
        });
        assert.deepEqual(notices, status === 'expired' ? [] : [{ userId: owner.userId }]);
    };
    await check(inviteId, 'expired');
    const live = await invite(request, owner, email);
    assert.equal((await reject(live.inviteId)).status, 'rejected');
    await check(live.inviteId, 'rejected');
    return { expiredAtTransaction: 1, liveRejection: 1, rejectionNotices: 1 };
}

async function invitecancel({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    assert.equal(process.env.ORG_INVITE_DELIVERY_MODE, 'disabled');
    const owner = await actor('cancel-owner');
    const organizationId = owner.orgId;
    const path = '/api/orgs/' + organizationId + '/invites';
    const create = async label => (await invite(request, owner, label + '@example.test')).inviteId;
    const cancel = (id, expected) => request(owner, 'POST', path + '/' + id + '/cancel', expected, {});
    const closed = async id => assert.equal((await cancel(id, 409)).code, 'ORG_INVITE_INVALID');
    const expire = id => prisma.organizationInvite.update({
        where: { id }, data: { expiresAt: new Date(Date.now() - 60000) },
    });
    const state = async (id, status) => {
        const row = await prisma.organizationInvite.findUniqueOrThrow({ where: { id } });
        assert.equal(row.status, status);
        assert.equal(row.acceptedAt, null);
        assert.equal(await prisma.organizationActivityLog.count({
            where: { organizationId, targetId: id, actionType: 'invite_revoked' },
        }), status === 'revoked' ? 1 : 0);
    };
    // Direct cancellation and cancellation after listing must agree on expiry.
    const direct = await create('expired-direct');
    await expire(direct);
    await closed(direct);
    await state(direct, 'expired');
    await closed(direct);
    const listed = await create('expired-listed');
    await expire(listed);
    assert.deepEqual((await request(owner, 'GET', path, 200)).invites, []);
    await closed(listed);
    await state(listed, 'expired');

    const late = await create('expired-waiting');
    const transaction = prisma.$transaction;
    let changed = false;
    try {
        prisma.$transaction = async (work, ...options) => {
            await expire(late);
            changed = true;
            return transaction.call(prisma, work, ...options);
        };
        await closed(late);
    } finally {
        prisma.$transaction = transaction;
    }
    assert.ok(changed);
    await state(late, 'expired');

    const live = await create('cancel-live');
    assert.deepEqual(await cancel(live, 200), { inviteId: live, status: 'revoked' });
    await state(live, 'revoked');
    return { expired: 3, revoked: 1, falseRevocations: 0 };
}

async function invitecommit({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    assert.equal(process.env.ORG_INVITE_DELIVERY_MODE, 'disabled');
    const owner = await actor('commit-owner');
    const receiver = await actor('commit-recipient');
    const organizationId = owner.orgId;
    const { inviteId, inviteToken } = await invite(request, owner, 'commit-recipient@example.test');
    assert.ok(inviteId && inviteToken);
    const state = async db => ({
        invite: await db.organizationInvite.findUniqueOrThrow({
            where: { id: inviteId }, select: { status: true, acceptedByUserId: true, acceptedAt: true },
        }),
        members: await db.organizationMember.count({ where: { organizationId, userId: receiver.userId } }),
        events: await db.organizationActivityLog.count({
            where: { organizationId, targetId: inviteId, actionType: 'invite_accepted' },
        }),
        notices: await db.notification.count({
            where: { userId: owner.userId, entityId: inviteId, type: 'organization_invite_accepted' },
        }),
    });
    const accepted = async db => {
        const { invite: row, ...counts } = await state(db);
        assert.equal(row.status, 'accepted');
        assert.equal(row.acceptedByUserId, receiver.userId);
        assert.ok(row.acceptedAt);
        assert.deepEqual(counts, { members: 1, events: 1, notices: 1 });
    };
    const before = await state(prisma);
    assert.deepEqual(before, { invite: { status: 'pending', acceptedByUserId: null, acceptedAt: null },
        members: 0, events: 0, notices: 0 });
    const transaction = prisma.$transaction;
    const byId = code => request(receiver, 'POST', '/api/orgs/invites/' + inviteId + '/accept', code, {});
    let interrupted = false;
    try {
        prisma.$transaction = (work, ...options) => transaction.call(prisma, async tx => {
            const result = await work(tx);
            if (!result?.membership) return result;
            await accepted(tx);
            interrupted = true;
            throw new Error('Synthetic invite interruption before commit.');
        }, ...options);
        await byId(500);
    } finally {
        prisma.$transaction = transaction;
    }
    assert.ok(interrupted);
    assert.deepEqual(await state(prisma), before);
    const result = await request(receiver, 'POST', '/api/orgs/invites/accept', 200, { inviteToken });
    assert.equal(result.organizationId, organizationId);
    assert.equal((await byId(409)).code, 'ORG_INVITE_INVALID');
    await accepted(prisma);
    return { interrupted: 1, committedRetries: 1, duplicateRejected: 1 };
}

module.exports = { invitehistory, invitedeadline, invitecancel, invitecommit };
