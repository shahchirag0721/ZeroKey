const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { assertScenarioTarget } = require('./m02-target');

function seed(prisma, person) {
    return prisma.userPasskey.create({ data: {
        userId: person.userId, credentialId: randomUUID(), credentialPublicKey: 'synthetic-only',
        nickname: 'Local test', transportsJson: '["usb"]',
    } });
}

module.exports = async function removal({ actor, session, request, grant, prisma }) {
    await assertScenarioTarget(prisma);
    const user = await actor('passkey-owner');
    const other = await actor('passkey-other');
    const second = await session(user, 'passkey-second', 2);
    const item = await seed(prisma, user);
    const foreign = await seed(prisma, other);
    const base = '/api/auth/passkeys';
    const list = async person => (await request(person, 'GET', base, 200)).passkeys;
    const remove = (person, code) => request(person, 'DELETE', base + '/' + item.id, code);
    const entries = await list(user);
    assert.deepEqual(entries.map(row => row.id), [item.id]);
    assert.deepEqual(entries[0].transports, ['usb']);
    assert.equal(entries[0].credentialPublicKey, undefined);
    assert.equal((await remove(user, 403)).stepUpRequired, true);
    await grant(other, 'remove_passkey');
    assert.deepEqual(await remove(other, 404), { error: 'Passkey not found.' });
    await grant(user, 'remove_passkey');
    await grant(second, 'remove_passkey');

    // Schedule the second authorized session after the first read. Both
    // requests use real database operations and independent one-use grants.
    const table = prisma.userPasskey;
    const read = table.findFirst;
    let interleaved = false;
    table.findFirst = async args => {
        const row = await read.call(table, args);
        if (!interleaved && row?.id === item.id) {
            interleaved = true;
            assert.deepEqual(await remove(second, 200), { message: 'Passkey removed.' });
        }
        return row;
    };
    try {
        assert.deepEqual(await remove(user, 404), { error: 'Passkey not found.' });
    } finally {
        table.findFirst = read;
    }
    assert.ok(interleaved);
    assert.equal((await remove(user, 403)).stepUpRequired, true);
    await grant(user, 'remove_passkey');
    assert.deepEqual(await remove(user, 404), { error: 'Passkey not found.' });
    assert.deepEqual(await list(user), []);
    assert.deepEqual((await list(other)).map(row => row.id), [foreign.id]);
    assert.deepEqual(await prisma.userPasskey.findUnique({ where: { id: foreign.id } }), foreign);
    const events = await prisma.activityEvent.findMany({ where: { action: 'passkey_removed' } });
    assert.equal(events.length, 1);
    assert.equal(events[0].targetId, item.id);
    assert.equal(events[0].userId, user.userId);
    assert.equal(events[0].status, 'warning');
    return { sessions: 2, removed: 1, removalEvents: events.length, foreignPreserved: 1 };
};

// Interpose after the read and before any write transaction. No database lock
// is held across an HTTP call, and each attempt gets its own one-use grant.
module.exports.passkeysession = async function passkeysession({ actor, request, grant, prisma }) {
    await assertScenarioTarget(prisma);
    const { interleave } = require('./m02-session-overlap');
    for (const transition of ['logout', 'session/rotate', 'expire']) {
        const user = await actor('inventory-' + transition.split('/')[0]);
        const item = await seed(prisma, user);
        await grant(user, 'remove_passkey');
        const [result, status] = await interleave(prisma.userPasskey, 'findFirst',
            (args, row) => args.where.userId === user.userId && row?.id === item.id,
            async () => {
                if (transition === 'expire') {
                    await prisma.userSession.update({ where: { id: user.sessionId }, data: { expiresAt: new Date(Date.now() - 1000) } });
                } else {
                    await request(user, 'POST', '/api/auth/' + transition, 200, {});
                }
                return transition;
            },
            () => request(user, 'DELETE', '/api/auth/passkeys/' + item.id, 401));
        assert.equal(status, transition);
        const saved = await prisma.userPasskey.findUnique({ where: { id: item.id } });
        const events = await prisma.activityEvent.count({ where: { userId: user.userId, action: 'passkey_removed' } });
        assert.deepEqual(result, { error: 'Session expired. Please login again.' });
        assert.deepEqual(saved, item);
        assert.equal(events, 0);
        assert.equal(await prisma.stepUpChallenge.count({ where: { sessionId: user.sessionId, action: { startsWith: 'grant:remove_passkey:' } } }), 0);
    }
    return { staleSessionsDenied: 3, passkeysPreserved: 3, removalEvents: 0 };
};

module.exports.passkeyhistory = async function passkeyhistory({ actor, request, grant, prisma }) {
    await assertScenarioTarget(prisma);
    const { failWrite } = require('./m02-session-lifecycle');
    const user = await actor('history-owner');
    const item = await seed(prisma, user);
    const remove = status => request(user, 'DELETE', '/api/auth/passkeys/' + item.id, status);
    const events = () => prisma.activityEvent.findMany({ where: { userId: user.userId, action: 'passkey_removed' } });
    await grant(user, 'remove_passkey');
    await failWrite(prisma, 'activityEvent', 'create', () => remove(500));
    assert.deepEqual(await prisma.userPasskey.findUniqueOrThrow({ where: { id: item.id } }), item);
    assert.deepEqual(await events(), []);
    assert.equal((await remove(403)).stepUpRequired, true);
    await grant(user, 'remove_passkey');
    assert.deepEqual(await remove(200), { message: 'Passkey removed.' });
    assert.equal(await prisma.userPasskey.findUnique({ where: { id: item.id } }), null);
    const rows = await events();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].targetId, item.id);
    assert.equal(rows[0].targetLabel, item.nickname);
    assert.equal(rows[0].status, 'warning');
    assert.equal((await remove(403)).stepUpRequired, true);
    assert.equal((await events()).length, 1);
    return { failureRolledBack: true, reusedGrantDenied: 2, removed: 1, removalEvents: 1 };
};
