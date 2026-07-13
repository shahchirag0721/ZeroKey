# ZeroKey Security Whitepaper (Technical, Code-Verified)

Version: v2.0  
Date: 2026-03-22  
Audience: Security engineers, auditors, architecture reviewers, technical partners

## 1. Purpose and Scope

This document describes ZeroKey security architecture as implemented and verified in the repository, with explicit separation between:

- implemented controls
- operational controls pending production rollout

This is not a marketing-only narrative. It is a technical reference aligned to code-backed flow reports.

Primary evidence basis:

- `docs/security/CURRENT_SYSTEM_DETAILED_REPORT.md`
- `docs/security/FLOW_COMBINED_STATUS_REPORT_2026-03-19.md`
- `docs/security/CRYPTO_SPEC_V2.md`
- `docs/security/SYSTEM_FLOW.md`
- `docs/security/THREAT_MODEL.md`

## 2. Executive Security Position

ZeroKey is built around a client-side vault protection model:

- vault plaintext is encrypted/decrypted on client path
- backend handles storage, policy, orchestration, and session control
- backend is not intended to require raw vault plaintext for normal operation

Security posture is strong at code level for auth/session/device/step-up/share/recovery/deletion flows. Remaining open items are production evidence and external receiver integration, not core implementation gaps.

## 3. Security Objectives

1. Prevent server-side plaintext vault exposure during normal operation.
2. Enforce hardened authentication and session boundaries.
3. Protect high-risk operations with step-up and device-bound controls.
4. Keep sharing and emergency continuity flows cryptographically constrained.
5. Preserve recoverability without creating server-side plaintext bypasses.
6. Support auditable security operations and production hardening evidence.

## 4. Trust Boundary and Runtime Topology

### 4.1 Component Responsibilities

- Frontend (browser/app surface):
  - client-side derivation
  - vault decrypt/encrypt
  - share/emergency package crypto
  - unlock state handling
- Backend (API + policy layer):
  - auth orchestration
  - session, CSRF, and device guardrails
  - step-up enforcement for sensitive routes
  - ciphertext and metadata persistence
  - alerts and activity event pipeline
- Database:
  - wrapped keys
  - encrypted records
  - verifier material and policy metadata

### 4.2 Current API Surface (Active Namespaces)

- `/api/auth`
- `/api/vault`
- `/api/share`
- `/api/emergency-access`
- `/api/devices`
- `/api/activity`
- `/api/preferences`
- `/api/notifications`
- `/api/breach`
- `/api/pwned`

## 5. Cryptographic Construction

### 5.1 Primitive Selection

- KDF: Argon2id
- AEAD: AES-256-GCM
- Subkey derivation: HKDF-SHA256
- Nonces/randomness: CSPRNG

### 5.2 Key Model (Current Architecture)

1. User passphrase (+ account key where profile requires)
2. Argon2id-derived auth/unlock material
3. Wrapped account root key
4. HKDF domain-separated subkeys
5. Per-item encryption keys and envelopes

### 5.3 Verifier and Secret Hashing

- Auth and recovery verifier flow is Argon2id-first in current implementation.
- Compatibility layer can verify legacy bcrypt rows and upgrades on successful path.
- Human-entered secrets (for example share access code path) are stored in hashed form, not plaintext.

### 5.4 Share and Emergency Envelope Security

- Sharing uses recipient-first cryptographic envelope model in current path.
- Public-open path is challenge-gated with anti-replay checks.
- Emergency package design is ciphertext-first; backend orchestrates release policy (approval + wait window) rather than decrypting package plaintext.

## 6. End-to-End Security Flows

### 6.1 Signup

- Client calibrates/loads KDF profile.
- Client derives auth/recovery materials and prepares wrapped key material.
- Backend stores encrypted email, lookup hash, verifier hashes, and envelope records.
- Backend does not store raw passphrase, raw recovery key, or raw root key.

### 6.2 Login and Session Issuance

- Client requests prelogin context (salt/profile/policy flags).
- Client derives secret locally and submits derived auth material.
- Backend applies rate limits, lock checks, legacy-field rejection, verifier checks, optional MFA branch, and cookie session issuance.

### 6.3 Vault Unlock and Daily Vault Operations

- Vault unlock is explicit and client-side.
- Per-item encryption path uses item key envelope structure.
- Lock clears in-memory unlock context so login state and vault-readability remain separate concerns.

### 6.4 Sharing

- Sensitive share operations are step-up protected.
- Share open requires challenge consume + contextual checks.
- Replay and misuse protections are integrated in share open path.

### 6.5 Emergency Access

- Requests have state, approval controls, and wait windows.
- Package fetch/release remains policy-gated.
- Sensitive emergency actions are guarded by stronger verification requirements.

### 6.6 Recovery and Master-Key Rotation

- Recovery unlock/reset is challenge-based.
- Master-key rotation is step-up protected.
- KDF profile upgrade path rejects weaker downgrade attempts.

### 6.7 Account Deletion

- Exact confirmation phrase required.
- Scheduled deletion window and protective account-state restrictions are enforced.
- Cancel deletion requires recovery-aligned verification path.

## 7. Session, CSRF, Step-Up, and Device Controls

### 7.1 Session and CSRF

- Cookie session model with secure flags.
- CSRF double-submit style enforcement on mutating actions.
- Session/device binding checks are active on protected paths.

### 7.2 Step-Up for High-Risk Operations

Step-up controls are used for sensitive operations, including:

- MFA disable and key-sensitive account changes
- sharing/emergency high-risk actions
- master-key rotation
- sensitive device trust/revoke actions

### 7.3 Device Assertion Security

- Server issues device assertion challenge.
- Mutating device actions require signed assertion context.
- Replay rejection is part of sensitive device-action defense model.

## 8. Data Handling Classification

### 8.1 Encrypted Data

- vault secrets and protected payload fields
- share payload package data
- emergency package payload data

### 8.2 Hashed Data

- auth and recovery verifier material
- access/recovery code classes where applicable

### 8.3 Operational Metadata (Non-Secret)

- IDs, timestamps, status flags, counters, and policy state fields

## 9. Validation and Test Evidence Snapshot

Recent verification reports show:

- backend test suite passing for core hardening paths
- frontend build passing
- security header template verification passing
- production alert env validation failing when production webhook vars are intentionally missing

See:

- `docs/security/CURRENT_SYSTEM_DETAILED_REPORT.md`
- `docs/security/PRODUCTION_SECURITY_CLOSEOUT_REPORT_2026-03-19.md`

## 10. Control Status Matrix (Code vs Production)

Implemented in code:

- Argon2id-first auth/recovery verifier handling with compatibility migration
- legacy raw-password field rejection in login paths
- recipient-first share model and challenge-gated public open
- device assertion replay defenses for sensitive actions
- step-up enforcement across high-risk operations
- account deletion guardrails and deletion-pending restrictions
- security alert signed sender support

Pending for full production closure:

1. Live public domain security-header evidence on final production domain.
2. Production env setup for:
   - `SECURITY_ALERT_WEBHOOK_URL`
   - `SECURITY_ALERT_WEBHOOK_SECRET`
3. Receiver-side webhook signature verification in destination service deployment (helper exists in this repo; downstream rollout must be completed).

## 11. Threat Coverage Summary

Designed to reduce impact from:

- database compromise
- credential stuffing and brute force paths
- CSRF and session misuse
- replay on share/device-sensitive operations
- accidental bypass of deletion or recovery policies

Residual risk still exists for:

- fully compromised endpoint while vault is unlocked
- malware/keylogging on trusted user device
- user-side weak passphrase or social engineering

## 12. Production Readiness Checklist (Technical)

Before claiming full security closeout:

1. Deploy final production domain and enforce HTTPS-only surface.
2. Capture and archive live header evidence from public domain.
3. Configure production webhook URL and long random signing secret.
4. Validate receiver signature/timestamp verification end-to-end.
5. Re-run closeout scripts and update dated evidence artifacts.
6. Keep docs and trust-center statements aligned with current evidence date.

## 13. Document Governance

- Update this whitepaper when security-sensitive flow behavior changes.
- Include new version/date and linked evidence artifacts for each update.
- Keep claims constrained to implemented and validated behavior only.

## 14. Related Technical References

- `docs/security/SECURITY_WHITEPAPER.md`
- `docs/security/CRYPTO_SPEC_V2.md`
- `docs/security/SYSTEM_FLOW.md`
- `docs/security/THREAT_MODEL.md`
- `docs/security/CURRENT_SYSTEM_DETAILED_REPORT.md`
- `docs/security/FLOW_COMBINED_STATUS_REPORT_2026-03-19.md`
