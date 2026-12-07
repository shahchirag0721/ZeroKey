import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  LayoutGrid,
  Lock,
  Settings,
  Shield,
  ShieldCheck,
  Terminal,
  UserCheck,
  Users,
} from 'lucide-react';

interface HeroSectionProps {
  mode?: 'business' | 'personal';
  onModeChange?: (mode: 'business' | 'personal') => void;
}

const heroCopy = {
  business: {
    headline: 'One secure place for every team credential',
    subtitle:
      'Protect team credentials with client-side encrypted vaults, passkey sign-in, controlled sharing, device sessions, and clear audit history.',
    primary: 'Talk to sales',
    primaryTo: '/sales',
    secondary: 'View plans',
    secondaryTo: '/#pricing',
    consoleTitle: 'ZeroKey organization console',
    riskTitle: 'Credential risk exposure',
    riskMetrics: [
      ['Weak', '160'],
      ['Reused', '48'],
      ['2FA not used', '208'],
    ],
    riskScore: '679',
    riskLabel: 'Moderate risk',
    workflowTitle: 'Credential controls',
    integrations: [
      ['Shared vaults', 'Keep team secrets behind scoped access', 'Protected'],
      ['Device sessions', 'Review and revoke active account access', 'Tracked'],
    ],
    lifecycle: [
      ['Access approved', 'Step-up verified', 'Policy check'],
      ['Activity recorded', 'Audit event added', 'Team vault'],
      ['Session revoked', 'Device access ended', 'Admin control'],
    ],
    gaugeScore: '98',
    gaugeLabel: 'Excellent',
    metrics: [
      ['12', 'Shared vaults'],
      ['8', 'Policies'],
      ['142', 'Audit events'],
    ],
    proof: [
      ['Client-side encrypted', 'Sensitive values encrypt before sync.'],
      ['Admin visibility', 'Policies, activity, device controls.'],
      ['Controlled sharing', 'Step-up guarded secret flows.'],
    ],
  },
  personal: {
    headline: 'Your digital life, locked in one private vault',
    subtitle:
      'Keep passwords, cards, identities, secure notes, and shared secrets protected in an encrypted web vault you control.',
    primary: 'Get ZeroKey Personal Free',
    primaryTo: '/signup',
    secondary: 'Explore Family Vault',
    secondaryTo: '/#pricing',
    consoleTitle: 'ZeroKey personal vault',
    riskTitle: 'Personal vault health',
    riskMetrics: [
      ['Passwords', '148'],
      ['Cards', '12'],
      ['Breaches', '0'],
    ],
    riskScore: '92%',
    riskLabel: 'Protected',
    workflowTitle: 'Everyday protection',
    integrations: [
      ['Encrypted items', 'Store passwords, cards, identities, and notes', 'Ready'],
      ['Controlled sharing', 'Send a selected secret through a guarded link', 'Protected'],
    ],
    lifecycle: [
      ['Vault unlocked', 'Passkey verified', 'This browser'],
      ['Secret shared', 'Protected link created', 'Controlled'],
      ['Vault locked', 'Runtime key cleared', 'Protected'],
    ],
    gaugeScore: '96',
    gaugeLabel: 'Healthy',
    metrics: [
      ['148', 'Vault items'],
      ['3', 'Device sessions'],
      ['92', 'Health score'],
    ],
    proof: [
      ['One encrypted web vault', 'Passwords, cards, notes, identities.'],
      ['Passkey sign-in', 'A phishing-resistant login option.'],
      ['Emergency access', 'A controlled continuity workflow.'],
    ],
  },
} as const;

function setMode(nextMode: 'business' | 'personal', onModeChange?: (mode: 'business' | 'personal') => void) {
  onModeChange?.(nextMode);
  window.dispatchEvent(new CustomEvent('zerokey-mode-change', { detail: nextMode }));
}

function SideRailIcon({ icon, active = false }: { icon: ReactNode; active?: boolean }) {
  return (
    <span
      className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
        active ? 'bg-[#145FE4] text-white shadow-[0_10px_24px_rgba(20,95,228,0.35)]' : 'text-slate-500 hover:bg-white/5 hover:text-white'
      }`}
    >
      {icon}
    </span>
  );
}

function ConsolePanel({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <article className={`zk-panel-in rounded-2xl border border-white/10 bg-white/[0.045] p-5 ${className}`} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </article>
  );
}

function RiskPanel({ copy }: { copy: typeof heroCopy.business | typeof heroCopy.personal }) {
  return (
    <ConsolePanel delay={80}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-300" />
          <h3 className="text-sm font-black text-white">{copy.riskTitle}</h3>
        </div>
        <span className="h-5 w-5 rounded-full border border-white/15 text-center text-[11px] font-black text-white/50">i</span>
      </div>

      <div className="mt-5 grid grid-cols-3 divide-x divide-white/10">
        {copy.riskMetrics.map(([label, value]) => (
          <div key={label} className="px-3 first:pl-0">
            <p className="text-[11px] font-bold text-white/55">{label}</p>
            <p className="mt-2 text-3xl font-semibold tracking-tight text-white">{value}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 flex items-end justify-between">
        <div>
          <p className="text-xs font-semibold text-white/55">Risk score</p>
          <p className="mt-1 text-4xl font-semibold text-white">{copy.riskScore}</p>
        </div>
        <p className="text-sm font-bold text-white/75">{copy.riskLabel}</p>
      </div>

      <div className="relative mt-5 h-5 overflow-hidden rounded-full bg-white/10">
        <div className="absolute inset-0 grid grid-cols-[0.46fr_0.38fr_0.16fr]">
          <span className="bg-emerald-500" />
          <span className="bg-[#FFD166]" />
          <span className="bg-[#FF5A2F]" />
        </div>
        <span className="zk-meter-sweep absolute left-[48%] top-1/2 h-8 w-8 -translate-y-1/2 rounded-full border-4 border-white bg-white/20 shadow-[0_0_22px_rgba(255,255,255,0.55)]" />
      </div>
    </ConsolePanel>
  );
}

function IntegrationPanel({ copy, mode }: { copy: typeof heroCopy.business | typeof heroCopy.personal; mode: 'business' | 'personal' }) {
  return (
    <ConsolePanel delay={160}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-black text-white">{copy.workflowTitle}</h3>
        <Link to="/features/cross-device-access" className="text-xs font-bold text-[#62A6FF] hover:underline">
          View all
        </Link>
      </div>

      <div className="relative mt-5 grid grid-cols-2 gap-4">
        <span className="absolute left-1/2 top-1/2 hidden h-px w-24 -translate-x-1/2 -translate-y-1/2 bg-[#145FE4]/50 md:block" />
        <span className="zk-flow-dot absolute left-[45%] top-1/2 hidden h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-[#62A6FF] shadow-[0_0_18px_rgba(98,166,255,0.9)] md:block" />
        {copy.integrations.map(([title, description, status], index) => (
          <div key={title} className="relative rounded-xl border border-white/10 bg-white/[0.045] p-4">
            <div className="flex items-center gap-2">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-slate-950">
                {index === 0 ? <KeyRound className="h-5 w-5 text-[#145FE4]" /> : mode === 'business' ? <Users className="h-5 w-5 text-[#145FE4]" /> : <ShieldCheck className="h-5 w-5 text-[#145FE4]" />}
              </span>
              <p className="text-sm font-black text-white">{title}</p>
            </div>
            <span className="mt-3 inline-flex rounded-md bg-emerald-400/18 px-2 py-1 text-[11px] font-black text-emerald-300">
              {status}
            </span>
            <p className="mt-3 min-h-[32px] text-xs font-semibold leading-relaxed text-white/60">{description}</p>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div className={`${index === 0 ? 'w-[58%]' : 'w-[72%]'} h-full rounded-full bg-[#145FE4]`} />
            </div>
          </div>
        ))}
      </div>
    </ConsolePanel>
  );
}

function LifecyclePanel({ copy }: { copy: typeof heroCopy.business | typeof heroCopy.personal }) {
  return (
    <ConsolePanel delay={240}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-black text-white">Access lifecycle</h3>
        <Link to="/features/secret-sharing" className="text-xs font-bold text-[#62A6FF] hover:underline">
          View all
        </Link>
      </div>

      <div className="mt-5 space-y-5">
        {copy.lifecycle.map(([title, time, source], index) => (
          <div key={title} className="relative flex items-start gap-3">
            {index < copy.lifecycle.length - 1 && <span className="absolute left-4 top-8 h-8 w-px bg-white/12" />}
            <span
              className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                index === 0 ? 'bg-emerald-500 text-white' : index === 1 ? 'bg-[#145FE4] text-white shadow-[0_0_0_5px_rgba(20,95,228,0.22)]' : 'bg-white/5 text-white/70 ring-1 ring-white/15'
              }`}
            >
              {index === 0 ? <CheckCircle2 className="h-5 w-5" /> : index === 1 ? <UserCheck className="h-5 w-5" /> : <Lock className="h-4 w-4" />}
            </span>
            <div>
              <p className="text-sm font-black text-white">{title}</p>
              <p className="mt-1 text-xs font-semibold text-white/55">
                {time} <span className="text-white/30">/</span> {source}
              </p>
            </div>
          </div>
        ))}
      </div>
    </ConsolePanel>
  );
}

function GaugePanel({ copy }: { copy: typeof heroCopy.business | typeof heroCopy.personal }) {
  return (
    <ConsolePanel delay={320}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-black text-white">Vault health</h3>
        <Link to="/features/watchtower" className="text-xs font-bold text-[#62A6FF] hover:underline">
          View all
        </Link>
      </div>

      <div className="relative mx-auto mt-7 h-[146px] w-[210px]">
        <div
          className="absolute inset-x-0 top-0 h-[158px] rounded-t-full"
          style={{
            background:
              'conic-gradient(from 270deg, #54D665 0 78deg, #FFD166 78deg 113deg, #FF8A1C 113deg 150deg, rgba(255,255,255,0.08) 150deg 180deg, transparent 180deg)',
          }}
        />
        <div className="absolute left-[34px] right-[34px] top-[34px] h-[112px] rounded-t-full bg-[#0B1628]" />
        <span className="zk-gauge-pulse absolute right-[20px] top-[64px] h-5 w-5 rounded-full border-4 border-white bg-[#FFB047] shadow-[0_0_20px_rgba(255,176,71,0.75)]" />
        <div className="absolute inset-x-0 top-[66px] text-center">
          <p className="text-4xl font-semibold tracking-tight text-white">{copy.gaugeScore}</p>
          <p className="mt-1 text-sm font-bold text-emerald-300">{copy.gaugeLabel}</p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 divide-x divide-white/10">
        {copy.metrics.map(([value, label]) => (
          <div key={label} className="px-3 text-center">
            <p className="text-2xl font-semibold text-white">{value}</p>
            <p className="mt-1 text-[11px] font-semibold leading-snug text-white/50">{label}</p>
            <span className="mx-auto mt-2 block h-1.5 w-1.5 rounded-full bg-emerald-400" />
          </div>
        ))}
      </div>
    </ConsolePanel>
  );
}

function ProductConsole({ mode }: { mode: 'business' | 'personal' }) {
  const copy = heroCopy[mode];

  return (
    <div aria-label={`${mode} product preview with sample data`} className="zk-soft-float relative rounded-[1.6rem] border border-white/12 bg-[#08111F] p-3 shadow-[0_34px_90px_rgba(8,17,31,0.26)]">
      <div className="overflow-hidden rounded-[1.25rem] border border-white/10 bg-[#0B1628]">
        <div className="flex min-h-[626px]">
          <aside className="hidden w-[76px] shrink-0 flex-col items-center justify-between border-r border-white/10 bg-[#0A1424] px-3 py-5 md:flex">
            <div className="space-y-4">
              <SideRailIcon active icon={<Shield className="h-5 w-5" />} />
              <SideRailIcon icon={<LayoutGrid className="h-5 w-5" />} />
              <SideRailIcon icon={<KeyRound className="h-5 w-5" />} />
              <SideRailIcon icon={<Terminal className="h-5 w-5" />} />
              <SideRailIcon icon={<Users className="h-5 w-5" />} />
              <SideRailIcon icon={<BarChart3 className="h-5 w-5" />} />
              <SideRailIcon icon={<Settings className="h-5 w-5" />} />
            </div>
            <div className="relative flex h-11 w-11 items-center justify-center rounded-full border border-white/18 bg-white/5 text-sm font-black text-white">
              Z
              <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-[#0A1424] bg-emerald-400" />
            </div>
          </aside>

          <div className="min-w-0 flex-1 p-4 sm:p-5">
            <div className="mb-5 flex items-center justify-between">
              <div className="flex gap-2">
                <span className="h-3 w-3 rounded-full bg-[#FF6B35]" />
                <span className="h-3 w-3 rounded-full bg-[#FFD166]" />
                <span className="h-3 w-3 rounded-full bg-[#54D665]" />
              </div>
              <div className="flex items-center gap-4">
                <span className="hidden rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-white/55 sm:inline">Sample data</span>
                <span className="hidden text-xs font-bold text-white/45 lg:inline">{copy.consoleTitle}</span>
                <Bell className="h-4 w-4 text-white/55" />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <RiskPanel copy={copy} />
              <IntegrationPanel copy={copy} mode={mode} />
              <LifecyclePanel copy={copy} />
              <GaugePanel copy={copy} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function HeroSection({ mode = 'business', onModeChange }: HeroSectionProps) {
  const copy = heroCopy[mode];

  return (
    <section className="relative overflow-hidden bg-white px-6 pt-32 pb-20 text-[#071026] sm:pt-40 lg:pb-24">
      <div className="pointer-events-none absolute -left-24 top-32 h-72 w-72 rounded-full bg-blue-100/65 blur-3xl" />
      <div className="pointer-events-none absolute right-0 top-20 h-[520px] w-[52%] opacity-50 [background-image:linear-gradient(rgba(20,95,228,0.08)_1px,transparent_1px),linear-gradient(90deg,rgba(20,95,228,0.08)_1px,transparent_1px)] [background-size:34px_34px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-slate-200" />
      <div className="relative mx-auto grid max-w-[1248px] grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,520px)_minmax(0,1fr)] lg:gap-14">
        <div className="min-w-0">
          <div className="mb-8 inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-[0_14px_34px_rgba(15,23,42,0.08)]">
            <button
              type="button"
              onClick={() => setMode('business', onModeChange)}
              aria-pressed={mode === 'business'}
              className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-black transition-all ${
                mode === 'business' ? 'bg-[#EAF2FF] text-[#145FE4]' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              For Business
            </button>
            <button
              type="button"
              onClick={() => setMode('personal', onModeChange)}
              aria-pressed={mode === 'personal'}
              className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-4 text-sm font-black transition-all ${
                mode === 'personal' ? 'bg-[#EAF2FF] text-[#145FE4]' : 'text-slate-600 hover:text-slate-950'
              }`}
            >
              <Fingerprint className="h-4 w-4" />
              For Personal
            </button>
          </div>

          <h1 className="max-w-[620px] text-5xl font-black leading-[0.98] tracking-tight text-[#071026] sm:text-6xl lg:text-[76px]">
            {copy.headline}
          </h1>
          <p className="mt-7 max-w-[560px] text-lg font-medium leading-relaxed text-slate-600 sm:text-xl">
            {copy.subtitle}
          </p>

          <div className="mt-9 flex flex-col gap-4 sm:flex-row">
            <Link
              to={copy.primaryTo}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#145FE4] px-7 text-sm font-black text-white shadow-[0_16px_34px_rgba(20,95,228,0.25)] transition-colors hover:bg-[#0F4BB8]"
            >
              {copy.primary}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to={copy.secondaryTo}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[#145FE4] bg-white px-7 text-sm font-black text-[#145FE4] transition-colors hover:bg-[#F4F8FF]"
            >
              {copy.secondary}
            </Link>
          </div>

          <div className="mt-11 grid gap-4 sm:grid-cols-3">
            {copy.proof.map(([title, description], index) => (
              <div key={title} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-[#145FE4]">
                  {index === 0 ? <ShieldCheck className="h-5 w-5" /> : index === 1 ? <Lock className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
                </span>
                <div>
                  <p className="text-sm font-black text-slate-950">{title}</p>
                  <p className="mt-1 text-xs font-semibold leading-snug text-slate-500">{description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="min-w-0">
          <ProductConsole mode={mode} />
        </div>
      </div>
    </section>
  );
}
