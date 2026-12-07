import { getAuthSessionGeneration } from './authToken.ts';
import type { VaultReadbackVerifier } from './vaultProfileReadback.ts';

declare const __ZEROKEY_RUST_VAULT_READBACK__: boolean;

export type PersonalVaultReadbackAction<T> = (
  verifier: VaultReadbackVerifier | undefined,
  signal: AbortSignal,
) => Promise<T>;

export async function withWebsiteVaultReadback<T>(
  signal: AbortSignal,
  action: PersonalVaultReadbackAction<T>,
): Promise<T> {
  if (typeof __ZEROKEY_RUST_VAULT_READBACK__ === 'undefined' || !__ZEROKEY_RUST_VAULT_READBACK__) {
    return action(undefined, signal);
  }

  signal.throwIfAborted();
  const epoch = getAuthSessionGeneration() + 1;
  // The API binds the recovery challenge or cookie to the Personal Vault.
  // The worker gets an opaque ticket that is unique to this invocation.
  const ticket = { account: crypto.randomUUID(), epoch, operation: 1 };
  const retirement = new AbortController();
  const retire = () => retirement.abort();
  signal.addEventListener('abort', retire, { signal: retirement.signal });
  window.addEventListener('pagehide', retire, { signal: retirement.signal });
  window.addEventListener('zerokey:vault-locked', retire, { signal: retirement.signal });
  const loadTimeout = window.setTimeout(retire, 12_000);
  try {
    const { openPinnedPersonalVaultReadback } = await import('./crypto/websiteRustReadback.ts');
    const binding = await openPinnedPersonalVaultReadback(retirement.signal);
    window.clearTimeout(loadTimeout);
    const verifier = binding.forOperation(ticket, () => ({
      ...ticket, epoch: getAuthSessionGeneration() + 1, cancelled: retirement.signal.aborted,
    }));
    const result = await action(verifier, retirement.signal);
    verifier.assertCurrent();
    return result;
  } finally {
    window.clearTimeout(loadTimeout);
    retire();
  }
}
