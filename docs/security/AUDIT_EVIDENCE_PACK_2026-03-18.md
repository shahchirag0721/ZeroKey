# ZeroKey Audit Evidence Pack (Freeze: 2026-03-18)

## Snapshot Metadata
- Freeze date: `2026-03-18`
- Scope: security rebuild evidence bundle for external audit handoff
- Source repo path: `C:\Users\CHIRAG\Downloads\ZeroKey`

## Artifact Manifest
- Architecture and trust model:
  - `docs/security/SECURITY_WHITEPAPER.md`
  - `docs/security/THREAT_MODEL.md`
  - `docs/security/SYSTEM_FLOW.md`
- Crypto details:
  - `docs/security/CRYPTO_SPEC_V2.md`
- Incident and ops:
  - `docs/security/INCIDENT_PLAYBOOK_HOOKS.md`
  - `docs/security/KMS_SECRETS_MAPPING.md`
  - `docs/security/SECURITY_ALERT_ROLLOUT.md`
- External audit planning:
  - `docs/security/EXTERNAL_AUDIT_SCOPE.md`
  - `docs/security/AUDIT_PREP_CHECKLIST.md`
- Frontend host hardening templates:
  - `frontend/deploy/security-headers/netlify/_headers`
  - `frontend/deploy/security-headers/nginx/frontend-security-headers.conf`

## Verification Command Outputs
- `frontend`: `npm run verify:security-headers`
  - Result: `PASS: frontend security header templates verified (CSP + HSTS strict checks).`
- `backend`: `npm run verify:security-alert-env`
  - Result: `PASS: security alert env validation passed (non-production mode).`
  - Note: warning expected in non-production when webhook is empty.
- `backend`: `npm test`
  - Result: all checks passed, including:
    - secret hash checks
    - log hygiene/redaction checks
    - vault encryption flow checks
    - integration hardening checks
    - share replay defense checks
    - emergency package flow checks
- `frontend`: `npm run build`
  - Result: production build succeeded
  - Note: bundle-size warning observed (non-blocking)

## Control Mapping (Evidence Summary)
| Control Objective | Evidence | Status |
| --- | --- | --- |
| Strict CSP/HSTS artifacts prepared for frontend origin | `frontend/deploy/security-headers/*`, `frontend/scripts/verify-security-headers.cjs` | Implemented (template + verifier) |
| Security alert env validation and smoke capability | `backend/scripts/verify-security-alert-env.js` | Implemented (runtime validator) |
| Activity/share/emergency security regressions | `backend/tests/*` via `npm test` pass output | Verified |
| Security documentation bundle readiness | docs manifest above | Verified |

## Remaining External Rollout Items
- Apply frontend header policy at production CDN/reverse proxy and confirm live response headers.
- Set production secrets-manager values for:
  - `SECURITY_ALERT_WEBHOOK_URL`
  - `SECURITY_ALERT_TIMEOUT_MS`
- Run production webhook smoke check:
  - `npm run verify:security-alert-env -- --production --smoke`

## Addendum (2026-03-19 Close-Out Attempt)
- Live header probe command added:
  - `frontend`: `npm run verify:live-headers -- <https-origin>`
- DNS/target observations:
  - `app.zerokey.com`: no DNS record found in this environment.
  - `zerokey.com` and `www.zerokey.com`: reachable, but strict security headers reported missing.
- Production alert validation:
  - `backend`: `npm run verify:security-alert-env -- --production` -> failed (`SECURITY_ALERT_WEBHOOK_URL` missing).
  - `backend`: `npm run verify:security-alert-env -- --production --smoke` -> pass demonstrated only with temporary env override (local simulation), not secrets-manager backed production values.
- One-command infra close-out runner:
  - `scripts/security-prod-closeout.ps1`
  - Attempt result: `STATUS: BLOCKED`
    - `app.zerokey.com` DNS unresolved
    - `www.zerokey.com` missing required CSP/HSTS/security headers
    - alert production smoke can pass only with temporary webhook override in this environment
- Multi-platform hardening template expansion:
  - Added Vercel + Cloudflare header templates
  - Static template verifier now checks Netlify/Nginx/Vercel/Cloudflare
  - Latest close-out rerun still `STATUS: BLOCKED` due missing live headers on `www.zerokey.com`
