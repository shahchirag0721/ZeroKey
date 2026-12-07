import SyncIndicator from '@/components/ui/SyncIndicator';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import ProductPictogram from '@/components/workspace/ProductPictogram';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import LoadingState, { WorkspaceLoadError } from '@/components/LoadingState';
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
  Activity,
  Plus,
  Monitor,
  ChevronRight,
  ArrowUpRight,
} from 'lucide-react';
import { toast } from 'sonner';
import '@/styles/dashboard-overview.css';
import VaultInsights, { HealthMeter, PasswordHealthBreakdown } from '@/components/workspace/VaultInsights';
import WorkspaceFeatureCards from '@/components/workspace/WorkspaceFeatureCards';
import { EMPTY_COMPOSITION, EMPTY_PASSWORD_HEALTH, getPasswordHealth, getVaultAdditionDays, getVaultComposition, type AdditionDay, type VaultComposition } from '@/lib/vaultInsights';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { fetchActivitySummary, type ActivitySummary } from '@/lib/activityApi';
import { fetchDevices } from '@/lib/devicesApi';
import { onUserProfileUpdated, readStoredUserProfile } from '@/lib/userProfile';
import { buildPricingAuthPath, buildPricingCheckoutPath } from '@/lib/pricing';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import {
  type VaultSecurityItem,
  type VaultSecurityStats,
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
};

type OverviewMetrics = {
  totalItems: number;
  securityScore: number;
  analyzedPasswords: number;
  weakPasswords: number;
  breachesFound: number | null;
  deviceCount: number | null;
  recentItems: OverviewRecentItem[];
  activitySummary: ActivitySummary | null;
  createdInWindow: number;
  passwordHealth: VaultSecurityStats;
  unavailablePasswords: number;
  composition: VaultComposition;
  additions: AdditionDay[];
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
  analyzedPasswords: 0,
  weakPasswords: 0,
  breachesFound: null,
  deviceCount: null,
  recentItems: [],
  activitySummary: null,
  createdInWindow: 0,
  passwordHealth: EMPTY_PASSWORD_HEALTH,
  unavailablePasswords: 0,
  composition: EMPTY_COMPOSITION,
  additions: [],
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const availableCount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;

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

function getItemColor(type = 'login') {
  const normalized = String(type || 'login').toLowerCase();
  if (normalized === 'card') return 'rose';
  if (normalized === 'identity') return 'lavender';
  if (normalized === 'note') return 'sand';
  if (normalized === 'sshkey') return 'mint';
  return 'blue';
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

function prioritizeRecentVaultItems<T extends { itemType?: string; createdAt?: string; updatedAt?: string }>(
  items: T[],
  limit: number,
) {
  const sorted = [...items].sort(
    (a, b) => toDateMs(b.updatedAt || b.createdAt) - toDateMs(a.updatedAt || a.createdAt),
  );
  return sorted.slice(0, limit);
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
  const [displayName, setDisplayName] = useState(() => {
    const profile = readStoredUserProfile();
    return (profile.name || 'User').split(' ')[0] || 'User';
  });
  const [metrics, setMetrics] = useState<OverviewMetrics>(EMPTY_METRICS);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadedData, setHasLoadedData] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadFailure, setLoadFailure] = useState<unknown>(null);
  const loadSequenceRef = useRef(0);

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
      navigate('/dashboard/vault?type=login&create=1');
      return;
    }
    if (action === 'Secure Note') {
      navigate('/dashboard/vault?type=note&create=1');
      return;
    }
    if (action === 'Credit Card') {
      navigate('/dashboard/vault?type=card&create=1');
      return;
    }
    if (action === 'Identity') {
      navigate('/dashboard/vault?type=identity&create=1');
      return;
    }
    toast.info(`${action} is ready from its dashboard section.`);
  }, [navigate]);

  const loadOverviewData = useCallback(async (silent = false) => {
    const sequence = ++loadSequenceRef.current;
    const token = getAuthToken();
    if (!token) {
      setMetrics(EMPTY_METRICS);
      setHasLoadedData(false);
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

      if (sequence !== loadSequenceRef.current) return false;
      const additions = getVaultAdditionDays(rows);
      const createdInWindow = additions.reduce((sum, day) => sum + day.count, 0);
      let composition = getVaultComposition(rows);
      let passwordHealth = EMPTY_PASSWORD_HEALTH;
      let unavailablePasswords = 0;

      let securityScore = 0;
      let analyzedPasswords = 0;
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

        const health = getPasswordHealth(decryptedRows);
        passwordHealth = health.stats;
        unavailablePasswords = health.unavailable;
        weakPasswords = health.stats.weak;
        analyzedPasswords = health.stats.total;
        securityScore = health.score ?? 0;
        composition = getVaultComposition(decryptedRows);

        recentItems = prioritizeRecentVaultItems(decryptedRows, MAX_RECENT_ITEMS)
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
              color: getItemColor(itemType),
              secure: !item.decryptError,
            };
          });
      } else {
        recentItems = prioritizeRecentVaultItems(rows, MAX_RECENT_ITEMS)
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
              color: getItemColor(itemType),
              secure: false,
            };
          });
      }

      const breachesFound = availableCount(breachRes?.data?.stats?.activeLeaks);
      const deviceCount = availableCount(devicesRes?.stats?.total);

      if (sequence !== loadSequenceRef.current) return false;
      setMetrics({
        totalItems: rows.length,
        securityScore,
        analyzedPasswords,
        weakPasswords,
        breachesFound,
        deviceCount,
        recentItems,
        activitySummary: activitySummary?.stats ? activitySummary : null,
        createdInWindow,
        passwordHealth,
        unavailablePasswords,
        composition,
        additions,
      });
      setLoadError(false);
      setLoadFailure(null);
      setHasLoadedData(true);
      return true;
    } catch (error: unknown) {
      if (sequence !== loadSequenceRef.current) return false;
      setLoadError(true);
      setLoadFailure(error);
      const status = axios.isAxiosError(error) ? Number(error.response?.status || 0) : 0;
      const isAuthError = status === 401 || status === 403;
      const hasToken = Boolean(getAuthToken());
      if (!silent && !isAuthError && hasToken) {
        toast.error('Unable to load overview data right now.');
      }
      return false;
    } finally {
      if (sequence === loadSequenceRef.current) {
        setIsLoading(false);
      }
    }
  }, [decryptItemSecret, isUnlocked]);

  const invalidateOverviewRequests = useCallback(() => {
    loadSequenceRef.current++;
  }, []);

  useEffect(() => {
    void loadOverviewData(false);
    return invalidateOverviewRequests;
  }, [invalidateOverviewRequests, loadOverviewData]);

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
    const pending = isLoading || !hasLoadedData;
    const totalItems = pending ? '—' : metrics.totalItems;
    const securityScore = pending || !isUnlocked || metrics.analyzedPasswords === 0 ? '—' : `${metrics.securityScore}%`;
    const weakPasswords = pending || !isUnlocked ? '—' : metrics.weakPasswords;
    const breachesFound = pending || metrics.breachesFound === null ? '—' : metrics.breachesFound;

    const weakStatus = pending ? 'Waiting for data' : !isUnlocked ? 'Unlock to analyse' : metrics.analyzedPasswords === 0 ? 'No passwords analysed' : metrics.weakPasswords > 0 ? 'Action needed' : 'No weak passwords';
    const breachStatus = metrics.breachesFound === null ? 'Monitor unavailable' : metrics.breachesFound > 0 ? 'Review now' : 'No active alerts';
    const scoreStatus = !isUnlocked || metrics.analyzedPasswords === 0
      ? 'Analysis unavailable'
      : metrics.securityScore >= 80
        ? 'Healthy posture'
        : metrics.securityScore >= 60
          ? 'Needs review'
          : 'Critical review';
    const itemsStatus = pending ? 'Waiting for vault data' : `${metrics.createdInWindow} added in ${OVERVIEW_WINDOW_DAYS}d`;

    return [
      {
        label: 'Total Items',
        art: 'vault' as const,
        value: totalItems,
        icon: Key,
        tone: 'blue',
        change: itemsStatus,
        action: 'View All Vault',
      },
      {
        label: 'Password Health',
        art: 'clear' as const,
        value: securityScore,
        icon: Shield,
        tone: pending || !isUnlocked || metrics.analyzedPasswords === 0 ? 'slate' : metrics.securityScore >= 80 ? 'green' : 'amber',
        change: scoreStatus,
        action: 'View Security Checkup',
      },
      {
        label: 'Weak Passwords',
        art: 'weak' as const,
        value: weakPasswords,
        icon: AlertTriangle,
        tone: pending || !isUnlocked || metrics.analyzedPasswords === 0 ? 'slate' : metrics.weakPasswords > 0 ? 'amber' : 'green',
        change: weakStatus,
        action: 'Fix Weak Passwords',
      },
      {
        label: 'Breaches Found',
        art: 'breach' as const,
        value: breachesFound,
        icon: CheckCircle,
        tone: metrics.breachesFound === null ? 'slate' : metrics.breachesFound > 0 ? 'rose' : 'green',
        change: breachStatus,
        action: 'Open Breach Monitor',
      },
    ];
  }, [hasLoadedData, isLoading, isUnlocked, metrics.analyzedPasswords, metrics.breachesFound, metrics.createdInWindow, metrics.securityScore, metrics.totalItems, metrics.weakPasswords]);

  const securityScoreValue = clamp(metrics.securityScore, 0, 100);
  const securityMessage = useMemo(() => {
    if (isLoading || !hasLoadedData) return 'Load your vault to calculate password health privately on this device.';
    if (!isUnlocked) return 'Unlock vault to calculate password strength and risk signals.';
    if (metrics.analyzedPasswords === 0) return 'Add a login to start your private password-health analysis.';
    if (securityScoreValue >= 85) return 'Your analysed passwords look strong. Keep them unique, and replace any that are exposed.';
    if (securityScoreValue >= 65) return 'Security posture is moderate. Resolve weak or reused passwords this week.';
    return 'Security posture needs attention. Start with weak passwords and breach monitor cleanup.';
  }, [hasLoadedData, isLoading, isUnlocked, metrics.analyzedPasswords, securityScoreValue]);

  const securityTips = useMemo<OverviewTip[]>(() => {
    const tips: OverviewTip[] = [];
    if (!isUnlocked) {
      tips.push({
        title: 'Unlock vault for deep analysis',
        description: 'Overview can show full password-health insights only after vault unlock.',
        icon: Shield,
        action: 'View All Vault',
      });
    } else if (!hasLoadedData || metrics.analyzedPasswords === 0) {
      tips.push({
        title: 'Get to know your vault health',
        description: 'Add a login, then open your security checkup to review password strength.',
        icon: Key,
        action: 'View Security Checkup',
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
        description: 'No weak login passwords detected in this vault snapshot. Open your checkup to review other signals.',
        icon: CheckCircle,
        action: 'View Security Checkup',
      });
    }

    if (metrics.breachesFound === null) {
      tips.push({
        title: 'Breach status unavailable',
        description: 'Open Breach Monitor to retry the latest exposure check.',
        icon: Monitor,
        action: 'Open Breach Monitor',
      });
    } else if (metrics.breachesFound > 0) {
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
  }, [hasLoadedData, isUnlocked, metrics.activitySummary, metrics.analyzedPasswords, metrics.breachesFound, metrics.weakPasswords]);

  if (!hasLoadedData && loadError) return <WorkspaceLoadError title="Couldn’t load Personal Vault" error={loadFailure} retrying={isLoading} onRetry={() => loadOverviewData(false)} />;
  if (!hasLoadedData && isLoading) return <LoadingState workspace title="Opening Personal Vault" description="Loading and analyzing your vault on this device." />;
  return (
    <div className="zk-overview" aria-busy={isLoading}>
      <header className="zk-overview-hero">
        <div>
          <p className="zk-overview-eyebrow"><span /> Personal vault</p>
          <h1>Good to see you, {displayName}.</h1>
          <p className="zk-overview-summary">
            {metrics.deviceCount === null
              ? 'Your private workspace is ready.'
              : `${metrics.deviceCount} trusted device${metrics.deviceCount === 1 ? '' : 's'} connected to this account.`}
          </p>
        </div>
        <div className="zk-overview-hero-actions">
          <button type="button" className="zk-overview-button zk-overview-button-secondary zk-heading-action" onClick={() => void handleRefreshOverview()} disabled={isRefreshing}>
            <SyncIndicator busy={isRefreshing}/>
            {isRefreshing ? 'Syncing' : 'Sync now'}
          </button>
          <button type="button" className="zk-overview-button zk-overview-button-primary zk-heading-action" data-primary="true" onClick={() => handleQuickAction('Add Login')}>
            <Plus size={17} /> New item
          </button>
        </div>
      </header>

      {loadError && (
        <div className="zk-overview-alert" role="status">
          <AlertTriangle size={18} />
          <div><strong>Some live data could not be loaded.</strong><span>Your last available workspace state is shown below.</span></div>
          <button type="button" onClick={() => void handleRefreshOverview()}>Try again</button>
        </div>
      )}

      <section className="zk-overview-stats" aria-label="Vault summary">
        {statCards.map((stat) => (
          <button type="button" className="zk-overview-stat" data-tone={stat.tone} key={stat.label} onClick={() => handleQuickAction(stat.action)}>
            <ProductPictogram kind={stat.art} />
            <div>
              <strong>{stat.value}</strong>
              <span>{stat.label}</span>
            </div>
            <p>{stat.change}</p>
          </button>
        ))}
      </section>

      <div className="zk-overview-main-grid">
        <section className="zk-overview-panel zk-overview-recent">
          <div className="zk-overview-panel-heading">
            <div><p>Recently updated</p><h2>Recent vault items</h2></div>
            <button type="button" onClick={() => handleQuickAction('View All Vault')}>View all <ArrowRight size={15} /></button>
          </div>

          <div className="zk-overview-recent-list">
            {isLoading ? (
              <div className="zk-overview-empty"><ZeroKeyMark size={20} className="" /><p>Loading your vault…</p></div>
            ) : !hasLoadedData ? (
              <div className="zk-overview-empty"><AlertTriangle size={20} /><p>Vault data is unavailable. Try syncing again.</p></div>
            ) : metrics.recentItems.length === 0 ? (
              <div className="zk-overview-empty">
                <span><Key size={21} /></span>
                <div><strong>Your vault is ready</strong><p>Add your first vault item to see it here.</p></div>
                <button type="button" onClick={() => handleQuickAction('Add Login')}>Add item</button>
              </div>
            ) : metrics.recentItems.map((item) => (
              <button className="zk-overview-recent-row" type="button" key={item.id} onClick={() => handleQuickAction('View All Vault')}>
                <span className="zk-overview-item-icon" data-tone={item.color}>{item.icon}</span>
                <span className="zk-overview-item-copy">
                  <strong>{item.name}</strong>
                  <small>{item.subtitle}</small>
                </span>
                <span className="zk-overview-item-meta">
                  <small>{item.updated}</small>
                  <em data-state={item.secure ? 'ready' : 'locked'}>{item.secure ? item.typeLabel : 'Locked'}</em>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        </section>

        <section className="zk-overview-panel zk-overview-health">
          <div className="zk-overview-panel-heading">
            <div><p>Private analysis</p><h2>Password health</h2></div>
            <Shield size={20} />
          </div>
          <div className="zk-overview-health-body">
            <div><HealthMeter value={!isLoading && hasLoadedData && isUnlocked && metrics.analyzedPasswords > 0 ? securityScoreValue : null} label="Password health" /><p className="zk-overview-health-message">{securityMessage}</p></div>
            <PasswordHealthBreakdown stats={metrics.passwordHealth} available={!isLoading && hasLoadedData && isUnlocked} unavailable={metrics.unavailablePasswords} />
          </div>
          <button className="zk-overview-text-action" type="button" onClick={() => handleQuickAction('View Security Checkup')}>
            Open security checkup <ArrowUpRight size={15} />
          </button>
          <details className="zk-score-method"><summary>How this meter is calculated</summary><p>Strong passwords receive full weight, moderate passwords half, and weak or reused passwords zero. The result is averaged across readable login passwords. This is a local password-health estimate, not an overall account-security rating or a breach guarantee.</p></details>
        </section>
      </div>

      <VaultInsights composition={metrics.composition} additions={metrics.additions} available={!isLoading && hasLoadedData} />

      <section className="zk-overview-quick">
        <div className="zk-overview-section-copy">
          <h2>Add a vault item</h2>
        </div>
        <div className="zk-overview-quick-grid">
          {[
            { label: 'Add Login', caption: 'Username and password', icon: Lock, tone: 'blue' },
            { label: 'Secure Note', caption: 'Private text and details', icon: FileText, tone: 'sand' },
            { label: 'Credit Card', caption: 'Payment information', icon: CreditCard, tone: 'rose' },
            { label: 'Identity', caption: 'Personal information', icon: User, tone: 'lavender' },
          ].map((item) => (
            <button type="button" key={item.label} onClick={() => handleQuickAction(item.label)}>
              <span data-tone={item.tone}><item.icon size={20} /></span>
              <span><strong>{item.label}</strong><small>{item.caption}</small></span>
              <Plus size={15} />
            </button>
          ))}
        </div>
      </section>

      <section className="zk-overview-panel zk-overview-recommendations">
        <div className="zk-overview-panel-heading">
          <h2>Recommended next steps</h2>
          <Activity size={20} />
        </div>
        <div className="zk-overview-tip-grid">
          {securityTips.map((tip) => (
            <button type="button" key={tip.title} onClick={() => handleQuickAction(tip.action)}>
              <span><tip.icon size={19} /></span>
              <div><strong>{tip.title}</strong><p>{tip.description}</p></div>
              <ArrowUpRight size={15} />
            </button>
          ))}
        </div>
      </section>

      <WorkspaceFeatureCards />

      <section className="zk-overview-trust-note">
        <span><Monitor size={18} /></span>
        <div>
          <strong>Built around your privacy.</strong>
          <p>Your vault is encrypted on your device. Keep your recovery kit somewhere safe so you can get back in when you need it.</p>
        </div>
        <button type="button" onClick={() => navigate('/docs/technical-whitepaper-code-verified')}>How ZeroKey protects data <ArrowRight size={14} /></button>
      </section>
    </div>
  );
}
