import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { useState } from 'react';
import { KeyRound, ShieldCheck, Clock3 } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import VaultActionArtwork from '@/components/vault/VaultActionArtwork';
import '@/styles/feedback-surfaces.css';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { StepUpChallenge, StepUpPasswordCredentials } from '@/lib/stepUpApi';
import { AuthCooldownNotice } from '@/components/auth/AuthCooldown';
import { useAuthCooldown } from '@/hooks/useAuthCooldown';
import { readStoredUserProfile } from '@/lib/userProfile';
import { readAccountKeyForEmail } from '@/lib/accountKey';
import { DUAL_SECRET_KDF_ALGORITHM } from '@/lib/vaultCrypto';

type StepUpModalProps = {
  challenge: StepUpChallenge | null;
  busy: boolean;
  code: string;
  recoveryCode: string;
  useRecovery: boolean;
  onCodeChange: (value: string) => void;
  onRecoveryCodeChange: (value: string) => void;
  onToggleRecovery: () => void;
  onCancel: () => void;
  onVerifyCode: (credentials?: StepUpPasswordCredentials) => void;
  onVerifyPasskey?: () => void;
  formatDateTime: (value: string | null) => string;
};

function PasswordVerification({ challenge, busy, onCancel, onSubmit }: {
  challenge: StepUpChallenge;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (credentials: StepUpPasswordCredentials) => void;
}) {
  const email = readStoredUserProfile().email;
  const cooldown = useAuthCooldown('password', email);
  const [masterPassphrase, setMasterPassphrase] = useState('');
  const [accountKey, setAccountKey] = useState('');
  const needsAccountKey = challenge.passwordProfile?.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
  const hasSavedAccountKey = Boolean(readAccountKeyForEmail(email));

  return <form onSubmit={event => {
    event.preventDefault();
    if (busy || cooldown.seconds > 0 || !masterPassphrase || (needsAccountKey && !accountKey && !hasSavedAccountKey)) return;
    onSubmit({ masterPassphrase, accountKey: accountKey || undefined });
    setMasterPassphrase('');
    setAccountKey('');
  }}>
    <div className="zk-stepup-code"><label htmlFor="stepup-passphrase">Master passphrase</label><Input id="stepup-passphrase" type="password" autoComplete="current-password" value={masterPassphrase} onChange={event => setMasterPassphrase(event.target.value)} disabled={busy} required /></div>
    {needsAccountKey && !hasSavedAccountKey && <div className="zk-stepup-code"><label htmlFor="stepup-account-key">Account Secret Key</label><Input id="stepup-account-key" type="password" autoComplete="off" value={accountKey} onChange={event => setAccountKey(event.target.value)} disabled={busy} required /></div>}
    <AuthCooldownNotice seconds={cooldown.seconds} />
    <footer><Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button><Button type="submit" disabled={busy || cooldown.seconds > 0}>{busy ? <ZeroKeyMark size={17}/> : <ShieldCheck size={17}/>}Verify identity</Button></footer>
  </form>;
}

export default function StepUpModal({
  challenge,
  busy,
  code,
  recoveryCode,
  useRecovery,
  onCodeChange,
  onRecoveryCodeChange,
  onToggleRecovery,
  onCancel,
  onVerifyCode,
  onVerifyPasskey,
  formatDateTime,
}: StepUpModalProps) {
  const cooldown = useAuthCooldown('otp-account', readStoredUserProfile().email);
  if (!challenge) return null;

  const hasPasskey = challenge.methods.includes('passkey');
  const hasCodeMethod = challenge.methods.includes('totp') || challenge.methods.includes('recovery_code');
  const hasPassword = challenge.methods.includes('password');

  return <Dialog open onOpenChange={open => { if (!open && !busy) onCancel(); }}>
    <DialogContent className="zk-stepup-panel" showCloseButton={false} onInteractOutside={event=>event.preventDefault()} onEscapeKeyDown={event=>{if(busy)event.preventDefault();}}>
      <header><div><p className="zk-stepup-eyebrow">ONE MORE CHECK</p><DialogTitle>Confirm this sensitive action.</DialogTitle><DialogDescription>Verify your identity before continuing. Your requested action has not been approved yet.</DialogDescription></div><VaultActionArtwork kind="verify"/></header>
      <div className="zk-stepup-context"><strong>{challenge.action.replaceAll('_',' ')}</strong><span><Clock3 size={13}/>Expires {formatDateTime(challenge.expiresAt)}</span></div>
      <div className="zk-stepup-methods">{challenge.methods.map(method=><span key={method}>{method==='totp'?'Authenticator':method==='recovery_code'?'Recovery code':method==='passkey'?'Passkey':'Master passphrase'}</span>)}</div>
      {hasPassword && <PasswordVerification key={challenge.challengeId} challenge={challenge} busy={busy} onCancel={onCancel} onSubmit={onVerifyCode} />}
      {hasPasskey && onVerifyPasskey && <Button type="button" variant="outline" className="zk-stepup-passkey" onClick={onVerifyPasskey} disabled={busy}>{busy?<ZeroKeyMark size={17}/>:<KeyRound size={17}/>}Verify with passkey</Button>}
      {hasCodeMethod && <><div className="zk-stepup-code"><div><label htmlFor="stepup-code">{useRecovery?'Recovery code':'Authenticator code'}</label>{challenge.methods.includes('recovery_code')&&<button type="button" onClick={onToggleRecovery} disabled={busy}>{useRecovery?'Use authenticator':'Use recovery code'}</button>}</div><Input id="stepup-code" value={useRecovery?recoveryCode:code} onChange={event=>{if(useRecovery)onRecoveryCodeChange(event.target.value.toUpperCase());else onCodeChange(event.target.value.replace(/\D/g,'').slice(0,6));}} placeholder={useRecovery?'Your unused code':'000000'} inputMode={useRecovery?'text':'numeric'} autoComplete={useRecovery?'off':'one-time-code'} disabled={busy}/></div>
      <AuthCooldownNotice seconds={cooldown.seconds} />
      <footer><Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button><Button type="button" onClick={() => onVerifyCode()} disabled={busy || cooldown.seconds > 0}>{busy?<ZeroKeyMark size={17}/>:<ShieldCheck size={17}/>}Verify identity</Button></footer></>}
      {!hasCodeMethod && !hasPassword && <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Close</Button>}
    </DialogContent>
  </Dialog>;
}
