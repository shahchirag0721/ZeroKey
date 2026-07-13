# ZeroKey Production Security Closeout Report

**Date:** 2026-03-19  
**Scope:** Live frontend security headers proof + production security alert webhook rollout.

## Overall Status

`BLOCKED`

## Latest End-to-End Run

Command used:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 `
  -Domains "app.zerokey.com,www.zerokey.com" `
  -AlertTimeoutMs 3000
```

Evidence:
- `docs/security/closeout-artifacts/prod-closeout-evidence-20260319-205801.md`
- `docs/security/closeout-artifacts/live-headers-20260319-205801.json`
- `docs/security/closeout-artifacts/security-alert-env-20260319-205801.json`

## Findings

1. `app.zerokey.com` DNS resolution failed in this run.
2. `www.zerokey.com` -> `zerokey.com` redirect works, but required security headers are missing:
   - `content-security-policy`
   - `strict-transport-security`
   - `x-content-type-options`
   - `x-frame-options`
   - `permissions-policy`
   - `referrer-policy`
   - `cross-origin-opener-policy`
   - `cross-origin-resource-policy`
3. Production alert validation failed because:
   - `SECURITY_ALERT_WEBHOOK_URL missing in production mode.`

## Tooling Built / Hardened

1. `frontend/scripts/verify-live-headers.cjs`
   - JSON report output (`--json`)
   - method-aware checks with redirect chain tracking
   - `HEAD` to `GET` fallback for environments that reject `HEAD`
   - strict CSP token checks + strict HSTS token checks in live mode
2. `frontend` build pipeline
   - added `postbuild` artifact prep
   - added `build:secure` shortcut
   - generated deployment artifacts in `dist/` (`_headers`, provider templates, manifest)
3. `backend/scripts/verify-security-alert-env.js`
   - CLI overrides: `--webhook-url`, `--webhook-secret`, `--webhook-key-id`, `--timeout-ms`, `--json`
   - override-aware validation summary
4. `scripts/security-prod-closeout.ps1`
   - strict DNS/target resolution failure handling
   - supports comma-separated domain/url inputs
   - passes alert overrides via CLI (`--webhook-url`, `--webhook-secret`, `--webhook-key-id`, `--timeout-ms`)
   - evidence + JSON artifact generation

## What Is Still Missing (to reach PASS)

1. Frontend production edge must serve required security headers on live domain(s).
2. `SECURITY_ALERT_WEBHOOK_URL` must be set to a real HTTPS production webhook URL and `SECURITY_ALERT_WEBHOOK_SECRET` must be set to a strong secret.
3. Re-run closeout and obtain:
   - `STATUS: PASS`
   - evidence file with all steps `PASS`.

## Re-Run Command (after fixes)

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 `
  -Domains "app.zerokey.com,www.zerokey.com" `
  -WebhookUrl "https://<real-prod-webhook>" `
  -WebhookSecret "<real-strong-secret>" `
  -WebhookKeyId "v1" `
  -AlertTimeoutMs 3000 `
  -SmokeCheck
```
