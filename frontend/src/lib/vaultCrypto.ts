import { argon2idAsync } from '@noble/hashes/argon2.js';
import { normalizeAccountKeyForCrypto } from '@/lib/accountKey';

const VAULT_KDF_MATERIAL_KEY = 'zerokey_vault_kdf_material';
const KEY_LENGTH_BITS = 256;
const KEY_LENGTH_BYTES = KEY_LENGTH_BITS / 8;
const IV_LENGTH_BYTES = 12;
const SALT_LENGTH_BYTES = 16;

const DEFAULT_ARGON2_PROFILE = {
  memoryKib: 64 * 1024,
  iterations: 3,
  parallelism: 1,
} as const;

const AUTH_ARGON2_PROFILE = {
  memoryKib: 32 * 1024,
  iterations: 2,
  parallelism: 1,
} as const;

export const LEGACY_KDF_ALGORITHM = 'argon2id';
export const DUAL_SECRET_KDF_ALGORITHM = 'argon2id+account-key';
const HKDF_CONTEXT_PREFIX = 'zerokey:v2:domain:';
const HKDF_SALT_BYTES = new TextEncoder().encode('zerokey:v2:hkdf-salt');
export const PERSONAL_VAULT_BINDING_ID = 'personal-vault';
export const VAULT_ITEM_ENCRYPTION_VERSION_AAD = 2;

export const HKDF_INFO_LABELS = {
  vaultItem: 'vault-item',
  attachment: 'attachment',
  sharing: 'sharing',
  metadata: 'metadata',
  quickUnlockWrap: 'quick-unlock-wrap',
  auditBlob: 'audit-blob',
} as const;

type Argon2WorkerResponse =
  | { id: number; ok: true; bytes: ArrayBuffer }
  | { id: number; ok: false; error?: string };

let argon2Worker: Worker | null = null;
let argon2RequestId = 0;
const pendingArgon2 = new Map<
  number,
  { resolve: (bytes: Uint8Array) => void; reject: (err: Error) => void }
>();

export type Argon2Profile = {
  memoryKib: number;
  iterations: number;
  parallelism: number;
};

export type VaultKdfMaterial = {
  kdfAlgorithm: typeof LEGACY_KDF_ALGORITHM | typeof DUAL_SECRET_KDF_ALGORITHM;
  kdfSalt: string;
  argon2MemoryKib: number;
  argon2Iterations: number;
  argon2Parallelism: number;
  vaultKeyWrappedByMaster: string;
  masterWrapNonce: string;
  vaultKeyWrappedByRecovery: string;
  recoveryWrapNonce: string;
  keyVersion: number;
};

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

function isValidArgon2Profile(value: unknown): value is Argon2Profile {
  if (!value || typeof value !== 'object') return false;
  const profile = value as Partial<Argon2Profile>;
  return (
    Number.isInteger(profile.memoryKib) &&
    Number(profile.memoryKib) > 0 &&
    Number.isInteger(profile.iterations) &&
    Number(profile.iterations) > 0 &&
    Number.isInteger(profile.parallelism) &&
    Number(profile.parallelism) > 0
  );
}

function getArgon2ProfileFromMaterial(material: VaultKdfMaterial): Argon2Profile {
  return {
    memoryKib: material.argon2MemoryKib,
    iterations: material.argon2Iterations,
    parallelism: material.argon2Parallelism,
  };
}

async function deriveArgon2Bytes(
  secret: string,
  salt: Uint8Array,
  profile: Argon2Profile,
  lengthBytes: number
): Promise<Uint8Array> {
  const worker = getArgon2Worker();
  if (!worker) {
    return argon2idAsync(secret, salt, {
      t: profile.iterations,
      m: profile.memoryKib,
      p: profile.parallelism,
      dkLen: lengthBytes,
      maxmem: 2 ** 32 - 1,
      asyncTick: 10,
      version: 0x13,
    });
  }

  try {
    return await runArgon2InWorker(worker, secret, salt, profile, lengthBytes);
  } catch {
    return argon2idAsync(secret, salt, {
      t: profile.iterations,
      m: profile.memoryKib,
      p: profile.parallelism,
      dkLen: lengthBytes,
      maxmem: 2 ** 32 - 1,
      asyncTick: 10,
      version: 0x13,
    });
  }
}

function getArgon2Worker(): Worker | null {
  if (typeof Worker === 'undefined') {
    return null;
  }

  if (!argon2Worker) {
    argon2Worker = new Worker(new URL('../workers/argon2Worker.ts', import.meta.url), {
      type: 'module',
    });

    argon2Worker.onmessage = (event: MessageEvent<Argon2WorkerResponse>) => {
      const payload = event.data;
      const pending = pendingArgon2.get(payload.id);
      if (!pending) {
        return;
      }
      pendingArgon2.delete(payload.id);
      if (payload.ok) {
        pending.resolve(new Uint8Array(payload.bytes));
      } else {
        pending.reject(new Error(payload.error || 'Argon2 worker failed'));
      }
    };

    argon2Worker.onerror = () => {
      for (const [, pending] of pendingArgon2.entries()) {
        pending.reject(new Error('Argon2 worker error'));
      }
      pendingArgon2.clear();
      argon2Worker = null;
    };
  }

  return argon2Worker;
}

function runArgon2InWorker(
  worker: Worker,
  secret: string,
  salt: Uint8Array,
  profile: Argon2Profile,
  lengthBytes: number
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const id = ++argon2RequestId;
    pendingArgon2.set(id, { resolve, reject });
    worker.postMessage({
      id,
      secret,
      saltBase64: toBase64(salt),
      profile,
      lengthBytes,
    });
  });
}

async function importAesKey(rawBytes: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawBytes),
    { name: 'AES-GCM', length: KEY_LENGTH_BITS },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function deriveVaultDomainKeyBytes(
  rootKeyBytes: Uint8Array,
  label: VaultDomainLabel
): Promise<Uint8Array> {
  const rootKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rootKeyBytes),
    'HKDF',
    false,
    ['deriveBits']
  );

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
  return importAesKey(keyBytes);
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
  const encrypted = await crypto.subtle.encrypt(
    aesParams,
    key,
    toArrayBuffer(data)
  );
  return {
    ciphertext: toBase64(new Uint8Array(encrypted)),
    nonce: toBase64(nonce),
  };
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

function isValidVaultKdfMaterial(value: unknown): value is VaultKdfMaterial {
  if (!value || typeof value !== 'object') return false;
  const material = value as Partial<VaultKdfMaterial>;
  return (
    (material.kdfAlgorithm === LEGACY_KDF_ALGORITHM || material.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM) &&
    typeof material.kdfSalt === 'string' &&
    material.kdfSalt.length > 0 &&
    isValidArgon2Profile({
      memoryKib: material.argon2MemoryKib,
      iterations: material.argon2Iterations,
      parallelism: material.argon2Parallelism,
    }) &&
    typeof material.vaultKeyWrappedByMaster === 'string' &&
    typeof material.masterWrapNonce === 'string' &&
    typeof material.vaultKeyWrappedByRecovery === 'string' &&
    typeof material.recoveryWrapNonce === 'string' &&
    Number.isInteger(material.keyVersion) &&
    Number(material.keyVersion) > 0
  );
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

function requiresAccountKey(material: VaultKdfMaterial) {
  return material.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
}

export async function deriveAuthSecret(
  masterPassword: string,
  authSalt: string,
  profile: Argon2Profile = AUTH_ARGON2_PROFILE,
  accountKey?: string
): Promise<string> {
  const authSaltBytes = fromBase64(authSalt);
  const effectiveSecret = buildMasterSecret(masterPassword, accountKey, Boolean(accountKey));
  const bytes = await deriveArgon2Bytes(effectiveSecret, authSaltBytes, profile, KEY_LENGTH_BYTES);
  return toBase64(bytes);
}

export async function deriveRecoverySecret(recoveryKey: string, email: string): Promise<string> {
  const recoverySalt = new TextEncoder().encode(`recovery:${normalizeEmail(email)}:zerokey:v2`);
  const bytes = await deriveArgon2Bytes(recoveryKey, recoverySalt, AUTH_ARGON2_PROFILE, KEY_LENGTH_BYTES);
  return toBase64(bytes);
}

export async function createVaultBootstrap(
  masterPassword: string,
  recoveryKey: string,
  accountKey?: string,
  profile?: Argon2Profile
): Promise<VaultKdfMaterial> {
  const kdfSalt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH_BYTES));
  const vaultKeyBytes = crypto.getRandomValues(new Uint8Array(KEY_LENGTH_BYTES));
  const wrapProfile = isValidArgon2Profile(profile)
    ? profile
    : DEFAULT_WRAP_ARGON2_PROFILE;
  const normalizedAccountKey = normalizeAccountKeyForCrypto(accountKey || '');
  if (!normalizedAccountKey) {
    throw new Error('Account secret key is required for vault bootstrap.');
  }
  const effectiveMasterSecret = buildMasterSecret(masterPassword, normalizedAccountKey, true);

  const masterKeyBytes = await deriveArgon2Bytes(
    effectiveMasterSecret,
    kdfSalt,
    wrapProfile,
    KEY_LENGTH_BYTES
  );
  const recoveryKeyBytes = await deriveArgon2Bytes(
    recoveryKey,
    kdfSalt,
    wrapProfile,
    KEY_LENGTH_BYTES
  );

  const [masterWrapKey, recoveryWrapKey] = await Promise.all([
    importAesKey(masterKeyBytes),
    importAesKey(recoveryKeyBytes),
  ]);

  const wrappedByMaster = await encryptBytesWithKey(vaultKeyBytes, masterWrapKey);
  const wrappedByRecovery = await encryptBytesWithKey(vaultKeyBytes, recoveryWrapKey);

  return {
    kdfAlgorithm: DUAL_SECRET_KDF_ALGORITHM,
    kdfSalt: toBase64(kdfSalt),
    argon2MemoryKib: wrapProfile.memoryKib,
    argon2Iterations: wrapProfile.iterations,
    argon2Parallelism: wrapProfile.parallelism,
    vaultKeyWrappedByMaster: wrappedByMaster.ciphertext,
    masterWrapNonce: wrappedByMaster.nonce,
    vaultKeyWrappedByRecovery: wrappedByRecovery.ciphertext,
    recoveryWrapNonce: wrappedByRecovery.nonce,
    keyVersion: 1,
  };
}

export async function unlockVaultKeyWithMaster(
  masterPassword: string,
  material: VaultKdfMaterial,
  accountKey?: string
): Promise<CryptoKey> {
  const vaultKeyBytes = await unwrapVaultKeyBytesWithMaster(masterPassword, material, accountKey);
  return importAesKey(vaultKeyBytes);
}

export async function unwrapVaultKeyBytesWithMaster(
  masterPassword: string,
  material: VaultKdfMaterial,
  accountKey?: string
): Promise<Uint8Array> {
  const profile = getArgon2ProfileFromMaterial(material);
  const effectiveMasterSecret = buildMasterSecret(
    masterPassword,
    accountKey,
    requiresAccountKey(material)
  );
  const derivedMasterBytes = await deriveArgon2Bytes(
    effectiveMasterSecret,
    fromBase64(material.kdfSalt),
    profile,
    KEY_LENGTH_BYTES
  );
  const masterWrapKey = await importAesKey(derivedMasterBytes);
  const vaultKeyBytes = await decryptBytesWithKey(
    {
      ciphertext: material.vaultKeyWrappedByMaster,
      nonce: material.masterWrapNonce,
    },
    masterWrapKey
  );

  return vaultKeyBytes;
}

export async function createRecoveryResetPayload(
  recoveryKey: string,
  newMasterPassword: string,
  material: VaultKdfMaterial,
  accountKey?: string
): Promise<{
  newVaultKeyWrappedByMaster: string;
  newMasterWrapNonce: string;
  nextKdfAlgorithm: typeof LEGACY_KDF_ALGORITHM | typeof DUAL_SECRET_KDF_ALGORITHM;
}> {
  const profile = getArgon2ProfileFromMaterial(material);
  const saltBytes = fromBase64(material.kdfSalt);

  const recoveryDerivedBytes = await deriveArgon2Bytes(
    recoveryKey,
    saltBytes,
    profile,
    KEY_LENGTH_BYTES
  );
  const recoveryWrapKey = await importAesKey(recoveryDerivedBytes);
  const vaultKeyBytes = await decryptBytesWithKey(
    {
      ciphertext: material.vaultKeyWrappedByRecovery,
      nonce: material.recoveryWrapNonce,
    },
    recoveryWrapKey
  );

  const normalizedAccountKey = normalizeAccountKeyForCrypto(accountKey || '');
  const materialRequiresAccountKey = requiresAccountKey(material);
  if (materialRequiresAccountKey && !normalizedAccountKey) {
    throw new Error('Account secret key is required for recovery reset on this vault profile.');
  }
  const useAccountKeyForNextWrap = materialRequiresAccountKey || Boolean(normalizedAccountKey);
  const nextKdfAlgorithm = useAccountKeyForNextWrap ? DUAL_SECRET_KDF_ALGORITHM : LEGACY_KDF_ALGORITHM;

  const newMasterBytes = await deriveArgon2Bytes(
    buildMasterSecret(
      newMasterPassword,
      useAccountKeyForNextWrap ? normalizedAccountKey : undefined,
      useAccountKeyForNextWrap
    ),
    saltBytes,
    profile,
    KEY_LENGTH_BYTES
  );
  const newMasterWrapKey = await importAesKey(newMasterBytes);
  const newMasterWrap = await encryptBytesWithKey(vaultKeyBytes, newMasterWrapKey);

  return {
    newVaultKeyWrappedByMaster: newMasterWrap.ciphertext,
    newMasterWrapNonce: newMasterWrap.nonce,
    nextKdfAlgorithm,
  };
}

export async function createMasterRotationPayload(
  currentMasterPassword: string,
  newMasterPassword: string,
  material: VaultKdfMaterial,
  accountKey?: string
): Promise<{
  newVaultKeyWrappedByMaster: string;
  newMasterWrapNonce: string;
}> {
  const profile = getArgon2ProfileFromMaterial(material);
  const saltBytes = fromBase64(material.kdfSalt);

  const vaultKeyBytes = await unwrapVaultKeyBytesWithMaster(currentMasterPassword, material, accountKey);
  const newMasterBytes = await deriveArgon2Bytes(
    buildMasterSecret(newMasterPassword, accountKey, requiresAccountKey(material)),
    saltBytes,
    profile,
    KEY_LENGTH_BYTES
  );
  const newMasterWrapKey = await importAesKey(newMasterBytes);
  const newMasterWrap = await encryptBytesWithKey(vaultKeyBytes, newMasterWrapKey);

  return {
    newVaultKeyWrappedByMaster: newMasterWrap.ciphertext,
    newMasterWrapNonce: newMasterWrap.nonce,
  };
}

function areByteArraysEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < left.byteLength; i += 1) {
    diff |= left[i] ^ right[i];
  }
  return diff === 0;
}

function normalizeRotationItemEncVersion(value: number | null | undefined): number {
  if (!Number.isInteger(value) || Number(value) < 1) {
    return 1;
  }
  return Number(value);
}

export async function createVaultRootKeyRotationPayload(params: {
  currentMasterPassword: string;
  recoveryKey: string;
  material: VaultKdfMaterial;
  vaultItemEnvelopes: VaultItemEnvelopeRotationInput[];
  accountKey?: string;
}): Promise<{
  newVaultKeyWrappedByMaster: string;
  newMasterWrapNonce: string;
  newVaultKeyWrappedByRecovery: string;
  newRecoveryWrapNonce: string;
  vaultItemEnvelopeUpdates: VaultItemEnvelopeRotationUpdate[];
}> {
  const {
    currentMasterPassword,
    recoveryKey,
    material,
    vaultItemEnvelopes,
    accountKey,
  } = params;

  const trimmedRecoveryKey = String(recoveryKey || '').trim();
  if (!trimmedRecoveryKey) {
    throw new Error('Recovery key is required for vault root key rotation.');
  }
  if (!Array.isArray(vaultItemEnvelopes)) {
    throw new Error('Vault item envelope list is required.');
  }

  const profile = getArgon2ProfileFromMaterial(material);
  const saltBytes = fromBase64(material.kdfSalt);
  const oldRootKeyBytes = await unwrapVaultKeyBytesWithMaster(currentMasterPassword, material, accountKey);
  const oldItemWrapKey = await deriveDomainWrapKeyFromRoot(oldRootKeyBytes, HKDF_INFO_LABELS.vaultItem);

  const recoveryDerivedBytes = await deriveArgon2Bytes(
    trimmedRecoveryKey,
    saltBytes,
    profile,
    KEY_LENGTH_BYTES
  );
  const recoveryWrapKey = await importAesKey(recoveryDerivedBytes);
  const rootKeyFromRecovery = await decryptBytesWithKey(
    {
      ciphertext: material.vaultKeyWrappedByRecovery,
      nonce: material.recoveryWrapNonce,
    },
    recoveryWrapKey
  );
  if (!areByteArraysEqual(oldRootKeyBytes, rootKeyFromRecovery)) {
    throw new Error('Recovery key is invalid for the current vault root key.');
  }

  const nextRootKeyBytes = crypto.getRandomValues(new Uint8Array(KEY_LENGTH_BYTES));
  const newItemWrapKey = await deriveDomainWrapKeyFromRoot(nextRootKeyBytes, HKDF_INFO_LABELS.vaultItem);

  const masterDerivedBytes = await deriveArgon2Bytes(
    buildMasterSecret(
      currentMasterPassword,
      accountKey,
      requiresAccountKey(material)
    ),
    saltBytes,
    profile,
    KEY_LENGTH_BYTES
  );
  const masterWrapKey = await importAesKey(masterDerivedBytes);
  const [newMasterWrap, newRecoveryWrap] = await Promise.all([
    encryptBytesWithKey(nextRootKeyBytes, masterWrapKey),
    encryptBytesWithKey(nextRootKeyBytes, recoveryWrapKey),
  ]);

  const vaultItemEnvelopeUpdates: VaultItemEnvelopeRotationUpdate[] = [];
  for (const entry of vaultItemEnvelopes) {
    const vaultItemId = String(entry?.vaultItemId || '').trim();
    const wrappedItemKey = String(entry?.wrappedItemKey || '').trim();
    const itemKeyWrapNonce = String(entry?.itemKeyWrapNonce || '').trim();
    if (!vaultItemId || !wrappedItemKey || !itemKeyWrapNonce) {
      throw new Error('Each vault item envelope must include vaultItemId, wrappedItemKey, and itemKeyWrapNonce.');
    }

    const itemKeyBytes = await decryptBytesWithKey(
      { ciphertext: wrappedItemKey, nonce: itemKeyWrapNonce },
      oldItemWrapKey
    );
    const rotatedEnvelope = await encryptBytesWithKey(itemKeyBytes, newItemWrapKey);
    vaultItemEnvelopeUpdates.push({
      vaultItemId,
      wrappedItemKey: rotatedEnvelope.ciphertext,
      itemKeyWrapNonce: rotatedEnvelope.nonce,
      itemEncVersion: normalizeRotationItemEncVersion(entry.itemEncVersion),
    });
  }

  return {
    newVaultKeyWrappedByMaster: newMasterWrap.ciphertext,
    newMasterWrapNonce: newMasterWrap.nonce,
    newVaultKeyWrappedByRecovery: newRecoveryWrap.ciphertext,
    newRecoveryWrapNonce: newRecoveryWrap.nonce,
    vaultItemEnvelopeUpdates,
  };
}

export async function createKdfProfileUpgradePayload(
  masterPassword: string,
  material: VaultKdfMaterial,
  targetWrapProfile: Argon2Profile,
  accountKey?: string
): Promise<{
  newVaultKeyWrappedByMaster: string;
  newMasterWrapNonce: string;
  argon2MemoryKib: number;
  argon2Iterations: number;
  argon2Parallelism: number;
}> {
  if (!isValidArgon2Profile(targetWrapProfile)) {
    throw new Error('Invalid target Argon2 profile for KDF upgrade.');
  }

  const currentProfile = getArgon2ProfileFromMaterial(material);
  if (
    targetWrapProfile.memoryKib < currentProfile.memoryKib
    || targetWrapProfile.iterations < currentProfile.iterations
    || targetWrapProfile.parallelism < currentProfile.parallelism
  ) {
    throw new Error('Target Argon2 profile cannot be weaker than current profile.');
  }

  const saltBytes = fromBase64(material.kdfSalt);
  const vaultKeyBytes = await unwrapVaultKeyBytesWithMaster(masterPassword, material, accountKey);
  const upgradedMasterBytes = await deriveArgon2Bytes(
    buildMasterSecret(masterPassword, accountKey, requiresAccountKey(material)),
    saltBytes,
    targetWrapProfile,
    KEY_LENGTH_BYTES
  );
  const upgradedMasterWrapKey = await importAesKey(upgradedMasterBytes);
  const upgradedMasterWrap = await encryptBytesWithKey(vaultKeyBytes, upgradedMasterWrapKey);

  return {
    newVaultKeyWrappedByMaster: upgradedMasterWrap.ciphertext,
    newMasterWrapNonce: upgradedMasterWrap.nonce,
    argon2MemoryKib: targetWrapProfile.memoryKib,
    argon2Iterations: targetWrapProfile.iterations,
    argon2Parallelism: targetWrapProfile.parallelism,
  };
}

export async function encryptSecretWithKey(
  value: string,
  key: CryptoKey,
  additionalData?: AeadAdditionalData
): Promise<EncryptedSecret> {
  const payload = new TextEncoder().encode(value);
  return encryptBytesWithKey(payload, key, additionalData);
}

export async function decryptSecretWithKey(
  ciphertext: string,
  nonce: string,
  key: CryptoKey,
  additionalData?: AeadAdditionalData
): Promise<string> {
  const decrypted = await decryptBytesWithKey({ ciphertext, nonce }, key, additionalData);
  return new TextDecoder().decode(decrypted);
}

export async function createVaultItemCryptoContext(
  rootKeyBytes: Uint8Array
): Promise<VaultItemCryptoContext> {
  const itemKeyBytes = crypto.getRandomValues(new Uint8Array(KEY_LENGTH_BYTES));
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
  return importAesKey(itemKeyBytes);
}
