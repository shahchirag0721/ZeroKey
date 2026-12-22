// Local V1 exports with unusual passphrase text, historical transport and optional fields.
import assert from 'node:assert/strict';
import { decryptVaultBackup, encryptVaultBackup, VaultBackupError } from '../src/lib/vaultBackup.ts';

const phrase = 'M02 fixture e\u0301\u3000';
const record = {
  itemType: 'note', title: '\ud800 / \udfff', username: '', password: '', url: '',
  notes: 'e\u0301 \u2260 \u00e9\r\n\u2028', folder: '2025/\u9375', favorite: false,
};
const payload = { format: 'zerokey-vault-export', version: 1, itemCount: 1, items: [record] };
const wrap = value => encryptVaultBackup(JSON.stringify(value), phrase);
const input = await wrap(payload);
const original = JSON.stringify(input);
const base64 = value => value.replace(/=+$/, '').replace(/(.{12})/g, '$1\r\n');
const archived = JSON.stringify({
  ...input, kdf: { ...input.kdf, salt: base64(input.kdf.salt) },
  iv: base64(input.iv), ciphertext: base64(input.ciphertext),
});
const rejected = (text, credential, message) => assert.rejects(
  decryptVaultBackup(text, credential), error => error instanceof VaultBackupError && error.message === message,
);
const wrong = 'Incorrect backup passphrase or damaged backup.';
for (const changed of [phrase.trimEnd(), phrase.normalize('NFC')]) {
  assert.notEqual(phrase, changed);
  await rejected(archived, changed, wrong);
}
const decoded = await decryptVaultBackup(archived, phrase);
assert.deepEqual(decoded, [record]);
assert.equal(JSON.stringify(input), original);
console.log('PASS historical Base64 transport, distinct passphrases, exact JSON and optional fields');

const invalid = 'The backup contains an unsupported vault data format.';
const bad = { ...record, favorite: 'false' };
for (const candidate of [
  { ...payload, itemCount: 2, items: [record, bad] },
  { ...payload, itemCount: 2 },
  { ...payload, version: 2 },
]) {
  await rejected(JSON.stringify(await wrap(candidate)), phrase, invalid);
}
console.log('PASS authenticated payload rejection for mixed validity, count mismatch and unknown version');
