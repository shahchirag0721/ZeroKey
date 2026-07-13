import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlertTriangle,
  ChevronRight,
  Fingerprint,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  Lock,
  LogOut,
  Menu,
  Share2,
  ShieldCheck,
  Sparkles,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuList,
  NavigationMenuTrigger,
} from '@/components/ui/navigation-menu';
import { resolveFeaturePathToDocsPath } from '@/lib/featureDocsRouting';
import BrandLogo from '@/components/BrandLogo';

interface NavigationProps {
  isAuthenticated: boolean;
  onLogout: () => void;
}

type MegaMenuLink = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
};

type MegaMenuColumn = {
  heading: string;
  links: MegaMenuLink[];
};

type MegaMenu = {
  label: string;
  summaryTitle: string;
  summaryDescription: string;
  summaryHref: string;
  summaryCta: string;
  columns: MegaMenuColumn[];
};

const LANDING_MEGA_MENUS: MegaMenu[] = [
  {
    label: 'Why ZeroKey?',
    summaryTitle: 'Built for zero-knowledge security from day one.',
    summaryDescription: 'Client-side encryption, strong unlock controls, and secure workflows across your full password lifecycle.',
    summaryHref: '/features/zero-knowledge',
    summaryCta: 'See architecture',
    columns: [
      {
        heading: 'Core Platform',
        links: [
          {
            title: 'Password Vault',
            description: 'Store and access credentials with encrypted vault records.',
            href: '/features/password-vault',
            icon: KeyRound,
          },
          {
            title: 'Password Generator',
            description: 'Create strong randomized passwords with live strength tuning.',
            href: '/features/password-generator',
            icon: Sparkles,
          },
          {
            title: 'Passkey Support',
            description: 'Use modern passkey flows for phishing-resistant sign-in.',
            href: '/features/passkeys',
            icon: Fingerprint,
          },
        ],
      },
      {
        heading: 'Protected Flows',
        links: [
          {
            title: 'Secure Sharing',
            description: 'Share secrets via encrypted recipient-bound paths.',
            href: '/features/secure-sharing',
            icon: Share2,
          },
          {
            title: 'Emergency Access',
            description: 'Policy-gated emergency workflow with encrypted package handling.',
            href: '/features/emergency-access',
            icon: ShieldCheck,
          },
          {
            title: 'Device Trust',
            description: 'Device-bound session model for sensitive actions.',
            href: '/features/device-security',
            icon: Lock,
          },
        ],
      },
      {
        heading: 'Learn Flow',
        links: [
          {
            title: 'How It Works',
            description: 'Understand onboarding and vault usage in 3 guided steps.',
            href: '/features/onboarding-flow',
            icon: Activity,
          },
          {
            title: 'Security Deep Dive',
            description: 'Explore crypto model, lock lifecycle, and storage semantics.',
            href: '/features/security-overview',
            icon: ShieldCheck,
          },
          {
            title: 'User Stories',
            description: 'See real-world feedback and practical usage outcomes.',
            href: '/features/cross-device-access',
            icon: HelpCircle,
          },
        ],
      },
    ],
  },
  {
    label: 'Personal',
    summaryTitle: 'Personal plans for daily secure access.',
    summaryDescription: 'Start free, upgrade to Premium for advanced controls, or choose Family for multi-user sharing.',
    summaryHref: '/features/personal-plans',
    summaryCta: 'Compare plans',
    columns: [
      {
        heading: 'Plan Options',
        links: [
          {
            title: 'Free',
            description: 'Unlimited passwords, notes, generator, and basic protection.',
            href: '/features/personal-plans',
            icon: Wallet,
          },
          {
            title: 'Premium',
            description: 'Emergency access, security reports, and enhanced monitoring.',
            href: '/features/premium-plan',
            icon: Sparkles,
            badge: 'Popular',
          },
          {
            title: 'Family',
            description: 'Shared management with private member vaults and controls.',
            href: '/features/family-plan',
            icon: Share2,
          },
        ],
      },
      {
        heading: 'Included Security',
        links: [
          {
            title: 'Watchtower Reports',
            description: 'Password strength and risk analysis from your vault data.',
            href: '/features/watchtower',
            icon: ShieldCheck,
          },
          {
            title: 'Breach Awareness',
            description: 'Compromised-password and breach signal visibility.',
            href: '/features/breach-monitor',
            icon: AlertTriangle,
          },
          {
            title: 'Cross-Device Access',
            description: 'Use desktop and mobile with synced secure workflows.',
            href: '/features/cross-device-access',
            icon: Activity,
          },
        ],
      },
    ],
  },
  {
    label: 'Security',
    summaryTitle: 'Defense layers across auth, vault, and sharing.',
    summaryDescription: 'Encryption and controls are integrated in login, unlock, sharing, recovery, and session protection.',
    summaryHref: '/features/security-overview',
    summaryCta: 'Open security section',
    columns: [
      {
        heading: 'Architecture',
        links: [
          {
            title: 'AES-256 Vault Encryption',
            description: 'Vault records remain encrypted at rest with local decrypt path.',
            href: '/features/encryption-standards',
            icon: Lock,
          },
          {
            title: 'Argon2id Derivation',
            description: 'Memory-hard derivation helps resist brute-force attempts.',
            href: '/features/argon2id-kdf',
            icon: KeyRound,
          },
          {
            title: 'Zero-Knowledge Model',
            description: 'Server stores ciphertext and verifier data, not plaintext secrets.',
            href: '/features/zero-knowledge',
            icon: ShieldCheck,
          },
        ],
      },
      {
        heading: 'Operational Controls',
        links: [
          {
            title: 'Watchtower Analysis',
            description: 'Find weak, reused, and compromised credentials quickly.',
            href: '/features/watchtower',
            icon: Activity,
          },
          {
            title: 'Passkey + 2FA Layers',
            description: 'Step-up and strong auth flows for sensitive operations.',
            href: '/features/passkeys',
            icon: Fingerprint,
          },
          {
            title: 'Emergency + Recovery',
            description: 'Controlled recovery paths and emergency access governance.',
            href: '/features/recovery-controls',
            icon: LifeBuoy,
          },
        ],
      },
    ],
  },
  {
    label: 'Pricing',
    summaryTitle: 'Clear billing with monthly and yearly modes.',
    summaryDescription: 'Choose the right plan and move to secure checkout from the landing flow.',
    summaryHref: '/features/pricing-overview',
    summaryCta: 'View pricing cards',
    columns: [
      {
        heading: 'Billing Modes',
        links: [
          {
            title: 'Monthly Billing',
            description: 'Flexible monthly pricing for all supported plans.',
            href: '/features/monthly-billing',
            icon: Wallet,
          },
          {
            title: 'Yearly Billing',
            description: 'Annual mode with savings shown directly in the pricing UI.',
            href: '/features/yearly-billing',
            icon: Sparkles,
          },
          {
            title: 'Family Seats',
            description: 'Family plan and sharing-oriented usage for multiple users.',
            href: '/features/family-plan',
            icon: Share2,
          },
        ],
      },
      {
        heading: 'Checkout Path',
        links: [
          {
            title: 'Plan Selection',
            description: 'Select tier and billing cycle from pricing cards.',
            href: '/features/pricing-overview',
            icon: Activity,
          },
          {
            title: 'Secure Checkout',
            description: 'Authenticated users proceed into protected checkout flow.',
            href: '/features/secure-checkout',
            icon: Lock,
          },
          {
            title: 'Billing FAQ',
            description: 'See common plan and subscription questions.',
            href: '/features/faq-guide',
            icon: HelpCircle,
          },
        ],
      },
    ],
  },
];

function resolveLandingHref(target: string, isLandingPage: boolean) {
  const resolvedTarget = resolveFeaturePathToDocsPath(target);
  if (!resolvedTarget.startsWith('#')) return resolvedTarget;
  return isLandingPage ? resolvedTarget : `/${resolvedTarget}`;
}

export default function Navigation({ isAuthenticated, onLogout }: NavigationProps) {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 50);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const isLandingPage = location.pathname === '/';
  const isMarketingPage = isLandingPage || location.pathname.startsWith('/features/') || location.pathname.startsWith('/docs');

  const mobileLandingLinks = [
    { href: '/features/zero-knowledge', label: 'Why ZeroKey?' },
    { href: '/features/personal-plans', label: 'Personal' },
    { href: '/features/security-overview', label: 'Security' },
    { href: '/features/pricing-overview', label: 'Pricing' },
    { href: '/features/faq-guide', label: 'FAQ' },
  ];

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 custom-expo ${
        isScrolled
          ? 'bg-background/80 backdrop-blur-xl border-b border-border/50'
          : 'bg-transparent'
      }`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 lg:h-20">
          <Link to="/" className="group">
            <BrandLogo
              size="md"
              className="transition-transform duration-300 group-hover:scale-[1.03]"
              textClassName="text-xl"
            />
          </Link>

          <nav className="hidden lg:flex items-center">
            {isMarketingPage && (
              <NavigationMenu viewport={false}>
                <NavigationMenuList className="gap-1">
                  {LANDING_MEGA_MENUS.map((menu) => (
                    <NavigationMenuItem key={menu.label}>
                      <NavigationMenuTrigger className="!bg-transparent px-3 text-[0.95rem] font-semibold text-slate-300 hover:!bg-white/5 hover:!text-white data-[state=open]:!bg-white/10 data-[state=open]:!text-white">
                        {menu.label}
                      </NavigationMenuTrigger>
                      <NavigationMenuContent className="mt-3 overflow-hidden rounded-2xl border border-white/10 bg-[#070f1f]/95 shadow-[0_24px_70px_rgba(0,0,0,0.45)] backdrop-blur-xl md:w-[860px] p-0">
                        <div className="grid grid-cols-[260px_1fr]">
                          <div className="h-full border-r border-white/10 bg-gradient-to-b from-cyan-500/10 via-blue-500/5 to-transparent p-6">
                            <h3 className="text-lg font-bold text-white leading-tight">{menu.summaryTitle}</h3>
                            <p className="mt-3 text-sm text-slate-300 leading-relaxed">{menu.summaryDescription}</p>
                            <a
                              href={resolveLandingHref(menu.summaryHref, isLandingPage)}
                              className="mt-5 inline-flex items-center gap-2 rounded-xl border border-cyan-400/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold uppercase tracking-[0.12em] text-cyan-300 hover:bg-cyan-500/20"
                            >
                              {menu.summaryCta}
                              <ChevronRight className="w-3.5 h-3.5" />
                            </a>
                          </div>

                          <div className={`grid ${menu.columns.length > 2 ? 'grid-cols-3' : 'grid-cols-2'} divide-x divide-white/10`}>
                            {menu.columns.map((column) => (
                              <div key={column.heading} className="p-5">
                                <p className="text-[0.68rem] font-bold uppercase tracking-[0.16em] text-cyan-300/80">
                                  {column.heading}
                                </p>
                                <div className="mt-3 space-y-2.5">
                                  {column.links.map((link) => (
                                    <a
                                      key={link.title}
                                      href={resolveLandingHref(link.href, isLandingPage)}
                                      className="group block rounded-xl border border-white/5 bg-white/[0.02] p-3.5 hover:border-cyan-400/40 hover:bg-cyan-500/[0.08] transition-colors"
                                    >
                                      <div className="flex items-start gap-3">
                                        <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-cyan-300">
                                          <link.icon className="h-3.5 w-3.5" />
                                        </span>
                                        <div>
                                          <div className="flex items-center gap-2">
                                            <p className="text-sm font-semibold text-slate-100 group-hover:text-white">{link.title}</p>
                                            {link.badge && (
                                              <span className="rounded-full border border-emerald-400/25 bg-emerald-500/15 px-2 py-0.5 text-[0.58rem] font-bold uppercase tracking-[0.12em] text-emerald-300">
                                                {link.badge}
                                              </span>
                                            )}
                                          </div>
                                          <p className="mt-1 text-[0.76rem] leading-relaxed text-slate-400">{link.description}</p>
                                        </div>
                                      </div>
                                    </a>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </NavigationMenuContent>
                    </NavigationMenuItem>
                  ))}
                  <li className="list-none px-1">
                    <a
                      href={resolveLandingHref('/features/faq-guide', isLandingPage)}
                      className="inline-flex h-10 items-center rounded-lg px-3 text-[0.95rem] font-semibold text-slate-300 transition-colors hover:bg-white/5 hover:text-white"
                    >
                      FAQ
                    </a>
                  </li>
                </NavigationMenuList>
              </NavigationMenu>
            )}
          </nav>

          <div className="hidden lg:flex items-center gap-4">
            {isAuthenticated ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" className="gap-2">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center">
                      <User className="w-4 h-4 text-white" />
                    </div>
                    <span className="text-sm font-medium">My Vault</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem asChild>
                    <Link to="/dashboard">Dashboard</Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/dashboard/settings">Settings</Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onLogout} className="text-destructive">
                    <LogOut className="w-4 h-4 mr-2" />
                    Logout
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <>
                <Link to="/login">
                  <Button variant="ghost" className="text-sm font-medium">
                    Unlock Vault
                  </Button>
                </Link>
                <Link to="/signup">
                  <Button className="bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 text-white gap-2">
                    Get Started
                  </Button>
                </Link>
              </>
            )}
          </div>

          <button
            className="lg:hidden p-2 rounded-lg hover:bg-white/5 transition-colors"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
          >
            {isMobileMenuOpen ? (
              <X className="w-6 h-6" />
            ) : (
              <Menu className="w-6 h-6" />
            )}
          </button>
        </div>
      </div>

      <div
        className={`lg:hidden absolute top-full left-0 right-0 bg-background/95 backdrop-blur-xl border-b border-border/50 transition-all duration-300 ${
          isMobileMenuOpen ? 'opacity-100 visible' : 'opacity-0 invisible'
        }`}
      >
        <div className="px-4 py-6 space-y-4">
          {isMarketingPage && mobileLandingLinks.map((link) => (
            <a
              key={`${link.href}-${link.label}`}
              href={resolveLandingHref(link.href, isLandingPage)}
              className="block text-lg font-medium text-muted-foreground hover:text-foreground transition-colors"
              onClick={() => setIsMobileMenuOpen(false)}
            >
              {link.label}
            </a>
          ))}
          <div className="pt-4 border-t border-border/50 space-y-3">
            {isAuthenticated ? (
              <>
                <Link to="/dashboard" onClick={() => setIsMobileMenuOpen(false)}>
                  <Button className="w-full">Dashboard</Button>
                </Link>
                <Button variant="outline" className="w-full" onClick={onLogout}>
                  <LogOut className="w-4 h-4 mr-2" />
                  Logout
                </Button>
              </>
            ) : (
              <>
                <Link to="/login" onClick={() => setIsMobileMenuOpen(false)}>
                  <Button variant="outline" className="w-full">Unlock Vault</Button>
                </Link>
                <Link to="/signup" onClick={() => setIsMobileMenuOpen(false)}>
                  <Button className="w-full bg-gradient-to-r from-blue-600 to-cyan-600">
                    Get Started
                  </Button>
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
