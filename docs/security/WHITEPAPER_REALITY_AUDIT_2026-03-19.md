# ZeroKey Whitepaper Reality Audit (Code-Backed)

**Date:** 2026-03-19  
**Last verified update:** 2026-04-11  
**Scope:** `docs/security/SECURITY_WHITEPAPER.md` vs actual backend/frontend implementation and runnable checks.

## 1) Final Verdict

The whitepaper's core architecture is largely **correct**.  
The real codebase mostly behaves the same way:

- client-side vault encryption
- derived-auth login (no raw password over the wire)
- wrapped root key model
- step-up + passkeys
- ciphertext sharing and emergency package flow
- device-bound session + signed device assertion

Practical alignment is **high**, but there are still important reality gaps and wording mismatches (listed below).

## 2) Verified As Implemented

1. **Raw password transmission removed (normal login path)**  
   - Login rejects `legacyPassword` / `rawPassword` fields.
2. **Prelogin -> local derive -> login with derived secret**  
   - `/prelogin` returns salt/profile; client runs `deriveAuthSecret`.
3. **Client-side vault crypto stack**  
   - AES-GCM + HKDF domain separation + per-item wrapped key envelope.
4. **Recovery via rewrap (no server decrypt bypass)**  
   - recovery unlock + one-time recovery reset challenge + rewrapped master material update.
5. **Master key rotation is step-up protected**
6. **Share protections**  
   - one-time open challenge, context binding, replay defense, expiry/revoke/max views.
7. **Emergency access ciphertext orchestration**  
   - encrypted package fields store/release; wait-window + approve flow.
8. **Session + CSRF cookie model**  
   - `zk_sid` + `zk_csrf`, session-bound CSRF validation.
9. **Device trust cryptographic assertion**  
   - signed one-time challenge required for trust/revoke endpoints.
10. **Scheduled account deletion + grace window block**  
   - login/recovery blocked while deletion is pending; cancel path exists.

## 3) Real Differences / Gaps

1. **Verifier hashing wording mismatch (important documentation issue)**  
   - In code, auth/recovery verifier hashing is **bcrypt-preferred**, with Argon2 verify fallback compatibility.
   - If any doc says "Argon2 primary + bcrypt legacy fallback," that may be reversed relative to current code behavior.

2. **Passphrase policy enforcement is mostly client-side**  
   - Strong length/common/breach checks are enforced in frontend.  
   - Backend register endpoint accepts a derived secret (raw passphrase is never sent), so direct server-side passphrase complexity checks are not possible.

3. **Step-up passkey flow uses separate endpoints**  
   - `/api/auth/step-up/verify` is the TOTP/recovery-code path.  
   - Passkey step-up marks session state through `/api/auth/passkeys/assertion/*`.

4. **Notification payload encryption claim may be overstated**  
   - Notification `payloadJson` appears to be stored as plain JSON form (no visible app-layer encrypted-at-rest path).

5. **Production closeout blockers are still real**
   - live frontend CSP/HSTS enforcement: templates and static validator are present, but live-domain proof is still required.
   - production security alert webhook env: production validation fails (`SECURITY_ALERT_WEBHOOK_URL` and `SECURITY_ALERT_WEBHOOK_SECRET` missing).

6. **Admin control-plane membership hardening required**
   - Admin workspace data should be limited to **active** admin memberships only.
   - Pending memberships should not be treated as delegated-admin access.

## 4) Validation Commands Run

- `npm.cmd test` in `backend/` -> PASS (full suite completed)
- `npm.cmd run lint` in `frontend/` -> PASS
- `npm.cmd run build` in `frontend/` -> PASS
- `npm.cmd run verify:security-headers` in `frontend/` -> PASS
- `npm.cmd run verify:security-alert-env -- --production` in `backend/` -> FAIL (`SECURITY_ALERT_WEBHOOK_URL` and `SECURITY_ALERT_WEBHOOK_SECRET` missing)

## 5) Key Evidence Pointers

- Auth/prelogin/login/recovery/rotation: `backend/routes/auth.js`
- Verifier hash behavior: `backend/lib/secretHash.js`
- Vault crypto (Argon2/AES/HKDF/item envelope): `frontend/src/lib/vaultCrypto.ts`
- Session cookies + CSRF: `backend/lib/session.js`, `backend/middleware/csrf.js`
- Share replay/open challenge: `backend/routes/share.js`
- Emergency package flow: `backend/routes/emergency-access.js`
- Device signed assertion: `backend/routes/devices.js`, `frontend/src/lib/deviceAssertion.ts`
- Account key storage hardening: `frontend/src/lib/accountKey.ts`
- Quick unlock policy/default-off behavior: `frontend/src/lib/quickUnlockPolicy.ts`, `frontend/src/contexts/VaultKeyContext.tsx`
- Account deletion schedule/blocks: `backend/routes/preferences.js`, `backend/lib/accountDeletion.js`

## 6) Actionable Cleanup Suggestions

1. Update the whitepaper verifier hashing line to match exact code reality.
2. For the "sensitive notification payload encrypted" line, either:
   - implement real encryption and keep the claim, or
   - change wording to "minimized/sanitized operational payload."
3. Complete production closeout:
   - pass live CSP/HSTS verification URLs
   - set production `SECURITY_ALERT_WEBHOOK_URL` secret + pass smoke checks.
