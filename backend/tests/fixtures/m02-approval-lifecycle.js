const assert = require('node:assert/strict');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');

module.exports = async function approvalLifecycle({ prisma, actor, request, grant }) {
    assertDisposableSqliteTarget();
    assert.equal(process.env.NODE_ENV, 'test');
    assert.equal(process.env.ADMIN_STEP_UP_MODE, 'enforce');
    const requester = await actor('approval-requester');
    const { orgId } = requester;
    const reviewer = await actor('approval-reviewer', 'owner', orgId);
    const member = await actor('approval-member', 'member', orgId);
    const path = '/api/admin/organizations/' + orgId + '/approvals';
    const reason = 'Check independent review with synthetic data';
    const action = 'admin_billing_provider_sync_import';
    const denied = await request(member, 'GET', path, 403);
    assert.equal(denied.approvals, undefined);
    const create = async (body, status) => {
        await grant(requester, 'admin_critical_approval_create');
        return request(requester, 'POST', path, status, body);
    };
    assert.equal((await create({ action, reason: '' }, 400)).code, 'ADMIN_VALIDATION_FAILED');
    assert.equal(await prisma.adminDualControlApproval.count(), 0);
    const { approval } = await create({ action, reason }, 201);
    assert.equal(approval.status, 'pending');
    assert.equal(approval.requestedByMemberId, requester.memberId);
    assert.equal(approval.targetId, orgId);
    assert.equal(approval.subjectDigest, undefined);
    const row = () => prisma.adminDualControlApproval.findUniqueOrThrow({ where: { id: approval.id } });
    const approve = async (user, status) => {
        await grant(user, 'admin_critical_approval_approve');
        return request(user, 'POST', path + '/' + approval.id + '/approve', status, { reason });
    };
    const pending = await row();
    assert.equal((await approve(requester, 403)).code, 'ADMIN_FORBIDDEN');
    assert.deepEqual(await row(), pending);
    const approved = (await approve(reviewer, 200)).approval;
    assert.equal(approved.status, 'approved');
    assert.equal(approved.approvedByMemberId, reviewer.memberId);
    assert.equal(approved.subjectDigest, undefined);
    const persisted = await row();
    assert.equal(persisted.approvedByMemberId, reviewer.memberId);
    assert.equal(persisted.consumedAt, null);
    assert.equal((await approve(reviewer, 409)).code, 'ADMIN_APPROVAL_CONFLICT');
    assert.deepEqual(await row(), persisted);
    const listed = await request(requester, 'GET', path, 200);
    assert.deepEqual(listed.approvals, [approved]);
    for (const actionType of ['admin_critical_approval_requested', 'admin_critical_approval_approved']) {
        assert.equal(await prisma.organizationActivityLog.count({ where: { organizationId: orgId, actionType } }), 1);
    }
    return { requested: 1, approved: 1, consumed: 0 };
};
