const USER_EMAIL_KEY = 'zerokey_email';
const USER_NAME_KEY = 'zerokey_profile_name';
const USER_FINGERPRINT_KEY = 'zerokey_fingerprint_phrase';
const PROFILE_UPDATED_EVENT = 'zerokey-profile-updated';
const DEFAULT_USER_NAME = 'ZeroKey User';

export interface UserProfile {
  email: string;
  name: string;
  initials: string;
  fingerprintPhrase: string;
}

function safeGet(key: string): string {
  try {
    return String(localStorage.getItem(key) || '');
  } catch {
    return '';
  }
}

function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore blocked storage environments.
  }
}

function safeRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore blocked storage environments.
  }
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function toTitleCase(text: string): string {
  return text
    .split(' ')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

export function deriveDisplayNameFromEmail(email: string): string {
  const normalized = normalizeEmail(email);
  if (!normalized) return DEFAULT_USER_NAME;
  const localPart = normalized.split('@')[0] || '';
  const cleaned = localPart.replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return DEFAULT_USER_NAME;
  return toTitleCase(cleaned);
}

function isPlaceholderName(name: string): boolean {
  const normalized = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return normalized === 'zerokeyuser';
}

function resolveDisplayName(name: string, email: string): string {
  const trimmed = String(name || '').trim();
  if (trimmed && !isPlaceholderName(trimmed)) {
    return trimmed;
  }
  return deriveDisplayNameFromEmail(email);
}

export function deriveInitials(name: string, email = ''): string {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1) {
    return words[0][0].toUpperCase();
  }
  const fallback = (normalizeEmail(email).split('@')[0] || 'zk').replace(/[^a-z0-9]/gi, '');
  return (fallback[0] || 'Z').toUpperCase();
}

export function readStoredUserProfile(): UserProfile {
  if (typeof window === 'undefined') {
    return { email: '', name: DEFAULT_USER_NAME, initials: 'ZK', fingerprintPhrase: '' };
  }

  const email = normalizeEmail(safeGet(USER_EMAIL_KEY));
  const storedName = safeGet(USER_NAME_KEY).trim();
  const fingerprintPhrase = safeGet(USER_FINGERPRINT_KEY).trim();
  const name = resolveDisplayName(storedName, email);
  if (email && name && name !== storedName) {
    safeSet(USER_NAME_KEY, name);
  }
  return {
    email,
    name,
    initials: deriveInitials(name, email),
    fingerprintPhrase,
  };
}

export function saveStoredUserProfile(input: { email?: string; name?: string; fingerprintPhrase?: string }): UserProfile {
  if (typeof window === 'undefined') {
    return { email: '', name: DEFAULT_USER_NAME, initials: 'ZK', fingerprintPhrase: '' };
  }

  const existing = readStoredUserProfile();
  const nextEmail = normalizeEmail(input.email ?? existing.email);
  const nextName = resolveDisplayName(String(input.name ?? existing.name).trim(), nextEmail);
  const nextFingerprint =
    typeof input.fingerprintPhrase === 'string'
      ? input.fingerprintPhrase.trim()
      : existing.fingerprintPhrase;

  if (nextEmail) {
    safeSet(USER_EMAIL_KEY, nextEmail);
  } else {
    safeRemove(USER_EMAIL_KEY);
  }

  if (nextName) {
    safeSet(USER_NAME_KEY, nextName);
  } else {
    safeRemove(USER_NAME_KEY);
  }

  if (nextFingerprint) {
    safeSet(USER_FINGERPRINT_KEY, nextFingerprint);
  } else {
    safeRemove(USER_FINGERPRINT_KEY);
  }

  const profile = {
    email: nextEmail,
    name: nextName || DEFAULT_USER_NAME,
    initials: deriveInitials(nextName, nextEmail),
    fingerprintPhrase: nextFingerprint,
  };

  window.dispatchEvent(new CustomEvent(PROFILE_UPDATED_EVENT));
  return profile;
}

export function clearStoredUserProfile(): void {
  if (typeof window === 'undefined') return;
  safeRemove(USER_EMAIL_KEY);
  safeRemove(USER_NAME_KEY);
  safeRemove(USER_FINGERPRINT_KEY);
  window.dispatchEvent(new CustomEvent(PROFILE_UPDATED_EVENT));
}

export function onUserProfileUpdated(handler: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(PROFILE_UPDATED_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(PROFILE_UPDATED_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}
