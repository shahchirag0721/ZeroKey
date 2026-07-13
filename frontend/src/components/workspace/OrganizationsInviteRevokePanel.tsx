import type { Dispatch, SetStateAction } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type {
  OrganizationGroupSummary,
  OrganizationIncomingInviteSummary,
  OrganizationPendingGrantQueueEntry,
  OrganizationPendingInviteSummary,
  OrganizationRole,
  OrganizationVaultSummary,
} from '@/lib/organizationApi';

type InviteDraftStats = {
  roleOptions: number;
  groupMappings: number;
  vaultScopes: number;
  queueEntries: number;
};

type InviteVaultPermissionDraft = {
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  canExport: boolean;
};

type InviteVaultAssignment = {
  vaultId: string;
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  canExport: boolean;
};

interface OrganizationsInviteRevokePanelProps {
  inviteDraftStats: InviteDraftStats;
  isPendingGrantQueueLoading: boolean;
  selectedOrganizationId: string;
  onRefreshPendingGrantQueue: () => void;
  onOpenApprovals: () => void;
  incomingInvitesPollIntervalMs: number;
  onRefreshIncomingInvites: () => void;
  isIncomingInvitesLoading: boolean;
  isInviteLinkAccepting: boolean;
  incomingInvites: OrganizationIncomingInviteSummary[];
  incomingInviteActionBusyKey: string;
  onAcceptIncomingInvite: (invite: OrganizationIncomingInviteSummary) => void;
  onRejectIncomingInvite: (invite: OrganizationIncomingInviteSummary) => void;
  formatDateTime: (value: string | null) => string;
  pendingInvites: OrganizationPendingInviteSummary[];
  onRefreshPendingInvites: () => void;
  isPendingInvitesLoading: boolean;
  selectedOrganizationRole: OrganizationRole | null;
  selectedOrganizationMemberId: string | null;
  pendingInviteActionBusyId: string;
  onCancelPendingInvite: (invite: OrganizationPendingInviteSummary) => void;
  showManualTokenFallback: boolean;
  onToggleManualTokenFallback: () => void;
  inviteAcceptToken: string;
  onInviteAcceptTokenChange: (value: string) => void;
  onAcceptInviteToken: () => void;
  isAcceptingInvite: boolean;
  inviteEmail: string;
  onInviteEmailChange: (value: string) => void;
  inviteRole: OrganizationRole;
  onInviteRoleChange: (value: OrganizationRole) => void;
  inviteAssignableRoles: OrganizationRole[];
  roleLabels: Record<OrganizationRole, string>;
  groups: OrganizationGroupSummary[];
  inviteGroupIds: string[];
  onToggleInviteGroupId: (groupId: string) => void;
  inviteVaultId: string;
  onInviteVaultIdChange: (value: string) => void;
  vaults: OrganizationVaultSummary[];
  onAddInviteVaultAssignment: () => void;
  inviteVaultPermissionDraft: InviteVaultPermissionDraft;
  onInviteVaultPermissionDraftChange: Dispatch<SetStateAction<InviteVaultPermissionDraft>>;
  inviteVaultAssignments: InviteVaultAssignment[];
  onRemoveInviteVaultAssignment: (vaultId: string) => void;
  onInviteMember: () => void;
  isInviting: boolean;
  lastInviteExpiresAt: string;
  lastInviteAcceptUrl: string;
  onCopyInviteAcceptUrl: () => void;
  lastInviteToken: string;
  onCopyInviteToken: () => void;
  onIssueAllPendingGrants: () => void;
  isIssuingAllPendingGrants: boolean;
  pendingGrantQueueAccessBlocked: boolean;
  pendingGrantQueue: OrganizationPendingGrantQueueEntry[];
  issuingGrantQueueKey: string;
  onIssueGrantFromQueue: (entry: OrganizationPendingGrantQueueEntry) => void;
}

export function OrganizationsInviteRevokePanel({
  inviteDraftStats,
  isPendingGrantQueueLoading,
  selectedOrganizationId,
  onRefreshPendingGrantQueue,
  onOpenApprovals,
  incomingInvitesPollIntervalMs,
  onRefreshIncomingInvites,
  isIncomingInvitesLoading,
  isInviteLinkAccepting,
  incomingInvites,
  incomingInviteActionBusyKey,
  onAcceptIncomingInvite,
  onRejectIncomingInvite,
  formatDateTime,
  pendingInvites,
  onRefreshPendingInvites,
  isPendingInvitesLoading,
  selectedOrganizationRole,
  selectedOrganizationMemberId,
  pendingInviteActionBusyId,
  onCancelPendingInvite,
  showManualTokenFallback,
  onToggleManualTokenFallback,
  inviteAcceptToken,
  onInviteAcceptTokenChange,
  onAcceptInviteToken,
  isAcceptingInvite,
  inviteEmail,
  onInviteEmailChange,
  inviteRole,
  onInviteRoleChange,
  inviteAssignableRoles,
  roleLabels,
  groups,
  inviteGroupIds,
  onToggleInviteGroupId,
  inviteVaultId,
  onInviteVaultIdChange,
  vaults,
  onAddInviteVaultAssignment,
  inviteVaultPermissionDraft,
  onInviteVaultPermissionDraftChange,
  inviteVaultAssignments,
  onRemoveInviteVaultAssignment,
  onInviteMember,
  isInviting,
  lastInviteExpiresAt,
  lastInviteAcceptUrl,
  onCopyInviteAcceptUrl,
  lastInviteToken,
  onCopyInviteToken,
  onIssueAllPendingGrants,
  isIssuingAllPendingGrants,
  pendingGrantQueueAccessBlocked,
  pendingGrantQueue,
  issuingGrantQueueKey,
  onIssueGrantFromQueue,
}: OrganizationsInviteRevokePanelProps) {
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3">
          <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-200">Role Options</p>
          <p className="mt-1 text-2xl font-bold text-white">{inviteDraftStats.roleOptions}</p>
        </div>
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
          <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-200">Group Mappings</p>
          <p className="mt-1 text-2xl font-bold text-white">{inviteDraftStats.groupMappings}</p>
        </div>
        <div className="rounded-xl border border-violet-500/25 bg-violet-500/10 p-3">
          <p className="text-[11px] uppercase tracking-[0.12em] text-violet-200">Vault Scopes</p>
          <p className="mt-1 text-2xl font-bold text-white">{inviteDraftStats.vaultScopes}</p>
        </div>
        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3">
          <p className="text-[11px] uppercase tracking-[0.12em] text-amber-200">Queue Entries</p>
          <p className="mt-1 text-2xl font-bold text-white">{inviteDraftStats.queueEntries}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/35 p-3">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Invite Flow Purpose</p>
          <p className="mt-1 text-sm font-semibold text-white">Invite member with exact scope, then issue grants from queue.</p>
          <p className="mt-1 text-xs text-slate-400">Use minimal role + minimal vault scope, and route sensitive requests to approvals.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={onRefreshPendingGrantQueue}
            disabled={isPendingGrantQueueLoading || !selectedOrganizationId}
          >
            {isPendingGrantQueueLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
            Refresh Queue
          </Button>
          <Button
            type="button"
            variant="outline"
            className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
            onClick={onOpenApprovals}
          >
            Open Approvals
          </Button>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-indigo-500/20 bg-slate-950/45 shadow-[0_10px_24px_rgba(2,6,23,0.22)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Invite & Revoke Workspace</p>
            <p className="mt-1 text-sm font-semibold text-white">Issue scoped invites and process grant queue in one wide flow.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onRefreshPendingGrantQueue}
              disabled={isPendingGrantQueueLoading || !selectedOrganizationId}
            >
              {isPendingGrantQueueLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
              Refresh Queue
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onOpenApprovals}
            >
              Open Approvals
            </Button>
          </div>
        </div>

        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-white">Incoming Invites</p>
              <p className="text-[11px] text-slate-400">
                Auto-sync every {Math.round(incomingInvitesPollIntervalMs / 1000)}s
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onRefreshIncomingInvites}
              disabled={isIncomingInvitesLoading}
            >
              {isIncomingInvitesLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
              Sync Now
            </Button>
          </div>
          {isInviteLinkAccepting ? (
            <p className="mt-2 text-xs text-cyan-200">Processing invite link...</p>
          ) : null}
          {incomingInvites.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400">No pending invite for this account right now.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {incomingInvites.map((invite) => {
                const acceptKey = `${invite.inviteId}:accept`;
                const rejectKey = `${invite.inviteId}:reject`;
                return (
                  <div key={invite.inviteId} className="rounded-xl border border-white/10 bg-black/20 px-3 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {invite.organizationName || invite.organizationId}
                          <span className="ml-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-indigo-100">
                            {invite.role}
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          invited by: {invite.invitedByEmail || 'system'} | groups:{invite.groupCount} | vault scopes:{invite.vaultScopeCount}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          expires: {formatDateTime(invite.expiresAt)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          className="bg-cyan-500 text-black hover:bg-cyan-400"
                          onClick={() => onAcceptIncomingInvite(invite)}
                          disabled={incomingInviteActionBusyKey.length > 0}
                        >
                          {incomingInviteActionBusyKey === acceptKey ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                          Accept
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20"
                          onClick={() => onRejectIncomingInvite(invite)}
                          disabled={incomingInviteActionBusyKey.length > 0}
                        >
                          {incomingInviteActionBusyKey === rejectKey ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                          Reject
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white">Pending Sent Invites</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onRefreshPendingInvites}
              disabled={isPendingInvitesLoading || !selectedOrganizationId}
            >
              {isPendingInvitesLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
              Refresh Sent
            </Button>
          </div>
          {pendingInvites.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400">No pending sent invites for this organization.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {pendingInvites.map((invite) => {
                const canCancelInvite = (selectedOrganizationRole === 'owner')
                  || (selectedOrganizationRole === 'admin')
                  || (invite.createdByMemberId === selectedOrganizationMemberId);
                return (
                  <div key={invite.inviteId} className="rounded-xl border border-white/10 bg-black/20 px-3 py-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-white">
                          {invite.email}
                          <span className="ml-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-cyan-100">
                            {invite.role}
                          </span>
                        </p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          invited by: {invite.createdByEmail || 'system'} | groups:{invite.groupCount} | vault scopes:{invite.vaultScopeCount}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          expires: {formatDateTime(invite.expiresAt)}
                        </p>
                        {!canCancelInvite ? (
                          <p className="mt-1 text-[11px] text-amber-300">
                            Manager can cancel only own invites. Use owner/admin for this entry.
                          </p>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20"
                        onClick={() => onCancelPendingInvite(invite)}
                        disabled={pendingInviteActionBusyId.length > 0 || !canCancelInvite}
                      >
                        {pendingInviteActionBusyId === invite.inviteId ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                        Cancel Invite
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-white">Manual Token Accept (Fallback)</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
              onClick={onToggleManualTokenFallback}
            >
              {showManualTokenFallback ? 'Hide Token Mode' : 'Show Token Mode'}
            </Button>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Primary flow Incoming Invites hai. Token mode sirf emergency/manual test fallback ke liye rakha gaya hai.
          </p>
          {showManualTokenFallback ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Input
                value={inviteAcceptToken}
                onChange={(event) => onInviteAcceptTokenChange(event.target.value)}
                placeholder="Paste invite token"
                className="bg-slate-950/70 border-white/10 md:min-w-[420px]"
              />
              <Button
                type="button"
                variant="outline"
                className="border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                onClick={onAcceptInviteToken}
                disabled={isAcceptingInvite}
              >
                {isAcceptingInvite ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                Accept Invite Token
              </Button>
            </div>
          ) : null}
        </div>

        <div className="border-b border-white/10 px-4 py-4">
          <p className="text-sm font-semibold text-white">Invite Draft</p>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <Input
              value={inviteEmail}
              onChange={(event) => onInviteEmailChange(event.target.value)}
              placeholder="member@company.com"
              className="bg-slate-950/70 border-white/10 md:col-span-2"
            />
            <select
              value={inviteRole}
              onChange={(event) => onInviteRoleChange(event.target.value as OrganizationRole)}
              className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
            >
              {inviteAssignableRoles.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}
            </select>
          </div>

          <div className="mt-3 grid gap-3 xl:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
              <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Optional Group Mapping</p>
              {groups.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">No groups available.</p>
              ) : (
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  {groups.map((group) => (
                    <label key={group.id} className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-200">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-cyan-500"
                        checked={inviteGroupIds.includes(group.id)}
                        onChange={() => onToggleInviteGroupId(group.id)}
                      />
                      <span className="truncate">{group.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
              <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Optional Vault Scope</p>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <select
                  value={inviteVaultId}
                  onChange={(event) => onInviteVaultIdChange(event.target.value)}
                  className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                >
                  <option value="">Select vault</option>
                  {vaults.filter((vault) => vault.status === 'active').map((vault) => (
                    <option key={vault.id} value={vault.id}>
                      {vault.name}
                    </option>
                  ))}
                </select>
                <Button type="button" variant="outline" className="border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20" onClick={onAddInviteVaultAssignment}>
                  Add/Replace Scope
                </Button>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">Read<Switch checked={inviteVaultPermissionDraft.canRead} onCheckedChange={(checked) => onInviteVaultPermissionDraftChange((prev) => ({ ...prev, canRead: checked }))} /></label>
                <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">Write<Switch checked={inviteVaultPermissionDraft.canWrite} onCheckedChange={(checked) => onInviteVaultPermissionDraftChange((prev) => ({ ...prev, canWrite: checked }))} /></label>
                <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">Manage<Switch checked={inviteVaultPermissionDraft.canManage} onCheckedChange={(checked) => onInviteVaultPermissionDraftChange((prev) => ({ ...prev, canManage: checked }))} /></label>
                <label className="inline-flex items-center justify-between rounded-lg border border-white/10 bg-slate-900/70 px-3 py-2 text-sm text-slate-200">Export<Switch checked={inviteVaultPermissionDraft.canExport} onCheckedChange={(checked) => onInviteVaultPermissionDraftChange((prev) => ({ ...prev, canExport: checked }))} /></label>
              </div>
            </div>
          </div>

          {inviteVaultAssignments.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">No vault scope added yet.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {inviteVaultAssignments.map((assignment) => (
                <div key={assignment.vaultId} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">
                      {vaults.find((vault) => vault.id === assignment.vaultId)?.name || assignment.vaultId}
                    </p>
                    <p className="text-xs text-slate-400">
                      read:{String(assignment.canRead)} write:{String(assignment.canWrite)} manage:{String(assignment.canManage)} export:{String(assignment.canExport)}
                    </p>
                  </div>
                  <Button type="button" variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" onClick={() => onRemoveInviteVaultAssignment(assignment.vaultId)}>
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}

          <div className="mt-3">
            <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={onInviteMember} disabled={isInviting || !selectedOrganizationId}>
              {isInviting ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
              Invite Member
            </Button>
          </div>

          {lastInviteExpiresAt ? (
            <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">
              <p>Latest invite expires: {formatDateTime(lastInviteExpiresAt)}</p>
              {lastInviteAcceptUrl ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <p className="break-all text-xs text-emerald-100">Accept link: {lastInviteAcceptUrl}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-emerald-400/40 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20"
                    onClick={onCopyInviteAcceptUrl}
                  >
                    Copy Link
                  </Button>
                </div>
              ) : null}
              {lastInviteToken ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <p className="break-all text-xs text-emerald-100">Token: {lastInviteToken}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-emerald-400/40 bg-emerald-500/10 text-emerald-100 hover:bg-emerald-500/20"
                    onClick={onCopyInviteToken}
                  >
                    Copy Token
                  </Button>
                </div>
              ) : (
                <p className="mt-2 text-xs text-emerald-100">
                  Token hidden by backend mode. Incoming invite accept/reject flow still active.
                </p>
              )}
              <p className="mt-2 text-xs text-emerald-100">
                Primary flow: Account B opens invite link or uses Invite / Revoke -&gt; Incoming Invites -&gt; Accept or Reject.
              </p>
            </div>
          ) : null}
        </div>

        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-white">Pending Grant Issuance Queue</p>
            <Button
              type="button"
              className="bg-cyan-500 text-black hover:bg-cyan-400"
              onClick={onIssueAllPendingGrants}
              disabled={isIssuingAllPendingGrants || pendingGrantQueue.length === 0 || !selectedOrganizationId}
            >
              {isIssuingAllPendingGrants ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
              Issue All
            </Button>
          </div>
          {pendingGrantQueueAccessBlocked ? (
            <p className="mt-3 text-sm text-amber-300">Manager/Admin/Owner role required for pending grant queue.</p>
          ) : pendingGrantQueue.length === 0 ? (
            <p className="mt-3 text-xs text-slate-400">No pending grant issuance found.</p>
          ) : (
            <div className="mt-3 space-y-2 max-h-[360px] overflow-auto pr-1">
              {pendingGrantQueue.map((entry) => (
                <div key={`${entry.memberId}:${entry.vaultId}`} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-white">
                        {entry.memberEmail || entry.memberId} <span className="text-xs text-slate-400">({entry.memberRole})</span>
                      </p>
                      <p className="mt-1 text-xs text-cyan-200">{entry.vaultName || entry.vaultId}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        read:{String(entry.permissions.canRead)} write:{String(entry.permissions.canWrite)} manage:{String(entry.permissions.canManage)} export:{String(entry.permissions.canExport)}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-500">reason:{entry.reason}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      className="shrink-0 bg-cyan-500 text-black hover:bg-cyan-400"
                      onClick={() => onIssueGrantFromQueue(entry)}
                      disabled={Boolean(issuingGrantQueueKey) && issuingGrantQueueKey !== `${entry.memberId}:${entry.vaultId}`}
                    >
                      {issuingGrantQueueKey === `${entry.memberId}:${entry.vaultId}` ? <RefreshCw className="h-4 w-4 mr-1 animate-spin" /> : null}
                      Issue Grant
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
