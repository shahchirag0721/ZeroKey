import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';

interface CTASectionProps {
  mode?: 'business' | 'personal';
}

const copy = {
  business: {
    eyebrow: 'Bring credential risk into view',
    title: 'Give your team a safer place for shared access.',
    body: 'Start with encrypted vaults, organization controls, device visibility, and audit history—without changing how your team works overnight.',
    primary: 'Talk to sales',
    primaryTo: '/sales',
    secondary: 'View business plans',
    proof: ['Organization controls', 'Shared vaults', 'Audit history'],
  },
  personal: {
    eyebrow: 'Start with the vault you need today',
    title: 'Put your digital life behind one private unlock.',
    body: 'Create an encrypted web vault for passwords, cards, identities, notes, sharing, and account continuity.',
    primary: 'Get ZeroKey free',
    primaryTo: '/signup',
    secondary: 'View personal plans',
    proof: ['Free plan available', 'Passkey sign-in', 'Credential health'],
  },
} as const;

export default function CTASection({ mode = 'business' }: CTASectionProps) {
  const content = copy[mode];

  return (
    <section className="relative overflow-hidden bg-[#08111F] px-6 py-20 text-white sm:py-24">
      <div className="pointer-events-none absolute inset-0 opacity-30 [background-image:linear-gradient(rgba(98,166,255,0.09)_1px,transparent_1px),linear-gradient(90deg,rgba(98,166,255,0.09)_1px,transparent_1px)] [background-size:38px_38px]" />
      <div className="pointer-events-none absolute -right-28 -top-28 h-80 w-80 rounded-full bg-blue-500/20 blur-3xl" />

      <div className="relative mx-auto grid max-w-[1248px] gap-12 lg:grid-cols-[minmax(0,1fr)_440px] lg:items-center">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.2em] text-sky-300">{content.eyebrow}</p>
          <h2 className="mt-5 max-w-[760px] text-4xl font-black leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">
            {content.title}
          </h2>
          <p className="mt-6 max-w-2xl text-base font-medium leading-relaxed text-white/65 sm:text-lg">
            {content.body}
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link
              to={content.primaryTo}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#145FE4] px-7 text-sm font-black text-white shadow-[0_16px_36px_rgba(20,95,228,0.32)] transition-all hover:-translate-y-0.5 hover:bg-[#0F4BB8]"
            >
              {content.primary}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/#pricing"
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-white/20 bg-white/5 px-7 text-sm font-black text-white transition-colors hover:bg-white/10"
            >
              {content.secondary}
            </Link>
          </div>

          <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3">
            {content.proof.map((item) => (
              <span key={item} className="inline-flex items-center gap-2 text-xs font-bold text-white/60">
                <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                {item}
              </span>
            ))}
          </div>
        </div>

        <div className="zk-soft-float rounded-2xl border border-white/12 bg-[#0B1628]/95 p-3 shadow-[0_28px_80px_rgba(0,0,0,0.3)]">
          <div className="rounded-xl border border-white/10 bg-white/[0.035] p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/15 text-sky-300">
                  <KeyRound className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-sm font-black">Protected vault flow</p>
                  <p className="text-xs text-white/45">From unlock to encrypted sync</p>
                </div>
              </div>
              <span className="zk-status-pulse h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </div>

            <div className="mt-5 grid gap-2">
              {[
                [KeyRound, 'Unlock locally', 'Your runtime vault key stays client-side'],
                [LockKeyhole, 'Encrypt sensitive fields', 'AES-256-GCM before sync'],
                [ShieldCheck, 'Store ciphertext', 'Protected records reach the server'],
              ].map(([Icon, title, detail], index) => {
                const StepIcon = Icon as typeof KeyRound;
                return (
                  <div key={title as string} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.045] p-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-[#145FE4]">
                      <StepIcon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">{title as string}</p>
                      <p className="truncate text-xs text-white/45">{detail as string}</p>
                    </div>
                    <span className="ml-auto text-[10px] font-black text-white/30">0{index + 1}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
