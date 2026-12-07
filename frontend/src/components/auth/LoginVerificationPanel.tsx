import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Clock3, Eye, EyeOff, Info, KeyRound, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AuthHeader } from '@/components/AuthVisualPanel';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { isValidNormalizedAccountKey } from '@/lib/accountKey';
import { CodeReadiness, EnrollmentArtwork } from './EnrollmentVisuals';
import { AuthCooldownNotice } from './AuthCooldown';
import '@/styles/two-factor-login.css';

export type LoginVerificationPanelProps={
  maskedEmail:string; remainingMs:number; durationMs:number; busy:boolean; cooldownSeconds?:number;
  masterPassword:string; accountKey:string; accountKeyRequired:boolean; authCode:string; recoveryCode:string; useRecoveryCode:boolean;
  showMasterPassword:boolean; showAccountKey:boolean;
  onMasterPassword:(value:string)=>void; onAccountKey:(value:string)=>void; onAuthCode:(value:string)=>void; onRecoveryCode:(value:string)=>void; onMode:(recovery:boolean)=>void;
  onShowMaster:()=>void; onShowKey:()=>void; onBack:()=>void; onSubmit:(event:FormEvent)=>void;
};
export default function LoginVerificationPanel(props:LoginVerificationPanelProps) {
  const [editKey,setEditKey]=useState(!isValidNormalizedAccountKey(props.accountKey));
  const timed=Number.isFinite(props.remainingMs)&&Number.isFinite(props.durationMs)&&props.durationMs>0;
  const seconds=Math.max(0,Math.ceil(props.remainingMs/1000));
  const time=timed?`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`:'Not provided';
  const remaining=timed?Math.max(0,Math.min(100,props.remainingMs/props.durationMs*100)):0;
  const entered=props.useRecoveryCode?!!props.recoveryCode.trim():/^\d{6}$/.test(props.authCode);
  const canSubmit=!props.busy&&!(props.cooldownSeconds && props.cooldownSeconds>0)&&(!timed||props.remainingMs>0)&&!!props.masterPassword&&entered&&(!props.accountKeyRequired||isValidNormalizedAccountKey(props.accountKey));
  return <main className="auth-screen zk-enrollment-screen"><AuthHeader actionHref="/" actionLabel="Back to ZeroKey" prompt=""/>
    <div className="zk-login-verify"><button type="button" className="zk-enrollment-link" onClick={props.onBack} disabled={props.busy}><ArrowLeft size={15}/>Back to sign in</button>
      <div className="zk-login-verify-grid">
        <aside className="zk-login-verify-story"><p className="zk-enrollment-eyebrow">ONLY YOU CAN FINISH THIS STEP</p><h1>A second check.<br/>A safer sign-in.</h1><EnrollmentArtwork kind="authenticator"/><div className="zk-login-verify-status"><span><Check size={15}/>Sign-in challenge created</span><span><Clock3 size={15}/>Verification pending</span><span><LockKeyhole size={15}/>Vault unlock still required</span></div><p>Your authenticator code verifies this attempt. Your master passphrase decrypts your vault locally.</p></aside>
        <section className="zk-login-verify-form"><header><p className="zk-enrollment-eyebrow">STEP 2 OF 2</p><h2>Confirm it’s you.</h2><p>Signing in as <strong>{props.maskedEmail}</strong></p></header>
          <div className="zk-login-challenge"><div><span><Clock3 size={15}/>Challenge time remaining</span><strong>{time}</strong></div>{timed&&<div className="zk-login-time-track" role="meter" aria-label="Sign-in challenge time remaining" aria-valuemin={0} aria-valuemax={Math.ceil(props.durationMs/1000)} aria-valuenow={Math.min(seconds,Math.ceil(props.durationMs/1000))} aria-valuetext={time}><span style={{width:`${remaining}%`}}/></div>}</div>
          <form onSubmit={props.onSubmit} aria-label="Two-factor verification" aria-busy={props.busy}>
            <div className="zk-login-methods" role="group" aria-label="Verification method"><button type="button" aria-pressed={!props.useRecoveryCode} onClick={()=>props.onMode(false)} disabled={props.busy}>Authenticator</button><button type="button" aria-pressed={props.useRecoveryCode} onClick={()=>props.onMode(true)} disabled={props.busy}>Recovery code</button></div>
            {props.useRecoveryCode?<div><label className="auth-label" htmlFor="two-factor-recovery">One unused recovery code</label><Input id="two-factor-recovery" value={props.recoveryCode} onChange={event=>props.onRecoveryCode(event.target.value.toUpperCase())} placeholder="Your saved recovery code" autoComplete="off" spellCheck={false} disabled={props.busy} required/><p className="zk-login-field-help">Each recovery code can be used only once.</p></div>:<div><label className="auth-label" htmlFor="two-factor-code">Six-digit authenticator code</label><Input id="two-factor-code" value={props.authCode} onChange={event=>props.onAuthCode(event.target.value.replace(/\D/g,'').slice(0,6))} placeholder="000000" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} className="zk-login-code" disabled={props.busy} required/><CodeReadiness value={props.authCode}/></div>}
            <div><label className="auth-label" htmlFor="two-factor-password">Master passphrase</label><div className="auth-field"><Input id="two-factor-password" type={props.showMasterPassword?'text':'password'} value={props.masterPassword} onChange={event=>props.onMasterPassword(event.target.value)} placeholder="Re-enter your master passphrase" autoComplete="current-password" className="auth-input-password" disabled={props.busy} required/><button type="button" className="auth-show-password" onClick={props.onShowMaster} aria-label={props.showMasterPassword?'Hide master passphrase':'Show master passphrase'}>{props.showMasterPassword?<EyeOff/>:<Eye/>}</button></div><p className="zk-login-field-help">Used again for local vault unlock; it wasn’t stored between pages.</p></div>
            {!editKey&&isValidNormalizedAccountKey(props.accountKey)?<div className="zk-login-key-ready"><KeyRound size={16}/><div><strong>Account Secret Key available</strong><span>Available within this sign-in tab.</span></div><button type="button" onClick={()=>setEditKey(true)} disabled={props.busy}>Change</button></div>:<details className="zk-login-key-input" open={props.accountKeyRequired||undefined}><summary>Account Secret Key {props.accountKeyRequired?'required':'if your account uses one'}</summary><Input aria-label="Account Secret Key" type={props.showAccountKey?'text':'password'} value={props.accountKey} onChange={event=>props.onAccountKey(event.target.value.toUpperCase())} placeholder="Your recovery-kit Account Secret Key" autoComplete="off" spellCheck={false} aria-required={props.accountKeyRequired} disabled={props.busy}/><button type="button" className="zk-enrollment-link" onClick={props.onShowKey}>{props.showAccountKey?'Hide key':'Show key'}</button></details>}
            <AuthCooldownNotice seconds={props.cooldownSeconds ?? 0} />
            <Button type="submit" className="auth-primary" disabled={!canSubmit}>{props.busy?<><ZeroKeyMark size={18}/>Verifying…</>:<>Verify & unlock<ArrowRight size={17}/></>}</Button>
            <p className="zk-login-verify-note"><Info size={14}/>Only your selected verification method is submitted.</p>
          </form>
        </section>
      </div>
    </div>
  </main>;
}
