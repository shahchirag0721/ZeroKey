import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  CreditCard,
  FileKey2,
  Fingerprint,
  FolderKey,
  GraduationCap,
  Home,
  KeyRound,
  LockKeyhole,
  Plug,
  ShieldCheck,
  UserPlus,
  UserRound,
  UsersRound,
  WalletCards,
} from 'lucide-react';

interface BusinessSolutionsTabSectionProps {
  mode?: 'business' | 'personal';
}

type BusinessTab = 'owners' | 'admins' | 'teams';
type PersonalTab = 'individuals' | 'families' | 'students';

type Bullet = {
  text: string;
  highlight?: string;
};

type VaultRow = {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  badge: string;
  accent: string;
};

type Scenario = {
  eyebrow: string;
  tabLabel: string;
  icon: LucideIcon;
  heading: string;
  dashboardTitle: string;
  dashboardSubtitle: string;
  autofillUser: string;
  workflow: string[];
  vaults: VaultRow[];
  metrics: Array<{ value: string; label: string }>;
  bullets: Bullet[];
};

function renderHighlightedText(text: string, highlight?: string) {
  if (!highlight) return text;
  const start = text.indexOf(highlight);
  if (start < 0) return text;
  const end = start + highlight.length;

  return (
    <>
      {text.slice(0, start)}
      <strong className="font-bold text-gray-950 underline underline-offset-4 decoration-[#145FE4]/35">
        {text.slice(start, end)}
      </strong>
      {text.slice(end)}
    </>
  );
}

const businessContent: Record<BusinessTab, Scenario> = {
  owners: {
    eyebrow: 'Business owners',
    tabLabel: 'Owners',
    icon: Building2,
    heading: 'Keep your business running without password roadblocks',
    dashboardTitle: 'Organization vault overview',
    dashboardSubtitle: 'Shared access for daily operations',
    autofillUser: 'john.miller@acme.com',
    workflow: ['Create vault', 'Share access', 'Sync devices'],
    vaults: [
      {
        icon: FolderKey,
        title: 'Social media tools',
        subtitle: '28 passwords, 5 secure notes',
        badge: 'High security',
        accent: 'text-[#145FE4] bg-blue-50',
      },
      {
        icon: CreditCard,
        title: 'Accounting and finance',
        subtitle: '3 passwords, 2 documents',
        badge: 'Low risk score',
        accent: 'text-emerald-600 bg-emerald-50',
      },
    ],
    metrics: [
      { value: '31', label: 'Business items' },
      { value: '5', label: 'Shared users' },
      { value: '98%', label: 'Sync health' },
    ],
    bullets: [
      {
        text: 'Create, store, and autofill passwords and account information for simple, fast logins',
      },
      {
        text: 'Securely share passwords with employees, contractors, and partners while maintaining control over access',
        highlight: 'Securely share passwords',
      },
      {
        text: 'Stay connected to your business accounts at all times with automatic syncing across all devices',
        highlight: 'automatic syncing across all devices',
      },
      {
        text: 'Store more than passwords in your vault, including tax paperwork, insurance files, and other business documents',
      },
    ],
  },
  admins: {
    eyebrow: 'Business admins',
    tabLabel: 'Admins',
    icon: ShieldCheck,
    heading: 'Centralized identity control and SCIM readiness',
    dashboardTitle: 'Admin control center',
    dashboardSubtitle: 'Policies, identity sync, and audit evidence',
    autofillUser: 'admin@enterprise.com',
    workflow: ['Set policy', 'Sync identity', 'Export logs'],
    vaults: [
      {
        icon: LockKeyhole,
        title: 'Master passphrase policy',
        subtitle: 'Min 16 chars, Argon2id KDF',
        badge: 'Enforced',
        accent: 'text-[#145FE4] bg-blue-50',
      },
      {
        icon: Plug,
        title: 'SCIM and SSO integration',
        subtitle: 'Okta and Azure AD synced',
        badge: 'Active sync',
        accent: 'text-emerald-600 bg-emerald-50',
      },
    ],
    metrics: [
      { value: '100%', label: '2FA enforced' },
      { value: '12k', label: 'Audit events' },
      { value: '0', label: 'Orphaned seats' },
    ],
    bullets: [
      {
        text: 'Enforce company-wide master passphrase rules, 2FA enforcement, and device lock policies',
        highlight: 'Enforce company-wide master passphrase rules',
      },
      {
        text: 'Automated user onboarding and offboarding directly synced with Okta, Azure AD, or Google Workspace',
        highlight: 'Automated user onboarding and offboarding',
      },
      {
        text: 'Comprehensive SIEM audit logs and real-time Watchtower breach risk reports',
      },
      {
        text: 'Role-based access controls (RBAC) and delegated vault administration across departments',
        highlight: 'Role-based access controls (RBAC)',
      },
    ],
  },
  teams: {
    eyebrow: 'Business teams',
    tabLabel: 'Teams',
    icon: UsersRound,
    heading: 'Seamless team collaboration without sacrificing security',
    dashboardTitle: 'Team workspace vault',
    dashboardSubtitle: 'Shared secrets without raw password exposure',
    autofillUser: 'team.lead@startup.io',
    workflow: ['Request item', 'Approve use', 'Rotate secret'],
    vaults: [
      {
        icon: FileKey2,
        title: 'Engineering shared vault',
        subtitle: '42 API keys and production secrets',
        badge: 'Zero-knowledge',
        accent: 'text-[#145FE4] bg-blue-50',
      },
      {
        icon: Fingerprint,
        title: 'Passkey authentication',
        subtitle: 'FIDO2 hardware keys active',
        badge: 'Verified',
        accent: 'text-emerald-600 bg-emerald-50',
      },
    ],
    metrics: [
      { value: '42', label: 'Shared secrets' },
      { value: '8', label: 'Teams' },
      { value: '3m', label: 'Avg setup' },
    ],
    bullets: [
      {
        text: 'Share team credentials instantly in encrypted shared vaults without revealing raw passwords',
        highlight: 'encrypted shared vaults',
      },
      {
        text: 'Passwordless passkey sign-in for zero-friction daily developer and employee workflows',
        highlight: 'Passwordless passkey sign-in',
      },
      {
        text: 'Built-in password generator so no team member ever reuses a compromised password',
      },
      {
        text: 'Web dashboard access with device and session controls for managed teams',
        highlight: 'Web dashboard access',
      },
    ],
  },
};

const personalContent: Record<PersonalTab, Scenario> = {
  individuals: {
    eyebrow: 'Personal',
    tabLabel: 'Individuals',
    icon: UserRound,
    heading: 'One encrypted vault for all your personal passwords and secrets',
    dashboardTitle: 'Personal vault',
    dashboardSubtitle: 'Passwords, cards, notes, and identities',
    autofillUser: 'alex.smith@gmail.com',
    workflow: ['Generate', 'Autofill', 'Scan breach'],
    vaults: [
      {
        icon: KeyRound,
        title: 'Personal passphrase vault',
        subtitle: '148 passwords, 12 credit cards',
        badge: 'Encrypted',
        accent: 'text-[#145FE4] bg-blue-50',
      },
      {
        icon: WalletCards,
        title: '1-click biometric autofill',
        subtitle: 'Touch ID and Face ID ready',
        badge: 'Instant',
        accent: 'text-emerald-600 bg-emerald-50',
      },
    ],
    metrics: [
      { value: '148', label: 'Logins saved' },
      { value: '12', label: 'Cards secured' },
      { value: '92%', label: 'Vault health' },
    ],
    bullets: [
      {
        text: 'Generate unbreakable, randomized passwords and store them securely in your personal vault',
        highlight: 'Generate unbreakable, randomized passwords',
      },
      {
        text: 'Autofill usernames, passwords, credit card numbers, and addresses instantly on all websites',
        highlight: 'Autofill usernames, passwords, credit card numbers',
      },
      {
        text: 'Real-time Watchtower scanner alerts you if your email or passwords appear in dark web breaches',
        highlight: 'dark web breaches',
      },
      {
        text: 'Access your passwords anytime, even offline, with local client-side decryption on your device',
      },
    ],
  },
  families: {
    eyebrow: 'Families and partners',
    tabLabel: 'Families',
    icon: Home,
    heading: 'Protect up to 6 family members with private and shared vaults',
    dashboardTitle: 'Family security dashboard',
    dashboardSubtitle: 'Private vaults plus household sharing',
    autofillUser: 'family.admin@home.net',
    workflow: ['Invite', 'Share vault', 'Grant emergency'],
    vaults: [
      {
        icon: Home,
        title: 'Family household vault',
        subtitle: 'Wi-Fi, streaming, utilities',
        badge: 'Shared',
        accent: 'text-[#145FE4] bg-blue-50',
      },
      {
        icon: UserPlus,
        title: 'Family security manager',
        subtitle: '6 member private vaults',
        badge: 'Safe',
        accent: 'text-emerald-600 bg-emerald-50',
      },
    ],
    metrics: [
      { value: '6', label: 'Members' },
      { value: '24', label: 'Shared items' },
      { value: '3', label: 'Emergency contacts' },
    ],
    bullets: [
      {
        text: 'Each family member gets their own private vault that only they can open with their master password',
        highlight: 'private vault that only they can open',
      },
      {
        text: 'Easily share Wi-Fi passwords, streaming logins, and household bills in a shared family vault',
        highlight: 'shared family vault',
      },
      {
        text: 'Designate emergency access contacts so family members can request access if something happens',
        highlight: 'emergency access contacts',
      },
      {
        text: 'Simple family management dashboard to invite members and manage shared permissions',
      },
    ],
  },
  students: {
    eyebrow: 'Students and creators',
    tabLabel: 'Students',
    icon: GraduationCap,
    heading: 'Free password security built for students, creators and freelancers',
    dashboardTitle: 'Study and creator vault',
    dashboardSubtitle: 'School portals, projects, API keys, and notes',
    autofillUser: 'student@university.edu',
    workflow: ['Save login', 'Store key', 'Use 2FA'],
    vaults: [
      {
        icon: BookOpen,
        title: 'Student study vault',
        subtitle: 'Canvas, GitHub, Notion, Zoom',
        badge: 'Free tier',
        accent: 'text-[#145FE4] bg-blue-50',
      },
      {
        icon: FileKey2,
        title: 'Encrypted research notes',
        subtitle: 'API keys and portfolios',
        badge: 'Protected',
        accent: 'text-emerald-600 bg-emerald-50',
      },
    ],
    metrics: [
      { value: 'Free', label: 'Student vault' },
      { value: '2FA', label: 'Codes built in' },
      { value: '0', label: 'Lost portals' },
    ],
    bullets: [
      {
        text: 'Get 100% free unlimited password storage with web dashboard access',
        highlight: '100% free unlimited password storage',
      },
      {
        text: 'Securely store API keys, portfolio credentials, and confidential notes for your projects',
      },
      {
        text: 'Use built-in 2FA authenticator code generator directly inside the web dashboard',
        highlight: '2FA authenticator code generator',
      },
      {
        text: 'Never lose access to university portals or design tools during exam season',
      },
    ],
  },
};

const businessTabs: Array<{ key: BusinessTab; label: string; icon: LucideIcon }> = [
  { key: 'admins', label: 'Admins', icon: ShieldCheck },
  { key: 'teams', label: 'Teams', icon: UsersRound },
  { key: 'owners', label: 'Owners', icon: Building2 },
];

const personalTabs: Array<{ key: PersonalTab; label: string; icon: LucideIcon }> = [
  { key: 'individuals', label: 'Individuals', icon: UserRound },
  { key: 'families', label: 'Families', icon: Home },
  { key: 'students', label: 'Students', icon: GraduationCap },
];

export default function BusinessSolutionsTabSection({ mode = 'business' }: BusinessSolutionsTabSectionProps) {
  const [businessTab, setBusinessTab] = useState<BusinessTab>('owners');
  const [personalTab, setPersonalTab] = useState<PersonalTab>('individuals');

  const tabs = mode === 'personal' ? personalTabs : businessTabs;
  const activeTab = mode === 'personal' ? personalTab : businessTab;
  const current = mode === 'personal' ? personalContent[personalTab] : businessContent[businessTab];

  return (
    <section className="bg-[#F8FAFC] py-20 px-6 border-b border-gray-200 text-[#1A1A1A]">
      <div className="max-w-[1248px] mx-auto">
        <div className="mb-10 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-[#145FE4]">
              {mode === 'personal' ? 'PERSONAL PASSWORD MANAGER' : 'BUSINESS & ORGANIZATION WORKFLOWS'}
            </p>
            <h2 className="mt-3 text-3xl sm:text-4xl font-light tracking-tight text-[#0F172A]">
              {mode === 'personal'
                ? 'Choose the personal setup that matches your life.'
                : 'Choose the organization workflow that matches your team.'}
            </h2>
          </div>

          <div className="flex w-full gap-2 overflow-x-auto rounded-lg border border-gray-200 bg-white p-1 md:w-auto">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => {
                    if (mode === 'personal') {
                      setPersonalTab(tab.key as PersonalTab);
                    } else {
                      setBusinessTab(tab.key as BusinessTab);
                    }
                  }}
                  className={`flex min-w-[132px] items-center justify-center gap-2 rounded-md px-4 py-3 text-sm font-bold transition-colors ${
                    isActive ? 'bg-[#145FE4] text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50 hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          <div className="lg:col-span-6">
            <div className="zk-panel-in rounded-lg border border-gray-200 bg-white p-4 shadow-[0_24px_70px_rgba(15,23,42,0.12)]">
              <div className="rounded-lg border border-gray-200 bg-[#F8FAFC]">
                <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
                  <div>
                    <p className="text-sm font-bold text-[#0F172A]">{current.dashboardTitle}</p>
                    <p className="text-xs text-gray-500">{current.dashboardSubtitle}</p>
                  </div>
                  <span className="rounded-md bg-white px-2.5 py-1 text-xs font-bold text-emerald-600 shadow-sm">
                    Live
                  </span>
                </div>

                <div className="grid gap-4 p-5">
                  {current.vaults.map((vault) => {
                    const Icon = vault.icon;
                    return (
                      <div key={vault.title} className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm transition-transform duration-300 hover:-translate-y-1">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex min-w-0 items-center gap-3">
                            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${vault.accent}`}>
                              <Icon className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-[#0F172A]">{vault.title}</p>
                              <p className="truncate text-xs text-gray-500">{vault.subtitle}</p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-md border border-gray-200 bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-bold text-gray-700">
                            {vault.badge}
                          </span>
                        </div>
                      </div>
                    );
                  })}

                  <div className="rounded-lg border-2 border-[#145FE4] bg-white p-4 shadow-sm transition-shadow duration-300 hover:shadow-[0_16px_36px_rgba(20,95,228,0.16)]">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#145FE4] text-white">
                        <Fingerprint className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Sign in with ZeroKey</p>
                        <p className="truncate text-sm font-bold text-[#0F172A]">{current.autofillUser}</p>
                      </div>
                      <div className="ml-auto flex gap-1">
                        <span className="h-2 w-2 rounded-full bg-gray-900" />
                        <span className="h-2 w-2 rounded-full bg-gray-900" />
                        <span className="h-2 w-2 rounded-full bg-gray-900" />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {current.workflow.map((step, index) => (
                      <div key={step} className="rounded-lg border border-gray-200 bg-white p-3 transition-transform duration-300 hover:translate-x-1">
                        <div className="mb-2 flex items-center justify-between">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-blue-50 text-xs font-bold text-[#145FE4]">
                            {index + 1}
                          </span>
                          {index < current.workflow.length - 1 && <ArrowRight className="h-4 w-4 text-gray-300" />}
                        </div>
                        <p className="text-xs font-bold text-[#0F172A]">{step}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-3 divide-x divide-gray-200 rounded-lg border border-gray-200 bg-white">
                    {current.metrics.map((metric) => (
                      <div key={metric.label} className="p-4">
                        <p className="text-xl font-semibold tracking-tight text-[#0F172A]">{metric.value}</p>
                        <p className="mt-1 text-[11px] font-medium leading-snug text-gray-500">{metric.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <p className="text-xs font-bold uppercase tracking-widest text-[#145FE4]">{current.eyebrow}</p>
            <h3 className="mt-4 text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-[#0F172A] leading-tight">
              {current.heading}
            </h3>

            <div className="mt-8 space-y-5">
              {current.bullets.map((bullet) => (
                <div key={bullet.text} className="flex items-start gap-3.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#145FE4] text-white">
                    <Check className="h-4 w-4 stroke-[3]" />
                  </span>
                  <p className="text-base font-normal leading-relaxed text-gray-800">
                    {renderHighlightedText(bullet.text, bullet.highlight)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
