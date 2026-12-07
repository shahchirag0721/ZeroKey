import type { ActivityEvent } from '@/lib/activityApi';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { sanitizeActivityMetadata } from '@/lib/activitySanitizer';
import { secureRandomId } from '@/lib/cryptoRandom';

const LOCAL_PASSWORD_HISTORY_KEY = 'zerokey_local_password_history_events';
const MAX_LOCAL_EVENTS = 400;

type LocalPasswordHistoryInput = {
  action?: string;
  status?: string;
  targetType?: string | null;
  targetId?: string | null;
  targetLabel?: string | null;
  metadata?: Record<string, unknown> | null;
};

function hasStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function stripSensitivePasswordMetadata(metadata: unknown): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  const output = { ...(metadata as Record<string, unknown>) };
  delete output.localPair;
  delete output.oldPassword;
  delete output.newPassword;

  if (output.passwordPair && typeof output.passwordPair === 'object' && !Array.isArray(output.passwordPair)) {
    const pair = { ...(output.passwordPair as Record<string, unknown>) };
    delete pair.oldPassword;
    delete pair.newPassword;
    output.passwordPair = pair;
  }

  return sanitizeActivityMetadata(output);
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
    metadata: stripSensitivePasswordMetadata(value.metadata),
    createdAt,
  };
}

function eventsEqual(left: unknown, right: unknown) {
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

export function readLocalPasswordHistoryEvents(): ActivityEvent[] {
  if (!hasStorage()) return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_PASSWORD_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const normalized = parsed
      .map((entry) => normalizeEvent(entry))
      .filter((entry): entry is ActivityEvent => Boolean(entry))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    if (!eventsEqual(parsed, normalized)) {
      try {
        window.localStorage.setItem(LOCAL_PASSWORD_HISTORY_KEY, JSON.stringify(normalized.slice(0, MAX_LOCAL_EVENTS)));
      } catch {
        // Ignore storage migration write errors; normalized in-memory events are still safe to use.
      }
    }

    return normalized;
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
  const metadata = stripSensitivePasswordMetadata(input.metadata || null);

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
    id: secureRandomId('local-password-history'),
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
