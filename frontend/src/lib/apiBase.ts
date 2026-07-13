const rawBase = typeof import.meta.env.VITE_API_BASE_URL === 'string'
  ? import.meta.env.VITE_API_BASE_URL.trim()
  : '';

function resolveDevFallbackBaseUrl() {
  if (!import.meta.env.DEV) return '';
  // In local Vite dev, prefer same-origin /api so proxy handles loopback routing.
  // This avoids localhost/127.0.0.1 IPv4/IPv6 mismatch and reduces "backend unreachable" flakiness.
  return '';
}

const resolvedBase = rawBase || resolveDevFallbackBaseUrl();

export const API_BASE_URL = resolvedBase.replace(/\/$/, '');

export const apiUrl = (path: string) => {
  const safePath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${safePath}`;
};
