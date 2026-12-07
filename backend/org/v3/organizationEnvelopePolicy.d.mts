export const ORGANIZATION_ENVELOPE_V3: Readonly<{
  version: 3;
  algorithm: 'AES-256-GCM';
  itemKind: 'zerokey-org-item-envelope-v3';
  itemScope: 'organization-item';
  grantKind: 'zerokey-org-vault-grant-v3';
  grantScope: 'organization-vault-grant';
  runtimeKind: 'zerokey-org-runtime-v3';
  executionMode: 'organization_ork_svk_itemkey';
  grantWrapFormat: 'x25519-hkdf-sha256-aesgcm-v1';
  maxItemEncodedLength: number;
  maxGrantEncodedLength: number;
}>;
export function hasOrganizationRuntimeProfile(runtime: unknown): boolean;
