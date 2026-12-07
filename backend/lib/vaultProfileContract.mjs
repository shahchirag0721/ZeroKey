// Shared by the browser, offline readers and API. This module handles metadata only.
import {
  DUAL_SECRET_KDF_ALGORITHM, ITEM_ENVELOPE_CURRENT as PERSONAL_ITEM_ENVELOPE_CURRENT,
  ITEM_ENVELOPE_LEGACY as PERSONAL_ITEM_ENVELOPE_LEGACY, LEGACY_KDF_ALGORITHM,
  LEGACY_NONCE_MAX_BYTES, LEGACY_SALT_MAX_BYTES, LEGACY_SALT_MIN_BYTES,
  ROOT_WRAP_CURRENT, ROOT_WRAP_LEGACY, WRAP_NONCE_BYTES, WRAP_SALT_BYTES,
  WRAPPED_KEY_BYTES, isSupportedArgonProfile,
} from '../../crypto/policy/generated-v1.mjs';

export {
  DUAL_SECRET_KDF_ALGORITHM, LEGACY_KDF_ALGORITHM, PERSONAL_ITEM_ENVELOPE_CURRENT,
  PERSONAL_ITEM_ENVELOPE_LEGACY, WRAP_NONCE_BYTES, WRAP_SALT_BYTES, WRAPPED_KEY_BYTES as WRAPPED_ROOT_BYTES,
  isSupportedArgonProfile,
};

export const ROOT_FORMAT_LIMITS = Object.freeze({
  legacySaltMin: LEGACY_SALT_MIN_BYTES,
  legacySaltMax: LEGACY_SALT_MAX_BYTES,
  legacyNonceMax: LEGACY_NONCE_MAX_BYTES,
});

export function sameArgonProfile(first, second) {
  return first.memoryKib === second.memoryKib && first.iterations === second.iterations
    && first.parallelism === second.parallelism;
}

export function historicalArgonProfile(material) {
  return { memoryKib: material.argon2MemoryKib, iterations: material.argon2Iterations, parallelism: material.argon2Parallelism };
}

export function isBoundedBase64(value, minBytes, maxBytes = minBytes, allowUnpadded = true) {
  if (typeof value !== 'string' || value.length > Math.ceil(maxBytes / 3) * 4) return false;
  try {
    const decoded = atob(value);
    if (decoded.length < minBytes || decoded.length > maxBytes) return false;
    const canonical = btoa(decoded);
    return value === canonical || (allowUnpadded && value === canonical.replace(/=+$/, ''));
  } catch {
    return false;
  }
}

export function isFixedBase64(value, bytes) {
  return isBoundedBase64(value, bytes, bytes, false);
}

export function isSupportedPersonalItemVersion(version) {
  return version === PERSONAL_ITEM_ENVELOPE_LEGACY || version === PERSONAL_ITEM_ENVELOPE_CURRENT;
}

export function parsePersonalItemEnvelope(input, { newWrap = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { wrappedItemKey, itemKeyWrapNonce, itemEncVersion } = input;
  if (!isSupportedPersonalItemVersion(itemEncVersion) || !isFixedBase64(wrappedItemKey, WRAPPED_KEY_BYTES)) return null;
  const legacyRead = itemEncVersion === PERSONAL_ITEM_ENVELOPE_LEGACY && !newWrap;
  const nonceValid = legacyRead
    ? isBoundedBase64(itemKeyWrapNonce, WRAP_NONCE_BYTES, ROOT_FORMAT_LIMITS.legacyNonceMax)
    : isFixedBase64(itemKeyWrapNonce, WRAP_NONCE_BYTES);
  return nonceValid ? { wrappedItemKey, itemKeyWrapNonce, itemEncVersion } : null;
}

export function parseRootWrapProfile(input, purpose, { legacyRecovery = false } = {}) {
  if ((purpose !== 'master' && purpose !== 'recovery') || !input || typeof input !== 'object' || Array.isArray(input)) return null;
  const { version, algorithm, salt, memoryKib, iterations, parallelism, generation } = input;
  const legacy = version === ROOT_WRAP_LEGACY;
  if ((version !== ROOT_WRAP_CURRENT && !(legacy && purpose === 'recovery' && legacyRecovery))
    || algorithm !== LEGACY_KDF_ALGORITHM || input.purpose !== purpose
    || !(legacy ? isBoundedBase64(salt, ROOT_FORMAT_LIMITS.legacySaltMin, ROOT_FORMAT_LIMITS.legacySaltMax)
      : isFixedBase64(salt, WRAP_SALT_BYTES))
    || !Number.isSafeInteger(generation) || (legacy ? generation !== 0 : generation < 1)
    || !isSupportedArgonProfile(input)) return null;
  return { version, algorithm, purpose, salt, memoryKib, iterations, parallelism, generation };
}

export function sameRootWrapProfile(first, second) {
  if (!first || !second) return first === second;
  return first.version === second.version && first.algorithm === second.algorithm && first.purpose === second.purpose
    && first.salt === second.salt && first.generation === second.generation && sameArgonProfile(first, second);
}

function validEnvelope(ciphertext, nonce, legacy) {
  return legacy ? isBoundedBase64(ciphertext, WRAPPED_KEY_BYTES)
      && isBoundedBase64(nonce, WRAP_NONCE_BYTES, ROOT_FORMAT_LIMITS.legacyNonceMax)
    : isFixedBase64(ciphertext, WRAPPED_KEY_BYTES) && isFixedBase64(nonce, WRAP_NONCE_BYTES);
}

export function isValidVaultKdfMaterial(material) {
  if (!material || typeof material !== 'object' || Array.isArray(material)) return false;
  const { masterWrapProfile, recoveryWrapProfile, rootGeneration } = material;
  const legacyMaster = masterWrapProfile === undefined;
  const legacyRecovery = recoveryWrapProfile === undefined || recoveryWrapProfile?.version === ROOT_WRAP_LEGACY;
  const profile = historicalArgonProfile(material);
  return (material.kdfAlgorithm === LEGACY_KDF_ALGORITHM || material.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM)
    && isBoundedBase64(material.kdfSalt, ROOT_FORMAT_LIMITS.legacySaltMin, ROOT_FORMAT_LIMITS.legacySaltMax)
    && isSupportedArgonProfile(profile)
    && validEnvelope(material.vaultKeyWrappedByMaster, material.masterWrapNonce, legacyMaster)
    && validEnvelope(material.vaultKeyWrappedByRecovery, material.recoveryWrapNonce, legacyRecovery)
    && Number.isSafeInteger(material.keyVersion) && material.keyVersion > 0
    && (rootGeneration === undefined || (Number.isSafeInteger(rootGeneration) && rootGeneration > 0))
    && ((masterWrapProfile === undefined && recoveryWrapProfile === undefined)
      || (rootGeneration !== undefined && parseRootWrapProfile(masterWrapProfile, 'master') !== null
        && parseRootWrapProfile(recoveryWrapProfile, 'recovery', { legacyRecovery: true }) !== null
        && sameArgonProfile(masterWrapProfile, profile)));
}

export function matchesVaultProfileReadback(expected, actual, { legacyGeneration = false } = {}) {
  if (!isValidVaultKdfMaterial(actual)) return false;
  const generation = legacyGeneration && actual.rootGeneration === undefined ? 1 : actual.rootGeneration;
  return expected.keyVersion === actual.keyVersion && expected.rootGeneration === generation
    && expected.kdfAlgorithm === actual.kdfAlgorithm && expected.kdfSalt === actual.kdfSalt
    && sameArgonProfile(historicalArgonProfile(expected), historicalArgonProfile(actual))
    && expected.vaultKeyWrappedByMaster === actual.vaultKeyWrappedByMaster && expected.masterWrapNonce === actual.masterWrapNonce
    && expected.vaultKeyWrappedByRecovery === actual.vaultKeyWrappedByRecovery && expected.recoveryWrapNonce === actual.recoveryWrapNonce
    && sameRootWrapProfile(expected.masterWrapProfile, actual.masterWrapProfile)
    && sameRootWrapProfile(expected.recoveryWrapProfile, actual.recoveryWrapProfile);
}
