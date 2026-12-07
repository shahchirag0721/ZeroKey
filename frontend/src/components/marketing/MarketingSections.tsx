import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDown, ArrowRight, ArrowUpRight, Check, CheckCheck, ChevronDown,
  CreditCard, FileText, Fingerprint, Globe, KeyRound,
  Laptop, Link2, LockKeyhole, Mail, Search, ShieldCheck,
  Sparkles, Users, Vault,
} from 'lucide-react';
import DesignButton from './DesignButton';
import ProductGlyph from './ProductGlyph';
import BrandLogo from '@/components/BrandLogo';

export type LandingMode = 'business' | 'personal';

const previewItems = [
  { name: 'Work email', detail: 'alex@example.com', icon: Mail, color: 'blue' },
  { name: 'Design workspace', detail: 'alex@example.com', icon: Sparkles, color: 'lavender' },
  { name: 'Company card', detail: 'Visa ending in 2048', icon: CreditCard, color: 'sand' },
];

function VaultPreview({ mode }: { mode: LandingMode }) {
  const [selected, setSelected] = useState(0);
  const previewId = useId();
  const item = previewItems[selected];
  const ItemIcon = item.icon;

  return (
    <div className="zk-vault-preview" aria-label="Interactive example of a ZeroKey vault">
      <div className="zk-preview-body">
        <aside className="zk-preview-sidebar" aria-label="Example vault categories">
          <span className="zk-preview-brand"><KeyRound size={19} /> ZeroKey</span>
          <span className="zk-preview-account">{mode === 'business' ? 'Acme workspace' : 'My private space'}</span>
          <span className="zk-preview-nav-active"><Vault size={15} /> All items</span>
          <span><KeyRound size={15} /> Passwords</span>
          <span><CreditCard size={15} /> Cards</span>
          <span><FileText size={15} /> Secure notes</span>
          <span className="zk-preview-nav-bottom"><ShieldCheck size={15} /> Watchtower</span>
        </aside>
        <div className="zk-preview-content">
          <div className="zk-preview-toolbar"><span>All items <small>3</small></span><span><Search size={16} aria-hidden="true" /><span className="zk-preview-demo">Sample vault</span></span></div>
          <div className="zk-preview-columns">
            <div className="zk-preview-items" role="tablist" aria-label="Example vault items" aria-orientation="vertical">
              {previewItems.map((entry, index) => (
                <button key={entry.name} type="button" role="tab" id={`${previewId}-tab-${index}`} aria-selected={selected === index} aria-controls={`${previewId}-panel`} tabIndex={selected === index ? 0 : -1}
                  className={selected === index ? 'is-selected' : ''}
                  onClick={() => setSelected(index)}
                  onKeyDown={(event) => {
                    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
                    event.preventDefault();
                    const next = event.key === 'Home' ? 0 : event.key === 'End' ? previewItems.length - 1 : (selected + (event.key === 'ArrowDown' ? 1 : -1) + previewItems.length) % previewItems.length;
                    setSelected(next);
                    document.getElementById(`${previewId}-tab-${next}`)?.focus();
                  }}>
                  <span className={`zk-item-icon zk-tint-${entry.color}`}><entry.icon size={18} /></span>
                  <span><strong>{entry.name}</strong><small>{entry.detail}</small></span>
                </button>
              ))}
            </div>
            <div className="zk-preview-detail" role="tabpanel" id={`${previewId}-panel`} aria-labelledby={`${previewId}-tab-${selected}`} tabIndex={0}>
              <span className={`zk-item-icon zk-detail-icon zk-tint-${item.color}`}><ItemIcon size={25} /></span>
              <h3>{item.name}</h3>
              <small>{selected === 2 ? 'Card number' : 'Username'}</small>
              <p>{selected === 2 ? '•••• •••• •••• 2048' : item.detail}</p>
              <small>{selected === 2 ? 'Security code' : 'Password'}</small>
              <p className="zk-preview-password">•••••••••••• <span><Check size={12} /> {selected === 2 ? 'Hidden' : 'Strong'}</span></p>
              <div className="zk-preview-encrypted"><LockKeyhole size={12} /> Encrypted in your vault</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MarketingHero({ mode, onModeChange }: { mode: LandingMode; onModeChange: (mode: LandingMode) => void }) {
  const personal = mode === 'personal';
  return (
    <section className="zk-m-hero" data-mode={mode} aria-labelledby="landing-title">
      <div className="zk-m-container">
        <div className="zk-mode-switch" aria-label="Choose your ZeroKey experience">
          <button type="button" aria-pressed={!personal} onClick={() => onModeChange('business')}>Business</button>
          <button type="button" role="switch" aria-checked={personal} aria-label="Personal experience" className="zk-mode-track" onClick={() => onModeChange(personal ? 'business' : 'personal')}><span /></button>
          <button type="button" aria-pressed={personal} onClick={() => onModeChange('personal')}>Personal</button>
        </div>
        <div className="zk-hero-copy" key={mode}>
          <p className="zk-m-eyebrow">{personal ? 'ZeroKey Personal' : 'ZeroKey for business'}</p>
          <h1 id="landing-title">{personal ? <>Your digital life.<br />All together.</> : <>Your team’s security,<br />simplified.</>}</h1>
          <p className="zk-hero-description">{personal ? 'Passwords, cards, and private notes. Bring your everyday essentials together in one encrypted vault, built around you.' : 'Bring credentials together. Share with confidence. Give your team a clear, secure way to manage access — with ZeroKey.'}</p>
          <div className="zk-m-actions">
            <DesignButton to={personal ? '/pricing?mode=personal#pricing' : '/sales'} surface={personal ? 'light' : 'dark'}>{personal ? 'Compare plans' : 'Talk to sales'}</DesignButton>
            {!personal && <DesignButton to="/pricing?mode=business#pricing" variant="outline" surface="dark" arrow={false}>View plans</DesignButton>}
          </div>
          <p className="zk-hero-note"><LockKeyhole size={13} /> Encrypted on your device. Yours to unlock.</p>
        </div>
        <div className="zk-hero-stage">
          <div className="zk-hero-product"><VaultPreview mode={mode} /><p>Explore the product preview. Illustrative data only.</p></div>
        </div>
      </div>
      <div className="zk-hero-foundation"><span><LockKeyhole /> Client-side encryption</span><span><Fingerprint /> Passkey sign-in</span><span><Users /> Controlled sharing</span><span><Globe /> Built for the web</span></div>
    </section>
  );
}

export function ProductSection({ mode }: { mode: LandingMode }) {
  const personal = mode === 'personal';
  return (
    <section className="zk-m-section zk-product-section" id="features" aria-labelledby="features-title">
      <div className="zk-m-container">
        <div className="zk-section-heading" data-motion>
          <p className="zk-m-eyebrow">Your security essentials</p>
          <h2 id="features-title">Less friction.<br />More peace of mind.</h2>
          <p>{personal ? 'Make room for life. Keep the important things organized, private, and ready when you need them.' : 'From the first saved login to the next shared credential, make safer habits part of the way your team works.'}</p>
        </div>
        <div className="zk-product-grid">
          <article className="zk-product-card" data-motion>
            <div className="zk-product-copy"><ProductGlyph kind="vault" /><h3>A home for your<br />digital essentials.</h3><p>Keep logins, cards, identities, and notes organized in your encrypted web vault.</p><Link to="/features/password-vault">Explore the vault <ArrowRight size={16} /></Link></div>
            <div className="zk-feature-visual zk-tint-blue" aria-hidden="true"><div className="zk-mini-vault"><span><KeyRound /> Passwords <Check /></span><span><CreditCard /> Payment cards <Check /></span><span><FileText /> Private notes <Check /></span></div></div>
          </article>
          <article className="zk-product-card" data-motion>
            <div className="zk-product-copy"><ProductGlyph kind="sharing" /><h3>Share a secret.<br />Keep control.</h3><p>{personal ? 'Send something sensitive with expiry and view limits. Stay in charge of what you share.' : 'Share sensitive information with expiry and view limits, and manage organization access with roles.'}</p><Link to="/features/secure-sharing">Discover secure sharing <ArrowRight size={16} /></Link></div>
            <div className="zk-feature-visual zk-tint-lagoon" aria-hidden="true"><div className="zk-mini-share"><span className="zk-share-avatar">A</span><span className="zk-share-line"><Link2 /></span><span className="zk-share-avatar zk-share-avatar-light">B</span><div><CheckCheck size={16} /> Shared on your terms</div></div></div>
          </article>
          <article className="zk-product-card" data-motion>
            <div className="zk-product-copy"><ProductGlyph kind="health" /><h3>A clearer picture.<br />A stronger vault.</h3><p>Spot weak and reused passwords, review breach signals, and take the next step with security reports.</p><Link to="/features/watchtower">Meet Watchtower <ArrowRight size={16} /></Link></div>
            <div className="zk-feature-visual zk-tint-sand" aria-hidden="true"><div className="zk-mini-watch"><ProductGlyph kind="health" /><strong>Know what needs attention.</strong><span><i /><i /><i /><i /><i /></span><small>Weak · reused · exposed</small></div></div>
          </article>
        </div>
      </div>
    </section>
  );
}

export function EverydaySection({ mode }: { mode: LandingMode }) {
  const personal = mode === 'personal';
  const points = personal
    ? ['One place for passwords, cards, and notes', 'Passkey sign-in and two-factor authentication', 'Emergency access with approval and a waiting period']
    : ['Organize members and role-based permissions', 'Apply organization security policies', 'Review activity with audit logs'];
  return (
    <section className="zk-everyday" id="solutions" data-mode={mode}>
      <div className="zk-m-container zk-everyday-grid">
        <div className="zk-everyday-art" data-motion>
          <img
            src={`/marketing/zerokey-${personal ? 'everyday' : 'team'}-1024.webp`}
            srcSet={`/marketing/zerokey-${personal ? 'everyday' : 'team'}-640.webp 640w, /marketing/zerokey-${personal ? 'everyday' : 'team'}-1024.webp 1024w`}
            sizes="(min-width: 1392px) 592px, (min-width: 1180px) calc((100vw - 208px) / 2), (min-width: 768px) calc((100vw - 80px) / 2), calc(100vw - 48px)"
            alt={personal ? 'Illustration of a person organizing everyday digital essentials' : 'A team collaborating around a table in a naturally lit office'}
            width="1024"
            height={personal ? 683 : 1024}
            loading="lazy"
            decoding="async"
          />
        </div>
        <div className="zk-everyday-copy" data-motion>
          <p className="zk-m-eyebrow">{personal ? 'Made for your everyday' : 'Made for people, not just IT'}</p>
          <h2>{personal ? <>More living.<br />Less remembering.</> : <>Good teamwork starts<br />with the right access.</>}</h2>
          <p>{personal ? 'Your online life is full enough. Bring a little order to it with a private space for the things you need to keep safe.' : 'Give your team a shared way to work with credentials, while keeping permissions and policies in view.'}</p>
          <ul>{points.map(point => <li key={point}><Check size={18} />{point}</li>)}</ul>
          <DesignButton surface={personal ? 'light' : 'dark'} to={personal ? '/signup' : '/docs'}>{personal ? 'Create your vault' : 'Explore team controls'}</DesignButton>
        </div>
      </div>
    </section>
  );
}

export function MarketingSecurity() {
  const steps = [
    { icon: KeyRound, title: 'Your passphrase', text: 'Start with a secret only you know.' },
    { icon: Fingerprint, title: 'A key, derived locally', text: 'Argon2id derives unlock material on your device.' },
    { icon: LockKeyhole, title: 'Encrypted before sync', text: 'AES-256-GCM protects your vault content.' },
    { icon: ShieldCheck, title: 'Ciphertext in storage', text: 'Your vault key is not sent to the server.' },
  ];
  return (
    <section className="zk-security-section" id="security" aria-labelledby="security-title">
      <div className="zk-m-container">
        <div className="zk-security-heading" data-motion><div><p className="zk-m-eyebrow">Privacy is the starting point</p><h2 id="security-title">Your secrets.<br />Not ours.</h2></div><div><p>ZeroKey encrypts vault content on your device. The server stores encrypted data — the key to unlocking your vault stays with you.</p><Link to="/docs/technical-whitepaper-code-verified">Read the security architecture <ArrowUpRight size={19} /></Link></div></div>
        <div className="zk-security-flow">{steps.map((step, index) => <article key={step.title} data-motion><span className="zk-security-step">0{index + 1}</span><step.icon size={30} strokeWidth={1.5} /><h3>{step.title}</h3><p>{step.text}</p>{index < steps.length - 1 && <ArrowRight className="zk-flow-arrow" size={20} aria-hidden="true" />}</article>)}</div>
        <p className="zk-security-footnote"><Laptop size={16} /> Your device and recovery setup matter, too. Learn the safeguards and limits in our security documentation.</p>
      </div>
    </section>
  );
}

const questions = [
  { title: 'What can I keep in ZeroKey?', answer: 'You can store passwords, payment cards, identities, and secure notes in the web vault. Folders and search help you keep things organized, and the password generator helps you create stronger credentials.' },
  { title: 'How does ZeroKey protect my vault?', answer: 'Vault content is encrypted on your device using AES-256-GCM. Your master passphrase and account key are used to derive unlock material locally with Argon2id. This unlocks your wrapped vault keys. The server stores encrypted vault data and wrapped keys, not your plaintext vault decryption key. Account metadata is separate from encrypted vault content.' },
  { title: 'Can I use a passkey to sign in?', answer: 'ZeroKey supports WebAuthn passkeys for account sign-in on compatible devices and browsers. Signing in to your account and unlocking encrypted vault content are separate steps; you may still need your master passphrase to unlock your vault.' },
  { title: 'Can I use ZeroKey with my team?', answer: 'Yes. Organization features include member management, role-based permissions, policies, and audit logs. Secure sharing also lets you put expiry and view limits on a shared secret. Available features depend on your plan.' },
  { title: 'What if I forget my master passphrase?', answer: 'Keep your recovery material somewhere safe when you set up your account. ZeroKey cannot simply read or retrieve your master passphrase. Recovery depends on the recovery material and options you configured. Emergency access is a separate workflow with a waiting period and approval controls.' },
  { title: 'Where can I use ZeroKey?', answer: 'ZeroKey is available as a web application. You can access it in a compatible browser. Browser extensions and native mobile or desktop applications are not included in the current web release.' },
];

export function MarketingFAQ() {
  return <section className="zk-m-section zk-faq-section" id="faq"><div className="zk-m-container zk-faq-grid"><div data-motion><p className="zk-m-eyebrow">A little more clarity</p><h2>Good questions.<br />Straight answers.</h2><p>Want to go a little deeper?</p><Link className="zk-text-link" to="/docs">Explore ZeroKey Docs <ArrowRight size={18} /></Link></div><div className="zk-faq-list">{questions.map(question => <details key={question.title}><summary>{question.title}<ChevronDown size={20} /></summary><p>{question.answer}</p></details>)}</div></div></section>;
}

export function MarketingCTA({ mode }: { mode: LandingMode }) {
  return <section className="zk-final-cta"><div className="zk-m-container" data-motion><ProductGlyph kind="access" className="zk-cta-mark" /><p className="zk-m-eyebrow">Make room for peace of mind</p><h2>Your next chapter.<br />A little more secure.</h2><p>{mode === 'personal' ? 'One private place for your everyday digital life.' : 'Bring your team’s credentials together with ZeroKey.'}</p><div className="zk-m-actions"><DesignButton surface="dark" to="/signup">Create your vault</DesignButton><DesignButton variant="outline" surface="dark" to={mode === 'personal' ? '/docs' : '/sales'}>{mode === 'personal' ? 'Explore the docs' : 'Talk to sales'}</DesignButton></div></div></section>;
}

export function MarketingFooter({ mode }: { mode: LandingMode }) {
  const groups = [
    { label: 'Product', links: [['Encrypted vault', '/features/password-vault'], ['Passkey sign-in', '/features/passkeys'], ['Secure sharing', '/features/secure-sharing'], ['Watchtower', '/features/watchtower']] },
    { label: 'Solutions', links: [['For business', '/?mode=business'], ['For personal', '/?mode=personal'], ['Emergency access', '/features/emergency-access'], ['Device controls', '/features/device-security']] },
    { label: 'Resources', links: [['Documentation', '/docs'], ['Getting started', '/docs/create-account-and-first-vault'], ['Security architecture', '/docs/technical-whitepaper-code-verified']] },
    { label: 'ZeroKey', links: [['Plans and pricing', `/pricing?mode=${mode}#pricing`], ['Talk to sales', '/sales'], ['Contact us', '/contact']] },
    { label: 'Your account', links: [['Sign in', '/login'], ['Create an account', '/signup'], ['Privacy', '/privacy'], ['Terms', '/terms']] },
  ];
  return (
    <footer className="zk-m-footer">
      <div className="zk-m-container">
        <div className="zk-footer-heading"><Link to="/" aria-label="ZeroKey home"><BrandLogo textClassName="zk-footer-word" iconClassName="zk-footer-mark" /></Link><span><Globe size={16} /> English</span></div>
        <div className="zk-footer-top">
          <div className="zk-footer-intro"><p>A private place for the things that open your world.</p><Link className="zk-footer-security" to="/features/security-overview">Our approach to privacy <ArrowRight size={16} /></Link></div>
          {groups.map(group => <div className="zk-footer-group" key={group.label}>
            <div className="zk-footer-desktop-group"><h3>{group.label}</h3><ul>{group.links.map(([label, path]) => <li key={label}><Link to={path}>{label}</Link></li>)}</ul></div>
            <details className="zk-footer-mobile-group"><summary>{group.label}<ChevronDown size={18} /></summary><ul>{group.links.map(([label, path]) => <li key={label}><Link to={path}>{label}</Link></li>)}</ul></details>
          </div>)}
        </div>
        <div className="zk-footer-bottom"><span>© {new Date().getFullYear()} ZeroKey. All rights reserved.</span><a href="#landing-title">Back to top <ArrowDown className="zk-arrow-up" size={14} /></a></div>
      </div>
    </footer>
  );
}
