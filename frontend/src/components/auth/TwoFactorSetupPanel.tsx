import { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy, Eye, EyeOff, Info, KeyRound, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import type { TwoFactorSetupResponse, TwoFactorStatus } from '@/lib/twoFactorApi';
import { createLocalAuthenticatorQr } from '@/lib/localAuthenticatorQr';
import { CodeReadiness, EnrollmentArtwork } from './EnrollmentVisuals';
import '@/styles/two-factor-panel.css';

export type TwoFactorSetupPanelProps = {
  status:TwoFactorStatus; loaded:boolean; error:string; setup:TwoFactorSetupResponse|null; busy:boolean;
  setupCode:string; authCode:string; recoveryCode:string; recoveryCodes:string[]; cancelling:boolean;
  onReload:()=>void; onStart:(regenerate?:boolean)=>void; onVerify:()=>void;
  onSetupCode:(code:string)=>void; onAuthCode:(code:string)=>void; onRecoveryCode:(code:string)=>void;
  onRegenerateCodes:()=>void; onDisable:()=>void; onCopy:(value:string,label:string)=>void;
  onCopyCodes:()=>void; onCancelRecovery:()=>void;
};
export default function TwoFactorSetupPanel(props:TwoFactorSetupPanelProps) {
  const [showSecret,setShowSecret]=useState(false);
  const qr=useMemo(()=>createLocalAuthenticatorQr(props.setup?.otpauthUri || ''),[props.setup?.otpauthUri]);
  const known=props.loaded&&!props.error;
  const enabled=known&&props.status.enabled;
  const disabled=props.busy||!known;
  const status= !known ? props.error?'Unavailable':'Loading status' : enabled?'Enabled':props.setup?'Setup in progress':'Not enabled';
  const codes=known&&enabled&&Number.isFinite(props.status.recoveryCodesRemaining)?Math.max(0,props.status.recoveryCodesRemaining):null;
  const canManage=!disabled&&(/^\d{6}$/.test(props.authCode)||!!props.recoveryCode.trim());
  return <div className="zk-two-factor">
    <header className="zk-two-factor-heading"><div><p className="zk-enrollment-eyebrow">A SECOND CHECK. MORE CONTROL.</p><h2>Two-factor authentication</h2><p>A code from your authenticator adds another check to your sign-in.</p><span className="zk-two-factor-state" data-active={enabled}>{enabled?<ShieldCheck size={14}/>:<Info size={14}/>} {status}</span></div><EnrollmentArtwork kind="authenticator"/></header>
    {props.error&&<div className="zk-enrollment-warning" role="alert"><Info size={17}/><span>{props.error}</span><Button variant="outline" onClick={props.onReload} disabled={props.busy}>Retry</Button></div>}
    <div className="zk-two-factor-status-grid"><article><span>Authenticator</span><strong>{!known?'—':enabled?'Connected':'Not connected'}</strong><small>{enabled?'Verification enabled for this account':'Complete setup to enable verification'}</small></article><article><span>Recovery codes</span><strong>{codes===null?'—':codes}</strong><small>{codes===null?'Available after enabling 2FA':codes===0?'No unused codes. Generate a new set.':'Unused, one-time backup codes'}</small></article></div>
    {!props.loaded&&!props.error&&<div className="zk-two-factor-loading" role="status"><ZeroKeyMark size={22}/>Loading your account’s 2FA status…</div>}
    {known&&!enabled&&<>
      <ol className="zk-two-factor-rail" aria-label="Authenticator setup stages">{['Create setup','Enter code','Enable 2FA'].map((label,i)=><li key={label} data-done={i===0?!!props.setup:i===1?/^\d{6}$/.test(props.setupCode):false}><span>{i===0&&props.setup?<Check size={12}/>:i+1}</span>{label}</li>)}</ol>
      {!props.setup?<section className="zk-two-factor-start"><div><h3>Connect your authenticator.</h3><p>Have your authenticator app ready. Scan the private setup code, then enter its six-digit code here.</p></div><Button onClick={()=>props.onStart()} disabled={disabled}>{props.busy?<ZeroKeyMark size={16}/>:<ArrowRight size={16}/>}Start 2FA setup</Button></section>:<section className="zk-two-factor-setup">
        <div className="zk-two-factor-qr">{qr?<img src={qr} width={204} height={204} alt="Private authenticator setup QR code"/>:<p>QR unavailable. Use the manual setup key below.</p>}<strong>Scan with your authenticator</strong><p>Generated locally in this browser. Keep this code private.</p></div>
        <div className="zk-two-factor-verify"><h3>Confirm the connection.</h3><p>Enter the current six-digit code from the app. Setup is not active until verification succeeds.</p><label htmlFor="zk-enable-otp">Authenticator code</label><Input id="zk-enable-otp" aria-label="Authenticator verification code" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={6} value={props.setupCode} onChange={event=>props.onSetupCode(event.target.value.replace(/\D/g,'').slice(0,6))} disabled={disabled}/><CodeReadiness value={props.setupCode}/><Button onClick={props.onVerify} disabled={disabled||!/^\d{6}$/.test(props.setupCode)}>{props.busy?<><ZeroKeyMark size={16}/>Verifying…</>:<><ShieldCheck size={16}/>Verify & enable</>}</Button></div>
        <details className="zk-two-factor-manual"><summary><KeyRound size={15}/>Can’t scan? Use a setup key</summary><p>Paste this key into your authenticator’s manual setup. Do not send it to anyone.</p><div><Input aria-label="Authenticator setup secret" readOnly type={showSecret?'text':'password'} value={props.setup.secret} autoComplete="off"/><Button variant="outline" aria-label={showSecret?'Hide authenticator secret':'Show authenticator secret'} onClick={()=>setShowSecret(value=>!value)}>{showSecret?<EyeOff size={15}/>:<Eye size={15}/>}</Button><Button variant="outline" aria-label="Copy authenticator secret" onClick={()=>props.onCopy(props.setup!.secret,'Secret')}><Copy size={15}/></Button></div><Button variant="ghost" onClick={()=>props.onStart(true)} disabled={disabled}><RefreshCw size={14}/>Generate a different setup key</Button><p>Generating a new key replaces this setup. Update the app before verifying.</p></details>
      </section>}
    </>}
    {enabled && <section className="zk-two-factor-manage">
      <div><h3>Your second factor is on.</h3><p>{props.status.enabledAt ? `Enabled ${new Date(props.status.enabledAt).toLocaleString()}. ` : ''}Keep an unused recovery code somewhere you can reach without this account.</p></div>
      <details>
        <summary>Manage recovery codes or disable 2FA</summary>
        <p id="zk-manage-otp-help">Use one fresh authenticator code or one unused 2FA recovery code. If you used the current authenticator code to enable 2FA or sign in, wait for the next code.</p>
        <div className="zk-two-factor-credentials">
          <label>Authenticator code
            <Input aria-describedby="zk-manage-otp-help" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={6} value={props.authCode} onChange={event => {
              const code = event.target.value.replace(/\D/g, '').slice(0, 6);
              if (code) props.onRecoveryCode('');
              props.onAuthCode(code);
            }} disabled={disabled}/>
          </label>
          <label>Or a 2FA recovery code
            <Input aria-describedby="zk-manage-otp-help" autoComplete="off" spellCheck={false} placeholder="Your unused backup code" value={props.recoveryCode} onChange={event => {
              const code = event.target.value.toUpperCase();
              if (code.trim()) props.onAuthCode('');
              props.onRecoveryCode(code);
            }} disabled={disabled}/>
          </label>
        </div>
        <div className="zk-two-factor-actions">
          <Button type="button" variant="outline" onClick={props.onRegenerateCodes} disabled={!canManage}>Regenerate recovery codes</Button>
          <Button type="button" variant="outline" className="zk-two-factor-danger" onClick={props.onDisable} disabled={!canManage}>Disable 2FA</Button>
        </div>
        {props.busy && <p role="status">Verifying your code and saving the change…</p>}
        <p>Regenerating replaces your previous recovery codes. Disabling removes this extra sign-in check.</p>
      </details>
    </section>}
    {props.recoveryCodes.length>0&&<section className="zk-two-factor-backup"><header><div><h3>Save your 2FA backup codes</h3><p>If you lose access to your authenticator, use one saved code instead of the six-digit code when signing in. Each backup code works once. Keep a copy outside this vault, such as on paper in a safe place.</p></div><Button variant="outline" onClick={props.onCopyCodes}><Copy size={15}/>Copy codes</Button></header><ul>{props.recoveryCodes.map(code=><li key={code}><code>{code}</code></li>)}</ul></section>}
    <details className="zk-two-factor-incident"><summary>Didn’t request an account recovery?</summary><p>If you received a recovery-start alert you did not initiate, cancel active recovery challenges.</p><Button variant="outline" onClick={props.onCancelRecovery} disabled={props.cancelling||props.busy}>{props.cancelling?'Cancelling…':'Cancel active recovery'}</Button></details>
  </div>;
}
