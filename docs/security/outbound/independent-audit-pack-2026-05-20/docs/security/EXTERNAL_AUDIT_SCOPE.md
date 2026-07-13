# ZeroKey Independent Audit Scope (Phase 10 #33)

Version: 2026-05-20  
Status: Audit program + kickoff package defined. External vendor execution/sign-off is pending.

## Execution Kickoff Artifacts

- [Independent Audit Execution Plan](./INDEPENDENT_AUDIT_EXECUTION_PLAN.md)
- [Auditor Outreach Template](./AUDITOR_OUTREACH_EMAIL_TEMPLATE.md)
- Handoff bundle script: `scripts/build-audit-handoff.ps1`

## Mandatory Minimum Audits

1. Crypto audit
2. Web app pentest
3. Browser extension audit
4. Mobile app audit
5. Backend API audit

## Audit Readiness Matrix

| Audit | Current Status | Execution Gate |
|---|---|---|
| Crypto audit | Ready for vendor execution | Current crypto docs + test suite available |
| Web app pentest | Ready for vendor execution | Frontend build/test and authenticated test accounts ready |
| Backend API audit | Ready for vendor execution | API routes, auth/session/step-up controls, and regression tests ready |
| Browser extension audit | Blocked by roadmap phase completion | Requires extension MVP artifact delivery (Phase 6 #22-24) |
| Mobile app audit | Blocked by roadmap phase completion | Requires Android/iOS app delivery (Phase 7 #25-26) |

## Detailed Scope By Audit

### 1) Crypto Audit

Primary objective:

- Verify key hierarchy, envelope design, AAD binding, nonce handling, rotation flows, and recovery security properties.

Primary code/docs scope:

- `frontend/src/lib/vaultCrypto.ts`
- `frontend/src/contexts/VaultKeyContext.tsx`
- `backend/routes/auth.js`
- `backend/routes/vault.js`
- `docs/security/CRYPTO_SPEC_V2.md`
- `docs/security/SECURITY_WHITEPAPER_PUBLIC.md`

Required checks:

- No raw secret exposure in normal flow
- AAD misuse resistance
- Nonce uniqueness guarantees
- Root/item key rotation correctness
- Recovery rewrap correctness without backend plaintext access

### 2) Web App Pentest

Primary objective:

- Validate browser-side and session-side attack resistance in real attacker workflows.

Primary scope:

- Auth/login/2FA/passkey flows
- Vault create/read/update/delete flows
- Import/export and step-up gates
- Activity and notification surfaces

Key checks:

- XSS, CSRF, auth bypass, privilege escalation
- Session fixation/replay and cookie handling
- Step-up enforcement on sensitive actions
- IDOR and authorization boundary checks

### 3) Browser Extension Audit

Primary objective:

- Audit extension-specific attack surfaces (content scripts, message passing, autofill safety, phishing controls).

Execution gate:

- This audit starts only after extension code is shipped in repo and Phase 6 items are complete.

Expected scope once delivered:

- Manifest and permission model
- Content script and background/service worker message flow
- Autofill logic and origin/iframe restrictions
- Domain matching and homoglyph handling
- Secret handling in extension storage/runtime memory

### 4) Mobile App Audit

Primary objective:

- Validate mobile secret lifecycle and local-device hardening controls.

Execution gate:

- This audit starts only after Android/iOS app artifacts are delivered and Phase 7 items are complete.

Expected scope once delivered:

- Keystore/secure enclave wrapping model
- Biometric unlock and fallback paths
- Offline cache encryption
- Clipboard and screenshot controls
- Mobile autofill integration and intent/deeplink safety

### 5) Backend API Audit

Primary objective:

- Verify backend authorization, validation, replay defense, and security-control correctness under adversarial input.

Primary code scope:

- `backend/routes/auth.js`
- `backend/routes/vault.js`
- `backend/routes/share.js`
- `backend/routes/emergency-access.js`
- `backend/routes/activity.js`
- `backend/middleware/auth.js`
- `backend/middleware/csrf.js`
- `backend/middleware/stepUp.js`

Key checks:

- Authn/authz boundary correctness
- IDOR and tenant/user isolation
- Rate-limit and brute-force handling
- CSRF and step-up enforcement coverage
- Replay defenses for sensitive flows

## Required Test Accounts

- `audit_owner_primary`: active 2FA + passkey, populated vault
- `audit_grantee_secondary`: emergency/share recipient workflows
- `audit_legacy_migration`: stale hash compatibility + session migration checks

## Required Test Data Sets

- Vault items across types (`login`, `card`, `identity`, `note`, `sshkey`, `apikey`)
- Share links in both modes (`recipient_key`, compatibility `link_key`)
- Emergency requests in states (`pending`, `approved`, `revoked`, `expired`)

## Required Deliverables From Auditor

1. Executive summary + risk rating
2. Full findings report with severity and exploitability
3. Reproduction steps and affected code/API path for each finding
4. Recommended remediation and compensating controls
5. Retest report and closure confirmation
6. Attestation letter of assessed scope and test window

## Pre-Audit Readiness Gate (Current)

1. Backend tests pass (`npm test` in `backend`)
2. Frontend build passes (`npm run build` in `frontend`)
3. Performance suite passes (`npm run test:performance:vault` in `backend`)
4. Security docs bundle ready:
   - `docs/security/SECURITY_WHITEPAPER_PUBLIC.md`
   - `docs/security/THREAT_MODEL.md`
   - `docs/security/CRYPTO_SPEC_V2.md`
   - `docs/security/INCIDENT_PLAYBOOK_HOOKS.md`

## Completion Criteria For Phase 10 #33

Phase 10 #33 can be marked complete only when:

1. Crypto audit report delivered and findings triaged
2. Web app pentest report delivered and findings triaged
3. Backend API audit report delivered and findings triaged
4. Browser extension audit completed after extension release
5. Mobile app audit completed after mobile release
