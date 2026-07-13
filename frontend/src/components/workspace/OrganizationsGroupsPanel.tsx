import { AlertTriangle, Building2, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { OrganizationGroupSummary, OrganizationMemberSummary } from '@/lib/organizationApi';

type GroupStats = {
  total: number;
  empty: number;
  totalMemberMappings: number;
  selectedMemberCount: number;
};

interface OrganizationsGroupsPanelProps {
  groupsAccessBlocked: boolean;
  groupStats: GroupStats;
  groups: OrganizationGroupSummary[];
  selectedGroupId: string;
  onSelectGroupId: (groupId: string) => void;
  onRefreshGroups: () => void;
  isGroupsLoading: boolean;
  onOpenSharedVaults: () => void;
  newGroupName: string;
  onNewGroupNameChange: (value: string) => void;
  newGroupDescription: string;
  onNewGroupDescriptionChange: (value: string) => void;
  onCreateGroup: () => void;
  isGroupActionBusy: boolean;
  canCreateGroup: boolean;
  selectedGroup: OrganizationGroupSummary | null;
  groupEditName: string;
  onGroupEditNameChange: (value: string) => void;
  groupEditDescription: string;
  onGroupEditDescriptionChange: (value: string) => void;
  onUpdateGroup: () => void;
  onDeleteGroup: () => void;
  groupMemberToAssign: string;
  onGroupMemberToAssignChange: (memberId: string) => void;
  members: OrganizationMemberSummary[];
  onAssignGroupMember: () => void;
  onRemoveGroupMember: (memberId: string) => void;
}

export function OrganizationsGroupsPanel({
  groupsAccessBlocked,
  groupStats,
  groups,
  selectedGroupId,
  onSelectGroupId,
  onRefreshGroups,
  isGroupsLoading,
  onOpenSharedVaults,
  newGroupName,
  onNewGroupNameChange,
  newGroupDescription,
  onNewGroupDescriptionChange,
  onCreateGroup,
  isGroupActionBusy,
  canCreateGroup,
  selectedGroup,
  groupEditName,
  onGroupEditNameChange,
  groupEditDescription,
  onGroupEditDescriptionChange,
  onUpdateGroup,
  onDeleteGroup,
  groupMemberToAssign,
  onGroupMemberToAssignChange,
  members,
  onAssignGroupMember,
  onRemoveGroupMember,
}: OrganizationsGroupsPanelProps) {
  return (
    <div className="space-y-5">
      {groupsAccessBlocked ? (
        <p className="text-sm text-amber-300">Manager/Admin/Owner role required for group management.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/20 bg-slate-950/55 p-3 shadow-[0_10px_26px_rgba(2,6,23,0.28)]">
            <div>
              <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Group Access Fabric</p>
              <p className="mt-1 text-sm font-semibold text-white">Build reusable access bundles and map members once.</p>
              <p className="mt-1 text-xs text-slate-400">Flow: create group -&gt; assign members -&gt; attach group in vault permission mapping.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onRefreshGroups} disabled={isGroupsLoading}>
                {isGroupsLoading ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                Refresh Groups
              </Button>
              <Button type="button" variant="outline" className="border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onOpenSharedVaults}>
                Open Shared Vaults
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-cyan-500/30 bg-gradient-to-br from-cyan-500/15 to-cyan-900/15 p-3 shadow-[0_8px_20px_rgba(6,182,212,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-cyan-200">Total Groups</p>
                <Building2 className="h-4 w-4 text-cyan-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{groupStats.total}</p>
            </div>
            <div className="rounded-xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/15 to-emerald-900/15 p-3 shadow-[0_8px_20px_rgba(16,185,129,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-emerald-200">Member Mappings</p>
                <Users className="h-4 w-4 text-emerald-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{groupStats.totalMemberMappings}</p>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-gradient-to-br from-amber-500/15 to-amber-900/15 p-3 shadow-[0_8px_20px_rgba(245,158,11,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-amber-200">Empty Groups</p>
                <AlertTriangle className="h-4 w-4 text-amber-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{groupStats.empty}</p>
            </div>
            <div className="rounded-xl border border-violet-500/30 bg-gradient-to-br from-violet-500/15 to-violet-900/15 p-3 shadow-[0_8px_20px_rgba(139,92,246,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] uppercase tracking-[0.12em] text-violet-200">Selected Group Members</p>
                <ShieldCheck className="h-4 w-4 text-violet-200" />
              </div>
              <p className="mt-1 text-2xl font-bold text-white">{groupStats.selectedMemberCount}</p>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-indigo-500/20 bg-slate-950/45 shadow-[0_10px_24px_rgba(2,6,23,0.22)]">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div>
                <p className="text-xs uppercase tracking-[0.14em] text-slate-400">Groups Workspace</p>
                <p className="mt-1 text-sm font-semibold text-white">Manage group directory and member mapping in one wide surface.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">{groups.length} groups</span>
                <Button type="button" variant="outline" className="h-8 border-white/10 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={onRefreshGroups} disabled={isGroupsLoading}>
                  {isGroupsLoading ? <RefreshCw className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                  Refresh
                </Button>
              </div>
            </div>

            <div className="border-b border-white/10 px-4 py-3">
              <p className="text-sm font-semibold text-white">Groups Directory</p>
              {groups.length === 0 ? (
                <div className="mt-3 rounded-xl border border-white/10 bg-slate-950/50 p-4">
                  <p className="text-sm font-semibold text-white">No groups created yet.</p>
                  <p className="mt-1 text-xs text-slate-400">Create first group to avoid manual per-member permission updates.</p>
                </div>
              ) : (
                <div className="mt-3 overflow-hidden rounded-xl border border-white/10">
                  <div className="grid grid-cols-[minmax(0,2fr)_120px_minmax(0,1fr)_110px] gap-3 border-b border-white/10 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                    <p>Group</p>
                    <p>Members</p>
                    <p>Description</p>
                    <p className="text-right">Action</p>
                  </div>
                  <div className="divide-y divide-white/10 max-h-[340px] overflow-auto bg-gradient-to-br from-slate-950/80 to-slate-900/55">
                    {groups.map((group) => (
                      <div
                        key={group.id}
                        className={`grid grid-cols-[minmax(0,2fr)_120px_minmax(0,1fr)_110px] gap-3 px-4 py-3 text-sm ${
                          selectedGroupId === group.id ? 'bg-cyan-500/10' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">{group.name}</p>
                          <p className="mt-1 truncate text-[11px] text-slate-500">{group.id}</p>
                        </div>
                        <p className="text-slate-300">{group.memberCount}</p>
                        <p className="truncate text-[12px] text-slate-400">{group.description || '-'}</p>
                        <div className="flex justify-end">
                          <Button type="button" variant="outline" className="h-8 border-white/15 bg-slate-900/60 text-slate-200 hover:bg-slate-900" onClick={() => onSelectGroupId(group.id)}>
                            {selectedGroupId === group.id ? 'Selected' : 'Manage'}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="border-b border-white/10 px-4 py-4">
              <p className="text-sm font-semibold text-white">Group Controls</p>
              <div className="mt-3 grid gap-3 xl:grid-cols-2">
                <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                  <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Create Group</p>
                  <div className="mt-2 grid gap-2">
                    <Input value={newGroupName} onChange={(event) => onNewGroupNameChange(event.target.value)} placeholder="Group name (e.g. Engineering)" className="bg-slate-950/70 border-white/10" />
                    <Input value={newGroupDescription} onChange={(event) => onNewGroupDescriptionChange(event.target.value)} placeholder="Group description (optional)" className="bg-slate-950/70 border-white/10" />
                    <Button type="button" className="w-full bg-cyan-500 text-black hover:bg-cyan-400" onClick={onCreateGroup} disabled={isGroupActionBusy || !canCreateGroup}>
                      {isGroupActionBusy ? <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> : null}
                      Create Group
                    </Button>
                  </div>
                </div>

                <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Selected Group Settings</p>
                    {selectedGroup ? (
                      <button
                        type="button"
                        className="text-xs text-slate-400 underline underline-offset-2 hover:text-slate-200"
                        onClick={() => onSelectGroupId('')}
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                  {selectedGroup ? (
                    <div className="mt-2 grid gap-2">
                      <Input value={groupEditName} onChange={(event) => onGroupEditNameChange(event.target.value)} placeholder="Group name" className="bg-slate-950/70 border-white/10" />
                      <Input value={groupEditDescription} onChange={(event) => onGroupEditDescriptionChange(event.target.value)} placeholder="Group description" className="bg-slate-950/70 border-white/10" />
                      <div className="grid gap-2 sm:grid-cols-2">
                        <Button type="button" variant="outline" className="border-cyan-500/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20" onClick={onUpdateGroup} disabled={isGroupActionBusy}>
                          Save Group
                        </Button>
                        <Button type="button" variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" onClick={onDeleteGroup} disabled={isGroupActionBusy}>
                          Delete Group
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-slate-400">Select a group from directory to edit settings.</p>
                  )}
                </div>
              </div>
            </div>

            <div className="px-4 py-4">
              <p className="text-sm font-semibold text-white">Group Access Health</p>
              {selectedGroup ? (
                <div className="mt-3 grid gap-3 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                  <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Assign Member</p>
                    <div className="mt-2 grid gap-2">
                      <select
                        value={groupMemberToAssign}
                        onChange={(event) => onGroupMemberToAssignChange(event.target.value)}
                        className="h-10 rounded-md border border-white/10 bg-slate-950/70 px-3 text-sm text-slate-200"
                      >
                        <option value="">Select active member</option>
                        {members
                          .filter((member) => member.status === 'active')
                          .filter((member) => !selectedGroup.members.some((entry) => entry.memberId === member.id))
                          .map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.email || member.userId} ({member.role})
                            </option>
                          ))}
                      </select>
                      <Button type="button" className="bg-cyan-500 text-black hover:bg-cyan-400" onClick={onAssignGroupMember} disabled={isGroupActionBusy || !groupMemberToAssign}>
                        Assign Member
                      </Button>
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs uppercase tracking-[0.12em] text-slate-400">Mapped Members</p>
                      <span className="text-xs text-slate-400">{selectedGroup.members.length}</span>
                    </div>
                    {selectedGroup.members.length === 0 ? (
                      <p className="mt-2 text-sm text-slate-400">No members mapped yet.</p>
                    ) : (
                      <div className="mt-2 space-y-2 max-h-[160px] overflow-auto pr-1">
                        {selectedGroup.members.map((member) => (
                          <div key={member.memberId} className="flex items-center justify-between gap-3 rounded-md border border-white/10 bg-black/20 px-3 py-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm text-white">{member.email || member.userId}</p>
                              <p className="text-xs text-slate-400">role:{member.role} | status:{member.status}</p>
                            </div>
                            <Button type="button" variant="outline" className="border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20" onClick={() => onRemoveGroupMember(member.memberId)} disabled={isGroupActionBusy}>
                              Remove
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-sm text-slate-400">Select a group from directory to map members.</p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-slate-300">Create reusable group</span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-slate-300">Map active members once</span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-slate-300">Use in vault permissions</span>
                <span className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-slate-300">Offboarding cuts access chain</span>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
