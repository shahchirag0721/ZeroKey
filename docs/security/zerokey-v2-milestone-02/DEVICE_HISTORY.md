# Device trust history and dependency verification

24 December 2026 IST · local work following [bd1dc0f](https://github.com/shahchirag0721/ZeroKey/commit/bd1dc0fea5167197597b26ef741948412983ca69) · **M02 ACTIVE / HOLD**

The [execution record](DEVICE_HISTORY_RESULTS.json) contains the approved push checkpoint, local inputs, changed source hashes and observations. The new changes are separate from the 21-file commit that advanced the M02 branch from `db44dbb` to `bd1dc0f`. GitHub main remained at `a549135`.

## Device history

The device roster used the newest 1,000 trust events across all of an account's devices. When one device accounted for all of those events, an older untrusted device reverted to the display default of trusted. The pre-fix SQLite assertion failed on that device. This is a display and count defect. No change to authentication or authorization is inferred.

The query now returns the most recent timestamp per device and action, at most two rows for each current device. It filters by account and target type. Where trust and distrust have the same timestamp, the roster displays the device as unverified because it cannot determine ordering. A later signed update supersedes that decision. The existing default for devices with no history stays unchanged.

The fixture inserted 1,000 newer changes on another device in groups of 50. It also checked equal-time decisions, unrelated account and target data, and a later signed change. Each run made three roster requests, a device challenge and a signed update. The HTTP fetch guard counted zero external attempts.

| Tested installation | SQLite | PostgreSQL 16.12 with pg 8.16.3 |
| --- | ---: | ---: |
| Checkout Prisma 7.4.2 | 5 passed | 5 passed |
| Standard aligned Prisma 7.10.1 | 5 passed | 5 passed |

Both PostgreSQL test clusters stopped. The 20 HTTP observations add depth to the existing ledger. The history fixture does not measure database load at production scale.

## Dependency checks

An isolated change from an exact pg requirement to a compatible range in both the build manifest and lock produced runtime output under the old snapshot helper. The new helper verifies the build and projected bytes independently against [the reviewed hashes](ALIGNED_RESULTS.json) before creating the runtime directory. The changed pair failed during both preparation and verification. Fresh backend and frontend projections matched the retained bytes. The physical package counts were 132 and 200 respectively.

The Prisma staging helper checks the reviewed runtime files and the SQLite binding before and after the copy. A changed scratch lock was rejected before staging. The synthetic binding was rejected without execution and the reviewed binary matched after staging. Six targeted unit tests passed. The adapter, driver and parser checks passed on both Prisma versions with both pg 8.16.3 and 8.23.1. The aligned preflight and existing paired package also passed their focused checks. No website rebuild or live release took place.

No source manifest, lockfile or production setting changed. The [previously recorded 57 development advisory IDs](ACCOUNT_LIFECYCLE.md#dependency-decision) remain open. The aligned tools still pin two affected dependencies. The deprecated prebuild-install warning was observed during the offline runtime install. No new advisory lookup was needed for unchanged package versions.

## Local reproduction

Use the [documented local prerequisites](ACCOUNT_LIFECYCLE.md#local-reproduction) and the recorded, hash-checked aligned workspace. Run one case or command at a time.

```powershell
$aligned = 'runtime/m02-aligned-qV1W79'
$case = 'roster'
node backend/scripts/run-disposable-sqlite.js api-m02-scenario $case
if ($LASTEXITCODE) { throw 'SQLite failed' }
node --test --test-concurrency=1 --test-name-pattern="aligned snapshots|PostgreSQL module resolution" scripts/m02-api-projection.test.mjs scripts/m02-pg-compat.test.mjs
if ($LASTEXITCODE) { throw 'Dependency checks failed' }
foreach ($app in @('backend','frontend')) {
    node scripts/m02-runtime-snapshot.mjs $aligned $app verify
    if ($LASTEXITCODE) { throw $app }
}
```

For checkout PostgreSQL use `$stage = '.'` and the [single-case PostgreSQL command](SESSION_DRIVER.md#reproduction). For the standard aligned runtime use the offline preparation in the same section with `$mode = @('--sqlite')` and a fresh directory. Both databases use `$case = 'roster'`. The `--aligned --pg-compat` flag pair selects the separate pg 8.23.1 comparison, which was checked here only for module resolution.

M01 remains verified and closed. M02 stays ACTIVE / HOLD. The remaining work includes dependency remediation, broader application and browser coverage, historical and platform acceptance, Linux native sanitizers, verified activation and private owner acceptance. Cloud testing is paused. M03 has not started.
