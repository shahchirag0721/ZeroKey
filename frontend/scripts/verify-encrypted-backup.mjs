import assert from 'node:assert/strict';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { decryptVaultBackup, encryptVaultBackup } from '../src/lib/vaultBackup.ts';

const passphrase = 'synthetic backup passphrase';
const bytes = new TextEncoder();
const legacyItems = ['login', 'card', 'identity', 'note', 'sshkey'].map((itemType, i) => ({
  itemType,
  title: `Synthetic item ${i}`,
  username: `account-${i}`,
  password: `  synthetic secret ${i}  `,
  url: `https://example.test/${i}`,
  notes: 'Preserve newlines\n and Unicode: café',
}));
const original = {
  format: 'zerokey-vault-export',
  version: 1,
  itemCount: legacyItems.length,
  items: legacyItems,
};

// Match v1 files produced before restore support was added.
const salt = crypto.getRandomValues(new Uint8Array(16));
const iv = crypto.getRandomValues(new Uint8Array(12));
const rawKey = await argon2idAsync(passphrase, salt, { t: 2, m: 32768, p: 1, dkLen: 32, version: 0x13 });
const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes.encode(JSON.stringify(original)));
const legacyEnvelope = JSON.stringify({
  format: 'zerokey-encrypted-export',
  version: 1,
  algorithm: 'aes-256-gcm',
  kdf: { name: 'argon2id', memoryKib: 32768, iterations: 2, parallelism: 1, salt: Buffer.from(salt).toString('base64') },
  iv: Buffer.from(iv).toString('base64'),
  ciphertext: Buffer.from(ciphertext).toString('base64'),
});
assert.deepEqual(await decryptVaultBackup(legacyEnvelope, passphrase), legacyItems);

const backupItems = legacyItems.map((item, i) => ({
  ...item,
  folder: 'Synthetic folder',
  favorite: i % 2 === 0,
  totpSecret: i === 0 ? 'SYNTHETIC-ONLY' : '',
}));
const envelope = await encryptVaultBackup(JSON.stringify({ ...original, items: backupItems }), passphrase);
assert.deepEqual(await decryptVaultBackup(JSON.stringify(envelope), passphrase), backupItems);
await assert.rejects(decryptVaultBackup(JSON.stringify(envelope), 'incorrect passphrase'), /passphrase|damaged/i);
await assert.rejects(decryptVaultBackup('{}', passphrase), /format/i);

console.log('PASS: existing and current encrypted backup files preserve fields for all five item types.');
