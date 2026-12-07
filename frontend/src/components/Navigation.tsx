import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import * as NavigationMenu from '@radix-ui/react-navigation-menu';
import * as Dialog from '@radix-ui/react-dialog';
import { ArrowLeft, ArrowRight, ChevronDown, Menu, X } from 'lucide-react';
import BrandLogo from '@/components/BrandLogo';
import DesignButton from '@/components/marketing/DesignButton';
import { resolveFeatureSlugToDocsPath } from '@/lib/featureDocsRouting';
import '@/styles/marketing-navigation.css';

interface NavigationProps {
  isAuthenticated: boolean;
  onLogout: () => void;
}

const navigationMenus = [
  {
    label: 'Business', eyebrow: 'FOR YOUR TEAM',
    title: 'Good work starts with secure access.',
    description: 'Keep shared credentials organized and give your team a safer way to work.',
    href: '/?mode=business', cta: 'Explore ZeroKey for business',
    links: [
      { title: 'Business overview', description: 'A secure home for your team’s passwords.', href: '/?mode=business' },
      { title: 'Secure sharing', description: 'Share selected secrets with access controls.', href: '/features/secure-sharing' },
      { title: 'Device & session controls', description: 'See connected devices and manage access.', href: resolveFeatureSlugToDocsPath('device-security') },
      { title: 'Talk to sales', description: 'Find the right fit for your team.', href: '/sales' },
    ],
  },
  {
    label: 'Personal', eyebrow: 'FOR YOUR EVERYDAY',
    title: 'A little less to remember. A lot more peace of mind.',
    description: 'Bring your passwords, private notes, and important details together.',
    href: '/?mode=personal', cta: 'Explore ZeroKey for personal use',
    links: [
      { title: 'Personal overview', description: 'Make your digital life easier to manage.', href: '/?mode=personal' },
      { title: 'Password vault', description: 'Keep your important details in one place.', href: resolveFeatureSlugToDocsPath('password-vault') },
      { title: 'Password generator', description: 'Create strong, unique passwords.', href: '/features/password-generator' },
      { title: 'Watchtower', description: 'Find weak, reused, and compromised passwords.', href: resolveFeatureSlugToDocsPath('watchtower') },
    ],
  },
  {
    label: 'Developers', eyebrow: 'UNDER THE HOOD',
    title: 'Understand how your data is protected.',
    description: 'Explore ZeroKey’s encryption model, security controls, and technical documentation.',
    href: '/docs/technical-whitepaper-code-verified', cta: 'Read the technical whitepaper',
    links: [
      { title: 'Documentation', description: 'Guides to ZeroKey’s features and workflows.', href: '/docs' },
      { title: 'Encryption architecture', description: 'How client-side vault encryption works.', href: '/docs/zero-knowledge-and-encryption' },
      { title: 'Passkeys & recovery', description: 'Understand account access and recovery.', href: '/docs/passkeys-2fa-recovery-and-deletion' },
      { title: 'Technical whitepaper', description: 'A closer look at the security model.', href: '/docs/technical-whitepaper-code-verified' },
    ],
  },
  {
    label: 'Resources', eyebrow: 'A LITTLE HELP GOES A LONG WAY',
    title: 'Get comfortable with better security.',
    description: 'Practical guides to getting started and making the most of your vault.',
    href: '/docs', cta: 'Visit the help center',
    links: [
      { title: 'Getting started', description: 'Create your account and your first vault item.', href: '/docs/create-account-and-first-vault' },
      { title: 'Security', description: 'Learn about ZeroKey’s approach to privacy.', href: resolveFeatureSlugToDocsPath('zero-knowledge') },
      { title: 'Emergency access', description: 'Prepare for the times you need extra help.', href: resolveFeatureSlugToDocsPath('emergency-access') },
      { title: 'Contact us', description: 'Get in touch with the ZeroKey team.', href: '/contact' },
    ],
  },
];

export default function Navigation({ isAuthenticated, onLogout }: NavigationProps) {
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeMenu, setActiveMenu] = useState('');
  const [announcementVisible, setAnnouncementVisible] = useState(true);
  const [mobileGroup, setMobileGroup] = useState<string | null>(null);
  const mode = new URLSearchParams(location.search).get('mode') === 'personal' ? 'personal' : 'business';
  const pricingHref = `/pricing?mode=${mode}#pricing`;
  const closeMenus = () => { setMobileMenuOpen(false); setActiveMenu(''); setMobileGroup(null); };
  const signOut = () => { closeMenus(); onLogout(); };
  const selectedMobileMenu = navigationMenus.find(menu => menu.label === mobileGroup);

  return (
    <header className="zk-marketing-header">
      <a className="zk-marketing-skip" href="#public-page-content">Skip to main content</a>
      {announcementVisible && <div className="zk-announcement">
        <div className="zk-header-container zk-announcement-inner">
          <Link to={resolveFeatureSlugToDocsPath('zero-knowledge')} className="zk-announcement-message" onClick={closeMenus}>
            <span>Your passwords. Your privacy. Discover ZeroKey’s zero-knowledge approach.</span>
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
          <Link to={isAuthenticated ? '/dashboard' : '/login'} className="zk-announcement-signin" onClick={closeMenus}>
            {isAuthenticated ? 'Open vault' : 'Sign in'}
          </Link>
          <button type="button" className="zk-announcement-close" aria-label="Dismiss announcement" onClick={() => setAnnouncementVisible(false)}><X size={16} /></button>
        </div>
      </div>}
      <div className="zk-header-container zk-header-row">
        <Link to="/" aria-label="ZeroKey home" className="zk-header-brand" onClick={closeMenus}>
          <BrandLogo size="md" iconClassName="zk-brand-mark" textClassName="zk-brand-word" />
        </Link>
        <NavigationMenu.Root className="zk-desktop-navigation" aria-label="Main navigation" value={activeMenu} onValueChange={setActiveMenu} delayDuration={120}>
          <NavigationMenu.List className="zk-navigation-list">
            {navigationMenus.map((menu) => (
              <NavigationMenu.Item key={menu.label} value={menu.label}>
                <NavigationMenu.Trigger className="zk-navigation-trigger">
                  {menu.label}<ChevronDown size={15} aria-hidden="true" />
                </NavigationMenu.Trigger>
                <NavigationMenu.Content className="zk-navigation-dropdown">
                  <div className="zk-dropdown-intro">
                    <span className="zk-dropdown-eyebrow">{menu.eyebrow}</span>
                    <h2>{menu.title}</h2>
                    <p>{menu.description}</p>
                    <NavigationMenu.Link asChild>
                      <Link to={menu.href} onClick={closeMenus} className="zk-dropdown-cta">{menu.cta}<ArrowRight size={17} aria-hidden="true" /></Link>
                    </NavigationMenu.Link>
                  </div>
                  <div className="zk-dropdown-links">
                    {menu.links.map((link) => (
                      <NavigationMenu.Link key={link.title} asChild>
                        <Link to={link.href} onClick={closeMenus} className="zk-dropdown-link">
                          <span>{link.title}<ArrowRight size={16} aria-hidden="true" /></span>
                          <p>{link.description}</p>
                        </Link>
                      </NavigationMenu.Link>
                    ))}
                  </div>
                </NavigationMenu.Content>
              </NavigationMenu.Item>
            ))}
            <NavigationMenu.Item>
              <NavigationMenu.Link asChild><Link to={pricingHref} className="zk-navigation-trigger" onClick={closeMenus}>Pricing</Link></NavigationMenu.Link>
            </NavigationMenu.Item>
          </NavigationMenu.List>
        </NavigationMenu.Root>
        <div className="zk-header-actions">
          {isAuthenticated ? (
            <>
              <button type="button" className="zk-header-text-link" onClick={signOut}>Sign out</button>
              <DesignButton to="/dashboard" className="zk-header-primary" onClick={closeMenus} arrow={false}>Open your vault</DesignButton>
            </>
          ) : (
            <>
              <Link to="/sales" className="zk-header-text-link" onClick={closeMenus}>Talk to sales</Link>
              <DesignButton to="/signup" className="zk-header-primary" onClick={closeMenus} arrow={false}>Create your vault</DesignButton>
            </>
          )}
        </div>
        <Dialog.Root open={mobileMenuOpen} onOpenChange={open => { setMobileMenuOpen(open); if (!open) setMobileGroup(null); }}>
          <Dialog.Trigger asChild>
            <button type="button" className="zk-mobile-trigger" aria-label="Open navigation"><Menu size={25} aria-hidden="true" /></button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="zk-mobile-overlay" />
            <Dialog.Content className="zk-mobile-panel" aria-describedby={undefined}>
              <div className="zk-mobile-panel-heading">
                <Dialog.Title className="zk-mobile-title">Explore ZeroKey</Dialog.Title>
                <Dialog.Close asChild><button type="button" className="zk-mobile-close" aria-label="Close navigation"><X size={24} aria-hidden="true" /></button></Dialog.Close>
              </div>
              <nav aria-label={selectedMobileMenu ? `${selectedMobileMenu.label} navigation` : 'Mobile navigation'} className="zk-mobile-links" key={mobileGroup || 'main'}>
                {selectedMobileMenu ? <>
                  <button type="button" className="zk-mobile-back" onClick={() => setMobileGroup(null)}><ArrowLeft size={18} /> All sections</button>
                  <h2>{selectedMobileMenu.label}</h2>
                  {selectedMobileMenu.links.map(link => <Link key={link.title} to={link.href} onClick={closeMenus} className="zk-mobile-plain-link">{link.title}<ArrowRight size={18} /></Link>)}
                </> : <>
                  {navigationMenus.map(menu => <button type="button" className="zk-mobile-plain-link" key={menu.label} onClick={() => setMobileGroup(menu.label)}>{menu.label}<ArrowRight size={18} /></button>)}
                  <Link to={pricingHref} className="zk-mobile-plain-link" onClick={closeMenus}>Pricing</Link>
                  <Link to="/sales" className="zk-mobile-plain-link" onClick={closeMenus}>Talk to sales</Link>
                </>}
              </nav>
              <div className="zk-mobile-actions">
                {isAuthenticated ? (
                  <>
                    <DesignButton to="/dashboard" onClick={closeMenus}>Open your vault</DesignButton>
                    <button type="button" className="zk-mobile-signin" onClick={signOut}>Sign out</button>
                  </>
                ) : (
                  <>
                    <DesignButton to="/signup" onClick={closeMenus}>Create your vault</DesignButton>
                    <Link to="/login" className="zk-mobile-signin" onClick={closeMenus}>Sign in to ZeroKey</Link>
                  </>
                )}
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </div>
    </header>
  );
}
