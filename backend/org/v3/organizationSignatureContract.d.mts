export const ORGANIZATION_SIGNATURE_DOMAINS: Readonly<{
  item: 'zerokey-org-item-envelope-v3-signature';
  grant: 'zerokey-org-vault-grant-v3-signature';
  memberKey: 'zerokey-org-member-key-registration-v1';
}>;
type OrganizationSignatureDomain = (typeof ORGANIZATION_SIGNATURE_DOMAINS)[keyof typeof ORGANIZATION_SIGNATURE_DOMAINS];
export function stableCanonicalize(value: unknown): string;
export function organizationSigningText(domain: OrganizationSignatureDomain, value: unknown): string;
