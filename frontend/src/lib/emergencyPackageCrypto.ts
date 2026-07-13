export type EmergencyRecipientKeyPair = {
  algorithm: 'ECDH-P256';
  publicKey: string;
  privateKey: string;
};

export type EncryptedEmergencyPackage = {
  packageVersion: number;
  emergencyPackageCiphertext: string;
  emergencyPackageNonce: string;
  ownerEphemeralPublicKey: string;
  granteePublicKey: string;
};

const TEXT_ENCODER = new TextEncoder();
const EMERGENCY_PACKAGE_INFO = TEXT_ENCODER.encode('zerokey:v2:domain:metadata');
const EMERGENCY_PACKAGE_SALT_LABEL = TEXT_ENCODER.encode('zerokey:v2:emergency-package-salt');

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const padding = normalized.length % 4 === 0
    ? ''
    : '='.repeat(4 - (normalized.length % 4));
  return base64ToBytes(`${normalized}${padding}`);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const output = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(output).set(bytes);
  return output;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const totalLength = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const output = new Uint8Array(totalLength);
  let offset = 0;
  parts.forEach((part) => {
    output.set(part, offset);
    offset += part.byteLength;
  });
  return output;
}

function normalizeBase64Url(value: string): string {
  const trimmed = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{16,4096}$/.test(trimmed)) {
    throw new Error('Invalid key format. Expected base64url string.');
  }
  return trimmed;
}

async function importEcdhPublicKey(spkiBase64Url: string): Promise<CryptoKey> {
  const publicKeyBytes = base64UrlToBytes(normalizeBase64Url(spkiBase64Url));
  return crypto.subtle.importKey(
    'spki',
    toArrayBuffer(publicKeyBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
}

async function importEcdhPrivateKey(pkcs8Base64Url: string): Promise<CryptoKey> {
  const privateKeyBytes = base64UrlToBytes(normalizeBase64Url(pkcs8Base64Url));
  return crypto.subtle.importKey(
    'pkcs8',
    toArrayBuffer(privateKeyBytes),
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
}

async function deriveHkdfAesKey(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array): Promise<CryptoKey> {
  const hkdfInputKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(ikm),
    'HKDF',
    false,
    ['deriveKey'],
  );

  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: toArrayBuffer(info),
    },
    hkdfInputKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function buildPackageAad(ownerEphemeralPublicKey: string, granteePublicKey: string, packageVersion: number): Uint8Array {
  return TEXT_ENCODER.encode(
    `zerokey:v2:emergency-package:v${packageVersion}|owner=${ownerEphemeralPublicKey}|grantee=${granteePublicKey}`,
  );
}

async function derivePackageKey(input: {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  ownerEphemeralPublicKey: string;
  granteePublicKey: string;
}): Promise<CryptoKey> {
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: input.publicKey },
    input.privateKey,
    256,
  );
  const ownerPublicBytes = base64UrlToBytes(input.ownerEphemeralPublicKey);
  const granteePublicBytes = base64UrlToBytes(input.granteePublicKey);
  const saltMaterial = concatBytes([
    EMERGENCY_PACKAGE_SALT_LABEL,
    ownerPublicBytes,
    granteePublicBytes,
  ]);
  const saltDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(saltMaterial)));
  return deriveHkdfAesKey(new Uint8Array(sharedBits), saltDigest, EMERGENCY_PACKAGE_INFO);
}

export async function generateEmergencyRecipientKeyPair(): Promise<EmergencyRecipientKeyPair> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
  const publicKeyRaw = await crypto.subtle.exportKey('spki', pair.publicKey);
  const privateKeyRaw = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  return {
    algorithm: 'ECDH-P256',
    publicKey: bytesToBase64Url(new Uint8Array(publicKeyRaw)),
    privateKey: bytesToBase64Url(new Uint8Array(privateKeyRaw)),
  };
}

export async function encryptEmergencyPackageForGrantee(
  payload: unknown,
  granteePublicKeyInput: string,
): Promise<EncryptedEmergencyPackage> {
  const granteePublicKey = normalizeBase64Url(granteePublicKeyInput);
  const granteePublicCryptoKey = await importEcdhPublicKey(granteePublicKey);
  const ownerEphemeralPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );

  const ownerEphemeralPublicRaw = await crypto.subtle.exportKey('spki', ownerEphemeralPair.publicKey);
  const ownerEphemeralPublicKey = bytesToBase64Url(new Uint8Array(ownerEphemeralPublicRaw));

  const packageKey = await derivePackageKey({
    privateKey: ownerEphemeralPair.privateKey,
    publicKey: granteePublicCryptoKey,
    ownerEphemeralPublicKey,
    granteePublicKey,
  });
  const packageNonce = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const packageVersion = 1;
  const aad = buildPackageAad(ownerEphemeralPublicKey, granteePublicKey, packageVersion);
  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(packageNonce),
      additionalData: toArrayBuffer(aad),
    },
    packageKey,
    toArrayBuffer(plain),
  );

  return {
    packageVersion,
    emergencyPackageCiphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
    emergencyPackageNonce: bytesToBase64(packageNonce),
    ownerEphemeralPublicKey,
    granteePublicKey,
  };
}

export async function decryptEmergencyPackageWithPrivateKey<T = unknown>(input: {
  packageVersion?: number;
  emergencyPackageCiphertext: string;
  emergencyPackageNonce: string;
  ownerEphemeralPublicKey: string;
  granteePublicKey: string;
  granteePrivateKey: string;
}): Promise<T> {
  const granteePrivateKey = await importEcdhPrivateKey(input.granteePrivateKey);
  const ownerEphemeralPublicKeyValue = normalizeBase64Url(input.ownerEphemeralPublicKey);
  const granteePublicKeyValue = normalizeBase64Url(input.granteePublicKey);
  const ownerEphemeralPublicKey = await importEcdhPublicKey(ownerEphemeralPublicKeyValue);
  const packageKey = await derivePackageKey({
    privateKey: granteePrivateKey,
    publicKey: ownerEphemeralPublicKey,
    ownerEphemeralPublicKey: ownerEphemeralPublicKeyValue,
    granteePublicKey: granteePublicKeyValue,
  });

  const cipherBytes = base64ToBytes(input.emergencyPackageCiphertext);
  const nonce = base64ToBytes(input.emergencyPackageNonce);
  const packageVersion = Number.isFinite(Number(input.packageVersion)) && Number(input.packageVersion) > 0
    ? Number(input.packageVersion)
    : 1;
  const aad = buildPackageAad(ownerEphemeralPublicKeyValue, granteePublicKeyValue, packageVersion);
  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(nonce),
      additionalData: toArrayBuffer(aad),
    },
    packageKey,
    toArrayBuffer(cipherBytes),
  );

  const plainText = new TextDecoder().decode(new Uint8Array(plainBuffer));
  return JSON.parse(plainText) as T;
}
