const { createHash, createHmac, timingSafeEqual } = require('node:crypto');
const { inspectEmailLookup, inspectStoredEmail } = require('./security');
const { isStrongGeneratedSecret, secretValue } = require('./secretSecurity');

function accountIdentityKey() {
    const key = secretValue('ACCOUNT_IDENTITY_PEPPER');
    if (key && !isStrongGeneratedSecret(key)) throw new Error('Account identity registry key is invalid.');
    return key;
}

function keyCheck(key) {
    return createHmac('sha256', key).update('zerokey:account-identity-key-check:v1').digest('hex');
}

function fingerprint(key, address) {
    return createHmac('sha256', key).update('zerokey:account-identity:v1\0').update(address).digest('hex');
}

async function verifyRegistryKey(client, key) {
    const [row] = await client.$queryRaw`SELECT "keyCheck" FROM public."AccountIdentityRegistry" WHERE "active"`;
    if (!/^[a-f0-9]{64}$/.test(row?.keyCheck || '') || !timingSafeEqual(Buffer.from(row.keyCheck), Buffer.from(keyCheck(key)))) {
        throw new Error('Account identity registry is inactive or uses a different key.');
    }
}

async function assertAccountIdentityRegistryReady(client, { runtimeRole = false } = {}) {
    const key = accountIdentityKey();
    if (!key) throw new Error('Account identity registry key is required.');
    await verifyRegistryKey(client, key);
    const [row] = await client.$queryRaw`SELECT EXISTS (
        SELECT FROM public."User" u WHERE NOT EXISTS (
            SELECT FROM public."AccountIdentityClaim" c WHERE c."userId" = u.id
        )
    ) AS missing`;
    if (row?.missing !== false) throw new Error('Account identity registry is incomplete.');
    if (runtimeRole) {
        const [policy] = await client.$queryRaw`SELECT
            has_table_privilege(current_user, 'public."AccountIdentityRegistry"', 'SELECT')
                AND has_table_privilege(current_user, 'public."AccountIdentityClaim"', 'SELECT')
                AND has_table_privilege(current_user, 'public."AccountIdentityClaim"', 'INSERT')
                AND NOT has_table_privilege(current_user, 'public."AccountIdentityRegistry"', 'INSERT,UPDATE,DELETE,TRUNCATE')
                AND NOT has_table_privilege(current_user, 'public."AccountIdentityClaim"', 'UPDATE,DELETE,TRUNCATE') AS permissions,
            EXISTS (SELECT FROM pg_trigger WHERE tgrelid = 'public."User"'::regclass
                AND tgname = 'require_account_identity_claim' AND tgenabled IN ('O', 'A') AND tgdeferrable AND tginitdeferred) AS enforced,
            EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'public."AccountIdentityClaim"'::regclass
                AND contype = 'u' AND convalidated AND pg_get_constraintdef(oid) = 'UNIQUE (fingerprint)') AS unique_claims`;
        if (!policy?.permissions || !policy.enforced || !policy.unique_claims) {
            throw new Error('Account identity registry permissions or constraints are incomplete.');
        }
    }
}

async function claimAccountIdentity(tx, userId, address, key) {
    await verifyRegistryKey(tx, key);
    const affected = await tx.$executeRaw`INSERT INTO public."AccountIdentityClaim" ("userId", "fingerprint")
        VALUES (${userId}, ${fingerprint(key, address)}) ON CONFLICT ("fingerprint") DO NOTHING`;
    return affected === 1;
}

async function verifyAccountBackupSnapshot(tx, expected) {
    const rows = await tx.$queryRaw`SELECT row_to_json(u)::text AS value FROM public."User" AS u
        ORDER BY row_to_json(u)::text COLLATE "C"`;
    const digest = createHash('sha256');
    const windowsDigest = createHash('sha256');
    // Match the text COPY stream produced by the protected restore comparison.
    for (const { value } of rows) {
        const escaped = value.replaceAll('\\', '\\\\');
        digest.update(escaped + '\n');
        windowsDigest.update(escaped + '\r\n');
    }
    const hashes = [digest.digest('hex'), windowsDigest.digest('hex')];
    if (rows.length !== expected.rows || !hashes.includes(expected.hash)) {
        throw new Error('The protected backup account snapshot differs from the current target.');
    }
}

async function initializeAccountIdentityRegistry(prisma, { apply = false, backupUsers } = {}) {
    const key = accountIdentityKey();
    if (apply && !key) throw new Error('Account identity registry key is required.');
    return prisma.$transaction(async tx => {
        if (apply) {
            await tx.$executeRaw`SET LOCAL lock_timeout = '5s'`;
            await tx.$executeRaw`LOCK TABLE public."User", public."AccountIdentityClaim", public."AccountIdentityRegistry" IN SHARE ROW EXCLUSIVE MODE`;
            if (backupUsers) await verifyAccountBackupSnapshot(tx, backupUsers);
            const [state] = await tx.$queryRaw`SELECT
                EXISTS (SELECT FROM public."AccountIdentityClaim") OR EXISTS (SELECT FROM public."AccountIdentityRegistry") AS populated`;
            if (state?.populated !== false) throw new Error('Account identity registry is already populated.');
        }
        const counts = { users: 0, unreadable: 0, unverified: 0, collisions: 0, claims: 0 };
        const seen = new Set();
        const claims = [];
        let after;
        for (;;) {
            const rows = await tx.user.findMany({
                take: 250, orderBy: { id: 'asc' }, ...(after && { where: { id: { gt: after } } }),
                select: { id: true, emailEncrypted: true, emailLookupHash: true },
            });
            if (!rows.length) break;
            for (const row of rows) {
                counts.users++;
                const address = inspectStoredEmail(row.emailEncrypted)?.email;
                if (!address) {
                    counts.unreadable++;
                    continue;
                }
                if (seen.has(address)) counts.collisions++;
                seen.add(address);
                if (inspectEmailLookup(address, row.emailLookupHash).status === 'unexplained') {
                    counts.unverified++;
                } else if (apply) {
                    claims.push({ userId: row.id, fingerprint: fingerprint(key, address) });
                }
            }
            after = rows.at(-1).id;
        }
        const eligible = counts.unreadable === 0 && counts.unverified === 0 && counts.collisions === 0;
        if (apply && eligible) {
            for (const claim of claims) {
                const count = await tx.$executeRaw`INSERT INTO public."AccountIdentityClaim" ("userId", "fingerprint") VALUES (${claim.userId}, ${claim.fingerprint})`;
                if (count !== 1) throw new Error('Account identity claim could not be verified.');
                counts.claims++;
            }
            await tx.$executeRaw`INSERT INTO public."AccountIdentityRegistry" ("active", "keyCheck") VALUES (TRUE, ${keyCheck(key)})`;
            await assertAccountIdentityRegistryReady(tx);
        }
        return { eligible, applied: apply && eligible, counts };
    }, { isolationLevel: apply ? 'ReadCommitted' : 'RepeatableRead', timeout: 600_000 });
}

module.exports = { accountIdentityKey, assertAccountIdentityRegistryReady, claimAccountIdentity, initializeAccountIdentityRegistry };
