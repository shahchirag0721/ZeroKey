import { argon2idAsync } from '@noble/hashes/argon2.js';

import { ARGON2ID_VERSION } from './argon2Policy.ts';
export { ARGON2ID_VERSION };

import type { Argon2Profile } from '../../../../backend/lib/vaultProfileContract.mjs';
export type { Argon2Profile } from '../../../../backend/lib/vaultProfileContract.mjs';

export type Argon2WorkerRequest = {
  id: number;
  secret: string;
  salt: Uint8Array<ArrayBuffer>;
  profile: Argon2Profile;
  lengthBytes: number;
  personalization?: string;
};

export type Argon2WorkerResponse =
  | { id: number; ok: true; bytes: ArrayBuffer; provider: 'openpgp' | 'noble' }
  | { id: number; ok: false };

export type Argon2WorkerMessage = Argon2WorkerResponse | { ready: true } | { fatal: true };

type Argon2Bytes = string | Uint8Array;

export function deriveNobleArgon2id(
  secret: Argon2Bytes,
  salt: Uint8Array,
  profile: Argon2Profile,
  lengthBytes: number,
  personalization?: Argon2Bytes,
  key?: Uint8Array,
): Promise<Uint8Array> {
  return argon2idAsync(secret, salt, {
    version: ARGON2ID_VERSION,
    t: profile.iterations,
    m: profile.memoryKib,
    p: profile.parallelism,
    dkLen: lengthBytes,
    maxmem: 2 ** 32 - 1,
    asyncTick: 10,
    personalization,
    key,
  });
}
