import { profileSnapshot } from './vaultReadbackSnapshot.ts';
import { matchesVaultProfileReadback, type VaultKdfMaterial } from '../../../backend/lib/vaultProfileContract.mjs';

export type VaultReadbackPolicy = 'exact' | 'recovery';
export type VaultReadbackInput = {
  expected: VaultKdfMaterial;
  candidate: unknown;
  policy: VaultReadbackPolicy;
  verifyRoot: (profile: VaultKdfMaterial) => Promise<boolean>;
  assertCurrent: () => void;
  rejectionMessage: string;
};

/** A verifier selected and bound to a particular operation by the host. */
export type VaultReadbackVerifier = Readonly<{
  assertCurrent: () => void;
  verify: (input: VaultReadbackInput) => Promise<VaultKdfMaterial>;
}>;

export function captureVaultReadbackVerifier(selected: VaultReadbackVerifier | undefined) {
  if (selected === undefined) return undefined;
  const { assertCurrent, verify } = selected;
  if (typeof assertCurrent !== 'function' || typeof verify !== 'function') throw new Error('Invalid vault readback verifier');
  return { assertCurrent, verify };
}

export async function verifyVaultProfileReadback(input: VaultReadbackInput, selected?: VaultReadbackVerifier) {
  const { expected, candidate, policy, verifyRoot, assertCurrent, rejectionMessage } = input;
  assertCurrent();
  if (selected) {
    const confirmed = await selected.verify(input);
    assertCurrent();
    return confirmed;
  }
  // Authenticate and return the same immutable fields, even if the request
  // owner updates its response object while the root check is pending.
  let snapshot: unknown;
  try {
    snapshot = profileSnapshot(candidate);
  } catch {
    throw new Error(rejectionMessage);
  }
  if (!matchesVaultProfileReadback(expected, snapshot, { legacyGeneration: policy === 'recovery' })
    || (await verifyRoot(snapshot)) !== true) {
    throw new Error(rejectionMessage);
  }
  assertCurrent();
  return snapshot;
}
