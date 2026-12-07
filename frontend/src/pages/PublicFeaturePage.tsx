import { useEffect } from 'react';
import { useParams, Link, Navigate } from 'react-router-dom';
import {
  ShieldCheck,
  Zap,
  Lock,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  Check,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { resolveFeatureSlugToDocsPath } from '@/lib/featureDocsRouting';
import Footer from '@/sections/Footer';

interface FeatureDetail {
  slug: string;
  badge: string;
  title: string;
  subtitle: string;
  description: string;
  highlights: string[];
  specs: { title: string; desc: string }[];
}

const FEATURE_DATA: Record<string, FeatureDetail> = {
  autofill: {
    slug: 'autofill',
    badge: 'SMART AUTOFILL ENGINE',
    title: 'Instant Zero-Knowledge Autofill across Web & Apps',
    subtitle: 'Fill logins, credit cards, passkeys, and 2FA codes in one tap without compromising encryption.',
    description: 'ZeroKey’s intelligent autofill detects login forms instantly, automatically matching credentials to registered domain hashes while defending against iframe phishing and clickjacking attacks.',
    highlights: [
      'Automatic domain matching with anti-phishing origin verification',
      'One-tap autofill for passkeys, passwords, credit cards, and addresses',
      'Supports Chrome, Firefox, Safari, Edge, iOS, and Android',
      'Integrated TOTP 2FA code generator and auto-copy',
    ],
    specs: [
      { title: 'Zero-Knowledge Matching', desc: 'Domain verification happens client-side; plaintext passwords never leave memory.' },
      { title: 'Context-Aware Forms', desc: 'Intelligently distinguishes multi-step auth forms, MFA inputs, and checkout fields.' },
      { title: 'Biometric Integration', desc: 'Unlock autofill with Touch ID, Face ID, or Windows Hello in under 0.2 seconds.' },
    ],
  },
  'dark-web-monitoring': {
    slug: 'dark-web-monitoring',
    badge: 'WATCHTOWER THREAT INTEL',
    title: 'Continuous Dark Web Monitoring & Breach Detection',
    subtitle: 'Breach checks across stolen credential datasets with risk alerts.',
    description: 'Protect your identity and business assets before hackers exploit leaked credentials. ZeroKey constantly cross-references dark web dumps against your encrypted email identities.',
    highlights: [
      'Real-time automated alerts for exposed passwords and email breaches',
      'K-Anonymity privacy model ensures your email hash is never leaked',
      'One-click credential rotation for vulnerable accounts',
      'Corporate domain breach monitoring for IT security teams',
    ],
    specs: [
      { title: 'K-Anonymity Matching', desc: 'Queries breach databases using truncated SHA-256 prefixes for 100% query privacy.' },
      { title: 'Breach Severity Scoring', desc: 'Ranks compromised items based on exposure date, password reuse, and asset risk.' },
      { title: 'Automated Remediation', desc: 'Direct link to password generator and vault updater upon leak detection.' },
    ],
  },
  'secure-sharing': {
    slug: 'secure-sharing',
    badge: 'ENCRYPTED SECRET SHARING',
    title: 'Granular & Time-Limited Password Sharing',
    subtitle: 'Share sensitive credentials, notes, and API keys with team members or contractors securely.',
    description: 'Stop sending plain-text passwords over Slack, Email, or WhatsApp. ZeroKey generates end-to-end encrypted single-use or time-bound access links.',
    highlights: [
      'Self-destructing access links with configurable expiration (1 hr to 7 days)',
      'Passphrase-protected secret links with maximum view counts',
      'Revoke access instantly anytime before link expiration',
      'Role-based vault sharing for family members and business teams',
    ],
    specs: [
      { title: 'E2E Link Crypto', desc: 'Decryption keys reside in URL fragments (#) and are never sent to our servers.' },
      { title: 'Audit Trail', desc: 'Track when shared links were viewed, by which IP, and when they expired.' },
      { title: 'Zero-Trust Controls', desc: 'Recipient does not need a ZeroKey account to view self-destructing links.' },
    ],
  },
  'travel-mode': {
    slug: 'travel-mode',
    badge: 'VAULT VISIBILITY',
    title: 'Travel Mode',
    subtitle: 'Choose which items appear in the web vault on this browser.',
    description: 'Use a preset or select individual items to hide from your vault view while Travel Mode is active.',
    highlights: [
      'Select specific items to hide locally',
      'Preview the items affected by a preset',
      'Review your selection before applying it',
      'Restore the full vault view by turning off Travel Mode',
    ],
    specs: [
      { title: 'Browser Preference', desc: 'The browser remembers your Travel Mode choice.' },
      { title: 'Vault View', desc: 'Selected records are filtered from the vault view on this browser.' },
      { title: 'Item Selection', desc: 'Choose a preset or customize the selection item by item.' },
    ],
  },
  'zero-knowledge-encryption': {
    slug: 'zero-knowledge-encryption',
    badge: 'ARGON2ID + AES-256-GCM',
    title: 'Battle-Tested Zero-Knowledge Security Model',
    subtitle: 'Your data is encrypted and decrypted locally. Only you hold the key to your digital vault.',
    description: 'ZeroKey uses state-of-the-art cryptographic primitives. Master passphrases never touch server disks or network traffic in unencrypted form.',
    highlights: [
      'Argon2id key derivation algorithm (memory-hard against GPU/ASIC attacks)',
      'AES-256-GCM authenticated encryption for all vault payloads',
      'HKDF key derivation for domain-separated subkeys',
      'Open-architecture technical whitepaper with code-verified proofs',
    ],
    specs: [
      { title: 'Argon2id Parameters', desc: 'Configured with high memory cost and parallelization to prevent brute forcing.' },
      { title: 'Client-Side Crypto', desc: '100% of encryption/decryption routines execute inside local WebAssembly runtime.' },
      { title: 'Zero Plaintext Logs', desc: 'Server logs store only ciphertext metadata and verifier hashes.' },
    ],
  },
  passkeys: {
    slug: 'passkeys',
    badge: 'FIDO2 & WEBAUTHN',
    title: 'Phishing-Resistant Passkeys & Passwordless Auth',
    subtitle: 'Sign in to Google, Apple, Microsoft, and 100+ services using biometrics and hardware keys.',
    description: 'Passkeys replace traditional passwords with cryptographic public/private key pairs, rendering credential theft and phishing attacks completely impossible.',
    highlights: [
      'Sync passkeys securely across all your desktop and mobile browsers',
      'Unlock with Touch ID, Face ID, Windows Hello, or YubiKey',
      'Full WebAuthn standard compliance for seamless platform compatibility',
      'Share passkeys safely with trusted family or team members',
    ],
    specs: [
      { title: 'Phishing-Resistant', desc: 'Cryptographically bound to website domain origins; immune to fake login pages.' },
      { title: 'Zero Password Storage', desc: 'No password exists to be guessed, leaked, or intercepted on network.' },
      { title: 'Cross-Platform Sync', desc: 'Passkeys created on Mac are instantly available on Windows & mobile vault.' },
    ],
  },
  'password-generator': {
    slug: 'password-generator',
    badge: 'ENTROPY GENERATOR ENGINE',
    title: 'Cryptographically Secure Password & Passphrase Generator',
    subtitle: 'Generate random passwords and multi-word passphrases in your browser.',
    description: 'Generate high-entropy random strings, readable multi-word passphrases, and custom character set credentials tailored to specific website security requirements.',
    highlights: [
      'Web Crypto API cryptographically secure random number generation (CSPRNG)',
      'Customizable length (8-128 characters), digits, symbols, and uppercase rules',
      'Multi-word passphrases with configurable word counts',
      'Password-strength feedback as you adjust the generator',
    ],
    specs: [
      { title: 'CSPRNG Randomness', desc: 'Uses OS-level entropy pool instead of deterministic Math.random().' },
      { title: 'Avoid Ambiguous', desc: 'Option to exclude visually similar characters (1, l, I, 0, O) for easy typing.' },
      { title: 'Vault Integration', desc: 'Directly saves generated credentials into vault records without manual copy-paste.' },
    ],
  },
};

export default function PublicFeaturePage() {
  const { slug = 'autofill' } = useParams();
  const normalizedSlug = slug.toLowerCase();

  const feature = Object.hasOwn(FEATURE_DATA, normalizedSlug) ? FEATURE_DATA[normalizedSlug] : undefined;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [slug]);

  if (!feature) return <Navigate to={resolveFeatureSlugToDocsPath(normalizedSlug)} replace />;

  return (
    <div className="min-h-screen bg-[#F5F5F5] font-sans flex flex-col pt-16 lg:pt-20">

      {/* Landing Page Hero Style */}
      <section className="bg-[#1A1A1A] text-white pt-24 sm:pt-28 pb-20">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6 text-center flex flex-col items-center">

          {/* Badge */}
          <div className="inline-flex items-center gap-2 bg-[#292929] border border-white/10 rounded-full px-5 py-2 mb-6 text-xs font-bold uppercase tracking-wider text-blue-400">
            <Sparkles className="w-3.5 h-3.5" />
            {feature.badge}
          </div>

          {/* Heading */}
          <h1 className="text-4xl sm:text-6xl font-light tracking-tight mb-6 max-w-4xl mx-auto leading-tight text-white">
            {feature.title}
          </h1>

          {/* Subtitle */}
          <p className="text-lg sm:text-xl font-light text-white/80 max-w-2xl mx-auto mb-10 leading-relaxed">
            {feature.subtitle}
          </p>

          {/* CTAs */}
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <Link to="/signup">
              <Button className="bg-[#145FE4] hover:bg-blue-700 text-white rounded-full px-8 py-3.5 font-bold text-sm shadow-md transition-transform hover:scale-[1.02]">
                Get Started Free <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </Link>
            <Link to="/sales">
              <Button variant="outline" className="border border-white/20 bg-transparent hover:bg-white/10 text-white hover:text-white rounded-full px-7 py-3.5 font-semibold text-sm transition-colors">
                Talk to sales
              </Button>
            </Link>
          </div>

        </div>
      </section>

      {/* Feature Main Content & Highlights (Matching Landing Page Section Style) */}
      <section className="bg-[#F8FAFC] py-20 border-b border-gray-200">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">

          {/* Left Column: Description & Checkmarks */}
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[#145FE4] uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" /> Feature Overview
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900 leading-tight">
              Designed for uncompromised privacy and zero friction
            </h2>
            <p className="text-gray-600 text-base leading-relaxed">
              {feature.description}
            </p>

            <div className="space-y-3 pt-2">
              {feature.highlights.map((item, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-blue-100 text-[#145FE4] flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                  <span className="text-sm font-semibold text-gray-800">{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Clean White Specs Card */}
          <div className="bg-white rounded-3xl p-8 border border-gray-200 shadow-xl space-y-6">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-rose-400" />
                <div className="w-3 h-3 rounded-full bg-amber-400" />
                <div className="w-3 h-3 rounded-full bg-emerald-400" />
              </div>
              <span className="text-xs font-mono text-gray-400 uppercase">zerokey://{feature.slug}</span>
            </div>

            <div className="space-y-4">
              {feature.specs.map((spec, i) => (
                <div key={i} className="p-4 rounded-2xl bg-gray-50 border border-gray-200/80 space-y-1">
                  <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#145FE4]" />
                    {spec.title}
                  </h3>
                  <p className="text-xs text-gray-600 leading-relaxed pl-6">
                    {spec.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>

        </div>
      </section>

      {/* Security & Architecture Specs Grid */}
      <section className="bg-white py-20">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6">
          <div className="text-center space-y-3 mb-16">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900">
              Built with Zero-Knowledge Core
            </h2>
            <p className="text-gray-600 text-base max-w-xl mx-auto">
              Security guarantees verified at every layer of computational and storage design.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="p-8 rounded-2xl bg-slate-50 border border-gray-200 space-y-4 hover:border-blue-300 transition-all shadow-sm">
              <div className="w-12 h-12 rounded-xl bg-blue-100 text-[#145FE4] flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-gray-900">Client-Side Decryption</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Vault data is decrypted strictly within client memory. Our API servers only persist encrypted ciphertexts.
              </p>
            </div>

            <div className="p-8 rounded-2xl bg-slate-50 border border-gray-200 space-y-4 hover:border-blue-300 transition-all shadow-sm">
              <div className="w-12 h-12 rounded-xl bg-purple-100 text-purple-600 flex items-center justify-center">
                <Zap className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-gray-900">Argon2id Derivation</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Protects master passphrases against specialized GPU and ASIC offline dictionary cracking hardware.
              </p>
            </div>

            <div className="p-8 rounded-2xl bg-slate-50 border border-gray-200 space-y-4 hover:border-blue-300 transition-all shadow-sm">
              <div className="w-12 h-12 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-gray-900">SOC 2 & ISO-Aligned Controls</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Designed for strict corporate regulatory compliance, role-based access rules, and automated audit logging.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA Banner (Matching Landing Page CTA Section) */}
      <section className="bg-[#1A1A1A] text-white py-20 text-center">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6 space-y-6">
          <h2 className="text-3xl sm:text-5xl font-light tracking-tight text-white max-w-3xl mx-auto leading-tight">
            Ready to secure your credentials with ZeroKey?
          </h2>
          <p className="text-lg font-light text-white/80 max-w-xl mx-auto">
            Get started in 60 seconds with unlimited vault items and multi-device sync.
          </p>
          <div className="pt-2 flex justify-center gap-4">
            <Link to="/signup">
              <Button className="bg-[#145FE4] hover:bg-blue-700 text-white rounded-full px-8 py-3.5 font-bold text-sm shadow-md">
                Get started free
              </Button>
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
