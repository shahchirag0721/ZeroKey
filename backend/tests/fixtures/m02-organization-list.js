const assert = require('node:assert/strict');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');

module.exports = async function organizationList({ actor, request, prisma }) {
    assertDisposableSqliteTarget();
    assert.equal(process.env.NODE_ENV, 'test');
    const owner = await actor('list-owner');
    const member = await actor('list-member', 'member', owner.orgId);
    const other = await actor('list-other');
    const removed = await actor('list-removed', 'member', owner.orgId, 'removed');
    const list = async user => (await request(user, 'GET', '/api/orgs', 200)).organizations;
    const fields = [
        'id', 'name', 'slug', 'status', 'createdAt', 'updatedAt', 'role', 'memberId',
        'memberStatus', 'delegatedPersonas', 'adminCapabilities', 'adminCapabilitySources',
    ].sort();
    for (const [user, role] of [[owner, 'owner'], [member, 'member'], [other, 'owner']]) {
        const rows = await list(user);
        assert.equal(rows.length, 1);
        const [entry] = rows;
        assert.deepEqual(Object.keys(entry).sort(), fields);
        assert.equal(entry.id, user.orgId);
        assert.equal(entry.memberId, user.memberId);
        assert.equal(entry.role, role);
        assert.equal(entry.memberStatus, 'active');
        const org = await prisma.organization.findUniqueOrThrow({ where: { id: user.orgId } });
        assert.equal(entry.slug, org.slug);
        assert.equal(entry.status, org.status);
        assert.equal(entry.createdAt, org.createdAt.toISOString());
        assert.equal(entry.updatedAt, org.updatedAt.toISOString());
    }
    assert.deepEqual(await list(removed), []);
    return { organizations: 2, activeMemberships: 3, excludedMemberships: 1 };
};
