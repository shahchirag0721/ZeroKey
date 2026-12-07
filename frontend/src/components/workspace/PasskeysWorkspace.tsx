import WorkspaceContextBadge from '@/components/workspace/WorkspaceContextBadge';
import SyncIndicator from '@/components/ui/SyncIndicator';
import { useRef, useState } from 'react';
import { ArrowRight, Fingerprint, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import ProductPictogram from './ProductPictogram';
import PasskeyIllustration from './PasskeyIllustration';
import type { StoredPasskeyRecord } from '@/lib/passkeysApi';
import '@/styles/passkeys-workspace.css';

export type PasskeySupportState = { hasPublicKeyCredential: boolean; isPlatformAuthenticatorAvailable: boolean | null; isConditionalMediationAvailable: boolean | null };
type Props = {
  support: PasskeySupportState; secureContext: boolean; isCheckingSupport: boolean;
  passkeys: StoredPasskeyRecord[]; isLoading: boolean; hasLoaded: boolean; loadError: string | null;
  nickname: string; onNicknameChange: (value: string) => void; isRegistering: boolean; busyCredentialId: string | null;
  onRegister: () => void; onRefresh: () => void; onVerify: (entry: StoredPasskeyRecord) => void; onRemove: (entry: StoredPasskeyRecord) => void;
};
function dateLabel(value: string | null) {
  if (!value) return 'Not used yet';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
const availability = (value: boolean | null, checking: boolean) => checking ? 'Checking…' : value === null ? 'Unknown' : value ? 'Available' : 'Unavailable';

export default function PasskeysWorkspace(props: Props) {
  const [removal, setRemoval] = useState<StoredPasskeyRecord | null>(null);
  const nicknameInput = useRef<HTMLInputElement>(null);
  const busy = props.isRegistering || props.busyCredentialId !== null || props.isLoading;
  const canUse = !props.isCheckingSupport && props.secureContext && props.support.hasPublicKeyCredential;
  const status = props.isCheckingSupport ? 'Checking browser support' : canUse ? 'Ready on this browser' : 'Browser requirements not met';
  const readiness = [
    { kind: 'platform' as const, label: 'Built-in authenticator', value: props.support.isPlatformAuthenticatorAvailable, description: 'Whether this device offers a built-in authenticator.' },
    { kind: 'autofill' as const, label: 'Passkey suggestions', value: props.support.isConditionalMediationAvailable, description: 'Support for autofill-style passkey prompts.' },
    { kind: 'connection' as const, label: 'Secure connection', value: props.secureContext, description: 'Passkeys need HTTPS or a localhost development session.' },
  ];
  return <div className="zk-passkeys">
    <header className="zk-passkey-heading"><div><p>ACCOUNT ACCESS</p><h1>Passkeys</h1><span>A simpler way to sign in. Still in your control.</span></div><WorkspaceContextBadge kind="passkey" label={status} ready={canUse}/></header>
    <section className="zk-passkey-hero"><div><p>YOUR DEVICE. YOUR WAY IN.</p><h2>Familiar to you.<br />Harder to imitate.</h2><span>Use your device’s authenticator or a security key to sign in to ZeroKey.</span><div className="zk-passkey-vault-note"><ShieldCheck size={16} /><span>Your master passphrase still unlocks your encrypted vault.</span></div></div><PasskeyIllustration /></section>
    <div className="zk-passkey-grid">
      <div className="zk-passkey-main">
        <section className="zk-passkey-create" aria-labelledby="passkey-create-title"><div className="zk-passkey-section-heading"><ProductPictogram kind="passkey" /><div><h2 id="passkey-create-title">Add a way in</h2><p>Give your passkey a name you will recognize later.</p></div></div>
          <form onSubmit={event => { event.preventDefault(); if (canUse && !busy) props.onRegister(); }}>
            <div><label htmlFor="passkey-nickname">Passkey name <span>(optional)</span></label><Input ref={nicknameInput} id="passkey-nickname" value={props.nickname} onChange={event => props.onNicknameChange(event.target.value)} placeholder="e.g. Personal laptop" disabled={busy} /></div>
            <Button type="submit" className="zk-passkey-primary" disabled={!canUse || busy}>{props.isRegistering ? <ZeroKeyMark /> : <Plus />}{props.isRegistering ? 'Creating…' : 'Create passkey'}</Button>
          </form>
          <p className="zk-passkey-help">Your browser will ask you to confirm with an available authenticator.</p>
          {!props.isCheckingSupport && !canUse && <p className="zk-passkey-warning" role="status">Creation and verification are unavailable until a secure connection and WebAuthn support are present.</p>}
        </section>
        <section className="zk-passkey-list" aria-labelledby="registered-passkeys-title" aria-busy={props.isLoading}>
          <header><div><h2 id="registered-passkeys-title">Your registered passkeys</h2><p>{!props.hasLoaded ? 'Waiting for account data' : `${props.passkeys.length} registered · Manage each one below`}</p></div><Button type="button" variant="outline" onClick={props.onRefresh} disabled={busy} className="zk-passkey-refresh" aria-label="Refresh registered passkeys"><SyncIndicator busy={props.isLoading}/><span>Refresh</span></Button></header>
          {props.loadError && <div className="zk-passkey-load-error" role="alert"><strong>Could not refresh your passkeys.</strong><p>{props.hasLoaded ? 'Your last loaded list is shown. ' : ''}{props.loadError}</p><button type="button" onClick={props.onRefresh} disabled={busy}>Try again <ArrowRight size={14} /></button></div>}
          {props.isLoading && !props.hasLoaded ? <div className="zk-passkey-empty" role="status"><ZeroKeyMark size={40} /><h3>Loading your passkeys</h3><p>Getting the credentials registered to your account.</p></div> : props.hasLoaded && !props.passkeys.length ? <div className="zk-passkey-empty"><ProductPictogram kind="backup" /><h3>Your first passkey starts here.</h3><p>Add one above. Your browser will guide you through the next step.</p><button type="button" onClick={() => nicknameInput.current?.focus()} disabled={!canUse || busy}>Name a passkey <ArrowRight size={15} /></button></div> : <div>{props.passkeys.map(entry => <article className="zk-passkey-record" key={entry.id}>
            <ProductPictogram kind={entry.transports.includes('internal') ? 'platform' : entry.transports.includes('usb') || entry.transports.includes('nfc') ? 'passkey' : 'device'} />
            <div className="zk-passkey-record-info"><h3>{entry.nickname}</h3><p>Added {dateLabel(entry.createdAt)}</p><span>Last used: {dateLabel(entry.lastUsedAt)}</span><details><summary>Credential details</summary><dl><dt>Credential ID</dt><dd>{entry.credentialId.length > 20 ? `${entry.credentialId.slice(0, 10)}…${entry.credentialId.slice(-6)}` : entry.credentialId}</dd><dt>Reported transports</dt><dd>{entry.transports.length ? entry.transports.join(', ') : 'Not reported'}</dd></dl></details></div>
            <div className="zk-passkey-record-actions"><Button type="button" variant="outline" disabled={!canUse || busy} onClick={() => props.onVerify(entry)} aria-label={`Verify ${entry.nickname}`}>{props.busyCredentialId === entry.id ? <ZeroKeyMark /> : <Fingerprint />}Verify</Button><Button type="button" variant="ghost" className="zk-passkey-remove" disabled={busy} onClick={() => setRemoval(entry)} aria-label={`Remove ${entry.nickname}`}><Trash2 /></Button></div>
          </article>)}</div>}
        </section>
      </div>
      <aside className="zk-passkey-aside"><section className="zk-passkey-checklist"><header><p>THIS BROWSER</p><h2>A quick readiness check.</h2></header>{readiness.map(item => <div key={item.kind} className="zk-passkey-capability"><ProductPictogram kind={item.kind} /><div><h3>{item.label}</h3><strong data-status={props.isCheckingSupport || item.value === null ? 'unknown' : item.value ? 'available' : 'unavailable'}>{availability(item.value, props.isCheckingSupport)}</strong><p>{item.description}</p></div></div>)}</section><div className="zk-passkey-tip"><ProductPictogram kind="backup" /><h3>Keep another way back.</h3><p>Keep your recovery kit somewhere safe. A passkey is for account sign-in; it does not replace your vault passphrase or recovery kit.</p></div></aside>
    </div>
    <Dialog open={Boolean(removal)} onOpenChange={open => { if (!open && !busy) setRemoval(null); }}><DialogContent className="zk-passkey-remove-dialog"><DialogHeader><DialogTitle>Remove this passkey?</DialogTitle><DialogDescription>“{removal?.nickname}” will no longer be able to sign in to your ZeroKey account. Make sure you have another way to sign in.</DialogDescription></DialogHeader><DialogFooter><Button type="button" variant="outline" disabled={busy} onClick={() => setRemoval(null)}>Keep passkey</Button><Button type="button" variant="destructive" disabled={busy} onClick={() => { if (removal) { props.onRemove(removal); setRemoval(null); } }}>Remove passkey</Button></DialogFooter></DialogContent></Dialog>
  </div>;
}
