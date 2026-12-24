# Scoped invite rollback and PostgreSQL lock waits

25 December 2026 IST · M02 **ACTIVE / HOLD** · [local observations and hashes](INVITE_SCOPE_RESULTS.json)

The approved [cancellation and driver patch](INVITE_COMMIT.md) advanced `m02/cloud-qualification` from `1a409fa` to [53ca516](https://github.com/shahchirag0721/ZeroKey/commit/53ca5169df1130ce2552dc4bc4be4842be26a4bd) by normal fast-forward. Remote main remained `a549135`. The following cases ran on later local changes. The application handlers and production package inputs were unchanged.

## API observations

- **Scoped acceptance rollback.** A synthetic member invitation included a group and one read-only vault assignment. Before an injected failure the transaction contained the membership, group link, permission, queued issuance event, acceptance event and inviter notice. The HTTP 500 was expected. The invite returned to pending and none of those writes persisted. A retry by ID committed them once. The fixture found no issued access grant. A later cancellation returned 409.
- **Competing decisions on PostgreSQL.** A first HTTP transaction held the organization write lock before commit. A second request used its own PostgreSQL connection. Each trial required the first connection's PID in the second connection's `pg_blocking_pids` result within 2.5 seconds. Acceptance won the first trial. Owner cancellation won the second. Both waiting requests received 409 with `ORG_INVITE_INVALID`. The fixture checked the saved invite, scoped membership, event and notice counts after both outcomes. No invalid partial assignment or duplicate event was observed. SQLite was excluded from this two-connection test.

| New workflow | Checkout SQLite | Checkout PostgreSQL | Reduced pg 8.16.3 | Reduced pg 8.23.1 |
| --- | ---: | ---: | ---: | ---: |
| `invitescope` | 5 | 5 | 5 | 5 |
| `invitecontention` | — | 7 | 7 | 7 |
| HTTP requests | 5 | 12 | 12 | 12 |

These 41 requests include intentional failures, with four rollback observations and six verified blocker relationships. They extend the [focused route inventory](LOCAL_QUALIFICATION.md#focused-http-regressions). No new application defect was found in this batch. The limited two-request cases leave larger workloads, more roles and cross-domain lifecycle checks open. All six PostgreSQL 16.12 clusters stopped. The synthetic workflows disabled external delivery and recorded zero blocked fetch attempts.

## Dependency scope

The Prisma 7.4.2 checkout ran on Node 22.18.0. New opt-in PostgreSQL-only API comparisons used the same Prisma version and Node 24.23.0. They start from the [128-package generated runtime](FEED_CONSISTENCY.md#dependency-boundary) and omit the 36 SQLite-specific packages, including the native driver and its prebuild installer. The 92 remaining baseline lock entries are unchanged. The separate comparison changes only the root pg declaration and pg entry from 8.16.3 to 8.23.1. Offline npm 10.9.3 reproduced both manifest and lock pairs. Both installations passed strict peer, installed-tree, generated client and driver resolution checks.

The existing 7.10.1 projections retained their 95-package locks and byte-identical manifests. No existing 7.10.1 HTTP result is attributed to the new cases. Sixteen unit tests passed including a test rejecting sixteen incompatible argument combinations. Eight changed JavaScript files passed syntax checks. The security audit regression passed.

The [retained advisory review](ACCOUNT_LIFECYCLE.md) remains separate. The 57 checkout development findings include two still present in the aligned builder. Neither builder received a new version or forced override. No registry rescan, release package approval, browser, physical device, cloud, load or native sanitizer execution occurred.

## Reproduction on changed inputs

Use the Windows x64 [prerequisites and memory guard](INVITE_ROUTING.md#reproduce-only-on-changed-inputs), npm 10.9.3, the reviewed local Node binaries and the prepared checkout clients. Start with no live configuration. Use fresh directories, preserve previous receipts and stop on a failed check. Run serially. The checkout database runs used the existing 780 MiB preflight and started with over 1 GiB free. The commands below use the higher 828 MiB threshold before every PostgreSQL run.

```powershell
node --test --test-concurrency=1 --test-reporter=spec scripts/m02-postgres-only.test.mjs scripts/m02-pg-compat.test.mjs
if($LASTEXITCODE){throw 'module tests'}
Wait-ForMemory 700
node backend/tests/security-audit-regression-check.js
if($LASTEXITCODE){throw 'audit check'}
Wait-ForMemory 700
node backend/scripts/run-disposable-sqlite.js api-m02-scenario invitescope
if ($LASTEXITCODE) {throw 'invitescope'}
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
        $result = node scripts/prepare-m02-api-runtime.mjs --checkout --generated-only $mode $aligned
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
        & $exe scripts/prepare-m02-api-runtime.mjs --checkout --generated-only $mode $aligned $base
        if ($LASTEXITCODE) {throw 'runtime verification'}
    }
    foreach($scenario in @('invitescope','invitecontention')){
        Wait-ForMemory 828
        $scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
        if(Test-Path -LiteralPath $scratch){throw 'existing'}
        Write-Output ([IO.Path]::GetFileName($scratch))
        & $exe (Join-Path $base 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only $scenario
        if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw $scenario}
        'Stopped and exit 0'
    }
}
```

For independent lock reproduction, copy the exact 7.4.2 generated manifest and lock into two fresh scratch directories. In each manifest remove only the direct dependencies `better-sqlite3` and `@prisma/adapter-better-sqlite3`. Set the second manifest's `pg` dependency to exactly 8.23.1, preserving key order and two-space LF serialization. In each directory run `npm.cmd install --cache $cache --package-lock-only --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund`. Compare both file digests with the receipts.
