import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { AuthCooldownNotice } from '@/components/auth/AuthCooldown';
import { useAuthCooldown } from '@/hooks/useAuthCooldown';
import type { AxiosRequestConfig, AxiosResponse } from 'axios';
import { Shield, Eye, EyeOff, Mail, Lock, ArrowRight, KeyRound, Check, ChevronDown, Fingerprint } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import {
  prepareRecoveryReset,
  DUAL_SECRET_KDF_ALGORITHM,
  deriveAuthSecret,
  deriveRecoverySecret,
  generateRecoveryKey,
  isValidVaultKdfMaterial,
  resolveSafeAuthArgon2Profile,
  type VaultKdfMaterial,
} from '@/lib/vaultCrypto';
import { commitRecoveryReset, RECOVERY_REQUEST_TIMEOUT_MS } from '@/lib/recoveryReset';
import { withWebsiteVaultReadback } from '@/lib/websiteVaultReadback';
import {
  clearAccountKeyForEmail,
  formatAccountKey,
  isValidNormalizedAccountKey,
  normalizeAccountKeyInput,
  readAccountKeyForEmail,
  saveAccountKeyForEmail,
} from '@/lib/accountKey';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import { getDeviceKeyRegistrationPayload } from '@/lib/deviceAssertion';
import { saveStoredUserProfile } from '@/lib/userProfile';
import { getAuthSessionGeneration, storeAuthToken } from '@/lib/authToken';
import { useWorkspaceLifetime } from '@/hooks/useWorkspaceLifetime';

import { apiUrl } from '@/lib/apiBase';
import { clearPendingTwoFactorLogin, savePendingTwoFactorLogin } from '@/lib/pendingTwoFactor';
import { deriveFingerprintPhraseFromAuthPayload } from '@/lib/fingerprintProfile';
import {
  evaluateLocalMasterPasswordPolicy,
  evaluateMasterPasswordPolicy,
  MASTER_PASSWORD_POLICY_TIMEOUT_MS,
  MAX_MASTER_PASSPHRASE_LENGTH,
  MIN_MASTER_PASSPHRASE_LENGTH,
} from '@/lib/security/masterPasswordPolicy';
import { type AuthInfoSlide } from '@/components/AuthInfoCarousel';
import AuthVisualPanel, { AuthHeader, AuthProgress } from '@/components/AuthVisualPanel';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import {
  credentialToAssertionPayload,
  requestPasskeyLoginOptions,
  toNavigatorAssertionOptions,
  verifyPasskeyLogin,
} from '@/lib/passkeysApi';
import { sanitizeReturnTo, withReturnTo } from '@/lib/navigationReturnTo';

interface LoginPageProps {
  onLogin: (rememberSession?: boolean) => void;
}

type RecoveryUnlockResponse = {
  authSalt?: string;
  argon2MemoryKib?: number;
  argon2Iterations?: number;
  argon2Parallelism?: number;
  recoveryResetChallengeId?: string;
  recoveryResetChallengeExpiresAt?: string;
  kdfMaterial: VaultKdfMaterial;
};

type PreloginResponse = {
  authSalt?: string;
  kdfAlgorithm?: string;
  argon2MemoryKib?: number;
  argon2Iterations?: number;
  argon2Parallelism?: number;
};

type LoginResponse = {
  requiresTwoFactor?: boolean;
  challengeId?: string;
  expiresAt?: string;
  kdfMaterial?: VaultKdfMaterial;
  device?: {
    label?: string;
  } | null;
  [key: string]: unknown;
};

const LOGIN_INFO_SLIDES: AuthInfoSlide[] = [
  {
    kicker: 'Zero-Knowledge',
    title: 'Your secrets stay yours.',
    description: 'Your vault is encrypted on your device. Your master passphrase is never sent to our servers.',
    bullets: [
      'Argon2id based auth secret derivation',
      'Vault decrypt locally after verification',
      'Strong encrypted transport + storage',
    ],
  },
  {
    kicker: 'Session Control',
    title: 'Stay in control of your sessions.',
    description: 'Review signed-in devices and revoke sessions you no longer need from your account settings.',
    bullets: [
      'Device-bound session tracking',
      'Remote revoke + session validation checks',
      'Expired session auto guardrails',
    ],
  },
  {
    kicker: 'Account Recovery',
    title: 'A backup when you need it.',
    description: 'Your saved recovery kit helps you reset access if you forget your master passphrase. Keep it somewhere private.',
    bullets: [
      'Recovery key based reset route',
      'Master password re-setup flow',
      'Audit-friendly activity signals',
    ],
  },
];

const AUTH_NETWORK_RETRY_DELAYS_MS: number[] = [250];
const PRELOGIN_REQUEST_TIMEOUT_MS = 10000;
const LOGIN_REQUEST_TIMEOUT_MS = 45000;
const AUTH_CRYPTO_TIMEOUT_MS = 35000;
const DEVICE_KEY_TIMEOUT_MS = 8000;

function isTransientAuthNetworkError(err: unknown) {
  if (!axios.isAxiosError(err)) return false;
  if (err.response) return false;
  const code = String(err.code || '').toUpperCase();
  if (code === 'ERR_NETWORK' || code === 'ECONNABORTED') return true;
  const message = String(err.message || '').toLowerCase();
  return message.includes('network') || message.includes('timeout');
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: number | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

async function postAuthWithRetry<TResponse = unknown>(
  url: string,
  payload: unknown,
  config: AxiosRequestConfig,
  options?: {
    directDevFallback?: boolean;
  }
): Promise<AxiosResponse<TResponse>> {
  const candidates = (() => {
    const primary = String(url || '').trim();
    const urls = new Set<string>();
    if (primary) urls.add(primary);
    if (import.meta.env.DEV && options?.directDevFallback !== false && primary.startsWith('/')) {
      urls.add(`http://localhost:5000${primary}`);
      urls.add(`http://127.0.0.1:5000${primary}`);
    }
    return Array.from(urls);
  })();

  let attempt = 0;
  let lastNetworkError: unknown = null;
  while (true) {
    for (const candidateUrl of candidates) {
      try {
        return await axios.post<TResponse>(candidateUrl, payload, config);
      } catch (error: unknown) {
        if (!isTransientAuthNetworkError(error)) {
          throw error;
        }
        lastNetworkError = error;
      }
    }
    const retryDelay = AUTH_NETWORK_RETRY_DELAYS_MS[attempt];
    if (retryDelay === undefined) {
      throw (lastNetworkError || new Error('Unable to connect to backend.'));
    }
    attempt += 1;
    await sleep(retryDelay);
  }
}

export default function LoginPage({ onLogin }: LoginPageProps) {
  type RecoveryMode = 'password' | 'cancel_deletion';
  const navigate = useNavigate();
  const location = useLocation();
  const { unlock, lock } = useVaultKey();
  const returnTo = sanitizeReturnTo(new URLSearchParams(location.search).get('returnTo'), '/dashboard');
  const signupLink = returnTo === '/dashboard' ? '/signup' : withReturnTo('/signup', returnTo);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accountKey, setAccountKey] = useState('');
  const [accountKeyRequired, setAccountKeyRequired] = useState(false);
  const [keyFromSession, setKeyFromSession] = useState(false);
  const [editAccountKey, setEditAccountKey] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showAccountKey, setShowAccountKey] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);
  const [isDeriving, setIsDeriving] = useState(false);
  const [authPhase, setAuthPhase] = useState('Preparing your sign-in.');
  const [isRecoveryOpen, setIsRecoveryOpen] = useState(false);
  const getRecoveryLifetime = useWorkspaceLifetime('login-recovery');
  const [isRecoveryLoading, setIsRecoveryLoading] = useState(false);
  const [recoveryProgress, setRecoveryProgress] = useState('');
  const [isCancelDeletionLoading, setIsCancelDeletionLoading] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState<RecoveryMode>('password');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const signInCooldown = useAuthCooldown('password', email);
  const passkeyCooldown = useAuthCooldown('passkey-login', email);
  const recoveryCooldown = useAuthCooldown('recovery', recoveryEmail);
  const vaultCooldown = useAuthCooldown('local-vault', email);
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [replacementRecoveryKey, setReplacementRecoveryKey] = useState('');
  const [replacementKeySaved, setReplacementKeySaved] = useState(false);
  const [newMasterPassword, setNewMasterPassword] = useState('');
  const [confirmNewMasterPassword, setConfirmNewMasterPassword] = useState('');
  const [recoveryAccountKey, setRecoveryAccountKey] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
  const [showRecoveryConfirmPassword, setShowRecoveryConfirmPassword] = useState(false);

  const handleEmailChange = (value: string) => {
    const changed = value.trim().toLowerCase() !== email.trim().toLowerCase();
    setEmail(value);
    if (!changed) return;
    const stored = readAccountKeyForEmail(value);
    setAccountKey(stored);
    setKeyFromSession(Boolean(stored));
    setAccountKeyRequired(false);
    setEditAccountKey(false);
    setShowAccountKey(false);
  };
  const handleForgetAccountKey = () => {
    clearAccountKeyForEmail(email);
    setAccountKey('');
    setKeyFromSession(false);
    setEditAccountKey(true);
    setShowAccountKey(false);
  };

  const resolveLoginErrorMessage = (
    err: unknown,
    context?: {
      accountKeyRequired?: boolean;
    }
  ) => {
    if (axios.isAxiosError(err)) {
      const responseData = err.response?.data;
      const responseErrorText =
        typeof responseData === 'string'
          ? responseData
          : typeof responseData === 'object' && responseData
            ? String((responseData as { error?: unknown; message?: unknown }).error || (responseData as { message?: unknown }).message || '')
            : '';
      if (responseErrorText.toLowerCase().includes('account secret key required')) {
        return 'This account requires an Account Secret Key. Enter it from your saved recovery kit.';
      }
      if (context?.accountKeyRequired && responseErrorText.toLowerCase().includes('invalid credentials')) {
        return 'Invalid master password or Account Secret Key. This account requires both values, so check the recovery-kit key or clear the saved key and enter it again.';
      }
      if (typeof responseData === 'string' && responseData.trim()) {
        return responseData;
      }
      if (responseData && typeof responseData === 'object') {
        const payload = responseData as { error?: unknown; message?: unknown };
        if (typeof payload.error === 'string' && payload.error.trim()) {
          if (context?.accountKeyRequired && payload.error.toLowerCase().includes('invalid credentials')) {
            return 'Invalid master password or Account Secret Key. This account requires both values, so check the recovery-kit key or clear the saved key and enter it again.';
          }
          return payload.error;
        }
        if (typeof payload.message === 'string' && payload.message.trim()) {
          return payload.message;
        }
      }
      if (err.code === 'ERR_NETWORK' || err.code === 'ECONNABORTED') {
        return 'Unable to connect to backend. Please try again.';
      }
    }

    if (err instanceof Error && err.message.trim()) {
      return err.message;
    }

    return 'Login failed. Please try again.';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || signInCooldown.isBlocked() || vaultCooldown.isBlocked()) return;

    if (!email || !password) {
      toast.error('Please fill in all fields');
      return;
    }

    setIsLoading(true);
    clearPendingTwoFactorLogin();
    setIsDeriving(true);
    setAuthPhase('Preparing your sign-in.');
    let accountKeyWasRequiredForAttempt = false;
    const deviceId = getOrCreateDeviceId();
    let keepLoadingUntilRouteChange = false;
    try {
      setAuthPhase('Getting your account’s sign-in settings.');
      const preloginRes = await postAuthWithRetry<PreloginResponse>(
        apiUrl('/api/auth/prelogin'),
        { email },
        { timeout: PRELOGIN_REQUEST_TIMEOUT_MS },
        { directDevFallback: true }
      );
      const authSalt = String(preloginRes.data?.authSalt || '');
      const serverKdfAlgorithm = String(preloginRes.data?.kdfAlgorithm || '');
      const requiresAccountKey = serverKdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
      accountKeyWasRequiredForAttempt = requiresAccountKey;
      setAccountKeyRequired(requiresAccountKey);
      const storedAccountKey = readAccountKeyForEmail(email);
      const resolvedAccountKeyRaw = accountKey || storedAccountKey || '';
      const normalizedAccountKey = normalizeAccountKeyInput(resolvedAccountKeyRaw);

      const effectiveAccountKey = requiresAccountKey && isValidNormalizedAccountKey(normalizedAccountKey)
        ? formatAccountKey(normalizedAccountKey)
        : '';
      if (requiresAccountKey && !effectiveAccountKey) {
        setAccountKeyRequired(true);
        throw new Error('Account Secret Key is required for this account. Enter your recovery kit key.');
      }
      const profile = resolveSafeAuthArgon2Profile(preloginRes.data);

      if (!authSalt || typeof authSalt !== 'string') {
        throw new Error('Invalid prelogin response');
      }

      setAuthPhase('Deriving your sign-in key on this device.');
      const [authSecret, deviceKeyRegistration] = await Promise.all([
        withTimeout(
          deriveAuthSecret(password, authSalt, profile, effectiveAccountKey || undefined),
          AUTH_CRYPTO_TIMEOUT_MS,
          'Key derivation is taking too long. Please retry login.',
        ),
        withTimeout(getDeviceKeyRegistrationPayload(), DEVICE_KEY_TIMEOUT_MS, 'Device key setup timed out. Please retry login.'),
      ]);
      setAuthPhase('Verifying your sign-in.');

      const res = await postAuthWithRetry<LoginResponse>(
        apiUrl('/api/auth/login'),
        {
          email,
          password: authSecret,
          ...(deviceKeyRegistration || {}),
        },
        {
          headers: {
            'x-device-id': deviceId,
          },
          withCredentials: true,
          timeout: LOGIN_REQUEST_TIMEOUT_MS,
        },
        { directDevFallback: false }
      );

      if (res.data?.requiresTwoFactor && res.data?.challengeId) {
        savePendingTwoFactorLogin({
          challengeId: String(res.data.challengeId),
          expiresAt: String(res.data.expiresAt || ''),
          email: email.trim(),
          rememberMe,
          accountKey: effectiveAccountKey,
          accountKeyRequired: requiresAccountKey,
          authSecret,
          returnTo,
        });
        keepLoadingUntilRouteChange = true;
        navigate('/login/2fa');
        return;
      }

      setAuthPhase('Unlocking your encrypted vault on this device.');
      if (!isValidVaultKdfMaterial(res.data.kdfMaterial)) {
        throw new Error('The vault profile is unsupported or incomplete. A compatible client and vault profile are required.');
      }
      const unlockOk = await withTimeout(
        unlock(password, res.data.kdfMaterial, effectiveAccountKey || undefined, email),
        AUTH_CRYPTO_TIMEOUT_MS,
        'Vault unlock took too long. Please retry.'
      );
      if (!unlockOk) {
        throw new Error('Invalid master passphrase');
      }
      setAuthPhase('Opening your workspace.');
      storeAuthToken(null, rememberMe);
      const fingerprintPhrase = await deriveFingerprintPhraseFromAuthPayload(res.data || {});
      saveStoredUserProfile({ email, fingerprintPhrase });
      if (effectiveAccountKey) {
        saveAccountKeyForEmail(email, effectiveAccountKey);
        setAccountKey(formatAccountKey(effectiveAccountKey));
      }

      const successMessage = res.data.device?.label
        ? `Welcome back: ${res.data.device.label}`
        : 'Welcome back to ZeroKey!';
      setIsSuccess(true);
      onLogin(rememberMe);
      keepLoadingUntilRouteChange = true;
      navigate(returnTo, { replace: true });
      window.setTimeout(() => {
        toast.success(successMessage);
      }, 0);
    } catch (err: unknown) {
      signInCooldown.capture(err);
      lock({ clearQuickUnlock: true });
      if (accountKeyWasRequiredForAttempt) {
        setKeyFromSession(false);
        setEditAccountKey(true);
      }
      toast.error(resolveLoginErrorMessage(err, {
        accountKeyRequired: accountKeyWasRequiredForAttempt,
      }));
    } finally {
      if (keepLoadingUntilRouteChange) {
        // Keep loader during route transition to avoid a brief login form flash.
        window.setTimeout(() => {
          setIsLoading(false);
          setIsDeriving(false);
        }, 1500);
      } else {
        setIsLoading(false);
        setIsDeriving(false);
      }
    }
  };

  const handlePasskeyLogin = async () => {
    if (isLoading || isPasskeyLoading || passkeyCooldown.isBlocked()) return;
    if (!email) {
      toast.error('Email required for passkey login.');
      return;
    }
    if (typeof window === 'undefined' || typeof window.PublicKeyCredential === 'undefined') {
      toast.error('WebAuthn passkey support is not available on this browser.');
      return;
    }
    if (!window.isSecureContext) {
      toast.error('Passkey login requires HTTPS (or localhost).');
      return;
    }

    setIsPasskeyLoading(true);
    clearPendingTwoFactorLogin();
    try {
      const optionsPayload = await requestPasskeyLoginOptions(email);
      const requestOptions = toNavigatorAssertionOptions(optionsPayload.publicKey);
      const assertion = await navigator.credentials.get({ publicKey: requestOptions });
      if (!assertion || assertion.type !== 'public-key') {
        toast.error('Passkey request canceled.');
        return;
      }

      const credential = assertion as PublicKeyCredential;
      const payload = credentialToAssertionPayload(credential, optionsPayload.challengeId);
      const data = await verifyPasskeyLogin(payload);
      storeAuthToken(null, rememberMe);
      const fingerprintPhrase = await deriveFingerprintPhraseFromAuthPayload(data || {});
      saveStoredUserProfile({ email, fingerprintPhrase });

      toast.success('Passkey verified. Account access granted. Unlock vault with your master passphrase.');
      onLogin(rememberMe);
      navigate(returnTo, { replace: true });
    } catch (error: unknown) {
      passkeyCooldown.capture(error);
      const message =
        (axios.isAxiosError(error) && (error.response?.data as { error?: string })?.error)
        || (error instanceof Error ? error.message : 'Passkey login failed.');
      toast.error(message);
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  const resetRecoveryForm = () => {
    setRecoveryEmail('');
    setRecoveryKeyInput('');
    setReplacementRecoveryKey('');
    setReplacementKeySaved(false);
    setNewMasterPassword('');
    setConfirmNewMasterPassword('');
    setRecoveryAccountKey('');
    setShowRecoveryPassword(false);
    setShowRecoveryConfirmPassword(false);
    setIsRecoveryLoading(false);
    setIsCancelDeletionLoading(false);
    setRecoveryMode('password');
  };

  const openRecoveryDialog = () => {
    setRecoveryEmail(email);
    setRecoveryAccountKey(readAccountKeyForEmail(email));
    setRecoveryMode('password');
    setIsRecoveryOpen(true);
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const signal = getRecoveryLifetime();
    if (!signal) return;
    const sessionGeneration = getAuthSessionGeneration();
    const isCurrent = () => !signal.aborted && getAuthSessionGeneration() === sessionGeneration;
    const safeEmail = recoveryEmail.trim();
    const safeRecoveryKey = recoveryKeyInput.trim();

    if (!safeEmail || !safeRecoveryKey || !newMasterPassword || !confirmNewMasterPassword) {
      toast.error('Please fill all recovery fields.');
      return;
    }
    if (replacementRecoveryKey && !replacementKeySaved) {
      toast.error('Save the new recovery key before changing your passphrase.');
      return;
    }

    if (newMasterPassword !== confirmNewMasterPassword) {
      toast.error('New password and confirm password do not match.');
      return;
    }

    const localPolicy = evaluateLocalMasterPasswordPolicy(newMasterPassword, { email: safeEmail });
    if (!localPolicy.ok) {
      toast.error(localPolicy.message);
      return;
    }

    setIsRecoveryLoading(true);
    setRecoveryProgress('Checking passphrase safety…');
    let fullPolicy: Awaited<ReturnType<typeof evaluateMasterPasswordPolicy>>;
    try {
      fullPolicy = await withTimeout(
        evaluateMasterPasswordPolicy(newMasterPassword, { email: safeEmail }),
        MASTER_PASSWORD_POLICY_TIMEOUT_MS,
        'Passphrase safety check timed out. Please retry.'
      );
    } catch (policyError: unknown) {
      if (!isCurrent()) return;
      const message = policyError instanceof Error ? policyError.message : 'Passphrase safety check failed.';
      toast.error(message);
      setIsRecoveryLoading(false);
      return;
    }
    if (!isCurrent()) return;
    if (!fullPolicy.ok) {
      const breachCountHint = fullPolicy.reason === 'breached' && fullPolicy.breachedCount
        ? ` Seen ${fullPolicy.breachedCount.toLocaleString()} times in breach data.`
        : '';
      toast.error(`${fullPolicy.message}${breachCountHint}`);
      setIsRecoveryLoading(false);
      return;
    }
    if (fullPolicy.warnings.length > 0) {
      toast.warning(fullPolicy.warnings[0].message);
    }

    try {
      setRecoveryProgress('Verifying Recovery Key…');
      const recoverySecret = await withTimeout(
        deriveRecoverySecret(safeRecoveryKey, safeEmail),
        AUTH_CRYPTO_TIMEOUT_MS,
        'Recovery key derivation timed out. Please retry.'
      );
      if (!isCurrent()) return;
      const unlockRes = await axios.post<RecoveryUnlockResponse>(
        apiUrl('/api/auth/recovery/unlock'),
        {
          email: safeEmail,
          recoverySecret,
        },
        { timeout: RECOVERY_REQUEST_TIMEOUT_MS, signal }
      );
      if (!isCurrent()) return;

      const recoveryAuthSalt: string =
        unlockRes.data?.authSalt || unlockRes.data?.kdfMaterial?.kdfSalt || '';
      const recoveryResetChallengeId = String(unlockRes.data?.recoveryResetChallengeId || '').trim();
      const recoveryProfile = resolveSafeAuthArgon2Profile(unlockRes.data);
      if (!recoveryAuthSalt) {
        throw new Error('Recovery auth salt missing');
      }
      if (!recoveryResetChallengeId) {
        throw new Error('Recovery challenge missing. Please retry recovery unlock.');
      }

      const normalizedRecoveryAccountKey = normalizeAccountKeyInput(recoveryAccountKey);
      const effectiveRecoveryAccountKey = isValidNormalizedAccountKey(normalizedRecoveryAccountKey)
        ? formatAccountKey(normalizedRecoveryAccountKey)
        : '';
      const recoveryRequiresAccountKey =
        String(unlockRes.data?.kdfMaterial?.kdfAlgorithm || '') === DUAL_SECRET_KDF_ALGORITHM;
      if (recoveryRequiresAccountKey && !effectiveRecoveryAccountKey) {
        throw new Error('Account Secret Key is required for this recovery flow.');
      }

      // This authenticates the old root then derives one or two new wrapping
      // keys sequentially. A sign-in's single-KDF wall-clock budget can expire
      // while valid work continues, and Promise.race cannot cancel that work.
      // Await the bounded, validated profile operations before submitting a reset.
      setRecoveryProgress('Preparing the vault key on this device…');
      const prepared = await prepareRecoveryReset(
        safeRecoveryKey,
        newMasterPassword,
        unlockRes.data.kdfMaterial,
        effectiveRecoveryAccountKey || undefined,
        replacementRecoveryKey || undefined,
      );

      const newAuthSecret = await withTimeout(
        deriveAuthSecret(
          newMasterPassword,
          recoveryAuthSalt,
          recoveryProfile,
          effectiveRecoveryAccountKey || undefined
        ),
        AUTH_CRYPTO_TIMEOUT_MS,
        'New key derivation timed out. Please retry.'
      );
      const newRecoverySecret = replacementRecoveryKey
        ? await withTimeout(
          deriveRecoverySecret(replacementRecoveryKey, safeEmail),
          AUTH_CRYPTO_TIMEOUT_MS,
          'New recovery verifier generation timed out. Please retry.'
        )
        : undefined;
      if (!isCurrent()) return;
      setRecoveryProgress('Saving and verifying the recovery change…');
      await withWebsiteVaultReadback(signal, (verifier, operationSignal) => commitRecoveryReset({
        email: safeEmail, recoverySecret, recoveryResetChallengeId, newAuthSecret, newRecoverySecret,
        previous: unlockRes.data.kdfMaterial, prepared, sessionGeneration, signal: operationSignal,
      }, undefined, verifier));
      if (!isCurrent()) return;

      if (effectiveRecoveryAccountKey) {
        saveAccountKeyForEmail(safeEmail, effectiveRecoveryAccountKey);
      }

      toast.success(replacementRecoveryKey
        ? 'Master passphrase and recovery key changed. Sign in with your new passphrase.'
        : 'Master passphrase changed. Sign in with your new passphrase.');
      setIsRecoveryOpen(false);
      resetRecoveryForm();
    } catch (err: unknown) {
      if (!isCurrent()) return;
      recoveryCooldown.capture(err);
      const errorMessage =
        (axios.isAxiosError(err) && (err.response?.data as { error?: string })?.error) ||
        (err instanceof DOMException ? 'Recovery could not authenticate the vault key material.'
          : err instanceof Error ? err.message : 'Recovery failed. Please verify your recovery key.');
      toast.error(errorMessage);
    } finally {
      setIsRecoveryLoading(false);
    }
  };

  const handleCancelDeletionRequest = async () => {
    const safeEmail = recoveryEmail.trim();
    const safeRecoveryKey = recoveryKeyInput.trim();
    if (!safeEmail || !safeRecoveryKey) {
      toast.error('Email and recovery key are required.');
      return;
    }

    setIsCancelDeletionLoading(true);
    try {
      const recoverySecret = await withTimeout(
        deriveRecoverySecret(safeRecoveryKey, safeEmail),
        AUTH_CRYPTO_TIMEOUT_MS,
        'Recovery key derivation timed out. Please retry.'
      );
      await axios.post(
        apiUrl('/api/auth/account-deletion/cancel'),
        {
          email: safeEmail,
          recoverySecret,
        },
        { timeout: RECOVERY_REQUEST_TIMEOUT_MS }
      );

      toast.success('Deletion request cancelled. You can login again.');
      setIsRecoveryOpen(false);
      resetRecoveryForm();
    } catch (err: unknown) {
      recoveryCooldown.capture(err);
      const errorMessage =
        (axios.isAxiosError(err) && (err.response?.data as { error?: string })?.error) ||
        'Unable to cancel deletion request.';
      toast.error(errorMessage);
    } finally {
      setIsCancelDeletionLoading(false);
    }
  };

  const handleRecoveryActionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (recoveryCooldown.isBlocked() || isRecoveryLoading || isCancelDeletionLoading) return;
    if (recoveryMode === 'cancel_deletion') {
      await handleCancelDeletionRequest();
      return;
    }
    await handleRecoverySubmit(e);
  };

  if (isDeriving) {
    return (
      <AuthProgress
        title="Welcome back to ZeroKey"
        description={authPhase}
      />
    );
  }

  return (
    <>
      <main className="auth-screen auth-screen-login">
        <AuthHeader actionHref={signupLink} actionLabel="Create an account" prompt="New to ZeroKey?" />
        <div className="auth-layout">

        {/* Left Panel — Premium Visual */}
        <AuthVisualPanel variant="login" slides={LOGIN_INFO_SLIDES} />

        {/* Right Panel — Form */}
        <section className="auth-form-panel">
          <div className="auth-form-inner">
            <div className="auth-form-heading">
              <span className="auth-form-symbol" aria-hidden="true"><KeyRound size={25} /></span>
              <div className="auth-eyebrow">
                WELCOME BACK
              </div>
              <h1>Welcome back.</h1>
              <p>Sign in to your ZeroKey account.</p>
            </div>

            <form onSubmit={handleSubmit} className="auth-form" aria-label="Sign in" aria-busy={isLoading || isPasskeyLoading}>
              <div>
                <label htmlFor="login-email" className="auth-label">Email</label>
                <div className="auth-field">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <Input
                    type="email"
                    placeholder="you@example.com"
                    id="login-email" autoComplete="username" required autoCapitalize="none" spellCheck={false}
                    value={email}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    className="auth-input-icon"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="auth-label">Master Passphrase</label>
                <div className="auth-field">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your master passphrase"
                    id="login-password" autoComplete="current-password" required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="auth-input-icon auth-input-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Hide passphrase' : 'Show passphrase'}
                    className="auth-show-password"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {keyFromSession && !editAccountKey ? <div className="auth-known-account-key"><KeyRound size={17}/><div><strong>Secret Key available in this tab</strong><p>For this account. No need to type it again.</p></div><button type="button" onClick={() => setEditAccountKey(true)}>Change</button></div> : null}
              {(!keyFromSession || editAccountKey) && <details className="auth-secret-disclosure" open={accountKeyRequired || editAccountKey || undefined}>
                <summary><KeyRound size={15} aria-hidden="true"/><span>{accountKeyRequired ? 'Account Secret Key required' : 'Signing in on a new browser?'}</span><ChevronDown size={15} aria-hidden="true"/></summary>
                <div className="auth-secret-content">
                  <label htmlFor="login-account-key" className="auth-label">Account Secret Key {accountKeyRequired && <span className="auth-error">*</span>}</label>
                  <div className="auth-field"><KeyRound/><Input id="login-account-key" type={showAccountKey ? 'text' : 'password'} value={accountKey} onChange={event => setAccountKey(event.target.value.toUpperCase())} placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" autoComplete="off" spellCheck={false} aria-required={accountKeyRequired} aria-describedby="login-key-help" className="auth-input-icon auth-input-password"/><button type="button" className="auth-show-password" onClick={() => setShowAccountKey(value => !value)} aria-label={showAccountKey ? 'Hide account secret key' : 'Show account secret key'}>{showAccountKey ? <EyeOff/> : <Eye/>}</button></div>
                  <p className="auth-help" id="login-key-help">Use the Account Secret Key from your recovery kit if your account requires it. ZeroKey can reuse it in this tab; a new tab or cleared browser session may need it again.</p>
                  {keyFromSession && <button type="button" className="auth-link auth-forget-key" onClick={handleForgetAccountKey}>Forget this account’s saved key in this tab</button>}
                </div>
              </details>}

              <div className="auth-form-options">
                <label className="auth-checkbox-label">
                  <Checkbox
                    id="remember"
                    checked={rememberMe}
                    onCheckedChange={(checked) => setRememberMe(checked === true)}
                  />
                  <span>Remember me</span>
                </label>
                <button
                  type="button"
                  onClick={openRecoveryDialog}
                  className="auth-link"
                >
                  Forgot password?
                </button>
              </div>

              <AuthCooldownNotice seconds={Math.max(signInCooldown.seconds, vaultCooldown.seconds)} />
              <Button
                type="submit"
                className="auth-primary w-full group"
                disabled={isLoading || isPasskeyLoading || signInCooldown.seconds > 0 || vaultCooldown.seconds > 0}
              >
                {isLoading && !isSuccess ? (
                  <><ZeroKeyMark /> Signing in…</>
                ) : isSuccess ? (
                  <Check className="w-6 h-6 animate-in zoom-in duration-300 drop-shadow-md" />
                ) : (
                  <>
                    Sign in
                    <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />
                  </>
                )}
              </Button>

              <div className="auth-divider">or use a registered passkey</div>
              <AuthCooldownNotice seconds={passkeyCooldown.seconds} />
              <Button
                type="button"
                variant="outline"
                onClick={() => { void handlePasskeyLogin(); }}
                className="auth-secondary w-full"
                disabled={isPasskeyLoading || isLoading || passkeyCooldown.seconds > 0}
              >
                {isPasskeyLoading ? <ZeroKeyMark /> : <Fingerprint size={19} />}
                {isPasskeyLoading ? 'Verifying passkey...' : 'Sign in with a passkey'}
              </Button>
              <p className="auth-passkey-help">Enter your email first. Your master passphrase is still needed to unlock your vault after passkey sign-in.</p>
            </form>

            <div className="auth-security-note">
              <Shield />
              <p>Your master passphrase stays on your device. Your vault is encrypted before it reaches our servers.</p>
            </div>

            <nav className="auth-legal-links" aria-label="Sign-in information"><Link to="/privacy">Privacy</Link><span aria-hidden="true">·</span><Link to="/docs/technical-whitepaper-code-verified">How ZeroKey protects you</Link></nav>
          </div>
        </section>
        </div>
      </main>

      <Dialog
        open={isRecoveryOpen}
        onOpenChange={(open) => {
          if (!open && (isRecoveryLoading || isCancelDeletionLoading)) return;
          setIsRecoveryOpen(open);
          if (!open) {
            resetRecoveryForm();
          }
        }}
      >
        <DialogContent className="auth-dialog sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{recoveryMode === 'password' ? 'Recover Account' : 'Cancel Deletion Request'}</DialogTitle>
            <DialogDescription>
              {recoveryMode === 'password'
                ? `Enter recovery key, then set a new master passphrase (${MIN_MASTER_PASSPHRASE_LENGTH}-${MAX_MASTER_PASSPHRASE_LENGTH} chars).`
                : 'Use your email + recovery key to cancel the pending account deletion.'}
            </DialogDescription>
          </DialogHeader>

          <div className="auth-recovery-tabs">
            <button
              type="button"
              onClick={() => setRecoveryMode('password')}
              aria-pressed={recoveryMode === 'password'}
              disabled={isRecoveryLoading || isCancelDeletionLoading}
            >
              Recover Password
            </button>
            <button
              type="button"
              onClick={() => setRecoveryMode('cancel_deletion')}
              aria-pressed={recoveryMode === 'cancel_deletion'}
              disabled={isRecoveryLoading || isCancelDeletionLoading}
            >
              Cancel Deletion
            </button>
          </div>

          <form onSubmit={handleRecoveryActionSubmit} className="space-y-4">
            <div>
              <label htmlFor="recovery-email" className="auth-label">Email</label>
              <Input
                type="email"
                id="recovery-email"
                value={recoveryEmail}
                disabled={isRecoveryLoading || isCancelDeletionLoading}
                onChange={(event) => setRecoveryEmail(event.target.value)}
                placeholder="you@example.com"
                className="bg-slate-900/70 border-white/10 focus:border-cyan-500"
              />
            </div>

            <div>
              <label htmlFor="recovery-key" className="auth-label">Recovery Key</label>
              <Input
                type="text"
                id="recovery-key"
                    value={recoveryKeyInput}
                onChange={(event) => setRecoveryKeyInput(event.target.value)}
                placeholder="XXXXXX-XXXXXX-XXXXXX-XXXXXX"
                className="bg-slate-900/70 border-white/10 tracking-wider uppercase focus:border-cyan-500"
              />
            </div>

            {recoveryMode === 'password' && (
              <>
                <div>
                  <label htmlFor="recovery-password" className="auth-label">New Master Passphrase</label>
                  <div className="auth-field">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                    <Input
                      type={showRecoveryPassword ? 'text' : 'password'}
                      id="recovery-password"
                    value={newMasterPassword}
                      onChange={(event) => setNewMasterPassword(event.target.value)}
                      placeholder="Set new master passphrase"
                      autoComplete="new-password"
                      spellCheck={false}
                      className="pl-10 pr-10 bg-slate-900/70 border-white/10 focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRecoveryPassword((prev) => !prev)}
                    aria-label={showRecoveryPassword ? 'Hide passphrase' : 'Show passphrase'}
                      className="auth-show-password"
                    >
                      {showRecoveryPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="recovery-confirm" className="auth-label">Confirm Master Passphrase</label>
                  <div className="auth-field">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                    <Input
                      type={showRecoveryConfirmPassword ? 'text' : 'password'}
                      id="recovery-confirm"
                    value={confirmNewMasterPassword}
                      onChange={(event) => setConfirmNewMasterPassword(event.target.value)}
                      placeholder="Confirm new master passphrase"
                      autoComplete="new-password"
                      spellCheck={false}
                      className="pl-10 pr-10 bg-slate-900/70 border-white/10 focus:border-cyan-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRecoveryConfirmPassword((prev) => !prev)}
                    aria-label={showRecoveryConfirmPassword ? 'Hide passphrase' : 'Show passphrase'}
                      className="auth-show-password"
                    >
                      {showRecoveryConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="recovery-account-key" className="auth-label">Account Secret Key</label>
                  <Input
                    type="text"
                    id="recovery-account-key"
                    value={recoveryAccountKey}
                    onChange={(event) => setRecoveryAccountKey(event.target.value.toUpperCase())}
                    placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                    aria-describedby="recovery-account-key-help"
                    className="bg-slate-900/70 border-white/10 tracking-wider uppercase focus:border-cyan-500"
                  />
                  <p id="recovery-account-key-help" className="auth-help">Required if your account was set up with an Account Secret Key.</p>
                </div>
                <p className="auth-help">
                  Spaces and paste are allowed. Common or breached passphrases are blocked.
                </p>
                <div className="space-y-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="auth-secondary"
                    disabled={isRecoveryLoading}
                    onClick={() => {
                      setReplacementRecoveryKey(replacementRecoveryKey ? '' : generateRecoveryKey());
                      setReplacementKeySaved(false);
                    }}
                  >
                    {replacementRecoveryKey ? 'Keep Current Recovery Key' : 'Generate New Recovery Key'}
                  </Button>
                  {replacementRecoveryKey && (
                    <>
                      <label htmlFor="replacement-recovery-key" className="auth-label">New Recovery Key</label>
                      <Input
                        id="replacement-recovery-key"
                        readOnly
                        value={replacementRecoveryKey}
                        onFocus={(event) => event.currentTarget.select()}
                        className="bg-slate-900/70 border-white/10 tracking-wider"
                      />
                      <label className="auth-help flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={replacementKeySaved}
                          disabled={isRecoveryLoading}
                          onChange={(event) => setReplacementKeySaved(event.target.checked)}
                        />
                        I saved the new recovery key. It will replace my current key.
                      </label>
                    </>
                  )}
                </div>
              </>
            )}

            {recoveryMode === 'cancel_deletion' && (
              <p className="auth-warning">
                Cancel deletion requires only Email and Recovery Key.
              </p>
            )}

            <AuthCooldownNotice seconds={recoveryCooldown.seconds} />
            <div className="flex flex-wrap justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                className="auth-secondary"
                onClick={() => {
                  setIsRecoveryOpen(false);
                  resetRecoveryForm();
                }}
                disabled={isRecoveryLoading || isCancelDeletionLoading}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="auth-primary"
                disabled={isRecoveryLoading || isCancelDeletionLoading || recoveryCooldown.seconds > 0}
              >
                {recoveryMode === 'password'
                  ? (isRecoveryLoading
                    ? <><ZeroKeyMark /> <span role="status">{recoveryProgress}</span></>
                    : 'Change Password')
                  : (isCancelDeletionLoading
                    ? <><ZeroKeyMark /> Cancelling request…</>
                    : 'Cancel Deletion Request')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
