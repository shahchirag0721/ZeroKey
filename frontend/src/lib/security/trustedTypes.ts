import DOMPurify from 'dompurify';

const TRUSTED_TYPES_DEFAULT_POLICY = 'default';

type TrustedTypesPolicyFactoryLike = {
  getPolicy?: (name: string) => unknown;
  createPolicy: (
    name: string,
    policy: {
      createHTML?: (input: string) => string;
      createScriptURL?: (input: string) => string;
    }
  ) => unknown;
};

function sanitizeHtmlFragment(input: string): string {
  if (!DOMPurify.isSupported) throw new TypeError('HTML sanitization is unavailable.');
  return DOMPurify.sanitize(input, { USE_PROFILES: { html: true }, RETURN_TRUSTED_TYPE: false });
}

function sanitizeScriptUrl(input: string): string {
  const value = input.trim();
  if (!value) throw new TypeError('A script URL is required.');
  const url = new URL(value, window.location.href);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin !== window.location.origin || url.username || url.password) {
    throw new TypeError('The script URL must be same-origin.');
  }
  return url.href;
}

function ensurePolicy(factory: TrustedTypesPolicyFactoryLike, name: string) {
  if (typeof factory.getPolicy === 'function' && factory.getPolicy(name)) {
    return;
  }
  factory.createPolicy(name, {
    createHTML: (input) => sanitizeHtmlFragment(input),
    createScriptURL: (input) => sanitizeScriptUrl(input),
  });
}

export function initializeTrustedTypesPolicy() {
  if (typeof window === 'undefined') return;
  const factory = (window as Window & { trustedTypes?: TrustedTypesPolicyFactoryLike }).trustedTypes;
  if (!factory || typeof factory.createPolicy !== 'function') return;

  try {
    ensurePolicy(factory, TRUSTED_TYPES_DEFAULT_POLICY);
  } catch {
    // Ignore duplicate policy errors across HMR reloads.
  }
}
