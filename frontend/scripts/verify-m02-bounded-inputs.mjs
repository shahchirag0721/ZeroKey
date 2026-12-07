import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ORGANIZATION_ENVELOPE_V3 as policy } from '../../backend/org/v3/organizationEnvelopePolicy.mjs';
import security from '../../backend/lib/security.js';

const [directory, seed = randomBytes(4).toString('hex')] = process.argv.slice(2);
assert.ok(directory && /^[a-f\d]{8}$/i.test(seed), 'Pass the WASM directory and optionally an eight-digit hex seed.');
let state = Number.parseInt(seed, 16);
const hashes = {};
const results = {};

function sample(limit) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return Math.floor(state / 2 ** 32 * limit);
}

async function load(file) {
  const bytes = await readFile(join(directory, file));
  hashes[file] = createHash('sha256').update(bytes).digest('hex');
  const { module, instance } = await WebAssembly.instantiate(bytes);
  assert.deepEqual(WebAssembly.Module.imports(module), []);
  return instance.exports;
}

async function check(name, count, run) {
  const start = performance.now();
  for (let index = 0; index < count; index++) {
    try {
      await run(index);
    } catch (cause) {
      throw new Error(`${name} failed at sample ${index}, seed ${seed}.`, { cause });
    }
  }
  results[name] = { cases: count, passed: count, durationMs: Math.round(performance.now() - start) };
}

const kit = await load('recovery-kit-v1-framing.wasm');
const kitFrame = Buffer.concat([Buffer.from('ZKRECKIT\x01\x01abcdefghijklmnop123456789ABC'), Buffer.alloc(75)]);
await check('recoveryKitFraming', 2048, () => {
  const length = sample(3) ? kitFrame.length : sample(257);
  const offset = sample(kitFrame.length);
  const replacement = sample(256);
  const readOffset = sample(kitFrame.length + 2);
  const admitted = length === kitFrame.length && (offset >= 10 || replacement === kitFrame[offset]);
  const expected = admitted && readOffset < length ? (readOffset === offset ? replacement : kitFrame[readOffset]) : 256;
  assert.equal(kit.zerokey_test_recovery_kit_v1_frame_byte(length, offset, replacement, readOffset), expected);
});

const wire = await load('organization-wire.wasm');
const wireInput = new Uint8Array(wire.memory.buffer, wire.test_wire_input(), policy.maxItemEncodedLength);
const wireOutput = new Uint8Array(wire.memory.buffer, wire.test_wire_output(), wireInput.length / 4 * 3);
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
let lastWireSize = 0;
function expectedWire(bytes, historical) {
  try {
    const raw = utf8.decode(bytes);
    const value = historical ? raw.trim() : raw;
    if (historical && !security.isBase64(value)) return null;
    const decoded = historical ? Buffer.from(value, 'base64') : Buffer.from(atob(value), 'latin1');
    if (!decoded.length || (!historical && decoded.toString('base64') !== value)) return null;
    return (historical ? utf8 : new TextDecoder('utf-8', { fatal: true })).decode(decoded);
  } catch {
    return null;
  }
}

await check('organizationWire', 1536, () => {
  const domain = sample(2);
  const historical = sample(2);
  const payload = Buffer.from(Array.from({ length: sample(256) }, () => sample(2) ? 33 + sample(94) : sample(256)));
  const base64 = Buffer.from(Buffer.from(payload.map(byte => 33 + byte % 94)).toString('base64'));
  const variants = [payload, base64, Buffer.concat([Buffer.from('\ufeff\u00a0'), base64, Buffer.from('\u2029')]),
    base64.subarray(0, Math.max(0, base64.length - 1)), Buffer.concat([base64, Buffer.from('===')])];
  const bytes = variants[sample(variants.length)];
  const capacity = sample(4) ? wireOutput.length : sample(128);
  const expected = expectedWire(bytes, historical);
  const decodedLength = expected === null ? 0 : Buffer.byteLength(expected);
  wireInput.set(bytes);
  const size = wire.test_wire_decode(domain, historical, bytes.length, capacity);
  assert.ok(wireInput.subarray(0, bytes.length).every(byte => byte === 0));
  if (expected === null) {
    assert.ok(size === -2 || size === -7);
    assert.ok(wireOutput.subarray(0, lastWireSize).every(byte => byte === 0));
    lastWireSize = 0;
    return;
  }
  assert.equal(size, decodedLength > capacity ? -7 : decodedLength);
  if (size >= 0) assert.equal(Buffer.from(wireOutput.subarray(0, size)).toString('utf8'), expected);
  assert.ok(wireOutput.subarray(Math.max(size, 0), lastWireSize).every(byte => byte === 0));
  lastWireSize = Math.max(size, 0);
});

const readback = await load('browser-readback.wasm');
const arena = new Uint8Array(readback.memory.buffer, readback.readback_input(), readback.readback_capacity());
await check('personalReadbackInput', 2048, () => {
  const length = sample(arena.length + 33);
  const phase = sample(5);
  arena.set(Buffer.from(Array.from({ length: arena.length }, () => sample(256))));
  // Use a known ABI selector so arbitrary bounded data also reaches the frame parser.
  arena.set([sample(2), 0, 0, 0]);
  assert.equal(readback.readback_check(length, phase), 0);
  assert.ok(arena.every(byte => byte === 0));
});

console.log(JSON.stringify({ node: process.version, seed, hashes, results,
  peakProcessRssKiB: process.resourceUsage().maxRSS, userCpuUs: process.resourceUsage().userCPUTime,
  systemCpuUs: process.resourceUsage().systemCPUTime }));
