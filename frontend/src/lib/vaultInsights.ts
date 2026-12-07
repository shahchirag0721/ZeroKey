import { buildSecurityStatusMap, summarizeSecurityStats, type VaultSecurityItem, type VaultSecurityStats } from './vaultSecurity';

export type VaultKind = 'login' | 'card' | 'note' | 'identity' | 'sshkey' | 'other';
export type VaultComposition = Record<VaultKind, number>;
export type AdditionDay = { date: string; count: number };
export const EMPTY_COMPOSITION: VaultComposition = { login: 0, card: 0, note: 0, identity: 0, sshkey: 0, other: 0 };
export const EMPTY_PASSWORD_HEALTH: VaultSecurityStats = { total: 0, strong: 0, medium: 0, weak: 0, reused: 0 };

/** These categories are mutually exclusive; unreadable entries are not weak passwords. */
export function getPasswordHealth(items: VaultSecurityItem[]) {
  const logins = items.filter(item => (item.itemType || 'login') === 'login');
  const readable = logins.filter(item => !item.decryptError);
  const stats = summarizeSecurityStats(readable, buildSecurityStatusMap(readable));
  const evaluated = stats.strong + stats.medium + stats.weak + stats.reused;
  return {
    stats,
    unavailable: logins.length - readable.length,
    score: evaluated ? Math.round((stats.strong + stats.medium * .5) / evaluated * 100) : null,
  };
}

export function getVaultComposition(items: { itemType?: string }[]): VaultComposition {
  const counts = { ...EMPTY_COMPOSITION };
  for (const item of items) {
    const kind = (item.itemType || 'login').toLowerCase();
    counts[Object.hasOwn(counts, kind) ? kind as VaultKind : 'other']++;
  }
  return counts;
}

/** UTC calendar days of creation, not a fabricated historical security-score series. */
export function getVaultAdditionDays(items: { createdAt?: string }[], now = new Date()): AdditionDay[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const start = today - 29 * 86400000;
  const days = Array.from({ length: 30 }, (_, index) => ({ date: new Date(start + index * 86400000).toISOString().slice(0, 10), count: 0 }));
  for (const item of items) {
    if (!item.createdAt) continue;
    const timestamp = Date.parse(item.createdAt);
    if (!Number.isFinite(timestamp) || timestamp < start || timestamp > now.getTime()) continue;
    const index = Math.floor((timestamp - start) / 86400000);
    if (index >= 0 && index < days.length) days[index].count++;
  }
  return days;
}
