const { executeStore, queryStore, usesPostgresql } = require('../prisma/storeSql');
const {
    historicalArgonProfile, isFixedBase64, isSupportedArgonProfile, parseRootWrapProfile,
    matchesVaultProfileReadback, sameArgonProfile,
} = require('./vaultProfileContract.mjs');

class VaultCryptographicConflict extends Error {}

function readRootWrapProfiles(material) {
    const { masterWrapProfile, recoveryWrapProfile } = material;
    if (masterWrapProfile == null && recoveryWrapProfile == null) return {};
    const master = parseRootWrapProfile(JSON.parse(masterWrapProfile), 'master');
    const recovery = parseRootWrapProfile(JSON.parse(recoveryWrapProfile), 'recovery', { legacyRecovery: true });
    if (!master || !recovery || !sameArgonProfile(master, historicalArgonProfile(material))) {
        throw new Error('Stored vault root wrap profiles are unsupported.');
    }
    return { masterWrapProfile: master, recoveryWrapProfile: recovery };
}

function getLegacyRecoveryProfile(material) {
    return parseRootWrapProfile({
        version: 0, algorithm: 'argon2id', purpose: 'recovery', generation: 0, salt: material.kdfSalt,
        ...historicalArgonProfile(material),
    }, 'recovery', { legacyRecovery: true });
}

function checkExpectedCryptographicState(material, expectedKeyVersion, expectedRootGeneration, required = false) {
    const requiresVersions = required || material.masterWrapProfile != null || material.rootGeneration > 1;
    if ((!requiresVersions && expectedKeyVersion === undefined && expectedRootGeneration === undefined)
        || (expectedKeyVersion === material.keyVersion && expectedRootGeneration === material.rootGeneration)) return;
    throw new VaultCryptographicConflict();
}

async function lockAccountCryptography(tx, userId) {
    if (usesPostgresql()) {
        const rows = await queryStore(tx, 'SELECT id FROM "User" WHERE id = ? FOR UPDATE', userId);
        if (rows.length !== 1) throw new VaultCryptographicConflict();
    } else {
        const updated = await executeStore(tx, 'UPDATE "User" SET "vaultCount" = "vaultCount" WHERE id = ?', userId);
        if (updated !== 1) throw new VaultCryptographicConflict();
    }
}

function nextRootWrapProfile(input, purpose, current, parameters, forbiddenSalts) {
    const profile = parseRootWrapProfile(input, purpose);
    if (!profile || profile.generation !== (current?.generation ?? 0) + 1
        || !sameArgonProfile(profile, parameters) || forbiddenSalts.includes(profile.salt)) return null;
    return profile;
}

function assertKdfUpgradeReadback(previous, updated, envelope, prepared) {
    if (!updated || !envelope) throw new VaultCryptographicConflict();
    const profiles = readRootWrapProfiles(updated);
    const expected = {
        ...previous, keyVersion: previous.keyVersion + 1,
        argon2MemoryKib: prepared.master.memoryKib,
        argon2Iterations: prepared.master.iterations,
        argon2Parallelism: prepared.master.parallelism,
        masterWrapProfile: prepared.master, recoveryWrapProfile: prepared.recovery,
        vaultKeyWrappedByMaster: prepared.masterCiphertext, masterWrapNonce: prepared.masterNonce,
    };
    if (!matchesVaultProfileReadback(expected, { ...updated, ...profiles })
        || envelope.kdfVersion !== prepared.envelopeData.kdfVersion
        || envelope.argonProfileVersion !== prepared.envelopeData.argonProfileVersion
        || envelope.wrapVersion !== prepared.envelopeData.wrapVersion
        || envelope.migrationState !== prepared.envelopeData.migrationState
        || envelope.wrappedRootKeyByUnlock !== updated.vaultKeyWrappedByMaster
        || envelope.unlockWrapNonce !== updated.masterWrapNonce
        || envelope.wrappedRootKeyByRecovery !== updated.vaultKeyWrappedByRecovery
        || envelope.recoveryWrapNonce !== updated.recoveryWrapNonce) {
        throw new VaultCryptographicConflict();
    }
}

module.exports = {
    VaultCryptographicConflict, assertKdfUpgradeReadback, checkExpectedCryptographicState, getLegacyRecoveryProfile, historicalArgonProfile,
    isFixedBase64, isSupportedArgonProfile, lockAccountCryptography, nextRootWrapProfile, parseRootWrapProfile,
    readRootWrapProfiles, sameArgonProfile,
};
