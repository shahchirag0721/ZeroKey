const {
    isBoundedBase64, isSupportedArgonProfile, ROOT_FORMAT_LIMITS,
    WRAP_NONCE_BYTES, WRAPPED_ROOT_BYTES,
} = require('./vaultProfileContract.mjs');

const registrationEnvelopeSizes = Object.freeze({
    kdfSalt: [ROOT_FORMAT_LIMITS.legacySaltMin, ROOT_FORMAT_LIMITS.legacySaltMax],
    vaultKeyWrappedByMaster: [WRAPPED_ROOT_BYTES],
    masterWrapNonce: [WRAP_NONCE_BYTES, ROOT_FORMAT_LIMITS.legacyNonceMax],
    vaultKeyWrappedByRecovery: [WRAPPED_ROOT_BYTES],
    recoveryWrapNonce: [WRAP_NONCE_BYTES, ROOT_FORMAT_LIMITS.legacyNonceMax],
});

module.exports = { isSupportedArgonProfile, isBoundedBase64, registrationEnvelopeSizes };
