const {
    buildEmailIdentity,
    getEmailLookupHashCandidates,
    inspectStoredEmail,
    isValidEmailAddress,
    normalizeEmail,
} = require('./security');
const { accountIdentityKey, claimAccountIdentity } = require('./accountIdentityRegistry');

class AccountIdentityConflict extends Error {}

async function findAccountByEmail(client, normalizedEmail, include) {
    const candidates = getEmailLookupHashCandidates(normalizedEmail);
    if (!candidates.length) return null;
    const matches = await client.user.findMany({
        take: 2,
        where: { emailLookupHash: { in: candidates } },
        ...(include && typeof include === 'object' && { include }),
    });
    if (matches.length > 1) throw new AccountIdentityConflict();
    const account = matches[0];
    if (!account) return null;
    const identity = inspectStoredEmail(account.emailEncrypted, { allowLegacyPlaintext: true });
    if (identity?.email !== normalizedEmail) throw new AccountIdentityConflict();
    return account;
}

async function createAccount(client, { email, data, postgresql, select, verifyCreated }) {
    const normalizedEmail = normalizeEmail(email);
    if (!isValidEmailAddress(normalizedEmail)) throw new Error('A valid account identity is required.');
    const identity = buildEmailIdentity(normalizedEmail);
    const candidates = getEmailLookupHashCandidates(normalizedEmail);
    const where = { emailLookupHash: { in: candidates } };
    const registryKey = postgresql ? accountIdentityKey() : '';
    try {
        return await client.$transaction(async tx => {
            if (postgresql && !registryKey) {
                // Serialize account creation with lookup reindexing while allowing existing readers to proceed.
                await tx.$executeRaw`SET LOCAL lock_timeout = '3s'`;
                await tx.$executeRaw`LOCK TABLE public."User" IN SHARE ROW EXCLUSIVE MODE`;
            }
            if (await tx.user.findFirst({ where, select: { id: true } })) throw new AccountIdentityConflict();
            const user = await tx.user.create({ data: { ...data, ...identity }, select });
            verifyCreated?.(user);
            if (registryKey && !await claimAccountIdentity(tx, user.id, normalizedEmail, registryKey)) {
                throw new AccountIdentityConflict();
            }
            return user;
        }, { isolationLevel: postgresql ? 'ReadCommitted' : 'Serializable' });
    } catch (error) {
        // Report a lookup-index race only after the failed transaction releases its locks.
        if (error?.code === 'P2002' && await client.user.findFirst({ where, select: { id: true } })) {
            throw new AccountIdentityConflict();
        }
        throw error;
    }
}

function accountOwnsInvitation(account, invitation) {
    const address = inspectStoredEmail(account?.emailEncrypted, { allowLegacyPlaintext: true })?.email;
    if (!address) return false;
    const invitedAddress = inspectStoredEmail(invitation?.email, { allowLegacyPlaintext: true })?.email;
    if (address !== invitedAddress) return false;
    const lookups = getEmailLookupHashCandidates(address);
    return lookups.includes(account.emailLookupHash) && lookups.includes(invitation.emailLookupHash);
}

function accountEmailLookups(account) {
    const address = inspectStoredEmail(account?.emailEncrypted, { allowLegacyPlaintext: true })?.email;
    const lookups = address ? getEmailLookupHashCandidates(address) : [];
    return lookups.includes(account?.emailLookupHash) ? lookups : [];
}

module.exports = { AccountIdentityConflict, accountEmailLookups, accountOwnsInvitation, createAccount, findAccountByEmail };
