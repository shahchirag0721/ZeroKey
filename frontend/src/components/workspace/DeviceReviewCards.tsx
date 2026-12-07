import { Copy, Info } from 'lucide-react';
import type { DevicesWorkspaceProps } from './DevicesWorkspace';
import '@/styles/device-review-cards.css';

function FingerprintComparison() {
  return <svg className="zk-fingerprint-art" viewBox="0 0 270 180" fill="none" aria-hidden="true" focusable="false">
    <path d="M36 139C-6 78 61 8 133 25c65-32 132 23 107 83-16 54-157 80-204 31Z" fill="#ECE2CF" />
    <g transform="rotate(-8 91 94)"><rect x="35" y="42" width="108" height="115" rx="12" fill="#FFFDF8" stroke="#AE9370" strokeWidth="2" /><path d="M50 58h24m-24 83h47" stroke="#C5B297" strokeWidth="3" strokeLinecap="round" />
      <g stroke="#967452" strokeWidth="2.6" strokeLinecap="round"><path d="M67 94v-9a21 21 0 0 1 42 0v11m-33 10V85a12 12 0 0 1 24 0v18m-15 16V86a3 3 0 0 1 6 0v24m-24-7-3 10m33 1-3 9" /></g>
    </g>
    <path className="zk-fingerprint-link" d="M119 72h39m-39 16h31" stroke="#A58D6B" strokeWidth="2" strokeDasharray="4 5" />
    <g transform="rotate(7 195 104)"><rect x="154" y="62" width="80" height="100" rx="10" fill="#FFF" stroke="#678F8A" strokeWidth="2" /><rect x="165" y="75" width="58" height="48" rx="6" fill="#EAF3ED" />
      <path d="M180 107v-9a14 14 0 0 1 28 0v8m-21 8V99a7 7 0 0 1 14 0v15m-7-14v18" stroke="#4E8577" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M169 135h18m7 0h23m-48 9h29" stroke="#9AB6AF" strokeWidth="3" strokeLinecap="round" />
    </g>
    <circle cx="227" cy="47" r="15" fill="#F9F5EA" stroke="#C1A372" strokeWidth="1.5" /><path d="M222 43h10m-10 7h10" stroke="#9C7D48" strokeWidth="2" strokeLinecap="round" />
    <path d="M27 82v8m-4-4h8M143 158v8m-4-4h8" stroke="#B59D7D" strokeWidth="2" />
  </svg>;
}

type Props = Pick<DevicesWorkspaceProps, 'fingerprint' | 'onCopyFingerprint' | 'health' | 'healthMode' | 'onHealthMode'> & { registryKnown: boolean; sessionCount: number };

export default function DeviceReviewCards(props: Props) {
  const score = props.registryKnown && props.sessionCount > 0 && Number.isFinite(props.health.score)
    ? Math.max(0, Math.min(100, Math.round(props.health.score))) : null;
  const level = score === null ? 'unknown' : score >= 80 ? 'calm' : score >= 50 ? 'review' : 'attention';
  const factors = [
    { label: 'Unverified remote', value: props.health.unverifiedCount, detail: 'Trust not confirmed', color: '#9B774D' },
    { label: 'Inactive 7+ days', value: props.health.staleRemoteCount, detail: 'Review older access', color: '#7686A5' },
    { label: 'Missing IP', value: props.health.unknownIpCount, detail: 'Connection details absent', color: '#6D9490' },
  ];
  return <div className="zk-dev-bottom">
    <section className="zk-dev-fingerprint">
      <div className="zk-fingerprint-intro"><div><p className="zk-dev-eyebrow">ACCOUNT FINGERPRINT</p><h2>Same phrase.<br />The right account.</h2><p>A small check before a big trust decision.</p></div><FingerprintComparison /></div>
      <div className="zk-fingerprint-phrase"><span>Your account’s comparison phrase</span><code>{props.fingerprint || 'Fingerprint phrase unavailable'}</code></div>
      <div className="zk-fingerprint-footer"><p>Compare every word through a trusted channel before changing device trust.</p><button className="zk-dev-button" disabled={!props.fingerprint} onClick={props.onCopyFingerprint}><Copy size={15} />Copy fingerprint</button></div>
      <div className="zk-fingerprint-note"><Info size={14} /><span>A comparison aid, not your master passphrase.</span></div>
    </section>
    <section className="zk-dev-health" data-level={level}>
      <header><div><p className="zk-dev-eyebrow">RULE-BASED REVIEW</p><h2>Session review indicator</h2></div><span className="zk-review-label">Local estimate</span></header>
      <div className="zk-review-center"><div className="zk-review-dial" role={score === null ? 'img' : 'meter'} aria-label={score === null ? 'Session review score unavailable' : 'Session review score'} aria-valuemin={score === null ? undefined : 0} aria-valuemax={score === null ? undefined : 100} aria-valuenow={score ?? undefined}>
        <svg viewBox="0 0 240 156" fill="none" aria-hidden="true"><path d="M26 120a94 94 0 0 1 188 0" stroke="#E7EEEC" strokeWidth="14" strokeLinecap="round" /><path className="zk-review-arc" d="M26 120a94 94 0 0 1 188 0" pathLength="100" stroke="currentColor" strokeWidth="14" strokeLinecap="round" strokeDasharray="100" strokeDashoffset={100 - (score ?? 0)} opacity={score === null || score === 0 ? 0 : 1} /><path d="M26 142v4m47-116-3-5m50-4v-6m47 15 3-5m44 117v4" stroke="#A9BDB9" strokeWidth="2" /><text x="23" y="155" fontSize="10" fill="#647875">0</text><text x="205" y="155" fontSize="10" fill="#647875">100</text></svg>
        <div className="zk-review-score"><strong>{score ?? '—'}</strong><span>{score === null ? 'Not available' : 'out of 100'}</span></div>
      </div><div className="zk-review-mode-copy"><strong>{score === null ? 'Waiting for records' : score >= 80 ? 'Fewer review signals' : 'Take a closer look'}</strong><p>{score === null ? 'A live device registry is needed to calculate this indicator.' : 'Based on the sessions currently listed, not a historical trend.'}</p><div className="zk-dev-health-modes" aria-label="Review scoring mode">{(['balanced', 'strict'] as const).map(mode => <button key={mode} aria-pressed={props.healthMode === mode} onClick={() => props.onHealthMode(mode)}>{mode}</button>)}</div></div></div>
      <div className="zk-dev-health-factors">{factors.map(factor => <div key={factor.label}><span className="zk-review-factor-top"><i style={{ background: factor.color }} /><b>{props.registryKnown ? factor.value : '—'}</b></span><strong>{factor.label}</strong><small>{factor.detail}</small></div>)}</div>
      <p className="zk-review-disclaimer">This local heuristic is not a security guarantee. Strict mode changes scoring, not your account policy. Unknown last-seen dates also need review.</p>
    </section>
  </div>;
}
