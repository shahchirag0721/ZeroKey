import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import HistoryWorkspace from '@/components/workspace/HistoryWorkspace';
import type { HistoryRecord, HistoryStatus } from '@/lib/historyInsights';
import { fetchActivityEventsResult, type ActivityEvent } from '@/lib/activityApi';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { readLocalPasswordHistoryEvents } from '@/lib/passwordHistoryLocal';

const EVENT_DEDUPE_WINDOW_MS = 20 * 1000;
type PasswordPair = {
  oldPassword: string | null;
  newPassword: string | null;
  oldPasswordLength: number | null;
  newPasswordLength: number | null;
  redacted: boolean;
};

function humanize(value: string) {
  return String(value || '')
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function deriveReason(event: ActivityEvent) {
  const metadata = event.metadata || {};
  const changedFields = Array.isArray(metadata.changedFields) ? metadata.changedFields : [];
  if (event.status === 'failed') return 'The recorded attempt did not succeed';
  if (event.status === 'warning') return 'Review the recorded warning before assuming a change succeeded';
  if (event.action === 'vault_item_created') return 'New credential added';
  if (event.action === 'recovery_reset_success') return 'Master password reset';
  if (metadata.source === 'legacy_vault_fallback') return 'Detected from vault update';
  if (changedFields.includes('passwordEncrypted')) return 'Credential rotated';
  return 'Manual update';
}

function toMillis(timestamp: string) {
  const value = new Date(timestamp).getTime();
  return Number.isNaN(value) ? Number.NaN : value;
}

function isFallbackEvent(event: ActivityEvent) {
  const source = typeof event.metadata?.source === 'string' ? event.metadata.source : '';
  return source === 'legacy_vault_fallback' || source === 'local_runtime';
}

function buildSemanticKey(event: ActivityEvent) {
  const ms = toMillis(event.createdAt);
  const timeBucket = Number.isFinite(ms) ? Math.floor(ms / EVENT_DEDUPE_WINDOW_MS) : event.createdAt;
  const targetKey = event.targetId
    ? `id:${event.targetId}`
    : event.targetLabel
      ? `label:${String(event.targetLabel).toLowerCase()}`
      : `type:${event.targetType || 'item'}`;
  return `${event.action}|${targetKey}|${timeBucket}`;
}

function hasSpecificTargetLabel(event: ActivityEvent) {
  const raw = typeof event.targetLabel === 'string' ? event.targetLabel.trim() : '';
  if (!raw) return false;
  const normalized = raw.toLowerCase();
  const genericTypeLabel = `${String(event.targetType || 'item').toLowerCase()} item`;
  return normalized !== 'login item' && normalized !== 'vault item' && normalized !== genericTypeLabel;
}

function getEventQualityScore(event: ActivityEvent) {
  let score = isFallbackEvent(event) ? 1 : 2;
  if (hasSpecificTargetLabel(event)) score += 2;
  if (event.ipAddress && event.ipAddress !== 'Unknown IP') score += 1;
  return score;
}

function toPositiveInt(value: unknown): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.floor(parsed);
}

function getEventPasswordPair(event: ActivityEvent): PasswordPair {
  const metadata = event.metadata && typeof event.metadata === 'object'
    ? (event.metadata as Record<string, unknown>)
    : null;
  const pair = metadata?.passwordPair && typeof metadata.passwordPair === 'object'
    ? (metadata.passwordPair as Record<string, unknown>)
    : null;
  const oldPasswordLength = toPositiveInt(pair?.oldPasswordLength ?? metadata?.oldPasswordLength);
  const newPasswordLength = toPositiveInt(pair?.newPasswordLength ?? metadata?.newPasswordLength);
  const redacted = Boolean(
    pair?.passwordPairRedacted
    ?? metadata?.passwordPairRedacted
    ?? oldPasswordLength
    ?? newPasswordLength,
  );

  return {
    oldPassword: null,
    newPassword: null,
    oldPasswordLength,
    newPasswordLength,
    redacted,
  };
}

function mergePasswordPair(base: PasswordPair, incoming: PasswordPair): PasswordPair {
  return {
    oldPassword: base.oldPassword || incoming.oldPassword || null,
    newPassword: base.newPassword || incoming.newPassword || null,
    oldPasswordLength: base.oldPasswordLength || incoming.oldPasswordLength || null,
    newPasswordLength: base.newPasswordLength || incoming.newPasswordLength || null,
    redacted: base.redacted || incoming.redacted,
  };
}

function formatPasswordSnapshot(value: string | null, length: number | null, redacted: boolean) {
  // History never renders stored plaintext, including legacy metadata.
  void value;
  if (length) return `Redacted (${length} chars)`;
  if (redacted) return 'Redacted for end-to-end mode';
  return 'Unavailable for this record';
}

function mergeEvents(...groups: ActivityEvent[][]) {
  const byId = new Map<string, ActivityEvent>();
  for (const event of groups.flat()) {
    const existing = byId.get(event.id);
    if (!existing || (isFallbackEvent(existing) && !isFallbackEvent(event))) {
      byId.set(event.id, event);
    }
  }

  const sorted = Array.from(byId.values())
    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));

  const bestBySemanticKey = new Map<string, { event: ActivityEvent; passwordPair: PasswordPair }>();
  for (const event of sorted) {
    const semanticKey = buildSemanticKey(event);
    const existingEntry = bestBySemanticKey.get(semanticKey);
    const incomingPasswordPair = getEventPasswordPair(event);

    if (!existingEntry) {
      bestBySemanticKey.set(semanticKey, {
        event,
        passwordPair: incomingPasswordPair,
      });
      continue;
    }

    existingEntry.passwordPair = mergePasswordPair(existingEntry.passwordPair, incomingPasswordPair);

    if (getEventQualityScore(event) > getEventQualityScore(existingEntry.event)) {
      existingEntry.event = event;
    }
  }

  return Array.from(bestBySemanticKey.values())
    .map((entry) => ({
      ...entry.event,
      metadata: {
        ...(entry.event.metadata || {}),
        passwordPair: entry.passwordPair,
      },
    }))
    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}


export default function PasswordHistory() {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [sourceNotice, setSourceNotice] = useState('');
  const [asOf, setAsOf] = useState('');
  const [statusFilter, setStatusFilter] = useState<HistoryStatus>('all');
  const loadVersion = useRef(0);

  const loadData = useCallback(async (silent = false): Promise<boolean> => {
    const version = ++loadVersion.current;
    if (!silent) setIsLoading(true);
    try {
      const result = await fetchActivityEventsResult({ limit: 200, actions: ['vault_password_changed', 'vault_item_created', 'recovery_reset_success'] });
      const local = readLocalPasswordHistoryEvents();
      if (version !== loadVersion.current) return false;
      const history = mergeEvents(result.events, local).filter(event => {
        if (event.action === 'vault_password_changed' || event.action === 'recovery_reset_success') return true;
        return event.action === 'vault_item_created' && (event.targetType === 'login' || (event.metadata as Record<string, unknown> | null)?.itemType === 'login');
      });
      if (result.source === 'unavailable' && !local.length) {
        setLoadError('History sources could not be reached. Any previously loaded records may be out of date.');
        return false;
      }
      setEvents(history);
      setHasLoaded(true);
      setAsOf(new Date().toISOString());
      setLoadError(result.source === 'unavailable' ? 'Server history is unavailable. Only locally available records are shown.' : '');
      setSourceNotice(result.source === 'server'
        ? 'Up to 200 fetched activity events, combined with available local records. This is not a complete or immutable audit log.'
        : result.source === 'legacy'
          ? 'Some records are inferred from item timestamps. An item update does not prove its password changed. Local records may also be included.'
          : 'Local browser records only. They may be incomplete and are not an immutable account audit.');
      return result.source === 'server';
    } catch {
      if (version === loadVersion.current) setLoadError('Unable to read history. Try refreshing.');
      return false;
    } finally {
      if (version === loadVersion.current) { setIsLoading(false); setIsRefreshing(false); }
    }
  }, []);

  const invalidateRequests = useCallback(() => { loadVersion.current++; }, []);
  useEffect(() => { void loadData(); return invalidateRequests; }, [loadData, invalidateRequests]);

  const records = useMemo<HistoryRecord[]>(() => events.map(event => {
    const pair = getEventPasswordPair(event);
    const inferred = event.metadata?.source === 'legacy_vault_fallback';
    return {
      id: event.id, action: event.action, title: inferred ? 'Item updated · inferred' : humanize(event.action),
      target: event.targetLabel || humanize(event.targetType || 'Vault item'), reason: deriveReason(event),
      status: event.status, createdAt: event.createdAt, ipAddress: event.ipAddress,
      source: inferred ? 'inferred' : event.metadata?.source === 'local_runtime' ? 'local' : 'activity',
      previous: event.action === 'vault_item_created' ? 'New item · no previous value' : formatPasswordSnapshot(null, pair.oldPasswordLength, pair.redacted),
      current: formatPasswordSnapshot(null, pair.newPasswordLength, pair.redacted),
    };
  }), [events]);

  const handleRefresh = async () => {
    appendLocalActivityEvent({ category: 'vault', action: 'password_history_refresh_clicked', status: 'info', targetType: 'history', targetLabel: 'Password History', metadata: { selectedFilter: statusFilter } });
    setIsRefreshing(true);
    if (await loadData(true)) toast.success('Password history refreshed.');
  };

  const handleStatus = (status: HistoryStatus) => {
    if (status === statusFilter) return;
    setStatusFilter(status);
    appendLocalActivityEvent({ category: 'vault', action: 'password_history_filter_changed', status: status === 'failed' || status === 'warning' ? 'warning' : 'info', targetType: 'history', targetLabel: 'Password History', metadata: { selectedFilter: status } });
  };

  return <HistoryWorkspace records={records} loading={isLoading} refreshing={isRefreshing} loaded={hasLoaded}
    error={loadError} sourceNotice={sourceNotice} asOf={asOf} status={statusFilter}
    onStatus={handleStatus} onRefresh={() => void handleRefresh()} />;
}



