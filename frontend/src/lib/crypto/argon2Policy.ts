export { sameArgonProfile as isRegisteredArgon2Profile } from '../../../../backend/lib/vaultProfileContract.mjs';

export {
  ARGON2ID_VERSION, BROWSER_QUEUE_LIMIT, KIT_CONTEXT, MASTER_WRAP_CONTEXT, RECOVERY_WRAP_CONTEXT,
  isSupportedArgonProfile as admitsHistoricalBrowserArgon2,
  VAULT_WRAP as VAULT_WRAP_ARGON2, IDENTITY_PROOF as IDENTITY_PROOF_ARGON2,
  BACKUP_V1 as VAULT_ARCHIVE_V1_ARGON2, MASTER_UPGRADE as PROFILE_UPGRADE_ARGON2,
} from '../../../../crypto/policy/generated-v1.mjs';
