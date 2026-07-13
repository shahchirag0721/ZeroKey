# ZeroKey Organization API Contracts (Express)

Version: Draft v1  
Style: Express route contracts with request/response DTO shape

## 1) Router Mount

- `app.use('/api/orgs', orgRoutes)`

All protected routes require:

- authenticated session
- org membership check
- role/scope authorization

## 2) Contract Set

## 2.0 List Organizations (Current User)

- `GET /api/orgs`

Response `200`:

```json
{
  "organizations": [
    {
      "id": "org_uuid",
      "name": "Acme Security",
      "slug": "acme-security",
      "status": "active",
      "role": "owner",
      "memberId": "org_member_uuid",
      "memberStatus": "active",
      "createdAt": "2026-03-23T09:00:00.000Z",
      "updatedAt": "2026-03-23T09:00:00.000Z"
    }
  ]
}
```

## 2.1 Create Organization

- `POST /api/orgs`

Request body:

```json
{
  "name": "Acme Security",
  "slug": "acme-security",
  "initialSettings": {
    "timezone": "Asia/Calcutta"
  },
  "encryptedOrgMetadata": "base64-ciphertext",
  "ownerBootstrapGrantPackage": "base64-ciphertext",
  "defaultVaultBootstrap": {
    "nameEncrypted": "base64-ciphertext",
    "descriptionEncrypted": "base64-ciphertext",
    "grantCiphertext": "base64-ciphertext",
    "grantVersion": 1
  }
}
```

Response `201`:

```json
{
  "organizationId": "org_uuid",
  "ownerMemberId": "org_member_uuid",
  "defaultVaultId": "vault_uuid",
  "status": "active"
}
```

Notes:

- `encryptedOrgMetadata`, `ownerBootstrapGrantPackage`, and `defaultVaultBootstrap.*` are validated as base64 ciphertext fields.

## 2.2 Invite Member

- `POST /api/orgs/:orgId/invites`

Request body:

```json
{
  "email": "user@acme.com",
  "role": "member",
  "groupIds": ["group_uuid"],
  "vaultAssignments": [
    {
      "vaultId": "vault_uuid",
      "canRead": true,
      "canWrite": true,
      "canManage": false,
      "canExport": false
    }
  ]
}
```

Response `201`:

```json
{
  "inviteId": "invite_uuid",
  "status": "pending",
  "expiresAt": "2026-03-29T10:00:00.000Z"
}
```

Dev note:

- in non-production mode, API may return an additional `inviteToken` field for local integration testing.
- invite `groupIds` and `vaultAssignments` are stored as scoped mapping payload and auto-applied when invite is accepted.

## 2.3 Accept Invite

- `POST /api/orgs/invites/accept`

Request body:

```json
{
  "inviteToken": "raw_invite_token",
  "deviceRegistrationMaterial": {
    "deviceId": "device_abc",
    "publicKey": "base64url_public_key"
  },
  "membershipProof": "optional_attestation_payload"
}
```

Response `200`:

```json
{
  "organizationId": "org_uuid",
  "memberId": "org_member_uuid",
  "appliedGroupIds": ["group_uuid"],
  "appliedVaultPermissionCount": 1,
  "grantFetchEligible": true
}
```

## 2.3a Role Matrix

- `GET /api/orgs/:orgId/roles/matrix`

Response `200`:

```json
{
  "actorRole": "admin",
  "roles": [
    {
      "role": "admin",
      "canAssign": ["manager", "member", "guest"],
      "capabilities": [
        "invite_remove_members",
        "manage_vault_access",
        "manage_groups"
      ]
    }
  ]
}
```

## 2.3b Update Member Role

- `PUT /api/orgs/:orgId/members/:memberId/role`

Request body:

```json
{
  "role": "manager"
}
```

Response `200`:

```json
{
  "memberId": "org_member_uuid",
  "role": "manager",
  "status": "active",
  "updatedAt": "2026-03-23T11:30:00.000Z"
}
```

## 2.4 Issue Access Grant

- `POST /api/orgs/:orgId/grants`

Request body:

```json
{
  "memberId": "org_member_uuid",
  "vaultId": "vault_uuid",
  "grantVersion": 2,
  "grantCiphertext": "base64-ciphertext"
}
```

Notes:

- `grantCiphertext` must be a `v2` envelope with:
  - `kind = organization-member-grant-envelope-v2`
  - `scope = organization-vault-grant`
  - `alg = AES-256-GCM`
  - provenance fields: `organizationId`, `vaultId`, `memberId`, `hierarchySchemaVersion`, `organizationRootKeyVersion`, `vaultKeyVersion`, `grantVersion`
- backend verifies provenance against current key-hierarchy state before persisting.
- `grantVersion` is still accepted, but must match envelope provenance.

Response `201`:

```json
{
  "grantId": "grant_uuid",
  "status": "active",
  "grantVersion": 2
}
```

## 2.4a Pending Grant Issuance Queue

- `GET /api/orgs/:orgId/grants/pending-issuance`

Response `200`:

```json
{
  "pending": [
    {
      "memberId": "org_member_uuid",
      "memberRole": "member",
      "memberEmail": "member@acme.com",
      "vaultId": "vault_uuid",
      "vaultNameEncrypted": "base64-ciphertext",
      "vaultDescriptionEncrypted": "base64-ciphertext",
      "vaultStatus": "active",
      "permissions": {
        "canRead": true,
        "canWrite": true,
        "canManage": false,
        "canExport": false
      },
      "reason": "no_active_grant"
    }
  ],
  "total": 1
}
```

## 2.5 List Shared Vaults

- `GET /api/orgs/:orgId/vaults`

Response `200`:

```json
{
  "vaults": [
    {
      "id": "vault_uuid",
      "nameEncrypted": "base64-ciphertext",
      "descriptionEncrypted": "base64-ciphertext",
      "status": "active",
      "permissions": {
        "canRead": true,
        "canWrite": false,
        "canManage": false,
        "canExport": false
      },
      "archivedAt": null,
      "createdAt": "2026-03-22T08:00:00.000Z",
      "updatedAt": "2026-03-22T08:00:00.000Z"
    }
  ]
}
```

## 2.5a Create Shared Vault

- `POST /api/orgs/:orgId/vaults`

Request body:

```json
{
  "nameEncrypted": "base64-ciphertext",
  "descriptionEncrypted": "base64-ciphertext"
}
```

Response `201`:

```json
{
  "id": "vault_uuid",
  "nameEncrypted": "base64-ciphertext",
  "descriptionEncrypted": "base64-ciphertext",
  "status": "active",
  "archivedAt": null,
  "createdAt": "2026-03-23T10:00:00.000Z",
  "updatedAt": "2026-03-23T10:00:00.000Z"
}
```

## 2.5b Update Shared Vault

- `PUT /api/orgs/:orgId/vaults/:vaultId`

Request body (any one or more fields):

```json
{
  "nameEncrypted": "base64-ciphertext",
  "descriptionEncrypted": "base64-ciphertext",
  "status": "archived"
}
```

Response `200`:

```json
{
  "id": "vault_uuid",
  "nameEncrypted": "base64-ciphertext",
  "descriptionEncrypted": "base64-ciphertext",
  "status": "archived",
  "archivedAt": "2026-03-23T10:20:00.000Z",
  "updatedAt": "2026-03-23T10:20:00.000Z"
}
```

## 2.5b.1 Key Hierarchy Snapshot

- `GET /api/orgs/:orgId/security/key-hierarchy`

Access notes:

- active members can read key hierarchy metadata
- non-privileged members receive only vault rows they can access

Response `200`:

```json
{
  "organizationId": "org_uuid",
  "keyHierarchy": {
    "schemaVersion": 1,
    "itemEnvelope": {
      "ciphertextVersion": 2,
      "ciphertextKind": "organization-item-envelope-v2",
      "wrapHintVersion": 2,
      "wrapHintKind": "organization-item-wrap-hint"
    },
    "organizationRootKey": {
      "keyVersion": 1,
      "status": "active",
      "bootstrapKind": "owner-bootstrap-grant",
      "bootstrapVersion": 1,
      "keyHint": "base64-hint",
      "createdAt": "2026-04-01T10:00:00.000Z",
      "lastRotatedAt": "",
      "rotatedByMemberId": "",
      "rotationReason": ""
    },
    "updatedAt": "2026-04-01T10:00:00.000Z",
    "vaultKeys": [
      {
        "vaultId": "vault_uuid",
        "keyVersion": 1,
        "status": "active",
        "createdAt": "2026-04-01T10:00:00.000Z",
        "updatedAt": "2026-04-01T10:00:00.000Z",
        "lastRotatedAt": "",
        "rotationRequiredAt": "",
        "rotatedByMemberId": "",
        "rotationReason": "",
        "grantKind": "default-vault-grant",
        "grantVersion": 1,
        "grantProvenanceDigest": "sha256-base64url",
        "grantProvenanceVersion": 2,
        "grantProvenanceIssuedAt": "2026-04-01T10:00:00.000Z",
        "grantProvenanceMemberId": "org_member_uuid",
        "grantProvenanceEnvelopeKind": "organization-member-grant-envelope-v2",
        "grantProvenanceGrantVersion": 1,
        "wrapHintKind": "organization-item-wrap-hint",
        "wrapHintVersion": 2
      }
    ]
  }
}
```

## 2.5b.2 Rotate Vault Key State

- `POST /api/orgs/:orgId/vaults/:vaultId/rotate-key-state`

Requires:

- owner/admin role
- step-up challenge (`org_vault_key_rotate`)

Request body:

```json
{
  "reason": "offboarding_rotation"
}
```

Response `200`:

```json
{
  "vaultId": "vault_uuid",
  "keyVersion": 2,
  "status": "rotated",
  "lastRotatedAt": "2026-04-01T11:15:00.000Z",
  "updatedAt": "2026-04-01T11:15:00.000Z"
}
```

## 2.5c List Vault Permissions

- `GET /api/orgs/:orgId/vaults/:vaultId/permissions`

Response `200`:

```json
{
  "vaultId": "vault_uuid",
  "permissions": [
    {
      "id": "vault_perm_uuid",
      "subjectType": "member",
      "subjectId": "org_member_uuid",
      "canRead": true,
      "canWrite": true,
      "canManage": false,
      "canExport": false,
      "subject": {
        "kind": "member",
        "memberId": "org_member_uuid",
        "userId": "user_uuid",
        "role": "member",
        "status": "active",
        "email": "member@acme.com"
      },
      "createdAt": "2026-03-23T11:00:00.000Z",
      "updatedAt": "2026-03-23T11:00:00.000Z"
    }
  ]
}
```

## 2.5d Upsert Vault Permission

- `PUT /api/orgs/:orgId/vaults/:vaultId/permissions`

Request body:

```json
{
  "subjectType": "group",
  "subjectId": "group_uuid",
  "canRead": true,
  "canWrite": true,
  "canManage": false,
  "canExport": false
}
```

Response `200`:

```json
{
  "id": "vault_perm_uuid",
  "vaultId": "vault_uuid",
  "subjectType": "group",
  "subjectId": "group_uuid",
  "canRead": true,
  "canWrite": true,
  "canManage": false,
  "canExport": false,
  "updatedAt": "2026-03-23T11:10:00.000Z"
}
```

## 2.5e Remove Vault Permission

- `DELETE /api/orgs/:orgId/vaults/:vaultId/permissions/:subjectType/:subjectId`

Response `200`:

```json
{
  "vaultId": "vault_uuid",
  "subjectType": "member",
  "subjectId": "org_member_uuid",
  "status": "removed"
}
```

## 2.6 Create Shared Item

- `POST /api/orgs/:orgId/vaults/:vaultId/items`

Request body:

```json
{
  "type": "login",
  "ciphertext": "base64-ciphertext",
  "wrappedItemKey": "base64-ciphertext"
}
```

`wrappedItemKey` should be a `v2` `organization-item-wrap-hint` payload with strict binding fields:

- `organizationId`
- `vaultId`
- `binding.hierarchySchemaVersion`
- `binding.organizationRootKeyVersion`
- `binding.vaultKeyVersion`
- `binding.grantVersion`
- `binding.grantProvenanceDigest` (required when vault state has one)

Response `201`:

```json
{
  "itemId": "item_uuid",
  "itemVersion": 1
}
```

## 2.7 Read Shared Item

- `GET /api/orgs/:orgId/items/:itemId`

Response `200`:

```json
{
  "id": "item_uuid",
  "type": "login",
  "ciphertext": "base64-ciphertext",
  "wrappedItemKey": "base64-ciphertext",
  "itemVersion": 2,
  "updatedAt": "2026-03-22T09:00:00.000Z"
}
```

## 2.8 Update Shared Item

- `PUT /api/orgs/:orgId/items/:itemId`

Request body:

```json
{
  "ciphertext": "base64-ciphertext",
  "wrappedItemKey": "base64-ciphertext",
  "itemVersion": 3
}
```

`wrappedItemKey` follows the same v2 binding requirements as create.

Response `200`:

```json
{
  "id": "item_uuid",
  "itemVersion": 3,
  "updatedAt": "2026-03-22T09:15:00.000Z"
}
```

## 2.9 Offboard Member

- `POST /api/orgs/:orgId/members/:memberId/offboard`

Step-up behavior:

- route enforces `requireStepUp('org_member_offboard')`
- if session step-up is stale/missing, API returns `403` with:

```json
{
  "error": "Step-up authentication required.",
  "stepUpRequired": true,
  "action": "org_member_offboard"
}
```

Request body:

```json
{
  "reason": "employee_departure",
  "rotateAffectedVaults": true
}
```

Response `200`:

```json
{
  "memberId": "org_member_uuid",
  "status": "removed",
  "sessionsRevoked": true,
  "grantFetchBlocked": true,
  "rotationRequiredVaultIds": ["vault_uuid"]
}
```

## 2.10 Update Policies

- `PUT /api/orgs/:orgId/policies`

Step-up behavior:

- route enforces `requireStepUp('org_policy_update')`
- if step-up is not fresh, API returns `403` with machine-readable action:

```json
{
  "error": "Step-up authentication required.",
  "stepUpRequired": true,
  "action": "org_policy_update"
}
```

Request body:

```json
{
  "requireMfa": true,
  "requireAdminPasskey": true,
  "requireStepUpForExport": true,
  "restrictExternalSharing": true,
  "restrictQuickUnlock": true,
  "sessionTimeoutMinutes": 30,
  "requireDeviceApproval": true
}
```

Response `200`:

```json
{
  "organizationId": "org_uuid",
  "updatedAt": "2026-03-22T09:30:00.000Z"
}
```

## 2.11 List Organization Members

- `GET /api/orgs/:orgId/members`

Access:

- `owner` / `admin` / `manager`

Response `200`:

```json
{
  "members": [
    {
      "id": "org_member_uuid",
      "userId": "user_uuid",
      "email": "member@acme.com",
      "role": "member",
      "status": "active",
      "joinedAt": "2026-03-23T09:00:00.000Z",
      "lastActiveAt": "2026-03-23T10:00:00.000Z",
      "groupCount": 1,
      "activeGrantCount": 2,
      "createdAt": "2026-03-23T09:00:00.000Z",
      "updatedAt": "2026-03-23T10:00:00.000Z"
    }
  ],
  "stats": {
    "total": 3,
    "active": 3,
    "pending": 0,
    "suspended": 0,
    "removed": 0
  }
}
```

## 2.12 Get Organization Policies

- `GET /api/orgs/:orgId/policies`

Access:

- any active organization member

Response `200`:

```json
{
  "organizationId": "org_uuid",
  "policy": {
    "requireMfa": true,
    "requireAdminPasskey": false,
    "requireStepUpForExport": true,
    "restrictExternalSharing": false,
    "restrictQuickUnlock": true,
    "sessionTimeoutMinutes": 30,
    "requireDeviceApproval": false
  },
  "updatedAt": "2026-03-23T10:30:00.000Z"
}
```

## 2.13 List Organization Activity

- `GET /api/orgs/:orgId/activity?limit=50&before=2026-03-23T10:00:00.000Z`

Access:

- `owner` / `admin` / `manager`

Response `200`:

```json
{
  "events": [
    {
      "id": "activity_uuid",
      "actionType": "member_invited",
      "targetType": "organization_invite",
      "targetId": "invite_uuid",
      "metadata": {
        "role": "member"
      },
      "createdAt": "2026-03-23T10:00:00.000Z",
      "actor": {
        "memberId": "org_member_uuid",
        "role": "owner",
        "email": "owner@acme.com"
      }
    }
  ],
  "nextBefore": "2026-03-23T09:58:00.000Z"
}
```

## 2.14 List Groups

- `GET /api/orgs/:orgId/groups`

Access:

- `owner` / `admin` / `manager`

Response `200`:

```json
{
  "groups": [
    {
      "id": "group_uuid",
      "name": "Engineering",
      "description": "Platform team",
      "memberCount": 2,
      "members": [
        {
          "memberId": "org_member_uuid",
          "userId": "user_uuid",
          "role": "member",
          "status": "active",
          "email": "eng@acme.com"
        }
      ],
      "createdAt": "2026-03-23T10:00:00.000Z",
      "updatedAt": "2026-03-23T10:00:00.000Z"
    }
  ]
}
```

## 2.15 Create Group

- `POST /api/orgs/:orgId/groups`

Request body:

```json
{
  "name": "Engineering",
  "description": "Platform team"
}
```

Response `201`:

```json
{
  "id": "group_uuid",
  "name": "Engineering",
  "description": "Platform team",
  "createdAt": "2026-03-23T10:00:00.000Z",
  "updatedAt": "2026-03-23T10:00:00.000Z"
}
```

## 2.16 Update Group

- `PUT /api/orgs/:orgId/groups/:groupId`

Request body:

```json
{
  "name": "Engineering Core",
  "description": "Core platform team"
}
```

Response `200`:

```json
{
  "id": "group_uuid",
  "name": "Engineering Core",
  "description": "Core platform team",
  "updatedAt": "2026-03-23T10:10:00.000Z"
}
```

## 2.17 Delete Group

- `DELETE /api/orgs/:orgId/groups/:groupId`

Response `200`:

```json
{
  "id": "group_uuid",
  "status": "deleted"
}
```

## 2.18 Assign Group Member

- `POST /api/orgs/:orgId/groups/:groupId/members`

Request body:

```json
{
  "memberId": "org_member_uuid"
}
```

Response `201`:

```json
{
  "groupId": "group_uuid",
  "memberId": "org_member_uuid",
  "status": "assigned"
}
```

## 2.19 Remove Group Member

- `DELETE /api/orgs/:orgId/groups/:groupId/members/:memberId`

Response `200`:

```json
{
  "groupId": "group_uuid",
  "memberId": "org_member_uuid",
  "status": "removed"
}
```

## 3) Error Contract (All Endpoints)

Response shape:

```json
{
  "error": "human readable message",
  "code": "ORG_FORBIDDEN"
}
```

Suggested codes:

- `ORG_NOT_FOUND`
- `ORG_FORBIDDEN`
- `ORG_MEMBER_REVOKED`
- `ORG_POLICY_STEP_UP_REQUIRED`
- `ORG_INVITE_INVALID`
- `ORG_INVITE_EXPIRED`
- `ORG_VALIDATION_FAILED`
- `ORG_CONFLICT`
- `ORG_SCHEMA_NOT_READY`
