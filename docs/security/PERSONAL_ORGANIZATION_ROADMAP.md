# ZeroKey Personal + Organization Roadmap

Version: Draft v1  
Scope: Personal Vault v2 + Organization Vault v2  
Alignment: Security whitepaper + Organization whitepaper

---

## 1) North Star

- Personal Vault: fast, reliable, client-side encrypted single-user security layer.
- Organization Vault: secure shared workspace with role/governance controls, without backend plaintext dependency for vault secrets.

---

## 2) Delivery Strategy

- Track A: Personal Vault stabilization + hardening.
- Track B: Organization Vault foundation + governance rollout.
- Ship in small secure increments, with feature flags for org modules.
- Do not block Personal reliability while building Organization features.

---

## 3) Personal Vault Roadmap

## Phase P0 - Reliability Baseline (Immediate)

- Fix login/2FA/session stuck states.
- Remove transient "unable to connect backend" flakiness via consistent primary/fallback host handling.
- Clean loading transitions (no flashback to login screen after unlock).
- Session/device actions must affect only target session.

Exit criteria:

- Login success path stable across repeated attempts.
- 2FA verify success for valid code (time-drift tolerant).
- Device/session revoke behavior deterministic.
- No critical console/runtime errors in core auth flow.

## Phase P1 - Crypto and Auth Hardening

- Confirm Argon2id profile calibration and migration safety.
- Ensure account key requirement logic is profile-driven (optional vs required).
- Strengthen token/session expiry handling.
- Enforce secure handling for recovery and challenge windows.

Exit criteria:

- Auth policy behavior matches account profile.
- Recovery and challenge expiry paths deterministic.
- Security tests pass for login, 2FA, recovery, session revoke.

## Phase P2 - UX/Performance Hardening

- Smooth unlock progress behavior (no artificial stalls).
- Reduce UI lag/stuck behavior on scroll and heavy dashboards.
- Notification UX cleanup (badge, read-state, daily reset policy).
- Clipboard purge reliability verification on web limitations messaging.

Exit criteria:

- Perceived unlock flow is smooth and predictable.
- Dashboard interaction remains responsive on common devices.
- Notification and clipboard behavior documented + test-covered.

## Phase P3 - Personal Security Surfaces Completion

- Security, Breach Monitor, Devices, Emergency, Activity final polish.
- Consistent visual system across login/register/loading/dashboard.
- Accessibility and contrast pass for dark theme baseline.

Exit criteria:

- Personal section production-ready UX + security controls.
- No blocker bugs in daily personal vault usage.

---

## 4) Organization Vault Roadmap

## Phase O0 - Organization Foundation (Now)

- Organization creation + membership base.
- Shared vault entity + item entity + permission maps.
- Invite/accept baseline + activity log baseline.
- Organization workspace navigation and section scaffolding.

Exit criteria:

- Owner can create org, create vault, add member, view activity.
- Core APIs stable and documented.

## Phase O1 - Access Control Core

- Members, Roles, Groups complete CRUD.
- Vault permission matrix (member + group subjects).
- Invite/revoke flow integrated into member lifecycle.
- "Invite/Revoke" standalone moved into Access workflows.

Exit criteria:

- Least-privilege assignment works end-to-end.
- Role boundaries enforced on all org endpoints.

## Phase O2 - Shared Vault Operations

- Shared vault list/detail flows.
- Item create/read/update/delete + version history.
- Move/restore/archive paths.
- Offboarding-triggered access cleanup hooks.

Exit criteria:

- Shared vault daily operations complete for team usage.
- Audit traces available for item and permission actions.

## Phase O3 - Governance and Security Controls

- Policy center (MFA/passkey/step-up/export/session/device controls).
- Org audit logs with strong filtering.
- Reports module (access, security, export, offboarding impact).
- Optional shared-credential risk visibility (not personal breach clone).

Exit criteria:

- Policy enforcement active on sensitive org actions.
- Org governance surfaces usable for owner/admin workflows.

## Phase O4 - Lifecycle and Continuity

- Device/session controls for org context.
- Guided offboarding workflow with reassignment steps.
- Recovery/continuity workflows (multi-owner/admin approvals).
- Rotation/regrant operational tooling.

Exit criteria:

- Offboarding path prevents lingering access.
- Continuity flow prevents single-admin lockout.

## Phase O5 - Enterprise Readiness

- Identity: SSO + SCIM integration surfaces.
- SIEM/webhook export path.
- Integration health and provisioning logs.
- Compliance-supporting audit/report integrity checks.

Exit criteria:

- Org layer ready for enterprise pilot accounts.
- Identity and audit exports verifiable end-to-end.

---

## 5) Cross-Cutting Security Gates (Both Tracks)

- Gate G1: No plaintext secrets in logs.
- Gate G2: High-risk endpoints enforce authz + step-up where required.
- Gate G3: Invite/recovery/admin codes hashed or strongly protected.
- Gate G4: Session revoke and device revoke tested for race conditions.
- Gate G5: Migration safety checks for schema and encryption format changes.

---

## 6) Suggested Sprint Sequence

1. Sprint 1-2: P0 + O0
2. Sprint 3-4: P1 + O1
3. Sprint 5-6: P2 + O2
4. Sprint 7-8: P3 + O3
5. Sprint 9-10: O4
6. Sprint 11-12: O5

---

## 7) Definition of Done

- API contract updated (Nest/Express docs).
- UI section implemented and tested on desktop/mobile.
- Audit events emitted for sensitive actions.
- Security regression checklist passed.
- Performance sanity check passed.
- Whitepaper alignment checklist updated.

---

## 8) Immediate Next Actions

1. Lock P0 bug list (login/2FA/session/loading).
2. Finalize O1 Access model UI and API behavior.
3. Add whitepaper alignment tracker for each roadmap phase.
4. Execute sprint-wise delivery with weekly security review.

