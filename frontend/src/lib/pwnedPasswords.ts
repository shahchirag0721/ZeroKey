import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';

export type PwnedCheckResult = {
  pwned: boolean;
  count: number;
  unavailable: boolean;
  reason?: PwnedUnavailableReason;
};

export type PwnedUnavailableReason =
  | 'none'
  | 'auth_missing'
  | 'backend_unreachable'
  | 'service_unavailable';

const SHA1_REGEX = /^[A-F0-9]{40}$/;
const PASSWORD_HASH_CACHE = new Map<string, string>();
const CHECK_CACHE = new Map<string, { count: number; unavailable: boolean; cachedAt: number }>();
const INFLIGHT_CHECKS = new Map<string, Promise<PwnedCheckResult>>();
const CACHE_TTL_MS = 3 * 60 * 1000;
const PWNED_REQUEST_TIMEOUT_MS = 8000;

function getInflightCacheKey(scope: 'auth' | 'public', hash: string) {
  return `${scope}:${hash}`;
}

function normalizeSha1(hash: string) {
  return String(hash || '').trim().toUpperCase();
}

function getCachedCheck(hash: string) {
  const cached = CHECK_CACHE.get(hash);
  if (!cached) return null;
  if (Date.now() - cached.cachedAt > CACHE_TTL_MS) {
    CHECK_CACHE.delete(hash);
    return null;
  }
  return cached;
}

function setCachedCheck(hash: string, count: number, unavailable: boolean) {
  CHECK_CACHE.set(hash, { count, unavailable, cachedAt: Date.now() });
}

function getAuthConfigOrNull() {
  const token = getAuthToken();
  if (!token) return null;
  return {
    headers: {},
    timeout: PWNED_REQUEST_TIMEOUT_MS,
  };
}

export async function sha1Hex(value: string): Promise<string> {
  const source = String(value || '');
  const cached = PASSWORD_HASH_CACHE.get(source);
  if (cached) return cached;

  const bytes = new TextEncoder().encode(source);
  const digest = await crypto.subtle.digest('SHA-1', bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();

  PASSWORD_HASH_CACHE.set(source, hex);
  return hex;
}

export async function checkPasswordWithPwned(password: string): Promise<PwnedCheckResult> {
  const normalized = String(password || '').trim();
  if (!normalized) {
    return { pwned: false, count: 0, unavailable: false, reason: 'none' };
  }
  const hash = await sha1Hex(normalized);
  return checkSha1HashWithPwned(hash);
}

export async function checkSha1HashWithPwned(sha1Hash: string): Promise<PwnedCheckResult> {
  const normalizedHash = normalizeSha1(sha1Hash);
  if (!SHA1_REGEX.test(normalizedHash)) {
    return { pwned: false, count: 0, unavailable: false, reason: 'none' };
  }

  const cached = getCachedCheck(normalizedHash);
  if (cached) {
    return {
      pwned: cached.count > 0,
      count: cached.count,
      unavailable: cached.unavailable,
      reason: cached.unavailable ? 'service_unavailable' : 'none',
    };
  }

  const authConfig = getAuthConfigOrNull();
  if (!authConfig) {
    return { pwned: false, count: 0, unavailable: true, reason: 'auth_missing' };
  }

  const inFlightKey = getInflightCacheKey('auth', normalizedHash);
  const inFlight = INFLIGHT_CHECKS.get(inFlightKey);
  if (inFlight) return inFlight;

  const requestPromise = (async () => {
    try {
      const res = await axios.post(apiUrl('/api/pwned/check'), { sha1Hash: normalizedHash }, authConfig);
      const count = Number(res.data?.count) || 0;
      const unavailable = Boolean(res.data?.unavailable);
      setCachedCheck(normalizedHash, count, unavailable);
      return {
        pwned: count > 0,
        count,
        unavailable,
        reason: unavailable ? 'service_unavailable' : 'none',
      } as PwnedCheckResult;
    } catch {
      setCachedCheck(normalizedHash, 0, true);
      return {
        pwned: false,
        count: 0,
        unavailable: true,
        reason: 'backend_unreachable',
      } as PwnedCheckResult;
    } finally {
      INFLIGHT_CHECKS.delete(inFlightKey);
    }
  })();

  INFLIGHT_CHECKS.set(inFlightKey, requestPromise);
  return requestPromise;
}

export async function checkSha1HashWithPublicPwned(sha1Hash: string): Promise<PwnedCheckResult> {
  const normalizedHash = normalizeSha1(sha1Hash);
  if (!SHA1_REGEX.test(normalizedHash)) {
    return { pwned: false, count: 0, unavailable: false, reason: 'none' };
  }

  const cached = getCachedCheck(normalizedHash);
  if (cached) {
    return {
      pwned: cached.count > 0,
      count: cached.count,
      unavailable: cached.unavailable,
      reason: cached.unavailable ? 'service_unavailable' : 'none',
    };
  }

  const inFlightKey = getInflightCacheKey('public', normalizedHash);
  const inFlight = INFLIGHT_CHECKS.get(inFlightKey);
  if (inFlight) return inFlight;

  const requestPromise = (async () => {
    try {
      const res = await axios.post(
        apiUrl('/api/pwned/public-check'),
        { sha1Hash: normalizedHash },
        { timeout: PWNED_REQUEST_TIMEOUT_MS }
      );
      const count = Number(res.data?.count) || 0;
      const unavailable = Boolean(res.data?.unavailable);
      setCachedCheck(normalizedHash, count, unavailable);
      return {
        pwned: count > 0,
        count,
        unavailable,
        reason: unavailable ? 'service_unavailable' : 'none',
      } as PwnedCheckResult;
    } catch (error: unknown) {
      const rateLimited = axios.isAxiosError(error) && Number(error.response?.status) === 429;
      setCachedCheck(normalizedHash, 0, true);
      return {
        pwned: false,
        count: 0,
        unavailable: true,
        reason: rateLimited ? 'service_unavailable' : 'backend_unreachable',
      } as PwnedCheckResult;
    } finally {
      INFLIGHT_CHECKS.delete(inFlightKey);
    }
  })();

  INFLIGHT_CHECKS.set(inFlightKey, requestPromise);
  return requestPromise;
}

export async function checkPasswordsBatch(passwords: string[]) {
  const cleanPasswords = Array.from(
    new Set(
      (Array.isArray(passwords) ? passwords : [])
        .map((entry) => String(entry || '').trim())
        .filter(Boolean)
    )
  );

  if (cleanPasswords.length === 0) {
    return {
      countsByPassword: {} as Record<string, number>,
      unavailable: false,
      reason: 'none' as PwnedUnavailableReason,
    };
  }

  const hashes = await Promise.all(cleanPasswords.map((password) => sha1Hex(password)));
  const hashToPassword = new Map<string, string>();
  hashes.forEach((hash, index) => {
    hashToPassword.set(hash, cleanPasswords[index]);
  });

  const results: Record<string, number> = {};
  const pendingHashes: string[] = [];
  let unavailable = false;
  let reason: PwnedUnavailableReason = 'none';

  for (const hash of hashes) {
    const cached = getCachedCheck(hash);
    if (cached) {
      const password = hashToPassword.get(hash);
      if (password) results[password] = cached.count;
      unavailable = unavailable || cached.unavailable;
      if (cached.unavailable && reason === 'none') reason = 'service_unavailable';
    } else {
      pendingHashes.push(hash);
    }
  }

  if (pendingHashes.length > 0) {
    const authConfig = getAuthConfigOrNull();
    if (!authConfig) {
      unavailable = true;
      reason = 'auth_missing';
    } else {
      try {
        const res = await axios.post(
          apiUrl('/api/pwned/batch'),
          { sha1Hashes: pendingHashes },
          authConfig
        );

        const serverResults = res.data?.results || {};
        const batchUnavailable = Boolean(res.data?.unavailable);
        unavailable = unavailable || batchUnavailable;
        if (batchUnavailable && reason === 'none') reason = 'service_unavailable';

        pendingHashes.forEach((hash) => {
          const entry = serverResults[hash];
          const count = Number(entry?.count) || 0;
          setCachedCheck(hash, count, batchUnavailable);
          const password = hashToPassword.get(hash);
          if (password) results[password] = count;
        });
      } catch {
        unavailable = true;
        reason = 'backend_unreachable';
        pendingHashes.forEach((hash) => {
          setCachedCheck(hash, 0, true);
          const password = hashToPassword.get(hash);
          if (password) results[password] = 0;
        });
      }
    }
  }

  return {
    countsByPassword: results,
    unavailable,
    reason,
  };
}

export function clearPwnedPasswordRuntimeCache() {
  PASSWORD_HASH_CACHE.clear();
  CHECK_CACHE.clear();
  INFLIGHT_CHECKS.clear();
}

