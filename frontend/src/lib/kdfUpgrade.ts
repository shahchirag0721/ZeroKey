import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthSessionGeneration, getAuthToken } from '@/lib/authToken';
import { requestWithCommitReadback } from './commitReadback.ts';
import { captureVaultReadbackVerifier, verifyVaultProfileReadback, type VaultReadbackVerifier } from './vaultProfileReadback.ts';
import {
  deriveAuthSecret,
  DUAL_SECRET_KDF_ALGORITHM,
  isValidVaultKdfMaterial,
  storeVaultKdfMaterial,
  prepareKdfProfileUpgrade,
  type Argon2Profile,
  type VaultKdfMaterial,
} from '@/lib/vaultCrypto';
import { isSupportedArgonProfile } from '../../../backend/lib/vaultProfileContract.mjs';

type KdfUpgradeHint = {
  required: true;
  targetArgonProfileVersion: number;
  targetWrapProfile: Argon2Profile;
};

function parseUpgradeHint(raw: unknown): KdfUpgradeHint | null {
  if (!raw || typeof raw !== 'object') return null;
  const hint = raw as Partial<KdfUpgradeHint>;
  const profile = hint.targetWrapProfile;
  if (hint.required !== true || !Number.isSafeInteger(hint.targetArgonProfileVersion)
    || Number(hint.targetArgonProfileVersion) < 1 || !isSupportedArgonProfile(profile)) return null;
  return hint as KdfUpgradeHint;
}

async function getProfile(signal?: AbortSignal): Promise<{ kdfMaterial?: unknown; kdfUpgrade?: unknown }> {
  const response = await axios.get(apiUrl('/api/auth/kdf/profile/status'), { timeout: 15000, signal });
  return response.data;
}

export async function upgradeKdfProfile(
  masterPassword: string,
  accountKey?: string,
  signal?: AbortSignal,
  selectedVerifier?: VaultReadbackVerifier,
): Promise<boolean> {
  const sessionGeneration = getAuthSessionGeneration();
  const verifier = captureVaultReadbackVerifier(selectedVerifier);
  const checkScope = () => {
    if (signal?.aborted || !getAuthToken() || getAuthSessionGeneration() !== sessionGeneration) throw new Error('Sign in again to upgrade the profile.');
    verifier?.assertCurrent();
  };
  checkScope();
  const { kdfMaterial: previous, kdfUpgrade } = await getProfile(signal);
  checkScope();
  if (!isValidVaultKdfMaterial(previous)) throw new Error('The server returned an unsupported vault profile.');
  const hint = parseUpgradeHint(kdfUpgrade);
  if (!hint) return false;

  const requiredAccountKey = previous.kdfAlgorithm === DUAL_SECRET_KDF_ALGORITHM ? accountKey : undefined;
  const { payload: upgrade, verifyCommittedRoot } = await prepareKdfProfileUpgrade(masterPassword, previous, hint.targetWrapProfile, requiredAccountKey);
  checkScope();
  const authSecret = await deriveAuthSecret(masterPassword, previous.kdfSalt, undefined, requiredAccountKey);

  const candidate: unknown = await requestWithCommitReadback({
    checkScope,
    uncertainMessage: 'The upgrade could not be confirmed. Reopen vault security settings to check the current profile.',
    readbackOnUnclassifiedError: true,
    readback: async () => (await getProfile(signal)).kdfMaterial,
    commit: async () => (await axios.post(apiUrl('/api/auth/kdf/profile/upgrade'), {
      currentPassword: authSecret,
      targetArgonProfileVersion: hint.targetArgonProfileVersion,
      expectedKeyVersion: upgrade.expectedKeyVersion,
      expectedRootGeneration: upgrade.expectedRootGeneration,
      newVaultKeyWrappedByMaster: upgrade.newVaultKeyWrappedByMaster,
      newMasterWrapNonce: upgrade.newMasterWrapNonce,
      masterWrapProfile: upgrade.masterWrapProfile,
    }, { timeout: 25000, signal })).data?.kdfMaterial,
  });

  const expected: VaultKdfMaterial = {
    ...previous, keyVersion: upgrade.expectedKeyVersion + 1, rootGeneration: upgrade.expectedRootGeneration,
    argon2MemoryKib: upgrade.argon2MemoryKib, argon2Iterations: upgrade.argon2Iterations,
    argon2Parallelism: upgrade.argon2Parallelism,
    vaultKeyWrappedByMaster: upgrade.newVaultKeyWrappedByMaster, masterWrapNonce: upgrade.newMasterWrapNonce,
    masterWrapProfile: upgrade.masterWrapProfile, recoveryWrapProfile: upgrade.recoveryWrapProfile,
  };
  const confirmed = await verifyVaultProfileReadback({
    expected, candidate, policy: 'exact', verifyRoot: verifyCommittedRoot, assertCurrent: checkScope,
    rejectionMessage: 'The upgraded profile did not pass vault verification. Reload the vault profile before retrying.',
  }, verifier);
  checkScope();
  storeVaultKdfMaterial(confirmed);
  return true;
}
