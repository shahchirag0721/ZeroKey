import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';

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
      <div className="rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-[0.12em] text-muted-foreground">Filter Shortcuts (This Page)</p>
          <Button
            type="button"
            variant="outline"
            className="h-8 border-border bg-card px-3 text-xs text-foreground hover:bg-card"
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
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-700'
                : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
            }`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('device-sessions', 'expired')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'expired'
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-700'
                : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
            }`}
          >
            Expired
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('device-sessions', 'revoked')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              activeFocus === 'revoked'
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-700'
                : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
            }`}
          >
            Revoked
          </button>
          <button
            type="button"
            onClick={() => onNavigateToTab('device-sessions')}
            className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
              !activeFocus
                ? 'border-sky-400/60 bg-sky-500/15 text-sky-700'
                : 'border-border bg-card text-foreground hover:border-border hover:bg-card'
            }`}
          >
            All Sessions
          </button>
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-lg border border-sky-500/25 bg-sky-500/10 px-3 py-3 text-xs text-sky-700">
          <p className="uppercase tracking-[0.12em] opacity-80">Device Approval</p>
          <p className="mt-2 text-sm font-semibold text-foreground">
            {policyDraft.requireDeviceApproval ? 'Required' : 'Optional'}
          </p>
        </div>
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-700">
          <p className="uppercase tracking-[0.12em] opacity-80">Active Sessions</p>
          <p className="mt-2 text-sm font-semibold text-foreground">{deviceSessionStats.active}</p>
          <p className="mt-1 text-[11px] text-indigo-700">Total: {deviceSessionStats.total}</p>
        </div>
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-700">
          <p className="uppercase tracking-[0.12em] opacity-80">Unique Devices</p>
          <p className="mt-2 text-sm font-semibold text-foreground">{deviceSessionStats.uniqueDevices}</p>
          <p className="mt-1 text-[11px] text-cyan-700">Members: {deviceSessionStats.membersWithSessions}</p>
        </div>
        <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-3 text-xs text-rose-700">
          <p className="uppercase tracking-[0.12em] opacity-80">Expired / Revoked</p>
          <p className="mt-2 text-sm font-semibold text-foreground">
            {deviceSessionStats.expired} / {deviceSessionStats.revoked}
          </p>
          <p className="mt-1 text-[11px] text-rose-700">Session timeout: {policyDraft.sessionTimeoutMinutes} min</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          className="border-border bg-card text-foreground hover:bg-card"
          onClick={onRefreshDeviceSessions}
          disabled={isDeviceSessionsLoading}
        >
          {isDeviceSessionsLoading ? <ZeroKeyMark  className="h-4 w-4 mr-2" /> : null}
          Refresh Device Sessions
        </Button>
        <label className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          Include revoked
          <Switch checked={includeRevokedDeviceSessions} onCheckedChange={onIncludeRevokedDeviceSessionsChange} />
        </label>
      </div>

      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-700">
          Filter: {activeFocus} ({focusedDeviceSessionRows.length})
          <button type="button" className="underline underline-offset-2" onClick={() => onNavigateToTab('device-sessions')}>
            Clear
          </button>
        </div>
      ) : null}

      {deviceSessionsAccessBlocked ? (
        <p className="text-sm text-amber-700">Manager/Admin/Owner role required for device/session visibility.</p>
      ) : focusedDeviceSessionRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-5">
          <p className="text-sm font-semibold text-foreground">No organization sessions found yet.</p>
          <p className="mt-1 text-xs text-muted-foreground">Sessions appear after members login from approved browsers/devices.</p>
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
              onClick={() => onNavigateToTab('identity')}
            >
              Open Identity
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {focusedDeviceSessionRows.map((session) => (
            <div key={session.sessionId} className="rounded-lg border border-border bg-card px-3 py-2 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-foreground font-semibold">{session.memberEmail || session.memberId}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    role:{session.memberRole} | member status:{session.memberStatus} | session:{session.sessionId}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    device:{session.deviceLabel || session.deviceId || 'unknown'}{session.deviceNumber ? ` (#${session.deviceNumber})` : ''} | last seen:{formatDateTime(session.lastSeenAt)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    created:{formatDateTime(session.createdAt)} | expires:{formatDateTime(session.expiresAt)} | status:{session.status}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-[0.12em] ${session.status === 'active'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                    : session.status === 'expired'
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-700'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-700'
                    }`}>
                    {session.status}
                  </span>
                  {session.status === 'active' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-rose-500/35 bg-rose-500/10 text-rose-700 hover:bg-rose-500/20"
                      onClick={() => onRevokeDeviceSession(session.sessionId)}
                      disabled={deviceSessionActionBusyId === session.sessionId || !canRevokeDeviceSessions}
                    >
                      {deviceSessionActionBusyId === session.sessionId ? <ZeroKeyMark  className="h-3.5 w-3.5 mr-1" /> : null}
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
