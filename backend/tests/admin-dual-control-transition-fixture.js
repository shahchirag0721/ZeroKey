const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const {
    createAdminDualControlApprovalInStore,
    approveAdminDualControlApprovalInStore,
    consumeAdminDualControlApprovalInStore,
} = require('../admin/adminDualControlStore');

async function verifyDualControlTransitions(prisma, { concurrentTransactions = false } = {}) {
    const owner = await prisma.user.create({ data: {
        emailLookupHash: randomUUID(), emailEncrypted: 'fictional', passwordHash: 'fixture', recoveryHash: 'fixture',
    } });
    try {
        const [organization, other] = await Promise.all(['first', 'second'].map(name => prisma.organization.create({ data: {
            name, slug: randomUUID(), createdByUserId: owner.id,
        } })));
        const action = 'fixture-action';
        const approvalId = randomUUID();
        const state = { organizationId: organization.id, approvalId, allowedActions: [action] };
        const scope = { ...state, action, subjectDigest: 'fixture-subject', actorMemberId: 'requesting-member' };
        const approve = (db, actorMemberId) => approveAdminDualControlApprovalInStore(db, { ...state, actorMemberId });
        const consume = db => consumeAdminDualControlApprovalInStore(db, scope);
        const compete = operation => concurrentTransactions ? prisma.$transaction(operation) : operation(prisma);
        const read = () => prisma.adminDualControlApproval.findUniqueOrThrow({ where: { id: approvalId } });

        await createAdminDualControlApprovalInStore(prisma, { ...state, record: {
            ...scope, id: approvalId, requestedByMemberId: scope.actorMemberId,
            status: 'pending', expiresAt: new Date(Date.now() + 120_000).toISOString(),
        } });
        const pending = await read();
        assert.equal((await approve(prisma, scope.actorMemberId)).statusCode, 403, 'Independent approval is required');
        assert.equal((await approveAdminDualControlApprovalInStore(prisma, {
            ...state, organizationId: other.id, actorMemberId: 'other-tenant-member',
        })).statusCode, 404);
        assert.deepEqual(await read(), pending, 'Denied approval must leave the stored row unchanged');

        const decisions = await Promise.all(['reviewer-a', 'reviewer-b'].map(member => compete(db => approve(db, member))));
        assert.equal(decisions.filter(result => result.ok).length, 1);
        assert.equal(decisions.find(result => !result.ok)?.statusCode, 409);
        const approved = await read();
        assert.equal(approved.approvedByMemberId, decisions.find(result => result.ok).approval.approvedByMemberId);
        assert.equal((await consumeAdminDualControlApprovalInStore(prisma, { ...scope, subjectDigest: 'other-subject' })).statusCode, 403);
        assert.deepEqual(await read(), approved, 'Another scope must not consume the approval');

        const uses = await Promise.all([compete(consume), compete(consume)]);
        assert.equal(uses.filter(result => result.ok).length, 1);
        assert.equal(uses.find(result => !result.ok)?.statusCode, 403);
        const consumed = await read();
        assert.equal(consumed.status, 'consumed');
        assert.equal(consumed.consumedByMemberId, scope.actorMemberId);
        assert.equal((await consume(prisma)).statusCode, 403);
        assert.deepEqual(await read(), consumed, 'Rejected repeat must leave the consumed row unchanged');
    } finally {
        await prisma.organization.deleteMany({ where: { createdByUserId: owner.id } });
        await prisma.user.delete({ where: { id: owner.id } });
    }
}

if (require.main === module) {
    assertDisposableSqliteTarget();
    const prisma = require('../prisma/client');
    verifyDualControlTransitions(prisma).then(() => console.log('PASS SQLite dual-control transition isolation and concurrent state preservation.'))
        .catch(error => { console.error(error.message); process.exitCode = 1; })
        .finally(() => prisma.$disconnect());
}

module.exports = { verifyDualControlTransitions };
