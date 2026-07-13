import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationDeviceSessionStats,
  OrganizationDeviceSessionSummary,
} from '@/lib/organizationApi';

type DeviceSessionTabTarget = 'device-sessions' | 'members' | 'identity';

interface OrganizationsDeviceSessionsPanelProps {
  activeFocus: string | null;
  policyDraft: {
    requireDeviceApproval: boolean;
    sessionTimeoutMinutes: number;
  };
  deviceSessionStats: OrganizationDeviceSessionStats;
  isDeviceSessionsLoading: boolean;
  includeRevokedDeviceSessions: boolean;
  onIncludeRevokedDeviceSessionsChange: (value: boolean) => void;
  onCopyCurrentViewLink: () => void;
  onNavigateToTab: (tab: DeviceSessionTabTarget, focus?: string) => void;
  onRefreshDeviceSessions: () => void;
  deviceSessionsAccessBlocked: boolean;
  focusedDeviceSessionRows: OrganizationDeviceSessionSummary[];
  formatDateTime: (value: string | null) => string;
  onRevokeDeviceSession: (sessionId: string) => void;
  deviceSessionActionBusyId: string;
  canRevokeDeviceSessions: boolean;
}

export function OrganizationsDeviceSessionsPanel({
  activeFocus,
  policyDraft,
  deviceSessionStats,
  isDeviceSessionsLoading,
  includeRevokedDeviceSessions,
  onIncludeRevokedDeviceSessionsChange,
  onCopyCurrentViewLink,
  onNavigateToTab,
  onRefreshDeviceSessions,
  deviceSessionsAccessBlocked,
  focusedDeviceSessionRows,
  formatDateTime,
  onRevokeDeviceSession,
  deviceSessionActionBusyId,
  canRevokeDeviceSessions,
}: OrganizationsDeviceSessionsPanelProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-slate-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.12em] text-slate-300">Filter Shortcuts (This Page)</p>
          <Button
            type="button"
            variant="outline"
            className="h-8 border-white/10 bg-slate-900/60 px-3 text-xs text-slate-200 hover:bg-slate-900"
            onClick={onCopyCurrentViewLink}
          >
            Copy view link
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateToTab('device-sessions', 'active')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'active'
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('device-sessions', 'expired')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'expired'
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Expired
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('device-sessions', 'revoked')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'revoked'
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            Revoked
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('device-sessions')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              !activeFocus
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-100'
                : 'border-white/10 bg-slate-900/50 text-slate-200 hover:border-white/25 hover:bg-slate-900/70'
            }`}
          >
            All Sessions
          </button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-3 text-xs text-sky-100">
          <p className="uppercase tracking-[0.12em] opacity-80">Device Approval</p>
          <p className="mt-2 text-sm font-semibold text-white">
            {policyDraft.requireDeviceApproval ? 'Required' : 'Optional'}
          </p>
        </div>
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-100">
          <p className="uppercase tracking-[0.12em] opacity-80">Active Sessions</p>
          <p className="mt-2 text-sm font-semibold text-white">{deviceSessionStats.active}</p>
          <p className="mt-1 text-[11px] text-indigo-100/80">Total: {deviceSessionStats.total}</p>
        </div>
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-100">
          <p className="uppercase tracking-[0.12em] opacity-80">Unique Devices</p>
          <p className="mt-2 text-sm font-semibold text-white">{deviceSessionStats.uniqueDevices}</p>
          <p className="mt-1 text-[11px] text-cyan-100/80">Members: {deviceSessionStats.membersWithSessions}</p>
        </div>
        <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-3 text-xs text-rose-100">
          <p className="uppercase tracking-[0.12em] opacity-80">Expired / Revoked</p>
          <p className="mt-2 text-sm font-semibold text-white">
            {deviceSessionStats.expired} / {deviceSessionStats.revoked}
          </p>
          <p className="mt-1 text-[11px] text-rose-100/80">Session timeout: {policyDraft.sessionTimeoutMinutes} min</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
          onClick={onRefreshDeviceSessions}
          disabled={isDeviceSessionsLoading}
        >
          {isDeviceSessionsLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
          Refresh Device Sessions
        </Button>
        <label className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-xs text-slate-300">
          Include revoked
          <Switch checked={includeRevokedDeviceSessions} onCheckedChange={onIncludeRevokedDeviceSessionsChange} />
        </label>
      </div>

      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
          Filter: {activeFocus} ({focusedDeviceSessionRows.length})
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('device-sessions')}>
            Clear
          </button>
        </div>
      ) : null}

      {deviceSessionsAccessBlocked ? (
        <p className="text-sm text-amber-300">Manager/Admin/Owner role required for device/session visibility.</p>
      ) : focusedDeviceSessionRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-slate-950/35 p-5">
          <p className="text-sm font-semibold text-white">No organization sessions found yet.</p>
          <p className="mt-1 text-xs text-slate-400">Sessions appear after members login from approved browsers/devices.</p>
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
              onClick={() => onNavigateToTab('identity')}
            >
              Open Identity
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {focusedDeviceSessionRows.map((session) => (
            <div key={session.sessionId} className="rounded-lg border border-white/10 bg-slate-950/50 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-white font-semibold">{session.memberEmail || session.memberId}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    role:{session.memberRole} | member status:{session.memberStatus} | session:{session.sessionId}
                  </p>
                  <p className="text-xs text-slate-400">
                    device:{session.deviceLabel || session.deviceId || 'unknown'}{session.deviceNumber ? ` (#${session.deviceNumber})` : ''} | last seen:{formatDateTime(session.lastSeenAt)}
                  </p>
                  <p className="text-xs text-slate-500">
                    created:{formatDateTime(session.createdAt)} | expires:{formatDateTime(session.expiresAt)} | status:{session.status}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-[0.12em] ${session.status === 'active'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : session.status === 'expired'
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                    }`}>
                    {session.status}
                  </span>
                  {session.status === 'active' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-rose-500/35 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20"
                      onClick={() => onRevokeDeviceSession(session.sessionId)}
                      disabled={deviceSessionActionBusyId === session.sessionId || !canRevokeDeviceSessions}
                    >
                      {deviceSessionActionBusyId === session.sessionId ? <RefreshCw className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                      Revoke
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
