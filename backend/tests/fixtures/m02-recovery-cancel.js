const assert = require('node:assert/strict');
const { assertScenarioTarget } = require('./m02-target');
const { interleave } = require('./m02-session-overlap');

const route = '/api/auth/recovery/cancel-active';
const permission = 'recovery_settings_change';
const eventType = 'recovery_reset_cancelled';

async function issue(prisma, owner, changes = {}) {
    return prisma.loginTwoFactorChallenge.create({ data: {
        userId: owner.userId, purpose: 'recovery_reset',
        expiresAt: new Date(Date.now() + 120000), ...changes,
    } });
}

async function assertEffects(prisma, owner, expected) {
    const userId = owner.userId;
    assert.equal(await prisma.recoveryAuditLog.count({ where: { userId, eventType } }), expected.length);
    assert.equal(await prisma.notification.count({ where: { userId, type: eventType } }), expected.length);
    const events = await prisma.activityEvent.findMany({ where: { userId, action: eventType } });
    const scopes = events.map(row => {
        const data = JSON.parse(row.metadataJson);
        return data.scope + '-' + data.cancelledChallenges;
    });
    assert.deepEqual(scopes.sort(), [...expected].sort());
}

async function cancelscope({ actor, request, grant, prisma }) {
    await assertScenarioTarget(prisma);
    const owner = await actor('cancel-scope');
    const peer = await actor('cancel-other');
    const first = await issue(prisma, owner);
    const second = await issue(prisma, owner);
    const third = await issue(prisma, owner);
    const foreign = await issue(prisma, peer);
    const unrelated = await issue(prisma, owner, { purpose: 'login' });
    const expired = await issue(prisma, owner, { expiresAt: new Date(Date.now() - 60000) });
    const consumed = await issue(prisma, owner, { consumedAt: new Date() });
    const read = row => prisma.loginTwoFactorChallenge.findUniqueOrThrow({ where: { id: row.id } });
    const apply = (code, input) => request(owner, 'POST', route, code, input);
    const single = recoveryResetChallengeId => ({ recoveryResetChallengeId });
    const cancel = async (input, count) => assert.deepEqual(await apply(200, input), { ok: true, cancelledChallenges: count });
    assert.equal((await apply(403, {})).action, permission);
    await grant(owner, permission);
    const invalid = [single('  '), single(null), single(false), single([]), single({}),
        { recoveryChallengeId: first.id }, { ...single(first.id), extra: true }, []];
    for (const input of invalid) {
        const result = await apply(400, input);
        assert.deepEqual(result, { error: 'Invalid recovery cancellation scope.' });
    }
    await cancel(single(foreign.id), 0);
    await cancel(single(expired.id), 0);
    await cancel(single(unrelated.id), 0);
    await cancel(single(consumed.id), 0);
    for (const row of [first, second, third]) assert.deepEqual(await read(row), row);
    await assertEffects(prisma, owner, []);

    await cancel(single(' ' + first.id + ' '), 1);
    const closed = await read(first);
    assert.ok(closed.consumedAt);
    await cancel(single(first.id), 0);
    assert.deepEqual(await read(second), second);
    assert.deepEqual(await read(third), third);
    await cancel({}, 2);
    await cancel({}, 0);
    assert.deepEqual(await read(first), closed);
    for (const row of [second, third]) assert.ok((await read(row)).consumedAt);
    for (const row of [foreign, expired, unrelated, consumed]) assert.deepEqual(await read(row), row);
    await assertEffects(prisma, owner, ['single-1', 'all-2']);
    await assertEffects(prisma, peer, []);
    return { missingGrantDenied: 1, invalidScopesDenied: invalid.length, unaffectedChallenges: 4,
        singleCancelled: 1, allCancelled: 2, idempotentRetries: 2, cancellationEvents: 2 };
}

// Finish a separate operation after the step-up middleware read its grant,
// before the cancellation handler has entered its transaction.
async function canceloverlap({ actor, request, grant, prisma }) {
    await assertScenarioTarget(prisma);
    const failures = [];
    for (const transition of ['logout', 'session/rotate', 'withdraw']) {
        const owner = await actor('cancel-' + transition.split('/')[0]);
        const row = await issue(prisma, owner);
        await grant(owner, permission);
        const withdraw = transition === 'withdraw';
        const code = withdraw ? 403 : 401;
        let completed = false;
        try {
            const [denied] = await interleave(prisma.stepUpChallenge, 'findFirst',
                (args, item) => args.where.sessionId === owner.sessionId && item?.action === 'grant:' + permission + ':totp',
                async () => {
                    const result = withdraw
                        ? await prisma.stepUpChallenge.deleteMany({ where: { sessionId: owner.sessionId } })
                        : await request(owner, 'POST', '/api/auth/' + transition, 200, {});
                    if (withdraw) assert.equal(result.count, 1);
                    completed = true;
                    return result;
                },
                () => request(owner, 'POST', route, code, {}));
            assert.ok(denied.error);
            if (withdraw) assert.ok(denied.stepUpRequired && denied.action === permission);
        } catch (error) {
            if (!completed || error.code !== 'ERR_ASSERTION' || error.actual !== 200 || error.expected !== code) throw error;
            failures.push(transition);
            continue;
        }
        assert.deepEqual(await prisma.loginTwoFactorChallenge.findUniqueOrThrow({ where: { id: row.id } }), row);
        await assertEffects(prisma, owner, []);
    }
    if (failures.length) console.error('Unexpected stale cancellation', failures);
    assert.deepEqual(failures, []);
    return { staleSessionsDenied: 2, withdrawnGrantDenied: 1, challengesPreserved: 3, cancellationEvents: 0 };
}

module.exports = { cancelscope, canceloverlap };
