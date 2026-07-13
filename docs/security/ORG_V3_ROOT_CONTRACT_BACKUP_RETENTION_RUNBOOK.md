# ZeroKey Organization v3 Root-Contract Backup and Retention Runbook

Last Updated: 2026-05-21  
Scope: External key-transparency root-contract store backup and retention operations

## 1. Goal

Protect the immutable organization root-contract anchor store with scheduled backups and controlled retention.

Primary script:
- `backend/scripts/backup-org-root-contract-store.js`

Scheduler templates:
- `backend/ops/systemd/org-root-contract-backup.service`
- `backend/ops/systemd/org-root-contract-backup.timer`
- `backend/ops/cron/org-root-contract-backup.cron`
- shared unit installer helper: `backend/ops/systemd/install-org-ops-units.sh`

## 2. Store and Backup Paths

Environment variables:

```bash
ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_STORE_DIR=/var/lib/zerokey/org-root-contract-store
ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_DIR=/var/backups/zerokey/org-root-contract-store
ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_RETENTION_DAYS=30
ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_MAX_PER_ORG=60
```

The store directory contains per-org `.ndjson` append-only files.  
Backup script creates timestamped copies plus a manifest JSON.

## 3. Manual Commands

Dry run:

```bash
cd backend
npm run ops:backup:org-root-contract-store:dry-run
```

Live run:

```bash
cd backend
npm run ops:backup:org-root-contract-store
```

Single-organization run:

```bash
node scripts/backup-org-root-contract-store.js --org-id <ORG_ID>
```

Prune-only run:

```bash
node scripts/backup-org-root-contract-store.js --prune-only
```

JSON report:

```bash
node scripts/backup-org-root-contract-store.js --json /var/log/zerokey/org-root-contract-backup-report.json
```

## 4. Suggested Schedule

Recommended cron:

```cron
# Hourly backup + prune
10 * * * * cd /opt/zerokey/backend && /usr/bin/npm run ops:backup:org-root-contract-store >> /var/log/zerokey/org-root-contract-backup.log 2>&1
```

Systemd timer option (preferred on Linux hosts):

```bash
cd /opt/zerokey/backend/ops/systemd
sudo bash ./install-org-ops-units.sh
sudo systemctl start org-root-contract-backup.timer
sudo systemctl status org-root-contract-backup.timer
```

## 5. Retention Policy

Retention is enforced by:
- Age cutoff (`--retention-days`, default 30)
- Maximum snapshots per org (`--max-backups-per-org`, default 60)

If both conditions apply, script removes older files beyond policy.

## 6. Validation Checklist

After rollout:
1. Backup directory receives new `<orgId>.<timestamp>.ndjson` files.
2. `manifest-<timestamp>.json` is created.
3. JSON report path resolves when `--json` is used.
4. Old backups are pruned according to policy.
5. Backup log contains `PASS:` line.

Automated first-cycle validation:

```bash
cd backend
npm run test:org:backup-cycle
```

This check validates:
- snapshot copy generation
- report + manifest generation
- retention pruning behavior

## 7. Restore Procedure (Snapshot Copy)

1. Identify required org backup file from manifest.
2. Copy selected snapshot into isolated staging location.
3. Run consistency checks before any production replacement.
4. Replace production store file only under incident change control.
5. Record event in security incident timeline.

## 8. Incident Escalation

Escalate to security owner if:
- backup script fails for more than 2 consecutive runs
- backup directory becomes read-only/unavailable
- manifest generation fails
- prune operations remove unexpected recent snapshots
