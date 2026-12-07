import assert from 'node:assert/strict';
import { parseVaultAuthenticator, getVaultAuthenticatorCode } from '../src/lib/vaultAuthenticator.ts';
import { vaultWebsiteIconUrl } from '../src/lib/vaultWebsites.ts';

// Published RFC 6238 Appendix B vectors with the algorithm-specific key lengths.
const vectors = [
  [59, '94287082', '46119246', '90693936'],
  [1111111109, '07081804', '68084774', '25091201'],
  [1111111111, '14050471', '67062674', '99943326'],
  [1234567890, '89005924', '91819424', '93441116'],
  [2000000000, '69279037', '90698825', '38618901'],
  [20000000000, '65353130', '77737706', '47863826'],
];
function base32(text) {
  const bits = [...Buffer.from(text)].map(byte => byte.toString(2).padStart(8, '0')).join('');
  return bits.match(/.{1,5}/g).map(group => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(group.padEnd(5, '0'), 2)]).join('');
}
for (const [index, length] of [20, 32, 64].entries()) {
  const secret = base32('1234567890'.repeat(7).slice(0, length));
  const algorithm = ['SHA1', 'SHA256', 'SHA512'][index];
  const authenticator = parseVaultAuthenticator('otpauth://totp/Example?secret=' + secret + '&algorithm=' + algorithm + '&digits=8');
  assert.ok(authenticator);
  assert.deepEqual(parseVaultAuthenticator(authenticator.storedValue), authenticator);
  for (const [seconds, ...codes] of vectors) {
    const result = await getVaultAuthenticatorCode(authenticator, seconds * 1000);
    assert.equal(result.code, codes[index]);
    assert.equal(result.secondsRemaining, 30 - seconds % 30);
  }
}
const secret = 'JBSWY3DPEHPK3PXP';
assert.equal(parseVaultAuthenticator('jbsw y3dp-ehpk 3pxp').secret, secret);
const padded = base32('12345678901');
assert.equal(parseVaultAuthenticator(padded + '======').secret, padded);
assert.equal(parseVaultAuthenticator(padded).secret, padded);
for (const invalid of [
  secret + 'A', secret + 'AAA', secret + '=', padded + '=', padded.slice(0, -1) + 'F',
  secret.slice(0, -1) + '0', 'otpauth://hotp/Example?secret=' + secret,
  'otpauth://totp/Example?secret=' + secret + '&secret=' + secret,
  'otpauth://totp/Example?secret=' + secret + '&algorithm=MD5',
  'otpauth://totp/Example?secret=' + secret + '&digits=7',
  'otpauth://totp/Example?secret=' + secret + '&period=0',
  'otpauth://totp/Example?secret=' + secret + '&period=3601',
  'otpauth://person@totp/Example?secret=' + secret,
]) assert.equal(parseVaultAuthenticator(invalid), null, 'Invalid authenticator accepted');
const standard = parseVaultAuthenticator(base32('12345678901234567890'));
assert.equal((await getVaultAuthenticatorCode(standard, 59000)).code, '287082');
assert.equal((await getVaultAuthenticatorCode(standard, 29999)).secondsRemaining, 1);
assert.equal((await getVaultAuthenticatorCode(standard, 30000)).secondsRemaining, 30);
assert.notEqual((await getVaultAuthenticatorCode(standard, 29999)).code, (await getVaultAuthenticatorCode(standard, 30000)).code);
const custom = parseVaultAuthenticator('otpauth://totp/Example?secret=' + secret + '&period=45');
assert.equal((await getVaultAuthenticatorCode(custom, 44999)).secondsRemaining, 1);
assert.equal((await getVaultAuthenticatorCode(custom, 45000)).secondsRemaining, 45);
await assert.rejects(getVaultAuthenticatorCode(standard, NaN), RangeError);

assert.equal(vaultWebsiteIconUrl('https://soundcloud.com/user-998586908?token=private#account'), 'https://icons.bitwarden.net/soundcloud.com/icon.png');
assert.equal(vaultWebsiteIconUrl('arbitrary-new-domain.xyz/path/123'), 'https://icons.bitwarden.net/arbitrary-new-domain.xyz/icon.png');
assert.equal(vaultWebsiteIconUrl('https://bücher.de/a'), 'https://icons.bitwarden.net/xn--bcher-kva.de/icon.png');
for (const address of ['localhost:5173', 'https://127.0.0.1', 'https://192.168.1.1', 'https://[::1]', 'https://team.internal', 'https://a.local', 'https://fixture.test', 'https://team.home.arpa', 'https://example.com', 'javascript:1', 'https://user:password@site.com']) {
  assert.equal(vaultWebsiteIconUrl(address), '', 'Private or invalid address disclosed');
}
console.log('PASS all 18 RFC 6238 vectors, Base32 validation, persisted URI options, countdown rollover and hostname-only icon requests');
