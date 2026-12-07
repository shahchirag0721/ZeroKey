import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Clipboard,
  Compass,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import BrandLogo from '@/components/BrandLogo';
import {
  DOCS_ARTICLES,
  DOCS_CATEGORIES,
  DOCS_DEFAULT_SLUG,
  getDocsArticle,
  getDocsArticlesByCategory,
  searchDocsArticles,
} from '@/lib/docsContent';

type DocsVisual = {
  src: string;
  alt: string;
  caption: string;
  tags: string[];
  screenshotSrc?: string;
  screenshotAlt?: string;
  screenshotCaption?: string;
};

const DEFAULT_DOCS_VISUAL: DocsVisual = {
  src: '/docs-visuals/illustration-getting-started.svg',
  alt: 'ZeroKey colorful onboarding illustration',
  caption: 'Color-rich visual guide for ZeroKey product journey.',
  tags: ['colorful svg', 'onboarding', 'visual guide'],
};

const DOCS_VISUALS_BY_CATEGORY: Record<string, DocsVisual> = {
  'getting-started': {
    src: '/docs-visuals/illustration-getting-started.svg',
    alt: 'Colorful getting started illustration',
    caption: 'Getting-started flow with multi-color onboarding blocks.',
    tags: ['svg', 'getting started', 'onboarding'],
  },
  'security-architecture': {
    src: '/docs-visuals/illustration-security-architecture.svg',
    alt: 'Colorful security architecture illustration',
    caption: 'Architecture illustration with distinct color zones and crypto chain.',
    tags: ['svg', 'security architecture', 'crypto model'],
  },
  'vault-operations': {
    src: '/docs-visuals/illustration-vault-operations.svg',
    alt: 'Colorful vault operations illustration',
    caption: 'Vault item-type operations shown using multi-color cards.',
    tags: ['svg', 'vault operations', 'item types'],
  },
  'account-protection': {
    src: '/docs-visuals/illustration-account-protection.svg',
    alt: 'Colorful account protection illustration',
    caption: 'Passkeys, recovery, devices, and lifecycle policies in vivid layout.',
    tags: ['svg', 'account protection', 'policy'],
  },
  'commercial-and-rollout': {
    src: '/docs-visuals/illustration-commercial-rollout.svg',
    alt: 'Colorful pricing rollout illustration',
    caption: 'Plan comparison and rollout checklist in bright visual style.',
    tags: ['svg', 'pricing', 'rollout'],
  },
};

const DOCS_VISUALS_BY_SLUG: Record<string, DocsVisual> = {
  'welcome-and-platform-overview': {
    src: '/docs-visuals/illustration-getting-started.svg',
    alt: 'Colorful platform overview illustration',
    caption: 'High-level platform overview with colorful onboarding map.',
    tags: ['svg', 'platform', 'overview'],
    screenshotSrc: '/docs-screens/landing.png',
    screenshotAlt: 'ZeroKey landing page screenshot',
    screenshotCaption: 'Live website capture for platform overview.',
  },
  'create-account-and-first-vault': {
    src: '/docs-visuals/illustration-getting-started.svg',
    alt: 'Colorful account creation illustration',
    caption: 'Signup-to-first-vault journey using bright visual checkpoints.',
    tags: ['svg', 'account creation', 'first vault'],
    screenshotSrc: '/docs-screens/signup.png',
    screenshotAlt: 'ZeroKey signup screenshot',
    screenshotCaption: 'Actual signup UI for create-account flow.',
  },
  'login-unlock-and-session-model': {
    src: '/docs-visuals/illustration-getting-started.svg',
    alt: 'Colorful login and unlock illustration',
    caption: 'Login/unlock sequence represented in visual onboarding track.',
    tags: ['svg', 'login', 'session'],
    screenshotSrc: '/docs-screens/login.png',
    screenshotAlt: 'ZeroKey login screenshot',
    screenshotCaption: 'Actual login screen for session and unlock context.',
  },
  'zero-knowledge-and-encryption': {
    src: '/docs-visuals/illustration-security-architecture.svg',
    alt: 'Colorful zero knowledge architecture illustration',
    caption: 'Zero-knowledge architecture with client/server color separation.',
    tags: ['svg', 'zero knowledge', 'encryption'],
    screenshotSrc: '/docs-screens/dashboard-overview.png',
    screenshotAlt: 'ZeroKey dashboard overview screenshot',
    screenshotCaption: 'Live dashboard context for architecture outcomes.',
  },
  'technical-whitepaper-code-verified': {
    src: '/docs-visuals/illustration-whitepaper.svg',
    alt: 'Colorful technical whitepaper illustration',
    caption: 'Whitepaper summary panel with implemented and pending controls.',
    tags: ['svg', 'whitepaper', 'control matrix'],
    screenshotSrc: '/docs-screens/dashboard-security.png',
    screenshotAlt: 'ZeroKey security report screenshot',
    screenshotCaption: 'Live security module used as whitepaper reference screen.',
  },
  'watchtower-and-breach-monitor': {
    src: '/docs-visuals/illustration-vault-operations.svg',
    alt: 'Colorful watchtower and breach illustration',
    caption: 'Security and breach operations represented with multi-color modules.',
    tags: ['svg', 'watchtower', 'breach'],
    screenshotSrc: '/docs-screens/dashboard-security.png',
    screenshotAlt: 'ZeroKey watchtower screenshot',
    screenshotCaption: 'Actual Watchtower screen with action panels.',
  },
  'vault-item-types-and-management': {
    src: '/docs-visuals/illustration-vault-operations.svg',
    alt: 'Colorful vault item type illustration',
    caption: 'Dedicated visual blocks for Login, Card, Identity, Note, and SSH.',
    tags: ['svg', 'vault item types', 'login card ssh'],
    screenshotSrc: '/docs-screens/dashboard-vault.png',
    screenshotAlt: 'ZeroKey vault item type screenshot',
    screenshotCaption: 'Actual vault UI with type menu for Login/Card/Identity/Note/SSH.',
  },
  'password-generator-and-history-workflow': {
    src: '/docs-visuals/illustration-vault-operations.svg',
    alt: 'Colorful generator workflow illustration',
    caption: 'Generator and hygiene flow represented in the operations visual.',
    tags: ['svg', 'generator', 'history'],
    screenshotSrc: '/docs-screens/dashboard-generator.png',
    screenshotAlt: 'ZeroKey generator screenshot',
    screenshotCaption: 'Actual password generator module screen.',
  },
  'secure-sharing-flow': {
    src: '/docs-visuals/illustration-vault-operations.svg',
    alt: 'Colorful sharing flow illustration',
    caption: 'Sharing path represented in the multi-color operations map.',
    tags: ['svg', 'sharing flow', 'recipient policy'],
    screenshotSrc: '/docs-screens/dashboard-sharing.png',
    screenshotAlt: 'ZeroKey secret sharing screenshot',
    screenshotCaption: 'Actual sharing module route capture.',
  },
  'emergency-access-flow': {
    src: '/docs-visuals/illustration-account-protection.svg',
    alt: 'Colorful emergency access illustration',
    caption: 'Emergency lifecycle aligned with account-protection visual blocks.',
    tags: ['svg', 'emergency access', 'wait window'],
    screenshotSrc: '/docs-screens/dashboard-emergency.png',
    screenshotAlt: 'ZeroKey emergency access screenshot',
    screenshotCaption: 'Actual emergency access module UI capture.',
  },
  'passkeys-2fa-recovery-and-deletion': {
    src: '/docs-visuals/illustration-account-protection.svg',
    alt: 'Colorful passkey and recovery illustration',
    caption: 'Passkey, 2FA, recovery, and deletion controls in one vivid panel.',
    tags: ['svg', 'passkeys', 'recovery'],
    screenshotSrc: '/docs-screens/dashboard-passkeys.png',
    screenshotAlt: 'ZeroKey passkeys screenshot',
    screenshotCaption: 'Actual passkeys module route screenshot.',
  },
  'devices-activity-and-policy-controls': {
    src: '/docs-visuals/illustration-account-protection.svg',
    alt: 'Colorful devices and activity illustration',
    caption: 'Device trust and activity policy controls visualized in color.',
    tags: ['svg', 'devices', 'activity'],
    screenshotSrc: '/docs-screens/dashboard-devices.png',
    screenshotAlt: 'ZeroKey devices screenshot',
    screenshotCaption: 'Actual devices page screenshot.',
  },
  'operations-console-ai-history-travel-import': {
    src: '/docs-visuals/illustration-account-protection.svg',
    alt: 'Colorful operations console illustration',
    caption: 'Operations modules mapped in a vivid policy-oriented layout.',
    tags: ['svg', 'operations console', 'import export'],
    screenshotSrc: '/docs-screens/dashboard-import-export.png',
    screenshotAlt: 'ZeroKey import export screenshot',
    screenshotCaption: 'Actual operations module screenshot from import/export route.',
  },
  'pricing-checkout-and-production-readiness': {
    src: '/docs-visuals/illustration-commercial-rollout.svg',
    alt: 'Colorful pricing and readiness illustration',
    caption: 'Pricing and readiness topics represented with distinct tier colors.',
    tags: ['svg', 'pricing checkout', 'production readiness'],
    screenshotSrc: '/docs-screens/pricing-checkout.png',
    screenshotAlt: 'ZeroKey pricing checkout screenshot',
    screenshotCaption: 'Actual pricing checkout route capture.',
  },
  'frequently-asked-questions': {
    src: '/docs-visuals/illustration-getting-started.svg',
    alt: 'Colorful faq support illustration',
    caption: 'FAQ support topics represented in onboarding-style visual map.',
    tags: ['svg', 'faq', 'support'],
    screenshotSrc: '/docs-screens/dashboard-overview.png',
    screenshotAlt: 'ZeroKey overview screenshot',
    screenshotCaption: 'Actual overview screen used as FAQ context image.',
  },
};

export default function DocsPage() {
  const { slug } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const activeSlug = slug || DOCS_DEFAULT_SLUG;
  const article = getDocsArticle(activeSlug) || getDocsArticle(DOCS_DEFAULT_SLUG);

  const searchResults = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return [];
    return searchDocsArticles(trimmed).slice(0, 10);
  }, [query]);

  const currentSections = article?.sections || [];
  const pageTitle = article?.title || 'Documentation';
  const currentVisual = article
    ? DOCS_VISUALS_BY_SLUG[article.slug] ||
      DOCS_VISUALS_BY_CATEGORY[article.categoryId] ||
      DEFAULT_DOCS_VISUAL
    : DEFAULT_DOCS_VISUAL;

  const handleSearchSelect = (nextSlug: string) => {
    setQuery('');
    navigate(`/docs/${nextSlug}`);
  };

  const handleCopyPageLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success('Page link copied.');
    } catch {
      toast.error('Unable to copy page link.');
    }
  };

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey) return;
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      event.preventDefault();
      searchInput.current?.focus();
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  useEffect(() => {
    if (!location.hash) return;
    const sectionId = decodeURIComponent(location.hash.slice(1));
    const handle = window.requestAnimationFrame(() => {
      const element = document.getElementById(sectionId);
      if (!element) return;
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      element.scrollIntoView({ behavior: reduceMotion ? 'instant' : 'smooth', block: 'start' });
    });
    return () => window.cancelAnimationFrame(handle);
  }, [activeSlug, location.hash]);

  return (
    <main className="relative min-h-screen overflow-hidden bg-card pt-24 text-foreground">
      <div className="pointer-events-none absolute -top-32 left-1/3 h-72 w-72 rounded-full bg-cyan-500/25 blur-[120px]" />
      <div className="pointer-events-none absolute top-40 -right-16 h-96 w-96 rounded-full bg-blue-600/20 blur-[130px]" />

      <div className="relative mx-auto max-w-[1600px] px-3 pb-16 sm:px-4 lg:px-6">
        <div className="rounded-2xl border border-border bg-card shadow-sm backdrop-blur-xl">
          <header className="border-b border-border px-4 py-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <Link to="/" className="inline-flex">
                  <BrandLogo
                    size="sm"
                    text="ZeroKey Docs"
                    textClassName="text-xl font-bold text-foreground bg-none bg-clip-border"
                  />
                </Link>
                <div className="hidden items-center gap-2 rounded-full border border-border bg-muted px-3 py-1.5 text-[0.72rem] font-bold uppercase tracking-[0.14em] text-cyan-700 sm:inline-flex">
                  <BookOpen className="h-3.5 w-3.5" />
                  Knowledge Base
                </div>
              </div>

              <div className="relative w-full max-w-xl sm:w-auto sm:min-w-[420px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  ref={searchInput}
                  type="search"
                  aria-label="Search ZeroKey documentation"
                  aria-keyshortcuts="Control+K Meta+K"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search docs, flows, security controls..."
                  className="h-11 w-full rounded-xl border border-border bg-card pl-10 pr-24 text-sm text-foreground outline-none ring-cyan-400/40 placeholder:text-muted-foreground focus:ring-2"
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md border border-border px-2 py-0.5 text-[0.63rem] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  Ctrl / Cmd + K
                </span>

                {searchResults.length > 0 && (
                  <div className="absolute left-0 right-0 z-30 mt-2 overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
                    {searchResults.map((result) => (
                      <button
                        key={result.slug}
                        type="button"
                        className="flex w-full items-start justify-between gap-3 border-b border-border px-3 py-3 text-left hover:bg-cyan-500/10"
                        onClick={() => handleSearchSelect(result.slug)}
                      >
                        <div>
                          <p className="text-sm font-semibold text-foreground">{result.title}</p>
                          <p className="mt-1 text-xs text-muted-foreground">{result.summary}</p>
                        </div>
                        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </header>

          <div className="grid min-h-[calc(100vh-150px)] grid-cols-1 lg:grid-cols-[300px_1fr] xl:grid-cols-[300px_1fr_280px]">
            <aside className="border-r border-border bg-card p-4 lg:sticky lg:top-24 lg:h-[calc(100vh-120px)] lg:overflow-auto">
              <div className="mb-4 flex items-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-500/10 px-3 py-2 text-xs font-bold uppercase tracking-[0.14em] text-cyan-700">
                <Compass className="h-3.5 w-3.5" />
                Docs Navigation
              </div>

              <div className="space-y-4">
                {DOCS_CATEGORIES.map((category) => {
                  const docs = getDocsArticlesByCategory(category.id);
                  return (
                    <section key={category.id} className="rounded-xl border border-border bg-muted p-3">
                      <h3 className="text-sm font-bold text-foreground">{category.title}</h3>
                      <p className="mt-1 text-[0.72rem] leading-relaxed text-muted-foreground">{category.description}</p>
                      <div className="mt-3 space-y-1.5">
                        {docs.map((doc) => {
                          const active = doc.slug === activeSlug;
                          return (
                            <Link
                              key={doc.slug}
                              to={`/docs/${doc.slug}`}
                              className={`block rounded-lg px-2.5 py-2 text-sm transition-colors ${
                                active
                                  ? 'border border-cyan-400/30 bg-cyan-500/15 text-cyan-700'
                                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                              }`}
                            >
                              {doc.title}
                            </Link>
                          );
                        })}
                      </div>
                    </section>
                  );
                })}
              </div>
            </aside>

            <article className="border-r border-border p-5 sm:p-8 lg:p-10">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-emerald-400/25 bg-emerald-500/12 px-3 py-1 text-[0.66rem] font-bold uppercase tracking-[0.14em] text-emerald-700">
                  Detailed Guide
                </span>
                {article && (
                  <span className="rounded-full border border-border bg-muted px-3 py-1 text-[0.66rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                    Updated {article.updatedAt}
                  </span>
                )}
              </div>

              <h1 className="mt-5 text-3xl font-extrabold leading-tight text-foreground sm:text-5xl">
                {pageTitle}
              </h1>

              {article && (
                <>
                  <p className="mt-5 max-w-4xl text-base leading-relaxed text-muted-foreground sm:text-lg">
                    {article.summary}
                  </p>

                  <div className="mt-4 rounded-xl border border-border bg-muted px-4 py-3 text-sm text-muted-foreground">
                    <span className="font-semibold text-foreground">Audience:</span> {article.audience}
                  </div>

                  <figure className="mt-6 overflow-hidden rounded-2xl border border-cyan-400/20 bg-card">
                    <div className="relative">
                      <img
                        src={currentVisual.src}
                        alt={currentVisual.alt}
                        loading="lazy"
                        className="h-auto w-full object-cover"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#061124] to-transparent" />
                    </div>
                    <figcaption className="px-4 pt-3 text-sm text-muted-foreground">
                      {currentVisual.caption}
                    </figcaption>
                    <div className="flex flex-wrap gap-2 px-4 pb-4 pt-2">
                      {currentVisual.tags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full border border-cyan-400/20 bg-cyan-500/10 px-2.5 py-1 text-[0.68rem] font-semibold uppercase tracking-[0.1em] text-cyan-700"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  </figure>

                  {currentVisual.screenshotSrc && (
                    <figure className="mt-5 overflow-hidden rounded-2xl border border-emerald-400/20 bg-card">
                      <div className="border-b border-border bg-emerald-500/10 px-4 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-emerald-700">
                        Live Product Screen
                      </div>
                      <img
                        src={currentVisual.screenshotSrc}
                        alt={currentVisual.screenshotAlt || 'ZeroKey product screenshot'}
                        loading="lazy"
                        className="h-auto w-full object-cover"
                      />
                      <figcaption className="px-4 py-3 text-sm text-muted-foreground">
                        {currentVisual.screenshotCaption || 'Real UI capture for this topic.'}
                      </figcaption>
                    </figure>
                  )}
                </>
              )}

              <div className="mt-10 space-y-10">
                {currentSections.map((section) => (
                  <section id={section.id} key={section.id} className="scroll-mt-28">
                    <h2 className="text-2xl font-bold text-foreground">{section.title}</h2>
                    <div className="mt-4 space-y-4">
                      {section.paragraphs.map((paragraph) => (
                        <p key={paragraph} className="text-[1.02rem] leading-relaxed text-foreground">
                          {paragraph}
                        </p>
                      ))}
                    </div>
                    {section.bullets && section.bullets.length > 0 && (
                      <ul className="mt-4 space-y-2 rounded-xl border border-border bg-card p-4">
                        {section.bullets.map((bullet) => (
                          <li key={bullet} className="flex items-start gap-2 text-sm text-foreground">
                            <span className="mt-1 inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-300" />
                            <span>{bullet}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </div>
            </article>

            <aside className="hidden p-4 xl:sticky xl:top-24 xl:block xl:h-[calc(100vh-120px)] xl:overflow-auto">
              <button
                type="button"
                onClick={handleCopyPageLink}
                className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl border border-border bg-muted px-3 py-2.5 text-sm font-semibold text-foreground hover:bg-muted"
              >
                <Clipboard className="h-4 w-4" />
                Copy page link
              </button>

              <section className="rounded-2xl border border-border bg-muted p-4">
                <h3 className="text-sm font-bold uppercase tracking-[0.12em] text-cyan-700">On This Page</h3>
                <div className="mt-3 space-y-2">
                  {currentSections.map((section) => (
                    <a
                      key={section.id}
                      href={`#${section.id}`}
                      className="block rounded-lg px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {section.title}
                    </a>
                  ))}
                </div>
              </section>

              <section className="mt-4 rounded-2xl border border-border bg-muted p-4">
                <h3 className="text-sm font-bold uppercase tracking-[0.12em] text-cyan-700">Quick Actions</h3>
                <div className="mt-3 space-y-2 text-sm">
                  <Link to="/signup" className="flex items-center justify-between rounded-lg px-2 py-1.5 text-foreground hover:bg-muted">
                    Create account
                    <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </Link>
                  <Link to="/login" className="flex items-center justify-between rounded-lg px-2 py-1.5 text-foreground hover:bg-muted">
                    Open login
                    <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </Link>
                  <a href="/#pricing" className="flex items-center justify-between rounded-lg px-2 py-1.5 text-foreground hover:bg-muted">
                    See plans
                    <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground" />
                  </a>
                </div>
              </section>

              <section className="mt-4 rounded-2xl border border-emerald-400/20 bg-emerald-500/10 p-4">
                <h3 className="text-sm font-bold uppercase tracking-[0.12em] text-emerald-700">Docs Scope</h3>
                <p className="mt-2 text-xs leading-relaxed text-emerald-700">
                  This docs center describes implemented product behavior, user flows, and security controls so users can understand the platform deeply.
                </p>
              </section>
            </aside>
          </div>
        </div>
      </div>

      {DOCS_ARTICLES.length === 0 && (
        <div className="px-6 py-20 text-center text-muted-foreground">No docs available.</div>
      )}
    </main>
  );
}
