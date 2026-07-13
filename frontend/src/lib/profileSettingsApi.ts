import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';

export type AccountDeletionStatus = {
  pending: boolean;
  requestedAt: string | null;
  scheduledFor: string | null;
  waitDays: number;
  confirmText: string;
};

export type ProfileServerSnapshot = {
  email: string;
  emailEditable: boolean;
  createdAt: string | null;
};

function authHeaders() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    };
}

function normalizeAccountDeletionStatus(raw: unknown): AccountDeletionStatus {
  if (!raw || typeof raw !== 'object') {
    return {
      pending: false,
      requestedAt: null,
      scheduledFor: null,
      waitDays: 7,
      confirmText: 'DELETE MY ACCOUNT',
    };
  }
  const payload = raw as Record<string, unknown>;
  return {
    pending: Boolean(payload.pending),
    requestedAt: typeof payload.requestedAt === 'string' ? payload.requestedAt : null,
    scheduledFor: typeof payload.scheduledFor === 'string' ? payload.scheduledFor : null,
    waitDays: Number(payload.waitDays) > 0 ? Number(payload.waitDays) : 7,
    confirmText: typeof payload.confirmText === 'string' && payload.confirmText.trim()
      ? payload.confirmText.trim().toUpperCase()
      : 'DELETE MY ACCOUNT',
  };
}

function normalizeProfile(raw: unknown): ProfileServerSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const payload = raw as Record<string, unknown>;
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email) return null;
  return {
    email,
    emailEditable: Boolean(payload.emailEditable),
    createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : null,
  };
}

export async function fetchProfileServerSnapshot(): Promise<ProfileServerSnapshot | null> {
  const config = authHeaders();
  if (!config) return null;
  const res = await axios.get(apiUrl('/api/preferences/profile'), config);
  return normalizeProfile(res.data?.profile);
}

export async function fetchAccountDeletionStatus(): Promise<AccountDeletionStatus | null> {
  const config = authHeaders();
  if (!config) return null;
  const res = await axios.get(apiUrl('/api/preferences/account-deletion/status'), config);
  return normalizeAccountDeletionStatus(res.data?.status);
}

export async function scheduleAccountDeletion(
  confirmText: string,
  reason = ''
): Promise<AccountDeletionStatus | null> {
  const config = authHeaders();
  if (!config) return null;
  const res = await axios.post(
    apiUrl('/api/preferences/account-deletion/request'),
    {
      confirmText,
      reason,
    },
    config
  );
  return normalizeAccountDeletionStatus(res.data?.status);
}


