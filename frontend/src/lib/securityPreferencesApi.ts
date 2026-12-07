import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthSessionGeneration, getAuthToken } from '@/lib/authToken';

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

function newSyncState() {
  return {
    generation: getAuthSessionGeneration(),
    revision: 0,
    pending: 0,
    tail: Promise.resolve(),
  };
}

let syncState = newSyncState();

function getSyncState() {
  if (syncState.generation !== getAuthSessionGeneration()) syncState = newSyncState();
  return syncState;
}

function readPreferenceSnapshot() {
  const state = getSyncState();
  const revision = state.revision;
  const saving = state.pending > 0;
  return (value: unknown) => !saving && getSyncState() === state && state.pending === 0 && state.revision === revision
    ? normalizeRemotePayload(value)
    : null;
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
  payload: SyncedSecurityPreferences
): Promise<SyncedSecurityPreferences | null> {
  const config = getAuthHeaders();
  if (!config) return null;
  const state = getSyncState();
  state.pending++;
  const revision = ++state.revision;
  const task = state.tail.then(async () => {
    // Only the latest unsent edit needs a write. Finish any write already in flight.
    if (getSyncState() !== state || state.revision !== revision) return null;
    const res = await axios.put(apiUrl('/api/preferences/security'), {
      darkMode: false,
      autoLock: payload.autoLock,
      autoLockMinutes: clampAutoLockMinutes(payload.autoLockMinutes, 15),
      clipboardClear: payload.clipboardClear,
      sessionExpiryEnabled: payload.sessionExpiryEnabled,
      sessionExpiryMinutes: clampSessionExpiryMinutes(payload.sessionExpiryMinutes, 30),
    }, { ...config, timeout: 10000 });
    return getSyncState() === state && state.revision === revision
      ? normalizeRemotePayload(res.data?.preferences)
      : null;
  });
  state.tail = task.then(() => undefined, () => undefined);
  try {
    return await task;
  } finally {
    state.pending--;
  }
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


