import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import type { AxiosRequestConfig, AxiosResponse } from 'axios';
import { Shield, Eye, EyeOff, Mail, Lock, ArrowRight, KeyRound, Check } from 'lucide-react';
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
  createRecoveryResetPayload,
  DUAL_SECRET_KDF_ALGORITHM,
  deriveAuthSecret,
  deriveRecoverySecret,
  getDefaultAuthArgon2Profile,
  type VaultKdfMaterial,
} from '@/lib/vaultCrypto';
import {
  formatAccountKey,
  isValidNormalizedAccountKey,
  normalizeAccountKeyInput,
  readAccountKeyForEmail,
  saveAccountKeyForEmail,
} from '@/lib/accountKey';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import { getDeviceKeyRegistrationPayload } from '@/lib/deviceAssertion';
import { saveStoredUserProfile } from '@/lib/userProfile';
import { storeAuthToken } from '@/lib/authToken';
import LoadingState from '@/components/LoadingState';
import { apiUrl } from '@/lib/apiBase';
import { clearPendingTwoFactorLogin, savePendingTwoFactorLogin } from '@/lib/pendingTwoFactor';
import { deriveFingerprintPhraseFromAuthPayload } from '@/lib/fingerprintProfile';
import {
  evaluateLocalMasterPasswordPolicy,
  evaluateMasterPasswordPolicy,
  MAX_MASTER_PASSPHRASE_LENGTH,
  MIN_MASTER_PASSPHRASE_LENGTH,
} from '@/lib/security/masterPasswordPolicy';
import { tryUpgradeKdfProfileAfterLogin } from '@/lib/kdfUpgrade';
import { type AuthInfoSlide } from '@/components/AuthInfoCarousel';
import AuthVisualPanel from '@/components/AuthVisualPanel';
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
    title: 'Only you can unlock vault data',
    description: 'The master password is derived on your device. The server never receives plaintext secrets.',
    bullets: [
      'Argon2id based auth secret derivation',
      'Vault decrypt locally after verification',
      'Strong encrypted transport + storage',
    ],
  },
  {
    kicker: 'Session Control',
    title: 'Safer access across devices',
    description: 'The login flow is protected with session and device checks to block unauthorized access.',
    bullets: [
      'Device-bound session tracking',
      'Remote revoke + session validation checks',
      'Expired session auto guardrails',
    ],
  },
  {
    kicker: 'Account Recovery',
    title: 'Recovery workflow ready',
    description: 'If you forget your password, the secure recovery flow can reset account access.',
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
const RECOVERY_REQUEST_TIMEOUT_MS = 12000;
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

function clampInteger(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function resolveSafeAuthArgon2Profile(
  source: {
    argon2MemoryKib?: number;
    argon2Iterations?: number;
    argon2Parallelism?: number;
  } | null | undefined
) {
  const defaults = getDefaultAuthArgon2Profile();
  return {
    ...defaults,
    memoryKib: clampInteger(source?.argon2MemoryKib, defaults.memoryKib, 8 * 1024, 64 * 1024),
    iterations: clampInteger(source?.argon2Iterations, defaults.iterations, 1, 4),
    parallelism: clampInteger(source?.argon2Parallelism, defaults.parallelism, 1, 2),
  };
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
  const [showPassword, setShowPassword] = useState(false);
  const [showAccountKey, setShowAccountKey] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);
  const [isDeriving, setIsDeriving] = useState(false);
  const [derivationProgress, setDerivationProgress] = useState(0);
  const [isRecoveryOpen, setIsRecoveryOpen] = useState(false);
  const [isRecoveryLoading, setIsRecoveryLoading] = useState(false);
  const [isCancelDeletionLoading, setIsCancelDeletionLoading] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState<RecoveryMode>('password');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [newMasterPassword, setNewMasterPassword] = useState('');
  const [confirmNewMasterPassword, setConfirmNewMasterPassword] = useState('');
  const [recoveryAccountKey, setRecoveryAccountKey] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
  const [showRecoveryConfirmPassword, setShowRecoveryConfirmPassword] = useState(false);

  useEffect(() => {
    if (!email) return;
    const stored = readAccountKeyForEmail(email);
    if (stored && !accountKey) {
      setAccountKey(stored);
    }
  }, [accountKey, email]);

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
        return 'This account still uses Account Secret Key profile. Enter your saved key or use Forgot password to migrate.';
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
    if (isLoading) return;

    if (!email || !password) {
      toast.error('Please fill in all fields');
      return;
    }

    setIsLoading(true);
    clearPendingTwoFactorLogin();
    setIsDeriving(true);
    setDerivationProgress(12);
    let accountKeyWasRequiredForAttempt = false;
    const progressTimer = window.setInterval(() => {
      setDerivationProgress((prev) => (prev < 92 ? prev + 1 : prev));
    }, 260);
    const deviceId = getOrCreateDeviceId();
    let keepLoadingUntilRouteChange = false;
    try {
      setDerivationProgress(18);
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

      const effectiveAccountKey = isValidNormalizedAccountKey(normalizedAccountKey)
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

      setDerivationProgress(46);
      const authSecret = await withTimeout(
        deriveAuthSecret(
          password,
          authSalt,
          profile,
          effectiveAccountKey || undefined
        ),
        AUTH_CRYPTO_TIMEOUT_MS,
        'Key derivation is taking too long. Please retry login.'
      );
      setDerivationProgress(68);
      const deviceKeyRegistration = await withTimeout(
        getDeviceKeyRegistrationPayload(),
        DEVICE_KEY_TIMEOUT_MS,
        'Device key setup timed out. Please retry login.'
      );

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
          returnTo,
        });
        keepLoadingUntilRouteChange = true;
        navigate('/login/2fa');
        return;
      }

      setDerivationProgress(82);
      const unlockOk = await withTimeout(
        unlock(password, res.data.kdfMaterial, effectiveAccountKey || undefined),
        AUTH_CRYPTO_TIMEOUT_MS,
        'Vault unlock took too long. Please retry.'
      );
      if (!unlockOk) {
        throw new Error('Invalid master passphrase');
      }
      void tryUpgradeKdfProfileAfterLogin({
        loginPayload: res.data,
        masterPassword: password,
        currentAuthSecret: authSecret,
        accountKey: effectiveAccountKey || undefined,
      }).catch(() => {});

      setDerivationProgress(96);
      storeAuthToken(null, rememberMe);
      const fingerprintPhrase = await deriveFingerprintPhraseFromAuthPayload(res.data || {});
      saveStoredUserProfile({ email, fingerprintPhrase });
      if (effectiveAccountKey) {
        saveAccountKeyForEmail(email, effectiveAccountKey);
        setAccountKey(formatAccountKey(effectiveAccountKey));
      }
      setDerivationProgress(100);

      if (res.data.device?.label) {
        toast.success(`Welcome back: ${res.data.device.label}`);
      } else {
        toast.success('Welcome back to ZeroKey!');
      }
      setIsSuccess(true);
      await new Promise((resolve) => setTimeout(resolve, 800));
      onLogin(rememberMe);
      keepLoadingUntilRouteChange = true;
      navigate(returnTo, { replace: true });
    } catch (err: unknown) {
      lock({ clearQuickUnlock: true });
      toast.error(resolveLoginErrorMessage(err, {
        accountKeyRequired: accountKeyWasRequiredForAttempt,
      }));
    } finally {
      window.clearInterval(progressTimer);
      if (keepLoadingUntilRouteChange) {
        // Keep loader during route transition to avoid a brief login form flash.
        window.setTimeout(() => {
          setIsLoading(false);
          setIsDeriving(false);
          setDerivationProgress(0);
        }, 1500);
      } else {
        setIsLoading(false);
        setIsDeriving(false);
        setDerivationProgress(0);
      }
    }
  };

  const handlePasskeyLogin = async () => {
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
    const safeEmail = recoveryEmail.trim();
    const safeRecoveryKey = recoveryKeyInput.trim();

    if (!safeEmail || !safeRecoveryKey || !newMasterPassword || !confirmNewMasterPassword) {
      toast.error('Please fill all recovery fields.');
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
    let fullPolicy: Awaited<ReturnType<typeof evaluateMasterPasswordPolicy>>;
    try {
      fullPolicy = await withTimeout(
        evaluateMasterPasswordPolicy(newMasterPassword, { email: safeEmail }),
        PRELOGIN_REQUEST_TIMEOUT_MS,
        'Passphrase safety check timed out. Please retry.'
      );
    } catch (policyError: unknown) {
      const message = policyError instanceof Error ? policyError.message : 'Passphrase safety check failed.';
      toast.error(message);
      setIsRecoveryLoading(false);
      return;
    }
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
      const recoverySecret = await withTimeout(
        deriveRecoverySecret(safeRecoveryKey, safeEmail),
        AUTH_CRYPTO_TIMEOUT_MS,
        'Recovery key derivation timed out. Please retry.'
      );
      const unlockRes = await axios.post<RecoveryUnlockResponse>(
        apiUrl('/api/auth/recovery/unlock'),
        {
          email: safeEmail,
          recoverySecret,
        },
        { timeout: RECOVERY_REQUEST_TIMEOUT_MS }
      );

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

      const resetPayload = await withTimeout(
        createRecoveryResetPayload(
          safeRecoveryKey,
          newMasterPassword,
          unlockRes.data.kdfMaterial,
          effectiveRecoveryAccountKey || undefined
        ),
        AUTH_CRYPTO_TIMEOUT_MS,
        'Recovery payload generation timed out. Please retry.'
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
      await axios.post(
        apiUrl('/api/auth/recovery/reset'),
        {
          email: safeEmail,
          recoverySecret,
          recoveryResetChallengeId,
          newPassword: newAuthSecret,
          ...resetPayload,
        },
        { timeout: RECOVERY_REQUEST_TIMEOUT_MS }
      );

      if (effectiveRecoveryAccountKey) {
        saveAccountKeyForEmail(safeEmail, effectiveRecoveryAccountKey);
      }

      toast.success('Master password changed. Login with your new password.');
      setIsRecoveryOpen(false);
      resetRecoveryForm();
    } catch (err: unknown) {
      const errorMessage =
        (axios.isAxiosError(err) && (err.response?.data as { error?: string })?.error) ||
        'Recovery failed. Please verify your recovery key.';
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
    if (recoveryMode === 'cancel_deletion') {
      await handleCancelDeletionRequest();
      return;
    }
    await handleRecoverySubmit(e);
  };

  if (isDeriving) {
    return (
      <LoadingState
        fullScreen
        className="bg-[#040914]"
        variant="vault-unlock"
        title="Decrypting Your Vault"
        description="Deriving your master key and unlocking encrypted entries locally."
        statusLabel="Vault unlock status"
        progress={derivationProgress}
      />
    );
  }

  return (
    <>
      <div className="min-h-screen bg-[#040914] text-white antialiased flex items-center justify-center p-4 lg:p-6">
        {/* Decorative background glows - global */}
        <div className="fixed inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-20 left-16 w-[360px] h-[360px] bg-cyan-500/10 rounded-full blur-3xl" />
          <div className="absolute bottom-20 right-16 w-[320px] h-[320px] bg-blue-500/10 rounded-full blur-3xl" />
        </div>

        <div className="relative z-10 w-full max-w-[1080px] grid lg:grid-cols-2 rounded-3xl overflow-hidden border border-white/10 bg-[#070e1d]/90 backdrop-blur-sm shadow-[0_30px_70px_-30px_rgba(8,145,178,0.35)]">

        {/* Left Panel — Premium Visual */}
        <AuthVisualPanel variant="login" slides={LOGIN_INFO_SLIDES} />

        {/* Right Panel — Form */}
        <section className="p-6 lg:p-8 xl:p-10 flex flex-col justify-center bg-[#060c19]">
          <div className="max-w-[400px] mx-auto w-full">
            <div className="mb-8">
              <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-cyan-300">
                Secure Access
              </div>
              <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">Sign in</h2>
              <p className="mt-2 text-slate-400 font-medium">Access your ZeroKey account</p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <label className="block text-sm font-bold text-slate-300 mb-2.5">Email</label>
                <div className="relative">
                  <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <Input
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-11 pl-12 bg-[#0d1117]/80 border-white/10 rounded-xl text-white transition-colors focus:border-cyan-500 focus-visible:ring-cyan-500/30"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-300 mb-2.5">Master Passphrase</label>
                <div className="relative">
                  <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Enter your master passphrase"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-11 pl-12 pr-12 bg-[#0d1117]/80 border-white/10 rounded-xl text-white transition-colors focus:border-cyan-500 focus-visible:ring-cyan-500/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-300 mb-2.5">
                  Account Secret Key {accountKeyRequired ? <span className="text-rose-300">*</span> : <span className="text-slate-500">(optional)</span>}
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <Input
                    type={showAccountKey ? 'text' : 'password'}
                    placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                    value={accountKey}
                    onChange={(e) => setAccountKey(e.target.value.toUpperCase())}
                    className="h-11 pl-12 pr-12 bg-[#0d1117]/80 border-white/10 rounded-xl text-white tracking-wider transition-colors focus:border-cyan-500 focus-visible:ring-cyan-500/30"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAccountKey(!showAccountKey)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors"
                  >
                    {showAccountKey ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  Account Secret Key is mandatory for dual-secret vault profiles.
                </p>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 cursor-pointer group">
                  <Checkbox
                    id="remember"
                    checked={rememberMe}
                    onCheckedChange={(checked) => setRememberMe(checked === true)}
                  />
                  <span className="text-sm text-slate-400 group-hover:text-slate-300 transition-colors">Remember me</span>
                </label>
                <button
                  type="button"
                  onClick={openRecoveryDialog}
                  className="text-sm font-bold text-cyan-400 hover:text-cyan-300"
                >
                  Forgot password?
                </button>
              </div>

              <Button
                type="submit"
                className="w-full h-11 bg-gradient-to-r from-cyan-500 to-blue-500 text-slate-950 hover:from-cyan-400 hover:to-blue-400 font-bold text-base shadow-lg shadow-cyan-500/10 transition-all rounded-xl group"
                disabled={isLoading}
              >
                {isLoading && !isSuccess ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : isSuccess ? (
                  <Check className="w-6 h-6 animate-in zoom-in duration-300 drop-shadow-md" />
                ) : (
                  <>
                    Unlock Vault
                    <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />
                  </>
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => { void handlePasskeyLogin(); }}
                className="w-full h-11 border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/10 font-semibold rounded-xl"
                disabled={isPasskeyLoading}
              >
                {isPasskeyLoading ? 'Verifying Passkey...' : 'Sign in with Passkey'}
              </Button>
            </form>

            <div className="mt-8 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
              <div className="flex items-start gap-4">
                <Shield className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-sm text-slate-300 leading-relaxed">
                  <strong className="text-emerald-400 block mb-1">Zero-Knowledge Security</strong>
                  Your master passphrase never leaves your device. We cannot access or reset it.
                </div>
              </div>
            </div>

            <p className="text-center mt-8 text-slate-500 font-medium">
              Don&apos;t have an account?{' '}
              <Link to={signupLink} className="text-cyan-400 hover:text-cyan-300 font-bold">
                Create one
              </Link>
            </p>
          </div>
        </section>
        </div>
      </div>

      <Dialog
        open={isRecoveryOpen}
        onOpenChange={(open) => {
          setIsRecoveryOpen(open);
          if (!open) {
            resetRecoveryForm();
          }
        }}
      >
        <DialogContent className="border-white/10 bg-slate-950 text-slate-100 sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{recoveryMode === 'password' ? 'Recover Account' : 'Cancel Deletion Request'}</DialogTitle>
            <DialogDescription>
              {recoveryMode === 'password'
                ? `Enter recovery key, then set a new master passphrase (${MIN_MASTER_PASSPHRASE_LENGTH}-${MAX_MASTER_PASSPHRASE_LENGTH} chars).`
                : 'Use your email + recovery key to cancel the pending account deletion.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-slate-900/40 p-1">
            <button
              type="button"
              onClick={() => setRecoveryMode('password')}
              className={`h-9 rounded-lg text-sm font-semibold transition-colors ${recoveryMode === 'password'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                : 'text-slate-400 hover:text-slate-200'
                }`}
            >
              Recover Password
            </button>
            <button
              type="button"
              onClick={() => setRecoveryMode('cancel_deletion')}
              className={`h-9 rounded-lg text-sm font-semibold transition-colors ${recoveryMode === 'cancel_deletion'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/30'
                : 'text-slate-400 hover:text-slate-200'
                }`}
            >
              Cancel Deletion
            </button>
          </div>

          <form onSubmit={handleRecoveryActionSubmit} className="space-y-4">
            <div>
              <label className="mb-2 block text-sm font-medium text-slate-300">Email</label>
              <Input
                type="email"
                value={recoveryEmail}
                onChange={(event) => setRecoveryEmail(event.target.value)}
                placeholder="you@example.com"
                className="bg-slate-900/70 border-white/10 focus:border-cyan-500"
              />
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-slate-300">Recovery Key</label>
              <Input
                type="text"
                value={recoveryKeyInput}
                onChange={(event) => setRecoveryKeyInput(event.target.value.toUpperCase())}
                placeholder="XXXXXX-XXXXXX-XXXXXX-XXXXXX"
                className="bg-slate-900/70 border-white/10 tracking-wider uppercase focus:border-cyan-500"
              />
            </div>

            {recoveryMode === 'password' && (
              <>
                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-300">New Master Passphrase</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                    <Input
                      type={showRecoveryPassword ? 'text' : 'password'}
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
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                    >
                      {showRecoveryPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-300">Confirm Master Passphrase</label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                    <Input
                      type={showRecoveryConfirmPassword ? 'text' : 'password'}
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
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                    >
                      {showRecoveryConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-2 block text-sm font-medium text-slate-300">Account Secret Key (optional)</label>
                  <Input
                    type="text"
                    value={recoveryAccountKey}
                    onChange={(event) => setRecoveryAccountKey(event.target.value.toUpperCase())}
                    placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                    className="bg-slate-900/70 border-white/10 tracking-wider uppercase focus:border-cyan-500"
                  />
                </div>
                <p className="text-[12px] text-slate-400">
                  Spaces and paste are allowed. Common or breached passphrases are blocked.
                </p>
              </>
            )}

            {recoveryMode === 'cancel_deletion' && (
              <p className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[13px] text-amber-200">
                Cancel deletion requires only Email and Recovery Key.
              </p>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                className="border-white/10 hover:bg-white/5"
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
                className={recoveryMode === 'password'
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700'
                  : 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 hover:from-amber-400 hover:to-orange-400'}
                disabled={isRecoveryLoading || isCancelDeletionLoading}
              >
                {recoveryMode === 'password'
                  ? (isRecoveryLoading
                    ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    : 'Change Password')
                  : (isCancelDeletionLoading
                    ? <div className="w-5 h-5 border-2 border-slate-900/30 border-t-slate-900 rounded-full animate-spin" />
                    : 'Cancel Deletion Request')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
