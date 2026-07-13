import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import type { AxiosRequestConfig, AxiosResponse } from 'axios';
import {
  Eye,
  EyeOff,
  Mail,
  Lock,
  User,
  ArrowRight,
  Check,
  Key,
  Fingerprint,
  Copy,
  Download,
  AlertTriangle,
  CheckCircle2
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { toast } from 'sonner';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import {
  createVaultBootstrap,
  DEFAULT_WRAP_ARGON2_PROFILE,
  deriveAuthSecret,
  deriveRecoverySecret,
  type Argon2Profile,
  type VaultKdfMaterial,
} from '@/lib/vaultCrypto';
import {
  formatAccountKey,
  generateAccountKey,
  isValidNormalizedAccountKey,
  normalizeAccountKeyInput,
  saveAccountKeyForEmail,
} from '@/lib/accountKey';
import {
  evaluateLocalMasterPasswordPolicy,
  evaluateMasterPasswordPolicy,
  MAX_MASTER_PASSPHRASE_LENGTH,
  MIN_MASTER_PASSPHRASE_LENGTH,
  MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE,
} from '@/lib/security/masterPasswordPolicy';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import { getDeviceKeyRegistrationPayload } from '@/lib/deviceAssertion';
import { saveStoredUserProfile } from '@/lib/userProfile';
import { getAuthToken, storeAuthToken } from '@/lib/authToken';
import LoadingState from '@/components/LoadingState';
import { apiUrl } from '@/lib/apiBase';
import { deriveFingerprintPhraseFromAuthPayload } from '@/lib/fingerprintProfile';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { type AuthInfoSlide } from '@/components/AuthInfoCarousel';
import AuthVisualPanel from '@/components/AuthVisualPanel';
import { sanitizeReturnTo, withReturnTo } from '@/lib/navigationReturnTo';
import { createLockedPdf } from '@/lib/pdf/securePdf';

interface SignupPageProps {
  onLogin: (rememberSession?: boolean) => void;
}

type SignupLoginResponse = {
  kdfMaterial: VaultKdfMaterial;
  [key: string]: unknown;
};

const SIGNUP_INFO_SLIDES: AuthInfoSlide[] = [
  {
    kicker: 'Account Setup',
    title: 'Create a secure vault identity',
    description: 'Signup sets a secure foundation with a master passphrase and recovery key flow.',
    bullets: [
      'Strong password policy with live strength signal',
      'Guided setup with clear recovery instructions',
      'Client-side bootstrap for vault key material',
    ],
  },
  {
    kicker: 'Encryption Model',
    title: 'Built for zero-knowledge security',
    description: 'Sensitive vault content is stored in encrypted form, and decryption happens only in trusted sessions.',
    bullets: [
      'AES-GCM encrypted vault records',
      'Argon2id-based key derivation path',
      'No plaintext credentials stored on server',
    ],
  },
  {
    kicker: 'Recovery Readiness',
    title: 'Safer long-term account access',
    description: 'Storing the recovery key helps maintain account continuity, even after password loss.',
    bullets: [
      'Unique recovery key generated once',
      'PDF download + copy flow available',
      'Controlled reset path with audit logs',
    ],
  },
];

const AUTH_NETWORK_RETRY_DELAYS_MS: number[] = [250];
const SIGNUP_POLICY_TIMEOUT_MS = 9000;
const SIGNUP_REGISTER_TIMEOUT_MS = 45000;
const SIGNUP_LOGIN_TIMEOUT_MS = 45000;
const SIGNUP_CRYPTO_TIMEOUT_MS = 30000;
const SIGNUP_BOOTSTRAP_TIMEOUT_MS = 60000;
const SIGNUP_VAULT_SETUP_TIMEOUT_MS = 60000;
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

function clampInteger(value: unknown, fallback: number, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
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

// Generate a random recovery key
const generateRecoveryKey = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const groups = 4;
  const charsPerGroup = 6;
  let key = '';
  for (let g = 0; g < groups; g++) {
    if (g > 0) key += '-';
    for (let i = 0; i < charsPerGroup; i++) {
      key += chars[Math.floor(Math.random() * chars.length)];
    }
  }
  return key;
};

const splitRecoveryKeyLines = (recoveryKey: string, groupsPerLine = 2) => {
  const groups = recoveryKey.split('-');
  const lines: string[] = [];
  for (let i = 0; i < groups.length; i += groupsPerLine) {
    lines.push(groups.slice(i, i + groupsPerLine).join('-'));
  }
  return lines;
};

const buildRecoveryKitPdf = (params: {
  email: string;
  recoveryKey: string;
  accountKey: string;
  masterPassphrase: string;
  createdAtIso: string;
}) => {
  const generatedAt = (() => {
    const parsed = new Date(params.createdAtIso);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  })();
  const recoveryLines = splitRecoveryKeyLines(params.recoveryKey, 2);
  const accountKeyLines = splitRecoveryKeyLines(params.accountKey.replace(/^AK-/, ''), 2)
    .map((entry) => `AK-${entry}`);

  const doc = createLockedPdf({
    userPassword: params.masterPassphrase,
    title: 'ZeroKey Recovery Kit',
    subject: 'Recovery key and account secret key',
    keywords: 'zerokey,recovery,account key,security',
    creator: 'ZeroKey Signup Flow',
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 44;
  const contentWidth = pageWidth - margin * 2;

  doc.setFillColor(8, 18, 38);
  doc.rect(0, 0, pageWidth, 116, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(25);
  doc.text('ZeroKey Recovery Kit', margin, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text('Offline emergency document (password-protected PDF)', margin, 74);
  doc.text(`Generated: ${generatedAt.toLocaleString()}`, margin, 92);

  let y = 146;
  doc.setFillColor(236, 245, 255);
  doc.roundedRect(margin, y, contentWidth, 60, 10, 10, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Account Email', margin + 14, y + 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.text(params.email || '(not set)', margin + 14, y + 44);

  y += 76;
  doc.setFillColor(17, 24, 39);
  doc.roundedRect(margin, y, contentWidth, 116, 10, 10, 'F');
  doc.setTextColor(147, 197, 253);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Recovery Key', margin + 14, y + 24);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  recoveryLines.forEach((line, index) => {
    doc.text(line, margin + 14, y + 56 + index * 28);
  });

  y += 132;
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(margin, y, contentWidth, 116, 10, 10, 'F');
  doc.setTextColor(125, 211, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Account Secret Key', margin + 14, y + 24);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  accountKeyLines.forEach((line, index) => {
    doc.text(line, margin + 14, y + 56 + index * 28);
  });

  y += 136;
  doc.setFillColor(255, 246, 235);
  doc.roundedRect(margin, y, contentWidth, 158, 10, 10, 'F');
  doc.setTextColor(127, 29, 29);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('How to use this kit', margin + 14, y + 24);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  const notes = [
    '1) Login unlock primarily uses your Master Passphrase.',
    '2) Recovery flow uses your Recovery Key.',
    '3) Passkeys can help sign-in but this kit remains mandatory for recovery.',
    '4) Account Secret Key is required to derive unlock material.',
    '5) This PDF itself is encrypted with your master passphrase.',
  ];
  notes.forEach((line, index) => {
    doc.text(line, margin + 14, y + 48 + index * 22);
  });

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(9);
  doc.text('ZeroKey Password Manager', margin, doc.internal.pageSize.getHeight() - 24);
  return doc.output('blob');
};

function detectCalibrationDeviceClass(): 'desktop' | 'mobile' {
  if (typeof navigator === 'undefined') return 'desktop';
  const ua = String(navigator.userAgent || '').toLowerCase();
  const looksMobileUa = /iphone|android|ipad|mobile/.test(ua);
  const touchPoints = Number((navigator as Navigator & { maxTouchPoints?: number }).maxTouchPoints || 0);
  const prefersMobileScreen = typeof window !== 'undefined' && window.innerWidth <= 900;
  return (looksMobileUa || touchPoints >= 4 || prefersMobileScreen) ? 'mobile' : 'desktop';
}

function parseCalibratedProfile(raw: unknown): Argon2Profile | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<Argon2Profile>;
  const memoryKib = clampInteger(
    candidate.memoryKib,
    DEFAULT_WRAP_ARGON2_PROFILE.memoryKib,
    8 * 1024,
    64 * 1024
  );
  const iterations = clampInteger(
    candidate.iterations,
    DEFAULT_WRAP_ARGON2_PROFILE.iterations,
    1,
    4
  );
  const parallelism = clampInteger(
    candidate.parallelism,
    DEFAULT_WRAP_ARGON2_PROFILE.parallelism,
    1,
    2
  );
  return { memoryKib, iterations, parallelism };
}

async function requestCalibratedWrapProfile(): Promise<Argon2Profile> {
  try {
    const deviceClass = detectCalibrationDeviceClass();
    const res = await axios.post(
      apiUrl('/api/auth/argon2/calibrate'),
      // Do not send a made-up benchmark value here.
      // The backend treats low benchmarkMs as a signal to harden the profile,
      // which was doubling desktop memory and causing slow signup bootstrap.
      { deviceClass },
      { timeout: 7000 }
    );
    const parsed = parseCalibratedProfile(res.data?.vaultProfile);
    if (parsed) return parsed;
    return DEFAULT_WRAP_ARGON2_PROFILE;
  } catch {
    return DEFAULT_WRAP_ARGON2_PROFILE;
  }
}

// Simulate key derivation progress for UI feedback
const simulateKeyDerivation = async (password: string, salt: string): Promise<string> => {
  // UI-only preview: avoid hard dependency on WebCrypto here.
  const input = `${password}:${salt}`;
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0').repeat(8).slice(0, 64);
};

export default function SignupPage({ onLogin }: SignupPageProps) {
  const { setupVault, lock } = useVaultKey();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = sanitizeReturnTo(new URLSearchParams(location.search).get('returnTo'), '/dashboard');
  const loginLink = returnTo === '/dashboard' ? '/login' : withReturnTo('/login', returnTo);
  const [hadActiveSessionOnEntry] = useState(() => Boolean(getAuthToken()));
  const [step, setStep] = useState<'account' | 'master-key' | 'recovery'>('account');

  // Account details
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);

  // Master key
  const [derivedKey, setDerivedKey] = useState('');
  const [keyDerivationProgress, setKeyDerivationProgress] = useState(0);

  // Recovery key
  const [recoveryKey, setRecoveryKey] = useState('');
  const [accountKey, setAccountKey] = useState('');
  const [recoveryKitCreatedAt, setRecoveryKitCreatedAt] = useState('');
  const [recoveryKeySaved, setRecoveryKeySaved] = useState(false);

  const passphrasePreviewPolicy = useMemo(
    () => evaluateLocalMasterPasswordPolicy(password, { email }),
    [email, password],
  );

  const getPassphraseMeter = () => {
    if (!password) {
      return {
        score: 0,
        label: '',
        color: 'bg-slate-600',
        requirements: [
          { met: false, text: `At least ${MIN_MASTER_PASSPHRASE_LENGTH} characters` },
          { met: true, text: `Maximum ${MAX_MASTER_PASSPHRASE_LENGTH} characters` },
          { met: true, text: 'Spaces are allowed' },
          { met: true, text: 'Paste is allowed' },
        ],
      };
    }

    const localPolicy = passphrasePreviewPolicy;
    const length = password.length;
    const zxcvbnScore = localPolicy.strength.score;
    const zxcvbnProgress = Math.round((zxcvbnScore / 4) * 100);
    const requirements = [
      { met: length >= MIN_MASTER_PASSPHRASE_LENGTH, text: `At least ${MIN_MASTER_PASSPHRASE_LENGTH} characters` },
      { met: length <= MAX_MASTER_PASSPHRASE_LENGTH, text: `Maximum ${MAX_MASTER_PASSPHRASE_LENGTH} characters` },
      { met: zxcvbnScore >= MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE, text: `zxcvbn score ${MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE}/4 or higher` },
      { met: true, text: 'Spaces are allowed' },
      { met: true, text: 'Paste is allowed' },
    ];

    if (!localPolicy.ok && localPolicy.reason === 'common_or_blocklisted') {
      return {
        score: 8,
        label: 'Blocked',
        color: 'bg-red-600',
        requirements,
      };
    }

    if (length > MAX_MASTER_PASSPHRASE_LENGTH) {
      return {
        score: 12,
        label: 'Too Long',
        color: 'bg-red-600',
        requirements,
      };
    }

    if (localPolicy.ok && zxcvbnScore >= 4) {
      return {
        score: zxcvbnProgress,
        label: 'Strong',
        color: 'bg-emerald-500',
        requirements,
      };
    }
    if (localPolicy.ok && zxcvbnScore >= 3) {
      return {
        score: zxcvbnProgress,
        label: 'Good',
        color: 'bg-blue-500',
        requirements,
      };
    }
    if (zxcvbnScore >= 2) {
      return {
        score: zxcvbnProgress,
        label: 'Getting There',
        color: 'bg-amber-500',
        requirements,
      };
    }
    return {
      score: zxcvbnProgress,
      label: zxcvbnScore < MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE ? 'Too Weak' : 'Too Short',
      color: 'bg-red-500',
      requirements,
    };
  };

  const passphraseMeter = getPassphraseMeter();

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    if (!name || !email || !password || !confirmPassword) {
      toast.error('Please fill in all fields');
      return;
    }

    if (!agreeTerms) {
      toast.error('Please agree to the Terms of Service and Privacy Policy');
      return;
    }

    if (password !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }

    const localPolicy = evaluateLocalMasterPasswordPolicy(password, { email });
    if (!localPolicy.ok) {
      toast.error(localPolicy.message);
      return;
    }

    setIsLoading(true);
    let fullPolicy: Awaited<ReturnType<typeof evaluateMasterPasswordPolicy>>;
    try {
      fullPolicy = await withTimeout(
        evaluateMasterPasswordPolicy(password, { email }),
        SIGNUP_POLICY_TIMEOUT_MS,
        'Passphrase safety check timed out. Please retry.'
      );
    } catch (policyError: unknown) {
      const message = policyError instanceof Error ? policyError.message : 'Passphrase safety check failed.';
      toast.error(message);
      setIsLoading(false);
      return;
    }
    if (!fullPolicy.ok) {
      const breachCountHint = fullPolicy.reason === 'breached' && fullPolicy.breachedCount
        ? ` Seen ${fullPolicy.breachedCount.toLocaleString()} times in breach data.`
        : '';
      toast.error(`${fullPolicy.message}${breachCountHint}`);
      setIsLoading(false);
      return;
    }
    if (fullPolicy.warnings.length > 0) {
      toast.warning(fullPolicy.warnings[0].message);
    }

    setIsSuccess(true);
    await sleep(240);
    setIsLoading(false);
    setIsSuccess(false);
    toast.success('Account created! Now let\'s set up your master key.');
    setStep('master-key');
    startKeyDerivation();
  };

  const startKeyDerivation = async () => {
    setKeyDerivationProgress(0);

    // Simulate progressive key derivation
    const interval = window.setInterval(() => {
      setKeyDerivationProgress(prev => {
        if (prev >= 100) {
          window.clearInterval(interval);
          // Generate the final derived key
          const salt =
            typeof globalThis.crypto?.randomUUID === 'function'
              ? globalThis.crypto.randomUUID()
              : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
          simulateKeyDerivation(password, salt)
            .then((key) => {
              setDerivedKey(key);
            })
            .catch(() => {
              setDerivedKey('preview-unavailable');
            });
          return 100;
        }
        return prev + 8;
      });
    }, 35);
  };

  const handleMasterKeyComplete = () => {
    const newRecoveryKey = generateRecoveryKey();
    const newAccountKey = formatAccountKey(generateAccountKey());
    setRecoveryKey(newRecoveryKey);
    setAccountKey(newAccountKey);
    setRecoveryKitCreatedAt(new Date().toISOString());
    setStep('recovery');
  };

  const copyRecoveryKit = async () => {
    const recovery = recoveryKey.trim();
    const account = accountKey.trim();
    if (!recovery || !account) {
      toast.error('Recovery kit keys are not available');
      return;
    }
    const createdDate = recoveryKitCreatedAt
      ? new Date(recoveryKitCreatedAt).toLocaleString()
      : new Date().toLocaleString();

    const copied = await copyTextToClipboardSecure(
      `Recovery Key: ${recovery}\nAccount Secret Key: ${account}\nCreated Date: ${createdDate}`,
    );
    if (copied) {
      toast.success('Recovery kit copied!');
      return;
    }

    toast.error('Copy failed. Please copy manually.');
  };

  const downloadRecoveryKey = () => {
    const safePassword = password.trim();
    if (!safePassword) {
      toast.error('Master passphrase missing. Re-enter passphrase and retry.');
      return;
    }
    const blob = buildRecoveryKitPdf({
      email,
      recoveryKey,
      accountKey,
      masterPassphrase: safePassword,
      createdAtIso: recoveryKitCreatedAt || new Date().toISOString(),
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zerokey-recovery-kit-${new Date().toISOString().slice(0, 10)}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Locked recovery kit PDF downloaded.');
  };

  const handleCompleteSignup = async () => {
    if (isLoading) return;
    if (!recoveryKeySaved) {
      toast.error('Please confirm you have saved your recovery key');
      return;
    }
    const normalizedAccountKey = normalizeAccountKeyInput(accountKey);
    const effectiveAccountKey = isValidNormalizedAccountKey(normalizedAccountKey)
      ? formatAccountKey(normalizedAccountKey)
      : '';
    if (!effectiveAccountKey) {
      toast.error('Valid Account Secret Key is required to continue.');
      return;
    }
    setIsLoading(true);
    let authSecret = '';
    let recoverySecret = '';
    let kdfMaterial;
    let authSalt = '';
    let deviceKeyRegistration: Awaited<ReturnType<typeof getDeviceKeyRegistrationPayload>> = null;
    try {
      const calibratedWrapProfile = await requestCalibratedWrapProfile();
      kdfMaterial = await withTimeout(
        createVaultBootstrap(password, recoveryKey, effectiveAccountKey, calibratedWrapProfile),
        SIGNUP_BOOTSTRAP_TIMEOUT_MS,
        'Vault bootstrap is taking too long. Please retry signup.'
      );
      authSalt = kdfMaterial.kdfSalt;
      [authSecret, recoverySecret, deviceKeyRegistration] = await Promise.all([
        withTimeout(
          deriveAuthSecret(password, authSalt, undefined, effectiveAccountKey),
          SIGNUP_CRYPTO_TIMEOUT_MS,
          'Auth secret derivation timed out. Please retry signup.'
        ),
        withTimeout(
          deriveRecoverySecret(recoveryKey, email),
          SIGNUP_CRYPTO_TIMEOUT_MS,
          'Recovery secret derivation timed out. Please retry signup.'
        ),
        withTimeout(
          getDeviceKeyRegistrationPayload(),
          DEVICE_KEY_TIMEOUT_MS,
          'Device key setup timed out. Please retry signup.'
        ),
      ]);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to initialize secure signup.';
      toast.error(message);
      setIsLoading(false);
      return;
    }

    try {
      await postAuthWithRetry(
        apiUrl('/api/auth/register'),
        {
          email,
          password: authSecret,
          authSalt,
          recoverySecret,
          kdfMaterial,
          ...(deviceKeyRegistration || {}),
        },
        {
          headers: {
            'x-device-id': getOrCreateDeviceId(),
          },
          timeout: SIGNUP_REGISTER_TIMEOUT_MS,
        },
        { directDevFallback: true }
      );
    } catch (err: unknown) {
      const backendError =
        axios.isAxiosError(err) && (err.response?.data as { error?: string })?.error;
      toast.error(backendError || 'Unable to create backend account');
      setIsLoading(false);
      return;
    }

    if (hadActiveSessionOnEntry) {
      saveAccountKeyForEmail(email, effectiveAccountKey);
      toast.success('Account created. Existing signed-in tab detected, so auto-login skipped to avoid tab/session mixing.');
      setIsLoading(false);
      navigate(loginLink, { replace: true });
      return;
    }

    try {
      const loginResponse = await postAuthWithRetry<SignupLoginResponse>(
        apiUrl('/api/auth/login'),
        {
          email,
          password: authSecret,
          ...(deviceKeyRegistration || {}),
        },
        {
          headers: {
            'x-device-id': getOrCreateDeviceId(),
          },
          withCredentials: true,
          timeout: SIGNUP_LOGIN_TIMEOUT_MS,
        },
        { directDevFallback: false }
      );
      storeAuthToken(null, false);
      const fingerprintPhrase = await deriveFingerprintPhraseFromAuthPayload(loginResponse.data || {});
      saveStoredUserProfile({ email, name, fingerprintPhrase });
      saveAccountKeyForEmail(email, effectiveAccountKey);
      const unlockOk = await withTimeout(
        setupVault(password, loginResponse.data.kdfMaterial, effectiveAccountKey),
        SIGNUP_VAULT_SETUP_TIMEOUT_MS,
        'Vault setup took too long. Please retry.'
      );
      if (!unlockOk) {
        toast.error('Unable to initialize vault key');
        return;
      }
      // Force an explicit unlock step so master passphrase always gates decryption access.
      lock({ clearQuickUnlock: true });
      toast.success('Account created. Use your master passphrase to unlock and decrypt your vault.');
      onLogin(false);
      navigate(returnTo, { replace: true });
    } catch (err: unknown) {
      const errorMessage =
        (axios.isAxiosError(err) && (err.response?.data as { error?: string })?.error) ||
        'Unable to complete backend login';
      toast.error(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  // Render Account Creation Step
  if (step === 'account') {
    return (
      <div className="min-h-screen bg-[#040914] text-white antialiased flex items-center justify-center p-4 lg:p-6">
        {/* Decorative background glows - global */}
        <div className="fixed inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-20 left-16 w-[360px] h-[360px] bg-cyan-500/10 rounded-full blur-3xl" />
          <div className="absolute bottom-20 right-16 w-[320px] h-[320px] bg-blue-500/10 rounded-full blur-3xl" />
        </div>

        <div className="relative z-10 w-full max-w-[1080px] grid lg:grid-cols-2 rounded-3xl overflow-hidden border border-white/10 bg-[#070e1d]/90 backdrop-blur-sm shadow-[0_30px_70px_-30px_rgba(8,145,178,0.35)]">

          {/* Left Panel — Premium Visual */}
          <AuthVisualPanel variant="signup" slides={SIGNUP_INFO_SLIDES} />

          {/* Right Panel — Form */}
          <section className="p-6 lg:p-8 xl:p-10 flex flex-col justify-center bg-[#060c19]">
            <div className="max-w-[400px] mx-auto w-full">
              <div className="mb-8">
                <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-cyan-300">
                  Step 1 of 3
                </div>
                <h2 className="mt-3 text-2xl font-bold tracking-tight text-white">Create account</h2>
                <p className="mt-2 text-slate-400 font-medium">Set up your ZeroKey account</p>
              </div>

              <form onSubmit={handleCreateAccount} className="space-y-5">
                <div>
                  <label className="block text-sm font-bold text-slate-300 mb-2.5">Full Name</label>
                  <div className="relative">
                    <User className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                    <Input
                      type="text"
                      placeholder="Your name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="h-11 pl-12 bg-[#0d1117]/80 border-white/10 rounded-xl text-white transition-colors focus:border-cyan-500 focus-visible:ring-cyan-500/30"
                    />
                  </div>
                </div>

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
                      placeholder="Create a unique master passphrase"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      autoComplete="new-password"
                      spellCheck={false}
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

                  {password && (
                    <div className="mt-4 space-y-3 rounded-xl border border-white/10 bg-[#0a1324]/70 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500 font-medium">Passphrase: {passphraseMeter.label}</span>
                        <span className="text-xs text-slate-500 font-medium">{Math.round(passphraseMeter.score)}%</span>
                      </div>
                      <Progress value={passphraseMeter.score} className={`h-1.5 ${passphraseMeter.color}`} />
                      <div className="grid grid-cols-2 gap-2">
                        {passphraseMeter.requirements?.map((req, i) => (
                          <div key={i} className={`flex items-center gap-2 text-xs ${req.met ? 'text-green-400' : 'text-slate-500'}`}>
                            {req.met ? <Check className="w-3 h-3" /> : <div className="w-3 h-3 rounded-full border border-slate-600" />}
                            {req.text}
                          </div>
                        ))}
                      </div>
                      <p className="text-[11px] leading-relaxed text-slate-500">
                        No forced symbol/uppercase rules. Use a long, unique phrase.
                      </p>
                      {passphrasePreviewPolicy.warnings.length > 0 && (
                        <p className="text-[11px] leading-relaxed text-amber-300">
                          {passphrasePreviewPolicy.warnings[0].message}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-bold text-slate-300 mb-2.5">Confirm Master Passphrase</label>
                  <div className="relative">
                    <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                    <Input
                      type={showConfirmPassword ? 'text' : 'password'}
                      placeholder="Confirm your master passphrase"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      autoComplete="new-password"
                      spellCheck={false}
                      className="h-11 pl-12 pr-12 bg-[#0d1117]/80 border-white/10 rounded-xl text-white transition-colors focus:border-cyan-500 focus-visible:ring-cyan-500/30"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition-colors"
                    >
                      {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                  {confirmPassword && password !== confirmPassword && (
                    <p className="text-xs text-red-500 mt-2 font-medium">Passwords do not match</p>
                  )}
                </div>

                <label className="flex items-start gap-3 p-4 rounded-xl bg-white/[0.04] border border-white/10 cursor-pointer hover:bg-white/[0.07] transition-colors">
                  <Checkbox
                    id="terms"
                    checked={agreeTerms}
                    onCheckedChange={(checked) => setAgreeTerms(checked === true)}
                    className="mt-0.5"
                  />
                  <span className="text-sm text-slate-400 leading-relaxed">
                    I agree to the{' '}
                    <Link to="/terms" className="text-cyan-400 hover:text-cyan-300 font-bold underline underline-offset-4">Terms</Link>{' '}
                    and{' '}
                    <Link to="/privacy" className="text-cyan-400 hover:text-cyan-300 font-bold underline underline-offset-4">Privacy</Link>.
                    I understand that ZeroKey cannot recover my master passphrase.
                  </span>
                </label>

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
                      Continue Setup
                      <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />
                    </>
                  )}
                </Button>
              </form>

              <p className="text-center mt-8 text-slate-500 font-medium">
                Already have an account?{' '}
                <Link to={loginLink} className="text-cyan-400 hover:text-cyan-300 font-bold">
                  Sign in
                </Link>
              </p>
            </div>
          </section>
        </div>
      </div>
    );
  }

  // Render Master Key Derivation Step
  if (step === 'master-key' && keyDerivationProgress < 100) {
    return (
      <LoadingState
        fullScreen
        className="bg-[#040914]"
        title="Generating Your Master Key"
        description="Running hardened Argon2id derivation for your vault."
        statusLabel="Argon2id derivation"
        phaseText="Hardening key material before vault bootstrap..."
        progress={keyDerivationProgress}
      />
    );
  }

  // Render Master Key Completion Step
  if (step === 'master-key') {
    return (
      <div className="min-h-screen bg-[#040914] text-white antialiased flex items-center justify-center p-4">
        <div className="fixed inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl" />
          <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl" />
        </div>

        <div className="relative z-10 w-full max-w-[420px]">
          <div className="text-center mb-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-cyan-300">
              Step 2 of 3
            </div>
            <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center mx-auto mb-4">
              <Fingerprint className="w-8 h-8 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-white mb-2">Generating Your Master Key</h1>
            <p className="text-slate-400">Deriving encryption key using Argon2id</p>
          </div>

          <div className="p-6 lg:p-8 rounded-3xl bg-[#070e1d]/90 border border-white/10 shadow-[0_30px_70px_-30px_rgba(8,145,178,0.35)]">
            <div className="space-y-6">
              <div className="flex justify-center mb-4 mt-2">
                <div className="relative">
                  <div className="absolute inset-0 rounded-2xl bg-emerald-500/20 animate-ping opacity-75" />
                  <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/30 flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.2)] backdrop-blur-md">
                    <Check className="w-8 h-8 text-emerald-400 drop-shadow-md animate-in zoom-in duration-500" strokeWidth={2.5} />
                  </div>
                </div>
              </div>
              <div className="text-center mt-2">
                <h3 className="text-xl font-bold text-white mb-2 tracking-tight">Master Key Generated!</h3>
                <p className="text-sm text-slate-400 mb-5 leading-relaxed">
                  Your unique encryption key provides zero-knowledge security. 
                  You will need your master passphrase to unlock and decrypt passwords locally.
                </p>
              </div>
              <div className="relative p-4 rounded-xl bg-[#030712] border border-white/5 shadow-inner overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-r from-cyan-500/5 to-blue-500/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
                <p className="text-[11px] font-bold uppercase tracking-widest text-slate-500 mb-2">Derived Key (SHA-256)</p>
                <code className="text-[12px] font-mono text-cyan-400/90 break-all tracking-wide">
                  {derivedKey.slice(0, 32)}<span className="text-slate-600 px-0.5">...</span>{derivedKey.slice(-16)}
                </code>
              </div>
              <div className="flex items-start gap-3 p-4 rounded-xl bg-gradient-to-r from-amber-500/10 to-orange-500/5 border border-amber-500/20 shadow-sm">
                <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0 drop-shadow-sm animate-pulse mt-0.5" />
                <div className="text-[13px] text-amber-100/90 leading-relaxed">
                  <strong className="text-amber-400 font-bold tracking-wide mr-1">CRITICAL:</strong> 
                  Your master passphrase cannot be recovered without a valid recovery kit. Next, we will generate your permanent keys.
                </div>
              </div>
              <Button
                onClick={handleMasterKeyComplete}
                className="w-full h-11 bg-gradient-to-r from-cyan-500 to-blue-500 text-slate-950 hover:from-cyan-400 hover:to-blue-400 font-bold text-base shadow-lg shadow-cyan-500/20 transition-all rounded-xl mt-2 group"
              >
                Proceed to Recovery Kit
                <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 transition-transform" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Render Recovery Key Step
  return (
      <div className="min-h-screen bg-[#040914] text-white antialiased flex items-center justify-center p-4">
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-cyan-500/10 rounded-full blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-[420px]">
        <div className="text-center mb-8 pt-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-cyan-300 mb-3">
            Step 3 of 3
          </div>
          <div className="relative w-16 h-16 rounded-2xl bg-gradient-to-br from-purple-500 to-pink-600 flex items-center justify-center mx-auto mb-5 shadow-[0_0_25px_rgba(168,85,247,0.3)] animate-in fade-in slide-in-from-bottom-4 duration-500">
             <div className="absolute inset-0 rounded-2xl bg-gradient-to-b from-white/20 to-transparent pointer-events-none" />
             <Key className="w-8 h-8 text-white drop-shadow-sm" strokeWidth={2.5} />
          </div>
          <h1 className="text-2xl font-bold text-white mb-2 tracking-tight drop-shadow-md">Save Your Recovery Kit</h1>
          <p className="text-slate-400 font-medium text-sm">Recovery Key and Account Secret Key are both required.</p>
        </div>

        <div className="p-6 lg:p-8 rounded-3xl bg-[#070e1d]/90 border border-white/10 shadow-[0_30px_70px_-30px_rgba(8,145,178,0.35)] space-y-6">
          <div className="p-6 rounded-xl bg-gradient-to-br from-purple-500/20 to-pink-500/20 border border-purple-500/30">
            <p className="text-sm text-purple-400 mb-2">Your Recovery Key</p>
            <code className="text-2xl font-mono text-white tracking-wider block text-center">
              {recoveryKey}
            </code>
          </div>

          <div className="p-6 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-500/20 border border-cyan-500/30">
            <p className="text-sm text-cyan-300 mb-2">Your Account Secret Key</p>
            <code className="text-2xl font-mono text-white tracking-wider block text-center">
              {accountKey}
            </code>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#0c172b]/70 px-4 py-3 text-xs text-slate-300">
            <span className="text-slate-400">Created Date:</span>{' '}
            {recoveryKitCreatedAt ? new Date(recoveryKitCreatedAt).toLocaleString() : new Date().toLocaleString()}
          </div>

          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1 border-white/10 bg-[#0c172b]/70 text-slate-200 hover:bg-[#13233f]"
              onClick={copyRecoveryKit}
            >
              <Copy className="w-4 h-4 mr-2" />
              Copy
            </Button>
            <Button
              variant="outline"
              className="flex-1 border-white/10 bg-[#0c172b]/70 text-slate-200 hover:bg-[#13233f]"
              onClick={downloadRecoveryKey}
            >
              <Download className="w-4 h-4 mr-2" />
              Download PDF
            </Button>
          </div>

          <div className="space-y-3">
            <div className="flex items-start gap-3 p-3 rounded-lg bg-red-500/10 border border-red-500/20">
              <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-slate-300">
                <strong className="text-red-400">Critical:</strong>
                <ul className="list-disc list-inside mt-1 space-y-1">
                  <li>Store this kit offline in a secure location</li>
                  <li>Login uses your master passphrase</li>
                  <li>Recovery uses your recovery key</li>
                  <li>Account Secret Key is required for unlock derivation</li>
                  <li>Never share this key with anyone</li>
                </ul>
              </div>
            </div>
          </div>

          <label className="flex items-start gap-3 p-3 rounded-lg bg-white/[0.04] border border-white/10 cursor-pointer hover:bg-white/[0.08] transition-colors">
            <Checkbox
              checked={recoveryKeySaved}
              onCheckedChange={(checked) => setRecoveryKeySaved(checked === true)}
              className="mt-0.5"
            />
            <span className="text-sm text-slate-300">
              I have securely saved my recovery kit
            </span>
          </label>

            <Button
              onClick={handleCompleteSignup}
              className="w-full h-11 bg-gradient-to-r from-cyan-500 to-blue-500 text-slate-950 hover:from-cyan-400 hover:to-blue-400 font-bold text-base rounded-xl shadow-lg shadow-cyan-500/15"
              disabled={isLoading}
            >
            {isLoading ? (
              <>
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                <span className="ml-2">Securing Vault...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 mr-2" />
                Complete Setup
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
