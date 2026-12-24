const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');
const { generateSecret } = require('../../lib/secretSecurity');
const { hashRecoveryVerifier } = require('../../lib/secretHash');
const { ACCOUNT_DELETION_NOTIFICATION_TYPE: type } = require('../../lib/accountDeletion');

module.exports = async function cancellation({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('cancel-owner');
    const peer = await actor('cancel-peer');
    const { userId } = owner;
    const recoverySecret = generateSecret();
    const recoveryHash = await hashRecoveryVerifier(recoverySecret);
    await prisma.user.update({ where: { id: userId }, data: { recoveryHash } });
    const schedule = (who, offset) => prisma.notification.create({ data: {
        userId: who.userId, type, category: 'security', title: 'Fixture', message: 'Scheduled',
        payloadJson: JSON.stringify({ scheduledFor: new Date(Date.now() + offset).toISOString() }),
    } });
    const foreign = await schedule(peer, 3600000);
    await schedule(owner, 3600000);
    const cancel = code => request({ headers: { 'content-type': 'application/json' } },
        'POST', '/api/auth/account-deletion/cancel', code,
        { email: 'cancel-owner@example.test', recoverySecret });
    const table = prisma.notification;
    const read = table.findFirst;
    let intervened = false;
    let winner;
    table.findFirst = async args => {
        const result = await read.call(table, args);
        if (!intervened && result?.userId === userId && result.type === type) {
            intervened = true;
            winner = await cancel(200);
        }
        return result;
    };
    let retry;
    try {
        retry = await cancel(400);
    } finally {
        table.findFirst = read;
    }
    assert.ok(winner?.ok);
    assert.equal(retry.error, 'No pending account deletion request found.');
    const remaining = () => table.count({ where: { userId, type } });
    assert.equal(await remaining(), 0);
    // An older cancellation may not clear a replacement request while the
    // credential verification is in progress. Use a different row ID.
    const original = await schedule(owner, 3600000);
    let replacement;
    table.findFirst = async args => {
        const row = await read.call(table, args);
        if (row?.id === original.id && !replacement) {
            await table.delete({ where: { id: original.id } });
            replacement = await schedule(owner, 3600000);
        }
        return row;
    };
    try {
        await cancel(400);
    } finally {
        table.findFirst = read;
    }
    assert.ok(replacement);
    assert.deepEqual(await table.findUnique({ where: { id: replacement.id } }), replacement);
    await table.delete({ where: { id: replacement.id } });
    const expired = await schedule(owner, -3600000);
    await cancel(403);
    assert.equal(await remaining(), 1);
    for (const record of [foreign, expired]) {
        assert.deepEqual(await table.findUnique({ where: { id: record.id } }), record);
    }
    const events = await prisma.activityEvent.findMany({ where: { userId, action: 'account_deletion_cancelled' } });
    assert.equal(events.length, 1);
    assert.equal(JSON.parse(events[0].metadataJson).removedRequests, 1);
    assert.equal(await prisma.recoveryAuditLog.count({
        where: { userId, eventType: 'account_deletion_cancel_success' },
    }), 1);
    return { cancelled: 1, repeated: 1, preservedReplacement: 1, preservedDue: 1, protectedPeer: 1, successEvents: 1 };
};
