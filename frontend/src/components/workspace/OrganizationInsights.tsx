import { ShieldCheck } from 'lucide-react';

import '@/styles/organization-overview.css';

export function OrganizationSecurityPosture({ score, risks, loading = false, available = true, unavailableReason = 'Your role cannot view all organization checks.' }: { score: number; risks: number; loading?: boolean; available?: boolean; unavailableReason?: string }) {
  const valid = available && !loading && Number.isFinite(score) && Number.isFinite(risks);
  const value = Math.max(0, Math.min(100, score));
  const flagged = Math.max(0, Math.min(6, risks));
  const clear = 6 - flagged;
  return <section className="zk-org-overview-card zk-org-posture" aria-busy={loading}>
    <header className="zk-org-overview-panel-heading">
      <div><p className="zk-org-kicker">POLICY & ACCESS</p><h2>Security posture</h2></div>
      <ShieldCheck size={21} aria-hidden="true" />
    </header>
    <div className="zk-org-posture-body">
      <div className="zk-org-score" role={valid ? 'meter' : undefined} aria-label="Organization security score" aria-valuenow={valid ? value : undefined} aria-valuemin={valid ? 0 : undefined} aria-valuemax={valid ? 100 : undefined} data-tone={valid && flagged === 0 ? 'mint' : 'amber'}>
        <svg viewBox="0 0 152 152" fill="none" aria-hidden="true"><circle cx="76" cy="76" r="63" stroke="#E1E9F1" strokeWidth="7" /><circle className="zk-org-score-arc" cx="76" cy="76" r="63" pathLength="100" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${valid ? value : 0} 100`} transform="rotate(-90 76 76)" /></svg>
        <div><strong>{valid ? value : '—'}</strong><span>{loading ? 'Updating…' : available ? 'out of 100' : 'Unavailable'}</span></div>
      </div>
      <div className="zk-org-posture-summary">
        <h3>{loading ? 'Updating checks' : !available ? 'Limited visibility' : flagged ? 'A few things to review.' : 'Current checks are clear.'}</h3>
        <p>{available ? 'Six checks across policies, ownership, vaults and member access.' : unavailableReason}</p>
        <div className="zk-org-segment-bar" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => <span key={i} data-tone={!valid ? 'slate' : i < clear ? 'mint' : 'amber'} />)}
        </div>
        <div className="zk-org-chart-legend"><span><i data-tone="mint" />Without flags <b>{valid ? clear : '—'}</b></span><span><i data-tone="amber" />Review <b>{valid ? flagged : '—'}</b></span></div>
      </div>
    </div>
    <p className="zk-org-footnote">Checklist estimate, not a password-strength or breach scan.</p>
  </section>;
}

export function OrganizationDistribution({ title, total, active, primaryLabel, secondaryLabel, loading = false, available = true }: {
  title: string; total: number; active: number; primaryLabel: string; secondaryLabel: string; loading?: boolean; available?: boolean;
}) {
  const known = available && !loading;
  const count = Math.max(0, Math.min(total, active));
  const width = total > 0 ? count / total * 100 : 0;
  return <div className="zk-org-distribution" aria-busy={loading}>
    <div className="zk-org-distribution-title"><h3>{title}</h3><span>{loading ? 'Updating…' : available ? `${total.toLocaleString()} total` : 'Unavailable'}</span></div>
    <div className="zk-org-distribution-track" aria-hidden="true" data-empty={!known || total === 0}><span style={{ width: `${known ? width : 0}%` }} /></div>
    <div className="zk-org-chart-legend"><span><i data-tone="mint" />{primaryLabel} <b>{known ? count : '—'}</b></span><span><i data-tone="slate" />{secondaryLabel} <b>{known ? Math.max(0, total - count) : '—'}</b></span></div>
    {known && total === 0 && <p className="zk-org-footnote">No records yet.</p>}
  </div>;
}
