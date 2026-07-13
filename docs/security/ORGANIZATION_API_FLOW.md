# ZeroKey Organization API Flow

Version: Draft v2  
Scope: Build-ready API lifecycle based on Organization implementation blueprint

## 1) API Base

Canonical base:

- `/api/orgs`

## 2) Core Flows

### 2.1 Create Organization

Endpoint:

- `POST /api/orgs`

Request (high level):

- `name`
- `initial_settings`
- `encrypted_org_metadata`
- `owner_bootstrap_grant_package`
- `default_vault_bootstrap`

Client steps:

1. generate ORK
2. generate default SVK
3. encrypt org metadata
4. create owner grant ciphertext

Server stores:

- org record
- encrypted metadata
- default vault
- owner membership
- owner grant package

### 2.2 Invite Member

Endpoint:

- `POST /api/orgs/:orgId/invites`

Request:

- `email`
- `role`
- `groupIds[]` (optional)
- `vaultAssignments[]` (optional)

Server:

- creates invite record
- stores `invite_token_hash`
- sends invite email

### 2.3 Accept Invite

Endpoint:

- `POST /api/orgs/invites/accept`

Request:

- `invite_token`
- `device_registration_material`
- `membership_proof`

Server:

- verifies invite hash
- activates pending membership
- auto-applies scoped `groupIds` and `vaultAssignments` from invite payload where valid
- returns grant-fetch eligibility plus applied scope summary

### 2.3a Role Matrix

Endpoint:

- `GET /api/orgs/:orgId/roles/matrix`

Response:

- actor role
- assignable roles per role
- capability list per role

### 2.3b Update Member Role

Endpoint:

- `PUT /api/orgs/:orgId/members/:memberId/role`

Request:

- `role`

Server:

- validates actor-role assignment policy
- protects owner-role transitions
- logs role-change audit event

### 2.4 Issue Access Grant

Endpoint:

- `POST /api/orgs/:orgId/grants`

Request:

- `organization_member_id`
- `vault_id`
- `grant_ciphertext`
- `grant_version` (optional; server may auto-increment)

Server:

- validates v2 grant envelope provenance against current key hierarchy
- enforces `organizationId/vaultId/memberId` and ORK/SVK/grant version binding
- stores encrypted grant package
- updates vault key-state provenance digest (`grantProvenanceDigest`) for downstream IK wrap binding
- marks access active

### 2.4a Pending Grant Issuance Queue

Endpoint:

- `GET /api/orgs/:orgId/grants/pending-issuance`

Server:

- computes effective member access scope from member + group vault permission mappings
- compares scope against active encrypted access grants
- returns unresolved member-vault pairs requiring encrypted grant issuance

### 2.5 List Shared Vaults

Endpoint:

- `GET /api/orgs/:orgId/vaults`

Response:

- only authorized vault metadata references

### 2.5a Create Shared Vault

Endpoint:

- `POST /api/orgs/:orgId/vaults`

Request:

- `name_encrypted`
- `description_encrypted` (optional)

Server:

- creates shared vault record
- associates creator member id
- writes vault-created activity event

### 2.5b Update Shared Vault

Endpoint:

- `PUT /api/orgs/:orgId/vaults/:vaultId`

Request:

- `name_encrypted` (optional)
- `description_encrypted` (optional nullable)
- `status` (`active` or `archived`, optional)

Server:

- updates encrypted vault metadata
- applies archive/restore state
- writes vault-updated activity event

### 2.5b.1 Key Hierarchy Snapshot

Endpoint:

- `GET /api/orgs/:orgId/security/key-hierarchy`

Server:

- returns ORK/SVK key-state registry metadata
- available for active members (scoped to accessible vaults for non-privileged roles)
- includes item envelope version requirements
- includes per-vault key version/status (`active`, `rotation_required`, `rotated`, `archived`)
- includes latest verified grant provenance digest/version fields

### 2.5b.2 Rotate Vault Key State

Endpoint:

- `POST /api/orgs/:orgId/vaults/:vaultId/rotate-key-state`

Request:

- `reason` (optional)

Server:

- requires owner/admin role
- requires step-up (`org_vault_key_rotate`)
- increments vault key-state version metadata
- marks rotation timestamp + actor metadata
- logs `vault_key_state_rotated` event

### 2.5c Vault Permission Mapping

Endpoints:

- `GET /api/orgs/:orgId/vaults/:vaultId/permissions`
- `PUT /api/orgs/:orgId/vaults/:vaultId/permissions`
- `DELETE /api/orgs/:orgId/vaults/:vaultId/permissions/:subjectType/:subjectId`

Request (upsert):

- `subject_type` (`member` or `group`)
- `subject_id`
- `can_read`
- `can_write`
- `can_manage`
- `can_export`

Server:

- validates subject in same organization scope
- upserts or removes permission mapping row
- writes audit activity event for permission change

### 2.6 Create Shared Item

Endpoint:

- `POST /api/orgs/:orgId/vaults/:vaultId/items`

Request:

- `type`
- `ciphertext`
- `wrapped_item_key`

Client:

1. generates IK
2. encrypts payload
3. wraps IK with SVK
4. attaches v2 wrap-hint binding (`orgId`, `vaultId`, hierarchy version, ORK version, SVK version, grant version, provenance digest)

Server:

- validates wrap-hint binding against key-hierarchy state and latest grant provenance
- stores encrypted item
- writes activity log event

### 2.7 Read Shared Item

Endpoint:

- `GET /api/orgs/:orgId/items/:itemId`

Response:

- `ciphertext`
- `wrapped_item_key`
- operational metadata

Client:

- unwrap IK locally
- decrypt payload locally

### 2.8 Update Shared Item

Endpoint:

- `PUT /api/orgs/:orgId/items/:itemId`

Client:

- edits plaintext locally
- re-encrypts payload
- may reuse or rotate IK

Server:

- validates wrap-hint binding against key-hierarchy state and latest grant provenance
- updates item ciphertext
- writes item version row

### 2.9 Offboard Member

Endpoint:

- `POST /api/orgs/:orgId/members/:memberId/offboard`

Server:

- revokes org sessions
- revokes device trust
- blocks future grant fetch
- marks member removed
- marks affected vault key states as `rotation_required` (when rotate flag is enabled)

Admin follow-up (client-driven):

- rotate affected SVKs
- reissue grants for remaining members

### 2.10 Update Policy

Endpoint:

- `PUT /api/orgs/:orgId/policies`

Sensitive policy updates requiring step-up:

- export policy change
- owner role changes
- continuity policy change
- quick unlock bypass/restriction changes
- sharing restriction removal

## 3) Data Classification Rules

### Encrypted (client-side)

- shared vault names
- item payload fields (title/username/password/notes/custom/TOTP)
- attachment contents
- private org metadata
- continuity package
- member grant packages

### Hashed (server-stored hash only)

- invite token
- admin approval code
- recovery approval code
- one-time acceptance code

Recommended hashing:

- Argon2id
- bcrypt only for migration compatibility

### Plain Operational Metadata

- org/vault/member IDs
- role/status flags
- timestamps
- version numbers
- deletion markers
- ciphertext references
- counters

## 4) Offboarding Security Chain

1. suspend/remove member
2. revoke active sessions
3. revoke device trust
4. block grant fetch
5. rotate affected SVK(s)
6. reissue grant packages
7. log full audit chain

## 5) Non-Negotiable API Constraints

- no endpoint returns decrypted secrets
- all write endpoints enforce role + vault scope checks
- revoked/suspended members cannot retrieve grants
- high-risk actions require step-up enforcement state
- audit logging for security-critical actions must be guaranteed

## 6) Implementation Status (2026-03-23)

Implemented in backend (Express + Prisma):

- `GET /api/orgs`
- `POST /api/orgs`
- `POST /api/orgs/:orgId/invites`
- `POST /api/orgs/invites/accept`
- `GET /api/orgs/:orgId/roles/matrix`
- `PUT /api/orgs/:orgId/members/:memberId/role`
- `POST /api/orgs/:orgId/grants`
- `GET /api/orgs/:orgId/grants/pending-issuance`
- `GET /api/orgs/:orgId/vaults`
- `POST /api/orgs/:orgId/vaults`
- `PUT /api/orgs/:orgId/vaults/:vaultId`
- `GET /api/orgs/:orgId/security/key-hierarchy`
- `POST /api/orgs/:orgId/vaults/:vaultId/rotate-key-state`
- `GET /api/orgs/:orgId/vaults/:vaultId/permissions`
- `PUT /api/orgs/:orgId/vaults/:vaultId/permissions`
- `DELETE /api/orgs/:orgId/vaults/:vaultId/permissions/:subjectType/:subjectId`
- `GET /api/orgs/:orgId/members`
- `GET /api/orgs/:orgId/groups`
- `GET /api/orgs/:orgId/policies`
- `GET /api/orgs/:orgId/activity`
- `POST /api/orgs/:orgId/groups`
- `PUT /api/orgs/:orgId/groups/:groupId`
- `DELETE /api/orgs/:orgId/groups/:groupId`
- `POST /api/orgs/:orgId/groups/:groupId/members`
- `DELETE /api/orgs/:orgId/groups/:groupId/members/:memberId`
- `POST /api/orgs/:orgId/vaults/:vaultId/items`
- `GET /api/orgs/:orgId/items/:itemId`
- `PUT /api/orgs/:orgId/items/:itemId`
- `POST /api/orgs/:orgId/members/:memberId/offboard`
- `PUT /api/orgs/:orgId/policies`

Step-up enforced routes:

- `POST /api/orgs/:orgId/members/:memberId/offboard` -> `org_member_offboard`
- `PUT /api/orgs/:orgId/policies` -> `org_policy_update`
- `POST /api/orgs/:orgId/vaults/:vaultId/rotate-key-state` -> `org_vault_key_rotate`

Implemented in frontend (Organization V2 page):

- live org list + org selection via `GET /api/orgs`
- org creation form via `POST /api/orgs`
- shared vault list via `GET /api/orgs/:orgId/vaults`
- members tab data via `GET /api/orgs/:orgId/members`
- groups tab data/actions via `GET/POST/PUT/DELETE /api/orgs/:orgId/groups*`
- policy tab preload/refresh via `GET /api/orgs/:orgId/policies`
- key hierarchy panel via `GET /api/orgs/:orgId/security/key-hierarchy`
- audit logs tab via `GET /api/orgs/:orgId/activity`
- invite form via `POST /api/orgs/:orgId/invites`
- policy save via `PUT /api/orgs/:orgId/policies` (step-up aware)
- offboarding action via `POST /api/orgs/:orgId/members/:memberId/offboard` (step-up aware)
- vault key-state rotate via `POST /api/orgs/:orgId/vaults/:vaultId/rotate-key-state` (step-up aware)

Required setup commands:

1. `npm run prisma:validate`
2. `npm run prisma:generate`
3. `npm exec prisma db push`
