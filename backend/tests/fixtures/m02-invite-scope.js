const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { encryptAtRest } = require('../../lib/security');
const { generateSecret } = require('../../lib/secretSecurity');
const { assertScenarioTarget } = require('./m02-target');

async function setup({ actor, request, prisma }) {
    await assertScenarioTarget(prisma);
    assert.equal(process.env.ORG_INVITE_DELIVERY_MODE, 'disabled');
    const owner = await actor('scoped-owner');
    const orgs = '/api/orgs';
    const { organizationId, defaultVaultId: vaultId } = await request(owner, 'POST', orgs, 201, {
        name: 'Scoped Team', slug: 'scoped-team',
        encryptedOrgMetadata: generateSecret(), ownerBootstrapGrantPackage: generateSecret(),
        defaultVaultBootstrap: { nameEncrypted: generateSecret(), grantCiphertext: generateSecret() },
    });
    assert.ok(organizationId && vaultId);
    const { id: groupId } = await prisma.organizationGroup.create({ data: {
        organizationId, name: encryptAtRest('Scoped fixture group', 'orgs.group_name'),
    } });
    const path = orgs + '/' + organizationId + '/invites';
    async function issue(label) {
        const receiver = await actor(label);
        const { inviteId, inviteToken } = await request(owner, 'POST', path, 201, {
            email: label + '@example.test', role: 'member', groupIds: [groupId],
            vaultAssignments: [{ vaultId, canRead: true }],
        });
        assert.ok(inviteId && inviteToken);
        const userId = receiver.userId;
        const counts = async db => ({
            group: await db.organizationGroupMember.count({ where: { groupId } }),
            permissions: await db.organizationVaultPermission.count({ where: { vaultId } }),
            grants: await db.organizationAccessGrant.count({ where: { organizationId } }),
            queued: await db.organizationActivityLog.count({ where: { organizationId, actionType: 'grant_issuance_queued' } }),
        });
        const start = await counts(prisma);
        const check = async (db, status) => {
            const ok = status === 'accepted';
            const invite = await db.organizationInvite.findUniqueOrThrow({ where: { id: inviteId } });
            assert.equal(invite.status, status);
            assert.equal(invite.acceptedByUserId, ok ? userId : null);
            assert.equal(Boolean(invite.acceptedAt), ok);
            const members = await db.organizationMember.findMany({ where: { organizationId, userId } });
            assert.equal(members.length, Number(ok));
            assert.deepEqual(await counts(db), ok ? {
                group: start.group + 1, permissions: start.permissions + 1, grants: start.grants, queued: start.queued + 1,
            } : start);
            if (ok) {
                const id = members[0].id;
                assert.equal(members[0].status, 'active');
                assert.equal(await db.organizationGroupMember.count({ where: { groupId, organizationMemberId: id } }), 1);
                const permission = await db.organizationVaultPermission.findFirstOrThrow({
                    where: { vaultId, subjectId: id, subjectType: 'member' },
                    select: { canRead: true, canWrite: true, canExport: true, canManage: true },
                });
                assert.deepEqual(permission, { canRead: true, canWrite: false, canExport: false, canManage: false });
                assert.equal(await db.organizationActivityLog.count({
                    where: { organizationId, targetId: id, actionType: 'grant_issuance_queued' },
                }), 1);
                assert.equal(await db.organizationAccessGrant.count({ where: { organizationId, organizationMemberId: id } }), 0);
            }
            for (const action of ['accepted', 'revoked']) {
                assert.equal(await db.organizationActivityLog.count({
                    where: { organizationId, targetId: inviteId, actionType: 'invite_' + action },
                }), Number(status === action));
            }
            assert.equal(await db.notification.count({ where: {
                userId: owner.userId, entityId: inviteId, type: 'organization_invite_accepted',
            } }), Number(ok));
        };
        return {
            check,
            accept: code => request(receiver, 'POST', orgs + '/invites/' + inviteId + '/accept', code, {}),
            token: code => request(receiver, 'POST', orgs + '/invites/accept', code, { inviteToken }),
            cancel: code => request(owner, 'POST', path + '/' + inviteId + '/cancel', code, {}),
        };
    }
    return { issue, groupId };
}

async function invitescope(tools) {
    const { prisma } = tools;
    const { issue, groupId } = await setup(tools);
    const item = await issue('scope-retry');
    const transaction = prisma.$transaction;
    let interrupted = false;
    try {
        prisma.$transaction = (work, ...options) => transaction.call(prisma, async tx => {
            const result = await work(tx);
            if (!result?.membership) return result;
            await item.check(tx, 'accepted');
            interrupted = true;
            throw new Error('Synthetic interruption after scoped writes.');
        }, ...options);
        await item.token(500);
    } finally {
        prisma.$transaction = transaction;
    }
    assert.ok(interrupted);
    await item.check(prisma, 'pending');
    const retried = await item.accept(200);
    assert.deepEqual(retried.appliedGroupIds, [groupId]);
    assert.equal(retried.appliedVaultPermissionCount, 1);
    assert.equal((await item.cancel(409)).code, 'ORG_INVITE_INVALID');
    await item.check(prisma, 'accepted');
    return { scopedRollback: 1, readOnlyPermissions: 1, queued: 1, grantsIssued: 0 };
}

// Hold the first transaction open until PostgreSQL itself confirms that the
// second connection is waiting for it. Never wait on a second SQLite writer.
async function race(prisma, first, second) {
    const transaction = prisma.$transaction;
    let participants = 0;
    let waiter;
    let competing;
    let blocked = false;
    try {
        prisma.$transaction = (work, ...options) => transaction.call(prisma, async tx => {
            const order = ++participants;
            if (order === 2) {
                const [row] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
                waiter = row.pid;
                return work(tx);
            }
            assert.equal(order, 1);
            const result = await work(tx);
            competing = second(409).then(value => ({ value }), error => ({ error }));
            const deadline = Date.now() + 2500;
            while (Date.now() < deadline) {
                if (waiter) {
                    const [row] = await tx.$queryRaw`SELECT pg_backend_pid() = ANY(pg_blocking_pids(${waiter}::int)) AS blocked`;
                    if (row.blocked) {
                        blocked = true;
                        break;
                    }
                }
                await delay(15);
            }
            assert.ok(blocked, 'No PostgreSQL blocker observed.');
            return result;
        }, ...options);
        await first(200);
    } finally {
        prisma.$transaction = transaction;
        if (competing) await competing;
    }
    assert.equal(participants, 2);
    const loser = await competing;
    if (loser.error) throw loser.error;
    assert.equal(loser.value.code, 'ORG_INVITE_INVALID');
}

async function invitecontention(tools) {
    assert.equal(await assertScenarioTarget(tools.prisma), 'postgresql');
    const { issue } = await setup(tools);
    const accepted = await issue('first-accept');
    await race(tools.prisma, accepted.accept, accepted.cancel);
    await accepted.check(tools.prisma, 'accepted');
    const cancelled = await issue('first-cancel');
    await race(tools.prisma, cancelled.cancel, cancelled.token);
    await cancelled.check(tools.prisma, 'revoked');
    return { observedBlockingPairs: 2, accepted: 1, revoked: 1, conflicts: 2 };
}

module.exports = { invitescope, invitecontention };
