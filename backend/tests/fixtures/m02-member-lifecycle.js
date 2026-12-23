const assert = require('node:assert/strict');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');

module.exports = async function memberLifecycle({ prisma, actor, request, grant }) {
    assertDisposableSqliteTarget();
    const owner = await actor('member-owner');
    const { orgId } = owner;
    const manager = await actor('member-manager', 'manager', orgId);
    const member = await actor('member-reader', 'member', orgId);
    const other = await actor('member-other');
    const base = '/api/orgs/' + orgId + '/members';
    const read = target => prisma.organizationMember.findUniqueOrThrow({ where: { id: target.memberId } });
    const foreign = await read(other);
    const update = async (user, target, field, value, status, code) => {
        await grant(user, 'org_member_' + field + '_update');
        const result = await request(user, 'PUT', base + '/' + target.memberId + '/' + field, status, { [field]: value });
        if (code) assert.equal(result.code, code);
        else {
            assert.equal(result.memberId, target.memberId);
            assert.equal(result[field], value);
            assert.equal((await read(target))[field], value);
        }
        return result;
    };
    await update(manager, member, 'role', 'admin', 403, 'ORG_FORBIDDEN');
    await update(member, manager, 'status', 'suspended', 403, 'ORG_FORBIDDEN');
    await update(owner, owner, 'role', 'admin', 409, 'ORG_ROLE_SELF_CHANGE_BLOCKED');
    await update(owner, owner, 'status', 'suspended', 409, 'ORG_STATUS_SELF_CHANGE_BLOCKED');
    await update(owner, other, 'role', 'guest', 404, 'ORG_NOT_FOUND');
    await update(owner, other, 'status', 'suspended', 404, 'ORG_NOT_FOUND');
    assert.equal((await read(member)).role, 'member');
    assert.equal((await read(manager)).status, 'active');
    await update(owner, member, 'role', 'guest', 200);
    await update(owner, member, 'role', 'guest', 200);
    const suspension = await update(owner, member, 'status', 'suspended', 200);
    assert.equal(suspension.revokedOrgSessionCount, 1);
    assert.equal(suspension.revokedUserSessionCount, 0);
    assert.equal((await update(owner, member, 'status', 'suspended', 200)).revokedOrgSessionCount, 0);
    assert.equal((await request(member, 'GET', base, 403)).code, 'ORG_MEMBER_REVOKED');
    await update(owner, member, 'status', 'active', 200);
    assert.equal((await request(member, 'GET', base, 403)).code, 'ORG_SESSION_REVOKED');
    const group = await prisma.organizationGroup.create({ data: {
        organizationId: orgId, name: require('../../lib/security').encryptAtRest('Test group', 'orgs.group_name'),
        members: { create: { organizationMemberId: member.memberId } },
    } });
    await grant(owner, 'org_member_offboard');
    const offboard = await request(owner, 'POST', base + '/' + member.memberId + '/offboard', 200,
        { reason: 'End of synthetic membership' });
    assert.equal(offboard.status, 'removed');
    assert.equal(offboard.removedGroupMembershipCount, 1);
    assert.equal(offboard.revokedUserSessionCount, 0);
    assert.equal((await read(member)).status, 'removed');
    assert.equal(await prisma.organizationGroupMember.count({ where: { groupId: group.id } }), 0);
    await update(owner, member, 'status', 'active', 404, 'ORG_NOT_FOUND');
    assert.equal((await prisma.userSession.findUniqueOrThrow({ where: { id: member.sessionId } })).revokedAt, null);
    assert.deepEqual(await read(other), foreign);
    const events = await prisma.organizationActivityLog.findMany({ where: { organizationId: orgId, targetId: member.memberId } });
    assert.ok(events.every(row => row.actorMemberId === owner.memberId));
    assert.deepEqual(events.map(row => row.actionType).sort(),
        ['member_offboarded', 'member_reactivated', 'member_role_updated', 'member_suspended']);
    return { changes: events.length, revokedOrgSessions: suspension.revokedOrgSessionCount, removedMemberships: 1 };
};
