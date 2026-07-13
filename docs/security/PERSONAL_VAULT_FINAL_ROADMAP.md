# Personal Vault Final Roadmap

Version: 2026-05-20  
Owner: ZeroKey Security Engineering  
Scope: Personal Vault only (no org/admin scope in this document)

## Current status
Personal Vault foundation is strong and aligned with real encrypted vault architecture:
- Client-side encryption + backend ciphertext storage
- Per-item key envelope model
- Quick unlock safeguards and lock cleanup
- Export step-up controls
- Activity logging + weak/reused/pwned visibility
- Trash/restore/purge lifecycle

Target now: move from strong encrypted baseline to production-grade trust-ready password manager.

## Phase 1 - Crypto hardening
- [x] 1. Ciphertext binding (AAD) for encrypted fields
  - Binding target: `userId + vaultId + itemId + itemType + fieldName + encryptionVersion`
  - Goal: prevent ciphertext swap across item/field contexts
- [x] 2. Nonce uniqueness strict enforcement
  - Fresh random nonce per encryption
  - Never reuse nonce with same key
  - Add regression test for nonce change on repeated update
- [x] 3. Per-item key rotation
  - Rotate item key, re-encrypt fields, update envelope, verify, commit
- [x] 4. Vault root key rotation
  - Re-wrap all item keys with new root material
- [x] 5. KDF profile upgrade system
  - Versioned Argon2 profile metadata + guided upgrade prompt

## Phase 2 - Browser/client attack protection
- [x] 6. Strict CSP policy hardening
- [x] 7. Trusted Types + import sanitization enforcement
- [x] 8. Dependency security lock + CI SCA policy
- [x] 9. Secure memory behavior hardening (auto-lock + cache cleanup)
- [x] 10. Clipboard protection upgrade

## Phase 3 - Authentication and unlock hardening
- [x] 11. Master password strength gate (zxcvbn + leaked password block)
- [x] 12. Account key model hardening + emergency kit
- [x] 13. Quick unlock strict policy
- [x] 14. Step-up for all high-risk actions

## Phase 4 - Vault data model hardening
- [x] 15. Metadata minimization
- [x] 16. Encrypted local search index policy
- [x] 17. Import security hardening
- [x] 18. Export security hardening

## Phase 5 - Recovery system
- [x] 19. Recovery key model (client-generated envelope)
- [x] 20. Emergency access workflow
- [x] 21. Recovery abuse protection
  - Includes: recovery start/failure/completion/cancel alerts, step-up-gated recovery-settings actions, and out-of-band webhook alert channel that can drive email relay delivery.

## Phase 6 - Browser extension roadmap
- [ ] 22. Chrome extension MVP
- [ ] 23. Autofill security rules
- [ ] 24. Domain matching + homoglyph defense

## Phase 7 - Mobile and device security
- [ ] 25. Android/iOS secure app layer
- [ ] 26. Trusted device management

## Phase 8 - Monitoring and audit
- [x] 27. Personal activity log expansion
  - Includes: `vault_unlocked`, `vault_item_created`, `vault_password_revealed`, `vault_password_copied`, `vault_export_started`, `vault_export_completed`, `new_device_login`, `recovery_settings_changed`, `master_key_rotated`, and `vault_root_key_rotated`.
- [x] 28. Risk dashboard improvements
  - Security score now includes: weak passwords, reused passwords, pwned passwords, old passwords, missing 2FA coverage, inactive accounts, duplicate domains, and unsecured HTTP URLs.

## Phase 9 - Testing roadmap
- [x] 29. Crypto test suite expansion
  - Added coverage for wrong master password decrypt failure, wrong item key decrypt failure, tampered ciphertext failure, tampered nonce failure, tampered AAD failure, nonce rotation on update, legacy item migration flow, and lock-time decrypt guard enforcement.
- [x] 30. Security behavior test suite expansion
  - Added coverage for XSS sink guardrails, locked-vault decrypt refusal, export step-up gate, soft-deleted item update rejection, cross-user vault access denial, and quick-unlock failure payload clearing.
- [x] 31. Performance scale tests
  - Added scale coverage for 1k/5k/10k vault items, 50k activity logs, large import burst, large export materialization, and slow-mobile Argon2 calibration behavior with explicit runtime budgets.

## Phase 10 - Trust and launch readiness
- [x] 32. Public security whitepaper finalization
- [ ] 33. Independent security audits
  - Audit program and mandatory minimum scope finalized (`crypto`, `web app pentest`, `browser extension`, `mobile app`, `backend API`) with kickoff artifacts (`INDEPENDENT_AUDIT_EXECUTION_PLAN`, outreach template, handoff bundle script); third-party execution and signed reports pending.
- [ ] 34. Bug bounty rollout
  - Rollout framework and public disclosure artifacts finalized (private bounty -> public disclosure -> paid bounty); operational launch and payout execution pending.

## Final priority list (top-10)
1. AAD binding for encrypted fields
2. Nonce uniqueness tests
3. Per-item key rotation
4. Vault root key rotation
5. Strict CSP + Trusted Types
6. Metadata minimization
7. Encrypted export + safe import
8. Recovery key + emergency kit
9. Chrome extension with phishing-safe autofill
10. Independent crypto/security audit

## Execution start log
- 2026-05-18: Roadmap doc formalized and tracked in repo.
- 2026-05-18: Phase-1 implementation started (AAD-capable encryption path + nonce safety test coverage in progress).

## Execution progress (today)
- Implemented: AES-GCM `additionalData` support in vault crypto helpers (`encryptSecretWithKey` / `decryptSecretWithKey` path).
- Implemented: New personal-vault item creation path now supports client-generated `clientItemId` for stable binding before POST.
- Implemented: Field-level AAD binding integration for vault create/edit/clone/import flows.
- Implemented: AAD-aware decrypt path in Personal Vault + Security-facing dashboard surfaces (overview, advisor, security report, travel mode, secret sharing, import/export readers).
- Added: `backend/tests/vault-aad-nonce-hardening-check.js` for AAD mismatch + field-swap failure + nonce uniqueness regression coverage.
- Added: Vault key rotation menu action + re-encrypt flow in Personal Vault UI, with server-side activity classification (`vault_item_key_rotated`) and regression coverage in `backend/tests/vault-encryption-check.js`.
- Implemented: Full vault root-key rollover flow (`/api/auth/vault-root-key/rotate`) with step-up gate, per-item envelope completeness enforcement, atomic envelope rewrite, and root wrap replacement for both unlock and recovery paths.
- Implemented: Settings UI control for root-key rollover (requires current key + recovery key) and client-side zero-plaintext envelope rewrap payload generation.
- Implemented: KDF profile status model (`current/target Argon profile`, wrap profile, created/updated timeline, version metadata) exposed from auth responses and `/api/auth/kdf/profile/status`.
- Implemented: Guided KDF upgrade hint now triggers for both profile-version and wrap-profile drift; backend upgrade route now supports wrap-only hardening upgrades.
- Implemented: Settings page now renders live KDF posture telemetry (algorithm, versions, wrap profile, and status badge).
- Implemented: Strict CSP hardening baseline (`default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, and locked `connect-src`) in backend middleware + frontend deployment header templates.
- Implemented: Trusted Types directives in CSP (`trusted-types zerokey default` + `require-trusted-types-for 'script'`) across backend headers and frontend deployment header templates.
- Implemented: Frontend Trusted Types policy bootstrap (`zerokey` + `default`) with best-effort HTML/script URL sanitization guards.
- Implemented: Import sanitization hardening for all parsed values (control/bidi cleanup + bounded cell-length normalization) before mapping vault items.
- Implemented: Removed direct `dangerouslySetInnerHTML` path from shared chart UI utility and replaced with text-node CSS injection.
- Added: CSP regression assertions in backend integration hardening checks and stricter frontend header-template verification rules.
- Added: Integration regression coverage for login KDF status payload and dedicated KDF profile status endpoint.
- Implemented: Dependency lockfile policy verifier (`scripts/verify-lockfile-policy.cjs`) enforcing npm lockfile v3, registry-only package resolution, integrity-hash presence, and disallowed direct dependency source specs.
- Implemented: Frontend/backend security SCA scripts (`security:lockfile`, `security:audit:prod`, `security:sca`) plus CI workflow gate (`.github/workflows/dependency-sca.yml`) for pull-request/push dependency checks.
- Implemented: Production dependency remediation for high/critical audit findings (frontend `axios`/`jspdf` upgrade with secure override pins; backend `path-to-regexp` secure override), followed by clean prod audit results.
- Implemented: Vault lock runtime cleanup hardening in context layer (item-key cache clear, pwned-check cache clear, clipboard timer cancel + immediate tracked-clipboard purge, and vault-lock event dispatch for UI hygiene).
- Implemented: Browser-close/session-exit auto-lock hooks (`pagehide` + `beforeunload`) in dashboard shell to guarantee vault lock state and memory cleanup on tab close/navigation.
- Implemented: Personal vault lock-state sanitization in UI state (decrypted item list, search/filter state, copied/reveal maps, form payloads, TOTP preview state, and pwned status maps reset when vault locks).
- Implemented: Clipboard hardening upgrade with selectable purge timeout (`10s/30s/60s`, default `30s`) in settings and local preference persistence.
- Implemented: Clipboard security guardrails (`require user activation`, permission-failure warning event + UI toast pipeline, and fallback-warning telemetry) in secure copy helper.
- Implemented: Safe purge semantics now clear clipboard only when current clipboard value still matches the tracked sensitive value; avoids overwriting newer user clipboard content.
- Implemented: Vault secret reveal hygiene improvement by auto-hiding visible secret fields immediately when copy action is invoked.
- Implemented: Recovery abuse-protection signals now generate user-facing security notifications on recovery unlock failure, recovery start, recovery reset failure, and recovery completion.
- Implemented: Recovery incident-response cancel path (`POST /api/auth/recovery/cancel-active`) with step-up gate (`recovery_settings_change`), recovery audit/event logging, and Settings UI control for active recovery challenge cancellation.
- Added: Regression coverage for recovery-cancel hardening (step-up gate assertion in `backend/tests/integration-hardening-check.js` and end-to-end cancel-before-reset validation in `backend/tests/recovery-e2e-check.js`).
- Implemented: Recovery notifications now fan out to out-of-band signed security webhook channel (`zerokey_recovery` source) with recipient routing metadata, enabling external email/SOC relay workflows for recovery incidents.
  - Config: `SECURITY_ALERT_WEBHOOK_URL` + `SECURITY_ALERT_WEBHOOK_SECRET` (+ optional `SECURITY_ALERT_WEBHOOK_KEY_ID`, `SECURITY_ALERT_TIMEOUT_MS`).
- Implemented: Phase 8 activity expansion for Personal Vault with explicit timeline events for vault unlock, password reveal/copy, export start/completion, first-time device login, and recovery-settings changes (while preserving metadata redaction and no plaintext secret logging).
- Implemented: Phase 8 risk dashboard expansion in Watchtower with weighted score + action list for weak/reused/pwned, old-password age, missing 2FA coverage, inactive accounts, duplicate-domain clusters, and HTTP URL findings; deep scan activity payload now carries all expanded risk counters.
- Implemented: Phase 9 crypto test expansion across `vault-encryption-check`, `vault-aad-nonce-hardening-check`, and new `vault-lock-decrypt-clear-check` regression coverage.
- Implemented: Phase 9 security behavior test expansion in `vault-security-behavior-check` with API and frontend hardening assertions for XSS, lock-state decrypt guard, step-up gates, ownership isolation, soft-delete immutability, and quick-unlock payload clearing.
- Implemented: Phase 9 performance scale suite in `vault-performance-scale-check` and dedicated command `npm run test:performance:vault` to validate vault/API performance at large dataset sizes (1k/5k/10k items, 50k activity logs, import/export load, slow mobile profile calibration).
- Implemented: Nightly GitHub Actions CI workflow (`.github/workflows/nightly-vault-performance.yml`) to run the vault performance scale suite on schedule plus manual trigger, with isolated SQLite bootstrap and CI-only secrets.
- Implemented: Public-facing security whitepaper draft (`docs/security/SECURITY_WHITEPAPER_PUBLIC.md`) with explicit answers for backend storage visibility, unlock flow, DB-leak impact, device-compromise impact, and encrypted vs non-encrypted metadata boundaries.
- Implemented: Independent audit scope package update in `docs/security/EXTERNAL_AUDIT_SCOPE.md` with five mandatory audits, readiness matrix, execution gates, and completion criteria for truthful closeout tracking.
- Implemented: Independent audit execution kickoff package (`docs/security/INDEPENDENT_AUDIT_EXECUTION_PLAN.md`, `docs/security/AUDITOR_OUTREACH_EMAIL_TEMPLATE.md`, and `scripts/build-audit-handoff.ps1`) so vendor onboarding can start immediately.
- Implemented: Bug bounty program package (`docs/security/BUG_BOUNTY_ROLLOUT.md`), public vulnerability disclosure policy (`docs/security/VULNERABILITY_DISCLOSURE_POLICY.md`), and website disclosure endpoint artifact (`frontend/public/.well-known/security.txt`) for staged launch readiness.
- Verified: Authenticated master-key wrap rotation and vault root-key rollover flow work end-to-end (old auth secret rejected, new auth secret accepted, key version increment, root key replacement, and envelope migration across active + trash items).
- Verified: `frontend npm run build` pass, `backend node tests/vault-encryption-check.js` pass, `backend node tests/vault-aad-nonce-hardening-check.js` pass, `backend node tests/recovery-e2e-check.js` pass, `backend node tests/integration-hardening-check.js` pass, and full backend test chain (`package.json` test commands) pass in sequential execution.
