import { deriveBrowserArgon2id } from './crypto/browserArgon2.ts';
import { VAULT_ARCHIVE_V1_ARGON2 } from './crypto/argon2Policy.ts';
import {
  BACKUP_V1_ALGORITHM, BACKUP_V1_FORMAT, BACKUP_V1_VERSION, GCM_TAG_BYTES,
  LEGACY_KDF_ALGORITHM, WRAP_NONCE_BYTES, WRAP_SALT_BYTES,
} from '../../../crypto/policy/generated-v1.mjs';

// Existing .zkx exports use this fixed v1 profile. Reject file-supplied work factors.
const profile = VAULT_ARCHIVE_V1_ARGON2;
const itemTypes = ['login', 'card', 'identity', 'note', 'sshkey'] as const;

export type VaultBackupItem = {
  itemType: typeof itemTypes[number];
  title: string;
  username: string;
  password: string;
  url: string;
  notes: string;
  folder?: string;
  favorite?: boolean;
};

export class VaultBackupError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new VaultBackupError('Invalid encrypted backup format.');
  }
}

function toBase64(bytes: Uint8Array): string {
  const chunks = [];
  for (let index = 0; index < bytes.length; index += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(index, index + 8192)));
  }
  return btoa(chunks.join(''));
}

function fromBase64(value: unknown): Uint8Array<ArrayBuffer> {
  try {
    if (typeof value !== 'string') throw new TypeError();
    return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
  } catch {
    throw new VaultBackupError('Invalid encrypted backup format.');
  }
}

async function deriveKey(passphrase: string, salt: Uint8Array, usage: KeyUsage): Promise<CryptoKey> {
  const raw = await deriveBrowserArgon2id(passphrase, salt, profile, 32);
  try {
    return await crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, 'AES-GCM', false, [usage]);
  } finally {
    raw.fill(0);
  }
}

export async function encryptVaultBackup(plainText: string, passphrase: string) {
  const salt = crypto.getRandomValues(new Uint8Array(WRAP_SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(WRAP_NONCE_BYTES));
  const key = await deriveKey(passphrase, salt, 'encrypt');
  const plaintextBytes = new TextEncoder().encode(plainText);
  try {
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintextBytes);
    return {
      format: BACKUP_V1_FORMAT, version: BACKUP_V1_VERSION, algorithm: BACKUP_V1_ALGORITHM,
      kdf: { name: LEGACY_KDF_ALGORITHM, ...profile, salt: toBase64(salt) },
      iv: toBase64(iv), ciphertext: toBase64(new Uint8Array(encrypted)),
      createdAt: new Date().toISOString(),
    };
  } finally {
    plaintextBytes.fill(0);
  }
}

function isVaultBackupItem(value: unknown): value is VaultBackupItem {
  if (!isRecord(value) || !itemTypes.some((type) => type === value.itemType)) return false;
  return ['title', 'username', 'password', 'url', 'notes'].every((field) => typeof value[field] === 'string')
    && (value.folder === undefined || typeof value.folder === 'string')
    && (value.favorite === undefined || typeof value.favorite === 'boolean');
}

export async function decryptVaultBackup(text: string, passphrase: string): Promise<VaultBackupItem[]> {
  const envelope = parseJson(text);
  if (!isRecord(envelope) || envelope.format !== BACKUP_V1_FORMAT || envelope.version !== BACKUP_V1_VERSION
    || envelope.algorithm !== BACKUP_V1_ALGORITHM || !isRecord(envelope.kdf)
    || envelope.kdf.name !== LEGACY_KDF_ALGORITHM || envelope.kdf.memoryKib !== profile.memoryKib
    || envelope.kdf.iterations !== profile.iterations || envelope.kdf.parallelism !== profile.parallelism) {
    throw new VaultBackupError('Unsupported encrypted backup format.');
  }
  const salt = fromBase64(envelope.kdf.salt);
  const iv = fromBase64(envelope.iv);
  const ciphertext = fromBase64(envelope.ciphertext);
  if (salt.length !== WRAP_SALT_BYTES || iv.length !== WRAP_NONCE_BYTES || ciphertext.length <= GCM_TAG_BYTES) {
    throw new VaultBackupError('Invalid encrypted backup format.');
  }
  const key = await deriveKey(passphrase, salt, 'decrypt');
  let decrypted: ArrayBuffer;
  try {
    decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);
  } catch {
    throw new VaultBackupError('Incorrect backup passphrase or damaged backup.');
  }
  const bytes = new Uint8Array(decrypted);
  try {
    const payload = parseJson(new TextDecoder().decode(bytes));
    if (!isRecord(payload) || payload.format !== 'zerokey-vault-export' || payload.version !== 1
      || !Array.isArray(payload.items) || payload.itemCount !== payload.items.length
      || !payload.items.every(isVaultBackupItem)) {
      throw new VaultBackupError('The backup contains an unsupported vault data format.');
    }
    return payload.items;
  } finally {
    bytes.fill(0);
  }
}
