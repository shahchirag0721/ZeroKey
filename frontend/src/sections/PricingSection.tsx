import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, KeyRound, ShieldCheck, Users } from 'lucide-react';
import { getAuthToken } from '@/lib/authToken';
import { PRICING_PLANS, buildPricingAuthPath, buildPricingCheckoutPath, getPlanPrice, type BillingCycle, type PricingTier } from '@/lib/pricing';
import '@/styles/marketing-pricing.css';
import DesignButton from '@/components/marketing/DesignButton';

const planDetails = {
  free: { icon: KeyRound, description: 'A secure start for your everyday essentials.', features: ['Encrypted password vault', 'Secure notes and password generator', 'Web dashboard access', 'Two-factor authentication'] },
  premium: { icon: ShieldCheck, description: 'More ways to protect what matters.', features: ['Everything in Free', 'Secure secret sharing', 'Security reports and breach signals', 'Emergency access controls'] },
  family: { icon: Users, description: 'Bring your household’s security together.', features: ['Everything in Premium', 'Family vault sharing', 'Member administration', 'Activity logs'] },
  enterprise: { icon: Users, description: 'Credential security for a growing organization.', features: ['Everything in Premium', 'Organization member management', 'Role-based access controls', 'Policies and audit visibility'] },
};

export default function PricingSection({ mode = 'business' }: { mode?: 'business' | 'personal' }) {
  const [billing, setBilling] = useState<BillingCycle>('yearly');
  const tiers: PricingTier[] = ['free', 'premium', mode === 'personal' ? 'family' : 'enterprise'];
  const authenticated = Boolean(getAuthToken());

  return (
    <section className="zk-plans" id="pricing" aria-labelledby="pricing-title">
      <div className="zk-plans-container">
        <div className="zk-plans-heading">
          <p>ROOM FOR YOUR NEXT CHAPTER</p>
          <h2 id="pricing-title">Simple plans.<br />A more secure everyday.</h2>
          <span>{mode === 'personal' ? 'Find your fit, from your first vault to a shared family space.' : 'Start with a vault. Find the right plan as your needs grow.'}</span>
        </div>
        <div className="zk-plans-controls">
          <div className="zk-plan-audience" aria-label="Pricing audience"><Link to="/pricing?mode=business#pricing" aria-current={mode === 'business' ? 'page' : undefined}>Business</Link><Link to="/pricing?mode=personal#pricing" aria-current={mode === 'personal' ? 'page' : undefined}>Personal</Link></div>
          <div className="zk-billing-switch" aria-label="Billing frequency"><button type="button" aria-pressed={billing === 'monthly'} onClick={() => setBilling('monthly')}>Monthly</button><button type="button" aria-pressed={billing === 'yearly'} onClick={() => setBilling('yearly')}>Yearly</button></div>
        </div>
        <div className="zk-plan-grid">
          {tiers.map(tier => {
            const plan = PRICING_PLANS[tier];
            const details = planDetails[tier];
            const Icon = details.icon;
            const isFree = tier === 'free';
            const isPremium = tier === 'premium';
            const href = isFree ? (authenticated ? '/dashboard' : '/signup') : (authenticated ? buildPricingCheckoutPath(tier, billing) : buildPricingAuthPath(tier, billing));
            return (
              <article key={tier} className={isPremium ? 'zk-plan-card zk-plan-highlight' : 'zk-plan-card'}>
                {isPremium && <span className="zk-plan-badge">A little extra peace of mind</span>}
                <Icon className="zk-plan-icon" size={27} strokeWidth={1.5} />
                <h3>{plan.name}</h3>
                <p className="zk-plan-description">{details.description}</p>
                <div className="zk-plan-price"><strong>${getPlanPrice(plan, billing).toFixed(isFree ? 0 : 2)}</strong><span>{isFree ? 'free' : `/ seat / ${billing === 'yearly' ? 'year' : 'month'}`}</span></div>
                <p className="zk-plan-billing">{isFree ? 'No payment needed to get started.' : `Billed ${billing === 'yearly' ? 'annually' : 'monthly'}${tier === 'enterprise' ? ' · minimum 10 seats' : tier === 'family' ? ' · minimum 2 seats' : ''}.`}</p>
                <DesignButton to={href} className="zk-plan-button" variant={isPremium ? 'blue' : 'outline'} hoverLabel={isFree ? 'Your private space' : 'Find your next chapter'}>{isFree ? 'Create a free vault' : `Choose ${tier === 'enterprise' ? 'Enterprise' : plan.name}`}</DesignButton>
                <div className="zk-plan-features"><p>{isFree ? 'Your essentials, included' : 'Make more of your vault'}</p><ul>{details.features.map(feature => <li key={feature}><Check size={16} />{feature}</li>)}</ul></div>
              </article>
            );
          })}
        </div>
        <p className="zk-pricing-note">Prices in USD. Paid prices are per seat; your seat count, currency, and final total are shown at checkout.</p>
        <Link to="/features/pricing-overview" className="zk-pricing-detail">Explore plans and billing <ArrowRight size={16} /></Link>
      </div>
    </section>
  );
}
