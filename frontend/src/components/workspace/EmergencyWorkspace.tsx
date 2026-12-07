import SyncIndicator from '@/components/ui/SyncIndicator';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownLeft, ArrowUpRight, Check, Clock3, FileLock2, KeyRound, LockKeyhole, Mail, Plus, RefreshCw, ShieldCheck, X } from 'lucide-react';
import type { EmergencyAccessSnapshot, IncomingEmergencyRequest, OutgoingEmergencyRequest } from '@/lib/emergencyAccessApi';
import { getWaitProgress } from '@/lib/exchangeInsights';
import '@/styles/emergency-workspace.css';

type Request = IncomingEmergencyRequest | OutgoingEmergencyRequest;
export type EmergencyWorkspaceProps = {
  snapshot: EmergencyAccessSnapshot; loading: boolean; refreshing: boolean; loaded: boolean; error: string;
  selectedOutgoingId: string; selectedIncomingId: string; busyRequestId: string | null;
  onRefresh: () => void; onSelectOutgoing: (id: string) => void; onSelectIncoming: (id: string) => void;
  onApprove: (id: string) => void; onDecline: (id: string) => void; onRevoke: (id: string) => void;
  requestForm: ReactNode; ownerPackage: ReactNode; incomingPackage: ReactNode;
};
const formatDate = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Unavailable';
function ContinuityDrawing() {
  return <svg className="zk-emergency-drawing" viewBox="0 0 270 190" fill="none" aria-hidden="true" focusable="false">
    <ellipse cx="136" cy="173" rx="105" ry="8" fill="#E5DCCB" />
    <path d="M61 151V45a9 9 0 0 1 9-9h85l28 26v89H61Z" fill="#fff" stroke="#A5A68F" strokeWidth="2" /><path d="M155 36v26h28" stroke="#A5A68F" strokeWidth="2" />
    <path d="M78 59h44m-44 14h28" stroke="#D7DDCE" strokeWidth="5" strokeLinecap="round" />
    <path d="M47 102h68l12 11h72v51H47v-62Z" fill="#C3D3B4" stroke="#789075" strokeWidth="2" /><path d="M47 116h151l-9 48H47v-48Z" fill="#E0E9D5" stroke="#789075" strokeWidth="2" />
    <path d="M68 132h47m-47 10h27" stroke="#A3BA96" strokeWidth="4" strokeLinecap="round" />
    <g className="zk-emergency-tag"><rect x="142" y="83" width="72" height="62" rx="8" fill="#FCF4E0" stroke="#C7AA71" strokeWidth="2" /><path d="M165 105v-5a13 13 0 0 1 26 0v5" stroke="#A07B36" strokeWidth="3" /><rect x="159" y="105" width="37" height="26" rx="5" fill="#DEC591" /><circle cx="177" cy="117" r="3" fill="#7E653B" /><path d="M177 120v4" stroke="#7E653B" strokeWidth="2" /></g>
    <circle cx="217" cy="51" r="19" fill="#ECDFCE" stroke="#BBA48C" strokeWidth="2" /><path d="M217 39v12l8 6" stroke="#8E7059" strokeWidth="2" strokeLinecap="round" />
    <path d="m31 68 7-4m191 81 7 4M40 48v7m-4-3h8" stroke="#9BB69D" strokeWidth="2" strokeLinecap="round" />
  </svg>;
}

function Readiness({ request, serverTime }: { request: Request; serverTime: string | null }) {
  const progress = getWaitProgress(request, serverTime);
  const closed = ['revoked', 'declined', 'expired'].includes(request.status);
  const conditions = [
    { label: 'Approval', done: request.status === 'approved', detail: request.status === 'approved' ? 'Approved by recipient' : closed ? 'Request closed' : 'Awaiting recipient' },
    { label: 'Waiting period', done: progress?.percent === 100, detail: progress ? progress.remainingHours ? `${progress.remainingHours}h remaining at last refresh` : 'Time window completed' : 'Time unavailable' },
    { label: 'Encrypted package', done: request.hasEmergencyPackage, detail: request.hasEmergencyPackage ? `Version ${request.packageVersion} prepared` : 'Owner preparation needed' },
  ];
  return <div className="zk-emergency-readiness"><div className="zk-emergency-readiness-heading"><strong>Access checkpoints</strong><span>{closed ? 'Access closed' : request.eligibleNow && request.hasEmergencyPackage ? 'Package eligible to fetch' : 'Requirements to complete'}</span></div>
    <ol>{conditions.map(condition => <li key={condition.label} data-complete={condition.done && !closed}><span>{condition.done && !closed ? <Check size={12} /> : <i />}</span><div><strong>{condition.label}</strong><small>{condition.detail}</small></div></li>)}</ol>
    {!closed && <div className="zk-emergency-wait"><div><span>Wait window · {request.waitHours} hours</span><strong>{progress ? `${progress.percent}% elapsed` : 'Unavailable'}</strong></div><div className="zk-emergency-wait-track" {...(progress ? { role: 'meter', 'aria-label': 'Waiting period elapsed at last refresh', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': progress.percent } : {})}><i style={{ width: `${progress?.percent || 0}%` }} /></div><p>Starts when the request is created. Time passing alone does not grant access.</p></div>}
  </div>;
}

export default function EmergencyWorkspace(props: EmergencyWorkspaceProps) {
  const [mode, setMode] = useState<'outgoing' | 'incoming'>('outgoing');
  const [showCreate, setShowCreate] = useState(false);
  const createSection = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!showCreate) return;
    createSection.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    createSection.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  }, [showCreate]);
  const [confirm, setConfirm] = useState<{ id: string; action: 'approve' | 'decline' | 'revoke' } | null>(null);
  const { snapshot, loading, loaded, error } = props;
  const available = loaded && !error;
  const outgoing = mode === 'outgoing';
  const requests = [...(outgoing ? snapshot.outgoing : snapshot.incoming)].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const selectedId = outgoing ? props.selectedOutgoingId : props.selectedIncomingId;
  const selected = requests.find(request => request.id === selectedId);
  const currentPlans = snapshot.outgoing.filter(request => ['pending', 'approved'].includes(request.status));
  const prepared = currentPlans.filter(request => request.hasEmergencyPackage).length;
  const confirmAction = () => {
    if (!confirm) return;
    if (confirm.action === 'approve') props.onApprove(confirm.id);
    else if (confirm.action === 'decline') props.onDecline(confirm.id);
    else props.onRevoke(confirm.id);
    setConfirm(null);
  };
  return <div className="zk-emergency">
    <header className="zk-emergency-heading"><div><p className="zk-emergency-eyebrow">EMERGENCY ACCESS</p><h1>Make a plan.<br /><span>Give tomorrow some certainty.</span></h1><p>A trusted person, a waiting period, and the information you choose.</p></div><button className="zk-emergency-button zk-heading-action" onClick={props.onRefresh} disabled={loading || props.refreshing}><SyncIndicator busy={loading || props.refreshing}/>{props.refreshing ? 'Refreshing…' : 'Refresh'}</button></header>
    <section className="zk-emergency-hero"><div><span className="zk-emergency-eyebrow">PREPARED, NOT LEFT TO CHANCE</span><h2>Your safety net.<br />With boundaries built in.</h2><p>Prepare an encrypted package for someone you trust. Approval and the waiting period protect when they can fetch it.</p><button className="zk-emergency-primary" onClick={() => { setShowCreate(true); setMode('outgoing'); }} aria-expanded={showCreate} aria-controls="emergency-create"><Plus size={17} />Create a request</button></div><ContinuityDrawing /><aside><span>OWNER PACKAGE READINESS</span><strong>{available ? prepared : '—'}<em> / {available ? currentPlans.length : '—'}</em></strong><p>Open outgoing requests<br />with a prepared package</p><div className="zk-emergency-prepared" aria-hidden="true"><i style={{ width: `${available && currentPlans.length ? prepared / currentPlans.length * 100 : 0}%` }} /></div><small>{!available ? 'Data not available yet' : !currentPlans.length ? 'Start with your first request' : prepared === currentPlans.length ? 'Packages prepared; check approval & timing' : `${currentPlans.length - prepared} still need a package`}</small></aside></section>
    <section className="zk-emergency-status-strip" aria-label="Emergency request status">
      {[{ label: 'Awaiting your recipient', value: snapshot.stats.outgoingPending, detail: 'Outgoing · pending', icon: ArrowUpRight }, { label: 'Needs your decision', value: snapshot.stats.incomingPending, detail: 'Incoming · pending', icon: ArrowDownLeft }, { label: 'Approved requests', value: snapshot.stats.approved, detail: 'May still be waiting', icon: ShieldCheck }, { label: 'Time + approval met', value: snapshot.stats.eligibleNow, detail: 'Package required to fetch', icon: Clock3 }].map(stat => <article key={stat.label}><stat.icon size={20} /><strong>{available ? stat.value : '—'}</strong><div><span>{stat.label}</span><small>{stat.detail}</small></div></article>)}
    </section>
    {error && <div className="zk-emergency-notice" role="alert">{loaded ? 'Showing the last loaded plan; refresh before taking action. ' : 'Your recovery plan could not be loaded. '}{error}<button onClick={props.onRefresh}>Try again</button></div>}
    {showCreate && <section ref={createSection} id="emergency-create" className="zk-emergency-create"><header><div><span className="zk-emergency-eyebrow">A NEW TRUSTED CONNECTION</span><h2>Who can you count on?</h2></div><button aria-label="Close new request form" onClick={() => setShowCreate(false)}><X size={20} /></button></header><div className="zk-emergency-create-grid"><div className="zk-emergency-form">{props.requestForm}</div><aside><h3>Know what you are setting up.</h3><ol><li><b>01</b><span>The recipient reviews your request and approves or declines it.</span></li><li><b>02</b><span>You prepare a package, encrypted for their public key.</span></li><li><b>03</b><span>They can fetch it only after approval and the wait window.</span></li></ol><p><LockKeyhole size={17} />This is not automatic access to your entire vault.</p></aside></div></section>}
    <section className="zk-emergency-workbench"><header><div><p className="zk-emergency-eyebrow">TRUSTED CONNECTIONS</p><h2>Your recovery plans</h2></div><div className="zk-emergency-tabs" aria-label="Request direction"><button aria-pressed={outgoing} onClick={() => { setMode('outgoing'); setConfirm(null); }}>My requests <span>{loaded ? snapshot.outgoing.length : '—'}</span></button><button aria-pressed={!outgoing} onClick={() => { setMode('incoming'); setConfirm(null); }}>For me <span>{loaded ? snapshot.incoming.length : '—'}</span></button></div></header>
      <div className="zk-emergency-workbench-grid"><nav className="zk-emergency-people" aria-label={outgoing ? 'Outgoing requests' : 'Incoming requests'}><p>{outgoing ? 'People you have chosen' : 'People counting on you'}</p>
        {!loaded ? <div className="zk-emergency-empty"><Clock3 size={24} /><p>{loading ? 'Loading your connections…' : 'Connections unavailable'}</p></div> : requests.length === 0 ? <div className="zk-emergency-empty"><Mail size={25} /><h3>{outgoing ? 'No requests yet' : 'Nothing waiting for you'}</h3><p>{outgoing ? 'Choose someone you trust to begin.' : 'Incoming requests will appear here.'}</p>{outgoing && <button onClick={() => setShowCreate(true)}>Create your first request <ArrowUpRight size={15} /></button>}</div> : requests.map(request => <button key={request.id} className="zk-emergency-person" aria-pressed={selectedId === request.id} onClick={() => { (outgoing ? props.onSelectOutgoing : props.onSelectIncoming)(request.id); setConfirm(null); }}><span className="zk-emergency-person-icon"><Mail size={18} /></span><span><strong>{'granteeEmailMasked' in request ? request.granteeEmailMasked : request.ownerEmailMasked || 'Owner account'}</strong><small>{request.waitHours}h wait · {request.hasEmergencyPackage ? 'Package prepared' : 'No package yet'}</small><em data-status={request.status}>{request.status}</em></span></button>)}
      </nav><div className="zk-emergency-plan">
        {loaded && selected ? <><header><div><p className="zk-emergency-eyebrow">{outgoing ? 'YOUR OUTGOING PLAN' : 'YOUR INCOMING REQUEST'}</p><h3>{'granteeEmailMasked' in selected ? selected.granteeEmailMasked : selected.ownerEmailMasked || 'Owner account'}</h3></div><span className="zk-emergency-badge" data-status={selected.status}>{selected.status}</span></header>
          <div className="zk-emergency-dates"><span>Created<strong>{formatDate(selected.createdAt)}</strong></span><span>Wait ends<strong>{formatDate(selected.unlockAt)}</strong></span><span>Request expires<strong>{formatDate(selected.expiresAt)}</strong></span></div>
          {selected.note && <p className="zk-emergency-note">{selected.note}</p>}
          <Readiness request={selected} serverTime={snapshot.serverTime} />
          <div className="zk-emergency-actions">{outgoing ? <button className="zk-emergency-danger" disabled={!available || !('canRevoke' in selected && selected.canRevoke) || props.busyRequestId !== null} onClick={() => setConfirm({ id: selected.id, action: 'revoke' })}>{props.busyRequestId === selected.id ? 'Updating…' : 'Revoke request'}</button> : <><button className="zk-emergency-primary" disabled={!available || !('canApprove' in selected && selected.canApprove) || props.busyRequestId !== null} onClick={() => setConfirm({ id: selected.id, action: 'approve' })}>Approve request</button><button className="zk-emergency-danger" disabled={!available || !('canDecline' in selected && selected.canDecline) || props.busyRequestId !== null} onClick={() => setConfirm({ id: selected.id, action: 'decline' })}>Decline</button></>}<small>Eligibility is confirmed by the server.</small></div>
          {confirm?.id === selected.id && <div className="zk-emergency-confirm" role="group" aria-label={`Confirm ${confirm.action}`}><p>{confirm.action === 'approve' ? 'Approve this request? Access still requires the waiting period and a prepared package.' : confirm.action === 'revoke' ? 'Revoke this request and stop future package access? Already downloaded information cannot be recalled.' : 'Decline this request? The owner will need to create a new one if you change your mind.'}</p><div><button onClick={() => setConfirm(null)}>Cancel</button><button onClick={confirmAction}>Confirm {confirm.action}</button></div></div>}
          <details className="zk-emergency-package" open><summary><FileLock2 size={20} /><span>{outgoing ? 'Prepare the encrypted package' : 'Receive your encrypted package'}<small>{outgoing ? 'Only the content you enter here is shared.' : 'You need the matching recipient private key.'}</small></span></summary><div className="zk-emergency-form">{outgoing ? props.ownerPackage : props.incomingPackage}</div></details>
        </> : <div className="zk-emergency-plan-empty"><FileLock2 size={36} /><h3>A thoughtful plan starts with a trusted person.</h3><p>{loading ? 'Your plan is loading.' : 'Choose a request to see its approval, waiting period, and encrypted package in one place.'}</p></div>}
      </div></div><footer><RefreshCw size={13} />{snapshot.serverTime ? `Snapshot updated ${formatDate(snapshot.serverTime)}. Refresh for current eligibility.` : 'Waiting for a server snapshot.'}</footer>
    </section>
    <div className="zk-emergency-guidance"><article><KeyRound size={22} /><div><h3>Keep the private key private.</h3><p>Exchange keys through a secure channel. The recipient needs their private key to decrypt the package.</p></div></article><article><ShieldCheck size={22} /><div><h3>A phrase is a cross-check.</h3><p>A fingerprint phrase helps verify who you are talking to. It does not authenticate someone or unlock a package.</p></div></article></div>
  </div>;
}
