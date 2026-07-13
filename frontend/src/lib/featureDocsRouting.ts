import { DOCS_DEFAULT_SLUG } from '@/lib/docsContent';

type DocsTarget = {
  slug: string;
  sectionId?: string;
};

const FEATURE_TO_DOCS_TARGET: Record<string, DocsTarget> = {
  'argon2id-kdf': { slug: 'zero-knowledge-and-encryption', sectionId: 'derivation-model' },
  'breach-monitor': { slug: 'watchtower-and-breach-monitor', sectionId: 'breach-integration' },
  'cross-device-access': { slug: 'devices-activity-and-policy-controls', sectionId: 'devices-management' },
  'device-security': { slug: 'devices-activity-and-policy-controls', sectionId: 'policy-in-settings' },
  'emergency-access': { slug: 'emergency-access-flow', sectionId: 'request-lifecycle' },
  'encryption-standards': { slug: 'zero-knowledge-and-encryption', sectionId: 'vault-storage-model' },
  'family-plan': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  'faq-guide': { slug: 'frequently-asked-questions', sectionId: 'account-and-auth-faq' },
  'monthly-billing': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  'onboarding-flow': { slug: 'create-account-and-first-vault', sectionId: 'signup-flow' },
  'passkeys': { slug: 'passkeys-2fa-recovery-and-deletion', sectionId: 'passkeys-and-2fa' },
  'password-generator': { slug: 'create-account-and-first-vault', sectionId: 'first-vault-items' },
  'password-vault': { slug: 'create-account-and-first-vault', sectionId: 'first-vault-items' },
  'personal-plans': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  'premium-plan': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  'pricing-overview': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  'recovery-controls': { slug: 'passkeys-2fa-recovery-and-deletion', sectionId: 'recovery-flow' },
  'secure-checkout': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'checkout-notes' },
  'secure-sharing': { slug: 'secure-sharing-flow', sectionId: 'share-creation' },
  'security-overview': { slug: 'technical-whitepaper-code-verified', sectionId: 'scope-and-method' },
  'watchtower': { slug: 'watchtower-and-breach-monitor', sectionId: 'watchtower-score' },
  'yearly-billing': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  'zero-knowledge': { slug: 'zero-knowledge-and-encryption', sectionId: 'vault-storage-model' },
};

export function resolveFeatureSlugToDocsPath(slug: string) {
  const normalized = String(slug || '').trim().toLowerCase();
  const target = FEATURE_TO_DOCS_TARGET[normalized];
  if (!target) return `/docs/${DOCS_DEFAULT_SLUG}`;
  if (!target.sectionId) return `/docs/${target.slug}`;
  return `/docs/${target.slug}#${target.sectionId}`;
}

export function resolveFeaturePathToDocsPath(target: string) {
  if (!target.startsWith('/features/')) return target;
  const raw = target.slice('/features/'.length);
  const slug = raw.split(/[?#]/)[0];
  return resolveFeatureSlugToDocsPath(slug);
}
