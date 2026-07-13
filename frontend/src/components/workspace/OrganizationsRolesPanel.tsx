import type { LucideIcon } from 'lucide-react';
import { Activity, KeyRound, RefreshCw, ShieldCheck, UserCog } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { OrganizationMemberSummary, OrganizationRole, OrganizationRoleMatrixEntry } from '@/lib/organizationApi';

type RoleVisualMeta = {
  icon: LucideIcon;
  cardTone: string;
  chipTone: string;
};

interface OrganizationsRolesPanelProps {
  rolesAccessBlocked: boolean;
  currentOrganizationRole: OrganizationRole;
  roleLabels: Record<OrganizationRole, string>;
  roleVisualMeta: Record<OrganizationRole, RoleVisualMeta>;
  roleOptions: OrganizationRole[];
  roleIntentSummary: Record<OrganizationRole, string>;
  roleVisibleAccessLabels: Record<OrganizationRole, string[]>;
  roleAssignableCount: number;
  roleTotalCapabilities: number;
  roleMatrix: OrganizationRoleMatrixEntry[];
  canManageRoleAssignments: boolean;
  onRefreshRoleMatrix: () => void;
  isRolesLoading: boolean;
  onOpenMembers: () => void;
  selectedOrganizationRole: OrganizationRole | null;
  roleUpdateMemberId: string;
  onRoleUpdateMemberIdChange: (memberId: string) => void;
  members: OrganizationMemberSummary[];
  roleUpdateTarget: OrganizationRole;
  onRoleUpdateTargetChange: (role: OrganizationRole) => void;
  actorAssignableRoles: OrganizationRole[];
  roleSelectedMember: OrganizationMemberSummary | null;
  roleAssignmentBlockedReason: string;
  onUpdateMemberRole: () => void;
  isRoleUpdateBusy: boolean;
  roleActiveMembersCount: number;
  formatCapabilityLabel: (capability: string) => string;
}

export function OrganizationsRolesPanel({
  rolesAccessBlocked,
  currentOrganizationRole,
  roleLabels,
  roleVisualMeta,
  roleOptions,
  roleIntentSummary,
  roleVisibleAccessLabels,
  roleAssignableCount,
  roleTotalCapabilities,
  roleMatrix,
  canManageRoleAssignments,
  onRefreshRoleMatrix,
  isRolesLoading,
  onOpenMembers,
  selectedOrganizationRole,
  roleUpdateMemberId,
  onRoleUpdateMemberIdChange,
  members,
  roleUpdateTarget,
  onRoleUpdateTargetChange,
  actorAssignableRoles,
  roleSelectedMember,
  roleAssignmentBlockedReason,
  onUpdateMemberRole,
  isRoleUpdateBusy,
  roleActiveMembersCount,
  formatCapabilityLabel,
}: OrganizationsRolesPanelProps) {
  const currentRoleMeta = roleVisualMeta[currentOrganizationRole];
  const CurrentRoleIcon = currentRoleMeta.icon;

  return (
    <div className="space-y-5">
      {rolesAccessBlocked ? (
        <p className="text-sm text-amber-300">Role matrix visibility blocked for current role.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <div className="rounded-xl border border-violet-500/30 bg-gradient-to-br from-violet-500/18 to-violet-900/18 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-violet-100">Actor Role</p>
                <CurrentRoleIcon className="h-4 w-4 text-violet-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{roleLabels[currentOrganizationRole]}</p>
            </div>
            <div className="rounded-xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/18 to-cyan-900/18 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-100">Assignable Roles</p>
                <UserCog className="h-4 w-4 text-cyan-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{roleAssignableCount}</p>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/18 to-emerald-900/18 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-100">Role Definitions</p>
                <ShieldCheck className="h-4 w-4 text-emerald-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{roleMatrix.length}</p>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-gradient-to-br from-amber-500/18 to-amber-900/18 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-amber-100">Total Capabilities</p>
                <KeyRound className="h-4 w-4 text-amber-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{roleTotalCapabilities}</p>
            </div>
            <div className="rounded-xl border border-slate-500/30 bg-gradient-to-br from-slate-500/18 to-slate-900/18 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-slate-200">Role Updates</p>
                <Activity className="h-4 w-4 text-slate-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{canManageRoleAssignments ? 'Allowed' : 'Read-only'}</p>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {roleOptions.map((role) => {
              const meta = roleVisualMeta[role];
              const Icon = meta.icon;
              return (
                <div key={`role-palette-${role}`} className={`rounded-lg border px-3 py-2 ${meta.cardTone}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2">
                      <span className={`inline-flex rounded-full border px-1.5 py-1 ${meta.chipTone}`}>
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <p className="text-sm font-semibold text-white">{roleLabels[role]}</p>
                    </div>
                    <span className="text-[10px] uppercase tracking-[0.12em] text-slate-300">
                      {(roleVisibleAccessLabels[role] || []).length} modules
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/40 p-3">
            <div>
              <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Role Governance</p>
              <p className="mt-1 text-sm font-semibold text-white">Control who can assign roles and what each role can operate.</p>
              <p className="mt-1 text-xs text-slate-400">Flow: actor role -&gt; assignable targets -&gt; capability scope -&gt; policy enforcement.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onRefreshRoleMatrix} disabled={isRolesLoading}>
                {isRolesLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                Refresh Role Matrix
              </Button>
              <Button
                type="button"
                variant="outline"
                className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900"
                onClick={onOpenMembers}
              >
                Open Members
              </Button>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,0.9fr)]">
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/55 p-4 space-y-3 shadow-[0_12px_30px_rgba(2,6,23,0.24)]">
              <div className="flex items-center justify-between gap-2">
                <p className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                  <UserCog className="h-4 w-4 text-cyan-200" />
                  Role Assignment
                  {selectedOrganizationRole ? ` (actor: ${roleLabels[selectedOrganizationRole]})` : ''}
                </p>
                <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] ${
                  canManageRoleAssignments
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                }`}>
                  {canManageRoleAssignments ? 'write access' : 'read only'}
                </span>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <div className="md:col-span-2">
                  <p className="mb-1 text-[11px] uppercase tracking-[0.12em] text-slate-400">1. Select Member</p>
                  <select
                    value={roleUpdateMemberId}
                    onChange={(event) => onRoleUpdateMemberIdChange(event.target.value)}
                    disabled={!canManageRoleAssignments}
                    className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                  >
                    <option value="">Select member</option>
                    {members
                      .filter((member) => member.status !== 'removed')
                      .map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.email || member.userId} ({roleLabels[member.role]})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <p className="mb-1 text-[11px] uppercase tracking-[0.12em] text-slate-400">2. Target Role</p>
                  <select
                    value={roleUpdateTarget}
                    onChange={(event) => onRoleUpdateTargetChange(event.target.value as OrganizationRole)}
                    disabled={!canManageRoleAssignments}
                    className="h-10 w-full rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                  >
                    {actorAssignableRoles.length === 0 ? (
                      <option value={roleUpdateTarget}>No assignable roles</option>
                    ) : actorAssignableRoles.map((role) => (
                      <option key={role} value={role}>
                        {roleLabels[role]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-300">
                {roleSelectedMember
                  ? `Selected member current role: ${roleLabels[roleSelectedMember.role]} | target: ${roleLabels[roleUpdateTarget]}`
                  : 'Pick a member and assignable target role to apply governance-safe update.'}
              </div>

              <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-slate-400">Actor Can Assign</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {actorAssignableRoles.length === 0 ? (
                    <span className="rounded-full border border-white/15 bg-black/20 px-2 py-0.5 text-xs text-slate-300">none</span>
                  ) : actorAssignableRoles.map((role) => (
                    <span key={`actor-assign-${role}`} className="rounded-full border border-white/20 bg-black/20 px-2 py-0.5 text-xs text-slate-200">
                      {roleLabels[role]}
                    </span>
                  ))}
                </div>
              </div>

              {roleAssignmentBlockedReason ? (
                <p className="text-xs text-amber-300">{roleAssignmentBlockedReason}</p>
              ) : null}
              <Button
                type="button"
                className="bg-cyan-500 text-black hover:bg-cyan-400"
                onClick={onUpdateMemberRole}
                disabled={isRoleUpdateBusy || !roleUpdateMemberId || actorAssignableRoles.length === 0 || !canManageRoleAssignments}
              >
                {isRoleUpdateBusy ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                Update Member Role
              </Button>
            </div>

            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/55 p-4 shadow-[0_10px_24px_rgba(2,6,23,0.22)]">
              <div className="flex items-center gap-2">
                <CurrentRoleIcon className="h-4 w-4 text-violet-200" />
                <p className="text-sm font-semibold text-white">Current Actor Scope</p>
              </div>
              <p className="mt-2 text-xs text-slate-300">{roleIntentSummary[currentOrganizationRole]}</p>
              <div className="mt-3 space-y-2 text-xs text-slate-300">
                <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <span className="font-semibold text-white">Role</span>
                  <span className="text-slate-400"> | {roleLabels[currentOrganizationRole]}</span>
                </div>
                <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <span className="font-semibold text-white">Active members</span>
                  <span className="text-slate-400"> | {roleActiveMembersCount}</span>
                </div>
                <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
                  <p className="font-semibold text-white">Visible access modules</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {(roleVisibleAccessLabels[currentOrganizationRole] || []).length === 0 ? (
                      <span className="rounded-full border border-white/15 bg-black/20 px-2 py-0.5 text-xs text-slate-300">none</span>
                    ) : (roleVisibleAccessLabels[currentOrganizationRole] || []).map((label) => (
                      <span key={`actor-module-${label}`} className="rounded-full border border-white/20 bg-black/20 px-2 py-0.5 text-xs text-slate-200">
                        {label}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {roleMatrix.length === 0 ? (
            <p className="text-sm text-slate-400">Role matrix not available.</p>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-slate-950/80 to-slate-900/55 p-4 shadow-[0_10px_24px_rgba(2,6,23,0.22)]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-white">Role Catalog & Capability Matrix</p>
                <p className="text-xs text-slate-400">{roleMatrix.length} roles</p>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {roleMatrix.map((entry) => {
                  const meta = roleVisualMeta[entry.role];
                  const Icon = meta.icon;
                  return (
                    <div key={entry.role} className={`rounded-xl border px-3 py-3 ${meta.cardTone}`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="inline-flex items-center gap-2 font-semibold text-white">
                          <span className={`inline-flex rounded-full border px-1.5 py-1 ${meta.chipTone}`}>
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          {roleLabels[entry.role]}
                        </p>
                        <span className="rounded-full border border-white/20 bg-black/20 px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] text-slate-200">
                          {entry.capabilities.length} capabilities
                        </span>
                      </div>
                      <p className="mt-2 text-xs text-slate-200/90">{roleIntentSummary[entry.role]}</p>
                      <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-slate-300">Visible Access Modules</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {(roleVisibleAccessLabels[entry.role] || []).length === 0 ? (
                          <span className="rounded-full border border-white/15 bg-black/20 px-2 py-0.5 text-xs text-slate-300">none</span>
                        ) : (roleVisibleAccessLabels[entry.role] || []).map((label) => (
                          <span key={`${entry.role}-module-${label}`} className="rounded-full border border-white/20 bg-black/20 px-2 py-0.5 text-xs text-slate-200">
                            {label}
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] uppercase tracking-[0.12em] text-slate-300">Can Assign</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {entry.canAssign.length === 0 ? (
                          <span className="rounded-full border border-white/15 bg-black/20 px-2 py-0.5 text-xs text-slate-300">none</span>
                        ) : entry.canAssign.map((role) => (
                          <span key={`${entry.role}-assign-${role}`} className="rounded-full border border-white/20 bg-black/20 px-2 py-0.5 text-xs text-slate-200">
                            {roleLabels[role]}
                          </span>
                        ))}
                      </div>
                      <p className="mt-3 text-[11px] uppercase tracking-[0.12em] text-slate-300">Capabilities</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {entry.capabilities.length === 0 ? (
                          <span className="rounded-full border border-white/15 bg-black/20 px-2 py-0.5 text-xs text-slate-300">n/a</span>
                        ) : entry.capabilities.map((capability) => (
                          <span key={`${entry.role}-capability-${capability}`} className="rounded-full border border-white/20 bg-black/20 px-2 py-0.5 text-xs text-slate-200">
                            {formatCapabilityLabel(capability)}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
