const PENDING_TWO_FACTOR_KEY = 'pending_two_factor_login';
const MAX_AGE_MS = 15 * 60 * 1000;
let pendingProof: { challengeId: string; authSecret: string; expiresAt: number } | null = null;

export function readPendingTwoFactorProof(challengeId: string) {
  if (pendingProof && pendingProof.expiresAt <= Date.now()) pendingProof = null;
  return pendingProof?.challengeId === challengeId ? pendingProof.authSecret : '';
}

function sanitizeReturnTo(raw: unknown): string {
  const safe = String(raw || '').trim();
  if (!safe) return '';
  if (!safe.startsWith('/')) return '';
  if (safe.startsWith('//')) return '';
  if (safe.includes('://')) return '';
  return safe;
}

export type PendingTwoFactorLogin = {
  challengeId: string;
  email: string;
  rememberMe: boolean;
  accountKey: string;
  accountKeyRequired: boolean;
  returnTo: string;
  expiresAt: string;
  createdAt: number;
};

export function getPendingTwoFactorRemainingMs(pending: PendingTwoFactorLogin | null | undefined) {
  if (!pending?.expiresAt) return Number.POSITIVE_INFINITY;
  const expiresAtMs = Date.parse(pending.expiresAt);
  if (!Number.isFinite(expiresAtMs)) return 0;
  return Math.max(0, expiresAtMs - Date.now());
}

function sanitizePending(input: unknown): PendingTwoFactorLogin | null {
  if (!input || typeof input !== 'object') return null;
  const value = input as Record<string, unknown>;
  const challengeId = String(value.challengeId || '').trim();
  const email = String(value.email || '').trim();
  const rememberMe = Boolean(value.rememberMe);
  const accountKey = String(value.accountKey || '');
  const accountKeyRequired = Boolean(value.accountKeyRequired);
  const returnTo = sanitizeReturnTo(value.returnTo);
  const expiresAt = String(value.expiresAt || '').trim();
  const createdAt = Number(value.createdAt) || 0;

  if (!challengeId || !email || !createdAt) return null;
  if (Date.now() - createdAt > MAX_AGE_MS) return null;
  if (expiresAt) {
    const expiresAtMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiresAtMs)) return null;
    if (expiresAtMs <= Date.now()) return null;
  }

  return {
    challengeId,
    email,
    rememberMe,
    accountKey,
    accountKeyRequired,
    returnTo,
    expiresAt,
    createdAt,
  };
}

export function savePendingTwoFactorLogin(data: {
  challengeId: string;
  email: string;
  rememberMe: boolean;
  accountKey?: string;
  accountKeyRequired?: boolean;
  returnTo?: string;
  expiresAt?: string;
  authSecret?: string;
}) {
  const payload: PendingTwoFactorLogin = {
    challengeId: String(data.challengeId || '').trim(),
    email: String(data.email || '').trim(),
    rememberMe: Boolean(data.rememberMe),
    accountKey: String(data.accountKey || ''),
    accountKeyRequired: Boolean(data.accountKeyRequired),
    returnTo: sanitizeReturnTo(data.returnTo),
    expiresAt: String(data.expiresAt || '').trim(),
    createdAt: Date.now(),
  };
  const proofExpiresAt = Math.min(payload.expiresAt ? Date.parse(payload.expiresAt) : Infinity, payload.createdAt + MAX_AGE_MS);
  pendingProof = data.authSecret && payload.challengeId && proofExpiresAt > Date.now()
    ? { challengeId: payload.challengeId, authSecret: data.authSecret, expiresAt: proofExpiresAt } : null;
  try {
    sessionStorage.setItem(PENDING_TWO_FACTOR_KEY, JSON.stringify(payload));
  } catch {
    // Ignore blocked sessionStorage environments.
  }
}

export function readPendingTwoFactorLogin(): PendingTwoFactorLogin | null {
  try {
    const raw = sessionStorage.getItem(PENDING_TWO_FACTOR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const valid = sanitizePending(parsed);
    if (!valid) {
      clearPendingTwoFactorLogin();
      return null;
    }
    return valid;
  } catch {
    clearPendingTwoFactorLogin();
    return null;
  }
}

export function clearPendingTwoFactorLogin() {
  pendingProof = null;
  try {
    sessionStorage.removeItem(PENDING_TWO_FACTOR_KEY);
  } catch {
    // Ignore blocked sessionStorage environments.
  }
}
