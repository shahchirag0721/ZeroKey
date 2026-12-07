import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';

import { Button } from '@/components/ui/button';
import type { OrganizationActivityEvent } from '@/lib/organizationApi';

type AuditLogsPanelTabTarget = 'audit-logs' | 'security-center' | 'reports' | 'policies' | 'members' | 'shared-vaults';

interface OrganizationsAuditLogsPanelProps {
  activityEvents: OrganizationActivityEvent[];
  last24HourEventsCount: number;
  memberLifecycleAuditEventCount: number;
  isActivityLoading: boolean;
  onRefreshActivity: () => void;
  activeFocus: string | null;
  onNavigateToTab: (tab: AuditLogsPanelTabTarget, focus?: string) => void;
  onCopyCurrentViewLink: () => void;
  auditFocusLabel: string;
  focusedAuditEvents: OrganizationActivityEvent[];
  activityAccessBlocked: boolean;
  formatDateTime: (value: string | null) => string;
}

export function OrganizationsAuditLogsPanel({
  activityEvents,
  last24HourEventsCount,
  memberLifecycleAuditEventCount,
  isActivityLoading,
  onRefreshActivity,
  activeFocus,
  onNavigateToTab,
  onCopyCurrentViewLink,
  auditFocusLabel,
  focusedAuditEvents,
  activityAccessBlocked,
  formatDateTime,
}: OrganizationsAuditLogsPanelProps) {
  const adminEventsCount = activityEvents.filter((event) => (
    (event.actor?.role || '').toLowerCase() === 'admin'
    || (event.actor?.role || '').toLowerCase() === 'owner'
  )).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            Total events: <span className="text-foreground">{activityEvents.length}</span>
          </div>
          <div className="rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-700">
            Last 24h: {last24HourEventsCount}
          </div>
          <div className="rounded-lg border border-indigo-500/20 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-700">
            Admin events: {adminEventsCount}
          </div>
          <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700">
            Member lifecycle: {memberLifecycleAuditEventCount}
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          className="border-border bg-card text-foreground hover:bg-card"
          onClick={onRefreshActivity}
          disabled={isActivityLoading}
        >
          {isActivityLoading ? <ZeroKeyMark  className="h-4 w-4 mr-2" /> : null}
          Refresh Activity
        </Button>
      </div>
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Filter Shortcuts (This Page)</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-8 border-border bg-card px-3 text-xs text-foreground hover:bg-card"
              onClick={onCopyCurrentViewLink}
            >
              Copy view link
            </Button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs', 'recent')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'recent'
                ? 'border-violet-400/60 bg-violet-500/15 text-violet-700'
                : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
            }`}
          >
            Recent 24h
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              !activeFocus
                ? 'border-violet-400/60 bg-violet-500/15 text-violet-700'
                : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
            }`}
          >
            All Events
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs', 'admin')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'admin'
                ? 'border-violet-400/60 bg-violet-500/15 text-violet-700'
                : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
            }`}
          >
            Admin Only
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs', 'member-lifecycle')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'member-lifecycle'
                ? 'border-violet-400/60 bg-violet-500/15 text-violet-700'
                : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
            }`}
          >
            Member Lifecycle
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-[11px] uppercase tracking-[0.12em] text-muted-foreground">Open Panels</p>
          <button
            type="button"
            onClick={() => onNavigateToTab('security-center')}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
          >
            Open Security Center
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('reports', 'admin_activity')}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
          >
            Open Reports
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('policies')}
            className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-border hover:bg-card"
          >
            Open Policies
          </button>
        </div>
      </div>
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-700">
          Filter: {auditFocusLabel} ({focusedAuditEvents.length})
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('audit-logs')}>
            Clear
          </button>
        </div>
      ) : null}

      {activityAccessBlocked ? (
        <p className="text-sm text-amber-700">Manager/Admin/Owner role required for audit logs.</p>
      ) : focusedAuditEvents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-5">
          <p className="text-sm font-semibold text-foreground">No audit events yet.</p>
          <p className="mt-1 text-xs text-muted-foreground">Once members perform actions, organization audit stream will appear here.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="border-border bg-card text-foreground hover:bg-card"
              onClick={() => onNavigateToTab('members')}
            >
              Open Members
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-border bg-card text-foreground hover:bg-card"
              onClick={() => onNavigateToTab('shared-vaults')}
            >
              Open Shared Vaults
            </Button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="grid grid-cols-[170px_minmax(0,1.3fr)_120px_150px_minmax(0,1fr)] gap-3 border-b border-border px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            <p>Time</p>
            <p>Actor</p>
            <p>Role</p>
            <p>Action</p>
            <p>Target</p>
          </div>
          <div className="divide-y divide-white/10">
            {focusedAuditEvents.map((event) => (
              <div key={event.id} className="grid grid-cols-[170px_minmax(0,1.3fr)_120px_150px_minmax(0,1fr)] gap-3 px-4 py-3 text-sm">
                <p className="text-[12px] text-muted-foreground">{formatDateTime(event.createdAt)}</p>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-foreground">{event.actor?.email || 'system'}</p>
                  <p className="mt-1 truncate text-[11px] text-muted-foreground">memberId: {event.actor?.memberId || 'n/a'}</p>
                </div>
                <p className="text-[12px] text-muted-foreground">{event.actor?.role || 'n/a'}</p>
                <p className="text-[12px] font-medium text-cyan-700">{event.actionType}</p>
                <div className="min-w-0">
                  <p className="truncate text-[12px] text-muted-foreground">{event.targetType || 'n/a'}</p>
                  <p className="mt-1 truncate text-[11px] text-muted-foreground">{event.targetId || 'n/a'}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
