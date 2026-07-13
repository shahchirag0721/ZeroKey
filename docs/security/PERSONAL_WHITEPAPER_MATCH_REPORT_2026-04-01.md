# ZeroKey Personal Whitepaper Match Report

**Date:** 2026-04-01  
**Scope:** Personal Vault runtime implementation vs `docs/security/SECURITY_WHITEPAPER.md`

## Final Verdict

- **Directionally aligned:** Yes
- **Production-grade core crypto/auth model:** Yes
- **Exact 100% whitepaper parity:** Not yet (some items are partial/roadmap)

## Fully Aligned (Implemented)

1. **Prelogin + client-side auth derivation**
   - `POST /api/auth/prelogin` returns KDF profile/salt.
   - Login verifies a derived auth secret format (not raw passphrase).
   - Evidence: `backend/routes/auth.js` (`/prelogin`, `/login`, `looksLikeAuthSecret`).

2. **Argon2id + AES-GCM + HKDF stack**
   - Client crypto library uses Argon2id, AES-GCM, HKDF domain separation.
   - Evidence: `frontend/src/lib/vaultCrypto.ts`.

3. **Wrapped key hierarchy + recovery rewrap**
   - Wrapped vault/root material, recovery unlock/reset, rewrap workflow are live.
   - Evidence: `backend/routes/auth.js`, `frontend/src/lib/vaultCrypto.ts`.

4. **Passkeys / WebAuthn + TOTP/recovery code**
   - Passkey login/register/verify + TOTP challenge flows are live.
   - Evidence: `backend/routes/auth.js`, `frontend/src/pages/LoginTwoFactorPage.tsx`.

5. **Session + CSRF protection**
   - Cookie session (`zk_sid`) + CSRF token (`zk_csrf`) + bound validation.
   - Evidence: `backend/lib/session.js`, `backend/middleware/csrf.js`, `backend/middleware/auth.js`.

6. **Vault encrypted fields + per-item key envelope**
   - Encrypted item fields and wrapped item key envelope are enforced.
   - Evidence: `backend/routes/vault.js`, `backend/prisma/schema.prisma` (`VaultItemKeyEnvelope`).

7. **Organization shared-security model (core)**
   - Invite token hashing, grant ciphertext handling, offboarding session/grant revoke, policy step-up are live.
   - Evidence: `backend/routes/orgs.js`.

## New Hardening Added In This Pass

1. **Personal vault folder at-rest encryption**
   - Folder values are now encrypted before DB write and decrypted on response.
   - Migration script added for legacy rows.
   - Evidence:
     - `backend/routes/vault.js`
     - `backend/scripts/migrate-vault-folder-at-rest.js`
     - `backend/package.json` (`migrate:vault-folder-at-rest`)

2. **Extra session revoke safety guard**
   - Device revoke endpoints now fail fast if current session context is missing.
   - Reduces accidental self-session revocation edge cases.
   - Evidence: `backend/routes/devices.js`.

## Partial / Gap Items

1. **Exact item schema parity with whitepaper wording**
   - Whitepaper mentions broader encrypted metadata classes (for example tags/folder labels fully in envelope model).
   - Runtime now encrypts folder at rest, but full tag model is not yet present in schema.

2. **Browser quick unlock ideal model**
   - Whitepaper prefers stronger OS secure storage semantics.
   - Web implementation remains restricted/defensive by policy.

3. **Operational hardening outside app code**
   - HSTS/CSP/CDN edge enforcement and production alert-secret rollout remain deployment-side controls.

## Primary Route + Fallback Paths (Live)

1. **Primary login route**
   - `/api/auth/prelogin` -> client derives auth secret -> `/api/auth/login`.

2. **Step-up / fallback paths**
   - `/api/auth/login/2fa-verify` (TOTP/recovery code).
   - `/api/auth/passkeys/login/options` + `/api/auth/passkeys/login/verify` (WebAuthn).
   - Recovery fallback: `/api/auth/recovery/unlock` + `/api/auth/recovery/reset`.

## Recommended Next Patch Order

1. Encrypt remaining optional plaintext metadata classes under explicit policy (where feasible).
2. Add schema-level encrypted tags model (if tags are enabled in product UX).
3. Finalize deployment hardening checks in production edge (CSP/HSTS live validation gate).
