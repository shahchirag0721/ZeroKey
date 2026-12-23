# M02 local API scenarios and dependency changes

23 December 2026 IST on Windows x64. Modified worktree based on `87149823a145215a4d0b86df696b8db7161bece6`. M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud testing paused. M03 has not started. [Results and SHA-256 values](API_SCENARIO_RESULTS.json) and [remaining gates](MILESTONE_REVIEW.md#implementation-and-remaining-gates).

## Evidence scope

The [focused ledger](FOCUSED_API_RESULTS.csv) already covered 270 distinct routes, all partial. The previous 185-route gap comprised 74 Admin, 85 Organization and 26 other routes. The new tenant checks apply to 153 of those routes with an explicit organization ID. No credit for these checks is applied to the remaining six Organization and 26 other routes. The workflow tests below overlap existing routes.

The successful observations total **398 HTTP requests** across 21 disposable SQLite databases. Counts include expected denials and exclude partial failures and superseded runs. The fixture enforces Admin step-up, creates grants bound to the test session, restricts its HTTP client to loopback and uses synthetic provider responses. It does not complete real MFA. The launcher creates an isolated environment, generates secrets, attests the SQLite target and removes it after the run. No customer data or live provider was used.

| Scenario | Requests | Assertions observed |
| --- | ---: | --- |
| `revoked` | 306 | 13 batches of at most 12 routes each, comprising 74 Admin and 79 Organization routes. Each returned both expected 403 bodies for removed membership and revoked organization session. The original session remained unchanged with no additional organization sessions, activity or step-up challenges. |
| `reviews` | 20 | Role and tenant boundaries, self-decision, unresolved cases, replacement and repeat decisions, closure and retries. Three decisions persisted with one closure. |
| `secrets` | 12 | Redaction, scope, replacement, retained history, repeated revocation and unreadable records. One current reference and one revocation event. |
| `breach` | 24 | Foreign-user isolation, 12 malformed selections, no provider calls for rejected input, provider failure, resolution, recheck, two-target full scan and deletion. |
| `members` | 15 | Role changes, suspension, reactivation and offboarding. Group access removed, personal session and foreign membership preserved. Four changes logged. |
| `retries` | 5 | Two overlapping secret revocations returned the same timestamp with one event. Two offboard requests produced one removal, one retry event and residual organization session cleanup. |
| `provider` | 5 | Unavailable provider, warning activity, successful synthetic lookup, mixed result with one skipped address and current provider identity. |
| `approvals` | 7 | Member access denied, invalid reason rejected, self-review rejected, independent approval persisted, repeat rejected, list redacted, one event each for creation and approval. No import or approval consumption. |
| `organizations` | 4 | Three active memberships across two tenants returned exactly the 12 permitted fields. A removed member received an empty list. |

Only `approvals` and `organizations` ran on the final backend install. The earlier tests used the local Prisma 7.4.2 installation, with `provider` and `retries` on the synchronized graph before the last watcher and lock changes. The JSON ledger identifies transcribed and saved outputs. Historical observations retain their original scope.

## Reproduced defects and fixes

1. **P1, Admin secret history.** A retry changed the original revocation time. [Store](../../../backend/admin/adminSecretStore.js) and [handler](../../../backend/routes/admin.js) now check readability and condition the write on active status, verify the persisted value and emit the revocation event only for the winning update. SQLite keeps its legacy blank timestamp handling. PostgreSQL uses NULL. The PostgreSQL change awaits execution.
2. **P1, organization audit integrity.** Offboarding a removed member changed the member row and repeated the transition event. The [handler](../../../backend/routes/orgs.js) keeps the first removal timestamp and logs `member_offboard_retried` while still cleaning up residual access under the existing transaction and membership checks.
3. **P1, breach scan scope.** A null email selector produced HTTP 200 and expanded a targeted scan. The [scan handler](../../../backend/routes/breach.js) now rejects malformed selectors and unsupported input before provider access. An empty JSON object remains the intended full scan. The [dashboard](../../../frontend/src/pages/dashboard/BreachMonitor.tsx) validates identifiers before accepting a summary.
4. **P2, unavailable provider.** Adding an address could report an older or unknown provider and record success after an incomplete scan. The API reports the current provider and warns on incomplete addition. Dashboard activity also warns on incomplete or skipped checks. API behavior was executed. The dashboard passed TypeScript and lint, with visual and interaction checks outstanding.

**P3 maintenance.** Removed unreferenced role and tab tables, capability wrappers, a decryption wrapper, redundant persona lookups, an unused device-trust import, unused integration retry helpers and repeated dashboard normalization and array checks. The shared access resolver, metadata migration and active retry worker remain in place. The organization list now explicitly selects public response fields. A separate source review informed the cleanup. Targeted ESLint reported zero undefined or unused variables across the four backend application files, scenario driver and eight workflows. This review covers the changed paths. Independent release review remains open.

### Additional backend cleanup

A second read-only ESLint pass covered the other 83 tracked backend application JavaScript files, excluding tests, scripts and generated sources. This brings the application scope to 87 files. There were no undefined names. Removed the uncalled private bcrypt writer and its rounds setting from [secretHash.js](../../../backend/lib/secretHash.js), unused error bindings from [activityLogger.js](../../../backend/lib/activityLogger.js) and a redundant lint suppression in [securitySpine.js](../../../backend/org/v3/securitySpine.js). The three affected files then had zero diagnostics. The intentionally discarded `connectionString` binding in [databaseUrl.js](../../../backend/prisma/databaseUrl.js) is retained to prevent the original connection string from overriding parsed options.

The [algorithm inventory](../cryptographic-architecture/CRYPTOGRAPHIC_ALGORITHM_INVENTORY.csv) now describes the remaining legacy verification paths. A direct comparison against `8714982` confirmed that the only changes to the verifier module were the two deletions. Its exported functions, bcrypt readers, active Argon2id writer, cost parameters and migration logic remain unchanged.

Additional one-off Node 22.18.0 checks ran serially after the HTTP scenarios. They are excluded from the 398 requests. Generated synthetic values and peppers were confined to the process. Auth, recovery and human-code verification each accepted the corresponding current Argon2id and historical raw and scoped bcrypt records and rejected mismatched values. All 18 comparisons passed using the Noble provider and default Argon2id profiles. Organization steps executed in order and stopped on failure. A simulated database error emitted only the expected generic log and made no alert attempt. A rejected in-memory alert transport emitted its generic failure log and sensitive metadata was redacted. No real database or webhook was contacted in those checks.

## Local reproduction

Use a clean shell in the qualification worktree with a prepared local SQLite Prisma client, engine and native SQLite binding. The run used Node 22.18.0, npm 10.9.3, Prisma 7.4.2 and better-sqlite3 12.6.2. A script-free install alone does not prepare the native files. The local binding SHA-256 was `f83faac0db0c2737b259073402d83e05eafdde7ff046582ecee280a66056586e`. The [Windows schema engine digest](https://binaries.prisma.sh/all_commits/94a226be1cf2967af2541cca5529f0f7ba866919/windows/schema-engine.exe.sha256) was `ea573556bf8a813f9921fdc313e7bd37cefc8e77e973bd2252f41a275c231083`.

Select only the affected workflow, for example `approvals`. The commands below provide reproduction instructions. Do not replay completed batches for routine continuation.

```powershell
$ErrorActionPreference = 'Stop'
if ((node -v) -ne 'v22.18.0') { throw 'Select the recorded fixture runtime' }
$env:CHECKPOINT_DISABLE = '1'
$env:ZEROKEY_ARGON2_PROVIDER = 'noble'
node backend/scripts/run-disposable-sqlite.js api-m02-scenario approvals
if ($LASTEXITCODE) { throw 'Workflow failed' }
```

For a planned repeat of specific tenant checks, select the corresponding IDs from the [recorded batches](API_SCENARIO_RESULTS.json). Run one batch at a time. To reproduce the whole sequence after a relevant change use the same shell and this loop.

```powershell
$ids = @(1..74) + @(98..176)
for ($i = 0; $i -lt $ids.Count; $i += 12) {
    $batch = @($ids[$i..([Math]::Min($i + 11, $ids.Count - 1))])
    node backend/scripts/run-disposable-sqlite.js api-m02-scenario revoked @batch
    if ($LASTEXITCODE) { throw "Failed batch at index $i" }
}
```

## Dependency evidence

The [78-ID review](DEPENDENCY_REVIEW.csv) remains the historical baseline. For the 23 December checks, only public package names and versions were used with the npm bulk advisory endpoint. The 14:52:10 UTC snapshot covered 764 names. The intermediate frontend with only the Vite update matched 25 IDs and the initial backend matched 69. The [older aligned candidate](ALIGNED_QUALIFICATION.md) separately matched one frontend parser ID and two backend IDs. Both aligned runtime projections returned zero matches. These counts overlap and cannot be added.

| Current input | Local check | Bulk matches on 23 December |
| --- | --- | --- |
| Frontend | Strict script-free installation and dependency listing. 533 physical packages, 582 lock inventory components. The 200 production entries retained their versions and integrity. | Zero matches across 553 names at 14:57:18 UTC. |
| Backend with development tools | Strict offline script-free installation, 218 packages and 218 inventory components. | 57 IDs across seven development pins at 15:05:29 UTC. Nine high, 43 moderate and five low. 55 IDs from the original 78 and two additional IDs. |
| Backend runtime | Separate offline `--omit=dev` installation, 129 physical packages. Prisma tooling excluded. | Zero matches in this projection of the same 209-name backend snapshot. |

Frontend pins [Vite 7.3.8](https://github.com/advisories/GHSA-p4f5-76q4-ffq7), PostCSS 8.5.23, typescript-eslint 8.77.0 and the resolved [selector parser 6.1.6](https://github.com/advisories/GHSA-67xj-gfww-g738). Synthetic Tailwind/PostCSS output matched at 261 bytes. A virtual TypeScript input failed Rollup resolution. An on-disk synthetic TypeScript entry built in memory with Node 24.23.0. Application TypeScript with unused checks and targeted dashboard lint passed. No full application build or browser lifecycle was performed here.

The backend keeps Prisma 7.4.2. It uses `node --watch server.js` for development and drops the unused nodemon graph. The retained semver and defu versions moved from 7.7.4 and 6.1.4 to 7.8.6 and 6.1.7 within the parent ranges. A lock refresh that reclassified 89 development entries was discarded. The final graph preserves the remaining classifications. Prior local installations were retained separately.

Remaining checkout pins are hono 4.11.4 (44), @hono/node-server 1.19.9 (4), mysql2 3.15.3 (3), effect 3.18.4 (2), lodash 4.17.21 (2), deepmerge-ts 7.1.5 (1) and valibot 1.2.0 (1). The separate 7.10.1 candidate still has the [Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw) and [mysql2](https://github.com/advisories/GHSA-f763-mv98-7rv9) tool findings. Reconcile compatible parent packages and test client generation, both database adapters and packaged runtime separation before adoption. No forced peer bypass or unsupported Prisma override was used.

For clean installation checks use a separate empty local copy for each graph. Use `npm ci --strict-peer-deps --legacy-peer-deps=false --ignore-scripts --no-audit --no-fund --prefer-offline --maxsockets=1` in the frontend copy. In the two backend copies use `npm ci --offline --strict-peer-deps --legacy-peer-deps=false --ignore-scripts --no-audit --no-fund` with `--omit=dev` only for the runtime copy. Offline reproduction requires the populated package cache. Generate each inventory from the corresponding lock with `npm sbom --package-lock-only --offline --ignore-scripts --include=dev --sbom-format cyclonedx --strict-peer-deps --legacy-peer-deps=false`. Hashes identify the stored local outputs, including generated metadata. Zero advisory matches only describe the queried versions and snapshot.

## Release boundaries

`node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs verify` reproduced all five historical variant pairs. `check-current local-m02-2cb878d-79a550a` accepted the actual manifests and locks. `check-current codespaces-fix` rejected them as expected. Both `node scripts/prepare-m02-dev-candidate.mjs` and its `--aligned` variant regenerated their original inputs. Reconstruction verifies the retained bytes independently of the live checkout comparison. No new package inherits an earlier inventory or receipt.

Next, qualify a compatible Prisma toolchain locally and validate the changed database paths in a disposable PostgreSQL fixture. Continue the outstanding role, failure, cancellation and browser scenarios. Retain the prior Unicode, archive and UniFFI results at their recorded scope. Linux sanitizer, release provenance, platform, trust, operational and private owner gates remain open. [Section 58](ACCEPTANCE_MATRIX.md#section-58-individual-completion-gates) remains 11 complete, seven partial, one pending and one blocked.
