# Organization Manual Test Reality Check

Date: 2026-04-09  
Repository: `ZeroKey`

## 1. Straight Answer

The organization system was **not** matching the manual guide exactly before this pass.

Biggest concrete mismatch:
- The guide expects `Owner`, `Admin`, `Manager`, `Member`, and `Auditor`.
- The live system previously had `owner/admin/manager/member/guest` only.
- That meant the whitepaper/manual-guide style read-only governance role was missing.

This pass implements that missing foundation:
- `auditor` is now a first-class organization role
- `auditor` can review governance/security surfaces
- `auditor` cannot manage members, vaults, approvals, offboarding, or settings

Update on 2026-04-10:
- `manager` now has a delegated-admin baseline in the admin console
- `manager` can open non-billing admin tabs for governance, identity, audit, continuity, and integration review
- billing remains owner-only
- integration module now includes delivery history + replay controls for failed SIEM/webhook exports (owner/admin write, auditor/manager read)

## 2. Current Reality After This Pass

| Manual guide area | Current state | Notes |
| --- | --- | --- |
| Overview | Live | Organization summary surfaces exist and are visible to `auditor` |
| Org creation | Live | Workspace bootstrap and organization creation surfaces exist |
| Members / Roles / Groups | Live | Role model now includes `auditor`; mutation remains limited to higher-privilege roles |
| Shared Vaults / Items | Live | Vault and item flows are real; vault governance profile now supports inherited export/device/approval posture per vault; `auditor` is intentionally excluded from secret-access tabs |
| Invite / Revoke | Live | Real invite and membership lifecycle routes exist |
| Security Center | Live | Visible to `auditor` for review |
| Policies | Live with enforcement | `auditor` can review but not change policies; vault-level governance inheritance now layers on top of organization policy baseline |
| Policy Engine | Live with enforcement | `auditor` can review but not change rules |
| Reports | Live | `auditor` can read templates/schedules and generate reports, but not change templates |
| Audit Logs | Live | `auditor` has read access |
| Identity | Live | `auditor` can review identity posture; mutating controls stay restricted |
| Device / Sessions | Live | `auditor` can review device/session posture |
| Recovery / Continuity | Live | Continuity visibility exists for governance review |
| Integrations | Live baseline | `auditor` can review; delivery history + replay controls exist, but full durable retry worker/queue depth is still partial |
| Settings | Live | Owner/admin only; `auditor` remains read-only |
| Delegated admin workspace | Live baseline | `manager` can access non-billing admin console tabs; deeper multi-tier delegation is still partial |

## 3. What Was Implemented In This Pass

Practical implementation completed:
- Added `auditor` to organization role typing/parsing in frontend and admin APIs
- Added `auditor` to backend organization role validation and role-assignment matrix
- Added vault-level governance profiles with inherited controls for:
  - export step-up
  - device approval
  - approval escalation sensitivity
- Added vault governance review/update routes and UI
- Wired vault governance into approval-risk calculation so sensitive vaults escalate queue requirements in a real backend path
- Added backend read access for:
  - audit logs
  - reports
  - identity review
  - integration review
  - continuity review
  - device/session review
  - policy-engine review
- Added frontend organization navigation visibility for:
  - `Overview`
  - `Security`
  - `Identity & Lifecycle`
- Added read-only enforcement in the UI so `auditor` cannot mutate:
  - policies
  - policy-engine rules
  - identity settings
  - integration settings
  - organization settings
  - report templates/schedules
- Added delegated-admin baseline access so `manager` can use non-billing admin-console tabs
- Added integration delivery observability baseline:
  - delivery history timeline
  - provider test-delivery action
  - replay action for failed deliveries
  - activity-log evidence for test/replay operations

## 4. Important Boundaries

This does **not** mean the full whitepaper is now 100% complete.

Still partial / future work:
- deeper cross-scope policy inheritance trees beyond current organization-plus-vault baseline
- deeper delegated admin model beyond the new manager baseline
- production-grade SIEM/export retry pipeline beyond the current metadata-backed replay baseline
- full enterprise billing/subscription lifecycle

## 5. Manual Testing Meaning

If you now test with:
- Owner
- Admin
- Manager
- Member
- Auditor

Expected reality:
- `Auditor` should see governance/security review surfaces
- `Auditor` should not be able to edit org configuration
- `Auditor` should not get vault/item secret-management access
- `Auditor` should be able to review reports and audit posture
- `Manager` should be able to open the delegated admin console for non-billing tabs
- `Manager` should not see owner-only billing controls

That makes the system materially closer to the manual testing guide and the organization whitepaper than it was before this pass.
