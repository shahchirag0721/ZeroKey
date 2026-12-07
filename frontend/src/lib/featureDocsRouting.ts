import { DOCS_DEFAULT_SLUG } from '@/lib/docsContent';

type DocsTarget = {
  slug: string;
  sectionId?: string;
};

const FEATURE_TO_DOCS_TARGET: Record<string, DocsTarget> = {
  autofill: { slug: 'create-account-and-first-vault', sectionId: 'first-vault-items' },
  'argon2id-kdf': { slug: 'zero-knowledge-and-encryption', sectionId: 'derivation-model' },
  'audit-logs': { slug: 'devices-activity-and-policy-controls', sectionId: 'activity-visibility' },
  'breach-monitor': { slug: 'watchtower-and-breach-monitor', sectionId: 'breach-integration' },
  'cicd-secrets': { slug: 'technical-whitepaper-code-verified', sectionId: 'sensitive-flow-controls' },
  'cli-vault': { slug: 'technical-whitepaper-code-verified', sectionId: 'sensitive-flow-controls' },
  'cross-device-access': { slug: 'devices-activity-and-policy-controls', sectionId: 'devices-management' },
  'dark-web-monitoring': { slug: 'watchtower-and-breach-monitor', sectionId: 'watchtower-score' },
  'device-security': { slug: 'devices-activity-and-policy-controls', sectionId: 'devices-management' },
  'emergency-access': { slug: 'emergency-access-flow', sectionId: 'request-lifecycle' },
  'enterprise-teams': { slug: 'devices-activity-and-policy-controls', sectionId: 'policy-in-settings' },
  'env-vault': { slug: 'technical-whitepaper-code-verified', sectionId: 'sensitive-flow-controls' },
  'family-vault': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  passkeys: { slug: 'passkeys-2fa-recovery-and-deletion', sectionId: 'passkeys-and-2fa' },
  'password-generator': { slug: 'password-generator-and-history-workflow', sectionId: 'generator-modes' },
  'password-vault': { slug: 'create-account-and-first-vault', sectionId: 'first-vault-items' },
  'personal-plans': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  'secure-sharing': { slug: 'secure-sharing-flow', sectionId: 'share-creation' },
  'small-business': { slug: 'secure-sharing-flow', sectionId: 'share-creation' },
  'sso-mfa': { slug: 'passkeys-2fa-recovery-and-deletion', sectionId: 'passkeys-and-2fa' },
  'student-discount': { slug: 'pricing-checkout-and-production-readiness', sectionId: 'pricing-behavior' },
  'travel-mode': { slug: 'operations-console-ai-history-travel-import', sectionId: 'travel-and-migration' },
  watchtower: { slug: 'watchtower-and-breach-monitor', sectionId: 'watchtower-score' },
  'zero-knowledge': { slug: 'zero-knowledge-and-encryption', sectionId: 'vault-storage-model' },
  'zero-knowledge-encryption': { slug: 'zero-knowledge-and-encryption', sectionId: 'vault-storage-model' },
};

export function resolveFeatureSlugToDocsPath(slug: string): string {
  const normalized = String(slug || '').trim().toLowerCase();
  const target = Object.hasOwn(FEATURE_TO_DOCS_TARGET, normalized) ? FEATURE_TO_DOCS_TARGET[normalized] : undefined;
  if (!target) return `/docs/${DOCS_DEFAULT_SLUG}`;
  return target.sectionId ? `/docs/${target.slug}#${target.sectionId}` : `/docs/${target.slug}`;
}

export function resolveFeaturePathToDocsPath(target: string): string {
  if (!target.startsWith('/features/')) return target;
  const raw = target.slice('/features/'.length);
  const slug = raw.split(/[?#]/)[0];
  return resolveFeatureSlugToDocsPath(slug);
}
