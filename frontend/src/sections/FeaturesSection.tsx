import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  Code2,
  CreditCard,
  Fingerprint,
  Key,
  Lock,
  Network,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';

interface FeaturesSectionProps {
  mode?: 'business' | 'personal';
}

type FeatureItem = {
  eyebrow: string;
  icon: LucideIcon;
  title: string;
  description: string;
  linkText: string;
  linkTo: string;
  stat: string;
  statLabel: string;
  accent: string;
};

const businessFeatures: FeatureItem[] = [
  {
    eyebrow: 'Governance',
    icon: ShieldCheck,
    title: 'Zero-knowledge governance for employees and API keys',
    description:
      'Client-side encryption, policy enforcement, and vault controls built for teams that need strong security without extra friction.',
    linkText: 'Explore governance',
    linkTo: '/features/zero-knowledge',
    stat: '48',
    statLabel: 'enforced policies',
    accent: 'text-[#145FE4] bg-blue-50 border-blue-100',
  },
  {
    eyebrow: 'Watchtower',
    icon: ShieldAlert,
    title: 'Breach detection and password health in one view',
    description:
      'Spot weak, reused, or exposed employee credentials before they become incidents, with a clear risk meter your team can read fast.',
    linkText: 'Open Watchtower',
    linkTo: '/features/watchtower',
    stat: '98',
    statLabel: 'security score',
    accent: 'text-emerald-700 bg-emerald-50 border-emerald-100',
  },
  {
    eyebrow: 'Provisioning',
    icon: Network,
    title: 'Automated lifecycle control for SaaS access',
    description:
      'Connect identity workflows, shared vaults, SSO, and offboarding controls so access is granted and removed cleanly.',
    linkText: 'View integrations',
    linkTo: '/features/cross-device-access',
    stat: '120+',
    statLabel: 'protected apps',
    accent: 'text-violet-700 bg-violet-50 border-violet-100',
  },
];

const personalFeatures: FeatureItem[] = [
  {
    eyebrow: 'Autofill',
    icon: Fingerprint,
    title: '1-click biometric autofill',
    description:
      'Log in on Chrome, Safari, iOS, and Android with Touch ID or Face ID. Zero typing required.',
    linkText: 'Explore autofill',
    linkTo: '/features/password-vault',
    stat: '1',
    statLabel: 'tap login',
    accent: 'text-[#145FE4] bg-blue-50 border-blue-100',
  },
  {
    eyebrow: 'Passkeys',
    icon: Key,
    title: 'Passkeys and passwordless security',
    description:
      'Replace passwords with phishing-resistant WebAuthn passkeys for Google, Apple, and your favorite apps.',
    linkText: 'View passkeys',
    linkTo: '/features/passkeys',
    stat: '0',
    statLabel: 'shared secrets',
    accent: 'text-violet-700 bg-violet-50 border-violet-100',
  },
  {
    eyebrow: 'Wallet',
    icon: CreditCard,
    title: 'Encrypted digital wallet',
    description:
      'Store cards, IDs, SSNs, notes, and confidential documents in one encrypted vault.',
    linkText: 'Manage wallet items',
    linkTo: '/features/password-vault',
    stat: 'AES',
    statLabel: 'encrypted',
    accent: 'text-emerald-700 bg-emerald-50 border-emerald-100',
  },
  {
    eyebrow: 'Alerts',
    icon: AlertTriangle,
    title: 'Watchtower dark web alerts',
    description:
      'Get notified when your email or passwords appear in breach datasets, then fix the risk quickly.',
    linkText: 'Run scan',
    linkTo: '/features/watchtower',
    stat: '24/7',
    statLabel: 'monitoring',
    accent: 'text-amber-700 bg-amber-50 border-amber-100',
  },
  {
    eyebrow: 'Family',
    icon: Users,
    title: 'Safe family vault sharing',
    description:
      'Share Wi-Fi, streaming accounts, and household logins with up to 6 family members securely.',
    linkText: 'Explore family plans',
    linkTo: '/features/personal-plans',
    stat: '6',
    statLabel: 'members',
    accent: 'text-sky-700 bg-sky-50 border-sky-100',
  },
  {
    eyebrow: 'Recovery',
    icon: Lock,
    title: 'Emergency access and legacy',
    description:
      'Designate trusted people for emergency access so important digital accounts are never lost.',
    linkText: 'Setup access',
    linkTo: '/features/emergency-access',
    stat: 'PDF',
    statLabel: 'recovery kit',
    accent: 'text-rose-700 bg-rose-50 border-rose-100',
  },
];

function Meter() {
  return (
    <div className="relative mt-4 flex h-3 overflow-hidden rounded-full bg-slate-100">
      <span className="w-[54%] bg-emerald-500" />
      <span className="w-[34%] bg-[#ffd166]" />
      <span className="w-[12%] bg-[#ff6b35]" />
      <span className="zk-meter-sweep absolute left-[53%] top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border-[3px] border-white bg-white/50 shadow-[0_5px_14px_rgba(15,23,42,0.2)]" />
    </div>
  );
}

function MiniWorkflow({ mode }: { mode: 'business' | 'personal' }) {
  const rows =
    mode === 'business'
      ? [
          ['Request', 'Human or agent asks for access'],
          ['Approve', 'Policy and device verified'],
          ['Remove', 'Session ends, access revoked'],
        ]
      : [
          ['Unlock', 'Biometric check passed'],
          ['Autofill', 'Password filled securely'],
          ['Lock', 'Vault returns to protected state'],
        ];

  return (
    <div className="mt-6 grid gap-2.5">
      {rows.map(([label, copy], index) => (
        <div key={label} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 transition-transform duration-300 hover:translate-x-1">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white text-slate-600 shadow-sm">
            {index === 0 ? <Code2 className="h-4 w-4" /> : index === 1 ? <Check className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
          </span>
          <div className="min-w-0">
            <strong className="block text-xs font-black text-slate-900">{label}</strong>
            <span className="block truncate text-[10px] font-semibold text-slate-500">{copy}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function FeatureCard({ feature, mode, index }: { feature: FeatureItem; mode: 'business' | 'personal'; index: number }) {
  const Icon = feature.icon;

  return (
    <article
      className="zk-panel-in group flex min-h-[420px] flex-col justify-between rounded-[1.7rem] border border-slate-200 bg-white p-7 text-slate-950 shadow-[0_24px_60px_rgba(15,23,42,0.22)] transition-transform duration-300 hover:-translate-y-1"
      style={{ animationDelay: `${index * 90}ms` }}
    >
      <div>
        <div className="mb-6 flex items-center justify-between gap-4">
          <span className={`inline-flex h-12 w-12 items-center justify-center rounded-2xl border ${feature.accent}`}>
            <Icon className="h-6 w-6" />
          </span>
          <span className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">{feature.eyebrow}</span>
        </div>

        <h3 className="text-2xl font-black leading-tight tracking-tight text-slate-950">{feature.title}</h3>
        <p className="mt-4 text-sm font-medium leading-relaxed text-slate-600">{feature.description}</p>

        <Link to={feature.linkTo} className="mt-5 inline-flex items-center gap-1.5 text-sm font-black text-[#145FE4] hover:underline">
          {feature.linkText}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="mt-8 rounded-2xl border border-slate-200 bg-[#f8fafc] p-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <strong className="block text-4xl font-black leading-none text-slate-950">{feature.stat}</strong>
            <span className="mt-2 block text-xs font-bold text-slate-500">{feature.statLabel}</span>
          </div>
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-black text-emerald-700">
            Protected
          </span>
        </div>
        {index === 1 ? <Meter /> : <MiniWorkflow mode={mode} />}
      </div>
    </article>
  );
}

export default function FeaturesSection({ mode = 'business' }: FeaturesSectionProps) {
  const features = mode === 'personal' ? personalFeatures : businessFeatures;

  return (
    <section id="features" className="overflow-hidden bg-[#101828] px-6 py-24 text-white">
      <div className="mx-auto max-w-[1248px]">
        <div className="mb-14 grid gap-8 lg:grid-cols-[minmax(0,680px)_minmax(0,1fr)] lg:items-end">
          <div>
            <p className="mb-4 inline-flex rounded-full border border-white/10 bg-white/5 px-3.5 py-1 text-xs font-black uppercase tracking-[0.18em] text-[#8ec5ff]">
              {mode === 'business' ? 'Zero-knowledge identity platform' : 'Built for everyday privacy'}
            </p>
            <h2 className="text-4xl font-black leading-tight tracking-tight text-white md:text-6xl">
              {mode === 'business' ? 'Discover, secure, audit' : 'Daily essentials for personal security'}
            </h2>
          </div>
          <p className="max-w-xl text-base font-medium leading-relaxed text-white/72 md:text-lg">
            {mode === 'business'
              ? 'Enterprise-grade identity governance designed to protect every secret, employee, and developer credential.'
              : 'Store passwords, credit cards, passkeys, and confidential documents in one encrypted vault accessible on all your devices.'}
          </p>
        </div>

        <div className={`grid grid-cols-1 gap-6 ${mode === 'personal' ? 'md:grid-cols-2 xl:grid-cols-3' : 'lg:grid-cols-3'}`}>
          {features.map((feature, index) => (
            <FeatureCard key={feature.title} feature={feature} mode={mode} index={index} />
          ))}
        </div>

        {mode === 'business' && (
          <div className="mt-7 grid gap-6 rounded-[1.75rem] border border-white/10 bg-white/[0.04] p-5 lg:grid-cols-[0.95fr_1.05fr] lg:p-6">
            <div className="rounded-[1.4rem] border border-white/10 bg-white p-6 text-slate-950 shadow-[0_22px_60px_rgba(0,0,0,0.2)]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-[#145FE4]">
                    <Building2 className="h-5 w-5" />
                  </span>
                  <div>
                    <strong className="block text-base font-black">Enterprise security controls</strong>
                    <span className="text-xs font-bold text-slate-500">Audit-ready dashboard</span>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-black text-emerald-700">
                  Active
                </span>
              </div>
              <div className="mt-6 grid grid-cols-3 overflow-hidden rounded-2xl border border-slate-200">
                {[
                  ['520', 'Active seats'],
                  ['12', 'Team vaults'],
                  ['0', 'Leaked keys'],
                ].map(([value, label]) => (
                  <div key={label} className="border-l border-slate-200 p-4 first:border-l-0">
                    <strong className="block text-2xl font-black text-slate-950">{value}</strong>
                    <span className="mt-1 block text-[11px] font-bold text-slate-500">{label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid gap-3">
              {[
                'Argon2id master key policy enforced',
                'Hardware 2FA and WebAuthn enabled',
                'SIEM-ready audit events generated',
              ].map((item) => (
                <div key={item} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.07] px-4 py-3 text-sm font-bold text-white">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-400/15 text-emerald-300">
                    <Check className="h-4 w-4" />
                  </span>
                  {item}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
