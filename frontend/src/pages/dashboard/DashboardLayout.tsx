import { useCallback, useEffect, useMemo, useState, type ComponentType } from 'react';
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
import LoadingState from '@/components/LoadingState';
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
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    shadow: 'shadow-blue-500/20',
    gradient: 'from-blue-500 to-indigo-600'
  },
  {
    href: '/dashboard/vault',
    label: 'Vault',
    icon: Vault,
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    shadow: 'shadow-emerald-500/20',
    gradient: 'from-emerald-500 to-teal-600'
  },
  {
    href: '/dashboard/generator',
    label: 'Generator',
    icon: KeyRound,
    color: 'text-indigo-400',
    bg: 'bg-indigo-500/10',
    border: 'border-indigo-500/20',
    shadow: 'shadow-indigo-500/20',
    gradient: 'from-indigo-500 to-blue-600'
  },
  {
    href: '/dashboard/passkeys',
    label: 'Passkeys',
    icon: Fingerprint,
    color: 'text-cyan-400',
    bg: 'bg-cyan-500/10',
    border: 'border-cyan-500/20',
    shadow: 'shadow-cyan-500/20',
    gradient: 'from-cyan-500 to-blue-600'
  },
  {
    href: '/dashboard/security',
    label: 'Security',
    icon: ShieldCheck,
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    shadow: 'shadow-emerald-500/20',
    gradient: 'from-emerald-500 to-teal-600'
  },
  {
    href: '/dashboard/breach-monitor',
    label: 'Breach Monitor',
    icon: Shield,
    color: 'text-rose-400',
    bg: 'bg-rose-500/10',
    border: 'border-rose-500/20',
    shadow: 'shadow-rose-500/20',
    gradient: 'from-rose-500 to-red-600'
  },
  {
    href: '/dashboard/ai-advisor',
    label: 'AI Advisor',
    icon: Brain,
    color: 'text-violet-400',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/20',
    shadow: 'shadow-violet-500/20',
    gradient: 'from-violet-500 to-purple-600'
  },
  {
    href: '/dashboard/password-history',
    label: 'History',
    icon: History,
    color: 'text-slate-400',
    bg: 'bg-slate-500/10',
    border: 'border-slate-500/20',
    shadow: 'shadow-slate-500/20',
    gradient: 'from-slate-500 to-slate-700'
  },
  {
    href: '/dashboard/travel-mode',
    label: 'Travel Mode',
    icon: Plane,
    color: 'text-orange-400',
    bg: 'bg-orange-500/10',
    border: 'border-orange-500/20',
    shadow: 'shadow-orange-500/20',
    gradient: 'from-orange-500 to-amber-600'
  },
  {
    href: '/dashboard/secret-sharing',
    label: 'Share',
    icon: Share2,
    color: 'text-pink-400',
    bg: 'bg-pink-500/10',
    border: 'border-pink-500/20',
    shadow: 'shadow-pink-500/20',
    gradient: 'from-pink-500 to-rose-600'
  },
  {
    href: '/dashboard/emergency-access',
    label: 'Emergency',
    icon: LifeBuoy,
    color: 'text-red-400',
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
    color: 'text-sky-400',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/20',
    shadow: 'shadow-sky-500/20',
    gradient: 'from-sky-500 to-blue-600'
  },
  {
    href: '/dashboard/activity',
    label: 'Activity',
    icon: Clock,
    color: 'text-yellow-400',
    bg: 'bg-yellow-500/10',
    border: 'border-yellow-500/20',
    shadow: 'shadow-yellow-500/20',
    gradient: 'from-yellow-500 to-amber-600'
  },
  {
    href: '/dashboard/settings',
    label: 'Settings',
    icon: Settings,
    color: 'text-slate-400',
    bg: 'bg-slate-500/10',
    border: 'border-slate-500/20',
    shadow: 'shadow-slate-500/20',
    gradient: 'from-slate-500 to-slate-700'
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
    href: '/dashboard/organization?tab=overview',
    label: 'Overview',
    icon: Building2,
    color: 'text-blue-300',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    shadow: 'shadow-blue-500/20',
    gradient: 'from-blue-500 to-indigo-600',
    tabs: ['overview', 'dashboard', 'org-creation'],
    visibleFor: ['owner', 'admin', 'manager', 'member', 'guest', 'auditor'],
  },
  {
    href: '/dashboard/organization?tab=members',
    label: 'Access',
    icon: Users,
    color: 'text-violet-300',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/20',
    shadow: 'shadow-violet-500/20',
    gradient: 'from-violet-500 to-purple-600',
    tabs: ['members', 'roles', 'groups', 'invite-revoke', 'approvals', 'offboarding'],
    visibleFor: ['owner', 'admin', 'manager'],
  },
  {
    href: '/dashboard/organization?tab=shared-vaults',
    label: 'Vaults',
    icon: Vault,
    color: 'text-emerald-300',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    shadow: 'shadow-emerald-500/20',
    gradient: 'from-emerald-500 to-teal-600',
    tabs: ['shared-vaults', 'items'],
    visibleFor: ['owner', 'admin', 'manager', 'member', 'guest'],
  },
  {
    href: '/dashboard/organization?tab=security-center',
    label: 'Security',
    icon: ShieldCheck,
    color: 'text-amber-300',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    shadow: 'shadow-amber-500/20',
    gradient: 'from-amber-500 to-orange-600',
    tabs: ['security-center', 'policies', 'policy-engine', 'reports', 'audit-logs'],
    visibleFor: ['owner', 'admin', 'manager', 'auditor'],
  },
  {
    href: '/dashboard/organization?tab=identity',
    label: 'Identity & Lifecycle',
    icon: Fingerprint,
    color: 'text-sky-300',
    bg: 'bg-sky-500/10',
    border: 'border-sky-500/20',
    shadow: 'shadow-sky-500/20',
    gradient: 'from-sky-500 to-blue-600',
    tabs: ['identity', 'device-sessions', 'business-continuity', 'integrations'],
    visibleFor: ['owner', 'admin', 'manager', 'auditor'],
  },
  {
    href: '/dashboard/organization?tab=settings',
    label: 'Settings',
    icon: Settings,
    color: 'text-slate-300',
    bg: 'bg-slate-500/10',
    border: 'border-slate-500/20',
    shadow: 'shadow-slate-500/20',
    gradient: 'from-slate-500 to-slate-700',
    tabs: ['settings'],
    visibleFor: ['owner', 'admin'],
  },
];

const adminSidebarLinks: OrganizationMainNavLink[] = [
  {
    href: '/dashboard/admin?tab=dashboard',
    label: 'Overview',
    icon: LayoutDashboard,
    color: 'text-blue-300',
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
    color: 'text-violet-300',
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
    color: 'text-amber-300',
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
    color: 'text-indigo-300',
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
    color: 'text-sky-300',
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
    color: 'text-emerald-300',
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
    color: 'text-sky-300',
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
    color: 'text-cyan-300',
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
    color: 'text-rose-300',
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

function isSameLocalDay(left: Date, right: Date) {
  return left.getFullYear() === right.getFullYear()
    && left.getMonth() === right.getMonth()
    && left.getDate() === right.getDate();
}

function filterNotificationsForToday(rows: NotificationRecord[]) {
  const today = new Date();
  return rows.filter((row) => {
    const createdAt = new Date(row.createdAt);
    if (Number.isNaN(createdAt.getTime())) return false;
    return isSameLocalDay(createdAt, today);
  });
}

function getNotificationSeverityClass(severity: string) {
  const normalized = String(severity || '').toLowerCase();
  if (normalized === 'critical') return 'border-rose-500/30 bg-rose-500/10 text-rose-200';
  if (normalized === 'warning') return 'border-amber-500/30 bg-amber-500/10 text-amber-200';
  if (normalized === 'success') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200';
  return 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200';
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
  const [derivationProgress, setDerivationProgress] = useState(0);
  const [userProfile, setUserProfile] = useState(() => readStoredUserProfile());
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
  const sidebarLinks = personalSidebarLinks;
  const brandHomeHref = isOrganizationWorkspace
    ? '/dashboard/organization?tab=overview'
    : isAdminWorkspace
      ? '/dashboard/admin?tab=dashboard'
      : '/dashboard';
  const searchPlaceholder = isOrganizationWorkspace
    ? 'Search organization workspace...'
    : isAdminWorkspace
      ? 'Search admin workspace...'
      : 'Search encrypted vault...';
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
  const canUseQuickPinUnlock = quickUnlockAllowed
    && securityPreferences.pinUnlock
    && hasQuickUnlockPin
    && canQuickUnlockWithPin;
  const vaultMaterial = getStoredVaultKdfMaterial();
  const requiresAccountKey = vaultMaterial?.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
  const visibleOrganizationSidebarLinks = useMemo(
    () => organizationSidebarLinks.filter((link) => link.visibleFor.includes(organizationWorkspaceRole)),
    [organizationWorkspaceRole],
  );
  const visibleOrganizationTabs = useMemo(() => (
    new Set(visibleOrganizationSidebarLinks.flatMap((link) => link.tabs))
  ), [visibleOrganizationSidebarLinks]);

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
    if (!isOrganizationWorkspace) return;
    const currentTab = new URLSearchParams(location.search).get('tab') || 'overview';
    if (visibleOrganizationTabs.has(currentTab)) return;
    const fallbackTab = visibleOrganizationSidebarLinks[0]?.tabs[0] || 'overview';
    if (currentTab === fallbackTab) return;
    navigate(`/dashboard/organization?tab=${fallbackTab}`, { replace: true });
  }, [
    isOrganizationWorkspace,
    location.search,
    navigate,
    visibleOrganizationSidebarLinks,
    visibleOrganizationTabs,
  ]);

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

  useEffect(() => {
    // Ensure every dashboard route opens from top (avoid preserved bottom scroll position).
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    const root = document.scrollingElement || document.documentElement;
    if (root) {
      root.scrollTop = 0;
    }
    const main = document.querySelector('main');
    if (main instanceof HTMLElement) {
      main.scrollTop = 0;
    }
  }, [location.pathname, location.search]);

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

  const loadNotificationInbox = useCallback(async (silent = true, options?: { markAsSeen?: boolean }) => {
    try {
      if (!silent) setIsNotificationLoading(true);
      const payload = await fetchNotifications({ status: 'all', limit: 24 });
      const todaysNotifications = filterNotificationsForToday(payload.notifications);
      const todaysUnreadCount = todaysNotifications.reduce((count, entry) => (
        entry.isRead ? count : count + 1
      ), 0);

      if (options?.markAsSeen && todaysUnreadCount > 0) {
        const readAt = new Date().toISOString();
        setNotificationItems(todaysNotifications.map((entry) => (
          entry.isRead ? entry : { ...entry, isRead: true, readAt: entry.readAt || readAt }
        )));
        setNotificationUnreadCount(0);
        void markAllNotificationsRead().catch(() => {
          // Keep the UI responsive even if the server sync fails.
        });
      } else {
        setNotificationItems(todaysNotifications);
        setNotificationUnreadCount(todaysUnreadCount);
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
    let lastActivityEventAt = 0;

    const triggerAutoLock = () => {
      if (autoLocked) return;
      autoLocked = true;
      lock();
      setMasterPassword('');
      setUnlockPin('');
      setShowPassword(false);
      toast.info(`Vault auto-locked after ${securityPreferences.autoLockMinutes} minute(s) of inactivity.`);
    };

    const evaluateIdleTimeout = () => {
      const idleForMs = Date.now() - lastActivityAt;
      if (idleForMs >= timeoutMs) {
        triggerAutoLock();
      }
    };

    const scheduleTimeout = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      const remainingMs = Math.max(0, timeoutMs - (Date.now() - lastActivityAt));
      timeoutId = window.setTimeout(() => {
        evaluateIdleTimeout();
      }, remainingMs);
    };

    const markActivity = () => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      const now = Date.now();
      if (now - lastActivityEventAt < 750) {
        return;
      }
      lastActivityEventAt = now;
      lastActivityAt = Date.now();
      scheduleTimeout();
    };

    const activityEvents: (keyof WindowEventMap)[] = [
      'mousedown',
      'keydown',
      'touchstart',
      'focus',
      'pointerdown',
    ];

    for (const eventName of activityEvents) {
      window.addEventListener(eventName, markActivity, { passive: true });
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        // Critical for sleep/wake + background tabs:
        // if timeout elapsed while hidden, lock immediately on return.
        evaluateIdleTimeout();
      }
      scheduleTimeout();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pageshow', handleVisibilityChange);
    window.addEventListener('resume', handleVisibilityChange as EventListener);

    // Start timer from current time.
    lastActivityAt = Date.now();
    scheduleTimeout();

    // Guard immediate return from long sleep where setTimeout could be delayed.
    evaluateIdleTimeout();

    return () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
      for (const eventName of activityEvents) {
        window.removeEventListener(eventName, markActivity);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pageshow', handleVisibilityChange);
      window.removeEventListener('resume', handleVisibilityChange as EventListener);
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
    window.addEventListener('beforeunload', lockOnPageExit);

    return () => {
      window.removeEventListener('pagehide', lockOnPageExit);
      window.removeEventListener('beforeunload', lockOnPageExit);
    };
  }, [isUnlocked, lock]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();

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

    if (!masterPassword) {
      toast.error('Please enter your master password');
      return;
    }
    if (!hasVaultCredentials) {
      toast.error('No vault found. Please sign up first.');
      return;
    }

    const startTime = Date.now();
    const minDisplayMs = 900;
    setIsDeriving(true);
    setDerivationProgress(12);
    let progressTimer: number | null = null;

    try {
      // Yield to let the loading screen render before heavy work begins.
      await new Promise((resolve) => requestAnimationFrame(() => resolve(true)));
      setDerivationProgress(24);
      progressTimer = window.setInterval(() => {
        setDerivationProgress((prev) => {
          if (prev >= 74) return prev;
          if (prev < 40) return prev + 2;
          return prev + 1;
        });
      }, 160);
      await new Promise((resolve) => requestAnimationFrame(() => resolve(true)));
      const normalizedAccountKey = normalizeAccountKeyInput(unlockAccountKey);
      const effectiveAccountKey = isValidNormalizedAccountKey(normalizedAccountKey)
        ? formatAccountKey(normalizedAccountKey)
        : '';

      const isValid = await unlock(masterPassword, undefined, effectiveAccountKey || undefined);
      if (progressTimer !== null) {
        window.clearInterval(progressTimer);
        progressTimer = null;
      }
      setDerivationProgress(56);
      if (isValid) {
        setDerivationProgress(82);
        await new Promise((resolve) => setTimeout(resolve, 160));
        setDerivationProgress(96);
        await new Promise((resolve) => setTimeout(resolve, 140));
        setDerivationProgress(100);
        const elapsed = Date.now() - startTime;
        if (elapsed < minDisplayMs) {
          await new Promise((resolve) => setTimeout(resolve, minDisplayMs - elapsed));
        } else {
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
        setMasterPassword('');
        if (effectiveAccountKey && userProfile.email) {
          saveAccountKeyForEmail(userProfile.email, effectiveAccountKey);
        }
        setUnlockPin('');
        setShowPassword(false);
        setShowAccountKey(false);
        toast.success('Vault unlocked successfully!');
      } else {
        const elapsed = Date.now() - startTime;
        if (elapsed < 600) {
          await new Promise((resolve) => setTimeout(resolve, 600 - elapsed));
        }
        toast.error('Invalid master password');
      }
    } finally {
      if (progressTimer !== null) {
        window.clearInterval(progressTimer);
      }
      setIsDeriving(false);
      setDerivationProgress(0);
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

  const handleLogout = () => {
    lock({ clearQuickUnlock: true });
    onLogout();
    toast.success('Logged out successfully');
    navigate('/');
  };

  const handleBellOpenChange = (open: boolean) => {
    setIsNotificationMenuOpen(open);
    if (open) {
      void loadNotificationInbox(false, { markAsSeen: true });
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
      <LoadingState
        fullScreen
        className="bg-background"
        variant="vault-unlock"
        title="Decrypting Your Vault"
        description="Deriving your master key and unlocking encrypted entries locally."
        statusLabel="Vault unlock status"
        progress={derivationProgress}
      />
    );
  }

  if (!isUnlocked) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="fixed inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/20 rounded-full blur-[100px] mix-blend-screen" />
          <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-secondary/20 rounded-full blur-[100px] mix-blend-screen" />
        </div>

        <div className="relative z-10 w-full max-w-md">
          <div className="text-center mb-8">
            <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-primary to-secondary flex items-center justify-center mx-auto mb-6 shadow-neon">
              <Lock className="w-12 h-12 text-white" />
            </div>
            <h1 className="text-3xl font-bold text-white mb-2 tracking-tight">Vault Locked</h1>
            <p className="text-muted-foreground">
              {unlockMethod === 'pin' && canUseQuickPinUnlock
                ? 'Enter your 4-digit quick unlock PIN'
                : 'Enter your master password to unlock'}
            </p>
            {!quickUnlockAllowed && (
              <p className="mt-2 text-xs text-amber-300/90">
                Quick PIN unlock is disabled on web for security hardening.
              </p>
            )}
            {quickUnlockAllowed && quickUnlockBlockedByHighSecurity && (
              <p className="mt-2 text-xs text-amber-300/90">
                Quick PIN unlock is disabled for high-security vault profiles.
              </p>
            )}
            {quickUnlockAllowed && !quickUnlockBlockedByHighSecurity && securityPreferences.pinUnlock && hasQuickUnlockPin && quickUnlockNeedsFullUnlock && (
              <p className="mt-2 text-xs text-amber-300/90">
                Enter master password once after browser restart to re-enable Quick PIN unlock.
              </p>
            )}
          </div>

          <div className="p-8 rounded-3xl bg-background/40 backdrop-blur-2xl border border-white/10 shadow-glass">
            <form onSubmit={handleUnlock} className="space-y-5">
              {unlockMethod === 'pin' && canUseQuickPinUnlock ? (
                <div>
                  <label className="block text-sm font-semibold text-slate-300 mb-2">
                    4-Digit PIN
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <Input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder="Enter 4-digit PIN"
                      value={unlockPin}
                      onChange={(e) => setUnlockPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="pl-12 h-14 bg-white/5 border-white/10 focus:border-primary focus:ring-1 focus:ring-primary text-center tracking-[0.5em] text-lg transition-all rounded-xl"
                      autoFocus
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-sm font-semibold text-slate-300 mb-2">
                    Master Password
                  </label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Enter your master password"
                      value={masterPassword}
                      onChange={(e) => setMasterPassword(e.target.value)}
                      className="pl-12 pr-12 h-14 bg-white/5 border-white/10 focus:border-primary focus:ring-1 focus:ring-primary transition-all rounded-xl text-md"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                  <div className="mt-4">
                    <label className="block text-sm font-semibold text-slate-300 mb-2">
                      Account Secret Key {requiresAccountKey ? '*' : <span className="text-slate-500">(optional)</span>}
                    </label>
                    <div className="relative">
                      <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                      <Input
                        type={showAccountKey ? 'text' : 'password'}
                        placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                        value={unlockAccountKey}
                        onChange={(e) => setUnlockAccountKey(e.target.value.toUpperCase())}
                        className="pl-12 pr-12 h-14 bg-white/5 border-white/10 focus:border-primary focus:ring-1 focus:ring-primary transition-all rounded-xl text-md tracking-wider"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAccountKey(!showAccountKey)}
                        className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors"
                      >
                        {showAccountKey ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <Button
                type="submit"
                className="w-full h-14 rounded-xl font-bold text-lg bg-gradient-to-r from-primary to-secondary hover:shadow-neon transition-all"
              >
                <Fingerprint className="w-5 h-5 mr-3" />
                {unlockMethod === 'pin' && canUseQuickPinUnlock ? 'Unlock With PIN' : 'Unlock Vault'}
              </Button>

              {canUseQuickPinUnlock && (
                <button
                  type="button"
                  onClick={() => {
                    setUnlockMethod(unlockMethod === 'pin' ? 'master' : 'pin');
                    setMasterPassword('');
                    setUnlockPin('');
                    setShowPassword(false);
                  }}
                  className="w-full text-sm text-primary hover:text-primary-foreground transition-colors"
                >
                  {unlockMethod === 'pin'
                    ? 'Use master password instead'
                    : 'Use 4-digit PIN instead'}
                </button>
              )}

              <div className="flex items-center justify-between text-sm pt-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-slate-400 hover:text-white transition-colors"
                >
                  Switch Account
                </button>
                <button
                  type="button"
                  onClick={() => toast.info('Use account recovery from the login screen.')}
                  className="text-primary hover:text-white transition-colors"
                >
                  Forgot Password?
                </button>
              </div>
            </form>
          </div>

          <div className="mt-8 text-center">
            <div className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/5 border border-white/10 backdrop-blur-md shadow-glass">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)] animate-pulse" />
              <span className="text-sm font-medium text-slate-200">Zero-knowledge encryption active</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-theme-aware relative min-h-screen bg-transparent">
      <div className="min-h-screen lg:flex transition-all duration-200">
      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 flex h-[100dvh] w-[18rem] flex-col border-r border-white/10 bg-slate-950/75 backdrop-blur-3xl transition-transform duration-300 shadow-[0_0_0_1px_rgba(255,255,255,0.04),0_30px_70px_-40px_rgba(2,6,23,0.72)] ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
          }`}
      >
        {/* Sidebar Header */}
        <div className="border-b border-white/10 px-5 py-4">
          <div className="flex items-center justify-between gap-3">
            <Link to={brandHomeHref} className="inline-flex">
              <BrandLogo
                size="md"
                iconClassName="h-12 w-12 rounded-[15px]"
                imageClassName="h-[192%] w-[192%] object-cover object-[50%_40%]"
                textClassName="text-xl"
              />
            </Link>
            <button
              className="lg:hidden rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 hover:bg-white/10"
              onClick={() => setIsSidebarOpen(false)}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Vault Status */}
        <div className="border-b border-white/10 p-4">
          <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)] animate-pulse" />
              <p className="text-sm font-semibold text-emerald-200">{workspaceStatusLabel}</p>
            </div>
            <p className="mt-1 text-xs leading-5 text-emerald-100/80">
              {workspaceStatusNote}
            </p>
          </div>
        </div>

        {/* Sidebar Navigation */}
        <nav className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          {isOrganizationWorkspace ? (
            <div className="space-y-2">
              {visibleOrganizationSidebarLinks.map((link) => {
                const isActive = isOrganizationSidebarLinkActive(location.pathname, location.search, link);
                return (
                  <Link
                    key={link.href}
                    to={link.href}
                    className={`group flex items-center gap-3.5 rounded-[1.35rem] border px-3 py-3 transition-all duration-300 ${isActive
                      ? 'border-white/15 bg-slate-900/85'
                      : 'border-transparent text-slate-400 hover:border-white/10 hover:bg-white/5 hover:text-white'
                      }`}
                    onClick={() => setIsSidebarOpen(false)}
                  >
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-[1rem] transition-all duration-500 shrink-0 ${isActive
                        ? `bg-gradient-to-br ${link.gradient} ${link.shadow} shadow-lg`
                        : `bg-white/[0.03] border border-white/10 ${link.bg}`
                        }`}
                    >
                      <link.icon
                        className={`w-5 h-5 transition-all duration-300 ${isActive
                          ? 'text-white'
                          : `${link.color}`
                          }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <span className={`block font-bold tracking-tight transition-colors duration-300 ${isActive ? 'text-white' : 'group-hover:text-white'}`}>
                        {link.label}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : isAdminWorkspace ? (
            <div className="space-y-2">
              {adminSidebarLinks.map((link) => {
                const isActive = isAdminSidebarLinkActive(location.pathname, location.search, link);
                return (
                  <Link
                    key={link.href}
                    to={link.href}
                    className={`group flex items-center gap-3.5 rounded-[1.35rem] border px-3 py-3 transition-all duration-300 ${isActive
                      ? 'border-white/15 bg-slate-900/85'
                      : 'border-transparent text-slate-400 hover:border-white/10 hover:bg-white/5 hover:text-white'
                      }`}
                    onClick={() => setIsSidebarOpen(false)}
                  >
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-[1rem] transition-all duration-500 shrink-0 ${isActive
                        ? `bg-gradient-to-br ${link.gradient} ${link.shadow} shadow-lg`
                        : `bg-white/[0.03] border border-white/10 ${link.bg}`
                        }`}
                    >
                      <link.icon
                        className={`w-5 h-5 transition-all duration-300 ${isActive
                          ? 'text-white'
                          : `${link.color}`
                          }`}
                      />
                    </div>
                    <div className="min-w-0">
                      <span className={`block font-bold tracking-tight transition-colors duration-300 ${isActive ? 'text-white' : 'group-hover:text-white'}`}>
                        {link.label}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2">
              {sidebarLinks.map((link) => {
                const isActive = isSidebarLinkActive(location.pathname, location.search, link.href);
                return (
                  <Link
                    key={link.href}
                    to={link.href}
                    className={`group flex items-center gap-3.5 rounded-[1.35rem] border px-3 py-3 transition-all duration-300 ${isActive
                      ? 'border-white/15 bg-slate-900/85'
                      : 'border-transparent text-slate-400 hover:border-white/10 hover:bg-white/5 hover:text-white'
                      }`}
                    onClick={() => setIsSidebarOpen(false)}
                  >
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-[1rem] transition-all duration-500 shrink-0 ${isActive
                        ? `bg-gradient-to-br ${link.gradient} ${link.shadow} shadow-lg`
                        : `bg-white/[0.03] border border-white/10 ${link.bg}`
                        }`}
                    >
                      <link.icon
                        className={`w-5 h-5 transition-all duration-300 ${isActive
                          ? 'text-white'
                          : `${link.color}`
                          }`}
                      />
                    </div>
                    <span className={`font-bold tracking-tight transition-colors duration-300 ${isActive ? 'text-white' : 'group-hover:text-white'}`}>
                      {link.label}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </nav>

        <div className="mt-auto space-y-2 border-t border-white/10 bg-slate-950/70 p-4 backdrop-blur-xl">
          <button
            onClick={handleLockVault}
            className="group flex w-full items-center gap-3.5 rounded-[1.35rem] border border-white/10 px-3 py-3 text-slate-300 transition-all hover:bg-white/5 hover:text-white"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-[1rem] border border-yellow-500/20 bg-yellow-500/10 shrink-0">
              <Lock className="w-5 h-5 text-yellow-400" />
            </div>
            <span className="font-bold tracking-tight">Lock Vault</span>
          </button>
          <button
            onClick={handleLogout}
            className="group flex w-full items-center gap-3.5 rounded-[1.35rem] border border-white/10 px-3 py-3 text-slate-300 transition-all hover:bg-white/5 hover:text-white"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-[1rem] border border-rose-500/20 bg-rose-500/10 shrink-0">
              <LogOut className="w-5 h-5 text-rose-400" />
            </div>
            <span className="font-bold tracking-tight">Logout</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/55 backdrop-blur-3xl shadow-[0_22px_50px_-40px_rgba(8,145,178,0.45)]">
          <div className="flex items-center justify-between gap-4 px-4 py-4 lg:px-8">
            {/* Left: Menu + Search */}
            <div className="flex min-w-0 flex-1 items-center gap-4">
              <button
                className="lg:hidden rounded-xl border border-white/10 bg-white/5 p-2 text-slate-300 hover:bg-white/10"
                onClick={() => setIsSidebarOpen(true)}
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="relative hidden max-w-xl flex-1 sm:flex">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <Input
                  type="text"
                  placeholder={searchPlaceholder}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-11 rounded-2xl border-white/10 bg-slate-900/70 pl-10 text-slate-100 placeholder:text-slate-500 focus:border-cyan-400/50 focus:ring-cyan-400/20"
                />
              </div>
            </div>

            {/* Right: Actions */}
            <div className="flex items-center gap-3">
              <DropdownMenu open={isNotificationMenuOpen} onOpenChange={handleBellOpenChange}>
                <DropdownMenuTrigger asChild>
                  <button className="relative rounded-2xl border border-white/10 bg-white/5 p-2.5 hover:bg-white/10">
                    <Bell className="w-5 h-5 text-slate-400" />
                    {notificationUnreadCount > 0 ? (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full border border-rose-300/30 bg-rose-500 text-[9px] font-semibold text-white leading-none flex items-center justify-center shadow-[0_0_0_1px_rgba(15,23,42,0.7)]">
                        {notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}
                      </span>
                    ) : null}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-[380px] bg-[#0d1117]/80 backdrop-blur-3xl border-white/10 p-0 text-slate-300 shadow-[0_25px_70px_rgba(0,0,0,0.8)] rounded-2xl overflow-hidden mt-2">
                  <div className="flex items-center justify-between px-5 py-4 border-b border-white/5 bg-white/[0.02]">
                    <div>
                      <p className="text-[15px] font-bold text-white tracking-tight">Notifications</p>
                      <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mt-0.5">{notificationUnreadCount} unread</p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 px-3 text-[11px] font-bold text-cyan-400 hover:text-cyan-300 hover:bg-cyan-500/10 rounded-lg transition-all"
                      onClick={handleMarkAllNotificationsRead}
                    >
                      Mark all read
                    </Button>
                  </div>
                  <div className="max-h-[480px] overflow-y-auto custom-scrollbar">
                    {isNotificationLoading ? (
                      <div className="px-6 py-12 text-center">
                        <div className="w-8 h-8 border-2 border-cyan-500/30 border-t-cyan-500 rounded-full animate-spin mx-auto mb-4" />
                        <p className="text-sm font-medium text-slate-500">Retrieving alerts...</p>
                      </div>
                    ) : notificationItems.length === 0 ? (
                      <div className="px-6 py-12 text-center">
                        <Bell className="w-10 h-10 text-slate-700 mx-auto mb-4 opacity-20" />
                        <p className="text-sm font-medium text-slate-500">No notifications yet.</p>
                      </div>
                    ) : (
                      <div className="p-3 space-y-2">
                        {notificationItems.map((notification) => {
                          const category = String(notification.category || '').toLowerCase();
                          const CategoryIcon = category === 'security' ? Shield : category === 'share' ? Share2 : category === 'system' ? Smartphone : Bell;
                          const categoryColor = category === 'security' ? 'text-emerald-400' : category === 'share' ? 'text-pink-400' : category === 'system' ? 'text-blue-400' : 'text-slate-400';
                          const categoryBg = category === 'security' ? 'bg-emerald-500/10' : category === 'share' ? 'bg-pink-500/10' : category === 'system' ? 'bg-blue-500/10' : 'bg-slate-500/10';

                          return (
                            <button
                              key={notification.id}
                              type="button"
                              onClick={() => { void handleNotificationClick(notification); }}
                              className={`w-full text-left rounded-2xl border px-4 py-3.5 transition-all duration-300 group/notification relative overflow-hidden ${notification.isRead
                                ? 'border-white/5 bg-transparent hover:bg-white/[0.03]'
                                : 'border-cyan-500/20 bg-cyan-500/5 hover:bg-cyan-500/10'
                                }`}
                            >
                              {!notification.isRead && (
                                <div className="absolute top-0 left-0 w-1 h-full bg-cyan-500" />
                              )}
                              <div className="flex gap-4">
                                <div className={`flex h-10 w-10 items-center justify-center rounded-xl border border-white/5 shrink-0 transition-transform duration-500 group-hover/notification:scale-110 ${categoryBg} ${categoryColor}`}>
                                  <CategoryIcon className="w-5 h-5" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-start justify-between gap-2 mb-1">
                                    <p className={`text-[13px] font-bold truncate transition-colors duration-300 ${notification.isRead ? 'text-slate-300' : 'text-white group-hover/notification:text-white'}`}>
                                      {notification.title}
                                    </p>
                                    <span className={`rounded-lg border px-2 py-0.5 text-[9px] font-black uppercase tracking-tighter shrink-0 ${getNotificationSeverityClass(notification.severity)}`}>
                                      {notification.severity}
                                    </span>
                                  </div>
                                  <p className="text-[12px] font-medium text-slate-500 leading-relaxed group-hover/notification:text-slate-400 transition-colors line-clamp-2">
                                    {notification.message}
                                  </p>
                                  <div className="mt-2.5 flex items-center justify-between text-[10px] font-bold tracking-tight">
                                    <span className={`uppercase tracking-widest ${categoryColor} opacity-70`}>{String(notification.category).toUpperCase()}</span>
                                    <span className="text-slate-600 font-medium">{formatNotificationTime(notification.createdAt)}</span>
                                  </div>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center gap-2 rounded-full border border-white/10 bg-white/5 p-1.5 transition-colors outline-none hover:bg-white/10 focus:ring-2 focus:ring-emerald-400/50">
                    <div className="w-8 h-8 rounded-full bg-amber-200 flex items-center justify-center text-slate-900 font-semibold text-xs">
                      {userProfile.initials}
                    </div>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-[260px] bg-[#111827] border-slate-800 p-0 text-slate-300 shadow-2xl rounded-xl">
                  <div className="flex items-center gap-4 p-4">
                    <div className="w-12 h-12 rounded-full bg-amber-200 flex items-center justify-center text-slate-900 font-semibold text-[16px] shrink-0">
                      {userProfile.initials}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-[13px] text-slate-400 font-medium">Logged in as</span>
                      <span className="text-[15px] font-semibold text-slate-200 truncate">{userProfile.name}</span>
                      {userProfile.email ? (
                        <span className="text-[12px] text-slate-500 truncate">{userProfile.email}</span>
                      ) : null}
                    </div>
                  </div>
                  <DropdownMenuSeparator className="bg-slate-800 m-0" />
                  <div className="p-2 space-y-0.5">
                    <DropdownMenuItem asChild className="focus:bg-slate-800 focus:text-white cursor-pointer rounded-lg text-slate-300">
                      <a
                        href="/dashboard/organization?tab=overview"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center px-2 py-2 w-full"
                      >
                        <Building2 className="w-4 h-4 mr-3 text-slate-400 shrink-0" />
                        <span className="font-semibold text-[14px]">Open Organization (V2)</span>
                      </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="focus:bg-slate-800 focus:text-white cursor-pointer rounded-lg text-slate-300">
                      <a
                        href="/dashboard/admin?tab=dashboard"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center px-2 py-2 w-full"
                      >
                        <ShieldCheck className="w-4 h-4 mr-3 text-slate-400 shrink-0" />
                        <span className="font-semibold text-[14px]">Open Admin Console (V2)</span>
                      </a>
                    </DropdownMenuItem>
                    {(isOrganizationWorkspace || isAdminWorkspace) && (
                      <DropdownMenuItem asChild className="focus:bg-slate-800 focus:text-white cursor-pointer rounded-lg text-slate-300">
                        <Link to="/dashboard" className="flex items-center px-2 py-2 w-full">
                          <Vault className="w-4 h-4 mr-3 text-slate-400 shrink-0" />
                          <span className="font-semibold text-[14px]">Back to Personal Vault</span>
                        </Link>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem asChild className="focus:bg-slate-800 focus:text-white cursor-pointer rounded-lg text-slate-300">
                      <Link to="/dashboard/settings" className="flex items-center px-2 py-2 w-full">
                        <User className="w-4 h-4 mr-3 text-slate-400 shrink-0" />
                        <span className="font-semibold text-[14px]">Account settings</span>
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem asChild className="focus:bg-slate-800 focus:text-white cursor-pointer rounded-lg text-slate-300">
                      <Link to="/docs" className="flex items-center px-2 py-2 w-full">
                        <HelpCircle className="w-4 h-4 mr-3 text-slate-400 shrink-0" />
                        <span className="font-semibold text-[14px]">Get help</span>
                      </Link>
                    </DropdownMenuItem>
                  </div>
                  <DropdownMenuSeparator className="bg-slate-800 m-0" />
                  <div className="p-2 space-y-0.5">
                    <DropdownMenuItem onClick={handleLockVault} className="focus:bg-slate-800 focus:text-white cursor-pointer rounded-lg text-slate-300 w-full flex items-center px-4 py-2">
                      <Lock className="w-4 h-4 mr-3 text-slate-400 shrink-0" />
                      <span className="font-semibold text-[14px]">Lock now</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleLogout} className="focus:bg-slate-800 focus:text-white cursor-pointer rounded-lg text-slate-300 w-full flex items-center px-4 py-2">
                      <LogOut className="w-4 h-4 mr-3 text-slate-400 shrink-0" />
                      <span className="font-semibold text-[14px]">Log out</span>
                    </DropdownMenuItem>
                  </div>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <div className="p-4 lg:p-8 xl:p-10">
          <Outlet />
        </div>
      </main>
      </div>
    </div>
  );
}
