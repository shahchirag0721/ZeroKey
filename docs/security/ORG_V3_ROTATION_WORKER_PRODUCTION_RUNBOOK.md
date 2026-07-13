# ZeroKey Organization v3 Rotation Worker Production Runbook

Last Updated: 2026-05-21  
Scope: External organization rotation worker deployment, health, metrics, and alert wiring

## 1. Goal

Run `backend/scripts/run-org-rotation-worker.js` as a dedicated production worker process so key-rotation jobs continue independently from API request traffic.

## 2. Required Artifacts

- Service unit template: `backend/ops/systemd/org-rotation-worker.service`
- Unit installer helper: `backend/ops/systemd/install-org-ops-units.sh`
- Prometheus scrape sample: `backend/ops/prometheus/org-rotation-worker-scrape.yml`
- Prometheus alert rules: `backend/ops/prometheus/org-rotation-worker-alert-rules.yml`
- Alertmanager route sample: `backend/ops/alertmanager/org-rotation-worker-route.yml`

## 3. Environment Baseline

Set these variables for worker host/process:

```bash
NODE_ENV=production
ORG_ROTATION_WORKER_ENABLED=true
ORG_ROTATION_WORKER_MODE=live
ORG_ROTATION_WORKER_HEALTH_ENABLED=true
ORG_ROTATION_WORKER_HEALTH_HOST=127.0.0.1
ORG_ROTATION_WORKER_HEALTH_PORT=9715
ORG_ROTATION_WORKER_HEARTBEAT_FILE=/var/run/zerokey/org-rotation-worker-heartbeat.json
ORG_ROTATION_WORKER_EXIT_ON_UNHEALTHY=true
ORG_ROTATION_WORKER_MAX_CONSECUTIVE_FAILURES=5
ORG_ROTATION_WORKER_MAX_TICK_STALENESS_MS=180000
ORG_ROTATION_WORKER_HEALTH_EVALUATION_INTERVAL_MS=15000
ORG_ROTATION_WORKER_UNHEALTHY_ALERT_COOLDOWN_MS=60000
```

Important:
- If external worker is used, do not run duplicate rotation workers on the same environment.
- Keep worker health endpoint bound to localhost and scrape through node-local Prometheus agent.

## 4. Systemd Deployment Steps

1. Update `WorkingDirectory`, `ExecStart`, `User`, and `Group` in service templates for your host.
2. Create writable directories:
   - `/var/run/zerokey`
   - `<backend>/runtime`
3. Install units:

```bash
cd /opt/zerokey/backend/ops/systemd
sudo bash ./install-org-ops-units.sh --start
```

4. Reload and start manually (alternative):

```bash
sudo systemctl daemon-reload
sudo systemctl enable org-rotation-worker.service
sudo systemctl start org-rotation-worker.service
```

5. Verify:

```bash
sudo systemctl status org-rotation-worker.service
curl -s http://127.0.0.1:9715/healthz
curl -s http://127.0.0.1:9715/metrics | head
cd /opt/zerokey/backend && npm run ops:verify:org-readiness -- --production --health-url http://127.0.0.1:9715/healthz
```

## 5. Prometheus Wiring

1. Merge scrape job from `backend/ops/prometheus/org-rotation-worker-scrape.yml`.
2. Load alert rules from `backend/ops/prometheus/org-rotation-worker-alert-rules.yml`.
3. Reload Prometheus.
4. Confirm series exist:

```promql
org_rotation_worker_up
org_rotation_worker_health
org_rotation_worker_consecutive_failures
org_rotation_worker_last_tick_completed_at_seconds
```

## 6. Minimum Alerts

- `ZeroKeyOrgRotationWorkerDown` (critical)
- `ZeroKeyOrgRotationWorkerUnhealthy` (critical)
- `ZeroKeyOrgRotationWorkerConsecutiveFailures` (warning)

Route critical alerts to paging channel. Route warning alerts to security-ops channel.
Alertmanager route baseline is available in:
- `backend/ops/alertmanager/org-rotation-worker-route.yml`

## 7. Operational Checks

Daily:
- Check worker process uptime and restart count.
- Check `/healthz` returns `health.ok=true`.
- Confirm heartbeat file timestamp updates.

Weekly:
- Validate no stuck rotation jobs in `pending_commit` due to worker outage.
- Review worker failure trend from Prometheus metrics.

## 8. Failure Recovery

If worker becomes unhealthy:
1. Inspect logs (`journalctl -u org-rotation-worker.service`).
2. Check DB/API reachability from worker host.
3. Restart worker.
4. If failures continue, set mode `simulate` temporarily for diagnosis.
5. Escalate to security on-call if unhealthy persists > 15 minutes.

## 9. Acceptance Criteria

- Health endpoint and metrics are reachable.
- Alert rules loaded and test-fired.
- Heartbeat file updates on every tick/health loop.
- Rotation worker auto-recovers through orchestrator restart.
