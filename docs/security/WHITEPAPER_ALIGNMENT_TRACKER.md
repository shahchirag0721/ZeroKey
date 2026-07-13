# ZeroKey Whitepaper Alignment Tracker

**Last Updated:** 2026-03-19  
**Overall Alignment Estimate:** `90-95%`  
**Scale:** `done` | `partial` | `pending` | `blocked`

| Whitepaper Item | Current Status | State | Owner | Close Criteria | Evidence |
| --- | --- | --- | --- | --- | --- |
| Passphrase-first policy (length + breached/common checks) | Enforced across auth and policy checks | done | Backend Auth Owner | N/A | `backend/routes/auth.js`, `frontend/src/lib/security/masterPasswordPolicy.ts` |
| Raw password transmission removed | Legacy/raw login fields rejected | done | Backend Auth Owner | N/A | `backend/routes/auth.js` |
| Client-side vault encryption + zero-access boundary | Vault encryption/decryption remains client-side | done | Backend + Frontend Crypto Owners | N/A | `frontend/src/lib/vaultCrypto.ts`, `backend/routes/vault.js` |
| Argon2id + AES-256-GCM + HKDF stack | Core crypto flow aligned | done | Backend Crypto Owner | N/A | `docs/security/CRYPTO_SPEC_V2.md` |
| Signup/prelogin/local derivation architecture | Implemented flow with prelogin profile | done | Backend Auth Owner | N/A | `backend/routes/auth.js` |
| Cookie session + CSRF | `zk_sid` + CSRF checks for mutating routes | done | Backend Platform Owner | N/A | `backend/middleware/auth.js`, `backend/middleware/csrf.js` |
| Step-up on sensitive actions | High-risk actions gated | done | Backend Auth Owner | N/A | `backend/middleware/stepUp.js` |
| Passkeys/WebAuthn first-class support | Passkey register/login/assertion present | done | Backend Auth Owner | N/A | `backend/routes/auth.js`, `frontend/src/lib/passkeysApi.ts` |
| Recovery via rewrap (no server decrypt bypass) | Recovery challenge + rewrap flow implemented | done | Backend Recovery Owner | N/A | `backend/routes/auth.js` |
| Master key rotation via rewrap | Rotation path implemented with step-up | done | Backend Crypto Owner | N/A | `backend/routes/auth.js`, `frontend/src/pages/dashboard/SettingsPage.tsx` |
| Sharing crypto + replay defense | Recipient-key mode + one-time challenge protections | done | Backend Sharing Owner | N/A | `backend/routes/share.js`, `backend/tests/share-replay-defense-check.js` |
| Emergency access orchestration (ciphertext-only) | Encrypted package release flow present | done | Backend Emergency Owner | N/A | `backend/routes/emergency-access.js`, `backend/tests/emergency-package-flow-check.js` |
| Device trust cryptographic assertions | Device keypair + signed one-time challenge implemented | done | Backend Auth Owner | N/A | `backend/routes/devices.js`, `frontend/src/lib/deviceAssertion.ts` |
| Quick unlock secure model (ideal) | Web quick unlock forced OFF by default; reduced-trust path not primary | partial | Frontend Security Owner | Native-grade secure helper model (if re-enabled) | `frontend/src/lib/quickUnlockPolicy.ts`, `frontend/src/contexts/VaultKeyContext.tsx` |
| Frontend-host CSP/HSTS live enforcement | Templates + static validator done; live production headers missing | blocked | Platform/SRE Owner | CDN/reverse-proxy live headers pass `verify:live-headers` | `frontend/deploy/security-headers/*`, `frontend/scripts/verify-live-headers.cjs` |
| Security alert webhook prod rollout | Validator + smoke tooling done; prod env keys not configured | blocked | SRE Owner | Prod secrets set + `--production --smoke` pass with real webhook | `backend/scripts/verify-security-alert-env.js`, `docs/security/SECURITY_ALERT_ROLLOUT.md` |
| Assurance artifact pack | Evidence pack and docs bundle frozen | done | Security Program Owner | N/A | `docs/security/AUDIT_EVIDENCE_PACK_2026-03-18.md` |
