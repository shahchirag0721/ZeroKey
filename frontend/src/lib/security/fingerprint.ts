import { EFF_LONG_WORDLIST } from './eff-long-wordlist';

const FINGERPRINT_CONTEXT = 'zerokey:fingerprint:v1';

export function buildFingerprintIdentity(userId: string, accountPublicKey?: string): string {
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

function normalizeIdentity(identity: string): string {
  const value = String(identity || '').trim();
  if (!value) {
    throw new Error('Fingerprint identity is required');
  }
  return value;
}

function wordsFromHash(hashBytes: Uint8Array, wordlist: string[]): string[] {
  const words: string[] = [];
  const view = new DataView(hashBytes.buffer, hashBytes.byteOffset, hashBytes.byteLength);
  for (let i = 0; i < 5; i += 1) {
    const offset = i * 4;
    const chunk = view.getUint32(offset, false);
    const index = chunk % wordlist.length;
    words.push(wordlist[index]);
  }
  return words;
}

/**
 * Purpose: identity verification during encryption-related processes to ensure
 * secure end-to-end communication between users.
 * Future uses: secure sharing, emergency access, device verification.
 */
// Provide a stable identity string (e.g., `${userId}:${publicKey}`) to keep
// the phrase deterministic for the same account.
export async function generateFingerprintPhrase(identity: string, wordlist: string[] = EFF_LONG_WORDLIST): Promise<string> {
  const normalized = normalizeIdentity(identity);
  if (!Array.isArray(wordlist) || wordlist.length < 5) {
    throw new Error('Fingerprint wordlist must contain at least 5 words');
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto is required to generate a fingerprint phrase');
  }
  const encoder = new TextEncoder();
  const data = encoder.encode(`${FINGERPRINT_CONTEXT}:${normalized}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  const hashBytes = new Uint8Array(digest);
  return wordsFromHash(hashBytes, wordlist).join('-');
}

export { EFF_LONG_WORDLIST };
