import { useEffect, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Crown,
  FileText,
  Lock,
  ShieldCheck,
  Sparkles,
  Wallet,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getAuthToken } from '@/lib/authToken';
import { withReturnTo } from '@/lib/navigationReturnTo';
import {
  buildPricingCheckoutPath,
  parseBillingCycle,
  parsePricingTier,
  PRICING_PLANS,
  type PricingTier,
} from '@/lib/pricing';

const PLAN_ICON: Record<PricingTier, typeof Sparkles> = {
  free: Sparkles,
  premium: Zap,
  family: Crown,
  enterprise: Crown,
};

export default function PricingAccessPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const plan = parsePricingTier(searchParams.get('plan'), 'premium');
  const billing = parseBillingCycle(searchParams.get('billing'), 'monthly');
  const selectedPlan = PRICING_PLANS[plan];
  const checkoutPath = useMemo(
    () => buildPricingCheckoutPath(plan, billing),
    [plan, billing],
  );

  useEffect(() => {
    if (plan === 'free') {
      navigate('/login', { replace: true });
      return;
    }
    if (getAuthToken()) {
      navigate(checkoutPath, { replace: true });
    }
  }, [checkoutPath, navigate, plan]);

  const loginPath = withReturnTo('/login', checkoutPath);
  const signupPath = withReturnTo('/signup', checkoutPath);
  const PlanIcon = PLAN_ICON[plan];

  return (
    <div className="min-h-screen bg-[#040914] text-white px-4 py-10">
      <div className="max-w-6xl mx-auto space-y-7">
        <div className="rounded-3xl border border-white/10 bg-[#070e1d]/90 p-7 md:p-9 relative overflow-hidden">
          <div className="absolute -top-28 -right-24 w-72 h-72 bg-cyan-500/15 blur-3xl rounded-full pointer-events-none" />
          <p className="text-xs uppercase tracking-[0.2em] text-cyan-300/80 font-semibold">Pricing Access</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Continue With Your Plan</h1>
          <p className="mt-3 text-slate-400 max-w-2xl">
            Paid subscriptions require login first. After sign-in, checkout opens directly with your selected plan and billing cycle.
          </p>
        </div>

        <div className="grid lg:grid-cols-[1.15fr_0.85fr] gap-6">
          <section className="rounded-3xl border border-white/10 bg-[#070e1d]/90 p-6 md:p-7 relative overflow-hidden">
            <div className="absolute -bottom-16 -left-10 w-56 h-56 bg-emerald-500/10 blur-3xl rounded-full pointer-events-none" />
            <div className="relative z-10">
              <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-500/10 px-3 py-1 text-[11px] uppercase tracking-[0.18em] text-cyan-200 font-semibold">
                <Wallet className="w-3.5 h-3.5" />
                Before You Continue
              </div>

              <h2 className="mt-4 text-2xl font-semibold tracking-tight text-white">Subscription Instructions</h2>
              <p className="mt-2 text-slate-400">
                From landing page to payment: first login, then checkout opens automatically with your selected plan. You can cancel anytime from account settings.
              </p>

              <div className="mt-6 grid sm:grid-cols-3 gap-3">
                {[
                  { title: '1. Login', desc: 'Secure account sign-in is required for paid checkout.' },
                  { title: '2. Confirm', desc: 'Review selected plan and billing before payment.' },
                  { title: '3. Subscribe', desc: 'Payment success activates plan instantly.' },
                ].map((step) => (
                  <div key={step.title} className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                    <p className="text-sm font-semibold text-white">{step.title}</p>
                    <p className="text-xs text-slate-400 mt-2 leading-relaxed">{step.desc}</p>
                  </div>
                ))}
              </div>

              <div className="mt-5 grid sm:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4">
                  <div className="flex items-center gap-2 text-emerald-200">
                    <ShieldCheck className="w-4 h-4" />
                    <p className="text-sm font-semibold">30-Day Money-Back</p>
                  </div>
                  <p className="text-xs text-emerald-100/80 mt-2">If you are not satisfied, refund is available within 30 days on paid plans.</p>
                </div>
                <div className="rounded-2xl border border-blue-500/25 bg-blue-500/10 p-4">
                  <div className="flex items-center gap-2 text-blue-200">
                    <Lock className="w-4 h-4" />
                    <p className="text-sm font-semibold">Secure Checkout</p>
                  </div>
                  <p className="text-xs text-blue-100/80 mt-2">Payment details are handled in encrypted checkout flow with protected sessions.</p>
                </div>
                <div className="rounded-2xl border border-violet-500/25 bg-violet-500/10 p-4">
                  <div className="flex items-center gap-2 text-violet-200">
                    <FileText className="w-4 h-4" />
                    <p className="text-sm font-semibold">Billing Transparency</p>
                  </div>
                  <p className="text-xs text-violet-100/80 mt-2">No hidden fees. You can review plan pricing clearly before final payment.</p>
                </div>
                <div className="rounded-2xl border border-cyan-500/25 bg-cyan-500/10 p-4">
                  <div className="flex items-center gap-2 text-cyan-200">
                    <CheckCircle2 className="w-4 h-4" />
                    <p className="text-sm font-semibold">Instant Activation</p>
                  </div>
                  <p className="text-xs text-cyan-100/80 mt-2">After payment success, premium features become active without delay.</p>
                </div>
              </div>
            </div>
          </section>

          <aside className="rounded-3xl border border-white/10 bg-[#070e1d]/90 p-6 md:p-7 flex flex-col">
            <div className="w-11 h-11 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-200">
              <PlanIcon className="w-5 h-5" />
            </div>
            <h2 className="mt-4 text-xl font-semibold tracking-tight">Login Required</h2>
            <p className="mt-2 text-sm text-slate-400">
              Sign in first, then we will open checkout for your selected plan.
            </p>

            <ul className="mt-5 space-y-2 text-sm text-slate-300">
              {selectedPlan.checkoutHighlights.slice(0, 4).map((feature) => (
                <li key={feature} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>

            <Button
              type="button"
              onClick={() => navigate(loginPath)}
              className="mt-6 h-11 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 text-white rounded-xl"
            >
              Login To Continue
              <ArrowRight className="w-4 h-4 ml-2" />
            </Button>

            <p className="mt-4 text-sm text-slate-400">
              New here?{' '}
              <Link to={signupPath} className="text-cyan-300 hover:text-cyan-200 font-semibold">
                Create account
              </Link>
            </p>
          </aside>
        </div>
      </div>
    </div>
  );
}
