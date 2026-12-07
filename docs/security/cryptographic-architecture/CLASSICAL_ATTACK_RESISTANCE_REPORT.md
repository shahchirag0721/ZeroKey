# Classical attack resistance

| Scenario | Assessment |
|---|---|
| Exhaustive search of uniform AES-256 | About 2^255 average key trials in the ideal model, far beyond practical classical clusters. GCM integrity is a separate property with a 128-bit tag and bounds that depend on nonce uniqueness and usage. |
| Master password guesses with database only | For a current dual-secret account, the normal root envelope also depends on a machine-generated 150-bit Account Key. The alternate recovery key has 120 generated bits. Password-only legacy envelopes move risk to Argon2id cost and actual password entropy. |
| Account Key compromise | The independent factor is gone. The wrapped root can act as a correctness check for guesses of the master password. TLS, MFA and online throttles cannot constrain purely offline validation of copied ciphertext. |
| Breach check disclosure | ZeroKey receives a fast unsalted complete digest. Guessable or known values can lose confidentiality without touching AES or Argon2. Current storage encryption does not change that auxiliary disclosure. |
| Stolen proof or server verifier | Raw client proof is reusable for its service purpose. Database verifier is a different salted, peppered record. It does not directly serve as login input or root key. If the pepper and material are available, legacy profiles and underlying entropy govern remaining cost. |
| Recovery kit file | Library code implements revision-2 standard PDF security with a 40-bit RC4 key and MD5-based derivation. It should not be credited with the strength of either key the kit contains, nor the AES vault. |
| Wrong or repeated nonce / wrong binding | GCM depends on distinct nonces for a given key. The common writer uses a 96-bit CSPRNG nonce, no global nonce allocator. Collision probability grows with reuse count under a shared key. Item AAD helps detect ciphertext swaps in current fields. Legacy and root/key wrapper AAD differ. |
| Browser compromise | An unlocked client can expose passwords without attacking encryption. Locked-state residual credentials, malicious extensions and later unlocks have separate consequences. |
| Signature or key identity failure | Public-key authenticity and audit policy matter independently of the cipher. Classical strength does not prove an end-to-end organization or trusted-device rollout. |
| Database plus backend secrets | Server-side email, MFA seeds, org outer layers and integrations are affected. The normal personal key layer remains unless corresponding client credentials/recovery or another disclosure path is also available. |

Source anchors: vaultCrypto.ts:327–370, 453–543, 868–898; accountKey.ts:65–73; securePdf.ts:17–37 and jsPDF 4.2.1 PDFSecurity; pwnedPasswords.ts:56–69, 135–159, 198–239; useOrganizationItemCryptoRuntime.ts:302–406; secretHash.js:153–236; serverEnvelope.js:32–62. No password guessing, exploit reproduction, or live attack was run. The attack model specifies capabilities and limits for defensive analysis.

Standards: [NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final), [NIST SP 800-57 Part 1](https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final), [RFC 9106 Argon2](https://www.rfc-editor.org/rfc/rfc9106), [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
