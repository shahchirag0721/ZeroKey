import { useEffect, useRef, useState } from 'react';
import TwoFactorSetupPanel from '@/components/auth/TwoFactorSetupPanel';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import {
  User,
  Lock,
  Bell,
  Globe,
  Save,
  Eye,
  EyeOff,
  AlertTriangle,
  Settings,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import SettingsWorkspace, { type SettingsSection } from '@/components/workspace/SettingsWorkspace';
import StepUpModal from '@/components/security/StepUpModal';
import {
  clearStoredUserProfile,
  deriveInitials,
  onUserProfileUpdated,
  readStoredUserProfile,
  saveStoredUserProfile,
} from '@/lib/userProfile';
import {
  disableTwoFactor,
  enableTwoFactor,
  fetchTwoFactorStatus,
  regenerateTwoFactorRecoveryCodes,
  startTwoFactorSetup,
  type TwoFactorSetupResponse,
  type TwoFactorStatus,
} from '@/lib/twoFactorApi';
import {
  requestStepUpChallenge,
  verifyStepUpChallenge,
  type StepUpChallenge,
} from '@/lib/stepUpApi';
import {
  credentialToAssertionPayload,
  requestPasskeyAssertionOptions,
  toNavigatorAssertionOptions,
  verifyPasskeyAssertion,
} from '@/lib/passkeysApi';
import { appendLocalActivityEvent } from '@/lib/activityLocal';
import { clearAuthToken, getAuthSessionGeneration, getAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import {
  createMasterRotationPayload,
  createVaultRootKeyRotationPayload,
  DUAL_SECRET_KDF_ALGORITHM,
  deriveAuthSecret,
  getDefaultAuthArgon2Profile,
  getStoredVaultKdfMaterial,
  isValidVaultKdfMaterial,
  storeVaultKdfMaterial,
  verifyVaultRootUnchanged,
} from '@/lib/vaultCrypto';
import {
  evaluateLocalMasterPasswordPolicy,
  evaluateMasterPasswordPolicy,
  MAX_MASTER_PASSPHRASE_LENGTH,
  MIN_MASTER_PASSPHRASE_LENGTH,
} from '@/lib/security/masterPasswordPolicy';
import {
  formatAccountKey,
  isValidNormalizedAccountKey,
  normalizeAccountKeyInput,
  readAccountKeyForEmail,
  saveAccountKeyForEmail,
} from '@/lib/accountKey';
import {
  readSecurityPreferences,
  toSyncedSecurityPreferences,
  writeSecurityPreferences,
  type SyncedSecurityPreferences,
} from '@/lib/securityPreferences';
import { getWebQuickUnlockPolicyMessage, isWebQuickUnlockAllowed } from '@/lib/quickUnlockPolicy';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { normalizeQuickUnlockPin } from '@/lib/quickUnlockPin';
import {
  fetchSecurityPreferencesFromServer,
  fetchSecuritySyncSnapshot,
  saveSecurityPreferencesToServer,
} from '@/lib/securityPreferencesApi';
import {
  fetchNotificationPreferencesFromServer,
  saveNotificationPreferencesToServer,
  type NotificationPreferenceState,
} from '@/lib/notificationsApi';
import {
  fetchAccountDeletionStatus,
  fetchProfileServerSnapshot,
  scheduleAccountDeletion,
  type AccountDeletionStatus,
} from '@/lib/profileSettingsApi';

import { fetchKdfProfileStatus, type KdfProfileStatus } from '@/lib/kdfProfileApi';
import { upgradeKdfProfile } from '@/lib/kdfUpgrade';
import { withWebsiteVaultReadback } from '@/lib/websiteVaultReadback';
import { useWorkspaceLifetime } from '@/hooks/useWorkspaceLifetime';

type SettingsStepUpAction = 'rotate_master_key' | 'rotate_vault_root_key'
  | 'cancel_recovery_reset' | 'upgrade_kdf_profile';

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferenceState = {
  securityIncidents: true,
  breachRadar: true,
  systemUpgrades: true,
  emergencyAccess: true,
  shareActivity: true,
  deviceSessions: true,
  vaultActivity: false,
  updatedAt: null,
};

const DEFAULT_ACCOUNT_DELETION_STATUS: AccountDeletionStatus = {
  pending: false,
  requestedAt: null,
  scheduledFor: null,
  waitDays: 7,
  confirmText: 'DELETE MY ACCOUNT',
};















function formatArgonProfile(profile: { memoryKib: number; iterations: number; parallelism: number } | null) {
  if (!profile) return '--';
  return `m=${profile.memoryKib}KiB | t=${profile.iterations} | p=${profile.parallelism}`;
}

function formatKdfDateTime(value: string | null) {
  if (!value) return '--';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '--';
  return parsed.toLocaleString();
}

export default function SettingsPage() {
  const location = useLocation();
  const {
    isUnlocked,
    hasQuickUnlockPin,
    quickUnlockBlockedByHighSecurity,
    quickUnlockNeedsFullUnlock,
    configureQuickUnlockPin,
    clearQuickUnlockPin,
    lock,
    unlock,
  } = useVaultKey();
  const initialProfile = readStoredUserProfile();
  const initialSecurityPreferences = readSecurityPreferences();
  const quickUnlockAllowed = isWebQuickUnlockAllowed();
  const quickUnlockPinControlsAllowed = quickUnlockAllowed && !quickUnlockBlockedByHighSecurity;
  const twoFactorSectionRef = useRef<HTMLDivElement | null>(null);
  const [activeSettingsSection, setActiveSettingsSection] = useState<SettingsSection>(() => new URLSearchParams(location.search).get('focus') === '2fa' ? 'authentication' : 'profile');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [currentMasterKey, setCurrentMasterKey] = useState('');
  const [newMasterKey, setNewMasterKey] = useState('');
  const [verifyMasterKey, setVerifyMasterKey] = useState('');
  const [rootRotationRecoveryKey, setRootRotationRecoveryKey] = useState('');
  const [showRootRotationRecoveryKey, setShowRootRotationRecoveryKey] = useState(false);
  const [accountSecretKey, setAccountSecretKey] = useState(readAccountKeyForEmail(initialProfile.email));
  const [showAccountSecretKey, setShowAccountSecretKey] = useState(false);
  const [isRotatingMasterKey, setIsRotatingMasterKey] = useState(false);
  const [isRotatingVaultRootKey, setIsRotatingVaultRootKey] = useState(false);
  const [twoFactorState, setTwoFactorState] = useState<TwoFactorStatus>({
    enabled: false,
    method: null,
    enabledAt: null,
    setupPending: false,
    recoveryCodesRemaining: 0,
  });
  const [twoFactorSetup, setTwoFactorSetup] = useState<TwoFactorSetupResponse | null>(null);
  const [twoFactorSetupCode, setTwoFactorSetupCode] = useState('');
  const [twoFactorDisableCode, setTwoFactorDisableCode] = useState('');
  const [twoFactorRecoveryCode, setTwoFactorRecoveryCode] = useState('');
  const [latestRecoveryCodes, setLatestRecoveryCodes] = useState<string[]>([]);
  const [isTwoFactorLoading, setIsTwoFactorLoading] = useState(false);
  const [twoFactorLoaded, setTwoFactorLoaded] = useState(false);
  const [twoFactorStatusError, setTwoFactorStatusError] = useState('');
  const [twoFactorPulse, setTwoFactorPulse] = useState(false);
  const [stepUpChallenge, setStepUpChallenge] = useState<StepUpChallenge | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpRecoveryCode, setStepUpRecoveryCode] = useState('');
  const [useStepUpRecovery, setUseStepUpRecovery] = useState(false);
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [pendingStepUpAction, setPendingStepUpAction] = useState<SettingsStepUpAction | null>(null);





  const [kdfProfileStatus, setKdfProfileStatus] = useState<KdfProfileStatus | null>(null);
  const getKdfLifetime = useWorkspaceLifetime('settings-kdf-upgrade');
  const [profileUpgradePassphrase, setProfileUpgradePassphrase] = useState('');
  const [isUpgradingKdfProfile, setIsUpgradingKdfProfile] = useState(false);
  const [isKdfProfileLoading, setIsKdfProfileLoading] = useState(true);

  const [profile, setProfile] = useState({
    name: initialProfile.name,
    email: initialProfile.email,
    fingerprintPhrase: initialProfile.fingerprintPhrase,
  });
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isPrimaryEmailEditable, setIsPrimaryEmailEditable] = useState(false);
  const [accountDeletionStatus, setAccountDeletionStatus] = useState<AccountDeletionStatus>(DEFAULT_ACCOUNT_DELETION_STATUS);
  const [accountDeletionConfirmText, setAccountDeletionConfirmText] = useState('');
  const [accountDeletionReason, setAccountDeletionReason] = useState('');
  const [isSchedulingAccountDeletion, setIsSchedulingAccountDeletion] = useState(false);
  const [isCancellingRecoveryFlow, setIsCancellingRecoveryFlow] = useState(false);

  const [notifications, setNotifications] = useState<NotificationPreferenceState>(DEFAULT_NOTIFICATION_PREFERENCES);

  useEffect(() => {
    if (!profile.email) return;
    const stored = readAccountKeyForEmail(profile.email);
    if (stored) {
      setAccountSecretKey(stored);
    }
  }, [profile.email]);

  const [preferences, setPreferences] = useState({
    darkMode: false,
    autoLock: initialSecurityPreferences.autoLock,
    autoLockTime: String(initialSecurityPreferences.autoLockMinutes),
    sessionExpiryEnabled: initialSecurityPreferences.sessionExpiryEnabled,
    sessionExpiryTime: String(initialSecurityPreferences.sessionExpiryMinutes),
    pinUnlock: initialSecurityPreferences.pinUnlock,
    clipboardClear: initialSecurityPreferences.clipboardClear,
    clipboardClearSeconds: String(initialSecurityPreferences.clipboardClearSeconds),
  });
  const [quickUnlockPin, setQuickUnlockPin] = useState('');
  const hasCompletedInitialNotificationHydrationRef = useRef(false);
  const isApplyingRemoteNotificationsRef = useRef(false);
  const hasSkippedInitialNotificationSaveRef = useRef(false);

  useEffect(() => {
    if (quickUnlockPinControlsAllowed) {
      return;
    }
    clearQuickUnlockPin();
    setQuickUnlockPin('');
    const merged = writeSecurityPreferences({ pinUnlock: false });
    setPreferences((prev) => ({
      ...prev,
      pinUnlock: merged.pinUnlock,
    }));
  }, [clearQuickUnlockPin, quickUnlockPinControlsAllowed]);

  const applySecurityPreferences = (remote: SyncedSecurityPreferences) => {
    const merged = writeSecurityPreferences({
      darkMode: false,
      autoLock: remote.autoLock,
      autoLockMinutes: remote.autoLockMinutes,
      clipboardClear: remote.clipboardClear,
      sessionExpiryEnabled: remote.sessionExpiryEnabled,
      sessionExpiryMinutes: remote.sessionExpiryMinutes,
    });

    setPreferences((prev) => {
      const next = {
        ...prev,
        darkMode: false,
        autoLock: merged.autoLock,
        autoLockTime: String(merged.autoLockMinutes),
        sessionExpiryEnabled: merged.sessionExpiryEnabled,
        sessionExpiryTime: String(merged.sessionExpiryMinutes),
        clipboardClear: merged.clipboardClear,
      };

      if (
        prev.autoLock === next.autoLock
        && prev.autoLockTime === next.autoLockTime
        && prev.sessionExpiryEnabled === next.sessionExpiryEnabled
        && prev.sessionExpiryTime === next.sessionExpiryTime
        && prev.clipboardClear === next.clipboardClear
      ) {
        return prev;
      }
      return next;
    });

  };

  const updateSyncedSecurityPreferences = (changes: Partial<SyncedSecurityPreferences>) => {
    const next = toSyncedSecurityPreferences(changes);
    applySecurityPreferences(next);
    void saveSecurityPreferencesToServer(next).catch(() => {
      toast.error('Could not save security preferences. Please try again.');
    });
  };

  const applyRemoteNotificationPreferences = (remote: NotificationPreferenceState) => {
    isApplyingRemoteNotificationsRef.current = true;
    setNotifications((prev) => {
      const next: NotificationPreferenceState = {
        securityIncidents: remote.securityIncidents,
        breachRadar: remote.breachRadar,
        systemUpgrades: remote.systemUpgrades,
        emergencyAccess: remote.emergencyAccess,
        shareActivity: remote.shareActivity,
        deviceSessions: remote.deviceSessions,
        vaultActivity: remote.vaultActivity,
        updatedAt: remote.updatedAt ?? null,
      };

      if (
        prev.securityIncidents === next.securityIncidents
        && prev.breachRadar === next.breachRadar
        && prev.systemUpgrades === next.systemUpgrades
        && prev.emergencyAccess === next.emergencyAccess
        && prev.shareActivity === next.shareActivity
        && prev.deviceSessions === next.deviceSessions
        && prev.vaultActivity === next.vaultActivity
      ) {
        return prev;
      }
      return next;
    });

    hasCompletedInitialNotificationHydrationRef.current = true;
    window.setTimeout(() => {
      isApplyingRemoteNotificationsRef.current = false;
    }, 0);
  };

  const applyRemoteTwoFactorState = (next: TwoFactorStatus) => {
    setTwoFactorState((prev) => {
      if (
        prev.enabled === next.enabled
        && prev.method === next.method
        && prev.enabledAt === next.enabledAt
        && prev.setupPending === next.setupPending
        && prev.recoveryCodesRemaining === next.recoveryCodesRemaining
      ) {
        return prev;
      }
      return next;
    });
  };

  const loadTwoFactorStatus = async (silent = true) => {
    try {
      const status = await fetchTwoFactorStatus();
      setTwoFactorState(status);
      setTwoFactorLoaded(true);
      setTwoFactorStatusError('');
    } catch {
      setTwoFactorStatusError('Unable to load authenticator status. Retry before making changes.');
      if (!silent) {
        toast.error('Unable to load 2FA status.');
      }
    }
  };

  const getApiErrorMessage = (error: unknown, fallback: string) => {
    if (!axios.isAxiosError(error)) {
      return error instanceof Error ? error.message : fallback;
    }

    const responseData = error.response?.data;
    const responseMessage =
      typeof responseData === 'string'
        ? responseData
        : (responseData as { error?: string } | undefined)?.error;

    if (typeof responseMessage === 'string' && responseMessage.includes('Check app time synchronization')) {
      return `${responseMessage} If this keeps repeating, restart the backend.`;
    }
    if (responseMessage) return responseMessage;
    if (error.response?.status === 404) {
      return 'Requested API route not found. Restart the backend.';
    }
    return error.message || fallback;
  };

  const resetStepUpState = () => {
    setStepUpChallenge(null);
    setStepUpCode('');
    setStepUpRecoveryCode('');
    setUseStepUpRecovery(false);
    setStepUpBusy(false);
    setPendingStepUpAction(null);
  };

  const launchStepUpFlow = async (
    action: string,
    pendingAction: SettingsStepUpAction,
  ) => {
    try {
      const challenge = await requestStepUpChallenge(action);
      setStepUpChallenge(challenge);
      setStepUpCode('');
      setStepUpRecoveryCode('');
      setUseStepUpRecovery(false);
      setPendingStepUpAction(pendingAction);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to start step-up challenge.'));
    }
  };

  const maybeHandleStepUpError = async (
    error: unknown,
    pendingAction: SettingsStepUpAction,
  ) => {
    if (!axios.isAxiosError(error)) return false;
    if (error.response?.status !== 403) return false;
    if (!error.response?.data?.stepUpRequired) return false;
    const action = String(error.response?.data?.action || '').trim();
    if (!action) return false;
    await launchStepUpFlow(action, pendingAction);
    return true;
  };

  const handleKdfProfileUpgrade = async () => {
    const signal = getKdfLifetime();
    if (!signal) return;
    setIsUpgradingKdfProfile(true);
    try {
      const upgraded = await withWebsiteVaultReadback(signal, (verifier, operationSignal) =>
        upgradeKdfProfile(profileUpgradePassphrase, accountSecretKey || undefined, operationSignal, verifier));
      if (getKdfLifetime() !== signal) return;
      if (upgraded) toast.success('Vault profile upgraded and verified.');
      else toast.info('Your vault profile is already current.');
    } catch (error: unknown) {
      if (getKdfLifetime() === signal) toast.error(getApiErrorMessage(error, 'Unable to verify the vault profile upgrade.'));
    } finally {
      if (getKdfLifetime() === signal) {
        const status = await fetchKdfProfileStatus().catch(() => null);
        if (getKdfLifetime() === signal) {
          setKdfProfileStatus(status);
          setIsUpgradingKdfProfile(false);
          setProfileUpgradePassphrase('');
        }
      }
    }
  };

  const replayPendingStepUpAction = async (pendingAction: SettingsStepUpAction) => {
    if (pendingAction === 'upgrade_kdf_profile') {
      await handleKdfProfileUpgrade();
      return;
    }
    if (pendingAction === 'rotate_vault_root_key') {
      await handleRotateVaultRootKey();
      return;
    }
    if (pendingAction === 'cancel_recovery_reset') {
      await handleCancelActiveRecoveryFlow();
      return;
    }
    await handleChangePassword();
  };

  const handleVerifyStepUpCode = async (credentials?: import('@/lib/stepUpApi').StepUpPasswordCredentials) => {
    if (!stepUpChallenge) return;
    const code = credentials || useStepUpRecovery ? '' : stepUpCode.trim();
    const recoveryCode = !credentials && useStepUpRecovery ? stepUpRecoveryCode.trim().toUpperCase() : '';
    if (!credentials && !code && !recoveryCode) {
      toast.error('Enter TOTP code or recovery code.');
      return;
    }

    try {
      setStepUpBusy(true);
      await verifyStepUpChallenge({
        challengeId: stepUpChallenge.challengeId,
        password: credentials ? { challenge: stepUpChallenge, credentials } : undefined,
        code: code || undefined,
        recoveryCode: recoveryCode || undefined,
      });
      const pendingAction = pendingStepUpAction;
      resetStepUpState();
      toast.success('Step-up verified.');
      if (pendingAction) {
        await replayPendingStepUpAction(pendingAction);
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Step-up verification failed.'));
      setStepUpBusy(false);
    }
  };

  const handleVerifyStepUpPasskey = async () => {
    if (!stepUpChallenge) return;

    try {
      setStepUpBusy(true);
      const optionsPayload = await requestPasskeyAssertionOptions();
      const assertion = await navigator.credentials.get({
        publicKey: toNavigatorAssertionOptions(optionsPayload.publicKey),
      });
      if (!assertion) {
        throw new Error('Passkey assertion cancelled.');
      }
      const payload = credentialToAssertionPayload(
        assertion as PublicKeyCredential,
        optionsPayload.challengeId,
      );
      await verifyPasskeyAssertion(payload);
      toast.success('Passkey step-up verified.');
      const pendingAction = pendingStepUpAction;
      resetStepUpState();
      if (pendingAction) {
        await replayPendingStepUpAction(pendingAction);
      }
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Passkey step-up failed.'));
      setStepUpBusy(false);
    }
  };



  const formatDeletionDateTime = (value: string | null) => {
    if (!value) return '--';
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return '--';
    return parsed.toLocaleString('en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  useEffect(() => onUserProfileUpdated(() => {
    const next = readStoredUserProfile();
    setProfile((prev) => ({
      name: next.name,
      email: prev.email || next.email,
      fingerprintPhrase: next.fingerprintPhrase,
    }));
  }), []);

  useEffect(() => {
    void loadTwoFactorStatus(false);
  }, []);



  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('focus') !== '2fa') return;

    setActiveSettingsSection('authentication');
    const frameId = window.requestAnimationFrame(() => twoFactorSectionRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'nearest' }));
    setTwoFactorPulse(true);
    const timeoutId = window.setTimeout(() => setTwoFactorPulse(false), 1800);
    return () => { window.clearTimeout(timeoutId); window.cancelAnimationFrame(frameId); };
  }, [location.search]);

  useEffect(() => {
    let cancelled = false;

    const syncSnapshot = async () => {
      try {
        const [snapshot, remoteNotifications, remoteProfile, remoteDeletionStatus, remoteKdfStatus] = await Promise.all([
          fetchSecuritySyncSnapshot(),
          fetchNotificationPreferencesFromServer().catch(() => null),
          fetchProfileServerSnapshot().catch(() => null),
          fetchAccountDeletionStatus().catch(() => null),
          fetchKdfProfileStatus().catch(() => null),
        ]);
        if (cancelled) return;

        if (snapshot.preferences) {
          applySecurityPreferences(snapshot.preferences);
        }

        if (snapshot.twoFactor) {
          applyRemoteTwoFactorState(snapshot.twoFactor);
        }
        if (remoteNotifications) {
          applyRemoteNotificationPreferences(remoteNotifications);
        }
        if (remoteProfile?.email) {
          setProfile((prev) => ({
            ...prev,
            email: remoteProfile.email,
          }));
          setIsPrimaryEmailEditable(Boolean(remoteProfile.emailEditable));
          saveStoredUserProfile({ email: remoteProfile.email });
        }
        if (remoteDeletionStatus) {
          setAccountDeletionStatus(remoteDeletionStatus);
        }
        setKdfProfileStatus(remoteKdfStatus);
        return;
      } catch {
        // Compatibility fallback for older backend builds where snapshot route is absent.
        // Keep this path silent to avoid noisy popups during navigation.
        try {
          const [remotePrefs, remoteTwoFactor, remoteNotifications, remoteProfile, remoteDeletionStatus, remoteKdfStatus] = await Promise.all([
            fetchSecurityPreferencesFromServer().catch(() => null),
            fetchTwoFactorStatus().catch(() => null),
            fetchNotificationPreferencesFromServer().catch(() => null),
            fetchProfileServerSnapshot().catch(() => null),
            fetchAccountDeletionStatus().catch(() => null),
            fetchKdfProfileStatus().catch(() => null),
          ]);
          if (cancelled) return;
          if (remotePrefs) {
            applySecurityPreferences(remotePrefs);
          }
          if (remoteTwoFactor) {
            applyRemoteTwoFactorState(remoteTwoFactor);
          }
          if (remoteNotifications) {
            applyRemoteNotificationPreferences(remoteNotifications);
          }
          if (remoteProfile?.email) {
            setProfile((prev) => ({
              ...prev,
              email: remoteProfile.email,
            }));
            setIsPrimaryEmailEditable(Boolean(remoteProfile.emailEditable));
            saveStoredUserProfile({ email: remoteProfile.email });
          }
          if (remoteDeletionStatus) {
            setAccountDeletionStatus(remoteDeletionStatus);
          }
          setKdfProfileStatus(remoteKdfStatus);
        } catch {
          // No-op: keep current UI state if sync is unavailable.
        }
      } finally {
        if (!cancelled) {
          setIsKdfProfileLoading(false);
          hasCompletedInitialNotificationHydrationRef.current = true;
        }
      }
    };

    void syncSnapshot();

    const onFocus = () => {
      void syncSnapshot();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncSnapshot();
      }
    };
    const intervalId = window.setInterval(() => {
      void syncSnapshot();
    }, 15000);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    writeSecurityPreferences({
      pinUnlock: preferences.pinUnlock,
      clipboardClearSeconds: preferences.clipboardClearSeconds === '10'
        ? 10
        : preferences.clipboardClearSeconds === '60'
          ? 60
          : 30,
    });
  }, [
    preferences.clipboardClearSeconds,
    preferences.pinUnlock,
  ]);

  useEffect(() => {
    if (!hasSkippedInitialNotificationSaveRef.current) {
      hasSkippedInitialNotificationSaveRef.current = true;
      return;
    }
    if (
      !hasCompletedInitialNotificationHydrationRef.current
      || isApplyingRemoteNotificationsRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (
        !hasCompletedInitialNotificationHydrationRef.current
        || isApplyingRemoteNotificationsRef.current
      ) {
        return;
      }
      void saveNotificationPreferencesToServer(notifications).catch(() => {
        // Keep current UI state if notification preference sync fails.
      });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [notifications]);

  const handlePinToggle = (checked: boolean) => {
    if (!quickUnlockPinControlsAllowed) {
      setPreferences({ ...preferences, pinUnlock: false });
      clearQuickUnlockPin();
      setQuickUnlockPin('');
      toast.info(quickUnlockAllowed
        ? 'Quick PIN unlock is disabled for high-security vault profiles.'
        : getWebQuickUnlockPolicyMessage());
      return;
    }
    setPreferences({ ...preferences, pinUnlock: checked });
    if (!checked) {
      clearQuickUnlockPin();
      setQuickUnlockPin('');
      toast.success('Quick PIN unlock disabled.');
      return;
    }
    toast.info('Quick PIN unlock enabled. Set your 4-digit PIN below.');
  };

  const handleSaveQuickUnlockPin = async () => {
    if (!quickUnlockPinControlsAllowed) {
      toast.error(quickUnlockAllowed
        ? 'Quick PIN unlock is disabled for high-security vault profiles.'
        : 'Quick PIN unlock is disabled by web policy.');
      return;
    }
    if (quickUnlockNeedsFullUnlock) {
      toast.error('Unlock with master password once, then set your Quick PIN.');
      return;
    }
    const safePin = normalizeQuickUnlockPin(quickUnlockPin);
    setQuickUnlockPin(safePin);
    if (safePin.length !== 4) {
      toast.error('Enter a valid 4-digit PIN.');
      return;
    }
    if (!isUnlocked) {
      toast.error('Unlock vault first, then set PIN.');
      return;
    }
    const ok = await configureQuickUnlockPin(safePin);
    if (!ok) {
      toast.error('Unable to save PIN unlock. Try again.');
      return;
    }
    setQuickUnlockPin('');
    toast.success('Quick unlock PIN saved.');
  };

  const handleSaveProfile = () => {
    setIsSavingProfile(true);
    try {
      const saved = saveStoredUserProfile({
        name: profile.name,
        email: profile.email,
        fingerprintPhrase: profile.fingerprintPhrase,
      });
      setProfile({ name: saved.name, email: saved.email, fingerprintPhrase: saved.fingerprintPhrase });
      appendLocalActivityEvent({
        category: 'auth',
        action: 'profile_updated',
        status: 'success',
        targetType: 'profile',
        targetLabel: saved.email || saved.name || 'Profile',
      });
      toast.success('Profile updated.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSchedulePermanentDeletion = async () => {
    const requiredPhrase = accountDeletionStatus.confirmText || DEFAULT_ACCOUNT_DELETION_STATUS.confirmText;
    const typedPhrase = accountDeletionConfirmText.trim().toUpperCase();
    if (typedPhrase !== requiredPhrase) {
      toast.error(`Type exactly "${requiredPhrase}" to continue.`);
      return;
    }

    setIsSchedulingAccountDeletion(true);
    try {
      const nextStatus = await scheduleAccountDeletion(requiredPhrase, accountDeletionReason);
      if (!nextStatus) {
        toast.error('Session expired. Please login again.');
        return;
      }

      setAccountDeletionStatus(nextStatus);
      setAccountDeletionConfirmText('');
      setAccountDeletionReason('');

      appendLocalActivityEvent({
        category: 'security',
        action: 'account_deletion_scheduled',
        status: 'warning',
        targetType: 'account',
        targetLabel: 'Account deletion',
      });

      toast.warning(`Account deletion scheduled. It will be permanently deleted in ${nextStatus.waitDays} days.`);
      clearAuthToken();
      clearStoredUserProfile();
      lock({ clearQuickUnlock: true });
      window.setTimeout(() => {
        window.location.href = '/login';
      }, 200);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to schedule account deletion right now.'));
    } finally {
      setIsSchedulingAccountDeletion(false);
    }
  };

  const handleChangePassword = async () => {
    const currentKey = currentMasterKey;
    const newKey = newMasterKey;
    const verifyKey = verifyMasterKey;

    if (!currentKey || !newKey || !verifyKey) {
      toast.error('Current key, new key, and verify key are required.');
      return;
    }
    const safeEmail = profile.email.trim();
    const localPolicy = evaluateLocalMasterPasswordPolicy(newKey, { email: safeEmail });
    if (!localPolicy.ok) {
      toast.error(localPolicy.message);
      return;
    }
    if (newKey !== verifyKey) {
      toast.error('Verify key does not match new key.');
      return;
    }
    if (currentKey === newKey) {
      toast.error('New master key must be different from current key.');
      return;
    }

    const token = getAuthToken();
    if (!token) {
      toast.error('Session expired. Please login again.');
      return;
    }

    const material = getStoredVaultKdfMaterial();
    if (!material) {
      toast.error('Vault profile missing on this device. Login again and retry.');
      return;
    }
    const requiresAccountKey = material.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
    const normalizedAccountKey = normalizeAccountKeyInput(accountSecretKey);
    const effectiveAccountKey = isValidNormalizedAccountKey(normalizedAccountKey)
      ? formatAccountKey(normalizedAccountKey)
      : '';
    if (requiresAccountKey && !effectiveAccountKey) {
      toast.error('Account Secret Key required for this vault profile.');
      return;
    }

    setIsRotatingMasterKey(true);
    const sessionGeneration = getAuthSessionGeneration();
    appendLocalActivityEvent({
      category: 'security',
      action: 'master_key_rotation_requested',
      status: 'info',
      targetType: 'account',
      targetLabel: 'Master key rotation',
    });

    try {
      const fullPolicy = await evaluateMasterPasswordPolicy(newKey, { email: safeEmail });
      if (!fullPolicy.ok) {
        const breachCountHint = fullPolicy.reason === 'breached' && fullPolicy.breachedCount
          ? ` Seen ${fullPolicy.breachedCount.toLocaleString()} times in breach data.`
          : '';
        toast.error(`${fullPolicy.message}${breachCountHint}`);
        return;
      }
      if (fullPolicy.warnings.length > 0) {
        toast.warning(fullPolicy.warnings[0].message);
      }

      let authSalt = material.kdfSalt;
      let authProfile = getDefaultAuthArgon2Profile();

      if (safeEmail) {
        try {
          const preloginRes = await axios.post(
            apiUrl('/api/auth/prelogin'),
            { email: safeEmail },
            { timeout: 10000 }
          );
          authSalt = typeof preloginRes.data?.authSalt === 'string' && preloginRes.data.authSalt
            ? preloginRes.data.authSalt
            : authSalt;
          authProfile = {
            ...authProfile,
            memoryKib: Number(preloginRes.data?.argon2MemoryKib) || authProfile.memoryKib,
            iterations: Number(preloginRes.data?.argon2Iterations) || authProfile.iterations,
            parallelism: Number(preloginRes.data?.argon2Parallelism) || authProfile.parallelism,
          };
        } catch {
          // Keep local material defaults as fallback.
        }
      }

      const [currentAuthSecret, newAuthSecret] = await Promise.all([
        deriveAuthSecret(currentKey, authSalt, authProfile, effectiveAccountKey || undefined),
        deriveAuthSecret(newKey, authSalt, authProfile, effectiveAccountKey || undefined),
      ]);

      let rotationPayload: Awaited<ReturnType<typeof createMasterRotationPayload>>;
      try {
        rotationPayload = await createMasterRotationPayload(
          currentKey,
          newKey,
          material,
          effectiveAccountKey || undefined
        );
      } catch {
        throw new Error('Current key is invalid or vault key material is outdated. Unlock vault and retry.');
      }

      if (getAuthSessionGeneration() !== sessionGeneration || !getAuthToken()) return;
      const rotateRes = await axios.post(
        apiUrl('/api/auth/master-key/rotate'),
        {
          currentPassword: currentAuthSecret,
          newPassword: newAuthSecret,
          ...rotationPayload,
        },
        {
          timeout: 15000,
        }
      );

      const updatedMaterial: unknown = rotateRes.data?.kdfMaterial;
      if (!isValidVaultKdfMaterial(updatedMaterial) || updatedMaterial.keyVersion !== rotationPayload.expectedKeyVersion + 1
        || (updatedMaterial.rootGeneration ?? 1) !== rotationPayload.expectedRootGeneration
        || updatedMaterial.vaultKeyWrappedByMaster !== rotationPayload.newVaultKeyWrappedByMaster
        || updatedMaterial.masterWrapNonce !== rotationPayload.newMasterWrapNonce
        || !await verifyVaultRootUnchanged(newKey, material, updatedMaterial, effectiveAccountKey || undefined, currentKey)) {
        throw new Error('The changed master profile could not be verified. Try signing in with the new passphrase.');
      }
      if (getAuthSessionGeneration() !== sessionGeneration || !getAuthToken()) return;
      storeVaultKdfMaterial(updatedMaterial);

      setCurrentMasterKey('');
      setNewMasterKey('');
      setVerifyMasterKey('');
      if (effectiveAccountKey && profile.email) {
        saveAccountKeyForEmail(profile.email, effectiveAccountKey);
      }

      appendLocalActivityEvent({
        category: 'security',
        action: 'master_key_rotated',
        status: 'success',
        targetType: 'account',
        targetLabel: 'Master key rotation',
      });
      toast.success('Master key rotated successfully.');
    } catch (error: unknown) {
      if (await maybeHandleStepUpError(error, 'rotate_master_key')) {
        return;
      }
      const message = getApiErrorMessage(error, 'Unable to rotate master key right now.');
      appendLocalActivityEvent({
        category: 'security',
        action: 'master_key_rotate_failed',
        status: 'failed',
        targetType: 'account',
        targetLabel: 'Master key rotation',
      });
      toast.error(message);
    } finally {
      setIsRotatingMasterKey(false);
    }
  };

  const loadVaultItemEnvelopesForRootRotation = async () => {
    const [activeRes, trashRes] = await Promise.all([
      axios.get(apiUrl('/api/vault'), { timeout: 15000 }),
      axios.get(apiUrl('/api/vault?trash=1'), { timeout: 15000 }),
    ]);
    const allItems = [
      ...(Array.isArray(activeRes.data) ? activeRes.data : []),
      ...(Array.isArray(trashRes.data) ? trashRes.data : []),
    ];

    const byItemId = new Map<string, {
      vaultItemId: string;
      wrappedItemKey: string;
      itemKeyWrapNonce: string;
      itemEncVersion: number;
    }>();
    const missingEnvelopeIds: string[] = [];

    for (const rawItem of allItems) {
      const item = rawItem && typeof rawItem === 'object'
        ? rawItem as Record<string, unknown>
        : null;
      const itemId = String(item?.id || '').trim();
      if (!itemId) continue;
      if (byItemId.has(itemId)) continue;

      const wrappedItemKey = String(item?.wrappedItemKey || '').trim();
      const itemKeyWrapNonce = String(item?.itemKeyWrapNonce || '').trim();
      const itemEncVersion = Number.isInteger(item?.itemEncVersion)
        && Number(item?.itemEncVersion) > 0
        ? Number(item?.itemEncVersion)
        : 1;

      if (!wrappedItemKey || !itemKeyWrapNonce) {
        missingEnvelopeIds.push(itemId);
        continue;
      }

      byItemId.set(itemId, {
        vaultItemId: itemId,
        wrappedItemKey,
        itemKeyWrapNonce,
        itemEncVersion,
      });
    }

    if (missingEnvelopeIds.length > 0) {
      throw new Error(`Envelope migration required for ${missingEnvelopeIds.length} vault item(s) before root-key rotation.`);
    }

    return Array.from(byItemId.values());
  };

  const handleRotateVaultRootKey = async () => {
    if (!isUnlocked) {
      toast.error('Vault must be unlocked before root key rotation.');
      return;
    }

    const currentKey = currentMasterKey;
    if (!currentKey || currentKey.length < MIN_MASTER_PASSPHRASE_LENGTH) {
      toast.error('Enter your current key before rotating vault root key.');
      return;
    }

    const recoveryKey = String(rootRotationRecoveryKey || '').trim();
    if (!recoveryKey) {
      toast.error('Enter your recovery key to rotate vault root key.');
      return;
    }

    const material = getStoredVaultKdfMaterial();
    if (!material) {
      toast.error('Vault key material unavailable. Please login again.');
      return;
    }

    const requiresAccountKey = material.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
    const normalizedAccountKey = normalizeAccountKeyInput(accountSecretKey);
    const hasAccountKeyInput = normalizedAccountKey.length > 0;
    if (hasAccountKeyInput && !isValidNormalizedAccountKey(normalizedAccountKey)) {
      toast.error('Account secret key format is invalid.');
      return;
    }
    if (requiresAccountKey && !hasAccountKeyInput) {
      toast.error('Account secret key is required for this vault.');
      return;
    }
    const effectiveAccountKey = hasAccountKeyInput ? formatAccountKey(normalizedAccountKey) : '';

    setIsRotatingVaultRootKey(true);
    const sessionGeneration = getAuthSessionGeneration();
    try {
      let authSalt = material.kdfSalt;
      let authProfile = getDefaultAuthArgon2Profile();
      if (profile.email) {
        try {
          const preloginRes = await axios.post(
            apiUrl('/api/auth/prelogin'),
            { email: profile.email.trim().toLowerCase() },
            { timeout: 10000 }
          );
          authSalt = typeof preloginRes.data?.authSalt === 'string' && preloginRes.data.authSalt
            ? preloginRes.data.authSalt
            : authSalt;
          authProfile = {
            ...authProfile,
            memoryKib: Number(preloginRes.data?.argon2MemoryKib) || authProfile.memoryKib,
            iterations: Number(preloginRes.data?.argon2Iterations) || authProfile.iterations,
            parallelism: Number(preloginRes.data?.argon2Parallelism) || authProfile.parallelism,
          };
        } catch {
          // Keep local defaults.
        }
      }

      const currentAuthSecret = await deriveAuthSecret(
        currentKey,
        authSalt,
        authProfile,
        effectiveAccountKey || undefined
      );
      const vaultItemEnvelopes = await loadVaultItemEnvelopesForRootRotation();
      const rotationPayload = await createVaultRootKeyRotationPayload({
        currentMasterPassword: currentKey,
        recoveryKey,
        material,
        vaultItemEnvelopes,
        accountKey: effectiveAccountKey || undefined,
      });

      if (getAuthSessionGeneration() !== sessionGeneration || !getAuthToken()) return;
      const rotateRes = await axios.post(
        apiUrl('/api/auth/vault-root-key/rotate'),
        {
          currentPassword: currentAuthSecret,
          ...rotationPayload,
        },
        {
          timeout: 60000,
        }
      );

      if (getAuthSessionGeneration() !== sessionGeneration || !getAuthToken()) return;
      const updatedMaterial: unknown = rotateRes.data?.kdfMaterial;
      if (!isValidVaultKdfMaterial(updatedMaterial) || updatedMaterial.rootGeneration !== rotationPayload.expectedRootGeneration + 1
        || updatedMaterial.keyVersion !== rotationPayload.expectedKeyVersion + 1
        || updatedMaterial.vaultKeyWrappedByMaster !== rotationPayload.newVaultKeyWrappedByMaster
        || updatedMaterial.masterWrapNonce !== rotationPayload.newMasterWrapNonce
        || updatedMaterial.vaultKeyWrappedByRecovery !== rotationPayload.newVaultKeyWrappedByRecovery
        || updatedMaterial.recoveryWrapNonce !== rotationPayload.newRecoveryWrapNonce
        || !await unlock(currentKey, updatedMaterial,
        effectiveAccountKey || undefined, profile.email)) {
        lock();
        throw new Error('The rotated vault profile could not be verified. Sign in again to load the current vault.');
      }
      clearQuickUnlockPin();
      appendLocalActivityEvent({
        category: 'security',
        action: 'vault_root_key_rotated',
        status: 'success',
        targetType: 'account',
        targetLabel: 'Vault root key rotation',
      });
      setRootRotationRecoveryKey('');
      toast.success(`Vault root key rotated for ${Number(rotateRes.data?.rotatedItemCount || 0)} item(s).`);
    } catch (error: unknown) {
      if (await maybeHandleStepUpError(error, 'rotate_vault_root_key')) {
        return;
      }
      appendLocalActivityEvent({
        category: 'security',
        action: 'vault_root_key_rotate_failed',
        status: 'failed',
        targetType: 'account',
        targetLabel: 'Vault root key rotation',
      });
      toast.error(getApiErrorMessage(error, 'Unable to rotate vault root key right now.'));
    } finally {
      setIsRotatingVaultRootKey(false);
    }
  };





  const handleStartTwoFactorSetup = async (forceRegenerate = false) => {
    setIsTwoFactorLoading(true);
    try {
      const setup = await startTwoFactorSetup(profile.email || profile.name || undefined, forceRegenerate);
      setTwoFactorSetup(setup);
      setLatestRecoveryCodes([]);
      setTwoFactorSetupCode('');
      setTwoFactorRecoveryCode('');
      setTwoFactorDisableCode('');
      toast.success(forceRegenerate
        ? 'Secret regenerated. Update the authenticator app entry, then verify.'
        : 'Scan the setup code in Google Authenticator, then verify.');
      await loadTwoFactorStatus(true);
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to start 2FA setup.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const handleConfirmTwoFactorEnable = async () => {
    const code = twoFactorSetupCode.replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      toast.error('Enter a valid 6-digit authenticator code.');
      return;
    }

    setIsTwoFactorLoading(true);
    try {
      const result = await enableTwoFactor(code);
      setTwoFactorState(result);
      setLatestRecoveryCodes(result.recoveryCodes);
      setTwoFactorSetup(null);
      setTwoFactorSetupCode('');
      toast.success('2FA enabled successfully.');
    } catch (error: unknown) {
      toast.error(getApiErrorMessage(error, 'Unable to enable 2FA.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const handleDisableTwoFactor = async () => {
    const code = twoFactorDisableCode.replace(/\D/g, '').slice(0, 6);
    const recoveryCode = twoFactorRecoveryCode.trim().toUpperCase();
    if (!code && !recoveryCode) {
      toast.error('Enter authenticator code or recovery code to disable 2FA.');
      return;
    }

    setIsTwoFactorLoading(true);
    try {
      const status = await disableTwoFactor({
        code: code || undefined,
        recoveryCode: recoveryCode || undefined,
      });
      setTwoFactorState(status);
      setTwoFactorDisableCode('');
      setTwoFactorRecoveryCode('');
      setLatestRecoveryCodes([]);
      setTwoFactorSetup(null);
      toast.success('2FA disabled.');
    } catch (error: unknown) {
      setTwoFactorDisableCode('');
      setTwoFactorRecoveryCode('');
      toast.error(getApiErrorMessage(error, 'Unable to disable 2FA.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const handleRegenerateRecoveryCodes = async () => {
    const code = twoFactorDisableCode.replace(/\D/g, '').slice(0, 6);
    const recoveryCode = twoFactorRecoveryCode.trim().toUpperCase();
    if (!code && !recoveryCode) {
      toast.error('Enter authenticator code or recovery code to regenerate recovery codes.');
      return;
    }

    setIsTwoFactorLoading(true);
    try {
      const result = await regenerateTwoFactorRecoveryCodes({
        code: code || undefined,
        recoveryCode: recoveryCode || undefined,
      });
      setTwoFactorState(result);
      setLatestRecoveryCodes(result.recoveryCodes);
      setTwoFactorDisableCode('');
      setTwoFactorRecoveryCode('');
      toast.success('New recovery codes generated.');
    } catch (error: unknown) {
      setTwoFactorDisableCode('');
      setTwoFactorRecoveryCode('');
      toast.error(getApiErrorMessage(error, 'Unable to regenerate recovery codes.'));
    } finally {
      setIsTwoFactorLoading(false);
    }
  };

  const handleCancelActiveRecoveryFlow = async () => {
    if (isCancellingRecoveryFlow) return;
    setIsCancellingRecoveryFlow(true);
    try {
      const response = await axios.post(
        apiUrl('/api/auth/recovery/cancel-active'),
        {},
        { timeout: 12000 }
      );
      const cancelledChallenges = Number(response.data?.cancelledChallenges || 0);
      appendLocalActivityEvent({
        category: 'recovery',
        action: 'recovery_reset_cancelled',
        status: 'warning',
        targetType: 'recovery',
        targetLabel: 'Active recovery flow',
        metadata: {
          cancelledChallenges,
        },
      });
      appendLocalActivityEvent({
        category: 'recovery',
        action: 'recovery_settings_changed',
        status: 'warning',
        targetType: 'recovery',
        targetLabel: 'Active recovery flow cancelled',
        metadata: {
          changeType: 'recovery_reset_cancelled',
          cancelledChallenges,
        },
      });
      if (cancelledChallenges > 0) {
        toast.success(`Cancelled ${cancelledChallenges} active recovery request${cancelledChallenges === 1 ? '' : 's'}.`);
      } else {
        toast.success('No active recovery requests were found.');
      }
    } catch (error: unknown) {
      if (await maybeHandleStepUpError(error, 'cancel_recovery_reset')) {
        return;
      }
      toast.error(getApiErrorMessage(error, 'Unable to cancel active recovery request right now.'));
    } finally {
      setIsCancellingRecoveryFlow(false);
    }
  };

  const handleCopyRecoveryCodes = async () => {
    if (!latestRecoveryCodes.length) {
      toast.error('No recovery codes available to copy.');
      return;
    }
    const text = latestRecoveryCodes.join('\n');
    const copiedOk = await copyTextToClipboardSecure(text);
    if (!copiedOk) {
      toast.error('Unable to copy recovery codes.');
      return;
    }
    toast.success('Recovery codes copied.');
  };

  const handleCopyValue = async (value: string, label: string) => {
    const text = String(value || '').trim();
    if (!text) {
      toast.error(`No ${label} available to copy.`);
      return;
    }
    const copiedOk = await copyTextToClipboardSecure(text);
    if (!copiedOk) {
      toast.error(`Unable to copy ${label}.`);
      return;
    }
    toast.success(`${label} copied.`);
  };


  return (
    <>
      <SettingsWorkspace
        activeSection={activeSettingsSection}
        onSectionChange={setActiveSettingsSection}
        unlocked={isUnlocked}
        autoLock={preferences.autoLock}
        clipboardClear={preferences.clipboardClear}
        profile={(
          <div className="zk-settings-control">


                      <div className="flex items-center gap-3 mb-4">
                        <div className="zk-settings-section-icon w-8 h-8 flex items-center justify-center">
                          <User className="w-4 h-4" />
                        </div>
                        <div>
                          <h2 className="text-[15px] font-semibold text-foreground tracking-tight">Identity Profile</h2>
                          <p className="text-[11px] text-muted-foreground">Your account name and primary email</p>
                        </div>
                      </div>

                      <div className="flex flex-col md:flex-row gap-3.5 items-start mb-5">
                        <div className="zk-settings-avatar rounded-xl">
                          <div className="w-full h-full rounded-2xl bg-card flex items-center justify-center text-3xl font-bold text-emerald-700">
                            {deriveInitials(profile.name, profile.email)}
                          </div>
                        </div>

                        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-3.5 w-full">
                          <div className="space-y-2">
                            <label className="text-[11px] font-semibold text-muted-foreground tracking-wide pl-1">Your name</label>
                            <Input aria-label="Your name"
                              value={profile.name}
                              onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                              className="bg-card backdrop-blur-xl border border-border focus:border-primary/60 hover:border-border h-9 text-[12px] font-medium rounded-xl transition-all placeholder:text-muted-foreground text-foreground"
                            />
                          </div>
                          <div className="space-y-2">
                            <label className="text-[11px] font-semibold text-muted-foreground tracking-wide pl-1">Primary Email</label>
                            <Input aria-label="Primary email"
                              type="email"
                              value={profile.email}
                              readOnly={!isPrimaryEmailEditable}
                              className={`bg-card backdrop-blur-xl border h-9 text-[12px] font-medium rounded-xl transition-all placeholder:text-muted-foreground text-foreground ${
                                isPrimaryEmailEditable
                                  ? 'border-border focus:border-primary/60 hover:border-border'
                                  : 'border-border opacity-85 cursor-not-allowed'
                              }`}
                            />
                            <p className="text-[10px] text-muted-foreground pl-1">
                              Permanent after account creation.
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-6 rounded-2xl border border-border bg-muted p-5">
                        <p className="text-[11px] font-semibold text-muted-foreground tracking-widest uppercase">Account Fingerprint Phrase</p>
                        <p className="text-[12px] text-muted-foreground mt-1">Locally derived from your account identity (not server-stored)</p>
                        <div className="mt-3 px-4 py-3 rounded-xl bg-muted border border-border text-[13px] font-mono tracking-wide text-primary shadow-inner">
                          {profile.fingerprintPhrase || 'Unavailable'}
                        </div>
                      </div>

                      <div className="flex justify-end border-t border-border pt-6 mt-6">
                        <Button
                          onClick={handleSaveProfile}
                          disabled={isSavingProfile}
                          className="zk-settings-save h-10 px-6 rounded-lg"
                        >
                          <Save className="w-3.5 h-3.5 mr-2" />
                          {isSavingProfile ? 'Saving...' : 'Save profile'}
                        </Button>
                      </div>


                    </div>
        )}
        privacy={(
          <div className="zk-settings-control">

                        <div className="flex items-center gap-3 mb-4">
                          <div className="zk-settings-section-icon w-8 h-8 flex items-center justify-center">
                            <Settings className="w-4 h-4" />
                          </div>
                          <div>
                            <h2 className="text-[15px] font-semibold text-foreground tracking-tight">Unlock & privacy</h2>
                            <p className="text-[11px] text-muted-foreground">Background security behavior</p>
                          </div>
                        </div>

                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-[13px] font-semibold text-foreground mb-0.5">Vault Auto-Lock</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Lock after inactivity in this tab. Reloading or reopening the page also requires unlock.</p>
                            </div>
                            <Switch aria-label="Auto Lock" checked={preferences.autoLock} onCheckedChange={(checked) => updateSyncedSecurityPreferences({ autoLock: checked })} />
                          </div>

                          {preferences.autoLock && (
                            <div className="pl-4 border-l-2 border-indigo-500/30">
                              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest mb-2">Timeout Threshold</p>
                              <div className="flex items-center gap-3">
                                <Input aria-label="Auto-lock timeout in minutes"
                                  type="number"
                                  min={1}
                                  max={120}
                                  value={preferences.autoLockTime}
                                  onChange={(e) => {
                                    const next = e.target.value.replace(/[^\d]/g, '').slice(0, 3);
                                    setPreferences((prev) => ({ ...prev, autoLockTime: next }));
                                  }}
                                  onBlur={(e) => updateSyncedSecurityPreferences({ autoLockMinutes: Number.parseInt(e.target.value, 10) })}
                                  className="bg-card border-border focus:border-indigo-400/60 h-9 w-24 text-[13px] font-medium rounded-xl text-center"
                                />
                                <span className="text-[12px] text-muted-foreground font-semibold">Minutes</span>
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-2 border-t border-border">
                            <div>
                              <p className="text-[13px] font-semibold text-foreground mb-0.5">Session Expiry</p>
                              <p className="text-[11px] text-muted-foreground font-medium">
                                Limit how long a sign-in session lasts
                              </p>
                            </div>
                            <Switch aria-label="Session Expiry Enabled"
                              checked={preferences.sessionExpiryEnabled}
                              onCheckedChange={(checked) => updateSyncedSecurityPreferences({ sessionExpiryEnabled: checked })}
                            />
                          </div>

                          {preferences.sessionExpiryEnabled && (
                            <div className="pl-4 border-l-2 border-indigo-500/30 space-y-2">
                              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Session TTL</p>
                              <div className="flex items-center gap-3">
                                <Input aria-label="Session expiry in minutes"
                                  type="number"
                                  min={5}
                                  max={43200}
                                  value={preferences.sessionExpiryTime}
                                  onChange={(e) => {
                                    const next = e.target.value.replace(/[^\d]/g, '').slice(0, 5);
                                    setPreferences((prev) => ({ ...prev, sessionExpiryTime: next }));
                                  }}
                                  onBlur={(e) => updateSyncedSecurityPreferences({ sessionExpiryMinutes: Number.parseInt(e.target.value, 10) })}
                                  className="bg-card border-border focus:border-indigo-400/60 h-9 w-28 text-[13px] font-medium rounded-xl text-center"
                                />
                                <span className="text-[12px] text-muted-foreground font-semibold">Minutes</span>
                              </div>
                              <p className="text-[10px] text-muted-foreground">Applies on next login token issuance.</p>
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-2 border-t border-border">
                            <div>
                              <p className="text-[13px] font-semibold text-foreground mb-0.5">Quick PIN Unlock</p>
                              <p className="text-[11px] text-muted-foreground font-medium">
                                {!quickUnlockAllowed
                                  ? 'Disabled on web by default (browser-storage risk reduction)'
                                  : quickUnlockBlockedByHighSecurity
                                    ? 'Disabled for high-security vault profile (account secret key mode)'
                                    : 'Use 4-digit PIN on lock screen (reduced-trust mode)'}
                              </p>
                            </div>
                            <Switch aria-label="Quick PIN unlock"
                              checked={quickUnlockPinControlsAllowed ? preferences.pinUnlock : false}
                              onCheckedChange={handlePinToggle}
                              disabled={!quickUnlockPinControlsAllowed}
                            />
                          </div>

                          {!quickUnlockPinControlsAllowed && (
                            <div className="pl-4 border-l-2 border-amber-500/30 space-y-1.5">
                              <p className="text-[10px] font-semibold text-amber-700 uppercase tracking-widest">Policy</p>
                              <p className="text-[11px] text-amber-700">
                                {quickUnlockAllowed
                                  ? 'Quick PIN unlock is disabled for high-security vault profiles.'
                                  : getWebQuickUnlockPolicyMessage()}
                              </p>
                            </div>
                          )}

                          {quickUnlockPinControlsAllowed && preferences.pinUnlock && (
                            <div className="pl-4 border-l-2 border-indigo-500/30 space-y-3">
                              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">PIN Setup</p>
                              <div className="flex items-center gap-2.5">
                                <Input aria-label="Quick unlock PIN"
                                  type="password"
                                  inputMode="numeric"
                                  maxLength={4}
                                  value={quickUnlockPin}
                                  onChange={(e) => setQuickUnlockPin(normalizeQuickUnlockPin(e.target.value))}
                                  placeholder={hasQuickUnlockPin ? 'Update 4-digit PIN' : 'Set 4-digit PIN'}
                                  className="bg-card border-border focus:border-indigo-400/60 h-9 w-44 text-[13px] font-medium rounded-xl text-center tracking-[0.3em]"
                                />
                                <Button
                                  type="button"
                                  onClick={handleSaveQuickUnlockPin}
                                  className="h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/40 text-primary-foreground hover:bg-indigo-500/30 text-[10px] uppercase tracking-widest"
                                >
                                  {hasQuickUnlockPin ? 'Update PIN' : 'Save PIN'}
                                </Button>
                              </div>
                              {hasQuickUnlockPin && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    clearQuickUnlockPin();
                                    setQuickUnlockPin('');
                                    toast.success('Quick unlock PIN removed.');
                                  }}
                                  className="text-[11px] text-rose-700 hover:text-rose-700"
                                >
                                  Remove saved PIN
                                </button>
                              )}
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-2">
                            <div>
                              <p className="text-[13px] font-semibold text-foreground mb-0.5">Purge Clipboard</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Wipe copied secrets after timeout if clipboard is unchanged</p>
                            </div>
                            <Switch aria-label="Clipboard Clear" checked={preferences.clipboardClear} onCheckedChange={(checked) => updateSyncedSecurityPreferences({ clipboardClear: checked })} />
                          </div>
                          {preferences.clipboardClear && (
                            <div className="pl-4 border-l-2 border-indigo-500/30 space-y-2">
                              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Clipboard Timeout</p>
                              <div className="flex items-center gap-2">
                                {['10', '30', '60'].map((seconds) => {
                                  const active = preferences.clipboardClearSeconds === seconds;
                                  return (
                                    <button
                                      key={seconds}
                                      type="button"
                                      aria-pressed={active}
                                      onClick={() => setPreferences((prev) => ({ ...prev, clipboardClearSeconds: seconds }))}
                                      className={`h-8 min-w-14 rounded-lg border text-[11px] font-semibold transition-all ${
                                        active
                                          ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-700'
                                          : 'border-border bg-card text-muted-foreground hover:border-border'
                                      }`}
                                    >
                                      {seconds}s
                                    </button>
                                  );
                                })}
                              </div>
                              <p className="text-[10px] text-muted-foreground">Default: 30s. Available options: 10s, 30s, 60s.</p>
                            </div>
                          )}
                        </div>
                      </div>
        )}
        notifications={(
          <div className="zk-settings-control">

                        <div className="flex items-center gap-3 mb-4">
                          <div className="zk-settings-section-icon w-8 h-8 flex items-center justify-center">
                            <Bell className="w-4 h-4" />
                          </div>
                          <div>
                            <h2 className="text-[15px] font-semibold text-foreground tracking-tight">Notifications</h2>
                            <p className="text-[11px] text-muted-foreground">Security notifications and updates</p>
                          </div>
                        </div>

                        <div className="space-y-4">
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-[13px] font-semibold text-foreground mb-0.5">Security Incidents</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Intrusion and failed access attempts</p>
                            </div>
                            <Switch aria-label="Security Incidents" checked={notifications.securityIncidents} onCheckedChange={(checked) => setNotifications({ ...notifications, securityIncidents: checked })} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-[13px] font-semibold text-rose-700 mb-0.5">Data Breach Radar</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Alerts from available breach monitoring</p>
                            </div>
                            <Switch aria-label="Breach Radar" checked={notifications.breachRadar} onCheckedChange={(checked) => setNotifications({ ...notifications, breachRadar: checked })} />
                          </div>
                          <div className="flex items-center justify-between pt-2 border-t border-border">
                            <div>
                              <p className="text-[13px] font-semibold text-cyan-700 mb-0.5">Emergency Access</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Approval, decline, and revoke updates</p>
                            </div>
                            <Switch aria-label="Emergency Access" checked={notifications.emergencyAccess} onCheckedChange={(checked) => setNotifications({ ...notifications, emergencyAccess: checked })} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-[13px] font-semibold text-pink-700 mb-0.5">Share Activity</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Shared links opened and view updates</p>
                            </div>
                            <Switch aria-label="Share Activity" checked={notifications.shareActivity} onCheckedChange={(checked) => setNotifications({ ...notifications, shareActivity: checked })} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-[13px] font-semibold text-foreground mb-0.5">Device Sessions</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Device login and remote session changes</p>
                            </div>
                            <Switch aria-label="Device Sessions" checked={notifications.deviceSessions} onCheckedChange={(checked) => setNotifications({ ...notifications, deviceSessions: checked })} />
                          </div>
                          <div className="flex items-center justify-between">
                            <div>
                              <p className="text-[13px] font-semibold text-foreground mb-0.5">Vault Activity</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Import/export and major vault events</p>
                            </div>
                            <Switch aria-label="Vault Activity" checked={notifications.vaultActivity} onCheckedChange={(checked) => setNotifications({ ...notifications, vaultActivity: checked })} />
                          </div>
                          <div className="flex items-center justify-between pt-2 border-t border-border">
                            <div>
                              <p className="text-[13px] font-semibold text-foreground mb-0.5">System Upgrades</p>
                              <p className="text-[11px] text-muted-foreground font-medium">Client and protocol updates</p>
                            </div>
                            <Switch aria-label="System Upgrades" checked={notifications.systemUpgrades} onCheckedChange={(checked) => setNotifications({ ...notifications, systemUpgrades: checked })} />
                          </div>
                        </div>
                      </div>
        )}
        authentication={(
          <div ref={twoFactorSectionRef} className={`zk-settings-control ${twoFactorPulse ? 'zk-two-factor-focus' : ''}`}>
            <TwoFactorSetupPanel status={twoFactorState} loaded={twoFactorLoaded} error={twoFactorStatusError}
              setup={twoFactorSetup} busy={isTwoFactorLoading} setupCode={twoFactorSetupCode}
              authCode={twoFactorDisableCode} recoveryCode={twoFactorRecoveryCode}
              recoveryCodes={latestRecoveryCodes} cancelling={isCancellingRecoveryFlow}
              onReload={() => { void loadTwoFactorStatus(false); }} onStart={handleStartTwoFactorSetup}
              onVerify={handleConfirmTwoFactorEnable} onSetupCode={setTwoFactorSetupCode}
              onAuthCode={setTwoFactorDisableCode} onRecoveryCode={setTwoFactorRecoveryCode}
              onRegenerateCodes={handleRegenerateRecoveryCodes} onDisable={handleDisableTwoFactor}
              onCopy={handleCopyValue} onCopyCodes={handleCopyRecoveryCodes}
              onCancelRecovery={handleCancelActiveRecoveryFlow}
            />
          </div>
        )}
        encryption={(
          <div className="zk-settings-control">


                      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-5">
                        <div className="flex items-center gap-3">
                          <div className="zk-settings-section-icon w-8 h-8 flex items-center justify-center">
                            <Lock className="w-4 h-4" />
                          </div>
                          <div>
                            <h2 className="text-[15px] font-semibold text-foreground tracking-tight">Keys & encryption</h2>
                            <p className="text-[11px] text-muted-foreground">Rotate your master passphrase and recovery posture</p>
                          </div>
                        </div>

                      </div>

                      <div className="rounded-xl border border-border bg-card p-4 mb-5">
                        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-3">
                          <div>
                            <h3 className="text-[13px] font-semibold text-foreground">Vault KDF Profile</h3>
                            <p className="text-[11px] text-muted-foreground">Argon profile versioning, wrap posture, and rotation metadata</p>
                          </div>
                          <div
                            className={`px-3 py-1.5 rounded-full text-[9px] font-semibold uppercase tracking-widest w-fit ${
                              isKdfProfileLoading
                                ? 'bg-slate-500/10 border border-slate-500/30 text-muted-foreground'
                                : kdfProfileStatus?.needsUpgrade
                                  ? 'bg-amber-500/10 border border-amber-500/30 text-amber-700'
                                  : kdfProfileStatus ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-700' : 'bg-slate-500/10 border border-slate-500/30 text-muted-foreground'
                            }`}
                          >
                            {isKdfProfileLoading
                              ? 'Checking...'
                              : kdfProfileStatus?.needsUpgrade
                                ? 'Upgrade Recommended'
                                : kdfProfileStatus ? 'Up To Date' : 'Unavailable'}
                          </div>
                        </div>
                        {kdfProfileStatus ? (
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="rounded-lg border border-border bg-muted p-3">
                              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Algorithm</p>
                              <p className="text-[12px] text-foreground mt-1">{kdfProfileStatus.kdfAlgorithm} | KDF v{kdfProfileStatus.kdfVersion}</p>
                            </div>
                            <div className="rounded-lg border border-border bg-muted p-3">
                              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Argon Profile Version</p>
                              <p className="text-[12px] text-foreground mt-1">
                                {`v${kdfProfileStatus.currentArgonProfileVersion} -> target v${kdfProfileStatus.targetArgonProfileVersion}`}
                              </p>
                            </div>
                            <div className="rounded-lg border border-border bg-muted p-3">
                              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Current Wrap Profile</p>
                              <p className="text-[12px] text-foreground mt-1">{formatArgonProfile(kdfProfileStatus.currentWrapProfile)}</p>
                            </div>
                            <div className="rounded-lg border border-border bg-muted p-3">
                              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Target Wrap Profile</p>
                              <p className="text-[12px] text-foreground mt-1">{formatArgonProfile(kdfProfileStatus.targetWrapProfile)}</p>
                            </div>
                            <div className="rounded-lg border border-border bg-muted p-3">
                              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Key/Wrap Versions</p>
                              <p className="text-[12px] text-foreground mt-1">Key v{kdfProfileStatus.keyVersion} | Wrap v{kdfProfileStatus.wrapVersion}</p>
                            </div>
                            <div className="rounded-lg border border-border bg-muted p-3">
                              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">Profile Timeline</p>
                              <p className="text-[11px] text-foreground mt-1">Created: {formatKdfDateTime(kdfProfileStatus.profileCreatedAt)}</p>
                              <p className="text-[11px] text-foreground">Updated: {formatKdfDateTime(kdfProfileStatus.profileUpdatedAt)}</p>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-[11px] text-amber-700 flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4" />
                            Unable to load KDF profile metadata from server.
                          </div>
                        )}
                        {kdfProfileStatus?.needsUpgrade && (
                          <div className="mt-3 flex flex-wrap items-end gap-2">
                            <label className="text-[11px] font-medium">
                              Current master passphrase
                              <Input type="password" autoComplete="current-password" className="mt-1"
                                value={profileUpgradePassphrase} onChange={event => setProfileUpgradePassphrase(event.target.value)}
                                disabled={isUpgradingKdfProfile} />
                            </label>
                            {kdfProfileStatus.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM && !readAccountKeyForEmail(profile.email) && (
                              <label className="text-[11px] font-medium">
                                Account Secret Key
                                <Input type="password" autoComplete="off" className="mt-1"
                                  value={accountSecretKey} onChange={event => setAccountSecretKey(event.target.value)}
                                  disabled={isUpgradingKdfProfile} />
                              </label>
                            )}
                            <Button type="button" variant="outline" size="sm"
                              disabled={!profileUpgradePassphrase || isUpgradingKdfProfile || !!stepUpChallenge
                                || (kdfProfileStatus.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM
                                  && !isValidNormalizedAccountKey(accountSecretKey))}
                              onClick={() => { void launchStepUpFlow('upgrade_kdf_profile', 'upgrade_kdf_profile'); }}>
                              {isUpgradingKdfProfile ? 'Verifying upgrade…' : 'Upgrade vault profile'}
                            </Button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
                        <div className="space-y-2 relative">
                          <label className="text-[11px] font-semibold text-muted-foreground tracking-wide pl-1">Current Key</label>
                          <div className="relative">
                            <Input aria-label="Current master passphrase"
                              type={showCurrentPassword ? 'text' : 'password'}
                              placeholder="Enter current key"
                              value={currentMasterKey}
                              onChange={(e) => setCurrentMasterKey(e.target.value)}
                              autoComplete="current-password"
                              spellCheck={false}
                              className="bg-card backdrop-blur-xl border border-border focus:border-primary/60 hover:border-border h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-muted-foreground text-foreground transition-all"
                            />
                            <button aria-label={showCurrentPassword ? "Hide current master passphrase" : "Show current master passphrase"} onClick={() => setShowCurrentPassword(!showCurrentPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                              {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-[11px] font-semibold text-muted-foreground tracking-wide pl-1">New Key</label>
                          <div className="relative">
                            <Input aria-label="New master passphrase"
                              type={showNewPassword ? 'text' : 'password'}
                              placeholder="Generate new key"
                              value={newMasterKey}
                              onChange={(e) => setNewMasterKey(e.target.value)}
                              autoComplete="new-password"
                              spellCheck={false}
                              className="bg-card backdrop-blur-xl border border-border focus:border-primary/60 hover:border-border h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-muted-foreground text-foreground transition-all"
                            />
                            <button aria-label={showNewPassword ? "Hide new master passphrase" : "Show new master passphrase"} onClick={() => setShowNewPassword(!showNewPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                              {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-[11px] font-semibold text-muted-foreground tracking-wide pl-1">Verify Key</label>
                          <div className="relative">
                            <Input aria-label="Confirm new master passphrase"
                              type={showConfirmPassword ? 'text' : 'password'}
                              placeholder="Confirm new key"
                              value={verifyMasterKey}
                              onChange={(e) => setVerifyMasterKey(e.target.value)}
                              autoComplete="new-password"
                              spellCheck={false}
                              className="bg-card backdrop-blur-xl border border-border focus:border-primary/60 hover:border-border h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-muted-foreground text-foreground transition-all"
                            />
                            <button aria-label={showConfirmPassword ? "Hide confirmation passphrase" : "Show confirmation passphrase"} onClick={() => setShowConfirmPassword(!showConfirmPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                              {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
                        <div className="space-y-2 md:col-span-2">
                          <label className="text-[11px] font-semibold text-muted-foreground tracking-wide pl-1">Account Secret Key</label>
                          <div className="relative">
                            <Input aria-label="Account secret key"
                              type={showAccountSecretKey ? 'text' : 'password'}
                              placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                              value={accountSecretKey}
                              onChange={(e) => setAccountSecretKey(e.target.value.toUpperCase())}
                              className="bg-card backdrop-blur-xl border border-border focus:border-primary/60 hover:border-border h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-muted-foreground text-foreground transition-all tracking-wider"
                            />
                            <button aria-label={showAccountSecretKey ? "Hide account secret key" : "Show account secret key"} onClick={() => setShowAccountSecretKey(!showAccountSecretKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                              {showAccountSecretKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
                        <div className="space-y-2 md:col-span-2">
                          <label className="text-[11px] font-semibold text-muted-foreground tracking-wide pl-1">Recovery Key (Root Rotation)</label>
                          <div className="relative">
                            <Input aria-label="Recovery key for root rotation"
                              type={showRootRotationRecoveryKey ? 'text' : 'password'}
                              placeholder="Required to re-wrap vault root key for recovery path"
                              value={rootRotationRecoveryKey}
                              onChange={(e) => setRootRotationRecoveryKey(e.target.value)}
                              className="bg-card backdrop-blur-xl border border-border focus:border-primary/60 hover:border-border h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-muted-foreground text-foreground transition-all tracking-wider"
                            />
                            <button aria-label={showRootRotationRecoveryKey ? "Hide recovery key" : "Show recovery key"} onClick={() => setShowRootRotationRecoveryKey(!showRootRotationRecoveryKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
                              {showRootRotationRecoveryKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                            </button>
                          </div>
                        </div>
                      </div>

                      <p className="text-[11px] text-muted-foreground mb-4">
                        Policy: {MIN_MASTER_PASSPHRASE_LENGTH}-{MAX_MASTER_PASSPHRASE_LENGTH} chars, spaces/paste allowed, common and breached passphrases rejected.
                      </p>

                      <div className="flex flex-wrap justify-end gap-2">
                        <Button
                          onClick={() => { void handleRotateVaultRootKey(); }}
                          variant="outline"
                          disabled={isRotatingVaultRootKey || isRotatingMasterKey}
                          className="bg-amber-500/10 border-amber-500/30 text-amber-700 hover:bg-amber-500/20 hover:text-amber-700 h-9 px-6 rounded-xl text-[11px] font-semibold uppercase tracking-widest transition-all"
                        >
                          {isRotatingVaultRootKey ? 'Rewrapping...' : 'Rotate Vault Root Key'}
                        </Button>
                        <Button
                          onClick={() => { void handleChangePassword(); }}
                          variant="outline"
                          disabled={isRotatingMasterKey || isRotatingVaultRootKey}
                          className="bg-emerald-500/10 border-emerald-500/30 text-emerald-700 hover:bg-emerald-500/20 hover:text-emerald-700 h-9 px-6 rounded-xl text-[11px] font-semibold uppercase tracking-widest transition-all"
                        >
                          {isRotatingMasterKey ? 'Rotating...' : 'Rotate Master Key'}
                        </Button>
                      </div>

                      {/* 2FA Sub-section */}

                    </div>
        )}

        preferences={(
          <div className="zk-settings-control">
                      <div className="flex items-center gap-3 mb-4">
                        <div className="zk-settings-section-icon w-8 h-8 flex items-center justify-center">
                          <Globe className="w-4 h-4" />
                        </div>
                        <div>
                          <h2 className="text-[15px] font-semibold text-foreground tracking-tight">Localization</h2>
                          <p className="text-[11px] text-muted-foreground">Language and regional formatting</p>
                        </div>
                      </div>
                      <div className="zk-settings-language">
                        <div>
                          <p className="text-[13px] font-semibold text-foreground mb-0.5">Interface language</p>
                          <p className="text-[11px] text-muted-foreground font-medium">English (United States)</p>
                        </div>
                        <span>Currently supported</span>
                      </div>
                    </div>
        )}
        account={(
          <div className="zk-settings-control">
                          <div className="flex items-center gap-3">
                            <div className="zk-settings-section-icon w-8 h-8 flex items-center justify-center">
                              <Trash2 className="w-4 h-4" />
                            </div>
                            <div>
                              <h3 className="text-[14px] font-semibold text-red-700 tracking-tight">Permanent Account Deletion</h3>
                              <p className="text-[11px] text-red-700">This action is irreversible after the waiting window.</p>
                            </div>
                          </div>

                          {accountDeletionStatus.pending && (
                            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-700">
                              Deletion scheduled for {formatDeletionDateTime(accountDeletionStatus.scheduledFor)}.
                              Account will be permanently deleted after the {accountDeletionStatus.waitDays}-day waiting window.
                            </div>
                          )}

                          <p className="text-[12px] text-muted-foreground">
                            To request deletion, type <span className="font-mono text-red-700">{accountDeletionStatus.confirmText}</span> below.
                          </p>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <Input aria-label="Account deletion confirmation"
                              value={accountDeletionConfirmText}
                              onChange={(e) => setAccountDeletionConfirmText(e.target.value)}
                              placeholder={`Type ${accountDeletionStatus.confirmText}`}
                              className="bg-muted border border-red-500/20 focus:border-red-400/50 h-9 text-[12px] rounded-xl text-foreground"
                            />
                            <Input aria-label="Optional deletion reason"
                              value={accountDeletionReason}
                              onChange={(e) => setAccountDeletionReason(e.target.value)}
                              placeholder="Optional reason (for your own tracking)"
                              className="bg-muted border border-red-500/20 focus:border-red-400/50 h-9 text-[12px] rounded-xl text-foreground"
                            />
                          </div>

                          <div className="flex justify-end">
                            <Button
                              variant="outline"
                              onClick={() => { void handleSchedulePermanentDeletion(); }}
                              disabled={isSchedulingAccountDeletion}
                              className="h-9 px-6 rounded-xl border-red-500/35 bg-red-500/10 text-red-700 hover:bg-red-500/20 text-[11px] font-semibold uppercase tracking-widest"
                            >
                              {isSchedulingAccountDeletion
                                ? 'Scheduling...'
                                : `Delete In ${accountDeletionStatus.waitDays} Days`}
                            </Button>
                          </div>
                        </div>
        )}
      />
      <StepUpModal
        challenge={stepUpChallenge}
        busy={stepUpBusy}
        code={stepUpCode}
        recoveryCode={stepUpRecoveryCode}
        useRecovery={useStepUpRecovery}
        onCodeChange={setStepUpCode}
        onRecoveryCodeChange={setStepUpRecoveryCode}
        onToggleRecovery={() => setUseStepUpRecovery((prev) => !prev)}
        onCancel={resetStepUpState}
        onVerifyCode={credentials => void handleVerifyStepUpCode(credentials)}
        onVerifyPasskey={() => void handleVerifyStepUpPasskey()}
        formatDateTime={formatDeletionDateTime}
      />
    </>
  );
}
