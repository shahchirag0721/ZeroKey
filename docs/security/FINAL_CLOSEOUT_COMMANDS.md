# Final Close-Out Commands (Infra Owner)

Run these from repo root on a machine that has real production access.

## 0) Prepare Frontend Deploy Artifacts
```powershell
cd frontend
npm.cmd run build:secure
cd ..
```

Expected:
- `PASS: frontend security header templates verified...`
- `dist/_headers` and `dist/security-headers-artifacts.json` generated.

## 1) Frontend Live CSP/HSTS Verification
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 `
  -Domains @("app.zerokey.com","www.zerokey.com") `
  -WebhookUrl "https://<real-prod-webhook>" `
  -AlertTimeoutMs 3000 `
  -SmokeCheck
```

If DNS is not available yet, use direct URL mode:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 `
  -Urls @("https://<live-frontend-url>") `
  -SkipDns `
  -WebhookUrl "https://<real-prod-webhook>" `
  -AlertTimeoutMs 3000 `
  -SmokeCheck
```

Expected:
- `STATUS: PASS`
- `EVIDENCE_FILE=...` path printed (markdown summary + JSON artifacts)

If `STATUS: BLOCKED`, fix the failing section shown in output and re-run.

## 2) Direct Alert Validation (Optional separate check)
```powershell
cd backend
npm.cmd run verify:security-alert-env -- --production --webhook-url "https://<real-prod-webhook>" --timeout-ms 3000 --smoke --json ..\docs\security\closeout-artifacts\security-alert-env-direct.json
```

Expected:
- `PASS: security alert env validation passed (production mode).`

Prerequisite:
- Production secrets manager must provide:
  - `SECURITY_ALERT_WEBHOOK_URL`
  - `SECURITY_ALERT_TIMEOUT_MS`
