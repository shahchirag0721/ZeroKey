import SyncIndicator from '@/components/ui/SyncIndicator';
import { useState } from 'react';
import { ArrowRight, Check, ChevronDown, LockKeyhole } from 'lucide-react';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { VaultSecurityStats } from '@/lib/vaultSecurity';
import AdvisorArtwork from './AdvisorArtwork';
import '@/styles/advisor-workspace.css';

export type AdvisorAction = 'weak' | 'reused' | 'pwned' | '2fa' | 'breach' | 'scan' | 'none';
export type AdvisorInsight = {
  id: string; severity: 'critical' | 'warning' | 'info' | 'success'; title: string;
  description: string; affected: string[]; action: AdvisorAction; actionLabel: string;
};
export type AdvisorRecommendation = {
  id: string; title: string; description: string; difficulty: 'Easy' | 'Medium' | 'High'; time: string; action: AdvisorAction;
};
type Props = {
  isUnlocked: boolean; isLoading: boolean; isAnalyzing: boolean; hasData: boolean; loadError: string | null;
  lastAnalyzedAt: string | null; passwordStats: VaultSecurityStats; compromisedCount: number;
  pwnedUnavailable: boolean; pwnedMessage: string; twoFactorEnabled: boolean | null;
  breachStats: { monitoredIds: number; activeLeaks: number; atRisk: number } | null;
  insights: AdvisorInsight[]; recommendations: AdvisorRecommendation[];
  onAnalyze: () => void; onAction: (action: AdvisorAction, label: string, source: 'insight' | 'recommendation') => void;
};
const severityLabels = { critical: 'Priority', warning: 'Review', info: 'Suggestion', success: 'Looking good' };

export default function AdvisorWorkspace(props: Props) {
  const [filter, setFilter] = useState<'all' | 'attention'>('all');
  const busy = props.isLoading || props.isAnalyzing;
  const available = props.isUnlocked && props.hasData && !props.loadError && !busy;
  const insights = available ? props.insights : [];
  const priority = insights.find(item => item.severity === 'critical') || insights.find(item => item.severity === 'warning') || insights[0];
  const filtered = filter === 'attention' ? insights.filter(item => item.severity === 'critical' || item.severity === 'warning') : insights;
  const total = props.passwordStats.strong + props.passwordStats.medium + props.passwordStats.weak + props.passwordStats.reused;
  const categories = [
    { name: 'Strong', count: props.passwordStats.strong, tone: 'strong' },
    { name: 'Moderate', count: props.passwordStats.medium, tone: 'moderate' },
    { name: 'Weak', count: props.passwordStats.weak, tone: 'weak' },
    { name: 'Reused', count: props.passwordStats.reused, tone: 'reused' },
  ];
  const timestamp = props.lastAnalyzedAt && !Number.isNaN(Date.parse(props.lastAnalyzedAt)) ? new Date(props.lastAnalyzedAt).toLocaleString() : 'Not analyzed yet';
  return <div className="zk-advisor">
    <header className="zk-advisor-heading"><div><p className="zk-advisor-eyebrow">A CLEARER PICTURE</p><h1>AI Security Advisor</h1><p>Understand the signals. Decide what to do next.</p></div><button type="button" className="zk-advisor-run zk-heading-action" onClick={props.onAnalyze} disabled={busy || !props.isUnlocked}><SyncIndicator busy={busy}/>{busy ? 'Reviewing signals…' : 'Refresh analysis'}</button></header>

    <section className="zk-advisor-briefing" aria-label="Your security briefing">
      <div className="zk-advisor-intro"><p className="zk-advisor-eyebrow">YOUR SECURITY BRIEFING</p><h2>A little clarity.<br /><em>A better next step.</em></h2><p>Turn your vault’s password checks, account protection and breach signals into practical actions.</p><span>Guidance from existing checks · No chat prompt needed</span></div>
      <AdvisorArtwork kind="desk" />
      <aside className="zk-advisor-next"><p>START HERE</p><h3>{!props.isUnlocked ? 'Unlock for your briefing.' : busy ? 'Bringing the picture together.' : props.loadError ? 'Let’s reconnect.' : priority?.title || 'Your next step starts with a scan.'}</h3><p>{!props.isUnlocked ? 'Your vault must be unlocked to review login items.' : busy ? 'Checking the available sources. Results appear when the review finishes.' : props.loadError ? 'Your analysis could not finish. Try refreshing before acting on the results.' : priority?.description || 'Refresh to see recommendations from your account’s available signals.'}</p>{available && priority && priority.action !== 'none' && <button type="button" onClick={() => props.onAction(priority.action, priority.actionLabel, 'insight')}>{priority.actionLabel}<ArrowRight size={17} /></button>}{available && priority?.action === 'none' && <span className="zk-advisor-baseline"><Check size={15} /> No urgent finding in this scan</span>}</aside>
    </section>
    {busy && <div className="zk-advisor-progress" role="status"><ZeroKeyMark size={21} /><span>Reviewing your available security signals. No changes are made to your vault.</span><i aria-hidden="true" /></div>}
    {props.loadError && props.isUnlocked && <div className="zk-advisor-error" role="alert">{props.loadError} <button type="button" onClick={props.onAnalyze} disabled={busy}>Try again</button></div>}

    <div className="zk-advisor-columns">
      <section className="zk-advisor-findings" aria-labelledby="advisor-findings-title"><header><div><p className="zk-advisor-eyebrow">THE ACTION LIST</p><h2 id="advisor-findings-title">What deserves a closer look.</h2></div><div className="zk-advisor-filters" aria-label="Filter findings"><button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All</button><button type="button" aria-pressed={filter === 'attention'} onClick={() => setFilter('attention')}>Needs attention</button></div></header>
        {!available ? <div className="zk-advisor-empty"><LockKeyhole size={26} /><h3>{!props.isUnlocked ? 'Your briefing stays private.' : busy ? 'Your briefing is on its way.' : 'No completed analysis yet.'}</h3><p>{!props.isUnlocked ? 'Unlock your vault to view its findings. Saved item names remain hidden here while locked.' : 'A completed analysis will show real findings here, not sample recommendations.'}</p></div> : filtered.length === 0 ? <div className="zk-advisor-empty"><Check size={26} /><h3>No findings in this view.</h3><p>Switch to All to see the other suggestions. This is not a guarantee that every risk has been detected.</p></div> : <ol className="zk-advisor-finding-list">{filtered.map((item, index) => <li key={item.id} data-severity={item.severity}><span className="zk-advisor-index" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><div><span className="zk-advisor-severity">{severityLabels[item.severity]}</span><h3>{item.title}</h3><p>{item.description}</p>{item.affected.length > 0 && <details><summary>Related items <ChevronDown size={13} /></summary><ul>{item.affected.slice(0, 4).map((name, index) => <li key={`${item.id}-${index}`}>{name}</li>)}</ul></details>}{item.action !== 'none' && <button type="button" onClick={() => props.onAction(item.action, item.actionLabel, 'insight')}>{item.actionLabel}<ArrowRight size={15} /></button>}</div></li>)}</ol>}
      </section>

      <aside className="zk-advisor-evidence"><section className="zk-advisor-mix"><p className="zk-advisor-eyebrow">PASSWORD MIX</p><h2>{available ? total : '—'} <span>evaluated logins</span></h2><div className="zk-advisor-distribution" role="img" aria-label={available && total > 0 ? categories.map(item => `${item.count} ${item.name.toLowerCase()}`).join(', ') : 'Password distribution unavailable'}>{available && total > 0 && categories.filter(item => item.count > 0).map(item => <i key={item.name} data-tone={item.tone} style={{ flexGrow: item.count }} />)}</div><div className="zk-advisor-mix-legend">{categories.map(item => <div key={item.name}><i data-tone={item.tone} /><span>{item.name}</span><strong>{available ? item.count : '—'}</strong></div>)}</div><p className="zk-advisor-footnote">{available && total === 0 ? 'No login passwords to evaluate yet.' : 'A password-quality breakdown, not an overall safety score.'}</p></section>
        <section className="zk-advisor-sources"><p className="zk-advisor-eyebrow">BEHIND THE BRIEFING</p><h2>Know what was checked.</h2><dl><div><dt>Compromised passwords</dt><dd data-available={available && !props.pwnedUnavailable}>{!available ? 'Waiting for analysis' : props.pwnedUnavailable ? 'Check unavailable' : `${props.compromisedCount} matches reported`}</dd></div><div><dt>Account two-factor</dt><dd data-available={available && props.twoFactorEnabled !== null}>{!available || props.twoFactorEnabled === null ? 'Status unavailable' : props.twoFactorEnabled ? 'Enabled' : 'Not enabled'}</dd></div><div><dt>Email breach monitoring</dt><dd data-available={available && props.breachStats !== null}>{!available || props.breachStats === null ? 'Status unavailable' : `${props.breachStats.monitoredIds} monitored · ${props.breachStats.activeLeaks} leak records`}</dd></div></dl>{available && props.pwnedUnavailable && <p className="zk-advisor-source-note">{props.pwnedMessage}</p>}<p className="zk-advisor-updated">Last completed review<br /><strong>{props.isUnlocked ? timestamp : 'Unlock to view'}</strong></p></section>
      </aside>
    </div>

    {available && props.recommendations.length > 0 && <section className="zk-advisor-guides" aria-labelledby="advisor-guides-title"><header><p className="zk-advisor-eyebrow">SMALL STEPS, USEFUL PROGRESS</p><h2 id="advisor-guides-title">Make your next change count.</h2><p>Suggested time is approximate. You stay in control of every change.</p></header><div>{props.recommendations.filter(item => item.action !== 'none').map(item => <button type="button" className="zk-advisor-guide" data-guide={item.action} key={item.id} onClick={() => props.onAction(item.action, item.title, 'recommendation')}><span className="zk-advisor-guide-copy"><small>{item.difficulty} · About {item.time}</small><strong>{item.title}</strong><span>{item.description}</span><span className="zk-advisor-guide-link">{item.action === '2fa' ? 'Open settings' : item.action === 'breach' ? 'Open monitor' : item.action === 'scan' ? 'Refresh analysis' : 'Review items'}<ArrowRight size={16} /></span></span><span className="zk-advisor-guide-picture"><AdvisorArtwork kind={item.action === 'none' ? 'scan' : item.action} /></span></button>)}</div></section>}
    <footer className="zk-advisor-disclaimer"><LockKeyhole size={17} /><p>Recommendations are generated from available security checks, not a guarantee of protection. Review each finding before changing credentials.</p></footer>
  </div>;
}
