const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { assertScenarioTarget } = require('./m02-target');

module.exports = async function removal({ actor, session, request, grant, prisma }) {
    await assertScenarioTarget(prisma);
    const user = await actor('passkey-owner');
    const other = await actor('passkey-other');
    const second = await session(user, 'passkey-second', 2);
    const seed = person => prisma.userPasskey.create({ data: {
        userId: person.userId, credentialId: randomUUID(), credentialPublicKey: 'synthetic-only',
        nickname: 'Local test', transportsJson: '["usb"]',
    } });
    const item = await seed(user);
    const foreign = await seed(other);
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
