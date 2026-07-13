import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  Activity,
  AlertTriangle,
  ChevronRight,
  Clock3,
  Fingerprint,
  Globe,
  Lightbulb,
  Lock,
  RefreshCw,
  Shield,
  Sparkles,
  Target,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import AboutSection from '@/components/AboutSection';
import { Button } from '@/components/ui/button';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { checkPasswordsBatch, type PwnedUnavailableReason } from '@/lib/pwnedPasswords';
import { fetchTwoFactorStatus } from '@/lib/twoFactorApi';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { buildVaultFieldAad, PERSONAL_VAULT_BINDING_ID } from '@/lib/vaultCrypto';
import {
  buildSecurityStatusMap,
  summarizeSecurityStats,
  type VaultSecurityItem,
  type VaultSecurityStats,
} from '@/lib/vaultSecurity';

const CARD_META_PREFIX = '__zerokey_card__:';
const IDENTITY_META_PREFIX = '__zerokey_identity__:';
const NOTE_META_PREFIX = '__zerokey_note__:';
const SSH_META_PREFIX = '__zerokey_ssh__:';
const LIVE_REFRESH_INTERVAL_MS = 30000;

const EMPTY_STATS: VaultSecurityStats = {
  total: 0,
  strong: 0,
  medium: 0,
  weak: 0,
  reused: 0,
};

type BreachStats = {
  monitoredIds: number;
  activeLeaks: number;
  atRisk: number;
};

const EMPTY_BREACH_STATS: BreachStats = {
  monitoredIds: 0,
  activeLeaks: 0,
  atRisk: 0,
};

type AdvisorAction = 'weak' | 'reused' | 'pwned' | '2fa' | 'breach' | 'scan' | 'none';

type AdvisorInsight = {
  id: string;
  severity: 'critical' | 'warning' | 'info' | 'success';
  title: string;
  description: string;
  affected: string[];
  action: AdvisorAction;
  actionLabel: string;
};

type AdvisorRecommendation = {
  id: string;
  title: string;
  description: string;
  difficulty: 'Easy' | 'Medium' | 'High';
  time: string;
  icon: typeof Shield;
  action: AdvisorAction;
};

type AdvisorSecurityCard = {
  id: string;
  label: string;
  value: string | number;
  tone: 'neutral' | 'good' | 'warn' | 'danger' | 'info';
};

const toneClass: Record<AdvisorSecurityCard['tone'], string> = {
  neutral: 'border-white/10 bg-slate-950/45 text-white',
  good: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
  warn: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  danger: 'border-rose-400/25 bg-rose-500/10 text-rose-200',
  info: 'border-cyan-400/25 bg-cyan-500/10 text-cyan-200',
};

const severityClass: Record<AdvisorInsight['severity'], string> = {
  critical: 'border-rose-400/25 bg-rose-500/10 text-rose-200',
  warning: 'border-amber-400/25 bg-amber-500/10 text-amber-200',
  info: 'border-cyan-400/25 bg-cyan-500/10 text-cyan-200',
  success: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200',
};

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const inferVaultItemType = (fallbackType = 'login', url = '') => {
  const raw = String(url || '');
  if (raw.startsWith(CARD_META_PREFIX)) return 'card';
  if (raw.startsWith(IDENTITY_META_PREFIX)) return 'identity';
  if (raw.startsWith(NOTE_META_PREFIX)) return 'note';
  if (raw.startsWith(SSH_META_PREFIX)) return 'sshkey';
  return fallbackType || 'login';
};

const toDisplayName = (item: VaultSecurityItem) => {
  const candidate = String(item.title || item.username || 'Unknown login').trim();
  return candidate || 'Unknown login';
};

const normalizeItemEncVersion = (value: unknown): number => (
  Number.isInteger(value) && Number(value) > 0 ? Number(value) : 1
);

const buildItemFieldAad = (item: Record<string, unknown>, fieldName: string): string | null => {
  const itemId = String(item.id || '').trim();
  if (!itemId) return null;
  const itemEncVersion = normalizeItemEncVersion(item.itemEncVersion);
  if (itemEncVersion < 2) return null;
  return buildVaultFieldAad({
    vaultId: PERSONAL_VAULT_BINDING_ID,
    itemId,
    itemType: String(item.itemType || 'login') || 'login',
    fieldName,
    encryptionVersion: itemEncVersion,
  });
};

const pwnedUnavailableMessage = (reason: PwnedUnavailableReason) => {
  if (reason === 'backend_unreachable') return 'Compromised-password check unavailable: backend not reachable.';
  if (reason === 'auth_missing') return 'Compromised-password check unavailable: session expired, login again.';
  if (reason === 'service_unavailable') return 'Compromised-password provider temporarily unavailable.';
  return 'Compromised-password check unavailable right now.';
};

export default function AISecurityAdvisor() {
  const navigate = useNavigate();
  const { isUnlocked, decryptItemSecret } = useVaultKey();
  const hasLoggedAdvisorView = useRef(false);

  const [isLoading, setIsLoading] = useState(true);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [lastAnalyzedAt, setLastAnalyzedAt] = useState<string | null>(null);

  const [passwordStats, setPasswordStats] = useState<VaultSecurityStats>(EMPTY_STATS);
  const [compromisedCount, setCompromisedCount] = useState(0);
  const [weakExamples, setWeakExamples] = useState<string[]>([]);
  const [reusedExamples, setReusedExamples] = useState<string[]>([]);
  const [compromisedExamples, setCompromisedExamples] = useState<string[]>([]);

  const [pwnedUnavailable, setPwnedUnavailable] = useState(false);
  const [pwnedUnavailableReason, setPwnedUnavailableReason] = useState<PwnedUnavailableReason>('none');
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [breachStats, setBreachStats] = useState<BreachStats>(EMPTY_BREACH_STATS);

  const getAuthConfig = useCallback(() => {
    const token = getAuthToken();
    if (!token) return null;
    return {
      timeout: 15000,
    };
  }, []);

  const appendAdvisorActivity = useCallback((
    action: string,
    {
      status = 'info',
      targetType = 'advisor',
      targetLabel = 'AI Security Advisor',
      metadata = null,
    }: {
      status?: string;
      targetType?: string;
      targetLabel?: string;
      metadata?: Record<string, unknown> | null;
    } = {},
  ) => {
    appendLocalActivityEvent({
      category: 'security',
      action,
      status,
      targetType,
      targetLabel,
      metadata: {
        sourceFlow: 'ai_security_advisor',
        ...(metadata || {}),
      },
    });
  }, []);

  const loadAdvisorData = useCallback(
    async (silent = false, reportActivity = false): Promise<boolean> => {
      if (!isUnlocked) {
        setPasswordStats(EMPTY_STATS);
        setCompromisedCount(0);
        setWeakExamples([]);
        setReusedExamples([]);
        setCompromisedExamples([]);
        setPwnedUnavailable(false);
        setPwnedUnavailableReason('none');
        setTwoFactorEnabled(false);
        setBreachStats(EMPTY_BREACH_STATS);
        setLastAnalyzedAt(new Date().toISOString());
        setIsLoading(false);
        return false;
      }

      const authConfig = getAuthConfig();
      if (!authConfig) {
        setPasswordStats(EMPTY_STATS);
        setCompromisedCount(0);
        setWeakExamples([]);
        setReusedExamples([]);
        setCompromisedExamples([]);
        setPwnedUnavailable(true);
        setPwnedUnavailableReason('auth_missing');
        setTwoFactorEnabled(false);
        setBreachStats(EMPTY_BREACH_STATS);
        setIsLoading(false);
        return false;
      }

      if (!silent) {
        setIsLoading(true);
      }

      try {
        const [vaultRes, twoFactorStatus, breachRes] = await Promise.all([
          axios.get(apiUrl('/api/vault'), authConfig),
          fetchTwoFactorStatus().catch(() => ({ enabled: false })),
          axios.get(apiUrl('/api/breach/summary'), authConfig).catch(() => null),
        ]);

        const decryptedItems: VaultSecurityItem[] = await Promise.all(
          (Array.isArray(vaultRes.data) ? vaultRes.data : []).map(async (item, index) => {
            try {
              const aadFor = (fieldName: string) => buildItemFieldAad(item as Record<string, unknown>, fieldName);
              const [title, username, password, url] = await Promise.all([
                decryptItemSecret(item, item.siteEncrypted, item.siteNonce, aadFor('siteEncrypted')),
                decryptItemSecret(item, item.usernameEncrypted, item.usernameNonce, aadFor('usernameEncrypted')),
                decryptItemSecret(item, item.passwordEncrypted, item.passwordNonce, aadFor('passwordEncrypted')),
                item.urlEncrypted && item.urlNonce
                  ? decryptItemSecret(item, item.urlEncrypted, item.urlNonce, aadFor('urlEncrypted'))
                  : Promise.resolve(''),
              ]);

              return {
                id: item.id || `row-${index}`,
                itemType: inferVaultItemType(item.itemType || 'login', url),
                title,
                username,
                password,
                url,
                decryptError: false,
              };
            } catch {
              return {
                id: item.id || `row-${index}`,
                itemType: item.itemType || 'login',
                title: 'Unable to decrypt',
                username: '',
                password: 'Unable to decrypt',
                url: '',
                decryptError: true,
              };
            }
          })
        );

        const loginItems = decryptedItems.filter((item) => (item.itemType || 'login') === 'login');
        const statusMap = buildSecurityStatusMap(loginItems);
        const stats = summarizeSecurityStats(loginItems, statusMap);

        const weakItems = loginItems.filter((item) => statusMap[String(item.id)] === 'weak').map(toDisplayName);
        const reusedItems = loginItems.filter((item) => statusMap[String(item.id)] === 'reused').map(toDisplayName);

        const loginPasswords = loginItems
          .map((item) => String(item.password || '').trim())
          .filter((password) => Boolean(password) && password !== 'Unable to decrypt');

        const { countsByPassword, unavailable, reason } = await checkPasswordsBatch(loginPasswords);
        const compromisedItems = loginItems.filter((item) => {
          const password = String(item.password || '').trim();
          if (!password || password === 'Unable to decrypt') return false;
          return (Number(countsByPassword[password]) || 0) > 0;
        });

        setPasswordStats(stats);
        setWeakExamples(weakItems.slice(0, 4));
        setReusedExamples(reusedItems.slice(0, 4));
        setCompromisedCount(compromisedItems.length);
        setCompromisedExamples(compromisedItems.map(toDisplayName).slice(0, 4));

        setPwnedUnavailable(unavailable);
        setPwnedUnavailableReason(reason);
        setTwoFactorEnabled(Boolean(twoFactorStatus.enabled));
        setBreachStats({
          monitoredIds: Number(breachRes?.data?.stats?.monitoredIds) || 0,
          activeLeaks: Number(breachRes?.data?.stats?.activeLeaks) || 0,
          atRisk: Number(breachRes?.data?.stats?.atRisk) || 0,
        });
        if (reportActivity) {
          const atRisk = Number(breachRes?.data?.stats?.atRisk) || 0;
          const riskScore = stats.weak + stats.reused + compromisedItems.length + atRisk;
          appendAdvisorActivity('ai_advisor_scan_completed', {
            status: riskScore > 0 ? 'warning' : 'success',
            targetType: 'advisor',
            targetLabel: 'AI live analysis',
            metadata: {
              weak: stats.weak,
              reused: stats.reused,
              compromised: compromisedItems.length,
              breachAtRisk: atRisk,
              twoFactorEnabled: Boolean(twoFactorStatus.enabled),
            },
          });
        }
        setLastAnalyzedAt(new Date().toISOString());
        return true;
      } catch {
        setPasswordStats(EMPTY_STATS);
        setCompromisedCount(0);
        setWeakExamples([]);
        setReusedExamples([]);
        setCompromisedExamples([]);
        setPwnedUnavailable(true);
        setPwnedUnavailableReason('backend_unreachable');
        setTwoFactorEnabled(false);
        setBreachStats(EMPTY_BREACH_STATS);
        if (!silent) {
          appendAdvisorActivity(reportActivity ? 'ai_advisor_scan_failed' : 'ai_advisor_data_load_failed', {
            status: 'failed',
            targetType: 'advisor',
            targetLabel: reportActivity ? 'AI live analysis' : 'AI Security Advisor',
          });
          toast.error('Unable to load AI security advisor data.');
        }
        return false;
      } finally {
        if (!silent) {
          setIsLoading(false);
        }
      }
    },
    [appendAdvisorActivity, decryptItemSecret, getAuthConfig, isUnlocked]
  );

  useEffect(() => {
    void loadAdvisorData(false);
  }, [loadAdvisorData]);

  useEffect(() => {
    if (hasLoggedAdvisorView.current) return;
    appendAdvisorActivity('ai_advisor_view_opened', {
      status: 'info',
      targetType: 'advisor',
      targetLabel: 'AI Security Advisor',
    });
    hasLoggedAdvisorView.current = true;
  }, [appendAdvisorActivity]);

  useEffect(() => {
    if (!isUnlocked) return undefined;

    const refreshOnFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadAdvisorData(true);
      }
    };

    const intervalId = window.setInterval(() => {
      void loadAdvisorData(true);
    }, LIVE_REFRESH_INTERVAL_MS);

    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };
  }, [isUnlocked, loadAdvisorData]);

  const runAnalysis = async () => {
    if (isAnalyzing) return;

    appendAdvisorActivity('ai_advisor_scan_started', {
      status: 'info',
      targetType: 'advisor',
      targetLabel: 'AI live analysis',
    });
    setIsAnalyzing(true);
    setAnalysisProgress(0);
    const timer = window.setInterval(() => {
      setAnalysisProgress((previous) => (previous < 92 ? previous + 3 : previous));
    }, 110);

    try {
      const ok = await loadAdvisorData(false, true);
      setAnalysisProgress(100);
      if (ok) {
        toast.success('AI advisor updated with latest vault intelligence.');
      } else {
        toast.error('AI advisor scan could not complete right now.');
      }
    } finally {
      window.clearInterval(timer);
      window.setTimeout(() => {
        setIsAnalyzing(false);
        setAnalysisProgress(0);
      }, 350);
    }
  };

  const openAction = (action: AdvisorAction, label: string, source: 'insight' | 'recommendation' = 'insight') => {
    if (action === 'none') {
      appendAdvisorActivity('ai_advisor_noop_action_clicked', {
        status: 'success',
        targetType: 'advisor',
        targetLabel: label,
        metadata: { source, action },
      });
      return;
    }
    if (action === 'scan') {
      appendAdvisorActivity('ai_advisor_scan_action_clicked', {
        status: 'info',
        targetType: 'advisor',
        targetLabel: label,
        metadata: { source, action },
      });
      void runAnalysis();
      return;
    }

    const actionEventMap: Record<Exclude<AdvisorAction, 'scan' | 'none'>, string> = {
      weak: 'ai_advisor_weak_password_opened',
      reused: 'ai_advisor_reused_password_opened',
      pwned: 'ai_advisor_compromised_password_opened',
      '2fa': 'ai_advisor_two_factor_opened',
      breach: 'ai_advisor_breach_monitor_opened',
    };
    const actionStatusMap: Record<Exclude<AdvisorAction, 'scan' | 'none'>, string> = {
      weak: passwordStats.weak > 0 ? 'warning' : 'success',
      reused: passwordStats.reused > 0 ? 'warning' : 'success',
      pwned: compromisedCount > 0 ? 'warning' : 'success',
      '2fa': twoFactorEnabled ? 'success' : 'warning',
      breach: breachStats.atRisk > 0 ? 'warning' : 'info',
    };

    appendAdvisorActivity(actionEventMap[action], {
      status: actionStatusMap[action],
      targetType: 'advisor',
      targetLabel: label,
      metadata: { source, action },
    });

    if (action === 'weak') navigate('/dashboard/vault?security=weak');
    if (action === 'reused') navigate('/dashboard/vault?security=reused');
    if (action === 'pwned') navigate('/dashboard/vault?security=pwned');
    if (action === '2fa') navigate('/dashboard/settings?focus=2fa');
    if (action === 'breach') navigate('/dashboard/breach-monitor');
    toast.info(`${label} view opened.`);
  };

  const evaluatedTotal = passwordStats.strong + passwordStats.medium + passwordStats.weak + passwordStats.reused;
  const baseScore = evaluatedTotal > 0
    ? ((passwordStats.strong + passwordStats.medium * 0.55) / evaluatedTotal) * 100
    : 92;
  const penalty = Math.min(25, compromisedCount * 8)
    + Math.min(16, passwordStats.reused * 2)
    + Math.min(12, passwordStats.weak * 2)
    + (twoFactorEnabled ? 0 : 10)
    + Math.min(12, breachStats.atRisk * 4);
  const securityScore = clamp(Math.round(baseScore - penalty + (twoFactorEnabled ? 3 : 0)), 0, 100);

  const securityCards = useMemo<AdvisorSecurityCard[]>(() => {
    return [
      { id: 'score', label: 'Score', value: securityScore, tone: 'neutral' },
      { id: 'logins', label: 'Logins', value: passwordStats.total, tone: 'neutral' },
      { id: 'strong', label: 'Strong', value: passwordStats.strong, tone: 'good' },
      { id: 'risk', label: 'Weak + Reused', value: passwordStats.weak + passwordStats.reused, tone: 'warn' },
      { id: 'pwned', label: 'Compromised', value: compromisedCount, tone: 'danger' },
      { id: '2fa', label: '2FA', value: twoFactorEnabled ? 'On' : 'Off', tone: 'info' },
    ];
  }, [compromisedCount, passwordStats.reused, passwordStats.strong, passwordStats.total, passwordStats.weak, securityScore, twoFactorEnabled]);

  const insights = useMemo<AdvisorInsight[]>(() => {
    const output: AdvisorInsight[] = [];

    if (compromisedCount > 0) {
      output.push({
        id: 'pwned',
        severity: 'critical',
        title: 'Compromised Password Risk',
        description: `${compromisedCount} login password(s) matched breach datasets and must be rotated first.`,
        affected: compromisedExamples.length ? compromisedExamples : ['Vault passwords'],
        action: 'pwned',
        actionLabel: 'Review Compromised',
      });
    } else if (pwnedUnavailable) {
      output.push({
        id: 'pwned-unavailable',
        severity: 'warning',
        title: 'Compromised Check Unavailable',
        description: pwnedUnavailableMessage(pwnedUnavailableReason),
        affected: ['Breach signal feed'],
        action: 'scan',
        actionLabel: 'Retry Scan',
      });
    }

    if (passwordStats.reused > 0) {
      output.push({
        id: 'reused',
        severity: 'warning',
        title: 'Password Reuse Detected',
        description: `${passwordStats.reused} login item(s) reuse same password across accounts.`,
        affected: reusedExamples.length ? reusedExamples : ['Multiple logins'],
        action: 'reused',
        actionLabel: 'Fix Reuse',
      });
    }

    if (passwordStats.weak > 0) {
      output.push({
        id: 'weak',
        severity: 'warning',
        title: 'Weak Passwords Found',
        description: `${passwordStats.weak} login item(s) have weak entropy and need upgrade.`,
        affected: weakExamples.length ? weakExamples : ['Login vault items'],
        action: 'weak',
        actionLabel: 'Update Weak Passwords',
      });
    }

    if (!twoFactorEnabled) {
      output.push({
        id: '2fa',
        severity: 'info',
        title: '2FA Not Enabled',
        description: 'Account-level authenticator protection is off. Enable it to reduce account takeover risk.',
        affected: ['Primary account'],
        action: '2fa',
        actionLabel: 'Enable 2FA',
      });
    }

    if (breachStats.atRisk > 0) {
      output.push({
        id: 'breach-risk',
        severity: 'critical',
        title: 'Active Breach Incidents',
        description: `${breachStats.atRisk} monitored email(s) currently marked as at-risk.`,
        affected: ['Breach monitor'],
        action: 'breach',
        actionLabel: 'Open Breach Monitor',
      });
    } else if (breachStats.monitoredIds === 0) {
      output.push({
        id: 'breach-setup',
        severity: 'info',
        title: 'Breach Monitoring Not Setup',
        description: 'No monitored email configured yet. Add at least one email for leak detection.',
        affected: ['Breach monitor'],
        action: 'breach',
        actionLabel: 'Start Monitoring',
      });
    }

    if (output.length === 0) {
      output.push({
        id: 'healthy',
        severity: 'success',
        title: 'Security Baseline Looks Healthy',
        description: 'No urgent findings right now. Keep a weekly scan cadence.',
        affected: ['Vault health'],
        action: 'none',
        actionLabel: 'Healthy',
      });
    }

    return output;
  }, [
    breachStats.atRisk,
    breachStats.monitoredIds,
    compromisedCount,
    compromisedExamples,
    passwordStats.reused,
    passwordStats.weak,
    pwnedUnavailable,
    pwnedUnavailableReason,
    reusedExamples,
    twoFactorEnabled,
    weakExamples,
  ]);

  const recommendations = useMemo<AdvisorRecommendation[]>(() => {
    const list: AdvisorRecommendation[] = [];

    if (compromisedCount > 0) {
      list.push({
        id: 'rec-pwned',
        title: 'Replace Compromised Passwords',
        description: 'Rotate exposed credentials with unique strong passwords immediately.',
        difficulty: 'High',
        time: '15 min',
        icon: AlertTriangle,
        action: 'pwned',
      });
    }

    if (passwordStats.reused > 0) {
      list.push({
        id: 'rec-reused',
        title: 'Break Reuse Chains',
        description: 'Every login should have a different password.',
        difficulty: 'Medium',
        time: '10 min',
        icon: Lock,
        action: 'reused',
      });
    }

    if (passwordStats.weak > 0) {
      list.push({
        id: 'rec-weak',
        title: 'Upgrade Weak Passwords',
        description: 'Move weak entries to 16+ character credentials.',
        difficulty: 'Medium',
        time: '8 min',
        icon: Shield,
        action: 'weak',
      });
    }

    if (!twoFactorEnabled) {
      list.push({
        id: 'rec-2fa',
        title: 'Enable Account 2FA',
        description: 'Activate authenticator-based second factor for account sign in.',
        difficulty: 'Easy',
        time: '3 min',
        icon: Fingerprint,
        action: '2fa',
      });
    }

    if (breachStats.monitoredIds === 0 || breachStats.atRisk > 0) {
      list.push({
        id: 'rec-breach',
        title: breachStats.monitoredIds === 0 ? 'Activate Breach Monitoring' : 'Resolve Breach Incidents',
        description: breachStats.monitoredIds === 0
          ? 'Add your primary email to breach monitor for leak visibility.'
          : 'Resolve active incidents and rotate impacted credentials.',
        difficulty: 'Easy',
        time: breachStats.monitoredIds === 0 ? '4 min' : '12 min',
        icon: Globe,
        action: 'breach',
      });
    }

    if (list.length === 0) {
      list.push({
        id: 'rec-scan',
        title: 'Keep Weekly Scan Cadence',
        description: 'Run live analysis every week to keep your posture stable.',
        difficulty: 'Easy',
        time: '2 min',
        icon: RefreshCw,
        action: 'scan',
      });
    }

    return list.slice(0, 5);
  }, [breachStats.atRisk, breachStats.monitoredIds, compromisedCount, passwordStats.reused, passwordStats.weak, twoFactorEnabled]);

  return (
    <div className="mx-auto max-w-6xl space-y-8 pb-10">
      <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
        <div>
          <h1 className="text-[30px] font-semibold tracking-tight text-white md:text-[34px]">
            AI Security Advisor
          </h1>
          <p className="mt-2 flex items-center gap-2 text-[13px] tracking-wide text-slate-400">
            <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
            Live, action-first security intelligence from your vault
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Last analyzed: {lastAnalyzedAt ? new Date(lastAnalyzedAt).toLocaleString() : 'Never'}
          </p>
        </div>

        <Button
          onClick={() => {
            void runAnalysis();
          }}
          disabled={isAnalyzing}
          className="h-11 rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 px-6 font-semibold text-slate-950 hover:from-emerald-400 hover:to-cyan-400"
        >
          {isAnalyzing ? <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> : <Activity className="mr-2 h-4 w-4" />}
          {isAnalyzing ? 'Running Live Scan...' : 'Run Live Analysis'}
        </Button>
      </div>

      {isAnalyzing && (
        <div className="rounded-2xl border border-cyan-400/20 bg-[#0a1622]/80 p-5">
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="font-medium text-cyan-200">Collecting live vault risk signals...</span>
            <span className="tabular-nums font-semibold text-cyan-300">{analysisProgress}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full border border-white/5 bg-slate-800">
            <div
              className="h-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-sky-400 transition-all duration-200"
              style={{ width: `${analysisProgress}%` }}
            />
          </div>
        </div>
      )}

      {pwnedUnavailable && (
        <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
          {pwnedUnavailableMessage(pwnedUnavailableReason)}
        </div>
      )}

      <div className="rounded-3xl border border-white/10 bg-[#0b1422]/75 p-7 md:p-8">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {securityCards.map((card) => (
            <div key={card.id} className={`rounded-xl border px-3 py-2 ${toneClass[card.tone]}`}>
              <p className="text-xs uppercase tracking-widest text-slate-300/80">{card.label}</p>
              <p className="mt-1 text-xl font-semibold">{isLoading ? '...' : card.value}</p>
            </div>
          ))}
        </div>

        <p className="mt-4 text-sm text-slate-300">
          {isLoading
            ? 'Loading live vault intelligence...'
            : `Breach monitor: ${breachStats.monitoredIds} email(s) monitored, ${breachStats.activeLeaks} active leak record(s).`}
        </p>
      </div>

      <div className="rounded-3xl border border-white/10 bg-[#0d1626]/70 p-7 md:p-8">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Lightbulb className="h-5 w-5 text-cyan-300" />
            <h2 className="text-xl font-semibold tracking-tight text-white">Live Insights</h2>
          </div>
          <span className="text-xs uppercase tracking-[0.2em] text-slate-500">{insights.length} Signals</span>
        </div>

        <div className="space-y-4">
          {insights.map((insight) => (
            <div key={insight.id} className="rounded-2xl border border-white/10 bg-slate-950/35 p-5">
              <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex items-center gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest ${severityClass[insight.severity]}`}>
                      {insight.severity}
                    </span>
                  </div>
                  <h3 className="font-semibold text-white">{insight.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">{insight.description}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {insight.affected.slice(0, 4).map((name) => (
                      <span
                        key={`${insight.id}-${name}`}
                        className="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300"
                      >
                        {name}
                      </span>
                    ))}
                  </div>
                </div>

                <Button
                  onClick={() => openAction(insight.action, insight.actionLabel, 'insight')}
                  disabled={insight.action === 'none'}
                  className="h-10 rounded-xl bg-cyan-300 px-5 font-semibold text-slate-950 hover:bg-cyan-200 disabled:bg-slate-800 disabled:text-slate-400"
                >
                  {insight.actionLabel}
                  {insight.action !== 'none' && <ChevronRight className="ml-1.5 h-4 w-4" />}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-3xl border border-white/10 bg-[#0a1322]/75 p-7 md:p-8">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Target className="h-5 w-5 text-emerald-300" />
            <h2 className="text-xl font-semibold tracking-tight text-white">Recommended Actions</h2>
          </div>
          <span className="text-xs uppercase tracking-[0.2em] text-slate-500">{recommendations.length} Tasks</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {recommendations.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openAction(item.action, item.title, 'recommendation')}
              className="rounded-2xl border border-white/10 bg-slate-950/40 p-5 text-left transition-all hover:border-cyan-400/30 hover:bg-slate-950/55"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/20 bg-cyan-500/10 text-cyan-200">
                  <item.icon className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-semibold text-white">{item.title}</h3>
                  <p className="mt-1 text-sm text-slate-300">{item.description}</p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <Clock3 className="h-3.5 w-3.5" />
                  {item.time}
                </div>
                <span className="rounded-full border border-white/20 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-slate-300">
                  {item.difficulty}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>

      <AboutSection
        title="About AI Security Advisor"
        description="Live intelligence built from your vault entries, 2FA status, and breach monitor signals."
        bullets={[
          'Weak and reused signals are computed from decrypted login items only.',
          'Compromised checks use live Pwned Passwords range API integration.',
          'Each recommendation routes directly to the page where you can fix it.',
        ]}
      />
    </div>
  );
}


