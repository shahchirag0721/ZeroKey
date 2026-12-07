import assert from 'node:assert/strict';
import { createCipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../src/hooks/useOrganizationItemCryptoRuntime.ts', import.meta.url))],
  bundle: true, write: false, platform: 'node', format: 'esm',
  plugins: [{
    name: 'operation-fixture',
    setup(builder) {
      builder.onResolve({ filter: /^(react|@\/contexts\/VaultKeyContext)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
      builder.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({
        contents: args.path === 'react' ? 'export const useCallback = value => value;'
          : 'export const useVaultKey = () => globalThis.fixtureLegacyContext;',
      }));
    },
  }],
});
const { useOrganizationItemCryptoRuntime } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const encode = data => Buffer.from(JSON.stringify(data)).toString('base64');
const root = randomBytes(32);
const itemKey = randomBytes(32);
const key = await crypto.subtle.importKey('raw', root, 'HKDF', false, ['deriveBits']);
const wrapKey = Buffer.from(hkdfSync('sha256', root, 'zerokey:org-runtime-v3:salt:org-a:vault-a',
  'zerokey:org-runtime-v3:schema1:ork2:vaultKey3:grant4', 32));
const binding = { orgId: 'org-a', vaultId: 'vault-a', itemId: 'item-a', itemType: 'login', itemVersion: 1,
  vaultKeyVersion: 3, keyVersion: 3, grantVersion: 4, actorMemberId: 'issuer', createdByMemberId: 'issuer' };
const runtimeContext = { kind: 'zerokey-org-runtime-v3', executionMode: 'organization_ork_svk_itemkey',
  organizationId: 'org-a', vaultId: 'vault-a', hierarchySchemaVersion: 1, organizationRootKeyVersion: 2,
  vaultKeyVersion: 3, grantVersion: 4, clientRuntime: 'fixture' };
const names = ['title', 'username', 'password', 'url', 'notes', 'totpSeed'];
const expectedBinding = { organizationId: 'org-a', vaultId: 'vault-a', itemId: 'item-a', itemType: 'login', itemVersion: 1 };
const fallback = Object.fromEntries(names.map(name => [name, '']));

function encrypt(value, encryptionKey, aad, nonceLength) {
  const nonce = randomBytes(nonceLength);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
  cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([cipher.update(value), cipher.final(), cipher.getAuthTag()]).toString('base64');
  return { ct, nonce: nonce.toString('base64') };
}

let generation = 1;
globalThis.fixtureLegacyContext = {
  isUnlocked: true,
  async withLegacyOrganizationKey(operation) {
    const started = generation;
    return operation(key, () => generation === started);
  },
};
try {
  const legacy = useOrganizationItemCryptoRuntime();
  const wrapped = encrypt(itemKey, wrapKey, 'zerokey:org-item-key-wrap:v3:org-a:vault-a:item-a:itemv1:vaultKeyv3:grantv4:schema1:ork2', 16);
  const fields = Object.fromEntries(names.map(field => [field, encrypt('fixture-' + field, itemKey,
    `zerokey:org-item:v3:org-a:vault-a:item-a:login:${field}:itemv1:vaultKeyv3:keyv3:grantv4:actor:issuer:createdBy:issuer`, 12)]));
  const envelope = { v: 3, kind: 'zerokey-org-item-envelope-v3', scope: 'organization-item', alg: 'AES-256-GCM',
    binding, runtimeContext, itemKeyEnvelope: { wrappedItemKey: wrapped.ct, nonce: wrapped.nonce },
    fields, replay: { sequenceNumber: 1 }, clientSignature: 'fixture-transport-signature' };
  const ciphertext = encode(envelope);
  const opened = await legacy.decryptPayloadEnvelope(ciphertext, fallback, { expectedBinding });
  assert.deepEqual(opened, Object.fromEntries(names.map(name => [name, 'fixture-' + name])));
  for (const invalid of [{ v: 4 }, { alg: 'future-suite' }, { runtimeContext: { ...runtimeContext, organizationId: 'org-b' } },
    { itemKeyEnvelope: { ...envelope.itemKeyEnvelope, wrappedItemKey: 'AA==' } },
    { fields: { ...fields, title: { ...fields.title, ct: 'AA==' } } }]) {
    assert.equal(await legacy.decryptPayloadEnvelope(encode({ ...envelope, ...invalid }), fallback, { expectedBinding }), fallback);
  }
  assert.equal(await legacy.decryptPayloadEnvelope(ciphertext, fallback, { expectedBinding: { ...expectedBinding, vaultId: 'vault-b' } }), fallback);
  const cancelled = new AbortController();
  const staleRead = legacy.decryptPayloadEnvelope(ciphertext, fallback, { expectedBinding, signal: cancelled.signal });
  cancelled.abort();
  assert.equal(await staleRead, fallback);
  const staleKey = legacy.decryptPayloadEnvelope(ciphertext, fallback, { expectedBinding });
  generation++;
  assert.equal(await staleKey, fallback);
  assert.equal(legacy.canEncryptSharedItems, false);
  console.log('PASS: historical Organization GCM framing, scope, unknown formats, vault cancellation and key-generation cancellation.');
} finally {
  root.fill(0);
  itemKey.fill(0);
  wrapKey.fill(0);
  delete globalThis.fixtureLegacyContext;
}
