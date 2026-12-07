import {
  ORG_GRANT_SIGNING_DOMAIN, ORG_ITEM_SIGNING_DOMAIN, ORG_MEMBER_SIGNING_DOMAIN,
} from '../../../crypto/policy/generated-v1.mjs';

export const ORGANIZATION_SIGNATURE_DOMAINS = Object.freeze({
  item: ORG_ITEM_SIGNING_DOMAIN,
  grant: ORG_GRANT_SIGNING_DOMAIN,
  memberKey: ORG_MEMBER_SIGNING_DOMAIN,
});

export function stableCanonicalize(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(stableCanonicalize).join(',')}]`;
  if (typeof value !== 'object') return 'null';
  const pairs = Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableCanonicalize(value[key])}`);
  return `{${pairs.join(',')}}`;
}

export function organizationSigningText(domain, value) {
  return `${domain}\n${stableCanonicalize(value)}`;
}
