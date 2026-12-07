# Noble hashes 2.4.0 qualification

## Disposition

The isolated release stage pins `@noble/hashes` to **2.4.0** in both manifests and lockfiles. The original complete rollback package and the active workspace still use **2.0.1**. The release stage is local. Its manifest fingerprints **44,649 files** and the Node 24.23.0 executable, and every hash matched after assembly. [2.4.0 stage inventory](../../../runtime/milestone-02-noble24-qualification/runtime/noble24-staged-release/crypto-release-inventory.json) · [Verified 2.0.1 package](../../../runtime/milestone-02-technical-ready-package-343e78fd6bc6402c8d478ddb3c67bd54/crypto-release-inventory.json)

## Changelog and inputs

Version 2.4.0 permits omitted Argon2 costs and defaults to **1 GiB** of memory. It treats `maxmem` as bytes. Its async scheduling yields through `scheduler.yield()` or `setTimeout`, with cleanup on a rejected yield. The intermediate 2.3.0 release also changed Argon2 and digest internals. The candidate explicitly rejects incomplete arguments before calling Noble. Every supported production path already supplies the original memory, iterations, lanes, salt and output length, and explicitly selects Argon2id v19. Optional Argon2 secret and personalization are forwarded as supplied. Domain-separated root wrap and kit contexts and AES-GCM AAD are independent and preserved. [Official 2.4.0 release](https://github.com/paulmillr/noble-hashes/releases/tag/2.4.0) · [Upstream Argon2 source](https://github.com/paulmillr/noble-hashes/blob/2.4.0/src/argon2.ts)

| Consumer | Compatibility check |
| --- | --- |
| Browser worker and main-thread fallback | Required numeric fields are checked before invocation. The compiled worker, unavailable-WASM fallback and offline preflight use the same derivation. Source executor cancellation/restart and stale-result regression passed. Edge exercised the exact rebuilt worker and the compiled module in a test wrapper with the worker's WASM global unavailable. |
| Vault authentication and recovery proof | Matched both library versions through the actual application functions, including whitespace/Unicode, Account Secret Key framing, Base64 salt and the email-derived recovery salt. Default proof is 32 MiB, two passes, one lane and 32 output bytes. |
| Master and recovery envelopes | Bidirectional root checks passed for versioned envelopes, with an independent legacy V0 fixture and wrong-passphrase rejection. The corrected history tool ran the archived and retained source with their locked 2.0.1 dependencies and the candidate with 2.4.0. Four historical source/profile combinations passed, including Unicode, Account Key normalization, GCM framing, mutation rejection and cache divergence. Default wrap is 64 MiB, three passes, one lane and 32 output bytes. |
| Recovery Kit V1 and detached reader | Both versions created and opened each other's real 113-byte V1 kits. The exact rebuilt file passed on Edge offline with the original CSP. It opened a native-generated kit, cleared keys on pagehide, suppressed the result after Clear, rejected a wrong passphrase and made no requests during ordinary use. Separate synthetic negative controls proved `script-src` denied WASM compilation and `connect-src` denied fetch. |
| Encrypted backup V1 | Old-created and candidate-created archives decrypted in the other version through the real application helpers. The archive parser's 32 MiB/t2/p1 profile, salt, output length and wire format are unchanged. |
| Backend auth, recovery, human code and TOTP backup codes | The fallback requires the complete explicit Argon2 parameter set. Bidirectional verifier and single-use recovery-code compatibility passed with controlled small fixtures. Auth/recovery default 64 MiB and human-code/backup-code default 19 MiB are unchanged. The Node native implementation was not modified. The operational account seed script already passes all costs, salt, v19 and 32-byte output. |
| OpenPGP BLAKE2b and local cooldown SHA-256 | Exact old/new digest and streaming checks passed. The unchanged SIMD and scalar WASM binaries, driven by both versions of the BLAKE2b bridge, matched Node native with both the 33-byte recovery context and an optional secret. A cooldown written by 2.0.1 remained active under 2.4.0. |

The historical test harness had assumed one installed Noble version for every source snapshot. Its evaluation copy now resolves each source against its own lock, including the old release dependency kept under the original package. Two separate diagnostic fixtures also explicitly select v19. [Foundational receipt](../../../runtime/milestone-02-noble24-qualification/qualified-foundation.json) · [Envelope, proof, kit and backup receipt](../../../runtime/milestone-02-noble24-qualification/qualified-formats.json)

## Integrity, memory and performance

- The registry archive was checked against its published SHA-512 integrity. Both isolated lockfiles passed the registry and integrity policy. The 2.4.0 package has no runtime dependencies. GitHub marks the corresponding upstream release tag as signed. The original package inventory SHA-256 remains `7b6fc27f3f59facf3aea69d082ba864b7da5f1532a1e5814201ee29e06f5a911`. [Registry metadata](https://registry.npmjs.org/@noble/hashes/2.4.0) · [Signed upstream release](https://github.com/paulmillr/noble-hashes/releases/tag/2.4.0)
- The earlier matched Node/V8 probe used exact 64 MiB/t3/p1 recovery inputs with the 33-byte context and 32-byte tag. Median wall time was **13,514 → 8,542 ms** and median CPU time **13,203 → 4,845 ms**. Peak Node RSS **193.6 → 190.5 MiB** includes the native oracle and runtime. These are isolated derivation observations and do not predict browser throughput. The earlier rejected-scheduler test instrumented and observed clearing of the 64 MiB work matrix with 2.4.0. [Measured comparison](ARGON2_REMAINING_PATHS.md#fresh-synthetic-measurements)
- All **10** resumed vectors matched between 2.0.1, 2.4.0 and Node native. The corpus included non-aligned memory with two lanes, a six-pass three-lane legacy case, the 256 MiB legacy boundary, current proof and wrap profiles, the 33-byte context and the two-lane upgrade. The previous 661 MiB guarded receipt is retained. [Successful matrix](../../../runtime/milestone-02-noble24-qualification/qualified-vectors-resume.json) · [Earlier admission receipt](../../../runtime/milestone-02-noble24-qualification/qualified-vectors.json)
- The candidate passed TypeScript, production Vite, security-header artifact verification and the 314-entry bundle scan. The two shipped WASM binaries are byte-identical to the original release. Comparing both manifests and lockfiles with that release found only the Noble entries changed.
- The rebuilt reader SHA-256 is `6ea297f155bde46c9e6a8f8e18c10313542e804e7dc8f712b0743e05d40d2581`. Edge opened a native-generated kit in **3,682 ms**. The test used the unmodified reader file with browser networking disabled. [Exact offline Edge evidence](../../../runtime/milestone-02-noble24-qualification/browser-offline-reader.json)

## Edge worker and resource comparison

The same Edge 158.0.4370.45 host and both compiled builds used the identical 64 MiB/t3/p1 Argon2id v19 recovery vector and 32-byte output. The new worker ran with `WebAssembly` unset in the test bootstrap. The old worker came from the verified Noble-only rollback frontend. Each version completed three sequential samples. Byte output matched the Node native oracle in every sample. The timing starts at worker dispatch and excludes bootstrap.

| Metric | Noble 2.0.1 | Noble 2.4.0 |
| --- | ---: | ---: |
| Median worker elapsed | 8,625 ms | 2,940 ms |
| Median observed browser CPU | 10,987 ms | 3,654 ms |
| Peak sampled browser working set | 1,002.1 MiB | 990.9 MiB |
| Peak sampled browser private commit | 591.5 MiB | 592.3 MiB |
| Working set 1.5 s after worker termination | 553.9 MiB | 718.1 MiB |
| Private commit 1.5 s after worker termination | 329.6 MiB | 416.4 MiB |

Browser memory includes the entire sampled process tree. The short post-termination readings reflect allocator and process residency at different elapsed times. They do not independently establish retained secret buffers or long-session memory growth. [2.0.1 receipt](../../../runtime/milestone-02-noble24-qualification/browser-noble-2.0.1.json) · [2.4.0 receipt](../../../runtime/milestone-02-noble24-qualification/browser-noble-2.4.0.json)

Edge selected the pinned SIMD file and returned the exact native tag. The scalar fixture rejected just the SIMD fetch and observed a separate scalar fetch, the same native tag, and zero throughout the instrumented WASM linear memory on completion. The no-WASM fixture made zero WASM requests, terminated a dispatched derivation with zero stale replies, then restarted successfully. Separate instrumentation observed the entire 64 MiB JavaScript work array cleared after success and a synthetic scheduler rejection. Owned-buffer tests have no visibility into browser or OS copies. [SIMD](../../../runtime/milestone-02-noble24-qualification/browser-simd.json) · [Scalar and cleanup](../../../runtime/milestone-02-noble24-qualification/browser-scalar-cleanup.json) · [Noble cancellation](../../../runtime/milestone-02-noble24-qualification/browser-noble-cancellation-cleanup.json) · [Noble scheduler rejection](../../../runtime/milestone-02-noble24-qualification/browser-noble-failure-cleanup.json)

## Integrated lifecycle and rollback

The initial combined browser run started at **1,363 MiB** free and stopped at **624 MiB** while mounting signup. The latest run used the complete 44,649-file stage and started with **1,728 MiB** free. It verified 5 HTML routes, 26 module hashes and 6 protected routes, then stopped at **694 MiB** while mounting the first signup. The browser and PostgreSQL lifecycle remains hardware-blocked under the **700 MiB** runtime floor. No signup, browser KDF or later lifecycle phase completed in that run. [Latest browser guard receipt](../../../runtime/milestone-02-noble24-qualification/runtime/noble24-pg-combined-61ffa236f337410f8b6dff8d464aa9f8/noble24-lifecycle-admission.json)

The earlier focused disposable PostgreSQL test passed over actual loopback HTTP. It used Noble 2.4.0 to prepare the client proofs and wraps and Node native with the existing verifier costs on the server. It registered a versioned profile, signed in, saved an encrypted item, recovered and changed the password, rejected the old credential and the revoked session, and decrypted the same item with the original root after restarting PostgreSQL and the backend. [Focused lifecycle receipt](../../../runtime/milestone-02-noble24-qualification/runtime/noble24-pg-diagnostic-aaf5b8025481415998f1d318314efe11/noble24-http-lifecycle.json)

The new stage inventory SHA-256 is `712b78ccff52e29b6b93604cbc93c26c2a7d80acc05eab7fe9268d6c647383a9`. Both manifests, declared and installed lock metadata, and installed packages agreed on 2.4.0. Both asset trees passed the bundle scan after retaining compatible hashed assets. The staged frontend/backend served **5 HTML routes, 26 verified module hashes and 6 protected routes** using a fresh disposable PostgreSQL cluster. A missing asset returned HTTP **404**. [Packaged HTTP receipt](../../../runtime/milestone-02-noble24-qualification/runtime/noble24-packaged-http-9eae4c6ffa184b78a2497b1f9db416f7/packaged-http-smoke.json)

The complete rollback target is the original package with both its original frontend and backend. All **44,389 files** and its Node executable reverified. Its inventory SHA-256 remains `7b6fc27f3f59facf3aea69d082ba864b7da5f1532a1e5814201ee29e06f5a911`. Both packages are local artifacts. No owner activation was performed.

### Extended PostgreSQL regression and remaining browser gate

**Extended regression passed** on disposable PostgreSQL over loopback HTTP with the matching Noble 2.4.0 client code, Node 24.23.0 native verification, and the existing work factors. A synthetic historical account retained the same vault and item after an independent profile upgrade. The fixture verified rollback on a storage readback mismatch, successful retry with replacement recovery credentials, rejection of the old recovery proof, both master and recovery wraps opening the rotated root, ciphertext preservation for two items, and stale-write rejection. A subsequent credential transition invalidated the old proof and pending MFA challenge. The new credential completed MFA, and the persisted root and item were verified again after PostgreSQL and backend restart. The recovery derivations explicitly asserted the **33-byte** associated-data length and successfully authenticated the envelopes. [Passing extended receipt](../../../runtime/milestone-02-noble24-qualification/runtime/noble24-pg-extended-5e78f3f7ddcc4d119ab346b3c5b44340/noble24-http-extended.json)

The first extended attempt stopped at 690 MiB. A retry with more RAM reached the historical credential change but encountered a loopback `ECONNRESET`. The diagnostic fixture now opens a fresh connection per request and records redacted phases. The successful run used that change without modifying runtime application transport. The earlier archived snapshot restores and separate focused registration were reused as prior evidence. [Memory guard receipt](../../../runtime/milestone-02-noble24-qualification/runtime/noble24-pg-extended-22ac957067054fddb97786beb10aabef/noble24-http-admission.json) · [Transport receipt](../../../runtime/milestone-02-noble24-qualification/runtime/noble24-pg-extended-04f9f053eceb40abb839dbf798285cbe/noble24-http-failure.json)

The staged frontend and backend remain pinned at **2.4.0**. The active development lockfiles and the preserved 44,389-file rollback both resolve **2.0.1**. Promotion is gated on a passing `browser-lifecycle-result.json` for the recorded stage manifest. Both manifest digests were checked again on December 4, 2026.

Run the following from `runtime/milestone-02-noble24-qualification` on a Windows test host with the verified Node binary, PostgreSQL 16 tools, Edge and **at least 2.1 GiB available before each launch**. Keep the existing **700 MiB** floor during the run. The fixture verifies and serves each complete frontend/backend pair using its own disposable cluster.

```powershell
$node24 = (Resolve-Path '../argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
$env:ZEROKEY_NOBLE24_LIFECYCLE = 'true'
$env:ZEROKEY_ARGON2_PROVIDER = 'native'
$env:ZEROKEY_FIXTURE_BROWSER_WASM = 'true'
$pgBin = 'C:/Program Files/PostgreSQL/16/bin'
$common = @('--pg-bin', $pgBin, '--schema-dir', 'database/postgresql')
function Invoke-NobleLifecycle($pair) {
    $freeMiB = [int](& $node24 -p 'Math.floor(require("node:os").freemem()/1048576)')
    if ($freeMiB -lt [Math]::Ceiling(2.1 * 1024)) { throw "Browser/PostgreSQL admission stopped at $freeMiB MiB free." }
    $combined = 'runtime/noble-pg-combined-' + [guid]::NewGuid().ToString('N')
    & $node24 backend/tests/secret-rotation-postgresql-check.js @common --scratch $combined --release-stage $pair --browser-lifecycle
    if ($LASTEXITCODE -ne 0) { throw "Combined qualification did not pass for $pair" }
    $receipt = Join-Path $combined 'browser-lifecycle-result.json'
    if (!(Test-Path -LiteralPath $receipt)) { throw "Combined qualification receipt is missing for $pair" }
}
Invoke-NobleLifecycle 'runtime/noble24-staged-release'
Push-Location '../..'
try { Invoke-NobleLifecycle 'runtime/milestone-02-technical-ready-package-343e78fd6bc6402c8d478ddb3c67bd54' }
finally { Pop-Location }
```

The candidate runs from its dedicated qualification workspace. The rollback runs from the main workspace so the release verifier can inspect the complete 2.0.1 frontend/backend pair inside that workspace's runtime directory.

To reproduce the completed vector comparison, use Node 24.23.0 with a fresh output receipt and the candidate runner's `vectors` selector. [Candidate check runner](../../../runtime/milestone-02-argon2-alternatives-inputs/verify-noble24.mjs) · [Packaged test procedures](OPERATIONAL_ACCEPTANCE.md)
