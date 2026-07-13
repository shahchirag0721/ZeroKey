import { Link } from 'react-router-dom';
import { Shield, Lock, Key, Fingerprint } from 'lucide-react';
import AuthInfoCarousel, { type AuthInfoSlide } from '@/components/AuthInfoCarousel';
import BrandLogo from '@/components/BrandLogo';

type AuthVisualPanelProps = {
  variant?: 'login' | 'signup';
  slides: AuthInfoSlide[];
};

export default function AuthVisualPanel({
  variant = 'login',
  slides,
}: AuthVisualPanelProps) {
  const isSignup = variant === 'signup';

  const shieldGradient = isSignup
    ? 'from-cyan-400 via-blue-500 to-purple-500'
    : 'from-cyan-400 via-blue-500 to-blue-600';

  return (
    <section className="p-6 lg:p-8 xl:p-10 flex flex-col justify-center bg-gradient-to-br from-[#08152c] via-[#0b1530] to-[#120b2c] border-b lg:border-b-0 lg:border-r border-white/10 overflow-hidden">

      {/* === 1. Logo === */}
      <div className="mb-6">
        <Link to="/" className="inline-flex">
          <BrandLogo
            size="lg"
            textClassName="text-[30px] leading-none font-semibold text-white bg-none bg-clip-border"
            iconClassName="shadow-[0_16px_34px_rgba(56,189,248,0.32)] border-white/20"
          />
        </Link>
      </div>

      {/* === 2. Visual Showcase (contained) === */}
      <div className="relative w-full rounded-2xl border border-white/[0.07] bg-white/[0.02] overflow-hidden mb-6" style={{ height: 220 }}>

        {/* Dot grid background */}
        <svg className="absolute inset-0 w-full h-full auth-grid-fade pointer-events-none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="auth-dots" x="0" y="0" width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="0.8" fill="rgba(148,218,255,0.07)" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#auth-dots)" />
        </svg>

        {/* Orbs (contained inside) */}
        <div className="absolute w-[160px] h-[160px] rounded-full bg-gradient-to-br from-cyan-500/15 to-blue-500/10 blur-3xl pointer-events-none" style={{ left: '10%', top: '10%' }} />
        <div className="absolute w-[120px] h-[120px] rounded-full bg-gradient-to-br from-blue-500/12 to-indigo-500/8 blur-3xl pointer-events-none" style={{ right: '10%', bottom: '10%' }} />

        {/* Center rings + shield */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          {/* Outer ring */}
          <div className="absolute w-[160px] h-[160px] rounded-full border border-cyan-400/15" />
          {/* Inner ring */}
          <div className="absolute w-[120px] h-[120px] rounded-full border border-white/[0.06]" />
          {/* Dashed ring */}
          <div className="absolute w-[190px] h-[190px] rounded-full border border-dashed border-white/[0.04]" />
          {/* Shield */}
          <div className={`w-16 h-16 rounded-2xl bg-gradient-to-br ${shieldGradient} flex items-center justify-center shadow-2xl shadow-cyan-500/25`}>
            <Shield className="w-8 h-8 text-white drop-shadow-lg" />
          </div>
        </div>

        {/* Corner floating icons */}
        <div className="absolute top-4 left-4 p-2 rounded-lg bg-white/[0.04] border border-white/[0.08]">
          <Lock className="w-4 h-4 text-cyan-300/50" />
        </div>
        <div className="absolute top-4 right-4 p-2 rounded-lg bg-white/[0.04] border border-white/[0.08]">
          <Key className="w-4 h-4 text-blue-300/50" />
        </div>
        <div className="absolute bottom-4 left-4 p-2 rounded-lg bg-white/[0.04] border border-white/[0.08]">
          <Fingerprint className="w-4 h-4 text-purple-300/50" />
        </div>
        <div className="absolute bottom-4 right-4 p-2 rounded-lg bg-white/[0.04] border border-white/[0.08]">
          <Shield className="w-4 h-4 text-teal-300/50" />
        </div>
      </div>

      {/* === 3. Carousel (clean text area below the visual) === */}
      <AuthInfoCarousel slides={slides} />

      {/* === 4. Trust badges === */}
      <div className="mt-6 flex items-center gap-3 flex-wrap">
        {[
          { icon: Shield, label: 'Zero-Knowledge' },
          { icon: Lock, label: 'AES-256' },
          { icon: Fingerprint, label: 'Argon2id' },
        ].map((badge) => (
          <div
            key={badge.label}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] text-[11px] text-cyan-300/70 font-medium"
          >
            <badge.icon className="w-3 h-3" />
            {badge.label}
          </div>
        ))}
      </div>
    </section>
  );
}
