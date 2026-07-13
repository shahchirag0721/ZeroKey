import { Clock3, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { OrganizationMemberStats, OrganizationMemberSummary, OrganizationRole } from '@/lib/organizationApi';

type MembersFocusId = 'all' | 'active' | 'pending' | 'suspended' | 'removed' | 'stale';

interface OrganizationsMembersPanelProps {
  activeFocus: string;
  onSelectFocus: (focus: MembersFocusId) => void;
  membersAccessBlocked: boolean;
  memberStats: OrganizationMemberStats;
  privilegedMembersCount: number;
  staleMembersCount: number;
  inactiveMembersCount: number;
  memberSearchQuery: string;
  onMemberSearchQueryChange: (value: string) => void;
  onRefreshMembers: () => void;
  isMembersLoading: boolean;
  visibleMembers: OrganizationMemberSummary[];
  onOpenInviteTab: () => void;
  onBootstrapWorkspace: () => void;
  isBootstrappingWorkspace: boolean;
  canBootstrapWorkspace: boolean;
  canManageRoleAssignments: boolean;
  memberStatusTargetId: string;
  onMemberStatusTargetChange: (memberId: string) => void;
  members: OrganizationMemberSummary[];
  selectedOrganizationMemberId: string;
  roleLabels: Record<OrganizationRole, string>;
  onMemberStatusChange: (status: 'suspended' | 'active') => void;
  isMemberStatusBusy: boolean;
  activeOwnersCount: number;
  pendingApprovalsCount: number;
  formatDateTime: (value: string | null) => string;
}

const MEMBERS_FOCUS_OPTIONS: Array<{ id: MembersFocusId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'pending', label: 'Pending' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'removed', label: 'Removed' },
  { id: 'stale', label: 'Stale 30d+' },
];

export function OrganizationsMembersPanel({
  activeFocus,
  onSelectFocus,
  membersAccessBlocked,
  memberStats,
  privilegedMembersCount,
  staleMembersCount,
  inactiveMembersCount,
  memberSearchQuery,
  onMemberSearchQueryChange,
  onRefreshMembers,
  isMembersLoading,
  visibleMembers,
  onOpenInviteTab,
  onBootstrapWorkspace,
  isBootstrappingWorkspace,
  canBootstrapWorkspace,
  canManageRoleAssignments,
  memberStatusTargetId,
  onMemberStatusTargetChange,
  members,
  selectedOrganizationMemberId,
  roleLabels,
  onMemberStatusChange,
  isMemberStatusBusy,
  activeOwnersCount,
  pendingApprovalsCount,
  formatDateTime,
}: OrganizationsMembersPanelProps) {
  return (
    <>
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
          Filter: {activeFocus}
          <button type="button" className="underline underline-offset-2" onClick={() => onSelectFocus('all')}>
            Clear
          </button>
        </div>
      ) : null}

      {membersAccessBlocked ? (
        <p className="text-sm text-amber-300">Manager/Admin/Owner role required for members visibility.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-200">Total Members</p>
              <p className="mt-1 text-2xl font-bold text-white">{memberStats.total}</p>
            </div>
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-200">Active</p>
              <p className="mt-1 text-2xl font-bold text-white">{memberStats.active}</p>
            </div>
            <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-blue-200">Pending</p>
              <p className="mt-1 text-2xl font-bold text-white">{memberStats.pending}</p>
            </div>
            <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-violet-200">Privileged</p>
              <p className="mt-1 text-2xl font-bold text-white">{privilegedMembersCount}</p>
            </div>
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3">
              <p className="text-[11px] uppercase tracking-[0.12em] text-amber-200">Review Required</p>
              <p className="mt-1 text-2xl font-bold text-white">{staleMembersCount + inactiveMembersCount}</p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/55 p-4 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  {MEMBERS_FOCUS_OPTIONS.map((focusOption) => {
                    const isActiveFocus = (!activeFocus && focusOption.id === 'all') || activeFocus === focusOption.id;
                    return (
                      <button
                        key={focusOption.id}
                        type="button"
                        onClick={() => onSelectFocus(focusOption.id)}
                        className={`inline-flex items-center rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                          isActiveFocus
                            ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                            : 'border-white/10 bg-slate-900/60 text-slate-300 hover:border-white/20 hover:bg-slate-900'
                        }`}
                      >
                        {focusOption.label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:flex-nowrap">
                  <div className="w-full md:w-[340px] xl:w-[380px]">
                    <Input
                      value={memberSearchQuery}
                      onChange={(event) => onMemberSearchQueryChange(event.target.value)}
                      placeholder="Search member/email/role..."
                      className="h-9 border-white/10 bg-slate-950/60 text-sm"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-9 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                    onClick={onRefreshMembers}
                    disabled={isMembersLoading}
                  >
                    {isMembersLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                    Refresh
                  </Button>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/55 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                <p className="text-sm font-semibold text-white">Members Directory</p>
                <span className="text-xs text-slate-400">{visibleMembers.length} visible</span>
              </div>
              {visibleMembers.length === 0 ? (
                <div className="p-5">
                  <p className="text-sm font-semibold text-white">No members found for current view.</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {memberSearchQuery.trim()
                      ? 'Try a different search query or clear filters.'
                      : 'Invite users first or reset filter to see full organization access graph.'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={onOpenInviteTab}>
                      Invite Member
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                      onClick={onBootstrapWorkspace}
                      disabled={isBootstrappingWorkspace || !canBootstrapWorkspace}
                    >
                      {isBootstrappingWorkspace ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                      Populate Selected Org
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <div className="min-w-[860px]">
                    <div className="grid grid-cols-[minmax(0,42%)_12%_12%_10%_10%_14%] items-center gap-3 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                      <p>Member</p>
                      <p>Role</p>
                      <p>Status</p>
                      <p>Groups</p>
                      <p>Grants</p>
                      <p>Last Active</p>
                    </div>
                    <div className="divide-y divide-white/10">
                      {visibleMembers.map((member) => (
                        <div key={member.id} className="grid grid-cols-[minmax(0,42%)_12%_12%_10%_10%_14%] items-center gap-3 px-4 py-3 text-sm text-slate-200 transition hover:bg-white/[0.02]">
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-white">{member.email || member.userId}</p>
                            <p className="mt-1 text-[11px] text-slate-500">ID: {member.userId}</p>
                          </div>
                          <div>
                            <span className="inline-flex rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] uppercase tracking-[0.12em] text-indigo-200">
                              {member.role}
                            </span>
                          </div>
                          <div>
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] uppercase tracking-[0.12em] ${
                              member.status === 'active'
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                                : member.status === 'pending'
                                  ? 'border-blue-500/30 bg-blue-500/10 text-blue-200'
                                  : member.status === 'suspended'
                                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                                    : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                            }`}>
                              {member.status}
                            </span>
                          </div>
                          <p className="tabular-nums text-slate-300">{member.groupCount}</p>
                          <p className="tabular-nums text-slate-300">{member.activeGrantCount}</p>
                          <p className="whitespace-nowrap text-[12px] tabular-nums text-slate-400">{formatDateTime(member.lastActiveAt || null)}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/55 p-4 space-y-3 shadow-[0_10px_24px_rgba(2,6,23,0.22)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                  <Clock3 className="h-4 w-4 text-amber-200" />
                  Member Lifecycle Controls
                </p>
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                  canManageRoleAssignments
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}>
                  {canManageRoleAssignments ? 'write access' : 'read only'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Suspend member to immediately block organization access. Reactivate restores membership status.
              </p>
              <div className="grid gap-3 md:grid-cols-[minmax(0,1.6fr)_auto_auto] md:items-end">
                <div>
                  <p className="mb-1 text-[11px] uppercase tracking-[0.12em] text-slate-400">Select Member</p>
                  <select
                    value={memberStatusTargetId}
                    onChange={(event) => onMemberStatusTargetChange(event.target.value)}
                    disabled={!canManageRoleAssignments}
                    className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                  >
                    <option value="">Select member</option>
                    {members
                      .filter((member) => member.status !== 'removed' && member.id !== selectedOrganizationMemberId)
                      .map((member) => (
                        <option key={`status-target-${member.id}`} value={member.id}>
                          {member.email || member.userId} ({roleLabels[member.role]}) [{member.status}]
                        </option>
                      ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="border-amber-500/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                  onClick={() => onMemberStatusChange('suspended')}
                  disabled={!canManageRoleAssignments || isMemberStatusBusy || !memberStatusTargetId}
                >
                  {isMemberStatusBusy ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Suspend
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
                  onClick={() => onMemberStatusChange('active')}
                  disabled={!canManageRoleAssignments || isMemberStatusBusy || !memberStatusTargetId}
                >
                  {isMemberStatusBusy ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                  Reactivate
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/60 p-4 shadow-[0_10px_24px_rgba(2,6,23,0.22)]">
              <p className="text-sm font-semibold text-white">Access Health</p>
              <div className="mt-3 grid gap-2 text-xs text-slate-300 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  Owners: <span className="font-semibold text-white">{activeOwnersCount}</span>
                </div>
                <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  Pending approvals: <span className="font-semibold text-white">{pendingApprovalsCount}</span>
                </div>
                <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  Stale active members: <span className="font-semibold text-white">{staleMembersCount}</span>
                </div>
                <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  Removed members: <span className="font-semibold text-white">{memberStats.removed}</span>
                </div>
              </div>
              <div className="mt-2 text-[11px] text-slate-400">
                Current focus: <span className="font-semibold text-slate-200">{activeFocus || 'all'}</span>
                {' | '}
                Search: <span className="font-semibold text-slate-200">{memberSearchQuery.trim() || 'none'}</span>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
