# ZeroKey v2 Security Execution Tracker

**Last Updated:** 2026-03-19  
**Tracking Window:** 2026-03-18 to 2026-04-05

## Status Legend
- `pending`: work not started
- `in_progress`: active implementation
- `blocked`: waiting dependency/decision
- `done`: merged + verified

## Action Board (Open Security Items)

| ID | Workstream | Owner | Deadline | Status | Actionable Exit Criteria |
| --- | --- | --- | --- | --- | --- |
| SEC-01 | Secret Key persistence hardening | Frontend Security Owner | 2026-03-24 | done | Account key moved off persistent `localStorage` to session-bound registry with legacy cleanup. |
| SEC-02 | Web quick unlock redesign | Frontend Security Owner | 2026-03-26 | done | Browser quick unlock now defaults OFF by policy, clears stored payloads, and surfaces explicit reduced-trust messaging in UI. |
| SEC-03 | Argon profile auto-upgrade migration | Backend Crypto Owner | 2026-03-27 | done | Login now exposes `kdfUpgrade` hint and client performs best-effort re-derive + rewrap upgrade via authenticated KDF upgrade endpoint. |
| SEC-04 | Device trust cryptographic upgrade | Backend Auth Owner + Frontend Platform Owner | 2026-04-02 | done | Per-device key registration + one-time signed assertion challenge required for device trust/revoke APIs, with replay rejection. |
| SEC-05 | Frontend-host CSP/HSTS enforcement | Platform/SRE Owner | 2026-03-22 | blocked | Live check on resolving production domains shows missing CSP/HSTS/security headers; CDN/reverse-proxy header rollout access required. |
| SEC-06 | Share replay defense validation | Backend QA Owner | 2026-03-23 | done | Added automated checks for challenge replay, expiry, and token-context mismatch; verified no unintended view count increments. |
| SEC-07 | Production security alert rollout | SRE Owner | 2026-03-20 | blocked | Production validation fails (`SECURITY_ALERT_WEBHOOK_URL` missing); secrets-manager write access + real webhook value required for smoke pass. |
| SEC-08 | Audit evidence pack freeze | Security Program Owner | 2026-04-05 | done | Evidence bundle frozen with docs, test/build outputs, and control mapping for auditor handoff package. |

## Recently Closed (Reference)

| ID | Workstream | Closed On | Notes |
| --- | --- | --- | --- |
| DONE-01 | Legacy raw/compat password path removed | 2026-03-18 | `legacyPassword` and `rawPassword` rejected in login contract. |
| DONE-02 | Cookie session + CSRF baseline | 2026-03-18 | Browser auth on secure cookies with CSRF checks for mutating routes. |
| DONE-03 | Share open challenge baseline | 2026-03-18 | Public share open now requires one-time challenge before payload open. |
| DONE-04 | Device header session binding baseline | 2026-03-18 | Auth middleware enforces request device binding with session device record. |
| DONE-05 | Account key browser persistence hardening | 2026-03-18 | Account key storage moved to `sessionStorage`, legacy `localStorage` registry cleaned up on migration/write. |
| DONE-06 | Argon profile auto-upgrade pipeline | 2026-03-18 | Added `kdfUpgrade` login hint + `/api/auth/kdf/profile/upgrade` endpoint + client auto-upgrade flow on successful unlock. |
| DONE-07 | Device keypair trust assertions | 2026-03-18 | Added device public-key binding on login + signed `/api/devices/assertion/challenge` flow with one-time challenge consumption and replay defense. |
| DONE-08 | Share replay defense validation suite | 2026-03-18 | Added `backend/tests/share-replay-defense-check.js` covering challenge reuse, expiry, and context mismatch with view-count integrity assertions. |
| DONE-09 | Web quick unlock policy hard-off | 2026-03-18 | Added web quick-unlock policy gate, forced storage cleanup, disabled UI toggle by default, and lock-screen policy messaging. |
| DONE-10 | Audit evidence pack freeze (v1) | 2026-03-18 | Added `AUDIT_EVIDENCE_PACK_2026-03-18.md` with artifact manifest, verification outputs, and control mapping summary. |
| DONE-11 | Live header verification command | 2026-03-19 | Added `frontend/scripts/verify-live-headers.cjs` + `npm run verify:live-headers` for production CSP/HSTS close-out checks. |
| DONE-12 | Infra close-out wrapper script | 2026-03-19 | Added `scripts/security-prod-closeout.ps1` to run DNS + live-header + production alert env/smoke checks in one command. |
| DONE-13 | Multi-platform frontend header templates | 2026-03-19 | Added Vercel + Cloudflare header templates and extended static verifier coverage across Netlify/Nginx/Vercel/Cloudflare. |
| DONE-14 | Direct URL close-out mode | 2026-03-19 | `security-prod-closeout.ps1` now supports `-Urls ... -SkipDns` for environments where production DNS is not yet available. |
