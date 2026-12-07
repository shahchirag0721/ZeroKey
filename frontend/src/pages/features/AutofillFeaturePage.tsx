import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Zap,
  ArrowRight,
  Sparkles,
  Check,
  KeyRound,
  Eye,
  EyeOff,
  Smartphone,
  Globe,
  CreditCard,
  Key,
  ChevronDown,
  Monitor,
  Chrome,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import Footer from '@/sections/Footer';

export default function AutofillFeaturePage() {
  const [activeDemoTab, setActiveDemoTab] = useState<'login' | 'passkey' | 'card' | 'totp'>('login');
  const [demoState, setDemoState] = useState<'idle' | 'filling' | 'filled'>('idle');
  const [showPassword, setShowPassword] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const triggerAutofillDemo = () => {
    setDemoState('filling');
    setTimeout(() => {
      setDemoState('filled');
    }, 500);
  };

  const resetDemo = (tab: 'login' | 'passkey' | 'card' | 'totp') => {
    setActiveDemoTab(tab);
    setDemoState('idle');
  };

  const faqs = [
    {
      q: 'How does ZeroKey Autofill protect against phishing websites?',
      a: 'ZeroKey verifies the exact HTTPS domain origin and SSL certificate hash before offering credentials. If a phishing site clones a login page on a fake domain (e.g. google-secure-login.com instead of accounts.google.com), ZeroKey will refuse to offer or fill your vault passwords.',
    },
    {
      q: 'Can malicious third-party scripts on a web page steal autofilled passwords?',
      a: 'No. ZeroKey uses isolated extension content scripts and native mobile autofill frameworks. Credentials are injected directly into targeted input nodes only after explicit user interaction, preventing hidden iframe scraping and rogue DOM inspection.',
    },
    {
      q: 'Does ZeroKey Autofill support 2FA / TOTP codes?',
      a: 'Yes! ZeroKey built-in authenticator automatically generates 6-digit TOTP codes for your accounts. When you autofill a login, ZeroKey automatically copies your 2FA code to the clipboard so you can paste it instantly on the next step.',
    },
    {
      q: 'How does biometric unlock work with Autofill?',
      a: 'You can secure your autofill trigger with Touch ID, Face ID, Windows Hello, or YubiKey biometrics. Even if your computer is unlocked, autofill requires a quick biometric check before releasing decrypted vault data.',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F5F5F5] font-sans flex flex-col pt-16 lg:pt-20">

      {/* 1. Hero Section */}
      <section className="bg-[#1A1A1A] text-white pt-24 sm:pt-28 pb-20">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6 text-center flex flex-col items-center">

          {/* Feature Badge */}
          <div className="inline-flex items-center gap-2 bg-[#292929] border border-white/10 rounded-full px-5 py-2 mb-6 text-xs font-bold uppercase tracking-wider text-blue-400">
            <Zap className="w-3.5 h-3.5 fill-current" />
            ZEROKEY SMART AUTOFILL v3.4
          </div>

          {/* Main Title */}
          <h1 className="text-4xl sm:text-6xl font-light tracking-tight mb-6 max-w-4xl mx-auto leading-tight text-white">
            Instant 1-Click Zero-Knowledge Autofill across Web, Mobile & Apps
          </h1>

          {/* Subtitle */}
          <p className="text-lg sm:text-xl font-light text-white/80 max-w-2xl mx-auto mb-10 leading-relaxed">
            Fill passwords, passkeys, credit cards, billing addresses, and 2FA TOTP codes in milliseconds across Chrome, Firefox, Safari, Edge, iOS, and Android.
          </p>

          {/* CTAs */}
          <div className="flex flex-col sm:flex-row items-center gap-4">
            <Link to="/signup">
              <Button className="bg-[#145FE4] hover:bg-blue-700 text-white rounded-full px-8 py-3.5 font-bold text-sm shadow-md transition-transform hover:scale-[1.02]">
                Get Started Free <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </Link>
            <Link to="/docs">
              <Button variant="outline" className="border border-white/20 bg-transparent hover:bg-white/10 text-white hover:text-white rounded-full px-7 py-3.5 font-semibold text-sm transition-colors">
                Read Security Whitepaper
              </Button>
            </Link>
          </div>

          {/* Platform Badges */}
          <div className="mt-12 flex flex-wrap justify-center items-center gap-6 text-xs font-medium text-white/60">
            <span className="flex items-center gap-1.5"><Chrome className="w-4 h-4 text-blue-400" /> Chrome Extension</span>
            <span className="flex items-center gap-1.5"><Globe className="w-4 h-4 text-amber-400" /> Firefox & Safari</span>
            <span className="flex items-center gap-1.5"><Monitor className="w-4 h-4 text-cyan-400" /> Windows & Mac Desktop</span>
            <span className="flex items-center gap-1.5"><Smartphone className="w-4 h-4 text-emerald-400" /> iOS & Android Native</span>
          </div>

        </div>
      </section>

      {/* 2. Key Capabilities Grid (4 Feature Pillars) */}
      <section className="bg-white py-16 border-b border-gray-200">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">

            <div className="p-6 rounded-2xl bg-[#F8FAFC] border border-gray-200 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-blue-100 text-[#145FE4] flex items-center justify-center font-bold">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-gray-900">Anti-Phishing Origin Check</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Strict SSL origin verification blocks fake phishing domains from stealing your vault credentials.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-[#F8FAFC] border border-gray-200 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-600 flex items-center justify-center font-bold">
                <Key className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-gray-900">Passkeys & WebAuthn</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                1-tap biometric passwordless sign-in with Touch ID, Face ID, Windows Hello, and hardware keys.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-[#F8FAFC] border border-gray-200 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center font-bold">
                <Zap className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-gray-900">TOTP 2FA Auto-Copy</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Generates and auto-copies 6-digit authenticator codes directly to your clipboard upon autofilling.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-[#F8FAFC] border border-gray-200 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center font-bold">
                <CreditCard className="w-5 h-5" />
              </div>
              <h3 className="text-base font-bold text-gray-900">Cards & Addresses</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Encrypts credit cards and checkout forms for secure 1-click e-commerce payments.
              </p>
            </div>

          </div>
        </div>
      </section>

      {/* 3. Interactive Live Simulator & Feature Overview */}
      <section className="bg-[#F8FAFC] py-20 border-b border-gray-200">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">

          {/* Left Column: Feature Highlights */}
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-[#145FE4] uppercase tracking-wider">
              <Sparkles className="w-4 h-4" /> Live Interactive Demo
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900 leading-tight">
              Test ZeroKey Autofill right in your browser
            </h2>
            <p className="text-gray-600 text-base leading-relaxed">
              Select an autofill type below and click **Autofill Now** to test ZeroKey’s instant zero-knowledge form matching engine in action.
            </p>

            {/* Tab Selector */}
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                onClick={() => resetDemo('login')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                  activeDemoTab === 'login' ? 'bg-[#145FE4] text-white shadow-md' : 'bg-gray-200/80 text-gray-700 hover:bg-gray-300'
                }`}
              >
                🔑 Passwords
              </button>
              <button
                onClick={() => resetDemo('passkey')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                  activeDemoTab === 'passkey' ? 'bg-[#145FE4] text-white shadow-md' : 'bg-gray-200/80 text-gray-700 hover:bg-gray-300'
                }`}
              >
                🛡️ Passkey
              </button>
              <button
                onClick={() => resetDemo('card')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                  activeDemoTab === 'card' ? 'bg-[#145FE4] text-white shadow-md' : 'bg-gray-200/80 text-gray-700 hover:bg-gray-300'
                }`}
              >
                💳 Credit Card
              </button>
              <button
                onClick={() => resetDemo('totp')}
                className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
                  activeDemoTab === 'totp' ? 'bg-[#145FE4] text-white shadow-md' : 'bg-gray-200/80 text-gray-700 hover:bg-gray-300'
                }`}
              >
                ⚡ 2FA Code
              </button>
            </div>

            <div className="space-y-3 pt-2">
              {[
                'Instant domain matching with zero server-side plaintext exposure',
                'Cryptographically isolated extension content scripts prevent DOM theft',
                'Seamless biometric confirmation prompt before vault release',
              ].map((item, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="w-5 h-5 rounded-full bg-blue-100 text-[#145FE4] flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </div>
                  <span className="text-sm font-semibold text-gray-800">{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Interactive Mock Form Container */}
          <div className="bg-white rounded-3xl p-8 border border-gray-200 shadow-xl space-y-6">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-full bg-rose-400" />
                <div className="w-3 h-3 rounded-full bg-amber-400" />
                <div className="w-3 h-3 rounded-full bg-emerald-400" />
              </div>
              <span className="text-xs font-mono text-gray-500 uppercase flex items-center gap-1">
                <Globe className="w-3 h-3 text-emerald-600" /> https://accounts.zerokey.io
              </span>
            </div>

            {/* LOGIN DEMO TAB */}
            {activeDemoTab === 'login' && (
              <div className="space-y-4 pt-1">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Email / Account</label>
                  <input
                    type="text"
                    readOnly
                    value={demoState === 'filled' ? 'sarah.connor@zerokey.io' : demoState === 'filling' ? 'Filling email...' : ''}
                    placeholder="Enter email..."
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-medium bg-gray-50 text-gray-900 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      readOnly
                      value={demoState === 'filled' ? 'zk_live_9f83K#m$901A' : demoState === 'filling' ? '••••••••••••••••' : ''}
                      placeholder="Enter password..."
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-medium bg-gray-50 text-gray-900 focus:outline-none pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-800"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* ZeroKey Smart Autofill Overlay Banner */}
                <div className="p-4 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-[#145FE4] text-white flex items-center justify-center font-bold">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-gray-900">ZeroKey Vault Matched</div>
                      <div className="text-[11px] text-gray-600">accounts.zerokey.io (AES-256)</div>
                    </div>
                  </div>
                  <Button
                    onClick={triggerAutofillDemo}
                    disabled={demoState === 'filling'}
                    className="bg-[#145FE4] hover:bg-blue-700 text-white rounded-lg text-xs font-bold px-4 py-2"
                  >
                    {demoState === 'filled' ? 'Autofilled ✓' : demoState === 'filling' ? 'Filling...' : 'Autofill Now'}
                  </Button>
                </div>
              </div>
            )}

            {/* PASSKEY DEMO TAB */}
            {activeDemoTab === 'passkey' && (
              <div className="space-y-4 pt-1">
                <div className="p-6 rounded-2xl bg-indigo-50 border border-indigo-200 text-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-indigo-600 text-white flex items-center justify-center mx-auto shadow-md">
                    <Key className="w-6 h-6" />
                  </div>
                  <h4 className="text-sm font-bold text-gray-900">Sign in with Passkey</h4>
                  <p className="text-xs text-gray-600 max-w-xs mx-auto">
                    {demoState === 'filled' ? 'Biometric Touch ID Verified! Public Key Authenticated.' : 'Click below to simulate biometric passkey verification.'}
                  </p>
                  <Button
                    onClick={triggerAutofillDemo}
                    disabled={demoState === 'filling'}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-full text-xs font-bold px-6 py-2.5"
                  >
                    {demoState === 'filled' ? 'Touch ID Authenticated ✓' : demoState === 'filling' ? 'Verifying Touch ID...' : 'Use Touch ID / Passkey'}
                  </Button>
                </div>
              </div>
            )}

            {/* CREDIT CARD DEMO TAB */}
            {activeDemoTab === 'card' && (
              <div className="space-y-4 pt-1">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Card Number</label>
                  <input
                    type="text"
                    readOnly
                    value={demoState === 'filled' ? '4532 •••• •••• 8892' : demoState === 'filling' ? 'Filling card...' : ''}
                    placeholder="4000 0000 0000 0000"
                    className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-mono font-medium bg-gray-50 text-gray-900 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">Expiry</label>
                    <input
                      type="text"
                      readOnly
                      value={demoState === 'filled' ? '09 / 28' : ''}
                      placeholder="MM / YY"
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-medium bg-gray-50 text-gray-900 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">CVC</label>
                    <input
                      type="password"
                      readOnly
                      value={demoState === 'filled' ? '892' : ''}
                      placeholder="CVC"
                      className="w-full px-4 py-2.5 rounded-xl border border-gray-300 text-sm font-medium bg-gray-50 text-gray-900 focus:outline-none"
                    />
                  </div>
                </div>
                <Button
                  onClick={triggerAutofillDemo}
                  disabled={demoState === 'filling'}
                  className="w-full bg-[#145FE4] hover:bg-blue-700 text-white rounded-xl text-xs font-bold py-2.5"
                >
                  {demoState === 'filled' ? 'Card Autofilled ✓' : demoState === 'filling' ? 'Decrypting Card...' : 'Autofill Payment Card'}
                </Button>
              </div>
            )}

            {/* TOTP DEMO TAB */}
            {activeDemoTab === 'totp' && (
              <div className="space-y-4 pt-1">
                <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
                  <div className="text-2xl font-mono font-bold tracking-widest text-emerald-700">
                    {demoState === 'filled' ? '891 042' : '• • •  • • •'}
                  </div>
                  <p className="text-xs text-gray-600">
                    {demoState === 'filled' ? '2FA Code Copied to Clipboard! (Expires in 28s)' : 'Click below to generate 6-digit TOTP code.'}
                  </p>
                  <Button
                    onClick={triggerAutofillDemo}
                    disabled={demoState === 'filling'}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-full text-xs font-bold px-6 py-2.5"
                  >
                    {demoState === 'filled' ? '2FA Code Copied ✓' : demoState === 'filling' ? 'Generating Code...' : 'Generate & Copy 2FA Code'}
                  </Button>
                </div>
              </div>
            )}

          </div>

        </div>
      </section>

      {/* 4. Step-by-Step Architecture Flow */}
      <section className="bg-white py-20 border-b border-gray-200">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6">
          <div className="text-center space-y-3 mb-16">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900">
              How Zero-Knowledge Autofill Works in 3 Steps
            </h2>
            <p className="text-gray-600 text-base max-w-xl mx-auto">
              End-to-end security architecture that executes entirely on your device.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">

            <div className="p-8 rounded-2xl bg-slate-50 border border-gray-200 space-y-4 relative">
              <div className="w-8 h-8 rounded-full bg-[#145FE4] text-white flex items-center justify-center font-bold text-sm">
                1
              </div>
              <h3 className="text-lg font-bold text-gray-900">Domain Fingerprinting</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                ZeroKey extracts the current browser tab SSL origin and verifies it against the SHA-256 domain hash stored in your vault.
              </p>
            </div>

            <div className="p-8 rounded-2xl bg-slate-50 border border-gray-200 space-y-4 relative">
              <div className="w-8 h-8 rounded-full bg-[#145FE4] text-white flex items-center justify-center font-bold text-sm">
                2
              </div>
              <h3 className="text-lg font-bold text-gray-900">In-Memory Decryption</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                WebAssembly uses your local session key to decrypt payload secrets inside isolated memory for under 50 milliseconds.
              </p>
            </div>

            <div className="p-8 rounded-2xl bg-slate-50 border border-gray-200 space-y-4 relative">
              <div className="w-8 h-8 rounded-full bg-[#145FE4] text-white flex items-center justify-center font-bold text-sm">
                3
              </div>
              <h3 className="text-lg font-bold text-gray-900">Direct DOM Injection</h3>
              <p className="text-xs text-gray-600 leading-relaxed">
                Credentials are injected into targeted form inputs directly, bypassing keyloggers and preventing third-party script interception.
              </p>
            </div>

          </div>
        </div>
      </section>

      {/* 5. FAQ Accordion Section */}
      <section className="bg-[#F8FAFC] py-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="text-center space-y-3">
            <h2 className="text-3xl sm:text-4xl font-extrabold text-gray-900">
              Frequently Asked Questions
            </h2>
            <p className="text-gray-600 text-base">
              Everything you need to know about ZeroKey Autofill security.
            </p>
          </div>

          <div className="space-y-4">
            {faqs.map((faq, idx) => (
              <div
                key={idx}
                className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-sm transition-all"
              >
                <button
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full px-6 py-5 flex items-center justify-between text-left text-sm font-bold text-gray-900 hover:text-[#145FE4] transition-colors"
                >
                  <span>{faq.q}</span>
                  <ChevronDown className={`w-4 h-4 text-gray-500 transition-transform ${openFaq === idx ? 'rotate-180 text-[#145FE4]' : ''}`} />
                </button>
                {openFaq === idx && (
                  <div className="px-6 pb-6 pt-1 text-xs text-gray-600 leading-relaxed border-t border-gray-100">
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Bottom CTA Section */}
      <section className="bg-[#1A1A1A] text-white py-20 text-center">
        <div className="max-w-[1248px] mx-auto px-4 sm:px-6 space-y-6">
          <h2 className="text-3xl sm:text-5xl font-light tracking-tight text-white max-w-3xl mx-auto leading-tight">
            Start using 1-Click Zero-Knowledge Autofill
          </h2>
          <p className="text-lg font-light text-white/80 max-w-xl mx-auto">
            Get started in 60 seconds with unlimited vault items, passkeys, and multi-device sync.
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
