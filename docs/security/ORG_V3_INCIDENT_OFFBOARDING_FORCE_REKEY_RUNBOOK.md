# ZeroKey Organization v3 Incident Offboarding and Forced Rekey Runbook

Last Updated: 2026-05-21  
Scope: Emergency member offboarding and shared-vault key rotation workflow

## 1. Trigger Conditions

Use this runbook when any of these occur:
- suspected member credential compromise
- compromised endpoint with organization access
- suspicious grant issuance/reveal activity
- insider risk event requiring immediate access revocation

## 2. Security Objective

1. Remove compromised member access immediately.
2. Revoke active grants/sessions.
3. Force affected vaults into rotation workflow.
4. Rotate vault key lineage so future decrypt path is blocked for removed actor.

## 3. Preconditions

- Incident commander assigned.
- Owner/Admin account with step-up available.
- Organization ID and member ID confirmed.
- Audit capture channel ready.

## 4. Immediate Response Steps

1. Start incident ticket and record timestamp.
2. Execute member offboarding from Organization workspace.
3. Confirm:
   - membership status inactive/removed
   - grants revoked
   - device sessions revoked
   - touched vaults marked `rotation_required`
4. Export incident-safe activity evidence snapshot.

## 5. Forced Rekey Execution

For each affected vault:
1. Start rotation:
   - `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-start`
2. Run executor/resume until pending items are processed:
   - `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-resume`
   - optional worker-assisted processing via rotation worker
3. Commit rotation:
   - `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-commit`
4. Verify new key version is active and job status is `committed`.

## 6. Verification Checklist

- Removed member cannot access org/vault routes.
- Removed member key proof is revoked from transparency directory.
- Affected vault key versions incremented.
- Rotation progress shows `pendingItems=0`.
- New grants issued only to active permitted members.
- Activity chain includes offboard + rotate start/resume/commit events.

Automated simulation command:

```bash
cd backend
npm run test:org:incident-tabletop
```

## 7. Containment and Communication

Internal:
- notify security + platform owners
- open temporary access review window for affected org

Customer-facing:
- share high-level remediation status
- avoid disclosing sensitive internal key material details

## 8. Post-Incident Actions

1. Root cause analysis.
2. Review suspicious device/session source.
3. Validate strict root-contract binding and v3 policy locks still active.
4. Rotate any related integration secrets if scope touched SIEM/SCIM credentials.
5. Attach evidence pack and close incident with approval sign-off.

## 9. Rollback Guidance

No cryptographic rollback to old compromised key states is allowed.  
If operational issue occurs, pause affected vault actions and continue with forward-only rekey using a new rotation cycle.
