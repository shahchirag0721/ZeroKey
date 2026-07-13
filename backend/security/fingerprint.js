const crypto = require('node:crypto');

const { EFF_LONG_WORDLIST } = require('./eff-long-wordlist');

// Keep the wordlist stable once deployed, or existing phrases would change.
const DEFAULT_WORDLIST = EFF_LONG_WORDLIST;

const FINGERPRINT_CONTEXT = 'zerokey:fingerprint:v1';

function buildFingerprintIdentity(userId, accountPublicKey) {
    const safeUserId = String(userId || '').trim();
    const safePublicKey = String(accountPublicKey || '').trim();
    if (!safeUserId) {
        throw new Error('Fingerprint userId is required');
    }
    if (!safePublicKey) {
        return safeUserId;
    }
    return `${safeUserId}:${safePublicKey}`;
}

function normalizeIdentity(identity) {
    const value = String(identity || '').trim();
    if (!value) {
        throw new Error('Fingerprint identity is required');
    }
    return value;
}

// Provide a stable identity string (e.g., `${userId}:${publicKey}`) to keep
// the phrase deterministic for the same account.
function generateFingerprintPhrase(identity, wordlist = DEFAULT_WORDLIST) {
    const normalized = normalizeIdentity(identity);
    if (!Array.isArray(wordlist) || wordlist.length < 5) {
        throw new Error('Fingerprint wordlist must contain at least 5 words');
    }

    // Purpose: identity verification during encryption-related operations to ensure
    // secure end-to-end communication between users.
    // Future uses: secure sharing, emergency access, and device verification workflows.
    const digest = crypto
        .createHash('sha256')
        .update(`${FINGERPRINT_CONTEXT}:${normalized}`)
        .digest();

    const words = [];
    for (let i = 0; i < 5; i += 1) {
        const offset = i * 4;
        const chunk = digest.readUInt32BE(offset);
        const index = chunk % wordlist.length;
        words.push(wordlist[index]);
    }

    return words.join('-');
}

module.exports = {
    DEFAULT_WORDLIST,
    buildFingerprintIdentity,
    generateFingerprintPhrase,
};
