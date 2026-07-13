# Organization Workspace Final Roadmap (Deep Detailed)

Last Updated: 2026-05-20  
Scope: Organization Workspace only (no Personal Vault, no Admin Console mixing)

## Current Verdict

Organization workspace is already real and substantial:

- Organization creation and lifecycle
- Members, roles, groups
- Shared vaults and vault permissions
- Encrypted organization item envelopes
- Access grants and approval flows
- Policy engine
- Audit logs
- SSO/SCIM
- SIEM/integration delivery queue
- Device sessions
- Offboarding
- Continuity packages

Primary honest gap:

- Organization item crypto runtime is not yet fully independent end-to-end ORK/SVK/item-key execution.  
  A dedicated organization runtime layer must become the canonical path.

---

## Phase 1 - Independent Organization Crypto Runtime (Critical)

### Goal

Move to true hierarchy:

`Organization Root Key -> Shared Vault Key -> Per-item Key -> Encrypted item fields`

### Required work

- Build dedicated org crypto runtime contexts:
  - `OrganizationRootKeyContext`
  - `SharedVaultKeyContext`
  - `OrganizationItemKeyContext`
  - `OrganizationGrantContext`
- Ensure org item field decrypt does not rely on personal-vault-specific semantics.
- Per vault independent key state and independent unwrap path.
- Enforce member-scoped key access by vault permission.

### Done criteria

- Organization item decrypt works through organization runtime.
- Shared vault key is independent per vault.
- Per-item key unwrap path is enforced.
- Removed member cannot decrypt future rotated data.
- Cross-vault decrypt attempts fail.

### Implementation start log (done now)

- [x] Added dedicated frontend organization crypto runtime hook:  
  `frontend/src/hooks/useOrganizationItemCryptoRuntime.ts`
- [x] Refactored `OrganizationsPage` to use organization runtime abstraction instead of direct local item-envelope crypto helpers.
- [x] Updated item envelope flow to support optional organization binding metadata + AAD context in the runtime path.

---

## Phase 2 - Cryptographic Grant Package Hardening (Critical)

### Goal

Access grant should be encrypted key package, not only permission row.

### Required work

- Member-scoped grant envelope containing:
  - `orgId`, `vaultId`, `memberId`
  - `vaultKeyVersion`, `grantVersion`
  - permissions
  - expiry
  - `wrappedSharedVaultKey`
  - provenance digest
- Server stores encrypted grant package only.
- Validate grant scope, version, provenance, and revocation on every use.

### Done criteria

- Approval required before grant issuance.
- Revoked grants unusable.
- Old grant versions rejected.
- Wrong org/vault/member binding rejected.

---

## Phase 3 - Shared Vault Key Rotation Completion (Critical)

### Goal

Offboarding must trigger real vault key rotation workflow.

### Required work

- Offboard member -> revoke grants -> mark rotation required -> rotate SVK -> rewrap item keys -> reissue grants.
- Add rotation modes:
  - soft (rewrap)
  - hard (new item keys + re-encrypt)
  - emergency (force reauth/regrant)

### Done criteria

- Removed member cannot decrypt post-rotation updates.
- Old SVK cannot unwrap new item keys.
- Rotation progress + failure-safe rollback visible.

---

## Phase 4 - Organization Item AAD Binding (High)

### Goal

Block ciphertext swap and rollback attacks.

### Required work

Bind field-level AAD to context:

- `orgId`
- `vaultId`
- `itemId`
- `itemVersion`
- `fieldName`
- `itemType`
- `envelopeVersion`
- `keyVersion`
- `createdByMemberId`

### Done criteria

Add tests for tampering of each bound field and rollback rejection.

---

## Phase 5 - Cross-Vault Move Safety (High)

### Goal

Item move must enforce cryptographic domain transition.

### Required work

- Source SVK unwrap item key
- Rewrap item key with target SVK
- Increment version
- Audit old/new vault IDs
- Require approval for sensitive boundary transitions

### Done criteria

- Move without rewrap fails.
- Source/target key boundary remains strict.

---

## Phase 6 - Effective Access Resolver Hardening (High)

### Goal

Deterministic, explainable backend permission resolution.

### Required work

Compute final permission from:

- role
- direct permissions
- group permissions
- policies
- vault governance
- member status
- device approval
- approval/grant state

Apply deny precedence over allow.

### Done criteria

- Same resolver used by all sensitive endpoints.
- Pending/suspended/removed members blocked everywhere.
- Explainable decision output available.

---

## Phase 7 - Approval Anti-Bypass Hardening (High)

### Required work

- Multi-approver requirements for critical risk.
- Owner requirement for critical paths.
- No self-approval.
- Approval expiry and target binding.
- Re-validate approver status at issuance time.

### Done criteria

- Approval alone never grants access without grant issuance validation.
- Expired/invalidated approvals rejected.

---

## Phase 8 - Metadata Privacy Hardening (High)

### Required work

Protect sensitive metadata where possible:

- vault name/description
- custom labels
- integration secrets/tokens
- continuity metadata
- sensitive audit detail redaction

Never log plaintext secrets.

### Done criteria

- Metadata leak review documented.
- Secret redaction scanner tests pass.

---

## Phase 9 - Offboarding as Full Security Workflow (Critical)

### Required work

- Actor authorization + step-up
- Last owner safeguards
- Revoke grants/groups/direct permissions/sessions
- Mark affected vaults rotation-required
- Execute and log rekey workflow

### Done criteria

- Removed member blocked from org, vault, versions, future decrypt path.

---

## Phase 10 - Device and Session Governance (Medium-High)

### Required work

- Device trust state per org/member
- Sensitive actions require approved device
- Revoke device -> revoke org session
- New-device alerts

---

## Phase 11 - Endpoint-Level Policy Enforcement (High)

### Required work

Sensitive endpoints must call policy engine uniformly (reveal/export/grant/role/policy/rotation etc.).

### Done criteria

- Fixed decision order: deny -> approval -> step-up -> allow.
- Policy bypass tests pass.

---

## Phase 12 - SSO/SCIM Vendor-Grade Readiness (Medium-High)

### Required work

- SAML/OIDC hardened flows
- SCIM lifecycle + group sync correctness
- Break-glass account controls
- IdP cert rotation and outage-safe behavior

### Done criteria

- Okta/Entra/Google test matrices pass.

---

## Phase 13 - SIEM/Integrations Production Hardening (Medium)

### Required work

- HMAC signing
- secret rotation
- replay protection
- idempotent delivery
- retry + dead-letter + replay
- observability metrics

### Done criteria

- No silent delivery loss.
- Payload redaction and signature verification proven.

---

## Phase 14 - Tamper-Evident Audit Chain (High)

### Required work

- Append-only chain hash
- signed exports with integrity proof
- no normal update/delete path

### Done criteria

- Chain verification + missing event detection works.

---

## Phase 15 - Compliance Evidence Packs (Medium)

### Required work

- Access/offboarding/export/policy/SCIM/device/grant report set
- immutable event references
- attestation workflow with approval

---

## Phase 16 - Organization Security Center Maturity (Medium-High)

### Required work

- Client-side decrypted risk scanning
- backend stores aggregate counts only
- role-scoped visibility

---

## Phase 17 - Large-Scale Performance Hardening (Medium)

### Required work

- pagination and filters everywhere
- indexed queries
- background report jobs
- queue workers
- policy snapshot caching

Test scale:

- up to 10k members, 100k items, 1M audit logs, large SCIM + queue load.

---

## Phase 18 - Migration Framework (High pre-launch)

### Required work

- resumable, audited, rollback-safe envelope/version migrations
- per-vault migration progress visibility

---

## Phase 19 - Mandatory Security Test Matrix (Critical)

### Crypto tests

- wrong member/vault decrypt blocked
- tampered ciphertext/wrap hint fails
- revoked/old grant blocked
- move requires rewrap
- rotation blocks old grant

### Access tests

- pending/suspended/removed blocked
- deny overrides allow
- role scope respected

### Approval tests

- self-approval blocked
- expired approval blocked
- approval alone insufficient

### Offboarding tests

- full revoke chain + post-rotation block

### Integration tests

- SCIM deactivate enforcement
- SIEM retry/dead-letter/replay correctness

---

## Final Priority Order

### Priority 1 (must do first)

1. Independent ORK/SVK/item-key runtime crypto
2. Encrypted grant package hardening
3. Vault key rotation after offboarding
4. AAD binding for org item envelopes
5. Move-across-vault rewrap enforcement

### Priority 2 (enterprise security)

6. Effective permission resolver hardening
7. Approval anti-bypass rules
8. Metadata privacy hardening
9. Tamper-evident audit logs
10. Endpoint-level policy enforcement

### Priority 3 (business readiness)

11. SSO/SCIM vendor-grade behavior
12. SIEM provider-grade delivery
13. Security center scanner maturity
14. Compliance evidence packs
15. Large-scale performance tests

### Priority 4 (long-term maturity)

16. Envelope migration system
17. Key transparency and member key verification
18. External security audit
19. Enterprise runbooks
20. Bug bounty

---

## Target State

Current:

- Real multi-user security workspace with strong governance baseline

Target:

- True enterprise-grade zero-access organization vault system

Key statement:

- Organization is not weak, but must complete independent runtime crypto, grant cryptography, rekey guarantees, AAD binding, audit immutability, and endpoint policy enforcement to reach serious enterprise password manager maturity.
