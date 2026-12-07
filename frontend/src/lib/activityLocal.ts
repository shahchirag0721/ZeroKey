import type { ActivityEvent } from '@/lib/activityApi';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken, getCsrfTokenFromCookie } from '@/lib/authToken';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import { sanitizeActivityMetadata } from '@/lib/activitySanitizer';
import { secureRandomId } from '@/lib/cryptoRandom';

const LOCAL_ACTIVITY_KEY = 'zerokey_local_activity_events';
const MAX_LOCAL_ACTIVITY_EVENTS = 500;

type LocalActivityInput = {
  category: string;
  action: string;
  status?: string;
  targetType?: string | null;
  targetId?: string | null;
  targetLabel?: string | null;
  metadata?: Record<string, unknown> | null;
};

function hasStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function getRuntimeUserAgent() {
  if (typeof navigator === 'undefined') return null;
  const userAgent = typeof navigator.userAgent === 'string' ? navigator.userAgent.trim() : '';
  return userAgent || null;
}

function getRuntimeIpHint() {
  if (typeof window === 'undefined') return null;
  const host = String(window.location?.hostname || '').trim();
  if (!host) return null;
  return host === 'localhost' ? '127.0.0.1' : host;
}

function getAuthHeaders() {
  const token = getAuthToken();
  if (!token) return null;
  const headers: Record<string, string> = {
    'x-device-id': getOrCreateDeviceId(),
  };
  const csrfToken = getCsrfTokenFromCookie();
  if (csrfToken) {
    headers['x-csrf-token'] = csrfToken;
  }
  return headers;
}

function normalizeActivityEvent(raw: unknown): ActivityEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const id = typeof value.id === 'string' ? value.id : '';
  const category = typeof value.category === 'string' ? value.category : '';
  const action = typeof value.action === 'string' ? value.action : '';
  const createdAt = typeof value.createdAt === 'string' ? value.createdAt : '';
  if (!id || !category || !action || !createdAt) return null;
  const metadata = (value.metadata && typeof value.metadata === 'object')
    ? (value.metadata as Record<string, unknown>)
    : null;
  const source = typeof metadata?.source === 'string' ? metadata.source : '';
  const localRuntime = source === 'local_runtime_activity';

  return {
    id,
    category,
    action,
    status: typeof value.status === 'string' ? value.status : 'info',
    targetType: typeof value.targetType === 'string' ? value.targetType : null,
    targetId: typeof value.targetId === 'string' ? value.targetId : null,
    targetLabel: typeof value.targetLabel === 'string' ? value.targetLabel : null,
    ipAddress: typeof value.ipAddress === 'string'
      ? value.ipAddress
      : (localRuntime ? getRuntimeIpHint() : null),
    userAgent: typeof value.userAgent === 'string'
      ? value.userAgent
      : (localRuntime ? getRuntimeUserAgent() : null),
    deviceId: typeof value.deviceId === 'string' ? value.deviceId : null,
    metadata,
    createdAt,
  };
}

function persistFallbackEvent(event: ActivityEvent) {
  const next = [event, ...readLocalActivityEvents()].slice(0, MAX_LOCAL_ACTIVITY_EVENTS);
  try {
    window.localStorage.setItem(LOCAL_ACTIVITY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors.
  }
}

function buildFallbackEvent(input: LocalActivityInput): ActivityEvent {
  const safeMetadata = sanitizeActivityMetadata(input.metadata || null);
  return {
    id: secureRandomId('local-activity'),
    category: input.category,
    action: input.action,
    status: input.status || 'info',
    targetType: input.targetType || null,
    targetId: input.targetId || null,
    targetLabel: input.targetLabel || null,
    ipAddress: getRuntimeIpHint(),
    userAgent: getRuntimeUserAgent(),
    deviceId: null,
    metadata: {
      source: 'local_runtime_activity',
      ...(safeMetadata || {}),
    },
    createdAt: new Date().toISOString(),
  };
}

async function syncActivityEvent(input: LocalActivityInput) {
  const headers = getAuthHeaders();
  if (!headers) {
    persistFallbackEvent(buildFallbackEvent(input));
    return;
  }

  const safeMetadata = sanitizeActivityMetadata(input.metadata || null);

  try {
    const response = await fetch(apiUrl('/api/activity'), {
      method: 'POST',
      headers: {
        ...headers,
        'content-type': 'application/json',
      },
      credentials: 'include',
      body: JSON.stringify({
        category: input.category,
        action: input.action,
        status: input.status || 'info',
        targetType: input.targetType || null,
        targetId: input.targetId || null,
        targetLabel: input.targetLabel || null,
        metadata: safeMetadata,
      }),
      keepalive: true,
    });

    if (!response.ok) {
      persistFallbackEvent(buildFallbackEvent(input));
    }
  } catch {
    persistFallbackEvent(buildFallbackEvent(input));
  }
}

export function readLocalActivityEvents(): ActivityEvent[] {
  if (!hasStorage()) return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_ACTIVITY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => normalizeActivityEvent(entry))
      .filter((entry): entry is ActivityEvent => Boolean(entry))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return [];
  }
}

export function appendLocalActivityEvent(input: LocalActivityInput): void {
  if (!hasStorage()) return;
  if (!input.category || !input.action) return;
  void syncActivityEvent(input);
}
