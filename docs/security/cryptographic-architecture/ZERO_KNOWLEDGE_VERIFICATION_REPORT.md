# Zero-knowledge verification

| Threat boundary | Finding |
|---|---|
| Faithful browser and passive personal-ciphertext storage | The root and item AES keys are generated or derived in the browser. Ordinary vault requests carry ciphertext and metadata. The storage/API path lacks those raw keys. |
| Honest API that receives all ordinary app requests | It sees reusable auth and recovery proofs, plaintext email during identity handling, MFA values, and selected sensitive metadata. A user’s saved or master password can produce a full fast SHA-1 digest delivered to the API. Confidentiality of ordinary ciphertext remains a distinct property. |
| Backend configuration and database together | Server-owned email/TOTP/metadata/integration data can be decrypted or linked. Current personal AES-GCM wrappers still depend on client secrets, subject to recovery and legacy caveats. |
| Malicious application delivery | The served browser code has access to input strings, local Account Key and decrypted data when it runs with origin privileges. A compromised client delivery pipeline or origin can invalidate future client-side guarantees. |
| Sharing and organizations | Recipient-key shares and emergency packages encrypt body data for supplied public keys, with metadata limitations. Current shared-vault browser writing is disabled. A complete claim across organization members is unsupported. |

## Payload evidence

| Normal source → route | Items crossing the trust boundary |
|---|---|
| SignupPage.tsx:628–649 → auth.js:1902–1981 | Email, derived auth/recovery proofs, wrapped root and KDF metadata, optional public device material. |
| LoginPage.tsx:324–409 → auth.js:1327–1357, 2008–2212 | Email, client proof, device identity and separate MFA response. API returns wrapped root and session state. |
| LoginPage.tsx:581–691 → auth.js:2578–2896 | Recovery proof, challenge, new auth proof and wrapped envelopes. Raw recovery key stays with ordinary browser flow. |
| Vault.jsx:1625–1662 and ImportExport.tsx:2824–2859 → vault.js:404–491 | Client-encrypted fields and keys, versioning and clear metadata. |
| masterPasswordPolicy.ts:514–515 and pwnedPasswords.ts:56–69, 135–159, 198–239 → pwned.js:123–239 | Complete SHA-1 password digests for relevant checks. Browser code also caches plaintext as hash-map lookup keys in memory. The third-party range lookup uses only a prefix, while ZeroKey receives the complete digest. |
| SecretSharing.tsx:596–632 → share.js:530–652 | AES envelope, recipient public keys, ordinary itemLabel containing the original title, optional access code, path token and limits. The optional access code is a server gate. |
| EmergencyAccess.tsx:383–405 → emergency-access.js:509–580 | Recipient-encrypted prepared body, public keys and protocol metadata. Recipient and request metadata are available to the server. |
| organizationIdentity.ts:94–175 → orgs.js:13020–13094, 15133–15312 | Key enrollment and grant APIs exist. Private-key material in the helper is sealed in the browser. No ordinary application consumer of the enrollment/open helper was identified in the source scan. |

Evidence of prior rotation, owner sign-in and real browser vault unlock is captured in TEST_RESULTS.md:168–185 and LIVE_TOTP_VERIFICATION.md:18–30. It supports local continuity, while proof of live owner data encryption details remains limited to the recorded readback. This review did not inspect individual retained ciphertext rows. Source and the selected executable fixtures support the stated architectural boundaries. Physical devices, hosted front-end integrity, client package provenance and all historic formats remain unverified.

## Conclusion

ZeroKey implements client-held decryption for current personal vault ciphertext. The qualified claim depends on the local client, generation and stored credentials. The full digest request is a concrete privacy gap even for faithfully implemented delivery. The recovery PDF offers weak independent protection for its contents, and exposed export files or credentials can change the threat model. A product-wide claim covering all metadata, organizations, emergency continuity and an actively compromised delivery chain is unsupported.
