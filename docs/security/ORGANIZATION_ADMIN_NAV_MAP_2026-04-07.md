# ZeroKey Organization + Admin Navigation Map (2026-04-07)

## Why this exists

This map defines what each section opens, so shortcut labels do not feel ambiguous.

## Organization Workspace (`/dashboard/organization`)

### Access
- `Members` -> member lifecycle table, invite state, role/status visibility
- `Roles` -> role matrix and capability governance
- `Groups` -> group CRUD and member mapping
- `Invite / Revoke` -> invite issuance + pending grant queue
- `Approvals` -> sensitive action review queue
- `Offboarding` -> revoke + rotate workflow

### Vaults
- `Shared Vaults` -> vault inventory and permission boundaries
- `Items` -> shared credential item lifecycle

### Security
- `Security Center` -> risk KPIs and recommendations
- `Policies` -> enforce org auth/session/sharing controls
- `Policy Engine` -> condition-based rule set
- `Reports` -> generated evidence/reporting surfaces
- `Audit Logs` -> event stream and forensic trail

### Identity & Lifecycle
- `Identity` -> SSO/SCIM/domain/break-glass settings
- `Device Sessions` -> active/expired/revoked org sessions
- `Business Continuity` -> continuity package posture
- `Integrations` -> SIEM/webhook/export provider state

### Settings
- `Settings` -> organization defaults and admin configuration

## Admin Console (`/dashboard/admin`)

### Admin tabs
- `Dashboard` -> executive posture snapshot
- `Members Admin` -> admin-level people governance
- `Groups Admin` -> group governance at admin scope
- `Policies` -> policy controls at admin scope
- `Audit Logs` -> admin-focused audit view
- `Recovery / Continuity` -> continuity and break-glass controls
- `Billing` -> commercial/governance controls (owner scope)
- `Integrations` -> connector ownership controls (owner scope)

## Shortcut UX rules (applied)

- Security shortcut labels should not imply a different panel unless the destination is explicit.
- Removed ambiguous `Security Watch` alias (it duplicated recent-audit behavior).
- Security tab shortcut bars now prioritize direct security destinations (`Policies`, `Audit`, `Reports`, `Policy Engine`).
- Session/continuity controls remain under `Identity & Lifecycle`, not disguised as same-panel security shortcuts.
