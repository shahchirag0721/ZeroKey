# ZeroKey Admin Console v3 Final System Design and Roadmap (2026-05-21)

Scope: Admin Panel / Admin Console only (no Personal Vault or Organization runtime crypto details except governance boundaries).

## Final Verdict

Admin Console ban sakta hai, aur strong ban sakta hai.  
Current base already real hai: dedicated route/API, delegated personas, billing/identity/audit/continuity/SIEM surfaces, reconciliation, signed webhook handling, and regression tests.

Core security rule:

```text
Admin can govern the system.
Admin cannot silently decrypt all user secrets.
```

## Security Boundary

Admin Console ka kaam:

```text
access governance
policy administration
identity (SSO/SCIM) operations
audit and evidence workflows
billing and reconciliation governance
SIEM and monitoring controls
continuity and recovery governance
```

Admin Console ka kaam nahi:

```text
raw master password read
raw vault/root/shared key read
silent decrypt-all backdoor
hidden plaintext support override
non-audited privileged mutation
```

## Competitor-Driven Design Lessons

- Bitwarden pattern: policy controls, event logs, SCIM, SSO, SIEM/export, enterprise roles.
- 1Password pattern: audit log depth, events reporting, policy/rule visibility, admin monitoring.
- LastPass pattern: user lifecycle + directory/SSO control center.
- Proton Pass pattern: privacy-first business admin + SSO/SCIM.
- OWASP pattern: deny-by-default authz, least privilege, step-up for sensitive changes, structured logging and redaction.

Use these as benchmark direction, not copy-paste implementation.

## Target Architecture

```text
ZeroKey Admin Console v3

Frontend:
- Admin shell
- Organization selector
- Control Plane Dashboard
- Members and Delegated Roles
- Groups and Role Groups
- Policy Engine
- Approvals and Exceptions
- Identity / SSO / SCIM
- Audit and Reports
- Recovery and Continuity
- Billing
- SIEM / Monitoring
- Security Center
- System Health

Backend:
- adminAccessResolver
- adminPersonaService
- adminPolicyService
- adminApprovalService
- adminAuditLedger
- adminBillingService
- billingWebhookService
- adminIdentityService
- adminScimService
- adminSiemService
- adminContinuityService
- adminSecretStore
- adminEvidenceService
- adminIncidentService
```

## 1) Admin Access Resolver (Critical First)

Single authoritative decision engine:

```text
session valid?
membership active?
base role?
delegated personas?
tab/capability allowlist?
device trust state?
step-up freshness?
policy decision?
approval requirement?
final allow/deny?
```

Decision object target:

```json
{
  "actorUserId": "user_123",
  "orgId": "org_456",
  "membershipStatus": "active",
  "baseRole": "manager",
  "delegatedPersonas": ["identity_admin"],
  "allowedTabs": ["members", "identity", "audit"],
  "allowedCapabilities": ["identity.write", "members.read"],
  "blockedCapabilities": ["billing.write", "policy.write"],
  "requiresStepUp": false,
  "requiresApproval": false,
  "decision": "allow"
}
```

Hard rules:

```text
pending/suspended/removed membership => no admin access
member/guest => no admin by default
auditor_admin => read-only baseline
billing_admin => billing read baseline
identity_admin => identity/member scope baseline
owner => broad access, still step-up on critical actions
```

## 2) Delegated Persona Safety

Personas:

```text
security_admin
identity_admin
helpdesk_admin
auditor_admin
billing_admin
continuity_admin
```

Mandatory guardrails:

```text
no self-upgrade
step-up required for assignment
owner approval for high-risk persona
dual-control for critical persona
reason required
optional expiry (1h/1d/7d)
quarterly access review
persona change always audit logged
```

## 3) Step-Up and Dual Control

Step-up required actions:

```text
persona assignment/template apply
role change
member suspend/remove
policy/config change
identity provider changes
SCIM sync run
SIEM secret/destination changes
billing subscription/invoice mutation
provider snapshot import
continuity package mutation
audit export
org archive/delete
```

Dual-control required examples:

```text
owner transfer
security_admin assignment
break-glass/continuity activation
disable strong admin auth controls
bulk high-risk member actions
billing provider migration
SIEM disable
audit retention reduction
```

## 4) No Decrypt-All Invariant

Permanent guarantees:

```text
admin routes never return user master password
admin routes never return raw vault/root/shared keys
admin console cannot silently decrypt personal/shared secrets
support/helpdesk cannot use hidden plaintext bypass
high-risk reveal/export requires policy + step-up + audit
```

Automated checks:

```text
response scanner for:
password, totpSecret, privateKey, vaultKey, rootKey,
sharedVaultKey, rawSecret, clientSecret, apiToken
```

## 5) Backend Modularization Plan

Target module split:

```text
backend/admin/
  admin.routes.js
  adminAccessResolver.js
  adminCapabilityMatrix.js
  adminPersonaService.js
  adminPersonaTemplateService.js
  adminPolicyService.js
  adminApprovalService.js
  adminAuditLedger.js
  adminEvidenceService.js
  adminIdentityService.js
  adminScimService.js
  adminSiemService.js
  adminBillingService.js
  billingWebhookService.js
  adminContinuityService.js
  adminSecretStore.js
  adminDeviceTrustService.js
  adminIncidentService.js
```

Pipeline for every sensitive admin mutation:

```text
1. authenticateSession
2. requireActiveMembership
3. resolveAdminAccessContext
4. tab check
5. capability check
6. policy check
7. step-up check
8. approval check
9. input validation
10. execute mutation
11. append audit event
12. enqueue SIEM event
13. return redacted payload
```

## 6) Data Model Evolution

Move high-risk admin state from broad protected JSON toward normalized tables:

```text
AdminDelegatedPersona
AdminDelegatedPersonaTemplate
AdminCapabilitySnapshot
AdminAccessReview
AdminPolicyChange
AdminApprovalRequest
AdminApprovalDecision
AdminAuditEvent
AdminAuditHashChain
AdminEvidencePack
AdminBillingSubscription
AdminBillingInvoice
AdminBillingReconciliationRun
AdminBillingWebhookEvent
AdminBillingProviderSync
AdminProviderSnapshotImport
AdminIdentityProviderConfig
AdminScimSyncRun
AdminProvisioningEvent
AdminSiemDestination
AdminSiemDelivery
AdminContinuityPackage
AdminBreakGlassAccount
AdminSecretReference
AdminIncidentCase
```

## 7) Tamper-Evident Audit Ledger

Event shape target:

```json
{
  "eventId": "evt_123",
  "orgId": "org_1",
  "actorUserId": "user_1",
  "actorMemberId": "mem_1",
  "action": "admin.persona.assigned",
  "targetType": "member",
  "targetId": "mem_2",
  "riskLevel": "critical",
  "policyDecisionId": "poldec_1",
  "approvalId": "appr_1",
  "stepUpId": "step_1",
  "reason": "Temporary identity migration",
  "ipHash": "hash",
  "deviceId": "dev_1",
  "createdAt": "timestamp",
  "previousHash": "hash",
  "eventHash": "hash",
  "chainHash": "hash"
}
```

Chain model:

```text
eventHash = hash(canonicalEvent)
chainHash = hash(previousChainHash + eventHash)
```

Rules:

```text
no silent delete/edit
correction and redaction only as explicit events
signed exports
same event id across audit and SIEM
```

## 8) Billing Governance Maturity

Current base is real (state, invoices, reconciliation, provider import, signed webhooks).  
Current normalized-storage direction:

```text
AdminBillingSubscription
AdminBillingInvoice
AdminBillingWebhookEvent
AdminBillingReconciliationRun
AdminBillingProviderSync
```

Implemented behavior target:

```text
billing reads prefer normalized tables
legacy protected metadata is migrated on read
admin billing mutations update normalized tables + compatibility metadata mirror
external billing webhooks update normalized tables + compatibility metadata mirror
tests assert table-backed persistence, not only API response shape
```

Pending production depth:

```text
provider adapters
provider-settled refund execution
advanced proration provider reconciliation
jurisdiction-specific tax/GST filing rules
customer portal integration
webhook secret rotation
contract-level provider tests
```

Providers target:

```text
Stripe
Razorpay
Paddle
Chargebee
```

## 9) Identity / SSO / SCIM Maturity

Target features:

```text
SAML + OIDC
SCIM v2
domain verification
JIT provisioning
group/role mapping
cert rotation
break-glass protection
dry-run + delta sync + error queue
```

Provider targets:

```text
Okta
Microsoft Entra ID
Google Workspace
JumpCloud
OneLogin
```

## 10) SIEM / Monitoring Maturity

Provider targets:

```text
Splunk HEC
Microsoft Sentinel
Datadog
Elastic
S3/GCS export
custom webhook
```

Security controls:

```text
HMAC signing
timestamp freshness
replay protection
key-id based secret rotation
payload redaction
dead-letter + replay
delivery health metrics
```

## 11) Continuity / Break-Glass Governance

Rules:

```text
encrypted continuity package only
no plaintext recovery material in admin backend
activation requires step-up + dual approval
owner notification and time-bound activation
full audit + SIEM trace
minimum 2 break-glass owners
quarterly break-glass drill
```

## 12) Admin Secret Store

Secret classes:

```text
SCIM token
OIDC client secret
SAML private/cert material
SIEM webhook secret
billing provider secret
support integration token
```

Storage/display rules:

```text
encrypt at rest
never return full secret after initial create
show only suffix (last 4)
explicit rotate/revoke flow
log redaction mandatory
```

## 13) Admin UI Surface (Target)

```text
1. Control Plane Dashboard
2. Members and Delegated Roles
3. Role Groups
4. Policy Engine
5. Approvals and Exceptions
6. Identity / SSO / SCIM
7. Audit and Reports
8. Recovery and Continuity
9. Billing
10. Monitoring / SIEM
11. Security Center
12. System Health
13. Incident Response
14. Admin Settings
```

## 14) API Surface (Target)

```text
GET  /api/admin/organizations
GET  /api/admin/organizations/:orgId/overview

GET  /api/admin/organizations/:orgId/personas
PUT  /api/admin/organizations/:orgId/personas/:memberId
GET  /api/admin/organizations/:orgId/persona-templates
PUT  /api/admin/organizations/:orgId/persona-templates/:templateId
POST /api/admin/organizations/:orgId/personas/:memberId/apply-template
GET  /api/admin/organizations/:orgId/access-reviews
POST /api/admin/organizations/:orgId/access-reviews
GET  /api/admin/organizations/:orgId/access-reviews/:reviewId
GET  /api/admin/organizations/:orgId/access-reviews/:reviewId/export
POST /api/admin/organizations/:orgId/access-reviews/export/verify
POST /api/admin/organizations/:orgId/access-reviews/:reviewId/decisions
POST /api/admin/organizations/:orgId/access-reviews/:reviewId/close

GET  /api/admin/organizations/:orgId/policies
PUT  /api/admin/organizations/:orgId/policies
POST /api/admin/organizations/:orgId/policies/evaluate

GET  /api/admin/organizations/:orgId/reports/compliance
GET  /api/admin/organizations/:orgId/reports/compliance/export
POST /api/admin/organizations/:orgId/reports/compliance/export/verify
GET  /api/admin/organizations/:orgId/reports/compliance/control-mappings
PUT  /api/admin/organizations/:orgId/reports/compliance/control-mappings
GET  /api/admin/organizations/:orgId/reports/compliance/review-workflow
PUT  /api/admin/organizations/:orgId/reports/compliance/review-workflow
GET  /api/admin/organizations/:orgId/reports/compliance/attestations
POST /api/admin/organizations/:orgId/reports/compliance/attestations
GET  /api/admin/organizations/:orgId/reports/compliance/attestations/:attestationId
POST /api/admin/organizations/:orgId/reports/compliance/attestations/:attestationId/decision

GET  /api/admin/organizations/:orgId/identity
PUT  /api/admin/organizations/:orgId/identity
POST /api/admin/organizations/:orgId/scim/sync
POST /api/admin/organizations/:orgId/identity/test

GET  /api/admin/organizations/:orgId/audit
GET  /api/admin/organizations/:orgId/audit/export
GET  /api/admin/organizations/:orgId/audit/verify

GET  /api/admin/organizations/:orgId/billing
PUT  /api/admin/organizations/:orgId/billing/subscription
POST /api/admin/organizations/:orgId/billing/invoices
POST /api/admin/organizations/:orgId/billing/invoices/:invoiceId/status
GET  /api/admin/organizations/:orgId/billing/reconciliation
POST /api/admin/organizations/:orgId/billing/reconciliation/run
POST /api/admin/organizations/:orgId/billing/provider-sync/import
POST /api/billing/webhooks/:provider

GET  /api/admin/organizations/:orgId/siem
PUT  /api/admin/organizations/:orgId/siem/destinations/:id
POST /api/admin/organizations/:orgId/siem/test
POST /api/admin/organizations/:orgId/siem/replay/:deliveryId

GET  /api/admin/organizations/:orgId/continuity
POST /api/admin/organizations/:orgId/continuity/packages
POST /api/admin/organizations/:orgId/continuity/packages/:id/status
POST /api/admin/organizations/:orgId/break-glass/test
GET  /api/admin/organizations/:orgId/incidents
GET  /api/admin/organizations/:orgId/incidents/export
POST /api/admin/organizations/:orgId/incidents/export/verify
GET  /api/admin/organizations/:orgId/incidents/:incidentId/siem-correlation
POST /api/admin/organizations/:orgId/incidents
POST /api/admin/organizations/:orgId/incidents/:incidentId/assign
POST /api/admin/organizations/:orgId/incidents/:incidentId/events
POST /api/admin/organizations/:orgId/incidents/:incidentId/status
```

## 15) Validation Matrix

Every admin mutation:

```text
valid session
active membership
resolved admin access
tab/capability allow
device trust gate (if policy says)
policy gate
step-up gate (if high risk)
approval gate (if critical)
input/schema validation
secret redaction guard
reason capture (where required)
audit append
SIEM enqueue
```

## 16) Test Matrix

Must-have suites:

```text
access isolation tests
step-up enforcement tests
dual-control tests
audit immutability/signature tests
billing webhook/idempotency/reconciliation tests
identity last-owner + SCIM lifecycle tests
SIEM retry/replay/signature/redaction tests
no-decrypt invariant regression tests
```

## 17) Priority Roadmap

Priority 1 (must-do first):

```text
1. Central Admin Access Resolver
2. Dedicated Admin step-up wrapper
3. Persona assignment safety (no self-upgrade, reason, expiry)
4. Dual-control for critical actions
5. No decrypt-all invariant tests
6. Admin secret store + redaction scanner
7. Tamper-evident audit chain
```

Priority 2 (backend hardening):

```text
8. Normalize high-risk admin data tables
9. Endpoint-level policy enforcement
10. Admin device trust
11. Rate limits for bulk admin actions
12. Signed audit exports
13. SIEM signed sequence events
```

Priority 3 (SaaS readiness):

```text
14. Stripe/Razorpay/Paddle/Chargebee adapters
15. Billing webhook key rotation + schema validation
16. Okta/Entra/Google live SSO/SCIM connectors
17. SIEM provider-grade delivery
18. Evidence-pack export pipeline
```

Priority 4 (enterprise maturity):

```text
19. Incident response workflows
20. Break-glass quarterly drills
21. Large-tenant load testing (local harness implemented; external soak/pentest scale still pending)
22. External admin-console pentest (readiness verifier implemented; third-party execution still pending)
23. Public trust docs updates
24. Bug bounty alignment
```

## Final Security Promise

```text
Admin can control governance, policy, billing, identity, and evidence.
Admin cannot silently decrypt secrets.
All high-risk operations require step-up, approval (where needed), and auditable trails.
```

## Execution Progress (2026-05-21)

- Implemented: centralized admin access decision module at `backend/admin/adminAccessResolver.js`.
- Implemented: admin route integration now uses centralized access resolver for effective tab/capability/membership decisions.
- Implemented: dedicated admin step-up wrapper at `backend/admin/adminStepUp.js` with rollout modes:
  - `off`
  - `monitor` (default)
  - `enforce`
- Implemented: step-up wrapper wired to critical admin write routes (persona writes and billing writes).
- Implemented: delegated persona assignment safety guardrails:
  - mandatory assignment reason for persona grants
  - assignment expiry validation (invalid/past/too-far rejected)
  - no self-upgrade rule enforced for delegated persona mutations
- Implemented: delegated persona assignment metadata upgraded to structured record format:
  - `personas`
  - `reason`
  - `assignedAt`
  - `assignedByMemberId`
  - `expiresAt`
- Implemented: compatibility parsing in org workspace route layer for both legacy (`memberId => personas[]`) and v3 record-based persona metadata.
- Implemented: dual-control approval runtime for critical admin actions with metadata-backed approval lifecycle:
  - create approval request
  - second approver required (self-approval blocked)
  - one-time approval consumption on critical mutation
  - approval replay blocked after consume
- Implemented: critical-action dual-control gates (enforce mode):
  - `security_admin` delegated persona assignment
  - billing provider snapshot import
- Added admin approval APIs:
  - `GET /api/admin/organizations/:orgId/approvals`
  - `POST /api/admin/organizations/:orgId/approvals`
  - `POST /api/admin/organizations/:orgId/approvals/:approvalId/approve`
- Added regression coverage: `backend/tests/admin-stepup-wrapper-check.js`.
- Added regression coverage: `backend/tests/admin-dual-control-critical-actions-check.js`.
- Added regression coverage: `backend/tests/admin-no-decrypt-all-invariant-check.js` (recursive response scanner for sensitive-key leakage in admin APIs).
- Implemented: admin secret-store runtime (metadata-backed secret references) with step-up + capability-gated write flows:
  - `GET /api/admin/organizations/:orgId/secrets`
  - `POST /api/admin/organizations/:orgId/secrets`
  - `DELETE /api/admin/organizations/:orgId/secrets/:secretId`
- Implemented: normalized table-backed admin secret reference store (`AdminSecretReference`) for high-risk admin secret metadata.
- Implemented: legacy metadata-to-table migration path for secret references during admin write flows.
- Implemented: admin secret-list read fallback (table-first, metadata fallback) for backward compatibility during rollout.
- Implemented: normalized table-backed dual-control approval store (`AdminDualControlApproval`) for critical approval lifecycle.
- Implemented: dual-control metadata-to-table migration path and table-first reads for approvals API.
- Implemented: table-backed consume flow for security persona assignment and billing provider import critical actions.
- Implemented: admin redaction scanner utility at `backend/admin/adminRedaction.js` and integrated redacted audit metadata for secret-store writes.
- Added regression coverage: `backend/tests/admin-secret-store-redaction-check.js`.
- Expanded regression coverage: `backend/tests/admin-dual-control-critical-actions-check.js` now verifies normalized dual-control table persistence and legacy metadata-key cleanup.
- Implemented: admin tamper-evident audit chain append path for admin mutations via `logAdminActivity(...)` in `backend/routes/admin.js`.
- Implemented: per-event admin audit metadata chain payload:
  - `auditChain.v`
  - `auditChain.previousChainHash`
  - `auditChain.eventHash`
  - `auditChain.chainHash`
- Added regression coverage: `backend/tests/admin-audit-chain-hardening-check.js`.
- Expanded regression coverage in delegated persona tests for reason/expiry/self-upgrade validation paths.
- Added npm script: `npm run test:admin:stepup`.
- Added npm script: `npm run test:admin:dual-control`.
- Added npm script: `npm run test:admin:policy`.
- Added npm script: `npm run test:admin:rate-limit`.
- Added npm script: `npm run test:admin:audit-export`.
- Added npm script: `npm run test:admin:siem-sequence`.
- Added npm script: `npm run test:admin:no-decrypt-all`.
- Added npm script: `npm run test:admin:secret-store`.
- Added npm script: `npm run test:admin:audit-chain`.
- Implemented: normalized table-backed delegated persona assignment store (`AdminDelegatedPersonaAssignment`) and template store (`AdminDelegatedPersonaTemplate`) in `backend/admin/adminPersonaStore.js`.
- Implemented: delegated persona and template admin routes migrated to table-first reads/writes with legacy metadata migration/compatibility fallback.
- Implemented: admin access resolver delegated-persona lookup is now table-first with metadata fallback for rollout safety.
- Implemented: table-backed Admin Access Review workflow:
  - `AdminAccessReview` schema/table
  - `GET /api/admin/organizations/:orgId/access-reviews`
  - `POST /api/admin/organizations/:orgId/access-reviews`
  - `GET /api/admin/organizations/:orgId/access-reviews/:reviewId`
  - `GET /api/admin/organizations/:orgId/access-reviews/:reviewId/export`
  - `POST /api/admin/organizations/:orgId/access-reviews/export/verify`
  - `POST /api/admin/organizations/:orgId/access-reviews/:reviewId/decisions`
  - `POST /api/admin/organizations/:orgId/access-reviews/:reviewId/close`
- Implemented: access review snapshot freeze with active members, delegated personas, effective admin tabs/capabilities, stale-member flags, expiring/expired persona flags, and privileged/critical access counters.
- Implemented: access review reviewer decisions (`approve`, `revoke`, `needs_review`, `exception`) with per-member replacement semantics and audit logging.
- Implemented: signed access-review evidence export:
  - export kind: `zerokey-admin-access-review-export-v1`
  - signer action: `admin_access_review_export`
- Implemented: configurable Admin large-tenant load harness:
  - `backend/tests/admin-large-tenant-load-check.js`
  - default rehearsal: 300 active members and 40 delegated persona assignments
  - enterprise rehearsal knob: `ADMIN_LARGE_TENANT_MEMBER_COUNT=10000`
  - persona knob: `ADMIN_LARGE_TENANT_PERSONA_COUNT`
  - export payload guard knob: `ADMIN_LARGE_TENANT_EXPORT_MEMBER_LIMIT`
  - validates delegated persona listing, access-review snapshot creation, persisted review detail, signed export for bounded payloads, and no sensitive admin response leakage
- Implemented: Admin Access Review snapshot/persona-assignment scale cap raised to 10,000 active members for enterprise rehearsal coverage.
- Implemented: Admin Console external-audit/readiness verifier:
  - `backend/scripts/verify-admin-console-readiness.js`
  - checks required admin security modules, route surfaces, Prisma models, npm regression scripts, roadmap markers, and production/strict environment hardening
  - supports JSON evidence output with `--json`
  - supports hardened external-audit gate mode with `--production --strict`
- Added regression coverage: `backend/tests/admin-readiness-verifier-check.js`.
- Implemented: access review step-up/policy action registration:
  - `admin_access_review_create`
  - `admin_access_review_decision`
  - `admin_access_review_close`
  - `admin_access_review_export`
- Implemented: endpoint-level admin policy guard service at `backend/admin/adminPolicyService.js` with rollout mode:
  - `off`
  - `monitor` (default)
  - `enforce`
- Implemented: policy guard middleware on sensitive admin write endpoints (approvals, delegated persona writes, admin secret writes, billing writes).
- Implemented: enforce-mode policy decisions now block sensitive writes for:
  - `requireMfa` (fresh MFA step-up required)
  - `requireAdminPasskey` (owner/admin passkey step-up required)
  - `requireDeviceApproval` (trusted session device required)
- Implemented: dedicated admin device trust resolver at `backend/admin/adminDeviceTrustService.js`:
  - resolves trust from latest `activity_events` (`device_marked_trusted` / `device_marked_untrusted`)
  - defaults to trusted when no explicit trust event exists (current device trust model compatibility)
  - marks unknown/untrusted when session device is missing or invalid
- Implemented: admin policy enforcement now uses resolved device trust state (not only presence of `sessionDeviceId`) when `requireDeviceApproval` is enabled.
- Implemented: bulk admin action rate-limit service at `backend/admin/adminBulkRateLimitService.js` with rollout mode:
  - `off`
  - `monitor`
  - `enforce` (default)
- Implemented: action-scoped limiter profiles for admin bulk mutations:
  - `persona_bulk`
  - `billing_bulk`
- Implemented: bulk-action limiter middleware on high-impact admin mutation routes in `backend/routes/admin.js`:
  - delegated persona update
  - delegated persona template save/delete/apply
  - billing provider snapshot import
  - billing reconciliation run
- Implemented: signed admin audit export service at `backend/admin/adminAuditExportService.js`:
  - canonical payload hashing (`sha256` base64url digest)
  - `hmac-sha256` signature envelope
  - key-id support + previous-secret verification support
- Implemented: admin audit APIs in `backend/routes/admin.js`:
  - `GET /api/admin/organizations/:orgId/audit`
  - `GET /api/admin/organizations/:orgId/audit/export`
  - `POST /api/admin/organizations/:orgId/audit/verify`
- Implemented: audit export integrity summary with per-record audit-chain verification against expected hash-chain progression.
- Implemented: admin SIEM signed sequence service at `backend/admin/adminSiemSequenceService.js`:
  - monotonic per-org sequence numbers
  - chained SIEM event digests (`previousEventDigest` -> `eventDigest`)
  - `hmac-sha256` signature envelope with key-id + verify-secret rotation support
- Implemented: admin activity pipeline now appends `metadata.siemEvent` in `logAdminActivity(...)`:
  - `sequence`
  - `payloadDigest`
  - `eventDigest`
  - `signatureApplied`
  - `signatureAlgorithm`
  - `signatureKeyId`
  - `signature`
- Added regression coverage: `backend/tests/admin-policy-endpoint-enforcement-check.js`.
- Added regression coverage: `backend/tests/admin-bulk-action-rate-limit-check.js`.
- Added regression coverage: `backend/tests/admin-audit-export-signing-check.js`.
- Added regression coverage: `backend/tests/admin-siem-signed-sequence-check.js`.
- Expanded regression coverage in `backend/tests/admin-policy-endpoint-enforcement-check.js`:
  - verifies `requireDeviceApproval` blocks untrusted devices
  - verifies trusted-device event restores access
- Expanded regression coverage:
  - `backend/tests/admin-delegated-persona-hardening-check.js` now asserts normalized assignment table persistence across persona transitions.
  - `backend/tests/admin-delegated-persona-source-tree-check.js` now asserts normalized template + assignment persistence after template save/apply.
- Verified on 2026-05-22:
  - `npm run test:admin:stepup`
  - `npm run test:admin:dual-control`
  - `npm run test:admin:policy`
  - `npm run test:admin:no-decrypt-all`
  - `npm run test:admin:secret-store`
  - `npm run test:admin:audit-chain`
  - `node tests/admin-delegated-persona-hardening-check.js`
  - `node tests/admin-delegated-persona-source-tree-check.js`
  - `npm run prisma:validate`
- Verified on 2026-05-23:
  - `npm run test:admin:rate-limit`
  - `npm run test:admin:policy`
- Verified on 2026-05-24:
  - `npm run test:admin:audit-export`
  - `npm run test:admin:policy`
  - `npm run test:admin:siem-sequence`
  - `npm run test:admin:audit-chain`
- Implemented: provider-aware billing adapter at `backend/admin/adminBillingProviderAdapter.js` for:
  - `stripe`
  - `razorpay`
  - `paddle`
  - `chargebee`
  - `manual_import`
- Implemented: admin billing provider snapshot import now validates provider payload using adapter normalization before applying reconciliation state.
- Implemented: adapter supports both provider-event inputs and normalized snapshot inputs with compatibility-safe acceptance for explicit no-op snapshots.
- Implemented: stricter provider-event invoice signal guard for Stripe event normalization to block sparse event payloads from creating synthetic invoices.
- Implemented: billing webhook signature verification now supports signing-secret rotation in `backend/routes/billing.js` via:
  - `BILLING_WEBHOOK_SIGNING_SECRET`
  - `BILLING_WEBHOOK_PREVIOUS_SIGNING_SECRET`
  - `BILLING_WEBHOOK_SIGNING_SECRETS` (comma-delimited override)
- Implemented: billing webhook provider schema guardrails:
  - provider allowlist enforcement
  - stripe event-id shape guard (`evt_` prefix)
  - numeric validation for `amountPaidCents` when supplied
- Expanded regression coverage:
  - `backend/tests/admin-billing-provider-adapter-check.js`
  - `backend/tests/billing-webhook-settlement-check.js`
- Expanded route-level provider import coverage:
  - Stripe provider-event import
  - Razorpay provider-event import
  - Paddle provider-event import
  - Chargebee provider-event import
  - unsupported provider rejection
  - sparse provider-event payload rejection (`ADMIN_BILLING_PROVIDER_SNAPSHOT_EMPTY`)
- Implemented: Admin SIEM endpoint surface (table/capability/policy/step-up gated proxy wrappers) in `backend/routes/admin.js`:
  - `GET /api/admin/organizations/:orgId/siem`
  - `GET /api/admin/organizations/:orgId/siem/deliveries`
  - `GET /api/admin/organizations/:orgId/siem/dead-letter`
  - `PUT /api/admin/organizations/:orgId/siem/destinations/:provider`
  - `POST /api/admin/organizations/:orgId/siem/test`
  - `POST /api/admin/organizations/:orgId/siem/dead-letter/:deadLetterId/replay`
  - `POST /api/admin/organizations/:orgId/siem/replay/:deliveryId`
- Implemented: SIEM provider alias normalization for admin API compatibility:
  - `splunk`
  - `microsoft-sentinel`/`microsoftsentinel`/`sentinel`
  - `elastic`
  - `datadog`
  - `custom-webhook`/`customwebhook`/`webhook`
  - `audit-export-api`/`auditexportapi`
- Implemented: SIEM write/test/replay actions added to `ADMIN_STEP_UP_ACTIONS` for endpoint-policy sensitivity classification:
  - `admin_siem_destination_update`
  - `admin_siem_delivery_test`
  - `admin_siem_delivery_replay`
- Added regression coverage: `backend/tests/admin-siem-endpoints-proxy-check.js`.
- Expanded regression coverage in `backend/tests/admin-siem-endpoints-proxy-check.js` for:
  - dead-letter read/replay admin route surface
  - manager replay-forbidden authorization path
  - provider auth/signing secret rotation via admin SIEM destination route
  - no-plaintext secret leak assertions in admin SIEM destination responses
- Implemented: Admin Identity endpoint surface (capability/policy/step-up gated proxy wrappers) in `backend/routes/admin.js`:
  - `GET /api/admin/organizations/:orgId/identity`
  - `PUT /api/admin/organizations/:orgId/identity`
  - `POST /api/admin/organizations/:orgId/scim/sync`
  - `POST /api/admin/organizations/:orgId/identity/test`
- Implemented: SIEM/integration proxy helper generalized to support internal org route base-path overrides for additional admin control-plane surfaces.
- Added regression coverage: `backend/tests/admin-identity-endpoints-proxy-check.js`.
- Implemented: Admin Continuity endpoint surface (capability/policy/step-up gated proxy wrappers) in `backend/routes/admin.js`:
  - `GET /api/admin/organizations/:orgId/continuity`
  - `POST /api/admin/organizations/:orgId/continuity/packages`
  - `POST /api/admin/organizations/:orgId/continuity/packages/:packageId/status`
- Implemented: Admin break-glass readiness execution endpoint in `backend/routes/admin.js`:
  - `POST /api/admin/organizations/:orgId/break-glass/test`
  - coverage verification against identity break-glass account configuration
  - tamper-evident admin activity logging (`admin_break_glass_test_run`)
- Implemented: continuity + break-glass step-up/policy action registration in `backend/admin/adminStepUp.js`:
  - `admin_continuity_package_create`
  - `admin_continuity_package_status_update`
  - `admin_break_glass_test`
- Added regression coverage: `backend/tests/admin-continuity-endpoints-proxy-check.js`.
- Implemented: Admin Policy endpoint surface in `backend/routes/admin.js`:
  - `GET /api/admin/organizations/:orgId/policies`
  - `PUT /api/admin/organizations/:orgId/policies`
  - `POST /api/admin/organizations/:orgId/policies/evaluate`
- Implemented: policy update action registration in `backend/admin/adminStepUp.js`:
  - `admin_policy_update`
- Added regression coverage: `backend/tests/admin-policy-endpoints-proxy-check.js`.
- Implemented: Admin report/evidence endpoint surface in `backend/routes/admin.js`:
  - `GET /api/admin/organizations/:orgId/reports/evidence-packs`
  - `GET /api/admin/organizations/:orgId/reports/evidence-packs/:evidencePackId/export`
  - `POST /api/admin/organizations/:orgId/reports/evidence-packs/export/verify`
  - `GET /api/admin/organizations/:orgId/reports/evidence-packs/automation`
  - `PUT /api/admin/organizations/:orgId/reports/evidence-packs/automation`
  - `POST /api/admin/organizations/:orgId/reports/evidence-packs/generate`
  - `POST /api/admin/organizations/:orgId/reports/generate`
- Implemented: Organization signed evidence-pack export pipeline:
  - `GET /api/orgs/:orgId/reports/evidence-packs/:evidencePackId/export`
  - `POST /api/orgs/:orgId/reports/evidence-packs/export/verify`
  - signer/verifier service: `backend/org/orgReportEvidenceExportService.js`
- Implemented: admin report/evidence step-up action registration in `backend/admin/adminStepUp.js`:
  - `admin_report_evidence_pack_automation_update`
  - `admin_report_evidence_pack_generate`
  - `admin_report_evidence_pack_export`
  - `admin_report_generate`
- Added regression coverage: `backend/tests/admin-report-evidence-endpoints-proxy-check.js`.
- Added regression coverage: `backend/tests/org-report-evidence-pack-export-signing-check.js`.
- Implemented: Admin report/compliance endpoint surface in `backend/routes/admin.js`:
  - `GET /api/admin/organizations/:orgId/reports/compliance`
  - `PUT /api/admin/organizations/:orgId/reports/compliance/control-mappings`
  - `GET /api/admin/organizations/:orgId/reports/compliance/review-workflow`
  - `PUT /api/admin/organizations/:orgId/reports/compliance/review-workflow`
  - `POST /api/admin/organizations/:orgId/reports/compliance/attestations`
  - `POST /api/admin/organizations/:orgId/reports/compliance/attestations/:attestationId/decision`
- Implemented: admin report/compliance step-up action registration in `backend/admin/adminStepUp.js`:
  - `admin_report_compliance_control_mappings_update`
  - `admin_report_compliance_review_workflow_update`
  - `admin_report_compliance_attestation_decision`
- Added regression coverage: `backend/tests/admin-report-compliance-endpoints-proxy-check.js`.
- Added npm script: `npm run test:admin:identity-endpoints`.
- Added npm script: `npm run test:admin:siem-endpoints`.
- Added npm script: `npm run test:admin:continuity-endpoints`.
- Added npm script: `npm run test:admin:policy-endpoints`.
- Added npm script: `npm run test:admin:report-evidence-endpoints`.
- Added npm script: `npm run test:admin:report-compliance-endpoints`.
- Added npm script: `npm run test:admin:large-tenant`.
- Added npm script: `npm run test:admin:readiness`.
- Added ops command: `npm run ops:verify:admin-readiness`.
- Added npm script: `npm run test:org:report-evidence-export`.
- Verified on 2026-05-25:
  - `node tests/billing-webhook-settlement-check.js`
  - `npm run test:admin:billing-adapter`
  - `node tests/admin-dual-control-critical-actions-check.js`
  - `node tests/admin-no-decrypt-all-invariant-check.js`
  - `node tests/admin-billing-provider-sync-import-check.js`
  - `npm run test:admin:siem-endpoints`
- Verified on 2026-05-27:
  - `npm run test:admin:siem-endpoints`
  - `npm run test:admin:siem-sequence`
  - `npm run test:admin:no-decrypt-all`
  - `npm run test:admin:policy`
  - `npm run test:admin:identity-endpoints`
- Verified on 2026-05-27 (continuity rollout):
  - `npm run test:admin:continuity-endpoints`
  - `npm run test:admin:identity-endpoints`
  - `npm run test:admin:siem-endpoints`
  - `npm run test:admin:policy`
  - `npm run test:admin:stepup`
- Verified on 2026-06-01 (policy endpoint rollout):
  - `npm run test:admin:policy-endpoints`
  - `npm run test:admin:policy`
  - `npm run test:admin:stepup`
  - `npm run test:admin:identity-endpoints`
  - `npm run test:admin:continuity-endpoints`
- Verified on 2026-06-01 (admin evidence pipeline rollout):
  - `npm run test:admin:report-evidence-endpoints`
  - `npm run test:admin:policy-endpoints`
  - `npm run test:admin:policy`
  - `npm run test:admin:stepup`
- Verified on 2026-06-01 (admin compliance workflow rollout):
  - `npm run test:admin:report-compliance-endpoints`
  - `npm run test:admin:report-evidence-endpoints`
  - `npm run test:admin:policy-endpoints`
  - `npm run test:admin:stepup`
- Verified on 2026-06-04 (admin large-tenant load harness rollout):
  - `npm run test:admin:large-tenant`
  - `npm run test:admin:access-review`
  - `npm run test:admin:no-decrypt-all`
  - `npm run prisma:validate`
- Verified on 2026-06-04 (admin external-audit readiness verifier rollout):
  - `npm run test:admin:readiness`
  - `npm run ops:verify:admin-readiness`
- Implemented: Admin compliance granular workflow endpoints:
  - `GET /api/admin/organizations/:orgId/reports/compliance/control-mappings`
  - `GET /api/admin/organizations/:orgId/reports/compliance/attestations`
  - `GET /api/admin/organizations/:orgId/reports/compliance/attestations/:attestationId`
- Implemented: admin-side filtering for compliance control mappings by framework, status, report type, and search text.
- Implemented: admin-side filtering for attestations by status, framework, report type, mapping, control, evidence pack, and search text.
- Implemented: attestation creation step-up/policy action registration:
  - `admin_report_compliance_attestation_create`
- Implemented: signed Admin compliance workflow export:
  - `GET /api/admin/organizations/:orgId/reports/compliance/export`
  - `POST /api/admin/organizations/:orgId/reports/compliance/export/verify`
  - export kind: `zerokey-admin-compliance-export-v1`
  - signer action: `admin_report_compliance_export`
- Verified on 2026-06-01 (evidence-pack export pipeline rollout):
  - `npm run test:org:report-evidence-export`
  - `npm run test:admin:report-evidence-endpoints`
  - `node tests/org-report-evidence-pack-automation-check.js`
  - `node tests/org-report-compliance-attestation-workflow-check.js`
  - `npm run test:admin:stepup`
- Implemented: Admin incident-response workflow surface in `backend/routes/admin.js`:
  - `GET /api/admin/organizations/:orgId/incidents`
  - `GET /api/admin/organizations/:orgId/incidents/export`
  - `POST /api/admin/organizations/:orgId/incidents/export/verify`
  - `GET /api/admin/organizations/:orgId/incidents/:incidentId/siem-correlation`
  - `POST /api/admin/organizations/:orgId/incidents`
  - `POST /api/admin/organizations/:orgId/incidents/:incidentId/assign`
  - `POST /api/admin/organizations/:orgId/incidents/:incidentId/events`
  - `POST /api/admin/organizations/:orgId/incidents/:incidentId/status`
- Implemented: incident case normalization/store service in `backend/admin/adminIncidentService.js` (metadata-backed case registry with assignment, responder, status, and timeline transitions).
- Implemented: normalized incident storage model/table `AdminIncidentCase` in `backend/prisma/schema.prisma`, with compatibility migration from legacy protected metadata.
- Implemented: incident list/export filters for status, severity, category, owner, responder, and search text.
- Implemented: signed incident export bundle using the admin audit-export signer/verifier.
- Implemented: incident-to-SIEM correlation contract with stable `admin_incident_*` correlation IDs and read-only SIEM/audit-chain bundle export.
- Implemented: incident workflow step-up action registration in `backend/admin/adminStepUp.js`:
  - `admin_incident_case_create`
  - `admin_incident_case_assign`
  - `admin_incident_case_timeline_append`
  - `admin_incident_case_status_update`
  - `admin_incident_case_export`
- Added regression coverage: `backend/tests/admin-incident-endpoints-check.js`.
- Added npm script: `npm run test:admin:incident-endpoints`.
- Implemented: normalized Admin Billing persistence in `backend/admin/adminBillingStore.js`:
  - table-backed subscription, invoice, webhook event, reconciliation history, and provider-sync state
  - compatibility migration from legacy `adminBillingState` protected metadata
  - table-first reads for Admin Billing routes in `backend/routes/admin.js`
  - normalized-store sync for public billing webhook settlement in `backend/routes/billing.js`
- Implemented: Prisma model coverage in `backend/prisma/schema.prisma`:
  - `AdminBillingSubscription`
  - `AdminBillingInvoice`
  - `AdminBillingWebhookEvent`
  - `AdminBillingReconciliationRun`
  - `AdminBillingProviderSync`
- Added npm script: `npm run test:admin:billing`.
- Expanded regression coverage:
  - `backend/tests/admin-billing-governance-check.js` now verifies normalized subscription + invoice persistence.
  - `backend/tests/admin-billing-reconciliation-check.js` now verifies normalized reconciliation history + invoice status persistence.
  - `backend/tests/admin-billing-provider-sync-import-check.js` now verifies normalized provider sync + provider-created invoice persistence.
  - `backend/tests/billing-webhook-settlement-check.js` now verifies normalized webhook event idempotency and provider sync.
- Verified on 2026-07-02 (admin billing normalized-store rollout):
  - `npm run prisma:validate`
  - `npm run test:admin:billing`
  - `npm run test:admin:readiness`
  - `npm run ops:verify:admin-readiness`
- Implemented: Admin Billing lifecycle quote/apply engine in `backend/admin/adminBillingLifecycleService.js`:
  - seat-change and plan-change proration preview
  - deterministic tax quote baseline by region, including India GST baseline
  - cancel-at-period-end, cancel-immediate, and reactivate state transitions
  - refund-invoice recording with `providerActionRequired` instead of fake provider settlement
- Implemented: Admin Billing lifecycle endpoints in `backend/routes/admin.js`:
  - `POST /api/admin/organizations/:orgId/billing/lifecycle/preview`
  - `POST /api/admin/organizations/:orgId/billing/lifecycle/apply`
- Implemented: lifecycle step-up/policy action registration in `backend/admin/adminStepUp.js`:
  - `admin_billing_lifecycle_preview`
  - `admin_billing_lifecycle_apply`
- Added regression coverage: `backend/tests/admin-billing-lifecycle-check.js`.
- Added npm script: `npm run test:admin:billing-lifecycle`.
- Verified on 2026-07-02 (admin billing lifecycle rollout):
  - `npm run prisma:validate`
  - `npm run test:admin:billing-lifecycle`
  - `npm run test:admin:billing`
- Implemented: Admin Billing lifecycle frontend wiring:
  - API client types/functions in `frontend/src/lib/adminApi.ts`
  - lifecycle draft/quote/apply state in `frontend/src/pages/dashboard/AdminConsolePage.tsx`
  - quote/apply controls in `frontend/src/components/workspace/AdminConsoleBillingPanel.tsx`
- Verified on 2026-07-03 (admin billing lifecycle frontend rollout):
  - `npm --prefix frontend run build`
- Implemented: Admin Billing provider-action queue and settlement tracking:
  - `GET /api/admin/organizations/:orgId/billing/provider-actions`
  - `POST /api/admin/organizations/:orgId/billing/provider-actions/:eventId/status`
  - refund/customer-provider actions remain explicit pending/completed/failed governance records instead of fake provider settlement
  - provider, payload digest, and status-event history preserved through normalized billing state
  - Admin Console Billing tab now displays provider-action queue and owner-only complete/fail controls
- Verified on 2026-07-03 (admin billing provider-action rollout):
  - `npm --prefix backend run test:admin:billing-lifecycle`
  - `npm --prefix backend run test:admin:readiness`
  - `npm --prefix frontend run build`

## Reference Links (research inputs)

1. https://bitwarden.com/help/policies/?utm_source=chatgpt.com  
2. https://support.1password.com/activity-log/?utm_source=chatgpt.com  
3. https://support.lastpass.com/help/view-and-manage-enterprise-user-settings-lp010048?utm_source=chatgpt.com  
4. https://proton.me/support/pass-business-admin-guide?utm_source=chatgpt.com  
5. https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html?utm_source=chatgpt.com  
6. https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html?utm_source=chatgpt.com  
7. https://owasp.org/Top10/2021/A09_2021-Security_Logging_and_Monitoring_Failures/?utm_source=chatgpt.com  
8. https://bitwarden.com/help/about-scim/?utm_source=chatgpt.com  
9. https://support.1password.com/events-reporting/?utm_source=chatgpt.com
