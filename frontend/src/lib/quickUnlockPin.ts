import { deriveVaultDomainKeyBytes, HKDF_INFO_LABELS } from '@/lib/vaultCrypto';
import { getOrCreateDeviceId } from '@/lib/deviceId';

const QUICK_UNLOCK_PAYLOAD_KEY = 'zerokey_quick_unlock_payload';
const QUICK_UNLOCK_FAILURES_KEY = 'zerokey_quick_unlock_failures';
const QUICK_UNLOCK_SESSION_BINDING_KEY = 'zerokey_quick_unlock_session_binding';
const PBKDF2_ITERATIONS = 210_000;
const PIN_KEY_LENGTH_BITS = 256;
const QUICK_UNLOCK_ALGO_V1 = 'pbkdf2-sha256-aes256gcm';
const QUICK_UNLOCK_ALGO_V2 = 'pbkdf2-sha256-aes256gcm+hkdf-quick-wrap-v2';

export const MAX_QUICK_UNLOCK_FAILURES = 5;
const QUICK_UNLOCK_POLICY_ERROR_NAME = 'QuickUnlockPolicyError';

export type QuickUnlockPolicyErrorCode =
  | 'legacy_payload'
  | 'session_binding_mismatch'
  | 'device_binding_mismatch';

export type QuickUnlockPayloadV1 = {
  version: 1;
  algorithm: typeof QUICK_UNLOCK_ALGO_V1;
  iterations: number;
  salt: string;
  wrapNonce: string;
  wrappedVaultKey: string;
  createdAt: number;
};

export type QuickUnlockPayloadV2 = {
  version: 2;
  algorithm: typeof QUICK_UNLOCK_ALGO_V2;
  iterations: number;
  salt: string;
  quickWrapNonce: string;
  wrappedQuickUnlockKey: string;
  rootWrapNonce: string;
  wrappedRootKeyByQuick: string;
  boundDeviceId: string;
  sessionBinding: string;
  rootGeneration?: number;
  createdAt: number;
};

export type QuickUnlockPayload = QuickUnlockPayloadV1 | QuickUnlockPayloadV2;

type QuickUnlockPolicyError = Error & {
  name: typeof QUICK_UNLOCK_POLICY_ERROR_NAME;
  code: QuickUnlockPolicyErrorCode;
};

function createQuickUnlockPolicyError(
  code: QuickUnlockPolicyErrorCode,
  message: string
): QuickUnlockPolicyError {
  const error = new Error(message) as QuickUnlockPolicyError;
  error.name = QUICK_UNLOCK_POLICY_ERROR_NAME;
  error.code = code;
  return error;
}

export function isQuickUnlockPolicyError(error: unknown): error is QuickUnlockPolicyError {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; code?: unknown };
  return candidate.name === QUICK_UNLOCK_POLICY_ERROR_NAME && typeof candidate.code === 'string';
}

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

function readSessionStorage(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSessionStorage(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Ignore blocked storage environments.
  }
}

function removeSessionStorage(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore blocked storage environments.
  }
}

function generateSessionBindingToken(): string {
  return toBase64(crypto.getRandomValues(new Uint8Array(24)));
}

function getOrCreateQuickUnlockSessionBinding(): string {
  const existing = String(readSessionStorage(QUICK_UNLOCK_SESSION_BINDING_KEY) || '').trim();
  if (existing) {
    return existing;
  }
  const binding = generateSessionBindingToken();
  writeSessionStorage(QUICK_UNLOCK_SESSION_BINDING_KEY, binding);
  return binding;
}

export function clearQuickUnlockSessionBinding() {
  removeSessionStorage(QUICK_UNLOCK_SESSION_BINDING_KEY);
}

export function isQuickUnlockPayloadBoundToCurrentContext(payload: QuickUnlockPayload): boolean {
  if (payload.version !== 2) return false;
  const currentDeviceId = getOrCreateDeviceId();
  const currentSessionBinding = getOrCreateQuickUnlockSessionBinding();
  return payload.boundDeviceId === currentDeviceId && payload.sessionBinding === currentSessionBinding;
}

export function normalizeQuickUnlockPin(value: string): string {
  return String(value || '').replace(/\D/g, '').slice(0, 4);
}

export function isValidQuickUnlockPin(value: string): boolean {
  return /^\d{4}$/.test(normalizeQuickUnlockPin(value));
}

function isValidQuickUnlockPayload(value: unknown): value is QuickUnlockPayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Record<string, unknown>;
  const version = Number(payload.version);
  const algorithm = String(payload.algorithm || '');
  const iterations = Number(payload.iterations);
  const salt = String(payload.salt || '');
  const createdAt = Number(payload.createdAt);
  if (
    version === 1 &&
    algorithm === QUICK_UNLOCK_ALGO_V1 &&
    Number.isInteger(iterations) &&
    iterations >= 100_000 &&
    salt.length > 0 &&
    typeof payload.wrapNonce === 'string' &&
    payload.wrapNonce.length > 0 &&
    typeof payload.wrappedVaultKey === 'string' &&
    payload.wrappedVaultKey.length > 0 &&
    Number.isFinite(createdAt)
  ) {
    return true;
  }

  return (
    version === 2 &&
    algorithm === QUICK_UNLOCK_ALGO_V2 &&
    Number.isInteger(iterations) &&
    iterations >= 100_000 &&
    salt.length > 0 &&
    typeof payload.quickWrapNonce === 'string' &&
    payload.quickWrapNonce.length > 0 &&
    typeof payload.wrappedQuickUnlockKey === 'string' &&
    payload.wrappedQuickUnlockKey.length > 0 &&
    typeof payload.rootWrapNonce === 'string' &&
    payload.rootWrapNonce.length > 0 &&
    typeof payload.wrappedRootKeyByQuick === 'string' &&
    payload.wrappedRootKeyByQuick.length > 0 &&
    typeof payload.boundDeviceId === 'string' &&
    payload.boundDeviceId.trim().length > 0 &&
    typeof payload.sessionBinding === 'string' &&
    payload.sessionBinding.trim().length > 0 &&
    (payload.rootGeneration === undefined || (Number.isSafeInteger(payload.rootGeneration) && Number(payload.rootGeneration) > 0)) &&
    Number.isFinite(createdAt)
  );
}

export function getStoredQuickUnlockPayload(): QuickUnlockPayload | null {
  const raw = readSessionStorage(QUICK_UNLOCK_PAYLOAD_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidQuickUnlockPayload(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function hasStoredQuickUnlockPayload(): boolean {
  return getStoredQuickUnlockPayload() !== null;
}

export function storeQuickUnlockPayload(payload: QuickUnlockPayload) {
  writeSessionStorage(QUICK_UNLOCK_PAYLOAD_KEY, JSON.stringify(payload));
}

export function clearStoredQuickUnlockPayload() {
  removeSessionStorage(QUICK_UNLOCK_PAYLOAD_KEY);
}

function getFailureCount(): number {
  const raw = readSessionStorage(QUICK_UNLOCK_FAILURES_KEY);
  const parsed = Number.parseInt(String(raw || '0'), 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function setFailureCount(value: number) {
  const safeValue = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  writeSessionStorage(QUICK_UNLOCK_FAILURES_KEY, String(safeValue));
}

export function getQuickUnlockFailureCount(): number {
  return getFailureCount();
}

export function resetQuickUnlockFailures() {
  setFailureCount(0);
}

export function recordQuickUnlockFailure(): number {
  const next = getFailureCount() + 1;
  setFailureCount(next);
  return next;
}

async function derivePinWrapKey(pin: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const pinMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`zerokey-pin:${pin}`),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    pinMaterial,
    PIN_KEY_LENGTH_BITS
  );

  return crypto.subtle.importKey(
    'raw',
    bits,
    { name: 'AES-GCM', length: PIN_KEY_LENGTH_BITS },
    false,
    ['encrypt', 'decrypt']
  );
}

async function importAesKey(rawBytes: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawBytes),
    { name: 'AES-GCM', length: PIN_KEY_LENGTH_BITS },
    false,
    usage
  );
}

export async function createQuickUnlockPayload(
  pin: string,
  vaultKeyRaw: Uint8Array,
  rootGeneration?: number,
): Promise<QuickUnlockPayload> {
  const safePin = normalizeQuickUnlockPin(pin);
  if (!isValidQuickUnlockPin(safePin)) {
    throw new Error('PIN must be exactly 4 digits.');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const quickWrapNonce = crypto.getRandomValues(new Uint8Array(12));
  const rootWrapNonce = crypto.getRandomValues(new Uint8Array(12));
  const boundDeviceId = getOrCreateDeviceId();
  const sessionBinding = getOrCreateQuickUnlockSessionBinding();
  const pinWrapKey = await derivePinWrapKey(safePin, salt, PBKDF2_ITERATIONS);
  const quickUnlockWrapKeyBytes = await deriveVaultDomainKeyBytes(
    vaultKeyRaw,
    HKDF_INFO_LABELS.quickUnlockWrap
  );
  const quickUnlockWrapKey = await importAesKey(quickUnlockWrapKeyBytes, ['encrypt', 'decrypt']);

  const wrappedQuickUnlockKey = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(quickWrapNonce) },
    pinWrapKey,
    toArrayBuffer(quickUnlockWrapKeyBytes)
  );
  const wrappedRootKeyByQuick = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM', iv: toArrayBuffer(rootWrapNonce),
      ...quickUnlockRootBinding(rootGeneration),
    },
    quickUnlockWrapKey,
    toArrayBuffer(vaultKeyRaw)
  );

  return {
    version: 2,
    algorithm: QUICK_UNLOCK_ALGO_V2,
    iterations: PBKDF2_ITERATIONS,
    salt: toBase64(salt),
    quickWrapNonce: toBase64(quickWrapNonce),
    wrappedQuickUnlockKey: toBase64(new Uint8Array(wrappedQuickUnlockKey)),
    rootWrapNonce: toBase64(rootWrapNonce),
    wrappedRootKeyByQuick: toBase64(new Uint8Array(wrappedRootKeyByQuick)),
    boundDeviceId,
    sessionBinding,
    ...(rootGeneration === undefined ? {} : { rootGeneration }),
    createdAt: Date.now(),
  };
}

function quickUnlockRootBinding(rootGeneration?: number): Pick<AesGcmParams, 'additionalData'> {
  if (rootGeneration === undefined) return {};
  return { additionalData: new TextEncoder().encode(`zerokey:quick-unlock-root:v2:${rootGeneration}`) };
}

export async function unwrapVaultKeyBytesWithQuickPin(
  pin: string,
  payload: QuickUnlockPayload
): Promise<Uint8Array> {
  const safePin = normalizeQuickUnlockPin(pin);
  if (!isValidQuickUnlockPin(safePin)) {
    throw new Error('Invalid PIN format.');
  }

  const pinWrapKey = await derivePinWrapKey(
    safePin,
    fromBase64(payload.salt),
    payload.iterations
  );

  if (payload.version === 1) {
    throw createQuickUnlockPolicyError(
      'legacy_payload',
      'Legacy quick unlock payload must be regenerated with current security bindings.'
    );
  }

  const currentDeviceId = getOrCreateDeviceId();
  if (payload.boundDeviceId !== currentDeviceId) {
    throw createQuickUnlockPolicyError(
      'device_binding_mismatch',
      'Quick unlock payload is not valid for this device.'
    );
  }

  const currentSessionBinding = getOrCreateQuickUnlockSessionBinding();
  if (payload.sessionBinding !== currentSessionBinding) {
    throw createQuickUnlockPolicyError(
      'session_binding_mismatch',
      'Quick unlock payload is not valid for this browser session.'
    );
  }

  const quickKeyRaw = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(payload.quickWrapNonce)) },
    pinWrapKey,
    toArrayBuffer(fromBase64(payload.wrappedQuickUnlockKey))
  );
  const quickKeyBytes = new Uint8Array(quickKeyRaw);
  const quickKey = await importAesKey(quickKeyBytes, ['decrypt']);
  const rootKeyRaw = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM', iv: toArrayBuffer(fromBase64(payload.rootWrapNonce)),
      ...quickUnlockRootBinding(payload.rootGeneration),
    },
    quickKey,
    toArrayBuffer(fromBase64(payload.wrappedRootKeyByQuick))
  );
  return new Uint8Array(rootKeyRaw);
}
