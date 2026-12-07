import {
  ORGANIZATION_SIGNATURE_DOMAINS, organizationSigningText, stableCanonicalize as canonicalize,
} from '../../../backend/org/v3/organizationSignatureContract.mjs';
import { ORGANIZATION_ENVELOPE_V3 as policy, hasOrganizationRuntimeProfile } from '../../../backend/org/v3/organizationEnvelopePolicy.mjs';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });
const GRANT_WRAP_FORMAT = policy.grantWrapFormat;

export type OrganizationPrivateKeys = {
  signingPrivateKey: CryptoKey;
  encryptionPrivateKey: CryptoKey;
  signingPublicKey: string;
  encryptionPublicKey: string;
};

export type SerializedOrganizationPrivateKeys = Record<keyof OrganizationPrivateKeys, string>;

type GrantPermissions = { canRead: boolean; canWrite: boolean; canManage: boolean; canExport: boolean };

export type OrganizationGrantBinding = {
  organizationId: string;
  vaultId: string;
  memberId: string;
  vaultKeyVersion: number;
  grantVersion: number;
};

type SecureGrant = {
  v: 3;
  kind: 'zerokey-org-vault-grant-v3';
  scope: 'organization-vault-grant';
  alg: 'AES-256-GCM';
  keyWrapFormat: typeof GRANT_WRAP_FORMAT;
  orgId: string;
  vaultId: string;
  memberId: string;
  vaultKeyVersion: number;
  grantVersion: number;
  permissions: GrantPermissions;
  recipientKeyFingerprint: string;
  runtimeContext: {
    kind: 'zerokey-org-runtime-v3';
    executionMode: 'organization_ork_svk_itemkey';
    organizationId: string;
    vaultId: string;
    hierarchySchemaVersion: number;
    organizationRootKeyVersion: number;
    vaultKeyVersion: number;
    grantVersion: number;
    issuerMemberId: string;
  };
  wrappedSharedVaultKey: string;
  aadDigest: string;
  issuerSignature: string;
};

export function encodeOrganizationBytes(bytes: Uint8Array): string {
  let raw = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    raw += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(raw);
}

export function decodeOrganizationBytes(value: string): Uint8Array<ArrayBuffer> {
  const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
  if (encodeOrganizationBytes(bytes) !== value) throw new Error('Expected canonical base64 organization key material.');
  return bytes;
}

function toBufferSource(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  return new Uint8Array(bytes);
}

function encodeJson(value: unknown): string {
  return encodeOrganizationBytes(textEncoder.encode(JSON.stringify(value)));
}

function decodeJson(value: string): unknown {
  return JSON.parse(textDecoder.decode(decodeOrganizationBytes(value))) as unknown;
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return Boolean(input && typeof input === 'object' && !Array.isArray(input));
}

export async function fingerprintOrganizationKey(publicKey: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(publicKey));
  return encodeOrganizationBytes(new Uint8Array(digest)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signRecord(domain: Parameters<typeof organizationSigningText>[0], value: unknown, privateKey: CryptoKey): Promise<string> {
  const message = textEncoder.encode(organizationSigningText(domain, value));
  const signature = await crypto.subtle.sign('Ed25519', privateKey, message);
  return encodeOrganizationBytes(new Uint8Array(signature));
}

export function signOrganizationItemEnvelope(envelope: object, signingKey: CryptoKey): Promise<string> {
  return signRecord(ORGANIZATION_SIGNATURE_DOMAINS.item, envelope, signingKey);
}

export function signOrganizationKeyRegistration(input: {
  organizationId: string;
  memberId: string;
  keyPurpose: 'signing' | 'encryption';
  publicKey: string;
  previousFingerprint: string;
}, signingKey: CryptoKey): Promise<string> {
  return signRecord(ORGANIZATION_SIGNATURE_DOMAINS.memberKey, input, signingKey);
}

export async function generateOrganizationPrivateKeys(): Promise<SerializedOrganizationPrivateKeys> {
  const [signing, encryption] = await Promise.all([
    crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']) as Promise<CryptoKeyPair>,
    crypto.subtle.generateKey({ name: 'X25519' }, true, ['deriveBits']) as Promise<CryptoKeyPair>,
  ]);
  const [signingPrivateKey, signingPublicKey, encryptionPrivateKey, encryptionPublicKey] = await Promise.all([
    crypto.subtle.exportKey('pkcs8', signing.privateKey),
    crypto.subtle.exportKey('spki', signing.publicKey),
    crypto.subtle.exportKey('pkcs8', encryption.privateKey),
    crypto.subtle.exportKey('spki', encryption.publicKey),
  ]);
  try {
    return {
      signingPrivateKey: encodeOrganizationBytes(new Uint8Array(signingPrivateKey)),
      encryptionPrivateKey: encodeOrganizationBytes(new Uint8Array(encryptionPrivateKey)),
      signingPublicKey: encodeOrganizationBytes(new Uint8Array(signingPublicKey)),
      encryptionPublicKey: encodeOrganizationBytes(new Uint8Array(encryptionPublicKey)),
    };
  } finally {
    new Uint8Array(signingPrivateKey).fill(0);
    new Uint8Array(encryptionPrivateKey).fill(0);
  }
}

export async function importOrganizationPrivateKeys(value: unknown): Promise<OrganizationPrivateKeys> {
  if (!isRecord(value) || typeof value.signingPrivateKey !== 'string' || typeof value.encryptionPrivateKey !== 'string'
      || typeof value.signingPublicKey !== 'string' || typeof value.encryptionPublicKey !== 'string') {
    throw new Error('Organization key record is invalid.');
  }
  const signing = decodeOrganizationBytes(value.signingPrivateKey);
  const encryption = decodeOrganizationBytes(value.encryptionPrivateKey);
  try {
    const [signingPrivateKey, encryptionPrivateKey] = await Promise.all([
      crypto.subtle.importKey('pkcs8', signing, { name: 'Ed25519' }, false, ['sign']),
      crypto.subtle.importKey('pkcs8', encryption, { name: 'X25519' }, false, ['deriveBits']),
    ]);
    return { signingPrivateKey, encryptionPrivateKey, signingPublicKey: value.signingPublicKey, encryptionPublicKey: value.encryptionPublicKey };
  } finally {
    signing.fill(0);
    encryption.fill(0);
  }
}

function grantAad(grant: Omit<SecureGrant, 'wrappedSharedVaultKey' | 'aadDigest' | 'issuerSignature'>): string {
  return canonicalize({
    domain: 'zerokey-org-vault-key-wrap-v1',
    organizationId: grant.orgId,
    vaultId: grant.vaultId,
    memberId: grant.memberId,
    vaultKeyVersion: grant.vaultKeyVersion,
    grantVersion: grant.grantVersion,
    runtimeContext: grant.runtimeContext,
    permissions: grant.permissions,
    recipientKeyFingerprint: grant.recipientKeyFingerprint,
  });
}

async function deriveGrantKey(privateKey: CryptoKey, publicKey: CryptoKey, salt: Uint8Array, aad: string): Promise<CryptoKey> {
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'X25519', public: publicKey }, privateKey, 256));
  try {
    const secret = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({
      name: 'HKDF', hash: 'SHA-256', salt: toBufferSource(salt), info: textEncoder.encode(aad),
    }, secret, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } finally {
    shared.fill(0);
  }
}

export async function sealOrganizationVaultGrant(input: OrganizationGrantBinding & {
  issuerMemberId: string;
  hierarchySchemaVersion: number;
  organizationRootKeyVersion: number;
  permissions: GrantPermissions;
  recipientPublicKey: string;
  signingKey: CryptoKey;
  sharedVaultKey: Uint8Array;
}): Promise<string> {
  if (input.sharedVaultKey.length !== 32) throw new Error('Organization vault keys must be 32 bytes.');
  const grant = {
    v: 3,
    kind: 'zerokey-org-vault-grant-v3',
    scope: 'organization-vault-grant',
    alg: 'AES-256-GCM',
    keyWrapFormat: GRANT_WRAP_FORMAT,
    orgId: input.organizationId,
    vaultId: input.vaultId,
    memberId: input.memberId,
    vaultKeyVersion: input.vaultKeyVersion,
    grantVersion: input.grantVersion,
    permissions: input.permissions,
    recipientKeyFingerprint: await fingerprintOrganizationKey(input.recipientPublicKey),
    runtimeContext: {
      kind: 'zerokey-org-runtime-v3',
      executionMode: 'organization_ork_svk_itemkey',
      organizationId: input.organizationId,
      vaultId: input.vaultId,
      hierarchySchemaVersion: input.hierarchySchemaVersion,
      organizationRootKeyVersion: input.organizationRootKeyVersion,
      vaultKeyVersion: input.vaultKeyVersion,
      grantVersion: input.grantVersion,
      issuerMemberId: input.issuerMemberId,
    },
  } satisfies Omit<SecureGrant, 'wrappedSharedVaultKey' | 'aadDigest' | 'issuerSignature'>;
  const [ephemeral, recipient] = await Promise.all([
    crypto.subtle.generateKey({ name: 'X25519' }, false, ['deriveBits']) as Promise<CryptoKeyPair>,
    crypto.subtle.importKey('spki', decodeOrganizationBytes(input.recipientPublicKey), { name: 'X25519' }, false, []),
  ]);
  const aad = grantAad(grant);
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveGrantKey(ephemeral.privateKey, recipient, salt, aad);
  const [ciphertext, publicKey] = await Promise.all([
    crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: textEncoder.encode(aad) }, key, toBufferSource(input.sharedVaultKey)),
    crypto.subtle.exportKey('spki', ephemeral.publicKey),
  ]);
  const unsigned = {
    ...grant,
    wrappedSharedVaultKey: encodeJson({
      ciphertext: encodeOrganizationBytes(new Uint8Array(ciphertext)),
      ephemeralPublicKey: encodeOrganizationBytes(new Uint8Array(publicKey)),
      salt: encodeOrganizationBytes(salt),
      nonce: encodeOrganizationBytes(nonce),
    }),
    aadDigest: await fingerprintOrganizationKey(aad),
  };
  return encodeJson({ ...unsigned, issuerSignature: await signRecord(ORGANIZATION_SIGNATURE_DOMAINS.grant, unsigned, input.signingKey) });
}

export async function openOrganizationVaultGrant(input: {
  grantCiphertext: string;
  binding: OrganizationGrantBinding;
  recipientKeys: OrganizationPrivateKeys;
  issuerMemberId: string;
  issuerSigningPublicKey: string;
}): Promise<Uint8Array<ArrayBuffer>> {
  if (input.grantCiphertext.length > policy.maxGrantEncodedLength) throw new Error('Organization vault grant is malformed.');
  const decoded = decodeJson(input.grantCiphertext);
  if (!isRecord(decoded) || !isRecord(decoded.runtimeContext) || !isRecord(decoded.permissions)) {
    throw new Error('Organization vault grant is malformed.');
  }
  const grant = decoded as SecureGrant;
  const expected = input.binding;
  if (grant.v !== policy.version || grant.kind !== policy.grantKind || grant.scope !== policy.grantScope
      || grant.alg !== policy.algorithm || grant.keyWrapFormat !== GRANT_WRAP_FORMAT
      || !hasOrganizationRuntimeProfile(grant.runtimeContext)
      || grant.orgId !== expected.organizationId || grant.vaultId !== expected.vaultId || grant.memberId !== expected.memberId
      || grant.vaultKeyVersion !== expected.vaultKeyVersion || grant.grantVersion !== expected.grantVersion
      || grant.runtimeContext.organizationId !== expected.organizationId || grant.runtimeContext.vaultId !== expected.vaultId
      || grant.runtimeContext.vaultKeyVersion !== expected.vaultKeyVersion || grant.runtimeContext.grantVersion !== expected.grantVersion
      || grant.runtimeContext.issuerMemberId !== input.issuerMemberId
      || !(['canRead', 'canWrite', 'canManage', 'canExport'] as const).every(key => typeof grant.permissions[key] === 'boolean')
      || (grant.permissions.canRead !== true && grant.permissions.canManage !== true)
      || grant.recipientKeyFingerprint !== await fingerprintOrganizationKey(input.recipientKeys.encryptionPublicKey)
      || typeof grant.issuerSignature !== 'string' || typeof grant.wrappedSharedVaultKey !== 'string') {
    throw new Error('A current secure organization vault grant is required.');
  }

  const { issuerSignature, ...unsigned } = grant;
  const issuerKey = await crypto.subtle.importKey('spki', decodeOrganizationBytes(input.issuerSigningPublicKey), { name: 'Ed25519' }, false, ['verify']);
  const signatureValid = await crypto.subtle.verify('Ed25519', issuerKey, decodeOrganizationBytes(issuerSignature),
    textEncoder.encode(organizationSigningText(ORGANIZATION_SIGNATURE_DOMAINS.grant, unsigned)));
  if (!signatureValid) throw new Error('Organization vault grant signature verification failed.');

  const aad = grantAad(grant);
  if (await fingerprintOrganizationKey(aad) !== grant.aadDigest) throw new Error('Organization vault grant binding verification failed.');
  const wrapped = decodeJson(grant.wrappedSharedVaultKey);
  if (!isRecord(wrapped) || typeof wrapped.ephemeralPublicKey !== 'string' || typeof wrapped.salt !== 'string'
      || typeof wrapped.nonce !== 'string' || typeof wrapped.ciphertext !== 'string') {
    throw new Error('Wrapped organization vault key is malformed.');
  }
  const salt = decodeOrganizationBytes(wrapped.salt);
  const nonce = decodeOrganizationBytes(wrapped.nonce);
  const ciphertext = decodeOrganizationBytes(wrapped.ciphertext);
  if (salt.length !== 32 || nonce.length !== 12 || ciphertext.length !== 48) {
    throw new Error('Wrapped organization vault key lengths are invalid.');
  }
  const ephemeral = await crypto.subtle.importKey('spki', decodeOrganizationBytes(wrapped.ephemeralPublicKey), { name: 'X25519' }, false, []);
  const key = await deriveGrantKey(input.recipientKeys.encryptionPrivateKey, ephemeral, salt, aad);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce, additionalData: textEncoder.encode(aad) }, key, ciphertext));
}
