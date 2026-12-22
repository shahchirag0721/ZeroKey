// Synthetic examples only. No storage, cryptographic operations or live application calls.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeAccountKeyForCrypto } from '../src/lib/accountKey.ts';
import { normalizeRecoveryKeyInput } from '../src/lib/recoveryKey.ts';
import { parsePersonalItemEnvelope } from '../../backend/lib/vaultProfileContract.mjs';
import { stableCanonicalize } from '../../backend/org/v3/organizationSignatureContract.mjs';

const file = new URL('../../crypto/core/tests/fixtures/historical_compatibility.tsv', import.meta.url);
const rows = readFileSync(file, 'utf8').trimEnd().split(/\r?\n/);
assert.equal(rows.length, 12);
for (const line of rows) {
  const [kind, input, expected] = line.split('\t');
  if (kind === 'account') {
    assert.equal(normalizeAccountKeyForCrypto(input), expected);
  } else if (kind === 'recovery') {
    const trimmed = normalizeRecoveryKeyInput('\ufeff\u2028' + input + '\u3000');
    assert.equal(trimmed, expected);
    // NEXT LINE is not ECMAScript whitespace. It must inhibit generated-key conversion.
    assert.equal(normalizeRecoveryKeyInput('\u0085' + input), '\u0085' + input);
  } else {
    assert.equal(kind, 'item');
    for (const itemEncVersion of [1, 2]) {
      const item = { itemEncVersion, wrappedItemKey: 'A'.repeat(64), itemKeyWrapNonce: input };
      for (const newWrap of [false, true]) {
        const accepted = expected === 'all' || (expected === 'legacy' && itemEncVersion === 1 && !newWrap);
        assert.deepEqual(parsePersonalItemEnvelope(item, { newWrap }), accepted ? item : null);
      }
    }
  }
}

// The archive reader accepts historical atob input that is invalid in an item nonce.
const archiveSalt = 'AAEC\tAwQF\nBgcICQoLDA0ODx==';
assert.deepEqual(Buffer.from(atob(archiveSalt), 'latin1'), Buffer.from(Array.from({ length: 16 }, (_, i) => i)));

// Canonical JSON sorts by UTF-16 units, preserving lone surrogates as JSON escapes.
const fields = { '\ue000': 3, '🔐': '\udfff', '\ud800': 'e\u0301' };
assert.equal(stableCanonicalize(fields), '{"\\ud800":"e\u0301","🔐":"\\udfff","\ue000":3}');
console.log('PASS: 12 shared fixtures, V1 archive salt bytes and Organization UTF-16 ordering.');
