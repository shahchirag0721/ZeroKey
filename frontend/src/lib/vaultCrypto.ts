import { normalizeAccountKeyForCrypto } from '@/lib/accountKey';
import { deriveBrowserArgon2id as deriveArgon2Bytes } from './crypto/browserArgon2.ts';
import type { Argon2Profile } from './crypto/nobleArgon2.ts';
import {
  ARGON2ID_VERSION, IDENTITY_PROOF_ARGON2, MASTER_WRAP_CONTEXT, RECOVERY_WRAP_CONTEXT, VAULT_WRAP_ARGON2,
} from './crypto/argon2Policy.ts';
import {
  DUAL_SECRET_KDF_ALGORITHM, LEGACY_KDF_ALGORITHM, WRAP_NONCE_BYTES as IV_LENGTH_BYTES,
  WRAP_SALT_BYTES as SALT_LENGTH_BYTES, historicalArgonProfile as getArgon2ProfileFromMaterial,
  PERSONAL_ITEM_ENVELOPE_CURRENT as VAULT_ITEM_ENCRYPTION_VERSION_AAD, PERSONAL_ITEM_ENVELOPE_LEGACY,
  isSupportedArgonProfile, isValidVaultKdfMaterial, matchesVaultProfileReadback, parsePersonalItemEnvelope,
  type RootWrapProfile, type RootWrapPurpose, type VaultKdfMaterial,
} from '../../../backend/lib/vaultProfileContract.mjs';
import { normalizeRecoveryKeyInput } from './recoveryKey.ts';

export type { Argon2Profile } from './crypto/nobleArgon2.ts';
export { generateRecoveryKey, normalizeRecoveryKeyInput } from './recoveryKey.ts';
export { DUAL_SECRET_KDF_ALGORITHM, LEGACY_KDF_ALGORITHM, isValidVaultKdfMaterial };
export { VAULT_ITEM_ENCRYPTION_VERSION_AAD, PERSONAL_ITEM_ENVELOPE_LEGACY, parsePersonalItemEnvelope };
export type { RootWrapProfile, VaultKdfMaterial };

const VAULT_KDF_MATERIAL_KEY = 'zerokey_vault_kdf_material';
const KEY_LENGTH_BITS = 256;
const KEY_LENGTH_BYTES = KEY_LENGTH_BITS / 8;

const DEFAULT_ARGON2_PROFILE = VAULT_WRAP_ARGON2;
const AUTH_ARGON2_PROFILE = IDENTITY_PROOF_ARGON2;

const HKDF_CONTEXT_PREFIX = 'zerokey:v2:domain:';
const HKDF_SALT_BYTES = new TextEncoder().encode('zerokey:v2:hkdf-salt');
export const PERSONAL_VAULT_BINDING_ID = 'personal-vault';

export const HKDF_INFO_LABELS = {
  vaultItem: 'vault-item',
  attachment: 'attachment',
  sharing: 'sharing',
  metadata: 'metadata',
  quickUnlockWrap: 'quick-unlock-wrap',
  auditBlob: 'audit-blob',
} as const;

type RootWrapBinding = Pick<VaultKdfMaterial, 'rootGeneration' | 'kdfAlgorithm' | 'kdfSalt'>;

export type EncryptedSecret = {
  ciphertext: string;
  nonce: string;
};

export type VaultDomainLabel = (typeof HKDF_INFO_LABELS)[keyof typeof HKDF_INFO_LABELS];
type AeadAdditionalData = string | Uint8Array | null | undefined;

export type VaultItemEnvelope = {
  wrappedItemKey: string;
  itemKeyWrapNonce: string;
  itemEncVersion: number;
};

export type VaultItemCryptoContext = {
  itemKey: CryptoKey;
  envelope: VaultItemEnvelope;
};

export type VaultItemEnvelopeRotationInput = {
  vaultItemId: string;
  wrappedItemKey: string;
  itemKeyWrapNonce: string;
  itemEncVersion?: number | null;
};

export type VaultItemEnvelopeRotationUpdate = {
  vaultItemId: string;
  wrappedItemKey: string;
  itemKeyWrapNonce: string;
  itemEncVersion: number;
  expectedWrappedItemKey: string;
  expectedItemKeyWrapNonce: string;
};

export type VaultFieldBindingContext = {
  vaultId: string;
  itemId: string;
  itemType: string;
  fieldName: string;
  encryptionVersion: number;
};

export const DEFAULT_WRAP_ARGON2_PROFILE: Argon2Profile = {
  memoryKib: DEFAULT_ARGON2_PROFILE.memoryKib,
  iterations: DEFAULT_ARGON2_PROFILE.iterations,
  parallelism: DEFAULT_ARGON2_PROFILE.parallelism,
};

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function normalizeBindingToken(value: string, fallback: string): string {
  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return fallback;
  return normalized
    .replace(/[^a-z0-9_.:-]/g, '_')
    .slice(0, 160);
}

function normalizeAeadAdditionalData(value: AeadAdditionalData): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value.byteLength > 0 ? value : null;
  }
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return null;
  return new TextEncoder().encode(text);
}

export function buildVaultFieldAad(context: VaultFieldBindingContext): string {
  const vaultId = normalizeBindingToken(context.vaultId, PERSONAL_VAULT_BINDING_ID);
  const itemId = normalizeBindingToken(context.itemId, 'missing-item-id');
  const itemType = normalizeBindingToken(context.itemType, 'login');
  const fieldName = normalizeBindingToken(context.fieldName, 'unknown-field');
  const encryptionVersion = Number.isInteger(context.encryptionVersion) && Number(context.encryptionVersion) > 0
    ? Number(context.encryptionVersion)
    : 1;
  return `zerokey:vault-field:v1:${vaultId}:${itemId}:${itemType}:${fieldName}:enc${encryptionVersion}`;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function importAesKey(rawBytes: Uint8Array): Promise<CryptoKey> {
  const input = toArrayBuffer(rawBytes);
  try {
    return await crypto.subtle.importKey(
      'raw', input, { name: 'AES-GCM', length: KEY_LENGTH_BITS }, false, ['encrypt', 'decrypt']
    );
  } finally {
    new Uint8Array(input).fill(0);
  }
}

export async function deriveVaultDomainKeyBytes(
  rootKeyBytes: Uint8Array,
  label: VaultDomainLabel
): Promise<Uint8Array> {
  const input = toArrayBuffer(rootKeyBytes);
  let rootKey: CryptoKey;
  try {
    rootKey = await crypto.subtle.importKey('raw', input, 'HKDF', false, ['deriveBits']);
  } finally {
    new Uint8Array(input).fill(0);
  }

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(HKDF_SALT_BYTES),
      info: new TextEncoder().encode(`${HKDF_CONTEXT_PREFIX}${label}`),
    },
    rootKey,
    KEY_LENGTH_BITS
  );
  return new Uint8Array(bits);
}

async function deriveDomainWrapKeyFromRoot(
  rootKeyBytes: Uint8Array,
  label: VaultDomainLabel
): Promise<CryptoKey> {
  const keyBytes = await deriveVaultDomainKeyBytes(rootKeyBytes, label);
  try {
    return await importAesKey(keyBytes);
  } finally {
    keyBytes.fill(0);
  }
}

export async function importVaultKeyFromRawBytes(rawBytes: Uint8Array): Promise<CryptoKey> {
  return importAesKey(rawBytes);
}

async function encryptBytesWithKey(
  data: Uint8Array,
  key: CryptoKey,
  additionalData?: AeadAdditionalData
): Promise<EncryptedSecret> {
  const nonce = crypto.getRandomValues(new Uint8Array(IV_LENGTH_BYTES));
  const aad = normalizeAeadAdditionalData(additionalData);
  const aesParams: AesGcmParams = {
    name: 'AES-GCM',
    iv: toArrayBuffer(nonce),
  };
  if (aad) {
    aesParams.additionalData = toArrayBuffer(aad);
  }
  const plaintext = toArrayBuffer(data);
  try {
    const encrypted = await crypto.subtle.encrypt(aesParams, key, plaintext);
    return { ciphertext: toBase64(new Uint8Array(encrypted)), nonce: toBase64(nonce) };
  } finally {
    new Uint8Array(plaintext).fill(0);
  }
}

async function decryptBytesWithKey(
  payload: EncryptedSecret,
  key: CryptoKey,
  additionalData?: AeadAdditionalData
): Promise<Uint8Array> {
  const aad = normalizeAeadAdditionalData(additionalData);
  const aesParams: AesGcmParams = {
    name: 'AES-GCM',
    iv: toArrayBuffer(fromBase64(payload.nonce)),
  };
  if (aad) {
    aesParams.additionalData = toArrayBuffer(aad);
  }
  const decrypted = await crypto.subtle.decrypt(
    aesParams,
    key,
    toArrayBuffer(fromBase64(payload.ciphertext))
  );
  return new Uint8Array(decrypted);
}

export function getStoredVaultKdfMaterial(): VaultKdfMaterial | null {
  try {
    const raw = localStorage.getItem(VAULT_KDF_MATERIAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidVaultKdfMaterial(parsed)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function storeVaultKdfMaterial(material: VaultKdfMaterial) {
  if (!isValidVaultKdfMaterial(material)) return;
  try {
    localStorage.setItem(VAULT_KDF_MATERIAL_KEY, JSON.stringify(material));
  } catch {
    // Ignore blocked storage environments.
  }
}

export function clearStoredVaultKdfMaterial() {
  try {
    localStorage.removeItem(VAULT_KDF_MATERIAL_KEY);
  } catch {
    // Ignore blocked storage environments.
  }
}

export function hasStoredVaultKdfMaterial(): boolean {
  return getStoredVaultKdfMaterial() !== null;
}

export function getDefaultAuthArgon2Profile(): Argon2Profile {
  return {
    memoryKib: AUTH_ARGON2_PROFILE.memoryKib,
    iterations: AUTH_ARGON2_PROFILE.iterations,
    parallelism: AUTH_ARGON2_PROFILE.parallelism,
  };
}

export function resolveSafeAuthArgon2Profile(source?: {
  argon2MemoryKib?: unknown;
  argon2Iterations?: unknown;
  argon2Parallelism?: unknown;
} | null): Argon2Profile {
  const defaults = getDefaultAuthArgon2Profile();
  const clamp = (value: unknown, fallback: number, minimum: number, maximum: number) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, Math.round(parsed))) : fallback;
  };
  return {
    memoryKib: clamp(source?.argon2MemoryKib, defaults.memoryKib, 8 * 1024, 64 * 1024),
    iterations: clamp(source?.argon2Iterations, defaults.iterations, 1, 4),
    parallelism: clamp(source?.argon2Parallelism, defaults.parallelism, 1, 2),
  };
}

function buildMasterSecret(masterPassword: string, accountKey?: string, requireAccountKey = false) {
  if (!requireAccountKey) {
    if (!accountKey) return masterPassword;
    const normalized = normalizeAccountKeyForCrypto(accountKey);
    if (!normalized) return masterPassword;
    return `${masterPassword}\u241f${normalized}`;
  }

  const normalized = normalizeAccountKeyForCrypto(accountKey || '');
  if (!normalized) {
    throw new Error('Valid account key is required for this vault profile.');
  }
  return `${masterPassword}\u241f${normalized}`;
}

async function deriveEncodedProof(secret: string, salt: Uint8Array, profile: Argon2Profile): Promise<string> {
  const bytes = await deriveArgon2Bytes(secret, salt, profile, KEY_LENGTH_BYTES);
  try {
    return toBase64(bytes);
  } finally {
    bytes.fill(0);
  }
}

export async function deriveAuthSecret(
  masterPassword: string,
  authSalt: string,
  profile: Argon2Profile = AUTH_ARGON2_PROFILE,
  accountKey?: string
): Promise<string> {
  const authSaltBytes = fromBase64(authSalt);
  const effectiveSecret = buildMasterSecret(masterPassword, accountKey, Boolean(accountKey));
  return deriveEncodedProof(effectiveSecret, authSaltBytes, profile);
}

export async function deriveRecoverySecret(recoveryKey: string, email: string): Promise<string> {
  const recoverySalt = new TextEncoder().encode(`recovery:${normalizeEmail(email)}:zerokey:v2`);
  return deriveEncodedProof(normalizeRecoveryKeyInput(recoveryKey), recoverySalt, AUTH_ARGON2_PROFILE);
}

function getRootWrapProfile(material: VaultKdfMaterial, purpose: RootWrapPurpose): RootWrapProfile {
  const explicit = purpose === 'master' ? material.masterWrapProfile : material.recoveryWrapProfile;
  return explicit ?? {
    version: 0,
    algorithm: 'argon2id',
    purpose,
    salt: material.kdfSalt,
    generation: 0,
    ...getArgon2ProfileFromMaterial(material),
  };
}

function freshRootWrapProfile(profile: Argon2Profile, purpose: RootWrapPurpose, generation: number): RootWrapProfile {
  if (!isSupportedArgonProfile(profile)) throw new Error('Unsupported vault wrap parameters.');
  return {
    version: 1,
    algorithm: 'argon2id',
    purpose,
    generation,
    salt: toBase64(crypto.getRandomValues(new Uint8Array(SALT_LENGTH_BYTES))),
    memoryKib: profile.memoryKib,
    iterations: profile.iterations,
    parallelism: profile.parallelism,
  };
}

function masterWrapSecret(
  password: string,
  accountKey: string | undefined,
  kdfAlgorithm: VaultKdfMaterial['kdfAlgorithm'],
  profile: RootWrapProfile,
): string {
  const required = kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
  if (profile.version === 0) return buildMasterSecret(password, accountKey, required);

  const normalized = normalizeAccountKeyForCrypto(accountKey || '');
  if (required && !normalized) throw new Error('Valid account key is required for this vault profile.');
  return JSON.stringify([password, required ? normalized : null]);
}

function rootWrapAad(
  profile: RootWrapProfile,
  binding: RootWrapBinding,
): string | undefined {
  if (profile.version === 0) return undefined;
  return JSON.stringify([
    'zerokey:root-key-wrap', profile.version, profile.purpose, profile.algorithm, ARGON2ID_VERSION, KEY_LENGTH_BYTES, 'aes-256-gcm',
    profile.salt, profile.memoryKib, profile.iterations, profile.parallelism, profile.generation,
    binding.rootGeneration ?? 1, binding.kdfSalt, profile.purpose === 'master' ? binding.kdfAlgorithm : null,
  ]);
}

async function deriveRootWrapKey(secret: string, profile: RootWrapProfile): Promise<CryptoKey> {
  const personalization = profile.version === 1
    ? (profile.purpose === 'master' ? MASTER_WRAP_CONTEXT : RECOVERY_WRAP_CONTEXT)
    : undefined;
  const bytes = await deriveArgon2Bytes(secret, fromBase64(profile.salt), profile, KEY_LENGTH_BYTES, personalization);
  try {
    return await importAesKey(bytes);
  } finally {
    bytes.fill(0);
  }
}

async function openRootWrap(
  payload: EncryptedSecret,
  secret: string,
  profile: RootWrapProfile,
  material: VaultKdfMaterial,
): Promise<Uint8Array> {
  const key = await deriveRootWrapKey(secret, profile);
  return decryptBytesWithKey(payload, key, rootWrapAad(profile, material));
}

async function sealRootWrap(
  root: Uint8Array,
  secret: string,
  profile: RootWrapProfile,
  binding: RootWrapBinding,
  verify = false,
  onVerifiedKey?: (key: CryptoKey) => void,
): Promise<EncryptedSecret> {
  const key = await deriveRootWrapKey(secret, profile);
  const aad = rootWrapAad(profile, binding);
  const wrapped = await encryptBytesWithKey(root, key, aad);
  if (verify) {
    const readback = await decryptBytesWithKey(wrapped, key, aad);
    try {
      if (!areByteArraysEqual(root, readback)) throw new Error('Vault root wrap verification failed.');
      onVerifiedKey?.(key);
    } finally {
      readback.fill(0);
    }
  }
  return wrapped;
}

export async function prepareVaultBootstrap(
  masterPassword: string,
  recoveryKey: string,
  accountKey?: string,
  profile: Argon2Profile = DEFAULT_WRAP_ARGON2_PROFILE,
) {
  const authSalt = toBase64(crypto.getRandomValues(new Uint8Array(SALT_LENGTH_BYTES)));
  const root = crypto.getRandomValues(new Uint8Array(KEY_LENGTH_BYTES));
  const kdfAlgorithm = DUAL_SECRET_KDF_ALGORITHM;
  const masterWrapProfile = freshRootWrapProfile(profile, 'master', 1);
  const recoveryWrapProfile = freshRootWrapProfile(profile, 'recovery', 1);
  const binding = { kdfAlgorithm, kdfSalt: authSalt, rootGeneration: 1 } as const;
  try {
    const masterSecret = masterWrapSecret(masterPassword, accountKey, kdfAlgorithm, masterWrapProfile);
    let masterKey: CryptoKey | undefined;
    let recoveryWrapKey: CryptoKey | undefined;
    const wrappedByMaster = await sealRootWrap(root, masterSecret, masterWrapProfile, binding, true,
      key => { masterKey = key; });
    const wrappedByRecovery = await sealRootWrap(root, normalizeRecoveryKeyInput(recoveryKey), recoveryWrapProfile, binding, true,
      key => { recoveryWrapKey = key; });
    if (!masterKey || !recoveryWrapKey) throw new Error('Vault root wrap verification failed.');
    const kdfMaterial: VaultKdfMaterial = {
      ...binding,
      argon2MemoryKib: profile.memoryKib,
      argon2Iterations: profile.iterations,
      argon2Parallelism: profile.parallelism,
      vaultKeyWrappedByMaster: wrappedByMaster.ciphertext,
      masterWrapNonce: wrappedByMaster.nonce,
      vaultKeyWrappedByRecovery: wrappedByRecovery.ciphertext,
      recoveryWrapNonce: wrappedByRecovery.nonce,
      keyVersion: 1,
      masterWrapProfile,
      recoveryWrapProfile,
    };
    return { kdfMaterial, verifyCommittedRoot: verifyRootWithWrappingKeys(masterKey, recoveryWrapKey) };
  } finally {
    root.fill(0);
  }
}

export async function createVaultBootstrap(...args: Parameters<typeof prepareVaultBootstrap>): Promise<VaultKdfMaterial> {
  return (await prepareVaultBootstrap(...args)).kdfMaterial;
}

export function matchesRegisteredVaultProfile(expected: VaultKdfMaterial, actual: unknown): actual is VaultKdfMaterial {
  return !!expected.masterWrapProfile && !!expected.recoveryWrapProfile && matchesVaultProfileReadback(expected, actual);
}

export async function unlockVaultKeyWithMaster(
  masterPassword: string,
  material: VaultKdfMaterial,
  accountKey?: string,
): Promise<CryptoKey> {
  const root = await unwrapVaultKeyBytesWithMaster(masterPassword, material, accountKey);
  try {
    return await importAesKey(root);
  } finally {
    root.fill(0);
  }
}

export async function unwrapVaultKeyBytesWithMaster(
  masterPassword: string,
  material: VaultKdfMaterial,
  accountKey?: string,
): Promise<Uint8Array> {
  const key = await deriveMasterWrapKey(masterPassword, material, accountKey);
  return readMasterWrappedRoot(material, key);
}

async function deriveMasterWrapKey(masterPassword: string, material: VaultKdfMaterial, accountKey?: string): Promise<CryptoKey> {
  if (!isValidVaultKdfMaterial(material)) throw new Error('Unsupported or incomplete vault cryptographic profile.');
  const profile = getRootWrapProfile(material, 'master');
  return deriveRootWrapKey(masterWrapSecret(masterPassword, accountKey, material.kdfAlgorithm, profile), profile);
}

function readMasterWrappedRoot(material: VaultKdfMaterial, key: CryptoKey): Promise<Uint8Array> {
  return decryptBytesWithKey(
    { ciphertext: material.vaultKeyWrappedByMaster, nonce: material.masterWrapNonce },
    key, rootWrapAad(getRootWrapProfile(material, 'master'), material),
  );
}

async function unwrapVaultKeyBytesWithRecovery(recoveryKey: string, material: VaultKdfMaterial): Promise<Uint8Array> {
  if (!isValidVaultKdfMaterial(material)) throw new Error('Unsupported or incomplete vault cryptographic profile.');
  return openRootWrap(
    { ciphertext: material.vaultKeyWrappedByRecovery, nonce: material.recoveryWrapNonce },
    normalizeRecoveryKeyInput(recoveryKey),
    getRootWrapProfile(material, 'recovery'),
    material,
  );
}

export async function authenticateVaultRecoveryEnvelope(
  recoveryKey: string,
  material: VaultKdfMaterial,
): Promise<void> {
  const root = await unwrapVaultKeyBytesWithRecovery(recoveryKey, material);
  root.fill(0);
}

function nextRootWrapProfile(material: VaultKdfMaterial, purpose: RootWrapPurpose): RootWrapProfile {
  const current = getRootWrapProfile(material, purpose);
  return material.masterWrapProfile
    ? freshRootWrapProfile(current, purpose, current.generation + 1)
    : current;
}

async function createMasterWrap(
  root: Uint8Array,
  masterPassword: string,
  accountKey: string | undefined,
  material: VaultKdfMaterial,
  options: {
    kdfAlgorithm?: VaultKdfMaterial['kdfAlgorithm'];
    profile?: RootWrapProfile;
    rootGeneration?: number;
    verify?: boolean;
    onVerifiedKey?: (key: CryptoKey) => void;
  } = {},
) {
  const { kdfAlgorithm = material.kdfAlgorithm, profile = nextRootWrapProfile(material, 'master'),
    rootGeneration = material.rootGeneration ?? 1, verify = false } = options;
  const wrapped = await sealRootWrap(
    root, masterWrapSecret(masterPassword, accountKey, kdfAlgorithm, profile), profile,
    { kdfAlgorithm, kdfSalt: material.kdfSalt, rootGeneration }, verify, options.onVerifiedKey,
  );
  return {
    expectedKeyVersion: material.keyVersion,
    expectedRootGeneration: material.rootGeneration ?? 1,
    newVaultKeyWrappedByMaster: wrapped.ciphertext,
    newMasterWrapNonce: wrapped.nonce,
    ...(profile.version === 1 ? { masterWrapProfile: profile } : {}),
  };
}

async function createRecoveryWrap(
  root: Uint8Array,
  recoveryKey: string,
  material: VaultKdfMaterial,
  rootGeneration = material.rootGeneration ?? 1,
  onVerifiedKey?: (key: CryptoKey) => void,
) {
  const profile = nextRootWrapProfile(material, 'recovery');
  const wrapped = await sealRootWrap(root, normalizeRecoveryKeyInput(recoveryKey), profile,
    { ...material, rootGeneration }, true, onVerifiedKey);
  return {
    newVaultKeyWrappedByRecovery: wrapped.ciphertext,
    newRecoveryWrapNonce: wrapped.nonce,
    ...(profile.version === 1 ? { recoveryWrapProfile: profile } : {}),
  };
}

export async function prepareRecoveryReset(
  recoveryKey: string,
  newMasterPassword: string,
  material: VaultKdfMaterial,
  accountKey?: string,
  newRecoveryKey?: string,
) {
  if (!isValidVaultKdfMaterial(material)) throw new Error('Unsupported or incomplete vault cryptographic profile.');
  const oldRecoveryProfile = getRootWrapProfile(material, 'recovery');
  let recoveryWrapKey = await deriveRootWrapKey(normalizeRecoveryKeyInput(recoveryKey), oldRecoveryProfile);
  const root = await decryptBytesWithKey(
    { ciphertext: material.vaultKeyWrappedByRecovery, nonce: material.recoveryWrapNonce },
    recoveryWrapKey, rootWrapAad(oldRecoveryProfile, material),
  );
  try {
    const nextKdfAlgorithm = material.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM || normalizeAccountKeyForCrypto(accountKey || '')
      ? DUAL_SECRET_KDF_ALGORITHM : LEGACY_KDF_ALGORITHM;
    let masterWrapKey: CryptoKey | undefined;
    const master = await createMasterWrap(root, newMasterPassword, accountKey, material, {
      kdfAlgorithm: nextKdfAlgorithm,
      verify: true,
      onVerifiedKey: key => { masterWrapKey = key; },
    });
    const recovery = newRecoveryKey
      ? await createRecoveryWrap(root, newRecoveryKey, material, material.rootGeneration ?? 1,
        key => { recoveryWrapKey = key; })
      : undefined;
    if (!masterWrapKey) throw new Error('Vault master wrap verification failed.');
    return {
      payload: { ...master, ...recovery, nextKdfAlgorithm },
      verifyCommittedRoot: verifyRootWithWrappingKeys(masterWrapKey, recoveryWrapKey),
    };
  } finally {
    root.fill(0);
  }
}

// Retain only the operation's nonextractable AES keys until the response is
// checked. This authenticates the returned bytes without running Argon2 twice.
function verifyRootWithWrappingKeys(masterKey: CryptoKey, recoveryKey: CryptoKey) {
  return (committed: VaultKdfMaterial) => compareAuthenticatedRoots(() => readMasterWrappedRoot(committed, masterKey), () => {
    const recoveryProfile = getRootWrapProfile(committed, 'recovery');
    return decryptBytesWithKey(
      { ciphertext: committed.vaultKeyWrappedByRecovery, nonce: committed.recoveryWrapNonce },
      recoveryKey, rootWrapAad(recoveryProfile, committed),
    );
  });
}

async function compareAuthenticatedRoots(readBefore: () => Promise<Uint8Array>, readAfter: () => Promise<Uint8Array>) {
  const before = await readBefore();
  try {
    const after = await readAfter();
    try {
      return areByteArraysEqual(before, after);
    } finally {
      after.fill(0);
    }
  } finally {
    before.fill(0);
  }
}

export async function createRecoveryResetPayload(
  ...args: Parameters<typeof prepareRecoveryReset>
) {
  return (await prepareRecoveryReset(...args)).payload;
}

export async function createMasterRotationPayload(
  currentMasterPassword: string,
  newMasterPassword: string,
  material: VaultKdfMaterial,
  accountKey?: string,
) {
  const root = await unwrapVaultKeyBytesWithMaster(currentMasterPassword, material, accountKey);
  try {
    return await createMasterWrap(root, newMasterPassword, accountKey, material, { verify: true });
  } finally {
    root.fill(0);
  }
}

function areByteArraysEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < left.byteLength; i += 1) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
}

export async function verifyOriginalRecoveryKey(
  masterPassword: string,
  recoveryKey: string,
  material: VaultKdfMaterial,
  accountKey?: string,
  onEnvelope?: (phase: 'master-envelope' | 'recovery-envelope') => void,
): Promise<boolean> {
  onEnvelope?.('master-envelope');
  const masterRoot = await unwrapVaultKeyBytesWithMaster(masterPassword, material, accountKey);
  try {
    onEnvelope?.('recovery-envelope');
    const recoveryRoot = await unwrapVaultKeyBytesWithRecovery(recoveryKey, material);
    try {
      return areByteArraysEqual(masterRoot, recoveryRoot);
    } finally {
      recoveryRoot.fill(0);
    }
  } finally {
    masterRoot.fill(0);
  }
}

export async function createVaultRootKeyRotationPayload(params: {
  currentMasterPassword: string;
  recoveryKey: string;
  material: VaultKdfMaterial;
  vaultItemEnvelopes: VaultItemEnvelopeRotationInput[];
  accountKey?: string;
}) {
  const { currentMasterPassword, material, accountKey, vaultItemEnvelopes } = params;
  const recoveryKey = params.recoveryKey.trim();
  if (!recoveryKey) throw new Error('Recovery key is required for vault root key rotation.');

  const oldRoot = await unwrapVaultKeyBytesWithMaster(currentMasterPassword, material, accountKey);
  const nextRoot = crypto.getRandomValues(new Uint8Array(KEY_LENGTH_BYTES));
  const rootGeneration = (material.rootGeneration ?? 1) + 1;
  try {
    const recoveredRoot = await unwrapVaultKeyBytesWithRecovery(recoveryKey, material);
    try {
      if (!areByteArraysEqual(oldRoot, recoveredRoot)) throw new Error('Recovery key does not open the current vault root.');
    } finally {
      recoveredRoot.fill(0);
    }
    const master = await createMasterWrap(nextRoot, currentMasterPassword, accountKey, material, { rootGeneration, verify: true });
    const recovery = await createRecoveryWrap(nextRoot, recoveryKey, material, rootGeneration);
    const [oldItemWrapKey, newItemWrapKey] = await Promise.all([
      deriveDomainWrapKeyFromRoot(oldRoot, HKDF_INFO_LABELS.vaultItem),
      deriveDomainWrapKeyFromRoot(nextRoot, HKDF_INFO_LABELS.vaultItem),
    ]);

    const vaultItemEnvelopeUpdates: VaultItemEnvelopeRotationUpdate[] = [];
    for (const entry of vaultItemEnvelopes) {
      const vaultItemId = entry.vaultItemId.trim();
      const current = parsePersonalItemEnvelope({ ...entry, itemEncVersion: entry.itemEncVersion ?? PERSONAL_ITEM_ENVELOPE_LEGACY });
      if (!vaultItemId || !current) {
        throw new Error('Every vault item must have an encrypted item key before rotating the root.');
      }
      const { wrappedItemKey, itemKeyWrapNonce, itemEncVersion } = current;
      const itemKeyBytes = await decryptBytesWithKey({ ciphertext: wrappedItemKey, nonce: itemKeyWrapNonce }, oldItemWrapKey);
      try {
        const rotated = await encryptBytesWithKey(itemKeyBytes, newItemWrapKey);
        vaultItemEnvelopeUpdates.push({
          vaultItemId,
          wrappedItemKey: rotated.ciphertext,
          itemKeyWrapNonce: rotated.nonce,
          itemEncVersion,
          expectedWrappedItemKey: wrappedItemKey,
          expectedItemKeyWrapNonce: itemKeyWrapNonce,
        });
      } finally {
        itemKeyBytes.fill(0);
      }
    }
    return { ...master, ...recovery, vaultItemEnvelopeUpdates };
  } finally {
    oldRoot.fill(0);
    nextRoot.fill(0);
  }
}

export async function prepareKdfProfileUpgrade(
  masterPassword: string,
  material: VaultKdfMaterial,
  targetWrapProfile: Argon2Profile,
  accountKey?: string,
) {
  const current = getRootWrapProfile(material, 'master');
  if (targetWrapProfile.memoryKib < current.memoryKib || targetWrapProfile.iterations < current.iterations
    || targetWrapProfile.parallelism < current.parallelism) {
    throw new Error('Target Argon2 profile cannot be weaker than current profile.');
  }
  const profile = freshRootWrapProfile(targetWrapProfile, 'master', current.generation + 1);
  const previousKey = await deriveMasterWrapKey(masterPassword, material, accountKey);
  const root = await readMasterWrappedRoot(material, previousKey);
  try {
    let nextKey: CryptoKey | undefined;
    const master = await createMasterWrap(root, masterPassword, accountKey, material, {
      profile, verify: true, onVerifiedKey: key => { nextKey = key; },
    });
    if (!nextKey) throw new Error('Vault master wrap verification failed.');
    const committedKey = nextKey;
    return {
      payload: {
        ...master,
        masterWrapProfile: profile,
        recoveryWrapProfile: getRootWrapProfile(material, 'recovery'),
        argon2MemoryKib: profile.memoryKib,
        argon2Iterations: profile.iterations,
        argon2Parallelism: profile.parallelism,
      },
      verifyCommittedRoot: (committed: VaultKdfMaterial) => compareAuthenticatedRoots(
        () => readMasterWrappedRoot(material, previousKey), () => readMasterWrappedRoot(committed, committedKey),
      ),
    };
  } finally {
    root.fill(0);
  }
}

export async function createKdfProfileUpgradePayload(...args: Parameters<typeof prepareKdfProfileUpgrade>) {
  return (await prepareKdfProfileUpgrade(...args)).payload;
}

export async function verifyVaultRootUnchanged(
  masterPassword: string,
  previous: VaultKdfMaterial,
  current: VaultKdfMaterial,
  accountKey?: string,
  previousMasterPassword = masterPassword,
): Promise<boolean> {
  return compareAuthenticatedRoots(
    () => unwrapVaultKeyBytesWithMaster(previousMasterPassword, previous, accountKey),
    () => unwrapVaultKeyBytesWithMaster(masterPassword, current, accountKey),
  );
}

export async function encryptSecretWithKey(
  value: string,
  key: CryptoKey,
  additionalData?: AeadAdditionalData
): Promise<EncryptedSecret> {
  const payload = new TextEncoder().encode(value);
  try {
    return await encryptBytesWithKey(payload, key, additionalData);
  } finally {
    payload.fill(0);
  }
}

export async function decryptSecretWithKey(
  ciphertext: string,
  nonce: string,
  key: CryptoKey,
  additionalData?: AeadAdditionalData
): Promise<string> {
  const decrypted = await decryptBytesWithKey({ ciphertext, nonce }, key, additionalData);
  try {
    return new TextDecoder().decode(decrypted);
  } finally {
    decrypted.fill(0);
  }
}

export async function createVaultItemCryptoContext(
  rootKeyBytes: Uint8Array
): Promise<VaultItemCryptoContext> {
  const itemKeyBytes = crypto.getRandomValues(new Uint8Array(KEY_LENGTH_BYTES));
  try {
    const itemKey = await importAesKey(itemKeyBytes);
    const wrapKey = await deriveDomainWrapKeyFromRoot(rootKeyBytes, HKDF_INFO_LABELS.vaultItem);
    const wrappedItemKey = await encryptBytesWithKey(itemKeyBytes, wrapKey);
    return {
      itemKey,
      envelope: {
        wrappedItemKey: wrappedItemKey.ciphertext,
        itemKeyWrapNonce: wrappedItemKey.nonce,
        itemEncVersion: VAULT_ITEM_ENCRYPTION_VERSION_AAD,
      },
    };
  } finally {
    itemKeyBytes.fill(0);
  }
}

export async function unwrapVaultItemKeyFromEnvelope(
  rootKeyBytes: Uint8Array,
  envelope: Pick<VaultItemEnvelope, 'wrappedItemKey' | 'itemKeyWrapNonce'>
): Promise<CryptoKey> {
  const wrapKey = await deriveDomainWrapKeyFromRoot(rootKeyBytes, HKDF_INFO_LABELS.vaultItem);
  const itemKeyBytes = await decryptBytesWithKey(
    {
      ciphertext: envelope.wrappedItemKey,
      nonce: envelope.itemKeyWrapNonce,
    },
    wrapKey
  );
  try {
    return await importAesKey(itemKeyBytes);
  } finally {
    itemKeyBytes.fill(0);
  }
}
