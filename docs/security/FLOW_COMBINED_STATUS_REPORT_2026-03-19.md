# ZeroKey Combined Flow Status Report

Date: 2026-03-19
Baseline: `docs/security/deep-research-report.md`
Method: code review + backend tests + frontend build verification

## Overall Verdict

- Core product/security flows: implemented
- Production closeout controls: partial (live proof still pending)
- Stronger code-level hardening claims: implemented

## Flow Matrix

| Deep Research Flow | Status | Evidence |
|---|---|---|
| Signup | Implemented | `frontend/src/pages/SignupPage.tsx`, `frontend/src/lib/vaultCrypto.ts`, `backend/routes/auth.js` |
| Prelogin + Login | Implemented | `backend/routes/auth.js` (`/prelogin`, `/login`, `/login/2fa-verify`), `frontend/src/pages/LoginPage.tsx` |
| Vault unlock | Implemented | `frontend/src/contexts/VaultKeyContext.tsx`, `frontend/src/lib/vaultCrypto.ts` |
| Normal read/write | Implemented | `backend/routes/vault.js`, `frontend/src/lib/vaultCrypto.ts` |
| Sharing | Implemented (recipient-first) | `backend/routes/share.js`, `frontend/src/pages/dashboard/SecretSharing.tsx`, `frontend/src/pages/SharedSecretView.tsx` |
| Emergency access | Implemented | `backend/routes/emergency-access.js`, `frontend/src/pages/dashboard/EmergencyAccess.tsx`, `frontend/src/lib/emergencyPackageCrypto.ts` |
| Recovery | Implemented | `backend/routes/auth.js` (`/recovery/unlock`, `/recovery/reset`), `frontend/src/pages/LoginPage.tsx` |
| Master-key rotation | Implemented | `backend/routes/auth.js` (`/master-key/rotate`), `frontend/src/pages/dashboard/SettingsPage.tsx` |
| Account deletion | Implemented | `backend/routes/preferences.js`, `backend/lib/accountDeletion.js`, `backend/routes/auth.js` |

## Cross-Control Matrix

| Control | Status | Evidence |
|---|---|---|
| Session cookies + CSRF | Implemented | `backend/lib/session.js`, `backend/middleware/csrf.js`, `backend/middleware/auth.js` |
| Step-up for sensitive actions | Implemented | `backend/middleware/stepUp.js`, `backend/routes/auth.js`, `frontend/src/lib/stepUpApi.ts` |
| Passkeys (login + assertion) | Implemented | `backend/routes/auth.js`, `frontend/src/lib/passkeysApi.ts` |
| Device assertion anti-replay | Implemented | `backend/routes/devices.js` |
| Security header templates | Implemented | `frontend/dist/_headers`, `frontend/dist/vercel.json`, `frontend/scripts/verify-security-headers.cjs` |
| Live production headers proof | Partial / Pending | `docs/security/PRODUCTION_SECURITY_CLOSEOUT_REPORT_2026-03-19.md` |
| Security alert webhook env validation | Implemented | `backend/lib/securityAlertConfig.js`, `backend/scripts/verify-security-alert-env.js` |
| Security alert signed webhook sender rollout | Implemented | `backend/lib/activityLogger.js`, `backend/lib/securityAlertSigning.js` |
| Security alert receiver-side signature enforcement | Partial (helper implemented, deployment pending) | `backend/lib/securityAlertReceiver.js`, `backend/tests/security-alert-receiver-check.js`; destination service rollout still required |
| Auth/recovery server verifier Argon2id-first | Implemented | `backend/lib/secretHash.js`, `backend/routes/auth.js`, `backend/tests/secret-hash-check.js` |
| Recipient-only sharing hard removal (`link_key` blocked) | Implemented | `backend/routes/share.js`, `frontend/src/lib/shareApi.ts`, `frontend/src/pages/SharedSecretView.tsx`, `frontend/src/pages/dashboard/SecretSharing.tsx` |

## Verification Commands Executed

- `backend npm.cmd test` -> PASS
- `frontend npm.cmd run build` -> PASS
- `frontend npm.cmd run verify:security-headers` -> PASS

## What To Do Next

### Immediate (production truth alignment)

1. Enforce and verify live frontend headers on real domains until PASS evidence is generated.
2. Configure real production security alert webhook URL + secret and validate signed smoke delivery.
3. Complete receiver-side signature verification on the webhook endpoint (external service).

### Optional (stronger future claims)

4. Keep docs aligned with external trust evidence availability (audit / bug bounty).

## Linked Reports

- Implemented report: `docs/security/FLOW_IMPLEMENTED_REPORT_2026-03-19.md`
- Missing report: `docs/security/FLOW_MISSING_REPORT_2026-03-19.md`
