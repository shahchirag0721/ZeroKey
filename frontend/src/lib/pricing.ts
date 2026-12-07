export type PricingTier = 'free' | 'premium' | 'family' | 'enterprise';
export type BillingCycle = 'monthly' | 'yearly';

export type PricingPlan = {
  tier: PricingTier;
  name: string;
  description: string;
  monthlyPrice: number;
  yearlyPrice: number;
  tagline: string;
  features: string[];
  checkoutHighlights: string[];
  cta: string;
  popular?: boolean;
};

export const PRICING_PLANS: Record<PricingTier, PricingPlan> = {
  free: {
    tier: 'free',
    name: 'Free',
    description: 'Perfect for getting started',
    monthlyPrice: 0,
    yearlyPrice: 0,
    tagline: 'Good for basic password protection',
    features: [
      'Unlimited passwords',
      'Secure notes',
      'Password generator',
      'Web dashboard access',
      'Device/session controls',
      '2FA authentication',
    ],
    checkoutHighlights: [
      'Unlimited passwords',
      'Secure notes',
      'Basic vault sync',
    ],
    cta: 'Get Started Free',
  },
  premium: {
    tier: 'premium',
    name: 'Premium',
    description: 'For power users',
    monthlyPrice: 3.99,
    yearlyPrice: 39.99,
    tagline: 'Advanced security and sharing',
    features: [
      'Everything in Free',
      'Emergency access',
      'Security reports',
      'Password sharing',
      '1GB encrypted storage',
      'Priority support',
      'Dark web monitoring',
    ],
    checkoutHighlights: [
      'Everything in Free',
      'Emergency access and secure sharing',
      '1GB encrypted storage',
      'Dark web monitoring',
      'Priority support',
    ],
    cta: 'Start Premium Trial',
    popular: true,
  },
  family: {
    tier: 'family',
    name: 'Family',
    description: 'Share with loved ones',
    monthlyPrice: 7.99,
    yearlyPrice: 79.99,
    tagline: 'Shared protection for your household',
    features: [
      'Everything in Premium',
      'Up to 6 family members',
      'Family vault sharing',
      'Admin controls',
      'Activity logs',
      '5GB encrypted storage',
      'Personal support',
    ],
    checkoutHighlights: [
      'Everything in Premium',
      'Up to 6 family members',
      'Shared family vaults',
      '5GB encrypted storage',
      'Admin controls and activity logs',
    ],
    cta: 'Get Family Plan',
  },
  enterprise: {
    tier: 'enterprise',
    name: 'Enterprise Suite',
    description: 'Custom identity and security controls for enterprise teams',
    monthlyPrice: 9.99,
    yearlyPrice: 99.99,
    tagline: 'Enterprise controls for scaled credential security',
    features: [
      'Everything in Premium',
      'SSO and SAML rollout planning',
      'Custom RBAC controls',
      'SIEM audit log streaming',
      'Dedicated customer success',
      'SOC 2 and ISO 27001 evidence preparation',
      'Custom SLA and shared vaults',
    ],
    checkoutHighlights: [
      'Everything in Business Teams',
      'SSO and SAML rollout planning',
      'Custom role-based access controls',
      'SIEM audit log streaming',
      'Dedicated customer success',
    ],
    cta: 'Get Enterprise Suite',
  },
};

export function parsePricingTier(raw: string | null | undefined, fallback: PricingTier = 'free'): PricingTier {
  const safe = String(raw || '').trim().toLowerCase();
  if (safe === 'premium' || safe === 'family' || safe === 'free' || safe === 'enterprise') return safe;
  return fallback;
}

export function parseBillingCycle(raw: string | null | undefined, fallback: BillingCycle = 'monthly'): BillingCycle {
  const safe = String(raw || '').trim().toLowerCase();
  if (safe === 'monthly' || safe === 'yearly') return safe;
  return fallback;
}

export function getPlanPrice(plan: PricingPlan, billing: BillingCycle) {
  return billing === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
}

export function buildPricingAuthPath(tier: PricingTier, billing: BillingCycle) {
  return `/pricing/auth?plan=${encodeURIComponent(tier)}&billing=${encodeURIComponent(billing)}`;
}

export function buildPricingCheckoutPath(tier: PricingTier, billing: BillingCycle) {
  return `/pricing/checkout?plan=${encodeURIComponent(tier)}&billing=${encodeURIComponent(billing)}`;
}
