import { CheckCircle2, Circle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationGroupSummary,
  OrganizationMemberSummary,
  OrganizationOffboardResult,
  OrganizationPendingGrantQueueEntry,
  OrganizationRole,
} from '@/lib/organizationApi';

type OffboardReadinessCheck = {
  id: string;
  label: string;
  done: boolean;
};

type OffboardReasonOption = {
  value: string;
  label: string;
};

interface OrganizationsOffboardingPanelProps {
  activeFocus: string;
  onClearFocus: () => void;
  offboardingCandidates: OrganizationMemberSummary[];
  selectedOffboardMember: OrganizationMemberSummary | null;
  offboardMemberGroups: OrganizationGroupSummary[];
  offboardPendingGrantEntries: OrganizationPendingGrantQueueEntry[];
  onRefreshContext: () => void;
  isRefreshContextBusy: boolean;
  onOpenOffboardingReport: () => void;
  groups: OrganizationGroupSummary[];
  offboardMemberId: string;
  onSelectOffboardMemberId: (memberId: string) => void;
  roleLabels: Record<OrganizationRole, string>;
  formatDateTime: (value: string | null) => string;
  offboardReadinessChecks: OffboardReadinessCheck[];
  offboardReason: string;
  onOffboardReasonChange: (value: string) => void;
  offboardReasonOptions: OffboardReasonOption[];
  rotateAffectedVaults: boolean;
  onRotateAffectedVaultsChange: (value: boolean) => void;
  offboardConfirmed: boolean;
  onOffboardConfirmedChange: (value: boolean) => void;
  offboardOwnerRisk: boolean;
  onRunOffboarding: () => void;
  isOffboarding: boolean;
  canRunOffboarding: boolean;
  offboardScopedVaultIds: string[];
  lastOffboardResult: OrganizationOffboardResult | null;
}

export function OrganizationsOffboardingPanel({
  activeFocus,
  onClearFocus,
  offboardingCandidates,
  selectedOffboardMember,
  offboardMemberGroups,
  offboardPendingGrantEntries,
  onRefreshContext,
  isRefreshContextBusy,
  onOpenOffboardingReport,
  groups,
  offboardMemberId,
  onSelectOffboardMemberId,
  roleLabels,
  formatDateTime,
  offboardReadinessChecks,
  offboardReason,
  onOffboardReasonChange,
  offboardReasonOptions,
  rotateAffectedVaults,
  onRotateAffectedVaultsChange,
  offboardConfirmed,
  onOffboardConfirmedChange,
  offboardOwnerRisk,
  onRunOffboarding,
  isOffboarding,
  canRunOffboarding,
  offboardScopedVaultIds,
  lastOffboardResult,
}: OrganizationsOffboardingPanelProps) {
  return (
    <div className="space-y-5">
      {activeFocus ? (
        <div className="inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-100">
          Filter: {activeFocus}
          <button type="button" className="underline underline-offset-2" onClick={onClearFocus}>
            Clear
          </button>
        </div>
      ) : null}
      <div className="grid gap-3 md:grid-cols-4">
        <div className="rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-3 text-xs text-cyan-100">
          Candidate members: <span className="font-semibold text-white">{offboardingCandidates.length}</span>
        </div>
        <div className="rounded-lg border border-indigo-500/25 bg-indigo-500/10 px-3 py-3 text-xs text-indigo-100">
          Scoped grants: <span className="font-semibold text-white">{selectedOffboardMember?.activeGrantCount || 0}</span>
        </div>
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-3 text-xs text-amber-100">
          Group links: <span className="font-semibold text-white">{offboardMemberGroups.length}</span>
        </div>
        <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 px-3 py-3 text-xs text-rose-100">
          Pending grants: <span className="font-semibold text-white">{offboardPendingGrantEntries.length}</span>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/75 to-slate-900/45 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Offboarding Command Center</p>
            <p className="mt-1 text-sm font-semibold text-white">Select member, review impact, then revoke + rotate in one guided flow.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onRefreshContext}
              disabled={isRefreshContextBusy}
            >
              {isRefreshContextBusy ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
              Refresh Context
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onOpenOffboardingReport}
            >
              Offboarding Report
            </Button>
          </div>
        </div>

        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white">Offboarding Candidates</p>
            <span className="text-xs text-slate-400">{offboardingCandidates.length} candidates</span>
          </div>
          {offboardingCandidates.length === 0 ? (
            <p className="mt-3 text-sm text-slate-400">No eligible members available for offboarding in current role scope.</p>
          ) : (
            <div className="mt-3 overflow-hidden rounded-xl border border-white/10">
              <div className="grid grid-cols-[minmax(0,1.7fr)_110px_90px_90px_170px_120px] gap-3 border-b border-white/10 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                <p>Member</p>
                <p>Role</p>
                <p>Grants</p>
                <p>Groups</p>
                <p>Last active</p>
                <p className="text-right">Action</p>
              </div>
              <div className="divide-y divide-white/10 max-h-[290px] overflow-auto bg-gradient-to-br from-slate-950/80 to-slate-900/55">
                {offboardingCandidates.map((member) => {
                  const memberGroupsCount = groups.filter((group) => group.members.some((entry) => entry.memberId === member.id)).length;
                  const isSelected = offboardMemberId === member.id;
                  return (
                    <div key={member.id} className={`grid grid-cols-[minmax(0,1.7fr)_110px_90px_90px_170px_120px] gap-3 px-4 py-3 text-sm ${isSelected ? 'bg-rose-500/10' : ''}`}>
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">{member.email || member.userId}</p>
                        <p className="mt-1 truncate text-[11px] text-slate-500">{member.id}</p>
                      </div>
                      <p className="text-slate-300">{roleLabels[member.role]}</p>
                      <p className="text-slate-300">{member.activeGrantCount}</p>
                      <p className="text-slate-300">{memberGroupsCount}</p>
                      <p className="text-[12px] text-slate-400">{formatDateTime(member.lastActiveAt)}</p>
                      <div className="flex justify-end">
                        <Button type="button" variant="outline" className="h-8 border-white/15 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => onSelectOffboardMemberId(member.id)}>
                          {isSelected ? 'Selected' : 'Select'}
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="border-b border-white/10 px-4 py-4">
          <p className="text-sm font-semibold text-white">Execution Checklist</p>
          <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {offboardReadinessChecks.map((check) => (
              <div key={check.id} className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
                {check.done ? <CheckCircle2 className="h-4 w-4 text-emerald-300" /> : <Circle className="h-4 w-4 text-slate-500" />}
                <span>{check.label}</span>
              </div>
            ))}
          </div>

          <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3 space-y-2">
              <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Action Controls</p>
              <select
                value={offboardReason}
                onChange={(event) => onOffboardReasonChange(event.target.value)}
                className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
              >
                {offboardReasonOptions.map((reason) => (
                  <option key={reason.value} value={reason.value}>{reason.label}</option>
                ))}
              </select>

              <label className="inline-flex w-full items-center justify-between rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-slate-200">
                Rotate affected vault keys
                <Switch checked={rotateAffectedVaults} onCheckedChange={onRotateAffectedVaultsChange} />
              </label>

              <label className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-slate-200">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-cyan-500"
                  checked={offboardConfirmed}
                  onChange={(event) => onOffboardConfirmedChange(event.target.checked)}
                />
                I reviewed impact and want to continue offboarding
              </label>

              {offboardOwnerRisk ? (
                <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  Owner redundancy risk: add another owner before removing this owner.
                </p>
              ) : null}

              <Button
                type="button"
                variant="outline"
                className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20"
                onClick={onRunOffboarding}
                disabled={isOffboarding || !canRunOffboarding}
              >
                {isOffboarding ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                Offboard Member
              </Button>
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3 space-y-2">
              <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Selected Member Snapshot</p>
              {!selectedOffboardMember ? (
                <p className="text-sm text-slate-400">Select a member from candidate table.</p>
              ) : (
                <div className="space-y-2">
                  <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-300">
                    <p className="text-white font-semibold">{selectedOffboardMember.email || selectedOffboardMember.userId}</p>
                    <p>Member ID: {selectedOffboardMember.id}</p>
                    <p>Role: {roleLabels[selectedOffboardMember.role]} | Status: {selectedOffboardMember.status}</p>
                    <p>Last active: {formatDateTime(selectedOffboardMember.lastActiveAt)}</p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
                      Active grants: <span className="font-semibold text-white">{selectedOffboardMember.activeGrantCount}</span>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
                      Group links: <span className="font-semibold text-white">{offboardMemberGroups.length}</span>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
                      Pending queue: <span className="font-semibold text-white">{offboardPendingGrantEntries.length}</span>
                    </div>
                    <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
                      Vault scope est.: <span className="font-semibold text-white">{Math.max(offboardScopedVaultIds.length, selectedOffboardMember.activeGrantCount)}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="px-4 py-4">
          <p className="text-sm font-semibold text-white">Access Impact Preview</p>
          {!selectedOffboardMember ? (
            <p className="mt-2 text-sm text-slate-400">Select member to review impact.</p>
          ) : (
            <div className="mt-3 grid gap-3 xl:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Group Links</p>
                {offboardMemberGroups.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-400">No group memberships linked.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {offboardMemberGroups.map((group) => (
                      <div key={group.id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
                        {group.name} ({group.memberCount} members)
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Pending Queue Entries</p>
                {offboardPendingGrantEntries.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-400">No pending queue entries.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    {offboardPendingGrantEntries.slice(0, 6).map((entry) => (
                      <div key={`${entry.memberId}:${entry.vaultId}:offboard`} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-200">
                        {entry.vaultName || entry.vaultId} | read:{String(entry.permissions.canRead)} write:{String(entry.permissions.canWrite)} manage:{String(entry.permissions.canManage)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          <p className="mt-3 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-100">
            Offboarding revokes active sessions, blocks future grant fetch, removes direct vault links, and marks member as removed.
          </p>
        </div>
      </div>

      {lastOffboardResult ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-100 space-y-2">
          <p className="font-semibold text-white">Latest Offboarding Result</p>
          <p>Member: {lastOffboardResult.memberId} | Status: {lastOffboardResult.status}</p>
          <p>Grants revoked: {lastOffboardResult.revokedGrantCount} | Group links removed: {lastOffboardResult.removedGroupMembershipCount}</p>
          <p>Direct vault links removed: {lastOffboardResult.removedDirectVaultPermissionCount}</p>
          <p>Org sessions revoked: {lastOffboardResult.revokedOrgSessionCount} | User sessions revoked: {lastOffboardResult.revokedUserSessionCount}</p>
          <p>Grant fetch blocked: {lastOffboardResult.grantFetchBlocked ? 'Yes' : 'No'}</p>
          {lastOffboardResult.rotationRequiredVaultIds.length > 0 ? (
            <p className="text-xs text-amber-200 break-all">
              Rotation required vault IDs: {lastOffboardResult.rotationRequiredVaultIds.join(', ')}
            </p>
          ) : (
            <p className="text-xs text-slate-300">No immediate vault rotation IDs returned.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
