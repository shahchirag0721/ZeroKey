const assert = require('node:assert/strict');
const { applyAccessReviewDecision, closeAccessReview } = require('../admin/adminAccessReviewService');

const review = {
    id: 'fixture-review',
    organizationId: 'fixture-org',
    snapshot: [{ memberId: 'fixture-member' }],
};
assert.equal(closeAccessReview(review, {}).code, 'ADMIN_ACCESS_REVIEW_DECISIONS_PENDING');
const decision = applyAccessReviewDecision(review, {
    memberId: 'fixture-member', decision: 'approve', reason: 'The access is required for assigned duties.',
}, { decidedByMemberId: 'fixture-reviewer' });
assert.equal(decision.ok, true);
assert.equal(decision.decision.decidedByMemberId, 'fixture-reviewer');
assert.equal(closeAccessReview(decision.review, {}, { closedByMemberId: 'fixture-reviewer' }).review.status, 'completed');
console.log('PASS: independent review decision and completed access review.');
