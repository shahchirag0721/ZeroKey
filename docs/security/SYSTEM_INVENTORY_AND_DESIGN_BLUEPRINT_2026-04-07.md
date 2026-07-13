# ZeroKey System Inventory + Design Blueprint (2026-04-07)

## 1) Current System Inventory (As Implemented)

Source references:
- `frontend/src/pages/dashboard/DashboardLayout.tsx`
- `frontend/src/pages/dashboard/OrganizationsPage.tsx`
- `frontend/src/pages/dashboard/AdminConsolePage.tsx`
- `frontend/src/lib/organizationApi.ts`

### Organization workspace groups

1. Overview  
Tabs: `overview`, `dashboard`, `org-creation`
2. Access  
Tabs: `members`, `roles`, `groups`, `invite-revoke`, `approvals`, `offboarding`
3. Vaults  
Tabs: `shared-vaults`, `items`
4. Security  
Tabs: `security-center`, `policies`, `policy-engine`, `reports`, `audit-logs`
5. Identity & Lifecycle  
Tabs: `identity`, `device-sessions`, `business-continuity`, `integrations`
6. Settings  
Tabs: `settings`

### Admin console groups

1. `dashboard`
2. `members-admin`
3. `groups-admin`
4. `policies`
5. `audit-logs`
6. `recovery-continuity`
7. `billing` (owner scope)
8. `integrations` (owner scope)

### Organization backend capability surface (API)

Implemented major modules:
- org create/list
- vault CRUD + vault permissions
- shared item CRUD + versions + move/restore/delete
- members/groups/roles
- invite/revoke + pending grant issuance
- policies + policy engine
- approvals + report templates/schedules/run-now
- audit activity stream
- identity settings + provider test + SCIM sync
- continuity packages
- device sessions + revoke
- key hierarchy + vault key state rotation
- offboarding flow

## 2) Current UX Pain Points

1. Shortcut labels and destinations were mixed.
- User expects same-panel action.
- Some buttons opened other panels (cross-section jump), causing confusion.

2. Same concept appeared with multiple labels.
- Example pattern seen earlier: `Security Watch` vs `Recent Audit`.
- Duplicate meaning makes trust lower.

3. Shortcut rows were repeated across sections with different semantics.
- User has to re-learn behavior per page.

## 3) Design Principle (Required Going Forward)

Every shortcut must be one of two types, explicitly:

1. **Filter Shortcut** (same page data filter)
- label style: `Filter: ...`
- no panel switch

2. **Open Panel Shortcut** (intentional page switch)
- label style: `Open ...`
- always panel switch

Do not mix these two in one unnamed row.

## 4) Recommended Information Architecture

### A) Organization IA (final)

1. **Access**
- Members
- Roles
- Groups
- Invite/Revoke
- Approvals
- Offboarding

2. **Vaults**
- Shared Vaults
- Items

3. **Security**
- Security Center
- Policies
- Policy Engine
- Reports
- Audit Logs

4. **Identity & Lifecycle**
- Identity
- Device Sessions
- Business Continuity
- Integrations

5. **Settings**
- Organization Settings

### B) Admin IA (final)

1. Dashboard
2. Members Admin
3. Groups Admin
4. Policies
5. Audit Logs
6. Recovery / Continuity
7. Billing (owner)
8. Integrations (owner)

## 5) Recommended Shortcut Design (Section-wise)

### Security Center
- Filter row:
  - `Filter: high-risk members`
  - `Filter: stale credentials`
  - `Filter: privileged without MFA`
- Open row:
  - `Open Policies`
  - `Open Audit Logs`
  - `Open Reports`

### Policies
- Filter row:
  - `Filter: auth controls`
  - `Filter: session controls`
  - `Filter: sharing/export controls`
- Open row:
  - `Open Policy Engine`
  - `Open Audit Logs`
  - `Open Policy Compliance Report`

### Audit Logs
- Filter row:
  - `Filter: last 24h`
  - `Filter: admin-only`
  - `Filter: sensitive actions`
- Open row:
  - `Open Reports (Audit Events)`

### Identity / Device / Continuity
- Keep these inside Identity group only.
- Do not expose them as ambiguous shortcuts in Security.
- If needed in Security, label explicitly: `Open Device Sessions` / `Open Continuity`.

## 6) Screen Behavior Rules (Non-negotiable)

1. Left sidebar active state must always match current tab group.
2. Page title + group badge must reflect actual section (`Security`, `Identity & Lifecycle`, etc.).
3. If shortcut navigates away, show subtle transition hint:
- `Opened: Identity > Device Sessions`
4. Avoid duplicate shortcut strips that represent different logic.

## 7) Implementation Plan (Phased)

### Phase 1 (stability)
- remove duplicate shortcut semantics
- normalize labels to Filter/Open pattern
- keep active-state reliable

### Phase 2 (structure)
- each main section gets:
  - header
  - filter row
  - open row
  - primary content

### Phase 3 (admin/organization parity)
- same interaction language in both workspaces
- same shortcut grammar everywhere

## 8) What “Good” Looks Like

If user clicks any chip, they can answer instantly:
1. Did this filter current page, or open another page?
2. Which section am I in now?
3. Why did this change happen?

If these 3 answers are not obvious, design is still not complete.
