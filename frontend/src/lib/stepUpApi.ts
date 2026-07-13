import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';

export type StepUpMethod = 'totp' | 'recovery_code' | 'passkey';

export type StepUpChallenge = {
  challengeId: string;
  action: string;
  expiresAt: string;
  methods: StepUpMethod[];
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
    if (method === 'totp' || method === 'recovery_code' || method === 'passkey') {
      methods.push(method);
    }
  });
  return methods;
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
  if (!challengeId || !resolvedAction || !expiresAt || methods.length === 0) {
    throw new Error('Invalid step-up challenge response.');
  }

  return {
    challengeId,
    action: resolvedAction,
    expiresAt,
    methods,
  };
}

export async function verifyStepUpChallenge(params: {
  challengeId: string;
  code?: string;
  recoveryCode?: string;
}) {
  const response = await axios.post(
    apiUrl('/api/auth/step-up/verify'),
    {
      challengeId: String(params.challengeId || '').trim(),
      code: params.code || undefined,
      recoveryCode: params.recoveryCode || undefined,
    },
    getAuthConfigOrThrow(),
  );
  return response.data;
}
