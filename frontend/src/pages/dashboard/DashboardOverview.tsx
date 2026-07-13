import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { gsap } from 'gsap';
import {
  Shield,
  Key,
  AlertTriangle,
  CheckCircle,
  Lock,
  CreditCard,
  FileText,
  User,
  ArrowRight,
  RefreshCw,
  Server,
  Activity,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { fetchActivitySummary, type ActivitySummary } from '@/lib/activityApi';
import { fetchDevices } from '@/lib/devicesApi';
import { onUserProfileUpdated, readStoredUserProfile } from '@/lib/userProfile';
import { buildPricingAuthPath, buildPricingCheckoutPath } from '@/lib/pricing';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import {
  buildSecurityStatusMap,
  extractDomain,
  summarizeSecurityStats,
  type VaultSecurityItem,
} from '@/lib/vaultSecurity';

const CARD_META_PREFIX = '__zerokey_card__:';
const IDENTITY_META_PREFIX = '__zerokey_identity__:';
const NOTE_META_PREFIX = '__zerokey_note__:';
const SSH_META_PREFIX = '__zerokey_ssh__:';
const LIVE_REFRESH_INTERVAL_MS = 15000;
const OVERVIEW_WINDOW_DAYS = 30;
const MAX_RECENT_ITEMS = 4;

type OverviewVaultRow = {
  id: string;
  itemType?: string;
  siteEncrypted: string;
  siteNonce: string;
  usernameEncrypted: string;
  usernameNonce: string;
  passwordEncrypted: string;
  passwordNonce: string;
  urlEncrypted?: string | null;
  urlNonce?: string | null;
  itemEncVersion?: number | null;
  createdAt?: string;
  updatedAt?: string;
};

type DecryptedOverviewItem = VaultSecurityItem & {
  updatedAt: string;
  createdAt: string;
};

type OverviewRecentItem = {
  id: string;
  itemType: string;
  name: string;
  typeLabel: string;
  subtitle: string;
  updated: string;
  icon: string;
  color: string;
  secure: boolean;
  faviconDomain?: string;
};

type OverviewMetrics = {
  totalItems: number;
  securityScore: number;
  weakPasswords: number;
  breachesFound: number;
  deviceCount: number;
  recentItems: OverviewRecentItem[];
  activitySummary: ActivitySummary | null;
  createdInWindow: number;
};

type OverviewTip = {
  title: string;
  description: string;
  icon: typeof Shield;
  action: string;
};

const EMPTY_METRICS: OverviewMetrics = {
  totalItems: 0,
  securityScore: 0,
  weakPasswords: 0,
  breachesFound: 0,
  deviceCount: 0,
  recentItems: [],
  activitySummary: null,
  createdInWindow: 0,
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function inferVaultItemType(fallbackType = 'login', url = '') {
  const raw = String(url || '');
  if (raw.startsWith(CARD_META_PREFIX)) return 'card';
  if (raw.startsWith(IDENTITY_META_PREFIX)) return 'identity';
  if (raw.startsWith(NOTE_META_PREFIX)) return 'note';
  if (raw.startsWith(SSH_META_PREFIX)) return 'sshkey';
  return fallbackType || 'login';
}

function getItemTypeLabel(type = 'login') {
  const normalized = String(type || 'login').toLowerCase();
  if (normalized === 'card') return 'Card';
  if (normalized === 'identity') return 'Identity';
  if (normalized === 'note') return 'Secure Note';
  if (normalized === 'sshkey') return 'SSH Key';
  return 'Login';
}

function getItemGradient(type = 'login') {
  const normalized = String(type || 'login').toLowerCase();
  if (normalized === 'card') return 'from-pink-500 to-rose-600';
  if (normalized === 'identity') return 'from-violet-500 to-purple-600';
  if (normalized === 'note') return 'from-amber-500 to-orange-600';
  if (normalized === 'sshkey') return 'from-emerald-500 to-teal-600';
  return 'from-blue-500 to-cyan-500';
}

function getRecentFaviconDomain(itemType = 'login', url = '') {
  const normalized = String(itemType || 'login').toLowerCase();
  if (normalized !== 'login') return '';
  return extractDomain(url);
}

function toDateMs(value: string | null | undefined) {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function formatRelativeTime(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return 'Unknown';
  const diffMs = Date.now() - parsed.getTime();
  const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes} min ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
}

function buildMonogram(name: string, fallback: string) {
  const cleaned = String(name || '').trim();
  if (!cleaned) return fallback;
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function prioritizeRecentPasswordItems<T extends { itemType?: string; createdAt?: string; updatedAt?: string }>(
  items: T[],
  limit: number,
) {
  const sorted = [...items].sort(
    (a, b) => toDateMs(b.updatedAt || b.createdAt) - toDateMs(a.updatedAt || a.createdAt),
  );
  return sorted
    .filter((item) => String(item.itemType || 'login').toLowerCase() === 'login')
    .slice(0, limit);
}

function normalizeItemEncVersion(value: unknown) {
  return Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1;
}

function buildItemFieldAad(row: OverviewVaultRow, fieldName: string) {
  const itemId = String(row.id || '').trim();
  if (!itemId) return null;
  const itemEncVersion = normalizeItemEncVersion(row.itemEncVersion);
  if (itemEncVersion < 2) return null;
  return buildVaultFieldAad({
    vaultId: PERSONAL_VAULT_BINDING_ID,
    itemId,
    itemType: String(row.itemType || 'login') || 'login',
    fieldName,
    encryptionVersion: itemEncVersion,
  });
}

export default function DashboardOverview() {
  const navigate = useNavigate();
  const { isUnlocked, decryptItemSecret } = useVaultKey();
  const cardsRef = useRef<(HTMLDivElement | null)[]>([]);
  const [displayName, setDisplayName] = useState(() => {
    const profile = readStoredUserProfile();
    return (profile.name || 'User').split(' ')[0] || 'User';
  });
  const [metrics, setMetrics] = useState<OverviewMetrics>(EMPTY_METRICS);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [brokenFavicons, setBrokenFavicons] = useState<Record<string, boolean>>({});

  // Placeholder tier until billing module is wired.
  const userPlan: 'free' | 'premium' | 'family' = 'free';

  useEffect(() => {
    const ctx = gsap.context(() => {
      const animatedCards = cardsRef.current.slice(0, 2).filter(Boolean);
      gsap.fromTo(
        animatedCards,
        { y: 20, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.5,
          stagger: 0.1,
          ease: 'power3.out',
        },
      );
    });

    return () => ctx.revert();
  }, []);

  useEffect(() => onUserProfileUpdated(() => {
    const profile = readStoredUserProfile();
    setDisplayName((profile.name || 'User').split(' ')[0] || 'User');
  }), []);

  const handleQuickAction = useCallback((action: string) => {
    if (action === 'Upgrade Plan') {
      if (getAuthToken()) {
        navigate(buildPricingCheckoutPath('premium', 'monthly'));
      } else {
        navigate(buildPricingAuthPath('premium', 'monthly'));
      }
      return;
    }
    if (action === 'View Security Checkup') {
      navigate('/dashboard/security');
      return;
    }
    if (action === 'Fix Weak Passwords') {
      navigate('/dashboard/vault?security=weak');
      return;
    }
    if (action === 'Open Breach Monitor') {
      navigate('/dashboard/breach-monitor');
      return;
    }
    if (action === 'View Activity Timeline') {
      navigate('/dashboard/activity');
      return;
    }
    if (action === 'View All Vault') {
      navigate('/dashboard/vault');
      return;
    }
    if (action === 'Add Login') {
      navigate('/dashboard/vault?type=login');
      return;
    }
    if (action === 'Secure Note') {
      navigate('/dashboard/vault?type=note');
      return;
    }
    if (action === 'Credit Card') {
      navigate('/dashboard/vault?type=card');
      return;
    }
    if (action === 'Identity') {
      navigate('/dashboard/vault?type=identity');
      return;
    }
    toast.info(`${action} is ready from its dashboard section.`);
  }, [navigate]);

  const loadOverviewData = useCallback(async (silent = false) => {
    const token = getAuthToken();
    if (!token) {
      setMetrics(EMPTY_METRICS);
      setIsLoading(false);
      return false;
    }

    if (!silent) {
      setIsLoading(true);
    }

    try {
      const authConfig = {
        timeout: 15000,
      };

      const [vaultRes, breachRes, devicesRes, activitySummary] = await Promise.all([
        axios.get(apiUrl('/api/vault'), authConfig),
        axios.get(apiUrl('/api/breach/summary'), authConfig).catch(() => null),
        fetchDevices().catch(() => null),
        fetchActivitySummary().catch(() => null),
      ]);

      const rows: OverviewVaultRow[] = Array.isArray(vaultRes.data)
        ? (vaultRes.data as OverviewVaultRow[])
        : [];

      const cutoffMs = Date.now() - (OVERVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000);
      const createdInWindow = rows.filter((row) => toDateMs(row.createdAt) >= cutoffMs).length;

      let securityScore = 0;
      let weakPasswords = 0;
      let recentItems: OverviewRecentItem[] = [];

      if (isUnlocked) {
        const decryptedRows: DecryptedOverviewItem[] = await Promise.all(
          rows.map(async (row, index) => {
            const createdAt = String(row.createdAt || '');
            const updatedAt = String(row.updatedAt || createdAt);

            try {
              const aadFor = (fieldName: string) => buildItemFieldAad(row, fieldName);
              const [title, username, password, url] = await Promise.all([
                decryptItemSecret(row, row.siteEncrypted, row.siteNonce, aadFor('siteEncrypted')),
                decryptItemSecret(row, row.usernameEncrypted, row.usernameNonce, aadFor('usernameEncrypted')),
                decryptItemSecret(row, row.passwordEncrypted, row.passwordNonce, aadFor('passwordEncrypted')),
                row.urlEncrypted && row.urlNonce
                  ? decryptItemSecret(row, row.urlEncrypted, row.urlNonce, aadFor('urlEncrypted'))
                  : Promise.resolve(''),
              ]);

              return {
                id: row.id || `row-${index}`,
                itemType: inferVaultItemType(row.itemType || 'login', url),
                title: String(title || '').trim(),
                username: String(username || '').trim(),
                password: String(password || '').trim(),
                url: String(url || '').trim(),
                decryptError: false,
                createdAt,
                updatedAt,
              };
            } catch {
              return {
                id: row.id || `row-${index}`,
                itemType: row.itemType || 'login',
                title: 'Unable to decrypt',
                username: '',
                password: 'Unable to decrypt',
                url: '',
                decryptError: true,
                createdAt,
                updatedAt,
              };
            }
          }),
        );

        const loginItems = decryptedRows.filter((item) => (item.itemType || 'login') === 'login');
        const statusMap = buildSecurityStatusMap(loginItems);
        const securityStats = summarizeSecurityStats(loginItems, statusMap);
        // "Weak Passwords" card should show only weak count (not reused).
        weakPasswords = securityStats.weak;

        const denominator = securityStats.strong + securityStats.medium + securityStats.weak + securityStats.reused;
        securityScore = denominator > 0
          ? Math.round(((securityStats.strong + (securityStats.medium * 0.5)) / denominator) * 100)
          : 0;

        recentItems = prioritizeRecentPasswordItems(decryptedRows, MAX_RECENT_ITEMS)
          .map((item) => {
            const itemType = inferVaultItemType(item.itemType || 'login', item.url || '');
            const typeLabel = getItemTypeLabel(itemType);
            const name = String(item.title || '').trim() || `${typeLabel} item`;
            const subtitle = String(item.username || '').trim() || `${typeLabel} record`;
            return {
              id: String(item.id),
              itemType,
              name,
              typeLabel,
              subtitle,
              updated: formatRelativeTime(item.updatedAt || item.createdAt),
              icon: buildMonogram(name, typeLabel.slice(0, 2).toUpperCase()),
              color: getItemGradient(itemType),
              secure: !item.decryptError,
              faviconDomain: getRecentFaviconDomain(itemType, item.url || ''),
            };
          });
      } else {
        recentItems = prioritizeRecentPasswordItems(rows, MAX_RECENT_ITEMS)
          .map((row, index) => {
            const itemType = String(row.itemType || 'login').toLowerCase();
            const typeLabel = getItemTypeLabel(itemType);
            return {
              id: String(row.id || `locked-${index}`),
              itemType,
              name: `${typeLabel} item`,
              typeLabel,
              subtitle: 'Unlock vault to preview this entry',
              updated: formatRelativeTime(String(row.updatedAt || row.createdAt || '')),
              icon: typeLabel.slice(0, 2).toUpperCase(),
              color: getItemGradient(itemType),
              secure: false,
              faviconDomain: '',
            };
          });
      }

      const breachesFound = Number(breachRes?.data?.stats?.activeLeaks) || 0;
      const deviceCount = Number(devicesRes?.stats?.total) || 0;

      setMetrics({
        totalItems: rows.length,
        securityScore,
        weakPasswords,
        breachesFound,
        deviceCount,
        recentItems,
        activitySummary,
        createdInWindow,
      });
      return true;
    } catch (error: unknown) {
      const status = axios.isAxiosError(error) ? Number(error.response?.status || 0) : 0;
      const isAuthError = status === 401 || status === 403;
      const hasToken = Boolean(getAuthToken());
      if (!silent && !isAuthError && hasToken) {
        toast.error('Unable to load overview data right now.');
      }
      return false;
    } finally {
      if (!silent) {
        setIsLoading(false);
      }
    }
  }, [decryptItemSecret, isUnlocked]);

  useEffect(() => {
    void loadOverviewData(false);
  }, [loadOverviewData]);

  useEffect(() => {
    const syncOnVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadOverviewData(true);
      }
    };
    const syncOnFocus = () => {
      void loadOverviewData(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (!getAuthToken()) return;
      void loadOverviewData(true);
    }, LIVE_REFRESH_INTERVAL_MS);

    window.addEventListener('focus', syncOnFocus);
    document.addEventListener('visibilitychange', syncOnVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', syncOnFocus);
      document.removeEventListener('visibilitychange', syncOnVisibility);
    };
  }, [loadOverviewData]);

  const handleRefreshOverview = async () => {
    setIsRefreshing(true);
    const ok = await loadOverviewData(true);
    setIsRefreshing(false);
    if (ok) {
      toast.success('Overview synced with live data.');
    } else {
      toast.error('Unable to sync overview right now.');
    }
  };

  const statCards = useMemo(() => {
    const totalItems = isLoading ? '--' : metrics.totalItems;
    const securityScore = isLoading ? '--' : `${metrics.securityScore}%`;
    const weakPasswords = isLoading ? '--' : metrics.weakPasswords;
    const breachesFound = isLoading ? '--' : metrics.breachesFound;

    const weakStatus = Number(metrics.weakPasswords) > 0 ? 'Action needed' : 'No weak secrets';
    const breachStatus = Number(metrics.breachesFound) > 0 ? 'Review now' : 'All clear';
    const scoreStatus = metrics.securityScore >= 80
      ? 'Healthy posture'
      : metrics.securityScore >= 60
        ? 'Needs review'
        : 'Critical review';
    const itemsStatus = `${metrics.createdInWindow} added in ${OVERVIEW_WINDOW_DAYS}d`;

    return [
      {
        label: 'Total Items',
        value: totalItems,
        icon: Key,
        color: 'from-blue-600 to-cyan-500',
        bgColor: 'bg-blue-500/10',
        borderColor: 'border-blue-500/20',
        change: itemsStatus,
        changeClass: 'text-cyan-400',
      },
      {
        label: 'Security Score',
        value: securityScore,
        icon: Shield,
        color: 'from-emerald-500 to-green-500',
        bgColor: 'bg-emerald-500/10',
        borderColor: 'border-emerald-500/20',
        change: scoreStatus,
        changeClass: metrics.securityScore >= 60 ? 'text-emerald-400' : 'text-amber-400',
      },
      {
        label: 'Weak Passwords',
        value: weakPasswords,
        icon: AlertTriangle,
        color: 'from-orange-500 to-rose-500',
        bgColor: 'bg-orange-500/10',
        borderColor: 'border-orange-500/20',
        change: weakStatus,
        changeClass: Number(metrics.weakPasswords) > 0 ? 'text-orange-400' : 'text-emerald-400',
      },
      {
        label: 'Breaches Found',
        value: breachesFound,
        icon: CheckCircle,
        color: 'from-cyan-500 to-teal-500',
        bgColor: 'bg-cyan-500/10',
        borderColor: 'border-cyan-500/20',
        change: breachStatus,
        changeClass: Number(metrics.breachesFound) > 0 ? 'text-orange-400' : 'text-emerald-400',
      },
    ];
  }, [isLoading, metrics.breachesFound, metrics.createdInWindow, metrics.securityScore, metrics.totalItems, metrics.weakPasswords]);

  const securityScoreValue = clamp(metrics.securityScore, 0, 100);
  const securityMessage = useMemo(() => {
    if (!isUnlocked) return 'Unlock vault to calculate password strength and risk signals.';
    if (securityScoreValue >= 85) return "Your vault posture is strong. Keep rotating critical passwords regularly.";
    if (securityScoreValue >= 65) return 'Security posture is moderate. Resolve weak or reused passwords this week.';
    return 'Security posture needs attention. Start with weak passwords and breach monitor cleanup.';
  }, [isUnlocked, securityScoreValue]);

  const securityTips = useMemo<OverviewTip[]>(() => {
    const tips: OverviewTip[] = [];
    if (!isUnlocked) {
      tips.push({
        title: 'Unlock vault for deep analysis',
        description: 'Overview can show full password-health insights only after vault unlock.',
        icon: Shield,
        action: 'View All Vault',
      });
    } else if (metrics.weakPasswords > 0) {
      tips.push({
        title: `Fix ${metrics.weakPasswords} weak password${metrics.weakPasswords === 1 ? '' : 's'}`,
        description: 'Rotate weak credentials to improve account takeover resistance.',
        icon: AlertTriangle,
        action: 'Fix Weak Passwords',
      });
    } else {
      tips.push({
        title: 'Password health looks stable',
        description: 'No weak/reused login passwords detected in current unlocked vault snapshot.',
        icon: CheckCircle,
        action: 'View Security Checkup',
      });
    }

    if (metrics.breachesFound > 0) {
      tips.push({
        title: `${metrics.breachesFound} active breach alert${metrics.breachesFound === 1 ? '' : 's'}`,
        description: 'Open Breach Monitor and rotate impacted accounts immediately.',
        icon: Activity,
        action: 'Open Breach Monitor',
      });
    } else {
      tips.push({
        title: 'No active leak alerts',
        description: 'Current monitored identities are clear in latest breach summary snapshot.',
        icon: CheckCircle,
        action: 'Open Breach Monitor',
      });
    }

    tips.push({
      title: 'Review activity timeline',
      description: metrics.activitySummary
        ? `${metrics.activitySummary.stats.totalEvents} events logged in ${metrics.activitySummary.windowDays}d window.`
        : 'Open timeline to validate recent auth, vault, and security events.',
      icon: Activity,
      action: 'View Activity Timeline',
    });

    return tips.slice(0, 3);
  }, [isUnlocked, metrics.activitySummary, metrics.breachesFound, metrics.weakPasswords]);

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 bg-background/40 backdrop-blur-3xl shadow-glass border border-white/10 p-8 rounded-[2rem] relative overflow-hidden">
        <div className="absolute top-0 right-1/4 w-96 h-96 bg-primary/20 rounded-full blur-[100px] pointer-events-none mix-blend-screen" />
        <div className="absolute bottom-0 right-0 w-80 h-80 bg-secondary/10 rounded-full blur-[80px] pointer-events-none mix-blend-screen" />

        <div className="relative z-10">
          <h1 className="text-3xl font-bold text-white mb-2 tracking-tight">
            Welcome back, <span className="text-transparent bg-clip-text bg-gradient-to-r from-cyan-400 to-blue-500">{displayName}</span>
          </h1>
          <p className="text-slate-400 text-sm">
            Your vault is locked down and fully synced across {metrics.deviceCount || 0} device{metrics.deviceCount === 1 ? '' : 's'}.
          </p>
        </div>

        <div className="relative z-10 flex items-center gap-3 w-full md:w-auto">
          <Button
            variant="outline"
            onClick={() => void handleRefreshOverview()}
            disabled={isRefreshing}
            className="h-11 px-4 rounded-2xl border-white/10 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white"
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${isRefreshing ? 'animate-spin' : ''}`} />
            Sync
          </Button>

          {userPlan !== 'free' ? (
            <div className="flex items-center gap-6 p-5 rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 shadow-glass">
              <div className="hidden sm:flex items-center justify-center w-12 h-12 rounded-full bg-blue-500/20 shadow-neon">
                <Server className="w-5 h-5 text-blue-400" />
              </div>
              <div className="flex-1 min-w-[150px]">
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-slate-400 font-medium">Vault Storage</span>
                  <span className="text-cyan-400 font-medium">1.2 MB</span>
                </div>
                <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-gradient-to-r from-blue-500 to-cyan-500 w-[15%]" />
                </div>
              </div>
            </div>
          ) : (
            <div
              className="flex items-center gap-5 p-5 rounded-3xl bg-gradient-to-r from-primary/10 to-secondary/10 border border-primary/20 cursor-pointer hover:from-primary/20 hover:to-secondary/20 transition-all hover:shadow-neon"
              onClick={() => handleQuickAction('Upgrade Plan')}
            >
              <div className="hidden sm:flex items-center justify-center w-12 h-12 rounded-full bg-primary/20">
                <Shield className="w-5 h-5 text-cyan-400" />
              </div>
              <div>
                <p className="text-sm font-bold text-white mb-0.5">Upgrade to Premium</p>
                <p className="text-xs text-slate-400 font-medium">Get 1GB encrypted storage & more.</p>
              </div>
              <ArrowRight className="w-4 h-4 text-cyan-400 ml-2 shadow-sm" />
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {statCards.map((stat, index) => (
          <div
            key={stat.label}
            ref={(el) => { cardsRef.current[index] = el; }}
            className="group relative p-6 rounded-[2rem] bg-background/40 backdrop-blur-2xl border border-white/5 hover:border-white/20 transition-all duration-500 hover:shadow-[0_10px_40px_rgba(6,182,212,0.15)] overflow-hidden hover:-translate-y-1 cursor-default"
          >
            <div className={`absolute -bottom-10 -right-10 w-32 h-32 bg-gradient-to-br ${stat.color} opacity-0 group-hover:opacity-[0.25] blur-3xl transition-all duration-700 rounded-full group-hover:scale-150`} />

            <div className="flex items-start justify-between mb-4 relative z-10">
              <stat.icon className="w-7 h-7 text-cyan-400" />
              <span className={`text-[11px] font-bold tracking-wide uppercase px-2 py-1 rounded-full ${stat.bgColor} ${stat.borderColor} border ${stat.changeClass}`}>
                {stat.change}
              </span>
            </div>
            <div className="relative z-10">
              <p className="text-3xl font-bold text-white mb-1 tracking-tight">{stat.value}</p>
              <p className="text-sm font-medium text-slate-400">{stat.label}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 flex flex-col p-8 rounded-[2rem] bg-background/40 backdrop-blur-3xl shadow-glass border border-white/10">
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-lg font-bold text-white">Recently Updated</h2>
            <Button
              variant="link"
              onClick={() => handleQuickAction('View All Vault')}
              className="text-cyan-400 hover:text-cyan-300 pr-0 font-medium h-auto"
            >
              View All Vault <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </div>

          <div className="flex-1 flex flex-col gap-2">
            {isLoading ? (
              <div className="text-sm text-slate-500">Loading recent vault items...</div>
            ) : metrics.recentItems.length === 0 ? (
              <div className="text-sm text-slate-500">No login items found yet. Add your first login entry from Vault.</div>
            ) : metrics.recentItems.map((item) => (
              <div
                key={item.id}
                className="group flex items-center justify-between p-3.5 pr-5 rounded-2xl bg-transparent hover:bg-slate-800/50 transition-colors cursor-pointer border border-transparent hover:border-slate-700/50"
                onClick={() => handleQuickAction('View All Vault')}
              >
                <div className="flex items-center gap-4">
                  {(() => {
                    const showFavicon = item.itemType === 'login'
                      && Boolean(item.faviconDomain)
                      && !brokenFavicons[item.id];
                    return (
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 overflow-hidden border ${showFavicon ? 'bg-slate-900/70 border-white/10' : `bg-gradient-to-br ${item.color} border-transparent`}`}>
                        {showFavicon ? (
                          <img
                            src={`https://www.google.com/s2/favicons?domain=${item.faviconDomain}&sz=64`}
                            alt=""
                            className="w-full h-full object-cover"
                            onError={() => {
                              setBrokenFavicons((prev) => ({ ...prev, [item.id]: true }));
                            }}
                          />
                        ) : (
                          <span className="text-white font-bold text-sm tracking-wide">{item.icon}</span>
                        )}
                      </div>
                    );
                  })()}
                  <div className="min-w-0">
                    <p className="text-white font-semibold text-[15px] truncate group-hover:text-cyan-400 transition-colors">
                      {item.name}
                    </p>
                    <p className="text-[13px] text-slate-400 truncate">{item.subtitle}</p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[12px] font-medium text-slate-500 mb-1">{item.updated}</p>
                  <div className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border ${item.secure ? 'bg-emerald-500/10 border-emerald-500/20' : 'bg-amber-500/10 border-amber-500/20'}`}>
                    <div className={`w-1.5 h-1.5 rounded-full ${item.secure ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                    <span className={`text-[10px] font-bold uppercase tracking-widest ${item.secure ? 'text-emerald-400' : 'text-amber-300'}`}>
                      {item.secure ? item.typeLabel : 'Locked'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-6">
          <div className="p-8 rounded-[2rem] bg-background/40 backdrop-blur-3xl border border-white/10 shadow-glass relative overflow-hidden flex flex-col items-center flex-1">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(6,182,212,0.1),transparent_60%)]" />
            <h2 className="text-lg font-bold text-white mb-6 w-full text-left relative z-10">Security Health</h2>

            <div className="flex-1 flex flex-col items-center justify-center relative z-10">
              <div className="relative w-40 h-40 mb-6 drop-shadow-[0_0_15px_rgba(6,182,212,0.2)]">
                <svg className="w-full h-full transform -rotate-90">
                  <circle
                    cx="80"
                    cy="80"
                    r="70"
                    stroke="rgba(255,255,255,0.05)"
                    strokeWidth="10"
                    fill="transparent"
                  />
                  <circle
                    cx="80"
                    cy="80"
                    r="70"
                    stroke="url(#gradient-score)"
                    strokeWidth="10"
                    fill="transparent"
                    strokeDasharray={`${securityScoreValue * 4.4} 440`}
                    strokeLinecap="round"
                    className="transition-all duration-1000 ease-out"
                  />
                  <defs>
                    <linearGradient id="gradient-score" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#3B82F6" />
                      <stop offset="50%" stopColor="#06B6D4" />
                      <stop offset="100%" stopColor="#10B981" />
                    </linearGradient>
                  </defs>
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-br from-white to-slate-400">{securityScoreValue}</span>
                  <span className="text-[10px] uppercase tracking-widest font-bold text-slate-500 mt-1">Score</span>
                </div>
              </div>
              <p className="text-center text-sm font-medium text-slate-300 mb-6 max-w-[260px]">
                {securityMessage}
              </p>
              <Button
                variant="outline"
                className="w-full border-white/10 hover:bg-white/10 hover:border-white/20 text-white font-semibold rounded-xl h-12 hover:shadow-neon transition-all"
                onClick={() => handleQuickAction('View Security Checkup')}
              >
                View Security Checkup
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Add Login', icon: Lock, color: 'text-blue-400' },
          { label: 'Secure Note', icon: FileText, color: 'text-yellow-400' },
          { label: 'Credit Card', icon: CreditCard, color: 'text-pink-400' },
          { label: 'Identity', icon: User, color: 'text-violet-400' },
        ].map((btn) => (
          <button
            key={btn.label}
            onClick={() => handleQuickAction(btn.label)}
            className="flex items-center gap-4 p-5 rounded-3xl border border-white/10 bg-background/40 backdrop-blur-xl hover:bg-white/10 hover:border-white/20 hover:shadow-[0_8px_30px_rgba(6,182,212,0.1)] transition-all duration-300 group hover:-translate-y-1"
          >
            <btn.icon className={`w-7 h-7 ${btn.color} group-hover:scale-110 transition-transform shrink-0`} />
            <span className="text-sm font-semibold text-white group-hover:text-cyan-400 transition-colors">{btn.label}</span>
          </button>
        ))}
      </div>

      <div className="p-8 rounded-[2rem] bg-background/40 backdrop-blur-3xl shadow-glass border border-white/10">
        <h2 className="text-xl font-bold text-white mb-8">Recommended Actions</h2>
        <div className="grid md:grid-cols-3 gap-6">
          {securityTips.map((tip) => (
            <div
              key={tip.title}
              className="group flex flex-col p-6 rounded-3xl bg-white/5 backdrop-blur-md border border-white/5 hover:border-primary/50 hover:shadow-neon transition-all cursor-pointer hover:-translate-y-2"
              onClick={() => handleQuickAction(tip.action)}
            >
              <tip.icon className="w-6 h-6 text-cyan-400 mb-4" />
              <p className="text-white font-bold text-[15px] mb-2">{tip.title}</p>
              <p className="text-sm text-slate-400 leading-relaxed font-medium">{tip.description}</p>
            </div>
          ))}
        </div>
      </div>

      <AboutSection
        title="About Overview"
        description="Live snapshot of vault size, password posture, breaches, and latest updates."
        bullets={[
          'Metrics refresh automatically from live APIs (vault, breach, devices, activity).',
          'Security score is derived from decrypted login-password quality.',
          'Use quick actions to jump directly to fix pages.',
        ]}
      />
    </div>
  );
}


