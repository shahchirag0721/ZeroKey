import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import axios from 'axios';
import {
  User,
  Lock,
  Bell,
  Shield,
  Copy,
  Smartphone,
  Globe,
  Save,
  Eye,
  EyeOff,
  Clock,
  LogOut,
  CheckCircle,
  AlertTriangle,
  Settings,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import AboutSection from '@/components/AboutSection';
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
import { clearAuthToken, getAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import {
  createMasterRotationPayload,
  createVaultRootKeyRotationPayload,
  DUAL_SECRET_KDF_ALGORITHM,
  deriveAuthSecret,
  getDefaultAuthArgon2Profile,
  getStoredVaultKdfMaterial,
  storeVaultKdfMaterial,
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
import {
  fetchDevices,
  revokeAllRemoteSessions,
  revokeDeviceSession,
  type DeviceRecord,
} from '@/lib/devicesApi';
import { fetchKdfProfileStatus, type KdfProfileStatus } from '@/lib/kdfProfileApi';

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

type ActiveSessionCard = {
  id: string;
  device: string;
  location: string;
  current: boolean;
  time: string;
  icon: typeof Globe;
};

function sessionTimestamp(value: string) {
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

function getSessionRelativeTime(timestamp: string) {
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return 'Unknown';

  const diffMs = Date.now() - parsed.getTime();
  const diffMinutes = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMinutes < 1) return 'Active now';
  if (diffMinutes < 60) return `${diffMinutes} min ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr ago`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} day${diffDays === 1 ? '' : 's'} ago`;
}

function getSessionDeviceName(device: DeviceRecord) {
  const label = String(device.label || '').trim();
  if (label) return label;
  return 'Unknown device';
}

function getSessionLocation(ipAddress: string | null) {
  const ip = String(ipAddress || '').trim();
  if (!ip) return 'Unknown location';
  if (ip === '127.0.0.1' || ip === '::1') return 'Localhost';
  return `IP ${ip}`;
}

function getSessionIcon(userAgent: string | null) {
  const ua = String(userAgent || '').toLowerCase();
  if (ua.includes('iphone') || ua.includes('android') || ua.includes('mobile') || ua.includes('ipad') || ua.includes('tablet')) {
    return Smartphone;
  }
  return Globe;
}

function mapDeviceToSessionCard(device: DeviceRecord): ActiveSessionCard {
  return {
    id: device.id,
    device: getSessionDeviceName(device),
    location: getSessionLocation(device.ipAddress),
    current: Boolean(device.current),
    time: device.current ? 'Active Now' : getSessionRelativeTime(device.lastSeenAt),
    icon: getSessionIcon(device.userAgent),
  };
}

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
  } = useVaultKey();
  const initialProfile = readStoredUserProfile();
  const initialSecurityPreferences = readSecurityPreferences();
  const quickUnlockAllowed = isWebQuickUnlockAllowed();
  const quickUnlockPinControlsAllowed = quickUnlockAllowed && !quickUnlockBlockedByHighSecurity;
  const twoFactorSectionRef = useRef<HTMLDivElement | null>(null);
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
  const [twoFactorPulse, setTwoFactorPulse] = useState(false);
  const [stepUpChallenge, setStepUpChallenge] = useState<StepUpChallenge | null>(null);
  const [stepUpCode, setStepUpCode] = useState('');
  const [stepUpRecoveryCode, setStepUpRecoveryCode] = useState('');
  const [useStepUpRecovery, setUseStepUpRecovery] = useState(false);
  const [stepUpBusy, setStepUpBusy] = useState(false);
  const [pendingStepUpAction, setPendingStepUpAction] = useState<'disable_2fa' | 'rotate_master_key' | 'rotate_vault_root_key' | 'regenerate_recovery_codes' | 'cancel_recovery_reset' | null>(null);

  const [activeSessions, setActiveSessions] = useState<ActiveSessionCard[]>([]);
  const [isActiveSessionsLoading, setIsActiveSessionsLoading] = useState(true);
  const [activeSessionBusyKey, setActiveSessionBusyKey] = useState<string | null>(null);
  const [sessionsManagementApiAvailable, setSessionsManagementApiAvailable] = useState(true);
  const [kdfProfileStatus, setKdfProfileStatus] = useState<KdfProfileStatus | null>(null);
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
    darkMode: true,
    autoLock: initialSecurityPreferences.autoLock,
    autoLockTime: String(initialSecurityPreferences.autoLockMinutes),
    sessionExpiryEnabled: initialSecurityPreferences.sessionExpiryEnabled,
    sessionExpiryTime: String(initialSecurityPreferences.sessionExpiryMinutes),
    pinUnlock: initialSecurityPreferences.pinUnlock,
    clipboardClear: initialSecurityPreferences.clipboardClear,
    clipboardClearSeconds: String(initialSecurityPreferences.clipboardClearSeconds),
  });
  const [quickUnlockPin, setQuickUnlockPin] = useState('');
  const hasCompletedInitialSecurityHydrationRef = useRef(false);
  const isApplyingRemoteSecurityRef = useRef(false);
  const hasSkippedInitialSecuritySaveRef = useRef(false);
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
  }, [quickUnlockPinControlsAllowed]);

  const applyRemoteSecurityPreferences = (remote: {
    darkMode: boolean;
    autoLock: boolean;
    autoLockMinutes: number;
    clipboardClear: boolean;
    sessionExpiryEnabled: boolean;
    sessionExpiryMinutes: number;
  }) => {
    isApplyingRemoteSecurityRef.current = true;
    const merged = writeSecurityPreferences({
      darkMode: true,
      autoLock: remote.autoLock,
      autoLockMinutes: remote.autoLockMinutes,
      clipboardClear: remote.clipboardClear,
      sessionExpiryEnabled: remote.sessionExpiryEnabled,
      sessionExpiryMinutes: remote.sessionExpiryMinutes,
    });

    setPreferences((prev) => {
      const next = {
        ...prev,
        darkMode: true,
        autoLock: merged.autoLock,
        autoLockTime: String(merged.autoLockMinutes),
        sessionExpiryEnabled: merged.sessionExpiryEnabled,
        sessionExpiryTime: String(merged.sessionExpiryMinutes),
        clipboardClear: merged.clipboardClear,
        clipboardClearSeconds: String(merged.clipboardClearSeconds),
      };

      if (
        prev.autoLock === next.autoLock
        && prev.autoLockTime === next.autoLockTime
        && prev.sessionExpiryEnabled === next.sessionExpiryEnabled
        && prev.sessionExpiryTime === next.sessionExpiryTime
        && prev.clipboardClear === next.clipboardClear
        && prev.clipboardClearSeconds === next.clipboardClearSeconds
      ) {
        return prev;
      }
      return next;
    });

    hasCompletedInitialSecurityHydrationRef.current = true;
    window.setTimeout(() => {
      isApplyingRemoteSecurityRef.current = false;
    }, 0);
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
    } catch {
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
    pendingAction: 'disable_2fa' | 'rotate_master_key' | 'rotate_vault_root_key' | 'regenerate_recovery_codes' | 'cancel_recovery_reset',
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
    pendingAction: 'disable_2fa' | 'rotate_master_key' | 'rotate_vault_root_key' | 'regenerate_recovery_codes' | 'cancel_recovery_reset',
  ) => {
    if (!axios.isAxiosError(error)) return false;
    if (error.response?.status !== 403) return false;
    if (!error.response?.data?.stepUpRequired) return false;
    const action = String(error.response?.data?.action || '').trim();
    if (!action) return false;
    await launchStepUpFlow(action, pendingAction);
    return true;
  };

  const replayPendingStepUpAction = async (
    pendingAction: 'disable_2fa' | 'rotate_master_key' | 'rotate_vault_root_key' | 'regenerate_recovery_codes' | 'cancel_recovery_reset',
  ) => {
    if (pendingAction === 'disable_2fa') {
      await handleDisableTwoFactor();
      return;
    }
    if (pendingAction === 'regenerate_recovery_codes') {
      await handleRegenerateRecoveryCodes();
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

  const handleVerifyStepUpCode = async () => {
    if (!stepUpChallenge) return;
    const code = stepUpCode.trim();
    const recoveryCode = stepUpRecoveryCode.trim().toUpperCase();
    if (!code && !recoveryCode) {
      toast.error('Enter TOTP code or recovery code.');
      return;
    }

    try {
      setStepUpBusy(true);
      await verifyStepUpChallenge({
        challengeId: stepUpChallenge.challengeId,
        code: code || undefined,
        recoveryCode: recoveryCode || undefined,
      });
      toast.success('Step-up verified.');
      const pendingAction = pendingStepUpAction;
      resetStepUpState();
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

  const loadActiveSessions = useCallback(async (silent = false) => {
    if (!silent) {
      setIsActiveSessionsLoading(true);
    }
    try {
      const payload = await fetchDevices();
      const sessions = [...(Array.isArray(payload.devices) ? payload.devices : [])]
        .sort((a, b) => (Number(b.current) - Number(a.current)) || (sessionTimestamp(b.lastSeenAt) - sessionTimestamp(a.lastSeenAt)))
        .map(mapDeviceToSessionCard);
      setActiveSessions(sessions);
      setSessionsManagementApiAvailable(payload.managementApiAvailable !== false);
      return true;
    } catch (error) {
      setSessionsManagementApiAvailable(false);
      if (!silent) {
        toast.error(getApiErrorMessage(error, 'Unable to load active sessions right now.'));
      }
      return false;
    } finally {
      if (!silent) {
        setIsActiveSessionsLoading(false);
      }
    }
  }, []);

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
    let cancelled = false;

    const syncSessions = async (silent: boolean) => {
      const ok = await loadActiveSessions(silent);
      if (cancelled || ok) return;
      // keep silent in background refreshes
    };

    void syncSessions(false);

    const onFocus = () => {
      void syncSessions(true);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncSessions(true);
      }
    };
    const intervalId = window.setInterval(() => {
      void syncSessions(true);
    }, 15000);

    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [loadActiveSessions]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('focus') !== '2fa') return;

    twoFactorSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTwoFactorPulse(true);
    const timeoutId = window.setTimeout(() => setTwoFactorPulse(false), 1800);
    return () => window.clearTimeout(timeoutId);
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
          applyRemoteSecurityPreferences(snapshot.preferences);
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
            applyRemoteSecurityPreferences(remotePrefs);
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
          hasCompletedInitialSecurityHydrationRef.current = true;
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
      darkMode: true,
      autoLock: preferences.autoLock,
      autoLockMinutes: Number.parseInt(preferences.autoLockTime, 10),
      sessionExpiryEnabled: preferences.sessionExpiryEnabled,
      sessionExpiryMinutes: Number.parseInt(preferences.sessionExpiryTime, 10),
      pinUnlock: preferences.pinUnlock,
      clipboardClear: preferences.clipboardClear,
      clipboardClearSeconds: preferences.clipboardClearSeconds === '10'
        ? 10
        : preferences.clipboardClearSeconds === '60'
          ? 60
          : 30,
    });
  }, [
    preferences.autoLock,
    preferences.autoLockTime,
    preferences.clipboardClear,
    preferences.clipboardClearSeconds,
    preferences.pinUnlock,
    preferences.sessionExpiryEnabled,
    preferences.sessionExpiryTime,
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

  useEffect(() => {
    if (!hasSkippedInitialSecuritySaveRef.current) {
      hasSkippedInitialSecuritySaveRef.current = true;
      return;
    }
    if (
      !hasCompletedInitialSecurityHydrationRef.current
      || isApplyingRemoteSecurityRef.current
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      if (
        !hasCompletedInitialSecurityHydrationRef.current
        || isApplyingRemoteSecurityRef.current
      ) {
        return;
      }
      const payload = toSyncedSecurityPreferences({
        darkMode: true,
        autoLock: preferences.autoLock,
        autoLockMinutes: Number.parseInt(preferences.autoLockTime, 10),
        sessionExpiryEnabled: preferences.sessionExpiryEnabled,
        sessionExpiryMinutes: Number.parseInt(preferences.sessionExpiryTime, 10),
        clipboardClear: preferences.clipboardClear,
      });
      void saveSecurityPreferencesToServer(payload).catch(() => {
        // Keep local values if network/back-end sync fails.
      });
    }, 450);

    return () => window.clearTimeout(timer);
  }, [
    preferences.autoLock,
    preferences.autoLockTime,
    preferences.clipboardClear,
    preferences.sessionExpiryEnabled,
    preferences.sessionExpiryTime,
  ]);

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

      let rotationPayload: {
        newVaultKeyWrappedByMaster: string;
        newMasterWrapNonce: string;
      };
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

      if (rotateRes.data?.kdfMaterial) {
        storeVaultKdfMaterial(rotateRes.data.kdfMaterial);
      }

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

      if (rotateRes.data?.kdfMaterial) {
        storeVaultKdfMaterial(rotateRes.data.kdfMaterial);
      }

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

  const handleLogoutSession = async (id: string, device: string) => {
    if (!sessionsManagementApiAvailable) {
      toast.error('Device management API unavailable. Restart the backend and try again.');
      return;
    }
    const session = activeSessions.find((entry) => entry.id === id);
    if (!session) {
      toast.error('Session not found.');
      return;
    }
    if (session.current) {
      toast.error('You cannot terminate the current session here.');
      return;
    }

    const busyKey = `terminate-${id}`;
    setActiveSessionBusyKey(busyKey);
    try {
      await revokeDeviceSession(id);
      await loadActiveSessions(true);
      appendLocalActivityEvent({
        category: 'auth',
        action: 'session_terminated',
        status: 'warning',
        targetType: 'session',
        targetId: id,
        targetLabel: device,
      });
      toast.success(`Session terminated on ${device}`);
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Unable to terminate session right now.'));
    } finally {
      setActiveSessionBusyKey(null);
    }
  };

  const handlePurgeAllSessions = async () => {
    if (!sessionsManagementApiAvailable) {
      toast.error('Remote revoke unavailable. Restart the backend and try again.');
      return;
    }

    setActiveSessionBusyKey('purge-all');
    try {
      const revokedCount = await revokeAllRemoteSessions();
      await loadActiveSessions(true);
      appendLocalActivityEvent({
        category: 'auth',
        action: 'remote_sessions_revoked',
        status: 'warning',
        targetType: 'session',
        targetLabel: 'Remote sessions',
        metadata: {
          revokedCount,
        },
      });
      toast.success(
        revokedCount > 0
          ? `${revokedCount} remote session${revokedCount === 1 ? '' : 's'} terminated.`
          : 'No remote sessions found.',
      );
    } catch (error) {
      toast.error(getApiErrorMessage(error, 'Unable to revoke remote sessions right now.'));
    } finally {
      setActiveSessionBusyKey(null);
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
      appendLocalActivityEvent({
        category: 'security',
        action: forceRegenerate ? 'two_factor_secret_regenerated' : 'two_factor_setup_started',
        status: 'info',
        targetType: '2fa',
        targetLabel: 'Authenticator setup',
      });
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
      appendLocalActivityEvent({
        category: 'security',
        action: 'two_factor_enabled',
        status: 'success',
        targetType: '2fa',
        targetLabel: 'Authenticator enabled',
      });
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
      appendLocalActivityEvent({
        category: 'security',
        action: 'two_factor_disabled',
        status: 'warning',
        targetType: '2fa',
        targetLabel: 'Authenticator disabled',
      });
      toast.success('2FA disabled.');
    } catch (error: unknown) {
      if (await maybeHandleStepUpError(error, 'disable_2fa')) {
        return;
      }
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
      appendLocalActivityEvent({
        category: 'security',
        action: 'two_factor_recovery_codes_regenerated',
        status: 'info',
        targetType: '2fa',
        targetLabel: 'Recovery codes updated',
      });
      appendLocalActivityEvent({
        category: 'recovery',
        action: 'recovery_settings_changed',
        status: 'info',
        targetType: 'recovery',
        targetLabel: 'Recovery codes regenerated',
        metadata: {
          changeType: 'two_factor_recovery_codes_regenerated',
        },
      });
      toast.success('New recovery codes generated.');
    } catch (error: unknown) {
      if (await maybeHandleStepUpError(error, 'regenerate_recovery_codes')) {
        return;
      }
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

  const twoFactorQrImageUrl = twoFactorSetup
    ? (
      twoFactorSetup.qrImageUrl
      || (twoFactorSetup.otpauthUri
        ? `https://quickchart.io/qr?size=220&text=${encodeURIComponent(twoFactorSetup.otpauthUri)}`
        : '')
    )
    : '';

  return (
    <div className="max-w-[1200px] mx-auto space-y-4 pb-20 px-4 sm:px-6 relative fade-in animate-in duration-700">
      {/* Background ambient orbs */}
      <div className="absolute -top-20 right-0 w-[500px] h-[500px] bg-cyan-600/10 blur-[150px] rounded-full pointer-events-none z-0" />
      <div className="absolute top-1/2 -left-20 w-[400px] h-[400px] bg-emerald-600/10 blur-[120px] rounded-full pointer-events-none z-0" />
      <div className="absolute bottom-0 right-10 w-[600px] h-[600px] bg-blue-600/10 blur-[150px] rounded-full pointer-events-none z-0" />
      <div className="relative z-10 w-full space-y-4">
      {/* ─── Premium Header ─── */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-extrabold text-white tracking-tight drop-shadow-sm mb-1">Settings & Security</h1>
          <p className="text-[12px] text-slate-400 font-medium flex items-center gap-2">
            <Shield className="w-3.5 h-3.5 text-emerald-400/70" />
            Account, security, and session controls
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500/20 to-cyan-500/20 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold uppercase tracking-widest shadow-[0_0_15px_rgba(16,185,129,0.2)]">
            Zero-Knowledge
          </span>
          <span className="px-4 py-1.5 rounded-xl bg-white/[0.03] border border-white/10 text-slate-300 text-[10px] font-bold uppercase tracking-widest">
            Vault Active
          </span>
        </div>
      </div>

      <div className="space-y-4">
        {/* Full Width Profile */}

          {/* ─── Profile Section ─── */}
          <div className="bg-[#0a1122]/60 backdrop-blur-3xl border border-white/10 rounded-2xl p-3 sm:p-3.5 relative overflow-hidden shadow-2xl hover:border-white/20 transition-all duration-500">
            <div className="absolute inset-x-6 -top-px h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent"></div>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.3)]">
                <User className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-white tracking-tight">Identity Profile</h2>
                <p className="text-[11px] text-slate-500">Your public-facing account details</p>
              </div>
            </div>

            <div className="flex flex-col md:flex-row gap-3.5 items-start mb-5">
              <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-emerald-500/35 to-amber-400/30 p-0.5">
                <div className="w-full h-full rounded-2xl bg-[#0f172a] flex items-center justify-center text-3xl font-bold text-emerald-200">
                  {deriveInitials(profile.name, profile.email)}
                </div>
              </div>

              <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-3.5 w-full">
                <div className="space-y-2">
                  <label className="text-[11px] font-semibold text-slate-400 tracking-wide pl-1">Legal Name</label>
                  <Input
                    value={profile.name}
                    onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                    className="bg-[#0a1122]/90 backdrop-blur-xl border border-white/10 focus:border-primary/60 hover:border-white/20 h-9 text-[12px] font-medium rounded-xl transition-all placeholder:text-slate-500 text-white"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[11px] font-semibold text-slate-400 tracking-wide pl-1">Primary Email</label>
                  <Input
                    type="email"
                    value={profile.email}
                    readOnly={!isPrimaryEmailEditable}
                    className={`bg-[#0a1122]/90 backdrop-blur-xl border h-9 text-[12px] font-medium rounded-xl transition-all placeholder:text-slate-500 text-white ${
                      isPrimaryEmailEditable
                        ? 'border-white/10 focus:border-primary/60 hover:border-white/20'
                        : 'border-white/10 opacity-85 cursor-not-allowed'
                    }`}
                  />
                  <p className="text-[10px] text-slate-500 pl-1">
                    Permanent after account creation.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 rounded-2xl border border-white/5 bg-white/[0.02] p-5">
              <p className="text-[11px] font-semibold text-slate-400 tracking-widest uppercase">Account Fingerprint Phrase</p>
              <p className="text-[12px] text-slate-500 mt-1">Locally derived from your account identity (not server-stored)</p>
              <div className="mt-3 px-4 py-3 rounded-xl bg-white/5 border border-white/10 text-[13px] font-mono tracking-wide text-primary shadow-inner">
                {profile.fingerprintPhrase || 'Unavailable'}
              </div>
            </div>

            <div className="flex justify-end border-t border-white/5 pt-6 mt-6">
              <Button
                onClick={handleSaveProfile}
                disabled={isSavingProfile}
                className="bg-gradient-to-r from-emerald-500 to-emerald-400 hover:from-emerald-400 hover:to-emerald-300 text-slate-950 h-9 px-6 rounded-lg text-[11px] shadow-[0_0_20px_rgba(16,185,129,0.2)] font-semibold uppercase tracking-widest transition-all shadow-[0_12px_30px_-18px_rgba(16,185,129,0.7)]"
              >
                <Save className="w-3.5 h-3.5 mr-2" />
                {isSavingProfile ? 'Saving...' : 'Commit Changes'}
              </Button>
            </div>

            <div className="mt-6 pt-6 border-t border-white/5">
              <div className="rounded-2xl border border-red-500/25 bg-red-500/5 p-3.5 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-center text-red-300">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-[14px] font-semibold text-red-200 tracking-tight">Permanent Account Deletion</h3>
                    <p className="text-[11px] text-red-200/70">This action is irreversible after the waiting window.</p>
                  </div>
                </div>

                {accountDeletionStatus.pending && (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-200">
                    Deletion scheduled for {formatDeletionDateTime(accountDeletionStatus.scheduledFor)}.
                    Account will be permanently deleted after the {accountDeletionStatus.waitDays}-day waiting window.
                  </div>
                )}

                <p className="text-[12px] text-slate-300">
                  To request deletion, type <span className="font-mono text-red-200">{accountDeletionStatus.confirmText}</span> below.
                </p>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Input
                    value={accountDeletionConfirmText}
                    onChange={(e) => setAccountDeletionConfirmText(e.target.value)}
                    placeholder={`Type ${accountDeletionStatus.confirmText}`}
                    className="bg-white/5 border border-red-500/20 focus:border-red-400/50 h-9 text-[12px] rounded-xl text-white"
                  />
                  <Input
                    value={accountDeletionReason}
                    onChange={(e) => setAccountDeletionReason(e.target.value)}
                    placeholder="Optional reason (for your own tracking)"
                    className="bg-white/5 border border-red-500/20 focus:border-red-400/50 h-9 text-[12px] rounded-xl text-white"
                  />
                </div>

                <div className="flex justify-end">
                  <Button
                    variant="outline"
                    onClick={() => { void handleSchedulePermanentDeletion(); }}
                    disabled={isSchedulingAccountDeletion}
                    className="h-9 px-6 rounded-xl border-red-500/35 bg-red-500/10 text-red-200 hover:bg-red-500/20 text-[11px] font-semibold uppercase tracking-widest"
                  >
                    {isSchedulingAccountDeletion
                      ? 'Scheduling...'
                      : `Delete In ${accountDeletionStatus.waitDays} Days`}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-3">
          {/* Left Column - Main Settings */}
          <div className="xl:col-span-2 space-y-4">
          {/* ─── Security Configuration ─── */}
          <div className="bg-[#0a1122]/60 backdrop-blur-3xl border border-white/10 rounded-2xl p-3 sm:p-3.5 relative overflow-hidden shadow-2xl hover:border-white/20 transition-all duration-500">
            <div className="absolute inset-x-6 -top-px h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent"></div>

            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 mb-5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-[0_0_20px_rgba(99,102,241,0.3)]">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-white tracking-tight">Master Key</h2>
                  <p className="text-[11px] text-slate-500">Rotate your master passphrase and recovery posture</p>
                </div>
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 text-[10px] font-bold uppercase tracking-widest">
                <CheckCircle className="w-3.5 h-3.5" /> Good Health
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0b1220] p-4 mb-5">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-3">
                <div>
                  <h3 className="text-[13px] font-semibold text-white">Vault KDF Profile</h3>
                  <p className="text-[11px] text-slate-500">Argon profile versioning, wrap posture, and rotation metadata</p>
                </div>
                <div
                  className={`px-3 py-1.5 rounded-full text-[9px] font-semibold uppercase tracking-widest w-fit ${
                    isKdfProfileLoading
                      ? 'bg-slate-500/10 border border-slate-500/30 text-slate-300'
                      : kdfProfileStatus?.needsUpgrade
                        ? 'bg-amber-500/10 border border-amber-500/30 text-amber-300'
                        : 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300'
                  }`}
                >
                  {isKdfProfileLoading
                    ? 'Checking...'
                    : kdfProfileStatus?.needsUpgrade
                      ? 'Upgrade Recommended'
                      : 'Up To Date'}
                </div>
              </div>
              {kdfProfileStatus ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500">Algorithm</p>
                    <p className="text-[12px] text-white mt-1">{kdfProfileStatus.kdfAlgorithm} | KDF v{kdfProfileStatus.kdfVersion}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500">Argon Profile Version</p>
                    <p className="text-[12px] text-white mt-1">
                      {`v${kdfProfileStatus.currentArgonProfileVersion} -> target v${kdfProfileStatus.targetArgonProfileVersion}`}
                    </p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500">Current Wrap Profile</p>
                    <p className="text-[12px] text-white mt-1">{formatArgonProfile(kdfProfileStatus.currentWrapProfile)}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500">Target Wrap Profile</p>
                    <p className="text-[12px] text-white mt-1">{formatArgonProfile(kdfProfileStatus.targetWrapProfile)}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500">Key/Wrap Versions</p>
                    <p className="text-[12px] text-white mt-1">Key v{kdfProfileStatus.keyVersion} | Wrap v{kdfProfileStatus.wrapVersion}</p>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500">Profile Timeline</p>
                    <p className="text-[11px] text-slate-200 mt-1">Created: {formatKdfDateTime(kdfProfileStatus.profileCreatedAt)}</p>
                    <p className="text-[11px] text-slate-200">Updated: {formatKdfDateTime(kdfProfileStatus.profileUpdatedAt)}</p>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-[11px] text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4" />
                  Unable to load KDF profile metadata from server.
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
              <div className="space-y-2 relative">
                <label className="text-[11px] font-semibold text-slate-400 tracking-wide pl-1">Current Key</label>
                <div className="relative">
                  <Input
                    type={showCurrentPassword ? 'text' : 'password'}
                    placeholder="Enter current key"
                    value={currentMasterKey}
                    onChange={(e) => setCurrentMasterKey(e.target.value)}
                    autoComplete="current-password"
                    spellCheck={false}
                    className="bg-[#0a1122]/90 backdrop-blur-xl border border-white/10 focus:border-primary/60 hover:border-white/20 h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-slate-500 text-white transition-all"
                  />
                  <button onClick={() => setShowCurrentPassword(!showCurrentPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors">
                    {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-slate-400 tracking-wide pl-1">New Key</label>
                <div className="relative">
                  <Input
                    type={showNewPassword ? 'text' : 'password'}
                    placeholder="Generate new key"
                    value={newMasterKey}
                    onChange={(e) => setNewMasterKey(e.target.value)}
                    autoComplete="new-password"
                    spellCheck={false}
                    className="bg-[#0a1122]/90 backdrop-blur-xl border border-white/10 focus:border-primary/60 hover:border-white/20 h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-slate-500 text-white transition-all"
                  />
                  <button onClick={() => setShowNewPassword(!showNewPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors">
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-slate-400 tracking-wide pl-1">Verify Key</label>
                <div className="relative">
                  <Input
                    type={showConfirmPassword ? 'text' : 'password'}
                    placeholder="Confirm new key"
                    value={verifyMasterKey}
                    onChange={(e) => setVerifyMasterKey(e.target.value)}
                    autoComplete="new-password"
                    spellCheck={false}
                    className="bg-[#0a1122]/90 backdrop-blur-xl border border-white/10 focus:border-primary/60 hover:border-white/20 h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-slate-500 text-white transition-all"
                  />
                  <button onClick={() => setShowConfirmPassword(!showConfirmPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors">
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
              <div className="space-y-2 md:col-span-2">
                <label className="text-[11px] font-semibold text-slate-400 tracking-wide pl-1">Account Secret Key</label>
                <div className="relative">
                  <Input
                    type={showAccountSecretKey ? 'text' : 'password'}
                    placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                    value={accountSecretKey}
                    onChange={(e) => setAccountSecretKey(e.target.value.toUpperCase())}
                    className="bg-[#0a1122]/90 backdrop-blur-xl border border-white/10 focus:border-primary/60 hover:border-white/20 h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-slate-500 text-white transition-all tracking-wider"
                  />
                  <button onClick={() => setShowAccountSecretKey(!showAccountSecretKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors">
                    {showAccountSecretKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5">
              <div className="space-y-2 md:col-span-2">
                <label className="text-[11px] font-semibold text-slate-400 tracking-wide pl-1">Recovery Key (Root Rotation)</label>
                <div className="relative">
                  <Input
                    type={showRootRotationRecoveryKey ? 'text' : 'password'}
                    placeholder="Required to re-wrap vault root key for recovery path"
                    value={rootRotationRecoveryKey}
                    onChange={(e) => setRootRotationRecoveryKey(e.target.value)}
                    className="bg-[#0a1122]/90 backdrop-blur-xl border border-white/10 focus:border-primary/60 hover:border-white/20 h-9 text-[12px] font-medium rounded-xl pr-10 placeholder:text-slate-500 text-white transition-all tracking-wider"
                  />
                  <button onClick={() => setShowRootRotationRecoveryKey(!showRootRotationRecoveryKey)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors">
                    {showRootRotationRecoveryKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 mb-4">
              Policy: {MIN_MASTER_PASSPHRASE_LENGTH}-{MAX_MASTER_PASSPHRASE_LENGTH} chars, spaces/paste allowed, common and breached passphrases rejected.
            </p>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                onClick={() => { void handleRotateVaultRootKey(); }}
                variant="outline"
                disabled={isRotatingVaultRootKey || isRotatingMasterKey}
                className="bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/20 hover:text-amber-200 h-9 px-6 rounded-xl text-[11px] font-semibold uppercase tracking-widest transition-all"
              >
                {isRotatingVaultRootKey ? 'Rewrapping...' : 'Rotate Vault Root Key'}
              </Button>
              <Button
                onClick={() => { void handleChangePassword(); }}
                variant="outline"
                disabled={isRotatingMasterKey || isRotatingVaultRootKey}
                className="bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 h-9 px-6 rounded-xl text-[11px] font-semibold uppercase tracking-widest transition-all"
              >
                {isRotatingMasterKey ? 'Rotating...' : 'Rotate Master Key'}
              </Button>
            </div>

            {/* 2FA Sub-section */}
            <div className="mt-8 pt-8 border-t border-white/10">
              <div
                ref={twoFactorSectionRef}
                className={`p-3.5 rounded-2xl bg-[#0a1122]/80 border transition-all ${twoFactorPulse
                  ? 'border-cyan-400/60 shadow-[0_0_0_1px_rgba(34,211,238,0.25),0_0_30px_rgba(34,211,238,0.2)]'
                  : 'border-white/10'
                  }`}
              >
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${twoFactorState.enabled
                        ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300'
                        : 'bg-orange-500/10 border border-orange-500/20 text-orange-400'
                        }`}>
                        <Shield className="w-6 h-6" />
                      </div>
                      <div>
                        <h3 className="text-white font-bold text-[15px] tracking-tight mb-1">Two-Factor Authentication</h3>
                        <p className="text-[11px] text-slate-500 font-medium">
                          {twoFactorState.enabled
                            ? `Authenticator protection active${twoFactorState.enabledAt ? ` since ${new Date(twoFactorState.enabledAt).toLocaleString()}` : ''}.`
                            : 'Enable authenticator app verification for account sign-in.'}
                        </p>
                      </div>
                    </div>
                    <div className={`px-3 py-1.5 rounded-full text-[9px] font-semibold uppercase tracking-widest w-fit ${twoFactorState.enabled
                      ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300'
                      : 'bg-orange-500/10 border border-orange-500/20 text-orange-300'
                      }`}>
                      {twoFactorState.enabled ? 'Enabled' : 'Not Enabled'}
                    </div>
                  </div>

                  {!twoFactorState.enabled && !twoFactorSetup && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#0b1220] p-4">
                      <p className="text-[12px] text-slate-300">
                        Start setup to receive an authenticator secret and verification step.
                      </p>
                      <Button
                        onClick={() => { void handleStartTwoFactorSetup(); }}
                        disabled={isTwoFactorLoading}
                        className="h-9 px-6 bg-cyan-500 text-black hover:bg-cyan-400 rounded-xl text-[10px] font-semibold uppercase tracking-widest transition-all"
                      >
                        {isTwoFactorLoading ? 'Starting...' : 'Start 2FA Setup'}
                      </Button>
                    </div>
                  )}

                  {!twoFactorState.enabled && twoFactorSetup && (
                    <div className="space-y-4 rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
                      <p className="text-[12px] text-slate-300">
                        Do not type manually. Add the secret to your authenticator using copy-paste or QR scan, then verify the generated 6-digit code.
                      </p>
                      {twoFactorQrImageUrl && (
                        <div className="flex flex-col items-start gap-2">
                          <label className="text-[11px] text-slate-400 font-semibold">Scan QR (Recommended)</label>
                          <img
                            src={twoFactorQrImageUrl}
                            alt="2FA setup QR"
                            className="w-[168px] h-[168px] rounded-lg border border-cyan-500/20 bg-slate-950/70 p-2"
                            loading="lazy"
                          />
                          <a
                            href={twoFactorQrImageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-cyan-300 underline underline-offset-2 hover:text-cyan-200"
                          >
                            QR not visible? Open it in a new tab
                          </a>
                        </div>
                      )}
                      <div className="space-y-2">
                        <label className="text-[11px] text-slate-400 font-semibold">Manual Secret</label>
                        <div className="flex gap-2">
                          <Input
                            value={twoFactorSetup.secret}
                            readOnly
                            className="bg-[#0a1122]/90 backdrop-blur-md shadow-inner border-cyan-500/20 text-cyan-200 font-mono tracking-wider"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => { void handleCopyValue(twoFactorSetup.secret, 'Secret'); }}
                            className="h-9 px-3 border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/10"
                          >
                            <Copy className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <label className="text-[11px] text-slate-400 font-semibold">Setup URI</label>
                        <div className="flex gap-2">
                          <Input
                            value={twoFactorSetup.otpauthUri}
                            readOnly
                            className="bg-[#0a1122]/90 backdrop-blur-md shadow-inner border-cyan-500/20 text-slate-300 text-[11px]"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => { void handleCopyValue(twoFactorSetup.otpauthUri, 'Setup URI'); }}
                            className="h-9 px-3 border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/10"
                          >
                            <Copy className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="space-y-2">
                        <label className="text-[11px] text-slate-400 font-semibold">Verification Code</label>
                        <Input
                          value={twoFactorSetupCode}
                          onChange={(event) => setTwoFactorSetupCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="123456"
                          inputMode="numeric"
                          className="bg-[#0a1122]/90 backdrop-blur-md shadow-inner border-cyan-500/20 text-white tracking-[0.35em] text-center"
                        />
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <Button
                          onClick={handleConfirmTwoFactorEnable}
                          disabled={isTwoFactorLoading}
                          className="h-9 px-6 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl text-[10px] font-semibold uppercase tracking-widest"
                        >
                          {isTwoFactorLoading ? 'Verifying...' : 'Verify & Enable'}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={() => { void handleStartTwoFactorSetup(true); }}
                          disabled={isTwoFactorLoading}
                          className="h-9 px-6 border-white/10 text-slate-300 hover:bg-white/5 rounded-xl text-[10px] font-semibold uppercase tracking-widest"
                        >
                          Regenerate Secret
                        </Button>
                      </div>
                    </div>
                  )}

                  {twoFactorState.enabled && (
                    <div className="space-y-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                      <p className="text-[12px] text-slate-300">
                        Recovery codes remaining: <span className="font-semibold text-emerald-300">{twoFactorState.recoveryCodesRemaining}</span>
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <Input
                          value={twoFactorDisableCode}
                          onChange={(event) => setTwoFactorDisableCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="Authenticator code"
                          inputMode="numeric"
                          className="bg-[#0a1122]/90 backdrop-blur-md shadow-inner border-emerald-500/20 text-white"
                        />
                        <Input
                          value={twoFactorRecoveryCode}
                          onChange={(event) => setTwoFactorRecoveryCode(event.target.value.toUpperCase())}
                          placeholder="Recovery code"
                          className="bg-[#0a1122]/90 backdrop-blur-md shadow-inner border-emerald-500/20 text-white uppercase"
                        />
                      </div>
                      <div className="flex flex-wrap gap-3">
                        <Button
                          variant="outline"
                          onClick={handleRegenerateRecoveryCodes}
                          disabled={isTwoFactorLoading}
                          className="h-9 px-6 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 rounded-xl text-[10px] font-semibold uppercase tracking-widest"
                        >
                          {isTwoFactorLoading ? 'Working...' : 'Regenerate Recovery Codes'}
                        </Button>
                        <Button
                          variant="outline"
                          onClick={handleDisableTwoFactor}
                          disabled={isTwoFactorLoading}
                          className="h-9 px-6 border-rose-500/30 text-rose-300 hover:bg-rose-500/10 rounded-xl text-[10px] font-semibold uppercase tracking-widest"
                        >
                          {isTwoFactorLoading ? 'Working...' : 'Disable 2FA'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {latestRecoveryCodes.length > 0 && (
                    <div className="space-y-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-[12px] font-semibold text-amber-200">New Recovery Codes (save now)</p>
                        <Button
                          variant="outline"
                          onClick={handleCopyRecoveryCodes}
                          className="h-8 px-3 border-amber-500/30 text-amber-200 hover:bg-amber-500/10 text-[10px] uppercase tracking-widest"
                        >
                          <Copy className="w-3.5 h-3.5 mr-1.5" />
                          Copy
                        </Button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {latestRecoveryCodes.map((entry) => (
                          <div key={entry} className="rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-[12px] font-mono text-amber-100">
                            {entry}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                      <div>
                        <p className="text-[12px] font-semibold text-rose-200">Recovery Incident Response</p>
                        <p className="text-[11px] text-rose-100/80">
                          If you receive a recovery-start alert you did not initiate, immediately cancel active recovery challenge(s).
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        onClick={() => { void handleCancelActiveRecoveryFlow(); }}
                        disabled={isCancellingRecoveryFlow || isTwoFactorLoading}
                        className="h-9 px-5 border-rose-500/35 text-rose-200 hover:bg-rose-500/15 rounded-xl text-[10px] font-semibold uppercase tracking-widest"
                      >
                        {isCancellingRecoveryFlow ? 'Cancelling...' : 'Cancel Active Recovery'}
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ─── Preference Toggles ─── */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[#0a1122]/60 backdrop-blur-3xl border border-white/10 rounded-2xl p-3 sm:p-3.5 relative shadow-2xl hover:border-white/20 transition-all duration-500">
              <div className="absolute inset-x-6 -top-px h-px bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent"></div>
              <div className="flex items-center gap-3 mb-4">
                <div className="w-8 h-8 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center text-cyan-300 shadow-[0_0_15px_rgba(34,211,238,0.3)]">
                  <Settings className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-white tracking-tight">Automation</h2>
                  <p className="text-[11px] text-slate-500">Background security behavior</p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[13px] font-semibold text-slate-100 mb-0.5">Vault Auto-Lock</p>
                    <p className="text-[11px] text-slate-500 font-medium">Secure vault on inactivity</p>
                  </div>
                  <Switch checked={preferences.autoLock} onCheckedChange={(checked) => setPreferences({ ...preferences, autoLock: checked })} />
                </div>

                {preferences.autoLock && (
                  <div className="pl-4 border-l-2 border-indigo-500/30">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest mb-2">Timeout Threshold</p>
                    <div className="flex items-center gap-3">
                      <Input
                        type="number"
                        min={1}
                        max={120}
                        value={preferences.autoLockTime}
                        onChange={(e) => {
                          const next = e.target.value.replace(/[^\d]/g, '').slice(0, 3);
                          setPreferences({ ...preferences, autoLockTime: next });
                        }}
                        className="bg-[#0a1122]/80 border-white/10 focus:border-indigo-400/60 h-9 w-24 text-[13px] font-medium rounded-xl text-center"
                      />
                      <span className="text-[12px] text-slate-400 font-semibold">Minutes</span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-white/5">
                  <div>
                    <p className="text-[13px] font-semibold text-slate-100 mb-0.5">Session Expiry</p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Auto-login session timeout policy
                    </p>
                  </div>
                  <Switch
                    checked={preferences.sessionExpiryEnabled}
                    onCheckedChange={(checked) => setPreferences({
                      ...preferences,
                      sessionExpiryEnabled: checked,
                    })}
                  />
                </div>

                {preferences.sessionExpiryEnabled && (
                  <div className="pl-4 border-l-2 border-indigo-500/30 space-y-2">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">Session TTL</p>
                    <div className="flex items-center gap-3">
                      <Input
                        type="number"
                        min={5}
                        max={43200}
                        value={preferences.sessionExpiryTime}
                        onChange={(e) => {
                          const next = e.target.value.replace(/[^\d]/g, '').slice(0, 5);
                          setPreferences({ ...preferences, sessionExpiryTime: next });
                        }}
                        className="bg-[#0a1122]/80 border-white/10 focus:border-indigo-400/60 h-9 w-28 text-[13px] font-medium rounded-xl text-center"
                      />
                      <span className="text-[12px] text-slate-400 font-semibold">Minutes</span>
                    </div>
                    <p className="text-[10px] text-slate-500">Applies on next login token issuance.</p>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-white/5">
                  <div>
                    <p className="text-[13px] font-semibold text-slate-100 mb-0.5">Quick PIN Unlock</p>
                    <p className="text-[11px] text-slate-500 font-medium">
                      {!quickUnlockAllowed
                        ? 'Disabled on web by default (browser-storage risk reduction)'
                        : quickUnlockBlockedByHighSecurity
                          ? 'Disabled for high-security vault profile (account secret key mode)'
                          : 'Use 4-digit PIN on lock screen (reduced-trust mode)'}
                    </p>
                  </div>
                  <Switch
                    checked={quickUnlockPinControlsAllowed ? preferences.pinUnlock : false}
                    onCheckedChange={handlePinToggle}
                    disabled={!quickUnlockPinControlsAllowed}
                  />
                </div>

                {!quickUnlockPinControlsAllowed && (
                  <div className="pl-4 border-l-2 border-amber-500/30 space-y-1.5">
                    <p className="text-[10px] font-semibold text-amber-300 uppercase tracking-widest">Policy</p>
                    <p className="text-[11px] text-amber-200/90">
                      {quickUnlockAllowed
                        ? 'Quick PIN unlock is disabled for high-security vault profiles.'
                        : getWebQuickUnlockPolicyMessage()}
                    </p>
                  </div>
                )}

                {quickUnlockPinControlsAllowed && preferences.pinUnlock && (
                  <div className="pl-4 border-l-2 border-indigo-500/30 space-y-3">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">PIN Setup</p>
                    <div className="flex items-center gap-2.5">
                      <Input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={quickUnlockPin}
                        onChange={(e) => setQuickUnlockPin(normalizeQuickUnlockPin(e.target.value))}
                        placeholder={hasQuickUnlockPin ? 'Update 4-digit PIN' : 'Set 4-digit PIN'}
                        className="bg-[#0a1122]/80 border-white/10 focus:border-indigo-400/60 h-9 w-44 text-[13px] font-medium rounded-xl text-center tracking-[0.3em]"
                      />
                      <Button
                        type="button"
                        onClick={handleSaveQuickUnlockPin}
                        className="h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/40 text-indigo-100 hover:bg-indigo-500/30 text-[10px] uppercase tracking-widest"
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
                        className="text-[11px] text-rose-300 hover:text-rose-200"
                      >
                        Remove saved PIN
                      </button>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between pt-2">
                  <div>
                    <p className="text-[13px] font-semibold text-slate-100 mb-0.5">Purge Clipboard</p>
                    <p className="text-[11px] text-slate-500 font-medium">Wipe copied secrets after timeout if clipboard is unchanged</p>
                  </div>
                  <Switch checked={preferences.clipboardClear} onCheckedChange={(checked) => setPreferences({ ...preferences, clipboardClear: checked })} />
                </div>
                {preferences.clipboardClear && (
                  <div className="pl-4 border-l-2 border-indigo-500/30 space-y-2">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest">Clipboard Timeout</p>
                    <div className="flex items-center gap-2">
                      {['10', '30', '60'].map((seconds) => {
                        const active = preferences.clipboardClearSeconds === seconds;
                        return (
                          <button
                            key={seconds}
                            type="button"
                            onClick={() => setPreferences((prev) => ({ ...prev, clipboardClearSeconds: seconds }))}
                            className={`h-8 min-w-14 rounded-lg border text-[11px] font-semibold transition-all ${
                              active
                                ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-100'
                                : 'border-white/10 bg-[#0a1122]/80 text-slate-300 hover:border-white/20'
                            }`}
                          >
                            {seconds}s
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-slate-500">Default: 30s. Available options: 10s, 30s, 60s.</p>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-[#0a1122]/60 backdrop-blur-3xl border border-white/10 rounded-2xl p-3 sm:p-3.5 relative shadow-2xl hover:border-white/20 transition-all duration-500">
              <div className="absolute inset-x-6 -top-px h-px bg-gradient-to-r from-transparent via-emerald-400/40 to-transparent"></div>
              <div className="flex items-center gap-3 mb-4">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.3)] shadow-[0_0_15px_rgba(16,185,129,0.3)]">
                  <Bell className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-white tracking-tight">Alerts</h2>
                  <p className="text-[11px] text-slate-500">Security notifications and updates</p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[13px] font-semibold text-slate-100 mb-0.5">Security Incidents</p>
                    <p className="text-[11px] text-slate-500 font-medium">Intrusion and failed access attempts</p>
                  </div>
                  <Switch checked={notifications.securityIncidents} onCheckedChange={(checked) => setNotifications({ ...notifications, securityIncidents: checked })} />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[13px] font-semibold text-rose-300 mb-0.5">Data Breach Radar</p>
                    <p className="text-[11px] text-slate-500 font-medium">Dark web credential scanning</p>
                  </div>
                  <Switch checked={notifications.breachRadar} onCheckedChange={(checked) => setNotifications({ ...notifications, breachRadar: checked })} />
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-white/5">
                  <div>
                    <p className="text-[13px] font-semibold text-cyan-200 mb-0.5">Emergency Access</p>
                    <p className="text-[11px] text-slate-500 font-medium">Approval, decline, and revoke updates</p>
                  </div>
                  <Switch checked={notifications.emergencyAccess} onCheckedChange={(checked) => setNotifications({ ...notifications, emergencyAccess: checked })} />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[13px] font-semibold text-pink-200 mb-0.5">Share Activity</p>
                    <p className="text-[11px] text-slate-500 font-medium">Shared links opened and view updates</p>
                  </div>
                  <Switch checked={notifications.shareActivity} onCheckedChange={(checked) => setNotifications({ ...notifications, shareActivity: checked })} />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[13px] font-semibold text-slate-100 mb-0.5">Device Sessions</p>
                    <p className="text-[11px] text-slate-500 font-medium">Device login and remote session changes</p>
                  </div>
                  <Switch checked={notifications.deviceSessions} onCheckedChange={(checked) => setNotifications({ ...notifications, deviceSessions: checked })} />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[13px] font-semibold text-slate-100 mb-0.5">Vault Activity</p>
                    <p className="text-[11px] text-slate-500 font-medium">Import/export and major vault events</p>
                  </div>
                  <Switch checked={notifications.vaultActivity} onCheckedChange={(checked) => setNotifications({ ...notifications, vaultActivity: checked })} />
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-white/5">
                  <div>
                    <p className="text-[13px] font-semibold text-slate-100 mb-0.5">System Upgrades</p>
                    <p className="text-[11px] text-slate-500 font-medium">Client and protocol updates</p>
                  </div>
                  <Switch checked={notifications.systemUpgrades} onCheckedChange={(checked) => setNotifications({ ...notifications, systemUpgrades: checked })} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column - Sessions & Info */}
        <div className="space-y-4">

          {/* ─── Active Terminals ─── */}
          <div className="bg-[#0a1122]/60 backdrop-blur-3xl border border-white/10 rounded-2xl p-3 sm:p-3.5 relative overflow-hidden shadow-2xl hover:border-white/20 transition-all duration-500">
            <div className="absolute inset-x-6 -top-px h-px bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent"></div>

            <div className="flex items-center justify-between mb-5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.3)]">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-white tracking-tight">Active Sessions</h2>
                  <p className="text-[11px] text-slate-500">Devices signed into this vault</p>
                </div>
              </div>
              <div className="px-3 py-1 rounded-full bg-white/5 text-slate-400 text-[10px] font-semibold uppercase tracking-widest">
                {activeSessions.length} Active
              </div>
            </div>

            <div className="space-y-4">
              {isActiveSessionsLoading ? (
                <div className="p-3 rounded-2xl bg-[#0a1122]/80 border border-white/10 text-[12px] text-slate-400">
                  Loading active sessions...
                </div>
              ) : activeSessions.length === 0 ? (
                <div className="p-3 rounded-2xl bg-[#0a1122]/80 border border-white/10 text-[12px] text-slate-400">
                  No active sessions found.
                </div>
              ) : activeSessions.map((session) => (
                <div key={session.id} className="p-3 rounded-2xl bg-[#0a1122]/80 border border-white/10 hover:bg-white/[0.05] transition-colors relative overflow-hidden group/session">
                  {session.current && (
                    <div className="absolute top-0 left-0 w-1 h-full bg-emerald-500"></div>
                  )}
                  <div className="flex flex-col gap-3 w-full">
                    <div className="flex items-start justify-between w-full">
                      <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-xl ${session.current ? 'bg-emerald-500/10 text-emerald-300' : 'bg-slate-800/70 text-slate-400'}`}>
                          <session.icon className="w-4 h-4" />
                        </div>
                        <div>
                          <p className={`font-semibold text-[13px] ${session.current ? 'text-white' : 'text-slate-200'} leading-none mb-1`}>{session.device}</p>
                          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                            {session.current && <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />}
                            {session.location}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between mt-1 pt-3 border-t border-white/5 w-full">
                      <div className="flex items-center gap-1.5 text-slate-400">
                        <Clock className="w-3.5 h-3.5" />
                        <span className="text-[11px] font-bold">{session.time}</span>
                      </div>
                      {!session.current ? (
                        <button
                          onClick={() => void handleLogoutSession(session.id, session.device)}
                          disabled={activeSessionBusyKey === `terminate-${session.id}` || !sessionsManagementApiAvailable}
                          className="opacity-0 group-hover/session:opacity-100 transition-opacity disabled:opacity-70 flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[9px] font-semibold uppercase tracking-widest border border-rose-500/20"
                          title={!sessionsManagementApiAvailable ? 'Device management API unavailable' : undefined}
                        >
                          <LogOut className="w-3 h-3" /> Terminate
                        </button>
                      ) : (
                        <span className="px-2 py-1 rounded-full text-emerald-300 bg-emerald-500/10 text-[9px] font-semibold uppercase tracking-widest">Current Node</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <Button
              variant="outline"
              onClick={() => void handlePurgeAllSessions()}
              disabled={activeSessionBusyKey === 'purge-all' || !sessionsManagementApiAvailable}
              title={!sessionsManagementApiAvailable ? 'Device management API unavailable' : undefined}
              className="w-full mt-4 h-9 bg-rose-500/5 hover:bg-rose-500/10 border-rose-500/20 text-rose-300 rounded-xl text-[11px] font-semibold uppercase tracking-widest transition-all disabled:opacity-70"
            >
              Purge All Terminals
            </Button>
          </div>

          {/* ─── Global Language ─── */}
          <div className="bg-[#0a1122]/60 backdrop-blur-3xl border border-white/10 rounded-2xl p-3 sm:p-3.5 shadow-2xl hover:border-white/20 transition-all duration-500">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-8 h-8 rounded-xl bg-slate-500/10 border border-slate-500/20 flex items-center justify-center text-slate-300">
                <Globe className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-[15px] font-semibold text-white tracking-tight">Localization</h2>
                <p className="text-[11px] text-slate-500">Language and regional formatting</p>
              </div>
            </div>
            <div className="flex items-center justify-between p-3 rounded-xl bg-[#0a1122]/80 border border-white/10">
              <div>
                <p className="text-[13px] font-semibold text-slate-100 mb-0.5">Language Output</p>
                <p className="text-[11px] text-slate-500 font-medium">English (United States)</p>
              </div>
              <Button variant="outline" className="h-8 px-4 border-white/10 hover:bg-white/10 text-slate-300 hover:text-white rounded-lg text-[9px] font-semibold uppercase tracking-widest transition-all">
                Modify
              </Button>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-amber-500/5 border border-amber-500/20 flex items-start gap-4">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <p className="text-[11px] text-amber-200/80 font-medium leading-relaxed">
              Modifying critical security parameters such as 2FA or Master Key will terminate all active terminal sessions globally.
            </p>
          </div>

          <AboutSection
            title="About Settings"
            description="Control identity, security, devices, and automation from one place."
            bullets={[
              'Review sessions regularly and revoke unknown devices.',
              'Enable 2FA for stronger account protection.',
              'Auto-lock keeps your vault safe on idle.',
            ]}
          />
        </div>
      </div>
      </div>
      </div>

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
        onVerifyCode={() => void handleVerifyStepUpCode()}
        onVerifyPasskey={() => void handleVerifyStepUpPasskey()}
        formatDateTime={formatDeletionDateTime}
      />
    </div>
  );
}
