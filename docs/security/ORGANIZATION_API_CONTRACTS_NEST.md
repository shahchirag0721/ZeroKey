# ZeroKey Organization API Contracts (NestJS)

Version: Draft v1  
Style: NestJS controller + DTO contract shape

## 1) Controller Layout

- `@Controller('orgs')` -> `OrgsController`
- `@Controller('orgs/:orgId')` -> sub-resources (vaults, members, policies)
- `@Controller('orgs/invites')` -> invite acceptance

Guards:

- `AuthGuard`
- `OrgMembershipGuard`
- `OrgPermissionGuard`
- `StepUpGuard` (policy-triggered sensitive routes; e.g. `org_policy_update`, `org_member_offboard`)

## 2) DTO Contracts

## 2.1 Create Organization

```ts
export class CreateOrganizationDto {
  name!: string;
  slug!: string;
  initialSettings?: {
    timezone?: string;
  };
  encryptedOrgMetadata!: string;
  ownerBootstrapGrantPackage!: string;
  defaultVaultBootstrap!: {
    nameEncrypted: string;
    descriptionEncrypted?: string;
    grantCiphertext: string;
    grantVersion: number;
  };
}
```

```ts
@Post()
createOrganization(@Body() dto: CreateOrganizationDto): Promise<{
  organizationId: string;
  ownerMemberId: string;
  defaultVaultId: string;
  status: 'active';
}>
```

## 2.2 Invite Member

```ts
export class CreateOrgInviteDto {
  email!: string;
  role!: 'owner' | 'admin' | 'manager' | 'member' | 'guest';
  groupIds?: string[];
  vaultAssignments?: Array<{
    vaultId: string;
    canRead: boolean;
    canWrite: boolean;
    canManage: boolean;
    canExport: boolean;
  }>;
}
```

```ts
@Post(':orgId/invites')
createInvite(@Param('orgId') orgId: string, @Body() dto: CreateOrgInviteDto): Promise<{
  inviteId: string;
  status: 'pending';
  expiresAt: string;
}>
```

## 2.3 Accept Invite

```ts
export class AcceptOrgInviteDto {
  inviteToken!: string;
  deviceRegistrationMaterial!: {
    deviceId: string;
    publicKey: string;
  };
  membershipProof?: string;
}
```

```ts
@Post('invites/accept')
acceptInvite(@Body() dto: AcceptOrgInviteDto): Promise<{
  organizationId: string;
  memberId: string;
  appliedGroupIds: string[];
  appliedVaultPermissionCount: number;
  grantFetchEligible: boolean;
}>
```

## 2.3a Role Matrix

```ts
@Get(':orgId/roles/matrix')
getRoleMatrix(@Param('orgId') orgId: string): Promise<{
  actorRole: 'owner' | 'admin' | 'manager' | 'member' | 'guest';
  roles: Array<{
    role: 'owner' | 'admin' | 'manager' | 'member' | 'guest';
    canAssign: Array<'owner' | 'admin' | 'manager' | 'member' | 'guest'>;
    capabilities: string[];
  }>;
}>
```

## 2.3b Update Member Role

```ts
export class UpdateOrgMemberRoleDto {
  role!: 'owner' | 'admin' | 'manager' | 'member' | 'guest';
}
```

```ts
@Put(':orgId/members/:memberId/role')
updateMemberRole(
  @Param('orgId') orgId: string,
  @Param('memberId') memberId: string,
  @Body() dto: UpdateOrgMemberRoleDto,
): Promise<{
  memberId: string;
  role: 'owner' | 'admin' | 'manager' | 'member' | 'guest';
  status: string;
  updatedAt: string;
}>
```

## 2.4 Issue Access Grant

```ts
export class IssueOrgGrantDto {
  memberId!: string;
  vaultId!: string;
  grantVersion?: number;
  grantCiphertext!: string;
}
```

```ts
@Post(':orgId/grants')
issueGrant(@Param('orgId') orgId: string, @Body() dto: IssueOrgGrantDto): Promise<{
  grantId: string;
  status: 'active';
  grantVersion: number;
}>
```

`grantVersion` is optional in request; when absent backend assigns next version for the member-vault pair.

`grantCiphertext` must be a v2 provenance envelope:

- `kind = organization-member-grant-envelope-v2`
- `scope = organization-vault-grant`
- `alg = AES-256-GCM`
- `provenance` includes:
  - `organizationId`
  - `vaultId`
  - `memberId`
  - `hierarchySchemaVersion`
  - `organizationRootKeyVersion`
  - `vaultKeyVersion`
  - `grantVersion`

## 2.4f Pending Grant Issuance Queue

```ts
@Get(':orgId/grants/pending-issuance')
listPendingGrantIssuance(
  @Param('orgId') orgId: string,
): Promise<{
  pending: Array<{
    memberId: string;
    memberRole: string;
    memberEmail: string;
    vaultId: string;
    vaultNameEncrypted: string;
    vaultDescriptionEncrypted: string | null;
    vaultStatus: string;
    permissions: {
      canRead: boolean;
      canWrite: boolean;
      canManage: boolean;
      canExport: boolean;
    };
    reason: 'no_active_grant';
  }>;
  total: number;
}>
```

## 2.4a Create Shared Vault

```ts
export class CreateOrgVaultDto {
  nameEncrypted!: string;
  descriptionEncrypted?: string;
}
```

```ts
@Post(':orgId/vaults')
createVault(
  @Param('orgId') orgId: string,
  @Body() dto: CreateOrgVaultDto,
): Promise<{
  id: string;
  nameEncrypted: string;
  descriptionEncrypted: string | null;
  status: 'active';
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>
```

## 2.4b Update Shared Vault

```ts
export class UpdateOrgVaultDto {
  nameEncrypted?: string;
  descriptionEncrypted?: string | null;
  status?: 'active' | 'archived';
}
```

```ts
@Put(':orgId/vaults/:vaultId')
updateVault(
  @Param('orgId') orgId: string,
  @Param('vaultId') vaultId: string,
  @Body() dto: UpdateOrgVaultDto,
): Promise<{
  id: string;
  nameEncrypted: string;
  descriptionEncrypted: string | null;
  status: 'active' | 'archived';
  archivedAt: string | null;
  updatedAt: string;
}>
```

## 2.4c List Vault Permissions

```ts
@Get(':orgId/security/key-hierarchy')
getKeyHierarchy(
  @Param('orgId') orgId: string,
): Promise<{
  organizationId: string;
  keyHierarchy: {
    schemaVersion: number;
    itemEnvelope: {
      ciphertextVersion: number;
      ciphertextKind: string;
      wrapHintVersion: number;
      wrapHintKind: string;
    };
    organizationRootKey: {
      keyVersion: number;
      status: 'active' | 'rotation_required' | 'rotated' | 'archived';
      bootstrapKind: string;
      bootstrapVersion: number;
      keyHint: string;
      createdAt: string;
      lastRotatedAt: string;
      rotatedByMemberId: string;
      rotationReason: string;
    };
    updatedAt: string;
    vaultKeys: Array<{
      vaultId: string;
      keyVersion: number;
      status: 'active' | 'rotation_required' | 'rotated' | 'archived';
      createdAt: string;
      updatedAt: string;
      lastRotatedAt: string;
      rotationRequiredAt: string;
      rotatedByMemberId: string;
      rotationReason: string;
      grantKind: string;
      grantVersion: number;
      grantProvenanceDigest: string;
      grantProvenanceVersion: number;
      grantProvenanceIssuedAt: string;
      grantProvenanceMemberId: string;
      grantProvenanceEnvelopeKind: string;
      grantProvenanceGrantVersion: number;
      wrapHintKind: string;
      wrapHintVersion: number;
    }>;
  };
}>
```

```ts
export class RotateOrgVaultKeyStateDto {
  reason?: string;
}
```

```ts
@Post(':orgId/vaults/:vaultId/rotate-key-state')
@RequireStepUp('org_vault_key_rotate')
rotateVaultKeyState(
  @Param('orgId') orgId: string,
  @Param('vaultId') vaultId: string,
  @Body() dto: RotateOrgVaultKeyStateDto,
): Promise<{
  vaultId: string;
  keyVersion: number;
  status: 'active' | 'rotation_required' | 'rotated' | 'archived';
  lastRotatedAt: string;
  updatedAt: string;
}>
```

## 2.4d List Vault Permissions

```ts
@Get(':orgId/vaults/:vaultId/permissions')
listVaultPermissions(
  @Param('orgId') orgId: string,
  @Param('vaultId') vaultId: string,
): Promise<{
  vaultId: string;
  permissions: Array<{
    id: string;
    subjectType: 'member' | 'group';
    subjectId: string;
    canRead: boolean;
    canWrite: boolean;
    canManage: boolean;
    canExport: boolean;
    subject:
      | {
        kind: 'member';
        memberId: string;
        userId: string;
        role: string;
        status: string;
        email: string;
      }
      | {
        kind: 'group';
        id: string;
        name: string;
        description: string | null;
      }
      | null;
    createdAt: string;
    updatedAt: string;
  }>;
}>
```

## 2.4e Upsert Vault Permission

```ts
export class UpsertOrgVaultPermissionDto {
  subjectType!: 'member' | 'group';
  subjectId!: string;
  canRead!: boolean;
  canWrite!: boolean;
  canManage!: boolean;
  canExport!: boolean;
}
```

```ts
@Put(':orgId/vaults/:vaultId/permissions')
upsertVaultPermission(
  @Param('orgId') orgId: string,
  @Param('vaultId') vaultId: string,
  @Body() dto: UpsertOrgVaultPermissionDto,
): Promise<{
  id: string;
  vaultId: string;
  subjectType: 'member' | 'group';
  subjectId: string;
  canRead: boolean;
  canWrite: boolean;
  canManage: boolean;
  canExport: boolean;
  updatedAt: string;
}>
```

## 2.4f Remove Vault Permission

```ts
@Delete(':orgId/vaults/:vaultId/permissions/:subjectType/:subjectId')
removeVaultPermission(
  @Param('orgId') orgId: string,
  @Param('vaultId') vaultId: string,
  @Param('subjectType') subjectType: 'member' | 'group',
  @Param('subjectId') subjectId: string,
): Promise<{
  vaultId: string;
  subjectType: 'member' | 'group';
  subjectId: string;
  status: 'removed';
}>
```

## 2.5 Create Shared Item

```ts
export class CreateOrgItemDto {
  type!: string;
  ciphertext!: string;
  wrappedItemKey!: string;
}

`wrappedItemKey` is validated as `organization-item-wrap-hint` v2 and must carry binding fields:

- `organizationId`
- `vaultId`
- `binding.hierarchySchemaVersion`
- `binding.organizationRootKeyVersion`
- `binding.vaultKeyVersion`
- `binding.grantVersion`
- `binding.grantProvenanceDigest` (when vault state provides one)
```

```ts
@Post(':orgId/vaults/:vaultId/items')
createItem(
  @Param('orgId') orgId: string,
  @Param('vaultId') vaultId: string,
  @Body() dto: CreateOrgItemDto,
): Promise<{
  itemId: string;
  itemVersion: number;
}>
```

## 2.6 Update Shared Item

```ts
export class UpdateOrgItemDto {
  ciphertext!: string;
  wrappedItemKey!: string;
  itemVersion!: number;
}
```

```ts
@Put(':orgId/items/:itemId')
updateItem(
  @Param('orgId') orgId: string,
  @Param('itemId') itemId: string,
  @Body() dto: UpdateOrgItemDto,
): Promise<{
  id: string;
  itemVersion: number;
  updatedAt: string;
}>
```

## 2.7 Offboard Member

```ts
export class OffboardOrgMemberDto {
  reason!: string;
  rotateAffectedVaults?: boolean;
}
```

```ts
@Post(':orgId/members/:memberId/offboard')
offboardMember(
  @Param('orgId') orgId: string,
  @Param('memberId') memberId: string,
  @Body() dto: OffboardOrgMemberDto,
): Promise<{
  memberId: string;
  status: 'removed';
  sessionsRevoked: boolean;
  grantFetchBlocked: boolean;
  rotationRequiredVaultIds: string[];
}>
```

## 2.8 Update Policies

```ts
export class UpdateOrgPoliciesDto {
  requireMfa!: boolean;
  requireAdminPasskey!: boolean;
  requireStepUpForExport!: boolean;
  restrictExternalSharing!: boolean;
  restrictQuickUnlock!: boolean;
  sessionTimeoutMinutes!: number;
  requireDeviceApproval!: boolean;
}
```

```ts
@Put(':orgId/policies')
updatePolicies(
  @Param('orgId') orgId: string,
  @Body() dto: UpdateOrgPoliciesDto,
): Promise<{
  organizationId: string;
  updatedAt: string;
}>
```

## 2.9 List Members

```ts
@Get(':orgId/members')
listMembers(@Param('orgId') orgId: string): Promise<{
  members: Array<{
    id: string;
    userId: string;
    email: string;
    role: 'owner' | 'admin' | 'manager' | 'member' | 'guest';
    status: string;
    joinedAt: string | null;
    lastActiveAt: string | null;
    groupCount: number;
    activeGrantCount: number;
    createdAt: string;
    updatedAt: string;
  }>;
  stats: {
    total: number;
    active: number;
    pending: number;
    suspended: number;
    removed: number;
  };
}>
```

## 2.10 Get Policies

```ts
@Get(':orgId/policies')
getPolicies(@Param('orgId') orgId: string): Promise<{
  organizationId: string;
  policy: {
    requireMfa: boolean;
    requireAdminPasskey: boolean;
    requireStepUpForExport: boolean;
    restrictExternalSharing: boolean;
    restrictQuickUnlock: boolean;
    sessionTimeoutMinutes: number;
    requireDeviceApproval: boolean;
  };
  updatedAt: string | null;
}>
```

## 2.11 List Activity Logs

```ts
@Get(':orgId/activity')
listActivity(
  @Param('orgId') orgId: string,
  @Query('limit') limit?: number,
  @Query('before') before?: string,
): Promise<{
  events: Array<{
    id: string;
    actionType: string;
    targetType: string | null;
    targetId: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
    actor: {
      memberId: string;
      role: string;
      email: string;
    } | null;
  }>;
  nextBefore: string | null;
}>
```

## 2.12 Groups CRUD

```ts
export class CreateOrgGroupDto {
  name!: string;
  description?: string;
}
```

```ts
@Post(':orgId/groups')
createGroup(
  @Param('orgId') orgId: string,
  @Body() dto: CreateOrgGroupDto,
): Promise<{
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}>
```

```ts
export class UpdateOrgGroupDto {
  name?: string;
  description?: string;
}
```

```ts
@Put(':orgId/groups/:groupId')
updateGroup(
  @Param('orgId') orgId: string,
  @Param('groupId') groupId: string,
  @Body() dto: UpdateOrgGroupDto,
): Promise<{
  id: string;
  name: string;
  description: string | null;
  updatedAt: string;
}>
```

```ts
@Delete(':orgId/groups/:groupId')
deleteGroup(
  @Param('orgId') orgId: string,
  @Param('groupId') groupId: string,
): Promise<{
  id: string;
  status: 'deleted';
}>
```

```ts
@Get(':orgId/groups')
listGroups(@Param('orgId') orgId: string): Promise<{
  groups: Array<{
    id: string;
    name: string;
    description: string | null;
    memberCount: number;
    members: Array<{
      memberId: string;
      userId: string;
      role: string;
      status: string;
      email: string;
    }>;
    createdAt: string;
    updatedAt: string;
  }>;
}>
```

## 2.13 Group Membership Mapping

```ts
export class AssignOrgGroupMemberDto {
  memberId!: string;
}
```

```ts
@Post(':orgId/groups/:groupId/members')
assignGroupMember(
  @Param('orgId') orgId: string,
  @Param('groupId') groupId: string,
  @Body() dto: AssignOrgGroupMemberDto,
): Promise<{
  groupId: string;
  memberId: string;
  status: 'assigned';
}>
```

```ts
@Delete(':orgId/groups/:groupId/members/:memberId')
removeGroupMember(
  @Param('orgId') orgId: string,
  @Param('groupId') groupId: string,
  @Param('memberId') memberId: string,
): Promise<{
  groupId: string;
  memberId: string;
  status: 'removed';
}>
```

## 3) Response Rules

- never return decrypted secret material
- return ciphertext and operational metadata only
- map authorization failures to `ForbiddenException`
- map policy step-up requirement to `403` with machine code `ORG_POLICY_STEP_UP_REQUIRED`
