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
  if (!matchesVaultProfileReadback(expected, candidate, { legacyGeneration: policy === 'recovery' })
    || (await verifyRoot(candidate)) !== true) {
    throw new Error(rejectionMessage);
  }
  assertCurrent();
  return candidate;
}
