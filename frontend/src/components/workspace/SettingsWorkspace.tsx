import WorkspaceContextBadge from '@/components/workspace/WorkspaceContextBadge';
import { useRef, type ReactNode } from 'react';
import { ArrowUpRight, Bell, ChevronRight, Globe, Info, KeyRound, LockKeyhole, ShieldCheck, SlidersHorizontal, UserRound, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import '@/styles/settings-workspace.css';

export const SETTINGS_SECTIONS = [
  { id: 'profile', label: 'Your profile', icon: UserRound, group: 'Everyday', note: 'Your name can be updated here. Your primary email stays connected to the account you created.', link: '/dashboard/devices', linkLabel: 'Compare account fingerprint' },
  { id: 'privacy', label: 'Unlock & privacy', icon: SlidersHorizontal, group: 'Everyday', note: 'Auto-lock, session expiry, and clipboard clearing do different jobs. Choose the timeouts that fit how you use this device.' },
  { id: 'notifications', label: 'Notifications', icon: Bell, group: 'Everyday', note: 'Choose the events you want to hear about. Changing an alert preference does not enable or disable the underlying protection feature.' },
  { id: 'authentication', label: 'Sign-in & recovery', icon: ShieldCheck, group: 'Security', note: 'Keep recovery codes somewhere you can reach without this account. Each code can only be used once.', link: '/dashboard/passkeys', linkLabel: 'Manage your passkeys' },
  { id: 'encryption', label: 'Keys & encryption', icon: KeyRound, group: 'Security', note: 'Key rotation is an advanced account change. Read each prompt carefully and keep your recovery information available before continuing.' },
  { id: 'preferences', label: 'Language & region', icon: Globe, group: 'Account', note: 'Only currently supported language options are shown. Dates elsewhere in ZeroKey may use your browser’s regional format.' },
  { id: 'account', label: 'Account actions', icon: Trash2, group: 'Account', note: 'Account deletion is separate from signing out. It becomes permanent after the waiting period shown in the confirmation.' },
] as const;
export type SettingsSection = typeof SETTINGS_SECTIONS[number]['id'];
export type SettingsWorkspaceProps = {
  activeSection: SettingsSection; onSectionChange: (section: SettingsSection) => void;
  unlocked: boolean; autoLock: boolean; clipboardClear: boolean;
  profile: ReactNode; privacy: ReactNode; notifications: ReactNode; authentication: ReactNode;
  encryption: ReactNode; preferences: ReactNode; account: ReactNode;
};

function SettingsWorkbench() {
  return <svg className="zk-settings-art" viewBox="0 0 300 150" fill="none" aria-hidden="true" focusable="false">
    <path d="M25 122C-5 47 79 6 139 33c69-35 150 4 136 66-9 47-204 52-250 23Z" fill="#DBE7F2" />
    <g transform="rotate(-5 137 77)"><rect x="48" y="20" width="178" height="113" rx="11" fill="#FCFDFE" stroke="#6E90B5" strokeWidth="2" /><path d="M48 43h178" stroke="#C3D4E5" strokeWidth="2" /><circle cx="61" cy="32" r="3" fill="#7F9BB8" /><circle cx="71" cy="32" r="3" fill="#C5D6E5" />
      <path d="M69 65h95m-95 24h95m-95 24h95" stroke="#D4DFEA" strokeWidth="4" strokeLinecap="round" /><path d="M69 65h32m-32 24h69m-69 24h49" stroke="#7F9CBD" strokeWidth="4" strokeLinecap="round" />
      <circle className="zk-settings-knob" cx="101" cy="65" r="7" fill="#FFF" stroke="#517CB0" strokeWidth="2" /><circle cx="138" cy="89" r="7" fill="#FFF" stroke="#517CB0" strokeWidth="2" /><circle cx="118" cy="113" r="7" fill="#FFF" stroke="#517CB0" strokeWidth="2" /><path d="M186 64h17m-17 24h17m-17 24h17" stroke="#BCCFDF" strokeWidth="4" strokeLinecap="round" />
    </g>
    <rect x="216" y="74" width="49" height="61" rx="10" fill="#EBF4EF" stroke="#7CA795" strokeWidth="2" /><path d="M230 95v-8a10 10 0 0 1 20 0v8" stroke="#52826E" strokeWidth="3" /><rect x="226" y="95" width="29" height="23" rx="5" fill="#ADCDBE" /><circle cx="241" cy="105" r="3" fill="#376951" /><path d="M241 107v5" stroke="#376951" strokeWidth="2" /><path d="M20 80v8m-4-4h8m254-46v8m-4-4h8" stroke="#98AFC7" strokeWidth="2" />
  </svg>;
}

export default function SettingsWorkspace(props: SettingsWorkspaceProps) {
  const section = SETTINGS_SECTIONS.find(item => item.id === props.activeSection)!;
  const panelRef = useRef<HTMLDivElement>(null);
  const select = (id: SettingsSection) => {
    props.onSectionChange(id);
    // Keep keyboard navigation at the controls without causing a page jump.
    requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
  };
  return <div className="zk-settings">
    <header className="zk-settings-heading"><div><p className="zk-settings-eyebrow">YOUR ACCOUNT, YOUR CHOICES</p><h1>Settings & security</h1><p>A few thoughtful settings. A more personal ZeroKey.</p></div><WorkspaceContextBadge kind="vault" label={props.unlocked ? 'Vault unlocked' : 'Vault locked'} ready={props.unlocked}/></header>
    <div className="zk-settings-layout">
      <aside className="zk-settings-navigation"><nav aria-label="Settings categories">{['Everyday', 'Security', 'Account'].map(group => <div key={group}><p>{group}</p>{SETTINGS_SECTIONS.filter(item => item.group === group).map(item => <button key={item.id} type="button" aria-current={item.id === props.activeSection ? 'page' : undefined} aria-controls="zk-settings-panel" onClick={() => select(item.id)}><item.icon size={17} /><span>{item.label}</span>{item.id === props.activeSection && <ChevronRight size={14} />}</button>)}</div>)}</nav><div className="zk-settings-nav-note"><LockKeyhole size={17} /><p>Small choices.<br /><strong>More control.</strong></p></div></aside>
      <div className="zk-settings-main">
        <section className="zk-settings-welcome"><div><p className="zk-settings-eyebrow">MAKE YOURSELF AT HOME</p><h2>Set up your everyday.</h2><p>From the way you unlock to the updates you receive, it’s all here.</p><div className="zk-settings-preference-tags"><span>Auto-lock <b>{props.autoLock ? 'On' : 'Off'}</b></span><span>Clipboard clearing <b>{props.clipboardClear ? 'On' : 'Off'}</b></span></div></div><SettingsWorkbench /></section>
        <div id="zk-settings-panel" className="zk-settings-panel" data-section={section.id} tabIndex={-1} ref={panelRef} aria-label={section.label}>
          {props[section.id]}
          <aside className="zk-settings-help"><Info size={17} /><div><p>{section.note}</p>{'link' in section && <Link to={section.link}>{section.linkLabel}<ArrowUpRight size={14} /></Link>}</div></aside>
        </div>
      </div>
    </div>
  </div>;
}
