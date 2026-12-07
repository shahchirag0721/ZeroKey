import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  CheckCircle2,
  Fingerprint,
  HeartHandshake,
  KeyRound,
  Lock,
  Share2,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';

interface WhyZeroKeySectionProps {
  mode?: 'business' | 'personal';
}

type Pillar = {
  icon: LucideIcon;
  title: string;
  description: string;
  stat: string;
  progress: string;
  accent: string;
};

const content = {
  business: {
    eyebrow: 'WHY ZEROKEY FOR BUSINESS',
    title: 'Enterprise security that employees can actually use.',
    description:
      'Built for security teams, designed for everyday work. ZeroKey keeps company passwords, API keys, sessions, and shared vaults protected without slowing the organization down.',
    scoreLabel: 'Password risk exposure',
    score: '679',
    scoreNote: 'Moderate risk',
    flowTitle: 'Access lifecycle',
    flowSteps: ['Request', 'Approve', 'Remove'],
    pillars: [
      {
        icon: Lock,
        title: 'Zero-knowledge security',
        description:
          'Master passwords and vault secrets are encrypted client-side using Argon2id and AES-256 before reaching ZeroKey servers.',
        stat: 'AES-256',
        progress: '92%',
        accent: 'bg-[#145FE4]',
      },
      {
        icon: Fingerprint,
        title: 'Passkeys and passwordless',
        description:
          'Phishing-resistant WebAuthn passkeys with Touch ID, Face ID, platform authenticators, and hardware keys.',
        stat: 'FIDO2',
        progress: '84%',
        accent: 'bg-emerald-500',
      },
      {
        icon: ShieldCheck,
        title: 'Watchtower vulnerability audit',
        description:
          'Continuous monitoring for weak, reused, and breached employee credentials across business vaults.',
        stat: '24/7',
        progress: '76%',
        accent: 'bg-amber-500',
      },
      {
        icon: Share2,
        title: 'Granular secure sharing',
        description:
          'Share credentials, API keys, and notes with coworkers, contractors, or partners using controlled access rules.',
        stat: 'RBAC',
        progress: '88%',
        accent: 'bg-sky-500',
      },
    ],
  },
  personal: {
    eyebrow: 'WHY ZEROKEY FOR PERSONAL & FAMILIES',
    title: 'A calmer way to protect your digital life.',
    description:
      'ZeroKey keeps your personal passwords, credit cards, notes, and family vaults encrypted, organized, and available on every device.',
    scoreLabel: 'Personal vault health',
    score: '92%',
    scoreNote: 'Protected',
    flowTitle: 'Everyday login flow',
    flowSteps: ['Unlock', 'Autofill', 'Lock'],
    pillars: [
      {
        icon: KeyRound,
        title: 'One master passphrase',
        description:
          'Remember one strong passphrase while ZeroKey securely stores and fills the rest of your accounts.',
        stat: '1 key',
        progress: '90%',
        accent: 'bg-[#145FE4]',
      },
      {
        icon: Zap,
        title: '1-click automatic autofill',
        description:
          'Autofill logins, credit cards, and addresses on iOS, Android, Chrome, Safari, and Firefox.',
        stat: '1 tap',
        progress: '86%',
        accent: 'bg-emerald-500',
      },
      {
        icon: Users,
        title: 'Safe family vault sharing',
        description:
          'Share Wi-Fi passwords, streaming accounts, and household logins with up to 6 family members.',
        stat: '6 users',
        progress: '78%',
        accent: 'bg-amber-500',
      },
      {
        icon: HeartHandshake,
        title: 'Emergency access',
        description:
          'Designate trusted people so essential accounts and files are not lost when your family needs them.',
        stat: 'Trusted',
        progress: '82%',
        accent: 'bg-sky-500',
      },
    ],
  },
} satisfies Record<'business' | 'personal', {
  eyebrow: string;
  title: string;
  description: string;
  scoreLabel: string;
  score: string;
  scoreNote: string;
  flowTitle: string;
  flowSteps: string[];
  pillars: Pillar[];
}>;

export default function WhyZeroKeySection({ mode = 'business' }: WhyZeroKeySectionProps) {
  const current = content[mode];

  return (
    <section className="bg-white py-20 px-6 border-b border-gray-200 text-[#1A1A1A]">
      <div className="max-w-[1248px] mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          <div className="lg:col-span-5">
            <p className="text-xs font-bold text-[#145FE4] uppercase tracking-widest mb-4">
              {current.eyebrow}
            </p>
            <h2 className="text-4xl sm:text-5xl font-light tracking-tight text-[#0F172A] leading-tight">
              {current.title}
            </h2>
            <p className="text-base sm:text-lg text-gray-600 mt-5 font-normal leading-relaxed">
              {current.description}
            </p>

            <div className="zk-panel-in mt-9 rounded-lg border border-gray-200 bg-[#F8FAFC] p-4 shadow-[0_18px_48px_rgba(15,23,42,0.08)]">
              <div className="rounded-lg border border-gray-200 bg-white p-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">{current.scoreLabel}</p>
                      <p className="text-xs text-gray-500">Live Watchtower snapshot</p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-3xl font-semibold tracking-tight text-[#0F172A]">{current.score}</p>
                    <p className="text-xs font-semibold text-amber-600">{current.scoreNote}</p>
                  </div>
                </div>

                <div className="relative mt-5 grid h-6 grid-cols-[1fr_0.7fr_0.35fr] overflow-hidden rounded-md bg-gray-100">
                  <div className="bg-emerald-500" />
                  <div className="bg-[#F2C94C]" />
                  <div className="bg-[#FF5A2F]" />
                  <span className="zk-meter-sweep absolute left-[55%] top-1/2 h-8 w-8 -translate-y-1/2 rounded-full border-4 border-white bg-white/60 shadow-[0_6px_18px_rgba(15,23,42,0.2)]" />
                </div>
                <div className="mt-3 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  <span>Strong</span>
                  <span>Needs review</span>
                  <span>Critical</span>
                </div>
              </div>

              <div className="mt-4 rounded-lg border border-gray-200 bg-white p-5">
                <div className="mb-5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-[#0F172A]">{current.flowTitle}</p>
                    <p className="text-xs text-gray-500">Client-side encrypted from start to finish</p>
                  </div>
                  <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  {current.flowSteps.map((step, index) => (
                    <div key={step} className="rounded-lg border border-gray-200 bg-[#F8FAFC] p-3 text-center transition-transform duration-300 hover:-translate-y-1">
                      <div className="mx-auto mb-2 flex h-8 w-8 items-center justify-center rounded-md bg-white text-[#145FE4] shadow-sm">
                        {index === 0 ? (
                          <KeyRound className="h-4 w-4" />
                        ) : index === 1 ? (
                          <ShieldCheck className="h-4 w-4" />
                        ) : (
                          <Lock className="h-4 w-4" />
                        )}
                      </div>
                      <p className="text-xs font-bold text-[#0F172A]">{step}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
            {current.pillars.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <article
                  key={pillar.title}
                  className="zk-panel-in rounded-lg border border-gray-200 bg-[#F8FAFC] p-6 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-md"
                >
                  <div className="mb-6 flex items-start justify-between gap-4">
                    <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-white text-[#145FE4] shadow-sm">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-md border border-gray-200 bg-white px-2.5 py-1 text-xs font-bold text-[#0F172A]">
                      {pillar.stat}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-[#0F172A]">{pillar.title}</h3>
                  <p className="mt-3 text-sm font-normal leading-relaxed text-gray-600">{pillar.description}</p>
                  <div className="mt-6 h-2 overflow-hidden rounded-full bg-white">
                    <div className={`h-full rounded-full ${pillar.accent}`} style={{ width: pillar.progress }} />
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
