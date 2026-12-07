import { useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Search, UserRoundPlus } from 'lucide-react';
import type { OrganizationMemberStats, OrganizationMemberSummary, OrganizationRole } from '@/lib/organizationApi';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import { AccessArtwork } from './AccessArtwork';
import { AccessBadge, AccessEmpty, AccessHeading, AccessRefresh, AccessState } from './OrganizationAccessUI';
import { focusAccessSection } from '@/lib/accessSectionNavigation';
type MembersFocusId = 'all' | 'active' | 'pending' | 'suspended' | 'removed' | 'stale';

interface OrganizationsMembersPanelProps {
  resourceState: DashboardResourceState;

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

export function OrganizationsMembersPanel(p: OrganizationsMembersPanelProps) {
  const [sort, setSort] = useState('recent');
  const [page, setPage] = useState(0);
  const rows = useMemo(() => [...p.visibleMembers].sort((a, b) => sort === 'name'
    ? (a.email || a.userId).localeCompare(b.email || b.userId)
    : (Date.parse(b.lastActiveAt || '') || 0) - (Date.parse(a.lastActiveAt || '') || 0)), [p.visibleMembers, sort]);
  const lastPage = Math.max(0, Math.ceil(rows.length / 10) - 1);
  const currentPage = Math.min(page, lastPage);
  const displayed = rows.slice(currentPage * 10, currentPage * 10 + 10);
  const statuses = [
    { label: 'Active', value: p.memberStats.active, color: '#368675' },
    { label: 'Pending', value: p.memberStats.pending, color: '#6389c9' },
    { label: 'Suspended', value: p.memberStats.suspended, color: '#c2984d' },
    { label: 'Removed', value: p.memberStats.removed, color: '#a9b6c5' },
  ];
  const statusTotal = statuses.reduce((sum, item) => sum + item.value, 0);
  const manageable = p.members.filter(member => member.status !== 'removed' && member.id !== p.selectedOrganizationMemberId);
  const target = manageable.find(member => member.id === p.memberStatusTargetId);
  const selectFocus = (focus: MembersFocusId) => { setPage(0); p.onSelectFocus(focus); };
  return <div className="zk-access" data-access-panel="members">
    <AccessHeading eyebrow="PEOPLE & MEMBERSHIP" title="Members & access" description="Find a member, check their role and manage their organization access." art="members" actions={<><AccessRefresh busy={p.isMembersLoading} onClick={p.onRefreshMembers} /><button className="zk-access-button" data-primary type="button" onClick={p.onOpenInviteTab}><UserRoundPlus size={16} />Invite member</button></>} />
    <AccessState state={p.membersAccessBlocked ? 'restricted' : p.resourceState} retry={p.onRefreshMembers} title="Member details">
      <div className="zk-access-member-snapshot">
        <section className="zk-access-composition" aria-label="Membership status">
          <header><div><p className="zk-access-eyebrow">MEMBERSHIP AT A GLANCE</p><strong>{p.memberStats.total} <small>members</small></strong></div><AccessArtwork kind="members" /></header>
          {statusTotal > 0 && <div className="zk-access-statusbar" aria-hidden="true">{statuses.filter(s => s.value > 0).map(s => <span key={s.label} title={s.label + ': ' + s.value} style={{ width: (s.value / statusTotal * 100) + '%', background: s.color }} />)}</div>}
          <div className="zk-access-legend">{statuses.map(s => <span key={s.label}><i style={{ background: s.color }} aria-hidden="true" />{s.label} <strong>{s.value}</strong></span>)}</div>
        </section>
        <section className="zk-access-review-list" aria-label="Membership review"><div><strong>{p.privilegedMembersCount}</strong><p>Privileged members</p><small>Owner, admin and manager roles</small></div><div><strong>{p.staleMembersCount}</strong><p>Inactive 30+ days</p><small>Active memberships to review</small></div><div><strong>{p.activeOwnersCount}</strong><p>Active owners</p></div><div><strong>{p.inactiveMembersCount}</strong><p>Inactive memberships</p></div></section>
      </div>
      <section className="zk-access-card" id="access-member-directory" tabIndex={-1} aria-label="Member directory">
        <header><div><h3>Member directory</h3><p>{rows.length} {rows.length === 1 ? 'member' : 'members'} in this view</p></div><label className="zk-access-field"><span className="sr-only">Sort members</span><select aria-label="Sort members" value={sort} onChange={e => { setSort(e.target.value); setPage(0); }}><option value="recent">Recently active</option><option value="name">Name A–Z</option></select></label></header>
        <div className="zk-access-toolbar"><label className="zk-access-search"><Search aria-hidden="true" /><input type="search" aria-label="Search members" value={p.memberSearchQuery} onChange={e => { p.onMemberSearchQueryChange(e.target.value); setPage(0); }} placeholder="Find a name, email or role" /></label><div className="zk-access-filters" aria-label="Filter members by status" role="group">{(['all','active','pending','suspended','removed','stale'] as MembersFocusId[]).map(focus => <button key={focus} type="button" aria-pressed={(p.activeFocus || 'all') === focus} onClick={() => selectFocus(focus)}>{focus === 'stale' ? 'Inactive 30+ days' : focus[0].toUpperCase() + focus.slice(1)}</button>)}</div></div>
        {displayed.length ? <div className="zk-access-table-scroll" role="region" aria-label="Member directory table" tabIndex={0}><table className="zk-access-record-table"><caption className="sr-only">Members, organization roles, status, group and grant counts, last activity</caption><thead><tr><th scope="col">MEMBER</th><th scope="col">ROLE</th><th scope="col">STATUS</th><th scope="col">GROUPS</th><th scope="col">GRANTS</th><th scope="col">LAST ACTIVE</th><th scope="col">ACTION</th></tr></thead><tbody>{displayed.map(member => <tr key={member.id}><th scope="row"><div className="zk-access-person"><span aria-hidden="true">{(member.email || member.userId).slice(0,2).toUpperCase()}</span><div><strong>{member.email || member.userId}</strong><small>{member.id === p.selectedOrganizationMemberId ? 'Your membership' : p.roleLabels[member.role] + ' membership'}</small></div></div></th><td data-label="Role"><AccessBadge>{p.roleLabels[member.role]}</AccessBadge></td><td data-label="Status"><AccessBadge tone={member.status === 'active' ? 'sage' : member.status === 'suspended' ? 'amber' : member.status === 'removed' ? 'slate' : 'blue'}>{member.status}</AccessBadge></td><td data-label="Groups">{member.groupCount}</td><td data-label="Grants">{member.activeGrantCount}</td><td data-label="Last active">{p.formatDateTime(member.lastActiveAt || null)}</td><td data-label="Action">{member.id === p.selectedOrganizationMemberId ? <small>Your membership</small> : member.status === "removed" ? <small>Removed</small> : <button type="button" className="zk-access-button" aria-label={"Manage access for " + (member.email || member.userId)} disabled={!p.canManageRoleAssignments} onClick={() => { p.onMemberStatusTargetChange(member.id); focusAccessSection("access-member-management"); }}>Manage access</button>}</td></tr>)}</tbody></table></div> : <AccessEmpty title="No members in this view" description="Try another search or status filter, or invite someone to your organization." action={<button className="zk-access-button" type="button" onClick={() => { p.onMemberSearchQueryChange(''); selectFocus('all'); }}>Clear filters</button>} />}
        {rows.length > 0 && <footer className="zk-access-pagination"><span>{currentPage * 10 + 1}–{Math.min((currentPage + 1) * 10, rows.length)} of {rows.length}</span><div><button type="button" className="zk-access-button" aria-label="Previous members" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} /></button><button type="button" className="zk-access-button" aria-label="Next members" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}><ChevronRight size={16} /></button></div></footer>}
      </section>
      <div className="zk-access-two"><section className="zk-access-card" id="access-member-management" tabIndex={-1} aria-label="Manage a membership"><header><div><h3>Manage a membership</h3><p>Pause organization access or restore a suspended member.</p></div><AccessBadge tone={p.canManageRoleAssignments ? 'sage' : 'amber'}>{p.canManageRoleAssignments ? 'Manage access' : 'Read only'}</AccessBadge></header><div className="zk-access-body zk-access-form"><label className="zk-access-field">Member<select value={p.memberStatusTargetId} onChange={e => p.onMemberStatusTargetChange(e.target.value)} disabled={!p.canManageRoleAssignments}><option value="">Select a member</option>{manageable.map(member => <option key={member.id} value={member.id}>{member.email || member.userId} · {member.status}</option>)}</select></label>{target && <p className="zk-access-note">Current status: <strong>{target.status}</strong>. Suspending this membership revokes its sessions; reactivation restores organization membership.</p>}{!p.canManageRoleAssignments && <p className="zk-access-note">Your role can view memberships. An owner or administrator must change their status.</p>}<div className="zk-access-actions"><button type="button" className="zk-access-button" data-danger onClick={() => p.onMemberStatusChange('suspended')} disabled={!p.canManageRoleAssignments || p.isMemberStatusBusy || !target || target.status === 'suspended'}>Suspend access</button><button type="button" className="zk-access-button" onClick={() => p.onMemberStatusChange('active')} disabled={!p.canManageRoleAssignments || p.isMemberStatusBusy || !target || target.status !== 'suspended'}>Reactivate member <ArrowRight size={16} /></button></div></div></section><aside className="zk-access-side"><AccessArtwork kind="roles" /><h3>Access follows responsibility.</h3><p>Review privileged roles and inactive memberships regularly. Group and grant counts help you see the scope before making a change.</p><dl className="zk-access-dl"><div><dt>Active owners</dt><dd>{p.activeOwnersCount}</dd></div><div><dt>Removed memberships</dt><dd>{p.memberStats.removed}</dd></div></dl></aside></div>
    </AccessState>
  </div>;
}
