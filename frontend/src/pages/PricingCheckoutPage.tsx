import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CreditCard,
  Crown,
  Lock,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import BrandLogo from '@/components/BrandLogo';
import { getAuthToken } from '@/lib/authToken';
import {
  buildPricingAuthPath,
  getPlanPrice,
  parseBillingCycle,
  parsePricingTier,
  PRICING_PLANS,
  type BillingCycle,
  type PricingTier,
} from '@/lib/pricing';
import { readStoredUserProfile } from '@/lib/userProfile';
import { apiUrl } from '@/lib/apiBase';
import {
  detectRegionFromBrowser,
  FX_FROM_USD,
  normalizeCountryCode,
  normalizeCurrencyCode,
  resolveBillingProfile,
  type CurrencyCode,
  type PaymentMethodId,
} from '@/lib/billingProfile';

type CheckoutStep = 'plan' | 'review' | 'payment';
type PaymentMethod = PaymentMethodId;

const PLAN_ICON: Record<PricingTier, typeof Sparkles> = {
  free: Sparkles,
  premium: Zap,
  family: Crown,
};

const PLAN_GRADIENT: Record<PricingTier, string> = {
  free: 'from-slate-500 to-slate-600',
  premium: 'from-blue-500 to-cyan-500',
  family: 'from-fuchsia-500 to-pink-500',
};

function buildSelfPath(plan: PricingTier, billing: BillingCycle) {
  return `/pricing/checkout?plan=${encodeURIComponent(plan)}&billing=${encodeURIComponent(billing)}`;
}

function formatMoney(amount: number, currency: CurrencyCode) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

export default function PricingCheckoutPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [step, setStep] = useState<CheckoutStep>('plan');
  const selectedTier = parsePricingTier(searchParams.get('plan'), 'premium');
  const selectedBilling = parseBillingCycle(searchParams.get('billing'), 'monthly');

  const fallbackBillingProfile = useMemo(
    () => resolveBillingProfile({ countryCode: detectRegionFromBrowser() }),
    [],
  );
  const [billingProfile, setBillingProfile] = useState(() => fallbackBillingProfile);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(fallbackBillingProfile.defaultPaymentMethod);
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [cardholderName, setCardholderName] = useState('');
  const [altPayerName, setAltPayerName] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [saveInfo, setSaveInfo] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [currencyCode, setCurrencyCode] = useState<CurrencyCode>(fallbackBillingProfile.currencyCode);
  const [seatCount, setSeatCount] = useState(() => (selectedTier === 'family' ? 2 : 1));

  const storedProfile = useMemo(() => readStoredUserProfile(), []);
  const [contactEmail, setContactEmail] = useState(storedProfile.email || '');

  const minSeatCount = selectedTier === 'family' ? 2 : 1;
  const normalizedSeatCount = Math.max(minSeatCount, seatCount);
  const activePaymentMethod = billingProfile.paymentMethods.some((item) => item.id === paymentMethod)
    ? paymentMethod
    : billingProfile.defaultPaymentMethod;
  const selectedPlan = PRICING_PLANS[selectedTier];
  const unitPriceUsd = getPlanPrice(selectedPlan, selectedBilling);
  const conversionRate = FX_FROM_USD[currencyCode] || 1;
  const unitPriceLocalized = Number((unitPriceUsd * conversionRate).toFixed(2));
  const subtotal = Number((unitPriceLocalized * normalizedSeatCount).toFixed(2));
  const taxRate = billingProfile.taxRate || 0;
  const taxAmount = Number((subtotal * taxRate).toFixed(2));
  const totalDue = Number((subtotal + taxAmount).toFixed(2));
  const billingCountryLabel = billingProfile.countryLabel;
  const activePaymentOption = billingProfile.paymentMethods.find((item) => item.id === activePaymentMethod) || billingProfile.paymentMethods[0];

  useEffect(() => {
    let cancelled = false;

    void axios.get(apiUrl('/api/billing/context'), {
      timeout: 5000,
      withCredentials: true,
    }).then((response) => {
      if (cancelled) return;
      const countryFromApi = normalizeCountryCode(response?.data?.countryCode);
      const currencyFromApi = normalizeCurrencyCode(response?.data?.currencyCode);
      const resolvedProfile = resolveBillingProfile({
        countryCode: countryFromApi || fallbackBillingProfile.countryCode,
        currencyCode: currencyFromApi || fallbackBillingProfile.currencyCode,
      });
      setBillingProfile(resolvedProfile);
      setCurrencyCode(resolvedProfile.currencyCode);
      setPaymentMethod((currentMethod) => (
        resolvedProfile.paymentMethods.some((item) => item.id === currentMethod)
          ? currentMethod
          : resolvedProfile.defaultPaymentMethod
      ));
    }).catch(() => {
      // Quiet fallback to browser locale detection.
    });

    return () => {
      cancelled = true;
    };
  }, [fallbackBillingProfile]);

  useEffect(() => {
    if (selectedTier === 'free') {
      navigate('/login', { replace: true });
      return;
    }
    if (!getAuthToken()) {
      navigate(buildPricingAuthPath(selectedTier, selectedBilling), { replace: true });
    }
  }, [navigate, selectedBilling, selectedTier]);

  const handlePlanSelect = (tier: PricingTier) => {
    if (tier === 'free') {
      navigate('/login');
      return;
    }
    if (tier === 'family') {
      setSeatCount((current) => Math.max(2, current));
    }
    navigate(buildSelfPath(tier, selectedBilling), { replace: true });
  };

  const handleBillingSelect = (billing: BillingCycle) => {
    navigate(buildSelfPath(selectedTier, billing), { replace: true });
  };

  const handleGoReview = () => {
    if (selectedTier === 'free') {
      navigate('/login');
      return;
    }
    setStep('review');
  };

  const handleSubmitPayment = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!contactEmail.trim()) {
      toast.error('Please enter your contact email.');
      return;
    }

    if (activePaymentMethod === 'card') {
      if (!cardNumber.trim() || !expiry.trim() || !cvv.trim() || !cardholderName.trim() || !billingAddress.trim()) {
        toast.error('Please fill card details, cardholder name, and billing address.');
        return;
      }
    }

    if (activePaymentMethod !== 'card') {
      if (!altPayerName.trim() || !billingAddress.trim()) {
        toast.error(`Please enter required details for ${activePaymentOption?.label || 'selected payment method'}.`);
        return;
      }
    }

    if (!acceptTerms) {
      toast.error('Please accept terms before subscribing.');
      return;
    }

    setIsSubmitting(true);
    await new Promise((resolve) => {
      window.setTimeout(resolve, 1300);
    });
    setIsSubmitting(false);
    toast.success(`${selectedPlan.name} subscription activated (demo checkout).`);
    navigate('/dashboard', { replace: true });
  };

  if (step === 'payment') {
    return (
      <div
        className="pricing-checkout-light min-h-screen bg-white text-[#1f2937]"
        style={{ fontFamily: 'Inter, system-ui, -apple-system, "Segoe UI", sans-serif' }}
      >
        <div className="grid min-h-screen md:grid-cols-2">
          <aside className="border-r border-[#e8e8e8] bg-[#f4f4f4] px-6 py-8 md:px-10 md:py-10">
            <div className="mx-auto max-w-[560px]">
              <button
                type="button"
                onClick={() => setStep('review')}
                className="inline-flex items-center gap-2 text-[0.92rem] text-[#111827] hover:text-black"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>

              <div className="mt-6 flex items-center gap-3">
                <BrandLogo
                  size="md"
                  textClassName="text-[1.72rem] font-semibold leading-none text-[#1d4ed8] bg-none bg-clip-border"
                  iconClassName="shadow-[0_10px_20px_rgba(37,99,235,0.25)] border-[#d5e5ff]"
                />
              </div>

              <p className="mt-6 text-[1.45rem] leading-tight text-[#111827]">
                Subscribe to ZeroKey {selectedPlan.name} Subscription
              </p>

              <div className="mt-3 flex items-end gap-3">
                <p className="text-[3.25rem] font-semibold leading-none tracking-tight text-[#121826]">
                  {formatMoney(unitPriceLocalized, currencyCode)}
                </p>
                <p className="pb-1 text-[1.05rem] text-[#111827]">
                  /{selectedBilling === 'yearly' ? 'year' : 'month'}
                </p>
              </div>

              <div className="mt-8 rounded-2xl border border-[#d5d5d5] bg-white p-5 shadow-sm space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[1.15rem] font-semibold leading-none text-[#1f2937]">{selectedPlan.name} Subscription</p>
                    <p className="mt-1 text-[0.95rem] capitalize text-[#111827]">Billed {selectedBilling}</p>
                  </div>
                  <p className="text-[1.15rem] font-semibold leading-none text-[#1f2937]">{formatMoney(subtotal, currencyCode)}</p>
                </div>

                <div className="h-px bg-[#d5d5d5]" />

                <div className="flex items-center justify-between text-[0.98rem] text-[#111827]">
                  <span>Subtotal</span>
                  <span>{formatMoney(subtotal, currencyCode)}</span>
                </div>

                <div className="flex items-center justify-between text-[0.98rem] text-[#111827]">
                  <span>Tax</span>
                  <span>{taxAmount > 0 ? formatMoney(taxAmount, currencyCode) : 'Calculated at payment'}</span>
                </div>

                <div className="h-px bg-[#d5d5d5]" />

                <div className="flex items-center justify-between text-[1.12rem] font-semibold text-[#111827]">
                  <span>Total due today</span>
                  <span>{formatMoney(totalDue, currencyCode)}</span>
                </div>
              </div>
            </div>
          </aside>

          <main className="bg-white px-6 py-8 md:px-10 md:py-10">
            <form onSubmit={handleSubmitPayment} className="mx-auto max-w-[540px] space-y-7">
              <section className="space-y-3">
                <h2 className="text-[1.2rem] font-semibold text-[#111827]">Contact information</h2>
                <div className="rounded-xl border border-[#d6d6d6] bg-[#f3f3f3] p-4">
                  <p className="text-[0.9rem] font-medium text-[#111827]">Email</p>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(event) => setContactEmail(event.target.value)}
                    placeholder="you@example.com"
                    className="mt-1.5 h-7 w-full border-none !bg-transparent px-0 text-[1rem] !text-black outline-none placeholder:!text-[#374151]"
                  />
                </div>
              </section>

              <section className="space-y-3">
                <h2 className="text-[1.2rem] font-semibold text-[#111827]">Payment method</h2>
                <div className="overflow-hidden rounded-2xl border border-[#d6d6d6] bg-[#f3f3f3] shadow-sm">
                  {billingProfile.paymentMethods.map((option, index) => (
                    <label
                      key={option.id}
                      className={`flex cursor-pointer items-center justify-between px-4 py-3.5 ${
                        index < billingProfile.paymentMethods.length - 1 ? 'border-b border-[#d9d9d9]' : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 text-[1rem] text-[#111827]">
                        <input
                          type="radio"
                          checked={activePaymentMethod === option.id}
                          onChange={() => setPaymentMethod(option.id)}
                          className="h-5 w-5 accent-[#2563eb]"
                        />
                        {option.id === 'card' ? (
                          <CreditCard className="h-4 w-4 text-[#111827]" />
                        ) : option.id === 'upi' ? (
                          <span className="inline-flex h-5 min-w-[33px] items-center justify-center rounded border border-[#c9ced8] bg-white px-1.5 text-[0.58rem] font-bold italic leading-none text-[#111827]">
                            UPI
                          </span>
                        ) : (
                          <span className="inline-flex h-5 min-w-[33px] items-center justify-center rounded border border-[#c9ced8] bg-white px-1.5 text-[0.58rem] font-bold leading-none text-[#111827]">
                            {option.label.slice(0, 3).toUpperCase()}
                          </span>
                        )}
                        <span className="font-medium">{option.label}</span>
                      </div>
                      <span className="text-[0.82rem] text-[#111827]">{option.hint}</span>
                    </label>
                  ))}

                  {activePaymentMethod === 'card' && (
                    <div className="border-t border-[#d9d9d9] bg-[#f8f8f8] px-4 py-4 space-y-3.5">
                      <div>
                        <p className="text-[0.95rem] font-semibold text-[#111827]">Card information</p>
                        <div className="relative mt-1.5">
                          <input
                            value={cardNumber}
                            onChange={(event) => setCardNumber(event.target.value)}
                            placeholder="1234 1234 1234 1234"
                            className="h-11 w-full rounded-t-xl border border-[#d6d6d6] !bg-white px-3 pr-28 text-sm !text-black outline-none placeholder:!text-[#6b7280]"
                          />
                          <div className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                            <span className="inline-flex h-5 min-w-[32px] items-center justify-center rounded bg-[#1b66ff] px-1 text-[0.56rem] font-semibold text-white">VISA</span>
                            <span className="inline-flex h-5 min-w-[32px] items-center justify-center rounded bg-[#111827] px-1 text-[0.56rem] font-semibold text-white">MC</span>
                            <span className="inline-flex h-5 min-w-[36px] items-center justify-center rounded bg-[#0b5cad] px-1 text-[0.56rem] font-semibold text-white">AMEX</span>
                          </div>
                        </div>
                        <div className="grid grid-cols-2">
                          <input
                            value={expiry}
                            onChange={(event) => setExpiry(event.target.value)}
                            placeholder="MM / YY"
                            className="h-11 rounded-bl-xl border border-t-0 border-r-0 border-[#d6d6d6] !bg-white px-3 text-sm !text-black outline-none placeholder:!text-[#6b7280]"
                          />
                          <input
                            value={cvv}
                            onChange={(event) => setCvv(event.target.value)}
                            placeholder="CVC"
                            className="h-11 rounded-br-xl border border-t-0 border-[#d6d6d6] !bg-white px-3 text-sm !text-black outline-none placeholder:!text-[#6b7280]"
                          />
                        </div>
                      </div>

                      <div>
                        <p className="text-[0.95rem] font-semibold text-[#111827]">Cardholder name</p>
                        <input
                          value={cardholderName}
                          onChange={(event) => setCardholderName(event.target.value)}
                          placeholder="Full name on card"
                          className="mt-1.5 h-11 w-full rounded-xl border border-[#d6d6d6] !bg-white px-3 text-sm !text-black outline-none placeholder:!text-[#6b7280]"
                        />
                      </div>

                      <div>
                        <p className="text-[0.95rem] font-semibold text-[#111827]">Billing address</p>
                        <div className="mt-1.5 overflow-hidden rounded-xl border border-[#d6d6d6] bg-white">
                          <div className="flex h-10 items-center justify-between border-b border-[#e5e7eb] bg-[#f9fafb] px-3">
                            <span className="text-sm text-[#111827]">{billingCountryLabel}</span>
                            <span className="text-[0.7rem] font-medium uppercase tracking-[0.08em] text-[#6b7280]">Auto-detected by IP</span>
                          </div>
                          <input
                            value={billingAddress}
                            onChange={(event) => setBillingAddress(event.target.value)}
                            placeholder="Address"
                            className="h-10 w-full border-0 bg-white px-3 text-sm !text-black outline-none placeholder:!text-[#6b7280]"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {activePaymentMethod !== 'card' && (
                    <div className="border-t border-[#d9d9d9] bg-[#f8f8f8] px-4 py-4 space-y-3.5">
                      <div>
                        <p className="text-[0.95rem] font-semibold text-[#111827]">Name</p>
                        <input
                          value={altPayerName}
                          onChange={(event) => setAltPayerName(event.target.value)}
                          className="mt-1.5 h-11 w-full rounded-xl border border-[#d6d6d6] !bg-white px-3 text-sm !text-black outline-none placeholder:!text-[#6b7280]"
                        />
                      </div>

                      <div>
                        <p className="text-[0.95rem] font-semibold text-[#111827]">Billing address</p>
                        <div className="mt-1.5 overflow-hidden rounded-xl border border-[#d6d6d6] bg-white">
                          <div className="flex h-10 items-center justify-between border-b border-[#e5e7eb] bg-[#f9fafb] px-3">
                            <span className="text-sm text-[#111827]">{billingCountryLabel}</span>
                            <span className="text-[0.7rem] font-medium uppercase tracking-[0.08em] text-[#6b7280]">Auto-detected by IP</span>
                          </div>
                          <input
                            value={billingAddress}
                            onChange={(event) => setBillingAddress(event.target.value)}
                            placeholder="Address"
                            className="h-10 w-full border-0 bg-white px-3 text-sm !text-black outline-none placeholder:!text-[#6b7280]"
                          />
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#d6d6d6] bg-white px-3 py-2.5 text-sm text-[#374151]">
                        {activePaymentOption?.hint || 'Complete payment using selected method after confirmation.'}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <label className="block rounded-xl border border-[#d6d6d6] bg-[#f3f3f3] p-5">
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    checked={saveInfo}
                    onChange={(event) => setSaveInfo(event.target.checked)}
                    className="mt-1 h-5 w-5 accent-[#2563eb]"
                  />
                  <div>
                    <p className="text-[1.05rem] font-semibold text-[#1f2937]">Save my information for faster checkout</p>
                    <p className="mt-1 text-sm text-[#111827]">Pay securely at ZeroKey and supported payment networks.</p>
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 text-sm leading-6 text-[#111827]">
                <input
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(event) => setAcceptTerms(event.target.checked)}
                  className="mt-1 h-5 w-5 accent-[#2563eb]"
                />
                <span>
                  You will be charged the amount and at the frequency listed above until cancellation. By subscribing,
                  you agree to ZeroKey Terms and Privacy Policy.
                </span>
              </label>

              <button
                type="submit"
                disabled={!acceptTerms || isSubmitting}
                className="h-12 w-full rounded-xl bg-[#18a66e] text-base font-semibold text-white transition-colors hover:bg-[#129260] disabled:cursor-not-allowed disabled:bg-[#99cfb8]"
              >
                {isSubmitting ? 'Processing...' : 'Subscribe'}
              </button>

              <div className="flex items-center justify-center gap-4 pt-1 text-sm text-[#111827]">
                <span>Powered by ZeroKey Payments</span>
                <span>Terms</span>
                <span>Privacy</span>
              </div>
            </form>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#040914] text-white px-4 py-8 md:py-16 relative overflow-hidden font-sans">
      {/* Premium Background Effects */}
      <div className="pointer-events-none absolute -top-[40%] -left-[20%] w-[80%] h-[80%] rounded-full bg-blue-900/20 blur-[150px] opacity-70" />
      <div className="pointer-events-none absolute top-[20%] -right-[30%] w-[80%] h-[80%] rounded-full bg-cyan-900/20 blur-[150px] opacity-70" />
      <div className="pointer-events-none absolute bottom-0 left-[20%] w-[60%] h-[60%] rounded-full bg-fuchsia-900/10 blur-[150px] opacity-50" />
      
      <div className="max-w-[76rem] mx-auto space-y-8 relative z-10">
        {step === 'plan' && (
          <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <header className="text-center space-y-4">
              <span className="inline-flex h-7 items-center rounded-full bg-cyan-500/10 px-4 text-[0.7rem] font-bold uppercase tracking-[0.2em] text-cyan-400 border border-cyan-500/20 shadow-[0_0_15px_rgba(6,182,212,0.15)]">
                Step 1 of 3
              </span>
              <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-white drop-shadow-sm">
                Choose Your Plan
              </h1>
              <p className="mx-auto max-w-2xl text-[1.1rem] text-slate-400">
                Unlock full access to ZeroKey's suite of secure features. Select a plan below, then proceed to the summary and secure checkout.
              </p>
            </header>

            <section className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
              {(['free', 'premium', 'family'] as const).map((tier) => {
                const plan = PRICING_PLANS[tier];
                const Icon = PLAN_ICON[tier];
                const active = tier === selectedTier;
                const monthly = plan.monthlyPrice;

                return (
                  <article
                    key={tier}
                    className={`group relative rounded-3xl border p-1 transition-all duration-500 hover:-translate-y-1 hover:shadow-2xl ${
                      active
                        ? 'border-cyan-500/50 bg-cyan-500/10 shadow-[0_10px_40px_rgba(6,182,212,0.15)]'
                        : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'
                    }`}
                  >
                    {/* Inner glowing effect for active card */}
                    {active && <div className="absolute inset-0 bg-gradient-to-b from-cyan-400/10 to-transparent rounded-3xl opacity-50 pointer-events-none" />}
                    
                    <div className="h-full rounded-[1.4rem] bg-[#070e1d]/90 backdrop-blur-xl p-6 lg:p-8 flex flex-col relative overflow-hidden">
                      {plan.popular && (
                        <div className="absolute top-0 right-0 bg-gradient-to-l from-cyan-500/20 to-transparent px-8 py-1.5 text-[0.65rem] font-bold uppercase tracking-wider text-cyan-300 rounded-bl-2xl">
                          Recommended
                        </div>
                      )}

                      <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${PLAN_GRADIENT[tier]} flex items-center justify-center mb-6 shadow-lg shadow-black/50 ring-1 ring-white/20`}>
                        <Icon className="w-7 h-7 text-white" />
                      </div>

                      <h3 className="text-2xl font-bold text-white">{plan.name}</h3>
                      <p className="mt-2 text-sm text-slate-400 line-clamp-2">{plan.description}</p>

                      <div className="mt-6 flex items-baseline gap-1">
                        <span className="text-5xl font-extrabold tracking-tight text-white">${monthly.toFixed(2)}</span>
                        <span className="text-sm font-medium text-slate-400">/mo</span>
                      </div>

                      <div className="mt-8 flex-1">
                        <p className="text-[0.7rem] font-bold uppercase tracking-widest text-slate-500 mb-4">Included Features</p>
                        <ul className="space-y-3">
                          {plan.features.slice(0, 6).map((feature) => (
                            <li key={feature} className="text-[0.9rem] text-slate-300 flex items-start gap-3">
                              <div className="mt-1 rounded-full bg-emerald-500/20 p-0.5 min-w-max">
                                <Check className="w-3 h-3 text-emerald-400 stroke-[3]" />
                              </div>
                              <span className="leading-snug">{feature}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="mt-8 pt-6 border-t border-white/10">
                        <Button
                          type="button"
                          onClick={() => handlePlanSelect(tier)}
                          className={`w-full h-12 rounded-xl text-[0.95rem] font-semibold transition-all duration-300 ${
                            active
                              ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-lg shadow-cyan-500/25 hover:from-blue-500 hover:to-cyan-400'
                              : 'bg-white/5 text-white hover:bg-white/10 hover:text-cyan-100 border border-white/10'
                          }`}
                        >
                          {tier === 'free' ? 'Go To Login' : `Select ${plan.name}`}
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </section>

            <section className="mt-8 rounded-3xl border border-white/10 bg-[#070e1d]/60 backdrop-blur-md p-6 lg:p-8 flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex items-center gap-4 text-slate-300">
                <div className="flex -space-x-2">
                  <div className="w-10 h-10 rounded-full border-2 border-[#070e1d] flex items-center justify-center bg-slate-800"><ShieldCheck className="w-5 h-5 text-emerald-400" /></div>
                  <div className="w-10 h-10 rounded-full border-2 border-[#070e1d] flex items-center justify-center bg-slate-800"><Lock className="w-5 h-5 text-blue-400" /></div>
                </div>
                <div className="text-sm">
                  <p className="font-semibold text-white">Bank-level Security</p>
                  <p className="text-slate-400">256-bit encryption for your peace of mind</p>
                </div>
              </div>

              <Button
                type="button"
                onClick={handleGoReview}
                className="h-12 px-8 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white font-semibold shadow-lg shadow-cyan-500/20 group"
              >
                Continue to Review
                <ChevronRight className="w-5 h-5 ml-2 transition-transform group-hover:translate-x-1" />
              </Button>
            </section>
          </div>
        )}

        {step === 'review' && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-700 max-w-5xl mx-auto">
            <button
              onClick={() => setStep('plan')}
              className="group mb-8 flex items-center gap-2 text-sm font-medium text-slate-400 hover:text-cyan-400 transition-colors"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 border border-white/10 group-hover:bg-cyan-500/10 group-hover:border-cyan-500/30 transition-all">
                <ArrowLeft className="h-4 w-4" />
              </div>
              Back to Plans
            </button>

            <section className="relative rounded-[2rem] border border-white/10 bg-[#0a1122]/80 backdrop-blur-2xl p-6 md:p-10 lg:p-12 shadow-2xl overflow-hidden group">
              {/* Elegant glass reflection */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/50 to-transparent opacity-50 group-hover:opacity-100 transition-opacity duration-700" />
              <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 bg-cyan-500/10 rounded-full blur-[80px]" />

              <div className="relative z-10">
                <div className="flex items-center gap-3">
                  <span className="flex h-7 items-center rounded-full bg-cyan-500/10 px-3.5 text-[0.65rem] font-bold uppercase tracking-[0.2em] text-cyan-400 border border-cyan-500/20">Step 2 of 3</span>
                </div>
                <h1 className="mt-6 text-4xl md:text-5xl font-extrabold tracking-tight text-white">Review Subscription</h1>
                <p className="mt-3 text-[1.1rem] text-slate-400 max-w-2xl">Confirm your billing mode and totals before proceeding to the secure checkout.</p>

                <div className="mt-12 grid lg:grid-cols-[1.2fr_0.8fr] gap-10">
                  <div className="space-y-6">
                    <h3 className="text-sm font-bold uppercase tracking-widest text-slate-500">Select Billing Cycle</h3>
                    <div className="grid sm:grid-cols-2 gap-5">
                      <button
                        type="button"
                        onClick={() => handleBillingSelect('monthly')}
                        className={`group/card relative text-left rounded-[1.25rem] border p-6 transition-all duration-300 ${
                          selectedBilling === 'monthly'
                            ? 'border-cyan-400 bg-gradient-to-b from-cyan-500/10 to-transparent shadow-[0_0_30px_rgba(6,182,212,0.15)] ring-1 ring-cyan-400/30'
                            : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.04] hover:border-white/20'
                        }`}
                      >
                        {selectedBilling === 'monthly' && (
                          <div className="absolute top-5 right-5 text-cyan-400">
                            <Check className="w-5 h-5" />
                          </div>
                        )}
                        <div className="space-y-1">
                          <p className="text-2xl font-bold text-white">Monthly</p>
                          <p className={`text-[0.9rem] font-medium ${selectedBilling === 'monthly' ? 'text-cyan-300' : 'text-slate-400'}`}>
                            ${selectedPlan.monthlyPrice.toFixed(2)}<span className="opacity-70"> / user</span>
                          </p>
                        </div>
                        
                        <ul className="mt-6 space-y-3">
                          {['Billed every month', 'Flexible cancel anytime', 'Good for quick start'].map((txt, i) => (
                            <li key={i} className="flex items-start gap-2.5 text-[0.85rem] text-slate-300">
                              <span className={`mt-1.5 w-1.5 h-1.5 rounded-full ${selectedBilling === 'monthly' ? 'bg-cyan-400' : 'bg-slate-600'}`} />
                              <span>{txt}</span>
                            </li>
                          ))}
                        </ul>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleBillingSelect('yearly')}
                        className={`group/card relative text-left rounded-[1.25rem] border p-6 transition-all duration-300 overflow-hidden ${
                          selectedBilling === 'yearly'
                            ? 'border-cyan-400 bg-gradient-to-b from-cyan-500/10 to-transparent shadow-[0_0_40px_rgba(6,182,212,0.2)] ring-1 ring-cyan-400/30'
                            : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05] hover:border-white/20'
                        }`}
                      >
                        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-blue-500 to-cyan-400 opacity-0 group-hover/card:opacity-100 transition-opacity" />
                        <div className="absolute top-4 right-4 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 px-3 py-1 text-[0.6rem] font-bold uppercase tracking-wider text-white shadow-lg">
                          Save 20%
                        </div>

                        <div className="space-y-1 mt-1">
                          <p className="text-2xl font-bold text-white">Yearly</p>
                          <p className={`text-[0.9rem] font-medium ${selectedBilling === 'yearly' ? 'text-cyan-300' : 'text-slate-400'}`}>
                            ${selectedPlan.yearlyPrice.toFixed(2)}<span className="opacity-70"> / user</span>
                          </p>
                        </div>
                        
                        <ul className="mt-6 space-y-3">
                          {['Better annual value', 'One upfront payment', 'Priority renewal reminders'].map((txt, i) => (
                            <li key={i} className="flex items-start gap-2.5 text-[0.85rem] text-slate-300">
                              <span className={`mt-1.5 w-1.5 h-1.5 rounded-full ${selectedBilling === 'yearly' ? 'bg-cyan-400' : 'bg-slate-600'}`} />
                              <span>{txt}</span>
                            </li>
                          ))}
                        </ul>
                        {selectedBilling === 'yearly' && (
                          <div className="absolute bottom-5 right-5 text-cyan-400 opacity-20 group-hover/card:opacity-40 transition-opacity">
                            <Sparkles className="w-12 h-12" />
                          </div>
                        )}
                      </button>
                    </div>

                    <div className="mt-6 rounded-[1.25rem] border border-white/10 bg-white/[0.02] p-6 lg:p-7 relative overflow-hidden group/seats">
                      <div className="absolute inset-0 bg-gradient-to-r from-white/[0.01] to-transparent pointer-events-none" />
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 relative z-10">
                        <div>
                          <p className="text-sm font-bold uppercase tracking-widest text-slate-500">Seats</p>
                          <p className="mt-1 text-[0.9rem] text-slate-400 max-w-[200px]">
                            {selectedTier === 'family'
                              ? 'Family plan requires a minimum of 2 users.'
                              : 'Single user plan default. Add more seats if needed.'}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 bg-[#040914]/50 p-1.5 rounded-2xl border border-white/5">
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setSeatCount((prev) => {
                                const boundedPrev = Math.max(minSeatCount, prev);
                                return Math.max(minSeatCount, boundedPrev - 1);
                              })}
                              className="h-11 w-12 rounded-xl border-white/10 bg-white/5 text-white hover:bg-white/10 hover:border-white/20 transition-all font-medium text-lg"
                            >
                              -
                            </Button>
                            <Input
                              value={String(normalizedSeatCount)}
                              onChange={(event) => {
                                const next = Number.parseInt(event.target.value || '0', 10);
                                if (Number.isNaN(next)) return;
                                setSeatCount(Math.max(minSeatCount, Math.min(12, next)));
                              }}
                              className="h-11 w-16 text-center text-lg font-bold bg-transparent border-none text-white focus-visible:ring-0 focus-visible:ring-offset-0"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => setSeatCount((prev) => {
                                const boundedPrev = Math.max(minSeatCount, prev);
                                return Math.min(12, boundedPrev + 1);
                              })}
                              className="h-11 w-12 rounded-xl border-white/10 bg-white/5 text-white hover:bg-white/10 hover:border-white/20 transition-all font-medium text-lg"
                            >
                              +
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <aside className="relative rounded-[1.5rem] p-[1px] bg-gradient-to-b from-white/15 to-white/5 shadow-2xl h-fit w-full">
                    <div className="absolute inset-0 rounded-[1.5rem] bg-gradient-to-br from-cyan-500/10 to-blue-600/10 opacity-50 blur-xl pointer-events-none" />
                    
                    <div className="relative h-full rounded-[calc(1.5rem-1px)] bg-[#0b1325]/95 backdrop-blur-3xl p-6 lg:p-8 flex flex-col justify-between">
                      <div className="absolute top-0 inset-x-0 h-32 bg-gradient-to-b from-cyan-500/5 to-transparent pointer-events-none rounded-t-[calc(1.5rem-1px)]" />
                      
                      <div>
                        <h2 className="text-2xl font-bold text-white tracking-tight">Order Summary</h2>
                        <p className="mt-1 text-[0.9rem] text-slate-400">Complete your {selectedPlan.name} plan setup</p>

                        <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4 flex items-center justify-between shadow-inner">
                          <div className="flex items-center gap-4">
                            <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${PLAN_GRADIENT[selectedTier]} flex items-center justify-center shadow-lg`}>
                              {selectedTier === 'premium' ? <Zap className="w-6 h-6 text-white" /> : <Crown className="w-6 h-6 text-white" />}
                            </div>
                            <div>
                              <p className="font-bold text-white capitalize text-[1.05rem]">{selectedTier} Plan</p>
                              <p className="text-[0.85rem] text-slate-400">{normalizedSeatCount} {normalizedSeatCount > 1 ? 'Users' : 'User'} • Billed {selectedBilling}</p>
                            </div>
                          </div>
                        </div>

                        <div className="mt-8 space-y-4">
                          <div className="flex items-center justify-between text-[0.95rem] text-slate-300">
                            <span>Subtotal</span>
                            <span className="font-medium text-white">{formatMoney(subtotal, currencyCode)}</span>
                          </div>
                          <div className="flex items-center justify-between text-[0.95rem] text-slate-300">
                            <span>Estimated Tax</span>
                            <span className="font-medium text-white">{formatMoney(taxAmount, currencyCode)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-8">
                        <div className="flex items-end justify-between border-t border-white/10 pt-6">
                          <div>
                            <p className="text-sm font-medium text-slate-400">Total due today</p>
                            <p className="text-[0.7rem] text-slate-500 mt-0.5">Includes applicable taxes</p>
                          </div>
                          <span className="text-3xl font-extrabold text-white tracking-tight">{formatMoney(totalDue, currencyCode)}</span>
                        </div>

                        <Button
                          type="button"
                          onClick={() => setStep('payment')}
                          className="w-full mt-8 h-14 rounded-xl text-[1.05rem] bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 font-bold text-white shadow-[0_10px_30px_rgba(6,182,212,0.3)] transition-all hover:-translate-y-0.5"
                        >
                          Continue to secure payment
                        </Button>
                        
                        <div className="mt-4 flex items-center justify-center gap-2 text-[0.75rem] text-slate-500">
                          <ShieldCheck className="w-4 h-4 text-emerald-500" />
                          <span>Guaranteed safe & secure checkout</span>
                        </div>
                      </div>
                    </div>
                  </aside>
                </div>
              </div>
            </section>
          </div>
        )}

        <div className="flex items-center justify-center gap-4 text-xs font-semibold tracking-wide text-slate-500 pt-4 z-20 relative">
          <span className={`w-2.5 h-2.5 rounded-full transition-colors duration-500 ${step === 'plan' ? 'bg-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.5)]' : 'bg-white/10'}`} />
          <span className={`w-2 h-0.5 rounded-full bg-white/10`} />
          <span className={`w-2.5 h-2.5 rounded-full transition-colors duration-500 ${step === 'review' ? 'bg-cyan-400 shadow-[0_0_10px_rgba(6,182,212,0.5)]' : 'bg-white/10'}`} />
          <span className={`w-2 h-0.5 rounded-full bg-white/10`} />
          <span className={`w-2.5 h-2.5 rounded-full bg-white/10`} />
          
          <span className="ml-2 bg-white/5 px-3 py-1 rounded-full border border-white/10 text-slate-400">
            {step === 'plan' ? 'Step 1: Plan' : 'Step 2: Review'}
          </span>
        </div>
      </div>
    </div>
  );
}
