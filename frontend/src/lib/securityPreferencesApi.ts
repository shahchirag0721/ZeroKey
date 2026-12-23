import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { createPreferenceSync } from '@/lib/preferenceSync';
import { getAuthToken } from '@/lib/authToken';

export type SyncedSecurityPreferences = {
  darkMode: boolean;
  autoLock: boolean;
  autoLockMinutes: number;
  clipboardClear: boolean;
  sessionExpiryEnabled: boolean;
  sessionExpiryMinutes: number;
  updatedAt?: string | null;
};

export type SyncedTwoFactorStatus = {
  enabled: boolean;
  method: 'authenticator' | null;
  enabledAt: string | null;
  setupPending: boolean;
  recoveryCodesRemaining: number;
};

const sync = createPreferenceSync<SyncedSecurityPreferences>();
export const captureSecurityRead = sync.captureRefresh;

function readPreferenceSnapshot() {
  const current = sync.captureRead();
  return (value: unknown) => current() ? normalizeRemotePayload(value) : null;
}

function toBool(value: unknown, fallback: boolean) {
  return typeof value === 'boolean' ? value : fallback;
}

function clampAutoLockMinutes(value: unknown, fallback: number) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(120, Math.max(1, parsed));
}

function clampSessionExpiryMinutes(value: unknown, fallback: number) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(43200, Math.max(5, parsed));
}

function normalizeRemotePayload(raw: unknown): SyncedSecurityPreferences | null {
  if (!raw || typeof raw !== 'object') return null;
  const payload = raw as Partial<SyncedSecurityPreferences>;
  return {
    darkMode: false,
    autoLock: toBool(payload.autoLock, true),
    autoLockMinutes: clampAutoLockMinutes(payload.autoLockMinutes, 15),
    clipboardClear: toBool(payload.clipboardClear, true),
    sessionExpiryEnabled: toBool(payload.sessionExpiryEnabled, true),
    sessionExpiryMinutes: clampSessionExpiryMinutes(payload.sessionExpiryMinutes, 30),
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : null,
  };
}

function normalizeTwoFactorPayload(raw: unknown): SyncedTwoFactorStatus | null {
  if (!raw || typeof raw !== 'object') return null;
  const payload = raw as Record<string, unknown>;
  return {
    enabled: Boolean(payload.enabled),
    method: payload.method === 'authenticator' ? 'authenticator' : null,
    enabledAt: typeof payload.enabledAt === 'string' ? payload.enabledAt : null,
    setupPending: Boolean(payload.setupPending),
    recoveryCodesRemaining: Number(payload.recoveryCodesRemaining) || 0,
  };
}

function getAuthHeaders() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    };
}

export async function fetchSecurityPreferencesFromServer(): Promise<SyncedSecurityPreferences | null> {
  const config = getAuthHeaders();
  if (!config) return null;
  const readSnapshot = readPreferenceSnapshot();
  const res = await axios.get(apiUrl('/api/preferences/security'), config);
  return readSnapshot(res.data?.preferences);
}

export async function saveSecurityPreferencesToServer(
  changes: Partial<SyncedSecurityPreferences>
): Promise<SyncedSecurityPreferences | null> {
  const config = getAuthHeaders();
  if (!config) return null;
  return sync.save(changes, async patch => {
    const res = await axios.put(apiUrl('/api/preferences/security'), {
      darkMode: patch.darkMode === undefined ? undefined : false,
      autoLock: patch.autoLock,
      autoLockMinutes: patch.autoLockMinutes === undefined ? undefined : clampAutoLockMinutes(patch.autoLockMinutes, 15),
      clipboardClear: patch.clipboardClear,
      sessionExpiryEnabled: patch.sessionExpiryEnabled,
      sessionExpiryMinutes: patch.sessionExpiryMinutes === undefined
        ? undefined : clampSessionExpiryMinutes(patch.sessionExpiryMinutes, 30),
    }, { ...config, timeout: 10000 });
    return normalizeRemotePayload(res.data?.preferences);
  });
}

export async function fetchSecuritySyncSnapshot(): Promise<{
  preferences: SyncedSecurityPreferences | null;
  twoFactor: SyncedTwoFactorStatus | null;
  serverTime: string | null;
}> {
  const config = getAuthHeaders();
  if (!config) {
    return {
      preferences: null,
      twoFactor: null,
      serverTime: null,
    };
  }

  const readSnapshot = readPreferenceSnapshot();
  const res = await axios.get(apiUrl('/api/preferences/snapshot'), config);
  return {
    preferences: readSnapshot(res.data?.preferences),
    twoFactor: normalizeTwoFactorPayload(res.data?.twoFactor),
    serverTime: typeof res.data?.serverTime === 'string' ? res.data.serverTime : null,
  };
}


