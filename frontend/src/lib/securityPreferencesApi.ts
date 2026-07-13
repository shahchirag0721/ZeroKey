import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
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
    darkMode: true,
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
  const res = await axios.get(apiUrl('/api/preferences/security'), config);
  const normalized = normalizeRemotePayload(res.data?.preferences);
  return normalized;
}

export async function saveSecurityPreferencesToServer(
  payload: SyncedSecurityPreferences
): Promise<SyncedSecurityPreferences | null> {
  const config = getAuthHeaders();
  if (!config) return null;
  const res = await axios.put(
    apiUrl('/api/preferences/security'),
    {
      darkMode: true,
      autoLock: payload.autoLock,
      autoLockMinutes: clampAutoLockMinutes(payload.autoLockMinutes, 15),
      clipboardClear: payload.clipboardClear,
      sessionExpiryEnabled: payload.sessionExpiryEnabled,
      sessionExpiryMinutes: clampSessionExpiryMinutes(payload.sessionExpiryMinutes, 30),
    },
    config
  );
  const normalized = normalizeRemotePayload(res.data?.preferences);
  return normalized;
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

  const res = await axios.get(apiUrl('/api/preferences/snapshot'), config);
  return {
    preferences: normalizeRemotePayload(res.data?.preferences),
    twoFactor: normalizeTwoFactorPayload(res.data?.twoFactor),
    serverTime: typeof res.data?.serverTime === 'string' ? res.data.serverTime : null,
  };
}


