const assert = require('node:assert/strict');
const test = require('node:test');
const { classifyAndMaybeConvert } = require('../scripts/migrate-org-item-envelope-v2');

const fields = Object.fromEntries(
    ['title', 'username', 'password', 'url', 'notes', 'totpSeed'].map((name) => [
        name,
        {
            ciphertext: Buffer.from(`${name} fixture ciphertext`).toString('base64'),
            nonce: Buffer.from(`${name} fixture nonce`).toString('base64'),
        },
    ])
);
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64');

test('wraps supported v1 field envelopes without altering encrypted fields', () => {
    const legacy = encode({ v: 1, fields });
    const result = classifyAndMaybeConvert(legacy, '2026-01-01T00:00:00Z');
    assert.equal(result.status, 'converted_to_v2');
    const migrated = JSON.parse(Buffer.from(result.convertedCiphertext, 'base64').toString('utf8'));
    assert.equal(migrated.v, 2);
    assert.equal(migrated.kind, 'organization-item-envelope-v2');
    assert.deepEqual(migrated.fields, fields);
    assert.equal(classifyAndMaybeConvert(result.convertedCiphertext).status, 'already_v2');
});

test('preserves modern, unsupported, or ambiguously versioned envelopes', () => {
    for (const envelope of [
        { v: 3, kind: 'organization-item-envelope-v3', fields },
        { v: 4, fields },
        { kind: 'organization-item-envelope-v3', fields },
        { v: 2, kind: 'unrecognized-v2', fields },
        { v: null, fields },
    ]) {
        assert.deepEqual(classifyAndMaybeConvert(encode(envelope)), {
            status: 'preserved_versioned_payload',
            convertedCiphertext: '',
        });
    }
});
