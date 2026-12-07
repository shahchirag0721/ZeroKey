import { useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import {
  Eye,
  EyeOff,
  Mail,
  Lock,
  User,
  ArrowRight,
  Check,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import SignupFinish from '@/components/auth/SignupFinish';
import { PassphraseReadiness } from '@/components/auth/EnrollmentVisuals';
import { toast } from 'sonner';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import {
  DEFAULT_WRAP_ARGON2_PROFILE,
  deriveAuthSecret,
  deriveRecoverySecret,
  generateRecoveryKey,
  matchesRegisteredVaultProfile,
  normalizeRecoveryKeyInput,
  prepareVaultBootstrap,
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
  MASTER_PASSWORD_POLICY_TIMEOUT_MS,
  MAX_MASTER_PASSPHRASE_LENGTH,
  MIN_MASTER_PASSPHRASE_LENGTH,
  MIN_MASTER_PASSPHRASE_ZXCVBN_SCORE,
} from '@/lib/security/masterPasswordPolicy';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import { getDeviceKeyRegistrationPayload } from '@/lib/deviceAssertion';
import { saveStoredUserProfile } from '@/lib/userProfile';
import { getAuthToken, storeAuthToken } from '@/lib/authToken';
import { apiUrl } from '@/lib/apiBase';
import { deriveFingerprintPhraseFromAuthPayload } from '@/lib/fingerprintProfile';
import { copyTextToClipboardSecure } from '@/lib/clipboardSecurity';
import { type AuthInfoSlide } from '@/components/AuthInfoCarousel';
import AuthVisualPanel, { AuthHeader, AuthProgress, AuthSetupSteps } from '@/components/AuthVisualPanel';
import { ZeroKeyMark } from '@/components/ui/ZeroKeyLoader';
import { sanitizeReturnTo, withReturnTo } from '@/lib/navigationReturnTo';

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
    title: 'A secure start, one step at a time.',
    description: 'Choose your master passphrase, prepare your vault, and save your recovery kit. We will guide you through each step.',
    bullets: [
      'Strong password policy with live strength signal',
      'Guided setup with clear recovery instructions',
      'Client-side bootstrap for vault key material',
    ],
  },
  {
    kicker: 'Encryption Model',
    title: 'Privacy starts on your device.',
    description: 'Your passwords and private vault content are encrypted before they are stored on our servers.',
    bullets: [
      'AES-GCM encrypted vault records',
      'Argon2id-based key derivation path',
      'No plaintext credentials stored on server',
    ],
  },
  {
    kicker: 'Recovery Readiness',
    title: 'Make a plan for the unexpected.',
    description: 'Save your recovery kit somewhere safe. It is your backup if you ever forget your master passphrase.',
    bullets: [
      'Unique recovery key generated once',
      'Encrypted download or manual backup available',
      'Controlled reset path with audit logs',
    ],
  },
];

const SIGNUP_REGISTER_TIMEOUT_MS = 45000;
const SIGNUP_LOGIN_TIMEOUT_MS = 45000;
const DEVICE_KEY_TIMEOUT_MS = 8000;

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

const buildRecoveryKitCopyText = (params: {
  email: string;
  recoveryKey: string;
  accountKey: string;
  createdDate: string;
}) => [
  'ZeroKey Recovery Kit',
  `Email: ${params.email || '(not set)'}`,
  `Recovery Key: ${params.recoveryKey}`,
  `Account Secret Key: ${params.accountKey}`,
  `Created Date: ${params.createdDate}`,
].join('\n');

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

async function prepareRegistration(password: string, recoveryKey: string, accountKey: string, email: string) {
  const profile = await requestCalibratedWrapProfile();
  // A wall-clock race does not cancel Argon2. Retrying would generate another
  // root while the first preparation still consumes CPU. Keep this one promise
  // pending through the bounded KDF work; network and device operations retain
  // their own deadlines.
  const { kdfMaterial, verifyCommittedRoot } = await prepareVaultBootstrap(password, recoveryKey, accountKey, profile);
  if (!matchesRegisteredVaultProfile(kdfMaterial, JSON.parse(JSON.stringify(kdfMaterial)))) {
    throw new Error('The vault profile could not be prepared for registration.');
  }
  const authSalt = kdfMaterial.kdfSalt;
  const [authSecret, recoverySecret, deviceKeyRegistration] = await Promise.all([
    deriveAuthSecret(password, authSalt, undefined, accountKey),
    deriveRecoverySecret(recoveryKey, email),
    withTimeout(getDeviceKeyRegistrationPayload(), DEVICE_KEY_TIMEOUT_MS, 'Device key setup timed out.'),
  ]);
  return { authSecret, authSalt, recoverySecret, kdfMaterial, deviceKeyRegistration, verifyCommittedRoot };
}

export default function SignupPage({ onLogin }: SignupPageProps) {
  const { rememberVaultCredentials } = useVaultKey();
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

  // Recovery key
  const [recoveryKey, setRecoveryKey] = useState('');
  const [accountKey, setAccountKey] = useState('');
  const [recoveryKitCreatedAt, setRecoveryKitCreatedAt] = useState('');
  const [recoveryKeySaved, setRecoveryKeySaved] = useState(false);
  const [recoveryFileVerified, setRecoveryFileVerified] = useState(false);
  const [savedAccountKey, setSavedAccountKey] = useState('');
  const [savedRecoveryKey, setSavedRecoveryKey] = useState('');
  const preparedRegistration = useRef<Promise<Awaited<ReturnType<typeof prepareRegistration>> | null> | null>(null);
  const registrationUncertain = useRef(false);
  const savedKeyMatches = isValidNormalizedAccountKey(savedAccountKey)
    && normalizeAccountKeyInput(savedAccountKey) === normalizeAccountKeyInput(accountKey);
  const savedRecoveryKeyMatches = Boolean(recoveryKey) && normalizeRecoveryKeyInput(savedRecoveryKey) === recoveryKey;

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
        MASTER_PASSWORD_POLICY_TIMEOUT_MS,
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
    setIsLoading(false);
    setIsSuccess(false);
    toast.success('Passphrase checks complete. Next, prepare your recovery kit.');
    setStep('master-key');
  };

  const handleMasterKeyComplete = () => {
    const newRecoveryKey = generateRecoveryKey();
    const newAccountKey = formatAccountKey(generateAccountKey());
    setRecoveryKey(newRecoveryKey);
    setAccountKey(newAccountKey);
    setSavedAccountKey('');
    setSavedRecoveryKey('');
    setRecoveryKeySaved(false);
    setRecoveryFileVerified(false);
    setRecoveryKitCreatedAt(new Date().toISOString());
    // Prepare encrypted material while the user saves their kit. Registration still waits for verification.
    preparedRegistration.current = prepareRegistration(password, newRecoveryKey, newAccountKey, email).catch(() => null);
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

    const copied = await copyTextToClipboardSecure(buildRecoveryKitCopyText({
      email,
      recoveryKey: recovery,
      accountKey: account,
      createdDate,
    }), { requireUserAction: false });
    if (copied) {
      toast.success('Recovery kit copied!');
      return;
    }

    toast.error('Clipboard unavailable. Write both keys down for offline storage.');
  };

  const handleCompleteSignup = async () => {
    if (isLoading) return;
    if (!recoveryFileVerified && (!recoveryKeySaved || !savedKeyMatches || !savedRecoveryKeyMatches)) {
      toast.error('Verify your encrypted Recovery Kit or enter both keys from your saved copy.');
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
    let registration: Awaited<ReturnType<typeof prepareRegistration>>;
    try {
      registration = await preparedRegistration.current
        ?? await prepareRegistration(password, recoveryKey, effectiveAccountKey, email);
      preparedRegistration.current = Promise.resolve(registration);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to initialize secure signup.';
      toast.error(message);
      setIsLoading(false);
      return;
    }

    const { authSecret, recoverySecret, kdfMaterial, authSalt, deviceKeyRegistration, verifyCommittedRoot } = registration;
    const verifyCommittedProfile = async (actual: unknown) => {
      if (!matchesRegisteredVaultProfile(kdfMaterial, actual)
        || !await verifyCommittedRoot(actual)) {
        throw new Error('The saved vault profile did not match the verified recovery kit.');
      }
    };
    const headers = { 'x-device-id': getOrCreateDeviceId() };
    let receipt: unknown;
    try {
      const response = await axios.post<{ kdfMaterial?: unknown }>(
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
          headers,
          timeout: SIGNUP_REGISTER_TIMEOUT_MS,
        }
      );
      receipt = response.data.kdfMaterial;
      registrationUncertain.current = true;
      await verifyCommittedProfile(receipt);
      registrationUncertain.current = false;
    } catch (err: unknown) {
      const httpError = axios.isAxiosError(err);
      const status = httpError ? err.response?.status : undefined;
      const uncertain = httpError && (!status || status >= 500);
      const canReconcile = httpError && !hadActiveSessionOnEntry && !getAuthToken()
        && (uncertain || (registrationUncertain.current && status === 400));
      registrationUncertain.current ||= uncertain;
      if (!canReconcile) {
        const message = httpError ? (err.response?.data as { error?: string })?.error : (err as Error)?.message;
        toast.error(message || 'Account setup could not be confirmed. Keep this recovery kit and retry from this page.');
        setIsLoading(false);
        return;
      }
    }

    if (hadActiveSessionOnEntry) {
      saveAccountKeyForEmail(email, effectiveAccountKey);
      toast.success('Account created. Existing signed-in tab detected, so auto-login skipped to avoid tab/session mixing.');
      setIsLoading(false);
      navigate(loginLink, { replace: true });
      return;
    }

    try {
      const loginResponse = await axios.post<SignupLoginResponse>(
        apiUrl('/api/auth/login'),
        {
          email,
          password: authSecret,
          ...(deviceKeyRegistration || {}),
        },
        {
          headers,
          withCredentials: true,
          timeout: SIGNUP_LOGIN_TIMEOUT_MS,
        }
      );
      if (registrationUncertain.current) {
        await verifyCommittedProfile(loginResponse.data.kdfMaterial);
        registrationUncertain.current = false;
      } else if (!matchesRegisteredVaultProfile(kdfMaterial, loginResponse.data.kdfMaterial)) {
        throw new Error('Sign-in returned a different vault profile. Account setup could not be confirmed.');
      }
      storeAuthToken(null, false);
      const fingerprintPhrase = await deriveFingerprintPhraseFromAuthPayload(loginResponse.data || {});
      saveStoredUserProfile({ email, name, fingerprintPhrase });
      saveAccountKeyForEmail(email, effectiveAccountKey);
      rememberVaultCredentials(loginResponse.data.kdfMaterial);
      toast.success('Account created. Use your master passphrase to unlock and decrypt your vault.');
      onLogin(false);
      navigate(returnTo, { replace: true });
    } catch (err: unknown) {
      const errorMessage =
        (axios.isAxiosError(err) && (err.response?.data as { error?: string })?.error) ||
        (err instanceof Error ? err.message : '') ||
        'Unable to complete backend login';
      toast.error(errorMessage);
      if (registrationUncertain.current) return;
      saveAccountKeyForEmail(email, effectiveAccountKey);
      navigate(loginLink, { replace: true });
    } finally {
      setIsLoading(false);
    }
  };

  // Presentation only; account, validation, recovery, and vault handlers stay above.
  if (step === 'account') {
    return (
      <main className="auth-screen auth-screen-signup">
        <AuthHeader actionHref={loginLink} actionLabel="Sign in" prompt="Already have an account?" />
        <div className="auth-layout">
          <AuthVisualPanel variant="signup" slides={SIGNUP_INFO_SLIDES} />
          <section className="auth-form-panel"><div className="auth-form-inner">
            <AuthSetupSteps currentStep={1} />
            <div className="auth-form-heading"><h1>Create your account.</h1><p>One private home for your digital life.</p></div>
            <form onSubmit={handleCreateAccount} className="auth-form" aria-label="Create your account" aria-busy={isLoading}>
              <div className="auth-signup-fields">
                <div><label htmlFor="signup-name" className="auth-label">Full name</label><div className="auth-field"><User /><Input id="signup-name" type="text" autoComplete="name" placeholder="Your name" value={name} onChange={e => setName(e.target.value)} className="auth-input-icon" required /></div></div>
                <div><label htmlFor="signup-email" className="auth-label">Email</label><div className="auth-field"><Mail /><Input id="signup-email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} className="auth-input-icon" required /></div></div>
                <div>
                  <label htmlFor="signup-password" className="auth-label">Master passphrase</label>
                  <div className="auth-field"><Lock /><Input id="signup-password" type={showPassword ? 'text' : 'password'} placeholder="A long, unique phrase" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" spellCheck={false} className="auth-input-icon auth-input-password" required aria-describedby="signup-passphrase-help" /><button type="button" onClick={() => setShowPassword(!showPassword)} className="auth-show-password" aria-label={showPassword ? 'Hide master passphrase' : 'Show master passphrase'}>{showPassword ? <EyeOff /> : <Eye />}</button></div>
                </div>
                <div>
                  <label htmlFor="signup-confirm" className="auth-label">Confirm passphrase</label>
                  <div className="auth-field"><Lock /><Input id="signup-confirm" type={showConfirmPassword ? 'text' : 'password'} placeholder="Repeat your passphrase" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} autoComplete="new-password" spellCheck={false} className="auth-input-icon auth-input-password" required aria-invalid={Boolean(confirmPassword && password !== confirmPassword)} aria-describedby={confirmPassword && password !== confirmPassword ? 'signup-mismatch' : undefined} /><button type="button" onClick={() => setShowConfirmPassword(!showConfirmPassword)} className="auth-show-password" aria-label={showConfirmPassword ? 'Hide confirmed passphrase' : 'Show confirmed passphrase'}>{showConfirmPassword ? <EyeOff /> : <Eye />}</button></div>
                  {confirmPassword && password !== confirmPassword && <p className="auth-error" id="signup-mismatch">Passphrases do not match.</p>}
                </div>
              </div>
              <p className="auth-help auth-passphrase-guidance" id="signup-passphrase-help">Use a unique {MIN_MASTER_PASSPHRASE_LENGTH}–{MAX_MASTER_PASSPHRASE_LENGTH} character phrase. No forced symbol or uppercase rules.</p>
              {password && <PassphraseReadiness score={passphraseMeter.score} label={passphraseMeter.label} requirements={passphraseMeter.requirements} warning={passphrasePreviewPolicy.warnings[0]?.message} />}
              <label className="auth-terms"><Checkbox id="terms" checked={agreeTerms} onCheckedChange={checked => setAgreeTerms(checked === true)} /><span>I agree to the <Link to="/terms" className="auth-link">Terms</Link> and <Link to="/privacy" className="auth-link">Privacy Policy</Link>. I understand that ZeroKey cannot recover my master passphrase.</span></label>
              <Button type="submit" className="auth-primary w-full" disabled={isLoading}>{isLoading && !isSuccess ? <><ZeroKeyMark />Checking your passphrase…</> : isSuccess ? <Check size={20} /> : <>Continue setup <ArrowRight size={17} /></>}</Button>
            </form>
            <p className="auth-form-footer">Already have an account? <Link to={loginLink} className="auth-link">Sign in</Link></p>
          </div></section>
        </div>
      </main>
    );
  }

  if (step === 'recovery' && isLoading) {
    return <AuthProgress title="Creating your ZeroKey vault" description="Preparing your encrypted vault and completing your account setup." />;
  }

  return <SignupFinish step={step === 'master-key' ? 2 : 3}
    recoveryKey={recoveryKey} accountKey={accountKey} createdAt={recoveryKitCreatedAt}
    masterPassphrase={password} fileVerified={recoveryFileVerified} onFileVerified={setRecoveryFileVerified}
    saved={recoveryKeySaved} busy={isLoading} onPrepare={handleMasterKeyComplete}
    savedAccountKey={savedAccountKey} savedKeyMatches={savedKeyMatches} onSavedAccountKey={setSavedAccountKey}
    savedRecoveryKey={savedRecoveryKey} savedRecoveryKeyMatches={savedRecoveryKeyMatches} onSavedRecoveryKey={setSavedRecoveryKey}
    onSaved={setRecoveryKeySaved} onCopy={() => void copyRecoveryKit()}
    onComplete={() => void handleCompleteSignup()}
  />;
}
