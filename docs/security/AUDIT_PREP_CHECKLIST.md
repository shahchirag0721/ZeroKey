# ZeroKey v2 Audit Prep Checklist

## Architecture
- [x] Threat model reviewed and signed off
- [x] Crypto spec matches code paths
- [x] Trust boundaries documented (client/server)

## Authentication & Session
- [x] No `rawPassword`/legacy auth path exposed
- [x] Cookie session flags verified (`HttpOnly`, `Secure`, `SameSite`)
- [x] CSRF protection enforced on mutating routes
- [x] Session rotation verified on privilege changes

## Crypto Controls
- [x] Argon2id parameter calibration policy documented
- [x] Root key wrap/unwrap tests pass
- [x] HKDF domain separation tests pass
- [x] Per-item envelope tests pass

## High-Risk Flows
- [x] Share recipient-key mode tested end-to-end
- [x] Emergency encrypted package release flow tested
- [x] Recovery re-wrap path tested
- [x] Step-up enforced for dangerous actions

## Web Hardening
- [x] CORS allowlist strict and env-driven
- [x] CSP/HSTS controls verified (backend live headers + frontend host templates + static verifier)
- [x] No secrets in frontend logs or backend logs

## Operational
- [x] KMS/secrets manager mapping documented
- [x] Incident playbook hooks wired to alerting
- [x] External audit scope + test accounts prepared
