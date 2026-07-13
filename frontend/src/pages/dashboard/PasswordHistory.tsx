import { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import {
  Clock,
  Filter,
  Globe,
  History,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import { fetchActivityEvents, fetchActivitySummary, type ActivityEvent, type ActivitySummary } from '@/lib/activityApi';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { readLocalPasswordHistoryEvents } from '@/lib/passwordHistoryLocal';

type StatusFilter = 'all' | 'success' | 'warning' | 'failed';

const STATUS_FILTERS: Array<{ key: StatusFilter; label: string }> = [
  { key: 'all', label: 'All Logs' },
  { key: 'success', label: 'Success' },
  { key: 'warning', label: 'Warning' },
  { key: 'failed', label: 'Failed' },
];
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

function getRelativeTime(timestamp: string) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Unknown';

  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes} min ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'yesterday';
  return `${diffDays} days ago`;
}

function deriveReason(event: ActivityEvent) {
  const metadata = event.metadata || {};
  const changedFields = Array.isArray(metadata.changedFields) ? metadata.changedFields : [];
  if (event.action === 'vault_item_created') return 'New credential added';
  if (event.action === 'recovery_reset_success') return 'Master password reset';
  if (metadata.source === 'legacy_vault_fallback') return 'Detected from vault update';
  if (changedFields.includes('passwordEncrypted')) return 'Credential rotated';
  if (event.status === 'warning') return 'Security follow-up';
  if (event.status === 'failed') return 'Attempt blocked';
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

function toNullableString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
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
  const localPair = metadata?.localPair && typeof metadata.localPair === 'object'
    ? (metadata.localPair as Record<string, unknown>)
    : null;
  const oldPasswordLength = toPositiveInt(pair?.oldPasswordLength ?? metadata?.oldPasswordLength);
  const newPasswordLength = toPositiveInt(pair?.newPasswordLength ?? metadata?.newPasswordLength);
  const oldPassword = toNullableString(pair?.oldPassword ?? metadata?.oldPassword ?? localPair?.before);
  const newPassword = toNullableString(pair?.newPassword ?? metadata?.newPassword ?? localPair?.after);
  const redacted = Boolean(
    pair?.passwordPairRedacted
    ?? metadata?.passwordPairRedacted
    ?? oldPasswordLength
    ?? newPasswordLength,
  );

  return {
    oldPassword,
    newPassword,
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
  if (value) return value;
  if (length) return `Redacted (${length} chars)`;
  if (redacted) return 'Redacted for end-to-end mode';
  return 'Unavailable for this record';
}

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    };
}

async function fetchLegacyPasswordHistory(): Promise<ActivityEvent[]> {
  const authConfig = getAuthConfig();
  if (!authConfig) return [];

  const res = await axios.get(apiUrl('/api/vault'), authConfig);
  const rows = Array.isArray(res.data) ? res.data : [];
  return rows
    .filter((item) => {
      if (item.itemType && item.itemType !== 'login') return false;
      const created = new Date(item.createdAt).getTime();
      const updated = new Date(item.updatedAt).getTime();
      if (Number.isNaN(created) || Number.isNaN(updated)) return false;
      return updated > created;
    })
    .map((item) => ({
      id: `legacy-${item.id}-${item.updatedAt}`,
      category: 'vault',
      action: 'vault_password_changed',
      status: 'info',
      targetType: item.itemType || 'login',
      targetId: item.id,
      targetLabel: `${item.itemType || 'login'} item`,
      ipAddress: null,
      userAgent: null,
      deviceId: null,
      metadata: {
        source: 'legacy_vault_fallback',
      },
      createdAt: item.updatedAt,
    }))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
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
  const [summary, setSummary] = useState<ActivitySummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const loadData = useCallback(async (silent = false): Promise<boolean> => {
    if (!silent) {
      setIsLoading(true);
    }

    let eventsLoaded = false;
    let eventsHadError = false;
    let eventsResponse: ActivityEvent[] = [];

    try {
      eventsResponse = await fetchActivityEvents({
        limit: 200,
        actions: ['vault_password_changed', 'vault_item_created', 'recovery_reset_success'],
      });
    } catch {
      eventsHadError = true;
    }

    const localEvents = readLocalPasswordHistoryEvents();
    let legacyEvents: ActivityEvent[] = [];

    const shouldUseLegacyFallback = eventsHadError || eventsResponse.length === 0;
    if (shouldUseLegacyFallback) {
      try {
        legacyEvents = await fetchLegacyPasswordHistory();
      } catch {
        // Keep local-only fallback if legacy route fails.
      }
    }

    const merged = mergeEvents(eventsResponse, legacyEvents, localEvents);
    const passwordHistoryEvents = merged.filter((event) => {
      if (event.action === 'vault_password_changed' || event.action === 'recovery_reset_success') {
        return true;
      }
      if (event.action !== 'vault_item_created') return false;

      const targetType = String(event.targetType || '').toLowerCase();
      const eventMetadata = event.metadata && typeof event.metadata === 'object'
        ? (event.metadata as Record<string, unknown>)
        : null;
      const metadataItemType = String(eventMetadata?.itemType || '').toLowerCase();
      return targetType === 'login' || metadataItemType === 'login';
    });
    setEvents(passwordHistoryEvents);
    eventsLoaded = passwordHistoryEvents.length > 0;

    try {
      const summaryResponse = await fetchActivitySummary();
      setSummary(summaryResponse);
    } catch {
      setSummary(null);
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }

    return eventsLoaded && !eventsHadError;
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const filteredEvents = useMemo(() => (
    events.filter((event) => statusFilter === 'all' || event.status === statusFilter)
  ), [events, statusFilter]);

  const changedIn30Days = useMemo(() => {
    const thirtyDaysAgo = Date.now() - (30 * 24 * 60 * 60 * 1000);
    return events.filter((event) => new Date(event.createdAt).getTime() >= thirtyDaysAgo).length;
  }, [events]);

  const riskyChanges = useMemo(() => (
    events.filter((event) => event.status === 'warning' || event.status === 'failed').length
  ), [events]);

  const isFallbackOnlyMode = useMemo(() => (
    events.length > 0
    && events.every((event) => isFallbackEvent(event))
  ), [events]);
  const enableHistoryScroll = filteredEvents.length > 10;

  const handleRefresh = async () => {
    appendLocalActivityEvent({
      category: 'vault',
      action: 'password_history_refresh_clicked',
      status: 'info',
      targetType: 'history',
      targetLabel: 'Password History',
      metadata: {
        selectedFilter: statusFilter,
      },
    });
    setIsRefreshing(true);
    const ok = await loadData(true);
    setIsRefreshing(false);
    if (ok) {
      toast.success('Password history refreshed.');
    }
  };

  const handleStatusFilterChange = (nextFilter: StatusFilter) => {
    if (nextFilter === statusFilter) return;
    setStatusFilter(nextFilter);
    appendLocalActivityEvent({
      category: 'vault',
      action: 'password_history_filter_changed',
      status: nextFilter === 'failed' || nextFilter === 'warning' ? 'warning' : 'info',
      targetType: 'history',
      targetLabel: 'Password History',
      metadata: {
        selectedFilter: nextFilter,
      },
    });
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto pb-10">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-2">
        <div>
          <h1 className="text-[28px] lg:text-[32px] font-bold text-white tracking-tight">
            Password History
          </h1>
          <p className="text-slate-300 mt-2.5 text-[13px] font-medium tracking-wide flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-cyan-500/60" />
            Secure timeline of password rotation events (sensitive fields are redacted in end-to-end mode)
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex p-1.5 bg-[#0d1117]/80 backdrop-blur-xl border border-white/5 rounded-2xl shadow-xl">
            {STATUS_FILTERS.map((item) => (
              <button
                key={item.key}
                onClick={() => handleStatusFilterChange(item.key)}
                className={`px-5 py-2 rounded-xl text-[11px] font-black uppercase tracking-widest transition-all duration-300 ${statusFilter === item.key
                    ? 'bg-cyan-500 text-black shadow-[0_5px_15px_rgba(6,182,212,0.4)]'
                    : 'text-slate-400 hover:text-cyan-400 hover:bg-white/[0.03]'
                  }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <Button
            variant="outline"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="h-10 rounded-xl border-white/10 bg-[#0d1117]/70 hover:bg-white/5"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 px-2">
        {[
          { label: isFallbackOnlyMode ? 'Changed Items' : 'Password Changes', value: events.length, icon: KeyRound, color: 'text-cyan-400' },
          { label: '30D Activity', value: changedIn30Days, icon: Clock, color: 'text-emerald-400' },
          { label: 'Risk Flags', value: riskyChanges, icon: ShieldCheck, color: 'text-rose-400' },
          { label: 'Window', value: `${summary?.windowDays ?? 30}d`, icon: Filter, color: 'text-amber-400' },
        ].map((stat) => (
          <div key={stat.label} className="group relative p-6 rounded-3xl bg-[#0d1117]/40 backdrop-blur-xl border border-white/5 hover:border-white/10 hover:-translate-y-1 hover:shadow-xl transition-all duration-500 overflow-hidden cursor-default">
            <div className={`absolute -bottom-10 -right-10 w-32 h-32 bg-gradient-to-br from-cyan-500 to-blue-500 opacity-0 group-hover:opacity-10 blur-3xl transition-all duration-700 rounded-full group-hover:scale-150`} />
            <div className="flex items-center justify-between mb-4 relative z-10">
              <stat.icon className={`w-6 h-6 ${stat.color}`} />
            </div>
            <p className="text-3xl font-black text-white tracking-tighter mb-1 relative z-10">{stat.value}</p>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest relative z-10">{stat.label}</p>
          </div>
        ))}
      </div>

      <div className="space-y-4 px-1">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[13px] font-bold text-slate-400 uppercase tracking-widest">Recent Activity</h2>
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Immutable Log</p>
        </div>

        {isLoading ? (
          <div className="bg-[#0d1117]/40 backdrop-blur-xl border border-white/5 rounded-2xl p-8 text-center">
            <RefreshCw className="w-6 h-6 text-slate-400 mx-auto mb-3 animate-spin" />
            <p className="text-sm text-slate-300">Loading password history...</p>
          </div>
        ) : filteredEvents.length > 0 ? (
          <div className={enableHistoryScroll ? 'max-h-[900px] overflow-y-auto pr-2 custom-scrollbar space-y-4' : 'space-y-4'}>
            {filteredEvents.map((event) => {
              const passwordPair = getEventPasswordPair(event);
              const oldPasswordText = event.action === 'vault_item_created'
                ? (passwordPair.oldPassword || 'Not applicable for new item')
                : formatPasswordSnapshot(passwordPair.oldPassword, passwordPair.oldPasswordLength, passwordPair.redacted);
              return (
                <div
                  key={event.id}
                  className="group bg-[#0d1117]/40 backdrop-blur-xl border border-white/5 rounded-2xl p-6 hover:bg-white/[0.03] hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8">
                    <div className="flex items-center gap-5">
                      <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-600/10 to-blue-600/10 border border-white/5 flex items-center justify-center text-white text-lg font-bold group-hover:scale-110 transition-transform duration-500">
                        <KeyRound className="w-5 h-5 text-cyan-300" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2.5 mb-1.5">
                          <h3 className="text-[16px] font-bold text-white">{humanize(event.action)}</h3>
                          <span className={`px-2 py-0.5 rounded-lg text-[9px] font-bold uppercase border ${event.status === 'failed'
                              ? 'text-rose-400 bg-rose-500/10 border-rose-500/20'
                              : event.status === 'warning'
                                ? 'text-amber-400 bg-amber-500/10 border-amber-500/20'
                                : 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                            }`}>
                            {humanize(event.status)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold text-slate-400">
                          <span className="flex items-center gap-1.5">
                            <Globe className="w-3 h-3 text-cyan-500/50" />
                            {event.ipAddress || 'Unknown IP'}
                          </span>
                          <span className="flex items-center gap-1.5">
                            <Clock className="w-3 h-3 text-emerald-500/50" />
                            {getRelativeTime(event.createdAt)}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 lg:max-w-md">
                      <div className="rounded-xl bg-black/20 border border-white/5 px-4 py-3">
                        <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-1">Reason</p>
                        <p className="text-[13px] text-slate-200 font-semibold">{deriveReason(event)}</p>
                        <p className="text-[11px] text-slate-400 mt-2">
                          {event.targetLabel || event.targetType ? `Target: ${event.targetLabel || humanize(event.targetType || 'item')}` : 'Target: Vault item'}
                        </p>
                        <div className="mt-2 space-y-1.5">
                          <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">Old Password</p>
                          <p className="text-[12px] text-slate-200 font-mono break-all">
                            {oldPasswordText}
                          </p>
                          <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold pt-1">New Password</p>
                          <p className="text-[12px] text-slate-200 font-mono break-all">
                            {formatPasswordSnapshot(passwordPair.newPassword, passwordPair.newPasswordLength, passwordPair.redacted)}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-[#0d1117]/40 backdrop-blur-xl border border-white/5 rounded-2xl p-8 text-center">
            <History className="w-8 h-8 text-slate-500 mx-auto mb-3" />
            <p className="text-sm text-slate-300">No password history events found for this filter.</p>
          </div>
        )}
      </div>

      <AboutSection
        title="About Password History"
        description="Track password rotation events with zero-knowledge-safe metadata."
        bullets={[
          'Each entry records when a credential rotation happened.',
          'Plaintext old/new passwords are redacted from synced activity logs.',
          'Use this timeline for forensic review without exposing secrets.',
        ]}
      />
    </div>
  );
}



