# ZeroKey Organization SQL Schema (Reference)

Version: Draft v1  
Source of truth: `backend/prisma/schema.prisma`  
Dialect style: PostgreSQL-flavored reference DDL

## Notes
- This file is a build/reference mapping for architecture and API review.
- Prisma migrations remain the authoritative execution path.
- Ciphertext fields are stored as `TEXT` in this reference.

## 1) Core Organization Tables

```sql
CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  created_by_user_id UUID NOT NULL,
  encrypted_private_metadata TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_organizations_status_created_at
  ON organizations(status, created_at);
```

```sql
CREATE TABLE organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  joined_at TIMESTAMPTZ NULL,
  last_active_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, user_id)
);

CREATE INDEX idx_org_members_org_role_status
  ON organization_members(organization_id, role, status);

CREATE INDEX idx_org_members_user_status
  ON organization_members(user_id, status);
```

```sql
CREATE TABLE organization_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, name)
);

CREATE INDEX idx_org_groups_org_created_at
  ON organization_groups(organization_id, created_at);
```

```sql
CREATE TABLE organization_group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES organization_groups(id) ON DELETE CASCADE,
  organization_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, organization_member_id)
);

CREATE INDEX idx_org_group_members_member
  ON organization_group_members(organization_member_id);
```

## 2) Shared Vault and Item Tables

```sql
CREATE TABLE organization_vaults (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name_encrypted TEXT NOT NULL,
  description_encrypted TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_by_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  archived_at TIMESTAMPTZ NULL,
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX idx_org_vaults_org_status_created_at
  ON organization_vaults(organization_id, status, created_at);
```

```sql
CREATE TABLE organization_vault_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vault_id UUID NOT NULL REFERENCES organization_vaults(id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL, -- member | group
  subject_id UUID NOT NULL,
  can_read BOOLEAN NOT NULL DEFAULT TRUE,
  can_write BOOLEAN NOT NULL DEFAULT FALSE,
  can_manage BOOLEAN NOT NULL DEFAULT FALSE,
  can_export BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (vault_id, subject_type, subject_id)
);

CREATE INDEX idx_org_vault_permissions_subject
  ON organization_vault_permissions(subject_type, subject_id);
```

```sql
CREATE TABLE organization_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  vault_id UUID NOT NULL REFERENCES organization_vaults(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  ciphertext TEXT NOT NULL,
  wrapped_item_key TEXT NOT NULL,
  item_version INTEGER NOT NULL DEFAULT 1,
  created_by_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE RESTRICT,
  updated_by_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ NULL
);

CREATE INDEX idx_org_items_org_vault_deleted
  ON organization_items(organization_id, vault_id, deleted_at);

CREATE INDEX idx_org_items_vault_updated_at
  ON organization_items(vault_id, updated_at);
```

```sql
CREATE TABLE organization_item_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES organization_items(id) ON DELETE CASCADE,
  ciphertext TEXT NOT NULL,
  wrapped_item_key TEXT NOT NULL,
  version_number INTEGER NOT NULL,
  created_by_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (item_id, version_number)
);

CREATE INDEX idx_org_item_versions_item_version
  ON organization_item_versions(item_id, version_number);
```

## 3) Invite, Grants, Policies, Audit

```sql
CREATE TABLE organization_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  email_lookup_hash TEXT NOT NULL,
  role TEXT NOT NULL,
  invite_token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  scope_json TEXT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ NULL,
  accepted_by_user_id UUID NULL,
  created_by_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_org_invites_org_status_created
  ON organization_invites(organization_id, status, created_at);

CREATE INDEX idx_org_invites_org_email_lookup_status
  ON organization_invites(organization_id, email_lookup_hash, status);
```

```sql
CREATE TABLE organization_access_grants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  vault_id UUID NOT NULL REFERENCES organization_vaults(id) ON DELETE CASCADE,
  organization_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE CASCADE,
  grant_version INTEGER NOT NULL DEFAULT 1,
  grant_ciphertext TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ NULL,
  UNIQUE (organization_id, vault_id, organization_member_id, grant_version)
);

CREATE INDEX idx_org_access_grants_member_status_created
  ON organization_access_grants(organization_member_id, status, created_at);

CREATE INDEX idx_org_access_grants_vault_status_created
  ON organization_access_grants(vault_id, status, created_at);
```

```sql
CREATE TABLE organization_policies (
  organization_id UUID PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  require_mfa BOOLEAN NOT NULL DEFAULT TRUE,
  require_admin_passkey BOOLEAN NOT NULL DEFAULT FALSE,
  require_step_up_for_export BOOLEAN NOT NULL DEFAULT TRUE,
  restrict_external_sharing BOOLEAN NOT NULL DEFAULT FALSE,
  restrict_quick_unlock BOOLEAN NOT NULL DEFAULT TRUE,
  session_timeout_minutes INTEGER NOT NULL DEFAULT 30,
  require_device_approval BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by_member_id UUID NULL REFERENCES organization_members(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

```sql
CREATE TABLE organization_activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_member_id UUID NULL REFERENCES organization_members(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL,
  target_type TEXT NULL,
  target_id TEXT NULL,
  metadata_json TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_org_activity_logs_org_created_at
  ON organization_activity_logs(organization_id, created_at);

CREATE INDEX idx_org_activity_logs_org_action_created_at
  ON organization_activity_logs(organization_id, action_type, created_at);
```

## 4) Session and Continuity Tables

```sql
CREATE TABLE organization_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  organization_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE CASCADE,
  session_id UUID NOT NULL,
  device_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ NULL
);

CREATE INDEX idx_org_sessions_member_status_created
  ON organization_sessions(organization_member_id, status, created_at);

CREATE INDEX idx_org_sessions_org_session_status
  ON organization_sessions(organization_id, session_id, status);
```

```sql
CREATE TABLE organization_continuity_packages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  package_ciphertext TEXT NOT NULL,
  policy_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_org_continuity_org_status_created
  ON organization_continuity_packages(organization_id, status, created_at);
```

## 5) Security Data Classification Mapping
- Encrypted columns:
  - `name_encrypted`, `description_encrypted`
  - `ciphertext`, `wrapped_item_key`, `grant_ciphertext`
  - `package_ciphertext`, `encrypted_private_metadata`
- Hashed columns:
  - `invite_token_hash`, `email_lookup_hash`
- Plain operational metadata:
  - ids, role, status, timestamps, counters, version numbers
