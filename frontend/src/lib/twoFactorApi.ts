import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { getDeviceKeyRegistrationPayload } from '@/lib/deviceAssertion';
import { requestStepUpChallenge, verifyStepUpChallenge } from '@/lib/stepUpApi';

export type TwoFactorStatus = {
  enabled: boolean;
  method: 'authenticator' | null;
  enabledAt: string | null;
  setupPending: boolean;
  recoveryCodesRemaining: number;
};

export type TwoFactorSetupResponse = TwoFactorStatus & {
  secret: string;
  otpauthUri: string;
  qrImageUrl: string;
  issuer: string;
  accountName: string;
  expiresAt: string;
  periodSeconds: number;
  digits: number;
};

export type TwoFactorEnableResponse = TwoFactorStatus & {
  recoveryCodes: string[];
};

type TwoFactorVerifyPayload = {
  code?: string;
  recoveryCode?: string;
};

const DEFAULT_TWO_FACTOR_STATUS: TwoFactorStatus = {
  enabled: false,
  method: null,
  enabledAt: null,
  setupPending: false,
  recoveryCodesRemaining: 0,
};

const LOGIN_VERIFY_TIMEOUT_MS = 30000;

function getAuthConfig() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    };
}

function normalizeStatus(raw: unknown): TwoFactorStatus {
  const value = (raw && typeof raw === 'object') ? (raw as Record<string, unknown>) : {};
  return {
    enabled: Boolean(value.enabled),
    method: value.method === 'authenticator' ? 'authenticator' : null,
    enabledAt: typeof value.enabledAt === 'string' ? value.enabledAt : null,
    setupPending: Boolean(value.setupPending),
    recoveryCodesRemaining: Number(value.recoveryCodesRemaining) || 0,
  };
}

export async function fetchTwoFactorStatus(): Promise<TwoFactorStatus> {
  const config = getAuthConfig();
  if (!config) return DEFAULT_TWO_FACTOR_STATUS;
  const res = await axios.get(apiUrl('/api/auth/2fa/status'), config);
  return normalizeStatus(res.data);
}

export async function startTwoFactorSetup(
  accountName?: string,
  forceRegenerate = false
): Promise<TwoFactorSetupResponse> {
  const config = getAuthConfig();
  if (!config) {
    throw new Error('Session expired. Please login again.');
  }
  const res = await axios.post(
    apiUrl('/api/auth/2fa/setup'),
    {
      accountName: accountName || undefined,
      forceRegenerate: forceRegenerate || undefined,
    },
    config
  );
  const status = normalizeStatus(res.data);
  return {
    ...status,
    secret: String(res.data?.secret || ''),
    otpauthUri: String(res.data?.otpauthUri || ''),
    qrImageUrl: String(res.data?.qrImageUrl || ''),
    issuer: String(res.data?.issuer || 'ZeroKey'),
    accountName: String(res.data?.accountName || ''),
    expiresAt: String(res.data?.expiresAt || ''),
    periodSeconds: Number(res.data?.periodSeconds) || 30,
    digits: Number(res.data?.digits) || 6,
  };
}

export async function enableTwoFactor(code: string): Promise<TwoFactorEnableResponse> {
  const config = getAuthConfig();
  if (!config) {
    throw new Error('Session expired. Please login again.');
  }
  const res = await axios.post(apiUrl('/api/auth/2fa/enable'), { code }, config);
  const status = normalizeStatus(res.data);
  return {
    ...status,
    recoveryCodes: Array.isArray(res.data?.recoveryCodes)
      ? res.data.recoveryCodes.map((entry: unknown) => String(entry || ''))
      : [],
  };
}

async function completeTwoFactorChange(
  action: 'two_factor_disable' | 'two_factor_regenerate_codes',
  payload: TwoFactorVerifyPayload,
) {
  const challenge = await requestStepUpChallenge(action);
  if (challenge.action !== action) throw new Error('Unexpected 2FA settings challenge.');

  const result = await verifyStepUpChallenge({
    challengeId: challenge.challengeId,
    ...(payload.recoveryCode ? { recoveryCode: payload.recoveryCode } : { code: payload.code }),
  });
  if (result?.verified !== true || result.action !== action || result.enabled !== (action !== 'two_factor_disable')) {
    throw new Error('Unable to confirm the 2FA change. Refresh your 2FA status before trying again.');
  }
  return result;
}

export async function disableTwoFactor(payload: TwoFactorVerifyPayload): Promise<TwoFactorStatus> {
  try {
    return normalizeStatus(await completeTwoFactorChange('two_factor_disable', payload));
  } catch (error) {
    if (axios.isAxiosError(error) && (!error.response || error.response.status === 409 || error.response.status >= 500)) {
      // Verify the committed state instead of resubmitting a potentially consumed code.
      const status = await fetchTwoFactorStatus().catch(() => null);
      if (status && getAuthConfig() && !status.enabled) return status;
    }
    throw error;
  }
}

export async function regenerateTwoFactorRecoveryCodes(
  payload: TwoFactorVerifyPayload
): Promise<TwoFactorEnableResponse> {
  const result = await completeTwoFactorChange('two_factor_regenerate_codes', payload);
  const status = normalizeStatus(result);
  return {
    ...status,
    recoveryCodes: Array.isArray(result.recoveryCodes)
      ? result.recoveryCodes.map((entry: unknown) => String(entry || ''))
      : [],
  };
}

export async function verifyLoginTwoFactor(params: {
  challengeId: string;
  code?: string;
  recoveryCode?: string;
  deviceId?: string;
}) {
  const headers: Record<string, string> = {};
  if (params.deviceId) {
    headers['x-device-id'] = params.deviceId;
  }
  const deviceKeyRegistration = await getDeviceKeyRegistrationPayload();
  // The challenge and factor are consumed on success, so a lost response must not trigger an automatic re-submit.
  const response = await axios.post(apiUrl('/api/auth/login/2fa-verify'), {
    challengeId: params.challengeId,
    code: params.code,
    recoveryCode: params.recoveryCode,
    ...(deviceKeyRegistration || {}),
  }, { headers, timeout: LOGIN_VERIFY_TIMEOUT_MS });
  return response.data;
}


