import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { openRecoveryKit } from '../src/lib/recoveryKit.ts';

assert.equal(process.argv.length, 3, 'Pass the isolated Rust Recovery Kit conformance WASM.');
const wasm = await readFile(process.argv[2]);
const firstStart = performance.now();
const { module, instance } = await WebAssembly.instantiate(wasm);
const firstCompileAndInstantiateMs = performance.now() - firstStart;
assert.equal(WebAssembly.Module.imports(module).length, 0, 'The isolated probe must have no host imports');
const validate = instance.exports.zerokey_test_recovery_kit_v1_header_byte;
const readFrame = instance.exports.zerokey_test_recovery_kit_v1_frame_byte;
assert.equal(typeof validate, 'function');
const reference = Buffer.concat([Buffer.from('ZKRECKIT\x01\x01abcdefghijklmnop123456789ABC'), Buffer.alloc(75)]);
const headerLength = 38;
assert.equal(reference.length, 113);
const cases = [];

for (let offset = 0; offset < 10; offset++) {
  for (let byte = 0; byte <= 255; byte++) {
    const input = Buffer.from(reference);
    input[offset] = byte;
    cases.push({ input, length: input.length, offset, value: byte });
  }
}
for (let length = 0; length <= 256; length++) {
  const input = Buffer.alloc(length);
  reference.copy(input);
  cases.push({ input, length });
}
for (let offset = 10; offset < headerLength; offset++) {
  const input = Buffer.from(reference);
  input[offset] ^= 255;
  cases.push({ input, length: input.length, offset, value: input[offset] });
}
cases.push({ input: reference, length: 0xffffffff });

for (let length = 0; length <= headerLength + 1; length++) {
  if (length !== headerLength) assert.equal(validate(113, length, 255, 0, 0), 256);
}

let admitted = 0;
for (const [index, { input, length, offset = 255, value = 0 }] of cases.entries()) {
  const frame = length === input.length ? new Blob([input]) : {
    size: length,
    arrayBuffer() { assert.fail('Oversized file was read'); },
  };
  // The empty passphrase terminates immediately after structural admission.
  // Neither implementation derives keys or processes credential material.
  let acceptedByApp;
  await assert.rejects(openRecoveryKit(frame, ''), error => {
    acceptedByApp = error.message === 'Enter the Recovery Kit protection passphrase.';
    return acceptedByApp || error.message === 'This file is not a supported ZeroKey Recovery Kit.';
  });
  const readByte = index => validate(length, headerLength, offset, value, index);
  assert.equal(readByte(0) !== 256, acceptedByApp, `Admission mismatch at input ${index}`);
  const fullByte = index => readFrame(length, offset, value, index);
  assert.equal(fullByte(0) !== 256, acceptedByApp, `Whole-frame admission mismatch at input ${index}`);
  if (acceptedByApp) {
    const publicHeader = input.subarray(0, headerLength);
    const bytes = Array.from({ length: headerLength + 28 }, (_, index) => readByte(index));
    assert.ok(bytes.every(byte => byte >= 0 && byte <= 255), 'Admitted public bytes must be readable');
    const actual = Buffer.from(bytes);
    assert.deepEqual(actual.subarray(0, headerLength), publicHeader);
    assert.deepEqual(actual.subarray(headerLength, headerLength + 16), publicHeader.subarray(10, 26));
    assert.deepEqual(actual.subarray(headerLength + 16), publicHeader.subarray(26));
    assert.deepEqual(Array.from(input, (_, index) => fullByte(index)), Array.from(input));
    assert.equal(fullByte(input.length), 256);
    admitted++;
  }
}
for (let offset = headerLength; offset < reference.length; offset++) {
  assert.equal(readFrame(reference.length, offset, 255, offset), 255);
}
const timings = Array.from({ length: 21 }, () => {
  const start = performance.now();
  new WebAssembly.Instance(module);
  return performance.now() - start;
}).sort((first, second) => first - second);

console.log(JSON.stringify({ cases: cases.length, admitted, rejected: cases.length - admitted,
  headerLengthRejections: headerLength + 1, exactHeaderSaltAndNonce: true, fullFrameCases: cases.length,
  fullFramePayloadOffsets: reference.length - headerLength,
  wasmBytes: wasm.length, wasmSha256: createHash('sha256').update(wasm).digest('hex'),
  wasmLinearMemoryBytes: instance.exports.memory?.buffer.byteLength ?? 0, hostImports: 0,
  firstCompileAndInstantiateMs, warmInstantiationSamples: timings.length,
  warmInstantiationMedianMs: timings[Math.floor(timings.length / 2)] }));
