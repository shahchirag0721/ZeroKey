// Independent compatibility fixtures. Keep these values independent of the
// policy generator so a shared mistake in both generated targets fails tests.
export const profileVectors = [
  ['legacy non-aligned memory', 8193, 2, 2, true],
  ['current master profile', 65536, 3, 1, true],
  ['master upgrade profile', 66560, 4, 2, true],
  ['identity and backup profile', 32768, 2, 1, true],
  ['minimum memory with one lane', 8, 1, 1, true],
  ['minimum memory with four lanes', 32, 6, 4, true],
  ['maximum browser memory', 262144, 6, 4, true],
  ['one KiB over the browser limit', 262145, 6, 4, false],
  ['one KiB below four-lane minimum', 31, 3, 4, false],
  ['one KiB below one-lane minimum', 7, 1, 1, false],
  ['implicit one GiB default', 1048576, 3, 1, false],
  ['zero time cost', 65536, 0, 1, false],
  ['unsupported iteration count', 65536, 7, 1, false],
  ['no lanes', 65536, 3, 0, false],
  ['unsupported lane count', 65536, 3, 5, false],
];

export const roleProfiles = {
  VAULT_WRAP: { memoryKib: 65536, iterations: 3, parallelism: 1 },
  IDENTITY_PROOF: { memoryKib: 32768, iterations: 2, parallelism: 1 },
  BACKUP_V1: { memoryKib: 32768, iterations: 2, parallelism: 1 },
  MASTER_UPGRADE: { memoryKib: 66560, iterations: 4, parallelism: 2 },
};

export const recoveryContext = 'zerokey:root-key-wrap:v1:recovery';
