# ZeroKey complete cryptographic architecture

Read-only working-tree investigation · 1 December 2026 · Git base 32210c8 with existing local edits. The file and line references in this packet refer to the working tree, including uncommitted files. This is an engineering review with selected synthetic checks and separately identified historical runtime records. It does not constitute an external audit, certification, or deployment sign-off.

## Bottom line

| Question | Evidence-based answer |
|---|---|
| What is the architecture? | A browser-encrypted personal vault and opaque cookie-authenticated API, PostgreSQL for account and vault records, and a dedicated Redis cache for public breach ranges. Server-owned metadata and operational secrets have separate protections. |
| What ciphers are in active use? | AES-256-GCM wraps the personal root and item keys and encrypts vault fields, recipient shares, emergency packages, exports and selected server fields. Signup recovery PDFs use the jsPDF Standard revision-2 handler, which derives a 40-bit RC4 key using MD5. |
| What does the backend see? | Wrapped vault keys, encrypted item fields, item metadata, account email during handling, reusable client-derived auth and recovery proofs, MFA codes, and full SHA-1 password digests sent by the breach-check paths. Public share creation additionally sends the item title as a normal label. |
| Does decryption require the password and Account Key? | The normal dual-secret master wrap requires both. The recovery wrap is an independent mathematical route to the same root. Legacy single-secret records and opt-in eligible PIN wrapping have different boundaries. |
| Can the backend decrypt saved passwords? | The ordinary API does not receive the personal root or item key and does not decrypt ordinary vault fields. Full breach-check digests can reveal guessable or already known passwords. The system also depends on trusted browser code delivery. |
| What if PostgreSQL is stolen? | Ordinary current personal content remains ciphertext if the necessary client credentials and recovery materials remain separate. The dump contains metadata and offline-checkable envelopes. Historical organization envelopes need a separate, less favorable assessment. |
| Which keys exist, and where? | The hierarchy inventories 22 client and envelope-related entries and the database report inventories the server credentials. Some entries are key pairs or conditional formats. The count is by purpose, not the number of keys per account or deployment. |
| Which signatures and exchanges are active? | Device-sensitive routes use ECDSA P-256. Organization Ed25519 validation and X25519 grant primitives exist, with the ordinary shared-item writer disabled. Sharing and emergency packages use application-level ECDH P-256. Ed25519 SSH keys can be generated for outside use. HMAC-based webhooks and exports use symmetric authentication. |
| RSA, Ed25519, X25519 and PQ? | No active application RSA or RSA-PSS path was found. Ed25519 and X25519 have the specific roles above. The inspected application contains no ML-KEM, ML-DSA or SLH-DSA implementation. Hosted TLS groups and certificates remain unverified. |
| Can classical or quantum computers break it? | Direct AES-256 exhaustive search is infeasible classically. Password guessing, weak recovery-file protection, browser compromise and access-control defects are separate risks. A cryptographically relevant quantum computer would threaten retained classical ECDH/X25519 transcripts and classical signatures. |
| Is it zero-knowledge? | Scoped to ordinary personal ciphertext and a faithful browser client, ZeroKey has client-held decryption keys. The stronger claim that the service learns no saved credentials or cannot learn them under active compromise is unsupported. |
| What should change first? | Remove full-digest disclosure and weak kit-file protection, separate KDF purposes explicitly, preserve recovery compatibility during profile changes, finish the shared-vault lifecycle, and close the documented release gates. Keep AES-256-GCM and the random root and item-key model. |
| How does it compare? | An independent account secret is similar to one aspect of 1Password’s design. Login proof semantics, recovery, shared-vault deployment and independent assurance differ. The comparison report covers all five requested products. |

## What was re-verified on this turn

All five selected repository checks passed under Node v22.18.0 and its OpenSSL 3.0.16. An additional in-memory jsPDF fixture confirmed the Standard V=1/R=2 encryption dictionary. They operated on synthetic input, with no live database connection.

| Command | Verified scope |
|---|---|
| node frontend/scripts/verify-encrypted-backup.mjs | Current and existing backup files for login, note, card, identity and SSH records. |
| node frontend/scripts/verify-organization-grant.mjs | Browser-oriented Web Crypto operations under Node, recipient opening and Node Ed25519 issuer verification. |
| node frontend/scripts/verify-vault-authenticator.mjs | All 18 RFC 6238 vectors, parser checks and website icon hostname behavior. |
| node backend/tests/totp-time-step-check.js | Account TOTP time-window behavior. |
| node backend/tests/org-v3-security-foundation-check.js | Isolated organization envelope validation, security spine and audit ledger checks. |

Source was followed across UI, API, schema, crypto helpers and deployment configuration. Dependencies were classified from their call sites and lockfiles. Node crypto version is from the inspection process. Browser Web Crypto implementation and hosted library versions are deployment-specific. Historical evidence came from TEST_RESULTS.md:129–185, REMEDIATION_TRACKER.md:239–283 and the referenced local verification records. The last recorded full backend evaluation was 26 passing and 26 failing checks (TEST_RESULTS.md:173). Owner authentication, the 54 encrypted rows, and local PostgreSQL and Redis settings are supported by prior evidence only. Physical authenticators, hosted endpoints, full network negotiation and every legacy record were outside fresh verification.

The CSV status values distinguish **IMPLEMENTED AND VERIFIED**, **IMPLEMENTED BUT PARTIALLY VERIFIED**, **IMPLEMENTED BUT UNVERIFIED**, **PARTIALLY IMPLEMENTED**, **DISABLED**, **LEGACY** and **NOT IMPLEMENTED**. A verified primitive or fixture applies only to the tested behavior. A prior observed local result is identified separately from a fresh check.

## Reading the packet

| Area | Files |
|---|---|
| Owner briefing | [Executive security summary](EXECUTIVE_SECURITY_SUMMARY.md) |
| Inventory and keys | [Algorithm inventory](CRYPTOGRAPHIC_ALGORITHM_INVENTORY.csv) · [Application coverage](APPLICATION_ENCRYPTION_COVERAGE.csv) · [Key hierarchy](CRYPTOGRAPHIC_KEY_HIERARCHY.md) |
| Personal experience | [Registration and login](COMPLETE_REGISTRATION_AND_LOGIN_WORKFLOW.md) · [Vault workflow](VAULT_ENCRYPTION_AND_DECRYPTION_WORKFLOW.md) · [Recovery and emergency access](ACCOUNT_RECOVERY_AND_EMERGENCY_ACCESS.md) |
| Signatures and sharing | [Digital signatures](DIGITAL_SIGNATURE_ARCHITECTURE.md) · [Asymmetric encryption](ASYMMETRIC_ENCRYPTION_AND_KEY_EXCHANGE.md) · [Shared vaults](SHARED_VAULT_CRYPTOGRAPHIC_ARCHITECTURE.md) |
| Trust boundaries | [Session and device security](SESSION_AND_DEVICE_SECURITY_ARCHITECTURE.md) · [Database and server secrets](DATABASE_AND_SERVER_SECRET_SECURITY.md) · [Zero-knowledge verification](ZERO_KNOWLEDGE_VERIFICATION_REPORT.md) |
| Risk and decisions | [Classical resistance](CLASSICAL_ATTACK_RESISTANCE_REPORT.md) · [Quantum assessment](QUANTUM_SECURITY_ASSESSMENT.md) · [Compromise matrix](COMPROMISE_IMPACT_MATRIX.md) · [Product comparison](PASSWORD_MANAGER_ARCHITECTURE_COMPARISON.md) · [Roadmap](FUTURE_CRYPTOGRAPHIC_IMPROVEMENT_ROADMAP.md) |
| Visual reference | [20 architecture diagrams](CRYPTOGRAPHIC_ARCHITECTURE_DIAGRAMS.md) |

The investigation wrote this packet only. Existing source, tests, reports, configuration, databases, and Git state were left in place. No credentials or private vault records were collected. No password recovery, attack simulation, or live-account test was performed.

## Answers to the 22 closing questions

1. **Architecture.** The browser owns personal encryption keys; the API owns identity, sessions, MFA, policy and selected metadata; PostgreSQL stores records and Redis caches public password-breach ranges.
2. **Encryption algorithms.** AES-256-GCM is the main application AEAD. The signup PDF uses 40-bit RC4 via the legacy PDF handler. ECDH, X25519 and HKDF establish keys.
3. **Protection by data type.** Personal fields use item-level browser encryption. Email, login MFA seeds and selected organization or integration values use server-managed encryption. See all 34 entries in the coverage CSV.
4. **End to end.** Unwrap the client-held root, derive an item-wrapping key, generate or open an item key, and use AES-GCM per field with reconstructed binding. The API stores and returns ciphertext and metadata.
5. **Number of key roles.** The hierarchy counts 22 client and envelope-related roles; the database chapter describes 11 core production secret settings and additional operational families.
6. **Key relationships.** Master and recovery paths independently open the same root. The root derives an item-wrapping key; each new item uses random key material. Devices and recipient shares have separate asymmetric identities.
7. **Custody.** Browser holds personal root/item keys and device private material; the server retains wraps, public verification keys, independent peppers, server AES keys, and configured provider credentials.
8. **Can backend decrypt saved passwords?** Ordinary personal ciphertext has no server decryption path. Separate full-digest disclosure can reveal guessable or already known passwords, and altered browser delivery can expose plaintext.
9. **Database theft.** A passive copy of current ordinary personal ciphertext needs a client-secret or recovery path to decrypt it. Metadata, legacy envelopes and protected backups have distinct exposures.
10. **Both password and Account Key?** Yes for the normal current dual-secret master wrap. Recovery, legacy paths and local alternate access have their own requirements.
11. **Active signatures.** ECDSA P-256 for selected device actions. Ed25519 signing/verification exists for organization helpers and backend validation. HMAC authenticates selected exports and deliveries.
12. **RSA/ECC details.** Application P-256 ECDH and ECDSA, Ed25519 and X25519 are present in scoped roles. No active application RSA encryption or signatures identified.
13. **Active key exchange.** P-256 ECDH for recipient shares and emergency packages. X25519 is implemented in the organization grant helper; the normal shared-item lifecycle is incomplete. TLS agreement is separate.
14. **Post-quantum cryptography.** None found in application routines. Hosted hybrid transport negotiation is unverified.
15. **Future quantum exposure.** Classical public-key envelopes and TLS transcripts can be harvest-now-decrypt-later targets. Device, organization and SSH signatures become forgeable under the modeled classical-group break.
16. **Classical brute force.** Direct AES-256 key search is practically infeasible. Password guessing, low-entropy PINs, weak exports and stolen secrets are different cases.
17. **Exposure without breaking AES.** Yes. Full password digest disclosure, weak recovery files, malicious browser code, plaintext exports and unlocked device compromise operate outside AES security.
18. **Zero-knowledge.** Scoped to ordinary current personal ciphertext and faithful browser execution. Broader claims have the restrictions documented in the verification report.
19. **Product comparison.** The independent secret resembles one 1Password property. Details differ across the five products in authentication, sharing, migration, recovery, deployment and assurance.
20. **Necessary changes.** Address digest disclosure, weak kit encryption, KDF purpose separation and recovery-profile consistency. Complete the shared-vault lifecycle and close release gates before making broad claims.
21. **Preserve.** AES-256-GCM, random root/item keys, working field AAD and compatible read access for existing records.
22. **Unverified claims.** Hosted TLS and client integrity, physical authenticators, complete shared-vault rotation and member revocation, affected legacy/account populations, and comprehensive deployment behavior.

## Primary source anchors

| Trace | Working-tree location |
|---|---|
| Personal browser KDF and wraps | frontend/src/lib/vaultCrypto.ts:190, 453, 494, 555, 584, 658, 702, 804, 868; frontend/src/workers/argon2Worker.ts:27 |
| Account registration and identity | frontend/src/pages/SignupPage.tsx:344, 628; backend/routes/auth.js:1902; backend/lib/accountIdentity.js:12, 28; backend/lib/accountIdentityRegistry.js:26, 53 |
| Account authentication and recovery | frontend/src/pages/LoginPage.tsx:324, 529; frontend/src/pages/LoginTwoFactorPage.tsx:153; backend/routes/auth.js:1327, 2008, 2106, 2578, 2671 |
| Personal key lifecycle and item routes | frontend/src/contexts/VaultKeyContext.tsx:166, 373, 476, 523, 564; frontend/src/pages/Vault.jsx:804, 1625; backend/routes/vault.js:321, 404, 510 |
| KDF upgrade and root rotation | frontend/src/lib/kdfUpgrade.ts:76; backend/routes/auth.js:1470, 1562, 3130, 3197, 3237 |
| Digest disclosure | frontend/src/lib/security/masterPasswordPolicy.ts:514; frontend/src/lib/pwnedPasswords.ts:56, 135, 206; backend/routes/pwned.js:123, 137, 177, 208 |
| Recovery PDF | frontend/src/pages/SignupPage.tsx:208, 252, 264; frontend/src/lib/pdf/securePdf.ts:17; installed jspdf 4.2.1 dist/jspdf.es.js:746–766 |
| Sessions, devices and MFA | backend/lib/session.js:46, 54, 78; backend/middleware/auth.js:18; backend/routes/devices.js:141; backend/routes/auth.js:1175, 1262, 1806 |
| Sharing and organization keys | frontend/src/lib/shareCrypto.ts:203; frontend/src/lib/emergencyPackageCrypto.ts:166; frontend/src/lib/organizationSharedKeyCrypto.ts:186, 246; frontend/src/hooks/useOrganizationItemCryptoRuntime.ts:334; backend/routes/orgs.js:13020, 15133 |
| Storage, TLS and rotation | backend/prisma/client.js:6; backend/prisma/databaseUrl.js:34, 59; backend/lib/serverEnvelope.js:26, 48; backend/lib/pwnedRangeRedisCache.js:22; backend/lib/secretRotation.js:221 |
| Most recent operator evidence | TEST_RESULTS.md:168–185; REMEDIATION_TRACKER.md:278–283; docs/security/database-integrity-2026-11-30/LIVE_TOTP_VERIFICATION.md:18–30 |
