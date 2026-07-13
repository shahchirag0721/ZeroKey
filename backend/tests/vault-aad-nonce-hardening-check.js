const assert = require('node:assert/strict');
const crypto = require('node:crypto');

function toBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

function fromBase64(value) {
  return Buffer.from(value, 'base64');
}

function encryptWithAesGcm(plaintext, keyBytes, aad) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, nonce);
  if (aad) {
    cipher.setAAD(Buffer.from(String(aad), 'utf8'));
  }
  const encrypted = Buffer.concat([cipher.update(Buffer.from(String(plaintext), 'utf8')), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertext: toBase64(Buffer.concat([encrypted, authTag])),
    nonce: toBase64(nonce),
  };
}

function decryptWithAesGcm(ciphertextBase64, nonceBase64, keyBytes, aad) {
  const payload = fromBase64(ciphertextBase64);
  const nonce = fromBase64(nonceBase64);
  const authTag = payload.subarray(payload.length - 16);
  const ciphertext = payload.subarray(0, payload.length - 16);

  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBytes, nonce);
  if (aad) {
    decipher.setAAD(Buffer.from(String(aad), 'utf8'));
  }
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

function run() {
  const key = crypto.randomBytes(32);
  const aadPassword = 'zerokey:vault-field:v1:personal-vault:item-123:login:passwordEncrypted:enc2';
  const aadNotes = 'zerokey:vault-field:v1:personal-vault:item-123:login:notesEncrypted:enc2';

  const first = encryptWithAesGcm('my-secret-password', key, aadPassword);
  const second = encryptWithAesGcm('my-secret-password', key, aadPassword);

  assert.notEqual(first.nonce, second.nonce, 'nonce must be unique across repeated encryption with same key');
  assert.notEqual(first.ciphertext, second.ciphertext, 'ciphertext should differ when nonce differs');

  const decrypted = decryptWithAesGcm(first.ciphertext, first.nonce, key, aadPassword);
  assert.equal(decrypted, 'my-secret-password', 'decryption with correct AAD must succeed');

  assert.throws(
    () => decryptWithAesGcm(first.ciphertext, first.nonce, key, aadNotes),
    /authenticate|Unsupported state|bad decrypt/i,
    'decryption must fail with wrong AAD context'
  );

  const notesCipher = encryptWithAesGcm('private notes', key, aadNotes);
  assert.throws(
    () => decryptWithAesGcm(notesCipher.ciphertext, notesCipher.nonce, key, aadPassword),
    /authenticate|Unsupported state|bad decrypt/i,
    'field-swap replay must fail when AAD field binding differs'
  );

  const tamperedNonce = Buffer.from(fromBase64(first.nonce));
  tamperedNonce[0] ^= 0x01;
  assert.throws(
    () => decryptWithAesGcm(first.ciphertext, toBase64(tamperedNonce), key, aadPassword),
    /authenticate|Unsupported state|bad decrypt/i,
    'tampered nonce must fail authentication'
  );

  const tamperedCiphertext = Buffer.from(fromBase64(first.ciphertext));
  tamperedCiphertext[0] ^= 0x01;
  assert.throws(
    () => decryptWithAesGcm(toBase64(tamperedCiphertext), first.nonce, key, aadPassword),
    /authenticate|Unsupported state|bad decrypt/i,
    'tampered ciphertext must fail authentication'
  );

  const wrongKey = crypto.randomBytes(32);
  assert.throws(
    () => decryptWithAesGcm(first.ciphertext, first.nonce, wrongKey, aadPassword),
    /authenticate|Unsupported state|bad decrypt/i,
    'wrong item key must fail decryption'
  );

  console.log('PASS: Vault AAD binding + nonce uniqueness checks verified.');
}

try {
  run();
} catch (error) {
  console.error(`FAIL: ${error.stack || error.message}`);
  process.exit(1);
}
