import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Check, Sparkles, Zap, Crown } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { getAuthToken } from '@/lib/authToken';
import {
  buildPricingAuthPath,
  buildPricingCheckoutPath,
  type BillingCycle,
  type PricingTier,
} from '@/lib/pricing';

gsap.registerPlugin(ScrollTrigger);

const plans = [
  {
    tier: 'free' as PricingTier,
    name: 'Free',
    description: 'Perfect for getting started',
    monthlyPrice: 0,
    yearlyPrice: 0,
    icon: Sparkles,
    color: 'from-slate-500 to-slate-600',
    features: [
      'Unlimited passwords',
      'Secure notes',
      'Password generator',
      'Browser extension',
      'Mobile app access',
      '2FA authentication',
    ],
    cta: 'Get Started Free',
    popular: false,
  },
  {
    tier: 'premium' as PricingTier,
    name: 'Premium',
    description: 'For power users',
    monthlyPrice: 3.99,
    yearlyPrice: 39.99,
    icon: Zap,
    color: 'from-blue-500 to-cyan-500',
    features: [
      'Everything in Free',
      'Emergency access',
      'Security reports',
      'Password sharing',
      '1GB encrypted storage',
      'Priority support',
      'Dark web monitoring',
    ],
    cta: 'Start Premium Trial',
    popular: true,
  },
  {
    tier: 'family' as PricingTier,
    name: 'Family',
    description: 'Share with loved ones',
    monthlyPrice: 7.99,
    yearlyPrice: 79.99,
    icon: Crown,
    color: 'from-purple-500 to-pink-500',
    features: [
      'Everything in Premium',
      'Up to 6 family members',
      'Family vault sharing',
      'Admin controls',
      'Activity logs',
      '5GB encrypted storage',
      'Personal support',
    ],
    cta: 'Get Family Plan',
    popular: false,
  },
];

export default function PricingSection() {
  const navigate = useNavigate();
  const sectionRef = useRef<HTMLDivElement>(null);
  const [isYearly, setIsYearly] = useState(false);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.pricing-card',
        { y: 50, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.8,
          stagger: 0.15,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: sectionRef.current,
            start: 'top 70%',
            toggleActions: 'play none none none',
          },
        }
      );
    }, sectionRef);

    return () => ctx.revert();
  }, []);

  const setBillingCycle = (yearly: boolean) => {
    setIsYearly(yearly);
  };

  const handlePlanSelect = (tier: PricingTier) => {
    const billing: BillingCycle = isYearly ? 'yearly' : 'monthly';

    if (tier === 'free') {
      navigate('/login');
      return;
    }

    const checkoutPath = buildPricingCheckoutPath(tier, billing);
    if (getAuthToken()) {
      navigate(checkoutPath);
      return;
    }

    navigate(buildPricingAuthPath(tier, billing));
  };

  return (
    <section
      id="pricing"
      ref={sectionRef}
      className="relative py-24 lg:py-32 overflow-hidden"
    >
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-b from-background via-slate-900/30 to-background" />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center mb-16">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-white mb-4">
            Simple, <span className="text-gradient">Transparent</span> Pricing
          </h2>
          <p className="text-lg text-muted-foreground max-w-2xl mx-auto mb-8">
            Choose the plan that fits your needs. All plans include our core security features.
          </p>

          {/* Toggle */}
          <div className="flex items-center justify-center gap-4 mb-3">
            <div className="inline-flex items-center rounded-xl border border-white/10 bg-slate-900/50 p-1">
              <button
                type="button"
                onClick={() => setBillingCycle(false)}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                  !isYearly ? 'bg-blue-600 text-white' : 'text-muted-foreground hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle(true)}
                className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                  isYearly ? 'bg-cyan-600 text-white' : 'text-muted-foreground hover:text-white'
                }`}
              >
                Yearly
              </button>
            </div>
            {isYearly && (
              <span className="px-2 py-1 rounded-full bg-green-500/20 text-green-400 text-xs font-medium">
                Save 20%
              </span>
            )}
          </div>
        </div>

        {/* Pricing Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-8">
          {plans.map((plan, index) => (
            <div
              key={index}
              className={`pricing-card relative p-6 lg:p-8 rounded-2xl transition-all duration-300 ${
                plan.popular
                  ? 'glass-strong border-2 border-blue-500/50 scale-105 lg:scale-110 z-10'
                  : 'glass border border-white/10 hover:border-white/20'
              }`}
            >
              {/* Popular Badge */}
              {plan.popular && (
                <div className="absolute -top-4 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-gradient-to-r from-blue-500 to-cyan-500 text-white text-sm font-medium">
                  Most Popular
                </div>
              )}

              {/* Plan Header */}
              <div className="mb-6">
                <div
                  className={`w-12 h-12 rounded-xl bg-gradient-to-br ${plan.color} flex items-center justify-center mb-4`}
                >
                  <plan.icon className="w-6 h-6 text-white" />
                </div>
                <h3 className="text-xl font-bold text-white mb-1">{plan.name}</h3>
                <p className="text-sm text-muted-foreground">{plan.description}</p>
              </div>

              {/* Price */}
              <div className="mb-6">
                <div
                  className="transition-all duration-300"
                >
                  <div className="flex items-baseline gap-1">
                    <span className="text-4xl font-bold text-white">
                      ${isYearly ? plan.yearlyPrice : plan.monthlyPrice}
                    </span>
                    <span className="text-muted-foreground">
                      /{isYearly ? 'year' : 'month'}
                    </span>
                  </div>
                  {isYearly && plan.yearlyPrice > 0 && (
                    <p className="text-sm text-green-400 mt-1">
                      Save ${(plan.monthlyPrice * 12 - plan.yearlyPrice).toFixed(2)}/year
                    </p>
                  )}
                </div>
              </div>

              {/* Features */}
              <ul className="space-y-3 mb-8">
                {plan.features.map((feature, fIndex) => (
                  <li key={fIndex} className="flex items-center gap-3 text-sm text-slate-300">
                    <Check className="w-4 h-4 text-green-500 flex-shrink-0" />
                    {feature}
                  </li>
                ))}
              </ul>

              {/* CTA */}
              <Button
                onClick={() => handlePlanSelect(plan.tier)}
                className={`w-full ${
                  plan.popular
                    ? 'bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700'
                    : 'bg-white/10 hover:bg-white/20'
                }`}
                variant={plan.popular ? 'default' : 'outline'}
              >
                {plan.cta}
              </Button>
            </div>
          ))}
        </div>

        {/* Money Back Guarantee */}
        <p className="text-center text-sm text-muted-foreground mt-8">
          30-day money-back guarantee. No questions asked.
        </p>
      </div>
    </section>
  );
}
