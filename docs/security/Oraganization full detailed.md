# ZeroKey Organization Full Detailed (Synced)

Last Updated: 2026-05-21
Scope: Organization workspace only (no Personal Vault / no Admin Console mixing)

## 1. Executive Verdict

Organization system sahi direction me hai aur ab strong enterprise-grade security architecture ki taraf clearly move kar raha hai.

Current reality:
- System real hai (mock UI nahi).
- Core governance, approvals, grants, shared vaults, offboarding, audit chain, SIEM queue, SSO/SCIM sab active hai.
- Org security v3 track me major hardening items complete ho chuke hain.

## 2. Current Security Model

Target model in use:

```text
User unlock material
  -> member key context
  -> org/vault grant lineage
  -> per-item key envelope
  -> AES-256-GCM encrypted org item fields
```

Backend ka role:
- auth + active membership boundary
- permissions + policy + approval + step-up
- envelope/runtime contract validation
- key hierarchy and rotation state management
- audit chain append
- SIEM/integration delivery state

Backend plaintext decrypt nahi karta.

## 3. Implemented (Code-Backed)

### 3.1 Organization v3 item crypto runtime
- `zerokey-org-item-envelope-v3` create/update/move path active.
- runtime context + binding + replay metadata validate hota hai.
- per-item wrapped key envelope (`itemKeyEnvelope`) active.

### 3.2 v3 anti-downgrade locks
- v3 accept hone ke baad policy lock can enforce v3 minimum.
- legacy v2 create/update reject behavior present where required by policy.

### 3.3 Legacy decrypt fallback removal (latest)
- Org item decrypt runtime ab v3-only path enforce karta hai.
- v2 decrypt compatibility fallback removed.

### 3.4 Key transparency + root contract hardening
- member public key transparency directory active.
- root contract anchoring implemented.
- external immutable append-only root anchor store added.
- root contract resolution external-first with metadata fallback.
- inclusion proof support added:
  - root-contract API query root hash ke against inclusion proof de sakta hai.
  - member proof API root hash inclusion proof return karta hai.

### 3.5 Grant path hardening
- v3 grant runtime contract checks.
- recipient + issuer proof checks (policy flags ke through strict).
- root hash binding checks for strict mode.
- approval binding digest readiness checks.
- non-dev strict default: root-contract binding policy now defaults ON for `production/staging/preprod/preview` when env override absent.

### 3.6 Move, replay, and monotonicity protections
- stale version update reject.
- replay previous-hash mismatch reject.
- cross-vault move me rewrap contract validations.

### 3.7 Offboarding + leave hardening
- grants revoke + sessions revoke + rotation_required marking.
- transparency keys revoke + root anchoring updates.

### 3.8 Audit tamper-evidence
- org activity metadata chain hash model active (`previousChainHash`, `eventHash`, `chainHash`).

### 3.9 Rotation worker maturity
- rotate start/resume/commit + executor flow implemented.
- background job processing helper available.
- standalone external worker runner added (`npm run worker:org:rotation`).
- production observability hardening added in external runner:
  - health server toggle (`ORG_ROTATION_WORKER_HEALTH_ENABLED`)
  - `/healthz`, `/readyz`, `/status` endpoints
  - Prometheus metrics on `/metrics` (`?format=json` fallback)
  - heartbeat snapshot file support
  - periodic unhealthy detection + alert cooldown
- deployment templates added:
  - systemd service template
  - Prometheus scrape config sample
  - Prometheus alert rules
  - Alertmanager route template
  - systemd installer helper
  - ops readiness verifier command

### 3.10 Root-contract backup/retention readiness
- backup automation script added (`backup-org-root-contract-store.js`).
- retention controls added (days + max-per-org prune behavior).
- backup manifest + JSON report output support added.
- scheduler templates added (systemd service/timer + cron fallback).
- first retention-cycle validation test added (`npm run test:org:backup-cycle`).

### 3.11 Incident runbook readiness
- dedicated worker production runbook added.
- dedicated root-contract backup/retention runbook added.
- dedicated incident offboarding + forced rekey runbook added.
- tabletop execution template + rollout tracker added.
- tabletop dry-run record added with initial gap list.
- automated incident tabletop simulation test added (`npm run test:org:incident-tabletop`).
- ops-phase CI workflow added for ongoing operational hardening validation.

## 4. API Surface Highlights

Security-critical APIs in active use:
- `GET /api/orgs/:orgId/security/key-hierarchy`
- `GET /api/orgs/:orgId/security/public-keys`
- `POST /api/orgs/:orgId/security/public-keys`
- `GET /api/orgs/:orgId/security/public-keys/:memberId/proof`
- `GET /api/orgs/:orgId/security/public-keys/root-contract`
- `POST /api/orgs/:orgId/grants`
- `POST /api/orgs/:orgId/grants/deny`
- `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-start`
- `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-resume`
- `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-commit`
- `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-executor/run`
- offboard/leave routes with step-up and revocation controls

## 5. Regression and Verification Status

Recently verified passing:
- `npm run test:org:v3`
- `npm run test:org:rotation-worker`
- `npm run test:org:backup-cycle`
- `npm run test:org:ops-readiness`
- `npm run test:org:incident-tabletop`
- frontend build pass (`npm run build`)

This confirms:
- v3 runtime contract checks stable
- key transparency + root contract + inclusion proof path stable
- rotation worker external runner baseline stable

## 6. What Is Still Pending (Realistic Next)

Remaining high-value items:
1. External rotation worker production deployment hardening:
   - supervisor/container orchestration
   - central monitoring wiring (Prometheus scrape + alert routing + dashboard panels)
2. Backup scheduler rollout validation in production (retention prune + restore drill).
3. Incident tabletop execution using offboarding/forced-rekey template and gap closeout.

## 7. Direction Check (Final)

Yes, system sahi direction me chal raha hai.

Why this is true:
- Architecture now design-only nahi, implementation-backed hai.
- Previous major gap (org decrypt runtime maturity) significantly closed.
- Root transparency model metadata-only se externalized + proof-capable state me aa chuka hai.
- Remaining items mostly deployment/operations hardening ke hain, not foundational missing core.

## 8. Source Of Truth

For latest implementation log and execution status, use:
- `docs/security/ORGANIZATION_SECURITY_V3_BACKEND_EXECUTION_2026-05-20.md`

This file (`Oraganization full detailed.md`) is now synced summary for quick review.
