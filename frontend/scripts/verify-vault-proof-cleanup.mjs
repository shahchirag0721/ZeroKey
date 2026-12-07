import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const vaultUrl = new URL('../src/lib/vaultCrypto.ts', import.meta.url).href;
const accountKeyUrl = new URL('../src/lib/accountKey.ts', import.meta.url).href;
const providerUrl = `data:text/javascript,${encodeURIComponent(`
  export const calls = [];
  export async function deriveBrowserArgon2id(secret, salt, profile, length) {
    const output = new Uint8Array(length).fill(7);
    calls.push({ secret, salt, profile, output });
    return output;
  }
`)}`;
const fixture = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL === vaultUrl) {
      if (specifier === '@/lib/accountKey') return { url: accountKeyUrl, shortCircuit: true };
      if (specifier === './crypto/browserArgon2.ts') return { url: providerUrl, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
let vault;
try {
  vault = await import(vaultUrl);
} finally {
  fixture.deregister();
}
const { calls } = await import(providerUrl);

const encodedSalt = Buffer.alloc(16, 3).toString('base64');
const expected = Buffer.alloc(32, 7).toString('base64');
assert.equal(await vault.deriveAuthSecret('Synthetic login passphrase', encodedSalt), expected);
assert.deepEqual(Buffer.from(calls[0].salt), Buffer.alloc(16, 3));
assert.ok(calls[0].output.every(byte => byte === 0));

assert.equal(await vault.deriveRecoverySecret('aaaaaa-bbbbbb-cccccc-dddddd', ' Owner@Example.test '), expected);
assert.equal(calls[1].secret, 'AAAAAA-BBBBBB-CCCCCC-DDDDDD');
assert.equal(Buffer.from(calls[1].salt).toString(), 'recovery:owner@example.test:zerokey:v2');
assert.ok(calls[1].output.every(byte => byte === 0));

const realBtoa = globalThis.btoa;
try {
  globalThis.btoa = () => { throw new Error('Synthetic encoding failure'); };
  await assert.rejects(vault.deriveAuthSecret('Synthetic login passphrase', encodedSalt), /Synthetic encoding failure/);
  assert.ok(calls[2].output.every(byte => byte === 0));
} finally {
  globalThis.btoa = realBtoa;
}

console.log('PASS: login and recovery proof bytes are cleared after successful or failed encoding.');
