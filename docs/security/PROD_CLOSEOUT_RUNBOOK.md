# ZeroKey Production Security Close-Out Runbook

## Goal
Final infra-side close-out for:
- frontend live CSP/HSTS/security headers
- production security alert webhook env + smoke delivery

## One-Command Verification
Run from repo root:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 `
  -Domains app.zerokey.com `
  -WebhookUrl "https://<your-prod-webhook>" `
  -WebhookSecret "<your-prod-webhook-secret>" `
  -WebhookKeyId "v1" `
  -AlertTimeoutMs 3000 `
  -SmokeCheck
```

If you do not have DNS for production yet, run with direct HTTPS URL(s):

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 `
  -Urls @("https://<live-frontend-url>") `
  -SkipDns `
  -WebhookUrl "https://<your-prod-webhook>" `
  -WebhookSecret "<your-prod-webhook-secret>" `
  -WebhookKeyId "v1" `
  -AlertTimeoutMs 3000 `
  -SmokeCheck
```

Optional artifact folder override:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 `
  -Urls @("https://<live-frontend-url>") `
  -SkipDns `
  -WebhookUrl "https://<your-prod-webhook>" `
  -WebhookSecret "<your-prod-webhook-secret>" `
  -WebhookKeyId "v1" `
  -ArtifactsDir "docs/security/closeout-artifacts" `
  -SmokeCheck
```

## What It Checks
1. DNS resolution for target frontend domain(s).
2. Header template strictness (`frontend` static check).
3. Live frontend response headers after redirect-follow in strict mode:
   - required security headers present
   - CSP required tokens present
   - CSP forbids `unsafe-inline` and `unsafe-eval`
   - HSTS includes `max-age=`, `includeSubDomains`, `preload`
4. Production-mode alert env validation (with optional smoke check).
5. Optional real webhook smoke post (`-SmokeCheck`).
6. Signed alert smoke headers validation capability (timestamp + signature + key-id).

## Artifacts

`scripts/security-prod-closeout.ps1` writes JSON evidence artifacts into:

- `docs/security/closeout-artifacts/live-headers-<timestamp>.json`
- `docs/security/closeout-artifacts/security-alert-env-<timestamp>.json`
- `docs/security/closeout-artifacts/prod-closeout-evidence-<timestamp>.md`

## Exit Status
- `PASS`: all checks passed.
- `BLOCKED`: one or more checks failed (see console output).

## Notes
- If production webhook must not receive test events, run without `-SmokeCheck`.
- In production, provide both webhook URL and webhook secret for signed alert delivery.
- DNS precheck is strict: if any requested domain fails to resolve, closeout status becomes `BLOCKED`.
- Before deploying frontend, run `npm run build:secure` in `frontend` so `dist/_headers` and related security artifacts are generated.
- Script outputs:
  - `EVIDENCE_FILE=...` markdown summary
  - live header JSON report
  - security alert env JSON report
- For multi-domain verification:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 `
  -Domains @("app.zerokey.com","www.zerokey.com") `
  -WebhookUrl "https://<your-prod-webhook>" `
  -WebhookSecret "<your-prod-webhook-secret>" `
  -WebhookKeyId "v1" `
  -AlertTimeoutMs 3000 `
  -SmokeCheck
```
