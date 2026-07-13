# ZeroKey Organization Security v3 - Backend Execution Plan

Last Updated: 2026-05-21  
Scope: Organization backend only (crypto boundary, grant boundary, policy boundary, audit boundary)

## 1. Target Architecture

Organization v3 target model:

```text
User unlock material
  -> member private key
  -> org root key grant
  -> shared vault key grant
  -> per-item key envelope
  -> AES-256-GCM encrypted item fields with strict binding
```

Backend must never decrypt organization secrets.  
Backend responsibilities:

```text
auth + active membership check
permission resolver
policy + approval + step-up enforcement
grant provenance validation
envelope version + binding validation
version monotonicity + replay prevention
key state + rotation state tracking
tamper-evident activity chain
integration delivery + audit export
```

## 2. Security Spine (Route Pipeline)

For sensitive org endpoints, enforce this pipeline:

```text
1) authenticate session
2) require active org membership
3) resolve effective role/group/direct permissions
4) apply policy decision
5) require approval if policy demands
6) require step-up if policy demands
7) validate ciphertext/grant envelope
8) validate key hierarchy + key versions
9) validate replay/version progression
10) persist mutation
11) append tamper-evident activity event
12) queue SIEM/export event
```

Implementation status:

- `backend/org/v3/securitySpine.js` added and active in v3 item create/update checks.
- `backend/org/v3/itemEnvelopeV3.js` validates v3 item/grant envelopes and version progression guards.
- `backend/org/v3/auditLedger.js` provides hash-chain helpers used by org activity logging.

## 3. Crypto Envelope Contract (v3)

### Item envelope (`zerokey-org-item-envelope-v3`)

Required:

- `v=3`, `kind`, `scope`, `alg`
- field ciphertext map for `title, username, password, url, notes, totpSeed`
- `itemKeyEnvelope` with wrapped key + nonce
- `runtimeContext` with:
  - `kind=zerokey-org-runtime-v3`
  - `executionMode=organization_ork_svk_itemkey`
  - `organizationId`, `vaultId`
  - `hierarchySchemaVersion`, `organizationRootKeyVersion`, `vaultKeyVersion`, `grantVersion`
  - `clientRuntime`
- `binding` context (`orgId`, `vaultId`, `itemId`, `itemType`, `itemVersion`, `vaultKeyVersion`, `keyVersion`, `grantVersion`, actor ids)
- `replay` metadata (`sequenceNumber`, `previousEnvelopeHash`)
- `clientSignature`

### Grant envelope (`zerokey-org-vault-grant-v3`)

Required:

- `v=3`, `kind`, `scope`, `alg`
- `orgId`, `vaultId`, `memberId`, `vaultKeyVersion`, `grantVersion`
- explicit boolean permissions
- `wrappedSharedVaultKey`
- `aadDigest`
- `runtimeContext` with org/vault/key lineage + `issuerMemberId`
- `issuerSignature`

### Downgrade policy

- `ORG_ITEM_MIN_ENVELOPE_VERSION` and `ORG_GRANT_MIN_ENVELOPE_VERSION` gate legacy acceptance.
- Production target: set both minimums to `3` after client migration.
- item-envelope anti-downgrade profile lock:
  - once a v3 item envelope is accepted on create/update/move rebind flow, backend can auto-lock org item envelope policy to v3 (`ORG_AUTO_LOCK_V3_ITEM_ENVELOPE=true`)
  - post-lock legacy v2 item create/update ciphertext is rejected by policy (`Organization item envelope v3 is required by policy`)

## 4. Key Transparency Layer (new in v3 backend)

### Why

To reduce server-side key substitution risk during shared vault grant issuance.

### Data model

Stored in organization private metadata (`keyTransparency`):

```text
schemaVersion
rootHash
updatedAt
append-only log entries
active member key directory by purpose
```

Supported key purposes:

- `encryption`
- `signing`
- `device`

### New APIs

- `GET /api/orgs/:orgId/security/public-keys`
- `POST /api/orgs/:orgId/security/public-keys` (step-up required)
- `GET /api/orgs/:orgId/security/public-keys/:memberId/proof`

Behavior:

- Non-privileged users can read only their own key records/proof.
- Owner/Admin can manage directory visibility and register keys for other members.
- Every register/rotate/revoke event appends to transparency log chain.

## 5. Grant Issuance Hardening (v3 path)

`POST /api/orgs/:orgId/grants` now includes:

- v3 monotonic `grantVersion` guard.
- optional `recipientKeyFingerprint` request binding.
- optional `issuerKeyFingerprint` request binding.
- key-transparency proof lookup for recipient member key purpose.
- environment-gated enforcement:
  - `ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS=true` => reject v3 grant if recipient key proof missing.
  - `ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER=true` => reject v3 grant if issuer key proof missing.
  - `ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS=true` => require `recipientKeyTransparencyRootHash` + `issuerKeyTransparencyRootHash` and bind both to the latest anchored root-contract hash.
- v3 grant runtime contract checks:
  - grant binding vs runtimeContext alignment
  - issuer member binding (`runtimeContext.issuerMemberId`)
  - active key hierarchy lineage alignment (`schema/root/vault/grant versions`)
- anti-downgrade profile lock:
  - once a v3 grant envelope is accepted, backend can auto-lock org grant envelope policy to v3 (`ORG_AUTO_LOCK_V3_GRANT_ENVELOPE=true`)
  - post-lock v2 grant issuance is rejected by policy (`Organization grant envelope v3 is required by policy`)

`POST /api/orgs/:orgId/grants/deny` now supports the same optional validation path when a v3 `grantCiphertext` is supplied:

- v3 envelope validation + runtime contract checks
- recipient/issuer transparency fingerprint checks
- optional issuer signature verification
- envelope tags + provenance metadata persisted on denied grant rows
- optional strict root-contract binding parity with grant issue path for v3 denial envelopes

`GET /api/orgs/:orgId/grants/pending-issuance` now returns `v3GrantRuntimeExpectation` for each pending row so clients can build a correct v3 grant envelope (expected hierarchy/key versions + transparency requirements + root-contract latest hash expectations).

Activity metadata now records:

- recipient key purpose
- key fingerprint
- key transparency index
- key transparency root hash

## 6. Offboarding and Leave Hardening

Existing flow already revoked grants/sessions and marked vaults `rotation_required`.

Now extended:

- Member offboard/leave also revokes member keys from transparency directory.
- Revoke operations append auditable transparency log events.
- API response now includes `revokedTransparencyKeyCount`.

## 7. Tamper-Evident Organization Activity Chain

Every org activity append now carries chained hashes in metadata:

```text
previousChainHash
eventHash
chainHash
```

This provides practical tamper-evidence without immediate schema migration.

## 8. Current Build Status (Backend)

Completed:

- v3 envelope validators for organization item and grant paths
- monotonic version guards in v3 flows
- replay hash checks in item update path
- security spine utilities wired in critical item routes
- tamper-evident org activity chain payload generation
- key-transparency module and directory/proof APIs
- key-transparency root contract baseline:
  - append-only root anchor contract persisted in org private metadata
  - new API: `GET /api/orgs/:orgId/security/public-keys/root-contract`
  - proof API now returns root-contract verification context (`rootContractVerification`)
  - register/revoke/offboard/leave flows now append root anchors
- key-transparency root contract externalization:
  - immutable append-only external anchor store added (`backend/org/v3/keyTransparencyExternalStore.js`)
  - root-contract resolution now prefers external anchored state with metadata fallback
  - root-contract API supports inclusion proofs via `includeInclusionProofForRootHash`
  - member proof API returns `rootContractInclusionProof` bound to key proof root hash
  - register/bootstrap/offboard/leave root anchor writes now mirror to external store
- grant issuance key-transparency checks for v3 grants
- strict root-contract binding checks for v3 grant issue/deny paths (recipient + issuer root hash parity with latest anchored contract root)
- non-dev strict-default rollout for root-contract grant binding:
  - when `ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS` is unset, policy now defaults to required in `production|staging|preprod|preview`
  - explicit env override still supported for controlled rollout/incident fallback
- external key-transparency root-contract backup and retention tooling:
  - script added: `backend/scripts/backup-org-root-contract-store.js`
  - npm scripts:
    - `npm run ops:backup:org-root-contract-store`
    - `npm run ops:backup:org-root-contract-store:dry-run`
  - supports timestamped backups, per-org pruning, retention controls, manifest, and optional JSON report
- v3 grant envelope anti-downgrade lock:
  - org metadata `cryptoProfile.requireGrantEnvelopeV3` now auto-promotes on v3 grant issue/deny flows
  - pending issuance expectation now includes `minGrantEnvelopeVersion`/`requireGrantEnvelopeV3`
- v3 item envelope anti-downgrade lock:
  - org metadata `cryptoProfile.requireItemEnvelopeV3` now auto-promotes on v3 item create/update/move rebind flows
  - item create/update/move activity metadata now records envelope minimum + lock state diagnostics
  - existing move-source ciphertext validation remains compatibility-safe (`minEnvelopeVersion=2`) while submitted move rebind payload honors active policy minimum
- offboarding/leave key-transparency revocation hooks
- v3 signature adapter (`ed25519` detached verification path) with optional strict enforcement flags
- new rotation workflow endpoints:
  - `GET /api/orgs/:orgId/vaults/:vaultId/keys/rotate-status`
  - `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-resume`
  - `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-start`
  - `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-commit`
- approval-binding digest layer for grant issuance:
  - `approvalBinding.requestKey + digest` surfaced in approval queue and pending issuance APIs
  - v3 grant issuance can enforce digest+ready-state binding via policy flag
- rotation job timeout/lock hardening:
  - pending rotation commit jobs expire after configured timeout
  - commit now requires both `jobId` and `lockToken`
  - expired pending jobs are cancelled on next rotation start
- move-across-vault hardening:
  - cross-vault move now requires `wrappedItemKey` (mandatory rewrap provenance)
  - rejects source/target wrapped-key replay (`wrappedItemKey` cannot be reused unchanged)
  - validates source and target vault key provenance bindings
  - v3 items require ciphertext rebinding on move (`ciphertext` + monotonic `itemVersion`)
  - v3 move path enforces replay previous-hash linkage and optional signature verification
- organization runtime contract guard:
  - added `backend/org/v3/runtimeContract.js` for ORK/SVK lineage consistency checks
  - create/update/move v3 item flows now verify ciphertext binding + wrapped-key binding + active vault key state alignment
  - v3 envelope validator now requires explicit `runtimeContext` proving organization runtime execution mode
  - enforcement flag: `ORG_ENFORCE_V3_ORG_CRYPTO_RUNTIME_BINDING` (default enabled)
  - v3 grant issuance now verifies grant-level runtime contract (grant binding + runtimeContext + issuer member alignment)
- issuer provenance hardening:
  - v3 grant issuance enforces issuer member provenance via runtimeContext `issuerMemberId`
  - optional strict issuer key transparency policy:
    - `ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANT_ISSUER` (default enabled)
    - optional request fingerprint binding via `issuerKeyFingerprint`
- grant deny + fetch hardening:
  - deny route now validates provided v3 grant ciphertext with runtime/provenance checks
  - pending-issuance queue now includes per-vault v3 runtime expectation hints for client-side grant builders
- integration coverage extended:
  - shared-vault ops test now checks move-without-rewrap failure
  - shared-vault ops test covers `rotate-start -> rotate-resume -> rotate-commit` happy path and post-commit resume rejection
- background rotation executor + journal baseline:
  - `POST /api/orgs/:orgId/vaults/:vaultId/keys/rotate-executor/run` added for checkpointed batch progress updates
  - rotation job state now persists normalized `progressJournal` (totals, processed/rewrapped/failed counters, cursor, checkpoints)
  - rotate-status/resume/start/commit responses expose summarized rotation progress
  - backend worker helper added: `processDueVaultRotationJobs(options)` (auto batch progression + optional auto-commit when pending reaches zero)
  - runtime scheduler wiring added in `backend/server.js` (`startOrgRotationWorker`) with env-configurable interval/limits/batch mode
  - externalized worker runner added for standalone deployment:
    - `backend/scripts/run-org-rotation-worker.js`
    - `npm run worker:org:rotation`
    - regression: `backend/tests/org-rotation-worker-external-runner-check.js`
  - external runner observability hardening added:
    - explicit health server toggle (`ORG_ROTATION_WORKER_HEALTH_ENABLED`)
    - liveness/readiness/status endpoints (`/healthz`, `/readyz`, `/status`)
    - Prometheus metrics export on `/metrics` (JSON fallback via `?format=json`)
    - periodic health evaluation loop + unhealthy alert cooldown controls
    - heartbeat snapshot persistence for orchestrator probes
  - production deployment and monitoring templates added:
    - systemd unit template (`backend/ops/systemd/org-rotation-worker.service`)
    - Prometheus scrape sample (`backend/ops/prometheus/org-rotation-worker-scrape.yml`)
    - Prometheus alert rules (`backend/ops/prometheus/org-rotation-worker-alert-rules.yml`)
    - Alertmanager route template (`backend/ops/alertmanager/org-rotation-worker-route.yml`)
    - systemd installer helper (`backend/ops/systemd/install-org-ops-units.sh`)
    - ops readiness verifier (`backend/scripts/verify-org-ops-readiness.js`, `npm run ops:verify:org-readiness`)
  - dedicated regression: `backend/tests/org-rotation-worker-autoprocess-check.js`
  - external runner regression now validates health/metrics/heartbeat/stale-tick health behavior (`backend/tests/org-rotation-worker-external-runner-check.js`)
  - shared-vault ops test now validates executor run + checkpoint visibility before commit
- v3 integration hardening coverage extended (`backend/tests/org-v3-integration-hardening-check.js`):
  - with strict approval-binding policy enabled, v3 grant issuance fails until approval binding is ready and digest-matched
  - strict approval-binding rejects missing digest and mismatched digest (`ORG_APPROVAL_BINDING_REQUIRED` / `ORG_CONFLICT`)
  - v3 grant issuance enforces strict latest-root contract binding when root-binding policy flag is enabled
  - transparency root hash advances across register/rotate/revoke lifecycle events
  - offboarded members lose active key proof resolution for revoked key purpose
  - root-contract endpoint and proof-verification context align with latest transparency root
  - v3 item update rejects stale version/replay mismatches through conflict/runtime-contract guards
  - after v3 item policy auto-lock, legacy v2 item create/update ciphertext is rejected by policy
  - activity audit chain includes linked `previousChainHash -> chainHash` progression checks
- dedicated org-v3 CI workflow:
  - new GitHub Actions workflow `.github/workflows/org-v3-hardening.yml`
  - runs `npm run test:org:v3` on PR/push path changes, daily schedule, and manual dispatch
  - provisions isolated SQLite CI database (`backend/prisma/org-v3-ci.db`) via `prisma db push`
- dedicated org-v3 ops-phase CI workflow:
  - new GitHub Actions workflow `.github/workflows/org-v3-ops-phase.yml`
  - runs `npm run test:org:ops-phase` (rotation worker + backup cycle + ops readiness + incident tabletop simulation)
  - scheduled daily plus PR/push path targeting for ops-phase assets
- org client runtime v3 execution path shipped for shared-vault items:
  - `frontend/src/hooks/useOrganizationItemCryptoRuntime.ts` now emits/reads `zerokey-org-item-envelope-v3`
  - v3 runtime context now binds org/vault/hierarchy/root/vault/grant lineage metadata on create/update/move ciphertext
  - per-item key envelope (`itemKeyEnvelope`) and replay linkage (`previousEnvelopeHash`) are now generated client-side
  - move flow now rebinds ciphertext for v3 items (target vault binding + monotonic itemVersion) before move API call
  - legacy v2 decrypt compatibility fallback remains for pre-migration data only
- strict v3-only decrypt gating support added:
  - `GET /api/orgs/:orgId/security/key-hierarchy` now returns `keyHierarchy.envelopePolicy` (`itemMinEnvelopeVersion`, `requireItemEnvelopeV3`, grant equivalents)
  - org item decrypt runtime now enforces v3-only decrypt path (legacy v2 decrypt fallback removed)
- operations runbooks added:
  - rotation worker production runbook (`docs/security/ORG_V3_ROTATION_WORKER_PRODUCTION_RUNBOOK.md`)
  - root-contract backup and retention runbook (`docs/security/ORG_V3_ROOT_CONTRACT_BACKUP_RETENTION_RUNBOOK.md`)
  - incident offboarding and forced rekey runbook (`docs/security/ORG_V3_INCIDENT_OFFBOARDING_FORCE_REKEY_RUNBOOK.md`)
  - incident tabletop execution template (`docs/security/ORG_V3_TABLETOP_EXECUTION_TEMPLATE.md`)
  - production rollout tracker (`docs/security/ORG_V3_PRODUCTION_ROLLOUT_TRACKER_2026-05-21.md`)
  - tabletop dry-run record (`docs/security/ORG_V3_TABLETOP_DRY_RUN_2026-05-21.md`)
  - automated incident tabletop simulation coverage:
    - test added: `backend/tests/org-incident-tabletop-simulation-check.js`
    - command: `npm run test:org:incident-tabletop`

Pending (next sprints):

- execute production rollout for external rotation worker using orchestration templates and centralized monitoring wiring

## 9. Rollout Plan

Stage 1:

- deploy v3 validators and key transparency APIs with compatibility mode
- keep `ORG_*_MIN_ENVELOPE_VERSION=2`
- keep `ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS=false` in initial rollout

Stage 2:

- onboard org clients to v3 envelopes and key registration
- enable `ORG_REQUIRE_KEY_TRANSPARENCY_FOR_V3_GRANTS=true`

Stage 3:

- move to strict v3-only envelope mode:
  - `ORG_ITEM_MIN_ENVELOPE_VERSION=3`
  - `ORG_GRANT_MIN_ENVELOPE_VERSION=3`

## 10. Verification Checklist

- [x] v3 grant issuance fails without recipient key proof when enforcement flag on
- [x] offboarded member key proof no longer resolves as active
- [x] key transparency log root hash changes on register/rotate/revoke
- [x] item update rejects stale version and replay mismatch
- [x] once v3 item policy locks, legacy v2 item create/update is rejected by policy
- [x] activity chain hash changes deterministically and links to previous event
- [x] strict v3 grant approval-binding enforces ready-state + digest parity before root-binding checks
- [x] policy+approval+step-up gating remains intact on high-risk routes

## 11. Immediate Next Build Items

1. Deploy external rotation worker process in production orchestration and connect `/metrics` + unhealthy alerts to centralized monitoring.
2. Monitor and tune the `org-v3-hardening` CI workflow for flake-free coverage as policy defaults evolve.
3. Roll out root-contract backup scheduler in production and validate retention pruning across one full cycle (systemd timer/cron template now available).
4. Conduct incident tabletop for forced offboarding + rekey using execution template, then close identified operational gaps.
