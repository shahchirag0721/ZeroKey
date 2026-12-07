# Cryptographic architecture diagrams

All diagrams depict current source or documented runtime evidence. Feature-specific verification limits appear next to the workflows.

## 1. Security architecture

```mermaid
flowchart TB
    Client["Browser vault and key memory"] -->|"Wrapped roots and encrypted fields"| API["ZeroKey API"]
    Client -->|"Derived login proof and MFA"| API
    API --> DB["PostgreSQL accounts and vaults"]
    API --> Redis["Redis public breach ranges"]
    API --> Services["External providers"]
```

Sources: VaultKeyContext.tsx:373–405, 476–579; server.js:318–382; prisma/client.js:6–27; routes/pwned.js:77–119.

## 2. Account registration

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser
    participant A as Auth API
    participant D as PostgreSQL
    U->>B: Enter email and passphrase
    B->>B: Generate Account Key, recovery key, salt and root
    B->>B: Derive proofs and create two root wraps
    B->>A: Send email, proofs, wraps and public device material
    A->>A: Hash proofs and protect email
    A->>D: Create account, KDF envelopes and unique identity claim
    A-->>B: Registration result
    B->>A: Separate login when appropriate
```

Source: SignupPage.tsx:344–357, 534–575, 628–696; auth.js:1902–1981; accountIdentity.js:28–56.

## 3. Cryptographic key hierarchy

```mermaid
flowchart TB
    Access["Master password plus Account Key"] --> Master["Argon2id master wrapping key"]
    Recovery["Random recovery key"] --> RWrap["Argon2id recovery wrapping key"]
    Master -->|"Open master wrap"| Root["Random Vault Root Key"]
    RWrap -->|"Open recovery wrap"| Root
    Root --> Wrap["HKDF item wrapping key"]
    Wrap --> Item["Random item data key"]
    Item --> Fields["AES-GCM item fields"]
    Root --> Local["Optional quick-unlock key"]
```

Independent share, device and server keys appear in diagrams 10, 11 and 18. Source: vaultCrypto.ts:453–543, 868–898; quickUnlockPin.ts:279–324.

## 4. Master password and Account Key derivation

```mermaid
flowchart TB
    Input["Password and normalized Account Key"] --> Auth["Argon2id auth profile"]
    Input --> Enc["Argon2id wrapping profile"]
    Salt["Shared 16-byte KDF salt"] --> Auth
    Salt --> Enc
    Auth --> Proof["32-byte proof sent to API"]
    Enc --> Key["Local 32-byte wrapping key"]
```

Standard profiles differ. No explicit auth-versus-encryption label is added to the common master input. Source: SignupPage.tsx:344–357; vaultCrypto.ts:428–529; auth.js:1935–1936.

## 5. Login and authentication

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Auth API
    participant D as PostgreSQL
    B->>A: Prelogin with email
    A->>D: Look up account
    A-->>B: Salt, algorithm and auth profile
    B->>A: Derived proof and device registration
    A->>D: Validate stored verifier
    opt Account MFA enabled
        A-->>B: Bound MFA challenge
        B->>A: TOTP or backup code
    end
    A->>D: Associate device and create session
    A-->>B: Cookies and wrapped KDF material
    B->>B: Locally unwrap and install vault root
```

Source: LoginPage.tsx:324–409; auth.js:1327–1357, 2008–2212; VaultKeyContext.tsx:373–405.

## 6. TOTP verification

```mermaid
sequenceDiagram
    participant T as Authenticator
    participant B as Browser
    participant A as Auth API
    participant D as PostgreSQL
    T-->>B: User enters six-digit code
    B->>A: Code and login challenge
    A->>D: Read wrapped seed and replay state
    A->>A: Unwrap seed and check adjacent time steps
    A->>D: Consume challenge and advance step atomically
    A-->>B: Session on success
```

Source: twoFactor.js:118–195; auth.js:1175–1288, 2106–2212. Earlier local owner verification is recorded separately.

## 7. Vault encryption

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser
    participant A as Vault API
    participant D as PostgreSQL
    U->>B: Save personal item
    B->>B: Generate or recover item key
    B->>B: Seal fields with independent IVs and AAD
    B->>A: Ciphertexts, nonces, item wrap and metadata
    A->>A: Validate envelope and ownership
    A->>D: Persist item and key envelope
```

Source: Vault.jsx:1625–1662; vaultCrypto.ts:154–163, 327–350, 868–884; vault.js:404–491.

## 8. Vault decryption

```mermaid
sequenceDiagram
    participant B as Unlocked browser
    participant A as Vault API
    participant D as PostgreSQL
    B->>A: Request vault items
    A->>D: Query ciphertext and metadata
    A-->>B: Encrypted fields and item envelopes
    B->>B: Resolve key from root or legacy context
    B->>B: Check AES-GCM tag and binding
    B->>B: Render local plaintext
    B->>B: Drop key refs and UI data on lock
```

Source: Vault.jsx:804–854, 1000–1025; VaultKeyContext.tsx:186–235, 476–495, 564–579.

## 9. Database encryption

```mermaid
flowchart TB
    Browser["Browser AES-GCM vault fields"] --> SQL["PostgreSQL"]
    Email["Server AES-GCM email and TOTP"] --> SQL
    Metadata["Server AES-GCM selected metadata"] --> SQL
    Identity["HMAC indexes and verifier hashes"] --> SQL
    Clear["Clear IDs, timestamps and policy"] --> SQL
    SQL --> Backup["Protected backup and checksum"]
    Backup --> Unknown["Disk or file encryption unverified"]
```

Source: schema.prisma:11–153, 188–242, 421–699; serverEnvelope.js:8–62; secretRotation.js:17–33; protectedDatabaseBackup.js:9–35.

## 10. Digital signature paths

```mermaid
flowchart TB
    Device["Browser device ECDSA key"] --> Challenge["Sign scoped device challenge"]
    Challenge --> VerifyDevice["API verifies and consumes challenge"]
    Member["Org member Ed25519 key"] --> Grant["Sign canonical enrollment or grant"]
    Grant --> VerifyGrant["API and recipient verify binding"]
    WebAuthn["WebAuthn server ceremonies disabled"]
```

HMAC exports and provider deliveries use a separate shared-secret model. Source: deviceAssertion.ts:348–395; devices.js:57–83, 141–224; signatureAdapter.js:80–205; auth.js:1806–1823.

## 11. Asymmetric key exchange

```mermaid
flowchart TB
    Ephemeral["Sender or owner ephemeral key"] --> ECDH["P-256 ECDH"]
    Recipient["Recipient P-256 key"] --> ECDH
    ECDH --> HKDF["HKDF-SHA-256"]
    HKDF --> Key["AES-GCM package or wrap key"]
    Org["Organization X25519 grant primitive"] --> OrgKey["Separate HKDF and SVK wrap"]
```

Source: shareCrypto.ts:143–241; emergencyPackageCrypto.ts:129–208; organizationSharedKeyCrypto.ts:160–244. Independent TLS exchange and PQ group verification remain deployment-specific.

## 12. Shared vault key distribution

```mermaid
sequenceDiagram
    participant I as Issuing helper
    participant A as Org API
    participant R as Member helper
    I->>I: Seal supplied SVK and sign recipient grant
    I->>A: Submit signed grant envelope
    R->>A: Request own scoped grant
    A-->>R: Verified grant and issuer metadata
    R->>R: Verify and open with X25519 private key
    Note over R: Normal browser item write path disabled
```

Cryptographic helper exchange passed in isolation. Complete ordinary UI navigation and grant consumption remain open. Source: organizationIdentity.ts:136–175; orgs.js:13020–13094; useOrganizationItemCryptoRuntime.ts:334–406.

## 13. Account recovery

```mermaid
sequenceDiagram
    participant U as User
    participant B as Browser
    participant A as Recovery API
    U->>B: Supply recovery key and new passphrase
    B->>A: Derived recovery proof
    A-->>B: Reset challenge and wrapped root
    B->>B: Open recovery wrap and make new master wrap
    B->>A: Send new proof and wraps
    A->>A: Commit versioned reset and revoke sessions
```

Dual-secret UI needs an Account Key to form the next wrap; the old value is not independently verified. Source: LoginPage.tsx:529–691; vaultCrypto.ts:584–655; auth.js:2578–2896.

## 14. Emergency access

```mermaid
sequenceDiagram
    participant G as Grantee
    participant O as Owner browser
    participant A as Emergency API
    G-->>O: Provide public recipient key
    O->>O: Encrypt manually prepared body
    O->>A: Upload package with step-up
    O->>A: Approve request with step-up
    G->>A: Request package after waiting window
    A-->>G: Ciphertext if permitted
    G->>G: Decrypt with recipient private key
```

Source: EmergencyAccess.tsx:356–453; emergency-access.js:148–154, 509–650, 696–747.

## 15. Master password rotation

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Auth API
    participant D as PostgreSQL
    B->>B: Open old root and rewrap with new password
    B->>A: Step-up, current proof, new proof and new wrap
    A->>D: Commit verifier and wrap generation
    A->>D: Revoke other credential sessions
    A-->>B: Return current wrapped material
```

Source: vaultCrypto.ts:658–683; SettingsPage.tsx:911–1018; auth.js:2992–3118.

## 16. Vault Root Key rotation

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Auth API
    participant D as PostgreSQL
    B->>B: Verify master and recovery open old root
    B->>B: Generate new root and rewrap item keys
    B->>A: Send root wraps and item-wrap changes
    A->>D: Read current generation and validate item coverage
    A->>D: Apply wrapped keys in a transaction
    A-->>B: New material and item count
```

Item ciphertext remains under its existing item key. Coverage is read before the write transaction and the prior generation is not compared in the root write. Source: vaultCrypto.ts:702–801; auth.js:3130–3306.

## 17. Session lifecycle

```mermaid
stateDiagram-v2
    [*] --> VerifiedLogin
    VerifiedLogin --> ActiveCookie
    ActiveCookie --> RenewedCookie: Rotate token
    RenewedCookie --> ActiveCookie
    ActiveCookie --> Expired
    ActiveCookie --> Revoked: Logout or revocation
    Expired --> [*]
    Revoked --> [*]
```

Source: session.js:46–126; auth.js:669–713, 1393–1469; middleware/auth.js:18–121.

## 18. Server credential dependency graph

```mermaid
flowchart TB
    JWT["JWT_SECRET"] --> Sessions["Opaque session and CSRF HMAC"]
    Email["Email key and peppers"] --> Identity["Email ciphertext and identity indexes"]
    Storage["DATA_AT_REST_KEY"] --> Meta["Selected metadata and integration secrets"]
    MFA["TOTP key and code pepper"] --> Factor["MFA seed and backup hash"]
    Verify["Verifier and human-code peppers"] --> Hashes["Server proof and code hashes"]
```

See credential table for independent key purposes, database roles and integration secret families. Source: productionSecurityConfig.js:10–31; security.js:18–102; secretHash.js:281–347; twoFactor.js:27–45.

## 19. Classical and quantum exposure

```mermaid
flowchart TB
    Copy["Copied database or transcripts"] --> Vault["Personal AES and KDF envelopes"]
    Copy --> Classical["P-256 or X25519 envelopes"]
    Vault --> Secret["Classical risk from credential disclosure"]
    Vault --> Search["Ideal quantum symmetric search"]
    Classical --> Shor["Future quantum key-agreement break"]
    Device["Classical signature keys"] --> Forgery["Future forgery risk"]
```

Diagram distinguishes mathematical exposure from verified operational events. Source: [quantum assessment](QUANTUM_SECURITY_ASSESSMENT.md).

## 20. Client–server trust boundary

```mermaid
flowchart TB
    Delivery["Frontend code delivery"] --> Browser["Origin permissions and local keys"]
    Browser -->|"Ciphertext and wrapped keys"| API["Service trust boundary"]
    Browser -->|"Derived proofs and full breach digests"| API
    Browser -->|"Plaintext export or clipboard"| Local["Local OS and files"]
    API -->|"Protected metadata and envelopes"| Data["Persistent storage"]
```

Sources: VaultKeyContext.tsx:166–184, 476–495; pwnedPasswords.ts:135–159, 198–239; ImportExport.tsx:2993–3087; auth.js:1902–1981; vault.js:404–491.
