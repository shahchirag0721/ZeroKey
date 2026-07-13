# Admin Console System Detailed Report (2026-05-18)

## Scope

This document covers only the Admin Console control plane.

It explains:

- what the Admin Console is responsible for
- how the Admin Console is separated from day-to-day vault usage
- how admin access is granted and constrained
- how delegated personas work
- how admin tabs map to governance domains
- what backend APIs power Admin Console behavior
- how billing, identity, policy, audit, continuity, and SIEM surfaces work
- what security boundaries protect the control plane
- what makes the system feel real
- what still needs future enterprise hardening

This report does not describe Personal Vault internals or shared vault item workflows except where the Admin Console governs policy, evidence, or lifecycle around them.

## Main Verdict

The Admin Console is now a real control-plane implementation, not only a visual dashboard.

It has:

- a dedicated frontend route at `/dashboard/admin`
- a dedicated backend API namespace at `/api/admin`
- active-membership-only access filtering
- role-based and persona-based admin access resolution
- delegated personas for security, identity, helpdesk, auditor, billing, and continuity work
- source-map provenance for tabs and capabilities
- delegated persona assignment, template save/delete/apply, and audit logging
- Admin Console panels for governance, members, groups, policies, approvals, identity, audit, continuity, billing, and SIEM
- billing subscription, invoice, reconciliation, provider snapshot import, and webhook settlement paths
- integration governance with retry, retention, queue processing, replay, provider adapters, and correlation schema support
- policy, identity, approval, report, and continuity operations surfaced from the Admin Console
- regression tests around active membership, delegated personas, source tracing, billing governance, billing reconciliation, provider import, and signed billing webhooks

Short verdict:

- The Admin Console is powerful and real for a product control plane baseline.
- It is significantly stronger than the older April 2026 status, because delegated personas, source trees, billing lifecycle, and provider reconciliation are now implemented.
- The remaining gaps are mostly enterprise-depth and deployment-hardening items, not proof that the current system is fake.

## Admin Whitepaper Cross-Check

Primary reference checked:

- `docs/ZeroKey_Admin_Whitepaper_Polished_v2.txt`
- current Admin Console frontend code
- current Admin and Billing backend routes
- current regression tests

Whitepaper promise vs current implementation:

| Admin whitepaper expectation | Current code evidence | Status |
| --- | --- | --- |
| Admin is a separate control plane | `frontend/src/App.tsx:305` mounts `admin`; `frontend/src/pages/dashboard/AdminConsolePage.tsx:453` defines the route page | Implemented |
| Admin should govern access, policy, identity, evidence, monitoring, recovery, and billing-style operations | Admin tabs are defined in `frontend/src/lib/adminConsoleNavigation.ts:57` and rendered by lazy panels in `AdminConsolePage.tsx:326` through `AdminConsolePage.tsx:362` | Implemented |
| Admin should not become a silent decrypt-all backdoor | Admin APIs manage membership, policy, identity, evidence, billing, and integration state; no route exposes universal plaintext secret access | Aligned |
| Delegated admin personas should exist | `backend/routes/admin.js:9` defines security, identity, helpdesk, auditor, billing, and continuity personas | Implemented |
| Personas should map to scoped authority | `backend/routes/admin.js:37`, `backend/routes/admin.js:94`, and `backend/routes/admin.js:1131` resolve tab/capability access from role plus personas | Implemented |
| Admin access should be limited to valid delegated authority | `backend/routes/admin.js:1159` resolves only active memberships, and `/api/admin/organizations` filters active memberships | Implemented |
| Policy engine should be administrable from the control plane | Admin page saves policy controls from `frontend/src/pages/dashboard/AdminConsolePage.tsx:1288` onward using existing policy APIs | Implemented |
| Identity integrations should be controlled from Admin | Admin page saves identity settings, runs SCIM sync, and tests provider connectivity at `AdminConsolePage.tsx:1348`, `AdminConsolePage.tsx:1368`, and `AdminConsolePage.tsx:1405` | Implemented baseline |
| Audit and reports should be first-class evidence surfaces | `AdminConsoleAuditLogsPanel.tsx` renders audit insights and recent event data; report/evidence APIs are integrated through the organization reporting layer | Implemented baseline |
| Recovery and continuity should be structured | `AdminConsoleRecoveryContinuityPanel.tsx` supports continuity readiness, package creation, and status updates | Implemented baseline |
| Billing should support seat, plan, invoice, and reconciliation governance | `backend/routes/admin.js:1978` through `backend/routes/admin.js:2533` implement billing state, subscription, invoices, reconciliation, and provider import | Implemented baseline |
| Monitoring and SIEM should support operational delivery state | Admin integrations panel manages provider settings, retry, retention, correlation, test delivery, queue processing, and replay | Implemented baseline |
| Compliance readiness should be evidence-friendly, not certification-claiming | Reports, evidence packs, control mappings, and attestations exist in the broader admin-governance surface; report states should not claim certification by themselves | Aligned |

Important nuance:

- Some Admin Console actions intentionally call tenant-scoped governance APIs instead of duplicating every backend route under `/api/admin`. That is acceptable as long as the Admin Console remains the operator surface and the backend enforces authorization.
- The Admin Console governs control state. It does not silently decrypt all encrypted secrets.
- Billing is now real as a local product-governance state machine, but it is not yet a full live Stripe/Chargebee-style production connector with a complete payment processor lifecycle.

## Code Evidence Map

Core Admin Console frontend:

- `frontend/src/App.tsx:305` registers the Admin route.
- `frontend/src/pages/dashboard/DashboardLayout.tsx:324` through `frontend/src/pages/dashboard/DashboardLayout.tsx:420` define Admin sidebar links.
- `frontend/src/pages/dashboard/DashboardLayout.tsx:1538` exposes "Open Admin Console (V2)".
- `frontend/src/pages/dashboard/AdminConsolePage.tsx:326` through `frontend/src/pages/dashboard/AdminConsolePage.tsx:362` lazy-load Admin panels.
- `frontend/src/pages/dashboard/AdminConsolePage.tsx:453` starts the Admin Console page component.
- `frontend/src/components/workspace/AdminConsoleShellPanel.tsx:1` defines the Admin Console shell, organization selector, refresh controls, and tab navigation.
- `frontend/src/lib/adminConsoleNavigation.ts:16` defines Admin tab IDs.
- `frontend/src/lib/adminConsoleNavigation.ts:57` defines Admin tab labels and minimum role hints.

Admin API client:

- `frontend/src/lib/adminApi.ts:6` defines delegated persona types.
- `frontend/src/lib/adminApi.ts:14` defines access source maps.
- `frontend/src/lib/adminApi.ts:48` through `frontend/src/lib/adminApi.ts:184` define billing state types.
- `frontend/src/lib/adminApi.ts:609` lists Admin organizations.
- `frontend/src/lib/adminApi.ts:617` fetches Admin overview.
- `frontend/src/lib/adminApi.ts:713` fetches delegated persona assignments.
- `frontend/src/lib/adminApi.ts:748` updates delegated persona assignments.
- `frontend/src/lib/adminApi.ts:791` fetches delegated persona templates.
- `frontend/src/lib/adminApi.ts:816` saves delegated persona templates.
- `frontend/src/lib/adminApi.ts:855` deletes delegated persona templates.
- `frontend/src/lib/adminApi.ts:880` applies delegated persona templates.
- `frontend/src/lib/adminApi.ts:924` fetches Admin billing state.
- `frontend/src/lib/adminApi.ts:936` updates billing subscription.
- `frontend/src/lib/adminApi.ts:952` creates billing invoices.
- `frontend/src/lib/adminApi.ts:980` updates invoice status.
- `frontend/src/lib/adminApi.ts:998` previews billing reconciliation.
- `frontend/src/lib/adminApi.ts:1022` runs billing reconciliation.
- `frontend/src/lib/adminApi.ts:1053` imports provider billing snapshot.

Backend Admin route:

- `backend/routes/admin.js:9` defines delegated personas.
- `backend/routes/admin.js:20` defines Admin tab IDs.
- `backend/routes/admin.js:37` maps delegated personas to tabs.
- `backend/routes/admin.js:45` maps base roles to admin capabilities.
- `backend/routes/admin.js:94` maps delegated personas to admin capabilities.
- `backend/routes/admin.js:395` derives seat usage from member state.
- `backend/routes/admin.js:411` resolves billing state from protected metadata.
- `backend/routes/admin.js:549` runs billing reconciliation jobs.
- `backend/routes/admin.js:666` applies provider billing snapshots.
- `backend/routes/admin.js:800` builds billing response payloads.
- `backend/routes/admin.js:852` protects Admin metadata at rest.
- `backend/routes/admin.js:858` parses protected private metadata.
- `backend/routes/admin.js:1041` resolves role-based tabs.
- `backend/routes/admin.js:1058` resolves persona-based tabs.
- `backend/routes/admin.js:1088` resolves role-based capabilities.
- `backend/routes/admin.js:1101` resolves persona-based capabilities.
- `backend/routes/admin.js:1131` creates the final effective Admin access context.
- `backend/routes/admin.js:1145` checks delegated persona management authority.
- `backend/routes/admin.js:1151` checks billing read access.
- `backend/routes/admin.js:1155` makes billing writes owner-only.
- `backend/routes/admin.js:1159` resolves active Admin membership.
- `backend/routes/admin.js:1210` lists Admin-visible organizations.
- `backend/routes/admin.js:1275` returns Admin overview.
- `backend/routes/admin.js:1434` lists delegated persona assignments.
- `backend/routes/admin.js:1499` updates delegated persona assignments.
- `backend/routes/admin.js:1617` lists delegated persona templates.
- `backend/routes/admin.js:1668` upserts delegated persona templates.
- `backend/routes/admin.js:1784` deletes delegated persona templates.
- `backend/routes/admin.js:1864` applies delegated persona templates.
- `backend/routes/admin.js:1978` reads billing state.
- `backend/routes/admin.js:2032` updates billing subscription.
- `backend/routes/admin.js:2134` creates invoices.
- `backend/routes/admin.js:2255` updates invoice status.
- `backend/routes/admin.js:2376` previews reconciliation.
- `backend/routes/admin.js:2428` imports provider snapshots.
- `backend/routes/admin.js:2533` runs reconciliation.

Backend billing/webhook route:

- `backend/routes/billing.js:298` verifies billing webhook signatures.
- `backend/routes/billing.js:345` accepts provider billing webhooks.
- `backend/routes/billing.js:384` detects duplicate events for idempotency.
- `backend/routes/billing.js:472` logs processed webhook events.
- `backend/server.js:185` mounts `/api/billing`.
- `backend/server.js:190` mounts `/api/admin`.

Regression tests:

- `backend/tests/admin-membership-hardening-check.js`
- `backend/tests/admin-delegated-persona-hardening-check.js`
- `backend/tests/admin-delegated-persona-source-tree-check.js`
- `backend/tests/admin-billing-governance-check.js`
- `backend/tests/admin-billing-reconciliation-check.js`
- `backend/tests/admin-billing-provider-sync-import-check.js`
- `backend/tests/billing-webhook-settlement-check.js`

## Important Files

Admin frontend:

- `frontend/src/pages/dashboard/AdminConsolePage.tsx`
- `frontend/src/lib/adminConsoleNavigation.ts`
- `frontend/src/lib/adminApi.ts`
- `frontend/src/components/workspace/AdminConsoleShellPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleDashboardPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleMembersAdminPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleGroupsAdminPanel.tsx`
- `frontend/src/components/workspace/AdminConsolePoliciesPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleApprovalsPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleIdentityIntegrationsPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleAuditLogsPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleRecoveryContinuityPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleBillingPanel.tsx`
- `frontend/src/components/workspace/AdminConsoleIntegrationsPanel.tsx`

Admin backend:

- `backend/routes/admin.js`
- `backend/routes/billing.js`
- `backend/middleware/auth.js`
- `backend/middleware/stepUp.js`
- `backend/prisma/schema.prisma`

Admin tests:

- `backend/tests/admin-membership-hardening-check.js`
- `backend/tests/admin-delegated-persona-hardening-check.js`
- `backend/tests/admin-delegated-persona-source-tree-check.js`
- `backend/tests/admin-billing-governance-check.js`
- `backend/tests/admin-billing-reconciliation-check.js`
- `backend/tests/admin-billing-provider-sync-import-check.js`
- `backend/tests/billing-webhook-settlement-check.js`

## Product Flow

The Admin Console flow is:

1. User opens `/dashboard/admin`.
2. Frontend calls `listAdminOrganizations()`.
3. Backend returns only active memberships with effective Admin access.
4. User selects an Admin-visible tenant.
5. Admin Console fetches overview, members, policies, approvals, identity, continuity, integrations, activity, delegated personas, templates, and billing state as needed.
6. Visible Admin tabs are computed from backend-provided `allowedTabs`.
7. Write controls are enabled only when the actor has the right base role or delegated capability.
8. Mutations write protected metadata, policy settings, billing state, continuity state, or integration settings.
9. Sensitive operations create activity log entries.
10. Regression tests verify that access boundaries are enforced.

This is a real control-plane flow because the UI does not simply show static cards. It reads and mutates backend state through scoped APIs.

## Control-Plane Boundary

The Admin Console controls:

- who can access admin tabs
- which delegated personas a member has
- which source grants a tab or capability
- policy posture
- approval matrix and queue decisions
- identity integration settings and sync/test operations
- activity and audit evidence views
- continuity package readiness
- billing subscription, invoices, reconciliation, and provider sync state
- monitoring/SIEM endpoints, queue, retry, retention, and correlation settings

The Admin Console should not control:

- raw user passphrases
- raw encryption root keys
- silent universal secret decryption
- hidden plaintext reveal outside policy-defined workflows
- non-audited operator override paths

The current implementation aligns with that boundary. It gives admins governance power without creating a universal decrypt-all route.

## Admin Workspace Architecture

The Admin workspace is a separate dashboard route, not just another tab inside a general settings page.

Architecture pieces:

- `App.tsx` lazy-loads the Admin route.
- `DashboardLayout.tsx` includes Admin-specific navigation.
- `AdminConsolePage.tsx` owns orchestration and state loading.
- `AdminConsoleShellPanel.tsx` owns the organization selector and tab strip.
- Each major Admin domain has its own lazy-loaded panel.

The lazy-loaded panel structure matters because Admin Console is large. Splitting it into panels makes the route easier to maintain and reduces the initial render path.

Admin domains:

- Control Plane
- Delegated Roles
- Role Groups
- Policy Engine
- Approvals and Exceptions
- Identity Integrations
- Audit and Reports
- Recovery and Continuity
- Billing
- Monitoring and SIEM

## Access Model

Admin access is not just a frontend toggle.

Backend enforcement starts with:

- authenticated session
- active membership
- role
- delegated persona assignment
- effective tab access
- effective admin capabilities

The most important boundary is active membership:

- `/api/admin/organizations` queries only `status: active`.
- pending memberships are not listed.
- pending memberships cannot open Admin overview.
- tests verify that pending delegated memberships are rejected.

This prevents an invited but not accepted user from receiving Admin Console access.

## Base Role Access

Base role access is defined by `ROLE_TAB_ACCESS` and `ROLE_ADMIN_CAPABILITY_MATRIX`.

High-level role meaning:

- `owner`: full Admin tab access including billing.
- `admin`: broad Admin access, excluding billing by default.
- `manager`: operational read and selected workflow access, excluding billing by default.
- `auditor`: read-heavy governance visibility through capability rules.
- `member` and `guest`: no default Admin Console access.

The role model is intentionally not enough by itself for every enterprise workflow. That is why delegated personas exist.

## Delegated Persona Model

The Admin Console supports delegated personas:

- `security_admin`
- `identity_admin`
- `helpdesk_admin`
- `auditor_admin`
- `billing_admin`
- `continuity_admin`

These personas grant scoped tab access and capabilities without making every operator a full owner.

Examples:

- `identity_admin` can reach member/group and identity areas.
- `billing_admin` can read billing and audit context, but cannot mutate owner-only billing state.
- `continuity_admin` can work with continuity and approval-related controls.
- `security_admin` can work with policies, approvals, audit, continuity, and integrations.
- `auditor_admin` can review audit, approvals, and monitoring without write-heavy authority.
- `helpdesk_admin` gets operational support visibility without broad policy or billing rights.

This is a major Admin whitepaper alignment point. The current system has real delegated persona runtime behavior, not only labels in the UI.

## Source-Tree Provenance

Admin access results include source maps:

- `allowedTabSources`
- `adminCapabilitySources`

The source values look like:

- `role:owner`
- `role:manager`
- `persona:identity_admin`
- `persona:billing_admin`

This is important because the system can answer:

- why a user can see a tab
- why a user has a capability
- whether access came from role baseline or delegated persona assignment
- what changed when a persona was added or removed

The source tree makes governance auditable and explainable.

## Delegated Persona Templates

The Admin Console supports reusable delegated persona bundles.

Template lifecycle:

- list templates
- save template
- delete template
- apply template to member

Why this matters:

- Admins do not need to manually recreate common delegated authority bundles.
- Organizations can standardize "Identity Ops L1", "Billing Reviewer", "Continuity Operator", or similar patterns.
- Applying a template still resolves through the same effective tab/capability engine.
- Template operations are logged to activity history.

The implementation stores templates in protected private metadata, then resolves them into runtime capabilities when needed.

## Control Plane Dashboard

The Control Plane tab summarizes the admin operating state.

It shows:

- member posture
- identity posture
- policy posture
- continuity readiness
- recent audit activity
- role context
- active delegated scope

It is useful as an executive/admin cockpit. It does not replace detailed tabs; it summarizes the state across them.

## Delegated Roles Panel

The Delegated Roles panel is one of the most important Admin Console surfaces.

It includes:

- member list
- role counts
- delegated persona controls
- effective capability chips
- capability source labels
- template library
- template apply workflow
- stale or incomplete member governance signals

This panel makes the delegated admin model visible. It is not just a list of users; it shows who has what operational authority and why.

## Role Groups Panel

The Role Groups panel summarizes group-based assignment posture.

It is a governance support surface for:

- department mapping
- project mapping
- access grouping
- scoped delegated administration planning

It is lighter than the delegated role panel, but it fits the Admin whitepaper's directory/control-plane requirement.

## Policy Engine Panel

The Policy Engine panel surfaces policy posture and lets authorized operators save policy settings from the Admin Console.

Policy controls include:

- MFA requirement
- admin passkey requirement
- device approval requirement
- export step-up requirement
- external sharing restriction
- quick unlock restriction
- session timeout

The important security point:

- the Admin Console is the operator surface
- backend policy routes enforce authorization and step-up where configured
- policy changes update durable backend state

## Approvals And Exceptions Panel

The Approvals and Exceptions panel gives Admin Console operators a workflow for high-risk access requests.

It includes:

- approval matrix
- required approval counts
- allowed approver roles
- auto-deny timing
- pending queue
- escalated requests
- ready-for-issuance requests
- approval and deny actions

This aligns with the whitepaper requirement that admin mistakes and high-risk changes need guardrails, not only permissions.

## Identity Integrations Panel

The Identity Integrations panel manages enterprise identity posture.

It includes:

- SSO state
- SCIM state
- protocol/provider configuration
- verified domains
- break-glass accounts
- SCIM sync now
- provider connectivity test
- provisioning failure visibility

This supports the Admin whitepaper's identity lifecycle requirement:

- provisioning
- suspension
- group mapping
- fallback governance
- provider health

Current practical limit:

- It is a strong product baseline, but it is not yet a complete vendor-native Okta/Entra/Google Workspace connector suite with all provider-specific edge cases.

## Audit And Reports Panel

The Audit and Reports panel gives operators evidence visibility.

It shows:

- total activity
- last-24-hour activity
- privileged actions
- high-risk actions
- recent activity rows
- action and target details

The broader governance stack also includes reports, evidence packs, control mappings, review workflows, and attestations through the reporting APIs.

This makes the Admin Console evidence-friendly. It should not claim external certification by itself, but it supports the evidence trail needed for future assurance work.

## Recovery And Continuity Panel

The Recovery and Continuity panel manages continuity posture.

It includes:

- active continuity packages
- pending packages
- archived packages
- readiness state
- high-risk continuity indicators
- package creation
- package status update
- read-only warnings when the actor lacks continuity authority

This matches the Admin whitepaper's idea that continuity should be structured and narrow, not an informal override.

Current practical limit:

- Break-glass/recovery governance exists as a product surface, but the deepest dual-control and external incident-response workflows are still future hardening opportunities.

## Billing Panel

Billing is no longer only a visual placeholder.

The Admin billing implementation includes:

- subscription state
- plan ID
- subscription status
- billing cycle
- seat limit
- unit amount
- currency
- auto-renew flag
- period dates
- invoice list
- invoice status transitions
- payment method summary
- webhook event list
- provider sync state
- reconciliation report
- reconciliation history
- seat usage derived from memberships

Backend billing APIs include:

- read billing state
- update subscription
- create invoice
- update invoice status
- preview reconciliation
- run reconciliation with optional auto-actions
- import provider billing snapshots

Security boundaries:

- billing read access requires Admin billing tab access.
- billing writes are owner-only.
- `billing_admin` can read billing state but cannot mutate owner-only billing state.
- manager access to owner billing endpoints is rejected in tests.

This is strong for a local product-governance billing model.

Current practical limit:

- It is not yet a complete production payment processor integration. Provider import and webhooks exist, but a full live payment processor lifecycle would need more external contract depth, retries, refunds, tax, subscription proration, customer portal handling, and reconciliation against provider APIs.

## Billing Reconciliation

Billing reconciliation detects:

- seat overage
- overdue invoices
- missing default payment method
- stale provider sync/webhook
- past-due subscription status

Reconciliation can run in:

- preview mode
- apply mode

Apply-mode auto-actions can:

- sync seat limit upward when configured
- mark overdue invoices as uncollectible when configured
- write reconciliation history
- update provider sync metadata
- write activity log evidence

This is a real operational control, not just a card.

## Billing Provider Snapshot Import

Provider snapshot import supports:

- provider name
- imported timestamp
- invoice matching
- status sync
- creating missing invoices
- subscription status sync
- optional seat-limit sync
- immediate reconciliation report generation
- activity logging

The test suite verifies:

- manager cannot import provider snapshots
- owner can import provider snapshots
- existing invoices can sync to paid
- missing provider invoices can be created
- provider sync metadata updates
- activity logs are written

This is a meaningful enterprise-depth feature for billing governance.

## Billing Webhook Settlement

The `/api/billing/webhooks/provider` endpoint supports signed webhook settlement.

Security properties:

- HMAC-SHA256 signature verification
- timestamp freshness check
- timing-safe compare
- supported event type allowlist
- invoice existence check
- duplicate event idempotency
- protected metadata update
- activity log entry

Supported event types:

- `invoice.paid`
- `invoice.void`
- `invoice.past_due`

This makes the billing system more real because external provider events can update internal invoice state safely.

Current practical limit:

- The endpoint is generic. A production deployment would still need provider-specific event parsing, secret rotation handling, retry policy, monitoring, and live payment-provider contract tests.

## Monitoring And SIEM Panel

The Monitoring and SIEM panel manages integration delivery state.

It includes:

- provider enable/disable
- endpoint configuration
- timeout and batch sizing
- retry policy
- retention policy
- correlation fields
- global webhook settings
- test delivery
- queue processing
- failed delivery replay
- delivery log visibility
- dead-letter state

Current SIEM depth includes:

- provider-specific payload adapters
- retry queue processing
- dead-letter replay
- signing controls
- retention governance
- correlation schema controls
- onboarding payload schema and recommended correlation fields

This aligns strongly with the Admin whitepaper's Monitoring and SIEM "Advanced Next" domain.

Current practical limit:

- Production-grade SIEM integrations still benefit from external live testing, provider-specific monitoring dashboards, and operational alerting around queue backlog and delivery failures.

## Backend API Surface

Admin APIs:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/admin/organizations` | List Admin-visible organizations for active memberships |
| `GET` | `/api/admin/organizations/:orgId/overview` | Load Admin overview and role context |
| `GET` | `/api/admin/organizations/:orgId/delegated-personas` | List delegated persona assignments |
| `PUT` | `/api/admin/organizations/:orgId/delegated-personas/:memberId` | Update delegated personas for a member |
| `GET` | `/api/admin/organizations/:orgId/delegated-persona-templates` | List persona templates |
| `PUT` | `/api/admin/organizations/:orgId/delegated-persona-templates/:templateId` | Save persona template |
| `DELETE` | `/api/admin/organizations/:orgId/delegated-persona-templates/:templateId` | Delete persona template |
| `POST` | `/api/admin/organizations/:orgId/delegated-personas/:memberId/apply-template` | Apply persona template |
| `GET` | `/api/admin/organizations/:orgId/billing` | Read billing state |
| `PUT` | `/api/admin/organizations/:orgId/billing/subscription` | Update billing subscription |
| `POST` | `/api/admin/organizations/:orgId/billing/invoices` | Create billing invoice |
| `POST` | `/api/admin/organizations/:orgId/billing/invoices/:invoiceId/status` | Update invoice status |
| `GET` | `/api/admin/organizations/:orgId/billing/reconciliation` | Preview billing reconciliation |
| `POST` | `/api/admin/organizations/:orgId/billing/provider-sync/import` | Import provider billing snapshot |
| `POST` | `/api/admin/organizations/:orgId/billing/reconciliation/run` | Run reconciliation |

Billing APIs:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/billing/context` | Resolve billing country/currency context |
| `POST` | `/api/billing/webhooks/provider` | Process signed provider billing webhook |

Admin Console also uses governance APIs for policy, identity, approvals, continuity, integrations, reports, and activity. Those remain protected by backend authorization and step-up controls.

## Backend Authorization

Backend authorization layers:

1. Session authentication through `auth`.
2. Active membership check.
3. Effective admin access context.
4. Tab access checks for delegated areas.
5. Capability checks for higher-risk operations.
6. Owner-only checks for billing writes.
7. Activity logging for sensitive changes.

Important examples:

- A pending membership does not appear in `/api/admin/organizations`.
- A member without delegated persona does not see Admin organizations.
- `identity_admin` can read/write identity settings but does not automatically get billing.
- `billing_admin` can read billing but cannot update subscription.
- `helpdesk_admin` cannot manage delegated persona assignments.
- manager cannot access owner-only billing reconciliation endpoints.

This is the difference between a real control plane and a UI-only admin screen.

## Metadata Storage Model

Some Admin state is stored inside protected private metadata.

Admin metadata keys include:

- `adminDelegatedPersonas`
- `adminDelegatedPersonaTemplates`
- `adminBillingState`

This protected JSON approach gives flexibility:

- quick schema evolution
- grouped admin settings
- encrypted-at-rest private metadata
- backward-compatible additions

Tradeoff:

- flexible JSON is harder to query and migrate than normalized tables.
- for very large enterprise deployments, selected metadata areas may need dedicated database tables.

This is a practical product-stage design. It is real, but there is room for enterprise scaling work.

## Security Architecture

Admin Console security relies on:

- authenticated session cookies
- device-bound session checks
- active membership filtering
- role and persona gate checks
- explicit capability maps
- source-map provenance
- owner-only billing mutations
- policy-backed step-up for high-risk underlying workflows
- protected metadata at rest
- activity logs for admin changes
- HMAC-signed billing webhooks
- idempotent billing webhook processing
- no universal decrypt-all route

The strongest security property is scope separation:

- Admin can govern access and policy.
- Admin can see evidence and operational metadata.
- Admin can manage billing and integrations.
- Admin cannot silently decrypt every secret merely because it is Admin.

## Step-Up And Sensitive Actions

Admin Console itself surfaces many sensitive flows.

Several of those flows are backed by routes that require step-up, including policy updates, identity/integration controls, continuity operations, and other trust-changing actions in the governance backend.

The intended model:

- read access is scoped by role/persona
- write access is scoped by role/persona/capability
- high-risk write paths require fresh step-up where the backend route demands it
- activity logs preserve later evidence

Future hardening opportunity:

- Add a dedicated Admin-only step-up wrapper and consistent justification field for every high-risk Admin Console mutation, including delegated persona changes and billing owner writes.

## Audit Logging

Admin-relevant changes write activity logs.

Examples:

- delegated persona assignment updated
- delegated persona template saved/deleted/applied
- billing subscription updated
- invoice created
- invoice status changed
- billing reconciliation run
- provider snapshot imported
- billing webhook event processed

This gives the Admin Console a durable evidence trail.

Practical limit:

- Audit logs are strong for current flows, but a full enterprise evidence model can add immutable append-only storage, export signing, and external log streaming guarantees.

## Why The Admin Console Feels Real

The Admin Console feels real because:

- it has a dedicated route and workspace shell.
- it loads real backend state.
- it filters access server-side.
- it has persona-based authority, not only broad owner/admin labels.
- it exposes capability source maps.
- it writes protected metadata.
- it logs sensitive changes.
- it has billing state transitions and reconciliation logic.
- it supports provider snapshot import.
- it handles signed billing webhooks.
- it drives policy, identity, continuity, approval, and integration operations.
- it has broad regression tests.

This is not a mocked admin panel.

## Current Strengths

Strongest points:

- dedicated Admin Console route
- clear Admin tab architecture
- lazy-loaded panel modularization
- active-membership-only backend filtering
- delegated persona runtime model
- capability source-tree provenance
- reusable delegated persona templates
- owner/admin/manager role baseline
- scoped billing read and owner-only billing writes
- billing subscription and invoice lifecycle
- reconciliation preview/apply flow
- provider snapshot import
- signed billing webhook settlement
- policy, identity, approvals, continuity, and integrations surfaced in Admin UI
- SIEM retry, replay, retention, and correlation controls
- activity log evidence
- regression test coverage

## Current Risks And Practical Limits

Important limits:

- Admin state uses protected JSON metadata for several areas; this is flexible but less queryable than normalized enterprise tables.
- Billing is a strong local governance model, but not yet a full live payment processor integration.
- Delegated personas are real, but high-risk Admin persona changes could use mandatory step-up and justification on the Admin route itself.
- Some Admin operations are implemented through tenant governance APIs rather than dedicated `/api/admin` route wrappers.
- Audit logs are useful, but not yet immutable external audit ledger guarantees.
- SIEM delivery is feature-rich, but production deployment should add live provider monitoring, alerting, and operational runbooks.
- Identity integration is a real baseline, but vendor-native Okta/Entra/Google Workspace depth remains future work.
- Billing webhooks are generic; provider-specific event contracts and secret rotation should be added before production payment claims.
- Compliance readiness exists, but no external certification should be claimed from this code alone.

These are enterprise-hardening gaps, not "fake system" gaps.

## How To Make It More Powerful

Future hardening ideas for only the Admin Console:

1. Add mandatory step-up and justification fields to delegated persona assignment, template apply, billing writes, and provider snapshot import.
2. Add dual-control approval for owner-level delegated authority changes.
3. Normalize delegated personas, persona templates, billing invoices, reconciliation runs, and webhook events into dedicated tables.
4. Add immutable audit export signing for Admin activity evidence.
5. Add external SIEM streaming with signed sequence numbers and replay protection.
6. Add full provider-specific billing adapters for Stripe, Chargebee, Paddle, or similar.
7. Add billing secret rotation, webhook key IDs, and provider-specific event schema validation.
8. Add vendor-native identity adapters for Okta, Entra ID, Google Workspace, and JumpCloud.
9. Add admin-specific incident workflows for compromised admin account, stale owner, and billing drift.
10. Add browser E2E tests for Admin Console persona assignment, identity save, policy save, billing reconciliation, and SIEM replay.
11. Add load testing for large tenants with 10k members, 100k audit events, and large invoice histories.
12. Add external security review focused on `backend/routes/admin.js`, `backend/routes/billing.js`, and `frontend/src/pages/dashboard/AdminConsolePage.tsx`.

## Regression And Test Evidence

Existing Admin-focused tests provide meaningful coverage.

`admin-membership-hardening-check.js` verifies:

- Admin organization list returns active delegated memberships only.
- pending delegated memberships do not appear.
- active delegated membership can open Admin overview.
- pending delegated membership is rejected with `ADMIN_FORBIDDEN`.

`admin-delegated-persona-hardening-check.js` verifies:

- member without delegated persona does not see Admin organizations.
- owner can assign `identity_admin`.
- delegated persona appears in Admin organization list and overview.
- `identity_admin` can read and update identity settings.
- `identity_admin` does not get policy or billing by default.
- `billing_admin` can read billing.
- `billing_admin` cannot mutate owner-only billing state.
- `continuity_admin` can read and mutate continuity package status.
- `helpdesk_admin` cannot manage delegated persona assignments.

`admin-delegated-persona-source-tree-check.js` verifies:

- delegated users gain Admin visibility only after persona assignment.
- capability source maps include `persona:identity_admin`.
- tab source maps include `persona:identity_admin`.
- manager role baseline source maps include `role:manager`.
- Admin overview exposes role/persona source maps.
- delegated assignment list includes capability source maps.

`admin-billing-governance-check.js` verifies:

- manager cannot access owner-only billing scope.
- owner can read billing state.
- owner can update subscription.
- owner can create invoices.
- owner can mark invoices paid.
- invoice summaries reflect paid invoices.

`admin-billing-reconciliation-check.js` verifies:

- owner can set billing state for reconciliation.
- owner can create overdue invoice.
- manager cannot access owner billing reconciliation endpoints.
- owner preview detects seat overage and overdue invoices.
- reconciliation run applies configured auto-actions.
- overdue invoice can become uncollectible.
- reconciliation history is returned.
- reconciliation run writes activity log.

`admin-billing-provider-sync-import-check.js` verifies:

- manager cannot import provider snapshot.
- owner can import provider billing snapshot.
- existing invoice status can sync to paid.
- missing provider invoice can be created.
- subscription status and seat limit can sync.
- provider sync metadata updates.
- provider import writes activity log.

`billing-webhook-settlement-check.js` verifies:

- signed webhook is accepted.
- invoice can become paid.
- duplicate webhook is idempotent.
- invalid signature is rejected.
- webhook event is stored only once.

These tests are included in the backend `npm test` chain.

## Verification Checklist

Recommended backend checks:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\backend
npm.cmd test
```

Focused Admin checks:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\backend
node tests/admin-membership-hardening-check.js
node tests/admin-delegated-persona-hardening-check.js
node tests/admin-delegated-persona-source-tree-check.js
node tests/admin-billing-governance-check.js
node tests/admin-billing-reconciliation-check.js
node tests/admin-billing-provider-sync-import-check.js
node tests/billing-webhook-settlement-check.js
```

Frontend check:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\frontend
npm.cmd run build
```

## Final Admin Console Assessment

The Admin Console is now a real administrative control plane. It has dedicated routing, server-side admin access resolution, delegated personas, tab/capability source tracing, policy and identity control surfaces, approval handling, audit visibility, continuity operations, billing governance, reconciliation, provider snapshot import, signed webhook settlement, and SIEM/monitoring controls.

Roadmap ke hisab se Admin Console ka major planned control-plane work ban chuka hai.

What remains is mostly enterprise-depth hardening:

- stronger mandatory step-up and justification for every high-risk Admin mutation
- dual-control for delegated authority changes
- normalized tables for high-volume admin data
- deeper live vendor integrations for identity, SIEM, and billing
- immutable evidence export and external audit

Bottom line: Admin Console powerful aur real lagta hai. It is not just a UI shell. It is a working governance control plane with sensible security boundaries and a clear path to enterprise-grade maturity.
