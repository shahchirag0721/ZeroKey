# Milestone 02 operational acceptance

Use the [acceptance matrix](ACCEPTANCE_MATRIX.md) for status and the [reconciled master roadmap](../zerokey-v2-milestone-01/ZEROKEY_V2_MASTER_ARCHITECTURE.md) for scope. This procedure qualifies the package with synthetic data before a separately approved owner activation.

## Reproduce the packaged checks

Use the verified Node 24 binary, supported PostgreSQL tools, the matching reviewed dependency install, the built OpenPGP frontend and retained rollback frontend. Use a new package under `runtime`; inputs to the PostgreSQL fixture must be a schema directory or a schema-only fixture. The fixture itself initializes a separate loopback PostgreSQL cluster.

```powershell
& $Node24 scripts/stage-crypto-release.mjs --stage $Stage --candidate $CandidateDist --rollback $RollbackDist --dependencies-from $DependencyStage
& $Node24 scripts/stage-crypto-release.mjs --verify $Stage
$env:ZEROKEY_ARGON2_PROVIDER = 'native'
& $Node24 backend/tests/secret-rotation-postgresql-check.js --pg-bin $PostgresBin --schema-dir database/postgresql --scratch $NewHttpScratch --release-stage $Stage --release-smoke
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'true'
& $Node24 backend/tests/secret-rotation-postgresql-check.js --pg-bin $PostgresBin --schema-dir database/postgresql --scratch $NewSessionScratch --release-stage $Stage --browser-session
& $Node24 backend/tests/secret-rotation-postgresql-check.js --pg-bin $PostgresBin --schema-dir database/postgresql --scratch $NewMfaScratch --release-stage $Stage --browser-mfa-audit
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'false'
& $Node24 backend/tests/secret-rotation-postgresql-check.js --pg-bin $PostgresBin --schema-dir database/postgresql --scratch $NewRollbackScratch --release-stage $Stage --release-rollback --browser-mfa-audit
& $Node24 backend/tests/secret-rotation-postgresql-check.js --pg-bin $PostgresBin --schema-dir database/postgresql --scratch $NewPreviousPairScratch --previous-local-release $PreviousPair --browser-mfa-audit
```

On Firefox, append `--playwright-module $PlaywrightModule --playwright-engine firefox` to the session and MFA commands and set the applicable isolated browser cache path. For the complete two-account registration, MFA, recovery and KDF scenario use `--browser-lifecycle`. For WebKit engine coverage use `webkit`. Qualify actual Safari separately. Run `frontend/scripts/verify-recovery-kit.mjs --reader $ReaderArtifact --playwright-module $PlaywrightModule --playwright-engine firefox` with the exact candidate reader file. Keep the fixture receipts, compiled entry hashes and package inventory together. The fixture passes the explicit disposable proxy to the package verifier. For a manual HTTP check, pass the already started isolated origin and its dist path to `verify-local-release.mjs`. The previous-pair fixture verifies its stored local staging receipt and then runs both parts against disposable PostgreSQL.

## Resource and device qualification

Use the [cloud qualification procedure](CLOUD_QUALIFICATION.md) for separately identified Linux artifacts and included-usage controls. Preserve the [historical Windows release lineage](cloud-release-lineage.md) for exact Windows browser qualification.

### Exact release-track lifecycles

Run each track separately on an authorized Windows host with Node 24.23.0, PostgreSQL 16 tools and a supported Chromium installation. Keep **2.1 GiB** available before each launch. The executable records the package inventory and fixture hashes and validates the fresh lifecycle receipt against the expected track. A low-memory attempt writes its own blocked receipt with exit code 2. The lifecycle uses a fresh disposable PostgreSQL cluster.

```powershell
& scripts/run-m02-browser-qualification.ps1 -Track website-rust
& scripts/run-m02-browser-qualification.ps1 -Track website-esm
& scripts/run-m02-browser-qualification.ps1 -Track noble-candidate
& scripts/run-m02-browser-qualification.ps1 -Track noble-rollback
& scripts/run-m02-browser-qualification.ps1 -Track patched-candidate
& scripts/run-m02-browser-qualification.ps1 -Track second-patched-candidate
```

Use the `-Node24`, `-PostgresBin` and `-Chromium` parameters when the installations differ from the repository defaults. Preserve each run's `qualification.json` and `fixture/browser-lifecycle-result.json`. Track A exercises the 43,742-file package with separate Rust and ESM selection. The two Noble commands exercise the complete 44,649-file stage and complete 44,389-file rollback as separate Track B packages. The active 2.0.1 development workspace is Track C.

The `patched-candidate` track pins the 44,074-file release inventory `b720a3a2bbccddfd0e82ae9851095296e34c1ecdeaede94b466426ff708a513f`. The `second-patched-candidate` track pins the separately staged 44,075-file inventory `a212e1a1b4acb8253031487ff4323f94b45aba090d795cad9b446046b3d8de03`. Both lifecycle receipts must include decryption of the current and historical restored items after fresh MFA. Preserve each receipt against its own inventory.

For the standalone startup investigation, use `$Node24` from the repository root. Run the probes serially with fresh profiles in the ordinary Windows command environment and leave the Chromium sandbox enabled.

```powershell
& $Node24 frontend/scripts/probe-chromium-startup.mjs edge
& $Node24 frontend/scripts/probe-chromium-startup.mjs chrome
```

A successful startup requires the loopback fixture request and matching document marker in the receipt. Retain the process exit, launch log and Windows Application or Code Integrity event IDs for the measured launch interval. A guard stop is a blocked result.

### Website readback candidate

Run the original exact Noble 2.4.0 and 2.0.1 acceptance procedures independently. The Rust-enabled website here uses the current 2.0.1 lockfiles and has a separate qualification receipt. Use the 43,742-file paired package with inventory SHA-256 `3a736ae0db99684aad6716e9a71b48d51e3180d5262e846ea79e9c2fe1f552d4`. Set `$Node24` to the verified Node executable and `$PostgresBin` to the PostgreSQL 16 binary directory, and work from the repository root.

```powershell
$Stage = 'runtime/m02-website-readback-pair-5dec'
$available = [int](& $Node24 -p 'Math.floor(require("node:os").freemem()/1048576)')
if ($available -lt [Math]::Ceiling(2.1 * 1024)) { throw "Combined qualification requires 2.1 GiB free. Measured $available MiB." }
& $Node24 scripts/stage-crypto-release.mjs --verify $Stage
if ($LASTEXITCODE) { throw 'Readback release pair failed integrity verification.' }
$env:ZEROKEY_ARGON2_PROVIDER = 'native'
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'true'
foreach ($selection in @('rust', 'esm')) {
    $available = [int](& $Node24 -p 'Math.floor(require("node:os").freemem()/1048576)')
    if ($available -lt [Math]::Ceiling(2.1 * 1024)) { throw "Combined qualification requires 2.1 GiB free. Measured $available MiB." }
    $env:ZEROKEY_EXPECT_WEBSITE_READBACK = $selection
    $scratch = 'runtime/readback-' + $selection + '-' + [guid]::NewGuid().ToString('N')
    $mode = if ($selection -eq 'esm') { @('--release-rollback') } else { @() }
    & $Node24 backend/tests/secret-rotation-postgresql-check.js --pg-bin $PostgresBin --schema-dir database/postgresql --scratch $scratch --release-stage $Stage --browser-lifecycle @mode
    if ($LASTEXITCODE) { throw "Browser lifecycle failed for $selection." }
    $result = Get-Content -LiteralPath (Join-Path $scratch 'browser-lifecycle-result.json') -Raw | ConvertFrom-Json
    if (!$result.passed -or $result.websiteReadback -ne $selection) { throw "Unexpected browser receipt for $selection." }
}
```

Use the same browser and work factors for both runs. Preserve the continuous 700 MiB floor and 828 MiB guard during simultaneous unlock qualification. Track A's fixture applies the repository document CSP to navigation and checks a valid test WASM module stays blocked in the document. The real Login and Settings routes must complete the selected readback under their served worker policy. Confirmation on the reviewed web host remains required before activation. Retain the exact pair inventory, browser version, lifecycle and resource receipts.

### Matched workloads

1. Use an isolated Windows host with enough free memory to start the fixture and browser and still admit two complete repeated flows per provider. An idle 16 GiB host is a practical starting point. Before starting, record `node -p "Math.floor(require('os').freemem()/1048576)"` and inspect active process memory without command-line or credential output. Leave live owner services and all unrelated applications running. The browser harness requires at least 700 MiB free before each repetition. Two simultaneous default-cost browser unlocks require 828 MiB available before dispatch. Run providers serially with the same binaries, profile and a fresh database per run. Record Node and browser versions, total/available RAM, package hash, completed repetitions and any stopped wave. Preserve the original work factors.
2. On that host run the profile fixture with `--release-stage $Stage --browser-performance` and `ZEROKEY_FIXTURE_BROWSER_WASM=true`. Run it again in a new scratch directory with `--release-rollback` and `ZEROKEY_FIXTURE_BROWSER_WASM=false`. Keep the `controlled-performance.json` receipts. Compare elapsed time, browser-process working set and private commit, browser and server CPU, event-loop delay and WASM linear memory as separate measures. A zero-sample run is a blocked measurement.
3. Run `--release-stage $Stage --auth-http-load` and retain `auth-http-load.json`. The fixture generates synthetic accounts, runs normal login and recovery calls at increasing wave sizes, and stops at the established 700 MiB floor or intentional capacity refusal. Report completed wave sizes and refusals. Perform longer clean runs on a dedicated host before making sustained-capacity claims.
4. On a Mac with supported Safari and physical iOS and Android devices, test account setup, recovery kit download/verification, fresh sign-in with TOTP, vault creation and decryption, lock/logout, backup-code controls, and account/tenant transitions. Include network interruption, browser background/foreground, and upgrade followed by recovery. Use synthetic records and record browser/OS/model versions and successful assertions. Reserve an independent release review for key custody and client delivery.

## Native SDK target qualification

Use the locked Rust 1.94.1 workspaces and the existing `crypto/native` interoperability fixtures. Set `ZEROKEY_NODE24` to the absolute Node 24 path before running the Organization integration test. Run `cargo test --locked --release --manifest-path crypto/native/Cargo.toml --features organization --lib -- --include-ignored` on each host with its default compiler and linker. Retain the test log and artifact hashes by target. The Windows Kotlin/JVM consumer verifies the public signature API and foreign object cleanup on Windows.

On an Android runner with the NDK and a Rust Android target installed, configure Cargo's target linker with the NDK's matching `aarch64-linux-android<min-sdk>-clang` driver. Build `crypto/platform/uniffi/Cargo.toml` with `--locked --release --target aarch64-linux-android --features organization --lib`. Package the resulting `libzerokey_sdk_uniffi.so` for `arm64-v8a`. Generate Kotlin from the same pinned UniFFI metadata and run the same signature assertions in an instrumented app against the bundled library. Record the Android API level, target architecture and device test result.

On macOS, build and run the native tests for the host target. Build the UniFFI library for `aarch64-apple-ios` and `aarch64-apple-ios-sim` for device and Apple Silicon simulator qualification. Generate the Swift sources, header and module map from the matching Unix host build. Link the target's Rust static archive in the Swift test app and verify version, signature check, invalid frames and release against the generated Swift surface. Keep device and simulator results distinct. Consult the Rust target guidance for SDK and deployment target selection. [Rust Android targets](https://doc.rust-lang.org/rustc/platform-support/android.html) · [Rust iOS targets](https://doc.rust-lang.org/rustc/platform-support/ios.html)

The public signature binding excludes credential input and decrypted keys. Native vault integration through Swift or Kotlin requires a platform key custodian and an application-owned lifecycle. Authenticate the configured issuer independently before dispatching a grant signature check.

### Browser and backend resource commands

With `$Stage`, `$Node24` and `$PostgresBin` set to the verified package, Node binary and PostgreSQL tools, run this sequence from the repository root on the resource host. The new scratch paths keep every run independent.

```powershell
$Fixture = 'backend/tests/secret-rotation-postgresql-check.js'
$Schema = 'database/postgresql'
$env:ZEROKEY_ARGON2_PROVIDER = 'native'
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'true'
& $Node24 $Fixture --pg-bin $PostgresBin --schema-dir $Schema --scratch ('runtime/resource-openpgp-' + [guid]::NewGuid()) --release-stage $Stage --browser-performance
& $Node24 $Fixture --pg-bin $PostgresBin --schema-dir $Schema --scratch ('runtime/resource-tabs-' + [guid]::NewGuid()) --release-stage $Stage --browser-session
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'false'
& $Node24 $Fixture --pg-bin $PostgresBin --schema-dir $Schema --scratch ('runtime/resource-noble-' + [guid]::NewGuid()) --release-stage $Stage --release-rollback --browser-performance
& $Node24 $Fixture --pg-bin $PostgresBin --schema-dir $Schema --scratch ('runtime/resource-auth-' + [guid]::NewGuid()) --release-stage $Stage --auth-http-load
```

Review each receipt before dispatching the next workload. `completedRepeats: 0` or an admission-stopped HTTP wave count as incomplete qualification. For the same-account two-tab case, adequate headroom admits the test, one tab derives, and the other retries successfully once the account lock is released. Measuring two independently admitted derivations requires distinct accounts. Retain the guard thresholds and use a host with more available memory for deferred cases.

For the outstanding soak tests, run each workload after the previous fixture exits. Use 120–600 seconds per invocation. The browser mode preserves one page and context, checks authoritative logout and reopens the same edited note after lock/unlock. Its receipts include a blank baseline, locked/logged-out and post-context samples, and separately labeled diagnostic garbage collection. The HTTP mode alternates four synthetic accounts across sign-in and recovery-unlock in four-request waves with a brief pause. It honors server throttling and queue refusals and records the first refusal. A guard stop leaves a partial receipt. Use an idle host with about 2 GiB available before browser startup, and increase duration serially on a larger host when needed.

```powershell
$env:ZEROKEY_ARGON2_PROVIDER = 'native'
& $Node24 $Fixture --pg-bin $PostgresBin --schema-dir $Schema --scratch ('runtime/soak-auth-' + [guid]::NewGuid()) --release-stage $Stage --auth-http-sustained 180
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'true'
& $Node24 $Fixture --pg-bin $PostgresBin --schema-dir $Schema --scratch ('runtime/soak-openpgp-' + [guid]::NewGuid()) --release-stage $Stage --browser-memory-soak 180
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'false'
& $Node24 $Fixture --pg-bin $PostgresBin --schema-dir $Schema --scratch ('runtime/soak-noble-' + [guid]::NewGuid()) --release-stage $Stage --release-rollback --browser-memory-soak 180
```

Keep `auth-http-sustained.json` and `browser-memory-soak.json`. Compare equal-phase and equal-cycle browser snapshots before interpreting working-set peaks. Process-role breakdowns and page heap/DOM counters measure different parts of memory. The active worker's entire linear memory is covered by the separate worker probe.

For the narrower packaged worker check, run `frontend/scripts/verify-built-argon2.mjs` with the verified `frontend/dist` and `--expect-openpgp --resource-report <new report path>`. After it exits, run the same command with the package’s `rollback-dist` and `--expect-noble --resource-report <different report path>`. Use Node 24 and the same Edge installation. This compares repeated 64 MiB recovery-profile derivations and browser-process samples in fresh contexts. Add `--cancel-only` and choose fresh output paths to verify dispatch, forced termination and controlled restart without repeating the full benchmark. For two separately authorized accounts, run the main PostgreSQL fixture with `--browser-unlock-capacity` under each provider, keeping `independent-unlock-capacity.json`. [Resource disposition and current receipts](RESOURCE_QUALIFICATION.md)

## Trust, backup and activation

1. Have the approved release signer sign separate statements for the package inventory and offline reader. Each UTF-8 JSON statement contains `version: 1`, a coordinated `release` ID, `artifact` (`crypto-release-inventory.json` or `recovery-kit-reader.html`), `bytes` and lowercase `sha256`. Sign the exact statement bytes with a detached 64-byte Ed25519 signature. Distribute the expected release ID and pinned SHA-256 of the signer's DER SPKI through an authenticated channel independent of application delivery.
2. Verify the signed package via `scripts/stage-crypto-release.mjs --verify $Stage --signed-statement $Statement --signature $Signature --public-key $PublicKey --fingerprint $TrustedFingerprint --release-id $TrustedRelease`. Verify the separate offline reader through its [reader verifier](RECOVERY_KIT.md#independently-verified-reader-delivery). Reconfirm package and rollback hashes after transport.
3. Before an approved activation, take a protected owner database snapshot with the designated backup role and backup custody. Verify archive SHA-256, database identity and a full independent restore into an isolated target. Check relevant schema and account, key-envelope, MFA and item counts. Arrange private owner verification of actual vault decryption after restoring the matched profile. Record aggregate receipts only. Retain the previous verified frontend/backend pair and known-good Node, PostgreSQL and Redis configuration.
4. Activate only in the approved owner window with the reviewed cutover and rollback procedure. Verify the staged hashes, expected Node provider, PostgreSQL role/TLS, Redis ACL/TLS, paused Organization workers, proxy and asset policies, and authenticated routes across the three domains. Use the previous verified pair if activation or smoke verification fails. Keep backups and independently held rollback signing trust.
5. Obtain private owner acceptance on the intended release. Confirm fresh sign-in and MFA, correct user/session association and persisted challenge consumption, authenticated vault unlock/decryption, lock/logout and a recovery verification agreed with the owner. Record completion against the activation receipt. Milestone 02 closure requires these receipts and all mandatory engineering/platform gates. Milestone 03 needs its own authorization.

## Remaining approval and evidence

Use the matrix to track any incomplete cryptographic policies, cross-domain operation boundaries and migration paths. Keep future formats outside runtime until their milestone, and require an independent reviewer to sign off on the existing release scope and the Recovery Kit distribution process.

Capture the following inputs as separate approvals or evidence records.

| Input | Required record |
| --- | --- |
| Independent security review | Name the reviewer with read access to the candidate source, package manifest, cryptographic boundary tests, advisory/SBOM records and previous-pair evidence. Require a decision on scoped compatibility, activation and rollback. |
| Signer and distribution | Identify the approved signer and their custodial policy. Pin the release ID and DER SPKI SHA-256 outside the artifact delivery channel. Have this signer authorize both the package inventory and the separate offline reader statement. |
| Owner backup and restoration | Approve the backup role, restricted storage location and retention, separate restore target, and redacted verification. Confirm baseline table counts, integrity, active enrollment and privately verified decryption before cutover. |
| Target platform and resource testing | Supply actual macOS Safari/iPhone/Android test targets and an idle resource host. Capture versions, package hash and passing scenario receipts under both memory guards. |
| Candidate activation and rollback | Approve the local change window, previous pair, signed candidate, restart authority, acceptance checks and explicit rollback conditions. Preserve PostgreSQL/Redis trust and paused worker settings. |
| Private owner acceptance | After activation, privately perform a fresh MFA sign-in, check an existing encrypted item, lock and unlock, confirm logout/session revocation and complete the approved recovery check. Correlate timestamps and server receipts to the activation. |
