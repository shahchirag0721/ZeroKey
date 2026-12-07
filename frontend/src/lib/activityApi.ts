import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';

export type ActivityStatus = 'success' | 'info' | 'warning' | 'failed' | string;

export type ActivityEvent = {
  id: string;
  category: string;
  action: string;
  status: ActivityStatus;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

export type ActivitySummary = {
  stats: {
    totalEvents: number;
    accessLogs: number;
    vaultActions: number;
    alertFlags: number;
    passwordChanges: number;
  };
  latestAlert: ActivityEvent | null;
  windowDays: number;
};

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    };
}

type FetchOptions = {
  limit?: number;
  category?: string;
  status?: string;
  q?: string;
  actions?: string[];
};

function toMillis(value: string | null | undefined) {
  if (!value) return Number.NaN;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? Number.NaN : parsed;
}

function sortByNewest(events: ActivityEvent[]) {
  return [...events].sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}

function buildLegacyVaultEvent(row: Record<string, unknown>): ActivityEvent | null {
  const id = typeof row.id === 'string' ? row.id : '';
  const createdAt = typeof row.createdAt === 'string' ? row.createdAt : '';
  const updatedAt = typeof row.updatedAt === 'string' ? row.updatedAt : '';
  if (!id || !createdAt || !updatedAt) return null;

  const createdMs = toMillis(createdAt);
  const updatedMs = toMillis(updatedAt);
  if (!Number.isFinite(createdMs) || !Number.isFinite(updatedMs) || updatedMs <= createdMs) {
    return null;
  }

  const targetType = typeof row.itemType === 'string' ? row.itemType : 'login';

  return {
    id: `legacy-activity-${id}-${updatedAt}`,
    category: 'vault',
    action: 'vault_password_changed',
    status: 'info',
    targetType,
    targetId: id,
    targetLabel: `${targetType} item`,
    ipAddress: null,
    userAgent: null,
    deviceId: null,
    metadata: {
      source: 'legacy_vault_fallback',
    },
    createdAt: updatedAt,
  };
}

async function fetchLegacyVaultActivityEvents(
  authConfig: NonNullable<ReturnType<typeof getAuthConfig>>,
): Promise<ActivityEvent[]> {
  const res = await axios.get(apiUrl('/api/vault'), authConfig);
  const rows = Array.isArray(res.data) ? res.data : [];
  return sortByNewest(
    rows
      .map((row) => buildLegacyVaultEvent((row && typeof row === 'object') ? (row as Record<string, unknown>) : {}))
      .filter((entry): entry is ActivityEvent => Boolean(entry)),
  );
}

function applyClientFilters(events: ActivityEvent[], options: FetchOptions) {
  const query = (options.q || '').trim().toLowerCase();
  const actions = Array.isArray(options.actions) ? options.actions.filter(Boolean) : [];

  const filtered = events.filter((event) => {
    if (options.category && options.category !== 'all' && event.category !== options.category) {
      return false;
    }
    if (options.status && options.status !== 'all' && event.status !== options.status) {
      return false;
    }
    if (actions.length > 0 && !actions.includes(event.action)) {
      return false;
    }
    if (!query) return true;

    const haystack = [
      event.category,
      event.action,
      event.status,
      event.targetType || '',
      event.targetLabel || '',
      event.ipAddress || '',
      event.userAgent || '',
    ].join(' ').toLowerCase();

    return haystack.includes(query);
  });

  const limit = typeof options.limit === 'number' && options.limit > 0 ? options.limit : filtered.length;
  return filtered.slice(0, limit);
}

export type ActivityEventsResult = { events: ActivityEvent[]; source: 'server' | 'legacy' | 'unavailable' };

export async function fetchActivityEventsResult(options: FetchOptions = {}): Promise<ActivityEventsResult> {
  const authConfig = getAuthConfig();
  if (!authConfig) return { events: [], source: 'unavailable' };

  const params = new URLSearchParams();
  if (typeof options.limit === 'number' && options.limit > 0) {
    params.set('limit', String(options.limit));
  }
  if (options.category && options.category !== 'all') {
    params.set('category', options.category);
  }
  if (options.status && options.status !== 'all') {
    params.set('status', options.status);
  }
  if (options.q && options.q.trim().length > 0) {
    params.set('q', options.q.trim());
  }
  if (Array.isArray(options.actions) && options.actions.length > 0) {
    params.set('actions', options.actions.join(','));
  }

  const query = params.toString();
  const endpoint = query ? `${apiUrl('/api/activity')}?${query}` : apiUrl('/api/activity');

  try {
    const res = await axios.get(endpoint, authConfig);
    if (!Array.isArray(res.data?.events)) throw new Error('Activity response unavailable');
    const events = res.data.events;
    return { events, source: 'server' };
  } catch {
    // Activity route can be unavailable on old databases; fall back to vault-derived events.
  }

  try {
    const legacyEvents = await fetchLegacyVaultActivityEvents(authConfig);
    return { events: applyClientFilters(legacyEvents, options), source: 'legacy' };
  } catch {
    return { events: [], source: 'unavailable' };
  }
}

// Preserve the array contract for existing consumers; History also needs source availability.
export async function fetchActivityEvents(options: FetchOptions = {}): Promise<ActivityEvent[]> {
  return (await fetchActivityEventsResult(options)).events;
}

export async function fetchActivitySummary(): Promise<ActivitySummary | null> {
  const authConfig = getAuthConfig();
  if (!authConfig) return null;

  try {
    const res = await axios.get(apiUrl('/api/activity/summary'), authConfig);
    if (!res.data || typeof res.data !== 'object') return null;
    return res.data as ActivitySummary;
  } catch {
    const fallbackEvents = await fetchActivityEvents({ limit: 250 });
    if (!fallbackEvents.length) return null;

    const windowDays = 30;
    const windowStart = Date.now() - (windowDays * 24 * 60 * 60 * 1000);
    const inWindow = fallbackEvents.filter((event) => toMillis(event.createdAt) >= windowStart);

    return {
      stats: {
        totalEvents: inWindow.length,
        accessLogs: inWindow.filter((event) => event.category === 'auth').length,
        vaultActions: inWindow.filter((event) => event.category === 'vault').length,
        alertFlags: inWindow.filter((event) => event.status === 'warning' || event.status === 'failed').length,
        passwordChanges: inWindow.filter((event) => event.action === 'vault_password_changed').length,
      },
      latestAlert: inWindow.find((event) => event.status === 'warning' || event.status === 'failed') || null,
      windowDays,
    };
  }
}


