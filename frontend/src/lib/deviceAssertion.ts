import axios from 'axios';
import type { AxiosRequestConfig } from 'axios';
import { apiUrl } from '@/lib/apiBase';

const DEVICE_SIGNING_KEY_STORAGE = 'zerokey_device_signing_key_v1';
const DEVICE_SIGNING_KEY_DB_NAME = 'zerokey-device-assertions';
const DEVICE_SIGNING_KEY_DB_VERSION = 1;
const DEVICE_SIGNING_KEY_STORE = 'signing-keys';
const DEVICE_SIGNING_KEY_RECORD_ID = 'primary';
const DEVICE_SIGNING_KEY_VERSION = 1;
const DEVICE_KEY_ALGORITHM = 'ecdsa-p256-sha256';
const DEVICE_ASSERTION_CHALLENGE_PATH = '/api/devices/assertion/challenge';

type DeviceAssertionRequestConfig = AxiosRequestConfig & {
  _skipDeviceAssertion?: boolean;
};

type LegacyStoredDeviceSigningKey = {
  version: number;
  algorithm: string;
  keyId: string;
  createdAt: number;
  publicKeySpki: string;
  privateKeyJwk: JsonWebKey;
};

type DeviceSigningKey = {
  version: number;
  algorithm: string;
  keyId: string;
  createdAt: number;
  publicKeySpki: string;
  privateKey: CryptoKey;
};

type PersistedDeviceSigningKey = DeviceSigningKey & {
  id: string;
};

type DeviceAssertionChallengeResponse = {
  challengeId: string;
  challenge: string;
  method: string;
  path: string;
  algorithm: string;
  expiresAt: string;
};

export type DeviceKeyRegistrationPayload = {
  devicePublicKey: string;
  devicePublicKeyId: string;
  devicePublicKeyAlgorithm: string;
};

function toBase64(value: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < value.length; index += 1) {
    binary += String.fromCharCode(value[index]);
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const normalized = String(value || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4 || 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function toArrayBuffer(value: Uint8Array): ArrayBuffer {
  return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
}

function readLegacyStoredDeviceSigningKey(): LegacyStoredDeviceSigningKey | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEVICE_SIGNING_KEY_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LegacyStoredDeviceSigningKey>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (Number(parsed.version) !== DEVICE_SIGNING_KEY_VERSION) return null;
    if (String(parsed.algorithm || '') !== DEVICE_KEY_ALGORITHM) return null;
    if (typeof parsed.keyId !== 'string' || !parsed.keyId.trim()) return null;
    if (typeof parsed.publicKeySpki !== 'string' || !parsed.publicKeySpki.trim()) return null;
    if (!parsed.privateKeyJwk || typeof parsed.privateKeyJwk !== 'object') return null;
    return {
      version: DEVICE_SIGNING_KEY_VERSION,
      algorithm: DEVICE_KEY_ALGORITHM,
      keyId: String(parsed.keyId || '').trim(),
      createdAt: Number(parsed.createdAt) || Date.now(),
      publicKeySpki: String(parsed.publicKeySpki || '').trim(),
      privateKeyJwk: parsed.privateKeyJwk as JsonWebKey,
    };
  } catch {
    return null;
  }
}

function deleteLegacyStoredDeviceSigningKey() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(DEVICE_SIGNING_KEY_STORAGE);
  } catch {
    // Ignore storage restrictions.
  }
}

async function buildKeyId(publicKeySpki: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(fromBase64(publicKeySpki)));
  return toBase64(new Uint8Array(digest)).replace(/=+$/g, '').slice(0, 32);
}

async function importPrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'jwk',
    jwk,
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    false,
    ['sign'],
  );
}

function isUsablePrivateSigningKey(value: unknown): value is CryptoKey {
  return typeof CryptoKey !== 'undefined'
    && value instanceof CryptoKey
    && value.type === 'private'
    && value.extractable === false
    && value.usages.includes('sign');
}

function normalizePersistedDeviceSigningKey(value: unknown): DeviceSigningKey | null {
  if (!value || typeof value !== 'object') return null;
  const parsed = value as Partial<PersistedDeviceSigningKey>;
  if (Number(parsed.version) !== DEVICE_SIGNING_KEY_VERSION) return null;
  if (String(parsed.algorithm || '') !== DEVICE_KEY_ALGORITHM) return null;
  if (typeof parsed.keyId !== 'string' || !parsed.keyId.trim()) return null;
  if (typeof parsed.publicKeySpki !== 'string' || !parsed.publicKeySpki.trim()) return null;
  if (!isUsablePrivateSigningKey(parsed.privateKey)) return null;

  return {
    version: DEVICE_SIGNING_KEY_VERSION,
    algorithm: DEVICE_KEY_ALGORITHM,
    keyId: String(parsed.keyId || '').trim(),
    createdAt: Number(parsed.createdAt) || Date.now(),
    publicKeySpki: String(parsed.publicKeySpki || '').trim(),
    privateKey: parsed.privateKey,
  };
}

function openDeviceKeyDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const request = indexedDB.open(DEVICE_SIGNING_KEY_DB_NAME, DEVICE_SIGNING_KEY_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DEVICE_SIGNING_KEY_STORE)) {
        db.createObjectStore(DEVICE_SIGNING_KEY_STORE, { keyPath: 'id' });
      }
    };
    request.onerror = () => resolve(null);
    request.onsuccess = () => resolve(request.result);
  });
}

async function readPersistedDeviceSigningKey(): Promise<DeviceSigningKey | null> {
  const db = await openDeviceKeyDb();
  if (!db) return null;

  return new Promise((resolve) => {
    const transaction = db.transaction(DEVICE_SIGNING_KEY_STORE, 'readonly');
    const store = transaction.objectStore(DEVICE_SIGNING_KEY_STORE);
    const request = store.get(DEVICE_SIGNING_KEY_RECORD_ID);

    request.onerror = () => resolve(null);
    request.onsuccess = () => resolve(normalizePersistedDeviceSigningKey(request.result));
    transaction.oncomplete = () => db.close();
    transaction.onabort = () => {
      db.close();
      resolve(null);
    };
  });
}

async function savePersistedDeviceSigningKey(value: DeviceSigningKey): Promise<void> {
  const db = await openDeviceKeyDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    const transaction = db.transaction(DEVICE_SIGNING_KEY_STORE, 'readwrite');
    const store = transaction.objectStore(DEVICE_SIGNING_KEY_STORE);
    store.put({
      id: DEVICE_SIGNING_KEY_RECORD_ID,
      ...value,
    } satisfies PersistedDeviceSigningKey);

    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => {
      db.close();
      resolve();
    };
    transaction.onabort = () => {
      db.close();
      resolve();
    };
  });
}

async function createDeviceSigningKey(): Promise<DeviceSigningKey> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    true,
    ['sign', 'verify'],
  );

  const [publicKeyRaw, privateKeyJwk] = await Promise.all([
    crypto.subtle.exportKey('spki', keyPair.publicKey),
    crypto.subtle.exportKey('jwk', keyPair.privateKey),
  ]);

  const publicKeySpki = toBase64(new Uint8Array(publicKeyRaw));
  const privateKey = await importPrivateKey(privateKeyJwk);
  const keyId = await buildKeyId(publicKeySpki);
  return {
    version: DEVICE_SIGNING_KEY_VERSION,
    algorithm: DEVICE_KEY_ALGORITHM,
    keyId,
    createdAt: Date.now(),
    publicKeySpki,
    privateKey,
  };
}

async function migrateLegacyDeviceSigningKey(): Promise<DeviceSigningKey | null> {
  const legacy = readLegacyStoredDeviceSigningKey();
  if (!legacy) return null;

  const privateKey = await importPrivateKey(legacy.privateKeyJwk);
  const migrated = {
    version: DEVICE_SIGNING_KEY_VERSION,
    algorithm: DEVICE_KEY_ALGORITHM,
    keyId: legacy.keyId,
    createdAt: legacy.createdAt,
    publicKeySpki: legacy.publicKeySpki,
    privateKey,
  };
  await savePersistedDeviceSigningKey(migrated);
  deleteLegacyStoredDeviceSigningKey();
  return migrated;
}

let deviceSigningKeyPromise: Promise<DeviceSigningKey> | null = null;

async function loadOrCreateDeviceSigningKey(): Promise<DeviceSigningKey> {
  const existing = await readPersistedDeviceSigningKey();
  if (existing) {
    deleteLegacyStoredDeviceSigningKey();
    return existing;
  }

  const migrated = await migrateLegacyDeviceSigningKey();
  if (migrated) return migrated;

  const created = await createDeviceSigningKey();
  await savePersistedDeviceSigningKey(created);
  return created;
}

async function getOrCreateDeviceSigningKey(): Promise<DeviceSigningKey> {
  if (!deviceSigningKeyPromise) {
    deviceSigningKeyPromise = loadOrCreateDeviceSigningKey();
  }
  return deviceSigningKeyPromise;
}

function normalizeAssertionMethod(value: unknown): string {
  const method = String(value || 'GET').trim().toUpperCase();
  if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
    return method;
  }
  return '';
}

function normalizePathFromUrl(value: unknown): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw, typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
    const normalized = parsed.pathname.replace(/\/{2,}/g, '/');
    if (normalized.length > 1 && normalized.endsWith('/')) {
      return normalized.slice(0, -1);
    }
    return normalized;
  } catch {
    return '';
  }
}

function isDeviceAssertionProtectedPath(pathname: string): boolean {
  return pathname.startsWith('/api/devices/') && pathname !== DEVICE_ASSERTION_CHALLENGE_PATH;
}

async function requestChallenge(method: string, path: string): Promise<DeviceAssertionChallengeResponse> {
  const config: DeviceAssertionRequestConfig = {
    withCredentials: true,
    timeout: 10_000,
    _skipDeviceAssertion: true,
  };
  const response = await axios.post(
    apiUrl(DEVICE_ASSERTION_CHALLENGE_PATH),
    { method, path },
    config,
  );
  const payload = (response.data || {}) as Partial<DeviceAssertionChallengeResponse>;
  const challengeId = String(payload.challengeId || '').trim();
  const challenge = String(payload.challenge || '').trim();
  if (!challengeId || !challenge) {
    throw new Error('Invalid device assertion challenge response.');
  }
  return {
    challengeId,
    challenge,
    method: String(payload.method || method).trim().toUpperCase(),
    path: String(payload.path || path).trim(),
    algorithm: String(payload.algorithm || DEVICE_KEY_ALGORITHM).trim().toLowerCase(),
    expiresAt: String(payload.expiresAt || ''),
  };
}

async function signChallenge(challenge: string, privateKey: CryptoKey): Promise<string> {
  const signature = await crypto.subtle.sign(
    {
      name: 'ECDSA',
      hash: 'SHA-256',
    },
    privateKey,
    new TextEncoder().encode(challenge),
  );
  return toBase64(new Uint8Array(signature));
}

export async function getDeviceKeyRegistrationPayload(): Promise<DeviceKeyRegistrationPayload | null> {
  if (typeof window === 'undefined' || !globalThis.crypto?.subtle) {
    return null;
  }
  const deviceSigningKey = await getOrCreateDeviceSigningKey();
  return {
    devicePublicKey: deviceSigningKey.publicKeySpki,
    devicePublicKeyId: deviceSigningKey.keyId,
    devicePublicKeyAlgorithm: deviceSigningKey.algorithm,
  };
}

export async function buildSignedDeviceAssertionHeaders(params: {
  method?: unknown;
  url?: unknown;
}): Promise<Record<string, string> | null> {
  if (typeof window === 'undefined' || !globalThis.crypto?.subtle) {
    return null;
  }
  const method = normalizeAssertionMethod(params.method);
  const path = normalizePathFromUrl(params.url);
  if (!method || !path || !isDeviceAssertionProtectedPath(path)) {
    return null;
  }

  const keyMaterial = await getOrCreateDeviceSigningKey();
  const challenge = await requestChallenge(method, path);
  const signature = await signChallenge(challenge.challenge, keyMaterial.privateKey);
  return {
    'X-Device-Assertion-Challenge-Id': challenge.challengeId,
    'X-Device-Assertion-Signature': signature,
  };
}
