# Invite cancellation, rollback and PostgreSQL driver compatibility

25 December 2026 IST · M02 **ACTIVE / HOLD** · [machine-readable local observations](INVITE_COMMIT_RESULTS.json)

The approved 16-file [routing patch](INVITE_ROUTING.md) advanced `m02/cloud-qualification` from `c4a5055` to [1a409fa](https://github.com/shahchirag0721/ZeroKey/commit/1a409fa2f8c1e7516c4c2ddc4cbc7994d02a042b) by normal fast-forward. GitHub main remained at `a549135`. These results concern subsequent local changes.

## Application findings

- **P2 lifecycle consistency.** Direct cancellation of an elapsed pending invite returned HTTP 200 in the SQLite reproduction. The owner list already retired those rows as expired, causing cancellation after listing to return 409. The cancellation handler now samples time after locking and rechecking membership. Its conditional write only revokes live rows. If the matching pending row has expired, it commits the expiry, returns the existing 409 conflict and emits no revocation event. Unrelated changes retain the guarded conflict path.
- **Regression coverage.** The acceptance fixture checks the member, invitation, event and owner notice inside the transaction, interrupts before commit and expects HTTP 500. All four changes rolled back. A token retry succeeded, a duplicate ID request returned 409 and exactly one member, event and notice persisted. The expected generic operation error in each run comes from the deliberate interruption. No application change was needed for this rollback case.

## Executed local checks

| Workflow | Checkout SQLite | Checkout PostgreSQL | Reduced pg 8.16.3 | Reduced pg 8.23.1 |
| --- | ---: | ---: | ---: | ---: |
| `invitecancel` | 10 | 10 | 10 | 10 |
| `invitecommit` | 4 | 4 | 4 | 4 |
| Total HTTP requests | 14 | 14 | 14 | 14 |

All 56 post-fix HTTP assertions passed. Excluded the initial failing reproduction. Expiry covered direct cancellation, listing first and moving the expiry between initial read and transaction entry. A live invite still produced a single revocation. The timing change was deterministic, without a real lock-contention workload. Delivery was disabled. No external fetch attempts were recorded. The six PostgreSQL 16.12 fixtures stopped cleanly.

The checkout ran Node 22.18.0 and Prisma 7.4.2. Both fresh reduced installations ran the same 123 source files on Node 24.23.0 and Prisma 7.10.1. The pinned opt-in mode changes only pg and its root version declaration. All 94 other lock entries were identical. Offline npm 10.9.3 generated the same candidate lock from the baseline. Each 95-package install passed strict peer checks, package resolution and the installed tree inspection. The test tooling still rejects combinations with SQLite or binding installation.

Fifteen dependency tests passed across the two affected suites, including a check covering ten invalid combinations. All eight changed JavaScript files passed syntax checks. The repository security audit regression passed. Checkout and production dependency manifests and locks remain unchanged. No new registry scan, production driver selection, browser, load, cloud, native sanitizer or release qualification occurred. The existing build-tool findings remain open. The [270-route inventory](LOCAL_QUALIFICATION.md#focused-http-regressions) still has partial scenario evidence.

## Reproduction on changed inputs

Use the Windows prerequisites, version and SHA-256 checks, memory guard and local tools from [the reduced runtime procedure](INVITE_ROUTING.md#reproduce-only-on-changed-inputs). Work in a clean shell without production configuration. Keep the same checkout and aligned inputs. Stop on any failure. Run only the new cases, one at a time.

```powershell
node --test --test-concurrency=1 --test-reporter=spec scripts/m02-postgres-only.test.mjs scripts/m02-pg-compat.test.mjs
if($LASTEXITCODE){throw 'module tests'}
Wait-ForMemory 700
node backend/tests/security-audit-regression-check.js
if($LASTEXITCODE){throw 'audit check'}
foreach($case in @('invitecancel','invitecommit')){
  Wait-ForMemory 700
  node backend/scripts/run-disposable-sqlite.js api-m02-scenario $case
  if($LASTEXITCODE){throw $case}
}
$node24=(Resolve-Path '../argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
if((Get-FileHash -LiteralPath $node24 -Algorithm SHA256).Hash -ne '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25'){throw 'binary'}
if((& $node24 -v) -ne 'v24.23.0'){throw 'Node 24'}
$cache=(Resolve-Path 'runtime/npm-cache').Path
$aligned='runtime/m02-aligned-qV1W79'
$pg='C:/Program Files/PostgreSQL/16/bin'
foreach ($mode in @('checkout','--postgres-only','--postgres-only-pg-compat')) {
    Wait-ForMemory 700
    $base = $PWD.Path
    $exe = (Get-Command node).Source
    if ($mode -ne 'checkout') {
        $result = node scripts/prepare-m02-api-runtime.mjs --aligned --generated-only $mode $aligned
        if ($LASTEXITCODE) {throw 'prepare'}
        $name = ($result | ConvertFrom-Json).directory
        if ($name -notmatch '^m02-api-runtime-[a-zA-Z0-9]+$') {throw 'stage name'}
        $base = (Resolve-Path (Join-Path 'runtime' $name)).Path
        Push-Location (Join-Path $base 'backend')
        try {
            Wait-ForMemory 700
            npm.cmd ci --cache $cache --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund
            if ($LASTEXITCODE) {throw 'install'}
            Wait-ForMemory 700
            npm.cmd ls --cache $cache --all --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false | Out-Null
            if ($LASTEXITCODE) {throw 'dependency tree'}
        } finally {Pop-Location}
        $exe = $node24
        Wait-ForMemory 700
        & $exe scripts/prepare-m02-api-runtime.mjs --aligned --generated-only $mode $aligned $base
        if ($LASTEXITCODE) {throw 'runtime verification'}
    }
    foreach($scenario in @('invitecancel','invitecommit')){
        Wait-ForMemory 780
        $scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
        if(Test-Path -LiteralPath $scratch){throw 'existing'}
        Write-Output ([IO.Path]::GetFileName($scratch))
        & $exe (Join-Path $base 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only $scenario
        if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw $scenario}
        'Stopped and exit 0'
    }
}
```

For an independent lock reproduction, copy only the two baseline reduced npm inputs into a new scratch directory. There, run `npm.cmd install pg@8.23.1 --save-exact --cache $cache --package-lock-only --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund` and compare both SHA-256 values with the recorded candidate.
