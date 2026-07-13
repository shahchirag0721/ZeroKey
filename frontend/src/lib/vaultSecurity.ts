export type VaultSecurityStatus = 'strong' | 'medium' | 'weak' | 'reused' | 'na';

export interface VaultSecurityItem {
  id: string | number;
  itemType?: string;
  title?: string;
  username?: string;
  password?: string;
  url?: string;
  decryptError?: boolean;
}

export interface VaultSecurityStats {
  total: number;
  strong: number;
  medium: number;
  weak: number;
  reused: number;
}

const COMMON_WEAK_SECRETS = new Set([
  'password',
  'password123',
  '123456',
  '12345678',
  '123456789',
  'qwerty',
  'qwerty123',
  'admin',
  'admin123',
  'letmein',
  'welcome',
  'iloveyou',
  'abc123',
]);

export const normalizeUrl = (rawUrl = '') => {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
};

export const extractDomain = (rawUrl = '') => {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) return '';
  try {
    return new URL(normalized).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

const toContextTokens = (...values: Array<string | undefined>) => {
  const tokens = values
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .match(/[a-z0-9]+/g) || [];

  return Array.from(
    new Set(tokens.filter((token) => token.length >= 3))
  );
};

const hasSequentialRun = (secret = '', runLength = 4) => {
  const normalized = (secret || '').toLowerCase();
  if (normalized.length < runLength) return false;

  for (let i = 0; i <= normalized.length - runLength; i += 1) {
    let ascending = true;
    let descending = true;
    for (let j = 1; j < runLength; j += 1) {
      const diff = normalized.charCodeAt(i + j) - normalized.charCodeAt(i + j - 1);
      if (diff !== 1) ascending = false;
      if (diff !== -1) descending = false;
    }
    if (ascending || descending) return true;
  }

  return false;
};

const scoreLoginSecret = (secret = '', contextTokens: string[] = []): VaultSecurityStatus => {
  const value = secret.trim();
  if (!value) return 'weak';

  const lower = value.toLowerCase();
  if (COMMON_WEAK_SECRETS.has(lower)) return 'weak';

  let score = 0;
  if (value.length >= 8) score += 20;
  if (value.length >= 12) score += 20;
  if (value.length >= 16) score += 20;
  if (value.length >= 20) score += 10;

  const hasLower = /[a-z]/.test(value);
  const hasUpper = /[A-Z]/.test(value);
  const hasNumber = /[0-9]/.test(value);
  const hasSymbol = /[^A-Za-z0-9]/.test(value);
  const classCount = [hasLower, hasUpper, hasNumber, hasSymbol].filter(Boolean).length;
  score += classCount * 10;

  if (/^(.)\1{3,}$/.test(value)) score -= 25;
  if (/^\d+$/.test(value) || /^[a-zA-Z]+$/.test(value)) score -= 15;
  if (hasSequentialRun(value)) score -= 15;

  if (contextTokens.some((token) => token && lower.includes(token))) {
    score -= 15;
  }

  if (score >= 70) return 'strong';
  if (score >= 45) return 'medium';
  return 'weak';
};

const getSecurityContextForItem = (item: VaultSecurityItem) => {
  if (!item || item.decryptError) {
    return { secret: '', reuseKey: '', contextTokens: [] as string[] };
  }

  const itemType = item.itemType || 'login';
  const secret = itemType === 'login'
    ? String(item.password || '').trim()
    : '';

  if (!secret || secret === 'Unable to decrypt') {
    return {
      secret: '',
      reuseKey: '',
      contextTokens: toContextTokens(item.title, item.username, extractDomain(item.url || '')),
    };
  }

  const contextTokens = toContextTokens(
    item.title,
    item.username,
    extractDomain(item.url || '')
  );

  return {
    secret,
    reuseKey: secret.toLowerCase(),
    contextTokens,
  };
};

export const buildSecurityStatusMap = (items: VaultSecurityItem[] = []) => {
  const reusableCount = new Map<string, number>();
  const contexts = (Array.isArray(items) ? items : []).map((item) => {
    const ctx = getSecurityContextForItem(item);
    const itemType = item.itemType || 'login';
    if (itemType === 'login' && ctx.reuseKey) {
      reusableCount.set(ctx.reuseKey, (reusableCount.get(ctx.reuseKey) || 0) + 1);
    }
    return { id: String(item.id), itemType, ...ctx };
  });

  const statusMap: Record<string, VaultSecurityStatus> = {};

  contexts.forEach((ctx) => {
    if (ctx.itemType !== 'login') {
      statusMap[ctx.id] = 'na';
      return;
    }

    if (!ctx.secret) {
      statusMap[ctx.id] = 'weak';
      return;
    }

    if (ctx.reuseKey && (reusableCount.get(ctx.reuseKey) || 0) > 1) {
      statusMap[ctx.id] = 'reused';
      return;
    }

    statusMap[ctx.id] = scoreLoginSecret(ctx.secret, ctx.contextTokens);
  });

  return statusMap;
};

export const summarizeSecurityStats = (
  items: VaultSecurityItem[],
  statusMap: Record<string, VaultSecurityStatus>
): VaultSecurityStats => {
  const stats: VaultSecurityStats = {
    total: Array.isArray(items) ? items.length : 0,
    strong: 0,
    medium: 0,
    weak: 0,
    reused: 0,
  };

  Object.values(statusMap).forEach((status) => {
    if (status === 'strong') stats.strong += 1;
    if (status === 'medium') stats.medium += 1;
    if (status === 'weak') stats.weak += 1;
    if (status === 'reused') stats.reused += 1;
  });

  return stats;
};
