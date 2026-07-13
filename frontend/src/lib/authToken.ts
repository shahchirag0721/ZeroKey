const LEGACY_TOKEN_KEY = 'token';
const CSRF_COOKIE_NAME = 'zk_csrf';
const SESSION_MARKER = 'cookie-session';

let hasInMemorySession = false;
let legacyCleared = false;

function getWindowSafely(): Window | null {
  if (typeof window === 'undefined') return null;
  return window;
}

function safeRemoveFromStorage(storage: Storage | undefined, key: string) {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore blocked/disabled storage environments.
  }
}

function clearLegacyTokenStorage() {
  const win = getWindowSafely();
  if (!win) return;
  safeRemoveFromStorage(win.localStorage, LEGACY_TOKEN_KEY);
  safeRemoveFromStorage(win.sessionStorage, LEGACY_TOKEN_KEY);
}

function readCookie(name: string): string {
  const win = getWindowSafely();
  if (!win) return '';
  const raw = String(win.document.cookie || '');
  if (!raw) return '';
  const parts = raw.split(';');
  for (const part of parts) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) {
      return decodeURIComponent(rest.join('=') || '');
    }
  }
  return '';
}

export function getCsrfTokenFromCookie(): string {
  return String(readCookie(CSRF_COOKIE_NAME) || '').trim();
}

export const getAuthToken = () => {
  if (!legacyCleared) {
    clearLegacyTokenStorage();
    legacyCleared = true;
  }
  const csrfToken = getCsrfTokenFromCookie();
  if (csrfToken) {
    hasInMemorySession = true;
    return SESSION_MARKER;
  }
  if (hasInMemorySession) {
    return SESSION_MARKER;
  }
  return null;
};

export const storeAuthToken = (_token?: string | null, _remember?: boolean) => {
  void _token;
  void _remember;
  hasInMemorySession = true;
  clearLegacyTokenStorage();
};

export const clearAuthToken = () => {
  hasInMemorySession = false;
  clearLegacyTokenStorage();
};
