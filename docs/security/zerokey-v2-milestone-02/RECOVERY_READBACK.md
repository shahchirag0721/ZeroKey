# Recovery readback and concurrent profile changes

25 December 2026 IST · M02 **ACTIVE / HOLD** · [Local results and SHA-256 records](RECOVERY_READBACK_RESULTS.json)

The approved [Settings patch](SETTINGS_READBACK.md) advanced `m02/cloud-qualification` by normal fast-forward from `5e47e8c` to [bb58646](https://github.com/shahchirag0721/ZeroKey/commit/bb586464f3dacd3fe472c2a86a4709a2dcdc35d6). GitHub returned unchanged main at `a549135`. The following checks ran on later local edits in disposable databases with synthetic accounts.

## Q07 integrity fixes

**Recovery challenge issuance, high local priority.** A preflight credential check and the subsequent creation of a reset challenge used different points in time. Before the fix, two SQLite requests returned 200 after a separate write changed the recovery verifier or advanced the vault profile. Under the account lock, `backend/routes/auth.js` now checks the stored recovery verifier and both vault records before issuing the challenge. It accepts a replacement verifier only when the same operation conditionally migrated the verified bcrypt row. Both stale requests now receive the existing generic 400 error without profile data or a new challenge. A separate synthetic historical bcrypt row migrated to Argon2 and received a challenge ID. No real-account access was attempted.

**Reset and rotation consistency, medium local priority.** A migration could advance the key envelope without changing the material key version. Initial SQLite tests for recovery reset, master-key rotation and vault-root rotation all returned 200 instead of 409. All three handlers now compare the current KDF material and key envelope against the preflight records after obtaining the account lock. This check runs before consuming the reset challenge or applying credential and envelope updates. KDF upgrade uses the same comparison. The existing conditional writes and authorization controls remain in place.

The conflict fixtures interpose a database write between a handler read and its transaction. In each of the three cases the handler preserved the migration, stored material, verifier hashes and active fixture session. The recovery challenge remained unconsumed. A fresh request then committed once, retaining the advanced Argon profile version and advancing the wrap version from 11 to 12. Reset consumed its challenge and revoked the session. Authenticated rotation retained the requesting session. Root rotation used an empty synthetic vault.

A second source review checked the backend changes and both conflict fixtures. A timestamp-only change can also trigger a conservative retry because the guard compares complete rows. The controlled write ordering does not establish sustained concurrent performance.

## Login recovery integration

The test compiles the actual Login recovery library caller with Vite, a private worker and the pinned Rust/WASM module. It creates a dual-secret vault with a synthetic Unicode passphrase, prepares a new passphrase and replacement recovery key, and uses a local Axios adapter to send the application requests to the loopback API. The adapter drops the reset acknowledgement after the transaction succeeds. Each run requires exactly one reset POST, an initial unlock, a reconciliation unlock using the replacement verifier and a final rejection of the old verifier.

- SQLite returned an unchanged readback. The worker completed phases 0 and 1. The caller returned frozen, authenticated fields.
- PostgreSQL changed only the recovery generation in the simulated transport response after comparing it with the stored result. The worker rejected the changed response at phase 0. No reset replay occurred.

In both runs the new credentials opened the original root, the old recovery key failed locally and at the API, the password verifier matched, and no prior session remained active. The original challenge was consumed at commit and pruned during the next unlock, which issued a different challenge. The first SQLite harness attempt looked up the consumed challenge after pruning. That failed attempt is excluded. The corrected test observes both steps in their actual order.

| Workflow | SQLite checkout | PostgreSQL checkout | PostgreSQL aligned | Total requests |
| --- | ---: | ---: | ---: | ---: |
| `unlockconflict` | 3 | — | 3 | 6 |
| `wrapconflict` | 7 | — | 7 | 14 |
| `recoveryreadback` | 4 | 4 | — | 8 |
| `profileconflict` shared guard regression | 8 | — | — | 8 |
| `settingsreadback` shared launcher regression | 3 | — | — | 3 |

The 39 expected HTTP outcomes include 28 for new cases and 11 for affected prior callers across six existing routes. All three disposable PostgreSQL instances stopped. The two recovery builds had matching asset hashes. Settings reproduced the previous entry and asset hashes. The worker ran in Node with simulated browser APIs, local WASM delivery and host Noble key derivation. Actual Login UI, browser CSP, live transport, browser Argon2 worker and release lifecycle remain unverified by this batch.

## Q08 dependencies

Checkout runs used Node 22.18.0 and Prisma 7.4.2, with pg 8.16.3 on PostgreSQL 16.12. The fresh 95-package server projection used Node 24.23.0, Prisma 7.10.1 and pg 8.23.1. Offline npm 10.9.3 installation, strict peer checks, generated client and installed graph checks passed. Its manifest and lock hashes reproduce the [previous aligned projection](SETTINGS_READBACK_RESULTS.json). The frontend fixture now verifies the selected package names and canonical locations along with versions and module origin. The shared builder runs in a separate process with no application configuration. The isolated frontend install matched 532 package versions, including Axios 1.23.0. The original installation still contains Axios 1.21.1.

All 11 changed JavaScript sources passed syntax checks. The security audit regression passed. Production dependencies, lockfiles and infrastructure were unchanged. No advisory rescan, override or major upgrade was performed. The [retained tooling findings](SETTINGS_READBACK.md#q08-dependencies-and-checks), independent archive and release reviews, real devices, browser qualification, sanitizer evidence, intended runtime and private owner acceptance remain open. Cloud testing stays paused. M01 remains verified and closed. M03 has not started.

## Reproduction on changed inputs

Use the [Windows memory guard and prerequisites](INVITE_ROUTING.md#reproduce-only-on-changed-inputs) and [clean offline frontend install](SETTINGS_READBACK.md#reproduction-on-changed-inputs). Use a clean shell, the current checkout clients and the prepared aligned input. Run serially from the qualification root. Keep existing receipts and use fresh disposable databases. The commands below use the recorded source list so they also work after commit.

```powershell
$ErrorActionPreference='Stop'
$env:GOMAXPROCS='1'
$env:NODE_OPTIONS='--max-old-space-size=192'
$env:CHECKPOINT_DISABLE='1'
$env:ZEROKEY_ARGON2_PROVIDER='noble'
Wait-ForMemory 700
if ((node -v) -ne 'v22.18.0'){throw 'Node'}
foreach ($scenario in @('unlockconflict','wrapconflict','profileconflict')){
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
foreach($scenario in @('unlockconflict','wrapconflict')){
    Wait-ForMemory 828
    $scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
    if(Test-Path -LiteralPath $scratch){throw 'existing'}
    Write-Output ([IO.Path]::GetFileName($scratch))
    & $node24 (Join-Path $base 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only $scenario
    if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw $scenario}
    'Stopped and exit 0'
}

Wait-ForMemory 800
node backend/scripts/run-disposable-sqlite.js api-m02-scenario recoveryreadback
if ($LASTEXITCODE){throw 'recoveryreadback'}
Wait-ForMemory 850
$base=$PWD.Path
$pg='C:/Program Files/PostgreSQL/16/bin'
$scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
if(Test-Path -LiteralPath $scratch){throw 'existing'}
Write-Output ([IO.Path]::GetFileName($scratch))
node --max-old-space-size=192 backend/tests/secret-rotation-postgresql-check.js --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only recoveryreadback
if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw 'recoveryreadback'}
'Stopped and exit 0'
$report=Get-Content -Raw 'docs/security/zerokey-v2-milestone-02/RECOVERY_READBACK_RESULTS.json' | ConvertFrom-Json
$files=@($report.patchFiles.path)
if ($files.Count -ne 11){throw 'source count'}
foreach($f in $files){node --check $f; if($LASTEXITCODE){throw $f}}
"Syntax passed $($files.Count)"
git diff --check
if ($LASTEXITCODE){throw 'whitespace'}
Wait-ForMemory 700
node backend/tests/security-audit-regression-check.js
if($LASTEXITCODE){throw 'audit check'}
Wait-ForMemory 800
node backend/scripts/run-disposable-sqlite.js api-m02-scenario settingsreadback
if($LASTEXITCODE){throw 'Settings regression'}

```
