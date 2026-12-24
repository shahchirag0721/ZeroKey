# Personal Vault profile status and website readback

25 December 2026 IST · M02 **ACTIVE / HOLD** · [Local results and file hashes](WEBSITE_PROFILES_RESULTS.json)

The approved [scoped invite patch](INVITE_SCOPE.md) advanced `m02/cloud-qualification` by normal fast-forward from `53ca516` to [ae8b017](https://github.com/shahchirag0721/ZeroKey/commit/ae8b017866bc8d0cebed1a34585f38ddd6df8889). GitHub main remained `a549135`. The following results cover subsequent working-tree changes. All inputs were synthetic. No customer archives or active databases were used.

## Two fixes

| Observation | Cause and impact | Local verification |
| --- | --- | --- |
| Q07 · API consistency · medium | `backend/routes/auth.js` used an absent or older migration record to report KDF version 2 even though the material described independent wraps at version 3. The initial SQLite assertion failed. | One version rule now serves status, serialization and envelope construction. Profile reads returned consistent versions on all three configurations. There was no data migration. |
| Q05–Q07 · website integrity · medium | The default ESM verifier returned a mutable response across an asynchronous root check. The local diagnostic began with key version 5 and master generation 1 and returned 6 and 2 after the caller changed that object. This establishes a local consistency defect. No remote impact was demonstrated. | `vaultProfileReadback.ts` and `crypto/rustRecoveryReadback.ts` share `vaultReadbackSnapshot.ts`. They authenticate and return the same frozen protocol fields. The caller retains its input. Accessors are rejected without invocation. `scripts/verify-m02-evidence.mjs` now includes the shared source in future evidence hashes. |

Severity is a local triage assessment. A second source review checked the 13 material fields, eight fields per wrap and relevant callers. Its recommendation to test matching invalid profiles was included. Independent release review remains open.

## API observations

`profilehistory` exercises authenticated `GET /api/auth/kdf/profile/status`. Every run observed the following seven responses.

- Three 200 responses for legacy material, a v1 master with a v0 recovery wrap and no migration row, and two v1 wraps with an older migration row. The test checked the returned profile, selected version, aliases and stored record.
- Three 404 responses for a different account without a profile.
- One expected generic 500 for unsupported recovery wrap version 77. The unsupported record and older envelope were preserved. This response tests rejection only.

| Node | Prisma | Isolated database | Requests | Packages in reduced runtime |
| --- | --- | --- | ---: | ---: |
| 22.18.0 | 7.4.2 | SQLite | 7 | checkout |
| 24.23.0 | 7.4.2 | PostgreSQL 16.12 | 7 | 92 |
| 24.23.0 | 7.10.1 | PostgreSQL 16.12 | 7 | 95 |

All 21 requests met their assertions. This deepens one route in the [270-route inventory](LOCAL_QUALIFICATION.md#focused-http-regressions). Both disposable PostgreSQL instances stopped. No external delivery was attempted.

## Website comparison

The same website source was compiled twice as small Vite entry points. The regular ESM selection establishes existing behavior. The opt-in Rust/WASM selection replaces the profile metadata decision after recovery or a KDF upgrade. An operation uses one selection. A rejected Rust result never triggers an ESM retry. Both selections keep Argon2id and authenticated root opening on the host. Neither the website default nor a live service changed.

| Result per selection | ESM | Rust/WASM |
| --- | ---: | ---: |
| Metadata accepted / rejected | 4 / 10 | 4 / 10 |
| Unicode variants rejected on a fresh dual-secret vault | 2 | 2 |
| Authenticated immutable result and false-root rejection | passed | passed |
| Cancellations | 1 | 4 |
| Worker instances terminated | 0 | 5 |

The metadata-only cases use an instrumented root callback. They include missing generations, mixed versions, nonstandard salt and nonce lengths, invalid text and accessor data. Identical unsupported versions and invalid legacy generations were rejected before authentication. Fresh envelopes were checked separately with real application encryption and decryption. Abort was tested on both selections. The worker also rejected results after vault lock, page exit and session invalidation.

The first harness assumed the ESM build would omit all worker assets. Vite 7.3.8 emitted the files even when unused. The corrected check requires no ESM loader or entry reference, no WASM fetch and no worker start. The final runs include the stricter malformed cases. Earlier probes are excluded from totals. The worker and 8,123-byte WASM matched the retained website stage byte for byte. Local responses and Node worker threads exercised the compiled code. Neither the full release package nor a browser lifecycle was qualified.

## Historical and dependency compatibility

Both directions of the Noble comparison passed. Version 2.0.1 read a synthetic v0 archive written with 2.4.0, and 2.4.0 read one written with 2.0.1. Each process verified both input lockfiles, the candidate inventory digest and 20 JS or package files per provider against recorded hashes before import. Each writer used Node AES-GCM, a 13-byte salt, 16-byte master and 32-byte recovery nonces, unpadded Base64 and a decomposed Unicode passphrase. The small non-aligned Argon2id costs are test-only.

Each reader recovered the same random root with the master password and historical recovery key before and after the application upgraded only the master wrap. Both ESM and pinned in-process Rust/WASM accepted the authenticated mixed v1/v0 profile. Three changed Unicode or whitespace inputs and a damaged recovery authentication tag failed per direction. The original input stayed unchanged. Independent historical archive review remains open.

Both PostgreSQL installs used pg 8.16.3 and offline npm 10.9.3 with scripts disabled. Strict peer and installed graph checks passed. The 92- and 95-package manifest and lock hashes match the retained [checkout](INVITE_SCOPE_RESULTS.json) and [aligned](INVITE_COMMIT_RESULTS.json) results. No production dependency or lock changed. The [previous advisory review](ACCOUNT_LIFECYCLE.md) still records 57 checkout development findings, including two high findings in the aligned builder. Effect and mysql2 remain pinned by the Prisma toolchain. This batch performed no new advisory scan or override.

Ten JavaScript syntax checks, the recovery commit regression, the security audit regression, ESLint and a strict TypeScript check of the three changed TypeScript entry points passed. Cloud tests remain paused. Browser and device testing, load, sanitizer execution, platform qualification, release review and private owner acceptance remain open.

## Reproduction on changed inputs

Use the [Windows x64 prerequisites and memory guard](INVITE_ROUTING.md#reproduce-only-on-changed-inputs), the generated clients and offline cache from the [checkout comparison](INVITE_SCOPE.md#reproduction-on-changed-inputs), and the pinned Noble candidate stage. Run serially from the qualification checkout with no live configuration. The example names the observed local stage directories. Keep existing receipts and use fresh disposable directories.

```powershell
$ErrorActionPreference='Stop'
$env:GOMAXPROCS='1'
$env:NODE_OPTIONS='--max-old-space-size=192'
$env:CHECKPOINT_DISABLE='1'
$env:ZEROKEY_ARGON2_PROVIDER='noble'
if ((node -v) -ne 'v22.18.0'){throw 'Node'}
Wait-ForMemory 700
node backend/scripts/run-disposable-sqlite.js api-m02-scenario profilehistory
if ($LASTEXITCODE) {throw 'profilehistory'}
$node24=(Resolve-Path '../argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
if((Get-FileHash -LiteralPath $node24 -Algorithm SHA256).Hash -ne '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25'){throw 'binary'}
if((& $node24 -v) -ne 'v24.23.0'){throw 'Node 24'}
$cache=(Resolve-Path 'runtime/npm-cache').Path
$aligned='runtime/m02-aligned-qV1W79'
foreach ($selection in @('--checkout','--aligned')) {
    Wait-ForMemory 700
    $result=node scripts/prepare-m02-api-runtime.mjs $selection --generated-only --postgres-only $aligned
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
    & $node24 scripts/prepare-m02-api-runtime.mjs $selection --generated-only --postgres-only $aligned $stage
    if($LASTEXITCODE){throw 'stage verification'}
    $base=(Resolve-Path $stage).Path
    $pg='C:/Program Files/PostgreSQL/16/bin'
    foreach($scenario in @('profilehistory')){
        Wait-ForMemory 828
        $scratch=Join-Path $base ('runtime/m02-pg-api-'+[guid]::NewGuid().ToString('N'))
        if(Test-Path -LiteralPath $scratch){throw 'existing'}
        Write-Output ([IO.Path]::GetFileName($scratch))
        & $node24 (Join-Path $base 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $base 'database/postgresql') --scratch $scratch --m02-api-only $scenario
        if($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))){throw $scenario}
        'Stopped and exit 0'
    }
}
foreach ($mode in @('esm','rust')) {
Wait-ForMemory 700
node --disable-warning=ExperimentalWarning frontend/scripts/verify-m02-website-profiles.mjs $mode
if($LASTEXITCODE){throw $mode}
}
$stage='../milestone-02-noble24-qualification/runtime/noble24-staged-release'
foreach($mode in @('checkout','candidate')){
    Wait-ForMemory 700
    node --disable-warning=ExperimentalWarning frontend/scripts/verify-m02-historical-upgrade.mjs $mode $stage
    if ($LASTEXITCODE){throw $mode}
}
Wait-ForMemory 700
node --disable-warning=ExperimentalWarning frontend/scripts/verify-recovery-commit.mjs
if($LASTEXITCODE){throw 'recovery-commit'}
Wait-ForMemory 700
node backend/tests/security-audit-regression-check.js
if($LASTEXITCODE){throw 'security-regression'}
```
