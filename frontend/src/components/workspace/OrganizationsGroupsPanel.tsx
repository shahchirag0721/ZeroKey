import { useState } from 'react';
import { ArrowRight, Plus, Search } from 'lucide-react';
import type { OrganizationGroupSummary, OrganizationMemberSummary } from '@/lib/organizationApi';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import { AccessArtwork } from './AccessArtwork';
import { AccessBadge, AccessEmpty, AccessHeading, AccessMetric, AccessRefresh, AccessState } from './OrganizationAccessUI';
type GroupStats = {
  total: number;
  empty: number;
  totalMemberMappings: number;
  selectedMemberCount: number;
};

interface OrganizationsGroupsPanelProps {
  resourceState: DashboardResourceState;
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


export function OrganizationsGroupsPanel(p: OrganizationsGroupsPanelProps) {
  const [query, setQuery] = useState('');
  const filtered = p.groups.filter(group => (group.name + ' ' + group.description).toLowerCase().includes(query.toLowerCase().trim()));
  const available = p.members.filter(member => member.status === 'active' && !p.selectedGroup?.members.some(entry => entry.memberId === member.id));
  return <div className="zk-access" data-access-panel="groups">
    <AccessHeading eyebrow="TEAMS & MEMBERSHIP" title="Groups & team members" description="Organize people into teams, then manage shared vault access from one place." art="groups" actions={<AccessRefresh busy={p.isGroupsLoading} onClick={p.onRefreshGroups} label="Refresh groups" />} />
    <AccessState state={p.groupsAccessBlocked ? 'restricted' : p.resourceState} retry={p.onRefreshGroups} title="Group details">
      <div className="zk-access-stat-row"><AccessMetric label="Groups" value={p.groupStats.total} detail="Teams in this organization" art="groups" /><AccessMetric label="Membership links" value={p.groupStats.totalMemberMappings} detail="A person can belong to multiple teams" art="members" tone="sage" /><AccessMetric label="Empty groups" value={p.groupStats.empty} detail="Ready for their first member" art="empty" tone="amber" /></div>
      <section className="zk-access-card" id="access-create-group" tabIndex={-1} aria-label="Create a new group"><header><div><h3>Create a new group</h3><p>Name the team, then select it below to add its members.</p></div><AccessArtwork kind="groups" className="zk-access-result-art" /></header><div className="zk-access-body zk-access-create-group"><label className="zk-access-field">New group name<input value={p.newGroupName} onChange={e => p.onNewGroupNameChange(e.target.value)} placeholder="Engineering" /></label><label className="zk-access-field">Description (optional)<input value={p.newGroupDescription} onChange={e => p.onNewGroupDescriptionChange(e.target.value)} /></label><button type="button" className="zk-access-button" data-primary onClick={p.onCreateGroup} disabled={p.isGroupActionBusy || !p.canCreateGroup || !p.newGroupName.trim()}><Plus size={16} />{p.isGroupActionBusy ? 'Creating…' : 'Create group'}</button></div></section>
      <div className="zk-access-group-layout" id="access-group-directory" tabIndex={-1}>
        <section className="zk-access-card"><header><div><h3>Group directory</h3><p>{filtered.length} groups shown</p></div></header><div className="zk-access-toolbar"><label className="zk-access-search"><Search aria-hidden="true" /><input type="search" aria-label="Search groups" placeholder="Find a group…" value={query} onChange={e => setQuery(e.target.value)} /></label></div>
          {filtered.length ? <ul className="zk-access-group-list">{filtered.map(group => <li key={group.id}><button type="button" aria-label={'Manage ' + group.name} aria-pressed={group.id === p.selectedGroupId} onClick={() => p.onSelectGroupId(group.id)}><AccessArtwork kind="groups" /><span><strong>{group.name}</strong><small>{group.memberCount} members{group.id === p.selectedGroupId ? ' · Selected' : ''}</small></span><ArrowRight size={16} /></button></li>)}</ul> : <AccessEmpty title={query ? 'No matching groups' : 'Your first group starts here'} description={query ? 'Try a different name.' : 'Create a team above, then add its members.'} />}

        </section>
        <section className="zk-access-card" id="access-group-editor" tabIndex={-1} aria-label="Selected group editor"><header><div><p className="zk-access-eyebrow">SELECTED GROUP</p><h3 style={{ overflowWrap: 'anywhere' }}>{p.selectedGroup?.name || 'Choose a group'}</h3></div>{p.selectedGroup && <AccessBadge tone="sage">{p.selectedGroup.memberCount} members</AccessBadge>}</header>
          {p.selectedGroup ? <div className="zk-access-body"><div className="zk-access-fields"><label className="zk-access-field">Group name<input value={p.groupEditName} onChange={e => p.onGroupEditNameChange(e.target.value)} /></label><label className="zk-access-field">Description<input value={p.groupEditDescription} onChange={e => p.onGroupEditDescriptionChange(e.target.value)} /></label></div><div className="zk-access-actions" style={{ marginTop: 20 }}><button type="button" className="zk-access-button" data-primary onClick={p.onUpdateGroup} disabled={p.isGroupActionBusy || !p.groupEditName.trim()}>Save changes</button><button type="button" className="zk-access-button" onClick={() => p.onSelectGroupId('')}>Clear selection</button></div>
            <section className="zk-access-divider"><h4>Group members</h4><ul className="zk-access-lines">{p.selectedGroup.members.map(member => <li key={member.memberId}><div><strong>{member.email || member.userId}</strong><small>{member.role} · {member.status}</small></div><button type="button" className="zk-access-button" data-danger onClick={() => p.onRemoveGroupMember(member.memberId)} disabled={p.isGroupActionBusy}>Remove</button></li>)}</ul>{!p.selectedGroup.members.length && <p style={{ margin: '16px 0' }}>No members in this group yet.</p>}<div className="zk-access-fields" style={{ marginTop: 20, alignItems: 'end' }}><label className="zk-access-field">Add an active member<select value={p.groupMemberToAssign} onChange={e => p.onGroupMemberToAssignChange(e.target.value)}><option value="">Select active member</option>{available.map(member => <option key={member.id} value={member.id}>{member.email || member.userId}</option>)}</select></label><button type="button" className="zk-access-button" onClick={p.onAssignGroupMember} disabled={p.isGroupActionBusy || !p.groupMemberToAssign}><Plus size={16} />Add member</button></div></section>
            <div className="zk-access-divider"><p className="zk-access-note">Group membership and vault permissions are managed separately. Review the shared vault’s permissions when granting team access.</p><div className="zk-access-actions" style={{ marginTop: 20 }}><button type="button" className="zk-access-button" onClick={p.onOpenSharedVaults}>Open shared vaults <ArrowRight size={16} /></button><button type="button" className="zk-access-button" data-danger onClick={p.onDeleteGroup} disabled={p.isGroupActionBusy}>Delete group</button></div></div>
          </div> : <AccessEmpty title="Select a team to manage it" description="Its membership and settings will appear here." />}
        </section>
      </div>
    </AccessState>
  </div>;
}
