import type { ShareLinkRecord, ShareLinkStatus } from './shareApi';

/** Derived from recorded state, never a synthetic security score. */
export function getSharingSummary(links: ShareLinkRecord[]) {
  const states: ShareLinkStatus[] = ['active', 'expired', 'exhausted', 'revoked'];
  return {
    active: links.filter(link => link.status === 'active').length,
    views: links.reduce((sum, link) => sum + Math.max(0, link.viewCount), 0),
    protected: links.filter(link => link.status === 'active' && link.hasAccessCode).length,
    states: states.map(status => ({ status, count: links.filter(link => link.status === status).length })),
  };
}

/** Matches the server's createdAt → unlockAt window; does not grant eligibility. */
export function getWaitProgress(request: { createdAt: string; unlockAt: string }, serverTime: string | null) {
  const start = Date.parse(request.createdAt), end = Date.parse(request.unlockAt), now = Date.parse(serverTime || '');
  if (![start, end, now].every(Number.isFinite) || end <= start) return null;
  return { percent: Math.max(0, Math.min(100, Math.floor((now - start) / (end - start) * 100))), remainingHours: Math.max(0, Math.ceil((end - now) / 3600000)) };
}
