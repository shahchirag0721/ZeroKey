# Session lifecycle and PostgreSQL driver comparison

24 December 2026 IST · local changes after `93f14d9` · **M02 ACTIVE / HOLD**

The [execution record](SESSION_DRIVER_RESULTS.json) identifies the source files, workspace digests, lockfiles, scenario outputs, local PostgreSQL directories and npm response. The previous [account lifecycle results](ACCOUNT_LIFECYCLE_RESULTS.json) remain historical evidence.

## Reproduced behavior and changes

- On the original SQLite handlers an injected failure reached the personal session update. Logout still returned HTTP 200. A separate check showed the linked organization update was missing. Logout now clears both cookies and returns a generic 500 on failed persistence. A failed transaction leaves the existing server session intact. The client must treat this as incomplete sign-out.
- Rotation revoked the personal row but left the organization record active. The new operation checks the bound device inside the account lock and retires both records before creating the replacement. A failed replacement rolls back the transaction. The organization roster falls back to the personal revocation time for older rows without an organization timestamp. It preserves an existing organization timestamp.
- A failed device deletion incorrectly returned success. Both signed actions now recheck the caller, revoke the selected sessions and remove devices within the transaction. The response and subsequent activity event use the number of rows actually updated. The tests cover current and foreign devices, two sessions on one remote device, another session on the current device, an expired session, rollback and a retry with no additional event.

The tests retained real request authentication, cookie binding, CSRF and signed device challenges using synthetic accounts. Failures are intercepted only inside the disposable fixture. They simulate database writes that reject. They do not measure crash recovery or simultaneous requests. A retired session's POST was first expected to return 401. The earlier CSRF check returns 403, which the corrected test asserts. It separately requires 401 on GET and 204 with the replacement cookie.

## Final observations

All nine local runs completed on Prisma 7.4.2. The three columns with request counts include expected failures. Earlier diagnostic runs are excluded.

| Engine and isolated driver | Logout | Rotation | Device actions | Total |
| --- | ---: | ---: | ---: | ---: |
| SQLite using the checkout projection | 7 | 5 | 16 | 28 |
| PostgreSQL 16.12 with pg 8.16.3 | 7 | 5 | 16 | 28 |
| PostgreSQL 16.12 with pg 8.23.1 | 7 | 5 | 16 | 28 |

All 84 requests used local loopback. The external fetch guard counted zero attempts. The expected generic failure messages came from five rejected writes per configuration. All six PostgreSQL commands returned zero and each postmaster PID file was absent after exit. These are additional scenarios for existing routes. The focused ledger remains at 270 partial routes.

## Dependency decision

The comparison changes the PostgreSQL driver from 8.16.3 to 8.23.1 in a private test projection. npm also omitted the root license field because the projected manifest lacks it. The first digest comparison caught that metadata difference. The corrected generator matches the original npm manifest and lock byte for byte. All transitive package entries stayed identical. Application manifests, source locks, generated clients, CI and release inputs were left untouched.

Each isolated installation contains 129 packages. Strict peer checks passed with lifecycle scripts disabled. The staged Prisma adapter resolved the selected driver. The driver and application resolved the same pg-connection-string 2.14.1. Four projection and resolution cases passed across the initial run and the focused metadata correction. Five additional CLI checks rejected absent checkout mode, SQLite mixing, binding installation and both swapped stage choices. The 11 changed JavaScript files passed syntax checks, the existing security regression passed and the candidate passed lock policy.

The npm lookup for the candidate had zero matches on 129 entries, with no exclusions. That result is specific to this graph and registry date. The [prior review](ACCOUNT_LIFECYCLE.md#dependency-decision) still records 57 development advisory IDs, including two in the aligned tools. No parent pin was overridden. The comparison does not qualify Prisma 8, an intended deployment, TLS behavior, load, or an independent release build.

## Reproduction

Use PowerShell in the M02 worktree on Windows x64 with Node 22.18.0, npm 10.9.3, local PostgreSQL 16.12 binaries and the verified generated 7.4.2 clients. Reuse the reviewed aligned input and the populated local npm cache from the [account checks](ACCOUNT_LIFECYCLE.md). Keep one case active at a time. Allow at least 780 MiB free physical and commit memory before PostgreSQL. Only the reviewed registry install for the candidate needed a new package. The actual staged comparisons used offline installs.

```powershell
$ErrorActionPreference = 'Stop'
$env:NODE_OPTIONS = '--max-old-space-size=192'
$env:GOMAXPROCS = '1'
$env:CHECKPOINT_DISABLE = '1'
$env:ZEROKEY_ARGON2_PROVIDER = 'noble'
$pg = 'C:/Program Files/PostgreSQL/16/bin'
$cache = (Resolve-Path runtime/npm-cache).Path
$aligned = 'runtime/m02-aligned-qV1W79'
node --test --test-concurrency=1 scripts/m02-pg-compat.test.mjs
if ($LASTEXITCODE) { throw 'Projection tests failed' }
$mode = @('--checkout', '--pg-compat')
$prepared = node scripts/prepare-m02-api-runtime.mjs @mode $aligned
if ($LASTEXITCODE) { throw 'Preparation failed' }
$stage = Join-Path 'runtime' ($prepared | ConvertFrom-Json).directory
Push-Location (Join-Path $stage 'backend')
try {
    npm.cmd ci --cache $cache --offline --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Install failed' }
    npm.cmd ls --cache $cache --offline --all --omit=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false | Out-Null
    if ($LASTEXITCODE) { throw 'Tree failed' }
} finally { Pop-Location }
if ($mode -contains '--sqlite') {
    node scripts/prepare-m02-api-runtime.mjs @mode $aligned $stage --install-binding
    if ($LASTEXITCODE) { throw 'Binding failed' }
}
node scripts/prepare-m02-api-runtime.mjs @mode $aligned $stage
if ($LASTEXITCODE) { throw 'Stage verification failed' }
```

Choose one of `logout`, `rotation` and `devices` for each execution. Every PostgreSQL command needs a fresh scratch path.

```powershell
$case = 'logout'
$scratch = Join-Path $stage ('runtime/m02-pg-api-' + [guid]::NewGuid().ToString('N'))
node (Join-Path $stage 'backend/tests/secret-rotation-postgresql-check.js') --pg-bin $pg --schema-dir (Join-Path $stage 'database/postgresql') --scratch $scratch --m02-api-only $case
if ($LASTEXITCODE -or (Test-Path -LiteralPath (Join-Path $scratch 'postgres/postmaster.pid'))) { throw 'Check fixture and shutdown' }
```

For the baseline prepare a fresh directory by changing `$mode` to `@('--checkout', '--sqlite')` in the first block. This supports the PostgreSQL command above and the following SQLite command with the reviewed local binding.

```powershell
node (Join-Path $stage 'backend/scripts/run-disposable-sqlite.js') api-m02-projected $case
if ($LASTEXITCODE) { throw 'SQLite failed' }
```

M01 remains verified and closed. Cloud testing stays paused. M03 has not started. The next local work is to compare the reviewed driver with the aligned tooling path, check the remaining build-tool dependencies and cover concurrent device and organization workflows. Native sanitizer execution, complete platform and browser evidence, verified release activation and owner acceptance remain outstanding.
