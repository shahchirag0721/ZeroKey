# ZeroKey Organization v3 Incident Tabletop Dry Run (Document Exercise)

Date: 2026-05-21  
Mode: Dry-run walkthrough (non-production)  
Reference runbook: `ORG_V3_INCIDENT_OFFBOARDING_FORCE_REKEY_RUNBOOK.md`

## 1. Scenario

- Trigger: suspected compromised organization member endpoint
- Scope: shared vault access continuity and key-rotation response
- Goal: validate offboarding -> forced rekey -> verification flow completeness

## 2. Walkthrough Result

1. Incident start and ownership assignment flow: `pass`
2. Member offboarding sequence clarity: `pass`
3. Rotation execution chain (`rotate-start/resume/commit`): `pass`
4. Verification checklist coverage: `pass`
5. Post-incident follow-up expectations: `pass`

## 3. Gaps Identified

1. Gap: production alert routing ownership not explicitly named in runbook steps.
   - Severity: medium
   - Action: assign on-call team alias and escalation ladder in production runbook.
2. Gap: restore drill cadence for backup snapshots not date-bound.
   - Severity: medium
   - Action: add monthly restore drill schedule in backup runbook.
3. Gap: tabletop closure artifact naming convention was missing.
   - Severity: low
   - Action: require `ORG_V3_TABLETOP_EXECUTION_<YYYY-MM-DD>.md` output per exercise.

## 4. Gap Closeout Actions Added

- Production rollout tracker now carries explicit checklist for infra execution.
- Backup runbook includes automated first-cycle validation command.
- Tabletop execution template added for repeatable evidence capture.
- Automated scenario test now validates offboard + forced rekey flow with timing output:
  - `npm run test:org:incident-tabletop`

## 5. Next Required Real Exercise

Run a live cross-team tabletop (security + platform + org owner delegates) and attach:
- measured revoke/rekey timings
- blocking points
- remediation ticket IDs
