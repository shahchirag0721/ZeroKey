# ZeroKey Current System Detailed Report (Code-Backed)

Date: 2026-03-19
Generated From: direct code inspection + runtime verification
Audience: engineering, security, closeout tracking

## 1. Scope and Method

This report is rebuilt from current code behavior (backend + frontend + scripts), not from prior narrative docs.

Reviewed areas:

- Backend runtime entry and middleware chain (`backend/server.js`, `backend/middleware/*`)
- Core auth, vault, sharing, emergency, device, breach, notifications routes (`backend/routes/*`)
- Hashing, session, alerting, deletion, notification libs (`backend/lib/*`)
- Frontend auth/unlock/crypto/share/emergency/device assertion flows (`frontend/src/*`)
- Security closeout scripts (`frontend/scripts/*`, `backend/scripts/*`, `scripts/security-prod-closeout.ps1`)

Executed validation commands on 2026-03-19:

- `backend npm.cmd test` -> PASS
- `frontend npm.cmd run build` -> PASS (outside sandbox due local `spawn EPERM`)
- `frontend npm.cmd run verify:security-headers` -> PASS
- `backend npm.cmd run verify:security-alert-env -- --production` -> FAIL (missing production webhook env)

## 2. System-Level Runtime Architecture

### 2.1 Runtime Topology

- Frontend (Vite/React) performs key derivation, vault decrypt/encrypt, share/emergency payload crypto.
- Backend (Express + Prisma) stores wrapped/encrypted material, enforces session/CSRF/step-up/device controls, and serves API.
- Database schema is centered on `User`, `UserKdfMaterial`, `UserKeyEnvelope`, `VaultPassword`, `VaultItemKeyEnvelope`, `UserSession`, `SecretShareLink`, `EmergencyAccessRequest`.

### 2.2 Active API Namespaces

Mounted API groups:

- `/api/auth`
- `/api/vault`
- `/api/breach`
- `/api/pwned`
- `/api/activity`
- `/api/devices`
- `/api/preferences`
- `/api/share`
- `/api/emergency-access`
- `/api/notifications`

### 2.3 Request Security Envelope

- CORS is allowlist-based via `APP_ORIGINS`; production rejects wildcard and non-HTTPS origins.
- Security headers middleware sets CSP, COOP, CORP, XFO, XCTO, Referrer-Policy, Permissions-Policy, and conditional HSTS on HTTPS.
- CSRF uses cookie + `X-CSRF-Token` double-submit with server-side session hash validation.
- Session auth is cookie-based (`zk_sid`) and device-bound (`X-Device-Id` must match session device).

## 3. Current Core Flows (How System Is Actually Running)

### 3.1 Signup + Vault Bootstrap

- Frontend calibrates Argon profile via `/api/auth/argon2/calibrate`.
- Frontend generates Recovery Key + Account Secret Key.
- Frontend creates local vault bootstrap (`kdfSalt`, wrapped vault key by master and by recovery).
- Frontend derives:
  - `authSecret` from master passphrase (+ account key when required)
  - `recoverySecret` from recovery key + normalized email
- Backend `/api/auth/register` stores:
  - encrypted email + lookup hash
  - auth/recovery verifier hashes
  - KDF material + key envelope records

### 3.2 Login + Session Creation

- Frontend calls `/api/auth/prelogin` for salt/profile and account-key requirement.
- Frontend sends derived `authSecret` (field name `password`) to `/api/auth/login`.
- Backend login path includes rate limiting, legacy-field rejection, device-key registration checks, deletion-lock checks, verifier validation, optional 2FA challenge, and session cookie issuance.

### 3.3 Vault Unlock + Vault Operations

- Vault plaintext unlock is client-side only.
- Root/vault key unwrap happens in browser using stored KDF profile + master path.
- Each vault item is AES-GCM encrypted client-side with per-item wrapped key envelope (`VaultItemKeyEnvelope`).
- Lock clears in-memory key state and item-key cache; quick unlock payload is optional and local only.

### 3.4 Sharing

- Share creation route (`/api/share`) is step-up protected (`share_plaintext_reveal`).
- Share mode is recipient-key only (ECDH envelope + sealed share key metadata).
- Public open is challenge-gated:
  - `/public/:token/open/challenge`
  - `/public/:token/open` with one-time challenge consume, IP/UA binding, view-count increment, optional access code verify.
- Access code hashing supports Argon2 and migrates old non-Argon2 hash rows when used.

### 3.5 Emergency Access

- Owner creates request with grantee email + wait window.
- Optional emergency package is encrypted client-side and uploaded as ciphertext + nonce + key metadata.
- Package update/fetch and approval are step-up protected (`emergency_approve`).
- Grantee fetch is blocked until both conditions are true:
  - approved
  - wait window elapsed

### 3.6 Recovery + Master Rotation + KDF Upgrade

- Recovery is two-step:
  - `/api/auth/recovery/unlock` verifies recovery secret and returns reset challenge + KDF material.
  - `/api/auth/recovery/reset` consumes challenge and updates verifier + wrapped master path.
- Master key rotation (`/api/auth/master-key/rotate`) is step-up protected.
- KDF profile upgrade (`/api/auth/kdf/profile/upgrade`) rewraps with stronger profile and rejects weaker profile requests.

### 3.7 Device Security and Sensitive Device Actions

- Session requires matching device binding.
- Sensitive device routes require signed device assertions:
  - challenge from `/api/devices/assertion/challenge`
  - signature headers validated server-side for `/api/devices/*` mutating actions.

### 3.8 Account Deletion

- Request requires exact text: `DELETE MY ACCOUNT`.
- Deletion is scheduled with 7-day wait window.
- Scheduling revokes device rows and pending login 2FA challenges.
- Pending deletion state blocks login, passkey login, recovery unlock/reset, and protected session access.
- Cancel deletion requires email + recovery secret (`/api/auth/account-deletion/cancel`).

### 3.9 Security Signals + Notifications + Breach Layer

- Activity events are sanitized/redacted before storage.
- Notification preferences are category-based and enforced on notification creation.
- Breach monitor supports monitored emails, scans, incident lifecycle, and summary stats.
- Pwned password checks use HIBP k-anon range model with caching + public rate limiting.

## 4. Latest Changed (Current Snapshot)

These are currently visible major changed behaviors in running code:

1. Auth and recovery verifier generation is Argon2id-scoped (`hashAuthVerifier`, `hashRecoveryVerifier`).
2. Verifier compatibility layer still accepts historical bcrypt rows and upgrades bcrypt to Argon2 on successful auth paths.
3. Sharing is now strict `recipient_key` mode in API + frontend types; sender and recipient envelope fields are mandatory.
4. Public share opening now requires one-time open challenge consumption (anti-replay + contextual binding).
5. Production security alerting now enforces signed webhook headers (`x-zerokey-alert-timestamp`, `x-zerokey-alert-signature`, optional key id).
6. Receiver-side signature verification helper is now available in backend library (`backend/lib/securityAlertReceiver.js`) with replay guard support.
7. Production boot-time config validation is strict for alert webhook and CORS safety.
8. Device assertion signature flow is enforced for sensitive device trust/revoke operations.
9. Web quick unlock policy is feature-flag gated and defaults OFF (`VITE_ENABLE_WEB_QUICK_UNLOCK` must be true).

## 5. Deleted / Retired / Hard-Blocked Paths

Current codebase explicitly blocks or retires these older paths:

1. Legacy login payload fields `legacyPassword` and `rawPassword` are rejected.
2. Legacy share mode `link_key` is no longer accepted for create and returns unsupported for public open/meta.
3. Frontend bearer-token style auth storage is retired; legacy token keys are cleared from storage and request `Authorization` header is stripped.
4. Plain SSH fingerprint persistence is being retired from vault rows (server migration nulls legacy fingerprint field for ssh key items).
5. Quick unlock as default web behavior is retired; policy forces `pinUnlock=false` unless explicit web quick-unlock flag is enabled.

## 6. Partial / External / Pending Items

These are not code-logic blockers but still pending for production truth alignment:

1. Live public domain security header proof is still blocked in latest closeout artifacts.
2. Production security alert env validation currently fails due missing `SECURITY_ALERT_WEBHOOK_URL` and `SECURITY_ALERT_WEBHOOK_SECRET`.
3. Receiver-side webhook signature validation helper exists in this repository, but receiver deployment/integration is still external and must be wired in the target service.

## 7. Verification Snapshot (Executed Now)

| Command | Result | Notes |
| --- | --- | --- |
| `backend npm.cmd test` | PASS | Includes secret hash, log hygiene/redaction, vault encryption, integration hardening, share replay defense, emergency package flow checks, and receiver-side alert signature validation checks. |
| `frontend npm.cmd run build` | PASS | Build succeeds; emitted chunk-size warning (`>500 kB`) but build completed. |
| `frontend npm.cmd run verify:security-headers` | PASS | Template-level header configs validated across Netlify/Nginx/Vercel/Cloudflare files. |
| `backend npm.cmd run verify:security-alert-env -- --production` | FAIL | Missing production webhook URL and secret env values. |

## 8. Current System Status (Short Verdict)

- Core cryptographic and product flows are implemented and executable.
- Security enforcement is strong at API layer: session binding, CSRF, step-up, device assertions, share anti-replay.
- Legacy insecure/older compatibility paths are mostly hard-blocked or retired.
- Remaining gap is production rollout evidence/config (live headers + production alert webhook env/receiver path), not core flow implementation.
