# ZeroKey Organization Design -> Implementation Plan

Version: Draft v1  
Source of truth: `docs/security/ORGANIZATION_WHITEPAPER.md`  
Status: Active execution

## 1) Design Baseline

ZeroKey Organization should follow a two-plane model:

- Secret plane: shared vault secrets remain client-side encrypted.
- Control plane: members, roles, groups, policies, approvals, audit, identity, and lifecycle orchestration.

This keeps organization security aligned with Personal Vault zero-access direction.

## 2) Navigation Architecture (Enterprise Pattern)

Top-level sidebar should remain limited to 5 core sections plus pinned settings:

1. Overview
2. Access
3. Vaults
4. Security
5. Identity & Lifecycle

Bottom pinned:

- Settings

Design rule:

- Objects are first-class pages.
- Action workflows are embedded in object pages (for example invite/revoke under members, policy engine under policies), not promoted as extra first-level navigation.

## 3) Section Mapping

### Overview

- Tabs: `overview`, `dashboard`, `org-creation` (alias workflow)
- Goal: org posture, setup readiness, pending actions

### Access

- Tabs: `members`, `roles`, `groups`, `invite-revoke`, `approvals`
- Goal: least-privilege access lifecycle

### Vaults

- Tabs: `shared-vaults`, `items`
- Goal: vault domains + item operations

### Security

- Tabs: `security-center`, `policies`, `policy-engine`, `reports`, `audit-logs`
- Goal: governance, risk visibility, and evidence trail

### Identity & Lifecycle

- Tabs: `identity`, `device-sessions`, `offboarding`, `business-continuity`, `integrations`
- Goal: identity trust, session/device control, recovery, and lifecycle hardening

### Settings

- Tab: `settings`
- Goal: organization defaults and admin configuration

## 4) Implementation Priorities

1. IA hardening
   - Sidebar reduced to 5 top-level groups + settings.
   - Group-active highlighting based on current tab.

2. Workflow consolidation
   - Keep invite/revoke and policy-engine as in-page workflows under Access and Security.
   - Avoid nav sprawl while preserving capability.

3. Security alignment checkpoints
   - Maintain ciphertext-only transport for shared vault item secret payloads.
   - Keep audit and policy changes step-up protected.
   - Keep offboarding flow chained to revoke + rotation actions.

4. Enterprise readiness rollout
   - Identity (SSO/SCIM), reports, and integrations remain lifecycle-aware surfaces.

## 5) Done Criteria for This Pass

- Sidebar follows the 5-section architecture.
- Existing Organization capabilities remain reachable via tab routing.
- Whitepaper section model and UI IA remain consistent.
