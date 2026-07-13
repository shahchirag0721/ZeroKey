import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  Download,
  Filter,
  Globe,
  History,
  Info,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import {
  fetchActivityEvents,
  fetchActivitySummary,
  type ActivityEvent,
  type ActivitySummary,
} from '@/lib/activityApi';
import { readLocalActivityEvents } from '@/lib/activityLocal';
import { createLockedPdf } from '@/lib/pdf/securePdf';
import { useVaultKey } from '@/contexts/VaultKeyContext';

type ActivityFilter = 'all' | 'auth' | 'vault' | 'breach' | 'security' | 'recovery';

const FILTER_OPTIONS: Array<{ value: ActivityFilter; label: string }> = [
  { value: 'all', label: 'All Activity' },
  { value: 'auth', label: 'Access Logs' },
  { value: 'vault', label: 'Vault Actions' },
  { value: 'breach', label: 'Breach Monitor' },
  { value: 'security', label: 'Security' },
  { value: 'recovery', label: 'Recovery' },
];

const STATUS_STYLE: Record<string, { container: string; text: string; dot: string; glow: string; border: string }> = {
  success: {
    container: 'bg-emerald-500/10',
    border: 'border flex items-center border-emerald-500/20',
    text: 'text-emerald-400',
    dot: 'bg-emerald-400',
    glow: 'shadow-[0_0_15px_rgba(52,211,153,0.3)]',
  },
  info: {
    container: 'bg-cyan-500/10',
    border: 'border border-cyan-500/20',
    text: 'text-cyan-400',
    dot: 'bg-cyan-400',
    glow: 'shadow-[0_0_15px_rgba(34,211,238,0.3)]',
  },
  warning: {
    container: 'bg-amber-500/10',
    border: 'border border-amber-500/20',
    text: 'text-amber-400',
    dot: 'bg-amber-400',
    glow: 'shadow-[0_0_15px_rgba(251,191,36,0.3)]',
  },
  failed: {
    container: 'bg-rose-500/10',
    border: 'border border-rose-500/20',
    text: 'text-rose-400',
    dot: 'bg-rose-400',
    glow: 'shadow-[0_0_15px_rgba(244,63,94,0.3)]',
  },
};
const EVENT_DEDUPE_WINDOW_MS = 30 * 1000;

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

function deriveDevice(userAgent: string | null) {
  if (!userAgent) return 'Unknown device';
  if (userAgent.includes('Windows')) return 'Windows device';
  if (userAgent.includes('Macintosh') || userAgent.includes('Mac OS')) return 'macOS device';
  if (userAgent.includes('iPhone')) return 'iPhone';
  if (userAgent.includes('Android')) return 'Android device';
  if (userAgent.includes('Linux')) return 'Linux device';
  return 'Web device';
}

function buildEventDetail(event: ActivityEvent) {
  if (event.targetLabel) return event.targetLabel;
  if (event.targetType) return `${humanize(event.targetType)} record`;
  return 'Account activity event';
}

function getStatusStyle(status: string) {
  return STATUS_STYLE[normalizeStatus(status)] || STATUS_STYLE.info;
}

function toMillis(timestamp: string) {
  const value = new Date(timestamp).getTime();
  return Number.isNaN(value) ? Number.NaN : value;
}

function normalizeStatus(status: string | null | undefined) {
  return String(status || '').trim().toLowerCase();
}

function isAlertStatus(status: string | null | undefined) {
  const normalized = normalizeStatus(status);
  return normalized === 'warning' || normalized === 'failed' || normalized === 'error';
}

function isLocalRuntimeEvent(event: ActivityEvent) {
  return event.metadata?.source === 'local_runtime_activity';
}

function buildEventMergeKey(event: ActivityEvent) {
  const ts = toMillis(event.createdAt);
  const bucket = Number.isFinite(ts) ? Math.floor(ts / EVENT_DEDUPE_WINDOW_MS) : event.createdAt;
  const targetKey = event.targetId
    ? `id:${event.targetId}`
    : event.targetLabel
      ? `label:${String(event.targetLabel).toLowerCase()}`
      : `type:${event.targetType || 'item'}`;
  return `${event.category}|${event.action}|${event.status}|${targetKey}|${bucket}`;
}

function eventQualityScore(event: ActivityEvent) {
  let score = isLocalRuntimeEvent(event) ? 1 : 3;
  if (event.ipAddress) score += 1;
  if (event.userAgent) score += 1;
  return score;
}

function mergeEvents(primary: ActivityEvent[], secondary: ActivityEvent[]) {
  const byId = new Map<string, ActivityEvent>();
  for (const event of [...primary, ...secondary]) {
    const existing = byId.get(event.id);
    if (!existing || (isLocalRuntimeEvent(existing) && !isLocalRuntimeEvent(event))) {
      byId.set(event.id, event);
    }
  }

  const sorted = Array.from(byId.values())
    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  const bestByMergeKey = new Map<string, ActivityEvent>();

  for (const event of sorted) {
    const key = buildEventMergeKey(event);
    const existing = bestByMergeKey.get(key);
    if (!existing || eventQualityScore(event) > eventQualityScore(existing)) {
      bestByMergeKey.set(key, event);
    }
  }

  return Array.from(bestByMergeKey.values())
    .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
}

type ActivityExportStats = {
  totalEvents: number;
  accessLogs: number;
  vaultActions: number;
  alertFlags: number;
  passwordChanges: number;
};

function buildActivityExportFilename() {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `zerokey-activity-report-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.pdf`;
}

function ensurePdfSpace(doc: ReturnType<typeof createLockedPdf>, y: number, minHeight: number) {
  const margin = 42;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y + minHeight <= pageHeight - margin) {
    return y;
  }
  doc.addPage();
  return margin;
}

function buildActivityReportPdf(params: {
  userPassword: string;
  generatedAt: Date;
  windowDays: number;
  filter: ActivityFilter;
  query: string;
  stats: ActivityExportStats;
  events: ActivityEvent[];
}) {
  const doc = createLockedPdf({
    userPassword: params.userPassword,
    title: 'ZeroKey Activity Timeline Report',
    subject: 'Audit trail export',
    keywords: 'zerokey,activity,audit,security',
    creator: 'ZeroKey Activity Timeline',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;

  doc.setFillColor(9, 18, 36);
  doc.rect(0, 0, pageWidth, 120, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(24);
  doc.text('ZeroKey Activity Timeline Report', margin, 50);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(`Generated: ${params.generatedAt.toLocaleString()}`, margin, 74);
  doc.text(`Window: Last ${params.windowDays} days | Filter: ${params.filter.toUpperCase() || 'ALL'}`, margin, 92);

  let y = 146;
  doc.setFillColor(235, 245, 255);
  doc.roundedRect(margin, y, contentWidth, 58, 10, 10, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('About this report', margin + 12, y + 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    `Security and account events from your timeline. Search: ${params.query || 'none'}`,
    margin + 12,
    y + 42,
  );

  y += 76;
  const statRows = [
    ['Total Events', String(params.stats.totalEvents)],
    ['Access Logs', String(params.stats.accessLogs)],
    ['Vault Actions', String(params.stats.vaultActions)],
    ['Password Changes', String(params.stats.passwordChanges)],
    ['Alert Flags', String(params.stats.alertFlags)],
  ];
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('Summary', margin, y);
  y += 14;
  statRows.forEach(([label, value]) => {
    y = ensurePdfSpace(doc, y, 26);
    doc.setFillColor(244, 247, 251);
    doc.roundedRect(margin, y, contentWidth, 22, 6, 6, 'F');
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(10);
    doc.text(label, margin + 12, y + 15);
    doc.setTextColor(15, 23, 42);
    doc.text(value, pageWidth - margin - 12, y + 15, { align: 'right' });
    y += 28;
  });

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text('Event Log', margin, y);
  y += 14;

  const maxEvents = 250;
  const events = params.events.slice(0, maxEvents);
  events.forEach((event) => {
    const detail = buildEventDetail(event);
    const status = normalizeStatus(event.status) || 'info';
    const statusLabel = status.toUpperCase();
    const heading = `${humanize(event.category)} | ${humanize(event.action)}`;
    const body = doc.splitTextToSize(
      `${detail} | ${new Date(event.createdAt).toLocaleString()}`,
      contentWidth - 24,
    ) as string[];
    const blockHeight = 34 + body.length * 11;
    y = ensurePdfSpace(doc, y, blockHeight + 10);

    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, y, contentWidth, blockHeight, 8, 8, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, contentWidth, blockHeight, 8, 8, 'S');
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(heading, margin + 12, y + 18);
    doc.setTextColor(30, 64, 175);
    doc.setFontSize(9);
    doc.text(statusLabel, pageWidth - margin - 12, y + 18, { align: 'right' });

    doc.setTextColor(51, 65, 85);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    let lineY = y + 32;
    body.forEach((line) => {
      doc.text(String(line), margin + 12, lineY);
      lineY += 11;
    });
    y += blockHeight + 10;
  });

  if (params.events.length > maxEvents) {
    y = ensurePdfSpace(doc, y, 28);
    doc.setTextColor(180, 83, 9);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(`Export limited to first ${maxEvents} events for PDF readability.`, margin, y + 12);
  }

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('This PDF is encrypted. Use your master passphrase to unlock.', margin, pageHeight - 34);
  doc.text('ZeroKey Password Manager', margin, pageHeight - 20);
  return doc;
}

export default function ActivityPage() {
  const { getSessionMasterPassphrase } = useVaultKey();
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [summary, setSummary] = useState<ActivitySummary | null>(null);
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isUnavailable, setIsUnavailable] = useState(false);
  const [windowAnchorMs, setWindowAnchorMs] = useState(() => Date.now());

  const loadActivity = useCallback(async (silent = false): Promise<boolean> => {
    if (!silent) {
      setIsLoading(true);
    }

    const [eventsResult, summaryResult] = await Promise.allSettled([
      fetchActivityEvents({ limit: 500 }),
      fetchActivitySummary(),
    ]);
    const localEvents = readLocalActivityEvents();

    const eventsLoaded = eventsResult.status === 'fulfilled';
    if (eventsLoaded) {
      setEvents(mergeEvents(eventsResult.value, localEvents));
      setIsUnavailable(false);
    } else {
      setEvents(localEvents);
      setIsUnavailable(true);
    }

    if (summaryResult.status === 'fulfilled') {
      setSummary(summaryResult.value);
    } else {
      setSummary(null);
    }
    setWindowAnchorMs(Date.now());

    if (!silent) {
      setIsLoading(false);
    }

    return eventsLoaded;
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadActivity(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadActivity]);

  const windowDays = summary?.windowDays || 30;
  const eventsInWindow = useMemo(() => {
    const lowerBound = windowAnchorMs - (windowDays * 24 * 60 * 60 * 1000);
    return events.filter((event) => {
      const createdAt = toMillis(event.createdAt);
      return Number.isFinite(createdAt) && createdAt >= lowerBound;
    });
  }, [events, windowAnchorMs, windowDays]);

  const filteredEvents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return eventsInWindow.filter((event) => {
      if (filter !== 'all' && event.category !== filter) return false;
      if (!query) return true;

      const haystack = [
        event.category,
        event.action,
        event.targetType || '',
        event.targetLabel || '',
        event.ipAddress || '',
        event.userAgent || '',
        event.status || '',
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(query);
    });
  }, [eventsInWindow, filter, searchQuery]);

  const stats = useMemo(() => {
    return {
      totalEvents: eventsInWindow.length,
      accessLogs: eventsInWindow.filter((event) => event.category === 'auth').length,
      vaultActions: eventsInWindow.filter((event) => event.category === 'vault').length,
      alertFlags: eventsInWindow.filter((event) => isAlertStatus(event.status)).length,
      passwordChanges: eventsInWindow.filter((event) => event.action === 'vault_password_changed').length,
    };
  }, [eventsInWindow]);

  const latestAlert = useMemo(() => {
    return eventsInWindow.find((event) => isAlertStatus(event.status)) || null;
  }, [eventsInWindow]);
  const enableRecentActivityScroll = filteredEvents.length > 15;

  const handleRefresh = async () => {
    setIsRefreshing(true);
    const ok = await loadActivity(true);
    setIsRefreshing(false);
    if (ok) {
      toast.success('Activity stream refreshed');
    }
  };

  const handleExport = () => {
    if (!filteredEvents.length) {
      toast.info('No events available to export.');
      return;
    }
    const pdfPassword = (getSessionMasterPassphrase() || '').trim();
    if (!pdfPassword) {
      toast.error('Unlock vault once with master passphrase, then export locked PDF.');
      return;
    }

    try {
      const doc = buildActivityReportPdf({
        userPassword: pdfPassword,
        generatedAt: new Date(),
        windowDays,
        filter,
        query: searchQuery.trim(),
        stats,
        events: filteredEvents,
      });
      doc.save(buildActivityExportFilename());
      toast.success('Locked activity PDF downloaded.');
    } catch {
      toast.error('Unable to export activity report.');
    }
  };

  return (
    <div className="max-w-[1300px] mx-auto space-y-8 pb-12 px-2 sm:px-4 fade-in animate-in duration-700">
      {/* Header section with glowing elements */}
      <div className="relative flex flex-col md:flex-row md:items-end justify-between gap-6 px-1 z-10">
        <div className="absolute -top-10 -left-10 w-48 h-48 bg-cyan-600/10 blur-[80px] rounded-full pointer-events-none" />
        
        <div className="relative">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight drop-shadow-sm">
            Activity Timeline
          </h1>
          <div className="mt-2.5 flex items-center gap-2.5 text-[0.85rem] font-semibold text-slate-400">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.8)]"></span>
            </span>
            Real-time audit records across auth, vault, and security
          </div>
        </div>

        <div className="flex items-center gap-3 relative">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="group relative bg-[#0a1122]/80 backdrop-blur-md border-white/10 h-11 px-5 rounded-xl text-[0.75rem] font-bold uppercase tracking-widest text-slate-300 hover:text-white hover:border-cyan-500/30 hover:bg-cyan-500/5 transition-all overflow-hidden"
          >
            <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent opacity-0 group-hover:opacity-100" />
            <RefreshCw className={`w-4 h-4 mr-2 ${isRefreshing ? 'animate-spin text-cyan-400' : 'text-slate-400 group-hover:text-cyan-400 transition-colors'}`} />
            Sync Logs
          </Button>
          <Button
            onClick={handleExport}
            className="group relative h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 text-white font-bold text-[0.75rem] uppercase tracking-widest hover:from-blue-500 hover:to-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.15)] hover:shadow-[0_0_25px_rgba(6,182,212,0.3)] transition-all overflow-hidden"
          >
            <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out" />
            <span className="relative flex items-center z-10">
              <Download className="w-4 h-4 mr-2" />
              Export PDF
            </span>
          </Button>
        </div>
      </div>

      {/* Stats Grid - Clean Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 relative z-10">
        {[
          { label: 'Total Events', value: stats.totalEvents, icon: History, color: 'text-blue-300' },
          { label: 'Access Logs', value: stats.accessLogs, icon: Activity, color: 'text-indigo-300' },
          { label: 'Vault Actions', value: stats.vaultActions, icon: Info, color: 'text-cyan-300' },
          { label: 'Password Changes', value: stats.passwordChanges, icon: Filter, color: 'text-fuchsia-300' },
          { label: 'Alert Flags', value: stats.alertFlags, icon: AlertTriangle, color: 'text-amber-300' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl border border-white/10 bg-[#0a1122]/70 backdrop-blur-md p-4 transition-colors hover:border-white/20 hover:bg-[#0a1122]/80"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">{stat.label}</p>
              <stat.icon className={`w-4 h-4 ${stat.color}`} />
            </div>
            <p className="mt-2 text-2xl font-bold text-white tracking-tight">{stat.value.toLocaleString()}</p>
          </div>
        ))}
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col lg:flex-row gap-5 items-center justify-between border-y border-white/5 py-6 my-2 relative z-10">
        <div className="flex flex-wrap gap-2.5 w-full lg:w-auto">
          {FILTER_OPTIONS.map((option) => {
            const active = filter === option.value;
            return (
              <button
                key={option.value}
                onClick={() => setFilter(option.value)}
                className={`px-4 py-2.5 rounded-xl text-[0.7rem] font-bold uppercase tracking-widest transition-all duration-300 border ${
                  active
                    ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300 shadow-[0_0_15px_rgba(6,182,212,0.15)] ring-1 ring-cyan-500/20'
                    : 'bg-[#0a1122]/50 border-white/10 text-slate-400 hover:text-white hover:bg-white/5 hover:border-white/20'
                  }`}
              >
                {option.label}
              </button>
            )
          })}
        </div>
        
        <div className="relative w-full lg:w-80 group">
          <div className="absolute -inset-0.5 bg-gradient-to-r from-blue-500/20 to-cyan-500/20 rounded-xl blur opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 group-focus-within:text-cyan-400 transition-colors" />
            <Input
              type="text"
              placeholder="Search activity by keyword, IP..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="pl-11 h-12 w-full bg-[#0a1122]/90 backdrop-blur-xl border-white/10 rounded-xl focus:border-cyan-500/50 focus:ring-1 focus:ring-cyan-500/50 text-[0.9rem] font-medium text-white placeholder:text-slate-600 transition-all shadow-inner"
            />
          </div>
        </div>
      </div>

      {/* Activity List */}
      <div className="bg-[#0a1122]/60 backdrop-blur-2xl border border-white/10 rounded-3xl p-5 sm:p-6 shadow-2xl relative z-10">
        <div className="flex items-center justify-between gap-3 mb-5">
          <h2 className="text-xs font-black text-slate-300 uppercase tracking-[0.2em]">Recent Activity Log</h2>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <p className="text-[0.65rem] text-slate-300 uppercase tracking-widest font-bold">
              {windowDays} Day Window
            </p>
          </div>
        </div>

        <div>
          {isUnavailable && (
            <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-3">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <p className="text-sm text-amber-300">
                Activity server unavailable. Showing cached events.
              </p>
            </div>
          )}

          {isLoading ? (
            <div className="text-center py-14 border border-white/10 rounded-2xl bg-white/[0.01]">
              <div className="relative w-12 h-12 mx-auto mb-4">
                <div className="absolute inset-0 border-t-2 border-cyan-500 rounded-full animate-spin" />
                <Activity className="absolute inset-0 m-auto w-5 h-5 text-slate-400" />
              </div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">Loading Activity</p>
            </div>
          ) : filteredEvents.length > 0 ? (
            <div className={`${enableRecentActivityScroll ? 'max-h-[78vh] overflow-y-auto pr-2 custom-scrollbar' : ''}`}>
              <div className="space-y-2">
                {filteredEvents.map((event) => {
                  const style = getStatusStyle(event.status || 'info');
                  return (
                    <div key={event.id} className="rounded-xl border border-white/10 bg-black/20 px-4 py-3 hover:bg-black/30 transition-colors">
                      <div className="flex flex-col xl:flex-row xl:items-center gap-3 xl:gap-4">
                        <div className="min-w-0 xl:w-[330px]">
                          <p className="text-sm font-semibold text-white truncate">{humanize(event.action)}</p>
                          <div className="mt-1 flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded text-[0.62rem] font-black uppercase tracking-wider ${style.container} ${style.text} border border-white/10`}>
                              {humanize(event.category)}
                            </span>
                            <span className={`text-[0.65rem] font-bold uppercase tracking-widest ${style.text}`}>
                              {humanize(event.status)}
                            </span>
                          </div>
                        </div>

                        <div className="flex-1 grid grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <p className="text-[0.62rem] font-extrabold text-slate-500 uppercase tracking-widest">Time</p>
                            <p className="text-sm text-slate-300">{getRelativeTime(event.createdAt)}</p>
                          </div>
                          <div>
                            <p className="text-[0.62rem] font-extrabold text-slate-500 uppercase tracking-widest">Details</p>
                            <p className="text-sm text-slate-300 truncate" title={buildEventDetail(event)}>{buildEventDetail(event)}</p>
                          </div>
                          <div>
                            <p className="text-[0.62rem] font-extrabold text-slate-500 uppercase tracking-widest">Device</p>
                            <p className="text-sm text-slate-300 truncate" title={event.userAgent || 'Unknown device'}>{deriveDevice(event.userAgent)}</p>
                          </div>
                          <div>
                            <p className="text-[0.62rem] font-extrabold text-slate-500 uppercase tracking-widest">IP</p>
                            <p className="text-sm text-slate-300 truncate">{event.ipAddress || 'Unknown IP'}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="text-center py-14 border border-white/10 border-dashed rounded-2xl bg-white/[0.01]">
              <p className="text-base font-bold text-white mb-1">No Events Found</p>
              <p className="text-sm text-slate-400">Current filter ya search ke hisaab se koi event nahi mila.</p>
              <Button
                variant="outline"
                onClick={() => { setFilter('all'); setSearchQuery(''); }}
                className="mt-5 bg-white/5 border-white/10 text-white hover:bg-white/10 hover:border-white/20"
              >
                Clear Filters
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6 relative z-10">
        {latestAlert ? (
          <div className="p-6 rounded-3xl bg-gradient-to-br from-rose-500/10 to-rose-900/10 border border-rose-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-5 group hover:border-rose-500/40 transition-colors shadow-lg shadow-rose-500/5">
            <div className="flex items-start sm:items-center gap-5">
              <div className="w-12 h-12 rounded-xl bg-rose-500/20 border border-rose-500/30 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform duration-500 shadow-[0_0_15px_rgba(244,63,94,0.4)]">
                <ShieldAlert className="w-6 h-6 text-rose-400" />
              </div>
              <div>
                <h3 className="text-[1.1rem] text-rose-300 font-bold mb-1 tracking-tight">{humanize(latestAlert.action)}</h3>
                <p className="text-[0.7rem] text-rose-400/80 uppercase tracking-widest font-bold flex items-center gap-2">
                  <Globe className="w-3 h-3" /> {latestAlert.ipAddress || 'Unknown IP'} 
                  <span className="w-1 h-1 rounded-full bg-rose-500/50" />
                  <Clock className="w-3 h-3" /> {getRelativeTime(latestAlert.createdAt)}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="p-6 rounded-3xl bg-gradient-to-br from-emerald-500/10 to-emerald-900/10 border border-emerald-500/20 flex items-center gap-5 group hover:border-emerald-500/40 transition-colors shadow-lg shadow-emerald-500/5">
            <div className="w-12 h-12 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform duration-500 shadow-[0_0_15px_rgba(16,185,129,0.3)]">
              <ShieldCheck className="w-6 h-6 text-emerald-400" />
            </div>
            <div>
              <h3 className="text-[1.1rem] text-emerald-300 font-bold mb-1 tracking-tight">System Secure</h3>
              <p className="text-[0.7rem] text-emerald-400/80 uppercase tracking-widest font-bold">
                No recent warnings or failed events detected.
              </p>
            </div>
          </div>
        )}

        {/* Keeping About section embedded directly or as component */}
        <div className="bg-[#0a1122]/60 backdrop-blur-xl border border-white/10 rounded-3xl overflow-hidden hidden md:block">
          <AboutSection
            title="Activity Audit"
            description="Your security trail."
            bullets={[
              'Events are strictly end-to-end encrypted.',
              'Logs automatically expire after the window.',
            ]}
          />
        </div>
      </div>
    </div>
  );
}
