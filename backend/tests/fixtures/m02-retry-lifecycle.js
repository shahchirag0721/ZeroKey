const assert = require('node:assert/strict');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');
const { generateSecret } = require('../../lib/secretSecurity');

module.exports = async function retryLifecycle({ prisma, actor, request, grant }) {
    assertDisposableSqliteTarget();
    const owner = await actor('retry-owner');
    const member = await actor('retry-member', 'member', owner.orgId);
    const events = (targetId, actionType) => prisma.organizationActivityLog.count({
        where: { organizationId: owner.orgId, targetId, actionType },
    });
    const secrets = '/api/admin/organizations/' + owner.orgId + '/secrets';
    await grant(owner, 'admin_secret_upsert', 'admin_secret_revoke', 'org_member_offboard');
    const created = await request(owner, 'POST', secrets, 201, { purpose: 'scim_token', secret: generateSecret() });
    const key = created.secretReference.id;
    const revoke = () => request(owner, 'DELETE', secrets + '/' + key, 200);
    const results = await Promise.allSettled([revoke(), revoke()]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    const times = results.map(result => result.value.secretReference.revokedAt);
    assert.ok(times[0] && times[0] === times[1]);
    assert.equal(await events(key, 'admin_secret_reference_revoked'), 1);

    const offboard = () => request(owner, 'POST',
        '/api/orgs/' + owner.orgId + '/members/' + member.memberId + '/offboard', 200, { reason: 'Synthetic departure' });
    const first = await offboard();
    assert.equal(first.status, 'removed');
    const stored = () => prisma.organizationMember.findUniqueOrThrow({ where: { id: member.memberId } });
    const removed = await stored();
    // A retry still cleans up residual organization access.
    const residual = await prisma.organizationSession.create({ data: {
        organizationId: owner.orgId, organizationMemberId: member.memberId, sessionId: member.sessionId,
    } });
    const again = await offboard();
    assert.equal(again.status, 'removed');
    assert.equal(again.sessionsRevoked, true);
    assert.equal(again.revokedOrgSessionCount, 1);
    assert.equal((await prisma.organizationSession.findUniqueOrThrow({ where: { id: residual.id } })).status, 'revoked');
    assert.equal(again.removedGroupMembershipCount, 0);
    assert.deepEqual(await stored(), removed);
    assert.equal(await events(member.memberId, 'member_offboarded'), 1);
    assert.equal(await events(member.memberId, 'member_offboard_retried'), 1);
    return { concurrentRevocations: 2, revocationEvents: 1, offboardRequests: 2, offboardEvents: 1, retryEvents: 1 };
};
