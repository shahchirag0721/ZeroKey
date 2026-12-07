import assert from 'node:assert/strict';
import { beginVaultRead, installScopedVaultKey, runGuardedVaultOperation } from '../src/lib/vaultOperationGuard.ts';

let generation = 1;
const isFirstUnlock = () => generation === 1;
assert.equal(await runGuardedVaultOperation(isFirstUnlock, async () => 'synthetic-value'), 'synthetic-value');

let finish;
const running = runGuardedVaultOperation(isFirstUnlock, () => new Promise(resolve => { finish = resolve; }));
generation++;
finish('synthetic-value');
await assert.rejects(running, /Vault is locked/);

let operationStarted = false;
await assert.rejects(runGuardedVaultOperation(isFirstUnlock, async () => {
  operationStarted = true;
}), /Vault is locked/);
assert.equal(operationStarted, false);
assert.equal(await runGuardedVaultOperation(() => generation === 2, async () => 'new-unlock'), 'new-unlock');
const tenantA = new AbortController();
const tenantB = new AbortController();
const first = beginVaultRead(tenantA.signal);
const replacement = beginVaultRead(tenantA.signal, first);
assert.equal(first.signal.aborted, true);
assert.equal(replacement.signal.aborted, false);
const separate = beginVaultRead(tenantB.signal);
tenantA.abort();
assert.equal(replacement.signal.aborted, true);
assert.equal(separate.signal.aborted, false);
assert.equal(beginVaultRead(tenantA.signal).signal.aborted, true);
const noInstall = () => assert.fail('Inactive or failed root import must not install a key');
const importRoot = root => crypto.subtle.importKey('raw', root, 'AES-GCM', false, ['encrypt', 'decrypt']);
const inactiveRoot = new Uint8Array(32).fill(1);
assert.equal(await installScopedVaultKey(inactiveRoot, () => false, () => assert.fail('Inactive root was imported'), noInstall), false);
assert.ok(inactiveRoot.every(byte => byte === 0));
const interruptedRoot = new Uint8Array(32).fill(2);
let live = true;
assert.equal(await installScopedVaultKey(interruptedRoot, () => live, async root => {
  const key = await importRoot(root);
  live = false;
  return key;
}, noInstall), false);
assert.ok(interruptedRoot.every(byte => byte === 0));
const failedRoot = new Uint8Array(32).fill(3);
await assert.rejects(installScopedVaultKey(failedRoot, () => true, async () => { throw new Error('Fixture import failure'); }, noInstall),
  /Fixture import failure/);
assert.ok(failedRoot.every(byte => byte === 0));
const installedRoot = new Uint8Array(32).fill(4);
let installedHandle;
assert.equal(await installScopedVaultKey(installedRoot, () => true, importRoot, key => { installedHandle = key; }), true);
assert.equal(installedHandle.extractable, false);
assert.equal(installedRoot[0], 4);
installedRoot.fill(0);
console.log('PASS current operations succeed and results from a retired vault lock generation are rejected.');
