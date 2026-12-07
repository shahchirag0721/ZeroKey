import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  Fingerprint,
  KeyRound,
  LockKeyhole,
  ScanSearch,
  ScrollText,
  ShieldCheck,
  UsersRound,
} from 'lucide-react';

interface LogoStripSectionProps {
  mode?: 'business' | 'personal';
}

const trustSignals = {
  business: [
    {
      icon: LockKeyhole,
      title: 'Client-side encryption',
      detail: 'Sensitive vault values encrypt before sync.',
      accent: 'text-sky-300 bg-sky-400/10',
    },
    {
      icon: UsersRound,
      title: 'Scoped organization access',
      detail: 'Roles, policies, and shared vault controls.',
      accent: 'text-violet-300 bg-violet-400/10',
    },
    {
      icon: ScrollText,
      title: 'Actionable audit history',
      detail: 'Review security and organization activity.',
      accent: 'text-emerald-300 bg-emerald-400/10',
    },
    {
      icon: ShieldCheck,
      title: 'Step-up protected actions',
      detail: 'Extra verification around sensitive workflows.',
      accent: 'text-amber-300 bg-amber-400/10',
    },
  ],
  personal: [
    {
      icon: KeyRound,
      title: 'Encrypted web vault',
      detail: 'Passwords, cards, identities, and secure notes.',
      accent: 'text-sky-300 bg-sky-400/10',
    },
    {
      icon: Fingerprint,
      title: 'Passkey sign-in',
      detail: 'A phishing-resistant login option.',
      accent: 'text-violet-300 bg-violet-400/10',
    },
    {
      icon: ScanSearch,
      title: 'Credential health checks',
      detail: 'Find weak, reused, and exposed credentials.',
      accent: 'text-emerald-300 bg-emerald-400/10',
    },
    {
      icon: LockKeyhole,
      title: 'Controlled continuity',
      detail: 'Guarded sharing and emergency access flows.',
      accent: 'text-amber-300 bg-amber-400/10',
    },
  ],
} as const;

export default function LogoStripSection({ mode = 'business' }: LogoStripSectionProps) {
  const items = trustSignals[mode];

  return (
    <section className="border-y border-white/10 bg-[#08111F] px-6 py-10 text-white">
      <div className="mx-auto max-w-[1248px]">
        <div className="mb-7 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.2em] text-sky-300">
              Security you can inspect
            </p>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-white sm:text-2xl">
              Real controls, shown clearly
            </h2>
          </div>
          <Link
            to="/docs/security-architecture"
            className="inline-flex items-center gap-2 text-sm font-bold text-sky-300 transition-colors hover:text-white"
          >
            Explore the architecture
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item, index) => {
            const Icon = item.icon;
            return (
              <article
                key={item.title}
                className="zk-panel-in group bg-[#0B1628] p-5 transition-colors hover:bg-[#0E1C31]"
                style={{ animationDelay: `${index * 70}ms` }}
              >
                <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${item.accent}`}>
                  <Icon className="h-5 w-5" strokeWidth={1.9} />
                </span>
                <h3 className="mt-4 text-sm font-black text-white">{item.title}</h3>
                <p className="mt-1.5 text-xs font-medium leading-relaxed text-white/55">{item.detail}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
