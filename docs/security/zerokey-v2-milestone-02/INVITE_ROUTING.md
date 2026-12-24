# Invite notifications, expiry and PostgreSQL dependencies

25 December 2026 IST · M02 **ACTIVE / HOLD** · [local results](INVITE_ROUTING_RESULTS.json)

The approved 18-file patch advanced `m02/cloud-qualification` from `d58a8c7` to [c4a5055](https://github.com/shahchirag0721/ZeroKey/commit/c4a5055fd99bdf61962ee208e6c3f6d9b71475ae) by fast-forward. Remote main stayed at `a549135`. The following observations apply to local edits after that push.

## Reproduced behavior

- An account with a supported previous email lookup could see an incoming invitation but missed the notification. Creation now uses the same verified account lookup as other identity operations. A unique address match receives the notice when enabled. Opt-out, ambiguous matches and a mismatch between stored address and lookup suppress the notice. A genuine database failure still propagates. Notification routing does not change account identities or invite permissions.
- A rejection could be classified before its transaction began. The fixture moves the clock to the exact deadline after entering that transaction. The handler now evaluates time after ownership and membership checks immediately before the guarded update. The committed decision drives both the response and activity. An expired invitation produces one expiry event and zero rejection notices. A live rejection still generates one rejection event and one notice for the inviter. This checks a specific interleaving. A database wait after the time sample was outside the experiment.

## Local observations

| Synthetic workflow | Checkout SQLite | Checkout PostgreSQL | Reduced PostgreSQL runtime |
| --- | ---: | ---: | ---: |
| `invitehistory` | 10 | 10 | 10 |
| `invitedeadline` | 4 | 4 | 4 |
| Total HTTP calls | 14 | 14 | 14 |

The two failing SQLite reproductions are excluded from the 42 successful post-fix checks. The checkout ran Node 22.18.0 and Prisma 7.4.2. The isolated application ran Node 24.23.0 and Prisma 7.10.1 with one generated PostgreSQL client. Both used pg 8.16.3 and disposable PostgreSQL 16.12 where applicable. The four database clusters stopped. External invite delivery was disabled and each workflow recorded zero blocked fetch attempts.

The SQLite HTTP checks preceded the change to load the SQLite proof verifier only on the SQLite path. The final guard separately accepted an attested SQLite client and rejected an unrelated client and missing proof. The PostgreSQL checks used the final guard. A PostgreSQL URL alone still fails the guard. Seven local unit tests passed, including one test rejecting five unsupported mode combinations. Syntax checks passed for nine JavaScript files and the security audit regression passed.

## Dependency boundary

An explicit `--aligned --generated-only --postgres-only` mode removes the SQLite adapter, native driver and their exclusive dependencies from the [previous 131-package comparison](FEED_CONSISTENCY.md#dependency-boundary). The 95 remaining package entries match the previous lock exactly. Offline npm 10.9.3 independently reproduced the new lock byte for byte. The installed tree and driver resolution checks passed. Neither SQLite package resolved from the checked import locations. This mode uses the test HTTP server and retains the Prisma builder. Existing manifests, source locks, release packaging and production configuration remain unchanged.

There was no new advisory scan or upgrade of the builder. The prior 57 development advisory IDs and high findings for Effect 3.20.0 and mysql2 3.24.4 in the aligned build graph remain tracked. Removing 36 packages from a local runtime does not resolve those build findings. No cloud, browser, load, external delivery, release or native sanitizer execution is claimed. [All 270 routes](LOCAL_QUALIFICATION.md#focused-http-regressions) still have partial observations. The remaining scenario count has no authoritative denominator.

## Reproduce only on changed inputs

Use Windows x64, PowerShell 7, npm 10.9.3 and Node 22.18.0 in the M02 checkout. Start with no live URLs or application secrets. Use the [aligned builder and generated clients](ALIGNED_QUALIFICATION.md#reproduce-only-when-inputs-change), local npm cache, checkout clients, PostgreSQL 16.12 tools and the [reviewed Node 24 binary](LOCAL_PACKAGE.md). Replace the aligned scratch path and binary path below with the corresponding verified local inputs. Use a new stage every time. Stop on any nonzero exit. Run serially with 700 MiB of both physical and commit memory free, or 780 MiB before a PostgreSQL fixture.

```powershell
function Wait-ForMemory([int]$min) {for ($i=0;$i -lt 35;$i++) {$m=python -c "import ctypes as c;a=(c.c_ulonglong*8)();a[0]=64;c.windll.kernel32.GlobalMemoryStatusEx(a);print(a[2]>>20,a[4]>>20)";$n=$m.Split(' ');if ([int]$n[0] -gt $min -and [int]$n[1] -gt $min){"Free physical and commit MiB: $m";return}; Start-Sleep 3};throw "Not enough free memory ($m MiB)"}
$env:GOMAXPROCS='1'
$env:NODE_OPTIONS='--max-old-space-size=192'
$env:CHECKPOINT_DISABLE='1'
$env:ZEROKEY_ARGON2_PROVIDER='noble'
if ((node -v) -ne 'v22.18.0' -or (npm.cmd --version) -ne '10.9.3') {throw 'versions'}
Wait-ForMemory 700
node --test --test-concurrency=1 scripts/m02-postgres-only.test.mjs
if ($LASTEXITCODE) {throw 'unit tests'}
node backend/tests/security-audit-regression-check.js
if ($LASTEXITCODE) {throw 'audit'}
foreach($case in @('invitehistory','invitedeadline')){
  Wait-ForMemory 700
  node backend/scripts/run-disposable-sqlite.js api-m02-scenario $case
  if($LASTEXITCODE){throw $case}
}
$node24=(Resolve-Path '../argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
if((Get-FileHash -LiteralPath $node24 -Algorithm SHA256).Hash -ne '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25'){throw 'binary'}
if((& $node24 -v) -ne 'v24.23.0'){throw 'Node 24'}
$cache=(Resolve-Path 'runtime/npm-cache').Path
$aligned='runtime/m02-aligned-qV1W79'
$result=node scripts/prepare-m02-api-runtime.mjs --aligned --generated-only --postgres-only $aligned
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
& $node24 scripts/prepare-m02-api-runtime.mjs --aligned --generated-only --postgres-only $aligned $stage
if($LASTEXITCODE){throw 'stage verification'}

foreach ($target in @('.', $stage)) {
    $exe = if ($target -eq '.') { (Get-Command node).Source } else { $node24 }
    $base=(Resolve-Path $target).Path
    $pg='C:/Program Files/PostgreSQL/16/bin'
    foreach($scenario in @('invitehistory','invitedeadline')){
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

For the independent lock comparison, copy the previous generated 131-entry lock and the new 95-entry manifest into a fresh empty scratch directory. Run `npm.cmd install --package-lock-only --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund --cache $cache` there. Compare the lock SHA-256 with the recorded output before using any result. Keep the prior stage and its evidence intact.
