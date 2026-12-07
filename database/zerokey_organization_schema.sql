-- Historical design draft. Do not apply to a ZeroKey runtime database.
-- The runtime schema is backend/prisma/schema.prisma.
PRAGMA foreign_keys = ON;

-- ZeroKey Organization schema (SQLite)
-- Security intent:
--   - server stores encrypted blobs + hashed verification secrets
--   - server never stores raw ORK/SVK/IK plaintext keys
--   - revocation/offboarding events are explicit and auditable

-- ============================================================
-- Core Organization
-- ============================================================

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,                                   -- UUID
  created_by_user_id TEXT NOT NULL,                      -- FK users.id
  org_handle TEXT UNIQUE,                                -- optional human slug
  profile_ciphertext BLOB NOT NULL,                      -- encrypted org profile metadata
  profile_nonce BLOB NOT NULL,                           -- AES-GCM nonce
  profile_enc_version INTEGER NOT NULL DEFAULT 1,
  private_metadata_ciphertext BLOB,                      -- encrypted private org metadata
  private_metadata_nonce BLOB,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'deleted')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_organizations_creator
  ON organizations(created_by_user_id, created_at DESC);

-- ============================================================
-- Membership + Invite Model
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_memberships (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL
    CHECK (role IN ('owner', 'admin', 'manager', 'member', 'guest')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'removed')),
  invited_by_user_id TEXT,
  joined_at TEXT,
  suspended_at TEXT,
  removed_at TEXT,
  removal_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (organization_id, user_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (invited_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_memberships_org_status
  ON organization_memberships(organization_id, status, role);

CREATE INDEX IF NOT EXISTS idx_org_memberships_user
  ON organization_memberships(user_id, status);

CREATE TABLE IF NOT EXISTS organization_invites (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  invited_by_user_id TEXT NOT NULL,
  recipient_email_lookup_hash TEXT NOT NULL,             -- normalized email + pepper hash
  recipient_email_encrypted BLOB,                        -- optional encrypted display value
  invite_token_hash TEXT NOT NULL UNIQUE,                -- Argon2id hash of raw invite token
  verify_code_hash TEXT,                                 -- Argon2id hash of one-time code
  admin_approval_code_hash TEXT,                         -- Argon2id hash
  assigned_role TEXT NOT NULL
    CHECK (assigned_role IN ('owner', 'admin', 'manager', 'member', 'guest')),
  assigned_scope_json TEXT NOT NULL DEFAULT '{}',        -- operational metadata only
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at TEXT NOT NULL,
  accepted_by_user_id TEXT,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (invited_by_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (accepted_by_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_invites_org_status
  ON organization_invites(organization_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_invites_email
  ON organization_invites(recipient_email_lookup_hash, status);

CREATE TABLE IF NOT EXISTS organization_member_public_keys (
  id TEXT PRIMARY KEY,                                   -- UUID
  membership_id TEXT NOT NULL,
  user_device_id TEXT,                                   -- FK user_devices.id
  key_algorithm TEXT NOT NULL DEFAULT 'x25519',
  public_key TEXT NOT NULL,                              -- member/device public key only
  public_key_fingerprint TEXT NOT NULL,
  key_attestation_json TEXT,                             -- non-secret attestation metadata
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  UNIQUE (membership_id, public_key_fingerprint),
  FOREIGN KEY (membership_id) REFERENCES organization_memberships(id) ON DELETE CASCADE,
  FOREIGN KEY (user_device_id) REFERENCES user_devices(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_member_pubkeys_membership_status
  ON organization_member_public_keys(membership_id, status);

-- ============================================================
-- Vault + Item Encryption Model
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_vaults (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  created_by_membership_id TEXT NOT NULL,
  vault_name_ciphertext BLOB NOT NULL,                   -- encrypted vault-private label
  vault_name_nonce BLOB NOT NULL,
  vault_meta_ciphertext BLOB,
  vault_meta_nonce BLOB,
  current_key_version INTEGER NOT NULL DEFAULT 1,        -- active SVK version reference
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived', 'deleted')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived_at TEXT,
  deleted_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_membership_id) REFERENCES organization_memberships(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_vaults_org_status
  ON organization_vaults(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_vault_key_versions (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  key_version INTEGER NOT NULL,
  key_state TEXT NOT NULL DEFAULT 'active'
    CHECK (key_state IN ('active', 'retired')),
  wrapped_vault_key_ciphertext BLOB NOT NULL,            -- wrapped SVK package (not raw key)
  wrapped_vault_key_nonce BLOB NOT NULL,
  wrap_version INTEGER NOT NULL DEFAULT 1,
  rotation_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  retired_at TEXT,
  UNIQUE (vault_id, key_version),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vault_id) REFERENCES organization_vaults(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_org_vault_key_versions_vault_state
  ON organization_vault_key_versions(vault_id, key_state, key_version DESC);

CREATE TABLE IF NOT EXISTS organization_vault_memberships (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  membership_id TEXT NOT NULL,
  can_read INTEGER NOT NULL DEFAULT 1 CHECK (can_read IN (0, 1)),
  can_write INTEGER NOT NULL DEFAULT 0 CHECK (can_write IN (0, 1)),
  can_manage INTEGER NOT NULL DEFAULT 0 CHECK (can_manage IN (0, 1)),
  can_share INTEGER NOT NULL DEFAULT 0 CHECK (can_share IN (0, 1)),
  can_export INTEGER NOT NULL DEFAULT 0 CHECK (can_export IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  granted_by_membership_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  UNIQUE (vault_id, membership_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vault_id) REFERENCES organization_vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (membership_id) REFERENCES organization_memberships(id) ON DELETE CASCADE,
  FOREIGN KEY (granted_by_membership_id) REFERENCES organization_memberships(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_vault_memberships_lookup
  ON organization_vault_memberships(vault_id, status);

CREATE INDEX IF NOT EXISTS idx_org_vault_memberships_member
  ON organization_vault_memberships(membership_id, status);

CREATE TABLE IF NOT EXISTS organization_items (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'login',
  title_ciphertext BLOB NOT NULL,                        -- encrypted title
  title_nonce BLOB NOT NULL,
  payload_ciphertext BLOB NOT NULL,                      -- encrypted fields JSON
  payload_nonce BLOB NOT NULL,
  wrapped_item_key_ciphertext BLOB NOT NULL,             -- IK wrapped by SVK
  wrapped_item_key_nonce BLOB NOT NULL,
  item_enc_version INTEGER NOT NULL DEFAULT 1,
  item_key_version INTEGER NOT NULL DEFAULT 1,           -- references vault key generation context
  created_by_membership_id TEXT NOT NULL,
  updated_by_membership_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vault_id) REFERENCES organization_vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_membership_id) REFERENCES organization_memberships(id) ON DELETE RESTRICT,
  FOREIGN KEY (updated_by_membership_id) REFERENCES organization_memberships(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_items_vault_updated
  ON organization_items(vault_id, deleted_at, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_items_org
  ON organization_items(organization_id, deleted_at, created_at DESC);

-- ============================================================
-- Groups + Access Grants
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_groups (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  group_name_ciphertext BLOB NOT NULL,                   -- encrypted group label
  group_name_nonce BLOB NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'archived')),
  created_by_membership_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_membership_id) REFERENCES organization_memberships(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_groups_org_status
  ON organization_groups(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_group_members (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  membership_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'removed')),
  added_by_membership_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  removed_at TEXT,
  UNIQUE (group_id, membership_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (group_id) REFERENCES organization_groups(id) ON DELETE CASCADE,
  FOREIGN KEY (membership_id) REFERENCES organization_memberships(id) ON DELETE CASCADE,
  FOREIGN KEY (added_by_membership_id) REFERENCES organization_memberships(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_group_members_membership
  ON organization_group_members(membership_id, status);

CREATE TABLE IF NOT EXISTS organization_group_vault_grants (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  can_read INTEGER NOT NULL DEFAULT 1 CHECK (can_read IN (0, 1)),
  can_write INTEGER NOT NULL DEFAULT 0 CHECK (can_write IN (0, 1)),
  can_manage INTEGER NOT NULL DEFAULT 0 CHECK (can_manage IN (0, 1)),
  can_share INTEGER NOT NULL DEFAULT 0 CHECK (can_share IN (0, 1)),
  can_export INTEGER NOT NULL DEFAULT 0 CHECK (can_export IN (0, 1)),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  granted_by_membership_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  UNIQUE (group_id, vault_id),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (group_id) REFERENCES organization_groups(id) ON DELETE CASCADE,
  FOREIGN KEY (vault_id) REFERENCES organization_vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (granted_by_membership_id) REFERENCES organization_memberships(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_group_vault_grants_lookup
  ON organization_group_vault_grants(group_id, status);

CREATE TABLE IF NOT EXISTS organization_access_grants (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  membership_id TEXT NOT NULL,
  vault_key_version INTEGER NOT NULL,
  grant_ciphertext BLOB NOT NULL,                        -- member-bound encrypted key package
  grant_nonce BLOB NOT NULL,
  grant_version INTEGER NOT NULL DEFAULT 1,
  temporary_until TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked', 'expired')),
  issued_by_membership_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  revoked_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (vault_id) REFERENCES organization_vaults(id) ON DELETE CASCADE,
  FOREIGN KEY (membership_id) REFERENCES organization_memberships(id) ON DELETE CASCADE,
  FOREIGN KEY (issued_by_membership_id) REFERENCES organization_memberships(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_access_grants_member
  ON organization_access_grants(membership_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_access_grants_vault_version
  ON organization_access_grants(vault_id, vault_key_version, status);

-- ============================================================
-- Policy + Continuity + Export + Audit
-- ============================================================

CREATE TABLE IF NOT EXISTS organization_policies (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  policy_version INTEGER NOT NULL,
  policy_state_json TEXT NOT NULL,                       -- enforceable non-secret policy data
  policy_private_ciphertext BLOB,                        -- encrypted private policy material
  policy_private_nonce BLOB,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'superseded')),
  published_by_membership_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  superseded_at TEXT,
  UNIQUE (organization_id, policy_version),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (published_by_membership_id) REFERENCES organization_memberships(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_policies_org_status
  ON organization_policies(organization_id, status, policy_version DESC);

CREATE TABLE IF NOT EXISTS organization_continuity_packages (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  package_version INTEGER NOT NULL DEFAULT 1,
  package_ciphertext BLOB NOT NULL,                      -- encrypted continuity payload
  package_nonce BLOB NOT NULL,
  approval_threshold INTEGER NOT NULL DEFAULT 2,
  release_delay_hours INTEGER NOT NULL DEFAULT 24,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'released', 'revoked')),
  created_by_membership_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  released_at TEXT,
  revoked_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by_membership_id) REFERENCES organization_memberships(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_continuity_packages_org
  ON organization_continuity_packages(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_continuity_approvals (
  id TEXT PRIMARY KEY,                                   -- UUID
  continuity_package_id TEXT NOT NULL,
  approver_membership_id TEXT NOT NULL,
  decision TEXT NOT NULL
    CHECK (decision IN ('approved', 'rejected')),
  decision_note TEXT,
  decided_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (continuity_package_id, approver_membership_id),
  FOREIGN KEY (continuity_package_id) REFERENCES organization_continuity_packages(id) ON DELETE CASCADE,
  FOREIGN KEY (approver_membership_id) REFERENCES organization_memberships(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS organization_exports (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  requested_by_membership_id TEXT NOT NULL,
  export_scope_json TEXT NOT NULL,                       -- non-secret export scope descriptor
  package_ciphertext BLOB,                               -- encrypted export package
  package_nonce BLOB,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'ready', 'downloaded', 'revoked', 'failed')),
  policy_snapshot_json TEXT NOT NULL DEFAULT '{}',
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (requested_by_membership_id) REFERENCES organization_memberships(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_exports_org_status
  ON organization_exports(organization_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_session_revocations (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  affected_user_id TEXT NOT NULL,
  user_session_id TEXT,
  reason TEXT NOT NULL,
  created_by_membership_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (affected_user_id) REFERENCES users(id) ON DELETE RESTRICT,
  FOREIGN KEY (user_session_id) REFERENCES user_sessions(id) ON DELETE SET NULL,
  FOREIGN KEY (created_by_membership_id) REFERENCES organization_memberships(id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_org_session_revocations_org
  ON organization_session_revocations(organization_id, created_at DESC);

CREATE TABLE IF NOT EXISTS organization_audit_events (
  id TEXT PRIMARY KEY,                                   -- UUID
  organization_id TEXT NOT NULL,
  actor_user_id TEXT,
  actor_membership_id TEXT,
  event_type TEXT NOT NULL,                              -- e.g. member.revoked, vault.rotated
  target_type TEXT,
  target_id TEXT,
  status TEXT NOT NULL DEFAULT 'success'
    CHECK (status IN ('success', 'failure')),
  severity TEXT NOT NULL DEFAULT 'info'
    CHECK (severity IN ('info', 'warning', 'critical')),
  ip_hash TEXT,                                          -- hashed IP only
  ua_hash TEXT,                                          -- hashed UA only
  metadata_json TEXT,                                    -- operational metadata only, no secrets
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY (actor_membership_id) REFERENCES organization_memberships(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_org_audit_events_org_time
  ON organization_audit_events(organization_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_org_audit_events_org_type
  ON organization_audit_events(organization_id, event_type, created_at DESC);

-- ============================================================
-- Updated-at Triggers
-- ============================================================

CREATE TRIGGER IF NOT EXISTS trg_organizations_updated_at
AFTER UPDATE ON organizations
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organizations SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_memberships_updated_at
AFTER UPDATE ON organization_memberships
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_memberships SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_invites_updated_at
AFTER UPDATE ON organization_invites
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_invites SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_vaults_updated_at
AFTER UPDATE ON organization_vaults
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_vaults SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_vault_memberships_updated_at
AFTER UPDATE ON organization_vault_memberships
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_vault_memberships SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_items_updated_at
AFTER UPDATE ON organization_items
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_items SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_groups_updated_at
AFTER UPDATE ON organization_groups
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_groups SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_group_vault_grants_updated_at
AFTER UPDATE ON organization_group_vault_grants
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_group_vault_grants SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_org_access_grants_updated_at
AFTER UPDATE ON organization_access_grants
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE organization_access_grants SET updated_at = datetime('now') WHERE id = NEW.id;
END;

