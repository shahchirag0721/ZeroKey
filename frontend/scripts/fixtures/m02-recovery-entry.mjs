// Compile the same recovery caller used by Login, with its default HTTP path.
export { default as axios } from 'axios';
export { commitRecoveryReset, RECOVERY_REQUEST_TIMEOUT_MS } from '../../src/lib/recoveryReset.ts';
export { withWebsiteVaultReadback } from '../../src/lib/websiteVaultReadback.ts';
export { generateAccountKey } from '../../src/lib/accountKey.ts';
export {
    prepareVaultBootstrap, deriveAuthSecret, deriveRecoverySecret, generateRecoveryKey,
    prepareRecoveryReset, resolveSafeAuthArgon2Profile, verifyOriginalRecoveryKey, verifyVaultRootUnchanged,
} from '../../src/lib/vaultCrypto.ts';
