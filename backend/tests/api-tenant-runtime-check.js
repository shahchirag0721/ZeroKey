const assert = require('node:assert/strict');
const { once } = require('node:events');
const { deleteDelegatedPersonaAssignmentInStore, upsertDelegatedPersonaAssignmentInStore } = require('../admin/adminPersonaStore');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const { buildEmailIdentity, encryptAtRest } = require('../lib/security');
const { generateSecret } = require('../lib/secretSecurity');
const { createCsrfToken, createSessionToken, hashSessionToken, SESSION_COOKIE_NAME, CSRF_COOKIE_NAME } = require('../lib/session');
const { grantFixtureActions } = require('./fixtures/scopedStepUp');

async function verifyApiTenantBoundaries(prisma) {
    const { createApp } = require('../server');
    async function createActor(label) {
        const user = await prisma.user.create({ data: {
            ...buildEmailIdentity(`${label}-scope@example.test`), passwordHash: generateSecret(), recoveryHash: generateSecret(),
        } });
        const device = await prisma.userDevice.create({ data: { userId: user.id, deviceId: `${label}-device`, deviceNumber: 1, label } });
        const token = createSessionToken();
        const csrf = createCsrfToken();
        const session = await prisma.userSession.create({ data: {
            userId: user.id, deviceId: device.id, sessionTokenHash: hashSessionToken(token), csrfTokenHash: hashSessionToken(csrf),
            expiresAt: new Date(Date.now() + 60_000),
        } });
        return { id: user.id, sessionId: session.id, headers: {
            Cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=${csrf}`, 'x-csrf-token': csrf, 'x-device-id': device.deviceId,
        } };
    }

    const actors = [];
    const server = createApp().listen(0, '127.0.0.1');
    try {
        await once(server, 'listening');
        async function request(method, route, actor, expected, body, code) {
            const response = await fetch(`http://127.0.0.1:${server.address().port}/api${route}`, {
                method, headers: { ...actor.headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
                body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000),
            });
            const data = await response.json();
            assert.equal(response.status, expected, `${method} ${route.replace(/[-\da-f]{36}/g, ':fixture-id')}`);
            if (code) assert.equal(data.code, code);
            return data;
        }
        for (const name of ['owner', 'admin', 'reader', 'former', 'outsider']) actors.push(await createActor(name));
        const [owner, admin, reader, former, outsider] = actors;
        const first = await prisma.organization.create({ data: { name: 'Scope fixture A', slug: 'scope-fixture-a', createdByUserId: owner.id } });
        const second = await prisma.organization.create({ data: { name: 'Scope fixture B', slug: 'scope-fixture-b', createdByUserId: outsider.id } });
        const join = (organizationId, actor, role, status = 'active') => prisma.organizationMember.create({
            data: { organizationId, userId: actor.id, role, status },
        });
        const firstOwner = await join(first.id, owner, 'owner');
        await join(first.id, admin, 'admin');
        const readerMember = await join(first.id, reader, 'member');
        const formerMember = await join(first.id, former, 'member', 'removed');
        const secondOwner = await join(second.id, outsider, 'owner');
        const orgRoute = `/orgs/${first.id}`;
        const vault = (organizationId, memberId) => prisma.organizationVault.create({ data: {
            organizationId, createdByMemberId: memberId, nameEncrypted: generateSecret(),
        } });
        const visible = await vault(first.id, firstOwner.id);
        const hidden = await vault(first.id, firstOwner.id);
        const other = await vault(second.id, secondOwner.id);
        await prisma.organizationVaultPermission.create({ data: {
            vaultId: visible.id, subjectType: 'member', subjectId: readerMember.id, canRead: true,
        } });
        assert.deepEqual((await request('GET', `${orgRoute}/vaults`, owner, 200)).vaults.map(row => row.id).sort(), [visible.id, hidden.id].sort());
        const permitted = (await request('GET', `${orgRoute}/vaults`, reader, 200)).vaults;
        assert.deepEqual(permitted.map(row => row.id), [visible.id]);
        assert.equal(permitted[0].permissions.canWrite, false);
        assert.deepEqual((await request('GET', `/orgs/${second.id}/vaults`, outsider, 200)).vaults.map(row => row.id), [other.id]);
        await request('GET', `${orgRoute}/vaults`, former, 403, undefined, 'ORG_MEMBER_REVOKED');
        await request('GET', `${orgRoute}/vaults`, outsider, 404, undefined, 'ORG_NOT_FOUND');
        assert.equal(await prisma.organizationSession.count({ where: { organizationMemberId: formerMember.id } }), 0);

        const legacyGrant = Buffer.from(JSON.stringify({
            v: 3, kind: 'zerokey-org-vault-grant-v3', scope: 'organization-vault-grant', alg: 'AES-256-GCM',
            orgId: first.id, vaultId: visible.id, memberId: readerMember.id, vaultKeyVersion: 1, grantVersion: 1,
            permissions: { canRead: true, canWrite: false, canManage: false, canExport: false },
            runtimeContext: { kind: 'zerokey-org-runtime-v3', executionMode: 'organization_ork_svk_itemkey',
                organizationId: first.id, vaultId: visible.id, hierarchySchemaVersion: 1, organizationRootKeyVersion: 1,
                vaultKeyVersion: 1, grantVersion: 1, issuerMemberId: firstOwner.id },
            wrappedSharedVaultKey: Buffer.alloc(32, 7).toString('base64'),
            aadDigest: Buffer.alloc(32, 3).toString('base64url'), issuerSignature: Buffer.alloc(64, 2).toString('base64'),
        })).toString('base64');
        const grant = await prisma.organizationAccessGrant.create({ data: {
            organizationId: first.id, vaultId: visible.id, organizationMemberId: readerMember.id,
            grantEnvelopeVersion: 3, grantEnvelopeKind: 'zerokey-org-vault-grant-v3',
            grantCiphertext: encryptAtRest(legacyGrant, 'orgs.access_grant_ciphertext'),
        } });
        const grantRoute = `${orgRoute}/vaults/${visible.id}/grants/me`;
        assert.equal(require('../org/v3/itemEnvelopeV3').validateOrganizationGrantEnvelopeV3(legacyGrant).ok, true);
        await request('GET', grantRoute, reader, 409, undefined, 'ORG_GRANT_REISSUE_REQUIRED');
        await request('GET', grantRoute, outsider, 404, undefined, 'ORG_NOT_FOUND');
        assert.deepEqual(await prisma.organizationAccessGrant.findUniqueOrThrow({ where: { id: grant.id } }), grant);

        for (const actor of [owner, admin]) {
            const result = await request('GET', `${orgRoute}/members`, actor, 200);
            assert.ok(result.members.some(row => row.id === firstOwner.id));
            assert.ok(result.members.every(row => row.id !== secondOwner.id));
        }
        await request('GET', `${orgRoute}/members`, reader, 403, undefined, 'ORG_FORBIDDEN');

        const group = await prisma.organizationGroup.create({ data: {
            organizationId: first.id, name: encryptAtRest('Fixture group A', 'orgs.group_name'),
            members: { create: { organizationMemberId: readerMember.id } },
        } });
        await prisma.organizationGroup.create({ data: { organizationId: second.id, name: encryptAtRest('Fixture group B', 'orgs.group_name') } });
        const groups = (await request('GET', `${orgRoute}/groups`, admin, 200)).groups;
        assert.deepEqual(groups.map(row => row.id), [group.id]);
        assert.equal(groups[0].name, 'Fixture group A');
        assert.deepEqual(groups[0].members.map(row => row.memberId), [readerMember.id]);
        await request('GET', `${orgRoute}/groups`, reader, 403, undefined, 'ORG_FORBIDDEN');
        await request('GET', `${orgRoute}/groups`, outsider, 404, undefined, 'ORG_NOT_FOUND');

        async function createInvite(member, label) {
            const identity = buildEmailIdentity(`${label}-invite@example.test`);
            return prisma.organizationInvite.create({ data: {
                organizationId: member.organizationId, createdByMemberId: member.id, role: 'member',
                email: identity.emailEncrypted, emailLookupHash: identity.emailLookupHash,
                inviteTokenHash: hashSessionToken(createSessionToken()), expiresAt: new Date(Date.now() + 120_000),
            } });
        }
        const invite = await createInvite(firstOwner, 'local');
        const foreignInvite = await createInvite(secondOwner, 'foreign');
        const invitesRoute = `${orgRoute}/invites`;
        const inviteList = (await request('GET', invitesRoute, owner, 200)).invites;
        assert.deepEqual(inviteList.map(row => row.inviteId), [invite.id]);
        assert.equal(inviteList[0].email, 'local-invite@example.test');
        assert.ok(!Object.hasOwn(inviteList[0], 'inviteTokenHash') && !Object.hasOwn(inviteList[0], 'emailLookupHash'));
        await request('GET', invitesRoute, reader, 403, undefined, 'ORG_FORBIDDEN');
        await request('GET', invitesRoute, outsider, 404, undefined, 'ORG_NOT_FOUND');
        const cancelRoute = `${invitesRoute}/${invite.id}/cancel`;
        await request('POST', cancelRoute, reader, 403, {}, 'ORG_FORBIDDEN');
        await request('POST', `${invitesRoute}/${foreignInvite.id}/cancel`, owner, 404, {}, 'ORG_NOT_FOUND');
        const readInvite = id => prisma.organizationInvite.findUniqueOrThrow({ where: { id } });
        assert.deepEqual(await readInvite(invite.id), invite);
        assert.deepEqual(await readInvite(foreignInvite.id), foreignInvite);
        assert.deepEqual(await request('POST', cancelRoute, owner, 200, {}), { inviteId: invite.id, status: 'revoked' });
        await request('POST', cancelRoute, owner, 409, {}, 'ORG_INVITE_INVALID');
        assert.equal((await readInvite(invite.id)).status, 'revoked');
        assert.deepEqual((await request('GET', invitesRoute, owner, 200)).invites, []);
        assert.deepEqual(await readInvite(foreignInvite.id), foreignInvite);
        const cancellationEvent = await prisma.organizationActivityLog.findFirstOrThrow({
            where: { organizationId: first.id, actionType: 'invite_revoked', targetId: invite.id },
        });
        assert.equal(await prisma.organizationActivityLog.count({
            where: { organizationId: first.id, actionType: 'invite_revoked', targetId: invite.id },
        }), 1);
        const foreignEvent = await prisma.organizationActivityLog.create({ data: {
            organizationId: second.id, actorMemberId: secondOwner.id, actionType: 'fixture_event',
        } });

        const billing = `/admin/organizations/${first.id}/billing`;
        await request('GET', billing, owner, 200);
        await request('GET', billing, reader, 403, undefined, 'ADMIN_FORBIDDEN');
        await request('GET', billing, outsider, 404, undefined, 'ORG_NOT_FOUND');

        const adminOrganizations = '/admin/organizations';
        for (const [principal, expectedIds] of [[owner, [first.id]], [admin, [first.id]], [reader, []], [former, []], [outsider, [second.id]]]) {
            const result = await request('GET', adminOrganizations, principal, 200);
            assert.deepEqual(result.organizations.map(row => row.id), expectedIds);
            assert.ok(result.organizations.every(row => !Object.hasOwn(row, 'encryptedPrivateMetadata')));
        }
        const adminRoute = `${adminOrganizations}/${first.id}`;
        const incidents = await request('GET', `${adminRoute}/incidents?limit=2`, owner, 200);
        assert.equal(incidents.organizationId, first.id);
        assert.equal(incidents.filters.limit, 2);
        assert.deepEqual(incidents.incidents, []);
        await request('GET', `${adminRoute}/incidents`, reader, 403, undefined, 'ADMIN_FORBIDDEN');
        await request('GET', `${adminRoute}/incidents`, outsider, 404, undefined, 'ORG_NOT_FOUND');
        const policies = await request('GET', `${adminRoute}/policies`, owner, 200);
        assert.ok(policies && typeof policies === 'object');
        await request('GET', `${adminRoute}/policies`, reader, 403, undefined, 'ADMIN_FORBIDDEN');
        await request('GET', `${adminRoute}/policies`, outsider, 404, undefined, 'ORG_NOT_FOUND');

        for (const suffix of ['/overview', '/audit', '/delegated-personas']) {
            await request('GET', adminRoute + suffix, reader, 403, undefined, 'ADMIN_FORBIDDEN');
            await request('GET', adminRoute + suffix, outsider, 404, undefined, 'ORG_NOT_FOUND');
        }
        assert.ok(await upsertDelegatedPersonaAssignmentInStore(prisma, {
            organizationId: first.id, memberId: readerMember.id, assignedByMemberId: firstOwner.id,
            personas: ['auditor_admin'], reason: 'Synthetic tenant coverage',
        }));
        const overview = await request('GET', `${adminRoute}/overview`, reader, 200);
        assert.equal(overview.organizationId, first.id);
        assert.equal(overview.vaults.total, 2);
        assert.deepEqual(overview.roleContext.delegatedPersonas, ['auditor_admin']);
        assert.ok(!Object.hasOwn(overview.organization, 'encryptedPrivateMetadata'));
        const audit = await request('GET', `${adminRoute}/audit?limit=1`, reader, 200);
        assert.equal(audit.filters.limit, 1);
        assert.equal(audit.count, 1);
        assert.deepEqual(audit.events.map(row => row.id), [cancellationEvent.id]);
        const foreignAudit = await request('GET', `${adminOrganizations}/${second.id}/audit`, outsider, 200);
        assert.deepEqual(foreignAudit.events.map(row => row.id), [foreignEvent.id]);
        await request('GET', `${adminRoute}/delegated-personas`, reader, 403, undefined, 'ADMIN_FORBIDDEN');
        await request('GET', billing, reader, 403, undefined, 'ADMIN_FORBIDDEN');
        const assignments = (await request('GET', `${adminRoute}/delegated-personas`, owner, 200)).assignments;
        assert.deepEqual(assignments.find(row => row.memberId === readerMember.id)?.personas, ['auditor_admin']);
        assert.ok(assignments.every(row => row.memberId !== secondOwner.id));
        await deleteDelegatedPersonaAssignmentInStore(prisma, first.id, readerMember.id);
        await request('GET', `${adminRoute}/overview`, reader, 403, undefined, 'ADMIN_FORBIDDEN');
        await request('GET', `${adminRoute}/audit`, reader, 403, undefined, 'ADMIN_FORBIDDEN');

        const permissionRoute = `${orgRoute}/vaults/${visible.id}/permissions`;
        const permissions = await request('GET', permissionRoute, owner, 200);
        assert.ok(permissions.permissions.some(row => row.subjectId === readerMember.id && row.canRead === true));
        await request('GET', permissionRoute, reader, 403, undefined, 'ORG_FORBIDDEN');
        await request('GET', `${orgRoute}/vaults/${other.id}/permissions`, owner, 404, undefined, 'ORG_NOT_FOUND');

        const createItem = (targetVault, creator) => prisma.organizationItem.create({ data: {
            organizationId: targetVault.organizationId, vaultId: targetVault.id, type: 'login',
            ciphertext: generateSecret(), wrappedItemKey: generateSecret(),
            createdByMemberId: creator.id, updatedByMemberId: creator.id,
        } });
        const readable = await createItem(visible, firstOwner);
        const notGranted = await createItem(hidden, firstOwner);
        const foreign = await createItem(other, secondOwner);
        const older = await prisma.organizationItemVersion.create({ data: {
            organizationId: first.id, itemId: readable.id, ciphertext: generateSecret(), wrappedItemKey: generateSecret(),
            versionNumber: 1, createdByMemberId: firstOwner.id,
        } });
        const itemRoutes = `${orgRoute}/items`;
        const listItems = `${orgRoute}/vaults/${visible.id}/items`;
        const listing = await request('GET', listItems, reader, 200);
        assert.deepEqual(listing.items.map(row => row.id), [readable.id]);
        assert.equal(listing.items[0].ciphertext, readable.ciphertext);
        assert.equal((await request('GET', `${itemRoutes}/${readable.id}`, reader, 200)).ciphertext, readable.ciphertext);
        const history = await request('GET', `${itemRoutes}/${readable.id}/versions`, reader, 200);
        assert.deepEqual(history.versions.map(row => row.versionNumber), [older.versionNumber]);
        assert.equal(history.versions[0].ciphertext, older.ciphertext);
        await request('GET', `${orgRoute}/vaults/${hidden.id}/items`, reader, 403, undefined, 'ORG_FORBIDDEN');
        for (const suffix of ['', '/versions']) {
            await request('GET', `${itemRoutes}/${notGranted.id}${suffix}`, reader, 403, undefined, 'ORG_FORBIDDEN');
            await request('GET', `${itemRoutes}/${foreign.id}${suffix}`, owner, 404, undefined, 'ORG_NOT_FOUND');
            await request('GET', `${itemRoutes}/${readable.id}${suffix}`, former, 403, undefined, 'ORG_MEMBER_REVOKED');
        }
        await prisma.organizationVaultPermission.updateMany({ where: { vaultId: visible.id, subjectId: readerMember.id }, data: { canRead: false } });
        await request('GET', listItems, reader, 403, undefined, 'ORG_FORBIDDEN');
        await request('GET', `${itemRoutes}/${readable.id}`, reader, 403, undefined, 'ORG_FORBIDDEN');
        await request('GET', `${itemRoutes}/${readable.id}/versions`, reader, 403, undefined, 'ORG_FORBIDDEN');
        await request('GET', `${orgRoute}/vaults/${visible.id}/governance`, reader, 403, undefined, 'ORG_FORBIDDEN');
        await prisma.organizationVaultPermission.updateMany({ where: { vaultId: visible.id, subjectId: readerMember.id }, data: { canRead: true } });
        const governance = await request('GET', `${orgRoute}/vaults/${visible.id}/governance`, reader, 200);
        assert.equal(governance.organizationId, first.id);
        assert.equal(governance.vaultId, visible.id);
        assert.ok(governance.effective && typeof governance.effective === 'object');
        await request('GET', `${orgRoute}/vaults/${other.id}/governance`, owner, 404, undefined, 'ORG_NOT_FOUND');

        const draft = { nameEncrypted: generateSecret() };
        await request('POST', `${orgRoute}/vaults`, reader, 403, draft, 'ORG_FORBIDDEN');
        await request('POST', `${orgRoute}/vaults`, outsider, 404, draft, 'ORG_NOT_FOUND');
        assert.equal(await prisma.organizationVault.count({ where: { organizationId: first.id } }), 2);
        await request('POST', `${orgRoute}/vaults`, owner, 201, draft);
        assert.equal(await prisma.organizationVault.count({ where: { organizationId: first.id } }), 3);
        assert.equal(await prisma.organizationVault.count({ where: { organizationId: second.id } }), 1);

        const notice = await prisma.notification.create({ data: {
            userId: owner.id, category: 'security', type: 'scope_fixture', title: 'Fixture', message: 'Fixture',
        } });
        const noticeRoute = `/notifications/${notice.id}/read`;
        await request('POST', noticeRoute, reader, 404);
        assert.deepEqual(await prisma.notification.findUniqueOrThrow({ where: { id: notice.id } }), notice);
        const reads = await Promise.all([request('POST', noticeRoute, owner, 200), request('POST', noticeRoute, owner, 200)]);
        assert.equal(reads[0].notification.readAt, reads[1].notification.readAt);
        const savedNotice = await prisma.notification.findUniqueOrThrow({ where: { id: notice.id } });
        assert.equal(savedNotice.isRead, true);
        assert.ok(savedNotice.readAt);

        const deviceRoute = `${orgRoute}/device-sessions`;
        const ownerOrgSession = await prisma.organizationSession.findFirstOrThrow({ where: { sessionId: owner.sessionId, organizationId: first.id } });
        const otherOrgSession = await prisma.organizationSession.findFirstOrThrow({ where: { sessionId: outsider.sessionId, organizationId: second.id } });
        const deviceSessions = await request('GET', deviceRoute, owner, 200);
        assert.equal(deviceSessions.stats.total, deviceSessions.sessions.length);
        assert.ok(deviceSessions.sessions.every(row => row.memberId !== secondOwner.id && row.sessionId !== otherOrgSession.id));
        const listedOwnerSession = deviceSessions.sessions.find(row => row.sessionId === ownerOrgSession.id);
        assert.match(listedOwnerSession?.deviceId || '', /^[a-f\d]{64}$/);
        assert.notEqual(listedOwnerSession.deviceId, ownerOrgSession.deviceId);
        await request('GET', deviceRoute, reader, 403, undefined, 'ORG_FORBIDDEN');
        await request('GET', deviceRoute, outsider, 404, undefined, 'ORG_NOT_FOUND');

        const revokeRoute = id => `${deviceRoute}/${encodeURIComponent(id)}/revoke`;
        const stepUp = (actor, action) => grantFixtureActions(prisma, { userId: actor.id, headers: actor.headers }, action);
        await stepUp(owner, 'org_policy_update');
        const wrongAction = await request('POST', revokeRoute(ownerOrgSession.id), owner, 403, {});
        assert.equal(wrongAction.stepUpRequired, true);
        assert.equal(wrongAction.action, 'org_session_revoke');
        await stepUp(admin, 'org_session_revoke');
        await request('POST', revokeRoute(ownerOrgSession.id), admin, 403, {}, 'ORG_FORBIDDEN');
        await stepUp(owner, 'org_session_revoke');
        await request('POST', revokeRoute(otherOrgSession.id), owner, 404, {}, 'ORG_NOT_FOUND');
        const readOrgSession = id => prisma.organizationSession.findUniqueOrThrow({ where: { id } });
        assert.deepEqual(await readOrgSession(ownerOrgSession.id), ownerOrgSession);
        assert.deepEqual(await readOrgSession(otherOrgSession.id), otherOrgSession);
        await stepUp(owner, 'org_session_revoke');
        const revoked = await request('POST', revokeRoute(ownerOrgSession.id), owner, 200, {});
        assert.equal(revoked.status, 'revoked');
        assert.equal(revoked.memberId, firstOwner.id);
        assert.ok((await readOrgSession(ownerOrgSession.id)).revokedAt);
        assert.deepEqual(await readOrgSession(otherOrgSession.id), otherOrgSession);
        assert.equal(await prisma.organizationActivityLog.count({
            where: { organizationId: first.id, actionType: 'organization_session_revoked', targetId: ownerOrgSession.id },
        }), 1);
        await request('GET', `${orgRoute}/vaults`, owner, 403, undefined, 'ORG_SESSION_REVOKED');
        await request('GET', `${orgRoute}/vaults`, reader, 200);
        await request('GET', `${adminRoute}/audit`, owner, 403, undefined, 'ORG_SESSION_REVOKED');
        console.log('PASS HTTP tenant scope, historical grant preservation, scoped writes and revocation.');
        return {
            'GET /api/orgs/:orgId/vaults': 'Owner and read-only grants scoped to this tenant. Other tenant, removed member and revoked organization session denied.',
            'GET /api/orgs/:orgId/members': 'Owner and administrator see only tenant members. Read-only member denied.',
            'GET /api/orgs/:orgId/vaults/:vaultId/grants/me': 'Legacy metadata is preserved. Secure retrieval requires the approved wrap and scoped membership.',
            'GET /api/admin/organizations/:orgId/billing': 'Owner allowed. Read-only member and other tenant denied.',
            'GET /api/admin/organizations': 'Active owners and administrators listed only their tenant. Ordinary and removed members got an empty list. Private organization metadata was absent.',
            'GET /api/admin/organizations/:orgId/incidents': 'Owner received the scoped filtered incident response. Ordinary member and other tenant denied.',
            'GET /api/admin/organizations/:orgId/policies': 'Owner passed the policy proxy admission and handler. Ordinary member and other tenant denied.',
            'GET /api/admin/organizations/:orgId/overview': 'An assigned auditor persona read local vault counts and role context without private metadata. Ordinary and foreign members denied. Removing the assignment revoked access.',
            'GET /api/admin/organizations/:orgId/audit': 'Delegated auditor read the tenant-scoped latest event with a bounded query. The other owner saw only their own event. Unassigned, foreign and revoked sessions denied.',
            'GET /api/admin/organizations/:orgId/delegated-personas': 'Owner listed assignments for the local tenant. Ordinary member, delegated auditor and other tenant denied.',
            'GET /api/orgs/:orgId/groups': 'Administrator read only the local group and its membership. Ordinary and foreign members denied.',
            'GET /api/orgs/:orgId/invites': 'Owner listed the local pending invite without lookup or token hashes and no longer saw it after cancellation. Ordinary and foreign members denied.',
            'POST /api/orgs/:orgId/invites/:inviteId/cancel': 'Owner revoked a local invite and produced one audit event. Ordinary member and foreign resource attempts left both invites unchanged. Repeat cancellation returned conflict.',
            'GET /api/orgs/:orgId/vaults/:vaultId/governance': 'Reader received the granted vault governance profile only with current permission. Foreign resource and missing grant denied.',
            'GET /api/orgs/:orgId/device-sessions': 'Owner saw local session rows and hashed device identifiers. Ordinary and other-tenant members denied.',
            'POST /api/orgs/:orgId/device-sessions/:sessionId/revoke': 'Exact step-up allowed the owner to revoke their Organization session with one audit event. Wrong action, administrator targeting the owner and foreign session attempts left target rows unchanged. Org and Admin requests then rejected the revoked session.',
            'GET /api/orgs/:orgId/vaults/:vaultId/permissions': 'Owner can inspect exact vault permission. Read-only member and cross-tenant vault denied.',
            'GET /api/orgs/:orgId/vaults/:vaultId/items': 'Granted reader received only the chosen vault ciphertext. Hidden vault and removed permission denied.',
            'GET /api/orgs/:orgId/items/:itemId': 'Granted reader received the expected ciphertext. Ungranted vault, removed role, foreign item and revoked permission denied.',
            'GET /api/orgs/:orgId/items/:itemId/versions': 'Granted reader received only the matching item history. Ungranted vault, removed role, foreign item and revoked permission denied.',
            'POST /api/orgs/:orgId/vaults': 'Owner write scoped to tenant. Read-only and other-tenant mutations denied with unchanged vault counts.',
            'POST /api/notifications/:id/read': 'Other account denied with unchanged row. Concurrent owner updates share one read time.',
        };
    } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
        await prisma.organization.deleteMany({ where: { createdByUserId: { in: actors.map(actor => actor.id) } } });
        await prisma.user.deleteMany({ where: { id: { in: actors.map(actor => actor.id) } } });
    }
}

if (require.main === module) {
    assertDisposableSqliteTarget();
    const prisma = require('../prisma/client');
    verifyApiTenantBoundaries(prisma)
        .then(evidence => console.log(JSON.stringify({ scope: 'disposable-sqlite', scenarios: Object.keys(evidence).length, evidence })))
        .catch(error => { console.error(error.message); process.exitCode = 1; })
        .finally(() => prisma.$disconnect());
}

module.exports = { verifyApiTenantBoundaries };
