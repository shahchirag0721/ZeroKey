# Settings KDF upgrade and lost acknowledgements

25 December 2026 IST · M02 **ACTIVE / HOLD** · [Local results and hashes](SETTINGS_READBACK_RESULTS.json)

The approved [Personal Vault profile patch](WEBSITE_PROFILES.md) advanced `m02/cloud-qualification` from `ae8b017` to [5e47e8c](https://github.com/shahchirag0721/ZeroKey/commit/5e47e8c155a05f2a7b92ab3caceb2aaf5ade194d) by normal fast-forward. GitHub returned unchanged main at `a549135`. The following results cover new local edits after that push.

## Q07 conditional upgrade

**Integrity issue, medium local triage priority.** The upgrade handler in `backend/routes/auth.js` validated the target and recovery wrap before obtaining the account lock. Under the lock it checked the session, password hash, key version and root generation. A change to the migration envelope alone could leave those values unchanged. The first SQLite run updated the envelope's Argon profile version after the preflight read. The stale POST returned 200 instead of the expected 409.

The handler now also compares both complete persisted records with the preflight records under the lock, before changing either one. Any difference, including a timestamp-only change, conservatively requires a reload. The fix targets the KDF upgrade route. It does not change the database schema, encryption parameters or the stored format.

`backend/tests/fixtures/m02-profile-conflict.js` interposes a real disposable database write between the initial handler read and the transaction. The four cases change the envelope Argon version, the envelope recovery pair, the envelope wrap version and the material recovery pair respectively. Each new state survived a 409 response. A fresh request committed once, and a stale retry returned 409 with both rows unchanged. The two remaining requests read status before and after. These are controlled interleavings using synthetic metadata. No sustained contention or live incident is claimed.

## Settings integration

The new `settingsreadback` scenario builds the Settings library caller and real Rust readback worker from current sources. Each run starts with a new synthetic dual-secret vault and a scoped fixture step-up grant. The client derives the password proof locally. A test Axios adapter forwards the expected JSON over loopback to the authenticated application routes. It discards a successful POST response after commit. The client must reconcile through exactly one further status GET. The normal sequence was GET status, POST upgrade, GET status.

| Scenario | Database and client | HTTP requests | Observed behavior |
| --- | --- | ---: | --- |
| Conditional upgrade | SQLite, Prisma 7.4.2 | 8 | Four changes preserved, one commit and stale retry rejected |
| Conditional upgrade | PostgreSQL, Prisma 7.4.2, pg 8.16.3 | 8 | Same outcomes in the 92-package runtime |
| Conditional upgrade | PostgreSQL, Prisma 7.10.1, pg 8.23.1 | 8 | Same outcomes in the 95-package runtime |
| Settings, lost acknowledgement | SQLite, Prisma 7.4.2 | 3 | Rust phases 0 and 1, one verified cache write |
| Settings, lost acknowledgement and changed readback | PostgreSQL, Prisma 7.4.2, pg 8.16.3 | 3 | Raised the version in the reply only. Rust rejected it at phase 0. Zero cache writes |

All 30 requests met expectations across **two routes**. Only two Settings variants ran. Each variant used the database shown. Both performed one POST, stopped one worker, and verified both the new master credential and the preserved recovery key against the actual stored response. The committed target was 65,536 KiB, three iterations and one lane. The bad reply never changed the database. All three PostgreSQL 16.12 fixtures stopped. Zero blocked fetch attempts were observed.

Vite compiled the actual `upgradeKdfProfile` and `withWebsiteVaultReadback` entry points. The website bundles matched across both Settings runs. The worker used the pinned 8,123-byte WASM. Worker messages ran in Node worker threads. Storage, window events and delivery of the local WASM response were simulated. Argon2id ran through the host Noble provider. The compiled Argon2 worker and OpenPGP assets did not run. Actual browser, page rendering, CSP and release lifecycle checks remain open. The default provider is unchanged.

## Q08 dependencies and checks

The first Settings attempt stopped because the checkout still had Axios 1.21.1 installed against the tracked 1.23.0 pin. A new, isolated offline install of the unchanged frontend manifest and lock matched all 532 installed package versions. The fixture checks the manifest, lock and selected package versions and verifies that the compiled main module graph loads Axios and Noble from that installation. No existing installation was overwritten. A separate preflight stopped for low available memory. The test now lets the Vite process exit before deriving keys. Neither stopped attempt counts as a pass.

The two fresh PostgreSQL installs reproduced the [checkout lock](INVITE_SCOPE_RESULTS.json) and [aligned driver lock](INVITE_COMMIT_RESULTS.json). Offline strict-peer installation, dependency listing and generated-client checks passed. The two existing metadata build cases were checked again because their harness was extracted into a shared file. Entry and asset hashes matched [prior results](WEBSITE_PROFILES_RESULTS.json). Each selection accepted four and rejected ten metadata cases. Ten changed JavaScript files passed syntax checks. The security audit regression passed.

Public package metadata confirms [Prisma 7.10.1](https://registry.npmjs.org/prisma/7.10.1) pins mysql2 3.24.4 and [its config](https://registry.npmjs.org/@prisma%2fconfig/7.10.1) pins Effect 3.20.0. The [mysql2 advisory](https://github.com/advisories/GHSA-f763-mv98-7rv9) and [Effect advisory](https://github.com/advisories/GHSA-7589-6fvf-x4pw) list fixes starting at 3.25.0 and 3.22.1 respectively. The npm tags observed were prisma prev 7.10.1, latest 8.0.1 and config latest 7.10.1. [Prisma 8](https://www.prisma.io/docs/orm/supported-versions) changes the client libraries by database and lists SQLite as Early Access. No override or major upgrade was applied. The [retained 57 development findings](ACCOUNT_LIFECYCLE.md) include the two aligned builder findings. No new bulk advisory scan ran.

Independent review, real browser and device evidence, native sanitizer receipts, release verification, authorized activation and owner acceptance remain pending. Cloud testing is paused. M01 remains verified and closed. M03 has not started.

## Reproduction on changed inputs

Use the [Windows prerequisites and Wait-ForMemory helper](INVITE_ROUTING.md#reproduce-only-on-changed-inputs), Node 22.18.0, npm 10.9.3, the reviewed Node 24 binary, prepared checkout clients, the aligned inputs and a populated offline npm cache. Start in the qualification checkout without active service configuration. The frontend installation block is for first use. On a later run preserve the stage and skip that block after checking its manifest, lock and installed versions. Use a fresh checkout if its contents differ. Run serially.

```powershell
$ErrorActionPreference='Stop'
$env:GOMAXPROCS='1'
$env:NODE_OPTIONS='--max-old-space-size=192'
$env:CHECKPOINT_DISABLE='1'
$env:ZEROKEY_ARGON2_PROVIDER='noble'
if ((node -v) -ne 'v22.18.0'){throw 'Node'}
Wait-ForMemory 700
node backend/scripts/run-disposable-sqlite.js api-m02-scenario profileconflict
if($LASTEXITCODE){throw 'profileconflict'}
$node24=(Resolve-Path '../argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
if((Get-FileHash -LiteralPath $node24 -Algorithm SHA256).Hash -ne '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25'){throw 'binary'}
if((& $node24 -v) -ne 'v24.23.0'){throw 'Node 24'}
$cache=(Resolve-Path 'runtime/npm-cache').Path
$aligned='runtime/m02-aligned-qV1W79'
foreach ($selection in @('--checkout','--aligned')) {
    Wait-ForMemory 700
    $projection=if($selection -eq '--checkout'){'--postgres-only'}else{'--postgres-only-pg-compat'}
    $result=node scripts/prepare-m02-api-runtime.mjs $selection --generated-only $projection $aligned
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
    & $node24 scripts/prepare-m02-api-runtime.mjs $selection --generated-only $projection $aligned $stage
    if($LASTEXITCODE){throw 'stage verification'}
    $base=(Resolve-Path $stage).Path
    $pg='C:/Program Files/PostgreSQL/16/bin'
    foreach($scenario in @('profileconflict')){
        Wait-ForMemory 828
        $scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
        if(Test-Path -LiteralPath $scratch){throw 'existing'}
        Write-Output ([IO.Path]::GetFileName($scratch))
        & $node24 (Join-Path $base 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only $scenario
        if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw $scenario}
        'Stopped and exit 0'
    }
}
Wait-ForMemory 700
$cache=(Resolve-Path 'runtime/npm-cache').Path
$lock=(Get-FileHash -LiteralPath 'frontend/package-lock.json' -Algorithm SHA256).Hash.ToLowerInvariant()
$site=Join-Path $PWD.Path ('runtime/m02-settings-deps-'+$lock.Substring(0,16))
if(Test-Path -LiteralPath $site){throw 'Use the previously verified directory or a fresh checkout'}
New-Item -ItemType Directory -Path $site | Out-Null
foreach($name in @('package.json','package-lock.json')){
    Copy-Item -LiteralPath (Join-Path 'frontend' $name) -Destination $site
}
Push-Location $site
try {
    npm.cmd ci --cache $cache --offline --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund
    if($LASTEXITCODE){throw 'frontend clean install'}
    Wait-ForMemory 700
    npm.cmd ls --all --cache $cache --offline --ignore-scripts --strict-peer-deps --legacy-peer-deps=false | Out-Null
    if($LASTEXITCODE){throw 'frontend graph'}
    node -e "const fs=require('fs'),p=require('./package-lock.json').packages,ins=Object.keys(p).filter(n=>n && fs.existsSync(n+'/package.json'));const wrong=ins.filter(n=>require('./'+n+'/package.json').version!==p[n].version);console.log({installed:ins.length,wrong:wrong.length,axios:require('./node_modules/axios/package.json').version});if(wrong.length)process.exitCode=1"
    if($LASTEXITCODE){throw 'versions'}
} finally { Pop-Location }
"Fresh frontend $site"
Wait-ForMemory 800
node backend/scripts/run-disposable-sqlite.js api-m02-scenario settingsreadback
if($LASTEXITCODE){throw 'settingsreadback'}
Wait-ForMemory 850
$base=$PWD.Path
$pg='C:/Program Files/PostgreSQL/16/bin'
$scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
if(Test-Path -LiteralPath $scratch){throw 'existing'}
Write-Output ([IO.Path]::GetFileName($scratch))
node --max-old-space-size=192 backend/tests/secret-rotation-postgresql-check.js --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only settingsreadback
if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw 'settingsreadback'}
'Stopped and exit 0'
foreach ($mode in @('esm','rust')) {
Wait-ForMemory 700
node --disable-warning=ExperimentalWarning frontend/scripts/verify-m02-website-profiles.mjs $mode
if($LASTEXITCODE){throw $mode}
}
Wait-ForMemory 700
node backend/tests/security-audit-regression-check.js
if($LASTEXITCODE){throw 'audit check'}
```
