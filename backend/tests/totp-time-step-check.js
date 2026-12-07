const assert = require('node:assert/strict');
const { generateTotpCode, verifyTotpCode } = require('../lib/twoFactor');

// Base32 representation of the public SHA-1 test key in RFC 6238.
const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const now = 1_111_111_109_000;
const stepMs = 30_000;
const step = Math.floor(now / stepMs);

assert.equal(generateTotpCode(secret, now), '081804');
assert.deepEqual(verifyTotpCode(secret, '081804', { timestampMs: now }), {
    valid: true,
    delta: 0,
    step,
});
const previousCode = generateTotpCode(secret, now - stepMs);
assert.deepEqual(verifyTotpCode(secret, previousCode, { timestampMs: now }), {
    valid: true,
    delta: -1,
    step: step - 1,
});
const nextCode = generateTotpCode(secret, now + stepMs);
assert.deepEqual(verifyTotpCode(secret, nextCode, { timestampMs: now }), {
    valid: true,
    delta: 1,
    step: step + 1,
});
for (const offset of [-2, 2]) {
    assert.equal(verifyTotpCode(secret, generateTotpCode(secret, now + offset * stepMs), { timestampMs: now }).valid, false);
}
assert.equal(verifyTotpCode(secret, 'invalid', { timestampMs: now }).valid, false);
console.log('TOTP time-step checks passed.');
