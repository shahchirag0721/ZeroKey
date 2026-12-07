const assert = require('node:assert/strict');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');
const { getSessionTokenFromRequest, hashSessionToken } = require('../../lib/session');
const { storeStepUpGrant } = require('../../middleware/stepUp');

async function grantFixtureActions(prisma, actor, ...actions) {
    assertDisposableSqliteTarget();
    const headers = actor.writeHeaders || actor.headers;
    const token = getSessionTokenFromRequest({ headers: { cookie: headers?.cookie || headers?.Cookie } });
    assert.ok(token, 'Fixture actor must carry a session cookie.');
    const session = await prisma.userSession.findUnique({ where: { sessionTokenHash: hashSessionToken(token) } });
    assert.equal(session?.userId, actor.userId, 'The fixture grant must bind to the actor’s own session.');
    await prisma.$transaction(async tx => {
        for (const action of actions) {
            assert.equal(await storeStepUpGrant(tx, actor.userId, session.id, action, 'totp'), true);
        }
    });
}

module.exports = { grantFixtureActions };
