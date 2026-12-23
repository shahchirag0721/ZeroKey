# Preference writes and isolated API dependencies

24 December 2026 IST · Windows x64 · modified `2d1204d` · **M02 ACTIVE / HOLD**

[Machine-readable results](PREFERENCES_RUNTIME_RESULTS.json) include the source hashes, unsuccessful attempts, the 12 completed runs and both npm lookups. The approved prior patch is local commit `2d1204dde6ae876a55d2d82b17b6a47beba508ee`. Its tree excludes this work.

## Application fixes

Two sessions updated different fields of one account. Both settings handlers read a whole row and wrote it back after another session had saved a different field. The first SQLite run lost both a seven-minute auto-lock and an opt-out from share notifications. A scoped fixture pauses the first upsert, completes the second HTTP request against the real database and resumes the first. It restores the hook in a finally block.

The handlers now update only accepted fields. Creation supplies the previous defaults. Existing clamps, session authentication, CSRF, activity records and account ownership checks remain. The notification and security tests check initial insert and existing records. Explicit writes to the same field still follow commit order.

The Settings client previously submitted unrelated values. A synthetic auto-lock-only request also sent 15 minutes, a 30-minute session expiry and dark mode false. Settings now sends the edited fields. A queue per endpoint merges pending fields, serializes requests, drops work across session changes and guards reads until the entire settings refresh completes. Notification controls save from explicit edits instead of a render-triggered timer. Server hydration does not issue writes. A second regression reproduced a slower refresh remaining eligible after a newer one completed. The page now checks refresh order independently of each individual GET. Reversed response order passed for both settings groups. Already deployed clients that explicitly send entire snapshots can still overwrite newer values.

## Executed cases

Each row ran once successfully in each configuration. All calls used synthetic accounts and loopback HTTP. Counts include deliberate denials.

| Scenario | Calls per configuration | Assertions |
| --- | ---: | --- |
| `preferences` | 13 | Four controlled interleavings, reads through both sessions, clamps, eight events and no foreign preference row |
| `notices` | 17 | Two independent organizations invite one account. Muting suppresses only its notification. The second invite produces one notification. A foreign read returns 404. Repeated reads retain the first timestamp and read-all changes zero rows. |
| `ranges` | 9 | Four invalid requests rejected before transport, mixed responses, deduplication, one transient retry, duplicate entries and unsafe counts rejected, recovery and cache reuse. Five in-memory responses per run. No external provider or real corpus. |

| Installed API graph | SQLite | PostgreSQL 16.12 |
| --- | ---: | ---: |
| Checkout Prisma 7.4.2 | 39 | 39 |
| Isolated Prisma 7.10.1 | 39 | 39 |

All six PostgreSQL fixtures stopped with zero exit and no remaining postmaster PID. The checkout SQLite range setup originally stopped with Node memory exhaustion. Only its completed retry counts. The total of 156 observations adds scenario depth to the existing 270 routes. No route is promoted to exhaustive coverage.

The client regression used an in-memory Axios adapter with 1.23.0. The changed Settings controls check passed separately. TypeScript 5.9.3 checked 305 application inputs with the isolated Axios declarations and emitted no diagnostics. Focused ESLint passed on the four changed TypeScript files. After the final refresh-order adjustment, all three affected libraries passed targeted type and lint checks again. Browser interaction, a production build and the full UI suite were outside this run.

## Dependency findings

The first public npm bulk lookup found [GHSA-26pv-57r2-4g6r](https://github.com/advisories/GHSA-26pv-57r2-4g6r) on Axios 1.21.1. The checkout frontend dependency and its existing override now pin 1.23.0. The only lock changes are the root requirement, Axios and removal of its unused proxy-from-env dependency. A fresh script-disabled strict install had 532 installed packages. The dependency listing and lockfile policy passed. Its manifest and lock bytes match the changed checkout. The checkout's pre-existing node_modules still contains 1.21.1. Use a clean install of the changed lock for any new build. Earlier frontend packages keep their own dependency exposure and require separate review.

| npm lock | Entries after | Distinct matches before → after |
| --- | ---: | ---: |
| Checkout frontend | 581 | 1 → 0 |
| Checkout backend | 218 | 57 → 57, all development paths |
| Aligned backend tooling | 263 | 2 → 2, both high and included in the 57 |
| Projected API runtime | 132 | 0 → 0 |

Both lookups submitted only public names and versions. The combined distinct count went from 58 to 57. Checkout backend matches include nine high, 43 moderate and five low. The aligned tooling still pins [Effect 3.20.0](https://github.com/advisories/GHSA-7589-6fvf-x4pw) and [mysql2 3.24.4](https://github.com/advisories/GHSA-f763-mv98-7rv9). The Prisma 7.10.1 parents require those exact versions. A compatible stable parent update or a separately reviewed migration is required. No forced child overrides or backend dependency promotion. npm also warns that prebuild-install 7.1.3 is deprecated. It remains a declared dependency of better-sqlite3.

The projected API install skips lifecycle scripts. SQLite uses the reviewed schema, normalized DDL and exact Windows x64 ABI 127 binding from the [aligned comparison](ALIGNED_QUALIFICATION.md). It retains temporary-file attestation. Both engines verify generated clients. Package checks reject nested or mixed-case module directories where inappropriate, verify the driver resolved by the SQLite adapter and check the binding selected by its loader. Eight targeted offline tests passed, including rejection of stale schema, substituted SQL, binding drift, missing metadata, changed manifest and lock drift. No developer CLI was installed in the projection. This does not qualify release packaging.

The [retained lock helper](../../../scripts/m02-retained-locks.mjs) reproduced all five historical variant pairs and both previous candidate graphs. The new local pair passed direct comparison. The earlier local pair and codespaces-fix were rejected against the changed files. Historical inputs remain for reproduction only.

## Local reproduction

Use the qualification root, Windows x64, Node 22.18.0, npm 10.9.3, PostgreSQL 16.12, reviewed [aligned inputs](ALIGNED_QUALIFICATION.md) and populated local npm cache. Use clean shells with no module injection. Run only an affected case at a time. Monitor free physical memory and Windows commit headroom before each step. Keep the existing workload limits. This SQLite binding applies only to the recorded Windows setup.

```powershell
$ErrorActionPreference = 'Stop'
$aligned = (Resolve-Path 'runtime/m02-aligned-qV1W79').Path
$cache = (Resolve-Path 'runtime/npm-cache').Path
$pg = 'C:/Program Files/PostgreSQL/16/bin'
$lineage = 'docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs'
node $lineage check-current local-m02-e4eb345-79a550a
if ($LASTEXITCODE) { throw 'Checkout locks' }
$prepared = node scripts/prepare-m02-api-runtime.mjs --sqlite $aligned
if ($LASTEXITCODE) { throw 'Preparation' }
$stage = (Resolve-Path (Join-Path 'runtime' ($prepared | ConvertFrom-Json).directory)).Path
Push-Location (Join-Path $stage 'backend')
try {
    npm.cmd ci --cache $cache --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Isolated install' }
    npm.cmd ls --cache $cache --offline --all --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false
    if ($LASTEXITCODE) { throw 'Dependency listing' }
} finally { Pop-Location }
node scripts/prepare-m02-api-runtime.mjs --sqlite $aligned $stage --install-binding
if ($LASTEXITCODE) { throw 'Install the reviewed binding once' }
```

Use `preferences`, `notices` or `ranges`. Recheck the staged source and tree before starting a staged scenario. The original PostgreSQL-only preparation remains available without `--sqlite`.

```powershell
$case = 'preferences'
node scripts/prepare-m02-api-runtime.mjs --sqlite $aligned $stage
if ($LASTEXITCODE) { throw 'Verify current staged inputs' }
node (Join-Path $stage 'backend/scripts/run-disposable-sqlite.js') api-m02-projected $case
if ($LASTEXITCODE) { throw 'Projected SQLite' }
```

For a separate PostgreSQL run choose `$stage` after verification or `$PWD.Path` for the checkout. Checkout SQLite uses `node backend/scripts/run-disposable-sqlite.js api-m02-scenario preferences` with its original Prisma CLI.

```powershell
$base = $stage
$scratch = Join-Path $base ('runtime/m02-pg-api-' + [guid]::NewGuid().ToString('N'))
node (Join-Path $base 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only $case
if ($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))) { throw 'Fixture or shutdown failed' }
```

A future client check can run `node frontend/scripts/verify-security-preference-sync.mjs` in a fresh checkout with the updated strict installation. The optional registry check is `node scripts/audit-public-npm-locks.mjs --m02-comparison $aligned $stage`. Its findings are time-specific.

## Remaining gates

Review remaining role, failure, cancellation, concurrency and browser cases. Complete compatible toolchain remediation and fresh release packaging review. Native instrumented Linux evidence is still pending. Cloud testing stays paused. See the [milestone review](MILESTONE_REVIEW.md#implementation-and-remaining-gates) for platform, release, operational and private owner requirements. M01 remains verified and closed. M03 has not started.
