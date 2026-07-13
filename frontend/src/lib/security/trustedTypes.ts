const TRUSTED_TYPES_POLICY_NAME = 'zerokey';
const TRUSTED_TYPES_DEFAULT_POLICY = 'default';

type TrustedTypesPolicyFactoryLike = {
  getPolicy?: (name: string) => unknown;
  createPolicy: (
    name: string,
    policy: {
      createHTML?: (input: string) => string;
      createScriptURL?: (input: string) => string;
      createScript?: (input: string) => string;
    }
  ) => unknown;
};

function sanitizeHtmlFragment(input: string): string {
  return String(input || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"]).*?\1/gi, '')
    .replace(/\s(href|src)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, ' $1="#"');
}

function sanitizeScriptUrl(input: string): string {
  const value = String(input || '').trim();
  if (!value) return '';
  if (/^(https?:|\/)/i.test(value)) return value;
  return '';
}

function ensurePolicy(factory: TrustedTypesPolicyFactoryLike, name: string) {
  if (typeof factory.getPolicy === 'function' && factory.getPolicy(name)) {
    return;
  }
  factory.createPolicy(name, {
    createHTML: (input) => sanitizeHtmlFragment(input),
    createScriptURL: (input) => sanitizeScriptUrl(input),
    createScript: () => '',
  });
}

export function initializeTrustedTypesPolicy() {
  if (typeof window === 'undefined') return;
  const factory = (window as Window & { trustedTypes?: TrustedTypesPolicyFactoryLike }).trustedTypes;
  if (!factory || typeof factory.createPolicy !== 'function') return;

  try {
    ensurePolicy(factory, TRUSTED_TYPES_POLICY_NAME);
  } catch {
    // Ignore duplicate policy errors across HMR reloads.
  }
  try {
    ensurePolicy(factory, TRUSTED_TYPES_DEFAULT_POLICY);
  } catch {
    // Ignore duplicate policy errors across HMR reloads.
  }
}
