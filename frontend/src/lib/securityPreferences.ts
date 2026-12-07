import { isWebQuickUnlockAllowed } from '@/lib/quickUnlockPolicy';

export type SecurityPreferences = {
  darkMode: boolean;
  autoLock: boolean;
  autoLockMinutes: number;
  sessionExpiryEnabled: boolean;
  sessionExpiryMinutes: number;
  pinUnlock: boolean;
  clipboardClear: boolean;
  clipboardClearSeconds: 10 | 30 | 60;
  remoteWebsiteIcons: boolean;
};

export type SyncedSecurityPreferences = Pick<
  SecurityPreferences,
  'darkMode' | 'autoLock' | 'autoLockMinutes' | 'clipboardClear' | 'sessionExpiryEnabled' | 'sessionExpiryMinutes'
>;

const STORAGE_KEY = 'zerokey_security_preferences';
const PREF_UPDATED_EVENT = 'zerokey-security-preferences-updated';

const DEFAULT_SECURITY_PREFERENCES: SecurityPreferences = {
  darkMode: false,
  autoLock: true,
  autoLockMinutes: 15,
  sessionExpiryEnabled: true,
  sessionExpiryMinutes: 30,
  pinUnlock: false,
  clipboardClear: true,
  clipboardClearSeconds: 30,
  remoteWebsiteIcons: false,
};

function clampClipboardClearSeconds(value: unknown): 10 | 30 | 60 {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (parsed === 10 || parsed === 30 || parsed === 60) return parsed;
  return DEFAULT_SECURITY_PREFERENCES.clipboardClearSeconds;
}

function clampAutoLockMinutes(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_SECURITY_PREFERENCES.autoLockMinutes;
  return Math.min(120, Math.max(1, parsed));
}

function clampSessionExpiryMinutes(value: unknown): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_SECURITY_PREFERENCES.sessionExpiryMinutes;
  return Math.min(43200, Math.max(5, parsed));
}

function isBrowser() {
  return typeof window !== 'undefined';
}

function parseStoredPreferences(raw: string | null): SecurityPreferences {
  if (!raw) return { ...DEFAULT_SECURITY_PREFERENCES };
  const allowWebQuickUnlock = isWebQuickUnlockAllowed();
  try {
    const parsed = JSON.parse(raw) as Partial<SecurityPreferences>;
    const parsedPinUnlock = parsed.pinUnlock !== undefined
      ? Boolean(parsed.pinUnlock)
      : DEFAULT_SECURITY_PREFERENCES.pinUnlock;
    return {
      // Light-only interface; preserve all other security preferences.
      darkMode: false,
      autoLock: parsed.autoLock !== undefined
        ? Boolean(parsed.autoLock)
        : DEFAULT_SECURITY_PREFERENCES.autoLock,
      autoLockMinutes: clampAutoLockMinutes(parsed.autoLockMinutes),
      sessionExpiryEnabled: parsed.sessionExpiryEnabled !== undefined
        ? Boolean(parsed.sessionExpiryEnabled)
        : DEFAULT_SECURITY_PREFERENCES.sessionExpiryEnabled,
      sessionExpiryMinutes: clampSessionExpiryMinutes(parsed.sessionExpiryMinutes),
      pinUnlock: allowWebQuickUnlock ? parsedPinUnlock : false,
      clipboardClear: parsed.clipboardClear !== undefined
        ? Boolean(parsed.clipboardClear)
        : DEFAULT_SECURITY_PREFERENCES.clipboardClear,
      clipboardClearSeconds: clampClipboardClearSeconds(parsed.clipboardClearSeconds),
      remoteWebsiteIcons: parsed.remoteWebsiteIcons === true,
    };
  } catch {
    return { ...DEFAULT_SECURITY_PREFERENCES };
  }
}

export function readSecurityPreferences(): SecurityPreferences {
  if (!isBrowser()) return { ...DEFAULT_SECURITY_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return parseStoredPreferences(raw);
  } catch {
    return { ...DEFAULT_SECURITY_PREFERENCES };
  }
}

export function writeSecurityPreferences(
  next: Partial<SecurityPreferences> | SecurityPreferences,
): SecurityPreferences {
  const allowWebQuickUnlock = isWebQuickUnlockAllowed();
  const requested = { ...readSecurityPreferences(), ...next };
  const merged: SecurityPreferences = {
    ...requested,
    darkMode: false,
    pinUnlock: allowWebQuickUnlock && requested.pinUnlock,
    autoLockMinutes: clampAutoLockMinutes(requested.autoLockMinutes),
    sessionExpiryMinutes: clampSessionExpiryMinutes(requested.sessionExpiryMinutes),
    clipboardClearSeconds: clampClipboardClearSeconds(requested.clipboardClearSeconds),
    remoteWebsiteIcons: requested.remoteWebsiteIcons === true,
  };
  if (!isBrowser()) return merged;

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore blocked localStorage environments.
  }

  window.dispatchEvent(
    new CustomEvent<SecurityPreferences>(PREF_UPDATED_EVENT, {
      detail: merged,
    }),
  );

  return merged;
}

export function toSyncedSecurityPreferences(
  prefs: SecurityPreferences | Partial<SecurityPreferences>,
): SyncedSecurityPreferences {
  const safe = {
    ...readSecurityPreferences(),
    ...prefs,
  };
  return {
    darkMode: false,
    autoLock: Boolean(safe.autoLock),
    autoLockMinutes: clampAutoLockMinutes(safe.autoLockMinutes),
    sessionExpiryEnabled: Boolean(safe.sessionExpiryEnabled),
    sessionExpiryMinutes: clampSessionExpiryMinutes(safe.sessionExpiryMinutes),
    clipboardClear: Boolean(safe.clipboardClear),
  };
}

export function onSecurityPreferencesUpdated(
  handler: (prefs: SecurityPreferences) => void,
): () => void {
  if (!isBrowser()) return () => {};

  const onCustom = (event: Event) => {
    const custom = event as CustomEvent<SecurityPreferences>;
    if (!custom.detail) return;
    handler(custom.detail);
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    handler(parseStoredPreferences(event.newValue));
  };

  window.addEventListener(PREF_UPDATED_EVENT, onCustom as EventListener);
  window.addEventListener('storage', onStorage);

  return () => {
    window.removeEventListener(PREF_UPDATED_EVENT, onCustom as EventListener);
    window.removeEventListener('storage', onStorage);
  };
}
