import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ArrowRight, Check } from 'lucide-react';
import type { OrganizationMemberSummary, OrganizationRole, OrganizationRoleMatrixEntry } from '@/lib/organizationApi';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import { AccessArtwork } from './AccessArtwork';
import { AccessBadge, AccessEmpty, AccessHeading, AccessRefresh, AccessState } from './OrganizationAccessUI';
type RoleVisualMeta = {
  icon: LucideIcon;
  cardTone: string;
  chipTone: string;
};

interface OrganizationsRolesPanelProps {
  resourceState: DashboardResourceState;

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

export function OrganizationsRolesPanel(p: OrganizationsRolesPanelProps) {
  const [chosenRole, setChosenRole] = useState<OrganizationRole>(p.currentOrganizationRole);
  const selected = p.roleMatrix.find(entry => entry.role === chosenRole) || p.roleMatrix[0];
  const capabilities = [...new Set(p.roleMatrix.flatMap(entry => entry.capabilities))];
  return <div className="zk-access" data-access-panel="roles">
    <AccessHeading art="roles" eyebrow="ROLE GOVERNANCE" title="Roles & permissions" description="Change a member’s role, then compare what each role can do." actions={<AccessRefresh busy={p.isRolesLoading} onClick={p.onRefreshRoleMatrix} label="Refresh roles" />} />
    <AccessState state={p.rolesAccessBlocked ? 'restricted' : p.resourceState} retry={p.onRefreshRoleMatrix} title="Role details">
      <div className="zk-access-two"><section className="zk-access-card" id="access-role-assignment" tabIndex={-1} aria-label="Change a member’s role"><header><div><h3>Change a member’s role</h3><p>Review the current and proposed role before applying.</p></div><AccessBadge tone={p.canManageRoleAssignments ? 'sage' : 'amber'}>{p.canManageRoleAssignments ? 'Changes allowed' : 'Read only'}</AccessBadge></header><div className="zk-access-body zk-access-form"><div className="zk-access-fields"><label className="zk-access-field">Member<select value={p.roleUpdateMemberId} onChange={e => p.onRoleUpdateMemberIdChange(e.target.value)} disabled={!p.canManageRoleAssignments}><option value="">Select member</option>{p.members.filter(member => member.status !== 'removed').map(member => <option key={member.id} value={member.id}>{member.email || member.userId}</option>)}</select></label><label className="zk-access-field">New role<select value={p.roleUpdateTarget} onChange={e => p.onRoleUpdateTargetChange(e.target.value as OrganizationRole)} disabled={!p.canManageRoleAssignments || !p.actorAssignableRoles.length}>{!p.actorAssignableRoles.length && <option value={p.roleUpdateTarget}>No assignable roles</option>}{p.actorAssignableRoles.map(role => <option key={role} value={role}>{p.roleLabels[role]}</option>)}</select></label></div><div className="zk-access-compare"><div><small>Current role</small><strong>{p.roleSelectedMember ? p.roleLabels[p.roleSelectedMember.role] : 'Select a member'}</strong></div><ArrowRight size={18} aria-hidden="true" /><div><small>Proposed role</small><strong>{p.roleLabels[p.roleUpdateTarget]}</strong></div></div>{p.roleAssignmentBlockedReason && <p className="zk-access-note" data-tone="amber">{p.roleAssignmentBlockedReason}</p>}<button className="zk-access-button" data-primary type="button" onClick={p.onUpdateMemberRole} disabled={p.isRoleUpdateBusy || !p.roleUpdateMemberId || !p.actorAssignableRoles.length || !p.canManageRoleAssignments || !!p.roleAssignmentBlockedReason}>{p.isRoleUpdateBusy ? 'Updating…' : 'Update member role'}</button></div></section>
        <aside className="zk-access-side"><AccessArtwork kind="roles" /><h3>Your assignment scope</h3><p>{p.roleIntentSummary[p.currentOrganizationRole]}</p><dl className="zk-access-dl"><div><dt>Your role</dt><dd>{p.roleLabels[p.currentOrganizationRole]}</dd></div><div><dt>Active organization members</dt><dd>{p.roleActiveMembersCount}</dd></div></dl><h4 style={{ margin: '20px 0 12px' }}>Roles you can assign</h4><div className="zk-access-chips">{p.actorAssignableRoles.map(role => <AccessBadge key={role} tone="sage">{p.roleLabels[role]}</AccessBadge>)}</div><button type="button" className="zk-access-button" style={{ marginTop: 24 }} onClick={p.onOpenMembers}>Open members <ArrowRight size={16} /></button></aside>
      </div>
      <section className="zk-access-card" id="access-role-guide" tabIndex={-1} aria-label="Role explorer"><header><div><h3>Role explorer</h3><p>{p.roleMatrix.length} role definitions · {capabilities.length} distinct capabilities. Reference only; use the form above to change a member’s role.</p></div><AccessBadge>Your role: {p.roleLabels[p.currentOrganizationRole]}</AccessBadge></header>
        {selected ? <div className="zk-access-role-layout"><nav className="zk-access-role-picker" aria-label="Explore organization roles">{p.roleMatrix.map(entry => <button type="button" key={entry.role} aria-pressed={selected.role === entry.role} onClick={() => setChosenRole(entry.role)}>{p.roleLabels[entry.role]}<small>{entry.capabilities.length}</small></button>)}</nav><div className="zk-access-role-detail" aria-live="polite"><header><AccessArtwork kind={selected.role === 'owner' || selected.role === 'admin' ? 'roles' : 'members'} /><div><h3>{p.roleLabels[selected.role]}</h3><p>{p.roleIntentSummary[selected.role]}</p></div></header><h4>Capabilities</h4><ul className="zk-access-capabilities">{selected.capabilities.map(capability => <li key={capability}><Check size={15} aria-hidden="true" />{p.formatCapabilityLabel(capability)}</li>)}</ul>{!selected.capabilities.length && <p>No capabilities listed.</p>}<h4>Can assign</h4><div className="zk-access-chips">{selected.canAssign.length ? selected.canAssign.map(role => <AccessBadge key={role} tone="sage">{p.roleLabels[role]}</AccessBadge>) : <p>This role cannot assign other roles.</p>}</div><h4>Access sections</h4><div className="zk-access-chips">{(p.roleVisibleAccessLabels[selected.role] || []).map(label => <AccessBadge key={label} tone="slate">{label}</AccessBadge>)}</div></div></div> : <AccessEmpty art="roles" title="No role definitions available" description="Refresh roles to retrieve this organization’s capability catalog." />}
      </section>
      <section className="zk-access-card" id="access-role-matrix" tabIndex={-1} aria-label="Full capability matrix"><header><div><h3>Full capability matrix</h3><p>Compare the permissions included in every role.</p></div><AccessBadge tone="slate">Reference</AccessBadge></header><div className="zk-access-table-scroll" role="region" aria-label="Role capability comparison" tabIndex={0}><table style={{ minWidth: 700 }}><thead><tr><th scope="col">CAPABILITY</th>{p.roleMatrix.map(entry => <th key={entry.role} scope="col">{p.roleLabels[entry.role]}</th>)}</tr></thead><tbody>{capabilities.map(capability => <tr key={capability}><th scope="row">{p.formatCapabilityLabel(capability)}</th>{p.roleMatrix.map(entry => <td key={entry.role}>{entry.capabilities.includes(capability) ? <><Check size={16} aria-hidden="true" /><span className="sr-only">Allowed</span></> : <span aria-label="Not included">—</span>}</td>)}</tr>)}</tbody></table></div></section>
    </AccessState>
  </div>;
}
