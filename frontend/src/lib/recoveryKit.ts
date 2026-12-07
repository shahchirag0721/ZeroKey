import { formatAccountKey, isValidNormalizedAccountKey, normalizeAccountKeyInput } from './accountKey.ts';
import { deriveBrowserArgon2id } from './crypto/browserArgon2.ts';
import { isGeneratedRecoveryKey, normalizeRecoveryKeyInput } from './recoveryKey.ts';
import {
  ACCOUNT_CANONICAL_LEN, GCM_TAG_BYTES, KIT_CONTEXT, KIT_MAGIC, KIT_SUITE, KIT_VERSION,
  RECOVERY_DISPLAY_LEN, VAULT_WRAP, WRAP_NONCE_BYTES, WRAP_SALT_BYTES,
} from '../../../crypto/policy/generated-v1.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const MAGIC = encoder.encode(KIT_MAGIC);
const SALT_OFFSET = MAGIC.length + 2;
const IV_OFFSET = SALT_OFFSET + WRAP_SALT_BYTES;
const HEADER_LENGTH = IV_OFFSET + WRAP_NONCE_BYTES;
const PAYLOAD_LENGTH = ACCOUNT_CANONICAL_LEN + RECOVERY_DISPLAY_LEN;
const TAG_BITS = GCM_TAG_BYTES * 8;
const FILE_LENGTH = HEADER_LENGTH + PAYLOAD_LENGTH + TAG_BITS / 8;
// Recovery Kit V1 shares the fixed work factors from the frozen V1 policy.
const PROFILE = VAULT_WRAP;

export const RECOVERY_KIT_FILENAME = 'ZeroKey-Recovery-Kit.zkr';
export const KIT_PASSPHRASE_MIN = 20;
export const KIT_PASSPHRASE_MAX = 128;

export type RecoveryKitKeys = { accountKey: string; recoveryKey: string };

export function isRecoveryKitPassphraseLengthValid(passphrase: string): boolean {
  return passphrase.trim().length >= KIT_PASSPHRASE_MIN && passphrase.length <= KIT_PASSPHRASE_MAX
    && !/[\uD800-\uDFFF]/u.test(passphrase);
}

export function recoveryKitMatches(actual: RecoveryKitKeys, expected: RecoveryKitKeys): boolean {
  return normalizeAccountKeyInput(actual.accountKey) === normalizeAccountKeyInput(expected.accountKey)
    && actual.recoveryKey === normalizeRecoveryKeyInput(expected.recoveryKey);
}

async function deriveKitKey(passphrase: string, header: Uint8Array<ArrayBuffer>, usage: KeyUsage): Promise<CryptoKey> {
  if (!isRecoveryKitPassphraseLengthValid(passphrase)) throw new Error('Enter the Recovery Kit protection passphrase.');
  const raw = await deriveBrowserArgon2id(passphrase, header.subarray(SALT_OFFSET, IV_OFFSET), PROFILE, 32, KIT_CONTEXT);
  try {
    return await crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, 'AES-GCM', false, [usage]);
  } finally {
    raw.fill(0);
  }
}

function gcmParams(header: Uint8Array<ArrayBuffer>): AesGcmParams {
  return { name: 'AES-GCM', iv: header.subarray(IV_OFFSET), additionalData: header, tagLength: TAG_BITS };
}

export async function createRecoveryKit(keys: RecoveryKitKeys, passphrase: string): Promise<Blob> {
  const account = normalizeAccountKeyInput(keys.accountKey);
  const recovery = normalizeRecoveryKeyInput(keys.recoveryKey);
  if (!isValidNormalizedAccountKey(account) || !isGeneratedRecoveryKey(recovery)) {
    throw new Error('The prepared keys do not match this Recovery Kit format.');
  }
  const header = new Uint8Array(HEADER_LENGTH);
  header.set(MAGIC);
  header.set([KIT_VERSION, KIT_SUITE], MAGIC.length);
  crypto.getRandomValues(header.subarray(SALT_OFFSET, IV_OFFSET));
  crypto.getRandomValues(header.subarray(IV_OFFSET));
  const key = await deriveKitKey(passphrase, header, 'encrypt');
  const payload = new Uint8Array(PAYLOAD_LENGTH);
  try {
    encoder.encodeInto(account, payload.subarray(0, ACCOUNT_CANONICAL_LEN));
    encoder.encodeInto(recovery, payload.subarray(ACCOUNT_CANONICAL_LEN));
    const ciphertext = await crypto.subtle.encrypt(gcmParams(header), key, payload);
    return new Blob([header, ciphertext], { type: 'application/octet-stream' });
  } finally {
    payload.fill(0);
  }
}

export async function openRecoveryKit(file: Blob, passphrase: string): Promise<RecoveryKitKeys> {
  if (file.size !== FILE_LENGTH) throw new Error('This file is not a supported ZeroKey Recovery Kit.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length !== FILE_LENGTH || !MAGIC.every((value, index) => bytes[index] === value)
    || bytes[MAGIC.length] !== KIT_VERSION || bytes[MAGIC.length + 1] !== KIT_SUITE) {
    throw new Error('This file is not a supported ZeroKey Recovery Kit.');
  }
  const header = bytes.subarray(0, HEADER_LENGTH);
  const key = await deriveKitKey(passphrase, header, 'decrypt');
  let plaintext: Uint8Array<ArrayBuffer>;
  try {
    plaintext = new Uint8Array(await crypto.subtle.decrypt(gcmParams(header), key, bytes.subarray(HEADER_LENGTH)));
  } catch {
    throw new Error('The passphrase is incorrect or the Recovery Kit was changed.');
  }
  try {
    const account = decoder.decode(plaintext.subarray(0, ACCOUNT_CANONICAL_LEN));
    const recoveryKey = decoder.decode(plaintext.subarray(ACCOUNT_CANONICAL_LEN));
    if (account !== normalizeAccountKeyInput(account) || !isValidNormalizedAccountKey(account)
      || !isGeneratedRecoveryKey(recoveryKey)) throw new Error();
    return { accountKey: formatAccountKey(account), recoveryKey };
  } catch {
    throw new Error('The authenticated file contains unsupported keys.');
  } finally {
    plaintext.fill(0);
  }
}
