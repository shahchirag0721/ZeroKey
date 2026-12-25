# Passkey removal consistency and website worker dependencies

25 December 2026 IST · M02 **ACTIVE / HOLD** · [Local results and SHA-256 records](PASSKEY_CONSISTENCY_RESULTS.json)

The approved [recovery cancellation patch](RECOVERY_CANCELLATION.md) advanced `m02/cloud-qualification` from `7b50366` to [c0456db](https://github.com/shahchirag0721/ZeroKey/commit/c0456dbe89237582ec8e2e851953893d808247c1) by normal fast-forward. GitHub returned unchanged main at `a549135`. This report covers subsequent local changes. All API observations used disposable databases, loopback and synthetic records. WebAuthn ceremonies remain disabled.

## Q07 passkey removal

Two SQLite failures in [DELETE /api/auth/passkeys/:passkeyId](../../../backend/routes/auth.js) motivated the changes. The pre-fix observations are excluded from the counts below.

- **Session retirement, P1 local priority.** A request accepted before logout, rotation or expiry still removed the passkey and wrote a warning after the session ended. Each returned 200. The handler now takes the same account lock as logout and rotation and checks the original session, owner and expiry inside the write transaction. It keeps the conditional delete bound to the owner, row and credential ID. Each retired session received 401 on both databases. The original row stayed unchanged and no removal event appeared.
- **Missing removal history, P1 local priority.** A simulated event write failure was logged but the API still returned 200. The handler now writes the warning in the same transaction as deletion using `persistActivityEvent`. A failed write returned 500 and left the passkey intact. The one-use grant stays consumed. A retry without a new grant returned 403, a fresh grant allowed one removal with one warning, and another retry returned 403. The existing alert callback runs only after commit.

The [fixture](../../../backend/tests/fixtures/m02-passkey-removal.js) controls the order of completed operations between the initial read and the write. It also checks the row and event tables. Independent source review found no blocking issue. Actual lock wait timing and external alert delivery remain untested.

| Scenario | SQLite checkout | PostgreSQL aligned | HTTP total |
| --- | ---: | ---: | ---: |
| `passkeysession` including logout and rotation | 5 | 5 | 10 |
| `passkeyhistory` including rollback and retry | 4 | 4 | 8 |
| `passkeys` affected handler regression | 9 | 9 | 18 |

Six runs produced 36 expected HTTP outcomes including deliberate errors. Half cover new cases. The [competing removal regression](INVITE_PASSKEY.md) confirmed a single successful deletion and warning, preservation of the other user's row and denial on reused grants. All three PostgreSQL instances stopped. The additional projected SQLite launcher options were registered only. No new route or acceptance gate is counted as complete.

## Q08 website worker dependencies

The [website harness](../../../frontend/scripts/fixtures/m02-website-harness.mjs) previously inspected the main Vite graph alone. Vite compiles workers separately. The fixture now checks the entry path and package origin for each graph with a separate plugin instance. Four [synthetic graph tests](../../../frontend/scripts/fixtures/m02-website-dependencies.test.mjs) passed. They cover correct separation, missing workers or imports, unexpected package locations and duplicate or incorrect entries.

The Settings and Login recovery builds each produced the following observed imports from the isolated install.

| Graph | npm imports |
| --- | --- |
| Main entry | Axios 1.23.0 and @noble/hashes 2.0.1 |
| Argon2 worker | @noble/hashes 2.0.1 |
| Vault readback worker | None |

All nine outputs per build matched the corresponding [Settings](SETTINGS_READBACK_RESULTS.json) and [Login](RECOVERY_READBACK_RESULTS.json) SHA-256 records, including the Rust WASM asset. These are compile-time observations. No worker runtime, browser CSP, device or native sanitizer test was run in this batch.

All 532 installed website package versions matched the isolated lock. The checkout still has Axios 1.21.1 against the 1.23.0 pin. The build fixture used Vite 7.3.8 and esbuild 0.27.2. Checkout SQLite used Node 22.18.0 and Prisma 7.4.2. The separate PostgreSQL 16.12 runs used Node 24.23.0, Prisma 7.10.1 and pg 8.23.1. A fresh offline install of 95 packages with scripts disabled, strict peer checks, dependency listing and generated-client checks passed. Its manifest and lock matched the [prior projection](RECOVERY_CANCELLATION_RESULTS.json).

All seven changed JavaScript files passed syntax checks. The security audit regression passed. The [retained development findings](SETTINGS_READBACK.md#q08-dependencies-and-checks), including the aligned builder pins for Effect and mysql2, remain open. No new advisory scan, override, release promotion or tracked dependency change occurred. Cloud testing is paused. M01 remains verified and closed. M03 has not started.

## Reproduce only on changed inputs

Use the [prerequisites and Wait-ForMemory function](INVITE_ROUTING.md#reproduce-only-on-changed-inputs) and [isolated frontend install](SETTINGS_READBACK.md#q08-dependencies-and-checks). Start a clean PowerShell session in the M02 checkout with the verified local Node binaries, prepared aligned client input, prior offline cache and PostgreSQL utilities. Replace the machine-specific directories with their verified equivalents. Use a fresh stage and database per run and retain earlier results. Compare the emitted client receipts with the recorded hashes.

```powershell
$env:GOMAXPROCS='1'
$env:NODE_OPTIONS='--max-old-space-size=192'
$env:CHECKPOINT_DISABLE='1'
$env:ZEROKEY_ARGON2_PROVIDER='noble'
Wait-ForMemory 700
if ((node -v) -ne 'v22.18.0'){throw 'Node'}
foreach($scenario in @('passkeysession','passkeyhistory','passkeys')){
    Wait-ForMemory 700
    node backend/scripts/run-disposable-sqlite.js api-m02-scenario $scenario
    if($LASTEXITCODE){throw $scenario}
}
$node24=(Resolve-Path '../argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
if((Get-FileHash -LiteralPath $node24 -Algorithm SHA256).Hash -ne '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25'){throw 'binary'}
if((& $node24 -v) -ne 'v24.23.0'){throw 'Node 24'}
$cache=(Resolve-Path 'runtime/npm-cache').Path
$aligned='runtime/m02-aligned-qV1W79'
$result=node scripts/prepare-m02-api-runtime.mjs --aligned --generated-only --postgres-only-pg-compat $aligned
if($LASTEXITCODE){throw 'prepare'}
$result
$name=($result|ConvertFrom-Json).directory
if($name -notmatch '^m02-api-runtime-[a-zA-Z0-9]+$'){throw 'name'}
$stage=Join-Path 'runtime' $name
Push-Location (Join-Path $stage 'backend')
try {
  Wait-ForMemory 700
  npm.cmd ci --cache $cache --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund
  if($LASTEXITCODE){throw 'install'}
  Wait-ForMemory 700
  npm.cmd ls --cache $cache --all --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false |Out-Null
  if($LASTEXITCODE){throw 'graph'}
}finally{Pop-Location}
Wait-ForMemory 700
& $node24 scripts/prepare-m02-api-runtime.mjs --aligned --generated-only --postgres-only-pg-compat $aligned $stage
if($LASTEXITCODE){throw 'stage verification'}

$base=(Resolve-Path $stage).Path
$pg='C:/Program Files/PostgreSQL/16/bin'
foreach($scenario in @('passkeysession','passkeyhistory','passkeys')){
    Wait-ForMemory 828
    $scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
    if(Test-Path -LiteralPath $scratch){throw 'existing'}
    Write-Output ([IO.Path]::GetFileName($scratch))
    & $node24 (Join-Path $base 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only $scenario
    if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw $scenario}
    'Stopped and exit 0'
}

Wait-ForMemory 700
node --max-old-space-size=80 frontend/scripts/fixtures/m02-website-dependencies.test.mjs
if($LASTEXITCODE){throw 'worker graph tests'}
foreach($client in @('settings','recovery')){
    Wait-ForMemory 800
    $build=node --max-old-space-size=192 frontend/scripts/fixtures/m02-website-harness.mjs "--$client"
    if($LASTEXITCODE){throw $client}
    $receipt=$build|ConvertFrom-Json
    if(!$receipt.dependencyGraphs -or !$receipt.rust){throw 'incomplete receipt'}
    $receipt.output=Split-Path -Leaf $receipt.output
    $receipt | ConvertTo-Json -Depth 5 -Compress
}
$report=Get-Content -Raw 'docs/security/zerokey-v2-milestone-02/PASSKEY_CONSISTENCY_RESULTS.json' | ConvertFrom-Json
$files=@($report.patchFiles.path)
if($files.Count -ne 7){throw 'unexpected file count'}
foreach($f in $files){node --check $f; if($LASTEXITCODE){throw $f}}
"Syntax passed $($files.Count)"
git diff --check
if($LASTEXITCODE){throw 'whitespace'}
Wait-ForMemory 700
node backend/tests/security-audit-regression-check.js
if($LASTEXITCODE){throw 'audit regression'}
```
