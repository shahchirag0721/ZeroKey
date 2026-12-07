import { useState } from 'react';
import { ArrowRight, Check, CheckCircle2, Copy, Eye, EyeOff, Info, KeyRound, LockKeyhole } from 'lucide-react';
import { AuthHeader, AuthSetupSteps } from '@/components/AuthVisualPanel';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { EnrollmentArtwork } from './EnrollmentVisuals';
import ProductPictogram from '@/components/workspace/ProductPictogram';
import RecoveryKitBackup from './RecoveryKitBackup';

type Props = {
  step: 2 | 3;
  recoveryKey: string;
  accountKey: string;
  createdAt: string;
  saved: boolean;
  busy: boolean;
  masterPassphrase: string;
  fileVerified: boolean;
  onFileVerified: (verified: boolean) => void;
  savedAccountKey: string;
  savedKeyMatches: boolean;
  onSavedAccountKey: (value: string) => void;
  savedRecoveryKey: string;
  savedRecoveryKeyMatches: boolean;
  onSavedRecoveryKey: (value: string) => void;
  onPrepare: () => void;
  onSaved: (saved: boolean) => void;
  onCopy: () => void;
  onComplete: () => void;
};
export default function SignupFinish(props:Props) {
  const [showKeys,setShowKeys]=useState(false);
  const prepare=props.step===2;
  const kitChecked = props.fileVerified || (props.saved && props.savedKeyMatches && props.savedRecoveryKeyMatches);
  return <main className="auth-screen zk-enrollment-screen"><AuthHeader actionHref="/" actionLabel="Back to ZeroKey" prompt=""/>
    <div className="zk-signup-finish"><AuthSetupSteps currentStep={props.step}/><div className="zk-enrollment-layout">
      <aside className="zk-enrollment-story" data-tone={prepare?'blue':'sand'}>
        <p className="zk-enrollment-eyebrow">{prepare?'A STRONG FOUNDATION':'YOUR WAY BACK IN'}</p>
        <h1>{prepare?<>A vault built<br/>around you.</>:<>Keep a backup.<br/>Keep control.</>}</h1>
        <p>{prepare?'Your passphrase is ready. Next, create two different keys for two important jobs.':'Your recovery kit belongs somewhere private, outside the vault you may need to recover.'}</p>
        <EnrollmentArtwork kind={prepare?'prepare':'recovery'}/>
        <div className="zk-enrollment-caption"><LockKeyhole size={16}/><span>{prepare?'Your account is created only after the final step.':'ZeroKey cannot retrieve your master passphrase.'}</span></div>
      </aside>
      <section className="zk-enrollment-main" aria-label={prepare?'Prepare your vault':'Save your recovery kit'}>
        <header><p className="zk-enrollment-eyebrow">STEP {props.step} OF 3</p><h2>{prepare?'Let’s prepare your keys.':'Save your recovery kit.'}</h2><p>{prepare?'A quick check before creating your private backup.':'Two keys, different purposes. Keep both safe.'}</p></header>
        {prepare?<>
          <div className="zk-enrollment-status"><CheckCircle2 size={20}/><div><strong>Passphrase checks complete</strong><p>You’ve passed the setup checks. This is not a guarantee against every attack.</p></div><span>Ready</span></div>
          <div className="zk-key-explain"><article><ProductPictogram kind="vault"/><div><h3>Account Secret Key</h3><p>Works with your master passphrase to derive your sign-in and vault keys.</p><small>Created next</small></div></article><article><ProductPictogram kind="backup"/><div><h3>Recovery Key</h3><p>Helps you reset access if you forget your master passphrase.</p><small>Created next</small></div></article></div>
          <p className="zk-enrollment-warning"><Info size={17}/><span>Have a private place ready for your kit. Don’t store your only copy inside ZeroKey.</span></p>
          <Button onClick={props.onPrepare} disabled={props.busy} className="auth-primary w-full">Create my recovery kit<ArrowRight size={17}/></Button>
        </>:<>
          <div className="zk-kit-status"><span><Check size={15}/>Keys prepared on this device</span><span data-saved={kitChecked}>{kitChecked ? 'Backup checked' : 'Backup check required'}</span></div>
          <div className="zk-kit-secrets">{[{label:'Recovery Key',value:props.recoveryKey,hint:'For resetting account access',icon:KeyRound},{label:'Account Secret Key',value:props.accountKey,hint:'For sign-in and vault key derivation',icon:LockKeyhole}].map(item=><article key={item.label}><div><item.icon size={17}/><h3>{item.label}</h3></div><code>{showKeys?item.value:'•••••  •••••  •••••  •••••'}</code><small>{item.hint}</small></article>)}</div>
          <button type="button" className="zk-enrollment-link" onClick={()=>setShowKeys(value=>!value)} aria-pressed={showKeys}>{showKeys?<EyeOff size={15}/>:<Eye size={15}/>} {showKeys?'Hide both keys':'Show both keys'}</button>
          <RecoveryKitBackup accountKey={props.accountKey} recoveryKey={props.recoveryKey} busy={props.busy}
            masterPassphrase={props.masterPassphrase} onVerified={props.onFileVerified} />
          <p className="zk-enrollment-warning"><Info size={17}/><span>Write both keys down and keep them in a locked place. For a digital copy, use independently encrypted offline storage that you can open even if you forget your ZeroKey passphrase. Keep the kit out of email and cloud sync.</span></p>
          <div className="auth-key-actions"><Button variant="outline" className="auth-secondary" onClick={props.onCopy} disabled={props.busy}><Copy size={16}/>Copy kit</Button></div>
          <p className="zk-kit-date">{props.createdAt?`Created ${new Date(props.createdAt).toLocaleString()}. `:''}Use Copy kit only if clipboard history and sync are off.</p>
          <label className="zk-kit-confirm"><Checkbox checked={props.saved} onCheckedChange={checked=>props.onSaved(checked===true)} disabled={props.busy}/><span>I have securely saved my recovery kit somewhere I can access without this vault.</span></label>
          <div>
            <label className="auth-label" htmlFor="signup-saved-account-key">Account Secret Key from your saved kit</label>
            <Input id="signup-saved-account-key" type="password" autoComplete="off" spellCheck={false} maxLength={120} value={props.savedAccountKey} disabled={props.busy} aria-describedby="signup-saved-key-help" onChange={event => props.onSavedAccountKey(event.target.value)} />
            <p className="auth-help" id="signup-saved-key-help" aria-live="polite">{props.savedKeyMatches ? 'Account Secret Key matches.' : 'Enter the key beginning with AK from your saved copy.'}</p>
          </div>
          <div>
            <label className="auth-label" htmlFor="signup-saved-recovery-key">Recovery Key from your saved kit</label>
            <Input id="signup-saved-recovery-key" type="password" autoComplete="off" spellCheck={false} maxLength={120} value={props.savedRecoveryKey} disabled={props.busy} onChange={event => props.onSavedRecoveryKey(event.target.value)} />
          </div>
          <Button className="auth-primary w-full" onClick={props.onComplete} disabled={props.busy || !kitChecked}><CheckCircle2 size={17}/>Complete account setup</Button>
        </>}
      </section>
    </div></div>
  </main>;
}
