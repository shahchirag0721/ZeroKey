const ACCOUNT_KEY_STORAGE_KEY = 'zerokey_account_key_registry_session_v2';
const LEGACY_ACCOUNT_KEY_STORAGE_KEY = 'zerokey_account_key_registry_v1';
const ACCOUNT_KEY_PREFIX = 'AK';
const ACCOUNT_KEY_BODY_LENGTH = 30;
const ACCOUNT_KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

type StoredAccountKeyEntry = {
  email: string;
  accountKey: string;
  createdAt: string;
  updatedAt: string;
};

function isBrowser(): boolean {
  return typeof window !== 'undefined';
}

function getStorage(kind: 'sessionStorage' | 'localStorage'): Storage | undefined {
  try { return isBrowser() ? window[kind] : undefined; } catch { return undefined; }
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function chunk(value: string, size: number) {
  const parts: string[] = [];
  for (let i = 0; i < value.length; i += size) {
    parts.push(value.slice(i, i + size));
  }
  return parts;
}

export function normalizeAccountKeyInput(input: string): string {
  const cleaned = String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');

  if (cleaned.length === ACCOUNT_KEY_BODY_LENGTH) {
    return `${ACCOUNT_KEY_PREFIX}${cleaned}`;
  }

  return cleaned;
}

export function isValidNormalizedAccountKey(value: string): boolean {
  const normalized = normalizeAccountKeyInput(value);
  if (!normalized.startsWith(ACCOUNT_KEY_PREFIX)) return false;
  if (normalized.length !== ACCOUNT_KEY_PREFIX.length + ACCOUNT_KEY_BODY_LENGTH) return false;
  const body = normalized.slice(ACCOUNT_KEY_PREFIX.length);
  return /^[A-Z0-9]+$/.test(body);
}

export function formatAccountKey(value: string): string {
  const normalized = normalizeAccountKeyInput(value);
  if (!normalized.startsWith(ACCOUNT_KEY_PREFIX)) {
    return value;
  }

  const body = normalized.slice(ACCOUNT_KEY_PREFIX.length);
  const groups = chunk(body, 5);
  return `${ACCOUNT_KEY_PREFIX}-${groups.join('-')}`;
}

export function generateAccountKey(): string {
  const bytes = new Uint8Array(ACCOUNT_KEY_BODY_LENGTH);
  crypto.getRandomValues(bytes);
  let body = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const index = bytes[i] % ACCOUNT_KEY_ALPHABET.length;
    body += ACCOUNT_KEY_ALPHABET[index];
  }
  return formatAccountKey(`${ACCOUNT_KEY_PREFIX}${body}`);
}

function parseRegistry(raw: string | null): StoredAccountKeyEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry) => entry && typeof entry === 'object')
      .map((entry) => {
        const value = entry as Partial<StoredAccountKeyEntry>;
        return {
          email: normalizeEmail(String(value.email || '')),
          accountKey: String(value.accountKey || ''),
          createdAt: String(value.createdAt || new Date(0).toISOString()),
          updatedAt: String(value.updatedAt || new Date(0).toISOString()),
        };
      })
      .filter((entry) => entry.email && isValidNormalizedAccountKey(entry.accountKey));
  } catch {
    return [];
  }
}

function readFromStorage(storage: Storage | undefined, key: string): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeToStorage(storage: Storage | undefined, key: string, value: string) {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // Ignore blocked storage.
  }
}

function removeFromStorage(storage: Storage | undefined, key: string) {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}

function migrateLegacyRegistryIfPresent() {
  if (!isBrowser()) return;
  const sessionRaw = readFromStorage(getStorage('sessionStorage'), ACCOUNT_KEY_STORAGE_KEY);
  if (sessionRaw) return;

  const legacyRaw = readFromStorage(getStorage('localStorage'), LEGACY_ACCOUNT_KEY_STORAGE_KEY);
  if (!legacyRaw) return;

  const legacyEntries = parseRegistry(legacyRaw);
  if (legacyEntries.length > 0) {
    writeToStorage(getStorage('sessionStorage'), ACCOUNT_KEY_STORAGE_KEY, JSON.stringify(legacyEntries));
  }
  removeFromStorage(getStorage('localStorage'), LEGACY_ACCOUNT_KEY_STORAGE_KEY);
}

function readRegistry(): StoredAccountKeyEntry[] {
  if (!isBrowser()) return [];
  migrateLegacyRegistryIfPresent();
  const raw = readFromStorage(getStorage('sessionStorage'), ACCOUNT_KEY_STORAGE_KEY);
  return parseRegistry(raw);
}

function writeRegistry(entries: StoredAccountKeyEntry[]) {
  if (!isBrowser()) return;
  writeToStorage(getStorage('sessionStorage'), ACCOUNT_KEY_STORAGE_KEY, JSON.stringify(entries));
  removeFromStorage(getStorage('localStorage'), LEGACY_ACCOUNT_KEY_STORAGE_KEY);
}

export function saveAccountKeyForEmail(email: string, accountKey: string) {
  const normalizedEmail = normalizeEmail(email);
  const normalizedKey = normalizeAccountKeyInput(accountKey);
  if (!normalizedEmail || !isValidNormalizedAccountKey(normalizedKey)) return;

  const now = new Date().toISOString();
  const nextEntry: StoredAccountKeyEntry = {
    email: normalizedEmail,
    accountKey: normalizedKey,
    createdAt: now,
    updatedAt: now,
  };

  const registry = readRegistry();
  const existing = registry.find((entry) => entry.email === normalizedEmail);
  const next = existing
    ? registry.map((entry) => (
      entry.email === normalizedEmail
        ? { ...entry, accountKey: normalizedKey, updatedAt: now }
        : entry
    ))
    : [nextEntry, ...registry];
  writeRegistry(next);
}

export function readAccountKeyForEmail(email: string): string {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return '';
  const registry = readRegistry();
  const found = registry.find((entry) => entry.email === normalizedEmail);
  if (!found) return '';
  return formatAccountKey(found.accountKey);
}

export function clearAccountKeyForEmail(email: string) {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) return;
  const registry = readRegistry();
  const next = registry.filter((entry) => entry.email !== normalizedEmail);
  writeRegistry(next);
}

export function clearSessionAccountKeys() {
  removeFromStorage(getStorage('sessionStorage'), ACCOUNT_KEY_STORAGE_KEY);
  removeFromStorage(getStorage('sessionStorage'), 'zerokey_account_key_session_v1');
  removeFromStorage(getStorage('localStorage'), LEGACY_ACCOUNT_KEY_STORAGE_KEY);
}

export function normalizeAccountKeyForCrypto(value: string): string {
  const normalized = normalizeAccountKeyInput(value);
  return isValidNormalizedAccountKey(normalized) ? normalized : '';
}
