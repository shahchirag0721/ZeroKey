type Profile = { memoryKib: number; iterations: number; parallelism: number };

type Exports = {
  memory: WebAssembly.Memory;
  validate_profile: (memory: number, passes: number, lanes: number) => number;
  validate_profile_batch: (count: number) => number;
  profile_table: () => number;
  profile_table_capacity: () => number;
};

function isU32(value: number) {
  return Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function canEncode(memoryKib: number, iterations: number, parallelism: number) {
  return isU32(memoryKib) && isU32(iterations) && isU32(parallelism);
}

// The caller owns one instance for the experiment. The table holds public
// integers and each synchronous call consumes the table before it is reused.
export async function loadRustProfileAdapter(bytes: Uint8Array<ArrayBuffer>, expectedSha256: string) {
  if (bytes.length > 2048 || !/^[a-f0-9]{64}$/.test(expectedSha256)) {
    throw new Error('Unexpected profile adapter artifact metadata');
  }
  // The private snapshot ensures compilation uses the exact verified public bytes.
  const snapshot = Uint8Array.from(bytes);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', snapshot));
  const hexadecimal = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  if (hexadecimal !== expectedSha256) throw new Error('Profile adapter integrity check failed');
  const module = await WebAssembly.compile(snapshot);
  if (WebAssembly.Module.imports(module).length !== 0) throw new Error('Unexpected profile adapter host imports');
  const { exports } = await WebAssembly.instantiate(module);
  const wasm: Partial<Exports> = exports;
  const { memory, profile_table, profile_table_capacity, validate_profile, validate_profile_batch } = wasm;
  if (!(memory instanceof WebAssembly.Memory) || typeof profile_table !== 'function' || typeof profile_table_capacity !== 'function'
    || typeof validate_profile !== 'function' || typeof validate_profile_batch !== 'function') {
    throw new Error('Unexpected profile adapter exports');
  }
  const capacity = profile_table_capacity();
  const offset = profile_table();
  const words = capacity * 3;
  if (capacity !== 256 || memory.buffer.byteLength !== 131072 || offset % 4 !== 0
    || offset < 0 || offset > memory.buffer.byteLength - words * 4) {
    throw new Error('Unexpected profile adapter memory layout');
  }
  const table = new Uint32Array(memory.buffer, offset, words);
  let batchActive = false;
  return {
    capacity,
    memoryBytes: memory.buffer.byteLength,
    admits(profile: Profile) {
      const { memoryKib, iterations, parallelism } = profile;
      return canEncode(memoryKib, iterations, parallelism) && validate_profile(memoryKib, iterations, parallelism) === 1;
    },
    admitBatch(profiles: readonly Profile[], result: Uint8Array) {
      if (batchActive) throw new Error('Profile batch is already active');
      batchActive = true;
      // A failure before dispatch can leave a partially filled table.
      let usedWords = 0;
      try {
        const count = profiles.length;
        if (!Number.isSafeInteger(count) || count < 0 || count > capacity || result.length < count) {
          throw new RangeError('Profile batch exceeds capacity');
        }
        for (let index = 0; index < count; index++) {
          const { memoryKib, iterations, parallelism } = profiles[index];
          const base = index * 3;
          const admitted = canEncode(memoryKib, iterations, parallelism);
          table[base] = admitted ? memoryKib : 0;
          table[base + 1] = admitted ? iterations : 0;
          table[base + 2] = admitted ? parallelism : 0;
          usedWords = base + 3;
        }
        if (validate_profile_batch(count) !== 0) throw new RangeError('Profile batch rejected');
        // WASM cleared the work factors. Consume and clear the result cells.
        for (let index = 0; index < count; index++) {
          result[index] = table[index * 3];
          table[index * 3] = 0;
        }
        usedWords = 0;
      } finally {
        if (usedWords > 0) table.fill(0, 0, usedWords);
        batchActive = false;
      }
    },
  };
}
