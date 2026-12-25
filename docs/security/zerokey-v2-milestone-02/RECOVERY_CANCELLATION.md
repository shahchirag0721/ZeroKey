# Recovery cancellation and Login reset ordering

25 December 2026 IST · M02 **ACTIVE / HOLD** · [Local results and SHA-256 records](RECOVERY_CANCELLATION_RESULTS.json)

The approved [recovery and rotation patch](RECOVERY_READBACK.md) advanced `m02/cloud-qualification` from `bb58646` to [7b50366](https://github.com/shahchirag0721/ZeroKey/commit/7b503668eeaa318622ccd6ba43f333105f1644bd) by normal fast-forward. GitHub returned unchanged main at `a549135`. The observations below cover subsequent edits to that checkout. All accounts and challenges were synthetic. Requests used local loopback and disposable databases.

## Q07 cancellation scope and authorization

Two defects were reproduced on SQLite at `POST /api/auth/recovery/cancel-active`. Both received medium local priority. The failing observations are excluded from the pass totals.

- A blank challenge ID returned 200 and selected the account-wide action. The handler now requires either the empty object used by Settings to cancel all eligible challenges or a single nonblank string field named `recoveryResetChallengeId`. It trims the ID and rejects malformed selectors and extra fields with 400. A valid ID outside the eligible set cancels zero rows.
- Cancellation returned 200 in three controlled cases where logout, session rotation or withdrawal of the grant completed after middleware approval. The handler now obtains the account lock in the write transaction and reevaluates the session and the reusable `recovery_settings_change` grant using the transaction client. The original middleware still applies. Other callers retain the default client and existing consumption rules.

On each database, a missing grant returned 403 and all eight invalid selectors returned 400. Expired, consumed, foreign and unrelated challenges stayed unchanged. A padded valid ID cancelled one, then an empty object cancelled two remaining eligible challenges. Retrying each action cancelled zero. Only the two successful changes generated cancellation records and notices. In the overlap cases the retired sessions received 401 and the withdrawn grant received 403. All three challenges were preserved without cancellation events.

## Login recovery integration

The compiled Login reset caller used Axios and a Node-hosted web worker. The fixture controlled ordering after the initial read. It checked the stored verifier and vault records, session state, audit entries, notifications and activity events including the scope of `recovery_settings_changed`.

- **SQLite, cancellation first.** Settings cancelled the active challenge with 200. Reset returned 409. Login propagated the error, the prior keys still worked and the active session survived.
- **PostgreSQL, reset first.** Reset committed with 200 and revoked the previous session. Its pending Settings cancellation received 401. A simulated page hide discarded the late acknowledgement. The replacement keys authenticated the original vault root.

Each run made one unlock, one reset and one cancellation request. Neither replayed the reset or requested another unlock. Each worker initialized and stopped once before dispatch. Neither case reached the Rust readback verification phases. A separate SQLite regression on the shared Login fixture exercised phases 0 and 1 after acknowledgement loss, returned a frozen verified result and rejected the former recovery key. Browser events were simulated. Neither real browser behavior nor native sanitizer qualification is established here.

## Executed requests

| Scenario | SQLite checkout | PostgreSQL checkout | PostgreSQL aligned | Total HTTP requests |
| --- | ---: | ---: | ---: | ---: |
| `cancelscope` | 17 | — | 17 | 34 |
| `canceloverlap` | 5 | — | 5 | 10 |
| `recoverycancel` | 3 | 3 | — | 6 |
| `profileconflict` shared step-up regression | 8 | — | — | 8 |
| `recoveryreadback` shared Login regression | 4 | — | — | 4 |

Eight runs produced 50 HTTP observations for new cases and 12 for affected callers. Expected denials are included. The profile regression covered single-use authorization and four intervening writes. All three disposable PostgreSQL instances stopped. These checks deepen existing route coverage. No additional route or acceptance gate is marked complete.

## Q08 dependencies and checks

The checkout used Node 22.18.0 and Prisma 7.4.2, with pg 8.16.3 on PostgreSQL 16.12. A fresh isolated 95-package PostgreSQL runtime used Node 24.23.0, Prisma 7.10.1 and pg 8.23.1. Offline npm 10.9.3 installation with scripts disabled, strict peer resolution, dependency listing and the generated-client checks passed. The manifest and lock reproduced the [previous aligned runtime](RECOVERY_READBACK_RESULTS.json).

All 532 installed versions in the isolated website fixture matched its lock, including Axios 1.23.0. The checkout installation still had Axios 1.21.1. The three builds matched the previous recovery asset hashes. All ten changed JavaScript files passed syntax checks and the security audit regression passed. No dependency override, tracked lockfile change or fresh advisory scan occurred. The [retained tooling findings](SETTINGS_READBACK.md#q08-dependencies-and-checks) remain open.

Cloud testing stays paused. Browser CSP, device and load evidence, independent archive and release reviews, native sanitizer execution, activation on the intended runtime and private owner acceptance remain outstanding. M01 remains verified and closed. M03 has not started.

## Reproduce only on changed inputs

Use the [local prerequisites and Wait-ForMemory function](INVITE_ROUTING.md#reproduce-only-on-changed-inputs) and the [isolated website fixture](SETTINGS_READBACK.md#q08-dependencies-and-checks). Start a clean PowerShell session in the qualification checkout with the recorded clients, offline cache and prepared aligned input. Run serially and retain previous evidence. The aligned input and Node binary paths below are specific to this machine. Each new test run creates a fresh database.

```powershell
$ErrorActionPreference='Stop'
$env:GOMAXPROCS='1'
$env:NODE_OPTIONS='--max-old-space-size=192'
$env:CHECKPOINT_DISABLE='1'
$env:ZEROKEY_ARGON2_PROVIDER='noble'
Wait-ForMemory 700
if ((node -v) -ne 'v22.18.0'){throw 'Node'}
foreach ($scenario in @('cancelscope','canceloverlap')){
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
foreach($scenario in @('cancelscope','canceloverlap')){
    Wait-ForMemory 828
    $scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
    if(Test-Path -LiteralPath $scratch){throw 'existing'}
    Write-Output ([IO.Path]::GetFileName($scratch))
    & $node24 (Join-Path $base 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only $scenario
    if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw $scenario}
    'Stopped and exit 0'
}

Wait-ForMemory 800
node backend/scripts/run-disposable-sqlite.js api-m02-scenario recoverycancel
if ($LASTEXITCODE){throw 'recoverycancel'}
Wait-ForMemory 850
$base=$PWD.Path
$pg='C:/Program Files/PostgreSQL/16/bin'
$scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
if(Test-Path -LiteralPath $scratch){throw 'existing'}
Write-Output ([IO.Path]::GetFileName($scratch))
node --max-old-space-size=192 backend/tests/secret-rotation-postgresql-check.js --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only recoverycancel
if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw 'recoverycancel'}
'Stopped and exit 0'
$report=Get-Content -Raw 'docs/security/zerokey-v2-milestone-02/RECOVERY_CANCELLATION_RESULTS.json' | ConvertFrom-Json
$files=@($report.patchFiles.path)
if ($files.Count -ne 10){throw 'source count'}
foreach($f in $files){node --check $f; if($LASTEXITCODE){throw $f}}
"Syntax passed $($files.Count)"
git diff --check
if ($LASTEXITCODE){throw 'whitespace'}
Wait-ForMemory 700
node backend/tests/security-audit-regression-check.js
if($LASTEXITCODE){throw 'audit check'}
Wait-ForMemory 700
node backend/scripts/run-disposable-sqlite.js api-m02-scenario profileconflict
if($LASTEXITCODE){throw 'step-up usage'}
Wait-ForMemory 800
node backend/scripts/run-disposable-sqlite.js api-m02-scenario recoveryreadback
if($LASTEXITCODE){throw 'recoveryreadback'}
```
