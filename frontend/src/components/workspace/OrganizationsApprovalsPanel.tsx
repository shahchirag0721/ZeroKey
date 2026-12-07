import { useState, type Dispatch, type SetStateAction } from 'react';
import { ArrowRight, Search } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type { OrganizationApprovalConfig, OrganizationApprovalConfigMatrixEntry, OrganizationApprovalQueueEntry, OrganizationPendingGrantQueueEntry, OrganizationRole } from '@/lib/organizationApi';
import type { DashboardResourceState } from '@/lib/organizationDashboardInsights';
import { AccessArtwork } from './AccessArtwork';
import { AccessBadge, AccessEmpty, AccessHeading, AccessMetric, AccessRefresh, AccessState } from './OrganizationAccessUI';
type ApprovalQueueStats = {
  pending: number;
  pendingOwner: number;
  escalated: number;
  ready: number;
  denied: number;
};

interface OrganizationsApprovalsPanelProps {
  resourceState: DashboardResourceState;
  configState: DashboardResourceState;
  activeFocus: string;
  onClearFocus: () => void;
  selectedOrganizationId: string;
  onRefreshApprovalQueue: () => void;
  isApprovalQueueLoading: boolean;
  onOpenOffboarding: () => void;
  approvalQueueStats: ApprovalQueueStats;
  onRefreshApprovalConfig: () => void;
  onSaveApprovalConfig: () => void;
  isApprovalConfigSaving: boolean;
  approvalMatrixDraft: OrganizationApprovalConfigMatrixEntry[];
  onApprovalMatrixDraftChange: Dispatch<SetStateAction<OrganizationApprovalConfigMatrixEntry[]>>;
  approvalConfig: OrganizationApprovalConfig;
  onApprovalConfigChange: Dispatch<SetStateAction<OrganizationApprovalConfig>>;
  formatDateTime: (value: string | null) => string;
  approvalQueue: OrganizationApprovalQueueEntry[];
  pendingGrantQueueByKey: Map<string, OrganizationPendingGrantQueueEntry>;
  issuingGrantQueueKey: string;
  onApprovalDecision: (entry: OrganizationApprovalQueueEntry, decision: 'approve' | 'deny') => void;
  onIssueGrantFromQueue: (entry: OrganizationPendingGrantQueueEntry) => void;
  onOpenInviteFlow: () => void;
}


export function OrganizationsApprovalsPanel(p: OrganizationsApprovalsPanelProps) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const rows = p.approvalQueue.filter(entry => (filter === 'all' || entry.status === filter || (filter === 'review' && ['pending','pending_owner','escalated'].includes(entry.status))) && (entry.memberEmail + ' ' + entry.vaultName).toLowerCase().includes(search.toLowerCase().trim()));
  const updateRow = (row: OrganizationApprovalConfigMatrixEntry, change: Partial<OrganizationApprovalConfigMatrixEntry>) => p.onApprovalMatrixDraftChange(current => current.map(entry => entry.id === row.id ? { ...entry, ...change } : entry));
  return <div className="zk-access" data-access-panel="approvals">
    <AccessHeading art="approvals" eyebrow="REVIEW & DECIDE" title="Access approvals" description="Review each request’s scope and approval requirements before issuing access." actions={<AccessRefresh busy={p.isApprovalQueueLoading} onClick={p.onRefreshApprovalQueue} label="Refresh queue" />} />
    {p.activeFocus && <div className="zk-access-note">Current view: {p.activeFocus} <button type="button" className="zk-access-button" onClick={p.onClearFocus}>Clear view filter</button></div>}
    <AccessState state={p.resourceState} retry={p.onRefreshApprovalQueue} title="Approval requests">
      <div className="zk-access-stat-row"><AccessMetric art="approvals" label="Awaiting review" value={p.approvalQueueStats.pending + p.approvalQueueStats.pendingOwner + p.approvalQueueStats.escalated} detail={p.approvalQueueStats.escalated + ' escalated requests'} tone="amber" /><AccessMetric art="granted" label="Ready for issuance" value={p.approvalQueueStats.ready} detail="Approval requirements met" tone="sage" /><AccessMetric art="denied" label="Denied" value={p.approvalQueueStats.denied} detail="Requests with a denied decision" tone="rose" /></div>
      <div className="zk-access-toolbar" id="access-approval-queue" tabIndex={-1} style={{ padding: 0, border: 0 }}><label className="zk-access-search"><Search aria-hidden="true" /><input type="search" aria-label="Search approval requests" placeholder="Find a person or vault…" value={search} onChange={e => setSearch(e.target.value)} /></label><div className="zk-access-filters" role="group" aria-label="Filter approval requests">{[['all','All requests'],['review','Needs review'],['ready','Ready'],['denied','Denied']].map(([value,label]) => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div></div>
      {rows.length > 0 ? <div className="zk-access-queue">
        {rows.map(entry => {
          const key = entry.memberId + ':' + entry.vaultId;
          const grant = p.pendingGrantQueueByKey.get(key);
          const canDecide = entry.canActorDecide && entry.status !== 'denied';
          const canIssue = entry.readyForIssuance && grant;
          const isIssuing = Boolean(p.issuingGrantQueueKey);
          const tone = entry.status === 'ready' ? 'sage' : entry.status === 'denied' ? 'rose' : 'amber';
          const artwork = entry.status === 'ready' ? 'granted' : entry.status === 'denied' ? 'denied' : 'approvals';
          const reason = entry.reason === 'no_active_grant' ? 'No active vault grant' : entry.reason;
          const notice = entry.readyForIssuance && !grant
            ? 'No eligible grant to issue. Refresh the queue to check again.'
            : entry.status !== 'denied' && !entry.readyForIssuance && !canDecide
              ? 'You can’t decide this request.'
              : '';

          return <article className="zk-access-request" key={key}>
            <header className="zk-access-request-header">
              <div className="zk-access-request-identity">
                <AccessArtwork kind={artwork} />
                <div>
                  <h3>{entry.memberEmail || entry.memberId}</h3>
                  <p>{entry.vaultName || entry.vaultId}</p>
                  <div className="zk-access-chips">
                    <AccessBadge tone={tone}>{entry.status.replaceAll('_', ' ')}</AccessBadge>
                    <AccessBadge tone="slate">{entry.riskLevel} risk</AccessBadge>
                  </div>
                </div>
              </div>
              <div className="zk-access-request-progress">
                <div><span>Approvals</span><strong>{entry.approvedCount} / {entry.requiredApprovals}</strong></div>
                {entry.requiredApprovals > 0 && <meter
                  min={0} max={entry.requiredApprovals} value={Math.min(entry.approvedCount, entry.requiredApprovals)}
                  aria-label="Approvals received"
                />}
                {entry.deniedCount > 0 && <p>{entry.deniedCount} denied</p>}
              </div>
            </header>
            <dl className="zk-access-request-facts">
              <div><dt>Member role</dt><dd>{entry.memberRole}</dd></div>
              <div><dt>Vault sensitivity</dt><dd>{entry.vaultGovernance.sensitivity}</dd></div>
              <div><dt>Approval policy</dt><dd>{entry.vaultGovernance.accessApprovalMode.replaceAll('_', ' ')}</dd></div>
              <div><dt>Escalation</dt><dd>{p.formatDateTime(entry.escalateAt || null)}</dd></div>
            </dl>
            {(reason || notice || entry.ownerRequirementPending || canDecide || canIssue) && <footer className="zk-access-request-footer">
              {(reason || notice || entry.ownerRequirementPending) && <div className="zk-access-request-notes">
                {reason && <p>{reason}</p>}
                {entry.ownerRequirementPending && <p>An owner’s approval is still required.</p>}
                {notice && <p>{notice}</p>}
              </div>}
              {(canDecide || canIssue) && <div className="zk-access-request-actions" role="group" aria-label="Request actions">
                {canDecide && <>
                  <button type="button" className="zk-access-button" data-primary disabled={isIssuing}
                    onClick={() => p.onApprovalDecision(entry, 'approve')}>Approve request</button>
                  <button type="button" className="zk-access-button" data-danger disabled={isIssuing}
                    onClick={() => p.onApprovalDecision(entry, 'deny')}>Deny request</button>
                </>}
                {canIssue && <button type="button" className="zk-access-button" disabled={isIssuing}
                  onClick={() => p.onIssueGrantFromQueue(grant)}>Issue grant <ArrowRight size={16} /></button>}
              </div>}
            </footer>}
            {entry.approvals.length > 0 && <section className="zk-access-decision-history">
              <h4>Decision history · {entry.approvals.length}</h4>
              <ol className="zk-access-timeline">{entry.approvals.map((decision, index) =>
                <li key={decision.decidedAt + ':' + index}>
                  <strong>{decision.decision === 'approve' ? 'Approved' : 'Denied'}</strong> by {decision.actorRole}
                  <p>{p.formatDateTime(decision.decidedAt)}</p>
                  {decision.reason && <p>{decision.reason}</p>}
                </li>
              )}</ol>
            </section>}
          </article>;
        })}
      </div> : <AccessEmpty art="granted" title={p.approvalQueue.length ? 'No matching requests' : 'No requests to review'} description={p.approvalQueue.length ? 'Change the status filter or search.' : 'New sensitive access requests will appear here.'} />}
    </AccessState>
    <section className="zk-access-card" id="access-approval-policy" tabIndex={-1} aria-label="Approval policy and risk matrix"><header><div><h3>Approval policy & risk matrix</h3><p>Set reviewer roles, approval counts and escalation times for each risk level.</p></div></header><div className="zk-access-body"><div className="zk-access-actions"><AccessRefresh busy={p.configState === 'loading'} onClick={p.onRefreshApprovalConfig} label="Refresh matrix" /><button className="zk-access-button" data-primary type="button" onClick={p.onSaveApprovalConfig} disabled={p.configState !== 'ready' || p.isApprovalConfigSaving || !p.approvalMatrixDraft.length}>{p.isApprovalConfigSaving ? 'Saving…' : 'Save matrix'}</button></div><AccessState state={p.configState} retry={p.onRefreshApprovalConfig} title="Approval settings">
      {p.approvalMatrixDraft.map(row => <div key={row.id || row.riskLevel} className="zk-access-matrix-row"><div><AccessBadge tone={row.riskLevel === 'critical' ? 'rose' : 'amber'}>{row.riskLevel}</AccessBadge></div><div className="zk-access-form"><label className="zk-access-field">Required approvals<input type="number" min={1} max={5} value={row.requiredApprovals} onChange={e => updateRow(row,{ requiredApprovals: Math.max(1,Math.min(5,parseInt(e.target.value) || 1)) })} /></label><label className="zk-access-switch">Require owner<Switch checked={row.requireOwner} onCheckedChange={checked => updateRow(row,{ requireOwner:checked })} /></label></div><fieldset style={{ border:0, padding:0, minWidth:0 }}><legend style={{ fontSize:13, fontWeight:500 }}>Allowed reviewer roles</legend><div className="zk-access-checks">{(['owner','admin','manager','member','guest'] as OrganizationRole[]).map(role => <label key={role}><input type="checkbox" checked={row.allowedRoles.includes(role)} onChange={e => updateRow(row,{ allowedRoles:e.target.checked ? [...row.allowedRoles,role] : row.allowedRoles.filter(item => item !== role) })} />{role}</label>)}</div></fieldset><label className="zk-access-field">Escalate after (minutes)<input type="number" min={5} max={43200} value={row.escalateAfterMinutes} onChange={e => updateRow(row,{ escalateAfterMinutes:Math.max(5,Math.min(43200,parseInt(e.target.value) || 5)) })} /></label></div>)}
      {!p.approvalMatrixDraft.length && <p className="zk-access-note">No approval rules loaded.</p>}<div className="zk-access-fields" style={{ marginTop: 22 }}><label className="zk-access-field">Automatically deny after (minutes)<input type="number" min={10} max={43200} value={p.approvalConfig.autoDenyAfterMinutes} onChange={e => { const next = Math.max(10,Math.min(43200,parseInt(e.target.value) || 10)); p.onApprovalConfigChange(current => ({...current,autoDenyAfterMinutes:next})); }} /></label><p>Last saved: {p.formatDateTime(p.approvalConfig.updatedAt || null)}</p></div>
    </AccessState></div></section>
  </div>;
}
