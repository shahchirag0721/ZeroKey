import simdUrl from './vendor/openpgp-argon2id/simd.wasm?url&no-inline';
import scalarUrl from './vendor/openpgp-argon2id/no-simd.wasm?url&no-inline';
import argon2id from './vendor/openpgp-argon2id/argon2id.js';
import type { Argon2WorkerRequest } from './nobleArgon2.ts';
import {
  IDENTITY_PROOF_ARGON2, isRegisteredArgon2Profile, KIT_CONTEXT, MASTER_WRAP_CONTEXT,
  PROFILE_UPGRADE_ARGON2, RECOVERY_WRAP_CONTEXT, VAULT_ARCHIVE_V1_ARGON2, VAULT_WRAP_ARGON2,
} from './argon2Policy.ts';

const encoder = new TextEncoder();
const assets = [
  { url: simdUrl, size: 4416, sha256: '50647e10fc8e0adba4f60726f3f0d77db0e3c73516b05a83ad10390b3a8b4b0e' },
  { url: scalarUrl, size: 3667, sha256: '1f16d8de5a6d8a3a4fad5885c4784f57713d3626fd7d55f852fd79ecadbc4f8e' },
];
const hex = (bytes: Uint8Array) => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
const contexts = new Set<string | undefined>([undefined, MASTER_WRAP_CONTEXT, RECOVERY_WRAP_CONTEXT, KIT_CONTEXT]);
type Input = Omit<Argon2WorkerRequest, 'id'>;

async function fetchBinary(asset: typeof assets[number]) {
  const url = new URL(asset.url, self.location.href);
  if (url.origin !== self.location.origin) throw new Error('Invalid cryptographic asset origin');
  const response = await fetch(url, { credentials: 'same-origin', redirect: 'error' }).catch(() => null);
  if (!response || !response.ok) return null;
  if (response.headers.get('content-type')?.split(';', 1)[0] !== 'application/wasm') {
    throw new Error('Incorrect cryptographic asset type');
  }
  const stream = response.body?.getReader();
  if (!stream) throw new Error('Missing cryptographic asset body');
  const bytes = new Uint8Array(asset.size);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      if (value.length > bytes.length - offset) throw new Error('Invalid cryptographic asset size');
      bytes.set(value, offset);
      offset += value.length;
    }
  } finally {
    await stream.cancel().catch(() => undefined);
    stream.releaseLock();
  }
  if (offset !== bytes.length || hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))) !== asset.sha256) {
    throw new Error('Cryptographic asset integrity check failed');
  }
  return bytes;
}

export async function openBrowserWasmArgon2id() {
  if (typeof WebAssembly === 'undefined' || !crypto.subtle) return null;
  for (const asset of assets) {
    const bytes = await fetchBinary(asset);
    if (!bytes || !WebAssembly.validate(bytes)) continue;
    let memory: WebAssembly.Memory;
    let instance: WebAssembly.Instance;
    try {
      memory = new WebAssembly.Memory({ initial: 1040, maximum: 1042 });
      ({ instance } = await WebAssembly.instantiate(bytes, { env: { memory } }));
    } catch (error) {
      if (error instanceof WebAssembly.CompileError || error instanceof RangeError) return null;
      throw error;
    }
    function run(input: Parameters<typeof argon2id>[0]) {
      try {
        return argon2id(input, { instance, memory });
      } finally {
        new Uint8Array(memory.buffer).fill(0);
      }
    }
    const verification = run({ password: new Uint8Array(32).fill(1), salt: new Uint8Array(16).fill(2),
      ad: new Uint8Array(12).fill(4), secret: new Uint8Array(8).fill(3), parallelism: 4,
      passes: 3, memorySize: 32, tagLength: 32 });
    try {
      if (hex(verification) !== '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659') {
        throw new Error('Browser Argon2id self-test failed');
      }
    } finally {
      verification.fill(0);
    }
    return {
      derive(input: Input) {
        const { secret, salt, profile, lengthBytes, personalization } = input;
        const { memoryKib, iterations, parallelism } = profile;
        const eligible = isRegisteredArgon2Profile(profile, VAULT_WRAP_ARGON2)
          || (personalization === MASTER_WRAP_CONTEXT && isRegisteredArgon2Profile(profile, PROFILE_UPGRADE_ARGON2))
          || (personalization === undefined && (isRegisteredArgon2Profile(profile, IDENTITY_PROOF_ARGON2)
            || isRegisteredArgon2Profile(profile, VAULT_ARCHIVE_V1_ARGON2)));
        if (lengthBytes !== 32 || salt.length < 8 || salt.length > 512
          || !contexts.has(personalization) || secret.length > 8192) return null;
        if (!eligible) return null;
        const password = encoder.encode(secret);
        try {
          if (password.length < 8 || password.length > 8192) return null;
          return run({ password, salt, ad: personalization ? encoder.encode(personalization) : undefined,
            parallelism, passes: iterations, memorySize: memoryKib, tagLength: lengthBytes });
        } finally {
          password.fill(0);
        }
      },
    };
  }
  return null;
}
