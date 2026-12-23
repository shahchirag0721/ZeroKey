const assert = require('node:assert/strict');

module.exports = async function reviewLifecycle({ prisma, actor, request, grant }) {
    const owner = await actor('review-owner');
    const member = await actor('review-member', 'member', owner.orgId);
    const manager = await actor('review-manager', 'manager', owner.orgId);
    const other = await actor('review-other');
    const base = user => '/api/admin/organizations/' + user.orgId + '/access-reviews';
    const post = async (user, action, path, status, body, code) => {
        await grant(user, 'admin_access_review_' + action);
        const data = await request(user, 'POST', path, status, body);
        if (code) assert.equal(data.code, code);
        return data;
    };
    const { review } = await post(owner, 'create', base(owner), 201, {
        title: 'Local access review', reviewerMemberIds: [manager.memberId],
    });
    assert.ok(review.id && review.organizationId === owner.orgId);
    assert.equal(review.status, 'open');
    assert.deepEqual(review.snapshot.map(row => row.memberId).sort(),
        [owner.memberId, manager.memberId, member.memberId].sort());
    const path = base(owner) + '/' + review.id;
    const foreign = base(other) + '/' + review.id;
    const readRow = () => prisma.adminAccessReview.findUniqueOrThrow({ where: { id: review.id } });
    const initial = await readRow();
    const close = { status: 'completed' };
    const vote = (target, decision = 'approve') => ({
        memberId: target.memberId, decision, reason: 'Synthetic access review decision.',
    });
    const decide = (user, body, status = 200, code) =>
        post(user, 'decision', path + '/decisions', status, body, code);
    const finish = (user, status, code) => post(user, 'close', path + '/close', status, close, code);

    assert.equal((await request(member, 'GET', path, 403)).code, 'ADMIN_FORBIDDEN');
    await decide(member, vote(manager), 403, 'ADMIN_FORBIDDEN');
    await decide(owner, vote(owner), 403, 'ADMIN_ACCESS_REVIEW_INDEPENDENT_REVIEWER_REQUIRED');
    await decide(owner, vote(other), 404, 'ADMIN_ACCESS_REVIEW_MEMBER_NOT_FOUND');
    assert.equal((await request(other, 'GET', foreign, 404)).code, 'ADMIN_ACCESS_REVIEW_NOT_FOUND');
    await post(other, 'decision', foreign + '/decisions', 404, vote(member), 'ADMIN_ACCESS_REVIEW_NOT_FOUND');
    await post(other, 'close', foreign + '/close', 404, close, 'ADMIN_ACCESS_REVIEW_NOT_FOUND');
    await finish(owner, 409, 'ADMIN_ACCESS_REVIEW_DECISIONS_PENDING');
    assert.deepEqual(await readRow(), initial);

    const first = await decide(manager, vote(owner));
    assert.equal(first.review.status, 'in_review');
    assert.equal(first.review.summary.pendingCount, 2);
    await decide(owner, vote(manager));
    const pending = await decide(owner, vote(member, 'needs_review'));
    assert.equal(pending.review.summary.pendingCount, 0);
    assert.equal(pending.review.summary.decisions.needs_review, 1);
    await finish(owner, 409, 'ADMIN_ACCESS_REVIEW_DECISIONS_PENDING');

    // An open decision may be replaced. A retry must not count the target twice.
    const resolution = vote(member, 'revoke');
    await decide(owner, resolution);
    const retry = await decide(owner, resolution);
    assert.equal(retry.review.decisions.length, 3);
    assert.equal(retry.review.summary.decisions.revoke, 1);
    assert.equal(retry.review.summary.decisions.needs_review, 0);
    await finish(manager, 403, 'ADMIN_FORBIDDEN');
    const completed = await finish(owner, 200);
    assert.equal(completed.review.status, 'completed');
    assert.equal(completed.review.summary.pendingCount, 0);
    const stored = await readRow();
    assert.equal(stored.organizationId, owner.orgId);
    assert.equal(stored.status, 'completed');
    assert.ok(stored.completedAt);
    const decisions = JSON.parse(stored.decisionsJson);
    assert.equal(decisions.length, 3);
    for (const [target, reviewer, value] of [
        [owner, manager, 'approve'], [manager, owner, 'approve'], [member, owner, 'revoke'],
    ]) {
        const record = decisions.find(row => row.memberId === target.memberId);
        assert.ok(record && record.decidedByMemberId === reviewer.memberId && record.decision === value);
    }

    await finish(owner, 409, 'ADMIN_ACCESS_REVIEW_CLOSED');
    await decide(owner, vote(member), 409, 'ADMIN_ACCESS_REVIEW_CLOSED');
    assert.deepEqual(await readRow(), stored);
    const detail = await request(owner, 'GET', path, 200);
    assert.equal(detail.review.status, stored.status);
    assert.deepEqual(detail.review.decisions, decisions);
    assert.deepEqual(detail.review.summary, JSON.parse(stored.summaryJson));
    const closures = await prisma.organizationActivityLog.findMany({
        where: { targetId: review.id, actionType: 'admin_access_review_closed' },
        select: { actorMemberId: true, organizationId: true },
    });
    assert.deepEqual(closures, [{ actorMemberId: owner.memberId, organizationId: owner.orgId }]);
    return { decisions: decisions.length, closures: closures.length, pending: detail.review.summary.pendingCount };
};
