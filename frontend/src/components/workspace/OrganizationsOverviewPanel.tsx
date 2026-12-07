import { useMemo, useState } from 'react';
import { ArrowRight, ArrowUpRight, Check, Fingerprint, Plus, Search, Settings, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import SyncIndicator from '@/components/ui/SyncIndicator';
import LoadingState from '@/components/LoadingState';
import { OrganizationArtwork } from './OrganizationArtwork';
import { OrganizationWorkspaceArtwork } from './OrganizationWorkspaceArtwork';
import { OrganizationHomeHeader } from './OrganizationHomeHeader';
import { canOpenOrganizationSection } from '@/lib/organizationWorkspaceContext';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import type { OrganizationGroupSummary, OrganizationSummary } from '@/lib/organizationApi';
import '@/styles/organization-home.css';
import '@/styles/organization-profile.css';

type OverviewTarget = 'members' | 'groups' | 'shared-vaults' | 'settings' | 'identity' | 'security-center';
interface OrganizationsOverviewPanelProps {
  isOrganizationsLoading: boolean;
  organizations: OrganizationSummary[];
  selectedOrganizationId: string;
  onSelectOrganization: (id: string) => void;
  onRefreshOrganizations: () => void;
  selectorRef?: (select: HTMLSelectElement | null) => void;
  memberStats: { total: number; active: number };
  vaultStats: { total: number; active: number };
  groups: OrganizationGroupSummary[];
  resourceStates: Record<'members' | 'vaults' | 'groups' | 'policies', DashboardResourceState>;
  onRefreshData: () => void;
  onOpenGroup: (id: string) => void;
  organizationNeedsBootstrap: boolean;
  isBootstrappingWorkspace: boolean;
  onBootstrapWorkspace: () => void;
  onQuickInvite?: () => void;
  readinessChecks: { id: string; label: string; done: boolean }[];
  onNavigateToTab: (tab: OverviewTarget) => void;
  initialLoading?: boolean;
}

const stateCopy = (state: DashboardResourceState) => state === 'loading' ? 'Updating…' : state === 'restricted' ? 'Restricted for your role' : 'Unable to load';
const checkResource = { vault: 'vaults', group: 'groups', policy: 'policies', owner: 'members' } as const;

function GroupState({ state, retry }: { state: DashboardResourceState; retry: () => void }) {
  return <div className="zk-ov-state" role="status" aria-busy={state === 'loading'}>
    {state === 'loading' ? <><div className="zk-ov-skeleton" /><div className="zk-ov-skeleton" /><p>Updating your teams…</p></> : <><OrganizationArtwork kind={state === 'restricted' ? 'privileged' : 'connection'} /><h3>{state === 'restricted' ? 'Team directory is restricted' : 'Teams couldn’t be loaded'}</h3><p>{state === 'restricted' ? 'Your role does not include team membership details.' : 'Your organization details are still available.'}</p>{state === 'error' && <button className="zk-ov-link" type="button" onClick={retry}>Try again <ArrowRight size={16} /></button>}</>}
  </div>;
}

export function OrganizationsOverviewPanel(props: OrganizationsOverviewPanelProps) {
  const { organizations, selectedOrganizationId, memberStats, vaultStats, groups, resourceStates, onNavigateToTab, onOpenGroup, onRefreshData, onQuickInvite, readinessChecks } = props;
  const organization = organizations.find(org => org.id === selectedOrganizationId);
  const role = organization?.role || 'member';
  const canManage = canOpenOrganizationSection('access', role);
  const canSettings = canOpenOrganizationSection('settings', role);
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('all');
  const [chosenGroupId, setChosenGroupId] = useState('');
  const filteredGroups = useMemo(() => groups.filter(group =>
    `${group.name} ${group.description}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()) &&
    (teamFilter === 'all' || (teamFilter === 'empty' ? group.memberCount === 0 : group.memberCount > 0)),
  ).sort((a, b) => a.name.localeCompare(b.name)), [groups, search, teamFilter]);
  const selectedGroup = filteredGroups.find(group => group.id === chosenGroupId) || filteredGroups[0];
  const activeTeamMembers = selectedGroup?.members.filter(member => member.status === 'active').length ?? 0;
  const groupDetailsComplete = !!selectedGroup && selectedGroup.members.length === selectedGroup.memberCount;
  const created = organization?.createdAt ? new Date(organization.createdAt) : null;
  const createdLabel = created && Number.isFinite(created.getTime()) ? created.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not recorded';
  const busy = Object.values(resourceStates).includes('loading');
  const resources = [
    { title: 'People', count: memberStats.total, detail: `${memberStats.active} active memberships`, state: resourceStates.members, art: 'team' as const, tab: 'members' as const, allowed: canManage },
    { title: 'Teams', count: groups.length, detail: 'Groups in this workspace', state: resourceStates.groups, art: 'connection' as const, tab: 'groups' as const, allowed: canManage },
    { title: 'Shared vaults', count: vaultStats.total, detail: `${vaultStats.active} active vaults`, state: resourceStates.vaults, art: 'vault' as const, tab: 'shared-vaults' as const, allowed: canOpenOrganizationSection('vaults', role) },
  ];
  const steps = readinessChecks.map(check => ({ ...check, state: check.id === 'org' ? 'ready' as const : resourceStates[checkResource[check.id as keyof typeof checkResource]] || 'error' as const }));
  const complete = steps.filter(step => step.state === 'ready' && step.done).length;
  const allKnown = steps.every(step => step.state === 'ready');
  const shortcuts = [
    { title: 'Workspace settings', detail: 'Name, preferences and organization controls.', tab: 'settings' as const, section: 'settings' as const, icon: Settings },
    { title: 'Identity & sign-in', detail: 'Identity providers and lifecycle controls.', tab: 'identity' as const, section: 'identityLifecycle' as const, icon: Fingerprint },
    { title: 'Security center', detail: 'Policies, ownership and access reviews.', tab: 'security-center' as const, section: 'security' as const, icon: ShieldCheck },
  ].filter(shortcut => canOpenOrganizationSection(shortcut.section, role));

  return <div className="zk-org-home zk-org-profile-page zk-ov">
    <OrganizationHomeHeader page="overview" organizations={organizations} selectedId={selectedOrganizationId} loading={props.isOrganizationsLoading} onSelect={props.onSelectOrganization} onRefresh={props.onRefreshOrganizations} selectorRef={props.selectorRef} />
    {props.initialLoading ? <LoadingState workspace title="Opening Organization" description="Loading your organization’s people, teams, and vaults." /> : organization ? <>
      <section className="zk-ov-identity" aria-label="Organization details">
        <div className="zk-ov-identity-main"><p className="zk-org-kicker">ORGANIZATION DETAILS</p><h2>{organization.name}</h2><div className="zk-ov-identity-actions">{onQuickInvite && canManage && <Button type="button" onClick={onQuickInvite}><Plus size={16} />Invite member</Button>}{canSettings && <button className="zk-ov-link" type="button" onClick={() => onNavigateToTab('settings')}>Manage organization <ArrowUpRight size={16} /></button>}</div></div>
        <OrganizationWorkspaceArtwork />
        <dl className="zk-ov-facts"><div><dt>Workspace address</dt><dd>{organization.slug || 'Not set'}</dd></div><div><dt>Your role</dt><dd className="zk-ov-capitalize">{role}</dd></div><div><dt>Created</dt><dd>{createdLabel}</dd></div><div><dt>Organization status</dt><dd><span className="zk-ov-status" data-active={organization.status === 'active'}>{organization.status || 'Not recorded'}</span></dd></div></dl>
      </section>

      <div className="zk-ov-resource-row" aria-label="Workspace directory">{resources.map(resource => <section key={resource.title} aria-busy={resource.state === 'loading'}><OrganizationArtwork kind={resource.art} /><div><h3>{resource.title}<strong>{resource.state === 'ready' ? resource.count : '—'}</strong></h3><p>{resource.state === 'ready' ? resource.detail : stateCopy(resource.state)}</p></div>{resource.allowed && <button type="button" aria-label={`Explore ${resource.title.toLowerCase()}`} onClick={() => onNavigateToTab(resource.tab)}><ArrowUpRight size={19} /></button>}</section>)}</div>

      <section className="zk-ov-team-workspace" aria-labelledby="organization-teams-heading">
        <header className="zk-ov-section-heading"><div><h2 id="organization-teams-heading">Teams</h2></div><button className="zk-ov-refresh" type="button" aria-label="Refresh overview data" disabled={busy} onClick={onRefreshData}><SyncIndicator busy={busy} />{busy ? 'Updating…' : 'Refresh details'}</button></header>
        {Object.values(resourceStates).includes('error') && <p className="zk-ov-warning" role="status">Some details couldn’t be loaded. Refresh details to try again; unavailable counts are hidden.</p>}
        {resourceStates.groups !== 'ready' ? <GroupState state={resourceStates.groups} retry={onRefreshData} /> : groups.length === 0 ? <div className="zk-ov-empty"><OrganizationArtwork kind="team" /><div><h3>Your first team starts here</h3><p>Bring people with shared responsibilities into a group.</p>{canManage && <button className="zk-ov-link" type="button" onClick={() => onNavigateToTab('groups')}>Create a team <Plus size={16} /></button>}</div></div> : <div className="zk-ov-explorer">
          <div className="zk-ov-team-index"><label className="zk-ov-search"><Search size={17} aria-hidden="true" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a team…" aria-label="Find a team" /></label><div className="zk-ov-team-filter"><span aria-live="polite">{filteredGroups.length} {filteredGroups.length === 1 ? 'team' : 'teams'}</span><select aria-label="Team membership filter" value={teamFilter} onChange={event => setTeamFilter(event.target.value)}><option value="all">All teams</option><option value="populated">With members</option><option value="empty">Empty teams</option></select></div>
            {filteredGroups.length ? <ul className="zk-ov-team-list" aria-label="Teams in this workspace">{filteredGroups.map(group => <li key={group.id}><button type="button" aria-pressed={group.id === selectedGroup?.id} onClick={() => setChosenGroupId(group.id)}><span className="zk-ov-team-icon"><Users size={20} aria-hidden="true" /></span><span><strong>{group.name}</strong><small>{group.memberCount} {group.memberCount === 1 ? 'member' : 'members'}</small></span><ArrowRight size={16} aria-hidden="true" /></button></li>)}</ul> : <div className="zk-ov-no-match"><h3>No matching teams</h3><p>Try another name or membership filter.</p><button className="zk-ov-link" type="button" onClick={() => { setSearch(''); setTeamFilter('all'); }}>Clear filters</button></div>}
            {canManage && <button className="zk-ov-add-team" type="button" onClick={() => onNavigateToTab('groups')}><Plus size={16} />Manage teams</button>}
          </div>
          <div className="zk-ov-team-detail" role="region" aria-label="Selected team details" aria-live="polite">
            {selectedGroup ? <><header><div><p className="zk-org-kicker">TEAM PROFILE</p><h3>{selectedGroup.name}</h3><p>{selectedGroup.description || 'A group in your organization.'}</p></div><OrganizationArtwork kind="team" /></header>
              <div className="zk-ov-member-health"><div><strong>{selectedGroup.memberCount} {selectedGroup.memberCount === 1 ? 'member' : 'members'}</strong><span>{groupDetailsComplete ? `${activeTeamMembers} active` : 'Some membership details unavailable'}</span></div>{groupDetailsComplete && selectedGroup.memberCount > 0 && <div className="zk-ov-member-track" role="meter" aria-label="Active team memberships" aria-valuemin={0} aria-valuemax={selectedGroup.memberCount} aria-valuenow={activeTeamMembers}><span style={{ width: `${activeTeamMembers / selectedGroup.memberCount * 100}%` }} /></div>}</div>
              {selectedGroup.members.length ? <ul className="zk-ov-member-list" aria-label="Team members">{selectedGroup.members.map(member => <li key={member.memberId}><span className="zk-ov-member-avatar" aria-hidden="true">{(member.email || 'M').slice(0, 1).toUpperCase()}</span><div><strong>{member.email || 'Organization member'}</strong><small>{member.role}</small></div><span className="zk-ov-member-status" data-active={member.status === 'active'}>{member.status || 'Unknown'}</span></li>)}</ul> : <div className="zk-ov-members-empty"><Users size={25} /><p>{selectedGroup.memberCount === 0 ? 'No members in this team yet.' : 'Member details are unavailable.'}</p></div>}
              <footer><span>Memberships can overlap across teams.</span>{canManage && <button className="zk-ov-link" type="button" onClick={() => onOpenGroup(selectedGroup.id)}>Open team <ArrowUpRight size={16} /></button>}</footer>
            </> : <div className="zk-ov-selection-empty"><OrganizationArtwork kind="connection" /><p>Find a team to explore its members.</p></div>}
          </div>
        </div>}
      </section>

      <div className="zk-ov-foundations-layout"><section className="zk-ov-foundations"><header className="zk-ov-section-heading"><h2>Workspace setup</h2><OrganizationArtwork kind="clear" /></header><div className="zk-ov-progress-label"><strong>{complete}<span> / {steps.length}</span></strong><p>{allKnown ? 'steps complete' : 'steps verified · some details unavailable'}</p></div><div className="zk-ov-steps-bar" aria-hidden="true">{steps.map(step => <span key={step.id} data-state={step.state !== 'ready' ? 'unknown' : step.done ? 'done' : 'todo'} />)}</div><ol>{steps.map((step, index) => <li key={step.id}><span className="zk-ov-step-mark" data-done={step.state === 'ready' && step.done}>{step.state === 'ready' && step.done ? <Check size={15} /> : index + 1}</span><strong>{step.label}</strong><small>{step.state !== 'ready' ? stateCopy(step.state) : step.done ? 'Complete' : 'To do'}</small></li>)}</ol>
        {props.organizationNeedsBootstrap && canManage && resourceStates.groups === 'ready' && resourceStates.vaults === 'ready' && <details className="zk-ov-starter"><summary>Add a starter workspace</summary><p>Creates Engineering, Finance and Support groups, matching shared vaults and group permissions. Existing matching groups and vaults are reused.</p><Button type="button" onClick={props.onBootstrapWorkspace} disabled={props.isBootstrappingWorkspace}>{props.isBootstrappingWorkspace ? <SyncIndicator busy /> : <Plus size={16} />}{props.isBootstrappingWorkspace ? 'Setting up…' : 'Add starter groups & vaults'}</Button></details>}
      </section><aside className="zk-ov-controls"><OrganizationArtwork kind="privileged" /><p className="zk-org-kicker">YOUR WORKSPACE CONTROLS</p><h2>Keep the details in order.</h2><p>Find the settings available to your organization role.</p>{shortcuts.length ? <nav aria-label="Organization settings shortcuts">{shortcuts.map(({ title, detail, tab, icon: Icon }) => <button key={tab} type="button" onClick={() => onNavigateToTab(tab)}><Icon size={19} /><span><strong>{title}</strong><small>{detail}</small></span><ArrowRight size={16} /></button>)}</nav> : <p className="zk-ov-permission-note">An owner or administrator manages organization settings.</p>}</aside></div>
    </> : <p className="zk-org-inline-state">Select an organization to view its details.</p>}
  </div>;
}
