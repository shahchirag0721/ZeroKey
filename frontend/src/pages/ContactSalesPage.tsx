import { Link } from 'react-router-dom';
import { ArrowRight, Building2, CalendarCheck, Mail, ShieldCheck, Users } from 'lucide-react';

type ContactSalesPageProps = {
  variant?: 'sales' | 'contact';
};

const contactCards = [
  {
    icon: Building2,
    title: 'Enterprise rollouts',
    body: 'Plan SSO, SCIM, RBAC, SIEM export, and policy rollout with a ZeroKey specialist.',
  },
  {
    icon: Users,
    title: 'Team and partner sales',
    body: 'Get guidance for team seats, MSP programs, reseller questions, and partner onboarding.',
  },
  {
    icon: ShieldCheck,
    title: 'Security review support',
    body: 'Review architecture, encryption boundaries, audit evidence, and deployment readiness.',
  },
];

export default function ContactSalesPage({ variant = 'sales' }: ContactSalesPageProps) {
  const isSales = variant === 'sales';

  return (
    <main className="min-h-screen bg-[#f8fafc] pt-32 text-[#0f172a]">
      <section className="border-b border-slate-200 bg-white px-6 py-16">
        <div className="mx-auto grid max-w-[1248px] gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <p className="inline-flex rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-[#145FE4]">
              {isSales ? 'Talk to sales' : 'Contact ZeroKey'}
            </p>
            <h1 className="mt-5 max-w-3xl text-4xl font-light tracking-tight text-[#0F172A] sm:text-5xl md:text-6xl">
              {isSales ? 'Build the right ZeroKey plan for your team' : 'Get the right ZeroKey help fast'}
            </h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
              {isSales
                ? 'Tell us about seats, security requirements, and rollout timeline. We will help choose the right ZeroKey plan without sending enterprise buyers into a generic checkout.'
                : 'Reach sales, support, and security resources from one place instead of a silent redirect.'}
            </p>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <a
                href="mailto:sales@zerokey.com?subject=ZeroKey%20sales%20inquiry"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#145FE4] px-6 py-3 text-sm font-bold text-white shadow-md transition-colors hover:bg-[#0F4BB8]"
              >
                <Mail className="h-4 w-4" />
                Email sales
              </a>
              <Link
                to="/docs/technical-whitepaper-code-verified#scope-and-method"
                className="inline-flex items-center justify-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-bold text-slate-900 transition-colors hover:bg-slate-50"
              >
                Review security docs
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          <aside className="rounded-2xl border border-slate-200 bg-[#0f172a] p-6 text-white shadow-2xl shadow-slate-900/10 sm:p-8">
            <div className="flex items-center gap-3 border-b border-white/10 pb-5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-500/15 text-blue-200 ring-1 ring-blue-300/20">
                <CalendarCheck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-white">Sales intake</p>
                <p className="text-xs text-slate-400">Typical response within one business day</p>
              </div>
            </div>

            <dl className="mt-6 space-y-5 text-sm">
              <div>
                <dt className="font-semibold text-slate-200">Best for</dt>
                <dd className="mt-1 text-slate-400">Business Teams, Enterprise Suite, partner sales, custom seat counts</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-200">Bring to the call</dt>
                <dd className="mt-1 text-slate-400">Seat count, SSO provider, compliance needs, and rollout deadline</dd>
              </div>
              <div>
                <dt className="font-semibold text-slate-200">Need personal plans?</dt>
                <dd className="mt-1 text-slate-400">
                  <Link to="/#pricing" className="text-blue-200 underline underline-offset-4 hover:text-white">
                    Compare Premium and Family pricing
                  </Link>
                </dd>
              </div>
            </dl>
          </aside>
        </div>
      </section>

      <section className="px-6 py-14">
        <div className="mx-auto grid max-w-[1248px] gap-5 md:grid-cols-3">
          {contactCards.map((card) => {
            const Icon = card.icon;
            return (
              <article key={card.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <Icon className="h-5 w-5 text-[#145FE4]" />
                <h2 className="mt-4 text-lg font-bold text-slate-950">{card.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{card.body}</p>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}