import { useEffect, useRef } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import {
  EverydaySection, MarketingCTA, MarketingFAQ, MarketingFooter, MarketingHero,
  MarketingSecurity, ProductSection, type LandingMode,
} from '@/components/marketing/MarketingSections';
import PricingSection from '@/sections/PricingSection';
import '@/styles/marketing.css';

export default function LandingPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const mainRef = useRef<HTMLElement>(null);
  const mode: LandingMode = searchParams.get('mode') === 'personal' ? 'personal' : 'business';

  const changeMode = (nextMode: LandingMode) => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('mode', nextMode);
    setSearchParams(nextParams, { preventScrollReset: true });
  };

  useEffect(() => {
    let targetId = location.pathname === '/pricing' ? 'pricing' : '';
    if (location.hash) {
      try { targetId = decodeURIComponent(location.hash.slice(1)); }
      catch { return; }
    }
    if (!targetId) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'instant', block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [location.hash, location.pathname, mode]);

  useEffect(() => {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('zk-in-view');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0, rootMargin: '0px 0px -30px 0px' });
    mainRef.current?.querySelectorAll('[data-motion]').forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return (
    <main className="zk-marketing" ref={mainRef} id="main-content">
      <MarketingHero mode={mode} onModeChange={changeMode} />
      <ProductSection mode={mode} />
      <EverydaySection mode={mode} />
      <MarketingSecurity />
      <PricingSection mode={mode} />
      <MarketingFAQ />
      <MarketingCTA mode={mode} />
      <MarketingFooter mode={mode} />
    </main>
  );
}
