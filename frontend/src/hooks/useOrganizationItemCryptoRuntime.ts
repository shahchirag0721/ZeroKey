import { useCallback } from 'react';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import type { OrganizationItemPayload } from '@/lib/organizationApi';
import { isBoundedBase64 } from '../../../backend/lib/vaultProfileContract.mjs';
import { ORGANIZATION_ENVELOPE_V3 as policy, hasOrganizationRuntimeProfile } from '../../../backend/org/v3/organizationEnvelopePolicy.mjs';

type OrganizationEncryptedFieldV3 = {
  ct: string;
  nonce: string;
};

type OrganizationItemFieldName = keyof OrganizationItemPayload;

type OrganizationItemEnvelopeBindingV3 = {
  orgId: string;
  vaultId: string;
  itemId: string;
  itemType: string;
  itemVersion: number;
  vaultKeyVersion: number;
  keyVersion: number;
  grantVersion: number;
  actorMemberId: string;
  createdByMemberId: string;
};

type OrganizationItemRuntimeContextV3 = {
  kind: 'zerokey-org-runtime-v3';
  executionMode: 'organization_ork_svk_itemkey';
  organizationId: string;
  vaultId: string;
  hierarchySchemaVersion: number;
  organizationRootKeyVersion: number;
  vaultKeyVersion: number;
  grantVersion: number;
  clientRuntime: string;
};

type OrganizationItemKeyEnvelopeV3 = {
  wrappedItemKey: string;
  nonce: string;
  aadDigest: string;
};

type OrganizationItemReplayV3 = {
  sequenceNumber: number;
  previousEnvelopeHash?: string;
};

type OrganizationItemCipherEnvelopeV3 = {
  v: 3;
  kind: 'zerokey-org-item-envelope-v3';
  alg: 'AES-256-GCM';
  scope: 'organization-item';
  binding: OrganizationItemEnvelopeBindingV3;
  runtimeContext: OrganizationItemRuntimeContextV3;
  itemKeyEnvelope: OrganizationItemKeyEnvelopeV3;
  replay: OrganizationItemReplayV3;
  fields: {
    title: OrganizationEncryptedFieldV3;
    username: OrganizationEncryptedFieldV3;
    password: OrganizationEncryptedFieldV3;
    url: OrganizationEncryptedFieldV3;
    notes: OrganizationEncryptedFieldV3;
    totpSeed: OrganizationEncryptedFieldV3;
  };
  clientSignature: string;
  createdAt: string;
  updatedAt?: string;
};

type OrganizationItemBindingInput = Partial<{
  organizationId: string;
  vaultId: string;
  itemId: string;
  itemType: string;
  hierarchySchemaVersion: number;
  organizationRootKeyVersion: number;
  vaultKeyVersion: number;
  itemVersion: number;
  keyVersion: number;
  grantVersion: number;
  sequenceNumber: number;
  previousEnvelopeHash: string;
  previousCiphertext: string;
  actorMemberId: string;
  createdByMemberId: string;
}>;

const ORGANIZATION_ITEM_FIELD_NAMES: OrganizationItemFieldName[] = [
  'title',
  'username',
  'password',
  'url',
  'notes',
  'totpSeed',
];

function bytesToBase64(bytes: Uint8Array) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeBase64Utf8(value: string) {
  return bytesToBase64(new TextEncoder().encode(value));
}

function decodeBase64Utf8(value: string) {
  const safe = String(value || '').trim();
  if (!safe) return '';
  try {
    return new TextDecoder().decode(base64ToBytes(safe));
  } catch {
    return '';
  }
}

function normalizePositiveInt(value: unknown, fallback: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.floor(parsed);
}

function normalizeBase64(value: string) {
  return String(value || '').trim();
}

function toStrictBufferSource(bytes: Uint8Array) {
  return bytes.buffer instanceof ArrayBuffer ? bytes as Uint8Array<ArrayBuffer> : new Uint8Array(bytes);
}

function isEncryptedFieldV3(value: unknown): value is OrganizationEncryptedFieldV3 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const { ct, nonce } = value as OrganizationEncryptedFieldV3;
  return isBoundedBase64(ct, 16, Math.floor(policy.maxItemEncodedLength * 3 / 4))
    && isBoundedBase64(nonce, 12, 32);
}

function parseOrganizationItemEnvelopeV3(ciphertext: string): OrganizationItemCipherEnvelopeV3 | null {
  if (ciphertext.length > policy.maxItemEncodedLength) return null;
  const decoded = decodeBase64Utf8(ciphertext);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as Partial<OrganizationItemCipherEnvelopeV3>;
    if (
      parsed
      && parsed.v === policy.version
      && parsed.kind === policy.itemKind
      && parsed.scope === policy.itemScope
      && parsed.alg === policy.algorithm
      && parsed.fields
      && typeof parsed.fields === 'object'
      && parsed.binding
      && typeof parsed.binding === 'object'
      && parsed.runtimeContext
      && typeof parsed.runtimeContext === 'object'
      && parsed.itemKeyEnvelope
      && typeof parsed.itemKeyEnvelope === 'object'
      && parsed.replay
      && typeof parsed.replay === 'object'
    ) {
      for (const field of ORGANIZATION_ITEM_FIELD_NAMES) {
        if (!isEncryptedFieldV3(parsed.fields[field])) return null;
      }
      if (!isBoundedBase64(parsed.itemKeyEnvelope.wrappedItemKey, 48)
        || !isBoundedBase64(parsed.itemKeyEnvelope.nonce, 12, 32)) return null;
      if (!parsed.clientSignature || typeof parsed.clientSignature !== 'string') return null;
      const sequenceNumber = normalizePositiveInt(parsed.replay.sequenceNumber, 0);
      if (!sequenceNumber) return null;
      if (sequenceNumber > 1 && !String(parsed.replay.previousEnvelopeHash || '').trim()) return null;
      const runtime = parsed.runtimeContext;
      if (
        !hasOrganizationRuntimeProfile(runtime)
        || runtime.organizationId !== parsed.binding.orgId || runtime.vaultId !== parsed.binding.vaultId
        || runtime.vaultKeyVersion !== parsed.binding.vaultKeyVersion || runtime.grantVersion !== parsed.binding.grantVersion
      ) {
        return null;
      }
      return parsed as OrganizationItemCipherEnvelopeV3;
    }
  } catch {
    return null;
  }
  return null;
}

function buildFieldAadV3(binding: OrganizationItemEnvelopeBindingV3, fieldName: OrganizationItemFieldName) {
  return [
    'zerokey',
    'org-item',
    'v3',
    binding.orgId,
    binding.vaultId,
    binding.itemId,
    binding.itemType,
    fieldName,
    `itemv${binding.itemVersion}`,
    `vaultKeyv${binding.vaultKeyVersion}`,
    `keyv${binding.keyVersion}`,
    `grantv${binding.grantVersion}`,
    `actor:${binding.actorMemberId}`,
    `createdBy:${binding.createdByMemberId}`,
  ].join(':');
}

function buildItemKeyWrapAadV3(
  binding: OrganizationItemEnvelopeBindingV3,
  runtime: OrganizationItemRuntimeContextV3,
) {
  return [
    'zerokey',
    'org-item-key-wrap',
    'v3',
    binding.orgId,
    binding.vaultId,
    binding.itemId,
    `itemv${binding.itemVersion}`,
    `vaultKeyv${binding.vaultKeyVersion}`,
    `grantv${binding.grantVersion}`,
    `schema${runtime.hierarchySchemaVersion}`,
    `ork${runtime.organizationRootKeyVersion}`,
  ].join(':');
}

function expectedBindingMatchesV3(
  envelopeBinding: OrganizationItemEnvelopeBindingV3,
  expected?: OrganizationItemBindingInput,
) {
  if (!expected?.organizationId || !expected.vaultId || !expected.itemId) return false;
  const checks: Array<[keyof OrganizationItemBindingInput, string]> = [
    ['organizationId', envelopeBinding.orgId],
    ['vaultId', envelopeBinding.vaultId],
    ['itemId', envelopeBinding.itemId],
    ['itemType', envelopeBinding.itemType],
  ];
  for (const [key, envelopeValue] of checks) {
    const expectedRaw = expected[key];
    const expectedValue = String(expectedRaw || '').trim();
    if (!expectedValue) continue;
    if (expectedValue !== String(envelopeValue || '').trim()) return false;
  }
  if (typeof expected.itemVersion !== 'undefined' && Number(expected.itemVersion) > 0) {
    if (normalizePositiveInt(expected.itemVersion, 1) !== envelopeBinding.itemVersion) return false;
  }
  if (typeof expected.vaultKeyVersion !== 'undefined' && Number(expected.vaultKeyVersion) > 0) {
    if (normalizePositiveInt(expected.vaultKeyVersion, 1) !== envelopeBinding.vaultKeyVersion) return false;
  }
  if (typeof expected.grantVersion !== 'undefined' && Number(expected.grantVersion) > 0) {
    if (normalizePositiveInt(expected.grantVersion, 1) !== envelopeBinding.grantVersion) return false;
  }
  return true;
}

async function importAes256Key(rawKey: Uint8Array) {
  return crypto.subtle.importKey(
    'raw',
    toStrictBufferSource(rawKey),
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function decryptAesGcm(
  key: CryptoKey,
  ciphertext: string,
  nonce: string,
  aad?: string,
): Promise<Uint8Array> {
  const params: AesGcmParams = {
    name: 'AES-GCM',
    iv: toStrictBufferSource(base64ToBytes(normalizeBase64(nonce))),
    tagLength: 128,
  };
  if (aad) {
    params.additionalData = toStrictBufferSource(new TextEncoder().encode(aad));
  }
  const decrypted = await crypto.subtle.decrypt(
    params,
    key,
    toStrictBufferSource(base64ToBytes(normalizeBase64(ciphertext))),
  );
  return new Uint8Array(decrypted);
}

export function useOrganizationItemCryptoRuntime() {
  const { isUnlocked, withLegacyOrganizationKey } = useVaultKey();

  const deriveRuntimeWrapKey = useCallback(async (runtime: OrganizationItemRuntimeContextV3, hkdfKey: CryptoKey) => {
    const salt = toStrictBufferSource(new TextEncoder().encode(
      `zerokey:org-runtime-v3:salt:${runtime.organizationId}:${runtime.vaultId}`,
    ));
    const info = toStrictBufferSource(new TextEncoder().encode(
      [
        'zerokey',
        'org-runtime-v3',
        `schema${runtime.hierarchySchemaVersion}`,
        `ork${runtime.organizationRootKeyVersion}`,
        `vaultKey${runtime.vaultKeyVersion}`,
        `grant${runtime.grantVersion}`,
      ].join(':'),
    ));
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt,
        info,
      },
      hkdfKey,
      256,
    );
    const bytes = new Uint8Array(bits);
    try {
      return await importAes256Key(bytes);
    } finally {
      bytes.fill(0);
    }
  }, []);

  const encryptPayloadEnvelope: (
    payload: OrganizationItemPayload,
    options?: { binding?: OrganizationItemBindingInput },
  ) => Promise<string> = useCallback(async () => {
    throw new Error('Organization vault writes require a configured shared vault key and verified member grants.');
  }, []);

  const decryptPayloadEnvelope = useCallback(async (
    ciphertext: string,
    fallback: OrganizationItemPayload,
    options: { expectedBinding: OrganizationItemBindingInput; signal?: AbortSignal },
  ): Promise<OrganizationItemPayload> => {
    if (!isUnlocked || options.signal?.aborted) return fallback;

    const envelopeV3 = parseOrganizationItemEnvelopeV3(ciphertext);
    if (envelopeV3) {
      if (!expectedBindingMatchesV3(envelopeV3.binding, options.expectedBinding)) {
        return fallback;
      }
      try {
        return await withLegacyOrganizationKey(async (legacyKey, isCurrent) => {
          const check = () => {
            options.signal?.throwIfAborted();
            if (!isCurrent()) throw new Error('Vault is locked.');
          };
          check();
          const wrapKey = await deriveRuntimeWrapKey(envelopeV3.runtimeContext, legacyKey);
          check();
          const itemKeyBytes = await decryptAesGcm(
            wrapKey, envelopeV3.itemKeyEnvelope.wrappedItemKey, envelopeV3.itemKeyEnvelope.nonce,
            buildItemKeyWrapAadV3(envelopeV3.binding, envelopeV3.runtimeContext),
          );
          let itemKey: CryptoKey;
          try {
            check();
            itemKey = await importAes256Key(itemKeyBytes);
          } finally {
            itemKeyBytes.fill(0);
          }
          check();
          const entries = await Promise.all(ORGANIZATION_ITEM_FIELD_NAMES.map(async (fieldName) => {
            const field = envelopeV3.fields[fieldName];
            const decrypted = await decryptAesGcm(
              itemKey, field.ct, field.nonce, buildFieldAadV3(envelopeV3.binding, fieldName),
            );
            try {
              check();
              return [fieldName, new TextDecoder().decode(decrypted)] as const;
            } finally {
              decrypted.fill(0);
            }
          }));
          check();
          return Object.fromEntries(entries) as OrganizationItemPayload;
        });
      } catch {
        return fallback;
      }
    }
    return fallback;
  }, [deriveRuntimeWrapKey, isUnlocked, withLegacyOrganizationKey]);

  const isV3ItemEnvelope = useCallback((ciphertext: string) => (
    parseOrganizationItemEnvelopeV3(ciphertext) !== null
  ), []);

  return {
    isUnlocked,
    // Reading compatible records and writing new shared-key records have different prerequisites.
    canEncryptSharedItems: false,
    encryptPayloadEnvelope,
    decryptPayloadEnvelope,
    isV3ItemEnvelope,
  };
}
