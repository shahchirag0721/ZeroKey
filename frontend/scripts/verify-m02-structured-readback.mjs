import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { loadRustRecoveryReadback } from '../src/lib/crypto/rustRecoveryReadback.ts';
import { matchesVaultProfileReadback } from '../../backend/lib/vaultProfileContract.mjs';

const bytes = await readFile(process.argv[2]);
const sha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256, process.argv[3]);
const sdk = await loadRustRecoveryReadback(new Uint8Array(bytes), sha256);
const initial = { account: 'synthetic-readback', epoch: 1, operation: 7 };
let active = initial;
const verifier = sdk.forOperation(initial, () => active);
const start = performance.now();
const b64 = (length, marker) => Buffer.alloc(length, marker).toString('base64');
let calls = 0;
let passed = 0;

for (let fixture = 1; fixture <= 32; fixture++) {
  const parallelism = 1 + fixture % 4;
  const memoryKib = 2048 + 8 * fixture;
  const iterations = 1 + fixture % 5;
  const proposed = { kdfAlgorithm: 'argon2id', kdfSalt: b64(16, fixture), keyVersion: fixture, rootGeneration: 1,
    argon2MemoryKib: memoryKib, argon2Iterations: iterations, argon2Parallelism: parallelism,
    vaultKeyWrappedByMaster: b64(48, fixture), masterWrapNonce: b64(12, fixture),
    vaultKeyWrappedByRecovery: b64(48, fixture + 1), recoveryWrapNonce: b64(12, fixture + 1) };
  const options = { expected: proposed, verifyRoot: async () => { calls++; return true; },
    assertCurrent() {}, rejectionMessage: 'Structured readback was rejected' };
  for (const [policy, mutation] of [
    ['exact', {}], ['recovery', { rootGeneration: undefined }], ['exact', { rootGeneration: undefined }],
    ['exact', { rootGeneration: 2 }], ['exact', { keyVersion: fixture + 1 }],
    ['exact', { argon2MemoryKib: 262145 }], ['exact', { argon2Parallelism: 5 }],
    ['exact', { kdfAlgorithm: 'future-version' }], ['exact', { kdfSalt: b64(65, fixture) }],
    ['exact', { vaultKeyWrappedByMaster: b64(48, fixture + 2) }],
    ['exact', { vaultKeyWrappedByRecovery: b64(47, fixture) }],
    ['exact', { recoveryWrapNonce: b64(33, fixture) }],
  ]) {
    const candidate = { ...proposed, ...mutation };
    const expected = matchesVaultProfileReadback(proposed, candidate, { legacyGeneration: policy === 'recovery' });
    const before = calls;
    if (expected) await verifier.verify({ ...options, policy, candidate });
    else await assert.rejects(verifier.verify({ ...options, policy, candidate }), /Structured readback was rejected/);
    assert.equal(calls - before, Number(expected), 'Rejected metadata must not dispatch root verification');
    passed++;
  }
  if (fixture === 32) {
    await assert.rejects(verifier.verify({ ...options, policy: 'exact', candidate: proposed,
      verifyRoot: async () => { active = { ...initial, epoch: 2 }; return true; },
    }), /inactive operation/);
  }
}

console.log(JSON.stringify({ passed, staleOperationAssertions: 1, acceptedForRootCheck: calls,
  rootVerification: 'synthetic stub', wasmSha256: sha256, durationMs: Math.round(performance.now() - start) }));
