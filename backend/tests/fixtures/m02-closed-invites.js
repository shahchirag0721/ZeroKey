const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');

module.exports = async function closedInvites({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    assert.equal(process.env.ORG_INVITE_DELIVERY_MODE, 'disabled');
    const owner = await actor('closed-owner');
    const manager = await actor('closed-manager', 'manager', owner.orgId);
    const member = await actor('closed-member', 'member', owner.orgId);
    const receiver = await actor('closed-invitee');
    const organizationId = owner.orgId;
    const path = '/api/orgs/' + organizationId + '/invites';
    const inbox = async () => (await request(receiver, 'GET', '/api/orgs/invites/incoming', 200)).invites;
    const create = () => request(owner, 'POST', path, 201, { email: 'closed-invitee@example.test', role: 'member' });
    const decide = (invite, action, status) =>
        request(receiver, 'POST', '/api/orgs/invites/' + invite.inviteId + '/' + action, status, {});
    const accept = (invite, status) =>
        request(receiver, 'POST', '/api/orgs/invites/accept', status, { inviteToken: invite.inviteToken });
    const cancel = (user, invite, status) => request(user, 'POST', path + '/' + invite.inviteId + '/cancel', status, {});
    const check = async (invite, status) => {
        const row = await prisma.organizationInvite.findUniqueOrThrow({ where: { id: invite.inviteId } });
        assert.equal(row.status, status);
        assert.equal(row.acceptedByUserId, null);
        assert.equal(row.acceptedAt, null);
        const events = await prisma.organizationActivityLog.count({
            where: { organizationId, actionType: 'invite_' + status, targetId: invite.inviteId },
        });
        assert.equal(events, 1);
    };
    const expired = await create();
    await prisma.organizationInvite.update({ where: { id: expired.inviteId }, data: { expiresAt: new Date(Date.now() - 60000) } });
    assert.deepEqual(await inbox(), []);
    assert.equal((await accept(expired, 410)).code, 'ORG_INVITE_EXPIRED');
    assert.equal((await decide(expired, 'accept', 410)).code, 'ORG_INVITE_EXPIRED');
    assert.equal((await decide(expired, 'reject', 200)).status, 'expired');
    assert.equal((await decide(expired, 'reject', 409)).code, 'ORG_INVITE_INVALID');
    await check(expired, 'expired');

    const revoked = await create();
    assert.equal((await request(member, 'GET', path, 403)).code, 'ORG_FORBIDDEN');
    assert.equal((await cancel(manager, revoked, 403)).code, 'ORG_FORBIDDEN');
    const pending = (await request(owner, 'GET', path, 200)).invites;
    assert.deepEqual(pending.map(row => row.inviteId), [revoked.inviteId]);
    assert.ok(!JSON.stringify(pending).includes(revoked.inviteToken));
    assert.equal((await cancel(owner, revoked, 200)).status, 'revoked');
    assert.equal((await cancel(owner, revoked, 409)).code, 'ORG_INVITE_INVALID');
    assert.equal((await accept(revoked, 409)).code, 'ORG_INVITE_INVALID');
    assert.equal((await decide(revoked, 'accept', 409)).code, 'ORG_INVITE_INVALID');
    await check(revoked, 'revoked');

    const rejected = await create();
    assert.equal((await decide(rejected, 'reject', 200)).status, 'rejected');
    assert.equal((await accept(rejected, 409)).code, 'ORG_INVITE_INVALID');
    assert.equal((await cancel(owner, rejected, 409)).code, 'ORG_INVITE_INVALID');
    await check(rejected, 'rejected');
    assert.deepEqual(await inbox(), []);
    assert.deepEqual((await request(owner, 'GET', path, 200)).invites, []);
    assert.equal(await prisma.organizationMember.count({ where: { organizationId, userId: receiver.userId } }), 0);
    assert.equal(await prisma.organizationActivityLog.count({ where: { organizationId,
        actionType: { in: ['invite_accepted', 'grant_issuance_queued'] } } }), 0);
    return { expired: 1, revoked: 1, rejected: 1, newMemberships: 0 };
};
