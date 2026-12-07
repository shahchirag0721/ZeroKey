import axios from 'axios';
import { cooldownKey } from '@/lib/localVaultThrottle';

export const authCooldownChanged = 'zk-auth-cooldown-change';
const fallbackDeadlines = new Map<string, number>();

export function readAuthDeadline(key: string) {
  try {
    const stored = Number(localStorage.getItem(key));
    return Math.max(Number.isFinite(stored) ? stored : 0, fallbackDeadlines.get(key) || 0);
  } catch {
    return fallbackDeadlines.get(key) || 0;
  }
}

export function captureAuthCooldown(flow: string, account: string, error: unknown) {
  if (!axios.isAxiosError(error)) return false;
  const data = error.response?.data as { retryAfterSeconds?: number } | undefined;
  const seconds = Number(data?.retryAfterSeconds ?? error.response?.headers?.['retry-after']);
  if (!Number.isFinite(seconds) || seconds <= 0) return false;
  const key = cooldownKey(flow, account);
  const deadline = Math.max(Date.now() + seconds * 1000, readAuthDeadline(key));
  try { localStorage.setItem(key, String(deadline)); } catch { fallbackDeadlines.set(key, deadline); }
  window.dispatchEvent(new Event(authCooldownChanged));
  return true;
}
