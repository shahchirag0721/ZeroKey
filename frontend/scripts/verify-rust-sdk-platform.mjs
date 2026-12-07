import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const artifact = readFileSync(process.argv[2]);
const module = new WebAssembly.Module(artifact);
assert.deepEqual(WebAssembly.Module.imports(module), []);
const { exports } = new WebAssembly.Instance(module);
assert.equal(exports.memory.buffer.byteLength, 131072);
assert.throws(() => exports.memory.grow(1), RangeError);
const checks = exports.run_readback_consumer();
assert.equal(checks, 27);
assert.equal(exports.run_readback_consumer(), checks);
console.log(JSON.stringify({
  target: 'wasm32-unknown-unknown',
  runtime: process.version,
  checks,
  runs: 2,
  bytes: artifact.length,
  sha256: createHash('sha256').update(artifact).digest('hex'),
  fixedLinearMemoryBytes: exports.memory.buffer.byteLength,
  hostImports: 0,
}, null, 2));
