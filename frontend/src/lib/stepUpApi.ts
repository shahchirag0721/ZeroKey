import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { captureAuthCooldown } from '@/lib/authCooldownStore';
import { readStoredUserProfile } from '@/lib/userProfile';
import { readAccountKeyForEmail, isValidNormalizedAccountKey } from '@/lib/accountKey';
import { deriveAuthSecret, DUAL_SECRET_KDF_ALGORITHM, type Argon2Profile } from '@/lib/vaultCrypto';

export type StepUpMethod = 'totp' | 'recovery_code' | 'passkey' | 'password';
export type StepUpPasswordCredentials = { masterPassphrase: string; accountKey?: string };
type PasswordProfile = Argon2Profile & { authSalt: string; kdfAlgorithm: string };

export type StepUpChallenge = {
  challengeId: string;
  action: string;
  expiresAt: string;
  methods: StepUpMethod[];
  passwordProfile?: PasswordProfile;
};

function getAuthConfigOrThrow() {
  const token = getAuthToken();
  if (!token) {
    throw new Error('Session expired. Please login again.');
  }
  return {
    timeout: 15000,
  };
}

function normalizeMethods(value: unknown): StepUpMethod[] {
  if (!Array.isArray(value)) return [];
  const methods: StepUpMethod[] = [];
  value.forEach((entry) => {
    const method = String(entry || '').trim().toLowerCase();
    if (method === 'totp' || method === 'recovery_code' || method === 'passkey' || method === 'password') {
      methods.push(method);
    }
  });
  return methods;
}

function parsePasswordProfile(value: unknown): PasswordProfile | undefined {
  if (!value || typeof value !== 'object') return;
  const profile = value as Record<string, unknown>;
  const { authSalt, kdfAlgorithm, memoryKib, iterations, parallelism } = profile;
  if (typeof authSalt !== 'string' || !authSalt || typeof kdfAlgorithm !== 'string'
    || typeof memoryKib !== 'number' || !Number.isSafeInteger(memoryKib) || memoryKib < 1 || memoryKib > 256 * 1024
    || typeof iterations !== 'number' || !Number.isSafeInteger(iterations) || iterations < 1 || iterations > 6
    || typeof parallelism !== 'number' || !Number.isSafeInteger(parallelism) || parallelism < 1 || parallelism > 4) return;
  return { authSalt, kdfAlgorithm, memoryKib, iterations, parallelism };
}

export async function requestStepUpChallenge(action: string): Promise<StepUpChallenge> {
  const response = await axios.post(
    apiUrl('/api/auth/step-up/challenge'),
    { action: String(action || '').trim() },
    getAuthConfigOrThrow(),
  );

  const challengeId = String(response.data?.challengeId || '').trim();
  const resolvedAction = String(response.data?.action || '').trim();
  const expiresAt = String(response.data?.expiresAt || '').trim();
  const methods = normalizeMethods(response.data?.methods);
  const passwordProfile = parsePasswordProfile(response.data?.passwordProfile);
  if (!challengeId || !resolvedAction || !expiresAt || methods.length === 0
    || (methods.includes('password') && !passwordProfile)) {
    throw new Error('Invalid step-up challenge response.');
  }

  return {
    challengeId,
    action: resolvedAction,
    expiresAt,
    methods,
    passwordProfile,
  };
}

export async function verifyStepUpChallenge(params: {
  challengeId: string;
  code?: string;
  recoveryCode?: string;
  password?: { challenge: StepUpChallenge; credentials: StepUpPasswordCredentials };
}) {
  const account = readStoredUserProfile().email;
  let authSecret: string | undefined;
  if (params.password) {
    const { challenge, credentials } = params.password;
    const profile = challenge.passwordProfile;
    if (challenge.challengeId !== params.challengeId || !challenge.methods.includes('password') || !profile) {
      throw new Error('Password verification is unavailable for this challenge.');
    }
    const requiresAccountKey = profile.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM;
    const accountKey = requiresAccountKey ? (credentials.accountKey || readAccountKeyForEmail(account)) : undefined;
    if (requiresAccountKey && (!accountKey || !isValidNormalizedAccountKey(accountKey))) {
      throw new Error('Enter your Account Secret Key to continue.');
    }
    authSecret = await deriveAuthSecret(credentials.masterPassphrase, profile.authSalt, profile, accountKey);
  }
  try {
    const response = await axios.post(
      apiUrl('/api/auth/step-up/verify'),
      {
        challengeId: String(params.challengeId || '').trim(),
        code: params.code || undefined,
        recoveryCode: params.recoveryCode || undefined,
        authSecret,
      },
      getAuthConfigOrThrow(),
    );
    return response.data;
  } catch (error) {
    captureAuthCooldown(params.password ? 'password' : 'otp-account', account, error);
    throw error;
  }
}
