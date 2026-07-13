import type { ActivityEvent } from '@/lib/activityApi';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { sanitizeActivityMetadata } from '@/lib/activitySanitizer';

const LOCAL_PASSWORD_HISTORY_KEY = 'zerokey_local_password_history_events';
const MAX_LOCAL_EVENTS = 400;

type LocalPasswordHistoryInput = {
  action?: string;
  status?: string;
  targetType?: string | null;
  targetId?: string | null;
  targetLabel?: string | null;
  metadata?: Record<string, unknown> | null;
  localPair?: {
    before?: string | null;
    after?: string | null;
  } | null;
};

function hasStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function normalizeEvent(raw: unknown): ActivityEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const id = typeof value.id === 'string' ? value.id : '';
  const createdAt = typeof value.createdAt === 'string' ? value.createdAt : '';
  if (!id || !createdAt) return null;

  return {
    id,
    category: typeof value.category === 'string' ? value.category : 'vault',
    action: typeof value.action === 'string' ? value.action : 'vault_password_changed',
    status: typeof value.status === 'string' ? value.status : 'success',
    targetType: typeof value.targetType === 'string' ? value.targetType : null,
    targetId: typeof value.targetId === 'string' ? value.targetId : null,
    targetLabel: typeof value.targetLabel === 'string' ? value.targetLabel : null,
    ipAddress: typeof value.ipAddress === 'string' ? value.ipAddress : null,
    userAgent: typeof value.userAgent === 'string' ? value.userAgent : null,
    deviceId: typeof value.deviceId === 'string' ? value.deviceId : null,
    metadata: (value.metadata && typeof value.metadata === 'object')
      ? (value.metadata as Record<string, unknown>)
      : null,
    createdAt,
  };
}

export function readLocalPasswordHistoryEvents(): ActivityEvent[] {
  if (!hasStorage()) return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_PASSWORD_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => normalizeEvent(entry))
      .filter((entry): entry is ActivityEvent => Boolean(entry))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  } catch {
    return [];
  }
}

export function appendLocalPasswordHistoryEvent(input: LocalPasswordHistoryInput): void {
  if (!hasStorage()) return;

  const action = input.action || 'vault_password_changed';
  const status = input.status || 'success';
  const targetType = input.targetType || 'login';
  const targetId = input.targetId || null;
  const targetLabel = input.targetLabel || 'login item';
  const metadata = sanitizeActivityMetadata(input.metadata || null);
  const localPair = input.localPair && typeof input.localPair === 'object'
    ? {
      before: typeof input.localPair.before === 'string' ? input.localPair.before : null,
      after: typeof input.localPair.after === 'string' ? input.localPair.after : null,
    }
    : null;

  appendLocalActivityEvent({
    category: 'vault',
    action,
    status,
    targetType,
    targetId,
    targetLabel,
    metadata: {
      sourceFlow: 'password_history_local',
      ...(metadata || {}),
    },
  });

  const nextEvent: ActivityEvent = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    category: 'vault',
    action,
    status,
    targetType,
    targetId,
    targetLabel,
    ipAddress: null,
    userAgent: null,
    deviceId: null,
    metadata: {
      source: 'local_runtime',
      ...(metadata || {}),
      ...(localPair ? { localPair } : {}),
    },
    createdAt: new Date().toISOString(),
  };

  const existing = readLocalPasswordHistoryEvents();
  const merged = [nextEvent, ...existing].slice(0, MAX_LOCAL_EVENTS);
  try {
    window.localStorage.setItem(LOCAL_PASSWORD_HISTORY_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage write errors.
  }
}
