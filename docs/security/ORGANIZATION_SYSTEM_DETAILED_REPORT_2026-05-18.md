# Organization System Detailed Report (2026-05-18)

## Scope

This document covers only the ZeroKey Organization workspace.

It explains:

- how the Organization workspace is structured
- what panels and user flows exist
- how shared vaults, members, groups, roles, and grants work
- how organization item encryption envelopes are represented
- what the backend stores and validates
- how policy, approval, reporting, identity, device/session, integration, and continuity flows work
- what is strong today
- what still needs deeper hardening for full enterprise-grade parity

This report focuses only on Organization behavior. It only mentions the local unlocked vault crypto context where the Organization code currently depends on it for item field encryption.

## Main Verdict

The Organization system is a real multi-user security workspace, not a placeholder UI.

It has:

- organization creation with default shared vault bootstrap
- active membership boundary
- owner, admin, manager, member, guest, and auditor roles
- group-based access assignment
- shared vault inventory
- vault-level permissions
- encrypted organization item envelopes
- item versions
- soft delete, restore, and move flows
- access grant issuance with provenance validation
- key hierarchy metadata and vault key state tracking
- approval queue and risk matrix
- policy engine rules
- vault governance inheritance
- audit logs
- reports, schedules, evidence packs, compliance mappings, and attestations
- SSO/SCIM identity settings and provisioning event tracking
- integration/SIEM delivery queue, retry, dead-letter, replay, signing, and provider adapters
- device/session visibility and revoke flow
- offboarding with grant/session revocation and rotation-required vault state
- continuity package storage
- regression tests across access lifecycle, shared vault operations, policy/approvals, reports, integrations, and compliance

The strongest part of the design is that Organization is not just "consumer vault with more users." It has its own workspace boundary, member lifecycle, shared vault domains, policy engine, approval workflow, and enterprise readiness surfaces.

Important honest note:

- The current system strongly represents the Organization Root Key / Shared Vault Key / Item envelope architecture through bootstrap packages, key-hierarchy metadata, grant envelopes, wrap hints, and backend validation.
- The current Organization item field encryption in `OrganizationsPage.tsx` still uses the unlocked local vault crypto helper as the encryption/decryption primitive.
- That means the product is real and security-oriented, but the next cryptographic maturity pass should make Organization item field encryption fully independent around ORK/SVK/item-key execution, not only envelope/hint provenance.

## Roadmap And Whitepaper Cross-Check

Reference checked:

- `docs/ZeroKey_Organization_Whitepaper_Polished_v2.txt`
- `docs/security/ORGANIZATION_WHITEPAPER.md`
- `docs/security/ORGANIZATION_WHITEPAPER_IMPLEMENTATION_STATUS.md`
- `docs/security/ORGANIZATION_ROADMAP_REALITY_CHECK_2026-04-27.md`
- `docs/security/ORGANIZATION_ROADMAP_CLOSEOUT_2026-04-29.md`
- `TODO.md`
- current frontend and backend code

Short verdict:

- Organization foundation is implemented.
- Access control core is implemented.
- Shared vault operations are implemented and test-backed.
- Governance and security controls are implemented at baseline-plus depth.
- Lifecycle and continuity are mostly implemented.
- Enterprise readiness is implemented at baseline-plus depth, with deeper vendor-native and policy-tree hardening still remaining.

Roadmap phase mapping:

| Roadmap phase | Current status | Evidence |
| --- | --- | --- |
| O0 Organization Foundation | Done | Organization creation, default vault, activity, workspace navigation |
| O1 Access Control Core | Mostly done | Members, roles, groups, invite/revoke, status, offboarding, incoming invite flow |
| O2 Shared Vault Operations | Done | Shared vault CRUD, permissions, items, versions, move/delete/restore, key-state tracking |
| O3 Governance And Security Controls | Done baseline-plus | Policies, policy engine, approvals, vault governance, audit, reports |
| O4 Lifecycle And Continuity | Mostly done | Offboarding, session revoke, rotation-required state, continuity packages |
| O5 Enterprise Readiness | Mostly done baseline-plus | SSO/SCIM, provisioning logs, provider tests, SIEM delivery queue, signing, retry, dead-letter, reports/compliance |

Whitepaper promise vs code reality:

| Whitepaper promise | Code evidence | Status |
| --- | --- | --- |
| Separate organization workspace boundary | `OrganizationsPage.tsx` has dedicated tabs and `backend/routes/orgs.js` has scoped `/api/orgs` routes | Implemented |
| Members, roles, groups, and vault assignments | `OrganizationMember`, `OrganizationGroup`, `OrganizationVaultPermission`; API routes for members/groups/permissions | Implemented |
| Shared vault trust domains | `OrganizationVault` plus vault permission map and item routes | Implemented |
| Granular permissions | `canRead`, `canWrite`, `canManage`, `canExport` | Implemented |
| Organization security center | `OrganizationsSecurityCenterPanel` and policy/report/activity signals | Implemented baseline |
| ORK/SVK/item key hierarchy direction | bootstrap packages, key hierarchy metadata, grant envelopes, wrap hints | Implemented as metadata/provenance framework |
| Fully independent ORK/SVK runtime item crypto | item fields currently use unlocked vault crypto helper | Partial |
| Policy enforcement | org policy table plus policy-engine rules and vault governance enforcement | Implemented |
| Approval-based high-risk access | approval config, queue, decisions, grant issuance handoff | Implemented |
| SSO/SCIM readiness | identity settings, provisioning events, SCIM sync, provider test | Implemented baseline-plus |
| SIEM/external monitoring | integration settings, delivery queue, provider adapters, signing, retry, dead-letter replay | Implemented baseline-plus |
| Auditability and reports | activity logs, report templates/schedules, evidence packs, compliance workflow | Implemented |
| Offboarding and continuity | member offboard, session revoke, key rotation state, continuity packages | Implemented baseline-plus |

## Code Evidence Map

Primary frontend:

- `frontend/src/pages/dashboard/OrganizationsPage.tsx:236` defines Organization workspace tab IDs.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:316` lists all Organization tabs.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:389` defines Access section tabs.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:410` defines Vault section tabs.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:418` defines Security section tabs.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:430` defines Identity and Lifecycle tabs.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:749` defines per-tab guidance and baseline.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:941` defines section group metadata.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:992` maps tabs to groups.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:1213` parses v2 organization item envelopes.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:1538` requires vault unlock before Organization item encryption.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:1558` creates an `organization-item-envelope-v2` payload.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:1573` decrypts Organization item payloads.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:1626` creates organization item wrap hints from key hierarchy state.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:5100` creates shared items with encrypted ciphertext and wrap hint.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:5126` updates shared items with new encrypted ciphertext and version.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:5185` moves shared items with target-vault wrap hint.
- `frontend/src/pages/dashboard/OrganizationsPage.tsx:6283` starts the actual panel rendering tree.

Frontend API client:

- `frontend/src/lib/organizationApi.ts:5` defines Organization roles.
- `frontend/src/lib/organizationApi.ts:84` defines shared vault summary shape.
- `frontend/src/lib/organizationApi.ts:99` defines Organization item types.
- `frontend/src/lib/organizationApi.ts:189` defines Organization policy snapshot.
- `frontend/src/lib/organizationApi.ts:244` defines identity settings.
- `frontend/src/lib/organizationApi.ts:264` defines integration provider state.
- `frontend/src/lib/organizationApi.ts:633` defines policy state.
- `frontend/src/lib/organizationApi.ts:659` defines vault governance sensitivity.
- `frontend/src/lib/organizationApi.ts:715` defines policy-engine scope types.
- `frontend/src/lib/organizationApi.ts:853` defines approval risk levels.
- `frontend/src/lib/organizationApi.ts:923` defines report template types.
- `frontend/src/lib/organizationApi.ts:1076` defines continuity package summary.
- `frontend/src/lib/organizationApi.ts:1085` defines device session summary.
- `frontend/src/lib/organizationApi.ts:1116` defines vault key state status.
- `frontend/src/lib/organizationApi.ts:1287` builds v2 grant ciphertext envelope.
- `frontend/src/lib/organizationApi.ts:1397` creates Organization crypto bootstrap.
- `frontend/src/lib/organizationApi.ts:2078` lists organizations.
- `frontend/src/lib/organizationApi.ts:2097` creates organization workspace.
- `frontend/src/lib/organizationApi.ts:2175` lists shared vaults.
- `frontend/src/lib/organizationApi.ts:2456` creates vault items.
- `frontend/src/lib/organizationApi.ts:2521` updates vault items.
- `frontend/src/lib/organizationApi.ts:2833` issues access grants.
- `frontend/src/lib/organizationApi.ts:3037` fetches policies.
- `frontend/src/lib/organizationApi.ts:3548` fetches identity settings.
- `frontend/src/lib/organizationApi.ts:3588` fetches integration settings.
- `frontend/src/lib/organizationApi.ts:4146` fetches policy-engine rules.
- `frontend/src/lib/organizationApi.ts:4395` fetches approval config.
- `frontend/src/lib/organizationApi.ts:4706` fetches compliance report state.
- `frontend/src/lib/organizationApi.ts:4989` lists continuity packages.
- `frontend/src/lib/organizationApi.ts:5081` lists device sessions.
- `frontend/src/lib/organizationApi.ts:5165` fetches key hierarchy.
- `frontend/src/lib/organizationApi.ts:5209` offboards members.

Frontend panels:

- `OrganizationsOverviewPanel`
- `OrganizationsDashboardPanel`
- `OrganizationsMembersPanel`
- `OrganizationsRolesPanel`
- `OrganizationsGroupsPanel`
- `OrganizationsInviteRevokePanel`
- `OrganizationsApprovalsPanel`
- `OrganizationsSharedVaultsPanel`
- `OrganizationsItemsPanel`
- `OrganizationsSecurityCenterPanel`
- `OrganizationsPoliciesPanel`
- `OrganizationsPolicyEnginePanel`
- `OrganizationsReportsPanel`
- `OrganizationsAuditLogsPanel`
- `OrganizationsIdentityPanel`
- `OrganizationsDeviceSessionsPanel`
- `OrganizationsOffboardingPanel`
- `OrganizationsLifecyclePanels`
- `OrganizationsLifecycleIntegrationsPanel`

Backend route map:

- `backend/routes/orgs.js:6518` lists active organizations for current user.
- `backend/routes/orgs.js:6569` creates an organization and default shared vault.
- `backend/routes/orgs.js:6753` lists members.
- `backend/routes/orgs.js:6851` returns role matrix.
- `backend/routes/orgs.js:6875` updates member role.
- `backend/routes/orgs.js:6991` updates member status with step-up.
- `backend/routes/orgs.js:7145` lists groups.
- `backend/routes/orgs.js:7213` creates groups.
- `backend/routes/orgs.js:7548` reads identity settings.
- `backend/routes/orgs.js:7588` updates identity settings.
- `backend/routes/orgs.js:7719` reads integration settings.
- `backend/routes/orgs.js:7819` updates integration settings.
- `backend/routes/orgs.js:8957` lists provisioning events.
- `backend/routes/orgs.js:9104` runs SCIM sync.
- `backend/routes/orgs.js:9335` tests identity provider connectivity with step-up.
- `backend/routes/orgs.js:9470` lists continuity packages.
- `backend/routes/orgs.js:9530` creates continuity packages with step-up.
- `backend/routes/orgs.js:9695` lists device sessions.
- `backend/routes/orgs.js:9887` revokes device sessions with step-up.
- `backend/routes/orgs.js:9995` reads policies.
- `backend/routes/orgs.js:10067` reads policy-engine rules.
- `backend/routes/orgs.js:10106` updates policy-engine rules with step-up.
- `backend/routes/orgs.js:10178` reads approval config.
- `backend/routes/orgs.js:10212` updates approval config with step-up.
- `backend/routes/orgs.js:10281` reads approval queue.
- `backend/routes/orgs.js:10388` records grant approval decisions.
- `backend/routes/orgs.js:10607` reads report templates.
- `backend/routes/orgs.js:10711` reads report schedules.
- `backend/routes/orgs.js:10816` reads compliance state.
- `backend/routes/orgs.js:11320` reads evidence packs.
- `backend/routes/orgs.js:11474` generates evidence packs.
- `backend/routes/orgs.js:11641` generates reports.
- `backend/routes/orgs.js:12036` reads activity logs.
- `backend/routes/orgs.js:12154` creates invites.
- `backend/routes/orgs.js:12514` lists incoming invites.
- `backend/routes/orgs.js:12783` issues access grants.
- `backend/routes/orgs.js:13156` reads pending grant issuance queue.
- `backend/routes/orgs.js:13189` lists shared vaults.
- `backend/routes/orgs.js:13261` creates shared vaults.
- `backend/routes/orgs.js:13521` reads vault governance.
- `backend/routes/orgs.js:13592` updates vault governance with step-up.
- `backend/routes/orgs.js:13703` reads key hierarchy.
- `backend/routes/orgs.js:13788` rotates vault key state with step-up.
- `backend/routes/orgs.js:13899` lists vault permissions.
- `backend/routes/orgs.js:14036` upserts vault permissions.
- `backend/routes/orgs.js:14243` lists vault items.
- `backend/routes/orgs.js:14332` creates vault items.
- `backend/routes/orgs.js:14530` lists item versions.
- `backend/routes/orgs.js:14604` updates items.
- `backend/routes/orgs.js:14760` soft-deletes items.
- `backend/routes/orgs.js:14824` restores items.
- `backend/routes/orgs.js:14895` moves items.
- `backend/routes/orgs.js:15048` offboards members with step-up.
- `backend/routes/orgs.js:15242` lets a member leave with step-up.
- `backend/routes/orgs.js:15409` updates policies with step-up.

Backend enforcement helpers:

- `backend/routes/orgs.js:954` validates organization item v2 ciphertext envelope.
- `backend/routes/orgs.js:1010` validates wrapped item key payload.
- `backend/routes/orgs.js:1055` validates grant envelope provenance.
- `backend/routes/orgs.js:1152` validates wrapped item key binding.
- `backend/routes/orgs.js:1264` protects metadata at rest.
- `backend/routes/orgs.js:1270` reveals protected metadata for authorized responses.
- `backend/routes/orgs.js:1885` evaluates policy-engine actions.
- `backend/routes/orgs.js:1917` loads vault security context.
- `backend/routes/orgs.js:2027` enforces reveal/export policy behavior.
- `backend/routes/orgs.js:3053` parses organization private metadata.
- `backend/routes/orgs.js:3252` resolves key hierarchy from metadata.
- `backend/routes/orgs.js:3391` normalizes SCIM endpoints.
- `backend/routes/orgs.js:4854` builds integration delivery correlation payload.
- `backend/routes/orgs.js:5035` builds integration signature headers.
- `backend/routes/orgs.js:5826` writes organization activity logs.
- `backend/routes/orgs.js:5863` requires active membership.
- `backend/routes/orgs.js:5889` resolves effective vault permissions.

Database schema:

- `backend/prisma/schema.prisma:420` defines `Organization`.
- `backend/prisma/schema.prisma:445` defines `OrganizationMember`.
- `backend/prisma/schema.prisma:473` defines `OrganizationGroup`.
- `backend/prisma/schema.prisma:487` defines `OrganizationGroupMember`.
- `backend/prisma/schema.prisma:499` defines `OrganizationVault`.
- `backend/prisma/schema.prisma:519` defines `OrganizationVaultPermission`.
- `backend/prisma/schema.prisma:536` defines `OrganizationItem`.
- `backend/prisma/schema.prisma:563` defines `OrganizationItemVersion`.
- `backend/prisma/schema.prisma:584` defines `OrganizationInvite`.
- `backend/prisma/schema.prisma:606` defines `OrganizationAccessGrant`.
- `backend/prisma/schema.prisma:628` defines `OrganizationPolicy`.
- `backend/prisma/schema.prisma:644` defines `OrganizationActivityLog`.
- `backend/prisma/schema.prisma:660` defines `OrganizationSession`.
- `backend/prisma/schema.prisma:676` defines `OrganizationContinuityPackage`.

## Important Files

Primary docs:

- `docs/ZeroKey_Organization_Whitepaper_Polished_v2.txt`
- `docs/security/ORGANIZATION_WHITEPAPER.md`
- `docs/security/ORGANIZATION_WHITEPAPER_IMPLEMENTATION_STATUS.md`
- `docs/security/ORGANIZATION_ROADMAP_REALITY_CHECK_2026-04-27.md`
- `docs/security/ORGANIZATION_ROADMAP_CLOSEOUT_2026-04-29.md`
- `docs/security/ORGANIZATION_API_FLOW.md`
- `docs/security/ORGANIZATION_SCHEMA_SQL.md`
- `docs/security/ORGANIZATION_SCIM_LIVE_TEST_RUNBOOK.md`

Frontend:

- `frontend/src/pages/dashboard/OrganizationsPage.tsx`
- `frontend/src/pages/dashboard/OrganizationsLifecyclePanels.tsx`
- `frontend/src/lib/organizationApi.ts`
- `frontend/src/lib/organizationWorkspaceContext.ts`
- `frontend/src/lib/organizationIntegrationPresets.ts`
- `frontend/src/components/workspace/Organizations*.tsx`

Backend:

- `backend/routes/orgs.js`
- `backend/lib/organizationInviteDelivery.js`
- `backend/prisma/schema.prisma`
- `backend/scripts/migrate-org-at-rest.js`
- `backend/scripts/audit-org-item-envelope-v2.js`
- `backend/scripts/migrate-org-item-envelope-v2.js`
- `backend/scripts/migrate-org-envelope-tags.js`

Validation:

- `backend/tests/org-access-lifecycle-hardening-check.js`
- `backend/tests/org-shared-vault-ops-hardening-check.js`
- `backend/tests/org-policy-approval-hardening-check.js`
- `backend/tests/org-integration-retry-queue-hardening-check.js`
- `backend/tests/org-integration-worker-autoprocess-check.js`
- `backend/tests/org-integration-worker-lease-lock-check.js`
- `backend/tests/org-integration-dead-letter-replay-check.js`
- `backend/tests/org-integration-signing-contract-check.js`
- `backend/tests/org-integration-provider-adapter-rotation-check.js`
- `backend/tests/org-integration-provider-payload-adapter-check.js`
- `backend/tests/org-report-evidence-pack-automation-check.js`
- `backend/tests/org-report-compliance-attestation-workflow-check.js`

## Product Flow

The Organization workspace flow is built around team-owned governance:

1. User signs in.
2. User opens Organization workspace.
3. Frontend lists organizations where the user has active membership.
4. User selects an organization.
5. Workspace loads section-specific data: members, groups, vaults, policies, approvals, identity, reports, integrations, devices, continuity.
6. Membership role and vault permissions determine what the user can see and change.
7. Shared vault items are listed only when the member has read/write/manage permission and policy gates allow reveal.
8. Sensitive settings changes require step-up on selected routes.
9. Every important change logs an organization activity event.
10. Offboarding revokes access and can mark affected vault key states as rotation required.

This means Organization is an operations and governance system, not a simple team list.

## Workspace Information Architecture

The current Organization workspace is split into major groups.

Overview:

- dashboard
- overview
- organization creation flow

Access:

- members
- roles
- groups
- invite/revoke
- approvals
- offboarding

Vaults:

- shared vaults
- shared items

Security:

- security center
- policies
- policy engine
- reports
- audit logs

Identity and lifecycle:

- identity controls
- device sessions
- business continuity
- integrations

Settings:

- organization defaults
- leave organization
- delete organization

The page has been split into extracted panels so the route is still large, but the UI is much more modular than one monolithic screen.

## Organization Creation Flow

The creation flow is more than a row insert.

Frontend bootstrap:

1. `createOrganizationWorkspace` creates organization crypto bootstrap data.
2. Client creates `encryptedOrgMetadata`.
3. Client creates an owner bootstrap grant package.
4. Client creates a default vault grant ciphertext.
5. Client sends default vault encrypted name/description.

Backend creation:

1. Validates organization name and slug.
2. Validates base64 `encryptedOrgMetadata`.
3. Validates base64 owner bootstrap grant package.
4. Validates default vault encrypted fields.
5. Creates organization row.
6. Creates owner membership.
7. Creates default shared vault.
8. Creates key hierarchy metadata for organization root and default vault.
9. Creates owner access grant for default vault.
10. Creates default organization policy row.
11. Logs `organization_created`.

Security meaning:

- organization creation starts with membership, default vault, key hierarchy, policy, and activity already connected.
- the backend stores protected metadata and encrypted/wrapped bootstrap material.
- the backend does not need to understand raw organization private material.

## Data Model

Core database models:

`Organization`:

- stores workspace identity.
- stores status.
- stores created user relationship.
- stores protected private metadata.
- connects members, groups, vaults, invites, grants, policies, activity logs, sessions, continuity packages, items, and item versions.

`OrganizationMember`:

- binds a user to an organization.
- stores role and lifecycle status.
- tracks join/active timestamps.
- connects group membership, grants, sessions, activity actor, and created/updated resources.

`OrganizationGroup` and `OrganizationGroupMember`:

- model scalable team access.
- let vault permissions be assigned to groups instead of one user at a time.

`OrganizationVault`:

- represents a shared vault trust domain.
- stores encrypted name and description.
- tracks active/archived/deleted state.
- owns permissions, items, and access grants.

`OrganizationVaultPermission`:

- supports member or group subjects.
- stores `canRead`, `canWrite`, `canManage`, and `canExport`.

`OrganizationItem`:

- stores encrypted organization item envelope.
- stores wrapped item key or wrap hint payload.
- tracks item version and soft-delete status.
- tracks creator and updater member IDs.

`OrganizationItemVersion`:

- preserves version history of item ciphertext and wrap hint.

`OrganizationInvite`:

- stores invite lifecycle, role, email lookup hash, token hash, scope JSON, and expiration.

`OrganizationAccessGrant`:

- stores encrypted grant packages for member-vault access.
- tracks grant version, envelope kind/scope/version, active/revoked status, and revoke timestamp.

`OrganizationPolicy`:

- stores baseline policy toggles for MFA, passkey, export step-up, sharing, quick unlock restriction, session timeout, and device approval.

`OrganizationActivityLog`:

- stores actor member, action, target, metadata, and timestamp.

`OrganizationSession`:

- stores organization-scoped session/device review records.

`OrganizationContinuityPackage`:

- stores encrypted continuity package ciphertext and lifecycle status.

## Membership And Roles

Supported roles:

- `owner`
- `admin`
- `manager`
- `member`
- `guest`
- `auditor`

Role meaning:

- Owner has top authority and continuity ownership.
- Admin handles daily governance and operational policy.
- Manager has scoped team/vault workflows.
- Member uses assigned vaults/items.
- Guest receives narrow access.
- Auditor reviews reports, logs, posture, and governance data with limited write access.

Membership status:

- `pending`
- `active`
- `suspended`
- `removed`

Important enforcement:

- active membership is required for Organization routes.
- inactive/revoked memberships are blocked.
- privileged roles get full vault permissions by default.
- non-privileged users get only direct or group-based vault permissions.
- last active owner leave is blocked.
- role/status updates have protection around owners.
- sensitive member status and offboarding routes require step-up.

## Group Access Layer

Groups are implemented as a first-class access layer.

Capabilities:

- create groups.
- update groups.
- delete groups.
- add members to groups.
- remove members from groups.
- assign shared vault permissions to groups.

Security meaning:

- groups reduce direct permission sprawl.
- group permissions combine with direct member permissions.
- effective permissions are computed from member rows plus group rows.
- offboarding removes group memberships to stop inherited access.

## Shared Vault System

Shared vaults are controlled trust domains.

Vault capabilities:

- list accessible vaults.
- create shared vaults.
- update encrypted vault metadata.
- archive/unarchive through status update.
- manage vault permissions.
- read vault governance.
- update vault governance.
- read key hierarchy state.
- rotate vault key state.

Vault permissions:

- `canRead`
- `canWrite`
- `canManage`
- `canExport`

Permission resolution:

- owner/admin roles are treated as privileged.
- non-privileged members receive combined direct and group permissions.
- permissions are scoped per vault.
- permissions can be removed by subject type and subject ID.

Security meaning:

- every shared vault is its own access boundary.
- access is not automatically global for all members.
- high-risk operations can be blocked by policy engine or approval mode.

## Organization Item Encryption Model

Current organization item payload format:

- `v: 2`
- `kind: organization-item-envelope-v2`
- `alg: AES-256-GCM`
- `scope: organization-item`
- encrypted fields:
  - `title`
  - `username`
  - `password`
  - `url`
  - `notes`
  - `totpSeed`

Backend validation requires:

- base64 JSON ciphertext envelope.
- version 2.
- kind `organization-item-envelope-v2`.
- scope `organization-item`.
- algorithm `AES-256-GCM`.
- all required encrypted field objects.
- every field has base64 ciphertext and nonce.

Current frontend behavior:

- Organization item fields are encrypted before upload.
- UI refuses encryption if the local vault is not unlocked.
- Decryption happens client-side after data is fetched.
- Decryption falls back safely when envelope parsing/decryption fails.

Important cryptographic nuance:

- The envelope shape is Organization-specific.
- The field encryption helper currently comes from the unlocked vault context.
- The wrap hint binds the item to Organization/vault/key hierarchy metadata.
- The next maturity step is to derive/use actual Shared Vault Key and per-item key material in the Organization item encryption path.

## Key Hierarchy And Grant Model

The Organization key hierarchy is stored in protected organization private metadata.

Key hierarchy tracks:

- schema version.
- item envelope version/kind.
- wrap hint version/kind.
- organization root key state.
- vault key states.
- vault key status.
- vault key version.
- grant version.
- grant provenance digest.
- rotation timestamps.
- rotation-required markers.

Grant envelope model:

- grant payloads are v2 base64 JSON envelopes.
- kind is `organization-member-grant-envelope-v2`.
- scope is `organization-vault-grant`.
- algorithm marker is `AES-256-GCM`.
- provenance includes organization ID, vault ID, member ID, hierarchy schema version, organization root key version, vault key version, and grant version.

Backend grant validation:

- validates base64.
- validates v2 kind and scope.
- validates algorithm marker.
- validates organization/vault/member provenance.
- validates key hierarchy versions.
- calculates and stores provenance digest.
- updates vault key state with new grant provenance.
- resolves approval state when grant issuance completes.

Security meaning:

- grants are not just "permission rows."
- grants carry versioned cryptographic provenance.
- item wrap hints must match the current key hierarchy and grant state.
- this gives the system a real path toward per-vault key rotation and cryptographic access packages.

## Item Lifecycle

Shared item create:

1. user selects a vault.
2. UI encrypts Organization item fields.
3. UI creates wrap hint for selected vault.
4. backend validates item envelope.
5. backend validates wrap hint.
6. backend checks active membership.
7. backend checks vault exists and is active.
8. backend checks write/manage permission.
9. backend validates wrap hint binding against key hierarchy.
10. backend stores protected ciphertext and protected wrapped item key/hint.
11. backend creates item version 1.
12. backend logs `item_created`.

Shared item update:

1. UI encrypts updated payload.
2. UI creates wrap hint for current vault.
3. backend validates envelope and wrap hint.
4. backend checks write/manage permission.
5. backend validates binding against current key hierarchy.
6. backend increments or honors requested higher version.
7. backend writes new current ciphertext.
8. backend inserts version row.
9. backend logs `item_updated`.

Shared item list/read:

1. backend checks active membership.
2. backend checks vault permission.
3. backend enforces reveal policy and approval gate.
4. backend returns ciphertext/wrap hint, not plaintext fields.
5. frontend decrypts locally when possible.

Soft delete:

- backend sets `deletedAt`.
- backend logs `item_deleted`.
- include-deleted list can show deleted items.

Restore:

- backend clears `deletedAt`.
- backend logs `item_restored`.

Move:

- backend checks source write/manage permission.
- backend checks target write/manage permission.
- backend validates target vault wrap hint when supplied.
- backend updates vault ID.
- backend logs `item_moved`.

Version history:

- every create/update creates a version row.
- version endpoint is permission and reveal-policy protected.

## Policy And Governance

Organization policy snapshot includes:

- require MFA.
- require admin passkey.
- require step-up for export.
- restrict external sharing.
- restrict quick unlock.
- session timeout minutes.
- require device approval.

Policy-engine rules support:

- scopes: organization, role, group, vault.
- conditions.
- action types such as requiring step-up, requiring approval, blocking action, restricting reveal, limiting export.
- priority/order.
- persistence in organization metadata.
- step-up on policy updates.

Vault governance supports:

- sensitivity: standard, sensitive, critical.
- export step-up mode.
- device approval mode.
- access approval mode.
- approval risk matrix.
- effective inherited policy view.
- source map and delegation tree semantics.

Enforcement happens on reveal/export paths:

- reveal can require active grant when approval mode is not standard.
- reveal can be blocked by policy-engine rules.
- export can require step-up.
- export can be blocked by policy-engine rules.
- `canExport` permission is checked for export behavior.

Security meaning:

- policy is not just a settings screen.
- policy affects actual read/reveal behavior.
- vault-specific governance can override/inherit organization defaults.

## Approval System

Approval system components:

- approval config.
- risk matrix.
- pending queue.
- decision endpoint.
- ready-for-issuance state.
- handoff to encrypted grant issuance.

Approval config supports:

- risk levels: low, medium, high, critical.
- required approval count.
- allowed approver roles.
- escalation minutes.
- owner requirement.
- auto-deny timeout.

Approval queue includes:

- member ID.
- vault ID.
- risk level.
- permission context.
- required approvals.
- current review counters.
- eligibility state for actor.

Important behavior:

- approval decision alone does not unlock reveal.
- active grant issuance is still required after approval.
- tests verify that a member remains blocked after approval until grant issuance completes.

## Security Center

Security Center is implemented as an organization posture surface.

Signals include:

- member posture.
- policy posture.
- owner coverage.
- approval posture.
- audit visibility.
- vault state.
- identity readiness.
- lifecycle/offboarding visibility.

Current practical limit:

- Organization Security Center is strong for governance posture.
- It is not yet a full shared-secret scanner that independently proves weak/reused/exposed plaintext for every shared credential.
- Because organization item plaintext is client-side decrypted, deep shared-secret risk scanning needs careful local or privacy-preserving design.

## Audit Logs

Organization activity logging is broad.

Examples:

- organization created.
- member role changed.
- member suspended/reactivated.
- member offboarded.
- group created/updated/deleted.
- vault created/updated/archived.
- vault permission changed.
- item created/updated/deleted/restored/moved.
- access grant issued/denied/resolved.
- policy updated.
- policy-engine rules updated.
- approval config updated.
- approval decision recorded.
- identity settings updated.
- SCIM sync run.
- provider test run.
- continuity package created/updated.
- device session revoked.
- integration delivery/replay/process events.
- report/evidence/compliance events.

Security meaning:

- Organization has an audit spine.
- sensitive actions produce traceable records.
- audit records store metadata and target IDs, not item plaintext.

## Reports, Evidence, And Compliance

Report capabilities:

- report templates.
- report schedules.
- manual report generation.
- schedule run-now.
- report filters by role/action/target/time range.
- evidence pack generation.
- evidence pack automation.
- compliance control mappings.
- compliance review workflow.
- attestations.
- attestation approval/rejection workflow.

Compliance workflow:

- mapped controls can be linked to evidence packs.
- evidence pack generation can auto-create attestation requests.
- review workflow can require owner approval and multiple reviewers.
- auditor can read relevant compliance state.
- restricted roles cannot update sensitive mappings/workflows.

Security meaning:

- Organization reporting is not only CSV export.
- It has evidence and review state that maps closer to SOC 2 / ISO-style operational workflows.

## Identity, SSO, And SCIM

Identity settings include:

- SSO enabled flag.
- SSO protocol.
- IdP entity ID.
- SCIM enabled flag.
- SCIM base URL.
- SCIM provider preset.
- SCIM attribute mapping.
- verified domains.
- break-glass accounts.
- identity sync timestamps.

SCIM/provisioning capabilities:

- provisioning event list.
- SCIM sync-now endpoint.
- connector input support.
- provider preset validation.
- attribute mapping.
- user/group endpoint handling.
- provider connectivity test.
- structured result payloads and activity records.

Security meaning:

- identity readiness is live at product level.
- vendor-native depth is still a future hardening item.
- break-glass and fallback governance are represented.

## Integrations And SIEM

Integration system supports:

- provider catalog.
- provider settings.
- endpoint validation.
- onboarding contract per provider.
- required headers.
- recommended correlation fields.
- provider payload adapters.
- auth secret handling.
- signing secret handling.
- HMAC signing mode.
- delivery test.
- delivery log.
- retry queue.
- queue processing.
- worker lease lock.
- dead-letter list.
- dead-letter replay.
- retention policy.
- provider signing rotation policy.

Provider-style depth includes:

- Splunk HEC style payload handling.
- Elastic NDJSON style payload handling.
- custom webhook handling.
- provider auth header application.
- signature version rotation behavior.
- correlation object generation.

Security meaning:

- Organization can push audit/security telemetry outward.
- failed delivery is not silently dropped.
- retry and dead-letter flows are test-backed.
- signing/auth controls make integrations more production-like.

## Device Sessions

Device/session surface supports:

- organization-scoped session listing.
- active/expired/revoked filters.
- unique device/member stats.
- revoke session endpoint.
- step-up for revoke.
- activity visibility.

Offboarding also revokes:

- organization sessions.
- active user sessions.

Security meaning:

- device/session control is tied into organization governance.
- member removal does not rely only on permission row cleanup.

## Offboarding

Offboarding does multiple things in one controlled flow:

- requires step-up.
- requires owner/admin role.
- blocks self-offboarding through this endpoint.
- protects owner offboarding rules.
- revokes active/pending grants.
- removes group memberships.
- removes direct vault permissions.
- revokes organization sessions.
- revokes active user sessions.
- marks target membership removed.
- optionally marks affected vault key states as rotation required.
- logs offboarding activity.

Security meaning:

- access removal is immediate and multi-layered.
- future cryptographic rotation workflow is signaled through key hierarchy state.

## Continuity

Continuity packages are represented as encrypted package ciphertext plus policy type.

Capabilities:

- list continuity packages.
- create continuity package with step-up.
- update continuity package status with step-up.
- archive/disable/pending/active status states.
- surface continuity packages in lifecycle UI.

Security meaning:

- continuity exists without adding a hidden universal plaintext bypass.
- the package is stored as ciphertext.
- lifecycle changes require elevated verification.

## Backend API Surface

Main endpoint groups:

- Organization CRUD.
- members and roles.
- groups.
- identity settings and SCIM.
- integrations and SIEM delivery.
- continuity.
- device sessions.
- policies.
- policy engine.
- approvals.
- reports and compliance.
- activity logs.
- invites.
- grants.
- shared vaults.
- vault governance.
- key hierarchy.
- vault permissions.
- shared items.
- item versions.
- item move/delete/restore.
- offboarding and leave organization.

This is a large API surface, but it is cohesive: every group maps to a real Organization workspace capability.

## Backend Validation And Enforcement

Core enforcement rules:

- every route requires authentication.
- organization operations require active membership.
- role checks gate sensitive actions.
- owner-only operations are protected.
- step-up protects high-risk changes.
- vault permissions gate item operations.
- reveal/export policy gate is evaluated before sensitive read paths.
- item envelopes are validated before storage.
- grant envelopes are validated before issuance.
- wrap hints are validated against organization/vault/key hierarchy state.
- protected metadata is encrypted at rest.
- activity logs are written for key changes.

Backend intentionally does not:

- decrypt organization item plaintext.
- log item plaintext.
- trust client-side role claims.
- allow inactive membership access.
- allow malformed item envelopes.
- allow grant provenance mismatch.

## What The Backend Stores

Backend stores:

- organization metadata protected at rest.
- member roles/statuses.
- group membership.
- encrypted shared vault names/descriptions.
- vault permissions.
- organization item ciphertext envelopes.
- wrapped item key or wrap hint payloads.
- item version ciphertext history.
- invite token hashes.
- access grant ciphertext packages.
- policy toggles.
- activity metadata.
- session/device state.
- encrypted continuity packages.
- private organization metadata JSON including key hierarchy, approvals, identity, integration, reports, and governance state.

Backend should not store:

- raw organization root key.
- raw shared vault key.
- raw item secret.
- raw shared password.
- raw TOTP seed.
- raw continuity package contents.
- plaintext item payload in activity logs.

## Why The System Feels Real

The system feels real because it has depth across product, backend, and security:

- workspace has 20+ functional tabs/panels.
- backend has route coverage for the full lifecycle.
- schema models real business objects.
- item envelopes are validated.
- grant envelopes carry provenance.
- policy engine affects reveal/export.
- approvals are not just visual, they gate grant readiness.
- offboarding revokes sessions, grants, groups, and permissions.
- shared item versions exist.
- integration retry/dead-letter/replay exists.
- evidence packs and compliance attestations exist.
- identity provisioning logs exist.
- regression tests cover critical behavior.

This is much stronger than a demo dashboard.

## Current Strengths

Strongest engineering points:

- active membership boundary.
- role and status model.
- group-based permissions.
- vault permission granularity.
- encrypted item envelope validation.
- key-hierarchy metadata.
- grant provenance validation.
- policy engine and vault governance enforcement.
- approval decision plus grant issuance separation.
- step-up protection for high-risk operations.
- broad audit logging.
- item version history.
- offboarding access teardown.
- integration retry, signing, and dead-letter flows.
- compliance/evidence workflow.
- modularized frontend panels.
- broad regression coverage.

## Current Risks And Practical Limits

Important limits:

- Organization item field encryption currently relies on the unlocked local vault crypto helper.
- ORK/SVK/item-key hierarchy is represented and validated, but should become the actual runtime encryption/decryption path for shared item fields.
- vendor-native SSO/SCIM adapters are still baseline, not full enterprise connector depth.
- security center is governance-rich, but shared-secret risk scanning needs deeper privacy-preserving design.
- policy inheritance is strong enough for baseline and vault governance, but multi-layer enterprise policy trees can be deeper.
- some Organization metadata lives inside protected JSON rather than normalized database tables, which is flexible but harder to query and migrate.
- very large organizations need performance profiling for members, vaults, items, reports, integrations, and audit logs.
- external security review would increase confidence.

These are hardening limits, not foundational proof that the system is fake.

## How To Make It More Powerful

Future hardening ideas for only the Organization system:

1. Replace Organization item field encryption with full ORK/SVK/item-key runtime crypto instead of using the unlocked vault helper as the field encryption primitive.
2. Add client-side grant package unwrap/use flow for authorized members with explicit Shared Vault Key derivation.
3. Add per-item random item key creation and wrapping under the actual Shared Vault Key path.
4. Add cryptographic tests proving member A cannot decrypt vault B without grant package material.
5. Expand Security Center to scan shared credential weakness/reuse/exposure locally without leaking plaintext to the backend.
6. Normalize selected private metadata areas into versioned tables where queryability matters, while keeping secret values encrypted.
7. Expand SCIM/SSO adapters for Okta, Entra ID, Google Workspace, and JumpCloud live behaviors.
8. Add browser E2E tests for invite, grant issuance, item reveal, approval gate, offboarding, and key rotation state.
9. Add load testing for large orgs with 1k, 10k, and 50k members/items/events.
10. Add explicit UI indicators for key hierarchy health, pending rewrap, grant freshness, and rotation-required state.
11. Add vault-level `canExport` focused route coverage for any future direct item/bulk export endpoint.
12. Add external audit for `backend/routes/orgs.js` and `frontend/src/pages/dashboard/OrganizationsPage.tsx`.

## Regression And Test Evidence

Existing tests provide strong coverage.

`org-access-lifecycle-hardening-check.js` verifies:

- invite cancel permissions.
- member status protection.
- owner protection.
- last-owner leave blocking.
- member leave behavior.

`org-shared-vault-ops-hardening-check.js` verifies:

- shared vault creation.
- key hierarchy endpoint.
- item envelope validation.
- wrong wrap-hint binding rejection.
- item create/update/version behavior.
- item move between vaults.
- soft delete and restore.
- permission grant behavior.
- offboarding access removal.

`org-policy-approval-hardening-check.js` verifies:

- vault governance and approval gates.
- report export requires fresh step-up when Organization export policy requires it.
- fresh step-up allows report export when no blocking policy rule matches.
- policy-engine `limit_export` blocks Organization report export with `ORG_POLICY_RESTRICT_EXPORT`.
- approval queue behavior.
- approval decision does not itself unlock reveal.
- grant issuance unlocks access after approval.
- policy engine can block reveal.
- owner remains able to reveal after member policy restriction.
- delegation tree policy-scope trace behavior.

`org-integration-retry-queue-hardening-check.js` verifies:

- integration settings.
- retention policy.
- signing policy.
- onboarding contract.
- invalid endpoint rejection.
- queue processing permission.
- retry and failed backlog behavior.

`org-integration-dead-letter-replay-check.js` verifies:

- dead-letter creation.
- auditor read but not replay.
- owner replay.
- queue processing after replay.

`org-integration-provider-adapter-rotation-check.js` verifies:

- provider auth headers.
- HMAC signature application.
- signing secret rotation.
- auth secret clearing.

`org-integration-provider-payload-adapter-check.js` verifies:

- Splunk payload format.
- Elastic NDJSON format.
- correlation fields.
- provider-specific payload adapters.

`org-report-evidence-pack-automation-check.js` verifies:

- report templates.
- schedules.
- evidence pack automation.
- integration signal inclusion.
- auditor read access.

`org-report-compliance-attestation-workflow-check.js` verifies:

- compliance control mappings.
- review workflow.
- evidence pack generation.
- auto-created attestations.
- auditor read behavior.
- restricted decision behavior.
- owner signoff and approved status.

## Verification Checklist

Recommended commands:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\backend
npm.cmd test
```

Focused checks:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\backend
node tests/org-access-lifecycle-hardening-check.js
node tests/org-shared-vault-ops-hardening-check.js
node tests/org-policy-approval-hardening-check.js
node tests/org-integration-retry-queue-hardening-check.js
node tests/org-report-compliance-attestation-workflow-check.js
```

Frontend build:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\frontend
npm.cmd run build
```

## Final Organization Assessment

The Organization system is powerful and real. It has a dedicated team workspace, granular access control, shared vault domains, encrypted item envelopes, grant provenance, policy engine, approval gates, audit logs, reports, identity readiness, SIEM delivery, device/session control, offboarding, and continuity.

Roadmap ke hisab se foundational Organization system ban chuka hai. Jo bacha hai woh mostly enterprise-depth hardening hai: true independent ORK/SVK runtime crypto for shared item fields, deeper vendor-native identity/integration adapters, larger-scale performance, richer shared-secret risk scanning, and external audit.
