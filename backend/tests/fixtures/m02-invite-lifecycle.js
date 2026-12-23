const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { generateSecret } = require('../../lib/secretSecurity');
const { encryptAtRest } = require('../../lib/security');
const { assertScenarioTarget } = require('./m02-target');

module.exports = async function invites({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    assert.equal(process.env.ORG_INVITE_DELIVERY_MODE, 'disabled');
    const owner = await actor('inviting-owner');
    const receiver = await actor('invite-recipient');
    const other = await actor('invite-foreign');
    const orgs = '/api/orgs';
    const incoming = async user => (await request(user, 'GET', orgs + '/invites/incoming', 200)).invites;
    const bootstrap = {
        name: 'Synthetic Invite Team', slug: 'synthetic-invite-team',
        encryptedOrgMetadata: generateSecret(), ownerBootstrapGrantPackage: generateSecret(),
        defaultVaultBootstrap: { nameEncrypted: generateSecret(), grantCiphertext: generateSecret() },
    };
    const before = await prisma.organization.count();
    const invalid = await request(owner, 'POST', orgs, 400, { ...bootstrap, defaultVaultBootstrap: {} });
    assert.equal(invalid.code, 'ORG_VALIDATION_FAILED');
    assert.equal(await prisma.organization.count(), before);
    const created = await request(owner, 'POST', orgs, 201, bootstrap);
    const { organizationId, ownerMemberId, defaultVaultId } = created;
    assert.equal(created.status, 'active');
    assert.ok(organizationId && ownerMemberId && defaultVaultId);
    assert.equal((await request(other, 'POST', orgs, 409, bootstrap)).code, 'ORG_CONFLICT');
    assert.equal(await prisma.organization.count(), before + 1);
    const scoped = { organizationId };
    const membership = user => prisma.organizationMember.findFirst({ where: { ...scoped, userId: user.userId } });
    const savedOwner = await membership(owner);
    assert.equal(savedOwner.id, ownerMemberId);
    assert.equal(savedOwner.role, 'owner');
    assert.equal(await prisma.organizationVault.count({ where: scoped }), 1);
    assert.equal(await prisma.organizationPolicy.count({ where: scoped }), 1);
    assert.equal(await prisma.organizationAccessGrant.count({ where: scoped }), 1);
    const group = await prisma.organizationGroup.create({ data: {
        ...scoped, name: encryptAtRest('Synthetic invite group', 'orgs.group_name'),
    } });
    const inviteBody = {
        email: 'invite-recipient@example.test', role: 'member', groupIds: [group.id, group.id],
        vaultAssignments: [{ vaultId: defaultVaultId, canRead: true }],
    };
    const path = orgs + '/' + organizationId + '/invites';
    const { inviteId, inviteToken } = await request(owner, 'POST', path, 201, inviteBody);
    assert.ok(inviteId && inviteToken);
    const invite = () => prisma.organizationInvite.findUniqueOrThrow({ where: { id: inviteId } });
    const pending = await invite();
    assert.equal(pending.status, 'pending');
    assert.ok(pending.inviteTokenHash && pending.inviteTokenHash !== inviteToken);
    assert.ok(pending.email !== inviteBody.email);
    const visible = await incoming(receiver);
    assert.equal(visible.length, 1);
    assert.equal(visible[0].inviteId, inviteId);
    assert.equal(visible[0].organizationName, bootstrap.name);
    assert.equal(visible[0].groupCount, 1);
    assert.equal(visible[0].vaultScopeCount, 1);
    const text = JSON.stringify(visible);
    for (const hidden of [inviteToken, pending.inviteTokenHash, pending.emailLookupHash, group.id, defaultVaultId]) {
        assert.ok(!text.includes(hidden));
    }
    assert.deepEqual(await incoming(other), []);
    const token = (user, status) => request(user, 'POST', orgs + '/invites/accept', status, { inviteToken });
    const decide = (user, action, status) =>
        request(user, 'POST', orgs + '/invites/' + inviteId + '/' + action, status, {});
    assert.equal((await token(other, 403)).code, 'ORG_INVITE_FORBIDDEN');
    for (const action of ['accept', 'reject']) {
        assert.equal((await decide(other, action, 403)).code, 'ORG_INVITE_FORBIDDEN');
    }
    assert.ok(isDeepStrictEqual(await invite(), pending));
    assert.equal(await membership(other), null);
    const accepted = await token(receiver, 200);
    assert.equal(accepted.organizationId, organizationId);
    assert.deepEqual(accepted.appliedGroupIds, [group.id]);
    assert.equal(accepted.appliedVaultPermissionCount, 1);
    const final = await invite();
    assert.equal(final.status, 'accepted');
    assert.equal(final.acceptedByUserId, receiver.userId);
    assert.ok(final.acceptedAt);
    assert.equal((await token(receiver, 409)).code, 'ORG_INVITE_INVALID');
    for (const action of ['accept', 'reject']) {
        assert.equal((await decide(receiver, action, 409)).code, 'ORG_INVITE_INVALID');
    }
    assert.ok(isDeepStrictEqual(await invite(), final));
    assert.deepEqual(await incoming(receiver), []);
    const member = await membership(receiver);
    assert.equal(member.id, accepted.memberId);
    assert.equal(member.role, 'member');
    assert.equal(member.status, 'active');
    assert.equal(await prisma.organizationMember.count({ where: scoped }), 2);
    assert.equal(await prisma.organizationGroupMember.count({ where: { groupId: group.id, organizationMemberId: member.id } }), 1);
    const permission = await prisma.organizationVaultPermission.findFirstOrThrow({
        where: { subjectType: 'member', subjectId: member.id, vaultId: defaultVaultId },
        select: { canRead: true, canWrite: true, canManage: true, canExport: true },
    });
    assert.deepEqual(permission, { canRead: true, canWrite: false, canManage: false, canExport: false });
    assert.equal(await prisma.organizationAccessGrant.count({ where: { ...scoped, organizationMemberId: member.id } }), 0);
    for (const [actionType, targetId] of [
        ['organization_created', organizationId], ['invite_accepted', inviteId], ['grant_issuance_queued', member.id],
    ]) {
        assert.equal(await prisma.organizationActivityLog.count({ where: { ...scoped, actionType, targetId } }), 1);
    }
    const rows = (await request(receiver, 'GET', orgs, 200)).organizations.filter(row => row.id === organizationId);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].memberId, member.id);
    assert.equal(rows[0].role, 'member');
    assert.equal(rows[0].encryptedPrivateMetadata, undefined);
    return { created: 1, accepted: 1, foreignDenials: 3, terminalConflicts: 3, issuanceQueued: 1, issued: 0 };
};
