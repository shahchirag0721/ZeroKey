import { RefreshCw } from 'lucide-react';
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
          <div className="rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-xs text-slate-300">
            Total events: <span className="text-white">{activityEvents.length}</span>
          </div>
          <div className="rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-200">
            Last 24h: {last24HourEventsCount}
          </div>
          <div className="rounded-lg border border-indigo-500/20 bg-indigo-500/10 px-3 py-2 text-xs text-indigo-200">
            Admin events: {adminEventsCount}
          </div>
          <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            Member lifecycle: {memberLifecycleAuditEventCount}
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
          onClick={onRefreshActivity}
          disabled={isActivityLoading}
        >
          {isActivityLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
          Refresh Activity
        </Button>
      </div>
      <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.12em] text-slate-300">Filter Shortcuts (This Page)</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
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
                ? 'border-violet-400/60 bg-violet-500/15 text-violet-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Recent 24h
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              !activeFocus
                ? 'border-violet-400/60 bg-violet-500/15 text-violet-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            All Events
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs', 'admin')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'admin'
                ? 'border-violet-400/60 bg-violet-500/15 text-violet-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Admin Only
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('audit-logs', 'member-lifecycle')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'member-lifecycle'
                ? 'border-violet-400/60 bg-violet-500/15 text-violet-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Member Lifecycle
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Open Panels</p>
          <button
            type="button"
            onClick={() => onNavigateToTab('security-center')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Security Center
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('reports', 'admin_activity')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Reports
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('policies')}
            className="rounded-full border border-white/10 bg-slate-900/50 px-3 py-1 text-xs font-semibold text-slate-200 transition hover:border-white/25 hover:bg-slate-900/70"
          >
            Open Policies
          </button>
        </div>
      </div>
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-2 text-xs text-blue-100">
          Filter: {auditFocusLabel} ({focusedAuditEvents.length})
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('audit-logs')}>
            Clear
          </button>
        </div>
      ) : null}

      {activityAccessBlocked ? (
        <p className="text-sm text-amber-300">Manager/Admin/Owner role required for audit logs.</p>
      ) : focusedAuditEvents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-slate-950/35 p-5">
          <p className="text-sm font-semibold text-white">No audit events yet.</p>
          <p className="mt-1 text-xs text-slate-400">Once members perform actions, organization audit stream will appear here.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={() => onNavigateToTab('members')}
            >
              Open Members
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={() => onNavigateToTab('shared-vaults')}
            >
              Open Shared Vaults
            </Button>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/55 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
          <div className="grid grid-cols-[170px_minmax(0,1.3fr)_120px_150px_minmax(0,1fr)] gap-3 border-b border-white/10 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
            <p>Time</p>
            <p>Actor</p>
            <p>Role</p>
            <p>Action</p>
            <p>Target</p>
          </div>
          <div className="divide-y divide-white/10">
            {focusedAuditEvents.map((event) => (
              <div key={event.id} className="grid grid-cols-[170px_minmax(0,1.3fr)_120px_150px_minmax(0,1fr)] gap-3 px-4 py-3 text-sm">
                <p className="text-[12px] text-slate-400">{formatDateTime(event.createdAt)}</p>
                <div className="min-w-0">
                  <p className="truncate font-semibold text-white">{event.actor?.email || 'system'}</p>
                  <p className="mt-1 truncate text-[11px] text-slate-500">memberId: {event.actor?.memberId || 'n/a'}</p>
                </div>
                <p className="text-[12px] text-slate-300">{event.actor?.role || 'n/a'}</p>
                <p className="text-[12px] font-medium text-cyan-200">{event.actionType}</p>
                <div className="min-w-0">
                  <p className="truncate text-[12px] text-slate-300">{event.targetType || 'n/a'}</p>
                  <p className="mt-1 truncate text-[11px] text-slate-500">{event.targetId || 'n/a'}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
