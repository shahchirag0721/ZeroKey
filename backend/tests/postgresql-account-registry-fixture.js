const assert = require('node:assert/strict');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../prisma/generated-postgresql-client');
const { postgresqlConnectionOptions } = require('../prisma/databaseUrl');
const { AccountIdentityConflict, createAccount } = require('../lib/accountIdentity');
const { assertAccountIdentityRegistryReady, claimAccountIdentity, initializeAccountIdentityRegistry } = require('../lib/accountIdentityRegistry');
const { buildEmailIdentity } = require('../lib/security');
const { generateSecret } = require('../lib/secretSecurity');

async function verifyAccountRegistry(url, port, backupUsers) {
    const prisma = new PrismaClient({ adapter: new PrismaPg(postgresqlConnectionOptions(url)) });
    const names = ['ACCOUNT_IDENTITY_PEPPER', 'EMAIL_LOOKUP_PEPPER', 'EMAIL_LOOKUP_LEGACY_PEPPERS'];
    const before = names.map(name => [name, process.env[name]]);
    process.env.ACCOUNT_IDENTITY_PEPPER = generateSecret();
    const email = 'registry-fixture@example.test';
    const credentials = () => ({ passwordHash: generateSecret(), recoveryHash: generateSecret() });
    try {
        const [target] = await prisma.$queryRaw`SELECT current_database() AS name, current_user AS role, inet_server_port() AS port`;
        assert.deepEqual(target, { name: 'account_registry_fixture', role: 'zk_fixture', port });
        assert.equal(await prisma.user.count(), 0);
        await assert.rejects(assertAccountIdentityRegistryReady(prisma));
        const original = await prisma.user.create({ data: {
            ...buildEmailIdentity(email), ...credentials(), fingerprintPhrase: 'Fixture with \\ and \n and \t',
        } });
        const invalid = await prisma.user.create({ data: {
            emailEncrypted: 'fixture-unreadable-envelope', emailLookupHash: generateSecret(), ...credentials(),
        } });
        const refused = await initializeAccountIdentityRegistry(prisma, { apply: true });
        assert.equal(refused.applied, false);
        assert.equal(refused.counts.unreadable, 1);
        await assert.rejects(assertAccountIdentityRegistryReady(prisma));
        await prisma.user.delete({ where: { id: invalid.id } });
        assert.equal((await initializeAccountIdentityRegistry(prisma)).eligible, true);
        await assert.rejects(initializeAccountIdentityRegistry(prisma, { apply: true, backupUsers: { rows: 1, hash: '0'.repeat(64) } }), /backup account snapshot differs/);
        assert.equal((await initializeAccountIdentityRegistry(prisma, { apply: true, backupUsers: backupUsers() })).counts.claims, 1);
        await assertAccountIdentityRegistryReady(prisma);
        await assert.rejects(prisma.user.create({ data: { ...buildEmailIdentity('claimless-fixture@example.test'), ...credentials() } }));

        process.env.EMAIL_LOOKUP_PEPPER = generateSecret();
        delete process.env.EMAIL_LOOKUP_LEGACY_PEPPERS;
        // Only the registry key is shared in this fixture. Both ordinary digests differ.
        await assert.rejects(createAccount(prisma, { email: ` ${email.toUpperCase()} `, postgresql: true, data: credentials() }), AccountIdentityConflict);
        assert.equal(await prisma.user.count(), 1);
        assert.deepEqual(await prisma.user.findUnique({ where: { id: original.id } }), original);

        const created = await createAccount(prisma, { email: 'new-registry-fixture@example.test', postgresql: true, data: credentials() });
        assert.ok(created.id);
        await assertAccountIdentityRegistryReady(prisma);
        await prisma.$executeRaw`CREATE ROLE zk_registry_runtime NOLOGIN`;
        await prisma.$executeRaw`GRANT SELECT, INSERT ON public."User", public."AccountIdentityClaim" TO zk_registry_runtime`;
        await prisma.$executeRaw`GRANT SELECT ON public."AccountIdentityRegistry" TO zk_registry_runtime`;
        await prisma.$transaction(async tx => {
            await tx.$executeRaw`SET LOCAL ROLE zk_registry_runtime`;
            const [access] = await tx.$queryRaw`SELECT
                has_table_privilege(current_user, 'public."AccountIdentityClaim"', 'DELETE,UPDATE') AS claim_write,
                has_table_privilege(current_user, 'public."AccountIdentityRegistry"', 'DELETE,INSERT,UPDATE') AS registry_write`;
            assert.deepEqual(access, { claim_write: false, registry_write: false });
            await assertAccountIdentityRegistryReady(tx, { runtimeRole: true });
            const address = 'runtime-role-fixture@example.test';
            const row = await tx.user.create({ data: { ...buildEmailIdentity(address), ...credentials() } });
            assert.equal(await claimAccountIdentity(tx, row.id, address, process.env.ACCOUNT_IDENTITY_PEPPER), true);
        });
        await assertAccountIdentityRegistryReady(prisma);
        await assert.rejects(assertAccountIdentityRegistryReady(prisma, { runtimeRole: true }), /permissions or constraints/);
        process.env.ACCOUNT_IDENTITY_PEPPER = generateSecret();
        await assert.rejects(assertAccountIdentityRegistryReady(prisma));
    } finally {
        for (const [name, value] of before) {
            if (value === undefined) delete process.env[name];
            else process.env[name] = value;
        }
        await prisma.$disconnect();
    }
}

module.exports = { verifyAccountRegistry };
