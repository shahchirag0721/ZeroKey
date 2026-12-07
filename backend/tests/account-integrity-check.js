const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { AccountIdentityConflict, accountEmailLookups, accountOwnsInvitation, createAccount, findAccountByEmail } = require('../lib/accountIdentity');
const { assertDisposableSqliteTarget } = require('../lib/disposableTestDatabase');
const { buildEmailIdentity, hashEmailLookupWithPepper, inspectStoredEmail } = require('../lib/security');
const { applyAccessReviewDecision, createAdminAccessReviewInStore, findAdminAccessReviewById, listAdminAccessReviewsFromStore, updateAdminAccessReviewInStore } = require('../admin/adminAccessReviewService');

const opaque = () => randomBytes(32).toString('base64');

async function verifyReviewWriteConflicts(prisma, userId) {
    const organization = await prisma.organization.create({ data: { name: 'Fixture', slug: 'access-review-fixture', createdByUserId: userId } });
    try {
        const review = await createAdminAccessReviewInStore(prisma, {
            id: 'fixture-review', organizationId: organization.id, snapshot: [{ memberId: 'first-member' }, { memberId: 'second-member' }],
            reviewerMemberIds: ['fixture-reviewer'],
        });
        const listForReviewer = reviewerMemberId => listAdminAccessReviewsFromStore(prisma, organization.id, { reviewerMemberId });
        assert.equal((await listForReviewer('fixture-reviewer')).length, 1);
        assert.equal((await listForReviewer('different-fixture-reviewer')).length, 0);
        const mutation = (memberId, review) => {
            const result = applyAccessReviewDecision(review, { memberId, decision: 'approve', reason: 'Fixture decision' }, { decidedByMemberId: 'fixture-reviewer' });
            assert.equal(result.ok, true);
            return prisma.$transaction(tx => updateAdminAccessReviewInStore(tx, review, result.review));
        };
        const writes = await Promise.all([mutation('first-member', review), mutation('second-member', review)]);
        assert.equal(writes.filter(Boolean).length, 1);
        const refreshed = await findAdminAccessReviewById(prisma, organization.id, review.id);
        const missing = refreshed.decisions[0].memberId === 'first-member' ? 'second-member' : 'first-member';
        const retried = await mutation(missing, refreshed);
        assert.equal(retried.decisions.length, 2);
        assert.equal(await findAdminAccessReviewById(prisma, 'other-fixture-organization', review.id), null);
        for (const reviewerMemberIdsJson of ['invalid', '{"member":"fixture-reviewer"}', '"fixture-reviewer"', '[1,null]', 'null']) {
            await prisma.adminAccessReview.updateMany({ where: { id: review.id, organizationId: organization.id }, data: { reviewerMemberIdsJson } });
            assert.equal((await listForReviewer(reviewerMemberIdsJson === '[1,null]' ? '1' : 'fixture-reviewer')).length, 0);
        }
    } finally {
        await prisma.adminAccessReview.deleteMany({ where: { organizationId: organization.id, id: 'fixture-review' } });
        await prisma.organization.delete({ where: { id: organization.id } });
    }
}

async function verifyRegistrationEndpoint(prisma, createdIds) {
    const server = require('../server').createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    const email = 'endpoint-fixture@example.test';
    const url = `http://127.0.0.1:${server.address().port}/api/auth/register`;
    const register = (address) => {
        const authSalt = opaque();
        return fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: address, password: opaque(), authSalt, recoverySecret: opaque(),
                kdfMaterial: {
                    kdfAlgorithm: 'argon2id', kdfSalt: authSalt, argon2MemoryKib: 1024,
                    argon2Iterations: 1, argon2Parallelism: 1, keyVersion: 1,
                    vaultKeyWrappedByMaster: opaque(), masterWrapNonce: opaque(),
                    vaultKeyWrappedByRecovery: opaque(), recoveryWrapNonce: opaque(),
                },
            }),
        });
    };
    try {
        const created = await register(email);
        assert.equal(created.status, 201);
        const { userId } = await created.json();
        createdIds.add(userId);
        const query = { where: { id: userId }, include: { kdfMaterial: true, keyEnvelope: true } };
        const before = await prisma.user.findUnique(query);
        assert.equal(inspectStoredEmail(before.emailEncrypted)?.email, email);
        if (process.env.EMAIL_ENCRYPTION_KEY_VERSION) {
            assert.ok(before.emailEncrypted.startsWith(`email:v1:${process.env.EMAIL_ENCRYPTION_KEY_VERSION}$`),
                'registration must use the configured email encryption generation');
        }
        if (process.env.AUTH_VERIFIER_PEPPER_VERSION) {
            const { classifyAuthVerifier } = require('../lib/secretHash');
            assert.equal(classifyAuthVerifier(before.passwordHash), 'current', 'registration must use the configured verifier generation');
        }
        for (const response of await Promise.all([register(email), register(` ${email.toUpperCase()} `)])) {
            assert.equal(response.status, 400);
            assert.match((await response.json()).error, /registration is unavailable/);
        }
        assert.deepEqual(await prisma.user.findUnique(query), before);
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
}

async function verifyAccountIntegrity(prisma, { postgresql = false } = {}) {
    assert.equal(await prisma.user.count(), 0, 'The account fixture requires an empty test database.');
    const previousAlias = process.env.EMAIL_LOOKUP_LEGACY_PEPPERS;
    const legacy = opaque();
    process.env.EMAIL_LOOKUP_LEGACY_PEPPERS = legacy;
    const include = { kdfMaterial: true, keyEnvelope: true, twoFactor: true, devices: true, sessions: true, organizationMemberships: true, vaultPasswords: true };
    const email = 'protected-fixture@example.test';
    const createdIds = new Set();
    const create = async (value, data) => {
        const row = await createAccount(prisma, { email: value, data, postgresql });
        createdIds.add(row.id);
        return row;
    };
    const accountData = () => ({
        passwordHash: opaque(), recoveryHash: opaque(),
        kdfMaterial: { create: {
            kdfSalt: opaque(), argon2MemoryKib: 1024, argon2Iterations: 1, argon2Parallelism: 1,
            vaultKeyWrappedByMaster: opaque(), masterWrapNonce: opaque(),
            vaultKeyWrappedByRecovery: opaque(), recoveryWrapNonce: opaque(),
        } },
        keyEnvelope: { create: { wrappedRootKeyByUnlock: opaque(), wrappedRootKeyByRecovery: opaque() } },
    });
    const results = { repeats: 0, parallelAttempts: 0, differentIdentities: 0 };
    try {
        const original = await create(email, {
            ...accountData(),
            twoFactor: { create: { isEnabled: true, secretEncrypted: opaque(), recoveryCodesHashJson: '[]' } },
        });
        const before = await prisma.user.findUnique({ where: { id: original.id }, include });
        for (const alias of [email, email.toUpperCase(), ' ' + email + '\t']) {
            await assert.rejects(create(alias, accountData()), AccountIdentityConflict);
            results.repeats++;
        }
        assert.deepEqual(await prisma.user.findUnique({ where: { id: original.id }, include }), before);
        assert.equal(inspectStoredEmail(original.emailEncrypted).email, email);

        const oldEmail = 'old-fixture@example.test';
        const oldIdentity = buildEmailIdentity(oldEmail);
        oldIdentity.emailLookupHash = hashEmailLookupWithPepper(oldEmail, legacy);
        const oldAccount = await prisma.user.create({ data: { ...oldIdentity, ...accountData() } });
        createdIds.add(oldAccount.id);
        await assert.rejects(create(oldEmail.toUpperCase(), accountData()), AccountIdentityConflict);
        assert.equal((await findAccountByEmail(prisma, oldEmail))?.id, oldAccount.id);
        const currentInvite = buildEmailIdentity(oldEmail);
        assert.equal(accountOwnsInvitation(oldAccount, { email: currentInvite.emailEncrypted, emailLookupHash: currentInvite.emailLookupHash }), true);
        assert.equal(accountOwnsInvitation(original, { email: currentInvite.emailEncrypted, emailLookupHash: currentInvite.emailLookupHash }), false);
        assert.equal(accountOwnsInvitation(oldAccount, { email: currentInvite.emailEncrypted, emailLookupHash: original.emailLookupHash }), false);
        assert.equal(accountEmailLookups(oldAccount).length, 2);

        const attempts = 8;
        const concurrent = await Promise.allSettled(Array.from({ length: attempts }, (_, i) => (
            create(i % 2 ? ' CONCURRENT@example.test ' : 'concurrent@example.test', accountData())
        )));
        assert.equal(concurrent.filter(item => item.status === 'fulfilled').length, 1);
        const refused = concurrent.filter(item => item.status === 'rejected');
        if (postgresql) assert.ok(refused.every(item => item.reason instanceof AccountIdentityConflict));
        const concurrentAccount = await findAccountByEmail(prisma, 'concurrent@example.test', include);
        assert.ok(concurrentAccount.kdfMaterial && concurrentAccount.keyEnvelope);
        results.parallelAttempts = attempts;

        const distinct = await Promise.all(['a', 'b', 'c'].map(letter => create(`${letter}-fixture@example.test`, accountData())));
        assert.equal(new Set(distinct.map(row => row.id)).size, 3);
        results.differentIdentities = distinct.length;
        await assert.rejects(prisma.user.create({ data: { ...buildEmailIdentity(email), ...accountData() } }), error => error.code === 'P2002');
        await prisma.$transaction(async tx => {
            await tx.user.create({ data: { ...buildEmailIdentity('rollback-fixture@example.test'), ...accountData() } });
            throw new Error('Rollback fixture');
        }).then(() => assert.fail('Expected rollback'), error => assert.match(error.message, /Rollback fixture/));
        assert.equal(await findAccountByEmail(prisma, 'rollback-fixture@example.test'), null);
        assert.deepEqual(await prisma.user.findUnique({ where: { id: original.id }, include }), before);
        await verifyRegistrationEndpoint(prisma, createdIds);
        results.registrationRequests = 3;
        await verifyReviewWriteConflicts(prisma, original.id);
        results.concurrentReviewWrites = 2;
        return results;
    } finally {
        if (previousAlias === undefined) delete process.env.EMAIL_LOOKUP_LEGACY_PEPPERS;
        else process.env.EMAIL_LOOKUP_LEGACY_PEPPERS = previousAlias;
        await prisma.user.deleteMany({ where: { id: { in: [...createdIds] } } });
    }
}

async function main() {
    assertDisposableSqliteTarget();
    assert.throws(() => assertDisposableSqliteTarget({ ...process.env, ZEROKEY_TEST_TARGET_PROOF: randomBytes(32).toString('hex') }));
    assert.throws(() => assertDisposableSqliteTarget({ ...process.env, DATABASE_URL: 'file::memory:' }));
    assert.throws(() => assertDisposableSqliteTarget({ ...process.env, DATABASE_URL: 'postgresql://fixture@127.0.0.1/disallowed' }));
    const seed = path.resolve(__dirname, '../scripts/seed-tested-account.js');
    const blocked = spawnSync(process.execPath, [seed], {
        env: { ...process.env, ZEROKEY_TEST_TARGET_PROOF: '' }, encoding: 'utf8', windowsHide: true,
    });
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, /verified disposable SQLite database/);
    const prisma = require('../prisma/client');
    try {
        console.log('SQLite account integrity passed', await verifyAccountIntegrity(prisma));
    } finally {
        await prisma.$disconnect();
    }
}

if (require.main === module) {
    main().catch(error => { console.error('Account integrity fixture failed: ' + error.name); process.exitCode = 1; });
}

module.exports = { verifyAccountIntegrity };
