# Consolidated End-to-End System Flow for the Implemented ZeroKey System

## Executive summary

This document consolidates an end-to-end, engineering-grade system flow for the **currently implemented** ZeroKey system using the uploaded **implementation report as the authoritative source of implemented behavior**, and the uploaded **whitepaper draft as a structural template**. Any field, endpoint, cookie name, DB schema detail, hosting/security-control implementation detail, or operational process that is not explicitly specified is marked **unspecified** rather than inferred.

The implemented design is a client-side encryption architecture built around:
- **Argon2id** for password-based derivation (with platform calibration and heavier unlock profile), consistent with RFC 9106’s implementer-oriented Argon2 guidance. citeturn1search0turn1search5  
- **HKDF** for domain-separated subkeys, consistent with RFC 5869. citeturn0search1  
- **AES-256-GCM** for authenticated encryption on the client (web), aligning with NIST SP 800‑38D’s definition of GCM/GMAC and its dependence on nonce uniqueness and adequate tag length. citeturn0search2turn0search6turn0search3  
- **Passkeys/WebAuthn** for phishing-resistant authentication and step-up, aligned with W3C WebAuthn Level 2 ceremonies and verification requirements. citeturn2search0turn1search1  
- A production-hardening program where **CSP enforcement** should be rolled out via “Report-Only → enforce” patterns recommended by OWASP, and **HSTS** should be deployed per RFC 6797. citeturn1search2turn3search0  

The implementation report also calls out **pending production closeout items (CODE+MD required to claim as “enforced”)**:
- “live frontend CSP/HSTS/security headers enforcement”
- “production security alert webhook secret rollout”

These cannot be truthfully upgraded to “currently enforced in production” via Markdown-only edits; they require deployment/configuration and verification.

## Sources, assumptions, and labeling

### Primary inputs
- **Authoritative implementation report (uploaded)**: treated as the source of truth for “what is implemented.”
- **Whitepaper draft (uploaded)**: treated as a template for structuring the flow write-up; it is not treated as authoritative for implementation status.

### Explicit “unspecified” assumptions
The following items are **unspecified** in the authoritative implementation report and are therefore not invented here:
- Backend codebase language/framework
- Hosting environment/CDN/WAF
- KMS/secrets manager product, key hierarchy, rotation automation
- CI/CD and promotion controls
- Exact endpoint names beyond the explicitly stated `/api/auth/prelogin`
- Exact cookie names and cookie attribute policy (e.g., `Secure`, `HttpOnly`, `SameSite`)
- Exact database schema field names and indexing strategy
- Exact AEAD envelope formats, nonce formats, and AAD conventions
- Exact rate-limiting thresholds and account lock policies

### Status labels for documentation accuracy
- **[MD]**: Whitepaper/system-flow text can be stated as current behavior (implemented) with Markdown edits only.
- **[CODE+MD]**: Implementation/deployment work is required before the whitepaper can honestly claim it as current.
- **[MD now / CODE+MD if stronger]**: The current behavior can be documented now, but “stronger” claims require future code/deployment.

## Complete end-to-end flow narrative

This section describes the full lifecycle: **signup → prelogin/login → unlock → normal use read/write → sharing → emergency access → recovery → master-key rotation → account deletion**. For each step, you’ll see: client actions, server actions, data items exchanged (named artifacts), crypto/KDF operations, storage semantics, session behavior, and step-up points. Any unknown field names or endpoints are explicitly labeled **unspecified**.

### Signup

**Client actions**
- User inputs:
  - `email` (identifier)
  - `master passphrase` (user-chosen secret; raw value is never sent)
- Client generates:
  - `Recovery Key` (high-entropy recovery secret delivered to the user via a recovery kit) **[MD]**
  - `Account Secret Key` (client-generated high-entropy secret used in dual-secret profiles) **[MD]**
  - `Account Root Key` (random 256-bit root key protecting vault material) **[MD]**
- Client derives (locally):
  - `authSecret` via **Argon2id** with a platform-calibrated profile and an auth-oriented salt/profile (**exact inputs beyond “Argon2id + salt/profile” are unspecified**) **[MD]** citeturn1search0turn1search5  
  - `recoverySecret` via a KDF tied to `Recovery Key` (**specific KDF inputs/salt naming unspecified**) **[MD]**
- Client creates “wrapped vault/root key material”:
  - wraps `Account Root Key` into one or more ciphertext envelopes (unlock envelope, recovery envelope) using client-side AEAD; the implementation explicitly uses **AES‑256‑GCM for client-side encryption in web environments**. **[MD]** citeturn0search2turn0search6  

**Server actions**
- Stores:
  - encrypted email and lookup metadata (**encryption method unspecified**)
  - verifier hashes (e.g., `passwordHash`, `recoveryHash`)
  - wrapped key material (ciphertext envelopes + nonces/metadata)
  - “encrypted vault records,” “encrypted or hashed security metadata,” and “device/session records” **[MD]**
- Does **not** store:
  - raw master passphrase
  - raw Account Secret Key
  - raw Account Root Key
  - raw vault plaintext **[MD]**

**Network payload (explicit artifacts; exact JSON fields unspecified)**
- Client → Server:
  - `email` (plaintext identifier)
  - `authSecret` (derived secret; not raw passphrase)
  - `recoverySecret` (derived secret; not raw Recovery Key)
  - `wrapped root key material` (ciphertext envelope(s), nonces, parameters)
  - `Argon2id profile parameters` (or references to calibrated profile) (**exact schema unspecified**)

**Trust boundary**
- Encryption/wrapping occurs **on the client**; server stores ciphertext envelopes and verifiers, not vault plaintext. **[MD]**

### Prelogin and login

**Client actions**
- Sends `email` to `/api/auth/prelogin` **[MD]**
- Receives from server:
  - `authSalt`
  - `kdfAlgorithm`
  - Argon profile parameters **[MD]**
- Locally derives `authSecret` using **Argon2id** (calibrated per platform) **[MD]** citeturn1search0  
- Submits `email + authSecret` to the login endpoint (**endpoint path unspecified**) **[MD]**

**Server actions**
- Verifies derived secret using `bcrypt.compare(authSecret, passwordHash)` where `passwordHash` is the stored verifier hash. **[MD]**
- If MFA is required:
  - Issues an MFA challenge; login pauses until completed. **[MD]**
- If MFA is not required:
  - Issues **session cookies** and returns wrapped key material needed for unlock. **[MD]**

**Session behavior**
- “cookie session + CSRF protection” is part of the current model. **[MD]**
- Cookie name(s), CSRF token format, and exact header/cookie coupling are **unspecified**.

**Critical rule**
- “Raw password transmission is removed” from the normal login architecture; legacy raw-password fields are rejected. **[MD]**

### Vault unlock

Unlock is distinct from login: a logged-in session does not automatically imply the vault is unlocked.

**Client actions**
- Uses an unlock-oriented Argon2id profile (“heavier profile for vault unlock than basic auth verification”). **[MD]** citeturn1search0  
- Derives an unlock key locally (inputs include master passphrase and, where required, `Account Secret Key`; precise input concatenation is **unspecified**).
- Decrypts/unwraps the `Wrapped Account Root Key` locally using AEAD (AES‑GCM in web). **[MD]** citeturn0search2  
- Derives purpose-specific keys via **HKDF** from `Account Root Key` into domain-separated subkeys such as:
  - `vault-item-wrap key`
  - `attachment key`
  - `sharing key`
  - `metadata key`
  - `local quick-unlock wrap key`
  - `export package key` **[MD]** citeturn0search1  

**Server actions**
- Provides wrapped key material and KDF parameters/policy flags (exact payload fields **unspecified**).
- Does not decrypt or unwrap vault plaintext.

**Trust boundary**
- The “vault unlock” boundary sits on the client; the server orchestrates access control and delivery, not decryption. **[MD]**

### Normal use read and write

This section covers vault item storage, retrieval, and decryption/encryption boundaries.

**Write path (create/update vault entry)**

Client actions **[MD]**
- Generates a per-item random key (the implementation report enumerates “per-item random key” as part of encrypted vault model).
- Encrypts vault fields using **AES‑256‑GCM** client-side. The report lists “site, username, password, notes, URL, TOTP secret” under “What is currently encrypted.” citeturn0search2turn0search6  
- Wraps the per-item key into a “wrapped item key envelope” (wrap mechanism format **unspecified**, but consistent with an envelope approach using derived wrapping keys).

Server actions **[MD]**
- Stores ciphertext vault records plus allowed plaintext metadata (IDs, timestamps, version fields, nonces, state fields, deletion markers, operational counters).
- Does not need vault plaintext for normal operation.

Network payload **[MD; fields unspecified]**
- Client → Server:
  - vault item ciphertext (AES‑GCM outputs)
  - wrapped item key envelope
  - allowed metadata

**Read path (fetch/decrypt vault entry)**

Server actions **[MD]**
- Returns stored ciphertext and wrapped item key envelope (plus allowed metadata).

Client actions **[MD]**
- Unwraps per-item key locally (using `vault-item-wrap key` or equivalent derived wrapping key).
- Decrypts fields locally (AES‑GCM).

**Crypto correctness callout**
- GCM security relies on nonce/IV non-reuse with the same key; NIST highlights nonce uniqueness and adequate tag length as critical dependencies. citeturn0search6turn0search3  

### Sharing

**Supported modes** **[MD]**
- `link_key` mode (legacy, backward compatibility)
- `recipient_key` envelope mode (preferred)

**Client actions**
- Encrypts the share package client-side using the relevant mode:
  - `recipient_key` mode binds share decryption to a recipient envelope
  - `link_key` mode binds share decryption to possession of a key embedded/transported with link semantics (**exact transport details unspecified**)

**Server actions**
- Stores encrypted share packages (ciphertext) and policy metadata.
- Enforces protections the report lists, including:
  - expiry
  - max views
  - revoke
  - optional access-code hashing
  - one-time open challenge
  - context binding
  - replay defense
  - owner notifications **[MD]**

**Step-up points** **[MD]**
- “Secure sharing paths” are called out as step-up protected. Step-up methods: `totp`, `recovery_code`, `passkey`. citeturn2search0  

**Stronger claim versus current**
- “Recipient-only sharing” would be **[MD now / CODE+MD if stronger]**: current system supports both modes; deprecating `link_key` requires migration.

### Emergency access

**Client actions** **[MD]**
- Creates and updates an **optional encrypted package** client-side.
- Supplies ciphertext package to server (exact envelope format unspecified).

**Server actions** **[MD]**
- Orchestrates emergency access with:
  - approval/decline workflow
  - wait window
  - sensitive fetch/update protections
  - ciphertext-only storage (“backend does not read plaintext package data,” interpreted as “cannot read plaintext”)  

**Trust boundary**
- Emergency access remains ciphertext-only: server releases ciphertext per policy and timing; decryption occurs client-side.

### Recovery

Recovery is explicitly designed as “rewrap, not decrypt on server.”

**Client actions** **[MD]**
- User provides `email + Recovery Key`.
- Client derives `recoverySecret`.
- After server verification, client:
  - unwraps the same root key locally
  - rewraps the same root key under a new master passphrase
- Submits updated wrapped key material to server.

**Server actions** **[MD]**
- Verifies `recoveryHash` (stored verifier for `recoverySecret`).
- Issues a short-lived recovery reset challenge (token format and endpoint are **unspecified**).
- Updates stored wrapped material with new ciphertext envelopes.
- Recovery is blocked during pending account deletion window.

### Master-key rotation

**Client actions** **[MD]**
- Re-verifies existing auth secret (exact method unspecified; likely a session step-up + password confirmation pattern).
- Locally rebuilds wrapping material:
  - unwrap current `Account Root Key`
  - derive new unlock material from new passphrase (and account secret key profile where required)
  - generate new wrapped envelopes

**Server actions** **[MD]**
- Stores only the updated wrapped root/unlock material and updated verifier material.
- Does not decrypt vault plaintext.

**Step-up points** **[MD]**
- Rotation is explicitly called out as step-up protected.

### Account deletion

**Client actions** **[MD]**
- User confirms deletion by typing: `DELETE MY ACCOUNT`.

**Server actions** **[MD]**
- Schedules deletion (not immediate hard delete).
- Starts a 7-day grace window.
- Revokes device sessions on scheduling.
- Blocks login during grace window.
- Blocks recovery during grace window.
- Allows cancel flow (conditions unspecified).
- Final deletion mechanics and retention policy are **unspecified**.

## Detailed end-to-end sequence diagram

This diagram shows every major message, KDF/derive, wrap/unwrap, and storage action. Any endpoint and field names not explicitly specified are marked **unspecified**.

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant C as Client (Web)
  participant S as Server API
  participant D as Database

  rect rgb(245,245,245)
    note over C,S: Signup
    U->>C: Enter email + master passphrase (raw passphrase never sent)
    C->>C: Generate Recovery Key (high entropy)
    C->>C: Generate Account Secret Key (high entropy)
    C->>C: Generate Account Root Key (random 256-bit)
    C->>C: Derive authSecret = Argon2id(passphrase [+ Account Secret Key], authSalt?, profile) (salt/profile unspecified)
    C->>C: Derive recoverySecret = KDF(Recovery Key, salt?, profile) (unspecified)
    C->>C: Wrap Account Root Key under unlock material (AES-256-GCM envelope; exact format unspecified)
    C->>C: Wrap Account Root Key under recovery material (AES-256-GCM envelope; exact format unspecified)
    C->>S: POST /signup (email, authSecret, recoverySecret, wrapped key material, params) (endpoint/fields unspecified)
    S->>D: Store encrypted email + lookup hash (method unspecified)
    S->>D: Store passwordHash = bcrypt(authSecret)
    S->>D: Store recoveryHash = bcrypt(recoverySecret)
    S->>D: Store wrapped root key ciphertext + nonces/metadata
    S-->>C: Signup OK (policy flags unspecified)
    C->>C: Store Account Secret Key in session-bound browser registry
    C-->>U: Show/download recovery kit (contents unspecified)
    C->>C: Post-signup explicit lock (vault locked)
  end

  rect rgb(245,245,245)
    note over C,S: Prelogin / Login
    U->>C: Start login
    C->>S: POST /api/auth/prelogin (email)
    S->>D: Lookup account by email lookup data (unspecified)
    S-->>C: Return authSalt + kdfAlgorithm + Argon profile
    C->>C: Derive authSecret locally with Argon2id(authSalt, profile)
    C->>S: POST /login (email + authSecret) (endpoint/fields unspecified)
    S->>D: Read passwordHash
    S->>S: Verify bcrypt.compare(authSecret, passwordHash)
    alt MFA required
      S-->>C: Issue MFA challenge (totp/recovery_code/passkey)
      C->>S: Submit MFA proof (fields unspecified)
      S->>S: Verify MFA proof
    end
    S-->>C: Set session cookie(s) + CSRF token/cookie (names unspecified)
    S-->>C: Return wrapped root key material + unlock policy params (fields unspecified)
  end

  rect rgb(245,245,245)
    note over C,S: Vault Unlock
    U->>C: Provide master passphrase (and Account Secret Key if profile requires)
    C->>C: Derive Unlock Key via Argon2id (heavier unlock profile)
    C->>C: Unwrap Account Root Key locally (AES-256-GCM)
    C->>C: Derive HKDF subkeys from Account Root Key (vault-item-wrap, sharing, metadata, etc.)
    C->>C: Vault unlocked in memory; clear keys on lock
  end

  rect rgb(245,245,245)
    note over C,S: Normal Use (Write)
    U->>C: Create/update vault item
    C->>C: Generate per-item random key
    C->>C: Encrypt fields with AES-256-GCM (site, username, password, notes, URL, TOTP secret)
    C->>C: Wrap per-item key into wrapped item key envelope (format unspecified)
    C->>S: PUT /vault/item (ciphertext, wrapped item key envelope, metadata) (endpoint/fields unspecified)
    S->>D: Store ciphertext record + wrapped envelope + allowed metadata
  end

  rect rgb(245,245,245)
    note over C,S: Normal Use (Read)
    U->>C: Read vault item
    C->>S: GET /vault/item (id) (endpoint unspecified)
    S->>D: Fetch ciphertext + wrapped item key envelope
    S-->>C: Return ciphertext + wrapped envelope
    C->>C: Unwrap per-item key locally
    C->>C: Decrypt fields locally
  end

  rect rgb(245,245,245)
    note over C,S: Sharing
    U->>C: Start share (requires unlocked vault)
    opt Step-up required for secure sharing paths
      C->>S: Request step-up challenge (endpoint unspecified)
      S-->>C: Step-up challenge
      C->>S: Submit step-up proof (totp/recovery_code/passkey)
      S->>S: Verify; mark step-up satisfied (window unspecified)
    end
    alt Preferred recipient_key envelope mode
      C->>C: Encrypt share payload client-side; bind to recipient_key envelope
    else Legacy link_key mode
      C->>C: Encrypt share payload client-side under link_key
    end
    C->>S: POST /share (ciphertext + policy metadata) (endpoint/fields unspecified)
    S->>D: Store encrypted share package + expiry/maxViews/revoke/accessCodeHash/etc.
    S-->>C: Share created
  end

  rect rgb(245,245,245)
    note over C,S: Emergency Access
    U->>C: Configure emergency access (optional encrypted package)
    C->>C: Encrypt emergency package client-side
    C->>S: POST /emergency/setup (ciphertext + policy) (endpoint unspecified)
    S->>D: Store ciphertext package + wait window + status
    U->>C: Approve/decline request
    C->>S: POST /emergency/decision (approve/decline) (endpoint unspecified)
    S->>D: Update status; enforce wait window
    C->>S: GET /emergency/package (ciphertext) (endpoint unspecified)
    S-->>C: Return ciphertext package
    C->>C: Decrypt locally; server cannot read plaintext
  end

  rect rgb(245,245,245)
    note over C,S: Recovery
    U->>C: Provide email + Recovery Key
    C->>C: Derive recoverySecret locally
    C->>S: POST /recovery/start (email + recoverySecret) (endpoint/fields unspecified)
    S->>D: Read recoveryHash
    S->>S: Verify recoverySecret against recoveryHash
    S-->>C: Issue short-lived recovery reset challenge (format unspecified)
    C->>C: Unwrap same Account Root Key locally
    C->>C: Rewrap root key under new passphrase (and Account Secret Key profile if required)
    C->>S: POST /recovery/complete (new wrapped envelopes + params) (endpoint unspecified)
    S->>D: Replace wrapped payload
  end

  rect rgb(245,245,245)
    note over C,S: Master-Key Rotation
    U->>C: Rotate master passphrase
    opt Step-up required
      C->>S: Step-up challenge flow (endpoint unspecified)
      S->>S: Verify
    end
    C->>C: Re-verify existing auth secret (method unspecified)
    C->>C: Unwrap Account Root Key locally
    C->>C: Build new wrapped root/unlock envelopes
    C->>S: POST /rotate (new wrapped envelopes + verifier material) (endpoint unspecified)
    S->>D: Update verifier(s) + wrapped envelopes
  end

  rect rgb(245,245,245)
    note over C,S: Account Deletion
    U->>C: Request deletion; type "DELETE MY ACCOUNT"
    C->>S: POST /account/delete (confirmation phrase) (endpoint unspecified)
    S->>D: Schedule deletion (7-day grace); mark deletion state
    S->>D: Revoke device sessions
    S-->>C: Confirm scheduled deletion; login/recovery blocked during grace
    opt Cancel deletion
      C->>S: POST /account/delete/cancel (endpoint unspecified)
      S->>D: Cancel deletion if allowed
    end
  end
```

## Data artifact catalog and lifecycle table

This table consolidates the named artifacts requested (authSalt, authSecret, passwordHash, recoverySecret, recoveryHash, Account Secret Key, Account Root Key, wrapped root key, per-item key, link_key, recipient_key, session cookie, CSRF token, verifier hash), plus closely related artifacts explicitly referenced in the implementation report (recovery codes, access codes, device assertion challenges, emergency packages). Where derivation formats or lifetimes are not explicitly stated, they are marked **unspecified**.

| Artifact | Generated/derived where | Derivation/encoding | Network exposure | Stored server-side | Stored client-side | Lifetime / rotation policy |
|---|---|---|---|---|---|---|
| `email` | User → Client | Plain identifier; server stores encrypted email + lookup hash (method unspecified) | Yes | Yes | Yes | Until deletion (retention policy unspecified) |
| `master passphrase` | User | User secret; never transmitted raw | No (raw) | No | Input only | Rotates via master-key rotation |
| `Recovery Key` | Client | High-entropy random | Not transmitted raw | No | Provided to user (recovery kit) | Long-lived until user resets (reset semantics unspecified) |
| `Account Secret Key` | Client | High-entropy random | Not specified as transmitted raw | No | Stored in “session-bound browser registry” | Session-bound; persistence semantics unspecified |
| `Account Root Key` | Client | Random 256-bit key | No (only wrapped) | Wrapped ciphertext only | In memory when unlocked | Rewrapped on recovery/rotation; replacement policy unspecified |
| `authSalt` | Server | Random salt (format unspecified) | Yes (prelogin) | Yes | Cached during derive | Upgrade/rotation triggers unspecified |
| `kdfAlgorithm` | Server | e.g., “argon2id” (exact string unspecified) | Yes (prelogin) | Yes | Cached | Changes on protocol revision |
| Argon profile | Server policy | Argon2id parameters (m/t/p, etc.) | Yes (prelogin) | Yes | Cached during derive | Upgrades possible (“Argon profile upgrade events”) |
| `authSecret` | Client | Argon2id-derived secret (inputs include passphrase; Account Secret Key in some profiles) | Yes (login) | Not stored raw; stored as verifier hash | In memory transiently | Rotates when passphrase/profile changes |
| `passwordHash` / verifier hash | Server | `bcrypt(authSecret)` | No | Yes | No | Updated on rotation; migration policy unspecified |
| `recoverySecret` | Client | Derived from `Recovery Key` (exact KDF/salt unspecified) | Yes (signup/recovery) | Not stored raw; stored as `recoveryHash` | In memory transiently | Rotates if recovery is reset (policy unspecified) |
| `recoveryHash` | Server | `bcrypt(recoverySecret)` | No | Yes | No | Updated on recovery reset; blocked during deletion grace |
| Wrapped root key material | Client generates; server stores | Ciphertext envelope(s) (AES‑256‑GCM in web; exact envelope format unspecified) | Yes | Yes | Received on login; used on unlock | Updated on recovery/rotation |
| HKDF-derived subkeys | Client | HKDF(Account Root Key, info labels) | No | No | In-memory only while unlocked | Recomputed each unlock; discarded on lock citeturn0search1 |
| Per-item random key | Client | CSPRNG random | No (sent wrapped/enveloped) | Stored wrapped | In memory transiently | Per-item; rekey policy unspecified |
| Vault item ciphertext | Client | AES‑256‑GCM(itemKey, plaintext fields, AAD?) | Yes | Yes | Yes (on read) | Until deletion; per-item updates change ciphertext citeturn0search6turn0search3 |
| Wrapped item key envelope | Client | Wrapped under derived wrapping key (format unspecified) | Yes | Yes | Yes | Until item deletion |
| `TOTP secret` | Client | Stored encrypted as a vault field | Ciphertext only | Yes (ciphertext) | Decrypted only when unlocked | Rotates when user updates vault item |
| Session cookie | Server | Cookie-based session identifier (format unspecified) | Yes | Yes (session records) | Browser cookie | Expiration/rotation unspecified |
| CSRF token/cookie | Server | CSRF protection; exact design unspecified | Yes | Possibly | Browser cookie/header value | Tied to session; expiry unspecified |
| Step-up state | Server | `totp`, `recovery_code`, `passkey` methods | Yes (during sensitive actions) | Yes (session state) | Client participates | Step-up window/timebox unspecified |
| Passkey credentials | Authenticator + Server | WebAuthn registration/assertion; public key material stored server-side | Yes | Yes (public credential data) | Stored in authenticator | Credential lifecycle per WebAuthn; deletion supported citeturn2search0 |
| `link_key` | Client | Legacy share key (format unspecified) | Yes (share creation/use) | Stored indirectly as part of share package state | Possibly retained by sharer; unspecified | Per-share; deprecation plan optional |
| `recipient_key` | Client / Recipient system | Preferred recipient-bound envelope | Yes | Stored in share envelope/ciphertext | Recipient decrypts locally | Per-share; long-lived until expiration/revoke |
| Share package ciphertext | Client | Client-side encrypted share payload | Yes | Yes | Recipient receives | Expires/max views/revocable |
| Encrypted emergency package | Client | Client-side encrypted emergency payload | Yes | Yes | Authorized party fetches | Released under wait window/approval; expiry unspecified |
| Access codes / recovery codes | Server stores | “Hashed” per classification model (exact KDF unspecified) | Yes (entered by user) | Yes (hashes) | User enters | Rotation and invalidation policy unspecified |
| Device assertion challenge | Server→Client | One-time signed assertion bound to method & path; replay rejected | Yes | Verification state may be logged | Executed client-side | One-time; anti-replay enforced |
| Alert webhook secret | Server | Operational secret for alert webhook signing/auth | No | Pending rollout | No | Requires KMS/secret storage + rotation |
| CSP/HSTS/security headers | Server/CDN config | HTTP response headers | Yes (delivered to UA) | N/A | Enforced by browser | Pending production enforcement; rollout required citeturn1search2turn3search0 |

## Trust boundaries and threat-model callouts at each step

This section ties each stage to attacker goals, mitigations, and residual risks, aligned to the implementation report’s threat model (“in scope” vs “out of scope/partially mitigated”) and to standards guidance where relevant.

### Signup
- **Attacker goals**: steal `Account Root Key`, `Account Secret Key`, or vault plaintext via server compromise; intercept raw master passphrase in transit.
- **Mitigations (implemented)**: client generates secrets; wrapping/encryption client-side; server stores wrapped ciphertext and verifiers; “backend does not possess raw master passphrase / raw account root key / raw vault plaintext.”
- **Residual risks**: full endpoint compromise during signup (malware, keylogging) is “out of scope or partially mitigated”; user disclosure of secrets remains a risk.

### Prelogin and login
- **Attacker goals**: credential stuffing; replay of secrets; session hijacking via stolen cookie; phishing.
- **Mitigations (implemented)**: Argon2id-derived `authSecret` with platform calibration reduces offline brute forcing cost. citeturn1search0turn1search5  
  MFA + step-up methods include passkey support; WebAuthn provides phishing-resistant authentication when implemented per spec verification. citeturn2search0turn1search1  
  Cookie session + CSRF protection reduces request forgery risk (exact CSRF construction unspecified).  
- **Residual risks**: stolen session cookies are a realistic in-scope threat; HSTS enforcement helps prevent downgrade/SSL-stripping attacks that can expose cookies on first contact, but HSTS is listed as pending enforcement in production. citeturn3search0  

### Unlock and normal use
- **Attacker goals**: decrypt vault data after database leak; tamper ciphertext; exploit XSS to read unlocked secrets.
- **Mitigations (implemented)**: client-side AES‑GCM encryption; HKDF domain separation; server stores ciphertext only; active vault key cleared from memory on lock. citeturn0search6turn0search1  
- **Residual risks**: “Browser storage theft through XSS” is in-scope; CSP enforcement is a key defense-in-depth control for reducing XSS exploitability, but CSP enforcement is listed as pending production closeout and must be deployed. OWASP recommends Report‑Only → enforce iterative rollout. citeturn1search2  
  GCM misuse (nonce reuse, short tags) can be catastrophic; NIST guidance emphasizes nonce uniqueness and tag length. citeturn0search6turn0search3  

### Sharing
- **Attacker goals**: malicious link-sharing abuse; replay share opens; steal share keys; bypass expiry/max-views/revoke.
- **Mitigations (implemented)**: expiry/max views/revoke, one-time open challenge, context binding, replay defense, owner notifications, and step-up for secure sharing paths.
- **Residual risks**: `link_key` legacy mode can increase exposure if link leaks; deprecating it is an optional hardening plan (CODE+MD if you want “recipient-only” claims).

### Emergency access
- **Attacker goals**: bypass wait window or approval; coerce release of ciphertext; exploit workflow to exfiltrate decrypted data.
- **Mitigations (implemented)**: approval/decline + wait window + sensitive fetch/update protections; ciphertext-only storage.
- **Residual risks**: workflow correctness and operational controls depend on environment (unspecified); incident-response readiness and secure alerting improve detection (alert webhook secret rollout pending).

### Recovery
- **Attacker goals**: use recovery as a decryption bypass or takeover.
- **Mitigations (implemented)**: recovery is “rewrap the same root key locally” (no plaintext bypass); server stores `bcrypt(recoverySecret)` not raw Recovery Key.
- **Residual risks**: user mishandling of Recovery Key; phishing; compromised endpoint.

### Master-key rotation
- **Attacker goals**: rotate key maliciously to lock out user; downgrade to weaker params.
- **Mitigations (implemented)**: step-up required; re-verification of auth secret; client rewrap; server stores only new wrapped material.
- **Residual risks**: step-up window semantics are unspecified and should be made explicit to bound attacker utility of stolen sessions.

### Account deletion
- **Attacker goals**: malicious deletion; abuse grace window; bypass blocks.
- **Mitigations (implemented)**: explicit confirmation phrase; scheduled deletion with grace window; device session revocation; login/recovery blocked during grace.
- **Residual risks**: correctness of deletion state machine and retention implementation (unspecified); needs robust audit and access controls.

## Code-level and deployment task briefs for claims alignment

This section gives the requested task briefs for items requiring code/deployment to match (or safely strengthen) whitepaper/system-flow claims. Each task includes: classification, brief, acceptance criteria, and effort estimate.

### Argon2id server-verifier migration

**Status label**: **[MD now / CODE+MD if stronger]**  
Current implementation stores verifier material as `bcrypt(authSecret)` and verifies with `bcrypt.compare(...)`. That is internally consistent with a derived-secret login. Migrating the server-side verifier to Argon2id is optional unless the whitepaper claims “Argon2id verifier storage.”

**Task brief**
Implement **dual-verifier support** and opportunistic rehash to Argon2id for server-side verifier storage.

**Steps**
- Add DB fields (exact schema names are examples; actual schema unspecified):
  - `verifier_algo` (enum: `bcrypt`, `argon2id`)
  - `verifier_encoded` (string/bytes)
  - `verifier_params_version`
  - `verifier_updated_at`
- Verification path:
  - If `verifier_algo=bcrypt`: verify via bcrypt compare.
  - If `verifier_algo=argon2id`: verify via Argon2id verification.
- Upgrade path:
  - On successful login with bcrypt verifier, compute Argon2id over `authSecret` with chosen server parameters and store `argon2id` verifier; update `verifier_algo`.
- Parameter guidance:
  - Use RFC 9106 implementer guidance and tune parameters to avoid DoS. citeturn1search0turn1search5  

**Acceptance criteria**
- Existing accounts can log in without password resets (backward compatible).
- New accounts use the configured target verifier algorithm.
- Opportunistic upgrade increases Argon2id coverage over time without user action.
- Load testing confirms no unacceptable latency or resource exhaustion under expected authentication traffic.

**Effort**: **Medium** (auth code + DB migration + operational tuning)

### Deprecating `link_key` sharing

**Status label**: **[MD now / CODE+MD if stronger]**  
Current system supports both `link_key` and `recipient_key`. Whitepaper can document this accurately today. To claim “recipient-only sharing,” you must migrate and remove `link_key`.

**Task brief**
Deprecate the legacy `link_key` mode with a staged migration and enforce modern `recipient_key` envelopes.

**Migration plan**
- Phase 1 (soft disable): stop allowing creation of new `link_key` shares behind a feature flag; allow reading existing `link_key` shares.
- Phase 2 (conversion UX): provide tooling to recreate legacy shares in `recipient_key` mode; notify owners.
- Phase 3 (legacy containment): require short expiries/max-views for remaining legacy shares; strengthen replay/open protections.
- Phase 4 (removal): remove `link_key` endpoints and delete supporting code paths once usage is near-zero.

**Acceptance criteria**
- No data loss of existing shares during migration window.
- Telemetry shows `link_key` share creation rate = 0 after Phase 1 enablement.
- After Phase 4, server rejects any `link_key` share operations and all sharing proceeds via `recipient_key`.

**Effort**: **Large** (product migration + backward compatibility + telemetry + cleanup)

### CSP and HSTS rollout

**Status label**: **[CODE+MD]**  
CSP/HSTS/security header enforcement is explicitly listed as pending production closeout, so MD-only claims like “CSP enforced in production” would be misleading until deployed.

**Task brief**
Deploy CSP and HSTS as enforceable production headers with safe rollout and verification.

**CSP rollout steps (OWASP-recommended approach)**
- Start with `Content-Security-Policy-Report-Only` and collect violation reports, then move to enforced CSP once policies are stable. citeturn1search2  
- Reduce dependence on inline scripts or adopt nonce/hash-based strict CSP patterns.

**HSTS rollout steps**
- Deploy `Strict-Transport-Security` per RFC 6797 after ensuring HTTPS-only access across the intended domain scope. citeturn3search0  

**Acceptance criteria**
- CSP Report-Only shows manageable violation baseline; enforced CSP blocks injected scripts while preserving legitimate functionality.
- HSTS header is present on all HTTPS responses for intended hosts; no mixed-content regressions.
- Verified via automated header tests in CI/CD (CI/CD specifics unspecified) and external scanning.

**Effort**: **Medium** (iterative CSP tuning + deployment config + verification)

### Security alert webhook secret rollout

**Status label**: **[CODE+MD]**  
This is a named production closeout item; MD-only would be misleading until deployed.

**Task brief**
Introduce an authenticated alert webhook using a securely stored secret, signed payloads, and rotation.

**Proposed implementation**
- Store secret in **KMS/secrets manager** (product unspecified).
- Add HMAC signing of alert payloads (algorithm selection unspecified; typical is HMAC-SHA256).
- Add receiver-side verification and rejection on invalid signature/timestamp.
- Implement secret rotation and key-version tagging for signature verification.

**Acceptance criteria**
- All alert deliveries include a verifiable signature.
- Receiver rejects unsigned/incorrectly signed payloads.
- Rotation can occur without downtime (supports overlap of old/new secrets).
- Audit logs capture secret rotation events (logging store unspecified).

**Effort**: **Small–Medium** (depends on KMS integration complexity)

### Program items that cannot be “coded into existence”
**Status label**: **[CODE+MD] (program + docs)**  
If the whitepaper implies “external audit” or “bug bounty” as completed when they are not, MD-only is misleading. These items require real-world execution (vendor engagement, scope definition, disclosure process) before being claimed.

## Key flow diagrams

These diagrams are simplified flowcharts of the major flows. They use the artifact names from the implementation report and mark unknown details as **unspecified**.

```mermaid
flowchart TD
  A[Signup start] --> B[Client generates Recovery Key]
  B --> C[Client generates Account Secret Key]
  C --> D[Client generates Account Root Key]
  D --> E[Client derives authSecret via Argon2id]
  E --> F[Client derives recoverySecret via KDF]
  F --> G[Client wraps Account Root Key into wrapped key material (AES-256-GCM)]
  G --> H[Server stores encrypted email, passwordHash, recoveryHash, wrapped key material]
  H --> I[Client stores Account Secret Key in session-bound registry]
  I --> J[Client shows downloadable recovery kit]
  J --> K[Post-signup explicit lock]
```

```mermaid
flowchart TD
  A[Login start] --> B[Client -> /api/auth/prelogin: email]
  B --> C[Server -> Client: authSalt, kdfAlgorithm, Argon profile]
  C --> D[Client derives authSecret locally via Argon2id]
  D --> E[Client -> Server: email + authSecret]
  E --> F[Server verifies bcrypt.compare(authSecret, passwordHash)]
  F --> G{MFA required?}
  G -->|Yes| H[Step-up: totp/recovery_code/passkey]
  G -->|No| I[Issue session cookies + CSRF protection]
  H --> I
  I --> J[Server returns wrapped key material]
  J --> K[Client derives unlock key via Argon2id (heavier unlock profile)]
  K --> L[Client unwraps Account Root Key locally]
  L --> M[Client derives HKDF subkeys; vault unlocked]
```

```mermaid
flowchart TD
  A[Recovery start] --> B[User provides email + Recovery Key]
  B --> C[Client derives recoverySecret locally]
  C --> D[Client -> Server: email + recoverySecret]
  D --> E[Server verifies recoveryHash]
  E --> F[Server issues short-lived recovery reset challenge (unspecified)]
  F --> G[Client unwraps same Account Root Key locally]
  G --> H[Client rewraps same root key under new master passphrase]
  H --> I[Client -> Server: updated wrapped key material]
  I --> J[Server stores updated wrapped material]
```

```mermaid
flowchart TD
  A[Share start] --> B{Mode}
  B -->|recipient_key| C[Client encrypts share package for recipient envelope]
  B -->|link_key| D[Client encrypts share package under link_key]
  C --> E[Client -> Server: share ciphertext + policy metadata]
  D --> E
  E --> F[Server stores ciphertext + expiry/maxViews/revoke/accessCodeHash]
  F --> G[Server enforces one-time open + context binding + replay defense]
  G --> H[Recipient decrypts locally]
```

```mermaid
flowchart TD
  A[Emergency access request] --> B[Server records request and starts wait window]
  B --> C[Owner approves/declines]
  C -->|Decline| D[End]
  C -->|Approve| E[Optional encrypted package exists as ciphertext]
  E --> F[After wait window: server allows ciphertext fetch]
  F --> G[Authorized party decrypts locally; server cannot read plaintext]
```

```mermaid
flowchart TD
  A[Delete account] --> B[User types DELETE MY ACCOUNT]
  B --> C[Server schedules deletion (7-day grace)]
  C --> D[Server revokes device sessions]
  D --> E[Login blocked during grace window]
  D --> F[Recovery blocked during grace window]
  C --> G{Cancel?}
  G -->|Yes| H[Cancel deletion (policy unspecified)]
  G -->|No| I[Finalize deletion (retention unspecified)]
```

## One-page immediate action checklist

Top eight items prioritized for maximal security impact and for closing the explicitly stated production closeout gaps. Effort is rough sizing that depends on your unspecified environment.

| Priority | Item | Label | Effort | Risk impact | Why it matters |
|---|---|---|---|---|---|
| 1 | Deploy CSP using Report‑Only → enforce | CODE+MD | Medium | High | Reduces XSS exploitability; OWASP recommends phased CSP delivery. citeturn1search2 |
| 2 | Deploy HSTS per RFC 6797 | CODE+MD | Small–Medium | High | Reduces downgrade/SSL-stripping risks; improves cookie security posture. citeturn3search0 |
| 3 | Deploy security header baseline (with CSP frame-ancestors) | CODE+MD | Small | Medium–High | Defense-in-depth against clickjacking, content sniffing, referrer leakage. citeturn1search2 |
| 4 | Roll out alert webhook secret + signing + rotation | CODE+MD | Small–Medium | Medium | Prevents spoofed alerts; strengthens incident response integrity. |
| 5 | Document exact step-up timing/window and enforce consistently | MD (then CODE if missing) | Small | Medium | Limits attacker’s ability to reuse a stolen session for sensitive actions. |
| 6 | Start `link_key` deprecation (stop new creation) | MD now / CODE+MD if stronger | Medium | Medium | Reduces link-leak attack surface; simplifies threat model over time. |
| 7 | Decide on server verifier upgrade (bcrypt → Argon2id) with capacity plan | MD now / CODE+MD if stronger | Medium | Low–Medium | Aligns with Argon2 guidance but may raise server cost; requires careful tuning. citeturn1search0turn1search5 |
| 8 | Establish external audit / disclosure / bounty status in docs (no overclaims) | Program+MD | Medium | High (trust) | Security trust depends on truthful assurance posture; MD-only is misleading if not done. |

## Unspecified environment details and assumptions

- Backend stack: **unspecified**
- Hosting/CDN/WAF: **unspecified**
- KMS/secrets manager: **unspecified**
- CI/CD: **unspecified**
- Endpoint names beyond `/api/auth/prelogin`: **unspecified**
- Cookie names and session TTL/rotation: **unspecified**
- DB schema/indices: **unspecified**
- Exact crypto envelope formats (nonce sizes, AAD policies): **unspecified**

These unknowns are treated as deliberate omissions to avoid inventing details that would mislead engineering/security review.

## Recommended next steps

1) **Promote this system-flow narrative into a dedicated “Technical Appendix: Implemented System Flow”** under the whitepaper, keeping every unspecified field labeled until verified directly from code (endpoints, payload schema, cookie policy, DB field names).  
2) **Close the two explicit production closeout items first** (CSP/HSTS/security headers enforcement and alert webhook secret rollout), then update the whitepaper text from “pending” to “enforced,” with a verification note and rollout date. citeturn1search2turn3search0  
3) Decide whether you want to pursue **optional stronger claims**:
   - “recipient-only sharing” (requires `link_key` deprecation and removal)
   - “Argon2id server verifier storage” (requires dual-verify migration and capacity controls) citeturn1search0turn1search5  
4) If passkeys are a core differentiator, add a short verification appendix: what the server validates for WebAuthn challenges/assertions consistent with W3C WebAuthn Level 2 verification algorithms (without claiming checks you haven’t verified from code). citeturn2search0turn1search1