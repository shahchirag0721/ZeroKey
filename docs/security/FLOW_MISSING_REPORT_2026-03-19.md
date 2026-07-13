# ZeroKey Flow Gap Report (Missing / Partial)

Date: 2026-03-19
Baseline: `docs/security/deep-research-report.md`

## Scope

This report tracks only what is still missing after code verification. It separates true blockers from optional hardening so execution is clear.

## A) True Blockers (Needed For Production PASS)

### 1) Live frontend header enforcement evidence on public domain is still missing

Current state:

- Local/template checks are implemented and passing:
  - `frontend/scripts/verify-security-headers.cjs`
  - `frontend/dist/_headers`
  - `frontend/dist/vercel.json`
- Latest production closeout remains blocked:
  - `docs/security/PRODUCTION_SECURITY_CLOSEOUT_REPORT_2026-03-19.md`

What is still missing:

- PASS proof from a real public HTTPS deployment serving required headers:
  - CSP
  - HSTS
  - X-Content-Type-Options
  - X-Frame-Options
  - Permissions-Policy
  - Referrer-Policy
  - COOP
  - CORP

Localhost note:

- This cannot be fully closed on `localhost`; it needs real public domain/CDN response evidence.

Action to close:

- Deploy header config to real host.
- Run live verification against that host and save PASS artifacts.

### 2) Production alert webhook rollout is still missing external/live proof

Current state:

- Sender-side signing + validation is implemented:
  - `backend/lib/securityAlertConfig.js`
  - `backend/lib/securityAlertSigning.js`
  - `backend/lib/securityAlertReceiver.js`
  - `backend/lib/activityLogger.js`
  - `backend/scripts/verify-security-alert-env.js`
  - `backend/tests/security-alert-receiver-check.js`

What is still missing:

- Real production `SECURITY_ALERT_WEBHOOK_URL` + strong `SECURITY_ALERT_WEBHOOK_SECRET` in deployed env.
- Receiver-side integration rollout on the actual destination service (wire receiver helper and enforce verification in deployed endpoint).
- Live smoke evidence from production path.

Localhost note:

- Local/non-production checks can pass, but production webhook proof remains pending until real endpoint exists.

Action to close:

- Configure production webhook URL, secret, and optional key-id.
- Deploy receiver endpoint that enforces signature + timestamp + replay checks.
- Run production smoke and store PASS evidence.

## B) Optional Hardening (Not Blocking Current Build)

### 3) External trust-program claims evidence (documentation alignment)

Current state:

- Code evidence exists for technical controls.
- Audit completion / bug bounty completion is external evidence, not code-verifiable.

Missing only for trust-claim publication:

- Third-party program evidence and linked proof artifacts.

## Priority Order

1. Live production headers PASS evidence on real public domain.
2. Production alert webhook live rollout + receiver verification evidence.
3. External trust-program evidence alignment in docs.

## Closed In This Pass

1. Auth/recovery server verifier hashing now defaults to Argon2id with legacy bcrypt verification compatibility.
2. `link_key` share creation/open compatibility flow removed from active product paths (recipient-key only).
