import { ARGON2ID_VERSION as version, deriveNobleArgon2id } from '../src/lib/crypto/nobleArgon2.ts';
const encode = value => new TextEncoder().encode(value);
const fixed = (length, byte) => new Uint8Array(length).fill(byte);
const ascending = length => Uint8Array.from({ length }, (_, index) => index);
const hex = bytes => Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
const empty = new Uint8Array();
const accountKey = 'F7T7AY-RC8TKH-KBH4PT-PGUZCH';
const passphrase = '  ZeroKey synthetic α𐐷 passphrase  ';

const fixtures = [
  {
    name: 'RFC 9106 §5.3', password: fixed(32, 1), salt: fixed(16, 2), secret: fixed(8, 3), data: fixed(12, 4),
    memoryKib: 32, passes: 3, lanes: 4, outputLength: 32,
    expected: '0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659',
  },
  {
    name: 'Master wrap reference', password: encode(passphrase), salt: Uint8Array.from([...ascending(15), 255]),
    data: encode('zerokey:root-key-wrap:v1:master'), memoryKib: 65536, passes: 3, lanes: 1, outputLength: 32,
    expected: '9d56b353c765988840e29a1f95a07669212323c70c5b36ea871f62033912a877',
  },
  {
    name: 'Current master wrap', password: encode(JSON.stringify([passphrase, accountKey])), salt: ascending(16),
    data: encode('zerokey:root-key-wrap:v1:master'), memoryKib: 65536, passes: 3, lanes: 1, outputLength: 32, timed: true,
  },
  {
    name: 'Sign-in proof', password: encode(passphrase + '\u241f' + accountKey), salt: ascending(16),
    memoryKib: 32768, passes: 2, lanes: 1, outputLength: 32, timed: true,
  },
  {
    name: 'Recovery wrap', password: encode('JDUQAS-FAEMNU-HQWNYA-T7PYPK'), salt: fixed(16, 0xa5),
    data: encode('zerokey:root-key-wrap:v1:recovery'), memoryKib: 65536, passes: 3, lanes: 1, outputLength: 32, timed: true,
  },
  {
    name: 'Historical recovery token and long salt', password: encode('Åßlegacy.recovery'),
    salt: encode(`recovery:${'a'.repeat(63)}@${'b'.repeat(63)}.${'c'.repeat(63)}.example:zerokey:v2`),
    memoryKib: 32768, passes: 2, lanes: 1, outputLength: 32,
  },
  {
    name: 'Historical non-aligned profile and 48-byte output', password: encode(' legacy\u0000bytes '), salt: fixed(8, 0xff),
    memoryKib: 8193, passes: 2, lanes: 2, outputLength: 48,
  },
  {
    name: 'Two-lane upgraded wrap', password: encode(JSON.stringify([passphrase, accountKey])), salt: fixed(16, 0x65),
    data: encode('zerokey:root-key-wrap:v1:master'), memoryKib: 66560, passes: 4, lanes: 2, outputLength: 32,
  },
];

const noble = ({ password, salt, data, secret, memoryKib, passes, lanes, outputLength }) => deriveNobleArgon2id(
  password, salt, { memoryKib, iterations: passes, parallelism: lanes }, outputLength, data, secret,
);

function validate(condition, message) {
  if (!condition) throw new Error(message);
}

async function loadCandidate(expectedDigest) {
  const start = performance.now();
  const response = await fetch('/candidate.wasm', { cache: 'no-store' });
  validate(response.ok && response.headers.get('content-type') === 'application/wasm', 'Invalid candidate response');
  const bytes = await response.arrayBuffer();
  validate(hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))) === expectedDigest, 'Candidate integrity mismatch');
  const module = await WebAssembly.compile(bytes);
  validate(WebAssembly.Module.imports(module).length === 0, 'Unexpected WASM import');
  const permitted = new Set(['memory', 'zk_argon2_buffer', 'zk_argon2id_v19', 'zk_argon2_ad_capacity', '__heap_base', '__data_end']);
  validate(WebAssembly.Module.exports(module).every(({ name }) => permitted.has(name)), 'Unexpected WASM export');
  const { exports } = await WebAssembly.instantiate(module);
  const { memory, zk_argon2_buffer: buffer, zk_argon2id_v19: derive, zk_argon2_ad_capacity: adCapacity } = exports;
  validate(memory instanceof WebAssembly.Memory && typeof buffer === 'function' && typeof derive === 'function', 'Unsupported candidate ABI');
  const memoryBeforeBytes = memory.buffer.byteLength;
  const adStorageBytes = adCapacity ? 64 : 32;
  const maxAdBytes = adCapacity ? adCapacity() : 32;
  validate(Number.isInteger(maxAdBytes) && maxAdBytes > 0 && maxAdBytes <= adStorageBytes, 'Invalid provider capability');
  const offsets = [0, 8192, 8704, 8704 + adStorageBytes, 8768 + adStorageBytes, 8832 + adStorageBytes];
  const supports = fixture => (fixture.data?.length ?? 0) <= maxAdBytes;
  function invoke(fixture, parameters = {}) {
    const base = buffer();
    validate(base > 0, 'Invalid candidate exchange');
    const ingress = new Uint8Array(memory.buffer, base, offsets[5]);
    const inputs = [fixture.password, fixture.salt, fixture.data ?? empty, fixture.secret ?? empty];
    for (const [index, value] of inputs.entries()) {
      validate(value.length <= offsets[index + 1] - offsets[index], 'Oversized fixture input');
      ingress.set(value, offsets[index]);
    }
    const lengths = inputs.map(value => value.length);
    lengths[2] = parameters.dataLength ?? lengths[2];
    const status = derive(parameters.version ?? version, parameters.memoryKib ?? fixture.memoryKib,
      fixture.passes, fixture.lanes, ...lengths, fixture.outputLength);
    const exchange = new Uint8Array(memory.buffer, base, offsets[5]);
    validate(exchange.subarray(0, offsets[4]).every(value => value === 0), 'Candidate left credential bytes in the exchange');
    const bytes = exchange.slice(offsets[4], offsets[4] + fixture.outputLength);
    exchange.fill(0);
    return { status, bytes };
  }
  return { invoke, supports, maxAdBytes, memory, memoryBeforeBytes, initializationMs: performance.now() - start };
}

async function loadOpenPgp(fileHashes, forceScalar) {
  const start = performance.now();
  const { default: setup } = await import('/openpgp/setup.js');
  let flavor;
  let memory;
  const checked = {};
  for (const name of ['simd', 'no-simd']) {
    const response = await fetch(`/openpgp/${name}.wasm`, { cache: 'no-store' });
    validate(response.ok && response.headers.get('content-type') === 'application/wasm', 'Invalid OpenPGP response');
    const bytes = await response.arrayBuffer();
    validate(hex(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))) === fileHashes[name], 'OpenPGP fixture integrity mismatch');
    checked[name] = bytes;
  }
  const instantiate = name => async imports => {
    const loaded = await WebAssembly.instantiate(checked[name], imports);
    flavor = name;
    memory = imports.env.memory;
    return loaded;
  };
  const derive = await setup(instantiate(forceScalar ? 'no-simd' : 'simd'), instantiate('no-simd'));
  let retainedBlocks;
  function run(fixture, provider = derive, workingMemory = memory) {
    try {
      return provider({ password: fixture.password, salt: fixture.salt,
        ad: fixture.data, secret: fixture.secret, parallelism: fixture.lanes, passes: fixture.passes,
        memorySize: fixture.memoryKib, tagLength: fixture.outputLength });
    } finally {
      const bytes = new Uint8Array(workingMemory.buffer);
      retainedBlocks ??= bytes.subarray(8192, 16384).some(value => value !== 0);
      bytes.fill(0);
    }
  }
  async function verifyCleanup(fixture) {
    const cleared = wasmMemory => new Uint8Array(wasmMemory.buffer).every(value => value === 0);
    run(fixture).fill(0);
    validate(cleared(memory), 'OpenPGP left linear-memory data after success');

    const interruption = new Error('Synthetic provider interruption');
    let faultMemory;
    let failNextMix = true;
    let dirtyAtFailure = false;
    const instantiateFault = async imports => {
      faultMemory = imports.env.memory;
      const { instance } = await WebAssembly.instantiate(checked[flavor], imports);
      const exports = instance.exports;
      const G = (left, right, output, scratch) => {
        exports.G(left, right, output, scratch);
        if (!failNextMix) return;
        failNextMix = false;
        dirtyAtFailure = new Uint8Array(faultMemory.buffer, output, 1024).some(value => value !== 0);
        throw interruption;
      };
      return { instance: { exports: { ...exports, G } } };
    };
    const faultingProvider = await setup(instantiateFault, instantiateFault);
    let interrupted = false;
    try {
      run(fixture, faultingProvider, faultMemory).fill(0);
    } catch (error) {
      if (error !== interruption) throw error;
      interrupted = true;
    }
    validate(interrupted && dirtyAtFailure && cleared(faultMemory), 'OpenPGP left data after provider interruption');
    const recovered = run(fixture, faultingProvider, faultMemory);
    const matches = hex(recovered) === fixture.expected;
    recovered.fill(0);
    validate(matches && cleared(faultMemory), 'OpenPGP failed cleanup or correctness after reuse');
    return { success: true, interruption: true, reuse: true };
  }
  return { flavor, memory, initializationMs: performance.now() - start, derive: run,
    retainedBlocksObserved: () => retainedBlocks, verifyCleanup };
}

async function checkEnvelopeInterop(oracleBytes, candidateBytes) {
  const importKey = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const keys = await Promise.all([importKey(oracleBytes), importKey(candidateBytes)]);
  const payload = fixed(32, 0x45);
  for (let index = 0; index < keys.length; index += 1) {
    const context = { name: 'AES-GCM', iv: fixed(12, index + 1), additionalData: encode('zerokey:synthetic-envelope-binding') };
    const ciphertext = await crypto.subtle.encrypt(context, keys[index], payload);
    const opened = new Uint8Array(await crypto.subtle.decrypt(context, keys[1 - index], ciphertext));
    validate(hex(opened) === hex(payload), 'Cross-provider envelope mismatch');
    const tampered = { ...context, additionalData: fixed(32, 13) };
    const rejected = await crypto.subtle.decrypt(tampered, keys[1 - index], ciphertext).then(() => false, () => true);
    validate(rejected, 'Altered envelope binding was accepted');
    opened.fill(0);
  }
  payload.fill(0);
}

async function timed(provider, fixture) {
  const started = performance.now();
  const value = await provider(fixture);
  return { value, milliseconds: Number((performance.now() - started).toFixed(2)) };
}

async function benchmark({ candidateDigest, openPgpFileHashes, forceScalar, warmProfile, samples, cleanupOnly }) {
  const candidate = candidateDigest ? await loadCandidate(candidateDigest) : null;
  const openPgp = openPgpFileHashes ? await loadOpenPgp(openPgpFileHashes, forceScalar) : null;
  if (cleanupOnly) {
    const cleanup = await openPgp.verifyCleanup(fixtures[0]);
    return { variant: 'Argon2id', version, warm: [], openpgp: { flavor: openPgp.flavor, cleanup } };
  }
  function rust(fixture) {
    const { status, bytes } = candidate.invoke(fixture);
    validate(status === 0, `Candidate failed ${fixture.name}`);
    return bytes;
  }
  const cold = {};
  const providers = [
    ...(candidate ? [{ name: 'rust', run: rust, supports: candidate.supports }] : []),
    ...(openPgp ? [{ name: 'openpgp', run: openPgp.derive, supports: () => true }] : []),
  ];
  const compatibility = Object.fromEntries(providers.map(({ name }) => [name, { matched: 0, unsupported: [], envelopePairs: 0 }]));
  const memoryAfterFixtures = [];
  for (const fixture of fixtures) {
    const baseline = await timed(noble, fixture);
    if (fixture.expected) validate(hex(baseline.value) === fixture.expected, `Golden vector mismatch: ${fixture.name}`);
    if (fixture === fixtures[0]) cold.rfc9106 = { noble: baseline.milliseconds };
    for (const { name, run, supports } of providers) {
      const findings = compatibility[name];
      if (!supports(fixture)) {
        findings.unsupported.push({ fixture: fixture.name, associatedDataBytes: fixture.data?.length ?? 0 });
        continue;
      }
      const comparison = await timed(run, fixture);
      validate(hex(comparison.value) === hex(baseline.value), `${name} cross-provider mismatch: ${fixture.name}`);
      findings.matched += 1;
      if (fixture.name === 'Current master wrap' || fixture.name === 'Recovery wrap') {
        await checkEnvelopeInterop(baseline.value, comparison.value);
        findings.envelopePairs += 1;
      }
      if (fixture === fixtures[0]) cold.rfc9106[name] = comparison.milliseconds;
      comparison.value.fill(0);
    }
    baseline.value.fill(0);
    memoryAfterFixtures.push({ fixture: fixture.name, rustBytes: candidate?.memory.buffer.byteLength ?? null,
      openPgpBytes: openPgp?.memory.buffer.byteLength ?? null });
  }
  if (candidate) {
    for (const input of [{ version: 0x10 }, { memoryKib: 262145 }, { dataLength: candidate.maxAdBytes + 1 }]) {
      const rejected = candidate.invoke(fixtures[0], input);
      validate(rejected.status === 1 && rejected.bytes.every(value => value === 0), 'Candidate failed rejection or output wipe');
    }
  }
  const warm = [];
  if (warmProfile) validate(fixtures.some(fixture => fixture.timed && fixture.name === warmProfile), 'Unknown warm timing profile');
  for (const fixture of fixtures.filter(item => item.timed && samples > 0 && (!warmProfile || item.name === warmProfile))) {
    const runnable = [{ name: 'noble', run: noble }, ...providers.filter(provider => provider.supports(fixture))];
    const byProvider = Object.fromEntries(runnable.map(({ name }) => [name, []]));
    for (let sample = 0; sample < samples; sample += 1) {
      for (let offset = 0; offset < runnable.length; offset += 1) {
        const { name, run } = runnable[(sample + offset) % runnable.length];
        const result = await timed(run, fixture);
        byProvider[name].push(result.milliseconds);
        result.value.fill(0);
      }
    }
    warm.push({ profile: fixture.name, memoryKib: fixture.memoryKib, passes: fixture.passes, lanes: fixture.lanes,
      outputBytes: fixture.outputLength, samples, byProvider });
  }
  const openPgpCleanup = await openPgp?.verifyCleanup(fixtures[0]);
  return { variant: 'Argon2id', version, compatibilityFixtures: fixtures.length, compatibility, cold, warm, memoryAfterFixtures,
    rust: candidate ? { initializationMs: candidate.initializationMs, linearMemoryBeforeBytes: candidate.memoryBeforeBytes,
      linearMemoryAfterBytes: candidate.memory.buffer.byteLength, maxAssociatedDataBytes: candidate.maxAdBytes, validatedRejections: 3 } : null,
    openpgp: openPgp ? { initializationMs: openPgp.initializationMs, flavor: openPgp.flavor,
      linearMemoryAfterBytes: openPgp.memory.buffer.byteLength,
      retainedBlocksObserved: openPgp.retainedBlocksObserved(), benchmarkWipesLinearMemory: true, cleanup: openPgpCleanup } : null };
}

self.postMessage({ ready: true });
self.addEventListener('message', async ({ data }) => {
  try { self.postMessage({ result: await benchmark(data) }); }
  catch (error) { self.postMessage({ failure: error instanceof Error ? error.message : 'Benchmark failed' }); }
}, { once: true });
