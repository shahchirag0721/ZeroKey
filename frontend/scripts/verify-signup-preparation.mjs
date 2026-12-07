import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transform } from 'esbuild';

// Execute the page's actual orchestration with a controlled slow crypto promise.
// Envelope cryptography is separately covered by verify-recovery-preflight.
const source = readFileSync(new URL('../src/pages/SignupPage.tsx', import.meta.url), 'utf8');
const start = source.indexOf('async function prepareRegistration(');
const end = source.indexOf('\nexport default function SignupPage', start);
assert.ok(start > 0 && end > start);
const { code } = await transform(source.slice(start, end), { loader: 'ts', target: 'es2022' });
let finishRoot;
let rootCalls = 0;
let proofCalls = 0;
const timers = [];
const material = { kdfSalt: 'synthetic-auth-salt' };
const root = new Promise(resolve => { finishRoot = resolve; });
const dependencies = {
  requestCalibratedWrapProfile: async () => ({ memoryKib: 65536, iterations: 3, parallelism: 1 }),
  createVaultBootstrap: () => { rootCalls++; return root; },
  matchesRegisteredVaultProfile: (expected, actual) => assert.deepEqual(actual, expected) === undefined,
  deriveAuthSecret: async () => { proofCalls++; return 'synthetic-auth-proof'; },
  deriveRecoverySecret: async () => { proofCalls++; return 'synthetic-recovery-proof'; },
  getDeviceKeyRegistrationPayload: async () => ({ publicKey: 'synthetic-device-public-key' }),
  DEVICE_KEY_TIMEOUT_MS: 8000,
  SIGNUP_BOOTSTRAP_TIMEOUT_MS: 60000,
  SIGNUP_CRYPTO_TIMEOUT_MS: 30000,
  withTimeout: (promise, ms) => Promise.race([promise, new Promise((_, reject) => {
    timers.push({ ms, reject });
  })]),
};
const prepare = new Function(...Object.keys(dependencies), code + '\nreturn prepareRegistration;')(...Object.values(dependencies));
let settled = false;
const pending = prepare('synthetic-master', 'synthetic-recovery', 'synthetic-account', 'fixture@example.test');
pending.then(() => { settled = true; }, () => { settled = true; });
await new Promise(resolve => setImmediate(resolve));
assert.equal(rootCalls, 1);
assert.equal(proofCalls, 0);
// Advance beyond the former 60-second limit without spending real time or
// lowering the production KDF. Valid in-flight work must remain awaited.
for (const timer of timers) if (timer.ms <= 60001) timer.reject(new Error('synthetic deadline'));
await new Promise(resolve => setImmediate(resolve));
assert.equal(settled, false, 'Slow local crypto must not be abandoned and retried');
finishRoot(material);
const result = await pending;
assert.equal(rootCalls, 1);
assert.equal(proofCalls, 2);
assert.equal(result.kdfMaterial, material);
assert.equal(result.authSalt, material.kdfSalt);
console.log('PASS: slow signup crypto remains one preparation; proofs wait for the completed envelope pair.');
