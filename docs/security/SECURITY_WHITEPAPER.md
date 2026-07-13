# ZeroKey Security Whitepaper

**Version:** Draft v1  
**Product:** ZeroKey  
**Document Type:** Security Whitepaper + System Flow  
**Audience:** Founders, developers, security reviewers, investors, technical users

---

## 1. Executive Summary

ZeroKey is a password manager designed around a **client-side encryption model**. The core goal is simple: **user vault secrets remain protected even if the application server, database, logs, or sessions are compromised**.

In the ZeroKey design, sensitive vault data is encrypted on the client before it reaches the backend. The server is responsible for ciphertext storage, authentication orchestration, device and session control, notifications, audit logging, breach workflows, sharing coordination, and recovery flows. The current code-backed model **never requires raw vault plaintext** for normal operation.

This whitepaper describes the current ZeroKey v2 implemented security architecture and its remaining production closeout items.

---

## 2. Security Goals

1. **Zero-access vault design**: The backend does not decrypt user vault contents.
2. **Client-side key control**: Vault encryption and decryption happen on trusted user devices.
3. **Strong resistance to server compromise**: A database leak does not reveal vault contents.
4. **Strong resistance to password theft and offline attacks**: Password-derived secrets currently use a modern memory-hard derivation model.
5. **Phishing-resistant authentication**: Current implementation supports passkeys/WebAuthn and step-up verification for sensitive actions.
6. **Recoverability without server-side decryption**: Current recovery flow restores account access without introducing a weak server-side bypass.
7. **Auditable security operations**: Device actions, recovery attempts, key rotation, sharing, and critical account changes are logged safely.

---

## 3. Threat Model

ZeroKey currently assumes the following threats are realistic:

### In scope

- Database leak
- API abuse
- Stolen session token or cookie
- Credential stuffing
- Brute force attempts
- Phishing attacks
- Malicious link-sharing abuse
- Browser storage theft through XSS
- Device theft
- Insider misuse of backend systems
- Replay of sensitive operations
- Sharing and recovery workflow abuse

### Out of scope or partially mitigated

- Full compromise of a trusted endpoint while the vault is unlocked
- Malware with full access to the device memory
- Screen recording / keylogging on a fully compromised user device
- User disclosure of secrets to attackers

---

## 4. Core Security Model

The current ZeroKey v2 architecture uses a layered secret model:

- **Master Passphrase**: user-chosen secret
- **Account Secret Key**: client-generated high-entropy secret used in current v2 dual-secret login/unlock profiles.
- **Account Root Key**: random 256-bit cryptographic root key used to protect vault material
- **Derived Subkeys**: purpose-specific keys derived from the root key
- **Item Keys**: optional per-item encryption keys for strong compartmentalization

The backend stores:

- wrapped key material
- authentication verifier material
- encrypted vault records
- encrypted or hashed security metadata
- device/session records
- notifications and audit workflows

The backend does not possess:

- raw master passphrase
- raw secret key
- raw account root key
- raw vault plaintext

---

## 5. Current Cryptographic Stack

### 5.1 Password-Derived Key Function

Current implementation uses **Argon2id** as the primary password-based key derivation function.

Current behavior:

- calibrated per platform
- unlock-time calibration bands instead of hardcoded weak defaults
- heavier profile for vault unlock than basic auth verification

### 5.2 Authenticated Encryption

Current implementation uses **AES-256-GCM** for client-side encryption in web environments.

### 5.3 Key Derivation Tree

Current implementation uses **HKDF** to derive domain-separated subkeys from the Account Root Key.

Examples:

- vault-item-wrap key
- attachment key
- sharing key
- metadata key
- local quick-unlock wrap key
- export package key

### 5.4 Hashing and Verifier Protection

Current login verifier flow uses client-side derived `authSecret`, with server-side verifier comparison against stored `passwordHash`. Current report describes this as bcrypt compare on the derived secret. Recovery uses the same current verifier-style pattern on `recoverySecret`. Access codes and recovery codes use stronger hashed handling.

---

## 6. Key Hierarchy

### 6.1 Root Design

1. Master Passphrase
2. Secret Key
3. Salt + Argon2id
4. Unlock Key
5. Wrapped Account Root Key
6. HKDF-derived subkeys
7. Item Keys / encrypted records

### 6.2 Why this matters

This design improves compartmentalization, migrations, safer sharing, selective rewrapping, blast-radius control, and recovery design.

---

## 7. Signup Architecture

### 7.1 Current Signup Flow

1. Client generates Recovery Key.
2. Client generates Account Secret Key.
3. Client creates wrapped vault/root key material.
4. Client derives `authSecret` and `recoverySecret`.
5. Backend stores encrypted email, verifier hashes, and wrapped key material.
6. Client stores Account Secret Key in a session-bound browser registry.
7. Client shows downloadable recovery kit.

### 7.2 Important rule

The backend must never receive or persist raw passphrase, raw Secret Key, or raw Account Root Key.

---

## 8. Login Architecture

### 8.1 Current Login Flow

1. Client sends email to `/api/auth/prelogin`.
2. Server returns `authSalt`, `kdfAlgorithm`, and Argon profile.
3. Client derives `authSecret` locally.
4. Client sends email plus derived auth secret.
5. Server verifies using `bcrypt.compare` against `passwordHash`.
6. If MFA is required, login pauses and a challenge is issued.
7. If MFA is not required, session cookies and wrapped key material are returned.
8. Client unlocks vault locally using passphrase and Account Secret Key where required by profile.

### 8.2 Critical rule

**Raw password transmission is removed from the current normal login architecture. The client sends derived auth material, and legacy raw-password fields are rejected.**

---

## 9. Session and Device Security

Current browser session model uses cookie session + CSRF protection.
Device records are maintained per user.
Current sensitive device-management actions require a one-time signed device assertion challenge, bound to method and path, with replay rejection.

---

## 10. MFA and Step-Up Authentication

Current step-up methods are `totp`, `recovery_code`, and `passkey`.

Step-up is currently used on sensitive actions including MFA disable, high-risk device actions, secure sharing paths, master-key rotation, and other dangerous account operations.

Current passkey support includes register options, register verify, login options, login verify, assertion verify for step-up, and passkey listing/deletion.

---

## 11. Vault Encryption Model

What is currently encrypted:

- site
- username
- password
- notes
- URL
- TOTP secret
- per-item random key
- wrapped item key envelope

---

## 12. Lock and Unlock Behavior

When the vault is locked, the active vault key is cleared from memory. Vault lock does not necessarily mean full account logout.

---

## 13. Quick Unlock / PIN Model

Web quick unlock is OFF by default.
If explicitly enabled, PIN acts only as a local helper and not as a master-password replacement.
After too many PIN failures, the quick-unlock payload is cleared.

---

## 14. Recovery Architecture

Current recovery flow:

- user provides email + Recovery Key
- client derives `recoverySecret`
- server verifies `recoveryHash`
- server issues short-lived recovery reset challenge
- client unwraps same root key locally
- client rewraps same root key under new master passphrase
- server updates wrapped material
- recovery is blocked during pending account deletion window

---

## 15. Master Key Rotation

Current master-key rotation re-verifies existing auth secret, requires step-up, performs local rewrap on the client, and stores only the new wrapped root/unlock material on the server.

---

## 16. Secret Sharing

Current sharing supports two modes:

- `recipient_key` envelope mode (default for new links)
- legacy `link_key` compatibility mode (new creation disabled by default unless explicitly enabled for migration)

Current protections include expiry, max views, revoke, optional access code hashing, one-time open challenge, context binding, replay defense, and owner notifications.

---

## 17. Emergency Access

Current emergency access is ciphertext-only orchestration:

- optional encrypted package
- approval/decline flow
- wait window
- sensitive fetch/update protections
- backend does not read plaintext package data

---

## 18. Backend Security Controls

Part A - Current live controls

Current live security controls include HTTPS use, CSRF protection, request validation, rate limiting, replay mitigation on sensitive endpoints, authorization checks, and secret minimization in logs.

Part B - Remaining production closeout

The current implementation still documents live frontend CSP/HSTS/security-header enforcement and production security-alert webhook secret rollout as remaining production closeout items.

---

## 19. Data Classification Model

### Plain metadata allowed

IDs, timestamps, version fields, nonces, state fields, deletion markers, operational counters.

### Hashed

Recovery codes, access codes, verifier-related user-entered codes.

### Encrypted

Vault fields, private profile fields, monitored emails, share payloads, emergency packages, sensitive notification payloads.

### Current sensitive material map

Email is stored as encrypted value plus lookup hash.

Master passphrase is not stored directly.

Login auth secret reaches the server only as a client-derived secret and is stored as bcrypt hash.

Recovery Key is not stored raw; server stores bcrypt(`recoverySecret`).

Account root/vault key is stored only as wrapped ciphertext plus nonces.

Quick PIN payload is not server-side and web default is OFF.

---

## 20. Logging and Audit Model

Current activity logging includes auth success/failure, 2FA challenges, passkey events, share events, emergency events, device trust events, account deletion schedule/cancel events, and Argon profile upgrade events.

---

## 21. Notifications, Activity, and Account Deletion

### Notifications

Current notification categories include security, breach, system, emergency, share, device, and vault. Users can manage preferences, unread counts, and mark-read flows.

### Activity

The current system records security-relevant events for visibility and review.

### Account Deletion

Current account deletion is scheduled, not immediate hard delete:

- confirm text: `DELETE MY ACCOUNT`
- 7-day grace window
- scheduling revokes device sessions
- login blocked during grace window
- recovery blocked during grace window
- cancel flow exists

---

## 22. Browser and Client Hardening

Current client hardening behavior includes strict encoding/sanitization, minimal storage persistence, clipboard auto-clear, isolated unlock state handling, and minimal third-party scripts in unlocked views.

---

## 23. Operational Security

KMS/secrets manager, encrypted backups, strict environment separation, least-privilege IAM, auditable admin actions, incident playbooks, periodic crypto parameter review.

---

## 24. Assurance and Trust Program

Maintain and publish:

- security whitepaper
- crypto design note
- threat model
- external security audit
- bug bounty
- release hardening checklist
- incident disclosure policy

---

## 25. Current Alignment and Remaining Gaps

### Already implemented

- raw password transmission removed
- Account Secret Key support live
- passkeys/TOTP/recovery codes live
- recipient-key sharing live
- emergency ciphertext package flow live
- device assertion security live
- account deletion workflow live

### Still pending / real closeout

- live frontend CSP/HSTS/security headers enforcement
- production security alert webhook secret rollout

---

## 26. One-Line Architecture Summary

**ZeroKey currently operates as a password manager with client-side encrypted vaults, a root-key hierarchy, Argon2id-based unlock paths, passkey-backed account security, strict device/session control, recovery through rewrapping, and a backend that orchestrates security without learning vault plaintext.**

---

## ZeroKey System Flow (Mermaid)

```mermaid
flowchart TD
    A[User Creates Account] --> B[Client Generates Secret Key]
    B --> C[Client Generates Account Root Key]
    C --> D[Client Derives Unlock Key with Argon2id]
    D --> E[Client Wraps Account Root Key]
    E --> F[Client Creates Recovery Wrap]
    F --> G[Backend Stores Wrapped Keys, Verifier Data, Encrypted Profile Data]
    G --> H[Post-Signup Explicit Lock]

    H --> I[Login Start]
    I --> J[/prelogin returns salt, Argon2 profile, policy/]
    J --> K[Client Derives Auth and Unlock Material Locally]
    K --> L[Client Authenticates Without Sending Raw Password]
    L --> M{MFA or Passkey Required?}
    M -- Yes --> N[Passkey or TOTP Step-Up]
    M -- No --> O[Session Issued]
    N --> O
    O --> P[Backend Returns Wrapped Root Key Material]
    P --> Q[Client Unwraps Root Key Locally]
    Q --> R[Client Derives Subkeys via HKDF]
    R --> S[Vault Unlocked in Memory]

    S --> T[Create or Update Vault Item]
    T --> U[Generate Item Key]
    U --> V[Encrypt Fields Client-Side with AES-256-GCM]
    V --> W[Wrap Item Key]
    W --> X[Store Ciphertext and Wrapped Keys on Backend]

    S --> Y[Read Vault Item]
    Y --> Z[Backend Returns Ciphertext]
    Z --> AA[Client Unwraps Item Key and Decrypts Locally]

    S --> AB[Lock Vault]
    AB --> AC[Clear Active Key Material from Memory]
    AC --> AD[Retain Authenticated Session Per Policy]

    AD --> AE{Quick Unlock Enabled on Trusted Device?}
    AE -- Yes --> AF[Use Secure Local Quick-Unlock Helper]
    AE -- No --> AG[Require Full Master Unlock]
    AF --> S
    AG --> D

    S --> AH[Rotate Master Passphrase]
    AH --> AI[Step-Up Auth Required]
    AI --> AJ[Unwrap Root Key Locally]
    AJ --> AK[Derive New Unlock Key]
    AK --> AL[Create New Wrapped Root Key]
    AL --> AM[Backend Updates Verifier and Wrapped Payload]

    S --> AN[Recovery Start]
    AN --> AO[Recovery Kit or Recovery Secret Verification]
    AO --> AP[Optional Passkey or Trusted Device Approval]
    AP --> AQ[Client Unwraps Same Root Key]
    AQ --> AR[Client Creates New Passphrase Wrap]
    AR --> AS[Backend Replaces Wrapped Payload and Verifier]

    S --> AT[Sharing Start]
    AT --> AU[Encrypt Share Payload Client-Side]
    AU --> AV[Bind to Recipient or Access Policy]
    AV --> AW[Backend Stores Encrypted Share Package]

    S --> AX[Emergency Access Setup]
    AX --> AY[Prepare Encrypted Emergency Package]
    AY --> AZ[Backend Tracks Wait Window and Status]
    AZ --> BA[Approved Release or Timed Release Per Policy]
    BA --> BB[Client-Side Decryption by Authorized Party]
```

---

## 27. Short Founder Summary

Current ZeroKey implementation is built around:

- no raw password transmission
- Argon2id-based unlock design
- Secret Key model
- passkeys/WebAuthn support
- root-key hierarchy with derived subkeys
- client-side encryption for all vault secrets
- strong device and session controls
- recovery through rewrapping, not backend decryption
- secure sharing and emergency orchestration
- public assurance through documentation and audits

---

# End of Document
