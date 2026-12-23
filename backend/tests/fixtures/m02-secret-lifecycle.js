// Run through the disposable M02 HTTP launcher with real session-bound grants.
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const { assertDisposableSqliteTarget } = require('../../lib/disposableTestDatabase');
const { generateSecret } = require('../../lib/secretSecurity');
const { collectAdminSensitiveKeyPaths } = require('../../admin/adminRedaction');

module.exports = async function secretLifecycle({ prisma, actor, request, grant }) {
    assertDisposableSqliteTarget();
    assert.equal(process.env.NODE_ENV, 'test');
    assert.equal(process.env.ADMIN_STEP_UP_MODE, 'enforce');
    const owner = await actor('secret-owner');
    const member = await actor('secret-member', 'member', owner.orgId);
    const other = await actor('secret-other');
    const purpose = 'scim_token';
    const values = [generateSecret(), generateSecret(), generateSecret()];
    const path = subject => '/api/admin/organizations/' + subject.orgId + '/secrets';
    const row = id => prisma.adminSecretReference.findUniqueOrThrow({ where: { id } });
    const events = subject => prisma.organizationActivityLog.findMany({
        where: { organizationId: subject.orgId, targetType: 'organization_secret_reference' },
        orderBy: { id: 'asc' },
    });
    function checkPrivate(data) {
        const text = JSON.stringify(data);
        assert.ok(values.every(value => !text.includes(value)), 'Unexpected synthetic plaintext.');
        assert.ok(!/encryptedSecret|secretDigest/i.test(text), 'Unexpected private storage field.');
    }
    let foreignId;
    async function call(subject, method, suffix, status, body) {
        if (method === 'POST') await grant(subject, 'admin_secret_upsert');
        if (method === 'DELETE') await grant(subject, 'admin_secret_revoke');
        const data = await request(subject, method, path(subject) + suffix, status, body);
        checkPrivate(data);
        assert.equal(collectAdminSensitiveKeyPaths(data).length, 0);
        if (subject !== other) {
            const text = JSON.stringify(data);
            assert.ok(!text.includes(other.orgId) && !text.includes(other.memberId) && !text.includes(foreignId));
        }
        if (status === 403) assert.ok(!data.stepUpRequired, 'Role decision requires an active grant.');
        if (status === 404) assert.equal(data.code, 'ORG_NOT_FOUND');
        if (status < 400) assert.equal(data.organizationId, subject.orgId);
        return data;
    }
    async function create(subject, secret) {
        const { secretReference: ref, replacedSecretId } = await call(subject, 'POST', '', 201, { purpose, secret });
        assert.ok(ref.id && !ref.revokedAt && !replacedSecretId);
        assert.equal(ref.version, 1);
        assert.equal(ref.purpose, purpose);
        assert.ok(ref.maskedPreview.endsWith(secret.slice(-4)));
        const stored = await row(ref.id);
        assert.equal(stored.organizationId, subject.orgId);
        assert.ok(stored.encryptedSecret && !stored.encryptedSecret.includes(secret));
        return ref.id;
    }

    foreignId = await create(other, values[2]);
    const foreign = await row(foreignId);
    const foreignEvents = await events(other);
    const originalId = await create(owner, values[0]);
    const original = await row(originalId);
    const target = '/' + originalId;
    await call(member, 'GET', '?includeRevoked=true', 403);
    await call(member, 'POST', '', 403, { purpose, secret: values[1] });
    await call(member, 'DELETE', target, 403);
    await call(owner, 'DELETE', '/' + foreignId, 404);
    assert.ok(isDeepStrictEqual(await row(originalId), original), 'Denied operation changed the original.');

    const revoked = await call(owner, 'DELETE', target, 200);
    assert.equal(revoked.revoked, true);
    const retired = await row(originalId);
    assert.ok(retired.revokedAt);
    assert.equal(revoked.secretReference.revokedAt, retired.revokedAt.toISOString());
    const replacementId = await create(owner, values[1]);
    assert.notEqual(replacementId, originalId);
    const replacement = await row(replacementId);
    const retry = await call(owner, 'DELETE', target, 200);
    assert.equal(retry.revoked, true);
    assert.equal(retry.secretReference.revokedAt, revoked.secretReference.revokedAt, 'Retry changed original revocation time.');
    assert.ok(isDeepStrictEqual(await row(originalId), retired), 'Retry changed retired reference.');
    assert.ok(isDeepStrictEqual(await row(replacementId), replacement), 'Retry changed replacement.');

    const active = await call(owner, 'GET', '', 200);
    assert.deepEqual(active.secrets.map(ref => ref.id), [replacementId]);
    const history = await call(owner, 'GET', '?includeRevoked=true', 200);
    assert.deepEqual(history.secrets.map(ref => ref.id).sort(), [originalId, replacementId].sort());
    assert.equal(history.secrets.find(ref => ref.id === originalId).revokedAt, revoked.secretReference.revokedAt);
    const audit = await events(owner);
    checkPrivate(audit);
    assert.equal(audit.length, 3);
    assert.ok(audit.every(event => event.actorMemberId === owner.memberId));
    assert.deepEqual(audit.filter(event => event.actionType === 'admin_secret_reference_revoked')
        .map(event => event.targetId), [originalId]);
    assert.deepEqual(audit.filter(event => event.actionType === 'admin_secret_reference_upserted')
        .map(event => event.targetId).sort(), [originalId, replacementId].sort());
    assert.ok(isDeepStrictEqual(await row(foreignId), foreign), 'Foreign reference changed.');
    assert.ok(isDeepStrictEqual(await events(other), foreignEvents), 'Foreign audit changed.');
    const malformed = await prisma.adminSecretReference.create({ data: {
        id: require('node:crypto').randomUUID(), organizationId: owner.orgId, purpose, encryptedSecret: '',
    } });
    await call(owner, 'DELETE', '/' + malformed.id, 404);
    assert.ok(isDeepStrictEqual(await row(malformed.id), malformed));
    assert.ok(isDeepStrictEqual(await events(owner), audit));
    return { references: history.secrets.length, active: active.secrets.length, events: audit.length, revocations: 1 };
};
