-- Historical design draft. Do not apply to a ZeroKey runtime database.
-- The runtime schema is backend/prisma/schema.prisma.
PRAGMA foreign_keys = ON;

-- ZeroKey Organization implementation schema (SQLite, draft v1)
-- Intent:
--   - keep organization secrets encrypted client-side
--   - store only hashed invite/approval tokens on server
--   - keep plain data limited to operational metadata

-- ============================================================
-- Core Organization
-- ============================================================

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,                                   -- UUID
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'deleted')),
  created_by_user_id TEXT NOT NULL,
  encrypted_private_metadata BLOB,                       -- encrypted private org metadata
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_organizations_slug ON organizations(slug);
CREATE INDEX IF NOT EXISTS idx_organizations_status ON organizations(status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_members (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL
    CHECK (role IN ('owner', 'admin', 'manager', 'member', 'guest')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('active', 'pending', 'suspended', 'removed')),
  joined_at TEXT,
  last_active_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, user_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_members_org_role
  ON organization_members(organization_id, role, status);

CREATE INDEX IF NOT EXISTS idx_org_members_user
  ON organization_members(user_id, status);

CREATE TABLE IF NOT EXISTS organization_groups (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, name),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_org_groups_org
  ON organization_groups(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_group_members (
  group_id TEXT NOT NULL,
  organization_member_id TEXT NOT NULL,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (group_id, organization_member_id),
  FOREIGN KEY (group_id) REFERENCES organization_groups(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_member_id) REFERENCES organization_members(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_org_group_members_member
  ON organization_group_members(organization_member_id);

-- ============================================================
-- Shared Vaults + Permissions
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_vaults (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  name_encrypted BLOB NOT NULL,                          -- encrypted vault name
  description_encrypted BLOB,                            -- encrypted vault description
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived', 'deleted')),
  created_by_member_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived_at TEXT,
  deleted_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_member_id) REFERENCES organization_members(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_vaults_org_status
  ON organization_vaults(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_vault_permissions (
  id TEXT PRIMARY KEY,                                   -- UUID
  vault_id TEXT NOT NULL,
  subject_type TEXT NOT NULL
    CHECK (subject_type IN ('member', 'group')),
  subject_id TEXT NOT NULL,                              -- organization_members.id or organization_groups.id
  can_read INTEGER NOT NULL DEFAULT 1 CHECK (can_read IN (0, 1)),
  can_write INTEGER NOT NULL DEFAULT 0 CHECK (can_write IN (0, 1)),
  can_manage INTEGER NOT NULL DEFAULT 0 CHECK (can_manage IN (0, 1)),
  can_export INTEGER NOT NULL DEFAULT 0 CHECK (can_export IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (vault_id, subject_type, subject_id),
  FOREIGN KEY (vault_id) REFERENCES organization_vaults(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_org_vault_permissions_subject
  ON organization_vault_permissions(subject_type, subject_id);

-- ============================================================
-- Shared Items + Versioning
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_items (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  type TEXT NOT NULL,                                    -- login | note | card | api_key | ...
  ciphertext BLOB NOT NULL,                              -- encrypted payload
  wrapped_item_key BLOB NOT NULL,                        -- IK wrapped by SVK
  item_version INTEGER NOT NULL DEFAULT 1,
  created_by_member_id TEXT NOT NULL,
  updated_by_member_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vault_id) REFERENCES organization_vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_member_id) REFERENCES organization_members(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_member_id) REFERENCES organization_members(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_items_vault
  ON organization_items(vault_id, deleted_at, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_items_org
  ON organization_items(organization_id, deleted_at, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_item_versions (
  id TEXT PRIMARY KEY,                                   -- UUID
  item_id TEXT NOT NULL,
  ciphertext BLOB NOT NULL,
  wrapped_item_key BLOB NOT NULL,
  version_number INTEGER NOT NULL,
  created_by_member_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (item_id, version_number),
  FOREIGN KEY (item_id) REFERENCES organization_items(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_member_id) REFERENCES organization_members(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_item_versions_item
  ON organization_item_versions(item_id, version_number DESC);

-- ============================================================
-- Invites + Grants
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_invites (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  email TEXT NOT NULL,                                   -- optionally encrypted in future
  role TEXT NOT NULL
    CHECK (role IN ('owner', 'admin', 'manager', 'member', 'guest')),
  invite_token_hash TEXT NOT NULL UNIQUE,                -- hash of invite token (Argon2id recommended)
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at TEXT NOT NULL,
  created_by_member_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_member_id) REFERENCES organization_members(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_invites_org_status
  ON organization_invites(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_access_grants (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  organization_member_id TEXT NOT NULL,
  grant_version INTEGER NOT NULL DEFAULT 1,
  grant_ciphertext BLOB NOT NULL,                        -- member-bound encrypted grant package
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked', 'expired')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  UNIQUE (vault_id, organization_member_id, grant_version),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vault_id) REFERENCES organization_vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_member_id) REFERENCES organization_members(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_org_access_grants_member
  ON organization_access_grants(organization_member_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_access_grants_vault
  ON organization_access_grants(vault_id, status, created_at DESC);

-- ============================================================
-- Policies + Activity + Session + Continuity
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_policies (
  organization_id TEXT PRIMARY KEY,
  require_mfa INTEGER NOT NULL DEFAULT 1 CHECK (require_mfa IN (0, 1)),
  require_admin_passkey INTEGER NOT NULL DEFAULT 0 CHECK (require_admin_passkey IN (0, 1)),
  require_step_up_for_export INTEGER NOT NULL DEFAULT 1 CHECK (require_step_up_for_export IN (0, 1)),
  restrict_external_sharing INTEGER NOT NULL DEFAULT 0 CHECK (restrict_external_sharing IN (0, 1)),
  restrict_quick_unlock INTEGER NOT NULL DEFAULT 1 CHECK (restrict_quick_unlock IN (0, 1)),
  session_timeout_minutes INTEGER NOT NULL DEFAULT 30,
  require_device_approval INTEGER NOT NULL DEFAULT 0 CHECK (require_device_approval IN (0, 1)),
  updated_by_member_id TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (updated_by_member_id) REFERENCES organization_members(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS organization_activity_logs (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  actor_member_id TEXT,
  action_type TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  metadata_json TEXT,                                    -- operational metadata only
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_member_id) REFERENCES organization_members(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_activity_logs_org_time
  ON organization_activity_logs(organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_activity_logs_org_action
  ON organization_activity_logs(organization_id, action_type, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_sessions (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  organization_member_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  device_id TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (organization_member_id) REFERENCES organization_members(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_org_sessions_member
  ON organization_sessions(organization_member_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_continuity_packages (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  package_ciphertext BLOB NOT NULL,                      -- encrypted continuity package
  policy_type TEXT NOT NULL,                             -- approval policy reference
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'released', 'revoked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_org_continuity_packages_org
  ON organization_continuity_packages(organization_id, status, created_at DESC);

-- ============================================================
-- updated_at triggers
-- ============================================================

CREATE TRIGGER IF NOT EXISTS trg_organizations_updated_at
AFTER UPDATE ON organizations
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organizations SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_members_updated_at
AFTER UPDATE ON organization_members
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_members SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_groups_updated_at
AFTER UPDATE ON organization_groups
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_groups SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_vaults_updated_at
AFTER UPDATE ON organization_vaults
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_vaults SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_vault_permissions_updated_at
AFTER UPDATE ON organization_vault_permissions
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_vault_permissions SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_items_updated_at
AFTER UPDATE ON organization_items
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_items SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_invites_updated_at
AFTER UPDATE ON organization_invites
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_invites SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_continuity_packages_updated_at
AFTER UPDATE ON organization_continuity_packages
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_continuity_packages SET updated_at = datetime('now') WHERE id = NEW.id;
END;

