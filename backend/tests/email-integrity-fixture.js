const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { buildEmailIdentity, hashEmailLookupWithPepper, inspectEmailLookup, inspectStoredEmail } = require('../lib/security');
const { decodeCanonicalBase64, sealEnvelope } = require('../lib/serverEnvelope');
const { deriveKeyFromSecret, generateSecret } = require('../lib/secretSecurity');
const { inspectOrganizationPrivateMetadata } = require('../org/privateMetadataStore');
const { inspectEmailLookups, reindexEmailLookups, recoverHistoricalAccountEmails } = require('../lib/emailLookupIntegrity');

async function verifyIntegrityFixture(prisma, { postgresql = false } = {}) {
    const previous = process.env.EMAIL_LOOKUP_LEGACY_PEPPERS;
    const previousEncryption = process.env.EMAIL_ENCRYPTION_LEGACY_KEYS;
    const legacy = generateSecret();
    const legacyEncryption = generateSecret();
    process.env.EMAIL_LOOKUP_LEGACY_PEPPERS = legacy;
    process.env.EMAIL_ENCRYPTION_LEGACY_KEYS = legacyEncryption;
    const login = 'legacy-integrity-fixture@example.test';
    const current = 'current-integrity-fixture@example.test';
    let user;
    let second;
    try {
        const { emailEncrypted, emailLookupHash } = buildEmailIdentity(' Legacy-Integrity-Fixture@Example.test ');
        assert.equal(inspectStoredEmail(emailEncrypted).email, login);
        assert.equal(inspectStoredEmail(emailEncrypted, { keys: [deriveKeyFromSecret(generateSecret())] }), null);
        const legacyEnvelope = sealEnvelope(Buffer.from(login), deriveKeyFromSecret(legacyEncryption));
        assert.equal(inspectStoredEmail(legacyEnvelope).email, login);
        const priorIndex = hashEmailLookupWithPepper(login, legacy);
        assert.equal(inspectEmailLookup(login, priorIndex).status, 'legacy');
        assert.equal(inspectEmailLookup(login, randomBytes(32).toString('hex')).status, 'unexplained');
        assert.equal(inspectStoredEmail(login), null);
        assert.equal(inspectStoredEmail(login, { allowLegacyPlaintext: true }).source, 'legacy_plaintext');
        const blob = randomBytes(40).toString('base64');
        assert.equal(inspectOrganizationPrivateMetadata(blob).data.encryptedOrgMetadata, blob);
        assert.equal(inspectOrganizationPrivateMetadata('bad opaque format').format, 'unclassified');
        assert.equal(inspectOrganizationPrivateMetadata('null').format, 'unclassified');
        assert.equal(inspectOrganizationPrivateMetadata('{"enabled":true}').format, 'json_object');
        assert.equal(decodeCanonicalBase64('YR=='), null);
        assert.equal(decodeCanonicalBase64('YQ').toString(), 'a');

        user = await prisma.user.create({ data: {
            emailEncrypted: legacyEnvelope, emailLookupHash: priorIndex, passwordHash: 'fixture', recoveryHash: 'fixture',
        } });
        second = await prisma.user.create({ data: {
            ...buildEmailIdentity(current), passwordHash: 'fixture', recoveryHash: 'fixture',
        } });
        const monitor = await prisma.breachMonitoredEmail.create({ data: {
            email: emailEncrypted, emailLookupHash: priorIndex, userId: user.id,
        } });
        await prisma.breachIncident.create({ data: {
            emailLookupHash: priorIndex, monitoredEmailId: monitor.id, userId: user.id,
            sourceName: 'fixture', severity: 'low', leakedFieldsJson: '[]',
        } });
        const preview = await reindexEmailLookups(prisma, { postgresql });
        assert.equal(preview.verified, true);
        assert.equal(preview.counts.user.legacy, 1);
        assert.equal(preview.counts.breachIncident.legacy, 1);

        await prisma.user.update({ where: { id: second.id }, data: { emailEncrypted } });
        const collision = await reindexEmailLookups(prisma, { apply: true, postgresql });
        assert.equal(collision.applied, false);
        assert.equal(collision.counts.user.collisions, 1);
        assert.equal(collision.counts.user.unexplained, 1);
        const malformed = Buffer.from('invalid fixture envelope').toString('base64');
        await prisma.user.update({ where: { id: second.id }, data: { emailEncrypted: malformed } });
        const rejected = await reindexEmailLookups(prisma, { apply: true, postgresql });
        assert.equal(rejected.applied, false);
        assert.equal(rejected.counts.user.unreadable, 1);
        assert.equal(await prisma.user.count({ where: { id: user.id, emailLookupHash: priorIndex } }), 1);
        await prisma.user.update({ where: { id: second.id }, data: { emailEncrypted: second.emailEncrypted } });

        const result = await reindexEmailLookups(prisma, { apply: true, postgresql });
        assert.equal(result.applied, true);
        assert.equal(result.updated.user, 1);
        assert.equal(result.updated.breachMonitoredEmail, 1);
        assert.equal(result.updated.breachIncident, 1);
        assert.equal(result.counts.user.legacy, 0);
        assert.equal(await prisma.user.count({ where: { id: user.id, emailLookupHash, updatedAt: user.updatedAt } }), 1);
        assert.equal((await inspectEmailLookups(prisma)).verified, true);

        const recoveredKey = deriveKeyFromSecret(generateSecret());
        const recoveredPepper = generateSecret();
        const email = 'historical-envelope@example.test';
        const historicRow = await prisma.user.update({
            where: { id: user.id },
            data: {
                emailEncrypted: sealEnvelope(Buffer.from(email), recoveredKey),
                emailLookupHash: hashEmailLookupWithPepper(email, recoveredPepper),
            },
        });
        const historicalPolicy = {
            historicalKeys: [recoveredKey], lookupPeppers: [recoveredPepper],
            archivedUser: id => id === historicRow.id ? historicRow : undefined, expected: 1, postgresql,
        };
        const verified = await recoverHistoricalAccountEmails(prisma, historicalPolicy);
        assert.equal(verified.eligible, 1);
        assert.equal(verified.applied, 0);
        const missingArchive = await recoverHistoricalAccountEmails(prisma, { ...historicalPolicy, archivedUser: () => null });
        assert.equal(missingArchive.archiveMismatch, 1);
        assert.equal(missingArchive.eligible, 0);
        await prisma.user.update({ where: { id: second.id }, data: buildEmailIdentity(email) });
        const blocked = await recoverHistoricalAccountEmails(prisma, historicalPolicy);
        assert.equal(blocked.collisions, 1);
        await assert.rejects(
            recoverHistoricalAccountEmails(prisma, { ...historicalPolicy, apply: true }),
            /expected count/,
        );
        assert.equal(await prisma.user.count({ where: { id: user.id, emailEncrypted: historicRow.emailEncrypted } }), 1);
        await prisma.user.update({ where: { id: second.id }, data: { emailEncrypted: second.emailEncrypted, emailLookupHash: second.emailLookupHash } });
        const committed = await recoverHistoricalAccountEmails(prisma, { ...historicalPolicy, apply: true });
        assert.equal(committed.applied, 1);
        const after = await prisma.user.findUnique({ where: { id: user.id } });
        assert.equal(inspectStoredEmail(after.emailEncrypted).email, email);
        assert.equal(after.updatedAt.toISOString(), historicRow.updatedAt.toISOString());
        assert.equal(after.passwordHash, historicRow.passwordHash);
    } finally {
        if (previous === undefined) delete process.env.EMAIL_LOOKUP_LEGACY_PEPPERS;
        else process.env.EMAIL_LOOKUP_LEGACY_PEPPERS = previous;
        if (previousEncryption === undefined) delete process.env.EMAIL_ENCRYPTION_LEGACY_KEYS;
        else process.env.EMAIL_ENCRYPTION_LEGACY_KEYS = previousEncryption;
        await prisma.user.deleteMany({ where: { id: { in: [user?.id, second?.id].filter(Boolean) } } });
    }
}

module.exports = { verifyIntegrityFixture };

if (require.main === module) {
    if (process.env.NODE_ENV !== 'test' || !process.env.DATABASE_URL?.startsWith('file:')) {
        throw new Error('Set NODE_ENV=test and use a disposable SQLite fixture.');
    }
    const prisma = require('../prisma/client');
    (async () => {
        if (await prisma.user.count()) throw new Error('The integrity fixture requires an empty database.');
        await verifyIntegrityFixture(prisma);
        console.log('SQLite email integrity and transactional reindex fixture passed.');
    })().catch(() => {
        console.error('SQLite email integrity fixture failed.');
        process.exitCode = 1;
    }).finally(() => prisma.$disconnect());
}
