const assert = require('node:assert/strict');
const { randomUUID, createHmac } = require('node:crypto');
const { isPostgresqlUrl } = require('../prisma/databaseUrl');

const url = process.env.DATABASE_URL;
if (process.env.NODE_ENV !== 'test' || !isPostgresqlUrl(url) || !/^\/zerokey_test(_[a-z0-9]+)?$/.test(new URL(url).pathname)) {
    throw new Error('Use NODE_ENV=test and a dedicated zerokey_test PostgreSQL database.');
}

const prisma = require('../prisma/client');
const { createPostgresqlThrottle } = require('../lib/authThrottle');
const reviews = require('../admin/adminAccessReviewService');
const incidents = require('../admin/adminIncidentService');
const personas = require('../admin/adminPersonaStore');
const dual = require('../admin/adminDualControlStore');
const secrets = require('../admin/adminSecretStore');
const billing = require('../admin/adminBillingStore');

async function checkStores() {
    const marker = new Error('rollback storage test');
    const token = randomUUID();
    try {
        await prisma.$transaction(async (tx) => {
            const user = await tx.user.create({ data: {
                emailLookupHash: token,
                emailEncrypted: 'test-ciphertext',
                passwordHash: 'test-hash',
                recoveryHash: 'test-recovery-hash',
            } });
            const organization = await tx.organization.create({ data: {
                name: 'Storage fixture',
                slug: token,
                createdByUserId: user.id,
            } });
            const orgId = organization.id;
            const reviewerMemberId = 'fixture-reviewer';
            const nowIso = '2026-11-28T12:00:00.123Z';
            const review = await reviews.createAdminAccessReviewInStore(tx, {
                organizationId: orgId, title: 'Review', reviewerMemberIds: [reviewerMemberId], createdAt: nowIso,
            });
            assert.equal(review.createdAt, nowIso);
            assert.equal((await reviews.listAdminAccessReviewsFromStore(tx, orgId, { reviewerMemberId })).length, 1);
            assert.equal((await reviews.listAdminAccessReviewsFromStore(tx, orgId, { reviewerMemberId: 'other' })).length, 0);
            const incident = await incidents.upsertAdminIncidentCaseInStore(tx, orgId, {
                title: 'Test 10% incident', responderMemberIds: [reviewerMemberId],
            });
            assert.ok(incident);
            assert.equal((await incidents.listAdminIncidentCasesFromStore(tx, orgId, {
                responderMemberId: reviewerMemberId, q: 'test 10%',
            })).length, 1);
            await tx.$executeRaw`UPDATE "AdminIncidentCase" SET "responderMemberIdsJson" = 'invalid json' WHERE "id" = ${incident.id}`;
            assert.equal((await incidents.listAdminIncidentCasesFromStore(tx, orgId, { responderMemberId: reviewerMemberId })).length, 0);
            const assignment = await personas.upsertDelegatedPersonaAssignmentInStore(tx, {
                organizationId: orgId, memberId: reviewerMemberId, personas: ['security_admin'], assignedAt: nowIso,
            });
            assert.equal(assignment.assignedAt, nowIso);
            const approval = await dual.createAdminDualControlApprovalInStore(tx, {
                organizationId: orgId,
                allowedActions: ['fixture-action'],
                record: { id: 'approval-' + token, action: 'fixture-action', createdAt: nowIso },
            });
            assert.equal(approval.createdAt, nowIso);
            const [purpose] = secrets.ADMIN_SECRET_STORE_ALLOWED_PURPOSES;
            const secret = await secrets.upsertAdminSecretReferenceInStore(tx, {
                organizationId: orgId, purpose, encryptedSecret: 'fixture-ciphertext', nowIso,
            });
            assert.equal((await secrets.findActiveAdminSecretReferenceByPurpose(tx, orgId, purpose)).id, secret.targetRecord.id);
            const state = await billing.upsertAdminBillingStateInStore(tx, orgId, {
                subscription: { autoRenew: false },
                invoices: [{ id: 'invoice-fixture', number: 'ZK-INV-00008', issuedAt: nowIso, amountDueCents: 300 }],
                reconciliationHistory: [{ runId: 'run-fixture', staleWebhook: true, generatedAt: nowIso }],
            });
            assert.equal(state.subscription.autoRenew, false);
            assert.equal(state.reconciliationHistory[0].staleWebhook, true);
            assert.equal(state.invoices[0].issuedAt, nowIso);
            assert.equal(await billing.nextAdminBillingInvoiceNumber(tx, orgId), 'ZK-INV-00009');
            assert.equal((await billing.getAdminBillingInvoice(tx, orgId, 'invoice-fixture')).amountDueCents, 300);
            throw marker;
        }, { timeout: 20000 });
    } catch (error) {
        if (error !== marker) throw error;
    }
    assert.equal(await prisma.user.count({ where: { emailLookupHash: token } }), 0);
}

async function checkCooldown() {
    const key = randomUUID();
    const subject = randomUUID();
    const scope = 'test-password';
    const bucket = createHmac('sha256', key).update(JSON.stringify([scope, subject])).digest('hex');
    try {
        const policy = { key, maxAttempts: 4, baseMs: 30000, maxMs: 90000, forgetMs: 120000 };
        const first = createPostgresqlThrottle(prisma, policy);
        const second = createPostgresqlThrottle(prisma, policy);
        const now = Date.now();
        const attempts = await Promise.all(Array.from({ length: 8 }, (_, index) =>
            (index % 2 ? first : second).reserve(scope, subject, now)));
        assert.equal(attempts.filter((attempt) => attempt.allowed).length, 4);
        await attempts.find((attempt) => attempt.allowed && !attempt.retryAfterMs).success();
        assert.equal(await second.remaining(scope, subject, now), 30000);
        const after = now + 30001;
        for (let index = 0; index < 4; index++) await first.reserve(scope, subject, after);
        assert.equal(await second.remaining(scope, subject, after), 60000);
        const accepted = await second.reserve(scope, subject, after + 60001);
        await accepted.success();
        assert.equal(await first.remaining(scope, subject, after + 60001), 0);
    } finally {
        await prisma.$executeRaw`DELETE FROM public.auth_attempts WHERE bucket = ${bucket}`;
    }
}

async function main() {
    await checkStores();
    console.log('PASS PostgreSQL admin stores, billing, and rollback');
    await checkCooldown();
    console.log('PASS PostgreSQL concurrent cooldown, escalation, and revision-safe reset');
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
}).finally(() => prisma.$disconnect());
