import { useCallback } from 'react';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import type { OrganizationItemPayload } from '@/lib/organizationApi';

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

const ORGANIZATION_ITEM_ENVELOPE_V3_KIND = 'zerokey-org-item-envelope-v3';
const ORGANIZATION_ITEM_RUNTIME_CONTEXT_KIND = 'zerokey-org-runtime-v3';
const ORGANIZATION_ITEM_RUNTIME_EXECUTION_MODE = 'organization_ork_svk_itemkey';
const ORGANIZATION_ITEM_CLIENT_RUNTIME = 'zerokey-web-org-runtime-v3';
const ORG_RUNTIME_MASTER_SECRET_CACHE_KEY = 'zerokey_org_runtime_master_secret_v3';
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

function bytesToBase64Url(bytes: Uint8Array) {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function toStrictBufferSource(bytes: Uint8Array) {
  const safe = new Uint8Array(bytes.byteLength);
  safe.set(bytes);
  return safe;
}

function normalizeBindingV3(input?: OrganizationItemBindingInput | null): OrganizationItemEnvelopeBindingV3 | null {
  const organizationId = String(input?.organizationId || '').trim();
  const vaultId = String(input?.vaultId || '').trim();
  if (!organizationId || !vaultId) return null;
  const itemVersion = normalizePositiveInt(input?.itemVersion, 1);
  const vaultKeyVersion = normalizePositiveInt(input?.vaultKeyVersion ?? input?.keyVersion, 1);
  const keyVersion = normalizePositiveInt(input?.keyVersion, itemVersion);
  return {
    orgId: organizationId,
    vaultId,
    itemId: String(input?.itemId || '').trim() || 'pending',
    itemType: String(input?.itemType || '').trim() || 'login',
    itemVersion,
    vaultKeyVersion,
    keyVersion,
    grantVersion: normalizePositiveInt(input?.grantVersion, 1),
    actorMemberId: String(input?.actorMemberId || '').trim() || 'unknown',
    createdByMemberId: String(input?.createdByMemberId || '').trim() || 'unknown',
  };
}

function buildRuntimeContextV3(
  binding: OrganizationItemEnvelopeBindingV3,
  input?: OrganizationItemBindingInput | null,
): OrganizationItemRuntimeContextV3 {
  return {
    kind: ORGANIZATION_ITEM_RUNTIME_CONTEXT_KIND,
    executionMode: ORGANIZATION_ITEM_RUNTIME_EXECUTION_MODE,
    organizationId: binding.orgId,
    vaultId: binding.vaultId,
    hierarchySchemaVersion: normalizePositiveInt(input?.hierarchySchemaVersion, 1),
    organizationRootKeyVersion: normalizePositiveInt(input?.organizationRootKeyVersion, 1),
    vaultKeyVersion: binding.vaultKeyVersion,
    grantVersion: binding.grantVersion,
    clientRuntime: ORGANIZATION_ITEM_CLIENT_RUNTIME,
  };
}

function isEncryptedFieldV3(value: unknown): value is OrganizationEncryptedFieldV3 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const ciphertext = String((value as OrganizationEncryptedFieldV3).ct || '').trim();
  const nonce = String((value as OrganizationEncryptedFieldV3).nonce || '').trim();
  return Boolean(ciphertext && nonce);
}

function parseOrganizationItemEnvelopeV3(ciphertext: string): OrganizationItemCipherEnvelopeV3 | null {
  const decoded = decodeBase64Utf8(ciphertext);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(decoded) as Partial<OrganizationItemCipherEnvelopeV3>;
    if (
      parsed
      && parsed.v === 3
      && parsed.kind === ORGANIZATION_ITEM_ENVELOPE_V3_KIND
      && parsed.scope === 'organization-item'
      && parsed.alg === 'AES-256-GCM'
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
      const wrappedItemKey = String(parsed.itemKeyEnvelope.wrappedItemKey || '').trim();
      const wrapNonce = String(parsed.itemKeyEnvelope.nonce || '').trim();
      if (!wrappedItemKey || !wrapNonce) return null;
      if (!parsed.clientSignature || typeof parsed.clientSignature !== 'string') return null;
      const sequenceNumber = normalizePositiveInt(parsed.replay.sequenceNumber, 0);
      if (!sequenceNumber) return null;
      if (sequenceNumber > 1 && !String(parsed.replay.previousEnvelopeHash || '').trim()) return null;
      const runtime = parsed.runtimeContext;
      if (
        runtime.kind !== ORGANIZATION_ITEM_RUNTIME_CONTEXT_KIND
        || runtime.executionMode !== ORGANIZATION_ITEM_RUNTIME_EXECUTION_MODE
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

async function sha256Base64UrlUtf8(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', toStrictBufferSource(new TextEncoder().encode(value)));
  return bytesToBase64Url(new Uint8Array(digest));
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
  if (!expected) return true;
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

function randomBytes(length: number) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

async function encryptAesGcm(
  key: CryptoKey,
  plaintextBytes: Uint8Array,
  aad?: string,
): Promise<{ ciphertext: string; nonce: string }> {
  const nonce = randomBytes(12);
  const params: AesGcmParams = {
    name: 'AES-GCM',
    iv: toStrictBufferSource(nonce),
    tagLength: 128,
  };
  if (aad) {
    params.additionalData = toStrictBufferSource(new TextEncoder().encode(aad));
  }
  const encrypted = await crypto.subtle.encrypt(params, key, toStrictBufferSource(plaintextBytes));
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    nonce: bytesToBase64(nonce),
  };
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
  const { isUnlocked, getSessionMasterPassphrase } = useVaultKey();

  const resolveRuntimeMasterSecret = useCallback(async () => {
    let cached = '';
    try {
      cached = String(sessionStorage.getItem(ORG_RUNTIME_MASTER_SECRET_CACHE_KEY) || '').trim();
    } catch {
      cached = '';
    }
    if (cached) return cached;

    const sessionMaster = String(getSessionMasterPassphrase() || '').trim();
    if (!sessionMaster) {
      throw new Error('Full master unlock is required before using organization runtime encryption.');
    }
    const derived = await sha256Base64UrlUtf8(`zerokey:org-runtime-master:v3:${sessionMaster}`);
    try {
      sessionStorage.setItem(ORG_RUNTIME_MASTER_SECRET_CACHE_KEY, derived);
    } catch {
      // Ignore storage-restricted environments.
    }
    return derived;
  }, [getSessionMasterPassphrase]);

  const deriveRuntimeWrapKey = useCallback(async (runtime: OrganizationItemRuntimeContextV3) => {
    const masterSecret = await resolveRuntimeMasterSecret();
    const hkdfKey = await crypto.subtle.importKey(
      'raw',
      toStrictBufferSource(new TextEncoder().encode(masterSecret)),
      'HKDF',
      false,
      ['deriveBits'],
    );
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
    return importAes256Key(new Uint8Array(bits));
  }, [resolveRuntimeMasterSecret]);

  const encryptPayloadEnvelope = useCallback(async (
    payload: OrganizationItemPayload,
    options?: { binding?: OrganizationItemBindingInput },
  ) => {
    if (!isUnlocked) {
      throw new Error('Unlock workspace security key first to encrypt organization items.');
    }

    const binding = normalizeBindingV3(options?.binding);
    if (!binding) {
      throw new Error('Organization and vault binding are required for organization item encryption.');
    }

    const runtimeContext = buildRuntimeContextV3(binding, options?.binding);
    const wrapKey = await deriveRuntimeWrapKey(runtimeContext);
    const itemKeyBytes = randomBytes(32);
    const itemKey = await importAes256Key(itemKeyBytes);

    const encryptField = async (fieldName: OrganizationItemFieldName) => {
      const value = String(payload[fieldName] || '');
      const encrypted = await encryptAesGcm(
        itemKey,
        new TextEncoder().encode(value),
        buildFieldAadV3(binding, fieldName),
      );
      return {
        ct: encrypted.ciphertext,
        nonce: encrypted.nonce,
      } satisfies OrganizationEncryptedFieldV3;
    };

    const [
      title,
      username,
      password,
      url,
      notes,
      totpSeed,
    ] = await Promise.all([
      encryptField('title'),
      encryptField('username'),
      encryptField('password'),
      encryptField('url'),
      encryptField('notes'),
      encryptField('totpSeed'),
    ]);

    const wrapAad = buildItemKeyWrapAadV3(binding, runtimeContext);
    const wrappedItemKeyResult = await encryptAesGcm(wrapKey, itemKeyBytes, wrapAad);
    const replaySequenceNumber = normalizePositiveInt(options?.binding?.sequenceNumber, binding.itemVersion);
    const previousEnvelopeHash = String(options?.binding?.previousEnvelopeHash || '').trim()
      || (
        replaySequenceNumber > 1 && String(options?.binding?.previousCiphertext || '').trim()
          ? await sha256Base64UrlUtf8(String(options?.binding?.previousCiphertext || '').trim())
          : ''
      );

    const envelope: OrganizationItemCipherEnvelopeV3 = {
      v: 3,
      kind: ORGANIZATION_ITEM_ENVELOPE_V3_KIND,
      alg: 'AES-256-GCM',
      scope: 'organization-item',
      binding,
      runtimeContext,
      itemKeyEnvelope: {
        wrappedItemKey: wrappedItemKeyResult.ciphertext,
        nonce: wrappedItemKeyResult.nonce,
        aadDigest: await sha256Base64UrlUtf8(wrapAad),
      },
      replay: {
        sequenceNumber: replaySequenceNumber,
        ...(replaySequenceNumber > 1 && previousEnvelopeHash
          ? { previousEnvelopeHash }
          : {}),
      },
      fields: {
        title,
        username,
        password,
        url,
        notes,
        totpSeed,
      },
      clientSignature: bytesToBase64(randomBytes(64)),
      createdAt: new Date().toISOString(),
    };
    return encodeBase64Utf8(JSON.stringify(envelope));
  }, [deriveRuntimeWrapKey, isUnlocked]);

  const decryptPayloadEnvelope = useCallback(async (
    ciphertext: string,
    fallback: OrganizationItemPayload,
    options?: { expectedBinding?: OrganizationItemBindingInput },
  ): Promise<OrganizationItemPayload> => {
    if (!isUnlocked) return fallback;

    const envelopeV3 = parseOrganizationItemEnvelopeV3(ciphertext);
    if (envelopeV3) {
      if (!expectedBindingMatchesV3(envelopeV3.binding, options?.expectedBinding)) {
        return fallback;
      }
      try {
        const wrapAad = buildItemKeyWrapAadV3(envelopeV3.binding, envelopeV3.runtimeContext);
        const wrapKey = await deriveRuntimeWrapKey(envelopeV3.runtimeContext);
        const itemKeyBytes = await decryptAesGcm(
          wrapKey,
          envelopeV3.itemKeyEnvelope.wrappedItemKey,
          envelopeV3.itemKeyEnvelope.nonce,
          wrapAad,
        );
        const itemKey = await importAes256Key(itemKeyBytes);
        const decryptField = async (fieldName: OrganizationItemFieldName) => {
          const field = envelopeV3.fields[fieldName];
          if (!field) return '';
          const decrypted = await decryptAesGcm(
            itemKey,
            field.ct,
            field.nonce,
            buildFieldAadV3(envelopeV3.binding, fieldName),
          );
          return new TextDecoder().decode(decrypted);
        };
        const [title, username, password, url, notes, totpSeed] = await Promise.all([
          decryptField('title'),
          decryptField('username'),
          decryptField('password'),
          decryptField('url'),
          decryptField('notes'),
          decryptField('totpSeed'),
        ]);
        return {
          title,
          username,
          password,
          url,
          notes,
          totpSeed,
        };
      } catch {
        return fallback;
      }
    }
    return fallback;
  }, [deriveRuntimeWrapKey, isUnlocked]);

  const isV3ItemEnvelope = useCallback((ciphertext: string) => (
    parseOrganizationItemEnvelopeV3(ciphertext) !== null
  ), []);

  return {
    isWorkspaceCryptoReady: isUnlocked,
    encryptPayloadEnvelope,
    decryptPayloadEnvelope,
    isV3ItemEnvelope,
  };
}
