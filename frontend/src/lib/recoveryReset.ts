import axios from 'axios';
import { apiUrl } from '@/lib/apiBase';
import { getAuthSessionGeneration } from './authToken.ts';
import { requestWithCommitReadback } from './commitReadback.ts';
import type { prepareRecoveryReset, VaultKdfMaterial } from '@/lib/vaultCrypto';
import { captureVaultReadbackVerifier, verifyVaultProfileReadback, type VaultReadbackVerifier } from './vaultProfileReadback.ts';

// Recovery verifies a stored hash AND creates another before committing. Give it
// the same request budget as sign-in; a timeout is still an uncertain commit.
export const RECOVERY_REQUEST_TIMEOUT_MS = 45000;
type PreparedRecovery = Awaited<ReturnType<typeof prepareRecoveryReset>>;
type Request = (url: string, body: Record<string, unknown>, signal?: AbortSignal) => Promise<{ data: { kdfMaterial?: unknown } }>;
const request: Request = (url, body, signal) => axios.post(apiUrl(url), body, { timeout: RECOVERY_REQUEST_TIMEOUT_MS, signal });
const uncertain = 'The recovery change could not be confirmed. Try signing in with your new passphrase before starting another reset.';

export async function commitRecoveryReset(options: {
  email: string;
  recoverySecret: string;
  recoveryResetChallengeId: string;
  newAuthSecret: string;
  newRecoverySecret?: string;
  previous: VaultKdfMaterial;
  prepared: PreparedRecovery;
  sessionGeneration?: number;
  signal?: AbortSignal;
}, post: Request = request, selectedVerifier?: VaultReadbackVerifier): Promise<VaultKdfMaterial> {
  const { previous, prepared: { payload, verifyCommittedRoot } } = options;
  const generation = options.sessionGeneration ?? getAuthSessionGeneration();
  const verifier = captureVaultReadbackVerifier(selectedVerifier);
  const checkScope = () => {
    if (options.signal?.aborted || getAuthSessionGeneration() !== generation) throw new Error(uncertain);
    verifier?.assertCurrent();
  };
  const candidate = await requestWithCommitReadback({
    checkScope,
    uncertainMessage: uncertain,
    commit: async () => (await post('/api/auth/recovery/reset', {
      email: options.email, recoverySecret: options.recoverySecret,
      recoveryResetChallengeId: options.recoveryResetChallengeId, newPassword: options.newAuthSecret,
      ...payload, ...(options.newRecoverySecret ? { newRecoverySecret: options.newRecoverySecret } : {}),
    }, options.signal)).data.kdfMaterial,
    readback: async () => (await post('/api/auth/recovery/unlock', {
      email: options.email, recoverySecret: options.newRecoverySecret || options.recoverySecret,
    }, options.signal)).data.kdfMaterial,
  });

  const expected: VaultKdfMaterial = {
    ...previous, keyVersion: payload.expectedKeyVersion + 1, rootGeneration: payload.expectedRootGeneration,
    kdfAlgorithm: payload.nextKdfAlgorithm,
    vaultKeyWrappedByMaster: payload.newVaultKeyWrappedByMaster, masterWrapNonce: payload.newMasterWrapNonce,
    vaultKeyWrappedByRecovery: payload.newVaultKeyWrappedByRecovery ?? previous.vaultKeyWrappedByRecovery,
    recoveryWrapNonce: payload.newRecoveryWrapNonce ?? previous.recoveryWrapNonce,
    masterWrapProfile: payload.masterWrapProfile ?? previous.masterWrapProfile,
    recoveryWrapProfile: payload.recoveryWrapProfile ?? previous.recoveryWrapProfile,
  };
  return verifyVaultProfileReadback({
    expected, candidate, policy: 'recovery', verifyRoot: verifyCommittedRoot, assertCurrent: checkScope,
    rejectionMessage: uncertain,
  }, verifier);
}
