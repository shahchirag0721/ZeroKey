import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthToken } from '@/lib/authToken';

export type PwnedCheckResult = {
  pwned: boolean;
  count: number;
  unavailable: boolean;
  reason?: PwnedUnavailableReason;
};

export type PwnedUnavailableReason = 'none' | 'auth_missing' | 'backend_unreachable' | 'service_unavailable';

type Range = Map<string, number>;
type Lookup = { range?: Range; reason: PwnedUnavailableReason };

const SHA1_PATTERN = /^[A-F0-9]{40}$/;
const SUFFIX_PATTERN = /^[A-F0-9]{35}$/;
const RANGE_TIMEOUT_MS = 16_000;
const BATCH_SIZE = 12;
const RANGE_CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_CACHED_RANGES = 128;
const ranges = new Map<string, { range: Range; expiresAt: number }>();
const inFlight = new Map<string, Promise<Lookup>>();
let generation = 0;

function parseRange(raw: unknown): Range | undefined {
  if (!Array.isArray(raw) || !raw.length || raw.length > 7000) return undefined;
  const range = new Map<string, number>();
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length !== 2) return undefined;
    const [suffix, count] = entry;
    if (typeof suffix !== 'string' || !SUFFIX_PATTERN.test(suffix) || range.has(suffix)
      || typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return undefined;
    range.set(suffix, count);
  }
  return range;
}

function getRange(prefix: string): Range | undefined {
  const cached = ranges.get(prefix);
  if (!cached) return undefined;
  if (cached.expiresAt > Date.now()) return cached.range;
  ranges.delete(prefix);
}

function cacheRange(prefix: string, range: Range, startedIn: number) {
  if (startedIn !== generation) return;
  if (ranges.size >= MAX_CACHED_RANGES && !ranges.has(prefix)) {
    const oldest = ranges.keys().next().value;
    if (oldest !== undefined) ranges.delete(oldest);
  }
  ranges.set(prefix, { range, expiresAt: Date.now() + RANGE_CACHE_TTL_MS });
}

function requestFailure(error: unknown): PwnedUnavailableReason {
  return axios.isAxiosError(error) && error.response?.status === 429 ? 'service_unavailable' : 'backend_unreachable';
}

function checkRange(prefix: string, authenticated: boolean): Promise<Lookup> {
  const cached = getRange(prefix);
  if (cached) return Promise.resolve({ range: cached, reason: 'none' });
  if (authenticated && !getAuthToken()) return Promise.resolve({ reason: 'auth_missing' });

  const route = authenticated ? '/api/pwned/check' : '/api/pwned/public-check';
  const key = `${route}:${prefix}`;
  const pending = inFlight.get(key);
  if (pending) return pending;
  const startedIn = generation;
  const request = axios.post(apiUrl(route), { prefix }, { timeout: RANGE_TIMEOUT_MS })
    .then(({ data }): Lookup => {
      if (startedIn !== generation) return { reason: 'auth_missing' };
      const range = data?.unavailable === false ? parseRange(data.entries) : undefined;
      if (!range) return { reason: 'service_unavailable' };
      cacheRange(prefix, range, startedIn);
      return { range, reason: 'none' };
    })
    .catch((error: unknown): Lookup => ({ reason: requestFailure(error) }))
    .finally(() => {
      if (inFlight.get(key) === request) inFlight.delete(key);
    });
  inFlight.set(key, request);
  return request;
}

export async function sha1Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  try {
    const digest = await crypto.subtle.digest('SHA-1', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  } finally {
    bytes.fill(0);
  }
}

async function checkDigest(digest: string, authenticated: boolean): Promise<PwnedCheckResult> {
  const hash = digest.trim().toUpperCase();
  if (!SHA1_PATTERN.test(hash)) return { pwned: false, count: 0, unavailable: true, reason: 'service_unavailable' };
  const { range, reason } = await checkRange(hash.slice(0, 5), authenticated);
  const count = range?.get(hash.slice(5)) ?? 0;
  return { pwned: count > 0, count, unavailable: !range, reason };
}

export async function checkPasswordWithPwned(password: string): Promise<PwnedCheckResult> {
  if (!password) return { pwned: false, count: 0, unavailable: false, reason: 'none' };
  return checkDigest(await sha1Hex(password), true);
}

export function checkSha1HashWithPublicPwned(hash: string): Promise<PwnedCheckResult> {
  return checkDigest(hash, false);
}

export async function checkPasswordsBatch(passwords: string[]) {
  const startedIn = generation;
  const values = [...new Set(passwords.filter(password => typeof password === 'string' && password.length > 0))];
  const hashed = await Promise.all(values.map(async password => {
    const digest = await sha1Hex(password);
    return { password, prefix: digest.slice(0, 5), suffix: digest.slice(5) };
  }));
  const found = new Map<string, Range>();
  const missing = new Set<string>();
  for (const { prefix } of hashed) {
    const cached = getRange(prefix);
    if (cached) found.set(prefix, cached);
    else missing.add(prefix);
  }

  let reason: PwnedUnavailableReason = 'none';
  const pending = [...missing];
  for (let start = 0; start < pending.length; start += BATCH_SIZE) {
    if (generation !== startedIn || !getAuthToken()) { reason = 'auth_missing'; break; }
    const prefixes = pending.slice(start, start + BATCH_SIZE);
    try {
      const { data } = await axios.post(apiUrl('/api/pwned/batch'), { prefixes }, { timeout: RANGE_TIMEOUT_MS });
      if (startedIn !== generation) { reason = 'auth_missing'; break; }
      for (const prefix of prefixes) {
        const range = parseRange(data?.ranges?.[prefix]);
        if (!range) { reason = 'service_unavailable'; continue; }
        found.set(prefix, range);
        cacheRange(prefix, range, startedIn);
      }
      if (data?.unavailable !== false || reason !== 'none') { reason = 'service_unavailable'; break; }
    } catch (error: unknown) {
      reason = requestFailure(error);
      break;
    }
  }
  const countsByPassword = Object.fromEntries(hashed.flatMap(({ password, prefix, suffix }) => {
    const range = found.get(prefix);
    return range ? [[password, range.get(suffix) ?? 0]] as const : [];
  }));
  return { countsByPassword, unavailable: reason !== 'none', reason };
}

export function clearPwnedPasswordRuntimeCache() {
  generation++;
  ranges.clear();
  inFlight.clear();
}
