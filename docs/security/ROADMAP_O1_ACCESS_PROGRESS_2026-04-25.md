# Roadmap O1 Access Progress

Date: 2026-04-25  
Scope: Organization Access lifecycle (`Members`, `Roles`, `Groups`, `Invite/Revoke`, `Offboarding`)

## O1 Targets (from roadmap) vs current state

1. Members, Roles, Groups complete CRUD  
Status: `partial`
- Role update: implemented
- Group create/update/delete/member map: implemented
- Member lifecycle status update (`active/suspended`): implemented
- Member hard remove path: implemented via offboarding (status -> removed)

2. Vault permission matrix (member + group subjects)  
Status: `implemented`
- Member/group scoped permissions and revoke flows are live.

3. Invite/revoke flow integrated into member lifecycle  
Status: `implemented`
- Incoming invites: Accept/Reject (account-bound)
- Pending sent invites: Cancel (owner/admin any; manager own invites)
- Manual invite token accept retained as fallback.

4. Access lifecycle hardening (practical control gates)  
Status: `implemented`
- Offboarding: session revoke + grant revoke + group/vault mapping cleanup + rotation flagging
- Self leave organization: implemented with owner-safety guard (last owner cannot leave)
- Suspend/reactivate: implemented with step-up, owner guard, and session revocation on suspend

## New APIs added in this pass

- `GET /api/orgs/:orgId/invites`
- `POST /api/orgs/:orgId/invites/:inviteId/cancel`
- `PUT /api/orgs/:orgId/members/:memberId/status` (step-up)
- `POST /api/orgs/:orgId/members/leave` (step-up)

## Automated checks added

- `backend/tests/org-access-lifecycle-hardening-check.js`
  - manager cannot cancel foreign invite
  - admin/owner can cancel pending invite
  - owner status guard + self status guard
  - last-owner self-leave guard + successful self-leave when another owner exists

## O1 follow-up completion update (2026-05-01)

- Automated API tests are now covered in `backend/tests/org-access-lifecycle-hardening-check.js`:
  - manager invite-cancel ownership constraints
  - suspend/reactivate owner safety constraints
  - self-leave last-owner guard
- Member lifecycle action audit filter preset is implemented in organization Audit Logs UI:
  - focus key: `member-lifecycle`
  - action mapping: `member_suspended`, `member_reactivated`, `member_left`, `member_offboarded`
