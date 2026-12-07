import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChartColumn, Layers3, ShieldCheck } from 'lucide-react';
import type { VaultSecurityStats } from '@/lib/vaultSecurity';
import type { AdditionDay, VaultComposition, VaultKind } from '@/lib/vaultInsights';
import '@/styles/vault-insights.css';

const healthGroups = [
  { key: 'strong', label: 'Strong', tone: 'teal' },
  { key: 'medium', label: 'Moderate', tone: 'blue' },
  { key: 'weak', label: 'Weak', tone: 'amber' },
  { key: 'reused', label: 'Reused', tone: 'rose' },
] as const;

export function HealthMeter({ value, label, caption }: { value: number | null; label: string; caption?: string }) {
  const titleId = useId();
  const score = value === null || !Number.isFinite(value) ? null : Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="zk-health-meter" data-tone={score === null ? 'neutral' : score >= 80 ? 'teal' : score >= 60 ? 'amber' : 'rose'} role={score === null ? 'img' : 'meter'} aria-labelledby={titleId} aria-valuemin={score === null ? undefined : 0} aria-valuemax={score === null ? undefined : 100} aria-valuenow={score ?? undefined} aria-valuetext={score === null ? undefined : `${score} out of 100`}>
      <svg viewBox="0 0 200 120" aria-hidden="true">
        <path className="zk-health-track" d="M20 100 A80 80 0 0 1 180 100" />
        <path className="zk-health-fill" d="M20 100 A80 80 0 0 1 180 100" pathLength="100" strokeDasharray={`${score ?? 0} 100`} />
      </svg>
      <div className="zk-health-reading"><strong>{score ?? '—'}</strong><span id={titleId}>{label}{score === null ? ' unavailable' : ''}</span><small>{caption || (score === null ? 'No analysis yet' : 'out of 100')}</small></div>
    </div>
  );
}

export function PasswordHealthBreakdown({ stats, available, unavailable = 0 }: { stats: VaultSecurityStats; available: boolean; unavailable?: number }) {
  const total = healthGroups.reduce((sum, group) => sum + stats[group.key], 0);
  return (
    <div className="zk-health-breakdown">
      <div className="zk-insight-label"><ShieldCheck size={18} /><h3>Password strength</h3><span>{available ? total : '—'} analysed</span></div>
      <div className="zk-strength-strip" role="img" aria-label={available && total > 0 ? healthGroups.map(group => `${stats[group.key]} ${group.label.toLowerCase()}`).join(', ') : 'Password distribution unavailable'}>
        {available && total > 0 && healthGroups.filter(group => stats[group.key] > 0).map(group => <span key={group.key} data-tone={group.tone} style={{ flexGrow: stats[group.key] }} />)}
      </div>
      <ul>{healthGroups.map(group => <li key={group.key} data-tone={group.tone}>
        <div><span><i />{group.label}</span><strong>{available ? stats[group.key] : '—'}</strong></div>
      </li>)}</ul>
      <p className="zk-insight-note">{!available ? 'Unlock and load your vault to analyse passwords.' : total === 0 ? 'No readable login passwords to analyse yet.' : 'Each password appears once. Reused passwords are grouped separately from strength.'}{available && unavailable > 0 ? ` ${unavailable} unreadable ${unavailable === 1 ? 'entry was' : 'entries were'} excluded.` : ''}</p>
    </div>
  );
}

const kinds: { key: VaultKind; label: string; tone: string }[] = [
  { key: 'login', label: 'Logins', tone: 'blue' }, { key: 'note', label: 'Secure notes', tone: 'teal' },
  { key: 'card', label: 'Payment cards', tone: 'amber' }, { key: 'identity', label: 'Identities', tone: 'violet' },
  { key: 'sshkey', label: 'SSH keys', tone: 'rose' }, { key: 'other', label: 'Other', tone: 'neutral' },
];
const dayFormatter = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const formatDay = (date: string) => dayFormatter.format(new Date(`${date}T00:00:00Z`));

export default function VaultInsights({ composition, additions, available }: { composition: VaultComposition; additions: AdditionDay[]; available: boolean }) {
  const [windowDays, setWindowDays] = useState<7 | 30>(30);
  const total = Object.values(composition).reduce((sum, count) => sum + count, 0);
  const days = additions.slice(-windowDays);
  const added = days.reduce((sum, day) => sum + day.count, 0);
  const max = Math.max(4, Math.ceil(Math.max(0, ...days.map(day => day.count)) / 4) * 4);
  const visibleKinds = kinds.filter(kind => kind.key !== 'other' || composition.other > 0);
  return (
    <section className="zk-insights-grid" aria-label="Your vault at a glance">
      <article className="zk-insight-panel zk-additions-panel">
        <header><div className="zk-insight-label"><ChartColumn size={20} /><h2>Building your vault</h2></div><div className="zk-chart-switch" aria-label="Chart time window">{([7, 30] as const).map(value => <button key={value} type="button" aria-pressed={windowDays === value} onClick={() => setWindowDays(value)}>{value} days</button>)}</div></header>
        <p className="zk-chart-total"><strong>{available ? added : '—'}</strong><span>items added in the last {windowDays} days</span></p>
        {!available ? <p className="zk-chart-empty" role="status">Your chart will appear when vault data is available.</p> : <>
          <div className="zk-additions-chart" role="img" aria-label={`${added} currently saved items were created in the last ${windowDays} days. Daily counts are available in the table below.`}>
            <div className="zk-chart-scale" aria-hidden="true"><span>{max}</span><span>{max / 2}</span><span>0</span></div>
            <div className="zk-chart-plot" aria-hidden="true">
              <div className="zk-chart-guides"><i /><i /><i /></div>
              <div className="zk-chart-bars" style={{ gridTemplateColumns: `repeat(${Math.max(days.length, 1)}, minmax(0, 1fr))` }}>{days.map(day => <span key={day.date} style={{ height: `${day.count / max * 100}%` }} title={`${formatDay(day.date)}: ${day.count} items`} />)}</div>
            </div>
            {days.length > 0 && <div className="zk-chart-axis" aria-hidden="true"><span>{formatDay(days[0].date)}</span><span>{formatDay(days[days.length - 1].date)} · UTC</span></div>}
          </div>
          {added === 0 && <p className="zk-chart-zero">No items added in this period. Your existing items are still in the vault.</p>}
          <details className="zk-chart-data"><summary>View daily counts</summary><div><table><caption>Creation dates of currently saved vault items (UTC)</caption><thead><tr><th scope="col">Date</th><th scope="col">Items added</th></tr></thead><tbody>{days.map(day => <tr key={day.date}><th scope="row">{formatDay(day.date)}</th><td>{day.count}</td></tr>)}</tbody></table></div></details>
        </>}
        <p className="zk-insight-note">Based on creation dates of items still in your vault. Deleted items are not included; this is not a sign-in activity chart.</p>
      </article>
      <article className="zk-insight-panel">
        <header><div className="zk-insight-label"><Layers3 size={20} /><h2>Inside your vault</h2></div><span className="zk-chart-count">{available ? total : '—'} items</span></header>
        <div className="zk-vault-mix" aria-hidden="true">{available && total > 0 && visibleKinds.map(kind => <span key={kind.key} data-tone={kind.tone} style={{ width: `${composition[kind.key] / total * 100}%` }} />)}</div>
        <ul className="zk-composition-list">{visibleKinds.map(kind => <li key={kind.key} data-tone={kind.tone}><span><i />{kind.label}</span><strong>{available ? composition[kind.key] : '—'}</strong></li>)}</ul>
        <Link className="zk-insight-link" to="/dashboard/vault">Organize your vault <ArrowUpRight size={16} /></Link>
        <p className="zk-insight-note">{available ? 'A count by item type, not a storage quota or security rating.' : 'Your saved item types will appear once data loads.'}</p>
      </article>
    </section>
  );
}
