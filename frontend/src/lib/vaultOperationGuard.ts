export async function runGuardedVaultOperation<T>(
  isCurrent: () => boolean,
  operation: () => Promise<T>,
): Promise<T> {
  if (!isCurrent()) throw new Error('Vault is locked.');
  const result = await operation();
  if (!isCurrent()) throw new Error('Vault is locked.');
  return result;
}

/** Takes ownership of the raw root. Only the synchronous installation step
 * adopts it. Every other outcome wipes the caller-owned buffer. */
export async function installScopedVaultKey<T>(
  root: Uint8Array,
  isCurrent: () => boolean,
  importKey: (root: Uint8Array) => Promise<T>,
  install: (key: T) => void,
): Promise<boolean> {
  let installed = false;
  try {
    if (!isCurrent()) return false;
    const key = await importKey(root);
    if (!isCurrent()) return false;
    install(key);
    installed = true;
    return true;
  } finally {
    if (!installed) root.fill(0);
  }
}

export function beginVaultRead(lifetime: AbortSignal, previous?: AbortController | null) {
  previous?.abort();
  const request = new AbortController();
  if (lifetime.aborted) request.abort();
  else lifetime.addEventListener('abort', () => request.abort(), { once: true, signal: request.signal });
  return request;
}
