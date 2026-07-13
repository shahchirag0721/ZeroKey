import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { ArrowLeft, Eye, EyeOff, KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { useVaultKey } from '@/contexts/VaultKeyContext';
import { verifyLoginTwoFactor } from '@/lib/twoFactorApi';
import { getOrCreateDeviceId } from '@/lib/deviceId';
import { storeAuthToken } from '@/lib/authToken';
import { saveStoredUserProfile } from '@/lib/userProfile';
import { deriveFingerprintPhraseFromAuthPayload } from '@/lib/fingerprintProfile';
import { apiUrl } from '@/lib/apiBase';
import {
  formatAccountKey,
  isValidNormalizedAccountKey,
  normalizeAccountKeyInput,
  readAccountKeyForEmail,
  saveAccountKeyForEmail,
} from '@/lib/accountKey';
import {
  deriveAuthSecret,
  getDefaultAuthArgon2Profile,
} from '@/lib/vaultCrypto';
import { tryUpgradeKdfProfileAfterLogin } from '@/lib/kdfUpgrade';
import {
  clearPendingTwoFactorLogin,
  getPendingTwoFactorRemainingMs,
  readPendingTwoFactorLogin,
} from '@/lib/pendingTwoFactor';
import { withReturnTo } from '@/lib/navigationReturnTo';

interface LoginTwoFactorPageProps {
  onLogin: (rememberSession?: boolean) => void;
}

function maskEmail(email: string) {
  const safe = String(email || '').trim().toLowerCase();
  const [user, domain] = safe.split('@');
  if (!user || !domain) return safe;
  if (user.length <= 2) return `${user[0] || '*'}*@${domain}`;
  return `${user.slice(0, 2)}***@${domain}`;
}

export default function LoginTwoFactorPage({ onLogin }: LoginTwoFactorPageProps) {
  const navigate = useNavigate();
  const { unlock, lock } = useVaultKey();
  const pending = useMemo(() => readPendingTwoFactorLogin(), []);

  const [masterPassword, setMasterPassword] = useState('');
  const [accountKey, setAccountKey] = useState(
    pending?.accountKey || (pending?.email ? readAccountKeyForEmail(pending.email) : '')
  );
  const [showAccountKey, setShowAccountKey] = useState(false);
  const [showMasterPassword, setShowMasterPassword] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [challengeRemainingMs, setChallengeRemainingMs] = useState(() => getPendingTwoFactorRemainingMs(pending));

  const handleBackToLogin = useCallback(() => {
    const loginPath = pending?.returnTo ? withReturnTo('/login', pending.returnTo) : '/login';
    clearPendingTwoFactorLogin();
    navigate(loginPath, { replace: true });
  }, [navigate, pending?.returnTo]);

  useEffect(() => {
    if (!pending) return undefined;
    const updateRemaining = () => {
      setChallengeRemainingMs(getPendingTwoFactorRemainingMs(pending));
    };
    updateRemaining();
    const intervalId = window.setInterval(updateRemaining, 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    if (!Number.isFinite(challengeRemainingMs)) return;
    if (challengeRemainingMs > 0) return;
    toast.error('Login challenge expired. Please sign in again.');
    handleBackToLogin();
  }, [challengeRemainingMs, handleBackToLogin, pending]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pending?.challengeId) {
      toast.error('2FA session missing. Please sign in again.');
      handleBackToLogin();
      return;
    }
    if (!masterPassword.trim()) {
      toast.error('Master password required to unlock vault.');
      return;
    }
    if (getPendingTwoFactorRemainingMs(pending) <= 0) {
      toast.error('Login challenge expired. Please sign in again.');
      handleBackToLogin();
      return;
    }

    const safeCode = twoFactorCode.trim();
    const safeRecoveryCode = recoveryCode.trim().toUpperCase();
    if (!safeCode && !safeRecoveryCode) {
      toast.error('Enter an authenticator code or recovery code.');
      return;
    }

    setIsSubmitting(true);
    try {
      const deviceId = getOrCreateDeviceId();
      const data = await verifyLoginTwoFactor({
        challengeId: pending.challengeId,
        code: safeCode || undefined,
        recoveryCode: safeRecoveryCode || undefined,
        deviceId,
      });

      const normalizedAccountKey = normalizeAccountKeyInput(accountKey);
      const effectiveAccountKey = isValidNormalizedAccountKey(normalizedAccountKey)
        ? formatAccountKey(normalizedAccountKey)
        : '';
      if (pending.accountKeyRequired && !effectiveAccountKey) {
        throw new Error('Account Secret Key is required for this account.');
      }

      const unlockOk = await unlock(masterPassword, data.kdfMaterial, effectiveAccountKey || undefined);
      if (!unlockOk) {
        throw new Error('Master password mismatch. Vault unlock failed.');
      }

      void (async () => {
        try {
          const preloginRes = await axios.post(
            apiUrl('/api/auth/prelogin'),
            { email: pending.email },
            { timeout: 10000 }
          );
          const authSalt = String(preloginRes.data?.authSalt || '');
          if (!authSalt) return;
          const profile = {
            ...getDefaultAuthArgon2Profile(),
            memoryKib: Number(preloginRes.data?.argon2MemoryKib) || getDefaultAuthArgon2Profile().memoryKib,
            iterations: Number(preloginRes.data?.argon2Iterations) || getDefaultAuthArgon2Profile().iterations,
            parallelism: Number(preloginRes.data?.argon2Parallelism) || getDefaultAuthArgon2Profile().parallelism,
          };
          const currentAuthSecret = await deriveAuthSecret(
            masterPassword,
            authSalt,
            profile,
            effectiveAccountKey || undefined
          );
          await tryUpgradeKdfProfileAfterLogin({
            loginPayload: data,
            masterPassword,
            currentAuthSecret,
            accountKey: effectiveAccountKey || undefined,
          });
        } catch {
          // Silent best-effort upgrade path.
        }
      })();

      storeAuthToken(null, pending.rememberMe);
      const fingerprintPhrase = await deriveFingerprintPhraseFromAuthPayload(data || {});
      saveStoredUserProfile({
        email: pending.email,
        fingerprintPhrase,
      });
      if (effectiveAccountKey) {
        saveAccountKeyForEmail(pending.email, effectiveAccountKey);
      }
      clearPendingTwoFactorLogin();
      toast.success('2FA verified. Vault unlocked.');
      onLogin(pending.rememberMe);
      navigate(pending.returnTo || '/dashboard', { replace: true });
    } catch (error: unknown) {
      lock({ clearQuickUnlock: true });
      const message =
        (axios.isAxiosError(error) && (error.response?.data as { error?: string })?.error)
        || (error instanceof Error ? error.message : '2FA verification failed.');
      toast.error(message);
      const normalizedMessage = String(message || '').toLowerCase();
      if (
        normalizedMessage.includes('challenge expired')
        || normalizedMessage.includes('invalid login challenge')
        || normalizedMessage.includes('does not match this device')
        || normalizedMessage.includes('device mismatch')
        || normalizedMessage.includes('already used')
      ) {
        handleBackToLogin();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!pending) {
    return (
      <div className="min-h-screen bg-[#050a15] text-white flex items-center justify-center p-6">
        <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-[#0b1220]/90 p-8">
          <h1 className="text-2xl font-semibold tracking-tight">2FA Session Expired</h1>
          <p className="mt-3 text-sm text-slate-400">
            Login challenge is missing. Please start the login flow again.
          </p>
          <div className="mt-7">
            <Button
              type="button"
              onClick={handleBackToLogin}
              className="h-10 rounded-xl bg-emerald-400 text-slate-950 hover:bg-emerald-300"
            >
              Back To Login
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const challengeSecondsLeft = Math.ceil(challengeRemainingMs / 1000);
  const challengeMinutes = Math.max(0, Math.floor(challengeSecondsLeft / 60));
  const challengeSeconds = Math.max(0, challengeSecondsLeft % 60);

  return (
    <div className="min-h-screen relative overflow-hidden bg-[#050a15] text-white">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-20 -left-20 w-[360px] h-[360px] rounded-full bg-emerald-400/10 blur-3xl" />
        <div className="absolute bottom-0 right-0 w-[420px] h-[420px] rounded-full bg-amber-400/10 blur-3xl" />
        <div className="absolute inset-0 opacity-30" style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.2) 1px, transparent 0)',
          backgroundSize: '26px 26px',
        }} />
      </div>

      <div className="relative z-10 mx-auto max-w-5xl px-4 py-10 md:py-16">
        <div className="mb-8">
          <Link
            to="/login"
            onClick={handleBackToLogin}
            className="inline-flex items-center gap-2 text-sm text-slate-300 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to login
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-6">
          <section className="rounded-3xl border border-white/10 bg-[#0b1220]/85 p-7 md:p-9">
            <div className="inline-flex items-center gap-3 mb-6">
              <div className="w-11 h-11 rounded-2xl bg-emerald-400/10 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs uppercase tracking-[0.22em] text-emerald-300/90 font-semibold">Step 2 Of 2</p>
                <h1 className="text-[30px] leading-[1.1] font-semibold tracking-tight text-white">Two-Factor Check</h1>
              </div>
            </div>

            <p className="text-slate-300 text-sm">
              Account: <span className="font-semibold text-white">{maskEmail(pending.email)}</span>
            </p>
            <p className="mt-2 text-sm text-slate-400">
              Enter your authenticator 6-digit code. If your phone is unavailable, use a recovery code.
            </p>
            {Number.isFinite(challengeRemainingMs) && challengeRemainingMs !== Number.POSITIVE_INFINITY ? (
              <p className="mt-2 text-xs text-amber-300/90">
                Challenge expires in {challengeMinutes}:{String(challengeSeconds).padStart(2, '0')}
              </p>
            ) : null}

            <form onSubmit={handleSubmit} className="mt-7 space-y-4">
              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-semibold">
                  Master Password
                </label>
                <div className="relative">
                  <Input
                    type={showMasterPassword ? 'text' : 'password'}
                    value={masterPassword}
                    onChange={(event) => setMasterPassword(event.target.value)}
                    placeholder="Re-enter master password"
                    className="h-12 rounded-xl border-white/10 bg-slate-950/70 pr-10 focus:border-emerald-400/60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowMasterPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                    aria-label={showMasterPassword ? 'Hide master password' : 'Show master password'}
                  >
                    {showMasterPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-semibold">
                  Account Secret Key {pending.accountKeyRequired ? '*' : '(optional)'}
                </label>
                <div className="relative">
                  <Input
                    type={showAccountKey ? 'text' : 'password'}
                    value={accountKey}
                    onChange={(event) => setAccountKey(event.target.value.toUpperCase())}
                    placeholder="AK-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX"
                    className="h-12 rounded-xl border-white/10 bg-slate-950/70 pr-10 focus:border-emerald-400/60 tracking-[0.12em]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAccountKey((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                    aria-label={showAccountKey ? 'Hide account key' : 'Show account key'}
                  >
                    {showAccountKey ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-semibold">
                  Authenticator Code
                </label>
                <Input
                  type="text"
                  value={twoFactorCode}
                  onChange={(event) => setTwoFactorCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  inputMode="numeric"
                  className="h-12 rounded-xl border-white/10 bg-slate-950/70 text-center text-[24px] tracking-[0.38em] font-semibold focus:border-emerald-400/60"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <Checkbox
                  id="two-factor-use-recovery"
                  checked={useRecoveryCode}
                  onCheckedChange={(checked) => setUseRecoveryCode(checked === true)}
                />
                <label htmlFor="two-factor-use-recovery" className="text-sm text-slate-300 cursor-pointer">
                  Use recovery code instead
                </label>
              </div>

              {useRecoveryCode && (
                <div className="space-y-2">
                  <label className="text-xs uppercase tracking-[0.18em] text-slate-400 font-semibold">
                    Recovery Code
                  </label>
                  <Input
                    type="text"
                    value={recoveryCode}
                    onChange={(event) => setRecoveryCode(event.target.value.toUpperCase())}
                    placeholder="ABCD-EFGH"
                    className="h-12 rounded-xl border-white/10 bg-slate-950/70 uppercase tracking-[0.15em] focus:border-emerald-400/60"
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-2">
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="h-11 px-7 rounded-xl bg-emerald-400 text-slate-950 hover:bg-emerald-300 font-semibold"
                >
                  {isSubmitting ? 'Verifying...' : 'Verify & Continue'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBackToLogin}
                  disabled={isSubmitting}
                  className="h-11 px-7 rounded-xl border-white/15 text-slate-200 hover:bg-white/5"
                >
                  Cancel
                </Button>
              </div>
            </form>
          </section>

          <aside className="rounded-3xl border border-white/10 bg-[#111827]/85 p-7 md:p-8">
            <div className="w-11 h-11 rounded-2xl bg-amber-400/10 border border-amber-300/30 flex items-center justify-center text-amber-200 mb-5">
              <Smartphone className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-semibold tracking-tight">Why This Step?</h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Even if your master password is correct, 2FA blocks attackers. If your password is leaked,
              login still cannot complete without authenticator access.
            </p>
            <div className="mt-6 rounded-2xl border border-amber-300/20 bg-amber-300/5 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-amber-200/80 font-semibold">Recovery Tip</p>
              <p className="mt-2 text-sm text-slate-300">
                Keep recovery codes saved offline. Each recovery code can be used only once.
              </p>
            </div>
            <div className="mt-6 rounded-2xl border border-emerald-300/20 bg-emerald-300/5 p-4">
              <div className="flex items-center gap-2 text-emerald-200">
                <KeyRound className="w-4 h-4" />
                <span className="text-sm font-semibold">Session Bound Challenge</span>
              </div>
              <p className="mt-2 text-sm text-slate-300">
                This challenge is linked to the current login session. If it times out, you must restart login.
              </p>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
