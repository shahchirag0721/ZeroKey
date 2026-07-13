export type RecipientShareCipherPayload = {
  shareMode: 'recipient_key';
  shareCryptoVersion: 1;
  encryptedPayload: string;
  payloadNonce: string;
  sealedShareKey: string;
  sealedShareKeyNonce: string;
  recipientPublicKey: string;
  senderEphemeralPublicKey: string;
};

export type RecipientShareKeyPair = {
  algorithm: 'ECDH-P256';
  publicKey: string;
  privateKey: string;
};

const TEXT_ENCODER = new TextEncoder();
const SHARE_PAYLOAD_AAD = TEXT_ENCODER.encode('zerokey:v2:share-payload:v1');
const SHARE_WRAP_INFO = TEXT_ENCODER.encode('zerokey:v2:domain:sharing');
const SHARE_WRAP_SALT_LABEL = TEXT_ENCODER.encode('zerokey:v2:sharing-wrap-salt');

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

function buildShareEnvelopeAad(recipientPublicKey: string, senderEphemeralPublicKey: string): Uint8Array {
  return TEXT_ENCODER.encode(
    `zerokey:v2:share-envelope:v1|recipient=${recipientPublicKey}|sender=${senderEphemeralPublicKey}`,
  );
}

function normalizeBase64Url(value: string): string {
  const trimmed = String(value || '').trim();
  if (!/^[A-Za-z0-9_-]{16,4096}$/.test(trimmed)) {
    throw new Error('Invalid key format. Expected base64url string.');
  }
  return trimmed;
}

async function importAesKey(rawBytes: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawBytes),
    { name: 'AES-GCM' },
    false,
    usage,
  );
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

async function deriveWrapKey(input: {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  recipientPublicKey: string;
  senderEphemeralPublicKey: string;
}): Promise<CryptoKey> {
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: input.publicKey },
    input.privateKey,
    256,
  );
  const recipientKeyBytes = base64UrlToBytes(input.recipientPublicKey);
  const senderKeyBytes = base64UrlToBytes(input.senderEphemeralPublicKey);
  const saltMaterial = concatBytes([
    SHARE_WRAP_SALT_LABEL,
    recipientKeyBytes,
    senderKeyBytes,
  ]);
  const saltDigest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(saltMaterial)));
  return deriveHkdfAesKey(new Uint8Array(sharedBits), saltDigest, SHARE_WRAP_INFO);
}

async function encryptPayloadWithShareKey(payload: unknown, shareKeyBytes: Uint8Array): Promise<{
  encryptedPayload: string;
  payloadNonce: string;
}> {
  const payloadIv = crypto.getRandomValues(new Uint8Array(12));
  const payloadKey = await importAesKey(shareKeyBytes, ['encrypt']);
  const plain = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: payloadIv,
      additionalData: toArrayBuffer(SHARE_PAYLOAD_AAD),
    },
    payloadKey,
    toArrayBuffer(plain),
  );

  return {
    encryptedPayload: bytesToBase64(new Uint8Array(cipherBuffer)),
    payloadNonce: bytesToBase64(payloadIv),
  };
}

export async function generateRecipientShareKeyPair(): Promise<RecipientShareKeyPair> {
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

export async function encryptSharePayloadForRecipient(
  payload: unknown,
  recipientPublicKeyInput: string,
): Promise<RecipientShareCipherPayload> {
  const recipientPublicKey = normalizeBase64Url(recipientPublicKeyInput);
  const recipientPublicCryptoKey = await importEcdhPublicKey(recipientPublicKey);
  const senderEphemeralPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );

  const shareKeyBytes = crypto.getRandomValues(new Uint8Array(32));
  const encryptedPayload = await encryptPayloadWithShareKey(payload, shareKeyBytes);
  const senderEphemeralPublicRaw = await crypto.subtle.exportKey('spki', senderEphemeralPair.publicKey);
  const senderEphemeralPublicKey = bytesToBase64Url(new Uint8Array(senderEphemeralPublicRaw));

  const wrapKey = await deriveWrapKey({
    privateKey: senderEphemeralPair.privateKey,
    publicKey: recipientPublicCryptoKey,
    recipientPublicKey,
    senderEphemeralPublicKey,
  });
  const wrapNonce = crypto.getRandomValues(new Uint8Array(12));
  const envelopeAad = buildShareEnvelopeAad(recipientPublicKey, senderEphemeralPublicKey);
  const sealedShareKeyBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: wrapNonce,
      additionalData: toArrayBuffer(envelopeAad),
    },
    wrapKey,
    toArrayBuffer(shareKeyBytes),
  );

  return {
    shareMode: 'recipient_key',
    shareCryptoVersion: 1,
    encryptedPayload: encryptedPayload.encryptedPayload,
    payloadNonce: encryptedPayload.payloadNonce,
    sealedShareKey: bytesToBase64(new Uint8Array(sealedShareKeyBuffer)),
    sealedShareKeyNonce: bytesToBase64(wrapNonce),
    recipientPublicKey,
    senderEphemeralPublicKey,
  };
}

async function decryptPayloadWithShareKey<T = unknown>(
  encryptedPayload: string,
  payloadNonce: string,
  shareKey: string,
): Promise<T> {
  const keyBytes = base64UrlToBytes(shareKey);
  const iv = base64ToBytes(payloadNonce);
  const cipherBytes = base64ToBytes(encryptedPayload);
  const key = await importAesKey(keyBytes, ['decrypt']);

  const plainBuffer = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(SHARE_PAYLOAD_AAD),
    },
    key,
    toArrayBuffer(cipherBytes),
  );
  const plainText = new TextDecoder().decode(new Uint8Array(plainBuffer));
  return JSON.parse(plainText) as T;
}

export async function decryptSharePayloadWithRecipientKey<T = unknown>(input: {
  encryptedPayload: string;
  payloadNonce: string;
  sealedShareKey: string;
  sealedShareKeyNonce: string;
  recipientPublicKey: string;
  senderEphemeralPublicKey: string;
  recipientPrivateKey: string;
}): Promise<T> {
  const recipientPrivateKey = await importEcdhPrivateKey(input.recipientPrivateKey);
  const recipientPublicKey = normalizeBase64Url(input.recipientPublicKey);
  const senderEphemeralPublicKeyValue = normalizeBase64Url(input.senderEphemeralPublicKey);
  const senderEphemeralPublicKey = await importEcdhPublicKey(input.senderEphemeralPublicKey);
  const wrapKey = await deriveWrapKey({
    privateKey: recipientPrivateKey,
    publicKey: senderEphemeralPublicKey,
    recipientPublicKey,
    senderEphemeralPublicKey: senderEphemeralPublicKeyValue,
  });

  const sealedShareKeyBytes = base64ToBytes(input.sealedShareKey);
  const sealedShareKeyNonce = base64ToBytes(input.sealedShareKeyNonce);
  const envelopeAad = buildShareEnvelopeAad(recipientPublicKey, senderEphemeralPublicKeyValue);
  const shareKeyRaw = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(sealedShareKeyNonce),
      additionalData: toArrayBuffer(envelopeAad),
    },
    wrapKey,
    toArrayBuffer(sealedShareKeyBytes),
  );

  const shareKey = bytesToBase64Url(new Uint8Array(shareKeyRaw));
  return decryptPayloadWithShareKey<T>(input.encryptedPayload, input.payloadNonce, shareKey);
}
