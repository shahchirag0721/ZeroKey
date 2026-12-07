/* eslint-disable react-refresh/only-export-components */
import { withLocalVaultAttempt } from '@/lib/localVaultThrottle';
import { getAuthSessionGeneration } from '@/lib/authToken';
import { cancelBrowserArgon2Work } from '@/lib/crypto/browserArgon2';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createVaultItemCryptoContext,
  decryptSecretWithKey,
  DUAL_SECRET_KDF_ALGORITHM,
  encryptSecretWithKey,
  getStoredVaultKdfMaterial,
  hasStoredVaultKdfMaterial,
  importVaultKeyFromRawBytes,
  parsePersonalItemEnvelope,
  PERSONAL_ITEM_ENVELOPE_LEGACY,
  storeVaultKdfMaterial,
  type VaultItemEnvelope,
  type VaultKdfMaterial,
  unwrapVaultItemKeyFromEnvelope,
  unwrapVaultKeyBytesWithMaster,
} from '@/lib/vaultCrypto';
import { clearClipboardPurgeTimer, purgeTrackedClipboardImmediately } from '@/lib/clipboardSecurity';
import { isDocsPreviewEnabled } from '@/lib/docsPreview';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { watchGeneratorHistoryExpiry } from '@/lib/generatorHistory';
import { clearPwnedPasswordRuntimeCache } from '@/lib/pwnedPasswords';
import { installScopedVaultKey, runGuardedVaultOperation } from '@/lib/vaultOperationGuard';
import {
  MAX_QUICK_UNLOCK_FAILURES,
  clearQuickUnlockSessionBinding,
  clearStoredQuickUnlockPayload,
  createQuickUnlockPayload,
  getQuickUnlockFailureCount,
  getStoredQuickUnlockPayload,
  hasStoredQuickUnlockPayload,
  isQuickUnlockPayloadBoundToCurrentContext,
  isQuickUnlockPolicyError,
  isValidQuickUnlockPin,
  recordQuickUnlockFailure,
  resetQuickUnlockFailures,
  storeQuickUnlockPayload,
  unwrapVaultKeyBytesWithQuickPin,
} from '@/lib/quickUnlockPin';
import { isWebQuickUnlockAllowed } from '@/lib/quickUnlockPolicy';
import {
  onSecurityPreferencesUpdated,
  readSecurityPreferences,
  writeSecurityPreferences,
} from '@/lib/securityPreferences';

type VaultKeyContextValue = {
  isUnlocked: boolean;
  hasVaultCredentials: boolean;
  hasQuickUnlockPin: boolean;
  canQuickUnlockWithPin: boolean;
  quickUnlockNeedsFullUnlock: boolean;
  quickUnlockBlockedByHighSecurity: boolean;
  rememberVaultCredentials: (material: VaultKdfMaterial) => void;
  setupVault: (masterPassword: string, material: VaultKdfMaterial, accountKey?: string) => Promise<boolean>;
  unlock: (masterPassword: string, material?: VaultKdfMaterial, accountKey?: string, attemptAccount?: string) => Promise<boolean>;
  unlockWithPin: (pin: string) => Promise<boolean>;
  configureQuickUnlockPin: (pin: string) => Promise<boolean>;
  clearQuickUnlockPin: () => void;
  lock: (options?: { clearQuickUnlock?: boolean }) => void;
  encryptSecret: (
    value: string,
    additionalData?: string | Uint8Array | null
  ) => Promise<{ ciphertext: string; nonce: string }>;
  decryptSecret: (
    ciphertext: string,
    nonce: string,
    additionalData?: string | Uint8Array | null
  ) => Promise<string>;
  withLegacyOrganizationKey: <T>(operation: (key: CryptoKey, isCurrent: () => boolean) => Promise<T>) => Promise<T>;
  getItemEncryptor: (item?: VaultItemEnvelopeInput | null) => Promise<VaultItemEncryptor>;
  decryptItemSecret: (
    item: VaultItemEnvelopeInput | null | undefined,
    ciphertext: string,
    nonce: string,
    additionalData?: string | Uint8Array | null
  ) => Promise<string>;
};

type VaultItemEnvelopeInput = {
  wrappedItemKey?: string | null;
  itemKeyWrapNonce?: string | null;
  itemEncVersion?: number | null;
  [key: string]: unknown;
};

type VaultItemEncryptor = {
  encrypt: (
    value: string,
    additionalData?: string | Uint8Array | null
  ) => Promise<{ ciphertext: string; nonce: string }>;
  decrypt: (
    ciphertext: string,
    nonce: string,
    additionalData?: string | Uint8Array | null
  ) => Promise<string>;
  wrappedItemKey: string;
  itemKeyWrapNonce: string;
  itemEncVersion: number;
  rootGeneration: number;
};

const VaultKeyContext = createContext<VaultKeyContextValue | null>(null);

function isHighSecurityQuickUnlockProfile(material?: VaultKdfMaterial | null): boolean {
  const effective = material ?? getStoredVaultKdfMaterial();
  return effective?.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
}

function setSessionFlag(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Ignore blocked sessionStorage environments.
  }
}

function removeSessionFlag(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore blocked sessionStorage environments.
  }
}

function importLegacyOrganizationKey(masterPassword: string) {
  const encoder = new TextEncoder();
  const input = encoder.encode(`zerokey:org-runtime-master:v3:${masterPassword.trim()}`);
  return crypto.subtle.digest('SHA-256', input).then(async digest => {
    const bytes = new Uint8Array(digest);
    const encoded = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const raw = encoder.encode(encoded);
    try {
      return await crypto.subtle.importKey('raw', raw, 'HKDF', false, ['deriveBits']);
    } finally {
      raw.fill(0);
      bytes.fill(0);
    }
  }).finally(() => input.fill(0));
}

export function VaultKeyProvider({ children }: { children: ReactNode }) {
  const [docsPreviewMode] = useState(isDocsPreviewEnabled);
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const vaultKeyBytesRef = useRef<Uint8Array | null>(null);
  const vaultKeyRef = useRef<CryptoKey | null>(null);
  const rootGenerationRef = useRef<number | null>(null);
  const legacyOrganizationKeyRef = useRef<CryptoKey | null>(null);
  const unlockGeneration = useRef(0);
  const [hasCredentials, setHasCredentials] = useState<boolean>(() => hasStoredVaultKdfMaterial());
  const [hasQuickUnlockPin, setHasQuickUnlockPin] = useState<boolean>(() =>
    isWebQuickUnlockAllowed() && hasStoredQuickUnlockPayload()
  );
  const [hasFullMasterUnlockThisRuntime, setHasFullMasterUnlockThisRuntime] = useState(false);
  const [quickUnlockBlockedByHighSecurity, setQuickUnlockBlockedByHighSecurity] = useState<boolean>(() =>
    isHighSecurityQuickUnlockProfile()
  );
  const itemKeyCacheRef = useRef<Map<string, Promise<CryptoKey>>>(new Map());

  const installVaultKey = useCallback((
    bytes: Uint8Array, isCurrent: () => boolean, rootGeneration = 1, legacyKey: CryptoKey | null = null,
  ) => installScopedVaultKey(bytes, isCurrent, importVaultKeyFromRawBytes, key => {
    vaultKeyBytesRef.current?.fill(0);
    vaultKeyBytesRef.current = bytes;
    vaultKeyRef.current = key;
    rootGenerationRef.current = rootGeneration;
    legacyOrganizationKeyRef.current = legacyKey;
    itemKeyCacheRef.current.clear();
    setVaultKey(key);
  }), []);

  const captureVaultScope = useCallback(() => {
    const generation = unlockGeneration.current;
    const session = getAuthSessionGeneration();
    return () => generation === unlockGeneration.current && session === getAuthSessionGeneration();
  }, []);

  const beginUnlock = () => {
    unlockGeneration.current += 1;
    return captureVaultScope();
  };

  const retireVaultKey = useCallback(() => {
    unlockGeneration.current += 1;
    vaultKeyBytesRef.current?.fill(0);
    vaultKeyBytesRef.current = null;
    vaultKeyRef.current = null;
    rootGenerationRef.current = null;
    legacyOrganizationKeyRef.current = null;
    itemKeyCacheRef.current.clear();
  }, []);

  useEffect(() => retireVaultKey, [retireVaultKey]);
  useEffect(watchGeneratorHistoryExpiry, []);

  const normalizeItemEnvelope = (item?: VaultItemEnvelopeInput | null): VaultItemEnvelope | null => {
    if (!item) return null;
    const { wrappedItemKey, itemKeyWrapNonce, itemEncVersion } = item;
    if (wrappedItemKey == null && itemKeyWrapNonce == null && itemEncVersion == null) return null;
    const envelope = parsePersonalItemEnvelope({
      wrappedItemKey, itemKeyWrapNonce, itemEncVersion: itemEncVersion ?? PERSONAL_ITEM_ENVELOPE_LEGACY,
    });
    if (!envelope) throw new Error('Unsupported vault item key envelope.');
    return envelope;
  };

  const getItemEnvelopeCacheKey = (envelope: Pick<VaultItemEnvelope, 'wrappedItemKey' | 'itemKeyWrapNonce'>) =>
    `${envelope.wrappedItemKey}:${envelope.itemKeyWrapNonce}`;

  const resolveItemCryptoKey = async (envelope: VaultItemEnvelope | null): Promise<CryptoKey> => {
    const vaultKey = vaultKeyRef.current;
    const vaultKeyBytes = vaultKeyBytesRef.current;
    if (!vaultKey) {
      throw new Error('Vault is locked.');
    }
    if (!envelope) {
      return vaultKey;
    }
    if (!vaultKeyBytes) {
      throw new Error('Vault key material unavailable.');
    }

    const cacheKey = getItemEnvelopeCacheKey(envelope);
    const cache = itemKeyCacheRef.current;
    let pendingKey = cache.get(cacheKey);
    if (!pendingKey) {
      pendingKey = unwrapVaultItemKeyFromEnvelope(vaultKeyBytes, envelope);
      cache.set(cacheKey, pendingKey);
    }
    try {
      const itemKey = await pendingKey;
      if (vaultKey !== vaultKeyRef.current) throw new Error('Vault is locked.');
      return itemKey;
    } catch (error) {
      if (cache.get(cacheKey) === pendingKey) cache.delete(cacheKey);
      throw error;
    }
  };

  const clearQuickUnlockPin = useCallback(() => {
    clearStoredQuickUnlockPayload();
    clearQuickUnlockSessionBinding();
    resetQuickUnlockFailures();
    setHasQuickUnlockPin(false);
  }, []);

  const recordVaultUnlockedActivity = (method: 'setup' | 'master_password' | 'quick_pin') => {
    appendLocalActivityEvent({
      category: 'vault',
      action: 'vault_unlocked',
      status: 'success',
      targetType: 'vault',
      targetLabel: 'Personal vault',
      metadata: {
        sourceFlow: 'vault_key_context',
        method,
      },
    });
  };

  const refreshQuickUnlockPolicy = useCallback((prefs = readSecurityPreferences()) => {
    const highSecurity = isHighSecurityQuickUnlockProfile();
    setQuickUnlockBlockedByHighSecurity(highSecurity);
    if (highSecurity) {
      if (prefs.pinUnlock) {
        writeSecurityPreferences({ pinUnlock: false });
      }
      clearQuickUnlockPin();
      return;
    }
    if (!isWebQuickUnlockAllowed() || !prefs.pinUnlock) {
      clearQuickUnlockPin();
      return;
    }
    const payload = getStoredQuickUnlockPayload();
    if (!payload || !isQuickUnlockPayloadBoundToCurrentContext(payload)) {
      clearQuickUnlockPin();
      return;
    }
    setHasQuickUnlockPin(true);
  }, [clearQuickUnlockPin]);

  useEffect(() => onSecurityPreferencesUpdated((prefs) => {
    refreshQuickUnlockPolicy(prefs);
  }), [refreshQuickUnlockPolicy]);

  useEffect(() => {
    const refreshTimerId = window.setTimeout(() => {
      refreshQuickUnlockPolicy(readSecurityPreferences());
    }, 0);
    return () => window.clearTimeout(refreshTimerId);
  }, [refreshQuickUnlockPolicy]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const clearQuickUnlockOnBindingMismatch = () => {
      const payload = getStoredQuickUnlockPayload();
      if (!payload) return;
      if (!isQuickUnlockPayloadBoundToCurrentContext(payload)) {
        clearQuickUnlockPin();
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== 'zerokey_device_id') return;
      clearQuickUnlockOnBindingMismatch();
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        clearQuickUnlockOnBindingMismatch();
      }
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener('focus', clearQuickUnlockOnBindingMismatch);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', clearQuickUnlockOnBindingMismatch);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clearQuickUnlockPin]);

  useEffect(() => {
    if (!docsPreviewMode) return;
    const generation = ++unlockGeneration.current;

    const bootstrapPreviewVault = async () => {
      try {
        const seed = new Uint8Array(32);
        crypto.getRandomValues(seed);
        if (!await installVaultKey(seed, () => generation === unlockGeneration.current)) return;
        setHasCredentials(true);
        setHasFullMasterUnlockThisRuntime(true);
      } catch {
        // Ignore preview bootstrap failures.
      }
    };

    void bootstrapPreviewVault();
    return () => {
      unlockGeneration.current += 1;
    };
  }, [docsPreviewMode, installVaultKey]);

  const setupVault = async (
    masterPassword: string,
    material: VaultKdfMaterial,
    accountKey?: string,
  ): Promise<boolean> => {
    const isCurrent = beginUnlock();
    try {
      const keyBytes = await unwrapVaultKeyBytesWithMaster(masterPassword, material, accountKey);
      if (!await installVaultKey(keyBytes, isCurrent, material.rootGeneration ?? 1) || !isCurrent()) return false;
      storeVaultKdfMaterial(material);
      setHasCredentials(true);
      setHasFullMasterUnlockThisRuntime(true);
      setQuickUnlockBlockedByHighSecurity(isHighSecurityQuickUnlockProfile(material));
      setSessionFlag('zerokey_vault_unlocked', 'true');
      refreshQuickUnlockPolicy();
      recordVaultUnlockedActivity('setup');
      return true;
    } catch {
      return false;
    }
  };

  const rememberVaultCredentials = useCallback((material: VaultKdfMaterial) => {
    storeVaultKdfMaterial(material);
    setHasCredentials(true);
    setQuickUnlockBlockedByHighSecurity(isHighSecurityQuickUnlockProfile(material));
    refreshQuickUnlockPolicy();
  }, [refreshQuickUnlockPolicy]);

  const unlock = async (
    masterPassword: string,
    material?: VaultKdfMaterial,
    accountKey?: string,
    attemptAccount = '',
  ): Promise<boolean> => {
    const isCurrent = beginUnlock();
    let keyBytes: Uint8Array | undefined;
    try {
      const kdfMaterial = material ?? getStoredVaultKdfMaterial();
      if (!kdfMaterial) return false;
      const valid = await withLocalVaultAttempt(attemptAccount, async () => {
        if (!isCurrent()) return false;
        try {
          keyBytes = await unwrapVaultKeyBytesWithMaster(masterPassword, kdfMaterial, accountKey);
          return isCurrent();
        } catch {
          return false;
        }
      });
      if (!valid || !keyBytes || !isCurrent()) return false;
      const legacyKey = await importLegacyOrganizationKey(masterPassword).catch(() => null);
      const root = keyBytes;
      keyBytes = undefined; // The installer now owns the root.
      if (!await installVaultKey(root, isCurrent, kdfMaterial.rootGeneration ?? 1, legacyKey) || !isCurrent()) return false;
      storeVaultKdfMaterial(kdfMaterial);
      setHasCredentials(true);
      setHasFullMasterUnlockThisRuntime(true);
      setQuickUnlockBlockedByHighSecurity(isHighSecurityQuickUnlockProfile(kdfMaterial));
      setSessionFlag('zerokey_vault_unlocked', 'true');
      refreshQuickUnlockPolicy();
      recordVaultUnlockedActivity('master_password');
      return true;
    } catch {
      return false;
    } finally {
      keyBytes?.fill(0);
    }
  };

  const configureQuickUnlockPin = async (pin: string): Promise<boolean> => {
    if (!isWebQuickUnlockAllowed()) return false;
    if (!hasFullMasterUnlockThisRuntime) return false;
    if (quickUnlockBlockedByHighSecurity) {
      clearQuickUnlockPin();
      return false;
    }
    const vaultKeyBytes = vaultKeyBytesRef.current;
    const rootGeneration = rootGenerationRef.current;
    if (!vaultKeyBytes || rootGeneration === null || !isValidQuickUnlockPin(pin)) return false;
    try {
      const payload = await createQuickUnlockPayload(pin, vaultKeyBytes, rootGeneration);
      if (vaultKeyBytes !== vaultKeyBytesRef.current) return false;
      storeQuickUnlockPayload(payload);
      resetQuickUnlockFailures();
      setHasQuickUnlockPin(true);
      recordVaultUnlockedActivity('quick_pin');
      return true;
    } catch {
      return false;
    }
  };

  const unlockWithPin = async (pin: string): Promise<boolean> => {
    if (!isWebQuickUnlockAllowed()) return false;
    if (!hasFullMasterUnlockThisRuntime) return false;
    if (quickUnlockBlockedByHighSecurity) {
      clearQuickUnlockPin();
      return false;
    }
    if (!isValidQuickUnlockPin(pin)) return false;

    const failures = getQuickUnlockFailureCount();
    if (failures >= MAX_QUICK_UNLOCK_FAILURES) {
      clearQuickUnlockPin();
      return false;
    }

    const payload = getStoredQuickUnlockPayload();
    if (!payload) {
      setHasQuickUnlockPin(false);
      return false;
    }
    const material = getStoredVaultKdfMaterial();
    const rootGeneration = payload.version === 2 ? payload.rootGeneration ?? 1 : 1;
    if (!material || rootGeneration !== (material.rootGeneration ?? 1)
      || !isQuickUnlockPayloadBoundToCurrentContext(payload)) {
      clearQuickUnlockPin();
      return false;
    }

    const isCurrent = beginUnlock();
    try {
      const keyBytes = await unwrapVaultKeyBytesWithQuickPin(pin, payload);
      if (!await installVaultKey(keyBytes, isCurrent, rootGeneration) || !isCurrent()) return false;
      setSessionFlag('zerokey_vault_unlocked', 'true');
      resetQuickUnlockFailures();
      setHasQuickUnlockPin(true);
      return true;
    } catch (error) {
      if (!isCurrent()) return false;
      if (isQuickUnlockPolicyError(error)) {
        clearQuickUnlockPin();
        return false;
      }
      const nextFailures = recordQuickUnlockFailure();
      if (nextFailures >= MAX_QUICK_UNLOCK_FAILURES) {
        clearQuickUnlockPin();
      }
      return false;
    }
  };

  const lock = useCallback((options?: { clearQuickUnlock?: boolean }) => {
    retireVaultKey();
    cancelBrowserArgon2Work();
    setVaultKey(null);
    clearPwnedPasswordRuntimeCache();
    removeSessionFlag('zerokey_vault_unlocked');
    clearClipboardPurgeTimer();
    void purgeTrackedClipboardImmediately();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('zerokey:vault-locked'));
    }
    if (options?.clearQuickUnlock) {
      clearQuickUnlockPin();
      setHasFullMasterUnlockThisRuntime(false);
    }
  }, [clearQuickUnlockPin, retireVaultKey]);

  const encryptSecret = useCallback(async (value: string, additionalData?: string | Uint8Array | null) => {
    if (!vaultKey || vaultKey !== vaultKeyRef.current) {
      throw new Error('Vault is locked.');
    }
    const isCurrent = captureVaultScope();
    return runGuardedVaultOperation(
      () => vaultKey === vaultKeyRef.current && isCurrent(),
      () => encryptSecretWithKey(value, vaultKey, additionalData),
    );
  }, [captureVaultScope, vaultKey]);

  const decryptSecret = useCallback(async (
    ciphertext: string,
    nonce: string,
    additionalData?: string | Uint8Array | null
  ) => {
    if (!vaultKey || vaultKey !== vaultKeyRef.current) {
      throw new Error('Vault is locked.');
    }
    const isCurrent = captureVaultScope();
    return runGuardedVaultOperation(
      () => vaultKey === vaultKeyRef.current && isCurrent(),
      () => decryptSecretWithKey(ciphertext, nonce, vaultKey, additionalData),
    );
  }, [captureVaultScope, vaultKey]);

  const getItemEncryptor = async (item?: VaultItemEnvelopeInput | null): Promise<VaultItemEncryptor> => {
    const vaultKey = vaultKeyRef.current;
    const vaultKeyBytes = vaultKeyBytesRef.current;
    const rootGeneration = rootGenerationRef.current;
    if (!vaultKey || rootGeneration === null) {
      throw new Error('Vault is locked.');
    }

    const scopeIsCurrent = captureVaultScope();
    const isCurrent = () => vaultKey === vaultKeyRef.current && scopeIsCurrent();
    const envelope = normalizeItemEnvelope(item);
    if (envelope) {
      const itemKey = await runGuardedVaultOperation(isCurrent, () => resolveItemCryptoKey(envelope));
      return {
        encrypt: (value: string, additionalData?: string | Uint8Array | null) =>
          runGuardedVaultOperation(isCurrent, () => encryptSecretWithKey(value, itemKey, additionalData)),
        decrypt: (ciphertext: string, nonce: string, additionalData?: string | Uint8Array | null) =>
          runGuardedVaultOperation(isCurrent, () => decryptSecretWithKey(ciphertext, nonce, itemKey, additionalData)),
        wrappedItemKey: envelope.wrappedItemKey,
        itemKeyWrapNonce: envelope.itemKeyWrapNonce,
        itemEncVersion: envelope.itemEncVersion,
        rootGeneration,
      };
    }

    if (!vaultKeyBytes) {
      throw new Error('Vault key material unavailable.');
    }

    const created = await runGuardedVaultOperation(isCurrent, () => createVaultItemCryptoContext(vaultKeyBytes));
    if (!isCurrent()) throw new Error('Vault is locked.');
    const cacheKey = getItemEnvelopeCacheKey(created.envelope);
    itemKeyCacheRef.current.set(cacheKey, Promise.resolve(created.itemKey));
    return {
      encrypt: (value: string, additionalData?: string | Uint8Array | null) =>
        runGuardedVaultOperation(isCurrent, () => encryptSecretWithKey(value, created.itemKey, additionalData)),
      decrypt: (ciphertext: string, nonce: string, additionalData?: string | Uint8Array | null) =>
        runGuardedVaultOperation(isCurrent, () => decryptSecretWithKey(ciphertext, nonce, created.itemKey, additionalData)),
      wrappedItemKey: created.envelope.wrappedItemKey,
      itemKeyWrapNonce: created.envelope.itemKeyWrapNonce,
      itemEncVersion: created.envelope.itemEncVersion,
      rootGeneration,
    };
  };

  const decryptItemSecret = async (
    item: VaultItemEnvelopeInput | null | undefined,
    ciphertext: string,
    nonce: string,
    additionalData?: string | Uint8Array | null
  ) => {
    const vaultKey = vaultKeyRef.current;
    const scopeIsCurrent = captureVaultScope();
    const isCurrent = () => vaultKey !== null && vaultKey === vaultKeyRef.current && scopeIsCurrent();
    return runGuardedVaultOperation(
      isCurrent,
      async () => {
        const key = await resolveItemCryptoKey(normalizeItemEnvelope(item));
        if (!isCurrent()) throw new Error('Vault is locked.');
        return decryptSecretWithKey(ciphertext, nonce, key, additionalData);
      },
    );
  };

  const withLegacyOrganizationKey = useCallback(async <T,>(operation: (key: CryptoKey, isCurrent: () => boolean) => Promise<T>) => {
    const key = legacyOrganizationKeyRef.current;
    if (!key) throw new Error('Full vault unlock is required to read legacy organization items.');
    const scopeIsCurrent = captureVaultScope();
    const isCurrent = () => key === legacyOrganizationKeyRef.current && scopeIsCurrent();
    return runGuardedVaultOperation(isCurrent, () => operation(key, isCurrent));
  }, [captureVaultScope]);

  const value: VaultKeyContextValue = {
    isUnlocked: vaultKey !== null,
    hasVaultCredentials: hasCredentials,
    hasQuickUnlockPin,
    canQuickUnlockWithPin: hasQuickUnlockPin
      && hasFullMasterUnlockThisRuntime
      && !quickUnlockBlockedByHighSecurity
      && isWebQuickUnlockAllowed(),
    quickUnlockNeedsFullUnlock: !hasFullMasterUnlockThisRuntime,
    quickUnlockBlockedByHighSecurity,
    rememberVaultCredentials,
    setupVault,
    unlock,
    unlockWithPin,
    configureQuickUnlockPin,
    clearQuickUnlockPin,
    lock,
    encryptSecret,
    decryptSecret,
    getItemEncryptor,
    withLegacyOrganizationKey,
    decryptItemSecret,
  };

  return <VaultKeyContext.Provider value={value}>{children}</VaultKeyContext.Provider>;
}

export function useVaultKey() {
  const context = useContext(VaultKeyContext);
  if (!context) {
    throw new Error('useVaultKey must be used within VaultKeyProvider.');
  }
  return context;
}
