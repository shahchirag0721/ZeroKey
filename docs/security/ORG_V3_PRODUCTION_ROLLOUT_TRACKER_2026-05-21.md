# ZeroKey Organization v3 Production Rollout Tracker (Ops Phase)

Date: 2026-05-21  
Scope: Practical pending roadmap items (worker deploy, backup scheduler, incident tabletop)

## 1. Worker Production Deployment

Status: `ready_for_execution`

Prepared:
- [x] external worker runtime hardening (health/metrics/heartbeat/alert cooldown)
- [x] systemd service template
- [x] Prometheus scrape template
- [x] Prometheus alert rules
- [x] Alertmanager route template
- [x] systemd unit installer helper script
- [x] ops readiness verification script (`npm run ops:verify:org-readiness`)
- [x] production runbook
- [x] dedicated ops-phase CI workflow (`.github/workflows/org-v3-ops-phase.yml`)

Execution required on infra:
- [ ] install `org-rotation-worker.service`
- [ ] enable and start service
- [ ] verify `/healthz` and `/metrics`
- [ ] connect alerts to paging/on-call

## 2. Backup Scheduler Live Rollout

Status: `ready_for_execution`

Prepared:
- [x] backup + retention script
- [x] npm ops commands
- [x] systemd backup service/timer template
- [x] cron fallback template
- [x] backup retention runbook
- [x] first-cycle automation check (`npm run test:org:backup-cycle`)

Execution required on infra:
- [ ] choose scheduler mode (systemd timer or cron)
- [ ] install scheduler
- [ ] run first live backup
- [ ] validate manifest/report
- [ ] verify first retention prune cycle

## 3. Incident Tabletop and Gap Closeout

Status: `dry_run_completed_live_execution_pending`

Prepared:
- [x] incident offboarding + forced rekey runbook
- [x] verification checklist
- [x] post-incident action checklist
- [x] dry-run execution record and initial gap list
- [x] automated incident tabletop simulation test (`npm run test:org:incident-tabletop`)

Execution required with team:
- [ ] run tabletop with security + platform owners
- [ ] capture timing, blockers, owner actions
- [ ] create remediation tickets for discovered gaps
- [ ] schedule retest after fixes

## 4. Immediate Commands

```bash
# worker regression
cd backend
npm run test:org:rotation-worker

# backup first-cycle validation
cd backend
npm run test:org:backup-cycle

# backup dry-run against live configured paths
cd backend
npm run ops:backup:org-root-contract-store:dry-run
```

## 5. Notes

This tracker marks engineering/package readiness.  
Actual production deployment and tabletop execution still require infra/operator action.
