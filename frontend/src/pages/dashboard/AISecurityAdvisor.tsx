import AdvisorWorkspace, { type AdvisorAction, type AdvisorInsight, type AdvisorRecommendation } from '@/components/workspace/AdvisorWorkspace';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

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
  const [hasData, setHasData] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [breachAvailable, setBreachAvailable] = useState(false);
  const loadVersion = useRef(0);
  const [lastAnalyzedAt, setLastAnalyzedAt] = useState<string | null>(null);

  const [passwordStats, setPasswordStats] = useState<VaultSecurityStats>(EMPTY_STATS);
  const [compromisedCount, setCompromisedCount] = useState(0);
  const [weakExamples, setWeakExamples] = useState<string[]>([]);
  const [reusedExamples, setReusedExamples] = useState<string[]>([]);
  const [compromisedExamples, setCompromisedExamples] = useState<string[]>([]);

  const [pwnedUnavailable, setPwnedUnavailable] = useState(false);
  const [pwnedUnavailableReason, setPwnedUnavailableReason] = useState<PwnedUnavailableReason>('none');
  const [twoFactorEnabled, setTwoFactorEnabled] = useState<boolean | null>(null);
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
      const requestVersion = ++loadVersion.current;
      if (!isUnlocked) {
        setPasswordStats(EMPTY_STATS);
        setCompromisedCount(0);
        setWeakExamples([]);
        setReusedExamples([]);
        setCompromisedExamples([]);
        setPwnedUnavailable(false);
        setPwnedUnavailableReason('none');
        setTwoFactorEnabled(null);
        setBreachStats(EMPTY_BREACH_STATS);
        setHasData(false);
        setLoadError(null);
        setBreachAvailable(false);
        setLastAnalyzedAt(null);
        setIsLoading(false);
        return false;
      }

      const authConfig = getAuthConfig();
      if (!authConfig) {
        setHasData(false);
        setBreachAvailable(false);
        setLoadError('Your session is unavailable. Sign in again before refreshing the analysis.');
        setPasswordStats(EMPTY_STATS);
        setCompromisedCount(0);
        setWeakExamples([]);
        setReusedExamples([]);
        setCompromisedExamples([]);
        setPwnedUnavailable(true);
        setPwnedUnavailableReason('auth_missing');
        setTwoFactorEnabled(null);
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
          fetchTwoFactorStatus().catch(() => null),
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

        const loginItems = decryptedItems.filter((item) => !item.decryptError && (item.itemType || 'login') === 'login');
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

        if (requestVersion !== loadVersion.current) return false;
        setHasData(true);
        setLoadError(null);
        setBreachAvailable(Boolean(breachRes?.data?.stats));
        setPasswordStats(stats);
        setWeakExamples(weakItems.slice(0, 4));
        setReusedExamples(reusedItems.slice(0, 4));
        setCompromisedCount(compromisedItems.length);
        setCompromisedExamples(compromisedItems.map(toDisplayName).slice(0, 4));

        setPwnedUnavailable(unavailable);
        setPwnedUnavailableReason(reason);
        setTwoFactorEnabled(typeof twoFactorStatus?.enabled === 'boolean' ? twoFactorStatus.enabled : null);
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
              twoFactorEnabled: twoFactorStatus?.enabled ?? null,
            },
          });
        }
        setLastAnalyzedAt(new Date().toISOString());
        return true;
      } catch {
        if (requestVersion !== loadVersion.current) return false;
        setHasData(false);
        setBreachAvailable(false);
        setLoadError('Analysis could not finish. Refresh to try loading your available security signals again.');
        setPasswordStats(EMPTY_STATS);
        setCompromisedCount(0);
        setWeakExamples([]);
        setReusedExamples([]);
        setCompromisedExamples([]);
        setPwnedUnavailable(true);
        setPwnedUnavailableReason('backend_unreachable');
        setTwoFactorEnabled(null);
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
        if (requestVersion === loadVersion.current) setIsLoading(false);
      }
    },
    [appendAdvisorActivity, decryptItemSecret, getAuthConfig, isUnlocked]
  );

  const invalidatePendingLoads = useCallback(() => { loadVersion.current++; }, []);

  useEffect(() => {
    void loadAdvisorData(false);
    return invalidatePendingLoads;
  }, [loadAdvisorData, invalidatePendingLoads]);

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
    if (isAnalyzing || isLoading || !isUnlocked) return;
    appendAdvisorActivity('ai_advisor_scan_started', {
      status: 'info', targetType: 'advisor', targetLabel: 'Security analysis',
    });
    setIsAnalyzing(true);
    try {
      const ok = await loadAdvisorData(false, true);
      if (ok) toast.success('Advisor updated with the latest available signals.');
      else toast.error('Advisor analysis could not complete right now.');
    } finally {
      setIsAnalyzing(false);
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

  const insights = useMemo<AdvisorInsight[]>(() => {
    const output: AdvisorInsight[] = [];
    if (!hasData) return output;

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

    if (twoFactorEnabled === false) {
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

    if (breachAvailable && breachStats.atRisk > 0) {
      output.push({
        id: 'breach-risk',
        severity: 'critical',
        title: 'Active Breach Incidents',
        description: `${breachStats.atRisk} monitored email(s) currently marked as at-risk.`,
        affected: ['Breach monitor'],
        action: 'breach',
        actionLabel: 'Open Breach Monitor',
      });
    } else if (breachAvailable && breachStats.monitoredIds === 0) {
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

    if (twoFactorEnabled === null || !breachAvailable) {
      output.push({
        id: 'incomplete-sources', severity: 'info', title: 'Some account signals are unavailable',
        description: 'Two-factor or breach-monitor status could not be confirmed. Refresh before drawing a conclusion.',
        affected: [], action: 'scan', actionLabel: 'Retry missing checks',
      });
    }
    if (passwordStats.total === 0) {
      output.push({
        id: 'no-logins', severity: 'info', title: 'No login passwords to evaluate yet',
        description: 'Save login items in your vault to get password-specific recommendations.',
        affected: [], action: 'none', actionLabel: 'No logins',
      });
    }
    if (output.length === 0) {
      output.push({
        id: 'healthy',
        severity: 'success',
        title: 'No urgent findings in this review',
        description: 'The available checks reported no urgent finding. This does not rule out every security risk.',
        affected: ['Vault health'],
        action: 'none',
        actionLabel: 'Healthy',
      });
    }

    return output;
  }, [
    hasData,
    breachAvailable,
    passwordStats.total,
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
    if (!hasData) return list;

    if (compromisedCount > 0) {
      list.push({
        id: 'rec-pwned',
        title: 'Replace Compromised Passwords',
        description: 'Rotate exposed credentials with unique strong passwords immediately.',
        difficulty: 'High',
        time: '15 min',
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
        action: 'weak',
      });
    }

    if (twoFactorEnabled === false) {
      list.push({
        id: 'rec-2fa',
        title: 'Enable Account 2FA',
        description: 'Activate authenticator-based second factor for account sign in.',
        difficulty: 'Easy',
        time: '3 min',
        action: '2fa',
      });
    }

    if (breachAvailable && (breachStats.monitoredIds === 0 || breachStats.atRisk > 0)) {
      list.push({
        id: 'rec-breach',
        title: breachStats.monitoredIds === 0 ? 'Activate Breach Monitoring' : 'Resolve Breach Incidents',
        description: breachStats.monitoredIds === 0
          ? 'Add your primary email to breach monitor for leak visibility.'
          : 'Resolve active incidents and rotate impacted credentials.',
        difficulty: 'Easy',
        time: breachStats.monitoredIds === 0 ? '4 min' : '12 min',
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
        action: 'scan',
      });
    }

    return list.slice(0, 5);
  }, [hasData, breachAvailable, breachStats.atRisk, breachStats.monitoredIds, compromisedCount, passwordStats.reused, passwordStats.weak, twoFactorEnabled]);

  return <AdvisorWorkspace
    isUnlocked={isUnlocked} isLoading={isLoading} isAnalyzing={isAnalyzing}
    hasData={hasData} loadError={loadError} lastAnalyzedAt={lastAnalyzedAt}
    passwordStats={passwordStats} compromisedCount={compromisedCount}
    pwnedUnavailable={pwnedUnavailable} pwnedMessage={pwnedUnavailableMessage(pwnedUnavailableReason)}
    twoFactorEnabled={twoFactorEnabled} breachStats={breachAvailable ? breachStats : null}
    insights={insights} recommendations={recommendations}
    onAnalyze={() => { void runAnalysis(); }} onAction={openAction}
  />;
}


