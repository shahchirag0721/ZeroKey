import type { VaultReadbackVerifier } from '../vaultProfileReadback.ts';
import type { VaultKdfMaterial } from '../vaultCrypto.ts';

const ABI_VERSION = 1;
export const READBACK_FRAME_BYTES = 2048;
const MEMORY_BYTES = 128 * 1024;
export const MAX_READBACK_ARTIFACT_BYTES = 32 * 1024;
const encoder = new TextEncoder();

type Scope = Readonly<{ account: string; epoch: number; operation: number; cancelled?: boolean }>;
type Fields = Readonly<Record<string, unknown>>;
export type ReadbackPhase = 0 | 1 | 2;
type SubmitReadback = (encode: (buffer: Uint8Array<ArrayBuffer>) => number, phase: ReadbackPhase) => boolean | Promise<boolean>;

function snapshotScope(scope: Scope) {
  const { account, epoch, operation, cancelled } = scope;
  if (typeof account !== 'string' || !/^[\x20-\x7e]{1,128}$/.test(account)
    || !Number.isSafeInteger(epoch) || epoch < 1 || !Number.isSafeInteger(operation) || operation < 1
    || (cancelled !== undefined && typeof cancelled !== 'boolean')) throw new Error('Invalid vault SDK scope');
  return { account, epoch, operation, cancelled };
}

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

function profileSnapshot(input: unknown): Fields {
  const profile = fields(input, profileFields);
  for (const name of ['masterWrapProfile', 'recoveryWrapProfile']) {
    if (profile[name] !== undefined) profile[name] = Object.freeze(fields(profile[name], wrapFields));
  }
  return Object.freeze(profile);
}

// Fixed v1 encoding shared with readback_wire.rs. The writer only encodes
// representable transport values. ZeroKey profile validation lives in Rust.
class FrameWriter {
  private position = 0;
  private readonly view: DataView<ArrayBuffer>;
  private readonly bytes: Uint8Array<ArrayBuffer>;

  constructor(bytes: Uint8Array<ArrayBuffer>) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get length() { return this.position; }

  u32(value: unknown) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
      throw new Error('Invalid readback integer');
    }
    this.view.setUint32(this.position, value, true);
    this.position += 4;
  }

  u64(value: unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid readback revision');
    this.view.setBigUint64(this.position, BigInt(value), true);
    this.position += 8;
  }

  text(value: unknown) {
    if (typeof value !== 'string' || value.length > this.bytes.length - this.position - 4) {
      throw new Error('Invalid readback text');
    }
    // This ABI uses ASCII identifiers and protocol text. Each code unit
    // therefore encodes to exactly one byte, with no replacement or truncation.
    if (/[^\x20-\x7e]/.test(value)) throw new Error('Invalid readback text encoding');
    this.u32(value.length);
    const { written } = encoder.encodeInto(value, this.bytes.subarray(this.position));
    this.position += written;
  }

  ticket(scope: Scope) {
    this.text(scope.account);
    this.u64(scope.epoch);
    this.u64(scope.operation);
  }

  profile(profile: Fields) {
    this.text(profile.kdfAlgorithm);
    this.text(profile.kdfSalt);
    this.u32(profile.argon2MemoryKib);
    this.u32(profile.argon2Iterations);
    this.u32(profile.argon2Parallelism);
    this.u64(profile.keyVersion);
    const generation = profile.rootGeneration;
    this.u32(Number(generation !== undefined));
    if (generation !== undefined) this.u64(generation);
    this.text(profile.vaultKeyWrappedByMaster);
    this.text(profile.masterWrapNonce);
    this.text(profile.vaultKeyWrappedByRecovery);
    this.text(profile.recoveryWrapNonce);
    for (const wrap of [profile.masterWrapProfile, profile.recoveryWrapProfile] as (Fields | undefined)[]) {
      this.u32(Number(wrap !== undefined));
      if (!wrap) continue;
      this.u32(wrap.version);
      this.u32(wrap.purpose === 'master' ? 0 : wrap.purpose === 'recovery' ? 1 : 2);
      this.text(wrap.algorithm);
      this.text(wrap.salt);
      this.u32(wrap.memoryKib);
      this.u32(wrap.iterations);
      this.u32(wrap.parallelism);
      this.u64(wrap.generation);
    }
  }
}

/** Load from a trusted release digest. Browser callers run this in a worker. */
export async function loadRustReadbackModule(
  artifact: Uint8Array<ArrayBuffer>,
  expectedSha256: string,
): Promise<SubmitReadback> {
  if (artifact.byteLength > MAX_READBACK_ARTIFACT_BYTES || !/^[0-9a-f]{64}$/.test(expectedSha256)) {
    throw new Error('Unexpected recovery SDK artifact metadata');
  }
  const snapshot = Uint8Array.from(artifact);
  const sha256 = new Uint8Array(await crypto.subtle.digest('SHA-256', snapshot));
  const hex = Array.from(sha256, byte => byte.toString(16).padStart(2, '0')).join('');
  if (hex !== expectedSha256) throw new Error('Recovery SDK artifact integrity check failed');
  const module = await WebAssembly.compile(snapshot);
  if (WebAssembly.Module.imports(module).length !== 0) throw new Error('Unexpected recovery SDK imports');
  const instance = await WebAssembly.instantiate(module);
  const { memory, readback_version, readback_input, readback_capacity, readback_check } = instance.exports;
  if (!(memory instanceof WebAssembly.Memory) || memory.buffer.byteLength !== MEMORY_BYTES
    || typeof readback_version !== 'function' || readback_version() !== ABI_VERSION
    || typeof readback_input !== 'function' || typeof readback_capacity !== 'function' || readback_capacity() !== READBACK_FRAME_BYTES
    || typeof readback_check !== 'function') throw new Error('Unexpected recovery SDK ABI');
  const offset: number = readback_input();
  if (!Number.isInteger(offset) || offset < 0 || offset > MEMORY_BYTES - READBACK_FRAME_BYTES) {
    throw new Error('Unexpected recovery SDK memory layout');
  }
  const arena = new Uint8Array(memory.buffer, offset, READBACK_FRAME_BYTES);
  const checkFrame = readback_check;
  return (encode, phase) => {
    try {
      return checkFrame(encode(arena), phase) === 1;
    } finally {
      arena.fill(0);
    }
  };
}

export function bindRustVaultReadback(submit: SubmitReadback, assertAvailable?: () => void) {
  function forOperation(scope: Scope, readScope: () => Scope): VaultReadbackVerifier {
    const prepared = snapshotScope(scope);
    function currentScope() {
      assertAvailable?.();
      const current = snapshotScope(readScope());
      if (prepared.cancelled || current.cancelled || current.account !== prepared.account
        || current.epoch !== prepared.epoch || current.operation !== prepared.operation) {
        throw new Error('Vault SDK rejected readback for an inactive operation');
      }
      return current;
    }
    const verify: VaultReadbackVerifier['verify'] = async ({ expected, candidate, verifyRoot, assertCurrent, policy, rejectionMessage }) => {
      assertCurrent();
      const policyCode = policy === 'exact' ? 0 : policy === 'recovery' ? 1 : undefined;
      if (policyCode === undefined) throw new Error('Unsupported vault SDK readback policy');
      const expectedSnapshot = profileSnapshot(expected);
      const candidateSnapshot = profileSnapshot(candidate);
      async function check(phase: ReadbackPhase) {
        assertCurrent();
        // Read platform state before taking the synchronous arena. Nothing
        // holding it invokes a host callback or crosses an await boundary.
        const current = currentScope();
        const accepted = await submit(buffer => {
          const frame = new FrameWriter(buffer);
          frame.u32(policyCode);
          frame.ticket(prepared);
          frame.ticket(current);
          frame.u32(Number(current.cancelled === true));
          frame.profile(expectedSnapshot);
          frame.profile(candidateSnapshot);
          return frame.length;
        }, phase);
        // A worker reply can arrive after the account, epoch or operation changed.
        assertCurrent();
        currentScope();
        if (accepted !== true) throw new Error(rejectionMessage);
      }
      await check(0);
      assertCurrent();
      currentScope();
      // Rust checked the typed projection. The provider sees that same
      // snapshot, and both the returned profile and the provider's input
      // stay independent of later mutations of the transport object.
      const verifiedProfile = candidateSnapshot as unknown as VaultKdfMaterial;
      const rootMatches = await verifyRoot(verifiedProfile);
      const authenticated = rootMatches === true;
      await check(authenticated ? 1 : 2);
      // The host's AEAD result is authoritative even if the worker accepts
      // the failure phase because of an adapter or protocol defect.
      if (!authenticated) throw new Error(rejectionMessage);
      assertCurrent();
      currentScope();
      return verifiedProfile;
    };
    // Check the selected scope before a caller can dispatch its mutation.
    currentScope();
    return Object.freeze({ assertCurrent: () => { currentScope(); }, verify });
  }

  return Object.freeze({ forOperation });
}

export async function loadRustRecoveryReadback(artifact: Uint8Array<ArrayBuffer>, expectedSha256: string) {
  return bindRustVaultReadback(await loadRustReadbackModule(artifact, expectedSha256));
}
