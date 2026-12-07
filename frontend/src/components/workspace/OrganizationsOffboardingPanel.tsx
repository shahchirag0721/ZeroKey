import { useState } from 'react';
import { CheckCircle2, Circle, Search } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type { OrganizationGroupSummary, OrganizationMemberSummary, OrganizationOffboardResult, OrganizationPendingGrantQueueEntry, OrganizationRole } from '@/lib/organizationApi';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import { AccessArtwork } from './AccessArtwork';
import { AccessBadge, AccessEmpty, AccessFlow, AccessHeading, AccessPermissions, AccessRefresh, AccessState } from './OrganizationAccessUI';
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
  resourceState: DashboardResourceState;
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


export function OrganizationsOffboardingPanel(p: OrganizationsOffboardingPanelProps) {
  const [query, setQuery] = useState('');
  const candidates = p.offboardingCandidates.filter(member => (member.email || member.userId).toLowerCase().includes(query.toLowerCase().trim()));
  const member = p.selectedOffboardMember;
  const checks = [{ label:'Member selected', done:!!member },{ label:'Owner continuity checked', done:!!member && !p.offboardOwnerRisk },{ label:'Impact reviewed and confirmed', done:!!member && p.offboardConfirmed }];
  return <div className="zk-access" data-access-panel="offboarding">
    <AccessHeading art="offboarding" eyebrow="MEMBER OFFBOARDING" title="Remove organization access" description="Review the person, their current access and the effect of removal before continuing." actions={<><AccessRefresh busy={p.isRefreshContextBusy} onClick={p.onRefreshContext} label="Refresh context" /><button type="button" className="zk-access-button" onClick={p.onOpenOffboardingReport}>Offboarding report</button></>} />
    {p.activeFocus && <p className="zk-access-note">Current view: {p.activeFocus} <button className="zk-access-button" type="button" onClick={p.onClearFocus}>Clear view filter</button></p>}
    <AccessFlow steps={['Choose member', 'Review impact', 'Confirm removal']} />
    <AccessState state={p.resourceState} retry={p.onRefreshContext} title="Offboarding details">
      <section className="zk-access-card" id="access-offboard-members" tabIndex={-1}><header><div><p className="zk-access-eyebrow">01 / CHOOSE</p><h3>Member directory</h3><p>{p.offboardingCandidates.length} eligible members in your role scope</p></div><label className="zk-access-search"><Search aria-hidden="true" /><input type="search" aria-label="Search offboarding members" value={query} onChange={e => setQuery(e.target.value)} placeholder="Find a member…" /></label></header>{candidates.length ? <div className="zk-access-table-scroll" role="region" aria-label="Offboarding candidates" tabIndex={0}><table className="zk-access-record-table"><thead><tr><th scope="col">MEMBER</th><th scope="col">ROLE</th><th scope="col">GRANTS</th><th scope="col">GROUPS</th><th scope="col">LAST ACTIVE</th><th scope="col">ACTION</th></tr></thead><tbody>{candidates.map(candidate => <tr key={candidate.id} data-selected={candidate.id === p.offboardMemberId}><th scope="row"><div className="zk-access-person"><span aria-hidden="true">{(candidate.email || candidate.userId).slice(0,2).toUpperCase()}</span><div><strong>{candidate.email || candidate.userId}</strong><small>{candidate.status}</small></div></div></th><td data-label="Role">{p.roleLabels[candidate.role]}</td><td data-label="Grants">{candidate.activeGrantCount}</td><td data-label="Groups">{p.groups.filter(group => group.members.some(entry => entry.memberId === candidate.id)).length}</td><td data-label="Last active">{p.formatDateTime(candidate.lastActiveAt)}</td><td data-label="Action"><button type="button" className="zk-access-button" aria-pressed={candidate.id === p.offboardMemberId} aria-label={'Review access for ' + (candidate.email || candidate.userId)} onClick={() => { p.onOffboardConfirmedChange(false); p.onSelectOffboardMemberId(candidate.id); }}>{candidate.id === p.offboardMemberId ? 'Selected' : 'Review'}</button></td></tr>)}</tbody></table></div> : <AccessEmpty art="offboarding" title="No eligible members in this view" description="Try another search. Only members within your role scope are shown." />}</section>
      <div className="zk-access-offboard-layout">
        <section className="zk-access-card" id="access-offboard-impact" tabIndex={-1}><header><div><p className="zk-access-eyebrow">02 / REVIEW</p><h3>Access impact</h3></div><AccessArtwork kind="offboarding" className="zk-access-result-art" /></header>{member ? <div className="zk-access-body"><h4 style={{ overflowWrap:'anywhere' }}>{member.email || member.userId}</h4><p>{p.roleLabels[member.role]} · {member.status}</p><dl className="zk-access-dl"><div><dt>Active grants</dt><dd>{member.activeGrantCount}</dd></div><div><dt>Group memberships</dt><dd>{p.offboardMemberGroups.length}</dd></div><div><dt>Pending grants</dt><dd>{p.offboardPendingGrantEntries.length}</dd></div><div><dt>Last active</dt><dd>{p.formatDateTime(member.lastActiveAt)}</dd></div></dl><div className="zk-access-divider"><h4>Groups to unlink</h4><div className="zk-access-chips" style={{ marginTop:12 }}>{p.offboardMemberGroups.map(group => <AccessBadge key={group.id} tone="slate">{group.name}</AccessBadge>)}{!p.offboardMemberGroups.length && <p>No group memberships.</p>}</div></div>{p.offboardPendingGrantEntries.length > 0 && <section style={{ marginTop:22 }}><h4>Pending grant details · {p.offboardPendingGrantEntries.length}</h4><ul className="zk-access-lines">{p.offboardPendingGrantEntries.map(entry => <li key={entry.vaultId}><div><strong>{entry.vaultName || entry.vaultId}</strong><AccessPermissions permissions={entry.permissions} /></div></li>)}</ul></section>}<p className="zk-access-note" style={{ marginTop:22 }}>Removal revokes sessions and grants, removes group and direct vault links, and blocks future grant fetches. The result below confirms what completed.</p></div> : <AccessEmpty art="offboarding" title="Choose a member first" description="Their memberships and current grant counts will appear here." />}</section>
        <section className="zk-access-card" id="access-offboard-confirm" tabIndex={-1}><header><div><p className="zk-access-eyebrow">03 / CONFIRM</p><h3>Review before removal</h3></div></header><div className="zk-access-body zk-access-form"><ol className="zk-access-offboard-steps">{checks.map(check => <li key={check.label}>{check.done ? <CheckCircle2 aria-hidden="true" /> : <Circle aria-hidden="true" />}<span>{check.label}</span><span className="sr-only">{check.done ? 'Complete' : 'Incomplete'}</span></li>)}</ol><label className="zk-access-field">Reason for removal<select value={p.offboardReason} onChange={e => { p.onOffboardConfirmedChange(false); p.onOffboardReasonChange(e.target.value); }} disabled={!member}>{p.offboardReasonOptions.map(reason => <option key={reason.value} value={reason.value}>{reason.label}</option>)}</select></label><label className="zk-access-switch">Rotate affected vault keys<Switch checked={p.rotateAffectedVaults} onCheckedChange={checked => { p.onOffboardConfirmedChange(false); p.onRotateAffectedVaultsChange(checked); }} disabled={!member} /></label>{p.offboardOwnerRisk && <p className="zk-access-note" data-tone="amber">Owner continuity needs attention. Add another owner before removing this owner.</p>}<label className="zk-access-confirm"><input type="checkbox" checked={p.offboardConfirmed} onChange={e => p.onOffboardConfirmedChange(e.target.checked)} disabled={!member || p.offboardOwnerRisk} /><span>I reviewed the access impact and want to remove this member.</span></label><button type="button" className="zk-access-button" data-danger onClick={p.onRunOffboarding} disabled={p.isOffboarding || !p.canRunOffboarding}>{p.isOffboarding ? 'Removing access…' : 'Offboard member'}</button></div></section>
      </div>
    </AccessState>
    {p.lastOffboardResult && <section className="zk-access-card" role="status"><header><div><h3>Latest offboarding result</h3><p>Member {p.lastOffboardResult.memberId} · {p.lastOffboardResult.status}</p></div><AccessArtwork kind="granted" className="zk-access-result-art" /></header><div className="zk-access-body"><dl className="zk-access-dl"><div><dt>Grants revoked</dt><dd>{p.lastOffboardResult.revokedGrantCount}</dd></div><div><dt>Group links removed</dt><dd>{p.lastOffboardResult.removedGroupMembershipCount}</dd></div><div><dt>Direct vault links removed</dt><dd>{p.lastOffboardResult.removedDirectVaultPermissionCount}</dd></div><div><dt>Organization sessions revoked</dt><dd>{p.lastOffboardResult.revokedOrgSessionCount}</dd></div><div><dt>User sessions revoked</dt><dd>{p.lastOffboardResult.revokedUserSessionCount}</dd></div><div><dt>Future grant fetch blocked</dt><dd>{p.lastOffboardResult.grantFetchBlocked ? 'Yes' : 'No'}</dd></div></dl>{p.lastOffboardResult.rotationRequiredVaultIds.length > 0 && <p className="zk-access-note" data-tone="amber" style={{ marginTop:18, overflowWrap:'anywhere' }}>Vault keys still needing rotation: {p.lastOffboardResult.rotationRequiredVaultIds.join(', ')}</p>}</div></section>}
  </div>;
}
