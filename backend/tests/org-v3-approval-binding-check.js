const assert = require('node:assert/strict');

const {
    normalizeApprovalBindingRecord,
    buildApprovalBindingDigest,
    isApprovalBindingReady,
} = require('../org/v3/approvalBinding');

function run() {
    const requestKey = 'mem_1:vault_1';
    const record = {
        requestKey,
        memberId: 'mem_1',
        vaultId: 'vault_1',
        riskLevel: 'high',
        requiredApprovals: 2,
        status: 'ready',
        createdAt: '2026-05-20T12:00:00.000Z',
        updatedAt: '2026-05-20T12:05:00.000Z',
        approvals: [
            {
                actorMemberId: 'owner_1',
                actorRole: 'owner',
                decision: 'approve',
                reason: 'ok',
                decidedAt: '2026-05-20T12:03:00.000Z',
            },
            {
                actorMemberId: 'admin_1',
                actorRole: 'admin',
                decision: 'approve',
                reason: 'ok',
                decidedAt: '2026-05-20T12:04:00.000Z',
            },
        ],
    };

    const normalized = normalizeApprovalBindingRecord(record, requestKey);
    assert.equal(normalized.requestKey, requestKey, 'request key should be preserved');
    assert.equal(normalized.approvals.length, 2, 'normalized approvals should preserve valid entries');
    assert.equal(isApprovalBindingReady(normalized), true, 'ready status with no deny should be ready');

    const digestA = buildApprovalBindingDigest(normalized, requestKey);
    const digestB = buildApprovalBindingDigest({
        ...record,
        approvals: [...record.approvals].reverse(),
    }, requestKey);
    assert.equal(digestA, digestB, 'digest should be stable against input approval ordering');

    const denied = {
        ...record,
        status: 'denied',
        approvals: [
            ...record.approvals,
            {
                actorMemberId: 'admin_2',
                actorRole: 'admin',
                decision: 'deny',
                reason: 'risk',
                decidedAt: '2026-05-20T12:06:00.000Z',
            },
        ],
    };
    assert.equal(isApprovalBindingReady(denied), false, 'denied approval record must not be ready');

    console.log('PASS: organization v3 approval binding checks verified');
}

run();
