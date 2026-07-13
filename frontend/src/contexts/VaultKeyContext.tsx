/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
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
  storeVaultKdfMaterial,
  type VaultItemEnvelope,
  type VaultKdfMaterial,
  unwrapVaultItemKeyFromEnvelope,
  unwrapVaultKeyBytesWithMaster,
} from '@/lib/vaultCrypto';
import { clearClipboardPurgeTimer, purgeTrackedClipboardImmediately } from '@/lib/clipboardSecurity';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { clearPwnedPasswordRuntimeCache } from '@/lib/pwnedPasswords';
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
  getSessionMasterPassphrase: () => string | null;
  setupVault: (masterPassword: string, material: VaultKdfMaterial, accountKey?: string) => Promise<boolean>;
  unlock: (masterPassword: string, material?: VaultKdfMaterial, accountKey?: string) => Promise<boolean>;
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
};

const VaultKeyContext = createContext<VaultKeyContextValue | null>(null);

function isHighSecurityQuickUnlockProfile(material?: VaultKdfMaterial | null): boolean {
  const effective = material ?? getStoredVaultKdfMaterial();
  return effective?.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
}

function isDocsPreviewEnabled() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('docsPreview') === '1';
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

export function VaultKeyProvider({ children }: { children: ReactNode }) {
  const docsPreviewMode = isDocsPreviewEnabled();
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [vaultKeyBytes, setVaultKeyBytes] = useState<Uint8Array | null>(null);
  const [hasCredentials, setHasCredentials] = useState<boolean>(() => hasStoredVaultKdfMaterial());
  const [hasQuickUnlockPin, setHasQuickUnlockPin] = useState<boolean>(() =>
    isWebQuickUnlockAllowed() && hasStoredQuickUnlockPayload()
  );
  const [hasFullMasterUnlockThisRuntime, setHasFullMasterUnlockThisRuntime] = useState(false);
  const [quickUnlockBlockedByHighSecurity, setQuickUnlockBlockedByHighSecurity] = useState<boolean>(() =>
    isHighSecurityQuickUnlockProfile()
  );
  const itemKeyCacheRef = useRef<Map<string, CryptoKey>>(new Map());
  const sessionMasterPassphraseRef = useRef<string | null>(null);

  const normalizeItemEnvelope = (item?: VaultItemEnvelopeInput | null): VaultItemEnvelope | null => {
    if (!item) return null;
    const wrappedItemKey = typeof item.wrappedItemKey === 'string' ? item.wrappedItemKey : '';
    const itemKeyWrapNonce = typeof item.itemKeyWrapNonce === 'string' ? item.itemKeyWrapNonce : '';
    if (!wrappedItemKey || !itemKeyWrapNonce) return null;
    const itemEncVersion =
      Number.isInteger(item.itemEncVersion) && Number(item.itemEncVersion) > 0
        ? Number(item.itemEncVersion)
        : 1;
    return {
      wrappedItemKey,
      itemKeyWrapNonce,
      itemEncVersion,
    };
  };

  const getItemEnvelopeCacheKey = (envelope: Pick<VaultItemEnvelope, 'wrappedItemKey' | 'itemKeyWrapNonce'>) =>
    `${envelope.wrappedItemKey}:${envelope.itemKeyWrapNonce}`;

  const resolveItemCryptoKey = async (item?: VaultItemEnvelopeInput | null): Promise<CryptoKey> => {
    if (!vaultKey) {
      throw new Error('Vault is locked.');
    }
    const envelope = normalizeItemEnvelope(item);
    if (!envelope) {
      return vaultKey;
    }
    if (!vaultKeyBytes) {
      throw new Error('Vault key material unavailable.');
    }

    const cacheKey = getItemEnvelopeCacheKey(envelope);
    const cached = itemKeyCacheRef.current.get(cacheKey);
    if (cached) {
      return cached;
    }

    const itemKey = await unwrapVaultItemKeyFromEnvelope(vaultKeyBytes, envelope);
    itemKeyCacheRef.current.set(cacheKey, itemKey);
    return itemKey;
  };

  const clearQuickUnlockPin = () => {
    clearStoredQuickUnlockPayload();
    clearQuickUnlockSessionBinding();
    resetQuickUnlockFailures();
    setHasQuickUnlockPin(false);
  };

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

  const refreshQuickUnlockPolicy = (prefs = readSecurityPreferences()) => {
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
  };

  useEffect(() => onSecurityPreferencesUpdated((prefs) => {
    refreshQuickUnlockPolicy(prefs);
  }), []);

  useEffect(() => {
    refreshQuickUnlockPolicy(readSecurityPreferences());
  }, []);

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
  }, []);

  useEffect(() => {
    if (!docsPreviewMode) return;
    let cancelled = false;

    const bootstrapPreviewVault = async () => {
      try {
        const seed = new Uint8Array(32);
        crypto.getRandomValues(seed);
        const key = await importVaultKeyFromRawBytes(seed);
        if (cancelled) return;
        setVaultKey(key);
        setVaultKeyBytes(seed);
        itemKeyCacheRef.current.clear();
        setHasCredentials(true);
        setHasFullMasterUnlockThisRuntime(true);
        setSessionFlag('zerokey_vault_unlocked', 'true');
      } catch {
        // Ignore preview bootstrap failures.
      }
    };

    void bootstrapPreviewVault();
    return () => {
      cancelled = true;
    };
  }, [docsPreviewMode]);

  const setupVault = async (
    masterPassword: string,
    material: VaultKdfMaterial,
    accountKey?: string,
  ): Promise<boolean> => {
    try {
      const keyBytes = await unwrapVaultKeyBytesWithMaster(masterPassword, material, accountKey);
      const key = await importVaultKeyFromRawBytes(keyBytes);
      setVaultKey(key);
      setVaultKeyBytes(keyBytes);
      itemKeyCacheRef.current.clear();
      storeVaultKdfMaterial(material);
      setHasCredentials(true);
      setHasFullMasterUnlockThisRuntime(true);
      setQuickUnlockBlockedByHighSecurity(isHighSecurityQuickUnlockProfile(material));
      setSessionFlag('zerokey_vault_unlocked', 'true');
      sessionMasterPassphraseRef.current = masterPassword;
      refreshQuickUnlockPolicy();
      recordVaultUnlockedActivity('setup');
      return true;
    } catch {
      return false;
    }
  };

  const unlock = async (
    masterPassword: string,
    material?: VaultKdfMaterial,
    accountKey?: string,
  ): Promise<boolean> => {
    try {
      const kdfMaterial = material ?? getStoredVaultKdfMaterial();
      if (!kdfMaterial) return false;

      const keyBytes = await unwrapVaultKeyBytesWithMaster(masterPassword, kdfMaterial, accountKey);
      const key = await importVaultKeyFromRawBytes(keyBytes);
      setVaultKey(key);
      setVaultKeyBytes(keyBytes);
      itemKeyCacheRef.current.clear();
      storeVaultKdfMaterial(kdfMaterial);
      setHasCredentials(true);
      setHasFullMasterUnlockThisRuntime(true);
      setQuickUnlockBlockedByHighSecurity(isHighSecurityQuickUnlockProfile(kdfMaterial));
      setSessionFlag('zerokey_vault_unlocked', 'true');
      sessionMasterPassphraseRef.current = masterPassword;
      refreshQuickUnlockPolicy();
      recordVaultUnlockedActivity('master_password');
      return true;
    } catch {
      return false;
    }
  };

  const configureQuickUnlockPin = async (pin: string): Promise<boolean> => {
    if (!isWebQuickUnlockAllowed()) return false;
    if (!hasFullMasterUnlockThisRuntime) return false;
    if (quickUnlockBlockedByHighSecurity) {
      clearQuickUnlockPin();
      return false;
    }
    if (!vaultKeyBytes || !isValidQuickUnlockPin(pin)) return false;
    try {
      const payload = await createQuickUnlockPayload(pin, vaultKeyBytes);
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
    if (!isQuickUnlockPayloadBoundToCurrentContext(payload)) {
      clearQuickUnlockPin();
      return false;
    }

    try {
      const keyBytes = await unwrapVaultKeyBytesWithQuickPin(pin, payload);
      const key = await importVaultKeyFromRawBytes(keyBytes);
      setVaultKey(key);
      setVaultKeyBytes(keyBytes);
      itemKeyCacheRef.current.clear();
      setSessionFlag('zerokey_vault_unlocked', 'true');
      resetQuickUnlockFailures();
      setHasQuickUnlockPin(true);
      return true;
    } catch (error) {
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

  const lock = (options?: { clearQuickUnlock?: boolean }) => {
    setVaultKey(null);
    setVaultKeyBytes(null);
    itemKeyCacheRef.current.clear();
    clearPwnedPasswordRuntimeCache();
    sessionMasterPassphraseRef.current = null;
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
  };

  const encryptSecret = async (value: string, additionalData?: string | Uint8Array | null) => {
    if (!vaultKey) {
      throw new Error('Vault is locked.');
    }
    return encryptSecretWithKey(value, vaultKey, additionalData);
  };

  const decryptSecret = async (
    ciphertext: string,
    nonce: string,
    additionalData?: string | Uint8Array | null
  ) => {
    if (!vaultKey) {
      throw new Error('Vault is locked.');
    }
    return decryptSecretWithKey(ciphertext, nonce, vaultKey, additionalData);
  };

  const getItemEncryptor = async (item?: VaultItemEnvelopeInput | null): Promise<VaultItemEncryptor> => {
    if (!vaultKey) {
      throw new Error('Vault is locked.');
    }

    const envelope = normalizeItemEnvelope(item);
    if (envelope) {
      const itemKey = await resolveItemCryptoKey(envelope);
      return {
        encrypt: (value: string, additionalData?: string | Uint8Array | null) =>
          encryptSecretWithKey(value, itemKey, additionalData),
        decrypt: (ciphertext: string, nonce: string, additionalData?: string | Uint8Array | null) =>
          decryptSecretWithKey(ciphertext, nonce, itemKey, additionalData),
        wrappedItemKey: envelope.wrappedItemKey,
        itemKeyWrapNonce: envelope.itemKeyWrapNonce,
        itemEncVersion: envelope.itemEncVersion,
      };
    }

    if (!vaultKeyBytes) {
      throw new Error('Vault key material unavailable.');
    }

    const created = await createVaultItemCryptoContext(vaultKeyBytes);
    const cacheKey = getItemEnvelopeCacheKey(created.envelope);
    itemKeyCacheRef.current.set(cacheKey, created.itemKey);
    return {
      encrypt: (value: string, additionalData?: string | Uint8Array | null) =>
        encryptSecretWithKey(value, created.itemKey, additionalData),
      decrypt: (ciphertext: string, nonce: string, additionalData?: string | Uint8Array | null) =>
        decryptSecretWithKey(ciphertext, nonce, created.itemKey, additionalData),
      wrappedItemKey: created.envelope.wrappedItemKey,
      itemKeyWrapNonce: created.envelope.itemKeyWrapNonce,
      itemEncVersion: created.envelope.itemEncVersion,
    };
  };

  const decryptItemSecret = async (
    item: VaultItemEnvelopeInput | null | undefined,
    ciphertext: string,
    nonce: string,
    additionalData?: string | Uint8Array | null
  ) => {
    const key = await resolveItemCryptoKey(item);
    return decryptSecretWithKey(ciphertext, nonce, key, additionalData);
  };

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
    getSessionMasterPassphrase: () => sessionMasterPassphraseRef.current,
    setupVault,
    unlock,
    unlockWithPin,
    configureQuickUnlockPin,
    clearQuickUnlockPin,
    lock,
    encryptSecret,
    decryptSecret,
    getItemEncryptor,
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
