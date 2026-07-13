# ZeroKey Organization UI Sitemap (Clean V2)

Version: Draft v3  
Scope: Organization-only modules without Personal Breach Center overlap

## 1) Workspace Separation

- Personal Vault remains unchanged.
- Organization opens as separate workspace.
- Organization entry should open from profile menu in a new browser tab.
- Admin Console is postponed (not included in this version).

## 2) Organization Modules (Default)

1. `Org Creation`
2. `Members`
3. `Roles`
4. `Groups`
5. `Shared Vaults`
6. `Invite / Revoke`
7. `Offboarding`
8. `Audit Logs`
9. `Policy Engine`
10. `Device / Session Controls`
11. `Business Continuity`

## 3) Explicitly Removed from Default Org Scope

- personal-style breach monitor
- personal security center duplicate
- generic org-wide breach alerts mirroring personal breach page

## 4) Optional Enterprise-Only Module

Allowed only as optional future heading:

- `Shared Credential Risk Visibility`

This optional section is limited to shared/company credentials:

- shared admin account weak/not weak
- company credential reuse signals
- critical shared account with missing TOTP

Not allowed:

- personal breach center duplication
- personal vault breach findings inside organization default flow

## 5) Security Section (Org Scope Only)

Organization security controls should focus on:

- mandatory MFA / passkey policy
- step-up authentication
- session controls
- device controls
- audit logs
- admin approval for new device access
- offboarding controls
- key rotation and regrant
- policy enforcement

