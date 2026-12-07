import assert from 'node:assert/strict';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createArgon2Executor } from '../src/lib/crypto/argon2WorkerClient.ts';
import { deriveNobleArgon2id } from '../src/lib/crypto/nobleArgon2.ts';

const args = ['Synthetic passphrase', new Uint8Array(16), { memoryKib: 32, iterations: 1, parallelism: 1 }, 32];
const expected = await deriveNobleArgon2id(...args);

class FixtureWorker {
  jobs = [];
  terminated = false;
  #listener;
  set onmessage(listener) {
    this.#listener = listener;
    queueMicrotask(() => listener({ data: { ready: true } }));
  }
  get onmessage() { return this.#listener; }
  postMessage(request, transfer) { this.jobs.push(structuredClone(request, { transfer })); }
  terminate() { this.terminated = true; }
  complete(request, output = expected.slice().buffer) {
    this.onmessage({ data: { id: request.id, ok: true, bytes: output } });
  }
}

const blocked = createArgon2Executor(() => { throw new Error('Startup blocked'); }, () => true);
assert.deepEqual(await blocked(...args), expected);
const fallbackSalt = new Uint8Array(16);
const fallbackProfile = { ...args[2] };
const fallback = blocked(args[0], fallbackSalt, fallbackProfile, 32);
fallbackSalt.fill(9);
fallbackProfile.iterations = 2;
assert.deepEqual(await fallback, expected, 'Fallback derives with the admitted inputs');

const worker = new FixtureWorker();
const queued = createArgon2Executor(() => worker, () => true);
await assert.rejects(queued(args[0], args[1], { ...args[2], memoryKib: 262145 }, 32), /Unsupported browser Argon2 profile/);
assert.equal(worker.jobs.length, 0);
const results = Array.from({ length: 8 }, () => queued(...args));
await assert.rejects(queued(...args), /Too many local/);
await nextTurn();
for (let index = 0; index < results.length; index += 1) {
  assert.equal(worker.jobs.length, index + 1, 'Only one derivation may be in flight');
  const request = worker.jobs[index];
  assert.deepEqual(request.salt, args[1]);
  worker.complete(request);
  assert.deepEqual(await results[index], expected);
  await nextTurn();
}

const originalSalt = new Uint8Array(16).fill(1);
const originalProfile = { ...args[2] };
const first = queued(...args);
const second = queued(args[0], originalSalt, originalProfile, 32);
originalSalt.fill(2);
originalProfile.iterations = 2;
await nextTurn();
worker.complete(worker.jobs.at(-1));
await first;
await nextTurn();
const secondRequest = worker.jobs.at(-1);
assert.deepEqual(secondRequest.profile, args[2]);
assert.deepEqual(secondRequest.salt, new Uint8Array(16).fill(1));
assert.deepEqual(originalSalt, new Uint8Array(16).fill(2), 'Transfer must leave the caller buffer intact');
worker.complete(secondRequest);
await second;

const failureWorker = new FixtureWorker();
const noRetry = createArgon2Executor(() => failureWorker, () => true);
const failure = noRetry(...args);
await nextTurn();
failureWorker.onmessage({ data: { id: failureWorker.jobs[0].id, ok: false } });
await assert.rejects(failure, /derivation failed/);

const connections = [];
const recovering = createArgon2Executor(() => {
  const connection = new FixtureWorker();
  connections.push(connection);
  return connection;
}, () => true);
const interrupted = recovering(...args);
const replacement = recovering(...args);
await nextTurn();
connections[0].onerror();
await assert.rejects(interrupted, /worker stopped/);
assert.equal(connections[0].terminated, true);
await nextTurn();
assert.equal(connections.length, 2);
const stale = new Uint8Array(32).fill(9);
connections[0].complete(connections[0].jobs[0], stale.buffer);
assert.ok(stale.every(byte => byte === 0), 'Stale transferable output must be discarded and cleared');
connections[1].complete(connections[1].jobs[0]);
assert.deepEqual(await replacement, expected);

const cancellableWorkers = [];
const cancellable = createArgon2Executor(() => {
  const instance = new FixtureWorker();
  cancellableWorkers.push(instance);
  return instance;
}, () => true);
const controller = new AbortController();
const inFlight = cancellable(...args);
const obsolete = cancellable(...args, undefined, controller.signal);
const obsoleteCheck = assert.rejects(obsolete, { name: 'AbortError' });
controller.abort();
await obsoleteCheck;
await nextTurn();
const inFlightCheck = assert.rejects(inFlight, { name: 'AbortError' });
cancellable.cancelAll();
await inFlightCheck;
assert.equal(cancellableWorkers[0].terminated, true);
assert.equal(cancellableWorkers[0].jobs.length, 1);
const afterCancellation = cancellable(...args);
await nextTurn();
assert.equal(cancellableWorkers.length, 2);
cancellableWorkers[1].complete(cancellableWorkers[1].jobs[0]);
assert.deepEqual(await afterCancellation, expected);

class IntegrityFailureWorker extends FixtureWorker {
  set onmessage(listener) { queueMicrotask(() => listener({ data: { fatal: true } })); }
}
let compromisedConnections = 0;
const failedIntegrity = createArgon2Executor(() => {
  compromisedConnections += 1;
  return new IntegrityFailureWorker();
}, () => true);
await assert.rejects(failedIntegrity(...args), /could not be verified/);
await assert.rejects(failedIntegrity(...args), /could not be verified/);
assert.equal(compromisedConnections, 1);

console.log('PASS: input snapshots, transferable salt ownership, bounded queue, startup-only fallback, stale-output wiping, cancellation and integrity errors.');
