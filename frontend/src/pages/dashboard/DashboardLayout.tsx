import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import * as MobileDialog from '@radix-ui/react-dialog';
import { AuthCooldownNotice } from '@/components/auth/AuthCooldown';
import { useAuthCooldown } from '@/hooks/useAuthCooldown';
import { ArrowUpRight, ChevronDown, ChevronRight, ChevronsUpDown, CornerDownLeft } from 'lucide-react';
import '@/styles/workspace.css';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Vault,
  KeyRound,
  ShieldCheck,
  Settings,
  Smartphone,
  History,
  LogOut,
  Menu,
  X,
  Search,
  Bell,
  User,
  Lock,
  Eye,
  EyeOff,
  Fingerprint,
  Shield,
  Brain,
  Share2,
  Clock,
  Plane,
  LifeBuoy,
  Upload,
  HelpCircle,
  Building2,
  Users
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import BrandLogo from '@/components/BrandLogo';
import { ORGANIZATION_HOME_PAGES } from '@/lib/organizationHomeNavigation';
import LoadingState from '@/components/LoadingState';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { onUserProfileUpdated, readStoredUserProfile } from '@/lib/userProfile';
import {
  onSecurityPreferencesUpdated,
  readSecurityPreferences,
  writeSecurityPreferences,
} from '@/lib/securityPreferences';
import { isWebQuickUnlockAllowed } from '@/lib/quickUnlockPolicy';
import { fetchSecurityPreferencesFromServer } from '@/lib/securityPreferencesApi';
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationRecord,
} from '@/lib/notificationsApi';
import {
  formatAccountKey,
  isValidNormalizedAccountKey,
  normalizeAccountKeyInput,
  readAccountKeyForEmail,
  saveAccountKeyForEmail,
} from '@/lib/accountKey';
import { DUAL_SECRET_KDF_ALGORITHM, getStoredVaultKdfMaterial } from '@/lib/vaultCrypto';
import {
  ORGANIZATION_SECTION_ROLES,
  ORGANIZATION_WORKSPACE_CONTEXT_EVENT,
  ORGANIZATION_WORKSPACE_CONTEXT_STORAGE_KEY,
  readOrganizationWorkspaceContext,
  type OrganizationWorkspaceRole,
} from '@/lib/organizationWorkspaceContext';

interface DashboardLayoutProps {
  onLogout: () => void;
}

const personalSidebarLinks = [
  {
    href: '/dashboard',
    label: 'Overview',
    icon: LayoutDashboard,
    color: 'text-blue-700',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    shadow: 'shadow-blue-500/20',
    gradient: 'from-blue-500 to-indigo-600'
  },
  {
    href: '/dashboard/vault',
    label: 'Vault',
    icon: Vault,
    color: 'text-emerald-700',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    shadow: 'shadow-emerald-500/20',
    gradient: 'from-emerald-500 to-teal-600'
  },
  {
    href: '/dashboard/generator',
    label: 'Generator',
    icon: KeyRound,
    color: 'text-indigo-700',
    bg: 'bg-indigo-500/10',
    border: 'border-indigo-500/20',
    shadow: 'shadow-indigo-500/20',
    gradient: 'from-indigo-500 to-blue-600'
  },
  {
    href: '/dashboard/passkeys',
    label: 'Passkeys',
    icon: Fingerprint,
    color: 'text-cyan-700',
    bg: 'bg-cyan-500/10',
    border: 'border-cyan-500/20',
    shadow: 'shadow-cyan-500/20',
    gradient: 'from-cyan-500 to-blue-600'
  },
  {
    href: '/dashboard/security',
    label: 'Security',
    icon: ShieldCheck,
    color: 'text-emerald-700',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    shadow: 'shadow-emerald-500/20',
    gradient: 'from-emerald-500 to-teal-600'
  },
  {
    href: '/dashboard/breach-monitor',
    label: 'Breach Monitor',
    icon: Shield,
    color: 'text-rose-700',
    bg: 'bg-rose-500/10',
    border: 'border-rose-500/20',
    shadow: 'shadow-rose-500/20',
    gradient: 'from-rose-500 to-red-600'
  },
  {
    href: '/dashboard/ai-advisor',
    label: 'Security Advisor',
    icon: Brain,
    color: 'text-violet-700',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/20',
    shadow: 'shadow-violet-500/20',
    gradient: 'from-violet-500 to-purple-600'
  },
  {
    href: '/dashboard/password-history',
    label: 'History',
    icon: History,
    color: 'text-muted-foreground',
    bg: 'bg-slate-500/10',
    border: 'border-slate-500/20',
    shadow: 'shadow-slate-500/20',
    gradient: 'from-slate-500 to-card'
  },
  {
    href: '/dashboard/travel-mode',
    label: 'Travel Mode',
    icon: Plane,
    color: 'text-orange-700',
    bg: 'bg-orange-500/10',
    border: 'border-orange-500/20',
    shadow: 'shadow-orange-500/20',
    gradient: 'from-orange-500 to-amber-600'
  },
  {
    href: '/dashboard/secret-sharing',
    label: 'Share',
    icon: Share2,
    color: 'text-pink-700',
    bg: 'bg-pink-500/10',
    border: 'border-pink-500/20',
    shadow: 'shadow-pink-500/20',
    gradient: 'from-pink-500 to-rose-600'
  },
  {
    href: '/dashboard/emergency-access',
    label: 'Emergency',
    icon: LifeBuoy,
    color: 'text-red-700',
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    shadow: 'shadow-red-500/20',
    gradient: 'from-red-500 to-orange-600'
  },
  {
    href: '/dashboard/import-export',
    label: 'Import/Export',
    icon: Upload,
    color: 'text-lime-400',
    bg: 'bg-lime-500/10',
    border: 'border-lime-500/20',
    shadow: 'shadow-lime-500/20',
    gradient: 'from-lime-500 to-emerald-600'
  },
  {
    href: '/dashboard/devices',
    label: 'Devices',
    icon: Smartphone,
    color: 'text-sky-700',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/20',
    shadow: 'shadow-sky-500/20',
    gradient: 'from-sky-500 to-blue-600'
  },
  {
    href: '/dashboard/activity',
    label: 'Activity',
    icon: Clock,
    color: 'text-yellow-700',
    bg: 'bg-yellow-500/10',
    border: 'border-yellow-500/20',
    shadow: 'shadow-yellow-500/20',
    gradient: 'from-yellow-500 to-amber-600'
  },
  {
    href: '/dashboard/settings',
    label: 'Settings',
    icon: Settings,
    color: 'text-muted-foreground',
    bg: 'bg-slate-500/10',
    border: 'border-slate-500/20',
    shadow: 'shadow-slate-500/20',
    gradient: 'from-slate-500 to-card'
  },
];

type SidebarNavLink = {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  color: string;
  bg: string;
  border: string;
  shadow: string;
  gradient: string;
};

type OrganizationMainNavLink = SidebarNavLink & {
  tabs: string[];
  visibleFor: OrganizationWorkspaceRole[];
};

const organizationSidebarLinks: OrganizationMainNavLink[] = [
  {
    ...ORGANIZATION_HOME_PAGES.dashboard,
    tabs: [...ORGANIZATION_HOME_PAGES.dashboard.tabs],
    color: 'text-blue-700',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    shadow: 'shadow-blue-500/20',
    gradient: 'from-blue-500 to-indigo-600',
    visibleFor: ORGANIZATION_SECTION_ROLES.overview,
  },
  {
    ...ORGANIZATION_HOME_PAGES.overview,
    color: 'text-blue-700',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    shadow: 'shadow-blue-500/20',
    gradient: 'from-blue-500 to-indigo-600',
    tabs: [...ORGANIZATION_HOME_PAGES.overview.tabs],
    visibleFor: ORGANIZATION_SECTION_ROLES.overview,
  },
  {
    href: '/dashboard/organization?tab=members',
    label: 'Access',
    icon: Users,
    color: 'text-violet-700',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/20',
    shadow: 'shadow-violet-500/20',
    gradient: 'from-violet-500 to-purple-600',
    tabs: ['members', 'roles', 'groups', 'invite-revoke', 'approvals', 'offboarding'],
    visibleFor: ORGANIZATION_SECTION_ROLES.access,
  },
  {
    href: '/dashboard/organization?tab=shared-vaults',
    label: 'Vaults',
    icon: Vault,
    color: 'text-emerald-700',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    shadow: 'shadow-emerald-500/20',
    gradient: 'from-emerald-500 to-teal-600',
    tabs: ['shared-vaults', 'items'],
    visibleFor: ORGANIZATION_SECTION_ROLES.vaults,
  },
  {
    href: '/dashboard/organization?tab=security-center',
    label: 'Security',
    icon: ShieldCheck,
    color: 'text-amber-700',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    shadow: 'shadow-amber-500/20',
    gradient: 'from-amber-500 to-orange-600',
    tabs: ['security-center', 'policies', 'policy-engine', 'reports', 'audit-logs'],
    visibleFor: ORGANIZATION_SECTION_ROLES.security,
  },
  {
    href: '/dashboard/organization?tab=identity',
    label: 'Identity & Lifecycle',
    icon: Fingerprint,
    color: 'text-sky-700',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/20',
    shadow: 'shadow-sky-500/20',
    gradient: 'from-sky-500 to-blue-600',
    tabs: ['identity', 'device-sessions', 'business-continuity', 'integrations'],
    visibleFor: ORGANIZATION_SECTION_ROLES.identityLifecycle,
  },
  {
    href: '/dashboard/organization?tab=settings',
    label: 'Settings',
    icon: Settings,
    color: 'text-muted-foreground',
    bg: 'bg-slate-500/10',
    border: 'border-slate-500/20',
    shadow: 'shadow-slate-500/20',
    gradient: 'from-slate-500 to-card',
    tabs: ['settings'],
    visibleFor: ORGANIZATION_SECTION_ROLES.settings,
  },
];

const adminSidebarLinks: OrganizationMainNavLink[] = [
  {
    href: '/dashboard/admin?tab=dashboard',
    label: 'Overview',
    icon: LayoutDashboard,
    color: 'text-blue-700',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    shadow: 'shadow-blue-500/20',
    gradient: 'from-blue-500 to-indigo-600',
    tabs: ['dashboard'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
  {
    href: '/dashboard/admin?tab=members-admin',
    label: 'People & Roles',
    icon: Users,
    color: 'text-violet-700',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/20',
    shadow: 'shadow-violet-500/20',
    gradient: 'from-violet-500 to-purple-600',
    tabs: ['members-admin', 'groups-admin'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
  {
    href: '/dashboard/admin?tab=policies',
    label: 'Policy',
    icon: ShieldCheck,
    color: 'text-amber-700',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    shadow: 'shadow-amber-500/20',
    gradient: 'from-amber-500 to-orange-600',
    tabs: ['policies'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
  {
    href: '/dashboard/admin?tab=approvals-exceptions',
    label: 'Approvals',
    icon: Shield,
    color: 'text-indigo-700',
    bg: 'bg-indigo-500/10',
    border: 'border-indigo-500/20',
    shadow: 'shadow-indigo-500/20',
    gradient: 'from-indigo-500 to-blue-600',
    tabs: ['approvals-exceptions'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
  {
    href: '/dashboard/admin?tab=identity-integrations',
    label: 'Identity',
    icon: Fingerprint,
    color: 'text-sky-700',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/20',
    shadow: 'shadow-sky-500/20',
    gradient: 'from-sky-500 to-blue-600',
    tabs: ['identity-integrations'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
  {
    href: '/dashboard/admin?tab=audit-logs',
    label: 'Evidence',
    icon: History,
    color: 'text-emerald-700',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    shadow: 'shadow-emerald-500/20',
    gradient: 'from-emerald-500 to-teal-600',
    tabs: ['audit-logs'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
  {
    href: '/dashboard/admin?tab=recovery-continuity',
    label: 'Continuity',
    icon: LifeBuoy,
    color: 'text-sky-700',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/20',
    shadow: 'shadow-sky-500/20',
    gradient: 'from-sky-500 to-blue-600',
    tabs: ['recovery-continuity'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
  {
    href: '/dashboard/admin?tab=billing',
    label: 'Seat Governance',
    icon: Upload,
    color: 'text-cyan-700',
    bg: 'bg-cyan-500/10',
    border: 'border-cyan-500/20',
    shadow: 'shadow-cyan-500/20',
    gradient: 'from-cyan-500 to-blue-600',
    tabs: ['billing'],
    visibleFor: ['owner'],
  },
  {
    href: '/dashboard/admin?tab=integrations',
    label: 'Monitoring & SIEM',
    icon: Share2,
    color: 'text-rose-700',
    bg: 'bg-rose-500/10',
    border: 'border-rose-500/20',
    shadow: 'shadow-rose-500/20',
    gradient: 'from-rose-500 to-pink-600',
    tabs: ['integrations'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
];

function isSidebarLinkActive(currentPathname: string, currentSearch: string, href: string) {
  const current = `${currentPathname}${currentSearch}`;
  if (!href.includes('?')) {
    return currentPathname === href;
  }
  if (current === href) {
    return true;
  }
  // Default org landing should map to overview tab.
  if (href.endsWith('?tab=overview') && currentPathname === '/dashboard/organization' && !currentSearch) {
    return true;
  }
  return false;
}

function isOrganizationSidebarLinkActive(
  currentPathname: string,
  currentSearch: string,
  link: OrganizationMainNavLink,
) {
  if (isSidebarLinkActive(currentPathname, currentSearch, link.href)) {
    return true;
  }
  if (currentPathname !== '/dashboard/organization') {
    return false;
  }
  const currentTab = new URLSearchParams(currentSearch).get('tab') || 'overview';
  return link.tabs.includes(currentTab);
}

function isAdminSidebarLinkActive(
  currentPathname: string,
  currentSearch: string,
  link: OrganizationMainNavLink,
) {
  if (isSidebarLinkActive(currentPathname, currentSearch, link.href)) {
    return true;
  }
  if (currentPathname !== '/dashboard/admin') {
    return false;
  }
  const currentTab = new URLSearchParams(currentSearch).get('tab') || 'dashboard';
  return link.tabs.includes(currentTab);
}

function formatNotificationTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  const diffMs = Date.now() - date.getTime();
  const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

function getNotificationSeverityClass(severity: string) {
  const normalized = String(severity || '').toLowerCase();
  if (normalized === 'critical') return 'border-rose-500/30 bg-rose-500/10 text-rose-700';
  if (normalized === 'warning') return 'border-amber-500/30 bg-amber-500/10 text-amber-700';
  if (normalized === 'success') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700';
  return 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700';
}

function extractNotificationRoute(notification: NotificationRecord): string | null {
  const route = notification.payload?.route;
  if (typeof route !== 'string') return null;
  const trimmed = route.trim();
  if (!trimmed.startsWith('/dashboard')) return null;
  return trimmed;
}

export default function DashboardLayout({ onLogout }: DashboardLayoutProps) {
  const {
    isUnlocked,
    hasVaultCredentials,
    hasQuickUnlockPin,
    canQuickUnlockWithPin,
    quickUnlockNeedsFullUnlock,
    quickUnlockBlockedByHighSecurity,
    unlock,
    unlockWithPin,
    lock,
  } = useVaultKey();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [masterPassword, setMasterPassword] = useState('');
  const [unlockAccountKey, setUnlockAccountKey] = useState('');
  const [unlockPin, setUnlockPin] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showAccountKey, setShowAccountKey] = useState(false);
  const [unlockMethod, setUnlockMethod] = useState<'pin' | 'master'>('master');
  const [isDeriving, setIsDeriving] = useState(false);
  const [userProfile, setUserProfile] = useState(() => readStoredUserProfile());
  const vaultCooldown = useAuthCooldown('local-vault', userProfile.email);
  const [securityPreferences, setSecurityPreferences] = useState(() => readSecurityPreferences());
  const [notificationItems, setNotificationItems] = useState<NotificationRecord[]>([]);
  const [notificationUnreadCount, setNotificationUnreadCount] = useState(0);
  const [isNotificationLoading, setIsNotificationLoading] = useState(false);
  const [isNotificationMenuOpen, setIsNotificationMenuOpen] = useState(false);
  const [organizationWorkspaceRole, setOrganizationWorkspaceRole] = useState<OrganizationWorkspaceRole>(() => {
    const context = readOrganizationWorkspaceContext();
    return context.organizationId ? context.role : 'member';
  });
  const location = useLocation();
  const navigate = useNavigate();
  const isOrganizationWorkspace = location.pathname.startsWith('/dashboard/organization');
  const isAdminWorkspace = location.pathname.startsWith('/dashboard/admin');
  const workspace = isOrganizationWorkspace ? 'organization' : isAdminWorkspace ? 'admin' : 'personal';
  const mobileNavScroll = useRef({ personal: 0, organization: 0, admin: 0 });
  const mobileMenuButton = useRef<HTMLButtonElement>(null);
  const restoreMobileNav = useCallback((nav: HTMLElement | null) => {
    if (nav) nav.scrollTop = mobileNavScroll.current[workspace];
  }, [workspace]);
  const sidebarLinks = personalSidebarLinks;
  const brandHomeHref = isOrganizationWorkspace
    ? '/dashboard/organization?tab=overview'
    : isAdminWorkspace
      ? '/dashboard/admin?tab=dashboard'
      : '/dashboard';
  const workspaceStatusLabel = isOrganizationWorkspace
    ? 'Organization Active'
    : isAdminWorkspace
      ? 'Admin Console Active'
      : 'Vault unlocked';
  const workspaceStatusNote = isOrganizationWorkspace
    ? 'Workspace v2'
    : isAdminWorkspace
      ? 'Workspace v2'
      : 'Master key available locally';
  const quickUnlockAllowed = isWebQuickUnlockAllowed();
  useLayoutEffect(() => {
    const root = document.documentElement;
    const previousSurface = root.dataset.appSurface;
    root.dataset.appSurface = 'workspace';
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
    return () => {
      if (previousSurface === undefined) delete root.dataset.appSurface;
      else root.dataset.appSurface = previousSurface;
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    };
  }, []);
  const canUseQuickPinUnlock = quickUnlockAllowed
    && securityPreferences.pinUnlock
    && hasQuickUnlockPin
    && canQuickUnlockWithPin;
  const vaultMaterial = getStoredVaultKdfMaterial();
  const requiresAccountKey = vaultMaterial?.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
  useEffect(() => {
    if (isUnlocked || !requiresAccountKey || unlockAccountKey.trim() || !userProfile.email) return;
    const storedAccountKey = readAccountKeyForEmail(userProfile.email);
    const normalizedAccountKey = normalizeAccountKeyInput(storedAccountKey);
    if (!isValidNormalizedAccountKey(normalizedAccountKey)) return;
    setUnlockAccountKey(formatAccountKey(normalizedAccountKey));
  }, [isUnlocked, requiresAccountKey, unlockAccountKey, userProfile.email]);
  const visibleOrganizationSidebarLinks = useMemo(
    () => organizationSidebarLinks.filter((link) => link.visibleFor.includes(organizationWorkspaceRole)),
    [organizationWorkspaceRole],
  );

  useEffect(() => onUserProfileUpdated(() => setUserProfile(readStoredUserProfile())), []);
  useEffect(() => onSecurityPreferencesUpdated((prefs) => setSecurityPreferences(prefs)), []);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const syncRole = () => {
      const context = readOrganizationWorkspaceContext();
      setOrganizationWorkspaceRole(context.organizationId ? context.role : 'member');
    };
    syncRole();
    const onContextEvent = () => syncRole();
    const onStorage = (event: StorageEvent) => {
      if (event.key !== ORGANIZATION_WORKSPACE_CONTEXT_STORAGE_KEY) return;
      syncRole();
    };
    window.addEventListener(ORGANIZATION_WORKSPACE_CONTEXT_EVENT, onContextEvent as EventListener);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(ORGANIZATION_WORKSPACE_CONTEXT_EVENT, onContextEvent as EventListener);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    const email = String(readStoredUserProfile().email || '').trim();
    if (!email) return;
    const storedKey = readAccountKeyForEmail(email);
    if (storedKey) {
      setUnlockAccountKey(storedKey);
    }
  }, []);

  useEffect(() => {
    const email = String(userProfile.email || '').trim();
    if (!email) return;
    const storedKey = readAccountKeyForEmail(email);
    if (storedKey) {
      setUnlockAccountKey(storedKey);
    }
  }, [userProfile.email]);

  useLayoutEffect(() => {
    // A workspace switch opens a new section. Navigation inside it keeps the scroll position.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [workspace]);

  useEffect(() => {
    setUnlockMethod(canUseQuickPinUnlock ? 'pin' : 'master');
  }, [canUseQuickPinUnlock]);

  useEffect(() => {
    let cancelled = false;
    let syncInFlight = false;

    const syncSecurityPreferences = async () => {
      if (syncInFlight) return;
      syncInFlight = true;
      try {
        const remote = await fetchSecurityPreferencesFromServer();
        if (!remote || cancelled) return;
        const merged = writeSecurityPreferences(remote);
        if (!cancelled) {
          setSecurityPreferences(merged);
        }
      } catch {
        // Keep local values if remote sync is unavailable.
      } finally {
        syncInFlight = false;
      }
    };

    void syncSecurityPreferences();
    const onFocus = () => {
      void syncSecurityPreferences();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncSecurityPreferences();
      }
    };
    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void syncSecurityPreferences();
    }, 45000);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const loadNotificationInbox = useCallback(async (silent = true) => {
    try {
      if (!silent) setIsNotificationLoading(true);
      const recent = await fetchNotifications({ status: 'all', limit: 24 });
      const recentUnread = recent.notifications.filter((notification) => !notification.isRead);
      setNotificationItems(recent.notifications);
      setNotificationUnreadCount(recent.unreadCount);

      if (recentUnread.length < recent.unreadCount) {
        const unread = await fetchNotifications({ status: 'unread', limit: 200 });
        setNotificationItems([...unread.notifications, ...recent.notifications.filter((notification) => notification.isRead)]);
        setNotificationUnreadCount(unread.unreadCount);
      }
    } catch {
      if (!silent) {
        toast.error('Unable to load notifications right now.');
      }
    } finally {
      if (!silent) setIsNotificationLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let syncInFlight = false;

    const syncNotifications = async (silent = true) => {
      if (cancelled) return;
      if (syncInFlight) return;
      syncInFlight = true;
      await loadNotificationInbox(silent);
      syncInFlight = false;
    };

    void syncNotifications(true);

    const onFocus = () => {
      void syncNotifications(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncNotifications(true);
      }
    };
    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void syncNotifications(true);
    }, 45000);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadNotificationInbox]);

  useEffect(() => {
    let timeoutId = 0;

    const scheduleMidnightReset = () => {
      const now = new Date();
      const nextMidnight = new Date(now);
      nextMidnight.setHours(24, 0, 0, 0);
      const delayMs = Math.max(1000, nextMidnight.getTime() - now.getTime());
      timeoutId = window.setTimeout(() => {
        setNotificationItems([]);
        setNotificationUnreadCount(0);
        scheduleMidnightReset();
      }, delayMs);
    };

    scheduleMidnightReset();

    return () => {
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
    };
  }, []);

  useEffect(() => {
    if (!isUnlocked || !securityPreferences.autoLock) return undefined;

    const timeoutMs = securityPreferences.autoLockMinutes * 60 * 1000;
    let timeoutId: number | null = null;
    let lastActivityAt = Date.now();
    let autoLocked = false;

    const checkIdleDeadline = () => {
      if (autoLocked) return;
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      const remainingMs = timeoutMs - (Date.now() - lastActivityAt);
      if (remainingMs > 0) {
        timeoutId = window.setTimeout(checkIdleDeadline, remainingMs);
        return;
      }
      timeoutId = null;
      autoLocked = true;
      lock();
      setMasterPassword('');
      setUnlockPin('');
      setShowPassword(false);
      toast.info(`Vault auto-locked after ${securityPreferences.autoLockMinutes} minute(s) of inactivity.`);
    };

    const markActivity = (event: Event) => {
      if (!event.isTrusted || autoLocked || document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastActivityAt >= timeoutMs) {
        // The browser may have delayed the timer while the tab was inactive.
        checkIdleDeadline();
        return;
      }
      lastActivityAt = now;
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'mousedown',
      'keydown',
      'touchstart',
      'wheel',
      'pointerdown',
      'pointermove',
    ];

    for (const eventName of activityEvents) {
      window.addEventListener(eventName, markActivity, { passive: true, capture: true });
    }

    document.addEventListener('visibilitychange', checkIdleDeadline);
    document.addEventListener('resume', checkIdleDeadline);
    window.addEventListener('focus', checkIdleDeadline);
    window.addEventListener('pageshow', checkIdleDeadline);
    checkIdleDeadline();

    return () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, markActivity, true);
      }
      document.removeEventListener('visibilitychange', checkIdleDeadline);
      document.removeEventListener('resume', checkIdleDeadline);
      window.removeEventListener('focus', checkIdleDeadline);
      window.removeEventListener('pageshow', checkIdleDeadline);
    }
  }, [isUnlocked, lock, securityPreferences.autoLock, securityPreferences.autoLockMinutes]);

  useEffect(() => {
    if (!isUnlocked) return undefined;

    const lockOnPageExit = () => {
      lock();
      setMasterPassword('');
      setUnlockPin('');
      setShowPassword(false);
    };

    window.addEventListener('pagehide', lockOnPageExit);

    return () => {
      window.removeEventListener('pagehide', lockOnPageExit);
    };
  }, [isUnlocked, lock]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDeriving) return;

    if (unlockMethod === 'pin' && canUseQuickPinUnlock) {
      const safePin = unlockPin.replace(/\D/g, '').slice(0, 4);
      setUnlockPin(safePin);
      if (safePin.length !== 4) {
        toast.error('Please enter a valid 4-digit PIN');
        return;
      }
      const unlocked = await unlockWithPin(safePin);
      if (unlocked) {
        setUnlockPin('');
        setMasterPassword('');
        setShowPassword(false);
        toast.success('Vault unlocked with PIN');
      } else {
        toast.error('Invalid PIN. Use master password if needed.');
      }
      return;
    }

    if (vaultCooldown.isBlocked()) return;
    if (!masterPassword) {
      toast.error('Please enter your master password');
      return;
    }
    if (!hasVaultCredentials) {
      toast.error('No vault found. Please sign up first.');
      return;
    }

    const normalizedAccountKey = normalizeAccountKeyInput(unlockAccountKey);
    const effectiveAccountKey = isValidNormalizedAccountKey(normalizedAccountKey)
      ? formatAccountKey(normalizedAccountKey)
      : '';
    if (requiresAccountKey && !effectiveAccountKey) {
      toast.error('Enter your Account Secret Key from your recovery kit.');
      return;
    }
    setIsDeriving(true);

    try {
      const isValid = await unlock(masterPassword, undefined, effectiveAccountKey || undefined, userProfile.email);
      if (isValid) {
        setMasterPassword('');
        if (effectiveAccountKey && userProfile.email) {
          saveAccountKeyForEmail(userProfile.email, effectiveAccountKey);
        }
        setUnlockPin('');
        setShowPassword(false);
        setShowAccountKey(false);
        toast.success('Vault unlocked successfully!');
      } else if (!vaultCooldown.isBlocked()) {
        toast.error('Unable to unlock. Check your master passphrase and Account Secret Key.');
      }
    } finally {
      setIsDeriving(false);
    }
  };

  const handleLockVault = () => {
    lock();
    setMasterPassword('');
    setShowAccountKey(false);
    setUnlockPin('');
    setShowPassword(false);
    toast.success('Vault locked');
  };

  const handleLogout = () => onLogout();

  const handleBellOpenChange = (open: boolean) => {
    setIsNotificationMenuOpen(open);
    if (open) {
      void loadNotificationInbox(false);
    }
  };

  const handleNotificationClick = async (notification: NotificationRecord) => {
    try {
      if (!notification.isRead) {
        await markNotificationRead(notification.id);
      }
      setNotificationItems((prev) => prev.map((entry) => (
        entry.id === notification.id
          ? { ...entry, isRead: true, readAt: entry.readAt || new Date().toISOString() }
          : entry
      )));
      setNotificationUnreadCount((prev) => Math.max(0, prev - (notification.isRead ? 0 : 1)));
    } catch {
      // Keep navigation responsive even if read sync fails.
    }

    const route = extractNotificationRoute(notification);
    if (route) {
      navigate(route);
      setIsNotificationMenuOpen(false);
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      const updated = await markAllNotificationsRead();
      if (updated > 0) {
        setNotificationItems((prev) => prev.map((entry) => ({
          ...entry,
          isRead: true,
          readAt: entry.readAt || new Date().toISOString(),
        })));
        setNotificationUnreadCount(0);
      }
      toast.success(updated > 0 ? `Marked ${updated} notification(s) as read.` : 'No unread notifications.');
    } catch {
      toast.error('Unable to mark notifications as read right now.');
    }
  };

  if (!isUnlocked && isDeriving) {
    return (
      <div className="zk-workspace zk-unlock-screen">
        <LoadingState title="Unlocking your vault" description="Your encrypted information is being unlocked on this device." />
      </div>
    );
  }

  if (!isUnlocked) {
    return (
      <div className="zk-workspace zk-unlock-screen">
        <Link to="/" className="zk-unlock-brand"><BrandLogo size="md" textClassName="zk-w-brand-text" iconClassName="zk-w-brand-icon" /></Link>
        <section className="zk-unlock-card">
          <span className="zk-unlock-icon"><Lock size={29} /></span>
          <p className="zk-w-eyebrow">WELCOME BACK</p><h1>Your vault, on your terms.</h1>
          <p>{unlockMethod === 'pin' && canUseQuickPinUnlock ? 'Enter your four-digit PIN to continue.' : 'Enter your master passphrase to unlock your private workspace.'}</p>
          {userProfile.email && <div className="zk-unlock-account"><span className="zk-w-avatar">{userProfile.initials}</span><span>{userProfile.email}</span></div>}
          <form onSubmit={handleUnlock} className="zk-unlock-form">
            {unlockMethod === 'pin' && canUseQuickPinUnlock ? (
              <div><label htmlFor="workspace-pin">Quick unlock PIN</label><Input id="workspace-pin" type="password" inputMode="numeric" maxLength={4} placeholder="Four-digit PIN" value={unlockPin} onChange={e => setUnlockPin(e.target.value.replace(/\D/g, '').slice(0, 4))} autoFocus className="zk-unlock-pin" /></div>
            ) : (
              <>
                <div><label htmlFor="workspace-passphrase">Master passphrase</label><div className="zk-w-password-field"><Input id="workspace-passphrase" type={showPassword ? 'text' : 'password'} placeholder="Your master passphrase" value={masterPassword} onChange={e => setMasterPassword(e.target.value)} autoComplete="current-password" autoFocus /><button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide master passphrase' : 'Show master passphrase'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div>
                <div><label htmlFor="workspace-account-key">Account Secret Key <small>{requiresAccountKey ? '(required)' : '(if required)'}</small></label><div className="zk-w-password-field"><Input id="workspace-account-key" type={showAccountKey ? 'text' : 'password'} placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" value={unlockAccountKey} onChange={e => setUnlockAccountKey(e.target.value.toUpperCase())} spellCheck={false} /><button type="button" onClick={() => setShowAccountKey(!showAccountKey)} aria-label={showAccountKey ? 'Hide account key' : 'Show account key'}>{showAccountKey ? <EyeOff size={18} /> : <Eye size={18} />}</button></div></div>
              </>
            )}
            {unlockMethod === 'master' && <AuthCooldownNotice seconds={vaultCooldown.seconds} />}
            <Button type="submit" className="zk-w-primary" disabled={unlockMethod === 'master' && vaultCooldown.seconds > 0}><Fingerprint size={18} />{unlockMethod === 'pin' && canUseQuickPinUnlock ? 'Unlock with PIN' : 'Unlock your vault'}</Button>
            {canUseQuickPinUnlock && <button type="button" className="zk-w-text-button" onClick={() => { setUnlockMethod(unlockMethod === 'pin' ? 'master' : 'pin'); setMasterPassword(''); setUnlockPin(''); setShowPassword(false); }}>{unlockMethod === 'pin' ? 'Use master passphrase instead' : 'Use quick unlock PIN instead'}</button>}
            {!quickUnlockAllowed && <p className="zk-unlock-help">Quick PIN unlock is disabled on the web for additional protection.</p>}
            {quickUnlockAllowed && quickUnlockBlockedByHighSecurity && <p className="zk-unlock-help">Quick PIN unlock is disabled for high-security vault profiles.</p>}
            {quickUnlockAllowed && !quickUnlockBlockedByHighSecurity && securityPreferences.pinUnlock && hasQuickUnlockPin && quickUnlockNeedsFullUnlock && <p className="zk-unlock-help">Unlock with your master passphrase once after restarting your browser to re-enable Quick PIN.</p>}
            <div className="zk-unlock-links"><button type="button" onClick={handleLogout}>Switch account</button><button type="button" onClick={() => toast.info('Use account recovery from the login screen.')}>Need recovery help?</button></div>
          </form>
          <p className="zk-unlock-footnote"><ShieldCheck size={15} />Your vault stays encrypted until you unlock it.</p>
        </section>
      </div>
    );
  }

  const workspaceName = isOrganizationWorkspace ? 'Organization' : isAdminWorkspace ? 'Admin console' : 'Personal vault';
  const activeLinks = isOrganizationWorkspace ? visibleOrganizationSidebarLinks : isAdminWorkspace ? adminSidebarLinks : sidebarLinks;
  const linkIsActive = (link: SidebarNavLink) => isOrganizationWorkspace
    ? isOrganizationSidebarLinkActive(location.pathname, location.search, link as OrganizationMainNavLink)
    : isAdminWorkspace
      ? isAdminSidebarLinkActive(location.pathname, location.search, link as OrganizationMainNavLink)
      : isSidebarLinkActive(location.pathname, location.search, link.href);
  const currentPage = activeLinks.find(linkIsActive)?.label || workspaceName;
  const groups = isOrganizationWorkspace || isAdminWorkspace
    ? [{ label: workspaceName, links: activeLinks }]
    : [
      { label: 'Your workspace', links: activeLinks.filter(link => ['/dashboard', '/dashboard/vault', '/dashboard/generator', '/dashboard/passkeys'].includes(link.href)) },
      { label: 'Protection', links: activeLinks.filter(link => /\/(security|breach-monitor|ai-advisor|travel-mode)$/.test(link.href)) },
      { label: 'Sharing', links: activeLinks.filter(link => /\/(secret-sharing|emergency-access)$/.test(link.href)) },
      { label: 'Manage', links: activeLinks.filter(link => /\/(password-history|import-export|devices|activity|settings)$/.test(link.href)) },
    ];
  const renderSidebar = (mobile = false) => (
    <>
      <div className="zk-w-sidebar-brand"><Link to={brandHomeHref} onClick={() => setIsSidebarOpen(false)} aria-label="ZeroKey workspace"><BrandLogo size="md" textClassName="zk-w-brand-text" iconClassName="zk-w-brand-icon" /></Link>{mobile && <MobileDialog.Close className="zk-w-icon-button" aria-label="Close navigation"><X size={19} /></MobileDialog.Close>}</div>
      <div className="zk-w-workspace-selector">
        <DropdownMenu><DropdownMenuTrigger asChild><button type="button" className="zk-w-workspace-button"><span className="zk-w-workspace-icon">{isOrganizationWorkspace ? <Building2 size={18} /> : isAdminWorkspace ? <ShieldCheck size={18} /> : <Vault size={18} />}</span><span><strong>{workspaceName}</strong><small>{userProfile.name || 'Your ZeroKey workspace'}</small></span><ChevronsUpDown size={14} /></button></DropdownMenuTrigger><DropdownMenuContent align="start" className="zk-w-menu">
          <DropdownMenuItem asChild><Link to="/dashboard" onClick={() => setIsSidebarOpen(false)}><Vault size={16} />Personal vault</Link></DropdownMenuItem>
          <DropdownMenuItem asChild><Link to="/dashboard/organization?tab=overview" onClick={() => setIsSidebarOpen(false)}><Building2 size={16} />Organization</Link></DropdownMenuItem>
          <DropdownMenuItem asChild><Link to="/dashboard/admin?tab=dashboard" onClick={() => setIsSidebarOpen(false)}><ShieldCheck size={16} />Admin console</Link></DropdownMenuItem>
        </DropdownMenuContent></DropdownMenu>
      </div>
      <nav
        className="zk-w-sidebar-nav"
        aria-label={mobile ? 'Mobile workspace navigation' : 'Workspace navigation'}
        ref={mobile ? restoreMobileNav : undefined}
        onScroll={mobile ? event => { mobileNavScroll.current[workspace] = event.currentTarget.scrollTop; } : undefined}
      >
        {groups.map(group => (
          <div className="zk-w-nav-group" key={group.label}>
            <p>{group.label}</p>
            {group.links.map(link => {
              const active = linkIsActive(link);
              return <Link
                key={link.href}
                to={link.href}
                className="zk-w-nav-link"
                aria-current={active ? 'page' : undefined}
                onClick={mobile ? () => setIsSidebarOpen(false) : undefined}
              >
                <link.icon className="zk-w-nav-icon" />
                <span>{link.label}</span>
                {active && <span className="zk-w-active-dot" />}
              </Link>;
            })}
          </div>
        ))}
      </nav>
      <div className="zk-w-sidebar-footer"><Link to="/docs"><HelpCircle size={17} />Help and documentation<ArrowUpRight size={14} /></Link><button type="button" onClick={handleLockVault}><Lock size={17} />Lock vault<kbd>Secure</kbd></button><div className="zk-w-local-status"><span />{workspaceStatusLabel}<ShieldCheck size={13} /></div></div>
    </>
  );

  return (
    <div className="zk-workspace">
      <a className="zk-w-skip-link" href="#workspace-content">Skip to workspace content</a>
      <aside className="zk-w-sidebar">{renderSidebar()}</aside>
      <MobileDialog.Root open={isSidebarOpen} onOpenChange={setIsSidebarOpen}>
        <MobileDialog.Portal>
          <MobileDialog.Overlay className="zk-w-mobile-overlay" />
          <MobileDialog.Content
            className="zk-w-mobile-sidebar"
            aria-describedby={undefined}
            onCloseAutoFocus={event => {
              event.preventDefault();
              mobileMenuButton.current?.focus({ preventScroll: true });
            }}
          >
            <MobileDialog.Title className="sr-only">Workspace navigation</MobileDialog.Title>
            {renderSidebar(true)}
          </MobileDialog.Content>
        </MobileDialog.Portal>
      </MobileDialog.Root>
      <div className="zk-w-main">
        <header className="zk-w-topbar">
          <button ref={mobileMenuButton} type="button" className="zk-w-icon-button zk-w-menu-toggle" onClick={() => setIsSidebarOpen(true)} aria-label="Open workspace navigation"><Menu size={21} /></button>
          <Link to={brandHomeHref} className="zk-w-topbar-brand" aria-label="ZeroKey workspace home"><BrandLogo showText={false} size="sm" /></Link>
          <div className="zk-w-breadcrumb"><span>{workspaceName}</span><ChevronRight size={14} /><strong>{currentPage}</strong></div>
          <form role="search" className="zk-w-global-search" onSubmit={event => { event.preventDefault(); if (searchQuery.trim()) navigate(`/dashboard/vault?search=${encodeURIComponent(searchQuery.trim())}`); }}><Search size={17} /><input type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="Search your vault" aria-label="Search your personal vault" /><button type="submit" aria-label="Submit vault search"><CornerDownLeft size={14} /></button></form>
          <div className="zk-w-topbar-actions">
            <button type="button" onClick={handleLockVault} className="zk-w-icon-button zk-w-topbar-lock" aria-label="Lock vault" title="Lock your vault"><Lock size={18} /></button>
            <DropdownMenu open={isNotificationMenuOpen} onOpenChange={handleBellOpenChange}>
              <DropdownMenuTrigger asChild><button type="button" className="zk-w-icon-button zk-w-bell" aria-label={`Notifications, ${notificationUnreadCount} unread`}><Bell size={19} />{notificationUnreadCount > 0 && <span>{notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}</span>}</button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="zk-w-notifications">
              <div className="zk-w-inbox-header"><div><h2>Notifications</h2><p>{notificationUnreadCount} unread</p></div><button type="button" onClick={handleMarkAllNotificationsRead}>Mark all read</button></div>
                <div className="zk-w-inbox-list">{isNotificationLoading ? <div className="zk-w-inbox-empty" role="status"><ZeroKeyMark  className="text-primary" />Loading notifications…</div> : notificationItems.length === 0 ? <div className="zk-w-inbox-empty"><Bell size={27} /><strong>You’re all caught up.</strong><p>New notifications will appear here.</p></div> : notificationItems.map(notification => <button type="button" key={notification.id} className="zk-w-notification" data-unread={!notification.isRead} onClick={() => { void handleNotificationClick(notification); }}><span className="zk-w-notification-icon">{notification.category === 'security' ? <Shield size={18} /> : notification.category === 'share' ? <Share2 size={18} /> : <Bell size={18} />}</span><span><strong>{notification.title}</strong><span>{notification.message}</span><small><span className={getNotificationSeverityClass(notification.severity)}>{notification.severity}</span>{formatNotificationTime(notification.createdAt)}</small></span></button>)}</div>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu><DropdownMenuTrigger asChild><button type="button" className="zk-w-profile-trigger" aria-label="Open account menu"><span className="zk-w-avatar">{userProfile.initials}</span><ChevronDown size={13} /></button></DropdownMenuTrigger><DropdownMenuContent align="end" className="zk-w-profile-menu"><div className="zk-w-profile-summary"><span className="zk-w-avatar">{userProfile.initials}</span><div><strong>{userProfile.name || 'Your account'}</strong><span>{userProfile.email}</span></div></div><DropdownMenuSeparator /><DropdownMenuItem asChild><Link to="/dashboard/settings"><User size={16} />Account settings</Link></DropdownMenuItem><DropdownMenuItem asChild><Link to="/docs"><HelpCircle size={16} />Help and documentation</Link></DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem onClick={handleLockVault}><Lock size={16} />Lock vault</DropdownMenuItem><DropdownMenuItem onClick={handleLogout} variant="destructive"><LogOut size={16} />Sign out</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
          </div>
        </header>
        <main id="workspace-content" className="zk-w-content"><Outlet /></main>
        <footer className="zk-w-footer"><span><Lock size={12} />{workspaceStatusNote}</span><Link to="/docs/technical-whitepaper-code-verified">Security architecture <ArrowUpRight size={12} /></Link></footer>
      </div>
    </div>
  );
}
