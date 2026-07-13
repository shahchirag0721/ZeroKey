# Organization Whitepaper Implementation Status

Date: 2026-04-03  
Scope: Current repository implementation snapshot

## Implemented in this pass

1. Navigation aligned to enterprise IA
- Organization sidebar reduced to:
  - Overview
  - Access
  - Vaults
  - Security
  - Identity & Lifecycle
  - Settings (pinned)
- Sub-workflows remain accessible through section tabs/cards.

2. Section mapping aligned to whitepaper structure
- Access includes invite/revoke and approvals workflows.
- Security includes policy engine workflow with policies/reports/audit.

3. Organization shared-item payload encryption path hardened (frontend)
- New payload envelope format for shared item secret fields:
  - `organization-item-envelope-v2`
  - AES-GCM encrypted fields (title, username, password, url, notes, totpSeed)
- Create/Update item now sends encrypted envelope ciphertext.
- List/Version loaders decrypt v2 envelopes client-side using unlocked vault context.
- Legacy payload parsing remains as fallback for existing rows.

4. Backend v2 payload enforcement added
- Organization item create/update now validate strict v2 ciphertext envelope shape.
- Wrapped item key payload now validated against v2 wrap-hint or approved legacy wrap envelope kinds.
- Move-item rewrap input now validated when provided.

5. Runtime audit tooling added for rollout safety
- Added `npm --prefix backend run audit:org-item-envelope-v2`.
- Script scans organization items + versions and classifies payload shape (`v2_ok`, legacy, unknown) with samples.
- Enables controlled migration planning before disabling all legacy reads.

6. Frontend API contract tightened for zero-access item writes
- Removed fallback plaintext payload generation for org item create/update API calls.
- Encrypted ciphertext + wrapped key are now mandatory in client contract.
- Move flow now always supplies v2 wrap hint when rewrapping between vaults.

7. Organization key hierarchy registry + rotation state implemented
- Org private metadata now stores a normalized key hierarchy registry (`schemaVersion`, ORK state, per-vault key states, item envelope requirements).
- Org creation now bootstraps hierarchy metadata for default vault key domain.
- New API: `GET /api/orgs/:orgId/security/key-hierarchy` (scoped for active members; non-privileged users see only accessible vaults).
- New API: `POST /api/orgs/:orgId/vaults/:vaultId/rotate-key-state` (owner/admin + step-up).
- Offboarding now marks affected vault key states as `rotation_required` when rotation is requested.
- Shared Vault UI now includes Vault Key State card (version/status/rotate trigger).

8. ORK/SVK/IK provenance binding implemented (end-to-end control-plane verification)
- `POST /api/orgs/:orgId/grants` now requires v2 grant envelope provenance and verifies:
  - org/vault/member scope
  - hierarchy schema version
  - ORK key version
  - SVK (vault key) version
  - grant version monotonic binding
- Verified grant envelope digest is persisted in vault key-state metadata (`grantProvenanceDigest`, version/issued fields).
- Item create/update/move (with wrap) now require v2 wrap-hint binding and verify:
  - org/vault scope
  - hierarchy schema + ORK + SVK versions
  - grant version
  - latest grant provenance digest (when present)
- Frontend grant issuance now generates v2 provenance envelope; item wrap-hints now carry binding fields from live key hierarchy.

9. Schema-level envelope tagging + reconciliation tooling implemented
- Organization item/grant write paths now persist envelope tags explicitly from runtime payloads:
  - `ciphertextVersion`, `ciphertextKind`
  - `wrapHintVersion`, `wrapHintKind`
  - `grantEnvelopeVersion`, `grantEnvelopeKind`, `grantEnvelopeScope`
- Added envelope-tag reconciliation script:
  - `npm --prefix backend run audit:org-envelope-tags` (dry-run)
  - `npm --prefix backend run migrate:org-envelope-tags` (apply)
- Script backfills tag fields for:
  - `organization_items`
  - `organization_item_versions`
  - `organization_access_grants`

10. Legacy org item ciphertext -> v2 envelope migration command implemented
- Added optional migration command for org shared-item payloads:
  - `npm --prefix backend run audit:org-item-envelope-v2-migration` (dry-run)
  - `npm --prefix backend run migrate:org-item-envelope-v2` (apply)
- Migration converts only payloads that can be safely reshaped into:
  - `organization-item-envelope-v2`
- Rows that require client-side re-encryption are reported explicitly:
  - `requires_client_reencrypt_plain_fields`
  - `missing_encrypted_field_envelopes`
  - `non_base64_payload` / `base64_non_json_payload`

11. Governance depth expanded with policy-engine rule persistence
- Added backend APIs:
  - `GET /api/orgs/:orgId/policy-engine/rules`
  - `PUT /api/orgs/:orgId/policy-engine/rules` (step-up protected)
- Policy engine rules now persist in org private metadata with normalized schema:
  - scope (`organization|role|group|vault`)
  - conditions (field/operator/value)
  - actions (require_step_up, require_approval, block_action, etc.)
- Organization UI now has a dedicated Policy Engine surface:
  - rule list, enable/disable, remove
  - advanced rule draft builder
  - save/load workflow with audit logging

12. Identity lifecycle depth expanded with provisioning event workflows
- Added backend APIs:
  - `GET /api/orgs/:orgId/identity/provisioning-events`
  - `POST /api/orgs/:orgId/identity/scim-sync-now`
- Identity setting updates now emit provisioning-config activity events.
- SCIM sync now updates identity sync timestamps and writes structured provisioning events.
- Organization UI identity tab now uses dedicated provisioning logs:
  - provider/status/search filters
  - refresh controls
  - enriched status badges + event details

13. Approval workflow depth expanded with risk-matrix + decision pipeline
- Added backend APIs:
  - `GET /api/orgs/:orgId/approvals/config`
  - `PUT /api/orgs/:orgId/approvals/config` (step-up protected)
  - `GET /api/orgs/:orgId/approvals/queue`
  - `POST /api/orgs/:orgId/approvals/grants/:memberId/:vaultId/decision`
- Queue now returns:
  - risk level (`low|medium|high|critical`)
  - required approvals and current counters
  - owner requirement state
  - escalation timestamp/status
  - actor decision eligibility and per-risk role gates
- Organization UI approvals tab now includes:
  - editable risk matrix (required approvals, allowed roles, escalation, owner requirement)
  - matrix save flow (step-up compatible)
  - decision workflow (approve/deny) with queue state transitions
  - issuance handoff when request becomes ready

14. Server-side report template + schedule execution implemented
- Added backend APIs:
  - `GET /api/orgs/:orgId/reports/templates`
  - `PUT /api/orgs/:orgId/reports/templates`
  - `GET /api/orgs/:orgId/reports/schedules`
  - `PUT /api/orgs/:orgId/reports/schedules` (step-up protected)
  - `POST /api/orgs/:orgId/reports/generate`
  - `POST /api/orgs/:orgId/reports/schedules/:scheduleId/run-now`
- Reporting config now persists template/schedule settings in org private metadata.
- Organization UI reports tab now includes:
  - extended report types
  - target-type filter
  - template save/apply controls
  - weekly schedule create flow
  - run-now execution per schedule
  - local/server report source visibility

15. Identity provider connectivity hardening baseline added
- Added backend API:
  - `POST /api/orgs/:orgId/identity/providers/test` (step-up protected)
- Performs controlled endpoint connectivity checks (status, latency, http code) and logs identity events.
- Organization UI identity tab now includes provider endpoint test action + result panel.

16. SCIM connector execution adapter implemented (live + fallback)
- Upgraded backend API:
  - `POST /api/orgs/:orgId/identity/scim-sync-now`
- SCIM sync now supports a live connector mode with:
  - endpoint normalization + validation
  - optional runtime auth adapters (`authorization_header`, `bearer`, `basic`)
  - timeout / page-size / max-pages controls
  - paginated `Users` + `Groups` collection pulls
  - warning mode for optional group endpoint unavailability
  - structured sync error payloads and enriched audit metadata
- Legacy counter-payload mode remains as fallback for non-live environments.
- Organization UI identity tab now sends connector-based sync calls and supports optional runtime auth header input (not persisted).

## Still pending for full whitepaper parity

1. Enterprise connector completeness (future hardening):
- vendor-specific SSO/SCIM adapters (Okta/Azure AD/Google/JumpCloud) with mapper presets and retry queues are future enhancement items.
