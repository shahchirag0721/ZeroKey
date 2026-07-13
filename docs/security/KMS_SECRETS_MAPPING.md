# ZeroKey v2 KMS / Secrets Mapping

## Scope
The goal of this document is to keep runtime secrets separate from source code, rotate them safely, and clearly define environment boundaries (`dev/staging/prod`).

## Secret Classes
- **Tier A (cryptographic root dependencies)**:
  - `DATA_AT_REST_KEY` (organization at-rest encryption wrapper key)
  - `EMAIL_ENCRYPTION_KEY`
  - `EMAIL_LOOKUP_PEPPER`
  - `JWT_SECRET` (legacy/fallback compatibility only)
- **Tier B (auth/session and anti-abuse controls)**:
  - `SESSION_TTL`
  - `SESSION_EXTENDED_TTL`
  - `AUTH_MAX_FAILED_ATTEMPTS`
  - `AUTH_BLOCK_WINDOW_MS`
  - `AUTH_FORGET_AFTER_MS`
  - `STEP_UP_WINDOW_MS`
  - `STEP_UP_CHALLENGE_TTL_MS`
- **Tier C (WebAuthn / passkey policy)**:
  - `PASSKEY_RP_ID`
  - `PASSKEY_RP_NAME`
  - `PASSKEY_ALLOWED_ORIGINS`
  - `PASSKEY_CHALLENGE_TTL_MS`
- **Tier D (security monitoring + alerts)**:
  - `SECURITY_ALERT_WEBHOOK_URL`
  - `SECURITY_ALERT_TIMEOUT_MS`
  - `HIBP_API_KEY`
- **Tier E (hashing profile knobs)**:
  - `HUMAN_CODE_ARGON2_MEMORY_KIB`
  - `HUMAN_CODE_ARGON2_ITERATIONS`
  - `HUMAN_CODE_ARGON2_PARALLELISM`
  - `TWO_FACTOR_RECOVERY_ARGON2_MEMORY_KIB`
  - `TWO_FACTOR_RECOVERY_ARGON2_ITERATIONS`
  - `TWO_FACTOR_RECOVERY_ARGON2_PARALLELISM`

## Storage Policy
- Production: centralized cloud secrets manager / KMS-backed secret store only.
- Staging: separate namespace + separate key material.
- Development: local `.env` allowed, but never commit to VCS.

## Rotation Policy
- Tier A: immediate rotate on suspected compromise, quarterly scheduled rotation.
- Tier B/C/D: quarterly scheduled rotation or on provider change.
- Tier E: versioned rollout with compatibility window.

## Access Policy
- Least-privilege IAM: backend runtime identity gets read-only secret access.
- CI/CD identities may read deployment-time secrets only.
- Human break-glass access logged and time-bound.

## Auditability
- Secret read/access logs retained with environment, actor, and timestamp.
- Rotation events must be linked to change ticket + deploy SHA.

## Production Alert Env Template
- Reference template file: `backend/.env.production.security.example`
- Rollout runbook: `docs/security/SECURITY_ALERT_ROLLOUT.md`
- Minimum required alert keys in production:
  - `SECURITY_ALERT_WEBHOOK_URL` (non-empty webhook endpoint from secrets manager)
  - `SECURITY_ALERT_TIMEOUT_MS` (recommended `3000`, allowed operational range `1000-10000`)
- Runtime behavior:
  - Empty `SECURITY_ALERT_WEBHOOK_URL` => alert forwarding disabled.
  - Invalid/empty `SECURITY_ALERT_TIMEOUT_MS` => fallback to `3000ms`.
- Validation commands:
  - `npm run verify:security-alert-env` (from `backend`)
  - `npm run verify:security-alert-env -- --production` (strict mode)
  - `npm run verify:security-alert-env -- --production --smoke` (delivery smoke check)
  - End-to-end infra close-out wrapper:
    - `powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 -Domains app.zerokey.com -WebhookUrl "https://<prod-webhook>" -AlertTimeoutMs 3000 -SmokeCheck`
    - If DNS not ready yet: `powershell -ExecutionPolicy Bypass -File .\scripts\security-prod-closeout.ps1 -Urls https://<live-frontend-url> -SkipDns -WebhookUrl "https://<prod-webhook>" -AlertTimeoutMs 3000 -SmokeCheck`

## Fallback Handling
- `DATA_AT_REST_KEY` currently falls back to `EMAIL_ENCRYPTION_KEY` for compatibility bootstrap.
- Objective: require dedicated `DATA_AT_REST_KEY` in all managed environments.
- `JWT_SECRET` fallback paths for legacy compatibility are temporary controls.
- Objective: remove fallback dependency in future hardening cycle.
