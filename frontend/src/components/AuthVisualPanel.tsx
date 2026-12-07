import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, LockKeyhole, Pause, Play, ShieldCheck } from 'lucide-react';
import type { AuthInfoSlide } from '@/components/AuthInfoCarousel';
import BrandLogo from '@/components/BrandLogo';
import LoadingState from '@/components/LoadingState';
import AuthStoryArtwork, { AUTH_STORIES } from '@/components/marketing/AuthStoryArtwork';
import '@/styles/auth-story.css';
import '@/styles/auth-marketing.css';
import '@/styles/audit-controls.css';
import '@/styles/auth-enrollment.css';

type AuthVisualPanelProps = {
  variant?: 'login' | 'signup';
  slides: AuthInfoSlide[];
};

export function AuthHeader({ actionHref, actionLabel, prompt }: {
  actionHref: string;
  actionLabel: string;
  prompt: string;
}) {
  return (
    <header className="auth-header">
      <Link to="/" aria-label="ZeroKey home" className="auth-brand">
        <BrandLogo size="md" textClassName="auth-brand-text" iconClassName="auth-brand-icon" />
      </Link>
      <p className="auth-header-action"><span>{prompt}</span><Link to={actionHref}>{actionLabel}<ArrowRight size={15} aria-hidden="true" /></Link></p>
    </header>
  );
}

export function AuthSetupSteps({ currentStep }: { currentStep: 1 | 2 | 3 }) {
  return (
    <ol className="auth-setup-steps" aria-label="Account setup progress">
      {['Your account', 'Prepare vault', 'Recovery kit'].map((label, index) => {
        const step = index + 1;
        return (
          <li key={label} data-state={step < currentStep ? 'complete' : step === currentStep ? 'current' : 'upcoming'} aria-current={step === currentStep ? 'step' : undefined}>
            <span className="auth-setup-number" aria-hidden="true">{step < currentStep ? <Check size={12} /> : step}</span>
            <span>{label}</span>
            {step < currentStep && <span className="sr-only">completed</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function AuthProgress({ title, description, progress }: {
  title: string;
  description: string;
  progress?: number;
}) {
  return (
    <main className="auth-screen">
      <AuthHeader actionHref="/" actionLabel="Back to ZeroKey" prompt="" />
      <div className="auth-step-wrap">
        <LoadingState title={title} description={description} progress={progress} className="auth-progress" />
      </div>
    </main>
  );
}

export default function AuthVisualPanel({ variant = 'login', slides }: AuthVisualPanelProps) {
  const [activeSlide, setActiveSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [canAnimate, setCanAnimate] = useState(false);
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const desktop = window.matchMedia('(min-width: 1024px)');
    const update = () => setCanAnimate(!motion.matches && desktop.matches && !document.hidden);
    update();
    motion.addEventListener('change', update);
    desktop.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      motion.removeEventListener('change', update);
      desktop.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  useEffect(() => {
    if (paused || hovered || focused || !canAnimate || slides.length < 2) return;
    const timer = window.setInterval(() => setActiveSlide(previous => (previous + 1) % slides.length), 6500);
    return () => window.clearInterval(timer);
  }, [paused, hovered, focused, canAnimate, slides.length, activeSlide]);
  const slide = slides[activeSlide % Math.max(slides.length, 1)];
  const isSignup = variant === 'signup';
  const story = AUTH_STORIES[variant][activeSlide % 3];

  return (
    <aside className={`auth-visual auth-story${isSignup ? ' auth-visual-signup' : ''}`} aria-label="About your ZeroKey vault" aria-roledescription="carousel"
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
      <div className="auth-visual-heading" key={`heading-${activeSlide}`}>
        <p className="auth-eyebrow"><ShieldCheck size={15} /> YOUR DIGITAL LIFE, PROTECTED</p>
        <h2>{story.lead}<br /><span>{story.accent}</span></h2>
        <p>{story.caption}</p>
      </div>
      <div className="auth-illustration" key={`art-${variant}-${activeSlide}`}>
        <AuthStoryArtwork variant={variant} scene={activeSlide} />
      </div>
      {slide && (
        <div className="auth-feature">
          <div key={slide.title} className="auth-feature-copy" aria-live="off">
          <span className="auth-eyebrow">{slide.kicker}</span>
          <h3>{slide.title}</h3>
          <p>{slide.description}</p>
          </div>
          <div className="auth-feature-controls">
          <div className="auth-feature-dots" aria-label="Security highlights">
            {slides.map((item, index) => (
              <button key={item.title} type="button" aria-label={`Read about ${item.kicker || item.title}`} aria-pressed={index === activeSlide} onClick={() => setActiveSlide(index)}>
                <span />
              </button>
            ))}
          </div>
          <div className="auth-story-playback"><button type="button" className="auth-feature-next" aria-label={paused ? 'Play security highlights' : 'Pause security highlights'} aria-pressed={paused} onClick={() => setPaused(value => !value)}>{paused ? <Play size={15} /> : <Pause size={15} />}</button><button type="button" className="auth-feature-next" aria-label="Next security highlight" onClick={() => setActiveSlide((activeSlide + 1) % slides.length)}><ArrowRight size={17} /></button></div>
          </div>
        </div>
      )}
      <div className="auth-visual-footer"><LockKeyhole size={14} /><span>Encrypted on your device. Private in your vault.</span></div>
    </aside>
  );
}
