import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';
import { getDeviceKeyRegistrationPayload } from '@/lib/deviceAssertion';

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

const LOGIN_VERIFY_RETRY_DELAYS_MS: number[] = [250];
const LOGIN_VERIFY_TIMEOUT_MS = 30000;

function isTransientAuthNetworkError(error: unknown) {
  const payload = error as { code?: string; response?: unknown; message?: string };
  if (payload?.response) return false;
  const code = String(payload?.code || '').toUpperCase();
  if (code === 'ERR_NETWORK' || code === 'ECONNABORTED') return true;
  const message = String(payload?.message || '').toLowerCase();
  return message.includes('network') || message.includes('timeout');
}

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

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

export async function disableTwoFactor(payload: TwoFactorVerifyPayload): Promise<TwoFactorStatus> {
  const config = getAuthConfig();
  if (!config) {
    throw new Error('Session expired. Please login again.');
  }
  const res = await axios.post(apiUrl('/api/auth/2fa/disable'), payload, config);
  return normalizeStatus(res.data);
}

export async function regenerateTwoFactorRecoveryCodes(
  payload: TwoFactorVerifyPayload
): Promise<TwoFactorEnableResponse> {
  const config = getAuthConfig();
  if (!config) {
    throw new Error('Session expired. Please login again.');
  }
  const res = await axios.post(apiUrl('/api/auth/2fa/recovery/regenerate'), payload, config);
  const status = normalizeStatus(res.data);
  return {
    ...status,
    recoveryCodes: Array.isArray(res.data?.recoveryCodes)
      ? res.data.recoveryCodes.map((entry: unknown) => String(entry || ''))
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
  const baseUrl = apiUrl('/api/auth/login/2fa-verify');
  const candidateUrls = (() => {
    const urls = new Set<string>();
    const safeBase = String(baseUrl || '').trim();
    if (safeBase) urls.add(safeBase);
    if (import.meta.env.DEV && safeBase.startsWith('/')) {
      urls.add(`http://localhost:5000${safeBase}`);
      urls.add(`http://127.0.0.1:5000${safeBase}`);
    }
    return Array.from(urls);
  })();
  let attempt = 0;
  let lastNetworkError: unknown = null;
  while (true) {
    for (const candidateUrl of candidateUrls) {
      try {
        const res = await axios.post(
          candidateUrl,
          {
            challengeId: params.challengeId,
            code: params.code,
            recoveryCode: params.recoveryCode,
            ...(deviceKeyRegistration || {}),
          },
          { headers, timeout: LOGIN_VERIFY_TIMEOUT_MS }
        );
        return res.data;
      } catch (error: unknown) {
        if (!isTransientAuthNetworkError(error)) {
          throw error;
        }
        lastNetworkError = error;
      }
    }
    const retryDelay = LOGIN_VERIFY_RETRY_DELAYS_MS[attempt];
    if (retryDelay === undefined) {
      throw (lastNetworkError || new Error('Unable to connect to backend.'));
    }
    attempt += 1;
    await sleep(retryDelay);
  }
}


