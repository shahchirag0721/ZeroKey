import { Check, CreditCard, FileKey2, FileText, Fingerprint, KeyRound, Laptop, LockKeyhole, Monitor, ShieldCheck, Smartphone } from 'lucide-react';

export type AuthStoryVariant = 'signup' | 'login';

export const AUTH_STORIES = {
  signup: [
    { lead: 'Less scattered.', accent: 'More together.', caption: 'A place for your passwords, payment cards and the notes only you should see.' },
    { lead: 'Your device.', accent: 'Your first line of privacy.', caption: 'Your vault content is encrypted here, before it is stored on our servers.' },
    { lead: 'A fresh start.', accent: 'With a backup plan.', caption: 'Create your private space, then keep your recovery kit somewhere safe.' },
  ],
  login: [
    { lead: 'Welcome back.', accent: 'Your world is right here.', caption: 'Open your encrypted vault and pick up where you left off.' },
    { lead: 'Your devices.', accent: 'You decide who stays.', caption: 'See where you are signed in and revoke sessions you no longer need.' },
    { lead: 'Life happens.', accent: 'Keep a way back.', caption: 'Your saved recovery kit can help you regain access when you need it.' },
  ],
} satisfies Record<AuthStoryVariant, { lead: string; accent: string; caption: string }[]>;

/** Decorative, fictional cards only. Never receives account or vault values. */
export default function AuthStoryArtwork({ variant, scene }: { variant: AuthStoryVariant; scene: number }) {
  const index = scene % 3;
  return (
    <div className={`auth-story-art auth-story-art--${variant}`} data-scene={index} aria-hidden="true">
      <div className="auth-story-halo" /><span className="auth-story-dot" /><span className="auth-story-spark">+</span>
      {variant === 'signup' && index === 0 && <>
        <div className="auth-story-card auth-story-main"><div className="auth-story-card-heading"><span className="auth-story-icon"><KeyRound /></span><strong>Your everyday essentials</strong></div><div className="auth-story-entry"><KeyRound /><span>Passwords</span><i>••••••••</i></div><div className="auth-story-entry"><FileText /><span>Private notes</span><Check /></div><div className="auth-story-entry"><CreditCard /><span>Payment cards</span><Check /></div></div>
        <div className="auth-story-card auth-story-float auth-story-payment"><CreditCard /><span>Payment card</span><strong>••••  ••••</strong></div>
        <div className="auth-story-pill"><ShieldCheck /> One private home</div>
      </>}
      {variant === 'signup' && index === 1 && <>
        <div className="auth-story-card auth-story-main auth-story-encryption"><span className="auth-story-icon"><Laptop /></span><strong>Encrypted on this device</strong><div className="auth-story-cipher"><span>0101 1100 0010</span><LockKeyhole /><span>1010 0011 1101</span></div><div className="auth-story-entry"><ShieldCheck /><span>Private vault content</span></div></div>
        <div className="auth-story-card auth-story-float auth-story-note"><FileText /><span>A private note</span><i /><i /></div>
        <div className="auth-story-pill"><LockKeyhole /> Encryption before storage</div>
      </>}
      {variant === 'signup' && index === 2 && <>
        <div className="auth-story-card auth-story-main auth-story-recovery"><span className="auth-story-icon"><FileKey2 /></span><strong>Your recovery kit</strong><span className="auth-story-subtitle">A backup worth keeping</span><div className="auth-story-check"><Check /> Save your kit</div><div className="auth-story-check"><Check /> Keep it somewhere safe</div></div>
        <div className="auth-story-card auth-story-float auth-story-key"><KeyRound /><span>Your way back</span></div>
        <div className="auth-story-pill"><FileKey2 /> Prepare today. Keep for later.</div>
      </>}
      {variant === 'login' && index === 0 && <>
        <div className="auth-story-card auth-story-main auth-story-vault"><div className="auth-story-card-heading"><ShieldCheck /><strong>Your private vault</strong></div><div className="auth-story-vault-door"><LockKeyhole /></div><span className="auth-story-subtitle">Your passphrase unlocks it</span></div>
        <div className="auth-story-card auth-story-float auth-story-note"><FileText /><span>Personal notes</span><i /><i /></div>
        <div className="auth-story-pill"><KeyRound /> Right where you left it</div>
      </>}
      {variant === 'login' && index === 1 && <>
        <div className="auth-story-card auth-story-main auth-story-devices"><div className="auth-story-card-heading"><Monitor /><strong>Your connected devices</strong></div><div className="auth-story-entry"><Laptop /><span>Laptop browser</span><Check /></div><div className="auth-story-entry"><Smartphone /><span>Mobile browser</span><Check /></div><span className="auth-story-subtitle">Review. Recognize. Revoke.</span></div>
        <div className="auth-story-card auth-story-float auth-story-phone"><Smartphone /><Fingerprint /><span>Your devices</span></div>
        <div className="auth-story-pill"><ShieldCheck /> Stay in control of sessions</div>
      </>}
      {variant === 'login' && index === 2 && <>
        <div className="auth-story-card auth-story-main auth-story-backup"><div className="auth-story-card-heading"><FileKey2 /><strong>A way back to your vault</strong></div><div className="auth-story-backup-path"><FileKey2 /><span>······</span><LockKeyhole /></div><span className="auth-story-subtitle">Use your saved recovery kit</span></div>
        <div className="auth-story-card auth-story-float auth-story-key"><ShieldCheck /><span>Keep it private</span></div>
        <div className="auth-story-pill"><FileKey2 /> Your backup. In your hands.</div>
      </>}
    </div>
  );
}
