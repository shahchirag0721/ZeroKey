-- Historical design draft. Do not apply to a ZeroKey runtime database.
-- The runtime schema is backend/prisma/schema.prisma.
PRAGMA foreign_keys = ON;

-- ZeroKey secure schema (SQLite)
-- Stack alignment:
--   login verification -> bcrypt
--   key derivation -> Argon2id
--   vault encryption -> AES-256-GCM
--   account recovery -> Recovery Key + wrapped vault key

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,                           -- UUID
  email_encrypted BLOB NOT NULL,                -- encrypted email value
  email_lookup_hash TEXT NOT NULL UNIQUE,       -- hash(normalized_email + server pepper)
  password_hash TEXT NOT NULL,                  -- bcrypt(master password)
  recovery_hash TEXT NOT NULL,                  -- bcrypt(recovery key)
  vault_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS user_kdf_material (
  user_id TEXT PRIMARY KEY,
  kdf_algorithm TEXT NOT NULL DEFAULT 'argon2id',
  kdf_salt BLOB NOT NULL,                       -- random 16+ bytes
  argon2_memory_kib INTEGER NOT NULL,           -- e.g. 65536
  argon2_iterations INTEGER NOT NULL,           -- e.g. 3
  argon2_parallelism INTEGER NOT NULL,          -- e.g. 1-4
  -- A random 32-byte vault key (DEK) is wrapped twice:
  -- 1) with key derived from master password
  vault_key_wrapped_by_master BLOB NOT NULL,
  master_wrap_nonce BLOB NOT NULL,              -- 12-byte GCM nonce
  -- 2) with key derived from recovery key
  vault_key_wrapped_by_recovery BLOB NOT NULL,
  recovery_wrap_nonce BLOB NOT NULL,            -- 12-byte GCM nonce
  key_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CHECK (kdf_algorithm = 'argon2id')
);

CREATE TABLE IF NOT EXISTS vault_passwords (
  id TEXT PRIMARY KEY,                           -- UUID
  user_id TEXT NOT NULL,
  site_encrypted BLOB NOT NULL,
  site_nonce BLOB NOT NULL,                     -- 12-byte GCM nonce
  username_encrypted BLOB NOT NULL,
  username_nonce BLOB NOT NULL,                 -- 12-byte GCM nonce
  password_encrypted BLOB NOT NULL,
  password_nonce BLOB NOT NULL,                 -- 12-byte GCM nonce
  notes_encrypted BLOB,
  notes_nonce BLOB,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vault_passwords_user_id
  ON vault_passwords(user_id);

CREATE INDEX IF NOT EXISTS idx_vault_passwords_user_created
  ON vault_passwords(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS recovery_audit_logs (
  id TEXT PRIMARY KEY,                           -- UUID
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,                     -- recovery_attempt / recovery_success
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_recovery_audit_logs_user_created
  ON recovery_audit_logs(user_id, created_at DESC);

CREATE TRIGGER IF NOT EXISTS trg_vault_passwords_insert_count
AFTER INSERT ON vault_passwords
WHEN NEW.deleted_at IS NULL
BEGIN
  UPDATE users
  SET vault_count = vault_count + 1,
      updated_at = datetime('now')
  WHERE id = NEW.user_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_vault_passwords_soft_delete_count
AFTER UPDATE OF deleted_at ON vault_passwords
WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL
BEGIN
  UPDATE users
  SET vault_count = CASE WHEN vault_count > 0 THEN vault_count - 1 ELSE 0 END,
      updated_at = datetime('now')
  WHERE id = NEW.user_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_vault_passwords_hard_delete_count
AFTER DELETE ON vault_passwords
WHEN OLD.deleted_at IS NULL
BEGIN
  UPDATE users
  SET vault_count = CASE WHEN vault_count > 0 THEN vault_count - 1 ELSE 0 END,
      updated_at = datetime('now')
  WHERE id = OLD.user_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_users_updated_at
AFTER UPDATE ON users
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE users SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS trg_user_kdf_material_updated_at
AFTER UPDATE ON user_kdf_material
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE user_kdf_material SET updated_at = datetime('now') WHERE user_id = NEW.user_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_vault_passwords_updated_at
AFTER UPDATE ON vault_passwords
WHEN NEW.updated_at = OLD.updated_at
BEGIN
  UPDATE vault_passwords SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- ============================================================
-- Architecture Example Walkthrough (documentation only)
-- ============================================================
--
-- Reference input:
--   email           = rohit@gmail.com
--   master password = rohitbhai333
--   recovery key    = RK-83K2-9SHD-22KD
--
-- Cryptographic mapping:
--   login verification -> bcrypt(password)
--   key derivation     -> Argon2id(master password)
--   vault encryption   -> AES-256-GCM
--   recovery verify    -> bcrypt(recovery key)
--
-- What is stored:
--   users.password_hash              => bcrypt hash (never plaintext)
--   users.recovery_hash              => bcrypt hash (never plaintext)
--   user_kdf_material.kdf_salt       => random Argon2id salt
--   user_kdf_material.*_wrapped_*    => wrapped vault key blobs
--   vault_passwords.*_encrypted      => ciphertext blobs
--   vault_passwords.*_nonce          => per-field AES-GCM nonce
--
-- 20 password scenario:
--   If the same user stores 20 credentials, vault_passwords has 20 rows
--   for that user_id. Trigger logic keeps users.vault_count in sync.
--
-- Pseudo example row shapes (NOT real ciphertext):
--
-- users:
--   id                = "user_101_uuid"
--   email_encrypted   = x'F1A294...'
--   email_lookup_hash = "8f6f2a...d8"
--   password_hash     = "$2b$10$..."
--   recovery_hash     = "$2b$10$..."
--   vault_count       = 20
--
-- vault_passwords row:
--   id                 = "vault_item_1_uuid"
--   user_id            = "user_101_uuid"
--   site_encrypted     = x'83AB2C91...'
--   site_nonce         = x'9A12C0FFAA11BB22CC33DD44'
--   username_encrypted = x'6A1D92BB...'
--   username_nonce     = x'5E11112233445566778899AA'
--   password_encrypted = x'9S8S8S8S88S8S...' -- represented as blob in real DB
--   password_nonce     = x'AAF012341122334455667788'
--
-- Query to inspect count consistency:
--   SELECT u.id, u.vault_count, COUNT(v.id) AS active_rows
--   FROM users u
--   LEFT JOIN vault_passwords v
--     ON v.user_id = u.id AND v.deleted_at IS NULL
--   GROUP BY u.id;
