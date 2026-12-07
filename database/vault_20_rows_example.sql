-- Historical sample for the legacy SQLite schema. Keep it out of runtime databases.
PRAGMA foreign_keys = ON;

-- Demo-only dataset for "20 passwords for 1 user" scenario.
-- All encrypted fields are represented as random blobs.
-- Do not use this file in production as-is.

INSERT INTO users (
  id,
  email_encrypted,
  email_lookup_hash,
  password_hash,
  recovery_hash,
  vault_count
) VALUES (
  'user_101_uuid',
  randomblob(48),
  'example_lookup_hash_for_rohit_at_gmail',
  '$2b$10$exampleMasterPasswordHash',
  '$2b$10$exampleRecoveryKeyHash',
  0
);

INSERT INTO user_kdf_material (
  user_id,
  kdf_algorithm,
  kdf_salt,
  argon2_memory_kib,
  argon2_iterations,
  argon2_parallelism,
  vault_key_wrapped_by_master,
  master_wrap_nonce,
  vault_key_wrapped_by_recovery,
  recovery_wrap_nonce,
  key_version
) VALUES (
  'user_101_uuid',
  'argon2id',
  randomblob(16),
  65536,
  3,
  1,
  randomblob(48),
  randomblob(12),
  randomblob(48),
  randomblob(12),
  1
);

WITH RECURSIVE seq(n) AS (
  SELECT 1
  UNION ALL
  SELECT n + 1 FROM seq WHERE n < 20
)
INSERT INTO vault_passwords (
  id,
  user_id,
  site_encrypted,
  site_nonce,
  username_encrypted,
  username_nonce,
  password_encrypted,
  password_nonce,
  notes_encrypted,
  notes_nonce
)
SELECT
  printf('vault_row_%02d', n),
  'user_101_uuid',
  randomblob(48),
  randomblob(12),
  randomblob(48),
  randomblob(12),
  randomblob(64),
  randomblob(12),
  randomblob(32),
  randomblob(12)
FROM seq;

-- Expectation:
-- - trigger updates users.vault_count to 20
-- - all site/username/password fields remain ciphertext blobs

SELECT
  u.id AS user_id,
  u.vault_count,
  COUNT(v.id) AS active_vault_rows
FROM users u
LEFT JOIN vault_passwords v
  ON v.user_id = u.id AND v.deleted_at IS NULL
WHERE u.id = 'user_101_uuid'
GROUP BY u.id, u.vault_count;
