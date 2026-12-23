# M02 local Windows website and PostgreSQL package

23 December 2026 IST · Q07 and Q08 · **ACTIVE / HOLD** · local changes on `6c07445ae019a09b7c7b18a036a064182a30e330`

[Measured evidence](LOCAL_PACKAGE_RESULTS.json) · [Aligned dependency review](ALIGNED_QUALIFICATION.md) · [Remaining gates](MILESTONE_REVIEW.md#implementation-and-remaining-gates)

## Scope and decisions

Both website selections and both HTTP fixtures ran locally against the aligned candidate. Each fixture used a new loopback-only PostgreSQL 16.12 instance with SCRAM, disposable credentials and disabled queue and rotation workers. Browser engine is null. The launcher records modified source. These results cannot qualify a clean commit, a browser lifecycle, owner data, native sanitizers or the intended deployment. No release was signed or activated. Existing release locks, host policies and rollback authority are unchanged.

- **Information disclosure, low.** The public header manifest embedded three pairs of absolute build paths. [Header preparation](../../../frontend/scripts/prepare-security-headers-artifacts.cjs) now emits frontend-relative sources and distribution-relative targets. Valid `SOURCE_DATE_EPOCH` gives reproducible timestamps. The default remains the current time. Invalid values fail before copying. Verified all three mappings and files on both outputs. No assertion about what a live host serves.
- **Dependency separation, high priority.** An npm hidden lock alone could miss physical extras. The [tree verifier](../../../scripts/m02-installed-tree.mjs) now walks actual nested and scoped packages, checks installed metadata and rejects links, unexpected packages, missing required packages and staged shims. The two projected installs verified 132 backend and 200 frontend packages. The frontend install is a separate dependency check. Only built static files ship in this local stage. The staged API uses the 132-package graph and the generated PostgreSQL client. npm integrity metadata alone cannot prove all installed bytes came from trusted tarballs.
- **Package and fixture assurance.** The [stage](../../../scripts/stage-crypto-release.mjs) accepts a separate local mode restricted to the [aligned inputs](../../../scripts/m02-aligned-package.mjs). All 21 client files must match generation output, including compiler and runtime. The Node 22 SQLite fixture binding is excluded from this Node 24 PostgreSQL package. The preview runs from the reviewed external Vite installation. Staged backend modules are restricted to the staged tree and built-ins. Normal release staging still requires matching checkout locks.
- **Receipt defect, medium.** The first two runs passed the HTTP checks and had distinct launcher variants. Their measurement files were identical (`57f07339f4555f7350c8516b216dc88fb36c25e1540ab5dd3a9b8fd0430df7d4`). Both are preserved. The [child](../../../backend/tests/postgresql-browser-lifecycle.mjs) now records the actual served login HTML digest and selection. The [launcher](../../../backend/tests/secret-rotation-postgresql-check.js) independently checks the requested entry from the verified inventory through the [contract](../../../backend/tests/browser-qualification-contract.cjs). Only these two HTTP checks were repeated in new fixtures to exercise the change.
- **Dependency status.** The [previous snapshot](ALIGNED_RESULTS.json) still has two high build-tool findings, Effect 3.20.0 and mysql2 3.24.4. A public npm metadata check on 23 December at 13:58 UTC found CLI 8.0.1, with config, client and both adapters still at 7.10.1. No aligned 8.0.1 set was verified. No forced override or fresh full advisory scan. The retained development graph still uses Vite 7.3.7. Keep it off the network.

## Executed checks

| Evidence | Observed result |
| --- | --- |
| 15 distinct synthetic tests | Seven installed-tree checks, two public manifest checks, three launcher and receipt checks, three package and schema checks passed in small batches. Includes missing and extra files, changed compiler bytes, stale schemas, quoted whitespace, duplicate tools, conflicting modes, swapped selections and wrong lock digests. |
| Build inputs | Copied 569 tracked frontend sources and nine shared files. Verified all 578 digests. Only the manifest preparation script changed between source snapshots. Application and Node TS projects passed separately. |
| Candidate | Node 24.23.0 and Vite 7.3.8. Initial 512 MiB heap exhausted. Saved 832 MiB log ends in build completion at 62 seconds. Original process exit code unavailable. Subsequent artifact checks passed. Header and routing verification and 317-entry bundle scan passed. The compiled loader and isolated Node worker passed normal startup, changed bytes, incorrect MIME and abort retirement. WASM SHA-256 `749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1`. |
| Rollback | Low-memory preflights started no build. At 1,233 MiB available the 832 MiB build completed in 59.27 seconds with exit 0. Header and routing verification and 316-entry bundle scan passed. Compiled ESM route checks found no reachable Rust loader. Retained worker and WASM files do not establish selection. |
| Staging | First attempt failed to create the static frontend parent. Added explicit creation and staged the unchanged builds in a fresh directory. Retained 165 and 166 immutable assets respectively. Both 482-entry bundle scans passed. Inventory covers 3,710 backend files, one shared policy file and two sets of 482 web files. No native add-on, CLI, Effect, mysql2, Studio, Vite or npm shim in this inventory. |
| Final candidate and rollback HTTP | Each passed five HTML routes, 11 module hashes, missing asset 404, six unauthenticated API responses of 401 and document CSP checks. Distinct served HTML and report digests matched. Both launchers exited 0. No residual PostgreSQL PID or initialization password file in either fresh scratch directory. |

Inventory SHA-256 `8c5a8494c67d584288a9ab49cd769c4e38c4d38266aca6d0cf58bd29a18f35f8` covers 4,675 files. The [evidence file](LOCAL_PACKAGE_RESULTS.json) preserves source digests at HTTP execution, both launcher and measurement objects, Node digest and the two input manifest digests. Re-serialize each nested receipt as UTF-8 JSON with two-space indentation and no trailing newline for its reported hash. Digests establish consistency only.

A second code review identified gaps in the generated client tree, header copies, schema comparison and lock checks. After the final HTTP runs, schema validation was tightened against the canonical SQLite source and its two PostgreSQL substitutions, preserving quoted text. Lock validation now checks both exact reviewed SHA-256 values. The stricter checks passed on the saved package and receipts offline. No additional database run was needed. Independent release assurance is still open. Separate ECC workflows and AgentShield were unavailable.

## Reproduction after an input change

PowerShell 7.7.0 on Windows x64. Use a fresh shell in the qualification checkout with no application credentials, connection URLs, Vite or website selection variables. Use the [aligned preparation procedure](ALIGNED_QUALIFICATION.md#reproduce-only-when-inputs-change) through client staging with npm 10.9.3 and Node 22.18.0. Keep `$work` as its absolute new scratch path. Supply `$n` as the absolute path to the reviewed Node 24.23.0 executable. The canonical and generated checkout schemas must already exist. Use a separate directory for each new experiment. Stop on failure and preserve the original logs. The commands below are local only.

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$root = (Resolve-Path .).Path
$runtime = (Resolve-Path runtime).Path
if ((& $n -v) -ne 'v24.23.0') { throw 'Node version' }
if ((Get-FileHash $n).Hash -ne '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25') { throw 'Node hash' }
if ((Split-Path $work) -ne $runtime -or (Split-Path $work -Leaf) -notmatch '^m02-aligned-[a-zA-Z0-9]+$') { throw 'Scratch path' }
if (Get-ChildItem Env: | Where-Object Name -Match '^(VITE_|DATABASE_URL$|REDIS_URL$|PGPASSWORD$|ZEROKEY_RUST_VAULT_READBACK$)') { throw 'Use a clean shell' }
$env:GOMAXPROCS = '1'
$env:UV_THREADPOOL_SIZE = '2'
$env:NODE_OPTIONS = '--max-old-space-size=384'
function Test-LocalBuildMemory([int]$limit) {
    $free = [int](& $n -p 'Math.floor(require("node:os").freemem()/1048576)')
    if ($free -lt $limit) { throw "Wait for RAM before starting this step ($free MiB free)" }
}
foreach ($test in @('scripts/m02-installed-tree.test.mjs','scripts/m02-aligned-package.test.mjs',
    'frontend/scripts/prepare-security-headers-artifacts.test.cjs','backend/tests/m02-aligned-launcher.test.cjs')) {
    & $n --test --test-concurrency=1 $test
}
$files = git ls-files -- frontend 'backend/lib/vaultProfileContract.*' 'backend/org/v3/organizationEnvelopePolicy.*' 'backend/org/v3/organizationSignatureContract.*' 'crypto/policy/generated-v1.*' scripts/secret-guard.cjs
foreach ($file in $files) {
    if ($file -in @('frontend/package.json','frontend/package-lock.json','frontend/_update-notifier-last-checked',
        'frontend/scripts/prepare-security-headers-artifacts.test.cjs')) { continue }
    $to = Join-Path $work $file
    [IO.Directory]::CreateDirectory((Split-Path $to)) | Out-Null
    if (!(Test-Path -LiteralPath $to)) { [IO.File]::Copy((Join-Path $root $file), $to, $false) }
    if ((Get-FileHash -LiteralPath $file).Hash -ne (Get-FileHash -LiteralPath $to).Hash) { throw $file }
}
Push-Location "$work/frontend"
try {
    $env:NODE_OPTIONS = '--max-old-space-size=512'
    foreach ($project in @('tsconfig.app.json','tsconfig.node.json')) {
        Test-LocalBuildMemory 800
        & $n node_modules/typescript/bin/tsc -b $project --pretty false
    }
    foreach ($variant in @('candidate','rollback')) {
        if ((Test-Path dist) -or (Test-Path "$work/$variant")) { throw 'Existing output' }
        Test-LocalBuildMemory 1230
        Remove-Item Env:SOURCE_DATE_EPOCH -ErrorAction SilentlyContinue
        $env:NODE_OPTIONS = '--max-old-space-size=832'
        if ($variant -eq 'candidate') { $env:ZEROKEY_RUST_VAULT_READBACK = 'candidate' }
        try { & $n --max-semi-space-size=4 node_modules/vite/bin/vite.js build --configLoader native }
        finally { Remove-Item Env:ZEROKEY_RUST_VAULT_READBACK -ErrorAction SilentlyContinue }
        $env:NODE_OPTIONS = '--max-old-space-size=384'
        $env:SOURCE_DATE_EPOCH = '1797972702'
        Test-LocalBuildMemory 700
        & $n scripts/prepare-security-headers-artifacts.cjs
        & $n "$root/scripts/secret-guard.cjs" bundle "$work/frontend/dist"
        & $n scripts/verify-security-headers.cjs
        & $n scripts/verify-deployment-routing.cjs
        $flags = @()
        if ($variant -eq 'rollback') { $flags = @('--esm') }
        & $n scripts/verify-website-readback-candidate.mjs "$work/frontend/dist" @flags
        $from = (Resolve-Path dist).Path
        $to = [IO.Path]::GetFullPath((Join-Path $work $variant))
        if ($from -ne (Join-Path $work 'frontend\dist') -or (Split-Path $to) -ne $work -or (Test-Path $to)) { throw 'Output paths' }
        Move-Item -LiteralPath $from -Destination $to
    }
} finally { Pop-Location }
```

Use the same isolated builds for both variants. The smoke launcher verifies the stage first. Keep every receipt in its own scratch directory.

```powershell
$dest = Join-Path $runtime ('m02-local-stage-' + [guid]::NewGuid().ToString('N'))
Test-LocalBuildMemory 670
& $n scripts/stage-crypto-release.mjs --stage $dest --aligned-tools $work --candidate "$work/candidate" --rollback "$work/rollback"
Get-FileHash "$dest/crypto-release-inventory.json"
$env:ZEROKEY_ARGON2_PROVIDER = 'native'
$env:ORG_INTEGRATION_QUEUE_WORKER_ENABLED = 'false'
$env:ORG_ROTATION_WORKER_ENABLED = 'false'
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'true'
$env:ZEROKEY_FIXTURE_VAULT_RESTORE = 'true'
foreach ($choice in @('rust','esm')) {
    Test-LocalBuildMemory 760
    $scratch = Join-Path $runtime ('m02-local-smoke-' + $choice + '-' + [guid]::NewGuid().ToString('N'))
    $env:ZEROKEY_EXPECT_WEBSITE_READBACK = $choice
    $extra = @()
    if ($choice -eq 'esm') { $extra = @('--release-rollback') }
    & $n backend/tests/secret-rotation-postgresql-check.js --pg-bin 'C:/Program Files/PostgreSQL/16/bin' --schema-dir database/postgresql --scratch $scratch --release-stage $dest --release-smoke --aligned-tools $work @extra
    Get-Content "$scratch/qualification-result.json","$scratch/packaged-http-smoke.json"
}
```

Keep cloud execution paused. Review the two open tool findings and the package split before selecting any release. Reconcile the missing original cloud receipts separately. Browser, native, platform, Redis, trust, restore, activation and private owner gates remain in the [acceptance matrix](ACCEPTANCE_MATRIX.md).
