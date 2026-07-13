# ZeroKey Flow Implementation Report (Implemented)

Date: 2026-03-19
Baseline: `docs/security/deep-research-report.md`
Verification mode: code-backed review + automated checks

## Scope

This report lists what is already implemented in code and verified during this audit.

## Evidence Snapshot

- Backend test suite: `backend npm.cmd test` -> PASS
- Frontend build: `frontend npm.cmd run build` -> PASS
- Frontend header template verification: `frontend npm.cmd run verify:security-headers` -> PASS

## Implemented Flows

### 1) Signup flow (implemented)

- Argon2 calibration endpoint exists: `backend/routes/auth.js` (`/argon2/calibrate`)
- Client creates vault bootstrap locally, derives auth/recovery secrets:
  - `frontend/src/lib/vaultCrypto.ts`
  - `frontend/src/pages/SignupPage.tsx`
- Register accepts derived secret + wrapped material, stores verifier hashes + wrapped key material:
  - `backend/routes/auth.js` (`/register`)
- Post-register login + local unlock + explicit lock are implemented:
  - `frontend/src/pages/SignupPage.tsx`

### 2) Prelogin and login flow (implemented)

- Prelogin endpoint returns salt + KDF profile:
  - `backend/routes/auth.js` (`/prelogin`)
- Client derives `authSecret` locally and sends derived value:
  - `frontend/src/pages/LoginPage.tsx`
- Backend rejects legacy raw-password fields and verifies derived secret:
  - `backend/routes/auth.js` (`/login`, `legacyPassword`/`rawPassword` rejection)
- 2FA login challenge + verify implemented:
  - `backend/routes/auth.js` (`/login/2fa-verify`)
  - `frontend/src/pages/LoginTwoFactorPage.tsx`

### 3) Session + CSRF protections (implemented)

- Secure session cookies + CSRF cookie set in session creation:
  - `backend/lib/session.js`
- Double-submit + session-bound CSRF validation:
  - `backend/middleware/csrf.js`
- Session/device binding checks in auth middleware:
  - `backend/middleware/auth.js`

### 4) Vault unlock and key hierarchy (implemented)

- Client-side master unwrap and vault unlock:
  - `frontend/src/lib/vaultCrypto.ts`
  - `frontend/src/contexts/VaultKeyContext.tsx`
- HKDF domain-separated subkeys implemented:
  - `frontend/src/lib/vaultCrypto.ts` (`HKDF_INFO_LABELS`)
- Lock/unlock lifecycle implemented in context:
  - `frontend/src/contexts/VaultKeyContext.tsx`

### 5) Normal vault read/write encryption path (implemented)

- Client encrypt/decrypt with AES-GCM:
  - `frontend/src/lib/vaultCrypto.ts`
- Per-item random key + wrapped item envelope:
  - `frontend/src/lib/vaultCrypto.ts` (`createVaultItemCryptoContext`, `unwrapVaultItemKeyFromEnvelope`)
- Backend stores encrypted fields + wrapped item key envelope:
  - `backend/routes/vault.js`

### 6) Sharing flow (implemented)

- Share creation/list/revoke endpoints:
  - `backend/routes/share.js`
- Public open challenge + consume + anti-replay handling:
  - `backend/routes/share.js` (`/public/:token/open/challenge`, `/public/:token/open`)
- Access-code hashing/verification and migration handling:
  - `backend/routes/share.js`
- Recipient-envelope crypto on client:
  - `frontend/src/lib/shareCrypto.ts`
- Share UI and public open/decrypt UI:
  - `frontend/src/pages/dashboard/SecretSharing.tsx`
  - `frontend/src/pages/SharedSecretView.tsx`

### 7) Emergency access flow (implemented)

- Request/approve/decline/revoke lifecycle:
  - `backend/routes/emergency-access.js`
- Wait-window gating and eligibility checks:
  - `backend/routes/emergency-access.js`
- Encrypted emergency package upsert/fetch:
  - `backend/routes/emergency-access.js`
  - `frontend/src/lib/emergencyPackageCrypto.ts`
  - `frontend/src/pages/dashboard/EmergencyAccess.tsx`

### 8) Recovery flow (implemented)

- Recovery unlock + short-lived reset challenge:
  - `backend/routes/auth.js` (`/recovery/unlock`)
- Recovery reset updates auth verifier + wrapped master envelope:
  - `backend/routes/auth.js` (`/recovery/reset`)
- Client-side recovery payload generation/rewrap:
  - `frontend/src/lib/vaultCrypto.ts` (`createRecoveryResetPayload`)
  - `frontend/src/pages/LoginPage.tsx`

### 9) Master-key rotation flow (implemented)

- Backend rotation endpoint with step-up requirement:
  - `backend/routes/auth.js` (`/master-key/rotate`, `requireStepUp('rotate_master_key')`)
- Client derives old/new auth secrets and sends new wrapped master envelope:
  - `frontend/src/pages/dashboard/SettingsPage.tsx`
  - `frontend/src/lib/vaultCrypto.ts` (`createMasterRotationPayload`)

### 10) Account deletion flow (implemented)

- Confirmation phrase enforced (`DELETE MY ACCOUNT`), 7-day wait window:
  - `backend/lib/accountDeletion.js`
  - `backend/routes/preferences.js` (`/account-deletion/request`)
- Login and recovery blocked during pending deletion:
  - `backend/routes/auth.js`
- Cancel deletion with recovery credential:
  - `backend/routes/auth.js` (`/account-deletion/cancel`)

### 11) Step-up and passkeys (implemented)

- Step-up challenge/verify:
  - `backend/routes/auth.js` (`/step-up/challenge`, `/step-up/verify`)
  - `frontend/src/lib/stepUpApi.ts`
- Passkey login and passkey assertion verification:
  - `backend/routes/auth.js` (`/passkeys/login/options`, `/passkeys/login/verify`, `/passkeys/assertion/verify`)
  - `frontend/src/lib/passkeysApi.ts`

### 12) Device assertion challenge + signature checks (implemented)

- Signed challenge flow for sensitive device actions:
  - `backend/routes/devices.js` (`/assertion/challenge`, signed assertion middleware)

### 13) Security alert signed delivery (implemented in sender)

- Security alert config validates webhook URL + secret strength + key-id format:
  - `backend/lib/securityAlertConfig.js`
- Alert emission now includes signed headers (`timestamp`, `signature`, optional `key-id`):
  - `backend/lib/activityLogger.js`
  - `backend/lib/securityAlertSigning.js`
- Env verification smoke command now supports signed delivery checks and secret/key-id overrides:
  - `backend/scripts/verify-security-alert-env.js`
  - `scripts/security-prod-closeout.ps1`

### 14) Auth/recovery verifier storage now Argon2id-first (implemented)

- New auth/recovery verifier hashing now writes Argon2id-scoped hashes:
  - `backend/lib/secretHash.js`
- Legacy bcrypt verifier rows remain readable for compatibility and are upgraded on successful auth/recovery verification:
  - `backend/routes/auth.js`
  - `backend/tests/secret-hash-check.js`

### 15) Legacy `link_key` sharing flow removed from active product path (implemented)

- Share creation is recipient-key only; legacy `link_key` requests are rejected:
  - `backend/routes/share.js`
- Public open path blocks legacy `link_key` links with explicit unsupported response:
  - `backend/routes/share.js`
- Frontend sharing/opening flow is recipient-key only (no `#k` path):
  - `frontend/src/lib/shareApi.ts`
  - `frontend/src/lib/shareCrypto.ts`
  - `frontend/src/pages/dashboard/SecretSharing.tsx`
  - `frontend/src/pages/SharedSecretView.tsx`

### 16) Receiver-side webhook signature verification helper (implemented)

- Receiver helper validates:
  - `x-zerokey-alert-timestamp`
  - `x-zerokey-alert-signature` (`v1=<hex>`)
  - optional `x-zerokey-alert-key-id`
  - signature mismatch, timestamp skew, and replay checks
- In-memory replay guard utility is available for endpoint integration:
  - `backend/lib/securityAlertReceiver.js`
- Automated verification test covers valid + invalid + replay cases:
  - `backend/tests/security-alert-receiver-check.js`

## Conclusion

All major product flows from the deep research baseline are present in code and validated by passing backend tests. Remaining gaps are primarily live production rollout evidence and external trust-program proof (documented in the missing report).
