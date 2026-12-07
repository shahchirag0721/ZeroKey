import SyncIndicator from '@/components/ui/SyncIndicator';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowRight, Check, ChevronDown, Clock3, FileClock, Info, LockKeyhole, Search, ShieldAlert, X } from 'lucide-react';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { filterHistory, getHistoryInsights, type HistoryRecord, type HistoryStatus } from '@/lib/historyInsights';
import '@/styles/history-workspace.css';

export type HistoryWorkspaceProps = {
  records: HistoryRecord[]; loading: boolean; refreshing: boolean; loaded: boolean;
  error: string; sourceNotice: string; asOf: string; status: HistoryStatus;
  onStatus: (status: HistoryStatus) => void; onRefresh: () => void;
};
const dateLabel = (value: string, time = false) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(undefined, time ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', year: 'numeric' }) : 'Date unavailable';
const statusNames: Record<string, string> = { success: 'Success', info: 'Info', warning: 'Warning', failed: 'Failed' };

function LedgerDrawing() {
  return <svg viewBox="0 0 180 120" className="zk-history-drawing" fill="none" aria-hidden="true" focusable="false">
    <path d="M18 101h146" stroke="#C9C3D7" strokeWidth="2" strokeLinecap="round" />
    <rect x="42" y="15" width="85" height="86" rx="8" fill="#F9F7FC" stroke="#9A8BAF" strokeWidth="2" />
    <path d="M55 15v86M66 32h42" stroke="#CABED9" strokeWidth="2" />
    <path d="M45 31h-7m7 17h-7m7 17h-7m7 17h-7" stroke="#9381AA" strokeWidth="3" strokeLinecap="round" />
    <path d="m66 49 4 4 7-8m-11 23 4 4 7-8m-11 23 4 4 7-8" stroke="#799C90" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M84 49h26m-26 19h26m-26 19h12" stroke="#BCB2CC" strokeWidth="3" strokeLinecap="round" />
    <g className="zk-history-clock"><circle cx="134" cy="78" r="25" fill="#ECE4D8" stroke="#B9A389" strokeWidth="2" /><path d="M134 62v16l10 7" stroke="#8A7055" strokeWidth="2.5" strokeLinecap="round" /><path d="M132 54h4m21 22v4m-25 21h4m-25-25v4" stroke="#C6B69F" strokeWidth="2" /></g>
    <path d="M149 22v9m-4-5h8m-122 47v7m-3-4h6" stroke="#B5A7C7" strokeWidth="2" />
  </svg>;
}

export default function HistoryWorkspace(props: HistoryWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState(0);
  const [limit, setLimit] = useState(12);
  const available = props.loaded;
  const insights = useMemo(() => getHistoryInsights(props.records, props.asOf), [props.records, props.asOf]);
  const filtered = useMemo(() => filterHistory(props.records, { query, period, status: props.status, asOf: props.asOf }), [props.records, props.status, props.asOf, query, period]);
  const highest = Math.max(1, ...insights.days.map(day => day.count));
  const reset = () => { setQuery(''); setPeriod(0); setLimit(12); props.onStatus('all'); };
  return <div className="zk-history">
    <header className="zk-history-heading"><div><p className="zk-history-eyebrow">PASSWORD HISTORY</p><h1>A record of change.</h1><p>See what changed, when it happened, and where the record came from.</p></div><button className="zk-history-button zk-heading-action" onClick={props.onRefresh} disabled={props.loading || props.refreshing}><SyncIndicator busy={props.loading || props.refreshing}/>{props.refreshing ? 'Refreshing…' : 'Refresh history'}</button></header>
    <div className="zk-history-layout"><aside className="zk-history-rail">
      <section className="zk-history-summary"><span className="zk-history-eyebrow">THE LAST 30 CALENDAR DAYS</span><LedgerDrawing /><strong>{available ? insights.recent : '—'}</strong><h2>recorded events</h2><p>Activity counts, not a password-strength score.</p>
        <dl>{[{ label: 'Password-change events', value: insights.rotations, kind: 'rotation' }, { label: 'New login events', value: insights.additions, kind: 'created' }, { label: 'Recovery resets', value: insights.resets, kind: 'reset' }, { label: 'Inferred item updates', value: insights.inferred, kind: 'inferred' }].map(item => <div key={item.kind}><dt><i data-kind={item.kind} />{item.label}</dt><dd>{available ? item.value : '—'}</dd></div>)}</dl>
        <div className="zk-history-attention"><ShieldAlert size={17} /><span>{available ? `${insights.attention} warning or failed events` : 'Status counts unavailable'}<small>Review the details for context.</small></span></div>
      </section>
      <section className="zk-history-privacy"><LockKeyhole size={24} /><h3>Changes leave a trail.<br />Your passwords stay private.</h3><p>Only redacted metadata is shown. This timeline cannot reveal or restore an old password.</p></section>
    </aside><div className="zk-history-main">
      <section className="zk-history-rhythm"><header><div><span className="zk-history-eyebrow">YOUR ACTIVITY RHYTHM</span><h2>A month, at a glance.</h2></div><span>Daily records · UTC</span></header>
        {available ? <><div className="zk-history-bars" aria-hidden="true">{insights.days.map(day => <span key={day.date} title={`${day.date}: ${day.count} records`}><i data-empty={!day.count} style={{ height: day.count ? `${day.count / highest * 100}%` : '3px' }} /></span>)}</div><div className="zk-history-chart-caption"><span>{insights.days[0]?.date}</span><span>{insights.recent ? `${insights.recent} available records in this window` : 'No dated records in this window'}</span><span>{insights.days.at(-1)?.date}</span></div><details className="zk-history-chart-data"><summary>View daily counts <ChevronDown size={12} /></summary><div><table><caption>Recorded events by UTC date; not a complete account audit</caption><thead><tr><th>Date</th><th>Records</th></tr></thead><tbody>{insights.days.map(day => <tr key={day.date}><td>{day.date}</td><td>{day.count}</td></tr>)}</tbody></table></div></details></> : <div className="zk-history-chart-pending"><FileClock size={25} /><p>{props.loading ? 'Loading recorded activity…' : 'Activity chart unavailable'}</p></div>}
      </section>
      {props.error && <div className="zk-history-notice" role="alert"><Info size={18} /><p>{props.error}</p><button onClick={props.onRefresh}>Try again</button></div>}
      <section className="zk-history-journal"><header><div><p className="zk-history-eyebrow">THE CHANGE JOURNAL</p><h2>Recent records <span>{available ? props.records.length : '—'}</span></h2></div><label><span className="sr-only">History time range</span><select value={period} onChange={e => { setPeriod(Number(e.target.value)); setLimit(12); }}><option value={0}>All available</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option></select></label></header>
        <div className="zk-history-controls"><label className="zk-history-search"><Search size={16} /><input aria-label="Search history" placeholder="Search item or event" value={query} onChange={e => { setQuery(e.target.value); setLimit(12); }} />{query && <button aria-label="Clear history search" onClick={() => setQuery('')}><X size={15} /></button>}</label><div className="zk-history-filters" aria-label="Filter event status">{(['all', 'success', 'info', 'warning', 'failed'] as const).map(status => <button key={status} aria-pressed={props.status === status} onClick={() => { props.onStatus(status); setLimit(12); }}>{status === 'all' ? 'All events' : statusNames[status]}</button>)}</div></div>
        <div className="zk-history-scroll" role="region" aria-label="Scrollable history records" tabIndex={0}>
        {!available ? <div className="zk-history-empty" role="status"><ZeroKeyMark size={28} /><h3>{props.loading ? 'Opening your journal…' : 'History is unavailable'}</h3><p>Records will appear here when a source is available.</p></div> : !filtered.length ? <div className="zk-history-empty"><FileClock size={30} /><h3>{props.records.length ? 'No matching records' : 'Nothing recorded yet.'}</h3><p>{props.records.length ? 'Try another item name, outcome, or time range.' : 'Available password changes and new-login events will appear here.'}</p>{props.records.length > 0 && <button className="zk-history-button" onClick={reset}>Reset filters</button>}</div> : <ol className="zk-history-events">{filtered.slice(0, limit).map((record, index) => {
          const day = dateLabel(record.createdAt);
          const newDay = index === 0 || day !== dateLabel(filtered[index - 1].createdAt);
          return <li key={record.id}>{newDay && <h3 className="zk-history-day"><Clock3 size={13} />{day}</h3>}<details className="zk-history-event"><summary><span className="zk-history-event-pin" data-status={record.status}>{record.status === 'success' ? <Check size={13} /> : record.status === 'warning' || record.status === 'failed' ? <ShieldAlert size={13} /> : <Info size={13} />}</span><span className="zk-history-event-copy"><strong>{record.target}</strong><span>{record.title}</span><small>{record.source === 'inferred' ? 'Inferred from item update' : record.source === 'local' ? 'Local browser record' : 'Activity record'}</small></span><span className="zk-history-event-meta"><time dateTime={record.createdAt}>{dateLabel(record.createdAt, true)}</time><em data-status={record.status}>{statusNames[record.status] || 'Other'}</em></span><ChevronDown size={15} /></summary><div className="zk-history-event-detail"><p>{record.reason}</p><div className="zk-history-snapshots"><section><span>Before</span><strong>{record.previous}</strong></section><ArrowRight size={16} /><section><span>After</span><strong>{record.current}</strong></section></div><footer><LockKeyhole size={13} />Password values are not displayed.<span>IP: {record.ipAddress || 'Not recorded'}</span></footer></div></details></li>;
        })}</ol>}
        {available && filtered.length > limit && <button className="zk-history-more" onClick={() => setLimit(value => value + 12)}><ArrowDown size={15} />Show more records · {filtered.length - limit} remaining</button>}
        </div>
        <footer className="zk-history-provenance"><Info size={16} /><div><strong>Know the source.</strong><p>{props.sourceNotice || 'This view combines available activity records. It is not a complete or immutable audit log.'}</p>{props.asOf && <small>Last read {dateLabel(props.asOf)} · {dateLabel(props.asOf, true)}</small>}</div></footer>
      </section>
    </div></div>
  </div>;
}
