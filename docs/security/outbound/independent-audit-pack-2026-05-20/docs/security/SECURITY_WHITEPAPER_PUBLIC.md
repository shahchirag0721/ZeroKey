# ZeroKey Public Security Whitepaper

Version: 2026-05-19  
Audience: Users, security reviewers, partners  
Scope: Personal Vault security model (public explanation)

## 1) What Backend Stores
ZeroKey backend stores account, policy, and encrypted vault records needed to run the service.

Stored data classes:

- Encrypted vault fields: `siteEncrypted`, `usernameEncrypted`, `passwordEncrypted`, `urlEncrypted`, `notesEncrypted`, `totpSecretEncrypted`
- Encryption envelopes and nonces: wrapped root key material, wrapped per-item key material, field nonces
- Auth and recovery verifier material: server-side verifier hashes for derived auth/recovery secrets
- Encrypted or protected identity data: encrypted email plus lookup hash
- Session/device/security operations data: session rows, CSRF/session metadata, device trust state, activity events, notification events
- Operational metadata: IDs, timestamps, item type, favorite flag, deletion state, and policy state

The backend is intentionally responsible for orchestration, storage, policy, and audit trails, not client vault plaintext processing.

## 2) What Backend Cannot See
Under normal product flow, backend cannot directly see:

- Raw master passphrase
- Raw account secret key
- Raw vault root key
- Decrypted vault secret values (passwords, notes, TOTP secrets, card/identity secret fields)
- Raw quick-unlock PIN payload (local/session context only)

In short: backend stores ciphertext + wrapped keys + service metadata, not user vault plaintext.

## 3) How Vault Unlock Works
High-level unlock sequence:

1. Client requests prelogin parameters (salt/profile/policy context).
2. Client derives unlock/auth material locally.
3. Client authenticates with derived auth material.
4. Backend returns wrapped vault root material after auth/session checks.
5. Client unwraps root key locally.
6. Client decrypts vault items locally (including per-item envelope paths).
7. On lock, in-memory vault key material is cleared from runtime state.

Important boundary: login state and vault-unlocked state are separate. A logged-in session does not mean vault plaintext is automatically exposed.

## 4) What Happens If Database Leaks
Expected impact in a database leak scenario:

- Attacker can obtain ciphertext, wrapped keys, nonces, and metadata
- Attacker cannot directly read vault plaintext from DB rows
- Attack surface becomes offline cryptanalysis and account-targeting via metadata, not instant plaintext readout

Security consequence:

- Vault secrecy still depends on user secret strength and key-derivation hardness
- Metadata privacy still matters and is treated as a separate hardening track

## 5) What Happens If Device Is Compromised
If a user device/browser is compromised, risk is much higher than a server-only compromise.

Possible outcomes:

- If vault is unlocked, attacker malware can potentially access visible decrypted content
- If attacker controls browser/session, they may capture user actions (copy/reveal/export attempts)
- Screen capture/keylogging malware can bypass many server-side protections

What still helps:

- Auto-lock and lock-time memory cleanup
- Step-up for high-risk operations
- Session/device controls and activity visibility

But a fully compromised endpoint remains a critical risk in every password manager model.

## 6) What Metadata Is Encrypted
Encrypted or protected metadata currently includes:

- User email ciphertext (plus separate lookup hash for account lookup)
- Folder values when stored as encrypted envelope (`zkf2`) or protected at-rest fallback
- Secret-bearing payloads in sharing/emergency package workflows

Also, security logging sanitizes/redacts sensitive metadata keys before persistence.

## 7) What Metadata Is Not Encrypted
Some metadata is intentionally not encrypted because service operation needs it:

- Record IDs, user linkage IDs, timestamps
- Item type (`login`, `card`, `identity`, `note`, `sshkey`)
- Favorite flag, deletion markers, lifecycle state fields
- Policy/audit status and event classification data
- Nonces and key-version fields (not plaintext secrets, but cryptographic metadata)

This is normal for service operation, but metadata minimization remains an ongoing privacy hardening priority.

## 8) Security Reality Summary
ZeroKey is designed so backend compromise does not automatically expose vault plaintext.  
The strongest remaining practical risk class is endpoint compromise while unlocked.  
Production trust maturity is achieved by combining crypto design, strict runtime controls, external audit, and continuous security validation.
