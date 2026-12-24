# Account scheduling and runtime dependency checks

24 December 2026 IST · local modifications to `5c3f5f9` · **M02 ACTIVE / HOLD**

[Results and input hashes](ACCOUNT_LIFECYCLE_RESULTS.json) accompany this report. The 37-file preference and dependency patch was committed locally as `5c3f5f9491d3f9efdd41a6c6818c7ee73d1693c1`. The results below cover later changes.

## Defects reproduced

- Two authenticated requests could both decide that the account had no schedule before either transaction wrote it. SQLite recorded two schedules and two success events. The first response reported four revocations, which was the number of deleted device registrations. No personal or organization session row had a new revocation timestamp. Access was already denied through device removal and the pending account status.
- Two overlapping cancellations returned success even when the second write removed no record. An older response could also apply to a replacement request.
- A login and a recovery flow that had read the previous status both completed with HTTP 200 after scheduling. The first created a device and session. The other created a reset challenge.

## Changes

The schedule transaction takes the existing per-account database lock, checks the latest schedule and verifies the requesting session and device before committing. Overlapping authenticated requests return the original pending schedule. The transaction revokes the personal and organization sessions, clears device registrations and outstanding login challenges, and reports the number of newly marked personal sessions. Prior revocation dates are preserved. The shared revocation routine keeps the existing optional session exception for credential changes. An array cannot stand in for confirmation text.

Cancellation captures the observed request before credential verification. The transaction checks the verified account, current request ID and live waiting window under the same account lock. Only an actual removal records cancellation success. Any legacy verifier upgrade after that removal still uses a conditional write. Login checks the account status again before creating a device, session or MFA challenge. Recovery checks again before issuing a reset challenge. No purge code, schema, production configuration, authentication requirements or waiting periods changed.

## New synthetic workflows

| Selector | HTTP observations | What the assertions cover |
| --- | ---: | --- |
| `deletion` | 6 | Two valid sessions, one schedule and event, exact seven-day interval, two new personal and two organization revocations, prior timestamp retained, no changes to a peer |
| `cancellation` | 4 | One success, duplicate refusal, replacement preserved, elapsed request retained, peer and audit isolation |
| `inflight` | 9 | Three positive controls and three scheduling interleavings for login, MFA challenge issuance and recovery. No new session, device or challenge remains after the schedule. |
| `rollback` | 4 | Non-string confirmation rejected, deliberate failure after transactional writes, complete rollback, usable original session and rejection when that session retires before scheduling |

The harness runs one case per process against attested temporary SQLite files or new loopback-only PostgreSQL clusters. It interposes an actual second HTTP request at a selected operation and restores the fixture hook in a finally block. It uses synthetic secrets, keeps the server's guards enabled and never runs a purge. A generic route failure is expected for the injected rollback. These are deterministic orderings. Multi-client contention and the full role, device and browser matrix remain open.

## Executed results

Each cell counts 23 completed HTTP observations. The four workflows total 92 across both engines and versions. Repeated development runs and the extra timeout verification are excluded from this matrix.

| Prisma | SQLite | PostgreSQL 16.12 |
| --- | --- | --- |
| 7.4.2 | 23 in two successive isolated checkout projections | 23 with the checkout clients |
| 7.10.1 | 23 in the separate 132-package installation | 23 in the same installation |

The first 7.4.2 rollback fixture ran on the 119-source input before the later login changes. The other three SQLite scenarios ran on the 120-source input before a PostgreSQL-only timeout adjustment. The first projected PostgreSQL cancellation stopped at a 10-second HTTP deadline. The local harness now allows 45 seconds for auth calls in its PostgreSQL cancellation and in-flight scenarios, preserving default PostgreSQL recovery verification costs. The unchanged shorter deadline applies elsewhere. On a fresh 7.4.2 projection, that specific case then passed all four requests. The later 7.4.2 and 7.10.1 installations have the same application and fixture source digest. All PostgreSQL runs, including the timeout, stopped with no postmaster PID left behind.

After the fixes, the harness verified one initial schedule, correct revocations, one actual cancellation, a 400 on the overlapping retry, preservation of a replacement, and a 403 after the waiting period. Sign-in and MFA challenge creation returned 409 when interrupted. Recovery returned 403. The valid control calls succeeded. No real accounts, purge, external provider or cloud workload were used.

The 15 changed JavaScript sources passed syntax checks. The existing account security regression, retained 7.10.1 runtime check, and deliberate rejection of a mislabelled 7.10.1 runtime in the 7.4.2 comparison slot passed. Independent review covered the account handlers, shared session helper and new fixtures. No browser interaction, real device approval or Linux sanitizer qualification is inferred.

## Dependency decision

The [checkout projection](../../../scripts/m02-api-projection.mjs) creates a separate script-free backend API package from the recorded checkout manifest and lock. It drops the development and devOptional entries only from the new test graph. It requires the reviewed input pair, pinned output digests, complete generated clients, physical package inventory, local driver resolution, checked SQLite DDL and the matching native binding. Handlers and the test launcher stay in the test workspace. The normal backend manifest, lockfile, build commands, deployment and cloud workflows are unchanged. The two offline projection tests cover retention of optional runtime entries, source immutability, absence of build tools, mismatched inputs and exact output drift.

The [public npm comparison](ACCOUNT_LIFECYCLE_RESULTS.json) submitted 756 public package names and 834 distinct name/version pairs. Registry dates and digests are recorded as returned. No proprietary code, account input or fixture values were sent. Each pair only needs one lookup across graphs.

| Graph | Entries | Distinct matched advisories |
| --- | ---: | ---: |
| Frontend checkout | 581 | 0 |
| Backend checkout | 218 | 57, all on development paths |
| Aligned 7.10.1 backend tools | 263 | 2 high, already present in the 57 |
| Separate 7.4.2 API runtime | 129 | 0 |
| Separate 7.10.1 API runtime | 132 | 0 |

The 57 matches comprise nine high, 43 moderate and five low. The two runtime results establish isolation for these specific installs. They do not clear build tooling or deployment artifacts. The earlier [78-ID review](DEPENDENCY_REVIEW.csv) remains historical evidence. The deprecated prebuild-install 7.1.3 dependency remains in the SQLite graph.

For every stable published 7.x version from 7.4.2 examined in this lookup, Prisma pins a matching @prisma/config release. The public [Prisma package metadata](https://registry.npmjs.org/prisma) and [config metadata](https://registry.npmjs.org/%40prisma%2Fconfig) give these exact dependencies.

| Prisma and config versions | Effect | mysql2 |
| --- | --- | --- |
| 7.4.2 and 7.5.0 | 3.18.4 | 3.15.3 |
| 7.6.0, 7.7.0, 7.8.0, 7.9.0, 7.9.1 and 7.10.0 | 3.20.0 | 3.15.3 |
| 7.10.1 | 3.20.0 | 3.24.4 |

The fixed releases for the two aligned findings start at [Effect 3.22.1](https://github.com/advisories/GHSA-7589-6fvf-x4pw) and [mysql2 3.25.0](https://github.com/advisories/GHSA-f763-mv98-7rv9). None of the nine pairs meets both conditions. No package override or removal of required tooling was used. Prisma 8 requires a [different library per database and has Early Access SQLite support](https://www.prisma.io/docs/orm/supported-versions). Reassess stable parents or separately qualify that migration with both databases, generation, schema, package, rollback and interoperability evidence.

## Local reproduction

Use the [Windows prerequisites and reviewed SQL inputs](PREFERENCES_RUNTIME.md#local-reproduction) in the qualification checkout, a populated project cache and a clean shell. Verify Node 22.18.0, npm 10.9.3, PostgreSQL 16.12, both generated clients and the exact better-sqlite3 12.6.2 binding for Node ABI 127. The aligned directory supplies the hash-checked SQLite DDL for both versions. The 7.4.2 package uses its own checkout clients and native binding. Use a new directory for every changed source set. Monitor free physical and commit memory before each step and stop at the first error.

```powershell
$ErrorActionPreference = 'Stop'
$aligned = (Resolve-Path 'runtime/m02-aligned-qV1W79').Path
$cache = (Resolve-Path 'runtime/npm-cache').Path
$pg = 'C:/Program Files/PostgreSQL/16/bin'
function New-LocalApiFixture([switch]$Checkout) {
    $options = @('--sqlite')
    if ($Checkout) { $options = @('--checkout', '--sqlite') }
    $receipt = node scripts/prepare-m02-api-runtime.mjs @options $aligned
    if ($LASTEXITCODE) { throw 'Preparation failed' }
    $dir = (Resolve-Path (Join-Path 'runtime' ($receipt | ConvertFrom-Json).directory)).Path
    Push-Location (Join-Path $dir 'backend')
    try {
        npm.cmd ci --cache $cache --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund | Out-Host
        if ($LASTEXITCODE) { throw 'Install failed' }
        npm.cmd ls --cache $cache --offline --omit=dev --all --ignore-scripts --strict-peer-deps --legacy-peer-deps=false | Out-Null
        if ($LASTEXITCODE) { throw 'Dependency listing failed' }
    } finally { Pop-Location }
    node scripts/prepare-m02-api-runtime.mjs @options $aligned $dir --install-binding | Out-Host
    if ($LASTEXITCODE) { throw 'Verification failed' }
    return $dir
}
$checkoutApi = New-LocalApiFixture -Checkout
$alignedApi = New-LocalApiFixture
```

Select one affected case per invocation. For the aligned installation set `$stage = $alignedApi` and use `--sqlite` alone in the verifier. For the original checkout PostgreSQL fixture use `$PWD.Path` as the base after checking the checkout inputs.

```powershell
$case = 'cancellation'
$stage = $checkoutApi
node scripts/prepare-m02-api-runtime.mjs --checkout --sqlite $aligned $stage
if ($LASTEXITCODE) { throw 'Stale preparation' }
node (Join-Path $stage 'backend/scripts/run-disposable-sqlite.js') api-m02-projected $case
if ($LASTEXITCODE) { throw 'SQLite failed' }
```

For PostgreSQL use a fresh scratch directory and confirm shutdown.

```powershell
$scratch = Join-Path $stage ('runtime/m02-pg-api-' + [guid]::NewGuid().ToString('N'))
node (Join-Path $stage 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $stage 'database/postgresql') --scratch $scratch --m02-api-only $case
if ($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))) { throw 'Check fixture and shutdown' }
```

Use `node --test --test-concurrency=1 scripts/m02-api-projection.test.mjs` for offline projection checks. A fresh advisory lookup uses `node scripts/audit-public-npm-locks.mjs --m02-runtime-comparison $aligned $alignedApi $checkoutApi`. Keep each lookup time-specific.

## Decision

M01 remains verified and closed. M02 stays **ACTIVE / HOLD**. The existing 270-route ledger is unchanged. Complete the remaining per-role, workflow, browser and device checks, independent release verification, operational acceptance and genuine Linux native sanitizer runs before closing the relevant gates. Cloud testing stays paused and M03 has not started.
