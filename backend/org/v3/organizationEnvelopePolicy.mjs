import {
  ORG_ENVELOPE_ALGORITHM, ORG_ENVELOPE_VERSION, ORG_EXECUTION_MODE, ORG_GRANT_KIND, ORG_GRANT_SCOPE,
  ORG_GRANT_WRAP_FORMAT, ORG_MAX_HIERARCHY_VERSION, ORG_MAX_ROOT_GENERATION, ORG_RUNTIME_KIND,
} from '../../../crypto/policy/generated-v1.mjs';

export const ORGANIZATION_ENVELOPE_V3 = Object.freeze({
  version: ORG_ENVELOPE_VERSION,
  algorithm: ORG_ENVELOPE_ALGORITHM,
  itemKind: 'zerokey-org-item-envelope-v3',
  itemScope: 'organization-item',
  grantKind: ORG_GRANT_KIND,
  grantScope: ORG_GRANT_SCOPE,
  runtimeKind: ORG_RUNTIME_KIND,
  executionMode: ORG_EXECUTION_MODE,
  grantWrapFormat: ORG_GRANT_WRAP_FORMAT,
  maxItemEncodedLength: 1024 * 1024,
  maxGrantEncodedLength: 128 * 1024,
});

export function hasOrganizationRuntimeProfile(runtime) {
  return runtime?.kind === ORGANIZATION_ENVELOPE_V3.runtimeKind
    && runtime.executionMode === ORGANIZATION_ENVELOPE_V3.executionMode
    && Number.isSafeInteger(runtime.hierarchySchemaVersion) && runtime.hierarchySchemaVersion >= 1
    && runtime.hierarchySchemaVersion <= ORG_MAX_HIERARCHY_VERSION
    && Number.isSafeInteger(runtime.organizationRootKeyVersion) && runtime.organizationRootKeyVersion >= 1
    && runtime.organizationRootKeyVersion <= ORG_MAX_ROOT_GENERATION;
}
