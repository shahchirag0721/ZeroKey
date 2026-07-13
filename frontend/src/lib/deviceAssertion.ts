import axios from 'axios';
import type { AxiosRequestConfig } from 'axios';
import { apiUrl } from '@/lib/apiBase';

const DEVICE_SIGNING_KEY_STORAGE = 'zerokey_device_signing_key_v1';
const DEVICE_SIGNING_KEY_VERSION = 1;
const DEVICE_KEY_ALGORITHM = 'ecdsa-p256-sha256';
const DEVICE_ASSERTION_CHALLENGE_PATH = '/api/devices/assertion/challenge';

type DeviceAssertionRequestConfig = AxiosRequestConfig & {
  _skipDeviceAssertion?: boolean;
};

type StoredDeviceSigningKey = {
  version: number;
  algorithm: string;
  keyId: string;
  createdAt: number;
  publicKeySpki: string;
  privateKeyJwk: JsonWebKey;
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

function readStoredDeviceSigningKey(): StoredDeviceSigningKey | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(DEVICE_SIGNING_KEY_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredDeviceSigningKey>;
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

function saveStoredDeviceSigningKey(value: StoredDeviceSigningKey) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DEVICE_SIGNING_KEY_STORAGE, JSON.stringify(value));
  } catch {
    // Ignore storage restrictions.
  }
}

async function buildKeyId(publicKeySpki: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(fromBase64(publicKeySpki)));
  return toBase64(new Uint8Array(digest)).replace(/=+$/g, '').slice(0, 32);
}

async function createDeviceSigningKey(): Promise<StoredDeviceSigningKey> {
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
  const keyId = await buildKeyId(publicKeySpki);
  return {
    version: DEVICE_SIGNING_KEY_VERSION,
    algorithm: DEVICE_KEY_ALGORITHM,
    keyId,
    createdAt: Date.now(),
    publicKeySpki,
    privateKeyJwk,
  };
}

async function getOrCreateDeviceSigningKey(): Promise<StoredDeviceSigningKey> {
  const existing = readStoredDeviceSigningKey();
  if (existing) {
    return existing;
  }
  const created = await createDeviceSigningKey();
  saveStoredDeviceSigningKey(created);
  return created;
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

async function signChallenge(challenge: string, privateKeyJwk: JsonWebKey): Promise<string> {
  const privateKey = await importPrivateKey(privateKeyJwk);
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
  const signature = await signChallenge(challenge.challenge, keyMaterial.privateKeyJwk);
  return {
    'X-Device-Assertion-Challenge-Id': challenge.challengeId,
    'X-Device-Assertion-Signature': signature,
  };
}
