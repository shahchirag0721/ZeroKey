const { buildEmailIdentity, hashEmailLookupWithPepper, inspectEmailLookup, inspectStoredEmail } = require('./security');

const EMAIL_LOOKUP_MODELS = [
    { model: 'user', ciphertext: 'emailEncrypted', index: 'emailLookupHash', collisionScope: true },
    { model: 'breachMonitoredEmail', ciphertext: 'email', index: 'emailLookupHash', collisionScope: 'userId' },
    { model: 'emergencyAccessRequest', ciphertext: 'granteeEmailEncrypted', index: 'granteeEmailLookupHash', owner: 'granteeUserId' },
    { model: 'organizationInvite', ciphertext: 'email', index: 'emailLookupHash', owner: 'acceptedByUserId' },
];

const blankCounts = () => ({
    rows: 0, current: 0, legacy: 0, unexplained: 0, unreadable: 0,
    collisions: 0, ownershipMismatch: 0, unverifiedParent: 0, legacyPlaintext: 0,
});

async function* pages(model, select) {
    let cursor;
    while (true) {
        const batch = await model.findMany({
            select, orderBy: { id: 'asc' }, take: 200, ...(cursor ? { where: { id: { gt: cursor } } } : {}),
        });
        if (batch.length === 0) return;
        yield* batch;
        cursor = batch.at(-1).id;
    }
}

async function inspectEmailLookups(tx, { keys, keyForGeneration, planChanges = false } = {}) {
    const counts = {};
    const changes = [];
    const userAddresses = new Map();
    const monitored = new Map();
    for (const entry of EMAIL_LOOKUP_MODELS) {
        const { model, ciphertext, index, collisionScope, owner } = entry;
        const summary = counts[model] = blankCounts();
        const occupied = new Set();
        const columns = { id: true, [ciphertext]: true, [index]: true, updatedAt: true };
        if (typeof collisionScope === 'string') columns[collisionScope] = true;
        if (owner) columns[owner] = true;
        for await (const row of pages(tx[model], columns)) {
            summary.rows += 1;
            if (model === 'breachMonitoredEmail') monitored.set(row.id, { owner: row.userId });
            const decoded = inspectStoredEmail(row[ciphertext], { keys, keyForGeneration, allowLegacyPlaintext: true });
            if (!decoded) {
                summary.unreadable += 1;
                continue;
            }
            const { email, source } = decoded;
            const match = inspectEmailLookup(email, row[index]);
            summary[match.status] += 1;
            const canonical = match.candidates[0];
            if (collisionScope) {
                const scoped = typeof collisionScope === 'string' ? row[collisionScope] : '';
                const key = JSON.stringify([scoped, canonical]);
                if (occupied.has(key)) summary.collisions += 1;
                occupied.add(key);
            }
            if (model === 'user' && match.status !== 'unexplained') userAddresses.set(row.id, canonical);
            if (owner && row[owner]) {
                const verifiedAccount = userAddresses.get(row[owner]);
                if (!verifiedAccount) summary.unverifiedParent += 1;
                else if (verifiedAccount !== canonical) summary.ownershipMismatch += 1;
            }
            if (model === 'breachMonitoredEmail' && match.status !== 'unexplained') {
                monitored.set(row.id, { owner: row.userId, canonical, candidates: match.candidates, source });
            }
            if (match.status !== 'legacy') continue;
            if (source === 'legacy_plaintext') summary.legacyPlaintext += 1;
            if (planChanges) changes.push({
                model,
                where: { id: row.id, [ciphertext]: row[ciphertext], [index]: row[index], updatedAt: row.updatedAt },
                data: { [index]: canonical, updatedAt: row.updatedAt },
            });
        }
    }

    const incidentCounts = counts.breachIncident = blankCounts();
    const columns = { id: true, userId: true, monitoredEmailId: true, emailLookupHash: true, updatedAt: true };
    for await (const row of pages(tx.breachIncident, columns)) {
        incidentCounts.rows += 1;
        const parent = monitored.get(row.monitoredEmailId);
        if (!parent || parent.owner !== row.userId) {
            incidentCounts.ownershipMismatch += 1;
            continue;
        }
        if (!parent.candidates) {
            incidentCounts.unverifiedParent += 1;
            continue;
        }
        const match = parent.candidates.indexOf(row.emailLookupHash);
        if (match < 0) {
            incidentCounts.unexplained += 1;
            continue;
        }
        incidentCounts[match ? 'legacy' : 'current'] += 1;
        if (!match) continue;
        if (parent.source === 'legacy_plaintext') incidentCounts.legacyPlaintext += 1;
        if (planChanges) changes.push({
            model: 'breachIncident',
            where: { id: row.id, userId: row.userId, monitoredEmailId: row.monitoredEmailId, emailLookupHash: row.emailLookupHash, updatedAt: row.updatedAt },
            data: { emailLookupHash: parent.canonical, updatedAt: row.updatedAt },
        });
    }

    const verified = Object.values(counts).every(row => !row.unexplained && !row.unreadable
        && !row.collisions && !row.ownershipMismatch && !row.unverifiedParent);
    const reindexable = verified && Object.values(counts).every(row => !row.legacyPlaintext);
    return { counts, changes, verified, reindexable };
}

async function reindexEmailLookups(prisma, { apply = false, postgresql = false } = {}) {
    return prisma.$transaction(async tx => {
        if (apply && postgresql) {
            await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '5s'");
            await tx.$executeRawUnsafe('LOCK TABLE "BreachIncident", "BreachMonitoredEmail", "EmergencyAccessRequest", "OrganizationInvite", "User" IN ACCESS EXCLUSIVE MODE');
        }
        const before = await inspectEmailLookups(tx, { planChanges: apply });
        if (!apply || !before.reindexable) return { applied: false, ...publicResult(before), updated: {} };
        const updated = {};
        for (const { model, where, data } of before.changes) {
            const { count } = await tx[model].updateMany({ where, data });
            if (count !== 1) throw new Error('Email lookup changed during migration. The operation was rolled back.');
            updated[model] = (updated[model] || 0) + 1;
        }
        const after = await inspectEmailLookups(tx);
        if (!after.verified || Object.values(after.counts).some(row => row.legacy)) {
            throw new Error('Replacement email lookups failed verification. The operation was rolled back.');
        }
        return { applied: true, before: before.counts, ...publicResult(after), updated };
    }, { timeout: 600_000, isolationLevel: postgresql ? apply ? 'ReadCommitted' : 'RepeatableRead' : 'Serializable' });
}

async function recoverHistoricalAccountEmails(prisma, { historicalKeys, lookupPeppers, archivedUser, expected, apply = false, postgresql = false }) {
    if (!historicalKeys?.length || !lookupPeppers?.length || typeof archivedUser !== 'function'
        || !Number.isSafeInteger(expected) || expected < 1) throw new Error('A verified backup, historical configuration and expected repair count are required.');

    return prisma.$transaction(async tx => {
        if (apply && postgresql) {
            await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '5s'");
            await tx.$executeRawUnsafe('LOCK TABLE "User" IN ACCESS EXCLUSIVE MODE');
        }
        const options = { id: true, emailEncrypted: true, emailLookupHash: true, updatedAt: true };
        const lookupOwners = new Map();
        const addressOwners = new Map();
        const historical = [];
        const result = {
            accounts: 0, baselineUnreadable: 0, recoveredByAuthentication: 0, ambiguous: 0,
            archiveMismatch: 0, lookupMismatch: 0, collisions: 0, eligible: 0, applied: 0,
        };
        for await (const row of pages(tx.user, options)) {
            result.accounts += 1;
            lookupOwners.set(row.emailLookupHash, row.id);
            const current = inspectStoredEmail(row.emailEncrypted, { allowLegacyPlaintext: true });
            let address = current?.email;
            if (!address) {
                result.baselineUnreadable += 1;
                const addresses = new Set();
                for (const key of historicalKeys) {
                    const previous = inspectStoredEmail(row.emailEncrypted, { keys: [key] });
                    if (previous) addresses.add(previous.email);
                }
                if (addresses.size > 1) result.ambiguous += 1;
                if (addresses.size) {
                    for (const candidate of addresses) indexOwner(addressOwners, candidate, row.id);
                    if (addresses.size === 1) {
                        result.recoveredByAuthentication += 1;
                        historical.push({ row, address: addresses.values().next().value });
                    }
                }
                continue;
            }
            indexOwner(addressOwners, address, row.id);
        }
        const repairs = [];
        for (const { row, address } of historical) {
            const archive = await archivedUser(row.id);
            if (archive?.emailEncrypted !== row.emailEncrypted || archive?.emailLookupHash !== row.emailLookupHash) {
                result.archiveMismatch += 1;
                continue;
            }
            const knownLookups = inspectEmailLookup(address, row.emailLookupHash);
            const historicalLookups = lookupPeppers.map(pepper => hashEmailLookupWithPepper(address, pepper));
            const lookupConflict = [...knownLookups.candidates, ...historicalLookups].some(hash => {
                const owner = lookupOwners.get(hash);
                return owner !== undefined && owner !== row.id;
            });
            if (addressOwners.get(address).size > 1 || lookupConflict) {
                result.collisions += 1;
                continue;
            }
            if (knownLookups.status === 'unexplained' && !historicalLookups.includes(row.emailLookupHash)) {
                result.lookupMismatch += 1;
                continue;
            }
            repairs.push({ row, address });
        }
        result.eligible = repairs.length;
        if (!apply) return result;
        if (result.eligible !== expected) throw new Error('Verified historical email repair count differs from the expected count.');
        for (const { row, address } of repairs) {
            const next = buildEmailIdentity(address);
            const response = await tx.user.updateMany({
                where: row,
                data: { ...next, updatedAt: row.updatedAt },
            });
            if (response.count !== 1) throw new Error('Historical email changed concurrently. Repair rolled back.');
            const stored = await tx.user.findUnique({ where: { id: row.id }, select: options });
            if (stored?.emailLookupHash !== next.emailLookupHash
                || inspectStoredEmail(stored.emailEncrypted)?.email !== address) {
                throw new Error('Historical email readback failed. Repair rolled back.');
            }
            result.applied += 1;
        }
        return result;
    }, { timeout: 600_000, isolationLevel: postgresql ? apply ? 'ReadCommitted' : 'RepeatableRead' : 'Serializable' });
}

function indexOwner(owners, address, id) {
    if (!owners.has(address)) owners.set(address, new Set());
    owners.get(address).add(id);
}

function publicResult({ counts, verified, reindexable }) {
    return { counts, verified, reindexable };
}

module.exports = { inspectEmailLookups, reindexEmailLookups, recoverHistoricalAccountEmails };
