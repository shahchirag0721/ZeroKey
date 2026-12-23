# M02 local PostgreSQL API comparison

23 December 2026 IST, Windows x64. Modified source based on local commit `c7acf972783e053a8f264acfe78df9efb5904f82`. M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud testing remains paused. M03 has not started.

## Observed behavior

The [execution ledger](POSTGRESQL_API_RESULTS.json) records stdout summaries, source and lock hashes, process exits and shutdown observations. The two columns exercise the same three workflows on different Prisma installations. Each cell used its own fresh PostgreSQL 16.12 cluster with a generated SCRAM password and only loopback TCP enabled. Each process exited zero, with the postmaster PID file absent after shutdown. No external provider calls were observed.

| Scenario | Checkout 7.4.2 | Projected runtime 7.10.1 | What passed on both |
| --- | ---: | ---: | --- |
| `retries` | 5 | 5 | Overlapping revocations returned one timestamp and one revocation event. Offboarding preserved the first removal and recorded the retry separately while revoking residual access. |
| `secrets` | 12 | 12 | Member and foreign references denied, history redacted, replacement preserved, unreadable row unchanged and three events recorded. |
| `members` | 15 | 15 | Role checks, suspension, reactivation and offboarding, one group membership removed and one organization session revoked. Personal session and foreign member preserved. |
| Requests meeting assertions | 32 | 32 | 64 comparison requests including expected denials. |

These are additional local observations on existing routes. They do not increase the distinct route count or establish complete handler coverage. The [earlier 398-request SQLite record](API_SCENARIOS.md) is unchanged. No application defect was reproduced on PostgreSQL in these workflows. No application, production configuration or release lock was changed after the local commit.

## Fixture isolation and review

The [launcher](../../../backend/tests/secret-rotation-postgresql-check.js) accepts exactly one `--m02-api-only` scenario with a private scratch directory, the repository SQL directory and local binary directory. It loads schema files 001 through 005 and 007 into the single disposable database. The account identity registry, backup, profile, browser and unrelated store tests are outside this mode. The [target check](../../../backend/tests/fixtures/m02-target.js) validates the Prisma singleton, empty user table, server address, port, listening interfaces, role, database, socket configuration and actual cluster directory. Authorization to seed session-bound grants is scoped to that client during the workflow. No real MFA or real credentials were used.

Independent review identified two fixture gaps following the comparison. A valid SQLite proof could accompany a different cached client, and an extra staged source path could shadow a reviewed dependency. The guard now checks the connected SQLite file and the [preparation script](../../../scripts/prepare-m02-api-runtime.mjs) rejects unexpected source files and nested dependency directories. Five automated isolation tests passed. Separate negative staging checks rejected an earlier source tree after edits, a nested `backend/routes/node_modules` and an extra `backend/tests/extra.js`. Initial guard test setup loaded the grant helper before selecting a synthetic database. The test now controls import order.

After those changes, only the five-request retry workflow was repeated on SQLite 7.4.2 and a freshly prepared PostgreSQL 7.10.1 runtime. Both passed. Those checks are separate from the 64 comparison requests. Secret and member results describe the preceding fixture revision. The ledger records both source digests.

## Dependency result

Rechecked all matching version ranges in both saved 23 December npm bulk snapshots, grouping by advisory URL after range matching. A first comparison attempt assumed a single range per advisory. The snapshots contain multiple affected semver branches for one ID, so the final check retained all ranges. This was an offline recheck of [previous registry data](API_SCENARIO_RESULTS.json). No new registry audit or release sign-off is implied.

- Checkout backend development graph remains at 57 matches in 218 entries. The frontend graph remains at zero. All seven flagged backend versions are exact pins of Prisma, its tools or Chevrotain. The [earlier runtime install](API_SCENARIOS.md#dependency-evidence) excluded the development tools.
- The separate 263-entry Prisma 7.10.1 development graph matched two high IDs already present in the checkout. [Effect 3.20.0](https://github.com/advisories/GHSA-7589-6fvf-x4pw) is pinned by @prisma/config and [mysql2 3.24.4](https://github.com/advisories/GHSA-f763-mv98-7rv9) by the CLI. The cited fixed versions are 3.22.1 and 3.25.0 respectively. No exact parent pin was overridden.
- The existing unprojected omit-only install still contains both packages among 262 packages. The new strict offline install used the [reviewed runtime projection](ALIGNED_QUALIFICATION.md) with 132 packages. Its package paths, versions, resolved sources and integrity matched the earlier physical projection. Both flagged libraries and the CLI were absent. The PostgreSQL generated client matched the canonical schema and the reviewed builder output. The runtime had zero matches in those snapshots. npm warned that prebuild-install 7.1.3 is deprecated.
- A default-cache attempt lacked the Express tarball and a registry retry encountered a reset. All 132 integrity-pinned tarballs were found and checked in the project cache. Both successful projections installed offline into fresh directories. No installation scripts ran. No existing evidence was reused as a new pass.

## Reproduction

Use a clean shell at the qualification root. Prerequisites include Node 22.18.0, npm 10.9.3, PostgreSQL 16 binaries, the locally prepared checkout clients and native SQLite binding, and an existing [aligned input](ALIGNED_QUALIFICATION.md) with generated clients and projected backend files. Use the absolute path of the aligned input as `$aligned`. The two runtime directories below are examples from the commands. Run only the affected scenario and retain a unique scratch directory for each invocation.

```powershell
$ErrorActionPreference = 'Stop'
$aligned = (Resolve-Path 'runtime/m02-aligned-qV1W79').Path
$cache = (Resolve-Path 'runtime/npm-cache').Path
$pg = 'C:/Program Files/PostgreSQL/16/bin'
if ((node -v) -ne 'v22.18.0') { throw 'Select the recorded Node version' }
node --test --test-concurrency=1 backend/tests/m02-target.test.cjs
if ($LASTEXITCODE) { throw 'Isolation checks failed' }
$prepared = node scripts/prepare-m02-api-runtime.mjs $aligned
if ($LASTEXITCODE) { throw 'Preparation failed' }
$stage = (Resolve-Path (Join-Path 'runtime' ($prepared | ConvertFrom-Json).directory)).Path
Push-Location (Join-Path $stage 'backend')
try {
    npm.cmd ci --cache $cache --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Install failed' }
    npm.cmd ls --cache $cache --all --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false
    if ($LASTEXITCODE) { throw 'Dependency listing failed' }
} finally { Pop-Location }
node scripts/prepare-m02-api-runtime.mjs $aligned $stage
if ($LASTEXITCODE) { throw 'Verification failed' }
```

For the checkout use `$PWD.Path` as the root. For the verified separate install use `$stage`. This example runs only `retries`. The original additional selectors are `secrets` and `members`. The [later batch](INVITE_PASSKEY.md) adds `invites`, `closed` and `passkeys`. Each invocation uses PostgreSQL locally. The last command is the separate SQLite parity check.

```powershell
function Invoke-M02LocalScenario([string]$root, [string]$scenario) {
    $scratch = Join-Path $root ('runtime/m02-pg-api-' + [guid]::NewGuid().ToString('N'))
    node (Join-Path $root 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $root 'database/postgresql') --scratch $scratch --m02-api-only $scenario
    if ($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))) { throw 'Check the fixture and shutdown' }
}
Invoke-M02LocalScenario $PWD.Path 'retries'
Invoke-M02LocalScenario $stage 'retries'
node backend/scripts/run-disposable-sqlite.js api-m02-scenario retries
if ($LASTEXITCODE) { throw 'SQLite regression failed' }
```

## Open gates

Use a supported stable Prisma family that resolves both development pins and verify the projected runtime in the intended packaging workflow before changing the checkout. Preserve the local-only status of the projection. Full PostgreSQL regression, production TLS and operational verification, instrumented Linux sanitizer runs, supported browser and device evidence, independent review and private owner acceptance remain open. See [remaining gates](MILESTONE_REVIEW.md#implementation-and-remaining-gates).
