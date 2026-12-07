import SyncIndicator from '@/components/ui/SyncIndicator';
import { useMemo, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, Clock3, Copy, Eye, KeyRound, Link2, LockKeyhole, Plus, Search, X } from 'lucide-react';
import type { ShareLinkRecord, ShareLinkStatus } from '@/lib/shareApi';
import { buildSecurityStatusMap } from '@/lib/vaultSecurity';
import { getSharingSummary } from '@/lib/exchangeInsights';
import '@/styles/sharing-workspace.css';

export type SharingWorkspaceProps = {
  links: ShareLinkRecord[]; loading: boolean; loaded: boolean; error: string;
  unlocked: boolean; composer: ReactNode; onRefresh: () => void;
  onCopy: (link: ShareLinkRecord) => void; onRevoke: (link: ShareLinkRecord) => Promise<void>;
};

const states: ShareLinkStatus[] = ['active', 'expired', 'exhausted', 'revoked'];
const stateLabels = { active: 'Active', expired: 'Expired', exhausted: 'View limit reached', revoked: 'Revoked' };
const dateLabel = (date: string) => Number.isFinite(Date.parse(date))
  ? new Date(date).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Date unavailable';

/** Reuses the vault's local heuristic. No secret is placed in markup or sent away. */
export function SharePasswordStrength({ password }: { password: string }) {
  const status = password ? buildSecurityStatusMap([{ id: 'access-code', password, itemType: 'login' }])['access-code'] : null;
  const level = status === 'strong' ? 3 : status === 'medium' ? 2 : status ? 1 : 0;
  return <div className="zk-share-strength" data-level={level}>
    <div><span>Access password strength</span><strong>{level === 3 ? 'Strong' : level === 2 ? 'Fair' : level === 1 ? 'Weak' : 'Not entered'}</strong></div>
    <div className="zk-share-strength-track" role="meter" aria-label="Estimated access password strength" aria-valuemin={0} aria-valuemax={3} aria-valuenow={level} aria-valuetext={level ? `${status}; local estimate` : 'Not entered'}>{[1, 2, 3].map(n => <i key={n} data-filled={n <= level} />)}</div>
    <p>Local estimate, not a safety guarantee. Use a long, unique password.</p>
  </div>;
}

function DeliveryDrawing() {
  return <svg className="zk-share-delivery" viewBox="0 0 260 132" fill="none" aria-hidden="true" focusable="false">
    <path d="M30 95h201" stroke="#476486" strokeDasharray="3 7" />
    <rect x="27" y="35" width="72" height="57" rx="9" fill="#DCEBFD" stroke="#86ABDB" strokeWidth="2" />
    <path d="m28 40 35 26 34-26m-69 48 24-26m45 26L74 62" stroke="#86ABDB" strokeWidth="2" />
    <path className="zk-delivery-path" d="M110 62h46m-8-7 8 7-8 7" stroke="#C2D9F6" strokeWidth="2" />
    <rect x="176" y="27" width="56" height="79" rx="8" fill="#F8FBFF" stroke="#9CB9DC" strokeWidth="2" />
    <path d="M192 36h23m-18 61h14" stroke="#AFC5E0" strokeWidth="3" strokeLinecap="round" />
    <rect x="188" y="58" width="32" height="24" rx="5" fill="#A2D6C6" />
    <path d="M196 58v-5a8 8 0 0 1 16 0v5" stroke="#28735C" strokeWidth="3" /><circle cx="204" cy="70" r="3" fill="#28735C" />
    <circle cx="91" cy="29" r="12" fill="#D8E9C8" /><path d="m86 29 4 4 6-7" stroke="#406946" strokeWidth="2" />
    <path d="M20 20v8m-4-4h8m211 92v8m-4-4h8" stroke="#7CA3D4" strokeWidth="2" />
  </svg>;
}

export default function SharingWorkspace({ links, loading, loaded, error, unlocked, composer, onRefresh, onCopy, onRevoke }: SharingWorkspaceProps) {
  const [filter, setFilter] = useState<'all' | ShareLinkStatus>('all');
  const [query, setQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(6);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const summary = useMemo(() => getSharingSummary(links), [links]);
  const visible = useMemo(() => [...links].filter(link => (filter === 'all' || link.status === filter) && link.itemLabel.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [links, filter, query]);
  const available = loaded && !error;
  const revoke = async (link: ShareLinkRecord) => {
    setBusyId(link.id);
    try { await onRevoke(link); setConfirmId(null); } finally { setBusyId(null); }
  };
  return <div className="zk-sharing">
    <header className="zk-share-heading"><div><p className="zk-share-eyebrow">PRIVATE EXCHANGE</p><h1>A little access.<br /><span>A lot of control.</span></h1><p>Share a copy of an item. Decide when access ends.</p></div><button className="zk-share-button zk-heading-action" onClick={onRefresh} disabled={loading}><SyncIndicator busy={loading}/>{loading ? 'Refreshing…' : 'Refresh links'}</button></header>
    <section className="zk-share-command" aria-label="Sharing overview">
      <div className="zk-share-intro"><span className="zk-share-eyebrow">YOUR SHARING DESK</span><DeliveryDrawing /><p>Encrypted here.<br /><strong>Opened with their key.</strong></p><span>Recipient-key encryption · Limited access</span></div>
      <div className="zk-share-metrics">
        <div className="zk-share-numbers">
          <article><span><ArrowUpRight size={17} /> Active links</span><strong>{available ? summary.active : '—'}</strong><small>Currently available to open</small></article>
          <article><span><Eye size={17} /> Recorded views</span><strong>{available ? summary.views : '—'}</strong><small>Opens across your link history</small></article>
          <article><span><LockKeyhole size={17} /> Password-gated</span><strong>{available ? summary.protected : '—'}<em> / {available ? summary.active : '—'}</em></strong><small>Active links with an extra gate</small></article>
        </div>
        <div className="zk-share-distribution"><div><strong>Link lifecycle</strong><span>{available ? `${links.length} links in your history` : 'Waiting for current link data'}</span></div>
          <div className="zk-share-state-bar" aria-hidden="true">{available && links.length > 0 && summary.states.map(({ status, count }) => count > 0 && <i key={status} data-status={status} style={{ flex: count }} />)}</div>
          <ul>{summary.states.map(({ status, count }) => <li key={status}><i data-status={status} />{stateLabels[status]}<b>{available ? count : '—'}</b></li>)}</ul>
        </div>
      </div>
    </section>
    {error && <div className="zk-share-notice" role="alert">{loaded ? 'Link history may be out of date. ' : 'Link history is unavailable. '}{error} <button onClick={onRefresh}>Try again</button></div>}
    <div className="zk-share-columns">
      <section className="zk-share-compose" id="share-compose"><header><span className="zk-share-step">01</span><div><h2>Prepare a private delivery</h2><p>One item. Your own boundaries.</p></div><Plus size={20} /></header>
        {!unlocked && <p className="zk-share-notice"><LockKeyhole size={16} />Unlock your vault to choose an item and create a link.</p>}
        <div className="zk-share-composer">{composer}</div>
      </section>
      <section className="zk-share-history"><header><div><p className="zk-share-eyebrow">SENT & MANAGED</p><h2>Your link history</h2></div><span className="zk-share-counter">{available ? links.length : '—'}</span></header>
        <label className="zk-share-search"><Search size={17} /><input aria-label="Search shared items" value={query} onChange={e => { setQuery(e.target.value); setVisibleCount(6); }} placeholder="Find a shared item" />{query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}</label>
        <div className="zk-share-filters" aria-label="Filter link history">{(['all', ...states] as const).map(status => <button key={status} aria-pressed={filter === status} onClick={() => { setFilter(status); setVisibleCount(6); }}>{status === 'all' ? 'All links' : status === 'exhausted' ? 'Used up' : stateLabels[status]}</button>)}</div>
        {!loaded ? <div className="zk-share-empty" role="status"><Link2 size={28} /><h3>{loading ? 'Loading your links…' : 'Your links could not be loaded'}</h3><p>Your real history will appear here once available.</p></div>
          : !visible.length ? <div className="zk-share-empty"><ArrowDownLeft size={30} /><h3>{links.length ? 'No matching links' : 'Your first delivery starts here.'}</h3><p>{links.length ? 'Try another filter or item name.' : 'Choose a vault item, set limits, and generate your first link.'}</p>{links.length > 0 && <button className="zk-share-button" onClick={() => { setQuery(''); setFilter('all'); }}>Reset filters</button>}</div>
          : <div className="zk-share-list">{visible.slice(0, visibleCount).map(link => <article className="zk-share-link" key={link.id}>
            <div className="zk-share-link-title"><span className="zk-share-type"><Link2 size={17} /></span><div><h3>{link.itemLabel}</h3><span>{link.itemType === 'login' ? 'Login' : link.itemType} · Created {dateLabel(link.createdAt)}</span></div><span className="zk-share-state" data-status={link.status}>{stateLabels[link.status]}</span></div>
            <div className="zk-share-quota"><div><span>Views used</span><strong>{link.viewCount} <em>/ {link.maxViews}</em></strong></div><div role="meter" aria-label={`Views used for ${link.itemLabel}`} aria-valuemin={0} aria-valuemax={Math.max(1, link.maxViews)} aria-valuenow={Math.max(0, Math.min(link.viewCount, link.maxViews))} className="zk-share-quota-bar"><i style={{ width: `${Math.max(0, Math.min(100, link.viewCount / Math.max(1, link.maxViews) * 100))}%` }} /></div></div>
            <div className="zk-share-link-details"><span><Clock3 size={14} />Ends {dateLabel(link.expiresAt)}</span><span><KeyRound size={14} />{link.hasRecipientEnvelope ? 'Recipient key' : 'Envelope unavailable'}</span>{link.hasAccessCode && <span><LockKeyhole size={14} />Password required</span>}</div>
            {link.lastViewedAt && <p className="zk-share-last-view">Last opened {dateLabel(link.lastViewedAt)}</p>}
            <footer><span>{link.status === 'active' ? `${link.remainingViews} views remaining` : 'Access closed'}</span><button onClick={() => onCopy(link)} disabled={!available || link.status !== 'active'}><Copy size={14} />Copy link</button><button className="zk-share-revoke" onClick={() => setConfirmId(link.id)} disabled={!available || link.status !== 'active' || busyId !== null}>Revoke</button></footer>
            {confirmId === link.id && <div className="zk-share-confirm" role="group" aria-label={`Confirm revoking ${link.itemLabel}`}><p>Stop future opens? A copy already saved by the recipient cannot be recalled.</p><div><button onClick={() => setConfirmId(null)} disabled={busyId !== null}>Keep link</button><button onClick={() => void revoke(link)} disabled={busyId !== null}>{busyId === link.id ? 'Revoking…' : 'Yes, revoke'}</button></div></div>}
          </article>)}</div>}
        {loaded && visible.length > visibleCount && <button className="zk-share-more zk-share-button" onClick={() => setVisibleCount(count => count + 6)}>Show more links · {visible.length - visibleCount} remaining</button>}
        <aside className="zk-share-footnote"><Check size={19} /><div><strong>Share the link. Keep the key separate.</strong><p>Send the recipient private key through a separate secure channel. Never put it in the URL.</p></div></aside>
      </section>
    </div>
    <footer className="zk-share-boundary"><LockKeyhole size={19} /><p><strong>A shared copy, not your whole vault.</strong> Changes to the original item do not update an existing link. Expiry and revocation stop future opens, not copies a recipient has already saved.</p></footer>
  </div>;
}
