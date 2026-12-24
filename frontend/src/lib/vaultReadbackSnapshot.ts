// Copy only protocol fields. Do not read accessors or freeze the caller's response.
// Both providers must validate the snapshot before passing it to root authentication.
type Fields = Readonly<Record<string, unknown>>;

const profileFields = [
  'kdfAlgorithm', 'kdfSalt', 'argon2MemoryKib', 'argon2Iterations', 'argon2Parallelism',
  'keyVersion', 'rootGeneration', 'vaultKeyWrappedByMaster', 'masterWrapNonce',
  'vaultKeyWrappedByRecovery', 'recoveryWrapNonce', 'masterWrapProfile', 'recoveryWrapProfile',
] as const;
const wrapFields = ['version', 'purpose', 'algorithm', 'salt', 'memoryKib', 'iterations', 'parallelism', 'generation'] as const;

function fields(input: unknown, keys: readonly string[]) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid vault readback profile');
  const result: Record<string, unknown> = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (descriptor && !('value' in descriptor)) throw new Error('Invalid vault readback field');
    if (descriptor?.value !== undefined) result[key] = descriptor.value;
  }
  return result;
}

export function profileSnapshot(input: unknown): Fields {
  const profile = fields(input, profileFields);
  for (const name of ['masterWrapProfile', 'recoveryWrapProfile']) {
    if (profile[name] !== undefined) profile[name] = Object.freeze(fields(profile[name], wrapFields));
  }
  return Object.freeze(profile);
}
