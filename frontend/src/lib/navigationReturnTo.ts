export function sanitizeReturnTo(raw: string | null | undefined, fallback = '/dashboard') {
  const safe = String(raw || '').trim();
  if (!safe) return fallback;
  if (!safe.startsWith('/')) return fallback;
  if (safe.startsWith('//')) return fallback;
  if (safe.includes('://')) return fallback;
  return safe;
}

export function withReturnTo(path: string, returnTo: string) {
  const safePath = String(path || '').trim() || '/login';
  const safeReturnTo = sanitizeReturnTo(returnTo, '/dashboard');
  return `${safePath}?returnTo=${encodeURIComponent(safeReturnTo)}`;
}
