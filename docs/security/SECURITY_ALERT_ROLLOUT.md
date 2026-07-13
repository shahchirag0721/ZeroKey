# ZeroKey Security Alert Rollout

## Scope
Required production env configuration, validation commands, and smoke verification for activity-based alert forwarding.

## Required Env Variables
- `SECURITY_ALERT_WEBHOOK_URL`
  - Required in production
  - HTTPS endpoint only
- `SECURITY_ALERT_WEBHOOK_SECRET`
  - Required in production
  - Minimum 24 chars
  - Used for `HMAC-SHA256` signing of alert payloads
- `SECURITY_ALERT_WEBHOOK_KEY_ID` (optional)
  - Key/version identifier for receiver-side key rotation
- `SECURITY_ALERT_TIMEOUT_MS`
  - Recommended: `3000`
  - Allowed production range: `1000-10000`

## Runtime Validation Command
- From `backend`:
  - `npm run verify:security-alert-env`
- Production-strict mode force check:
  - `npm run verify:security-alert-env -- --production`
- JSON artifact output:
  - `npm run verify:security-alert-env -- --production --json ../docs/security/closeout-artifacts/security-alert-env.json`

Optional CLI overrides (without mutating env file):
- `--webhook-url <https-url>`
- `--webhook-secret <secret>`
- `--webhook-key-id <key-id>`
- `--timeout-ms <1000-10000>`

Override example:
- `npm run verify:security-alert-env -- --production --webhook-url "https://<real-prod-webhook>" --webhook-secret "<real-secret>" --webhook-key-id "v1" --timeout-ms 3000`

## Optional Delivery Smoke Check
- Sends a sanitized test event to configured webhook:
  - `npm run verify:security-alert-env -- --production --smoke`
- Smoke request includes signed headers:
  - `x-zerokey-alert-timestamp`
  - `x-zerokey-alert-signature` (`v1=<hex>`)
  - `x-zerokey-alert-key-id` (if configured)

## Expected Outcomes
- PASS:
  - env values valid
  - timeout range compliant
  - (if smoke used) webhook returns success HTTP code
- FAIL:
  - missing webhook in production
  - missing/weak webhook secret in production
  - invalid timeout range
  - non-HTTPS webhook URL
  - placeholder webhook URL in production (`example.com`, `replace`, `localhost`, etc.)
  - placeholder-like webhook secret in production
  - smoke delivery failure
