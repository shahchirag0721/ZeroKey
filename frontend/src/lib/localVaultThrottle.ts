import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

const attemptsPerRound = 5;
const forgetMs = 60 * 60_000;
const active = new Set<string>();
const memory = new Map<string, AttemptState>();

type AttemptState = { count: number; tier: number; until: number; expires: number };
const empty: AttemptState = { count: 0, tier: 0, until: 0, expires: 0 };

export function cooldownKey(flow: string, account: string) {
  return 'zk-auth-cooldown:' + flow + ':' + bytesToHex(sha256(utf8ToBytes(account.trim().toLowerCase())));
}

function read(key: string, now: number): AttemptState {
  let row = memory.get(key);
  try {
    if (!row) {
      const value = localStorage.getItem(key);
      row = value ? JSON.parse(value) : undefined;
    }
  } catch {
    // A browser denying persistent storage can still throttle within this runtime.
  }
  if (!row || !Number.isFinite(row.expires) || row.expires <= now || !Number.isFinite(row.until)
    || !Number.isInteger(row.count) || row.count < 0 || row.count >= attemptsPerRound
    || !Number.isInteger(row.tier) || row.tier < 0 || row.tier > 30) return empty;
  return row;
}

function publish(key: string, row: AttemptState) {
  try {
    if (row.expires) localStorage.setItem(key, JSON.stringify(row));
    else localStorage.removeItem(key);
    memory.delete(key);
  } catch {
    memory.set(key, row);
  }
  window.dispatchEvent(new Event('zk-auth-cooldown-change'));
}

export function localVaultDeadline(account: string) {
  return read(cooldownKey('local-vault', account), Date.now()).until;
}

// Local throttling is a UI/derivation guard, not a defense against offline ciphertext analysis.
export async function withLocalVaultAttempt(account: string, verify: () => Promise<boolean>) {
  const key = cooldownKey('local-vault', account);
  const run = async () => {
    if (active.has(key)) return false;
    const started = Date.now();
    const previous = read(key, started);
    if (previous.until > started) return false;
    active.add(key);
    try {
      // Persist the admission before derivation so closing or reloading cannot discard it.
      const blocked = previous.count + 1 >= attemptsPerRound;
      const until = blocked ? started + Math.min(15 * 60_000, 30_000 * 2 ** previous.tier) : 0;
      publish(key, { count: blocked ? 0 : previous.count + 1, tier: Math.min(30, previous.tier + Number(blocked)), until, expires: Math.max(started, until) + forgetMs });
      const valid = await verify();
      if (valid) publish(key, empty);
      return valid;
    } finally {
      active.delete(key);
    }
  };
  return typeof navigator.locks?.request === 'function'
    ? navigator.locks.request(key, { ifAvailable: true }, lock => lock ? run() : false)
    : run();
}
