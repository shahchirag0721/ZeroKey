import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import LoadingState from '@/components/LoadingState';
import { toast } from 'sonner';
import ActivityWorkspace, { type ActivityViewRecord } from '@/components/workspace/ActivityWorkspace';
import { fetchActivityEventsResult, fetchActivitySummary, type ActivityEvent, type ActivitySummary } from '@/lib/activityApi';
import { readLocalActivityEvents } from '@/lib/activityLocal';
import { createLockedPdf } from '@/lib/pdf/securePdf';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { ReportPasswordDialog } from '@/components/security/ReportPasswordDialog';

type ActivityFilter = 'all' | 'auth' | 'vault' | 'breach' | 'security' | 'recovery';

const EVENT_DEDUPE_WINDOW_MS = 30 * 1000;

function humanize(value: string) {
  return String(value || '')
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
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

function ensurePdfSpace(doc: Awaited<ReturnType<typeof createLockedPdf>>, y: number, minHeight: number) {
  const margin = 42;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (y + minHeight <= pageHeight - margin) {
    return y;
  }
  doc.addPage();
  return margin;
}

async function buildActivityReportPdf(params: {
  userPassword: string;
  generatedAt: Date;
  windowDays: number;
  filter: ActivityFilter;
  query: string;
  stats: ActivityExportStats;
  events: ActivityEvent[];
}) {
  const doc = await createLockedPdf({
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
  doc.text('This PDF is encrypted. Use the password you chose for this report.', margin, pageHeight - 34);
  doc.text('ZeroKey Password Manager', margin, pageHeight - 20);
  return doc;
}

export default function ActivityPage() {
  const { isUnlocked } = useVaultKey();
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [summary, setSummary] = useState<ActivitySummary | null>(null);
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [sourceNotice, setSourceNotice] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const loadVersion = useRef(0);
  const [windowAnchorMs, setWindowAnchorMs] = useState(() => Date.now());

  const loadActivity = useCallback(async (silent = false): Promise<boolean> => {
    const version = ++loadVersion.current;
    if (!silent) setIsLoading(true);
    try {
      const [eventsResult, summaryResult] = await Promise.allSettled([
        fetchActivityEventsResult({ limit: 500 }), fetchActivitySummary(),
      ]);
      const localEvents = readLocalActivityEvents();
      if (version !== loadVersion.current) return false;
      const result = eventsResult.status === 'fulfilled' ? eventsResult.value : { events: [], source: 'unavailable' };
      if (result.source === 'unavailable' && !localEvents.length) {
        setLoadError('Activity sources could not be reached. Previously loaded records may be out of date.');
        return false;
      }
      setEvents(mergeEvents(result.events, localEvents));
      setHasLoaded(true);
      setLoadError(result.source === 'unavailable' ? 'Server activity is unavailable. Only local browser records are shown.' : '');
      setSourceNotice(result.source === 'server' ? 'Up to 500 server events, combined with available local records.'
        : result.source === 'legacy' ? 'Item-timestamp fallback and available local records. Inferred updates are labelled.'
        : 'Local browser records only; account history may be incomplete.');
      setSummary(summaryResult.status === 'fulfilled' ? summaryResult.value : null);
      setWindowAnchorMs(Date.now());
      return result.source === 'server';
    } catch {
      if (version === loadVersion.current) setLoadError('Unable to read activity. Please refresh.');
      return false;
    } finally {
      if (version === loadVersion.current) { setIsLoading(false); setIsRefreshing(false); }
    }
  }, []);
  const invalidateRequests = useCallback(() => { loadVersion.current++; }, []);
  useEffect(() => { void loadActivity(); return invalidateRequests; }, [loadActivity, invalidateRequests]);

  const windowDays = summary?.windowDays || 30;
  const eventsInWindow = useMemo(() => {
    const lowerBound = windowAnchorMs - (windowDays * 24 * 60 * 60 * 1000);
    return events.filter((event) => {
      const createdAt = toMillis(event.createdAt);
      return Number.isFinite(createdAt) && createdAt >= lowerBound && createdAt <= windowAnchorMs;
    });
  }, [events, windowAnchorMs, windowDays]);

  const filteredEvents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return eventsInWindow.filter((event) => {
      if (filter !== 'all' && event.category !== filter) return false;
      const status = normalizeStatus(event.status) === 'error' ? 'failed' : normalizeStatus(event.status);
      if (statusFilter === 'attention' && !isAlertStatus(status)) return false;
      if (statusFilter !== 'all' && statusFilter !== 'attention' && status !== statusFilter) return false;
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
  }, [eventsInWindow, filter, searchQuery, statusFilter]);

  const stats = useMemo(() => {
    return {
      totalEvents: eventsInWindow.length,
      accessLogs: eventsInWindow.filter((event) => event.category === 'auth').length,
      vaultActions: eventsInWindow.filter((event) => event.category === 'vault').length,
      alertFlags: eventsInWindow.filter((event) => isAlertStatus(event.status)).length,
      passwordChanges: eventsInWindow.filter((event) => event.action === 'vault_password_changed').length,
    };
  }, [eventsInWindow]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    const ok = await loadActivity(true);
    setIsRefreshing(false);
    if (ok) {
      toast.success('Activity stream refreshed');
    }
  };

  const handleExport = async (pdfPassword: string) => {
    if (!filteredEvents.length) {
      toast.info('No events available to export.');
      return;
    }
    if (!isUnlocked) {
      toast.error('Unlock your vault before exporting a report.');
      return;
    }

    try {
      const doc = await buildActivityReportPdf({
        userPassword: pdfPassword,
        generatedAt: new Date(),
        windowDays,
        filter,
        query: [searchQuery.trim(), statusFilter !== 'all' ? `outcome: ${statusFilter}` : ''].filter(Boolean).join(' · '),
        stats,
        events: filteredEvents,
      });
      doc.save(buildActivityExportFilename());
      toast.success('Locked activity PDF downloaded.');
    } catch {
      toast.error('Unable to export activity report.');
    }
  };

  const toViewRecord = (event: ActivityEvent): ActivityViewRecord => ({
    id: event.id, category: event.category, action: event.action,
    title: event.metadata?.source === 'legacy_vault_fallback' ? 'Item updated · inferred' : humanize(event.action),
    detail: buildEventDetail(event), status: event.status, createdAt: event.createdAt,
    ipAddress: event.ipAddress, device: deriveDevice(event.userAgent),
    source: isLocalRuntimeEvent(event) ? 'Local browser record' : event.metadata?.source === 'legacy_vault_fallback' ? 'Inferred item update' : 'Activity record',
  });
  if (!hasLoaded && isLoading) return <LoadingState workspace title="Opening Activity" description="Loading your recent account activity." />;
  return <><ActivityWorkspace records={eventsInWindow.map(toViewRecord)} filtered={filteredEvents.map(toViewRecord)}
    loaded={hasLoaded} loading={isLoading} refreshing={isRefreshing} error={loadError} sourceNotice={sourceNotice}
    asOf={hasLoaded ? new Date(windowAnchorMs).toISOString() : ''} windowDays={windowDays}
    category={filter} query={searchQuery} status={statusFilter} onCategory={value => setFilter(value as ActivityFilter)}
    onQuery={setSearchQuery} onStatus={setStatusFilter} onRefresh={() => void handleRefresh()} onExport={() => {
      if (!isUnlocked) toast.error('Unlock your vault before exporting a report.');
      else if (!filteredEvents.length) toast.info('No events available to export.');
      else setExportDialogOpen(true);
    }} />
    {exportDialogOpen && isUnlocked && (
      <ReportPasswordDialog onClose={() => setExportDialogOpen(false)} onExport={handleExport} />
    )}
  </>;
}
