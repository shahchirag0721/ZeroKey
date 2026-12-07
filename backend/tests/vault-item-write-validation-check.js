const assert = require('node:assert/strict');
const { getVaultEncryptedFieldErrors } = require('../lib/vaultItemWriteValidation');
const { parsePersonalItemEnvelope } = require('../lib/vaultProfileContract.mjs');

const keyEnvelope = {
    wrappedItemKey: Buffer.alloc(48, 1).toString('base64'),
    itemKeyWrapNonce: Buffer.alloc(12, 2).toString('base64'),
    itemEncVersion: 2,
};
assert.deepEqual(parsePersonalItemEnvelope(keyEnvelope, { newWrap: true }), keyEnvelope);
assert.equal(parsePersonalItemEnvelope({ ...keyEnvelope, itemEncVersion: 3 }), null);
assert.equal(parsePersonalItemEnvelope({ ...keyEnvelope, itemKeyWrapNonce: null }), null);
assert.equal(parsePersonalItemEnvelope({ ...keyEnvelope, wrappedItemKey: Buffer.alloc(47).toString('base64') }), null);
assert.equal(parsePersonalItemEnvelope({ ...keyEnvelope, wrappedItemKey: ' ' + keyEnvelope.wrappedItemKey }), null);
const legacy = { ...keyEnvelope, itemEncVersion: 1, itemKeyWrapNonce: Buffer.alloc(16, 3).toString('base64').replace(/=+$/, '') };
assert.deepEqual(parsePersonalItemEnvelope(legacy), legacy);
assert.equal(parsePersonalItemEnvelope(legacy, { newWrap: true }), null);

const pair = (field, value) => ({
    [`${field}Encrypted`]: Buffer.from(`${field} ciphertext ${value}`).toString('base64'),
    [`${field}Nonce`]: Buffer.from(`${field} nonce ${value}`).toString('base64'),
});

const requiredFields = (value) => ({
    ...pair('site', value),
    ...pair('username', value),
    ...pair('password', value),
});

const existing = { ...requiredFields('original'), ...pair('notes', 'original') };
assert.deepEqual(getVaultEncryptedFieldErrors(requiredFields('new'), { create: true }), []);
assert.deepEqual(getVaultEncryptedFieldErrors({ favorite: true }, { existing }), []);
assert.deepEqual(getVaultEncryptedFieldErrors(pair('password', 'new'), { existing }), []);
assert.deepEqual(getVaultEncryptedFieldErrors({ notesEncrypted: null, notesNonce: null }, { existing }), []);
assert.deepEqual(
    getVaultEncryptedFieldErrors(
        { ...requiredFields('replacement'), ...pair('notes', 'replacement') },
        { existing, reencrypt: true },
    ),
    [],
);
assert.equal(
    getVaultEncryptedFieldErrors(requiredFields('replacement'), { existing, reencrypt: true }).length,
    1,
    'Changing the item key requires an explicit replacement for the existing notes pair',
);
assert.equal(
    getVaultEncryptedFieldErrors({ notesEncrypted: null }, { existing }).length,
    1,
    'An optional field is cleared as one pair',
);

console.log('PASS: vault encrypted writes keep field pairs and key replacements consistent.');
