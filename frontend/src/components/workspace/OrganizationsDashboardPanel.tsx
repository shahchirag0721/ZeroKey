import { useId, useMemo, useState } from 'react';
import { Activity, ArrowDownUp, ArrowRight, ArrowUpRight, Check, Plus, Search, ShieldCheck } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { OrganizationActivityCalendar } from './OrganizationActivityCalendar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import SyncIndicator from '@/components/ui/SyncIndicator';
import { OrganizationArtwork, type OrganizationArtworkKind } from './OrganizationArtwork';
import { OrganizationSecurityPosture } from './OrganizationInsights';
import { canOpenOrganizationSection } from '@/lib/organizationWorkspaceContext';
import { activityLabel, buildActivitySeries, type DashboardDataStates, type DashboardResourceState } from '@/lib/organizationDashboardInsights';
import type { OrganizationActivityEvent, OrganizationMemberStats, OrganizationRole, OrganizationVaultSummary } from '@/lib/organizationApi';
import '@/styles/organization-home.css';
import '@/styles/organization-dashboard.css';

type DashboardTabTarget = 'shared-vaults' | 'members' | 'groups' | 'policies' | 'audit-logs' | 'offboarding' | 'approvals' | 'security-center' | 'invite-revoke';
interface OrganizationsDashboardPanelProps {
  organizationId: string;
  memberStats: OrganizationMemberStats;
  vaults: OrganizationVaultSummary[];
  pendingGrantsCount: number;
  privilegedMembersCount: number;
  staleMembersCount: number;
  activeOwnersCount: number;
  policies: { requireMfa: boolean; requireAdminPasskey: boolean } | null;
  dataStates: DashboardDataStates;
  onRefreshData: () => void;
  onRefreshActivity: () => void;
  activityEvents: OrganizationActivityEvent[];
  activityHasMore: boolean;
  formatDateTime: (value: string | null) => string;
  onNavigateToTab: (tab: DashboardTabTarget) => void;
  onOpenVault: (id: string) => void;
  newOrgName: string;
  onNewOrgNameChange: (value: string) => void;
  newOrgSlug: string;
  onNewOrgSlugChange: (value: string) => void;
  onCreateOrganization: () => void;
  isCreatingOrg: boolean;
  role: OrganizationRole;
}

const stateText = (state: DashboardResourceState) => state === 'loading' ? 'Updating…' : state === 'restricted' ? 'Restricted for your role' : 'Unable to load';

function DataNotice({ state, retry, children }: { state: DashboardResourceState; retry: () => void; children: React.ReactNode }) {
  if (state === 'ready') return children;
  return <div className="zk-od-data-state" role="status" aria-busy={state === 'loading'}>
    {state === 'loading' ? <><div className="zk-od-skeleton" /><div className="zk-od-skeleton" /><p>Loading this section…</p></> : <><OrganizationArtwork kind={state === 'restricted' ? 'privileged' : 'connection'} /><h3>{state === 'restricted' ? 'Limited to authorized roles' : 'This section couldn’t load'}</h3><p>{state === 'restricted' ? 'Your organization role does not include this information.' : 'Other sections are still available.'}</p>{state === 'error' && <button type="button" className="zk-od-link" onClick={retry}>Try again <ArrowRight size={15} /></button>}</>}
  </div>;
}

export function OrganizationsDashboardPanel(props: OrganizationsDashboardPanelProps) {
  const { memberStats, vaults, dataStates, policies, activeOwnersCount, pendingGrantsCount, staleMembersCount, privilegedMembersCount, activityEvents, activityHasMore, onRefreshActivity, onRefreshData, onNavigateToTab, onOpenVault, formatDateTime, role } = props;
  const nameId = useId(), slugId = useId(), activityDescriptionId = useId();
  const [range, setRange] = useState<7 | 30>(7);
  const [activityView, setActivityView] = useState<'bars' | 'calendar'>('bars');
  const [vaultQuery, setVaultQuery] = useState('');
  const [vaultStatus, setVaultStatus] = useState('all');
  const [nameOrder, setNameOrder] = useState<'asc' | 'desc'>('asc');
  const [vaultPage, setVaultPage] = useState(0);
  const series = useMemo(() => buildActivitySeries(activityEvents, range), [activityEvents, range]);
  const sampleCount = series.reduce((sum, day) => sum + day.count, 0);
  const archived = vaults.filter(vault => vault.status === 'archived').length;
  const available = (state: DashboardResourceState, value: number) => state === 'ready' ? value.toLocaleString() : '—';
  const canAccess = canOpenOrganizationSection('access', role);
  const canReview = role === 'owner' || role === 'admin';
  const canSecurity = canOpenOrganizationSection('security', role);
  const canVaults = canOpenOrganizationSection('vaults', role);
  const checks = [
    { label: 'Member MFA policy', clear: policies?.requireMfa, state: dataStates.policies },
    { label: 'Admin passkey policy', clear: policies?.requireAdminPasskey, state: dataStates.policies },
    { label: 'Backup ownership', clear: activeOwnersCount >= 2, state: dataStates.members },
    { label: 'Member activity review', clear: staleMembersCount === 0, state: dataStates.members },
    { label: 'Archived vault review', clear: archived === 0, state: dataStates.vaults },
    { label: 'Pending grant review', clear: pendingGrantsCount === 0, state: dataStates.requests },
  ];
  const checksReady = checks.every(check => check.state === 'ready') && policies !== null;
  const reviewFlags = checks.filter(check => !check.clear).length;
  const metrics: { label: string; value: number; detail: string; art: OrganizationArtworkKind; state: DashboardResourceState; tone: string }[] = [
    { label: 'Team members', value: memberStats.total, detail: `${memberStats.active} active memberships`, art: 'team', state: dataStates.members, tone: 'blue' },
    { label: 'Active vaults', value: vaults.length - archived, detail: `${archived} archived · ${vaults.length} total`, art: 'vault', state: dataStates.vaults, tone: 'mint' },
    { label: 'Pending grants', value: pendingGrantsCount, detail: 'Waiting for access to be issued', art: 'approval', state: dataStates.requests, tone: 'amber' },
    { label: 'Privileged members', value: privilegedMembersCount, detail: 'Active owners and administrators', art: 'privileged', state: dataStates.members, tone: 'paper' },
  ];
  const distribution = [
    { name: 'Active', value: memberStats.active, color: '#217c70' },
    { name: 'Pending', value: memberStats.pending, color: '#bd862e' },
    { name: 'Suspended', value: memberStats.suspended, color: '#a85a70' },
    { name: 'Removed', value: memberStats.removed, color: '#72839b' },
  ];
  const membershipTotal = distribution.reduce((sum, part) => sum + part.value, 0);
  const filteredVaults = useMemo(() => vaults.filter(vault =>
    (vaultStatus === 'all' || (vaultStatus === 'archived' ? vault.status === 'archived' : vault.status !== 'archived')) &&
    vault.name.toLocaleLowerCase().includes(vaultQuery.trim().toLocaleLowerCase()),
  ).sort((a, b) => nameOrder === 'asc' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)), [vaults, vaultStatus, vaultQuery, nameOrder]);
  const pageCount = Math.max(1, Math.ceil(filteredVaults.length / 5));
  const currentPage = Math.min(vaultPage, pageCount - 1);
  const recent = useMemo(() => [...activityEvents].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 6), [activityEvents]);
  const retryBusy = Object.values(dataStates).some(state => state === 'loading');

  return <div className="zk-org-home zk-org-command-page zk-od">
    <dl className="zk-od-metrics" aria-label="Organization summary">{metrics.map(metric => <div key={metric.label} data-tone={metric.tone} aria-busy={metric.state === 'loading'}><OrganizationArtwork kind={metric.art} /><div><dt>{metric.label}</dt><dd>{available(metric.state, metric.value)}</dd></div><p>{metric.state === 'ready' ? metric.detail : stateText(metric.state)}</p></div>)}</dl>
    {Object.values(dataStates).includes('error') && <div className="zk-od-error" role="status"><span>Some workspace data couldn’t be updated. Unavailable numbers are hidden.</span><button type="button" onClick={onRefreshData} disabled={retryBusy}><SyncIndicator busy={retryBusy} />Retry data</button></div>}

    <div className="zk-od-bento">
      <section className="zk-od-panel zk-od-activity" aria-labelledby="org-activity-title">
        <header>
          <h2 id="org-activity-title">Activity trends</h2>
          <div className="zk-od-activity-controls">
            {activityView === 'bars' && <div className="zk-od-range" role="group" aria-label="Activity time range">
              {([7, 30] as const).map(days => <button type="button" key={days} aria-pressed={range === days} onClick={() => setRange(days)}>{days} days</button>)}
            </div>}
            <div className="zk-od-range" role="group" aria-label="Activity chart view">
              <button type="button" aria-pressed={activityView === 'bars'} onClick={() => setActivityView('bars')}>Bars</button>
              <button type="button" aria-pressed={activityView === 'calendar'} onClick={() => setActivityView('calendar')}>Calendar</button>
            </div>
          </div>
        </header>
        {activityView === 'calendar' ? <OrganizationActivityCalendar organizationId={props.organizationId} /> : <DataNotice state={dataStates.activity} retry={onRefreshActivity}>
          <div className="zk-od-activity-total"><strong>{sampleCount}</strong><span>events in this range<br /><small>from the latest {activityEvents.length} retrieved</small></span><button className="zk-org-round-action" type="button" aria-label="Refresh recent activity" onClick={onRefreshActivity}><SyncIndicator /></button></div>
          {sampleCount > 0 ? <div className="zk-od-chart" aria-label="Daily event counts in the retrieved sample" aria-describedby={activityDescriptionId}>
            <ResponsiveContainer width="100%" height="100%"><BarChart data={series} accessibilityLayer margin={{ top: 12, right: 8, bottom: 0, left: -22 }}>
              <CartesianGrid stroke="#e0e8f1" strokeDasharray="3 4" vertical={false} />
              <XAxis dataKey="label" tick={{ fill: '#52667e', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={24} dy={6} />
              <YAxis allowDecimals={false} tick={{ fill: '#52667e', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: '#edf3fa' }} contentStyle={{ border: '1px solid #cbd9e8', borderRadius: 12, color: '#243c54', fontSize: 12 }} formatter={(value: number) => [value, 'Events in sample']} />
              <Bar dataKey="count" fill="#527fbe" radius={[5, 5, 0, 0]} maxBarSize={32} isAnimationActive={false} />
            </BarChart></ResponsiveContainer>
          </div> : <div className="zk-od-chart-empty"><OrganizationArtwork kind="activity" /><h3>{activityEvents.length ? 'No retrieved events in this range' : 'Your workspace journal starts here'}</h3><p>{activityEvents.length ? 'Try a longer range or open the audit log.' : 'Organization changes will appear as they happen.'}</p></div>}
          <p id={activityDescriptionId} className="zk-od-footnote">Latest 50 events maximum · local dates.{activityHasMore ? ' Older events are available in the audit log.' : ''} This sample is not a complete activity history.</p>
          <details className="zk-od-chart-data"><summary>View daily counts</summary><div className="zk-od-counts-scroll"><table><caption>Retrieved events by local calendar day</caption><thead><tr><th scope="col">Date</th><th scope="col">Events</th></tr></thead><tbody>{series.map(day => <tr key={day.key}><th scope="row">{day.label}</th><td>{day.count}</td></tr>)}</tbody></table></div></details>
        </DataNotice>}
      </section>
      <div className="zk-od-health">
        <OrganizationSecurityPosture score={100 - reviewFlags * 9} risks={reviewFlags} loading={checks.some(check => check.state === 'loading')} available={checksReady} unavailableReason={checks.some(check => check.state === 'error') ? 'Some checks could not be loaded. Retry to see the current score.' : 'All six checks must be available for a score. Some are restricted for your role.'} />
        <details className="zk-od-checks"><summary>What goes into this score?<ShieldCheck size={16} /></summary><p>Starts at 100; each flagged check deducts 9 points. This is a policy and access checklist.</p><ul>{checks.map(check => <li key={check.label}><span>{check.label}</span><b data-clear={check.clear && check.state === 'ready'}>{check.state !== 'ready' ? 'Unavailable' : check.clear ? 'Clear' : 'Review'}</b></li>)}</ul></details>
        {canSecurity && <button className="zk-od-panel-link" type="button" onClick={() => onNavigateToTab('security-center')}>Review security checks <ArrowRight size={16} /></button>}
      </div>
      <section className="zk-od-panel zk-od-priorities"><header><h2>Items to review</h2><OrganizationArtwork kind="approval" /></header>
        <ul>{[
          { name: 'Pending access grants', count: pendingGrantsCount, state: dataStates.requests, detail: 'Review outstanding access requests.', tab: 'approvals' as const, allowed: canReview },
          { name: 'Inactive memberships', count: staleMembersCount, state: dataStates.members, detail: 'Active members last seen over 30 days ago.', tab: 'offboarding' as const, allowed: canReview },
          { name: 'Backup owners', count: activeOwnersCount, state: dataStates.members, detail: 'At least two active owners support continuity.', tab: 'members' as const, allowed: canAccess },
        ].map(item => <li key={item.name}><span className="zk-od-priority-number">{available(item.state, item.count)}</span><div><h3>{item.name}</h3><p>{item.state === 'ready' ? item.detail : stateText(item.state)}</p></div>{item.allowed && <button type="button" aria-label={`Review ${item.name.toLowerCase()}`} onClick={() => onNavigateToTab(item.tab)}><ArrowUpRight size={19} /></button>}</li>)}</ul>
        {checksReady && reviewFlags === 0 && <p className="zk-od-clear"><Check size={16} />No flags in the current checklist.</p>}
      </section>
      <section className="zk-od-panel zk-od-members"><header><div><p className="zk-org-kicker">PEOPLE & ACCESS</p><h2>Membership mix</h2></div><OrganizationArtwork kind="team" /></header>
        <DataNotice state={dataStates.members} retry={onRefreshData}>
          {membershipTotal ? <div className="zk-od-members-body"><div className="zk-od-donut" role="img" aria-label={distribution.map(part => `${part.name}: ${part.value}`).join(', ')}><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={distribution.filter(part => part.value > 0)} dataKey="value" nameKey="name" innerRadius="70%" outerRadius="94%" startAngle={90} endAngle={-270} stroke="#fff" strokeWidth={3} isAnimationActive={false}>{distribution.filter(part => part.value > 0).map(part => <Cell key={part.name} fill={part.color} />)}</Pie><Tooltip formatter={(value: number, name: string) => [value, name]} contentStyle={{ borderRadius: 10, fontSize: 12 }} /></PieChart></ResponsiveContainer><div><strong>{membershipTotal}</strong><span>members</span></div></div><dl>{distribution.map(part => <div key={part.name}><dt><i style={{ background: part.color }} />{part.name}</dt><dd>{part.value}</dd></div>)}</dl></div> : <div className="zk-od-chart-empty"><h3>No memberships to show yet</h3><p>Invite your team to start working together.</p></div>}
          {canAccess && <button className="zk-od-link" type="button" onClick={() => onNavigateToTab('members')}>Manage members <ArrowRight size={16} /></button>}
        </DataNotice>
      </section>
    </div>

    <section className="zk-od-panel zk-od-vaults"><header><div><p className="zk-org-kicker">SHARED SPACES</p><h2>Your vault directory</h2><p>Vaults visible to your organization role.</p></div>{canVaults && <button className="zk-od-link" type="button" onClick={() => onNavigateToTab('shared-vaults')}>Manage vaults <ArrowRight size={16} /></button>}</header>
      <DataNotice state={dataStates.vaults} retry={onRefreshData}>
        <div className="zk-od-table-tools"><label><Search size={17} aria-hidden="true" /><input aria-label="Find a shared vault" placeholder="Find a shared vault…" value={vaultQuery} onChange={event => { setVaultQuery(event.target.value); setVaultPage(0); }} /></label><select aria-label="Vault status" value={vaultStatus} onChange={event => { setVaultStatus(event.target.value); setVaultPage(0); }}><option value="all">All vaults</option><option value="active">Active</option><option value="archived">Archived</option></select><span>{filteredVaults.length} results</span></div>
        {filteredVaults.length ? <><div className="zk-od-table-scroll" role="region" aria-label="Shared vault directory" tabIndex={0}><table><thead><tr><th scope="col" aria-sort={nameOrder === 'asc' ? 'ascending' : 'descending'}><button type="button" onClick={() => { setNameOrder(nameOrder === 'asc' ? 'desc' : 'asc'); setVaultPage(0); }}>Vault name <ArrowDownUp size={14} /></button></th><th scope="col">Status</th><th scope="col">Last updated</th><th scope="col"><span className="sr-only">Open vault</span></th></tr></thead><tbody>{filteredVaults.slice(currentPage * 5, currentPage * 5 + 5).map(vault => <tr key={vault.id}><th scope="row"><span className="zk-od-vault-name"><OrganizationArtwork kind="vault" /><span>{vault.name || 'Shared vault'}</span></span></th><td><span className="zk-od-status" data-archived={vault.status === 'archived'}>{vault.status === 'archived' ? 'Archived' : vault.status || 'Unknown'}</span></td><td>{vault.updatedAt ? formatDateTime(vault.updatedAt) : 'Not recorded'}</td><td>{canVaults && <button type="button" className="zk-od-open-vault" aria-label={`Open ${vault.name || 'shared vault'}`} onClick={() => onOpenVault(vault.id)}><ArrowUpRight size={18} /></button>}</td></tr>)}</tbody></table></div><footer className="zk-od-pagination"><span>Page {currentPage + 1} of {pageCount}</span><div><button type="button" disabled={currentPage === 0} onClick={() => setVaultPage(currentPage - 1)}>Previous</button><button type="button" disabled={currentPage + 1 >= pageCount} onClick={() => setVaultPage(currentPage + 1)}>Next</button></div></footer></> : <div className="zk-od-chart-empty"><OrganizationArtwork kind="vault" /><h3>{vaults.length ? 'No matching vaults' : 'Room for your team’s essentials'}</h3><p>{vaults.length ? 'Try another name or status.' : 'Create a shared vault to organize team credentials.'}</p>{(vaultQuery || vaultStatus !== 'all') && <button type="button" className="zk-od-link" onClick={() => { setVaultQuery(''); setVaultStatus('all'); }}>Clear filters</button>}</div>}
      </DataNotice>
    </section>
    <section className="zk-od-panel zk-od-journal"><header><div><p className="zk-org-kicker">THE LATEST CHANGES</p><h2>Recent activity</h2></div>{canSecurity && <button className="zk-od-link" type="button" onClick={() => onNavigateToTab('audit-logs')}>Open audit log <ArrowRight size={16} /></button>}</header><DataNotice state={dataStates.activity} retry={onRefreshActivity}>{recent.length ? <ol>{recent.map(event => <li key={event.id}><span className="zk-od-event"><Activity size={16} /></span><div><h3>{activityLabel(event.actionType)}</h3><p>{event.actor?.email || 'System'}{event.targetType ? ` · ${event.targetType}` : ''}</p></div><time dateTime={event.createdAt}>{formatDateTime(event.createdAt)}</time></li>)}</ol> : <p className="zk-od-footnote">No organization events yet.</p>}</DataNotice></section>
    <details className="zk-org-create-another"><summary>Create another organization<Plus size={18} aria-hidden="true" /></summary><form className="zk-org-dashboard-create" onSubmit={event => { event.preventDefault(); if (!props.isCreatingOrg) props.onCreateOrganization(); }}><label htmlFor={nameId}>Organization name<Input id={nameId} value={props.newOrgName} onChange={event => props.onNewOrgNameChange(event.target.value)} autoComplete="organization" required /></label><label htmlFor={slugId}>Slug <small>(optional)</small><Input id={slugId} value={props.newOrgSlug} onChange={event => props.onNewOrgSlugChange(event.target.value)} autoComplete="off" /></label><Button type="submit" className="zk-org-overview-primary" disabled={props.isCreatingOrg}>{props.isCreatingOrg ? <SyncIndicator busy /> : <Plus size={16} />}{props.isCreatingOrg ? 'Creating…' : 'Create organization'}</Button></form></details>
  </div>;
}
