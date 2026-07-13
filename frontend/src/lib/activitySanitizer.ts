const SENSITIVE_METADATA_KEYS = [
  'password',
  'secret',
  'token',
  'privatekey',
  'recoverykey',
  'recoverycode',
  'otp',
  'passphrase',
  'seed',
  'seedphrase',
  'mnemonic',
  'masterpassword',
  'authsecret',
  'vaultkey',
  'email',
  'ciphertext',
  'nonce',
];

const MAX_DEPTH = 4;
const MAX_KEYS = 40;
const MAX_ARRAY_ITEMS = 25;
const MAX_STRING_LENGTH = 220;

function normalizeKey(input: string) {
  return String(input || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isSensitiveKey(key: string) {
  const normalized = normalizeKey(key);
  return SENSITIVE_METADATA_KEYS.some((entry) => normalized.includes(entry));
}

function clampString(value: string) {
  const trimmed = value.trim();
  if (trimmed.length <= MAX_STRING_LENGTH) return trimmed;
  return `${trimmed.slice(0, MAX_STRING_LENGTH)}...`;
}

function sanitizeValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return null;
  if (depth >= MAX_DEPTH) return '[truncated]';

  if (typeof value === 'string') return clampString(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;

  if (Array.isArray(value)) {
    return value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((entry) => sanitizeValue(entry, depth + 1));
  }

  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, MAX_KEYS);
    for (const [key, entryValue] of entries) {
      output[key] = isSensitiveKey(key)
        ? '[redacted]'
        : sanitizeValue(entryValue, depth + 1);
    }
    return output;
  }

  return null;
}

export function sanitizeActivityMetadata(input: Record<string, unknown> | null | undefined) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  return sanitizeValue(input, 0) as Record<string, unknown>;
}
