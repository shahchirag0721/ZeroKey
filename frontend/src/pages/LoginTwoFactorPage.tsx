import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthHeader } from '@/components/AuthVisualPanel';
import LoginVerificationPanel from '@/components/auth/LoginVerificationPanel';
import { useAuthCooldown } from '@/hooks/useAuthCooldown';
import axios from 'axios';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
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
  isValidVaultKdfMaterial,
  resolveSafeAuthArgon2Profile,
} from '@/lib/vaultCrypto';
import {
  clearPendingTwoFactorLogin,
  getPendingTwoFactorRemainingMs,
  readPendingTwoFactorLogin,
  readPendingTwoFactorProof,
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
  const otpCooldown = useAuthCooldown('otp-account', pending?.email);
  const vaultCooldown = useAuthCooldown('local-vault', pending?.email);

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
    if (!pending || isSubmitting) return;
    if (!Number.isFinite(challengeRemainingMs)) return;
    if (challengeRemainingMs > 0) return;
    toast.error('Login challenge expired. Please sign in again.');
    handleBackToLogin();
  }, [challengeRemainingMs, handleBackToLogin, isSubmitting, pending]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting || otpCooldown.isBlocked() || vaultCooldown.isBlocked()) return;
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

    const safeCode = useRecoveryCode ? '' : twoFactorCode.trim();
    const safeRecoveryCode = useRecoveryCode ? recoveryCode.trim().toUpperCase() : '';
    if (!useRecoveryCode && !/^\d{6}$/.test(safeCode)) {
      toast.error('Enter the six-digit code from your authenticator.');
      return;
    }
    if (pending.accountKeyRequired && !isValidNormalizedAccountKey(accountKey)) {
      toast.error('Enter your Account Secret Key before verifying this sign-in.');
      return;
    }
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
      const effectiveAccountKey = pending.accountKeyRequired && isValidNormalizedAccountKey(normalizedAccountKey)
        ? formatAccountKey(normalizedAccountKey)
        : '';
      if (pending.accountKeyRequired && !effectiveAccountKey) {
        throw new Error('Account Secret Key is required for this account.');
      }

      if (!isValidVaultKdfMaterial(data.kdfMaterial)) {
        throw new Error('The vault profile is unsupported or incomplete. A compatible client and vault profile are required.');
      }
      const unlockOk = await unlock(masterPassword, data.kdfMaterial, effectiveAccountKey || undefined, pending.email);
      if (!unlockOk) {
        throw new Error('Master password mismatch. Vault unlock failed.');
      }

      storeAuthToken(null, pending.rememberMe);
      if (data.verifierUpgradeRequired) {
        try {
          let currentAuthSecret = readPendingTwoFactorProof(pending.challengeId);
          if (!currentAuthSecret) {
            const { data: profile } = await axios.post(apiUrl('/api/auth/prelogin'), { email: pending.email }, { timeout: 10000 });
            if (typeof profile?.authSalt !== 'string' || !profile.authSalt) throw new Error('Sign-in proof is unavailable.');
            currentAuthSecret = await deriveAuthSecret(
              masterPassword, profile.authSalt, resolveSafeAuthArgon2Profile(profile), effectiveAccountKey || undefined
            );
          }
          const upgrade = await axios.post(apiUrl('/api/auth/verifier/upgrade'), { authSecret: currentAuthSecret }, { timeout: 15000 });
          if (upgrade.data?.current !== true && upgrade.data?.upgraded !== true) throw new Error('Sign-in protection was not updated.');
        } catch {
          toast.warning('Vault unlocked. The sign-in security update is pending. It will retry on your next sign-in.');
        }
      }

      const fingerprintPhrase = await deriveFingerprintPhraseFromAuthPayload(data || {});
      saveStoredUserProfile({
        email: pending.email,
        fingerprintPhrase,
      });
      if (effectiveAccountKey) {
        saveAccountKeyForEmail(pending.email, effectiveAccountKey);
      }
      clearPendingTwoFactorLogin();
      onLogin(pending.rememberMe);
      navigate(pending.returnTo || '/dashboard', { replace: true });
      window.setTimeout(() => {
        toast.success('2FA verified. Vault unlocked.');
      }, 0);
    } catch (error: unknown) {
      otpCooldown.capture(error);
      lock({ clearQuickUnlock: true });
      const factorError = axios.isAxiosError(error) ? error.response?.data as { code?: string; error?: string } | undefined : undefined;
      if (factorError?.code === 'TOTP_ALREADY_USED' || factorError?.code === 'TWO_FACTOR_CODE_INVALID') {
        if (useRecoveryCode) setRecoveryCode('');
        else setTwoFactorCode('');
      }
      const message =
        factorError?.error
        || (error instanceof Error ? error.message : '2FA verification failed.');
      toast.error(message);
      const normalizedMessage = String(message || '').toLowerCase();
      if (
        normalizedMessage.includes('challenge expired')
        || normalizedMessage.includes('invalid login challenge')
        || normalizedMessage.includes('does not match this device')
        || normalizedMessage.includes('device mismatch')
        || (factorError?.code !== 'TOTP_ALREADY_USED' && normalizedMessage.includes('already used'))
      ) {
        handleBackToLogin();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!pending) {
    return <main className="auth-screen"><AuthHeader actionHref="/" actionLabel="Back to ZeroKey" prompt="" /><div className="auth-step-wrap"><section className="auth-step-card"><h1>Let’s start again.</h1><p>This sign-in challenge is missing or has expired. Return to sign in for a new challenge.</p><Button type="button" onClick={handleBackToLogin} className="auth-primary mt-6">Back to sign in <ArrowLeft size={17} /></Button></section></div></main>;
  }

  const durationMs = Date.parse(pending.expiresAt) - pending.createdAt;
  return <LoginVerificationPanel maskedEmail={maskEmail(pending.email)}
    remainingMs={challengeRemainingMs} durationMs={durationMs} busy={isSubmitting}
    cooldownSeconds={Math.max(otpCooldown.seconds, vaultCooldown.seconds)}
    masterPassword={masterPassword} accountKey={accountKey} accountKeyRequired={pending.accountKeyRequired}
    authCode={twoFactorCode} recoveryCode={recoveryCode} useRecoveryCode={useRecoveryCode}
    showMasterPassword={showMasterPassword} showAccountKey={showAccountKey}
    onMasterPassword={setMasterPassword} onAccountKey={setAccountKey}
    onAuthCode={setTwoFactorCode} onRecoveryCode={setRecoveryCode} onMode={setUseRecoveryCode}
    onShowMaster={() => setShowMasterPassword(value => !value)}
    onShowKey={() => setShowAccountKey(value => !value)}
    onBack={handleBackToLogin} onSubmit={handleSubmit}
  />;
}
