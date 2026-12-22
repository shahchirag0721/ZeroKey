// Populated group writes through the normal API. Only the launcher may supply a database.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
assertDisposableSqliteTarget();
process.env.ADMIN_STEP_UP_MODE = 'enforce';
const prisma = require('../prisma/client');
const { buildEmailIdentity, encryptAtRest } = require('../lib/security');
const { generateSecret } = require('../lib/secretSecurity');
const { createSessionToken, createCsrfToken, hashSessionToken, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } = require('../lib/session');
const { createApp } = require('../server');

async function actor(label, role, tenant) {
    const { id: userId } = await prisma.user.create({ data: {
        ...buildEmailIdentity(label + '@example.test'), passwordHash: generateSecret(), recoveryHash: generateSecret(),
    } });
    const orgId = tenant || (await prisma.organization.create({
        data: { name: label, slug: label, createdByUserId: userId },
    })).id;
    const member = await prisma.organizationMember.create({ data: {
        organizationId: orgId, userId, role, status: 'active',
    } });
    const device = await prisma.userDevice.create({ data: { userId, deviceId: label + '-device', deviceNumber: 1, label } });
    const token = createSessionToken();
    const csrf = createCsrfToken();
    await prisma.userSession.create({ data: { userId, deviceId: device.id, sessionTokenHash: hashSessionToken(token),
        csrfTokenHash: hashSessionToken(csrf), expiresAt: new Date(Date.now() + 180000) } });
    return { id: member.id, orgId, headers: {
        cookie: SESSION_COOKIE_NAME + '=' + token + '; ' + CSRF_COOKIE_NAME + '=' + csrf,
        'x-csrf-token': csrf, 'x-device-id': device.deviceId, 'content-type': 'application/json',
    } };
}

async function main() {
    const owner = await actor('groups-owner', 'owner');
    const manager = await actor('groups-manager', 'manager', owner.orgId);
    const reader = await actor('groups-reader', 'member', owner.orgId);
    const other = await actor('groups-other', 'owner');
    const untouched = await prisma.organizationGroup.create({ data: {
        organizationId: other.orgId, name: encryptAtRest('Other group', 'orgs.group_name'),
        members: { create: { organizationMemberId: other.id } },
    }, include: { members: true } });
    const server = createApp().listen(0, '127.0.0.1');
    let checks = 0;
    try {
        await once(server, 'listening');
        const base = 'http://127.0.0.1:' + server.address().port + '/api/orgs/' + owner.orgId + '/groups';
        async function request(subject, method, suffix, status, body) {
            const response = await fetch(base + suffix, {
                method, headers: subject.headers, body: JSON.stringify(body),
                redirect: 'error', signal: AbortSignal.timeout(8000),
            });
            const data = await response.json();
            assert.equal(response.status, status, method + ' expected ' + status + ', got ' + response.status);
            if (status === 403) assert.equal(data.code, 'ORG_FORBIDDEN');
            if (status === 404) assert.equal(data.code, 'ORG_NOT_FOUND');
            for (const value of [untouched.id, other.orgId, other.id]) assert.ok(!JSON.stringify(data).includes(value));
            checks++;
            return data;
        }
        const created = await request(manager, 'POST', '', 201, { name: 'First group' });
        assert.ok(created.id);
        const path = '/' + created.id;
        const members = path + '/members';
        const assignment = { memberId: reader.id };
        const renamed = { name: 'Second group', description: 'Synthetic group' };
        const stored = () => prisma.organizationGroup.findUniqueOrThrow({ where: { id: created.id } });
        const count = () => prisma.organizationGroupMember.count({ where: { groupId: created.id } });
        const initial = await stored();
        await request(reader, 'PUT', path, 403, renamed);
        await request(reader, 'DELETE', path, 403);
        await request(reader, 'POST', members, 403, assignment);
        await request(manager, 'PUT', '/' + untouched.id, 404, renamed);
        await request(manager, 'DELETE', '/' + untouched.id, 404);
        await request(manager, 'POST', members, 404, { memberId: other.id });
        assert.deepEqual(await stored(), initial);
        assert.equal(await count(), 0);
        const updated = await request(manager, 'PUT', path, 200, renamed);
        assert.equal(updated.name, renamed.name);
        assert.equal(updated.description, renamed.description);
        const row = await stored();
        assert.notEqual(row.name, renamed.name);
        assert.notEqual(row.description, renamed.description);
        const assigned = await request(manager, 'POST', members, 201, assignment);
        assert.equal(assigned.memberId, reader.id);
        await request(reader, 'DELETE', members + '/' + reader.id, 403);
        assert.equal(await count(), 1);
        const { groups } = await request(owner, 'GET', '', 200);
        assert.deepEqual(groups.map(group => [group.id, group.name, group.members.map(m => m.memberId)]),
            [[created.id, renamed.name, [reader.id]]]);
        assert.equal((await request(manager, 'DELETE', members + '/' + reader.id, 200)).status, 'removed');
        assert.equal(await count(), 0);
        await request(manager, 'DELETE', members + '/' + reader.id, 404);
        await request(manager, 'POST', members, 201, assignment);
        assert.equal((await request(manager, 'DELETE', path, 200)).status, 'deleted');
        assert.equal(await prisma.organizationGroup.findUnique({ where: { id: created.id } }), null);
        assert.equal(await count(), 0);
        const events = await prisma.organizationActivityLog.findMany({
            where: { organizationId: owner.orgId, targetId: created.id },
        });
        assert.deepEqual(events.map(event => event.actionType).sort(), ['group_created', 'group_deleted',
            'group_member_added', 'group_member_added', 'group_member_removed', 'group_updated']);
        assert.ok(events.every(event => event.actorMemberId === manager.id));
        assert.deepEqual(await prisma.organizationGroup.findUniqueOrThrow({
            where: { id: untouched.id }, include: { members: true },
        }), untouched);
        assert.equal(await prisma.organizationActivityLog.count({ where: { organizationId: other.orgId } }), 0);
        console.log(JSON.stringify({ scope: 'disposable-sqlite-groups', checks, events: events.length }));
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    }
}

main().catch(error => {
    console.error('Group lifecycle failed', error.code || error.name, /api-m02-roles.js:(\d+)/.exec(error.stack)?.[1]);
    process.exitCode = 1;
}).finally(() => prisma.$disconnect());
