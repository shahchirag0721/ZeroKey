import SyncIndicator from '@/components/ui/SyncIndicator';
import { useMemo, useState } from 'react';
import { ArrowRight, Check, Info, Laptop, LogOut, Search, ShieldCheck, Smartphone, X } from 'lucide-react';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { DeviceRecord } from '@/lib/devicesApi';
import '@/styles/devices-workspace.css';
import DeviceReviewCards from './DeviceReviewCards';

export type DevicesWorkspaceProps = {
  devices: DeviceRecord[]; loading: boolean; refreshing: boolean; loaded: boolean;
  managementAvailable: boolean; error: string; busyKey: string | null; asOf: string;
  fingerprint: string; onCopyFingerprint: () => void; onRefresh: () => void;
  onTrust: (device: DeviceRecord) => void; onRevoke: (device: DeviceRecord) => void; onRevokeRemote: () => void;
  healthMode: 'balanced' | 'strict'; onHealthMode: (mode: 'balanced' | 'strict') => void;
  health: { score: number; staleRemoteCount: number; unverifiedCount: number; unknownIpCount: number; hasCurrent: boolean };
};
const date = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(undefined, { month:'short', day:'numeric', year:'numeric', hour:'2-digit', minute:'2-digit' }) : 'Not recorded';
const name = (device: DeviceRecord) => device.label?.trim() || `Browser session ${device.deviceNumber}`;
const mobile = (device: DeviceRecord) => /iphone|android|mobile|ipad|tablet/i.test(device.userAgent || '');

function DeviceDesk() {
  return <svg className="zk-dev-drawing" viewBox="0 0 250 150" fill="none" aria-hidden="true" focusable="false">
    <path d="M17 131h220" stroke="#B5CCCA" strokeWidth="2" />
    <rect x="31" y="29" width="151" height="88" rx="9" fill="#fff" stroke="#6F9997" strokeWidth="2" />
    <rect x="39" y="37" width="135" height="70" rx="4" fill="#DCEBE7" />
    <path d="m24 117-9 12h184l-9-12H24Z" fill="#BDD5CF" stroke="#6F9997" strokeWidth="2" />
    <rect x="166" y="59" width="51" height="72" rx="9" fill="#fff" stroke="#65828E" strokeWidth="2" />
    <rect x="173" y="67" width="37" height="50" rx="3" fill="#E6EDF5" /><path d="M187 124h10" stroke="#91A7BD" strokeWidth="2" strokeLinecap="round" />
    <circle cx="106" cy="73" r="20" fill="#F6FBF7" stroke="#7DAF9D" strokeWidth="2" /><path className="zk-dev-check" d="m96 73 7 7 14-16" stroke="#317A65" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M192 21v8m-4-4h8M15 76v8m-4-4h8" stroke="#94B6B5" strokeWidth="2" />
    <circle cx="222" cy="47" r="8" fill="#E8D9B8" />
  </svg>;
}

export default function DevicesWorkspace(props: DevicesWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedId, setSelectedId] = useState('');
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const available = props.loaded;
  const busy = props.loading || props.refreshing || Boolean(props.busyKey);
  const canManage = available && props.managementAvailable && !props.error && !busy;
  const current = props.devices.find(device => device.current);
  const remote = props.devices.filter(device => !device.current);
  const trusted = props.devices.filter(device => device.trusted).length;
  const filtered = useMemo(() => props.devices.filter(device => {
    if (filter === 'current' && !device.current) return false;
    if (filter === 'remote' && device.current) return false;
    if (filter === 'unverified' && (device.current || device.trusted)) return false;
    return `${name(device)} ${device.userAgent || ''} ${device.ipAddress || ''}`.toLowerCase().includes(query.trim().toLowerCase());
  }), [props.devices, query, filter]);
  const selected = filtered.find(device => device.id === selectedId) || filtered.find(device => device.current) || filtered[0];
  const registryKnown = available && props.managementAvailable && !props.error;
  const coverage = registryKnown && props.devices.length ? Math.round(trusted / props.devices.length * 100) : null;
  const confirmDevice = props.devices.find(device => device.id === confirmation && !device.current);
  const status = (device: DeviceRecord) => !props.managementAvailable ? 'Observed in activity' : device.current ? 'This session' : device.trusted ? 'Trusted' : 'Unverified';
  return <div className="zk-devices">
    <header className="zk-dev-heading"><div><p className="zk-dev-eyebrow">DEVICES & SESSIONS</p><h1>Know every way in.</h1><p>Recognize your browsers. Review the access you keep.</p></div><button className="zk-dev-button zk-heading-action" disabled={busy} onClick={props.onRefresh}><SyncIndicator busy={props.loading || props.refreshing}/>Refresh sessions</button></header>
    {props.error && <div className="zk-dev-notice" role="alert"><Info size={18} /><p>{props.error} Device changes are disabled until a successful refresh.</p></div>}
    {available && !props.managementAvailable && !props.error && <div className="zk-dev-notice"><Info size={18} /><p>Activity-derived devices only. These records do not confirm active sessions or trust. Management controls are unavailable.</p></div>}
    <div className="zk-dev-intro">
      <section className="zk-dev-current"><div><span className="zk-dev-eyebrow">YOUR CURRENT CONNECTION</span><h2>{!available ? 'Reading your sessions…' : current ? name(current) : 'Current session not identified'}</h2><p>{!available ? 'Waiting for the device registry.' : current ? 'Matched to this browser’s device identifier.' : 'Refresh to check whether this browser is listed.'}</p>{available && current && <span className="zk-dev-current-tag"><Laptop size={14} />Device {current.deviceNumber} <i />{props.managementAvailable ? 'Registry record' : 'Activity record'}</span>}</div><DeviceDesk /></section>
      <section className="zk-dev-summary"><header><span className="zk-dev-eyebrow">ACCESS AT A GLANCE</span><ShieldCheck size={19} /></header><div className="zk-dev-numbers"><div><strong>{available ? props.devices.length : '—'}</strong><span>{props.managementAvailable ? 'Listed sessions' : 'Observed devices'}</span></div><div><strong>{available ? remote.length : '—'}</strong><span>Other devices</span></div><div><strong>{registryKnown ? trusted : '—'}</strong><span>Marked trusted</span></div></div><div className="zk-dev-coverage"><span>Trust labels in the registry <b>{coverage === null ? 'Unavailable' : `${trusted} of ${props.devices.length}`}</b></span><div role={coverage === null ? undefined : 'meter'} aria-label="Sessions marked trusted" aria-valuemin={0} aria-valuemax={props.devices.length || 1} aria-valuenow={coverage === null ? undefined : trusted}><i style={{width:`${coverage || 0}%`}} /></div><p>A trust label is your choice, not proof a device is safe.</p></div></section>
    </div>
    <section className="zk-dev-inventory"><header><div><p className="zk-dev-eyebrow">SESSION DIRECTORY</p><h2>A closer look at your devices.</h2></div><button className="zk-dev-button zk-dev-danger" disabled={!canManage || !remote.length} onClick={() => setConfirmation('all')}><LogOut size={16} />Sign out other sessions</button></header>
      {confirmation && <div className="zk-dev-confirm" role="group" aria-label="Confirm session sign-out"><div><strong>{confirmation === 'all' ? 'Sign out all other sessions?' : `Sign out ${confirmDevice ? name(confirmDevice) : 'this session'}?`}</strong><p>Your current session stays open. The other browser will need to sign in again.</p></div><button className="zk-dev-button" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button><button className="zk-dev-button zk-dev-danger" disabled={!canManage || (confirmation !== 'all' && !confirmDevice)} onClick={() => { if (confirmation === 'all') props.onRevokeRemote(); else if (confirmDevice) props.onRevoke(confirmDevice); setConfirmation(null); }}>Confirm sign out</button></div>}
      <div className="zk-dev-directory"><aside><label className="zk-dev-search"><Search size={17} /><input aria-label="Search devices" placeholder="Find a browser or IP" value={query} onChange={e => {setQuery(e.target.value);setConfirmation(null);}} />{query && <button aria-label="Clear device search" onClick={() => setQuery('')}><X size={15} /></button>}</label><label className="zk-dev-filter"><span>Show</span><select aria-label="Device filter" value={filter} onChange={e => {setFilter(e.target.value);setConfirmation(null);}}><option value="all">All devices</option><option value="current">This device</option><option value="remote">Other devices</option>{props.managementAvailable && <option value="unverified">Unverified devices</option>}</select></label>
        <div className="zk-dev-list" role="region" aria-label="Device directory" tabIndex={0}>{!available ? <div className="zk-dev-empty" role="status"><ZeroKeyMark size={26} /><p>{props.loading ? 'Loading devices…' : 'Device list unavailable'}</p></div> : !filtered.length ? <div className="zk-dev-empty"><Laptop size={26} /><p>{props.devices.length ? 'No devices match your filters.' : 'No device records available.'}</p>{props.devices.length > 0 && <button className="zk-dev-button" onClick={() => {setQuery('');setFilter('all');}}>Clear filters</button>}</div> : filtered.map(device => {const Icon=mobile(device)?Smartphone:Laptop; return <button key={device.id} className="zk-dev-list-row" aria-pressed={selected?.id === device.id} onClick={() => {setSelectedId(device.id);setConfirmation(null);}}><span><Icon size={23} /></span><div><strong>{name(device)}</strong><small>{status(device)}</small><time>{date(device.lastSeenAt)}</time></div><ArrowRight size={15} /></button>;})}</div>
      </aside><div className="zk-dev-detail">{available && selected ? <><div className="zk-dev-detail-top"><span className="zk-dev-eyebrow">DEVICE {selected.deviceNumber}</span><span className="zk-dev-tag" data-trusted={registryKnown && selected.trusted}>{status(selected)}</span></div><h2>{name(selected)}</h2><p>Session information recorded by ZeroKey.</p><dl><div><dt>Last seen</dt><dd>{date(selected.lastSeenAt)}</dd></div><div><dt>First seen</dt><dd>{date(selected.firstSeenAt)}</dd></div><div><dt>Recorded IP</dt><dd>{selected.ipAddress || 'Not recorded'}</dd></div><div><dt>Device key binding</dt><dd>{!registryKnown || selected.keyBound === undefined ? 'Not reported' : selected.keyBound ? 'Registered' : 'Not registered'}</dd></div></dl><details className="zk-dev-technical"><summary>Browser details <ArrowRight size={14} /></summary><p>{selected.userAgent || 'User agent not recorded'}</p></details><footer>{selected.current ? <p><Check size={16} />This session cannot be signed out here.</p> : <><button className="zk-dev-button" disabled={!canManage} onClick={() => props.onTrust(selected)}>{props.busyKey === `trust-${selected.id}` ? <ZeroKeyMark size={16} /> : <ShieldCheck size={16} />}{selected.trusted ? 'Remove trust' : 'Mark as trusted'}</button><button className="zk-dev-button zk-dev-danger" disabled={!canManage} onClick={() => setConfirmation(selected.id)}><LogOut size={16} />Sign out session</button></>}</footer></> : <div className="zk-dev-empty"><Laptop size={35} /><h2>{available ? 'Choose a device to inspect.' : 'Your session details will appear here.'}</h2><p>No device or IP information is invented when records are unavailable.</p></div>}</div></div>
    </section>
    <DeviceReviewCards fingerprint={props.fingerprint} onCopyFingerprint={props.onCopyFingerprint} health={props.health} healthMode={props.healthMode} onHealthMode={props.onHealthMode} registryKnown={registryKnown} sessionCount={props.devices.length} />
    <footer className="zk-dev-footnote"><Info size={16} /><span>Recorded IPs are not verified locations. {props.asOf ? `Last read ${date(props.asOf)}.` : 'Waiting for a successful refresh.'}</span></footer>
  </div>;
}
