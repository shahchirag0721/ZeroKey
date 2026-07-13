# Phase 14 Step-Up Audit (Personal Vault)

Date: 2026-05-19  
Scope: Personal Vault high-risk action step-up enforcement

## Objective
Apply step-up authentication across all high-risk vault/account actions so session hijack impact is reduced.

## Roadmap Checklist Status

1. Export vault: Done
2. Show password repeatedly: Done
3. Reveal full card/identity: Done
4. Disable 2FA: Done
5. Change master password: Done
6. Rotate vault key: Done
7. Import large vault: Done
8. Delete/purge all: Done
9. Change recovery settings: Done

Note: Single-item delete/purge is also step-up protected now.

## Enforcement Matrix

| Risk Action | Frontend Trigger | Backend Enforcement | Step-Up Action Id | Status |
| --- | --- | --- | --- | --- |
| Export vault | `ImportExport` export flow | `POST /api/vault/export-start` with `requireStepUp` | `export_vault` | Done |
| Large import | `ImportExport` import flow when rows >= 100 | `POST /api/vault/import-start` with `requireStepUp` | `import_vault_large` | Done |
| Repeated password reveal | `Vault` password visibility flow | Step-up challenge in UI before reveal replay | `vault_sensitive_reveal` | Done |
| Card/identity secret reveal | `Vault` card/identity reveal buttons | Step-up challenge in UI before reveal replay | `vault_sensitive_reveal` | Done |
| Disable 2FA | `Settings` disable 2FA flow | `POST /api/auth/2fa/disable` with `requireStepUp` | `disable_mfa` | Done |
| Regenerate recovery codes | `Settings` recovery code regeneration flow | `POST /api/auth/2fa/recovery/regenerate` with `requireStepUp` | `recovery_settings_change` | Done |
| Change master password | `Settings` master key rotation flow | `POST /api/auth/master-key/rotate` with `requireStepUp` | `rotate_master_key` | Done |
| Rotate vault root key | `Settings` vault root rotation flow | `POST /api/auth/vault-root-key/rotate` with `requireStepUp` | `rotate_vault_root_key` | Done |
| Bulk delete (delete all selected) | `Vault` bulk delete | `POST /api/vault/bulk-delete` with `requireStepUp` | `vault_bulk_delete` | Done |
| Bulk purge (purge all selected) | `Vault` bulk purge | `POST /api/vault/bulk-purge` with `requireStepUp` | `vault_bulk_purge` | Done |
| Single item delete | `Vault` row delete | `DELETE /api/vault/:id` with `requireStepUp` | `vault_item_delete` | Done |
| Single item purge | `Vault` row purge | `DELETE /api/vault/:id/purge` with `requireStepUp` | `vault_item_purge` | Done |

## Central Action Registry

Step-up action registry includes:

- `export_vault`
- `import_vault_large`
- `vault_sensitive_reveal`
- `vault_bulk_delete`
- `vault_bulk_purge`
- `vault_item_delete`
- `vault_item_purge`
- `disable_mfa`
- `recovery_settings_change`
- `rotate_master_key`
- `rotate_vault_root_key`

## UX/Flow Behavior

1. Sensitive endpoint returns `403` with `stepUpRequired: true` and `action`.
2. Frontend launches step-up challenge modal.
3. User verifies with TOTP, recovery code, or passkey.
4. Original action is replayed automatically.
5. Action succeeds if session step-up window is fresh.

## QA Verification Runbook

## A. Automated checks

Run:

```powershell
cd backend
node tests/integration-hardening-check.js
```

Expected:

- Passes with step-up gate assertions for:
  - export start
  - large import start
  - bulk delete
  - bulk purge
  - single-item delete
  - single-item purge
  - recovery settings change

## B. Build check

Run:

```powershell
cd frontend
npm run build
```

Expected:

- TypeScript and bundle build complete without errors.

## C. Manual API checks (session required)

For each endpoint below, call without fresh step-up:

- `POST /api/vault/export-start`
- `POST /api/vault/import-start`
- `POST /api/vault/bulk-delete`
- `POST /api/vault/bulk-purge`
- `DELETE /api/vault/:id`
- `DELETE /api/vault/:id/purge`
- `POST /api/auth/2fa/disable`
- `POST /api/auth/2fa/recovery/regenerate`
- `POST /api/auth/master-key/rotate`
- `POST /api/auth/vault-root-key/rotate`

Expected response pattern:

```json
{
  "error": "Step-up authentication required.",
  "stepUpRequired": true,
  "action": "<expected_action_id>"
}
```

## D. Manual UI checks

1. Open Vault and repeatedly reveal password until step-up prompt appears.
2. Reveal card number/CVV and identity secrets and verify step-up prompt.
3. Bulk delete and bulk purge selected rows; verify step-up prompt then auto-retry success after verification.
4. Single-row delete/purge; verify same step-up behavior.
5. In Settings, disable 2FA, regenerate recovery codes, rotate master key, rotate vault root key; verify step-up + replay.
6. In Import/Export, run import with 100+ rows and verify step-up challenge before import execution.
7. Run export and verify step-up challenge before file generation.

## Security Impact

This implementation reduces damage from stolen session cookies or partially compromised active sessions by adding second-factor confirmation before high-risk exfiltration, destructive operations, and credential posture changes.

## Residual Risks and Next Hardening

1. Make password-reveal threshold configurable via policy or env.
2. Add dedicated activity events for every step-up denied/approved replay result in one dashboard view.
3. Add e2e browser tests for step-up replay UX on each high-risk flow.

