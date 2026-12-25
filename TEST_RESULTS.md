# ZeroKey verification results

## M02 passkey removal and website worker dependencies

25 December 2026 IST. Local changes after `c0456db` produced 36 expected HTTP outcomes in six [disposable runs](docs/security/zerokey-v2-milestone-02/PASSKEY_CONSISTENCY.md). The 18 new observations cover session retirement and history rollback. The 18 affected-handler regression observations cover competing removal, single-use grants and isolation. The [results](docs/security/zerokey-v2-milestone-02/PASSKEY_CONSISTENCY_RESULTS.json) exclude the original failures. All three PostgreSQL instances stopped. Four dependency graph tests and two isolated website builds passed. All nine assets per build matched prior hashes. Seven syntax checks, the security audit regression and offline dependency checks passed. No real browser, runtime worker or sanitizer qualification was performed in this batch.

## M02 recovery cancellation and Login reset ordering

25 December 2026 IST. On local changes after `7b50366`, eight [disposable runs](docs/security/zerokey-v2-milestone-02/RECOVERY_CANCELLATION.md) produced 62 expected HTTP outcomes including denials. The 50 new observations cover targeted and account-wide cancellation, authorization changes and both reset orderings. The 12 affected-caller observations cover single-use step-up and Rust readback after a lost acknowledgement. All three PostgreSQL instances stopped. [Recorded results](docs/security/zerokey-v2-milestone-02/RECOVERY_CANCELLATION_RESULTS.json) separate the earlier failures. Ten syntax checks, the security audit regression and offline dependency checks passed. Real browser and native sanitizer execution remain pending. Cloud testing is paused and M02 stays ACTIVE / HOLD.

## M02 recovery and rotation consistency

25 December 2026 IST, modified `bb58646`. [Steps and observations](docs/security/zerokey-v2-milestone-02/RECOVERY_READBACK.md) and [local evidence](docs/security/zerokey-v2-milestone-02/RECOVERY_READBACK_RESULTS.json).

- Before the fix, two stale unlocks and three stale updates received 200 on SQLite. After the fix the unlocks failed without issuing a challenge. Reset and both rotations returned 409 and retained the separate migration. Fresh requests and historical bcrypt migration passed.
- The Node-hosted Login caller completed recovery after a lost acknowledgement and rejected a changed reply in a second run. Each run preserved the root and posted one reset. Both prior sessions were revoked.
- 39 HTTP requests across six existing routes included 28 new-case observations and 11 affected prior checks. Eleven syntax checks and the security regression passed. No cloud, browser, native sanitizer or live execution.

## M02 Settings upgrade and lost responses

25 December 2026 IST, modified `5e47e8c`. [Reproduction and limits](docs/security/zerokey-v2-milestone-02/SETTINGS_READBACK.md) and [results](docs/security/zerokey-v2-milestone-02/SETTINGS_READBACK_RESULTS.json).

- Reproduced an incorrect 200 on a stale KDF upgrade before the fix. The corrected handler preserved four intervening writes per configuration. One valid commit and one stale retry were checked on each. Three configurations produced 24 HTTP observations.
- Two local Settings cases added six requests with a compiled Rust worker. The valid readback updated the cache once. The altered reply was rejected without caching. Each issued one POST and preserved recovery. These are Node-hosted checks.
- Fresh strict offline installs passed on 532 frontend packages and the two PostgreSQL projections. The shared harness regression, ten syntax checks and the security regression passed. No new browser or native sanitizer qualification.

## M02 Personal Vault profile status and website readback

25 December 2026 IST, modified `ae8b017`. [Reproduction and scope](docs/security/zerokey-v2-milestone-02/WEBSITE_PROFILES.md) and [hashes and outcomes](docs/security/zerokey-v2-milestone-02/WEBSITE_PROFILES_RESULTS.json).

- Fixed inconsistent KDF status versions and mutable readback results. All 21 requests for one status route passed on SQLite and two disposable PostgreSQL configurations. Expected rejections are included.
- Each focused website build accepted four metadata cases and rejected ten. Authenticated readback, rejection of a failed root check and cancellation passed under Node. Noble 2.0.1 and 2.4.0 read each other's synthetic legacy archives and preserved recovery through upgrade.
- Recovery commit, security regression, ten syntax checks, focused TypeScript and ESLint passed. No browser, native sanitizer, cloud, deployment or new advisory scan results.

## M02 scoped invite rollback and lock waits

25 December 2026 IST, modified `53ca516`. [Reproduction](docs/security/zerokey-v2-milestone-02/INVITE_SCOPE.md) and [results](docs/security/zerokey-v2-milestone-02/INVITE_SCOPE_RESULTS.json).

- 41 HTTP requests passed including four deliberate scoped interruptions and six conflicting decisions. PostgreSQL confirmed that each losing transaction was blocked by the winner before commit. No new application fix was required.
- Checkout Prisma 7.4.2 passed on Node 24 with two isolated 92-package PostgreSQL runtime projections. Both prior 95-package lock pairs were reproduced without repeating their workflows. Sixteen unit tests, eight syntax checks and the security audit regression passed.

## M02 invite cancellation and acceptance rollback

25 December 2026 IST, modified `1a409fa`. [Procedure and findings](docs/security/zerokey-v2-milestone-02/INVITE_COMMIT.md) and [local results](docs/security/zerokey-v2-milestone-02/INVITE_COMMIT_RESULTS.json).

- Reproduced HTTP 200 for direct cancellation of an expired invite. Corrected cancellation and interrupted acceptance passed 56 HTTP checks in four configurations. The injected failures returned the expected 500 and left no partial state. All six PostgreSQL fixtures stopped.
- The two 95-package Node 24 fixtures ran identical sources on pg 8.16.3 and 8.23.1. Only the driver and root version declaration changed in the locks. Fifteen unit checks, eight syntax checks and the audit regression passed. No production upgrade or cloud testing.

## M02 invite routing and deadline checks

25 December 2026 IST, modified `c4a5055`. [Reproduction](docs/security/zerokey-v2-milestone-02/INVITE_ROUTING.md) and [evidence](docs/security/zerokey-v2-milestone-02/INVITE_ROUTING_RESULTS.json).

- Reproduced a missing notice after email lookup rotation and incorrect rejection at the expiry boundary. Passed 42 post-fix HTTP checks across the checkout on SQLite and PostgreSQL and the reduced Node 24 PostgreSQL fixture. Excluded two failing pre-fix attempts.
- The final fixture guard passed three SQLite proof checks. Seven dependency and isolation tests passed, including five invalid flag combinations. Nine syntax checks and the audit regression passed.
- Offline npm reproduced the isolated 95-package lock. Builder findings, release qualification and native sanitizer evidence remain open.

## M02 activity and notification consistency

25 December 2026 IST, modified `d58a8c7`. [Scope and reproduction](docs/security/zerokey-v2-milestone-02/FEED_CONSISTENCY.md) and [local observations](docs/security/zerokey-v2-milestone-02/FEED_CONSISTENCY_RESULTS.json).

- Two explicit event writes incorrectly acknowledged failed inserts. An old warning appeared outside the summary window and an inbox badge could disagree with its page. The corrected behavior passed three scenarios on both database engines and both generated Prisma clients, 48 final HTTP requests including expected errors.
- Separate diagnostic requests and an earlier PostgreSQL fixture failure are recorded outside that total. The load-test expectation was updated without executing the load workload.
- Two local test-only installations removed one redundant package each while preserving all remaining package entries. Six unit checks and six configuration rejections passed. Existing builder and production dependencies were left in place.

## M02 device history and reviewed package checks

24 December 2026 IST, modified `bd1dc0f`. [Scope and reproduction](docs/security/zerokey-v2-milestone-02/DEVICE_HISTORY.md) and [execution record](docs/security/zerokey-v2-milestone-02/DEVICE_HISTORY_RESULTS.json).

- A historical untrusted device incorrectly displayed as trusted after another device generated 1,000 more recent decisions. Four local configurations passed five requests each after the fix. Both disposable PostgreSQL clusters stopped.
- The previous snapshot helper accepted matching changes to build metadata. The new guards rejected those changes, a different runtime lock and a synthetic SQLite binding. Six focused unit cases passed. The retained backend and frontend installs contained 132 and 200 packages. Both the aligned preflight and retained paired package passed the new resolution checks.

## M02 session overlap and aligned PostgreSQL results

24 December 2026 IST, modified `db44dbb`. [Scenarios and reproduction](docs/security/zerokey-v2-milestone-02/SESSION_OVERLAP.md) and [observations](docs/security/zerokey-v2-milestone-02/SESSION_OVERLAP_RESULTS.json).

- Reproduced first organization access after logout, a mismatched revocation timestamp and false success after a rejected device trust write.
- Four synthetic workflows passed on SQLite and two PostgreSQL configurations, 72 requests total. A PostgreSQL lock-order refinement was followed by 16 additional requests on the two affected workflows. The activity test used in-memory doubles.
- The isolated Prisma 7.10.1 and pg 8.23.1 candidate passed installation and compatibility checks. The 132-entry graph returned zero npm matches. No application manifest or source lock changed.

## M02 session lifecycle and pg compatibility

24 December 2026 IST on modified `93f14d9`. [Reproduction](docs/security/zerokey-v2-milestone-02/SESSION_DRIVER.md) and [local results](docs/security/zerokey-v2-milestone-02/SESSION_DRIVER_RESULTS.json).

- The original handlers reported success after failed logout and device deletion writes. Rotation left linked organization state active. The revised handlers passed tests for rollback, paired revocation times, replacement-cookie access, current and foreign device protection, accurate counts and a no-op retry.
- Three scenarios passed on SQLite and on PostgreSQL 16.12 with pg 8.16.3 and 8.23.1. Each configuration made 28 requests, including expected errors. Six disposable PostgreSQL clusters stopped. No external fetch was attempted by these scenarios.
- Prisma stayed at 7.4.2. The new test-only runtime had 129 installed packages and zero npm advisory matches in the recorded lookup. The existing development findings remain open. No release, sanitizer, platform or cloud qualification is inferred.

## M02 account scheduling and dependency verification

24 December 2026 IST, modified `5c3f5f9`. [Test scope and reproduction](docs/security/zerokey-v2-milestone-02/ACCOUNT_LIFECYCLE.md) and [results](docs/security/zerokey-v2-milestone-02/ACCOUNT_LIFECYCLE_RESULTS.json).

- Reproduced duplicate schedules, incorrect revocation counts, double cancellation success, and login and recovery completing after scheduling. Post-fix checks cover one schedule and event, correct revocation records, interrupted requests, replacement preservation and transactional rollback.
- The matrix counts 23 HTTP observations for each of two database engines and two Prisma versions, 92 total. See the results for the specific package and source of each run. An earlier projected PostgreSQL timeout is recorded separately.
- The new checkout projection installed 129 packages without the CLI. The five-graph advisory lookup found zero matches on each projected runtime and the checkout frontend. The 57 checkout development IDs include the two aligned tooling findings. No supported Prisma 7 parent examined clears both.
- M02 remains **ACTIVE / HOLD**. No hosted test, native instrumented run or deployment was performed.

## M02 preferences and dependency isolation

24 December 2026 IST, modified `2d1204d`. **ACTIVE / HOLD**. [Reproduction](docs/security/zerokey-v2-milestone-02/PREFERENCES_RUNTIME.md) and [results](docs/security/zerokey-v2-milestone-02/PREFERENCES_RUNTIME_RESULTS.json).

- Reproduced two lost settings on SQLite and extra fields in a synthetic client request. Corrected partial writes and client synchronization. A delayed older refresh was also reproduced and rejected after adding the page refresh guard. The 13 preference, 17 invitation notification and nine simulated range requests passed on both SQLite and PostgreSQL using checkout Prisma 7.4.2 and isolated 7.10.1. Only completed runs contribute to 156 observations. One SQLite setup ran out of memory before a successful retry.
- Eight focused isolation tests, isolated Axios 1.23.0 client regression, Settings control assertion, TypeScript with the updated declarations, focused ESLint and 21 JavaScript syntax checks passed. The latest lookup cleared the new Axios match. The checkout retains 57 backend development matches. Both high aligned tool findings are within that set. All five historical lock pairs and two previous candidates reproduced.
- No browser, sanitizer, hosted, deployment or owner acceptance run. Existing evidence and status are preserved.

## M02 invitation and passkey workflows

23 December 2026 IST, Windows x64, modified `20fd9db`. **ACTIVE / HOLD**. [Scenarios and commands](docs/security/zerokey-v2-milestone-02/INVITE_PASSKEY.md) and [evidence](docs/security/zerokey-v2-milestone-02/INVITE_PASSKEY_RESULTS.json).

- Confirmed a stale passkey removal reported success in a controlled two-session interleaving. After the scoped delete-count check, only one request succeeded and one event was recorded.
- Across three new workflows, 44 checks each on checkout SQLite, checkout PostgreSQL and separately installed Prisma 7.10.1 PostgreSQL met the assertions. The 132 HTTP observations include expected denials. Passkey ceremonies and actual grant delivery were outside the test.
- Six offline scanner tests and three CLI checks passed. A combined lookup across four locks reported 57 distinct matches. Both aligned tool findings occur in that set. The separate 132-package runtime and frontend had zero matches at lookup time. Release gates are unchanged.

## M02 PostgreSQL API and Prisma runtime comparison

23 December 2026 IST, Windows x64, modified `c7acf97`. **ACTIVE / HOLD**. [Execution and commands](docs/security/zerokey-v2-milestone-02/POSTGRESQL_API.md) and [results](docs/security/zerokey-v2-milestone-02/POSTGRESQL_API_RESULTS.json).

- PostgreSQL 16.12 met 32 request assertions with checkout Prisma 7.4.2 and the same 32 with a separately installed 7.10.1 runtime. Each used three fresh clusters. Secret history, access boundaries, revoked sessions, concurrent revocation and offboarding retries behaved as expected. No new application bug reproduced.
- After independent fixture review, five isolation tests and three negative staging cases passed. The changed guard also passed one five-request retry workflow per engine. These are separate from the comparison. All seven PostgreSQL processes stopped successfully.
- Strict offline install and physical verification passed for 132 runtime packages. Two high development matches remain on the candidate and 57 matches remain on the checkout. No release or cloud testing ran. Retain the earlier results at their recorded scope.

## M02 API scenarios and dependency refresh

23 December 2026 IST, Windows x64, modified `8714982`. **ACTIVE / HOLD**. [Setup, commands and limitations](docs/security/zerokey-v2-milestone-02/API_SCENARIOS.md) and [observed results](docs/security/zerokey-v2-milestone-02/API_SCENARIO_RESULTS.json).

- 398 loopback requests met the assertions on disposable SQLite. The 13 tenant batches exercised 153 routes twice. Eight lifecycle fixtures added 92 requests. The prior 270-route count is unchanged. Only the last two workflows ran on the final installation.
- Earlier failures reproduced a changed revocation timestamp, repeated offboarding mutation, malformed selector widening and incorrect provider status. Focused checks passed after each repair. The organization response field list and independent approval flow passed on the final development installation.
- Strict installation checks passed for 533 frontend, 218 backend and 129 separate backend runtime packages. Two offline CycloneDX lock inventories recorded. Latest bulk lookup matched zero frontend IDs, 57 backend development IDs and zero installed backend runtime IDs. The older aligned candidate has separate results.
- Five historical lock variants verified. The current identity passed and an incorrect historical identity failed. TypeScript, dashboard ESLint and focused backend undefined and unused name checks passed. Synthetic CSS and Vite checks passed with a disk-backed entry after virtual input resolution failed.
- Additional local cleanup checks after the API batches passed 18 synthetic verifier comparisons, ordered and short-circuited organization steps, and mocked activity logging failure and redaction checks. The 87-file backend application scan left one intentional connection-string exclusion. These observations are separate from the HTTP totals.
- New PostgreSQL behavior, full frontend build, browser interaction, hosted tests, native sanitizers and deployment acceptance were not executed in this batch. Prior records remain independent.

## M02 local website and packaged PostgreSQL HTTP checks

23 December 2026 IST · Windows x64 · modified source on `6c07445` · **ACTIVE / HOLD**. [Commands and limits](docs/security/zerokey-v2-milestone-02/LOCAL_PACKAGE.md) · [Receipt pairs](docs/security/zerokey-v2-milestone-02/LOCAL_PACKAGE_RESULTS.json)

- 15 distinct synthetic tests passed across installed package checks, header generation, staging and launcher evidence. Projected dependency trees verified 132 backend and 200 frontend installs. Node 24.23.0 completed separate TypeScript checks. Vite 7.3.8 produced Rust candidate and ESM rollback. The 512 MiB candidate attempt exhausted its heap. The 832 MiB completion log and checked artifacts survive, with original candidate exit code unavailable. Rollback exited 0.
- Fixed local path disclosure in the public header manifest. Both builds passed security headers, routing, bundle scans and their compiled selection checks. The candidate also passed the Node worker checks. Recovered from an initial missing frontend parent during staging using a new scratch directory.
- The new PostgreSQL package has 4,675 files. Static frontend outputs, external preview tooling and a separate backend dependency tree. Both selections passed local HTTP. Identical measurement digests in the first pair prompted a new served-entry check. Fresh runs each passed five pages, 11 module hashes, 404, six protected 401 responses and CSP headers. Different served HTML hashes match the verified inventory. Final schema and lock checks passed offline on the saved data.
- No new browser, conformance, cloud, native sanitizer, deployment or private owner results. Previous receipts and release inputs are preserved. Independent assurance and the two high build-tool advisories remain open.

## M02 aligned dependencies and additional local checks

23 December 2026 IST · Local Windows work based on `09027d9` · **ACTIVE / HOLD**. [Detailed evidence and commands](docs/security/zerokey-v2-milestone-02/ALIGNED_QUALIFICATION.md) · [Inventory and per-ID reconciliation](docs/security/zerokey-v2-milestone-02/ALIGNED_RESULTS.json)

- Node 22.18.0 and npm 10.9.3. Strict peer resolution passed after correcting the React type pair. Both installed tool graphs and separate runtime graphs passed lockfile policy. Four CycloneDX 1.5 SBOMs produced. The original development candidate and release inputs are preserved.
- Two normal development-omitting installs included 130 backend and two frontend optional peer entries. Separate projected installs passed physical exclusion, required package checks and dependency listing with 132 and 200 packages. The fresh 740-name range lookup matched two backend build IDs and zero runtime IDs. No promotion.
- Prisma 7.10.1 generated SQLite and PostgreSQL clients with the exact aligned locks. An empty SQL response was treated as a failed comparison. Explicit local datasource configuration produced matching SQL hashes against 7.4.2. Both disposable database readback, write and forced transaction rollback checks passed. No owner data or existing database used.
- In-memory Vite 7.3.8 build passed after correcting the virtual input path. TypeScript ESLint and library checks passed. Node watch restarted an isolated synthetic script. No frontend server or full website build.
- `node backend/scripts/run-disposable-sqlite.js api-m02-roles` passed 15 HTTP checks and six expected events on the checkout graph. Node 24.23.0 ran `frontend/scripts/verify-m02-historical-edge.mjs`. Both groups passed. No full conformance or route replay.
- No hosted workload, sanitizer, release deployment, device or private acceptance run. Independent review pending. Separate ECC workflows unavailable. Earlier results below remain historical.

## M02 focused local continuation

23 December 2026 · Windows x64 · base `453bd86` · **M01 VERIFIED AND CLOSED · M02 ACTIVE / HOLD**. Cloud testing paused. No M03 implementation. [Detailed record, commands and limitations](docs/security/zerokey-v2-milestone-02/LOCAL_QUALIFICATION.md)

| Scope | Observed result |
| --- | --- |
| Preservation | The reviewed 14-file patch was captured separately. The previous 85-route union was reconciled with eight additional retained public observations. The previous receipts remain unchanged. |
| Local API | Node 22.18.0, `node backend/scripts/run-disposable-sqlite.js api-m02 <case IDs>`, 21 serial batches with at most 12 cases. 177 distinct new cases, 102 individually successful observations from mixed batches and 75 from clean batches. Earlier failures and focused follow-ups retained. [185 route results](docs/security/zerokey-v2-milestone-02/FOCUSED_API_RESULTS.csv). All 270 routes remain partial. |
| Admin application fixes | Missing lookup returned a synthesized case. Four missing-incident paths now returned 404. A seeded case was found only for its own tenant. Three export paths now use 503 for unavailable signing. All four export checks required refusal without a signer, then a verified signed 200 with an ephemeral signer. |
| Compatibility | Node 24.23.0 historical script and Rust 1.94.1 integration tests (3/3) passed shared examples and archive byte checks. Three Node archive groups passed including strengthened full-record, normalization, UTF-8 and generation assertions. Synthetic fixtures only. |
| UniFFI | 127 checksums, 124 Windows nodes, locked all-features debug build with one job and generated Kotlin/Swift sources passed. Generator invocation required the crate directory. [Versions, hashes and limitations](docs/security/zerokey-v2-milestone-02/UNIFFI_REVIEW.md) |
| Dependency review | Compared all 80 development matches across 78 advisory IDs. In a separate candidate 21 IDs are outside their recorded ranges, 57 remain. Script-free strict installs with npm 10.9.3 verified 243 and 532 development-inclusive packages. Actual development-omitting installs counted 129 and 200 packages with no development entries. Both synthetic tool checks passed. [ID ledger](docs/security/zerokey-v2-milestone-02/DEPENDENCY_REVIEW.csv) |

Node 24.23.0 parsed all 15 changed JavaScript sources. Python syntax, Rust test formatting and Git Bash syntax passed. Initial Gitleaks output flagged 15 adjacent step-up action names and receipt digests in the CSV. Moving the digest column preserved all 185 records and each verified source hash. No scanner configuration or exception was added.

The local review compared the 177 scenarios against the CSV and inspected historical fixtures. This does not fulfill independent assurance. Separate ECC review workflows were unavailable. No release promotion, new cloud, PostgreSQL, Redis, device, browser lifecycle, sanitizer, private owner or production execution. Earlier result counts below remain tied to their original checkpoints.

## M02 receipt validation and milestone review

23 December 2026 · Local changes based on `453bd86` · **ACTIVE / HOLD**. Cloud testing paused. This is a qualification evidence issue affecting sections 24, 26, 41, 42 and 46. A completion flag or wave list could pass without the underlying workload. There is no finding of changed production behavior.

The shared fixture contract now checks the requested duration, response and worker accounting, actual samples, the memory boundaries and both performance repeats. The HTTP workload excludes the final database query from elapsed time. The browser fixture records the engine and release inventory. The launcher links the exact workload file to the source revision, modified state, inventory and candidate or rollback. The Linux wrapper verifies the receipt through [verify-m02-receipt.mjs](scripts/cloud/verify-m02-receipt.mjs). Patched results retain diagnostic value and cannot qualify a clean revision.

| New local evidence | Outcome |
| --- | --- |
| Windows, Node 24.24.0, first six synthetic cases in `scripts/cloud/verify-m02-receipt.test.mjs` | 6 passed at the initial edit. Covered HTTP outcome and duration mismatches, capacity accounting, browser measurements, source and receipt mismatches, release and browser identity, and functional checks. |
| Windows, repository Node 24.23.0, `node --test --test-name-pattern="^strict qualification" scripts/cloud/verify-m02-receipt.test.mjs` | 3 new cases passed after follow-up review. Covered patched sources, canonical names, smoke CSP, unavailable worker telemetry, duplicate cycles and missing repeat measurements. Earlier cases were not repeated. |
| Final syntax checks on this edit | Node 24.23.0 parsed the seven changed or new JS files. Git Bash syntax check passed for `scripts/cloud/run-m02.sh`. |
| Existing evidence reconciliation | Read eight saved disposable API reports under the full checkout's `runtime/m02-deep` and `runtime/m02-deep-completion`. The union of their evidence keys matched 85 distinct method and route pairs in `runtime/m02-deep/api-coverage.csv`. All 270 ledger rows are partial. No handler was re-executed. |

The review compared the receipt producers with the new checks. Independent release review is outstanding. No new cloud, PostgreSQL, Redis, browser, conformance, platform, sanitizer, production or owner checks ran. A synthetic receipt test does not qualify a workload. See the [gate reconciliation](docs/security/zerokey-v2-milestone-02/MILESTONE_REVIEW.md).

## M02 native parser workspace · ACTIVE / HOLD

The release gate lacked a tracked native harness. Reviewed the three entry points, shared checks, generator, seed bytes, manifest, tooling and lock in [crypto/fuzz](crypto/fuzz/README.md). Added binary checkout rules, stricter inventory checks and fixed replay. No production manifest or lock changed.

Windows x86-64, rustc 1.94.1 and Python 3.12.10 passed generator verification (8 recovery, 7 readback and 13 organization fixtures, 6,064 bytes), formatting, offline locked library check, Clippy with warnings denied and all three fixed replay tests. All ten cached registry archives matched the test lock checksums. Locked default and feature trees confirmed isolation. All four production locks exclude the test package and libfuzzer-sys.

No repeat conformance run. No Linux, nightly, cargo-fuzz binary or sanitizer execution evidence. The separate ECC review workflows were unavailable locally. The next gate requires instrumented Linux receipts.

## Milestone 02 Codespaces clean-checkout repair

The published qualification baseline reproduced three missing Studio peers in the strict backend lock-only SBOM. After the fix, strict offline npm CI dry runs resolved 244 backend and 579 frontend components. Both full lock-only CycloneDX SBOMs and both repository lockfile checks passed. The production-only backend SBOM excludes Prisma Studio and the five new development entries. Historical lockfile reconstruction and the new cloud digest check passed for all five variants.

Both pinned Prisma 7.4.2 clients regenerated without a database URL and loaded all 46 canonical models. Comparing fresh SQLite output with the previously tracked files identified exactly six stale paths. Git ignored the new outputs. The disposable SQLite MFA fixture and the existing secret guard canaries passed.

The four host header configs passed the parity check. Controlled copies with an obsolete Trusted Types directive or cross-origin API policy were rejected on each host. The clean source snapshot built the Rust/WASM candidate and ESM rollback under Node 24.23.0 with the existing installed toolchain. Routing, bundle secret scanning and packaged readback checks passed. The full local npm install remains unverified because tarballs were unavailable offline and registry DNS failed. [File inventory, lineage and cloud rerun](docs/security/zerokey-v2-milestone-02/CODESPACES_CLEAN_CHECKOUT.md)

## Milestone 02 Git secret remediation · 2026-12-07

Gitleaks 8.30.1 retained the default checks. With the additional ZeroKey rule it reported four heuristics and seven genuine occurrences on the shared baseline, 12 heuristics and zero legacy weak-family hits in the selected 1,372-file source snapshot, and zero findings on the empty index. The historical replay independently counted one literal across the seven locations with no exact current source copy. All scanner output retained only redacted values or location metadata.

The existing secret-prevention fixture initially returned exit 2 because its bundle canary invoked the owner checkout's scanner. It now invokes the scanner only from a disposable checkout. The staged-blob, bundle, source-map and output-redaction canaries passed. The redacted credential comparison also passed its synthetic configuration, alias and historical-evidence cases. The exact-value guard on the actual checkout still requires access to protected runtime configuration.

The signed-in GitHub browser verified 120 included core-hours, 15 GB-month storage, no December Codespaces usage reported, and a zero-dollar Codespaces budget with Usage blocked. The private repository still lists only `main`. No candidate commit or cloud run was created. [Detailed reconciliation](docs/security/zerokey-v2-milestone-02/GIT_SECRET_REMEDIATION.md)

## Milestone 02 secure synchronization and cloud preparation · 2026-12-07

Milestone 02 remains **ACTIVE / HOLD**. Production readiness remains **HOLD**.

### Synchronization evidence

GitHub verified the owner account, the existing repository's private visibility and push permission. Local `main`, cached `origin/main` and the live remote `main` all reported `32210c83c1984d0e8f7368180bde81f1217827f1`. The requested `m02/cloud-qualification` ref was absent and the local Git index was empty. The repository API returned no active push webhooks and no deployment record in the requested page. The existing repository workflow push filters reviewed here select `main`. [Private repository](https://github.com/shahchirag0721/ZeroKey)

The configured Gitleaks pre-push scan returned exit 1 with four redacted history locations in the shared baseline commit. A separate historical exact-value audit records an exposed legacy credential. The active history gate prevented synchronization. The working source preflight recorded 12 heuristic findings across 1,361 inspected entries. A 15-file cloud addition scan passed. The private environment-file permission boundary blocked a fresh exact-value comparison against configured credentials. Git refs, the index and remote history were left intact. [History locations](runtime/m02-cloud-preflight/history-redacted-index.json) · [Selected source locations](runtime/m02-cloud-preflight/source-redacted-index.json) · [Previous audit](docs/security/secret-remediation-2026-11-29/GIT_SECRET_SCAN_REPORT.md)

### Local cloud qualification work

- Added the non-root Linux dev container, checked Node 24 and 22 release checksum inputs, and added a manual Actions workflow with read-only access, pinned actions and bounded artifact retention. GitHub verified availability of the `standardLinux32gb` Codespace with four cores and 16 GB RAM. Both the billing summary and detailed usage endpoints returned HTTP 404 to authenticated requests, leaving remaining included usage and paid-overage controls unverified. Cloud compute usage for this run was zero. [Cloud setup and commands](docs/security/zerokey-v2-milestone-02/CLOUD_QUALIFICATION.md)
- Added a cgroup-aware Linux memory measurement to both browser entry points and preserved the Windows memory path. Three Linux/Windows memory contract cases and three Chromium fixture regression cases passed. Bash, Node, workflow and devcontainer syntax checks passed. Linux runtime execution remains pending.
- Prepared isolated Linux PostgreSQL, browser lifecycle, Recovery Kit and backup commands and the modern Redis TLS/ACL fixture. Chromium explicitly keeps its sandbox in Playwright. Recovery Kit wrong-file verification now uses an unrelated synthetic kit generated through the real signup UI. The cloud runner validates inventory and workflow receipt fields. Exact Windows acceptance still requires the retained Windows packages. [Release manifest and lock variants](docs/security/zerokey-v2-milestone-02/cloud-release-lineage.md)
- Verified all four archived dependency input variants through the lockfile materializer. The six release tracks retain distinct package or frontend identities. Focused handler evidence remains 85 of 270, and all route rows remain partial. The second candidate scan remains 80 development matches and 78 unique advisories. [API matrix](runtime/m02-deep/api-coverage.csv) · [Dependency evidence](runtime/m02-deep-completion/npm/second-candidate-advisories-verified.json)

The next Git action is an independent review of the retained credential exposure and the four current hook findings, then a scan of the exact reviewed snapshot before retrying the branch push. The next cloud action is to confirm remaining included usage and spending controls, then build the dev container and start the serial disposable Linux batches. The new manual workflow also requires a reviewed default-branch enablement. Browser runs, measured cloud performance, Redis TLS and ACL execution, UniFFI and native fuzzing remain open. [Cloud procedure](docs/security/zerokey-v2-milestone-02/CLOUD_QUALIFICATION.md) · [Operational acceptance](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md)

## Milestone 02 handler continuation and release qualification · 2026-12-06

Milestone 02 is **ACTIVE / HOLD**. Production readiness is **HOLD**.

### API handler evidence

| Fixture | Observed routes | Verified behavior |
| --- | ---: | --- |
| Authentication and sessions | 15 | Two-account KDF and prelogin response checks, MFA challenge binding and consumption, single-winner MFA verification, recovery-code use, CSRF rotation, session rotation/logout and disabled passkey handlers. [Receipt](runtime/m02-deep-completion/api-auth-lifecycle.json) |
| Recovery and deletion | 7 | Registration, confirmation validation, session retirement after scheduling, cancellation, pending-deletion recovery rejection and authenticated decryption after two resets. [Receipt](runtime/m02-deep-completion/api-recovery.json) |
| Organization and Admin | 22 | Nine newly observed handlers in the existing tenant fixture. Scope checks included group and invitation data, invitation cancellation, vault governance, device sessions, and privileged or delegated Admin reads. [Receipt](runtime/m02-deep-completion/api-tenant.json) |
| Personal account services | 18 | Notification filters, single-effect concurrent bulk read, profile and preferences isolation, scoped and redacted activity, and all five device handlers using browser-format Web Crypto signatures. [Receipt](runtime/m02-deep-completion/api-account-services.json) |
| Sharing | 5 | Public metadata and challenge issuance, one allowed open under concurrent requests, scoped owner list, unchanged target row after denied foreign revocation, and public status after authorized revocation. [Receipt](runtime/m02-deep-completion/api-share.json) |

Focused evidence now covers **85 routes**, up from 31. The 54 additions comprise 20 Authentication, eight Preferences, six Organization, five Devices, five Sharing, four Activity, three Admin and three Notifications routes. The 270 rows remain **partially verified**, with zero full passes. There are 185 routes awaiting focused coverage, and the tested routes still have applicable dimensions to close. [Current API matrix](runtime/m02-deep/api-coverage.csv)

### Restored vault item in the website runner

The patched candidate browser track now requires a current and a historical item to pass Trash, restore, direct response-envelope comparison, visible plaintext readback and fresh MFA sign-in decryption. The runner compares the real response with the disposable database row while the browser opens the item with its own crypto. The JavaScript and PowerShell syntax checks passed, and the historical fixture's crypto modules loaded and round-tripped under Node 24. Browser execution remains pending at the existing 2,151 MiB combined startup guard. [Browser fixture](backend/tests/postgresql-browser-lifecycle.mjs) · [Exact release runner](scripts/run-m02-browser-qualification.ps1)

### Locked Rust graphs

Shared Core and Platform resolved offline for the WASM and Windows x86-64 targets. All seven previously unavailable native archives were retrieved from the official archive endpoint and SHA-256 checked against the native lockfile. Fresh Windows resolution returned 35 nodes with default features and 63 with Organization enabled. The latter includes `curve25519-dalek` 4.1.3 with `digest` and `zeroize`. The previously recorded stable compiler and feature flags exclude the advisory’s nightly AVX-512 backend for that Windows build. UniFFI all-features resolution remains blocked on public sparse-index transport, most recently for `windows-sys`. The published Askama derive 0.16.1 still lists `basic-toml` as an optional dependency used by the current generator configuration. Generator changes require regenerated Kotlin and Swift binding qualification. [WASM graph](runtime/m02-deep-completion/rust/shared-core-platform-wasm.json) · [Windows core graph](runtime/m02-deep-completion/rust/shared-core-platform-windows.json) · [Native graph](runtime/m02-deep-completion/rust/native-windows.json) · [Default native graph](runtime/m02-deep-completion/rust/native-windows-default.json) · [Archive receipt](runtime/m02-deep-completion/rust/native-retry.json) · [UniFFI transport](runtime/m02-deep-completion/rust/uniffi-windows-online.log) · [Curve advisory](https://rustsec.org/advisories/RUSTSEC-2026-0620.html) · [Askama derive 0.16.1](https://docs.rs/crate/askama_derive/0.16.1)

### Further npm remediation

The exact parent and declared range are recorded for all 89 baseline matches. Prisma's dev server imports the installed Hono library and Node adapter, and its current parent pins both affected versions. Stable Prisma 7.10.1 selects `@prisma/dev` 0.24.17, whose published manifest drops both direct Hono dependencies and uses `find-my-way`. That candidate needs aligned Prisma client and adapter versions, a fresh transitive advisory scan, and schema, migration and generated-client checks. Advisory-specific execution tracing remains open. [Exact parent evidence](runtime/m02-deep-completion/npm/exact-advisory-parents.json) · [Stable Prisma manifest](runtime/m02-deep-completion/npm/prisma-stable-parent.json) · [Prisma dev manifest](runtime/m02-deep-completion/npm/prisma-dev-stable-parent.json)

Six compatible patches were installed only in the separate candidate and verified against their lock entries and published archive hashes. All six package smoke checks passed. A fresh full registry lookup over 729 public package names returned **15 frontend** and **65 backend** matches, covering **78 unique advisory IDs**. Nine previous matches cleared. All remaining matches are development-classified, with zero critical matches. [Installed verification](runtime/m02-deep-completion/npm/installed-second-patch.json) · [Package tests](runtime/m02-deep-completion/npm/npm-package-smoke.log) · [Current candidate advisory results](runtime/m02-deep-completion/npm/second-candidate-advisories-verified.json)

The type check first found a generated declaration missing from the isolated source copy. The check and Vite build passed after adding the checked-in declaration. The compiled readback worker passed its isolated HTTP checks. The exact staged package verified **44,075 files** and its Node 24 executable. Comparison with the 44,074-file package found 70 changed paths, all in the six reviewed dependency locations and two isolated lockfiles. The HTML entry, Recovery Kit reader, readback WASM and rollback entry hashes matched the first patched candidate. [Build evidence](runtime/m02-deep-completion/npm/compiled-artifact-evidence.json) · [Package lineage and hashes](runtime/m02-deep-completion/npm/second-candidate-provenance.json) · [File verification](runtime/m02-deep-completion/npm/stage-verify.log)

The exact 44,075-file candidate passed the packaged HTTP smoke on Node 24 against a new disposable PostgreSQL database. The test verified five pages, 16 served module hashes, six protected routes, the readback document policy and the missing-asset 404. The prior candidate and rollback packages remain available for their own qualification tracks. [Disposable PostgreSQL HTTP receipt](runtime/m02-deep-completion/second-candidate-postgresql-http/packaged-http-smoke.json)

| SBOM | SHA-256 |
| --- | --- |
| [Frontend CycloneDX](runtime/m02-deep-completion/npm/frontend.second.cdx.json) | `c91d5fe9e11c04b63bfb5e7ff4af064fa8fd3228f3aed877d0f7a36786630ab4` |
| [Backend CycloneDX](runtime/m02-deep-completion/npm/backend.second.cdx.json) | `0c44201c177bc8fe6760a3d0a8bd2c1e6441f77e3e91741cbc03f8475041c45e` |

### Remaining qualification

| Gate | Status and next action |
| --- | --- |
| Complete route verification | Maintainers still need focused checks for 185 routes and per-route coverage of the remaining applicable security dimensions. The ledger keeps every route partial. |
| Remaining npm advisories | Build maintainers can validate the graph-changing upgrades in separate installs, starting with the Prisma dependency group and its schema generation, migrations and SQLite/PostgreSQL regression tests. |
| Exact release tracks and website performance | This round opened with 571 MiB available and ended the packaged HTTP fixture with 543 MiB available. The combined guard requires 2,151 MiB before launch, 700 MiB during execution and 828 MiB for concurrent dispatch. The authorized staging operator can run the five requested tracks and the separately pinned second patched candidate serially, then collect full browser measurements, stability and restart evidence. [Exact commands](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md#exact-release-track-lifecycles) |
| Modern Redis | Docker's Linux engine pipe is absent and the managed shell cannot access WSL. An infrastructure operator needs a separate supported TLS-capable Redis with an isolated CA, named users and a disposable namespace. Existing windows service evidence is for Redis 3.0.504. |
| Native fuzzing | The host has stable Windows Rust. Qualification requires an isolated Linux x86-64 host with nightly Rust, `cargo-fuzz`, and LLVM sanitizer support. Run the bounded structured corpus there and retain native coverage and sanitizer receipts. [Rust Fuzz Book](https://rust-fuzz.github.io/book/cargo-fuzz/setup.html) |
| Platform and owner acceptance | Independent reviewer approval, approved release signing and offline reader trust, Safari and physical mobile evidence, required native target receipts, protected owner backup and independent restoration, an activation/rollback window, and private owner acceptance remain open. [Operational acceptance](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md) |

## Milestone 02 handler security and patched candidate · 2026-12-06

Milestone 02 is **ACTIVE / HOLD**. Production readiness is **HOLD**.

### Handler authorization and cryptographic behavior

The 270-route matrix carries forward admission checks and includes 31 distinct route observations from the disposable Personal Vault, Organization/Admin and Emergency Access fixtures. This round added handler evidence for 25 routes. These include all 11 Personal Vault routes, four Organization vault/item reads, three Admin reads and seven Emergency Access routes. The matrix records 270 partially verified routes and zero routes fully verified across all applicable dimensions. [Updated route matrix](runtime/m02-deep/api-coverage.csv)

- Personal Vault creation, reads, edits, import/export authorization, trash, restore, purge, bulk operations and maintenance passed through the HTTP handlers. Cross-account calls and denied writes with synthetic sessions and applicable step-up grants left target rows, item-key envelopes and account vault counts unchanged. Mixed bulk IDs affected only the actor's items. The owner unwrapped a stored historical item key and authenticated the field. A separate account root and a modified tag failed authentication. [Disposable Vault receipt](runtime/m02-deep/api-personal-vault.json)
- An actual restore response omitted the item-key envelope because the transactional Prisma update did not include the relation. The stored envelope persisted in the database. The route now selects it and returns the wrapped key, nonce and encryption version required by the client. The isolated regression failed on the old response and passed with the correction. [Relevant handler](backend/routes/vault.js) · [Regression](backend/tests/api-personal-vault-runtime-check.js)
- The expanded Organization fixture verified readable ciphertext and item history for a specifically granted member, rejected the hidden vault and foreign tenant, and denied item access after permission withdrawal. It exercised privileged vault permission inspection, Admin organization listing and metadata redaction, and owner, ordinary-member and cross-tenant treatment in the incident and policy handlers. [Tenant receipt](runtime/m02-deep/api-tenant.json)
- Emergency Access now has explicit regression coverage for a single owner revocation and audit event under concurrent owner requests, unchanged records after forbidden mutations and rejection of future package retrieval after revocation. The same fixture verifies approval and wait-window enforcement and the ciphertext-only response. The fixture binds to loopback and bounds individual HTTP requests. The local SQLite binary requires Node 22, so this fixture ran there. The exact packaged PostgreSQL smoke ran on Node 24. [Emergency Access receipt](runtime/m02-deep/api-emergency.json)

### Installed dependency remediation

The isolated candidate installed patches at ten frontend and two backend paths. Both trees resolved and executed `cross-spawn` 7.1.1. The tarball integrity and exact installed package versions were verified. Changes selected versions compatible with the actual parent constraints and preserved the dependency graph. The active workspace lockfiles carry the same verified changes. The previous installed workspace trees and release packages retain their existing pinned packages. [Installed verification](runtime/m02-deep/installed-dependency-verification.json) · [Paths and parent ranges](runtime/m02-deep/isolated-dependency-patches.json)

| Project | Previous matches | Patched lock matches | Runtime-classified matches | Critical matches | CycloneDX SBOM SHA-256 |
| --- | ---: | ---: | ---: | ---: | --- |
| Frontend | 50 | 23 | 0 | 0 | `976cea7730549b1984deb4f831666cc1724d154730e3d8e3a9512cc85e76cae9` |
| Backend | 68 | 66 | 0 | 0 | `aa4c723cd285ea63afe8f1d288d7899a0c3d37884da8067b50a048ee158a3b16` |

The 89 development advisory/version matches represent 87 unique advisory IDs. The disposition retains the package, exact affected paths, root dependency classification, upstream link, version ranges and patch candidates examined. Function-level reachability and graph-changing updates remain open. [Patched advisory results](runtime/m02-deep/npm-advisories-patched.json) · [Disposition](runtime/m02-deep/npm-advisory-disposition.json) · [Frontend SBOM](runtime/m02-deep/frontend.cdx.json) · [Backend SBOM](runtime/m02-deep/backend.cdx.json)

### Built website and native evidence

The isolated Node 24 TypeScript check and Vite build passed with the patched dependencies. The first compile hit its 448 MiB heap cap. The retry passed with a larger heap and improved host headroom. The exact output passed the compiled route and worker check through isolated HTTP, including modified bytes, media type and verifier retirement. Both staged bundle scans passed. The package at `runtime/m02-deep-patched-6dec` verified all **44,074 files** against inventory `b720a3a2bbccddfd0e82ae9851095296e34c1ecdeaede94b466426ff708a513f`. All changed installed dependency files were within the reviewed package paths. The backend in this package contains the verified restore fix. [Build log](runtime/m02-deep/website-build-retry.log) · [Compiled readback receipt](runtime/m02-deep/patched-readback.json) · [Package provenance](runtime/m02-deep/candidate-provenance.json) · [Inventory verification](runtime/m02-deep/stage-verify.log)

The compiled candidate's WASM artifact passed the application recovery fixture through an isolated Node worker with Web Crypto and Noble. The tested authenticated paths included same-root decryption, an interrupted response, rollback selection, a failed AEAD tag and an operation retired during verification. This fixture used a synthetic Argon2id profile. The isolated patched source also preserved fields for all five vault item types in historical and current encrypted backups. Product-profile and browser timing gates remain open. [Authenticated worker result](runtime/m02-deep/authenticated-recovery-worker.json) · [Backup compatibility receipt](runtime/m02-deep/encrypted-backup-check.txt)

The exact patched package passed its HTTP smoke test on the staged Node 24 runtime and a freshly initialized disposable PostgreSQL cluster. The receipt covers five served pages, 16 exact module hashes, a missing-asset 404, six protected routes and the expected document CSP. This run exercised HTTP serving and access admission. Browser workflows still require separate receipts. [Packaged HTTP receipt](runtime/m02-deep-patched-http-a4bdaa5daffb4ffe811b977cde95677c/packaged-http-smoke.json)

| Built file | SHA-256 |
| --- | --- |
| HTML entry | `9d8e0b85b5b0068d69288fc88fd7f62c4b895d890f22c543203ec6bd536314a7` |
| Offline Recovery Kit reader | `348ada75685aa3da98cf61306508f397d918a2699177f429f04512e7b71b3eeb` |
| Personal Vault readback WASM | `749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1` |

Official crates.io archives for the locked `aes-gcm` 0.11.1 and `argon2-verus` 0.1.0 passed checksum verification. Previous Windows native and UniFFI builds record stable Rust 1.94.1, x86-64 MSVC, `curve25519-dalek` features `digest` and `zeroize`, and empty custom rustflags for the relevant artifacts. The `ed25519-dalek` signature verifier and `x25519-dalek` key agreement both depend on the curve crate. The recorded configuration excludes the affected nightly AVX-512 path for version 4.1.3. Other release targets require their own provenance. `basic-toml` is a dependency of the Askama derive generator in the UniFFI graph. Its maintenance notice calls for a maintained upstream generator path and binding output qualification. [Crate checksums](runtime/m02-deep/rust-crate-downloads.json) · [Windows build fingerprints](runtime/m02-deep/rust-build-fingerprints.json) · [Curve advisory](https://rustsec.org/advisories/RUSTSEC-2026-0620.html) · [Maintenance notice](https://rustsec.org/advisories/RUSTSEC-2026-0374.html)

### Open qualification and ownership

| Gate | Evidence and blocker | Owner and next executable action |
| --- | --- | --- |
| Complete handler security | All 270 routes carry admission evidence and 31 routes carry focused handler fixture evidence. Applicable successful calls, delegation, input/response schemas, races, transactions and revocation still need route-specific evidence. | API maintainers can extend the disposable route fixtures and merge successful receipts through the inventory script. |
| Remaining npm advisories | Exact candidate inventory still has 89 development matches and zero runtime-classified matches. Remaining patches and source reachability differ by package and install path. | Build maintainers can review the documented parent constraints and test compatible upgrades in a separate candidate. |
| Fresh locked Rust dependency graphs | The authorized crates.io downloads verified both originally missing archive digests. Seven other exact archives timed out on the bounded HTTPS retry. Offline native resolution stopped at `curve25519-dalek` 4.1.3. The UniFFI graph still needs fresh resolution. Archived Windows artifact fingerprints cover the actual prior builds. [Archive recovery receipt](runtime/m02-deep/native-cargo-cache-repair.json) · [HTTPS retry](runtime/m02-deep/native-cargo-transport-retry.json) · [Offline metadata output](runtime/m02-deep/cargo-native-offline.log) | Crypto maintainers can seed the exact remaining crates from crates.io or an approved cache, validate them against the lockfiles and rerun locked native and UniFFI metadata on the staging host. |
| Native Rust fuzzing | Current host has stable Rust and MSVC. Nightly Rust and `cargo-fuzz` are unavailable. Prior V8 guidance applies to the JavaScript host boundary. | Crypto maintainers can provision an isolated x86-64 Linux host with nightly Rust, `cargo-fuzz` and LLVM sanitizer support, then collect native coverage and sanitizer receipts for the bounded corpus. [Rust Fuzz Book](https://rust-fuzz.github.io/book/cargo-fuzz/setup.html) |
| Redis TLS and named ACLs | The available Windows Redis remains 3.0.504. The existing Docker setup has an owner Redis startup dependency. | Infrastructure owner can provide a separate Redis 6+ TLS-capable disposable instance and run certificate, ACL, namespace, expiry, eviction, reconnection and outage checks. |
| Exact browser/PostgreSQL and capacity | Standalone Edge passed in the earlier runner round. Chrome navigated and crossed the 700 MiB runtime floor in that round. This round's observed available RAM stayed below the 2,151 MiB combined startup requirement. | Staging host operator can run the four exact tracks and `& scripts/run-m02-browser-qualification.ps1 -Track patched-candidate` serially while honoring the 700 MiB runtime and 828 MiB concurrency guards. The new track's syntax and pinned inventory hash were verified. Collect matched workload and sustained capacity evidence on the same host. |
| Platform and operational acceptance | Physical Safari/Android/iOS, native SDK targets, independent security review, approved signing and offline reader trust remain open. | Project owner can arrange device and native host access, independent review and signing, then approve protected backup and restoration, activation and rollback before private acceptance. [Operational procedure](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md) |

## Milestone 02 remaining qualification · 2026-12-06

Milestone 02 remains **ACTIVE / HOLD** and production readiness remains **HOLD**. The corrected Edge probe completed standalone navigation. All 270 routes now have scoped runtime observations. Both development lockfiles pin a verified `cross-spawn` release that clears the Windows advisories. Browser application lifecycle, complete handler security coverage and operational acceptance remain open.

### Browser lifecycle correction

The old runner waited only for the launcher, so an exit code of 0 could tear down the fixture HTTP server while the actual Edge process was starting. The startup probe and PostgreSQL Chromium harness now attach through the isolated profile's loopback DevTools endpoint. The probe waits for both a document request and the expected in-page marker. The runner closes the attached browser and sweeps Windows processes matching the exact disposable profile. Readiness, navigation, cancellation and cleanup have bounded lifetimes. The browser sandbox stays enabled.

| Check | Result | Evidence |
| --- | --- | --- |
| Browser lifecycle regression tests | 3 passing test groups | Early normal launcher exit, eventual connection, transient file lock, real HTTP fixture availability, document marker, explicit navigation failure, timeout, cancellation and teardown. |
| Real Edge | Passed | One document request and matching marker. Launcher exited 0. Minimum 701 MiB against a 700 MiB floor. Verified profile sweep. Elapsed 7.924 s including teardown. [Receipt](runtime/shared-rust-core-foundation/browser-startup/attempts/edge-cCYfjq/startup.json) |
| Chrome first attempt | Test tooling failure | Windows briefly locked `DevToolsActivePort` and the fixture treated `EBUSY` as terminal. Added a bounded retry and regression assertion. [Before receipt](runtime/shared-rust-core-foundation/browser-startup/attempts/chrome-baTpuR/startup.json) |
| Chrome after the fix | Navigation verified, run blocked | One document request and matching marker. Available memory reached 599 MiB and the memory guard stopped the run. Exact-profile cleanup succeeded. An earlier restricted Crashpad failure belongs to a separate run. [After receipt](runtime/shared-rust-core-foundation/browser-startup/attempts/chrome-MOoomQ/startup.json) |

The four exact website Rust, website ESM, Noble candidate and Noble rollback tracks still have zero passing lifecycle receipts. The latest full-track preflights are retained below. Available memory in this round stayed below the 2,151 MiB combined launch threshold. Repeated combined preflights were deferred. The 700 MiB runtime and 828 MiB concurrency guards remain in force. Matched browser workload timing, memory soak and PostgreSQL/Redis capacity remain open. Standalone startup timing does not measure those workloads.

### API coverage and the 16 previously unmatched routes

The matrix covers all 270 routes across 13 mounts, each marked **partially verified**. This round added one fresh public-route fixture with 18 observations and extended session-bound CSRF rejection checks to all 160 protected writes. Expired, revoked and unknown sessions were rejected even with matching CSRF headers and cookies. The denied-request snapshot remained unchanged. The earlier six role, account or tenant scenarios are mapped separately in the matrix. Comprehensive authorized success, role and ownership checks, schemas, redaction, throttling, conflicts, concurrency and transactional behavior remain open wherever the row lacks supporting evidence. [Route-by-route matrix](runtime/m02-remaining/api-coverage.csv) · [Public results](runtime/m02-remaining/api-public.json) · [Protected admission results](runtime/m02-remaining/api-policy.json)

| Previously unmatched route | Observed result |
| --- | --- |
| `POST /api/auth/account-deletion/cancel` | 400 for missing recovery input |
| `POST /api/auth/argon2/calibrate` | 200, mobile profile returned with upper benchmark clamp |
| `POST /api/auth/login` | 400 for missing credentials |
| `POST /api/auth/login/2fa-verify` | 400 for missing challenge |
| `POST /api/auth/passkeys/login/options` | 503 with the explicit disabled-ceremony code |
| `POST /api/auth/passkeys/login/verify` | 503 with the explicit disabled-ceremony code |
| `POST /api/auth/prelogin` | 400 for missing identity input |
| `POST /api/auth/recovery/reset` | 400 for missing reset fields |
| `POST /api/auth/recovery/unlock` | 400 for missing recovery fields |
| `POST /api/auth/register` | 400 for missing registration input |
| `GET /api/billing/context` | 200, locale fallback with the geolocation provider mocked unavailable |
| `POST /api/billing/webhooks/provider` | 503 for the unconfigured webhook |
| `POST /api/pwned/public-check` | 400 for invalid lookup input, with no upstream request |
| `GET /api/share/public/:token/meta` | Generic 404 for an unrecognized synthetic link |
| `POST /api/share/public/:token/open` | Generic 404 for an unrecognized synthetic link |
| `POST /api/share/public/:token/open/challenge` | Generic 404 for an unrecognized synthetic link |

### Coverage-guided and historical compatibility results

- Executed 768 grant mutations guided by V8 precise coverage from the JavaScript validator and signature adapter. Twenty-four executed ranges were observed. Two signed synthetic seeds grew to five corpus entries. For 143 admitted variants, the Rust/WASM historical wire reader returned the same parsed values and cleared its input buffer. Zero parser failures. This supplies guidance from the JavaScript host and differential behavior for the Rust binary. Native Rust branch coverage and a coverage-guided ABI campaign remain pending. [Seed, timings and WASM hash](runtime/m02-remaining/guided-grants.json)
- Ran 26 grant assertions on the current secure and historical metadata-only envelopes. Recipient, tenant, vault and stale generation mismatches were rejected. Changing the issuer or permissions invalidated the earlier signature. Historical encoding and read access remained compatible. The modern wrapped-key path rejected the metadata-only format. These fixtures are synthetic and no archived owner grants were accessed. [Grant receipt](runtime/m02-remaining/guided-grants.json)
- Ran 384 structured Personal Vault readback comparisons and one stale-operation assertion. Sixty-four valid profiles reached the synthetic root-verification stub. Invalid or mismatched metadata never reached that stub. The tested variants included legacy generation handling and explicit policy and key-material boundaries. Full cryptographic authentication and the remaining native and WASM campaigns for backup, credential codecs and Recovery Kit remain separate gates. [Readback receipt](runtime/m02-remaining/structured-readback.json)

### Dependency and Redis dispositions

- The approved npm lookup submitted only public package names and versions. The before scan returned 53 frontend and 71 backend advisory/version matches, all in development-classified entries. After checking both published Windows advisories, the workspace lockfiles pin `cross-spawn` 7.1.1. Verified the upstream tarball hash, preserved dependency ranges, passed a local executable spawn smoke and reran the registry lookup. The after scan covers 579 frontend and 239 backend entries, with 50 and 68 matches respectively. It returned zero critical matches, zero `cross-spawn` matches and zero matches in entries marked as runtime dependencies. The remaining build-tool findings still need triage and remediation. The local installed dependency trees and all three historical staged package snapshots retain their existing contents. A patched release build and qualification are pending. [Before](runtime/m02-remaining/npm-advisories.json) · [After](runtime/m02-remaining/npm-advisories-final.json) · [Patch verification](runtime/m02-remaining/cross-spawn-verification.txt) · [Critical advisory](https://github.com/advisories/GHSA-ghv9-86vm-4v8m) · [Follow-up advisory](https://github.com/advisories/GHSA-w3gc-668g-rf8f) · [Registry payload specification](https://docs.npmjs.com/cli/v11/commands/npm-audit/#bulk-advisory-endpoint)
- Matched four Cargo lockfiles against a locally downloaded RustSec snapshot. The `curve25519-dalek` 4.1.3 record matches the advisory range in native and UniFFI. Its affected path requires the nightly AVX-512 backend for this version, and the inspected toolchain is stable Rust 1.94.1. Confirm the release compiler and features for every native target before closing reachability. `basic-toml` 0.1.10 also matched an unmaintained-package notice in UniFFI. The offline Cargo resolver lacked local registry entries for `argon2-verus` and `aes-gcm`, so fresh transitive-feature resolution was deferred. [RustSec lockfile evidence](runtime/m02-remaining/rustsec-locks.json) · [Curve advisory](https://rustsec.org/advisories/RUSTSEC-2026-0620.html) · [Maintenance notice](https://rustsec.org/advisories/RUSTSEC-2026-0374.html)
- Redis TLS, named ACLs, isolation, restart, eviction and capacity qualification remain blocked. The installed Windows Redis 3.0.504 fixture lacks current TLS and ACL support. The Docker engine and Ubuntu WSL distribution were stopped. A compatible disposable Redis instance with verified TLS and scoped named ACL users is required. Existing Redis application data and configuration were outside the fixture.

### Remaining release acceptance

Provision a controlled host that can sustain the existing memory limits, a modern disposable Redis fixture, and the necessary native fuzzing and device infrastructure. The exact pending release gates cover independent security review, approved signing, offline Recovery Kit trust, physical Safari/Android/iOS, mandatory native SDK targets, protected owner backup and independent restoration, authorized activation and tested rollback, then private owner acceptance. [Operational acceptance instructions](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md)

## Milestone 02 comprehensive qualification · 2026-12-05

Milestone 02 remains **ACTIVE / HOLD**. Windows available memory stopped all four exact release tracks before browser and PostgreSQL startup. Separate disposable SQLite, PostgreSQL, Redis, staged WASM and Windows native checks passed. The complete browser lifecycle, independent security review and operational acceptance remain open.

### Exact releases and admission results

| Track | Installed Noble | Manifest entries | Inventory SHA-256 | Available / required MiB | Outcome |
| --- | --- | ---: | --- | ---: | --- |
| Website Rust readback | 2.0.1 | 43,742 | `3a736ae0db99684aad6716e9a71b48d51e3180d5262e846ea79e9c2fe1f552d4` | 963 / 2,151 | [Blocked before launch](runtime/m02-website-rust-128ece60d733498c881ae670ad587a45/qualification.json) |
| Website ESM rollback | 2.0.1 | 43,742 | `3a736ae0db99684aad6716e9a71b48d51e3180d5262e846ea79e9c2fe1f552d4` | 917 / 2,151 | [Blocked before launch](runtime/m02-website-esm-27287729ecca460fb5048ef3b037243a/qualification.json) |
| Noble candidate | 2.4.0 | 44,649 | `712b78ccff52e29b6b93604cbc93c26c2a7d80acc05eab7fe9268d6c647383a9` | 850 / 2,151 | [Blocked before launch](runtime/m02-noble-candidate-6ca7657885394b688e5bf2d29f04ecd2/qualification.json) |
| Noble complete rollback | 2.0.1 | 44,389 | `7b6fc27f3f59facf3aea69d082ba864b7da5f1532a1e5814201ee29e06f5a911` | 815 / 2,151 | [Blocked before launch](runtime/m02-noble-rollback-9b186e193f1a449199d3fd33bda7874d/qualification.json) |

Website ESM and Rust select different frontend artifacts inside the same package. The release reconciliation rehashed the three manifests, checked selected deployed-format artifacts, matched 82 source files and recorded 14 caller relationships. The active workspace frontend and backend still pin 2.0.1. Prior inventory verification, 313 matching independently rebuilt files, exact packaged HTTP results, and the staged offline-reader records remain available. An admission receipt has no corresponding browser lifecycle result. [Release reconciliation](runtime/m02-comprehensive/evidence.json) · [Earlier package verification](#milestone-02-final-engineering-gates--2026-12-05)

### Current test evidence and open gates

Counts are reported in the units of each suite. Routes are an inventory denominator. Binary checks, parser inputs, test commands and full browser workflows have separate denominators. An unexecuted browser workflow is recorded as blocked.

| Gate | Tests executed | Passed | Failed | Blocked | Evidence | Remaining action |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| Four combined browser/PostgreSQL tracks | 0 lifecycles | 0 | 0 | 4 | Four separate preflights above | Run serially with at least 2,151 MiB available at startup. Keep the 700 MiB runtime floor and 828 MiB concurrent-dispatch guard. |
| Standalone Chromium startup | 2 preflights and launch probes | 0 | 1 | 1 | The Edge launcher exited with code 0 without a navigation receipt, while an Edge process using the same temporary profile remained alive. Chrome stopped at the memory floor before navigation. [Edge](runtime/shared-rust-core-foundation/browser-startup/attempts/edge-CNhUbZ/startup.json) · [Chrome](runtime/shared-rust-core-foundation/browser-startup/attempts/chrome-GbdFl9/startup.json) | Qualify Edge using a runner that tracks the actual browser process through navigation and teardown. Recheck Chrome on a host with more headroom. |
| Standard backend suite | 52 commands and 1 targeted retest | 51 initial, 1 retest | 1 initial, 0 retest | 0 | Node 22.18.0, one worker, separate attested SQLite fixtures. All 52 discovered standard commands ran, with 0 skipped and all 52 passing after the targeted correction. [Original full-run receipt](runtime/m02-comprehensive/backend-regression-node22.json) · [Retest](runtime/m02-comprehensive/vault-lock-retest.json) | Keep staged Node 24/PostgreSQL coverage independent of this SQLite suite. |
| Test-runner guard regressions | 2 cases | 2 | 0 | 0 | ABI mismatch blocks fixture spawn and both SQLite child launches use the backend working directory with Checkpoint disabled. | Retain these cases with the isolated runner. |
| Session marker, vault operation lifetime and encrypted backup | 3 scripts | 3 | 0 | 0 | Node 24 scripts `verify-auth-session-marker`, `verify-vault-operation-guard` and `verify-encrypted-backup`. Legacy/current backup data survived for all five item types. | Browser lifecycle, owner backup restore, and cross-device recovery remain separate. |
| Runtime policy and two dependency lockfiles | 3 checks | 3 | 0 | 0 | Frozen policy digest `7a904554299206e3702e92551b9e6e7eccb83bb92b4939abb9609a41f7e8358e`. Frontend and backend registry and integrity checks passed. | Independent verification of dependency provenance and signed release trust. |
| Static API policy inventory | 1 drift check | 1 | 0 | 0 | 270 routes across 13 mounts, 252 with explicit session admission and 18 session-free entries. [Route inventory](runtime/m02-comprehensive/api-coverage.csv) | Per-route role/ownership and response verification remain necessary. |
| Disposable API admission and tenant checks | 260 scenario observations | 260 | 0 | 0 | 254 admission scenarios and six tenant scenarios. Combined evidence covers 254 distinct routes in part, with 16 unmatched routes. [Policy receipt](runtime/m02-comprehensive/api-policy.json) · [Tenant receipt](runtime/m02-comprehensive/api-tenant.json) | Complete positive, role, ownership, query and response coverage for each route. |
| Disposable TOTP sign-in | 1 script | 1 | 0 | 0 | Synthetic login, expired and unknown challenges, device binding, cross-account isolation, replay protection, concurrent verification and recovery-code success on SQLite. | Repeat the applicable complete runtime lifecycle with the exact PostgreSQL/browser pair. |
| Disposable recovery lifecycle | 1 script | 1 | 0 | 0 | Recovery cancellation, alerts, session revocation, and vault decryption after two consecutive rotations. Actual SQLite fixture completed in 131.7 s. | Exact release PostgreSQL and browser lifecycle. |
| Disposable PostgreSQL credential concurrency | 3 workflow assertions | 3 | 0 | 0 | Node 24.23.0 with native Argon2id. Inconsistent registration rolled back, concurrent KDF upgrade, passphrase change and recovery committed one recoverable revision, and a fresh backend decrypted the same item after PostgreSQL restarted. Total 89.4 s including fixture setup and teardown. [Receipt](runtime/m02-comprehensive/pg-credential-race.json) | Exact release browser flows, full performance measurements, TLS and restore qualification. |
| Worker-scoped recovery | 13 scenarios | 13 | 0 | 0 | Node 24 worker with Web Crypto and Noble authenticated recovery and rejected stale scopes, failed tags and denied challenges. The 33-byte recovery context assertion passed. [Artifact and results](runtime/m02-comprehensive/scoped-recovery-worker.json) | Real browser and full-work-factor workflow measurements. |
| Argon2 worker admission and signed offline reader | 2 scripts | 2 | 0 | 0 | Bounded queue, input copying, cancellation and stale-output wiping passed. A test signer verified the packaged reader and rejected modified bytes, manifest, release, signature and signer. | Actual browser offline UI acceptance and a trusted release signer. |
| Seeded bounded WASM inputs | 5,632 inputs | 5,632 | 0 | 0 | 2,048 Kit framing, 1,536 Organization wire, 2,048 Personal readback. [Seed, hashes and timings](runtime/m02-comprehensive/bounded-inputs.json) | Broaden coverage with structured valid-frame mutation and coverage-guided campaigns across remaining parsers. |
| Windows native core, workflow and C ABI | 24 tests | 24 | 0 | 0 | Five existing x64 test binaries executed serially, four with tests. [Binary hashes and per-target results](runtime/m02-comprehensive/native-replay.json) | Platform-specific binding and application acceptance remain separate. |
| Disposable Redis | 1 fixture | 1 | 0 | 0 | Loopback Redis 3.0.504 and generated password. Verified authenticated cache put/get, unauthorized rejection, expiry, and safe cache miss when the fixture stopped. [Runtime receipt](runtime/m02-comprehensive/redis.txt) | Fresh Redis TLS, named ACLs, restart, eviction and capacity qualification on a compatible disposable Redis host. |
| Live npm advisory lookup | 0 completed scans | 0 | 0 | 2 | Current registry lookup hit `ENOTFOUND` inside the sandbox. Automatic approval review denied the public-registry retry because it would transmit project dependency metadata. [Redacted lookup receipt](runtime/m02-comprehensive/npm-advisories.json) | Approve sending package dependency names and versions to `registry.npmjs.org`, or supply a current advisory feed accessible offline. |

The seeded suite exercised import-free binaries with bounded synthetic input. Its checks include an independent framing oracle, historical and canonical Base64/UTF-8 behavior, readback rejection, and clearing of exposed input and output arenas. A replay takes the seed from the receipt as the optional final argument. Broader parser coverage and browser memory erasure require their own evidence.

```powershell
$node24 = 'runtime/argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe'
& $node24 frontend/scripts/verify-m02-bounded-inputs.mjs runtime/m02-execution/wasm 39d9e8dd
node backend/tests/backend-regression-runner-check.js
node scripts/inventory-api-security.cjs --check-policy
```

### Confirmed test defects

| Severity | Affected code | Root cause and impact | Fix and retest |
| --- | --- | --- | --- |
| Low | `backend/scripts/run-backend-regression.js`, `main` | The local `better-sqlite3` addon uses Node ABI 127. Node 24.23.0 uses ABI 137. Fixture startup errors had been counted as product test failures. | Probe the native addon before scheduling and emit a separate blocked count with exit 2. A real Node 24 attempt recorded 1 blocked and 0 executed or failed. A permanent synthetic regression additionally checks that no child starts. [ABI receipt](runtime/m02-comprehensive/backend-node24-abi.json) |
| Low | `backend/scripts/run-disposable-sqlite.js`, `run` | Children inherited the invocation directory, causing Prisma schema discovery to fail when scripts were called from the repository root. The disposable setup also allowed Prisma's optional Checkpoint request. | Set the backend directory explicitly and disable Checkpoint for fixture children. The permanent test invokes the launcher from a separate temporary directory and checks both child options. |
| Low | `backend/tests/vault-lock-decrypt-clear-check.js` | Static assertions referenced inlined cleanup and an old helper name after vault scope handling was consolidated. The test failed even though the app calls the cleanup and session-generation guard. | Verify the current `retireVaultKey`/`captureVaultScope` wiring, generation retirement, Argon2 cancellation, key reference and cache cleanup, and the guarded legacy Organization path. The isolated retest and executable vault-operation guard checks passed. [Retest](runtime/m02-comprehensive/vault-lock-retest.json) |

No production vulnerability was confirmed by these findings. The test tooling changes preserve production code and the verified release artifacts. The project remains subject to open threat-model, independent review, supported-platform and operational gates. OWASP ASVS 5.0.0 and Top 10:2025 provide a classification reference for auth, access control, crypto, supply chain and logging. [ASVS](https://asvs.owasp.org/) · [OWASP Top 10](https://top10.owasp.org/)

### Host, performance and next running environments

Windows 26H2 build 26300.10075, Intel i5-11400H with 12 logical CPUs and 7,955 MiB RAM. The four preflights recorded 6,992–7,140 MiB outside available RAM. At the Windows counter sample, CPU utilization was 43% and commit was about 19.9 GiB of 23.3 GiB. Summed working sets were 95 MiB for Brave, 120 MiB for Edge, 191 MiB for Node, 76 MiB for PostgreSQL and 12 MiB for Redis. These are host process snapshots. The bounded WASM run reported 50,076 KiB peak Node working set, 1.687 s user CPU and 0.328 s system CPU. The separate readback worker reported 128 KiB of WASM linear memory and 1.26 ms median metadata latency over 11 samples with synthetic work factors. Matched browser/PG latency, browser-process and WASM peak memory, and long-duration and concurrent workloads for these exact builds remain open. [Host counters](runtime/m02-comprehensive/host-resources.json) · [Worker receipt](runtime/m02-comprehensive/scoped-recovery-worker.json)

The standalone Edge probe stayed above the guard with a 1,074 MiB minimum. After the launcher exited and the fixture shut down its HTTP listener, an attributed headless Edge process and one child were still present. The browser process was stopped after rechecking the exact temporary profile path. No corresponding Windows application error event was found. This establishes an early teardown in the probe's launcher-based lifecycle. Whether Edge can complete navigation under an attached runner remains open. Chrome hit 671 MiB. The earlier restricted Crashpad result remains a separate observation. Firefox, Safari, Android, iOS, extension and system-level WebAuthn/device coverage retain their separate platform gates. A suitable test host must hold 2,151 MiB available before each release track and sustain the existing runtime/concurrent thresholds. [Process attribution](runtime/m02-comprehensive/chromium-attribution.json) · [Fixture cleanup](runtime/m02-comprehensive/chromium-cleanup.json) · [Operational acceptance](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md#exact-release-track-lifecycles)

## Milestone 02 final engineering gates · 2026-12-05

| Gate | Previous status | New status | Actual implementation | Executed test evidence | Remaining blocker |
| --- | --- | --- | --- | --- | --- |
| Track A Rust website | Staged, packaged HTTP passed | Browser blocked | Lifecycle receipt requires exact package, served entry, intended worker sequence and browser document CSP result. | Preflight recorded **795 MiB**. Prior packaged HTTP smoke of the exact 43,742-file pair is retained. | 2,151 MiB admission and a passing browser lifecycle. |
| Track A ESM | ESM route graph verified | Browser blocked | Separate runner selection requires the ESM entry and zero readback worker requests. | Preflight recorded **827 MiB**. Prior compiled ESM route graph is retained. | Fresh browser rollback receipt. |
| Track B Noble 2.4.0 | Exact 44,649-file stage verified | Browser blocked | Track pins the separate candidate manifest and requires the passing browser fixture receipt. | Preflight recorded **811 MiB**. Prior loopback HTTP and restart receipt belongs to this candidate. | Full browser and PostgreSQL lifecycle. |
| Track B Noble 2.0.1 | Exact 44,389-file pair verified | Browser blocked | Track selects the complete incumbent pair in its own disposable run. | Preflight recorded **836 MiB**. | Full browser and PostgreSQL rollback lifecycle. |
| Track C active workspace | Noble 2.0.1 and incumbent verifier | Verified source and local dependencies | Refreshed the source and artifact reconciliation. | 82 files, 14 caller relationships, exact three manifests, 13 entry/reader/WASM hashes, seven Windows ABI artifacts, OpenPGP assets and both SBOMs verified. Frozen policy check passed. | Qualification and explicit authorization for future dependency or provider promotion. |
| Edge and Chrome | Startup unresolved | Startup unresolved | Documented sequential, sandboxed startup commands and navigation receipt criteria. | Prior Edge exited 0 without navigation. Prior Chrome logged restricted Crashpad failure and later stopped at the memory floor outside the command sandbox. Current host has 7,955 MiB physical and 736 MiB available at the final sample. | A host with sufficient headroom to reach the fixture document. |
| Browser CSP and disposable PostgreSQL | Packaged smoke and Node worker passed | HTTP CSP tested, browser blocked | Fixture applies the repository document policy, adds a browser test for document WASM denial and requires the actual route's selected worker sequence. The direct harness enforces 2.1 GiB before combined startup and a 700 MiB browser floor. | Direct combined invocation stopped at **873 MiB** before PostgreSQL setup. The fresh HTTP-only run used disposable PostgreSQL and passed five pages, 11 module hashes, six protected routes, 404 behavior and the served document CSP. | Browser CSP enforcement, real recovery and upgrade, authenticated cancellation, lock and logout. |
| Native SDK and historical compatibility | Qualified in recorded Windows and synthetic scope | Prior evidence retained | Reconciled artifacts and shipped V1 readers. | Existing Windows and 33-byte recovery context receipts, 10-vector matrix with the 256 MiB boundary, archived formats and synthetic backup evidence retained. | Android/iOS/Swift target evidence and archive-dependent Organization coverage. |
| Website performance | Separate historical measurements | New pair blocked | Separate fixtures retain resource and runtime evidence. | Four blocked preflights and no matched website sample for the current exact pair. | Matched browser/PG timing and sustained/concurrent runs. |
| Independent review, signing and provenance | Open | Prepared in part | Verified the two CycloneDX files against candidate provenance and the active Noble lockfiles. | 193 frontend and 123 backend components. Exact entry, offline reader and WASM digests are in the reconciliation receipt. | Independent reviewer, approved signer and independently distributed trust. |
| Owner backup, restore and activation | HOLD | HOLD | Updated executable qualification and retained the protected restore and activation procedure. | Historical disposable restore receipts remain separate. | Owner-approved protected backup and independent restore, activation authorization and private owner acceptance. |

[Release and SBOM reconciliation](runtime/m02-website-candidate/final-gate-reconciliation.json) · [Qualification source hashes](runtime/m02-website-candidate/final-qualification-source-sha256.json) · [Track A Rust](runtime/m02-website-rust-85c8fdd1f27e4eb79a752a5b0602bda0/qualification.json) · [Track A ESM](runtime/m02-website-esm-fb949ebc60fb45d4a0febe7d2cf2909d/qualification.json) · [Track B candidate](runtime/m02-noble-candidate-0015a70fb0044a6cbf3825fb8ab61beb/qualification.json) · [Track B rollback](runtime/m02-noble-rollback-18fbba02b09e46d6a5226c13717a704d/qualification.json) · [Direct fixture preflight](runtime/m02-direct-admission-682e1f81d33046beb7bf3284749215b1/browser-admission.json) · [Host sample](runtime/m02-website-candidate/final-gate-host.json)

The HTTP-only check used the exact Track A pair and `ZEROKEY_EXPECT_WEBSITE_READBACK=rust`. It started with 730 MiB available and used a new disposable cluster. Node syntax, PowerShell parsing and the frozen generated policy check passed. [Fresh CSP HTTP receipt](runtime/m02-website-candidate/final-gate-csp-http.json)

The supported-host commands and private owner prerequisites are recorded in the operational acceptance procedure. Milestone 02 remains **ACTIVE / HOLD**. Production readiness remains **HOLD**. [Operational acceptance](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md#exact-release-track-lifecycles)

## Milestone 02 website readback candidate · 2026-12-05

| Gate | Previous status | Current status and executed evidence | Remaining blocker |
| --- | --- | --- | --- |
| Q01 · Source and artifacts | Verified baseline | Candidate rebuilt. All 313 website files matched across two builds. Complete 43,742-file website pair staged and hash-verified. Source, compiler binary, artifact and SBOM hashes recorded. | Complete acceptance must reference the reviewed pair. |
| Q02 · Browser startup | Both probes stopped under the 700 MiB floor | With increased headroom, restricted Edge exited 0 without navigation and Chrome self-terminated after its Crashpad server failed to launch. Outside the command sandbox, Edge again exited 0 without navigation and Chrome progressed further before the memory guard stopped it at 465 MiB. Chromium's own sandbox remained enabled. | Edge's silent zero exit and the underlying restricted Crashpad launch failure remain unresolved. A successful navigation receipt needs a host that retains headroom. |
| Q03 · Exact Noble release pair | Inventories verified and combined runs blocked | Current host sampled 842 MiB at entry, 846 MiB after the first candidate build and 1,751 MiB before the headroom recheck. No verified orphaned project process was stopped. | Complete disposable browser/PostgreSQL receipts for exact Noble 2.4.0 candidate and retained 2.0.1 pair. Launch requires 2.1 GiB. |
| Q04 · Website readback | Opt-in fixture and source-level callers | Build-selected Login and Settings route chunks passed packaged HTTP and the compiled loader passed isolated Node worker checks. Wrong MIME and altered artifact bytes rejected. Abort retires the verifier. The separately built ESM route graph excludes the Rust loader. The browser fixture records initialization, metadata and successful authentication requests. The packaged backend started on disposable PostgreSQL and passed the HTTP smoke test. | Browser-enforced CSP and combined PostgreSQL evidence for the actual UI. Live selection requires separate approval. |
| Q05 · Native interoperability | Previously passed within scope | Prior native and ABI receipts retained. | Independent target execution where still required. Separate native products remain deferred. |
| Q06 · Compatibility | Historical and current synthetic coverage | Affected recovery and profile-upgrade tests passed against the exact approved WASM with Node Web Crypto. Upgrade exercised historical envelopes, repeated recovery and root/item rewrap. The WASM digest and 33-byte recovery context were checked. | Archive-dependent Organization cases and browser compatibility breadth. |
| Q07 · Website performance | Partial | Isolated Node worker reported a 1.08 ms median metadata path over 11 samples and 128 KiB WASM linear memory. One interrupted-upgrade fixture took 2.77 s. These values are from synthetic transport. | Matched browser/backend CPU, RAM, latency and sustained/concurrent results. |
| Q08 · Independent review | Open | Runtime npm dependency inventory generated offline. CycloneDX 1.5 lists 193 frontend and 123 backend components. Locked offline Cargo trees cover the core workspace, native provider and UniFFI with the Organization feature. Candidate file hashes and cross-build equality are recorded. | Independent review and trusted release signing and provenance for the final qualified pair. |
| Q09 · Formal closure | HOLD | Milestone 02 and production readiness remain on HOLD. | Browser/database gates, protected restore, formal approval and private acceptance. |

The candidate Vite build took 43.09 seconds on its second execution. Process accounting sampled about 23.00 GiB system commit after the first build. Brave and ChatGPT were the largest clearly identified user-process groups. A post-probe process inventory found no browser using the exact fixture profiles among eight readable command lines. Seven additional process command lines were unavailable. The standalone ESM build contains unreferenced raw worker and WASM assets emitted by Vite. Its executable route graph excludes the Rust loader. Workspace dependencies and pinned WASM cryptographic behavior retain their original qualified values.

[Build log](runtime/m02-website-candidate/verified-build.txt) · [TypeScript](runtime/m02-website-candidate/typecheck.txt) · [Compiled preview](runtime/m02-website-candidate/verified-preview.txt) · [ESM route graph](runtime/m02-website-candidate/esm-rollback.txt) · [Recovery](runtime/m02-website-candidate/recovery-worker.txt) · [Upgrade](runtime/m02-website-candidate/upgrade-worker.txt)

[Resource samples](runtime/m02-website-candidate/resource-preflight.json) · [Restricted command browser probes](runtime/m02-website-candidate/chromium-headroom-recheck.txt) · [External command browser probes](runtime/m02-website-candidate/chromium-command-environment-probes.txt) · [Windows event query](runtime/m02-website-candidate/chromium-windows-events.json)

[Artifact provenance](runtime/m02-website-candidate/final-provenance.json) · [Frontend SBOM](runtime/m02-website-candidate/frontend.cdx.json) · [Backend SBOM](runtime/m02-website-candidate/backend.cdx.json) · [Cargo dependency trees](runtime/m02-website-candidate/rust-dependencies.txt)

The isolated 43,742-file pair passed full file verification and both 478-entry bundle scans. Its inventory SHA-256 is `3a736ae0db99684aad6716e9a71b48d51e3180d5262e846ea79e9c2fe1f552d4`. Final combined admission measured **979 MiB** against the **2,151 MiB** threshold. This new readback pair is separate from the existing Noble 2.4.0 candidate and the complete Noble 2.0.1 rollback release. [Pair inventory](runtime/m02-website-readback-pair-5dec/crypto-release-inventory.json) · [Integrity check](runtime/m02-website-candidate/pair-verify.txt) · [Final preflight](runtime/m02-website-candidate/final-combined-preflight.json)

Fresh packaged HTTP testing started a disposable PostgreSQL cluster and the staged backend. Five HTML routes, 11 exact module hashes and six protected routes passed. Missing assets returned 404. This smoke mode runs without a browser. The automatic approval review for the first command timed out. The same fixture then passed in the normal command sandbox. [HTTP receipt](runtime/m02-website-candidate/pair-http-receipt.json)

```powershell
# Run build commands from frontend with the verified Node 24.23.0 executable.
$env:ZEROKEY_RUST_VAULT_READBACK = 'candidate'
& $Node24 node_modules/typescript/bin/tsc -p tsconfig.app.json
& $Node24 node_modules/vite/bin/vite.js build --configLoader native --outDir ../runtime/m02-website-candidate/verified-dist
$env:ZEROKEY_RUST_VAULT_READBACK = 'esm'
& $Node24 node_modules/vite/bin/vite.js build --configLoader native --outDir ../runtime/m02-website-candidate/esm-dist
# Run verification from the repository root.
$candidate = 'runtime/m02-website-candidate'
$wasm = "$candidate/verified-dist/assets/personal-vault-readback-k1rVmGZv.wasm"
$digest = '749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1'
& $Node24 frontend/scripts/verify-website-readback-candidate.mjs "$candidate/verified-dist"
& $Node24 frontend/scripts/verify-website-readback-candidate.mjs "$candidate/esm-dist" --esm
& $Node24 frontend/scripts/verify-rust-recovery-workflow.mjs $wasm $digest --worker
& $Node24 frontend/scripts/verify-recovery-profile-upgrade.mjs $wasm $digest --worker
$env:ZEROKEY_ARGON2_PROVIDER = 'native'
$scratch = 'runtime/readback-packaged-http-' + [guid]::NewGuid().ToString('N')
& $Node24 backend/tests/secret-rotation-postgresql-check.js --pg-bin 'C:/Program Files/PostgreSQL/16/bin' --schema-dir database/postgresql --scratch $scratch --release-stage runtime/m02-website-readback-pair-5dec --release-smoke
# Run separately from frontend and backend to produce each lockfile SBOM.
npm sbom --package-lock-only --omit=dev --offline --ignore-scripts --sbom-format=cyclonedx
```

## Milestone 02 release lineage and Chromium startup · 2026-12-05

- Fresh file checks covered 81 source files, 13 caller relationships, seven retained Windows ABI artifacts and both OpenPGP WASM assets. Rebuilt the current Rust readback at 8,123 bytes and reproduced SHA-256 `749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1`. Verified every file in the 44,649-file Noble 2.4.0 candidate and 44,389-file Noble 2.0.1 rollback, including each inventory and Node executable. Native and mobile execution receipts are historical for this batch. [Source and artifact manifest](runtime/m02-execution/source-artifacts.json) · [Complete pair verification](runtime/m02-execution/noble-pairs.txt)
- Independently launched Edge 158.0.4370.61 and Chrome 158.0.8127.108 with fresh profiles and the normal sandbox. Edge stopped at 635 MiB after a 771 MiB preflight. Chrome stopped at 676 MiB after a 774 MiB preflight. Both took under one second, received SIGTERM from the existing 700 MiB guard and made zero document requests. No further crash attribution came from Windows Application or Code Integrity events. The historical startup exits remain unresolved. [Edge](runtime/shared-rust-core-foundation/browser-startup/attempts/edge-k1XbhC/startup.json) · [Chrome](runtime/shared-rust-core-foundation/browser-startup/attempts/chrome-lzC79B/startup.json) · [Event results](runtime/m02-execution/startup-events.json)
- The pinned and rebuilt WASM artifacts passed separate staged HTTP checks for HTML, JavaScript and WASM responses, worker CSP headers and artifact hashes. A wrong digest failed before serving. Node syntax and touched-file whitespace checks passed. The combined browser/PostgreSQL preflight recorded 739 MiB free against the documented 2.1 GiB requirement. [Pinned HTTP](runtime/m02-execution/staged-http.txt) · [Current HTTP](runtime/m02-execution/current-sdk-http.txt) · [Combined preflight](runtime/m02-execution/combined-preflight.json)
- Fresh rebuilt WASM passed 7,856 shared checks, 880 Organization wire checks, 2,846 V1 Recovery Kit frames plus 39 header-length checks, and 27 platform consumer checks. The current recovery and KDF-upgrade callers passed in Node workers under Web Crypto with synthetic transport. The upgrade made one mutation and one readback after the interrupted response. Recovery's 128 KiB WASM memory used a 2 KiB arena. The 1.08 ms median is synthetic metadata verification over 11 samples. The 3.64 s interrupted-upgrade sample is one Node flow. Website latency, browser process CPU and complete lifecycle memory remain unmeasured in this batch. [Build and conformance](runtime/m02-execution/wasm.txt) · [Recovery worker](runtime/m02-execution/current-sdk-recovery.txt) · [Upgrade worker](runtime/m02-execution/current-sdk-upgrade.txt)

The verification commands below use Node 24.23.0 from the repository root. The artifact path and digest are the rebuilt readback verified in this batch.

```powershell
$node24 = (Resolve-Path 'runtime/argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
$sdk = 'runtime/m02-execution/wasm/browser-readback.wasm'
$digest = '749652d5faa0f640927f53a93a4c4a9adb1343ac613f95ab34cb4513c8e134f1'
& $node24 scripts/generate-crypto-policy.mjs --check
& $node24 scripts/stage-crypto-release.mjs --verify runtime/milestone-02-noble24-qualification/runtime/noble24-staged-release
& $node24 scripts/stage-crypto-release.mjs --verify runtime/milestone-02-technical-ready-package-343e78fd6bc6402c8d478ddb3c67bd54
& $node24 frontend/scripts/probe-chromium-startup.mjs edge
& $node24 frontend/scripts/probe-chromium-startup.mjs chrome
& crypto/core/tests/run-wasm-conformance.ps1 -CrossPlatform -Wire -Sdk -Workflow -OutputDirectory runtime/m02-execution/wasm
& $node24 scripts/verify-m02-evidence.mjs runtime/m02-execution/wasm
& $node24 frontend/scripts/verify-recovery-profile-browser.mjs --sdk-readback --http-check
& $node24 frontend/scripts/verify-recovery-profile-browser.mjs --sdk-readback --http-check --sdk-artifact $sdk --sdk-sha256 $digest
& $node24 frontend/scripts/verify-recovery-profile-upgrade.mjs $sdk $digest --worker
& $node24 frontend/scripts/verify-rust-recovery-workflow.mjs $sdk $digest --worker
```

## SDK interoperability and staged policy · 2026-12-05

- The current Windows build executed both directions of Personal Vault interoperability. Actual app modules opened a Rust-generated current profile using both credentials and decrypted Rust-sealed fields and a Rust-produced encrypted archive. Rust authenticated supported current and historical application profiles, opened an app item and archive, matched the application authentication proof, and verified a KDF upgrade and both replacement recovery wraps. Work factors and the 33-byte recovery context stayed fixed. [Application receipt](runtime/shared-rust-core-interoperability/application-interop.txt) · [Native receipt](runtime/shared-rust-core-interoperability/native-interop.json)
- The optimized serial fixture took **9.55 s** wall time and **9.13 s** process CPU, with **71.3 MiB** peak sampled working set. Native bootstrap took **1.15 s**, current master/recovery unlock **632/650 ms**, and verification of both replacement recovery wraps **1.12 s**. [Process sample](runtime/shared-rust-core-interoperability/native-process.json)
- Current Organization grant interoperability passed Windows native tests, including negative binding, generation, permission and low-order cases. C17 passed six public signature checks and the generated Kotlin binding passed nine on Windows JVM. Swift sources and headers were generated. Swift runtime and device execution remain open. [Native test receipt](runtime/shared-rust-core-interoperability/native-organization-and-kit.txt) · [C ABI receipt](runtime/shared-rust-core-interoperability/grant-c-abi.txt) · [Kotlin receipt](runtime/shared-rust-core-interoperability/grant-kotlin-jvm.txt)
- App-created and archived synthetic V1 Recovery Kits opened in native Rust. The app, independent Node Argon2id/AES-GCM and the archived and staged offline reader scripts opened the Rust-created 113-byte file. Wrong input, tampering, cancellation and clearing passed. The digest-checked standalone script ran in a Node file-picker harness. Browser CSP enforcement remains open for this exact artifact. [Kit receipt](runtime/shared-rust-core-interoperability/kit-interop.txt)
- Rebuilt WASM and ran **7,856** shared checks, **880** Organization wire checks, **2,846** full-frame Kit checks plus **39** header-length rejects, and **27** platform consumer checks. The 8,123-byte rebuilt readback artifact passed synthetic recovery in Node. All seven prior Windows artifacts matched their original hashes. [WASM results](runtime/shared-rust-core-interoperability/wasm-conformance.txt) · [Prior Windows artifacts](runtime/shared-rust-core-interoperability/prior-windows-artifacts.json)
- Node with WebAssembly unavailable verified **3,366** differential profiles, **15** independent profiles and **16** Organization paths in the generated policy adoption. Five backend tests, actual app Web Crypto grant operations, Vite HTTP and staged package layout passed. Browser and PostgreSQL runtime qualification remains open. [No-WASM results](runtime/shared-rust-core-web-policy/no-wasm-policy.json) · [Backend tests](runtime/shared-rust-core-web-policy/backend-tests.txt) · [Grant check](runtime/shared-rust-core-web-policy/organization-grant.txt) · [Vite HTTP check](runtime/shared-rust-core-web-policy/http-check.txt)
- The existing recovery caller rejected a failed Web Crypto authentication result even when an injected verifier accepted the failure phase. The real worker path passed interrupted-response reconciliation, cancellation, stale scope and rollback in Node. This recorded run used the existing synthetic low-cost profile. [Worker receipt](runtime/shared-rust-core-interoperability/web-worker-readback.txt) · [Source and artifact hashes](runtime/shared-rust-core-interoperability/batch-sha256.json)
- Windows ran **27** core/platform tests and Clippy with warnings denied for the core workspace, native Organization provider and UniFFI library. Focused TypeScript and edited-source whitespace checks passed. The whole-tree whitespace check flagged pre-existing generated Prisma and unrelated frontend edits. The last memory sample was **825 MiB** free, below the **2.1 GiB** combined browser/PostgreSQL launch requirement. No combined run started in this batch. [Core tests and lint](runtime/shared-rust-core-interoperability/core-workspace-final.txt) · [Native and UniFFI lint](runtime/shared-rust-core-interoperability/native-lint.txt)

## Unified Rust roadmap verification · 2026-12-05

- [Consolidated roadmap](docs/ZEROKEY_V2_UNIFIED_RUST_ROADMAP.md): all 12 ordered milestone sections present; 16 local Markdown links resolve; 10 Mermaid diagrams and one PowerShell block have balanced fences. Diagram rendering was not exercised. Three pasted source hashes and exact artifact hashes are recorded in the file.
- Fresh Node 24.23.0 execution: `scripts/generate-crypto-policy.mjs --check` passed; `scripts/verify-crypto-policy.mjs` passed 3,366 profile, 15 independent reference and 16 Organization runtime cases with WebAssembly disabled.
- Fresh execution of retained compiled artifacts under `runtime/shared-rust-core-native-workflows/wasm-regression`: the full `verify-shared-rust-contracts.mjs` invocation passed 7,856 checks; `verify-rust-organization-wire.mjs` passed 880 checks; `verify-rust-recovery-kit-framing.mjs` passed 2,846 header admissions, 2,846 full-frame comparisons and 39 extra header-length rejections. Counts overlap and are not independent workflow totals. The preliminary minimal shared-contract invocation passed 2,418 of the same checks.
- Inspected prior Windows native and application interop receipts separately from fresh tests. Current-source native rebuild, new native features, browser/PostgreSQL acceptance, physical devices, live owner verification, sustained load, fuzz campaigns and independent audit were not performed in this documentation batch. No production-readiness or milestone-closure upgrade follows from these focused checks.

## Native cryptographic SDK workflows · 2026-12-05

- Rehashed all **7** prior Windows ABI artifacts against their original manifest. The current source passed **25** Windows core/platform tests and **2** native provider reference tests. The provider tests cover the RFC 9106 Argon2id optional secret and associated-data vector, KDF output cleanup and admission, a fixed AES-256-GCM witness and every tag-byte mutation. Locked builds and Clippy passed, as did focused frontend TypeScript, ESLint and the frozen policy check. [Native build](runtime/shared-rust-core-native-workflows/native-build.txt) · [Core regressions](runtime/shared-rust-core-native-workflows/core-regression.txt)
- Windows opened both master and recovery wraps for current and historical profiles. The fixtures exercised **65,536 KiB / 3 passes / 1 lane** and **1,025 KiB / 2 passes / 2 lanes**, historical unpadded salt, 16/32-byte legacy nonces and the exact 33-byte current recovery context. The Node application produced the expected proof and fixture bytes. The SDK rejected wrong item AAD, stale scope, invalid Kit tags and a mismatched authenticated root. The **66,560 KiB / 4 passes / 2 lanes** upgrade readback opened the original root. The first upgrade fixture mapped the old master ciphertext and nonce into the upgraded profile. Corrected the mapping and checked the persisted shape independently in application code. [Native interoperability receipt](runtime/shared-rust-core-native-workflows/native-interop.json)
- Rust opened a full-profile Recovery Kit V1 and restored a `.zkx` archive produced by the application. Existing application functions decrypted two Rust-sealed fields with their standard AAD and rejected swapped field bindings. The existing `.zkx` reader restored and validated a Rust-created archive. These are Node and native synthetic executions. [Application interoperability](runtime/shared-rust-core-native-workflows/application-interop.txt)
- One optimized Windows run used **71.3 MiB peak observed process working set**, **9.33 s CPU** and **10.28 s wall time**. Full-profile master/recovery unlock took **1.20/1.13 s**, proof **403 ms**, Kit open **1.16 s**, archive open/seal **373/370 ms**, upgrade readback **1.37 s**, and two-field sealing **0.093 ms**. These measurements cover one synthetic serial run. [Windows process sample](runtime/shared-rust-core-native-workflows/native-process.json)
- The isolated WASM rerun passed **7,856** core, **880** Organization wire and **2,846** Recovery Kit V1 frame cases, plus the SDK consumer. Android and Apple native runtime, Organization cryptographic provider qualification, and browser/PostgreSQL execution remain open. [Platform evidence and outstanding gates](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#native-cryptographic-workflows)

## Windows x64 SDK v1 qualification · 2026-12-05

- Visual Studio Build Tools 18.11.4, MSVC 14.52.37025, Windows SDK 10.0.26100.0 and Rust 1.94.1 linked and ran the locked Rust workspace. **24 native tests passed**. The standalone readback example executed **27 checks**. Separate MSVC C17 and C++17 clients each passed **7 ABI checks** against the built Rust DLL. [Native workspace](runtime/shared-rust-core-sdk-windows/native-workspace.txt) · [C17](runtime/shared-rust-core-sdk-windows/native-c-abi.txt) · [C++17](runtime/shared-rust-core-sdk-windows/native-cpp-abi.txt)
- Locked UniFFI 0.32.2 built on Windows and generated Kotlin, Swift, the Swift C header and module map. Kotlin 2.2.10 on JDK 17 with JNA 5.17.0 passed **16 Windows JVM fixture checks** against the DLL, including admission, scope retirement and handle closure. MSVC passed **6 checks** through the C header generated for Swift, including construction and release. Swift runtime, Android/iOS device and browser/PostgreSQL qualification remain open. [Kotlin runtime](runtime/shared-rust-core-sdk-windows/kotlin-jvm.txt) · [Swift C header](runtime/shared-rust-core-sdk-windows/swift-header.txt) · [Artifact hashes](runtime/shared-rust-core-sdk-windows/artifact-sha256.json)

## SDK v1 platform bindings and workflow qualification · 2026-12-05

- Node 24.23.0 ran the pure Rust consumer twice on WASM. **27** checks each, zero host imports and fixed **128 KiB** linear memory, including four typed migration outcome and retirement checks. Three exact frame comparisons covered current, historical and mixed snapshots. **10** scoped grant checks covered Ed25519 fixture authentication, foreign account/tenant/vault rejection, malformed wire, invalid generation and cancellation on both successful and failed provider outcomes. [Platform consumer](runtime/shared-rust-core-sdk-platform/sdk-platform.json) · [Workflow fixture](runtime/shared-rust-core-sdk-platform/sdk-vault.json)
- The full isolation suite passed **7,856** core, **880** wire and **2,846** Recovery Kit V1 frame checks. The existing application grant crypto fixture also passed. The **8,123-byte** rebuilt browser verifier passed staged recovery and exact KDF upgrade in Node workers. Each interrupted operation made one commit attempt and a single verified readback. Subsequent item opening and the recovery rollback test passed. [Direct recovery and measurements](runtime/shared-rust-core-sdk-platform/recovery-workflow.json) · [Worker recovery](runtime/shared-rust-core-sdk-platform/recovery-worker.json) · [Worker KDF upgrade](runtime/shared-rust-core-sdk-platform/kdf-worker.txt) · [Grant crypto](runtime/shared-rust-core-sdk-platform/organization-grant.txt)
- Locked offline Clippy passed for the core and platform workspace and all targets. `link.exe` was found under MSVC 14.52.37025. Native test linking and the pinned UniFFI 0.32.2 build failed with `LNK1181` for missing `kernel32.lib`. Swift/Kotlin generation and runtime execution remain open. **664 MiB** free was below the browser guard, so this run added no browser or PostgreSQL lifecycle receipt. Older Chromium exits remain unresolved. [UniFFI link evidence](runtime/shared-rust-core-sdk-platform/uniffi-native.txt) · [Platform qualification](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#sdk-platform-bindings-and-qualification)
- Verified the frozen policy, incumbent 8,107-byte verifier digest and both Noble release inventory digests. Scoped formatting and whitespace checks passed. The repository-wide whitespace check reported existing changes in unrelated generated Prisma and frontend files.

## Unified Shared Rust Core SDK v1 · 2026-12-05

- Passed **7,856** core, **880** Organization wire and **2,846** Recovery Kit V1 frame cases. The SDK fixture additionally verified **12** scoped vault cases, **5** password-proof cases, **6** scoped artifact cases and **7** safe mobile status projection cases. Vault interoperability used the actual application to produce current synthetic records and an independent historical producer. Backup and Kit workflow cases used fixture-key AES-GCM. [SDK workflow evidence](runtime/shared-rust-core-unified-sdk/sdk-vault.json)
- Locked offline workspace Clippy and formatting passed. The pinned 8,107-byte artifact passed recovery in the worker again. The fresh 8,135-byte artifact passed direct recovery and worker KDF upgrade using the same ABI. Existing browser queue and vault-installation checks passed. Focused TypeScript and ESLint and the offline reader rebuild and CSP digest passed. Qualified Windows native execution and Swift/Kotlin tests remain open. [Pinned worker](runtime/shared-rust-core-unified-sdk/pinned-recovery-worker.json) · [KDF worker](runtime/shared-rust-core-unified-sdk/kdf-worker.txt)
- Standalone logged probes hit **661 MiB** on Edge and **684 MiB** on Chrome before navigation. The earlier browser failures still lack a faulting stack or matching Windows event. The complete browser and disposable PostgreSQL qualification remains open. [Browser evidence](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#chromium-startup-diagnostics)

## SDK recovery, KDF upgrade and vault installation · 2026-12-05

- The pinned 8,107-byte artifact passed recovery through the direct and Node-worker bindings and exact KDF upgrade through the worker. The fixtures use real Noble/Web Crypto work with synthetic responses. One reset or upgrade attempt and a single authorized readback reconciled each simulated loss. Old item decryption, rollback selection, rejected and retired operations, corrupted ciphertext and aborted vault import all passed. [Worker recovery](runtime/shared-rust-core-application/recovery-worker.json) · [Worker KDF upgrade](runtime/shared-rust-core-application/kdf-worker.txt)
- The full isolated regression baseline passed 7,856 core checks, 880 Organization wire checks, six combined Organization workflows and 2,846 V1 frame cases. Scoped root import, current recovery, independent backend policy and signature checks, focused TypeScript, ESLint, offline Clippy and formatting passed. Worker and caller browser-target bundles and the staged browser entry passed static build checks. Both Noble release inventories, the SDK artifact and frozen v1 policy hashes matched.
- The staged HTTP fixture passed entry resolution, worker-only CSP, correct asset MIME types and digest. Corrected standalone Edge and Chrome attempts exited before any fixture request with codes 3765269347 and 4294930433, respectively. Browser/provider acceptance remains open. The combined PostgreSQL browser run did not meet its established startup headroom. [Local HTTP evidence](runtime/shared-rust-core-application/browser-http.txt) · [Edge](runtime/shared-rust-core-application/browser-fixture.txt) · [Chrome](runtime/shared-rust-core-application/browser-chrome.txt)

## Authenticated SDK recovery workflow · 2026-12-04

- Node 24.23.0 executed the staged 8,107-byte WASM binding through `commitRecoveryReset`, with Noble proof derivation and Web Crypto AEAD verification on synthetic accounts. The lost-response path made one reset attempt and one readback. Recovery root verification and item reopen passed. Rejection, stale scope, cancellation, bad AEAD data, immutable snapshots, ABI limits, digest rejection, arena clearing and key-buffer cleanup passed. The incumbent ESM selection produced the same result in a separate rollback test. [Workflow receipt](runtime/shared-rust-core-workflow/recovery-workflow.json)
- Rust format, offline Clippy, focused TypeScript and ESLint passed. Existing registration, vault write, Organization signature, vault operation, recovery commit, profile upgrade and proof cleanup checks passed. The browser-target bundle and offline reader inline digest/CSP checks passed in Node. Rust/WASM retained 7,856 core, 43 readback, six combined Organization and 2,846 V1 cases. The wire suite passed 880 cases, 40 above the 840 baseline. The frozen policy and Noble inventories matched. [Verification and open gates](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#staged-authenticated-recovery-workflow)

## Shared Rust SDK historical wire, readback and V1 framing · 2026-12-04

- Rust 1.94.1 and Node 24.23.0 passed **7,856 core checks**, preserving the **7,807** baseline and adding **43** scoped Personal Vault readbacks and **6** combined Organization checks. The large-item case reproduced **97,243** signing bytes. Independent Node schema and Ed25519 verification passed for both grant generations and all combined wire modes.
- The dedicated wire fixture passed **840 checks**, preserving the **816** baseline. The fixture has **3.81 MiB** initial linear memory and a **4 MiB** maximum. SDK decoding uses caller storage. The separate V1 suite passed all **2,846** whole-frame checks, the previous **39** header-length rejects and **75** payload-byte offset checks. [Reproduction and receipts](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#historical-compatibility-policy-and-staged-evidence)
- Rust formatting and offline all-target Clippy passed. The incumbent Organization signature adapter, stale vault operation guard, recovery-commit and repeated recovery/profile-upgrade fixtures passed. Synthetic lost-response and root/item rewrapping coverage ran without a live database. Native linking remains unavailable. The host reported **855 MiB** available during verification, below the previously established **2.1 GiB** start target for the combined browser/PostgreSQL workload. Both Noble release-inventory hashes and the generated policy fingerprint matched.

## Organization wire decoding · 2026-12-04

- Node 24.23.0 and Rust WASM passed 816 wire checks. Signed results included a 129,600-byte item with 97,130 matching canonical signing bytes and both supported grant generations. Tests covered zero and maximum lengths, undersized output buffers, pad bits, BOM behavior, historical trim/padding, strict UTF-8 and stale-output cleanup. Native test code passed offline all-target Clippy. [Wire receipt and compatibility edges](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#organization-wire-decoding-and-historical-compatibility)

## Cross-platform Rust SDK and Organization wire budgets · 2026-12-04

- **7,807** compiled Rust/WASM checks passed. A Node-admitted synthetic signed item produced **97,243** exact canonical bytes. The envelope writer passed item/grant wire-size, exact output capacity, undersized output, malformed and stale-output checks. The previous profile and Recovery Kit V1 artifact digests matched, and V1 framing passed **2,846** cases and **39** short/long header rejects.
- Isolated median signing time over 11 samples was **2.95 ms** before and **0.49 ms** after contiguous UTF-8 copying. The fixture uses compact synthetic input and excludes application ingress, readback and signing costs. Document CSP and Trusted Types middleware checks and all four frontend templates passed locally. [Current evidence](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#cross-platform-architecture-and-organization-signing)

## TypeScript/ESM and Rust SDK comparative security · 2026-12-04

- Node 22 and 24 passed browser worker input ownership and login/recovery proof cleanup. Existing vault lock, session change, recovery readback, Organization grant, registration policy and encrypted item-write checks passed on Node 24. Focused TypeScript and JavaScript syntax checks passed. The source-built offline reader retained a verified inline digest and restrictive CSP.
- Reverified the prior WASM artifact and reran **7,793** checks. A **97,112-byte** signing payload passed current Organization metadata and Ed25519 checks. The Rust candidate's **65,536-byte** bound precludes direct substitution. No authoritative runtime changes or new release artifacts were activated. [Comparative assessment](docs/security/zerokey-v2-milestone-02/COMPARATIVE_SECURITY_ASSESSMENT.md)

## Shared Rust Core hardening and staged callers · 2026-12-04

- **7,793** WASM checks, **2,846** V1 framing cases, **39** header-size rejects, **15** independent profile decisions and the RFC 9106 Argon2id tag with Node and Noble passed. Rust artifacts reproduce their prior digests. Default offline builder reproduced the existing reader digest.
- Generated profile admission passed the real Node vault policy and encrypted-write fixtures under isolated substitution. The built offline candidate passed CSP/hash inspection and ran the actual pre-read oversize rejection in the Node host fixture. Full-cost candidate decryption held at **799 MiB** available. Existing session, vault lock, Organization grant and worker fail-closed regressions passed on synthetic data.
- Frozen policy generation, independent Git-tree drift regression, Node 22 and 24 no-WASM parity, JavaScript syntax and strict TypeScript checks passed locally. The earlier guarded Edge and Noble/DB runs remain pending. [Evidence and next gates](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#security-hardening-and-isolated-application-substitution)

## Shared Rust Core frozen policy · 2026-12-04

- The source fingerprint, deterministic Rust/ESM/TS outputs and Git baseline comparison passed. A scratch Git fixture detected source-only, generated-only and coordinated policy/checksum changes. No-WASM conformance passed **3,366** profile cases and **16** Organization runtime boundary cases on Node 22 and 24.
- The **7,771-check** WASM suite passed, including full item, grant and member-key signing, bounded malformed input and verify-before-compile adapter checks. Recovery Kit V1 framing passed **2,846** cases plus **39** header-length rejects. Both public adapter and framing artifact hashes match the previous artifacts.
- Rust formatting, offline Cargo build and all-target Clippy with warnings denied, strict TypeScript and existing vault profile, signing, operation guard, recovery, grant, session and worker-admission regressions passed. Measurements and blocked native and browser gates are recorded separately. [Evidence](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#frozen-policy-and-sdk-integration-preparation)

## Shared Rust Core advanced isolation · 2026-12-04

- Node 24.23.0 executed **7,742** checks against Rust 1.94.1 WASM. Included 4,255 exact Organization signing-byte comparisons, three corresponding rejected inputs, 512 repeated malformed transport cases and explicit rejection cleanup. Scope and generation binding, migration readback, backup caps and profile adapter checks passed.
- `cargo check --offline --all-targets`, Clippy with warnings denied, the offline Cargo library build, `rustfmt --check`, strict TS adapter compilation and Node syntax validation passed. Existing Organization signature, wrapped grant, encrypted backup, vault operation and recovery commit regressions passed with synthetic inputs. The Windows native test executables await deferred toolchain installation.
- The bounded profile module is 519 bytes and has 128 KiB of linear memory. The matched Node workload measured 15.20 ms median for ESM, 17.51 ms for scalar WASM and 15.08 ms for batched WASM across 896,000 checks per sample. The separate guarded Edge profile check stopped at 699 MiB. The combined Noble browser/PostgreSQL run remains blocked by available RAM. Both release inventory hashes and both active Noble 2.0.1 lockfile versions were rechecked. [Evidence and reproduction](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#advanced-isolated-sdk-qualification)

## Final runtime candidate and privacy fixes · 2026-12-03

- Node 24.23.0 / ABI 137 / native Argon2id passed all 52 standard backend commands on separate attested SQLite fixtures, including the Admin readiness rerun after fixing a scratch source-document omission. The isolated SQLite prebuild opened an in-memory database. PostgreSQL runtime role and TLS were checked independently.
- Prefix-only public, authenticated and batch client request tests passed. The Redis integration test rejected legacy digest and extra fields, enforced the public rate limit, and passed TTL, cross-instance reuse, outage fallback and bounded retries.
- Installed React Router and React Router DOM both resolved to 7.18.5. The Node 24 TypeScript/Vite build, deployment headers and 308-entry bundle scan passed. Production lockfile audits returned zero advisories for both components. An isolated Edge session exercised patched three-domain navigation, organization selection, Admin role limits, auto-lock, both sign-out routes and session expiry.
- The owner-facing application remains on Node 22. A new protected restore, approved staged activation and private owner acceptance remain pending. [Consolidated verification](docs/security/zerokey-v2-milestone-01/FINAL_RUNTIME_INTEGRATION_REPORT.md)

## Argon2id provider and scheduling verification · 2026-12-02–03

- The pinned Node 24 runtime matched the official binary hash, RFC 9106 and the independent full-cost synthetic digest references. Focused verifier, compatibility and reserved recovery queue regression passed with the native provider. The frontend authenticated-readback regression rejected changed metadata, nonce and significant passphrase whitespace and confirmed the original recovery wrap still opened the same root after a profile upgrade.
- Actual loopback PostgreSQL HTTP registration, login and recovery-unlock load passed at one and five concurrent requests at the default server hash cost. The host memory guard stopped further load before ten. Secure frontend build, TypeScript, deployment headers and the 309-entry bundle scan passed.
- The final native-backed Edge and PostgreSQL fixture passed the two-account lifecycle, lost signup and reset responses, repeated recovery, both KDF upgrades, logout, fresh MFA and vault decryption. Recovery reset HTTP responses measured 2.24–2.53 seconds, versus 15.30–16.57 seconds with the earlier software-backed run.
- The final Node 22 suite passed 52/52 using the same test commands and separately attested fresh SQLite clones. Focused native tests passed under Node 24. The existing Node 22 SQLite binding fails the ABI probe under Node 24. Native PostgreSQL fixtures passed backup import/export, passphrase, recovery-key and root rotations, concurrent credential changes, rollback, historical profiles, repeated profile upgrades, restoration and database restart.
- Fresh disposable Redis checks passed reuse, expiry, 32-way coalescing, invalid-entry handling, outage fallback and retry policy. Isolated Edge confirmed the exact master-wrap digest using scratch RustCrypto and OpenPGP SIMD and scalar WASM. The backend npm production dependency scan returned zero, and the frontend reported one high and one moderate package finding. [Final evidence](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md)

## Owner recovery and browser session follow-up · 2026-12-02

- The owner’s full offline verifier screenshot recorded a same-root result. The other screenshot recorded a recovery-key-only result. The owner reported successful 2FA. Read-only local database counts showed zero enabled enrollments and zero successful MFA sign-in events at the time of the check.
- The disposable PostgreSQL `--browser-session` fixture passed sign-out from the account menu, Switch account from the vault lock screen, revoked session records, protected-route rejection and fresh sign-in. It also passed Auto-Lock Off with simulated elapsed time, foreground return before the enabled deadline, and lock after the enabled deadline.
- The frontend preference test passed delayed reads across edits, serialized overlapping writes and rejecting a response from a retired auth session. The auth session marker regression and targeted lint passed.

## Final recovery reliability verification · 2026-12-02

- Latest backend suite **52/52 passed** using separately attested disposable SQLite databases. Separate disposable PostgreSQL profile integration verified a storage-side mutation rollback, one committed revision across competing credential changes, account/root rotation and item decryption in a fresh backend after a database restart.
- Final registry and repeated-profile runs passed PostgreSQL identity uniqueness across generations, additive schema compatibility and successive KDF policies 2 and 3. Both policies preserved the original dual-secret authentication and item recovery. A fresh backend decrypted the original fixture item after the database restart.
- Frontend recovery commit, interrupted readback, repeated profile upgrade/root rewrap, signup breach-policy checks, TypeScript, lint, production build, deployment headers and a 309-entry bundle secret scan passed.
- The live backend queried a public synthetic range and populated actual TLS Redis in 9,430 ms. A separate process read the range in 32 ms with zero upstream calls. Disposable Redis cross-process reuse, expiry, 32-way coalescing, corrupt entry, outage, one bounded retry and upstream 429 behavior passed.
- Final serial Edge/PostgreSQL run passed both accounts, including the logout step that failed in the earlier concurrent run. Recovery preserved their note contents and existing MFA through a deliberately interrupted response, two KDF upgrades, one repeated recovery and both final fresh logins. Observed full recovery durations were 46.6–58.6 s. Reset API responses were 15.30–16.57 s. The earlier recovery-unlock HTTP 503 did not reproduce and its cause remains unconfirmed.
- Independent full-cost hash worker benchmark reached 25 callers. At 10 callers reset p95 was 60.66 s with no refusals. At 25 callers the 16-job queue saturated and returned 8 expected busy refusals with zero unexpected errors. Higher levels were skipped after saturation.
- Protected owner snapshot at revision 1 and root generation 1 verified as one account and one identity claim with matching independent envelope mirrors. The owner-only offline check, MFA, fresh login and decryption confirmation remain pending.

## Final browser acceptance and actual Plan B cutover · 2026-12-02

- `v2-recovery-final-b948b0e61dfb490b8b8f7a427856c966` passed the two-account Edge/Express/PostgreSQL lifecycle, including opening the actual note body, same-root checks, lost response reconciliation without duplicate reset, repeated recovery after upgrade, and final fresh-context MFA sign-in. Three default-cost reset responses: 18,021 / 15,232 / 15,178 ms, all HTTP 200.
- The authorized live transaction matched all pre-change table digests to the independently restored protected backup, deleted only the scoped disposable population, preserved registry metadata and two cooldown rows, and committed migration 007. Actual runtime role/TLS and all three schema columns verified; API/frontend started successfully. [Evidence and limits](docs/security/zerokey-v2-milestone-01/PLAN_B_LIVE_RESET_VERIFICATION.md)
- Final `npm run build:secure` passed: typecheck, 3,019-module production bundle, 309-entry secret scan and deployment header verification. Targeted ESLint passed for changed source and scripts. Slow-signup and interrupted-recovery regressions pass.
- The owner confirmed new signup and password import from another password manager. A read-only transaction on the dedicated PostgreSQL database verified one account, one identity claim, one matching V2 envelope pair, and 55 active vault items with 55 V2 item-key envelopes. Fresh owner sign-in, unlock and opening an imported entry remain pending confirmation.

## Focused historical Master Envelope investigation · 2026-12-02

- `verify-master-envelope-history.mjs --browser` passed historical source, current reader, retained minified workers, UTF-8/normalization, real worker/main-thread, native AES-GCM, mutated metadata rejection and cached/snapshot divergence checks. Owner secrets were never supplied to this test.
- Worker-constructor failure regression failed before the `deriveArgon2Bytes` fix and passed after. The same fallback preserves all work factors and personalization. Existing offline owner failure remains unresolved.
- Default server hashing measured 15,843 ms for recovery verification plus the replacement login hash. The former UI timeout was 12,000 ms. `verify-recovery-commit.mjs` passed exact readback, same-root, lost-response, new recovery proof, stale/tampered-profile and 4xx/cooldown rejection checks. CI includes it. Full real-browser recovery acceptance is still required before Plan B.
- Typecheck, frontend production build and bundle secret guard passed after the helper changes (3,019 modules, 309 scanned bundle entries). Targeted ESLint passed.
- Fresh diagnostic backup and independent restore verified 49 tables, 1,135 rows and 78 foreign keys. Reset/migration rehearsal rolled back and verified all pre-change table digests. Dedicated runtime PostgreSQL connected over TLS 1.3 at loopback port 5433; Redis at loopback 6380 validated TLS, named ACL, PING and cache-read permission while denying another namespace.
- Initial browser attempts hit the fixture's 85-second wait before the signup unlock screen, with no recorded error toast. The fixture wait was increased to cover the sequence of full-cost KDF operations. This alone is not a passing application result; the final receipt must explicitly pass.
- Follow-up acceptance exposed HTTP 503 at recovery-unlock before any reset, followed by a separate signup preparation wait failure. The signup non-cancelling timeout/retry pattern was corrected and a controlled-clock orchestration regression passes. Current typecheck and targeted lint pass. The full browser run remains pending; live reset/migration 007 have not been applied.

## Milestone 01 controlled migration preflight

- Signup readback and duplicate protection passed in disposable API tests. A synthetic change to the persisted nonce was detected before transaction commit on SQLite and PostgreSQL. Both threw and left user, material and envelope counts at their original values.

- Two independently generated accounts registered through ZeroKey in Edge on disposable PostgreSQL with migration 007. Both unlocked and authenticated the same root through the stored master and recovery envelopes. When the fixture lost the second registration receipt after commit, the app confirmed the existing profile through sign-in. PostgreSQL still contained exactly two users, two KDF profiles and two root envelope rows.

- Both encrypted notes remained readable after lock and unlock, signed-out session revocation in PostgreSQL, and TOTP sign-in from fresh browser contexts. The isolated lifecycle uses an in-memory clipboard, a fixture response for the external breach service and reduced server-side password-verifier and MFA recovery-code hashing costs. Client vault key derivation, authentication, persistence and recovery use the application code.

- Both accounts completed the recovery form, signed in with their new passphrases and existing MFA, and then performed a higher-cost KDF upgrade after action-specific TOTP step-up. Both original Recovery Keys still authenticated the same root and both original notes opened. The complete restricted-runtime run exited successfully. Earlier runs timed out or had an intermittent recovery reset failure. Recovery failure logs now report the phase and, if present, a validated Prisma error code. The intermittent failure's cause remains unconfirmed. Both redaction tests, the frontend production build and secret scan, targeted lint and profile-upgrade checks, and 1200 px signup and 390/1200 px Vault UI checks passed.

- A real browser downloaded an encrypted `.zkx` archive after TOTP step-up. The archive contained neither the note's title nor its body in plaintext. A second account uploaded the file, decrypted its preview, imported one note and opened it in the vault. Both accounts used a disposable PostgreSQL runtime login with the identity registry enforced.

- The owner reported `[master-envelope]` and then `[recovery-envelope]`. A live read-only comparison matched both wraps and derivation settings across the pinned profile, one pre-cutover SQLite backup and seven PostgreSQL backups. Synthetic Chromium passed the individual failure stages and opened synthetic legacy envelopes at the saved Argon2 work factors. [Failure evidence](docs/security/zerokey-v2-milestone-01/OWNER_RECOVERY_VERIFICATION.md)

- The saved Stage 1 owner verifier matched a fresh local build. Its CSP hashes, embedded dependency inventory, opaque snapshot pin and restricted Windows permissions were independently checked. Both owner checks failed at envelope authentication. The historical account's cause remains unresolved. [Stage 1 evidence](docs/security/zerokey-v2-milestone-01/OWNER_RECOVERY_VERIFICATION.md)
- The fresh complete backend run passed 52 of 52 with unchanged assertions and timeout limits. Successive wrapping policies passed full synthetic API upgrades on SQLite and PostgreSQL. The PostgreSQL rollout restored readiness after additive schema changes, preserved already encrypted records and passed restart checks. The offline Chromium recovery verifier passed its synthetic checks. [Final regression](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_REGRESSION.md)
- The current live baseline was read-only. The fresh protected PostgreSQL backup restored independently and matched source schema, rows and cryptographic envelope records. [Backup verification](docs/security/zerokey-v2-milestone-01/PROTECTED_BACKUP_RESTORE_VERIFICATION.md)

## 2026-12-02 cryptographic architecture milestone

- The [Milestone 01 results](docs/security/zerokey-v2-milestone-01/CRYPTOGRAPHIC_REGRESSION_TEST_RESULTS.md) record client cryptography, backup restoration, isolated recovery and the remaining acceptance checks.

## 2026-11-29 defensive audit

- Verified 13 focused backend contracts, ten synthetic Express control groups and the standalone hashing-worker suite. The vault integration suite passed encrypted writes, legacy envelopes, item and master rotation and active and archived item rewrapping. Isolated tests confirmed read-only Vault lists and step-up-gated maintenance.
- Disposable PostgreSQL applied migrations 001 to 005. Storage, billing, rollback and concurrent authentication cooldown passed.
- Frontend lint, production build, 73 UI checks and desktop and mobile browser fixtures passed. Browser fixtures verified the external icon preference. All 18 published TOTP test vectors passed.
- Gitleaks and exact configuration scanning confirmed matching credentials in historical audit material. Three working documents were redacted and their exact-match recheck passed. Release remains on HOLD. [Current audit and test boundaries](docs/security/audit-2026-11-29/SECURITY_AUDIT.md)
- Isolated backend checks recorded 23 passes and 29 unresolved failures across the 52 main scripts after the Admin step-up retest. The separate recovery test passed two credential rotations and decryption of the original fixture item. [Per-test evidence](docs/security/audit-2026-11-29/BACKEND_TEST_RESULTS.csv)

## 2026-11-28 actual database integration

- Verified 47 PostgreSQL tables, 85,665 rows, 77 foreign keys and a backup restore. Four authenticated route checks passed with synthetic session cleanup. A second backend hit Redis and ran with cache unavailable in a separate test. Warm cache requests passed at concurrency 16 with zero errors. [Phase 1 report](docs/security/PHASE_1_DATABASE_INTEGRATION.md)

## 2026-11-28 independent security audit

- The isolated API smoke test passed six control groups. Fresh 2,000-request comparison passed with zero observed HTTP assertion failures. PostgreSQL migration, Redis behavior and client lock lifecycle passed focused tests. Selected backend contracts passed 14 tests and the vault UI suite passed 72 checks.
- [Regression evidence](docs/security/audit-2026-11-28/SECURITY_REGRESSION_TEST_RESULTS.md) · [Performance comparison](docs/security/audit-2026-11-28/PERFORMANCE_TEST_REPORT.md) · [Release gates](docs/security/audit-2026-11-28/PRODUCTION_READINESS_REPORT.md).

## 2026-11-28 database read performance and Redis

- Applied and verified three indexes on the configured local SQLite database. They support notification recency, the account-deletion lookup performed during authenticated requests, and the legacy vault folder lookup. PostgreSQL 16 plan comparisons on synthetic data confirmed that the new indexes replace sorts on both notification queries and support the non-null folder lookup. The PostgreSQL migration passed on a disposable cluster.
- Ran 27,000 measured requests across nine local runs. Each run used 3,000 requests and 24 concurrent workers against actual authenticated Activity Summary, Activity, Notifications and Vault routes. The harness used four synthetic users, generated sessions and a test-only request budget. Every measured response passed status and payload assertions. The repeat control and final comparison was sequential.
- The first combined aggregate and parallel notification variant increased tail latency and was discarded. The final SQLite summary uses one parameterized statement with indexed subqueries. Its repeat p95 was 517.43 ms against a 680.66 ms control. PostgreSQL retained the indexed Prisma counts after the combined variant was slower. The final PostgreSQL run with new indexes recorded a 296.43 ms Activity Summary p95 against a 458.73 ms repeat control.

| Provider | Repeat control requests/s | Final requests/s | Notification list p95, control → final |
| --- | ---: | ---: | ---: |
| SQLite | 40.4 | 52.5 | 680.94 → 519.18 ms |
| PostgreSQL | 58.2 | 89.4 | 533.91 → 344.50 ms |

- A disposable Redis server verified reuse across independent cache instances, a 32-request burst coalescing into one upstream request, entry TTL, and fallback for corrupt entries and connection failure. Only public provider ranges were cached. The configured application has no Redis endpoint yet.
- The backend lockfile policy and database URL tests passed. The npm advisory check found no advisory for the newly added Redis client. It reported existing advisories for `body-parser` (high), `proxy-addr` (critical), and `qs` (moderate).
- These results describe the synthetic workload on the local machine. See the [migration and benchmark commands](database/postgresql/README.md).

## 2026-11-28 PostgreSQL cutover preflight

- PostgreSQL 16 accepted connections on the installed local service. An administrative connection requires authentication. The workspace contains no configured PostgreSQL URL or saved connection profile for this service.
- The ZeroKey API answered on port 5000 and the SQLite rehearsal backups and count reports were present. The database switch is pending selection of an authorized target and access to it.

## 2026-11-28 existing SQLite backup rehearsal

- Used SQLite's online backup to snapshot the configured local database and the authentication cooldown file. Both passed SQLite physical integrity checks. One organization root-anchor file was also copied.
- The original snapshot failed PostgreSQL's foreign-key enforcement and its insert transaction rolled back. Count-only checks against all 77 PostgreSQL foreign keys found 114 Admin rows for absent organizations. SQLite declared foreign keys on 109 of those rows. The legacy access-review table accounted for the remaining five.
- Created a new working copy and separated only those 114 rows. The original backup's SHA-256 remained identical and the working copy passed all 77 relationship checks. A synthetic test confirmed the preparation utility refuses to overwrite its source and rolls back unexpected dependent-row deletions.
- The final dry run checked 85,665 rows across 47 tables. This included 11,546 vault items, 11,449 item key envelopes and one hashed cooldown row. PostgreSQL returned all imported text values for checksum comparison. The comparison passed and all 47 tables were empty after rollback.
- This evidence covers the configured local dataset. A production cutover still requires a confirmed target and a fresh backup taken after pausing writes.

## 2026-11-28 PostgreSQL runtime and transfer

- Generated the PostgreSQL Prisma client from the canonical schema. Applied all four SQL files to a fresh PostgreSQL 16 fixture and passed the SQL verification.
- Started the actual ZeroKey backend on the fixture. Concurrent authentication requests returned the expected limit and `Retry-After`. Separate limiter instances shared the same bucket and maintained escalation across the tested cooldown periods.
- The PostgreSQL Admin-store suite verified incident and reviewer filters, invalid legacy JSON, timestamp normalization, persona assignments, approvals, secret references and billing. It also passed with a runtime role that has no schema-write permissions. The SQLite URL and HTTP throttle regression checks passed.
- Access Review, Incident, Dual Control, Admin Secret Store and Billing Webhook endpoint tests passed on both database providers. The Access Review fixture now uses independent reviewers and checks that pending decisions block completion.
- Rehearsed rollback and commit from a synthetic SQLite database and authentication sidecar. Read back identical encrypted values, the vault owner reference, booleans, millisecond timestamps and the hashed cooldown. Reapplying to the populated target was rejected.
- Existing-data reconciliation, representative transfer timings, managed TLS connectivity and production deployment remain open. See the [PostgreSQL release instructions](database/postgresql/README.md).

## 2026-11-28 PostgreSQL SQL foundation

- Applied the [three ordered SQL files](database/postgresql/README.md) to an empty PostgreSQL 16 fixture. The rollback-only test checked item ownership, tied timestamps, ciphertext preservation, session expiry and revocation, direct and group permissions, audit isolation, local month/DST boundaries, UTC defaults and invalid arguments.
- A separate fixture database restored from a PostgreSQL dump and passed the same suite. The restored database contained 46 public tables, five query functions, and zero synthetic user rows following rollback.
- The two SQLite URL compatibility tests passed. Existing app traffic and data were outside the fixture.

## 2026-11-28 production database architecture assessment

- The SQLite URL contract passed two tests, including canonical path handling and deliberate rejection of a PostgreSQL URL.
- The synthetic external root-contract backup cycle and the client encrypted backup round-trip passed. PostgreSQL migration, infrastructure recovery and production secret/telemetry inspection remain open.
- See the [evidence and release gates](docs/security/ZEROKEY_PRODUCTION_DATABASE_ARCHITECTURE.md) for the scope and verification limits.

## 2026-11-28 vault and signup follow-up

- `node scripts/verify-vault-signup-fixes.cjs` passed in a disposable Edge profile. Verified the signup export gate, wrong and matching keys and encrypted PDF generation at 1200px. Verified item details, clipboard confirmation, copy icon size, two saved website URLs and browser preference persistence at 1200px and 450px.
- `node scripts/verify-organization-vaults.cjs` passed with mock data. The item UI explains absent shared-key support and disables writes, while browsing, history and restricted-state recovery continue to work.
- `node --experimental-strip-types scripts/verify-organization-grant.mjs` passed. The isolated grant can be signed, wrapped, opened and verified. The working app still lacks the provisioning and item-write integration needed to enable the feature.
- `npm run build:secure` passed with the final changes, including TypeScript, the Vite production build and deployment security-header checks.
- The older `verify-vault-ui.cjs` suite stops at a stale source assertion for `encryptExportPayload`, which the existing Import/Export implementation replaced with `encryptVaultBackup`. The focused tests avoid that unrelated dependency.
- An isolated default-profile Argon2id sample took about 13 seconds with the local JavaScript implementation. The browser fixture does not measure live authentication latency.

## Browser verification follow-up

| Check | Outcome | Evidence |
| --- | --- | --- |
| `frontend/scripts/verify-ui-polish-browser.cjs` in headless Microsoft Edge | Passed | Four offline component scenarios passed. At 390 px, vault empty state, security review and notifications rendered without JavaScript errors or horizontal overflow. At 1100 px, the refresh control handled one click. Synthetic fixtures covered the selected components. |
| Production frontend build served locally for a signed-out browser smoke check | Blocked | Edge did not reach the temporary local HTTP server. A direct request to that same localhost fixture reproduced the environment's `EACCES` connection failure. |
| Isolated frontend route smoke check in headless Microsoft Edge | Passed | The release-mode fixture reused the app entry point and routes with an in-memory router and network connections disabled. At 390 px, the login form rendered, its create-account link opened signup, and the Zero-Knowledge and Encryption Architecture guide rendered. At 1000 px, opening the vault signed out redirected to login. No uncaught JavaScript errors or horizontal overflow occurred. HTTP reloads, deployed policy and signed-in backend flows remain unverified by this check. |
| Public deployment hostname cross-check | Blocked | The original audit's `zerokey.com` and `api.zerokey.com` serve a spatial intelligence product. The public check could not open `app.zerokey.com`. No verified password-manager deployment URL was identified. |
| Frontend default CSP and production closeout target selection | Passed | Vercel, Netlify, Cloudflare and Nginx templates now allow same-origin connections by default. Refreshed build artifacts and verified root assets and SPA rewrites. The mocked PowerShell check confirms the closeout uses an explicit HTTPS URL and blocks live verification when the target is missing. |

## 2026-11-27 checkpoint

| Check | Outcome | Evidence |
| --- | --- | --- |
| Billing and breach primitives with production CORS, transparency, TOTP and vault validation | Passed | Nine tests passed. Only mocked HIBP responses and synthetic inputs were used. |
| `node tests/billing-webhook-settlement-check.js` | Passed | Fresh disposable SQLite database and in-process Express. Verified old signing key acceptance, full payment, duplicate receipt handling and normalized persistence. Socket-based execution hit `EACCES`. |
| `node tests/vault-emergency-remediation-check.js` | Passed | Fresh disposable SQLite database. Verified vault counter repair, successful single-use action grant and one owner notification for repeated emergency retrieval. Fixture setup was corrected for the device label and the wait-window start time. |
| `node scripts/reindex-email-lookup.js` and `--apply` | Passed | Disposable legacy row. Dry-run reported one candidate and zero writes. Apply updated one row, and the repeat found zero candidates. |
| `node tests/security-audit-regression-check.js` | Passed | Updated the check to require indexed email lookup and prohibit the removed full-table fallback. Raw webhook signature comparison remains checked in its new module. |
| Frontend lint, TypeScript app compilation and fresh scratch production bundle | Passed | The final frontend lint and TypeScript checks passed after replacing the stale master-passphrase consumers. Fresh scratch output used root assets and omitted eager PDF/canvas preloads. |
| Frontend and backend lockfile policy | Passed | DOMPurify is explicitly declared, and the frontend lockfile was refreshed offline. Both lockfiles passed policy. |
| `npm.cmd run build:secure` and `node scripts/verify-deployment-routing.cjs` in `frontend` | Passed | Full production build took 82 seconds. Verified refreshed frontend CSP templates, deploy rewrites, root assets and production preview exclusion. |
| `node --experimental-strip-types frontend/scripts/verify-organization-grant.mjs` | Passed | A synthetic browser grant wrapped and reopened the same vault key. The backend verified the issuer signature. |
| `node tests/access-review-decision-check.js` | Passed | An incomplete review remains open. An independent reviewer can record a decision and close the completed review. |
| Registry lookup for `@simplewebauthn/server` | Blocked | `ENOTFOUND` for the npm registry. External SCA confirmation and the WebAuthn dependency are still pending. |

## 2026-11-26 checkpoint

Checkpoint 2026-11-26. Commands ran against the working tree using Node.js 22.18.0 and npm 10.9.3 unless specified.

| Command or check | Outcome | Evidence and limits |
| --- | --- | --- |
| `npm.cmd run lint` in `frontend` | Passed | ESLint exited 0. |
| `npm.cmd run build -- --outDir <temporary-directory>` in `frontend` | Passed | TypeScript build and Vite production bundle passed. Vite transformed 2,991 modules in 94 seconds. The existing `postbuild` also refreshed deployment header artifacts in `frontend/dist`. |
| Final `node node_modules/vite/bin/vite.js build --configLoader native --outDir <temporary-directory> --logLevel warn` | Passed | The built entry uses root assets, contains no PDF/canvas vendor preloads, and includes the SPA fallback. Automatic chunking resolved the cycles seen while testing manual vendor groups. |
| `node scripts/verify-security-headers.cjs` and `node scripts/verify-deployment-routing.cjs` in `frontend` | Passed | Verified deployment header templates, root assets, rewrites and production preview exclusion. |
| `node --test tests/database-url-check.js tests/org-item-envelope-migration-format-check.js tests/org-v3-member-key-registration-check.js tests/organization-session-scope-check.js tests/totp-time-step-check.js tests/vault-item-write-validation-check.js tests/production-cors-contract-check.js` in `backend` | Passed | 9 tests, 0 failures. The CORS test exercises the Express pipeline in process. |
| `node --test backend/tests/remediation-primitives-check.js` | Passed | 3 tests, 0 failures. A production-profile verifier hash and check took 18.8 seconds combined. A scheduled timer ran while hashing was in progress. The other tests cover signing interoperability and public HTTPS URL configuration. |
| `node tests/security-audit-regression-check.js` in `backend` | Passed | The initial run expected bounds directly in the route. The check now verifies delegation to the shared encrypted-field validator and checks both published bounds there. |
| `node node_modules/prisma/build/index.js validate` in `backend` | Passed | Used `DATABASE_URL=file::memory:`. Confirms SQLite schema syntax. |
| `node scripts/verify-lockfile-policy.cjs --project backend` and `--project frontend` | Passed | Both lockfiles satisfied the checked-in source and integrity requirements. |
| `npm.cmd audit --omit=dev --audit-level=high --fetch-retries=0 --fetch-timeout=10000` in each package | Blocked | Registry lookup returned `ENOTFOUND`. Both commands exited 1. Current advisory status remains unresolved. |
| PowerShell parse of `scripts/security-prod-closeout.ps1` | Passed | The parser returned zero errors. |
| `& ./backend/tests/security-ops-script-check.ps1` | Passed | Mocked notifications probe and closeout verified credential headers, argument handling, and environment restoration. The first run exposed a test capture bug and unset environment restoration edge case. Both were corrected before the passing run. |
| `NODE_ENV=production node backend/scripts/seed-tested-account.js` | Passed | Expected exit 1 before loading the Prisma client. |
| `node backend/scripts/verify-org-ops-readiness.js --production` with an explicitly false required security flag | Passed | Expected exit 1. The named false flag appeared in the failures alongside other missing settings. |
| `node scripts/migrate-totp-replay-column.js --apply` twice in `backend` | Passed | Both runs used a disposable SQLite database. The existing row remained, its new column was null, and `PRAGMA integrity_check` returned `ok`. |
| `git diff --check` | Partial | Focused changes passed. The entire dirty checkout includes whitespace in generated Prisma types and other pre-existing edits. |

Runtime coverage is limited to isolated checks and fixtures. Full backend CI, desktop and mobile workflows, provider integrations, hardware passkeys, production throughput, DNS/CDN, PostgreSQL and migration rollback sign-off remain pending. Local socket binding was denied by the environment during platform verification.

## 2026-11-29 vault icons, navigation and TOTP

- verify-vault-authenticator.mjs passed all 18 RFC 6238 Appendix B vectors across SHA-1, SHA-256 and SHA-512. Additional checks cover 6/8 digits, custom periods, time rollover, normalized Base32, malformed padding and lengths, URI rejection and hostname-only favicon addresses.
- verify-vault-icons.cjs passed in Edge with actual public SoundCloud, Wikipedia and Stack Overflow icon downloads. Verified image CSP, no-referrer policy, fallback after an image error, source changes and absent lookups for draft/local addresses.
- verify-vault-signup-fixes.cjs passed signup at 1200px and vault flows at 1200px and 390px. Checks include readable sidebar dimensions, filters, multiple full URLs, imported passwordless item editing, encrypted-field payload construction and reopened custom TOTP settings. This suite uses fictional data with mocked API/cryptography boundaries.
- All 73 verify-vault-ui.cjs checks passed. All frontend source and CSS parsed. Focused TypeScript lint passed. The repository ESLint configuration excludes JSX, so Vault.jsx was covered by the parser and browser checks.
- Deployment CSP checks passed for Netlify, Nginx, Vercel and Cloudflare. These allow the dedicated icon image host and keep the existing connection policy.
- Production TypeScript and Vite build passed, including security-header artifacts. The Vite stage took 1m 30s. Evidence is in runtime/vault-build-final.log.
- Review used the real icon component and public provider, plus isolated vault fixtures. Authenticated customer vaults and third-party OTP accounts remain untested. External icons depend on provider availability and disclose the requested domain to that provider.

## 2026-11-29 live secret cutover checks

- Dedicated PostgreSQL passed live TLS certificate identity and restricted-role checks. A fresh protected backup matched an independent restore across 47 tables, 85,738 rows and 77 validated foreign keys. The restore verifier was stopped.
- Dedicated Redis passed live TLS, named ACL, application cache put/read and expiry. The separate legacy service on port 6379 accepted unauthenticated plaintext locally.
- The read-only rotation stopped at the email integrity gate. Additional read-only checks documented 65 email exceptions and one organization private-metadata format exception inherited from the original SQLite snapshot. Live replacement and post-cutover authentication were not run.
- Local Git hooks, exact source, artifact and log scans, log hygiene and frontend deployment-header checks ran. Pre-push correctly blocked outstanding history findings. [Live verification report](docs/security/secret-remediation-2026-11-29/LIVE_CUTOVER_VERIFICATION_REPORT.md)

## 2026-11-30 legacy integrity checks

- Synthetic PostgreSQL and SQLite fixtures passed on known legacy lookup repair, preserved monitored-email relationships, normalized identity collision detection, and all-or-nothing refusal for unexplained indexes and unreadable envelopes.
- PostgreSQL passed the revised rotation regression, including independent restore, rollback, session renewal and logout, prelogin, recovery, TOTP, and byte preservation for legacy client organization metadata.
- Live services passed TLS and scoped-access checks during this investigation. The original protected SQLite snapshot independently reproduced unresolved legacy rows. Live rotation, reindex and session invalidation remained blocked. [Details](docs/security/secret-remediation-2026-11-29/legacy-recovery/CRYPTOGRAPHIC_COMPATIBILITY_TEST_RESULTS.md)

## 2026-11-30 staged live secret rotation

- The independent test fixture rotated scoped keys with deliberately unreadable email, verified the protected payloads, and preserved email and verifier fields.
- The installed configuration passed fresh-process PostgreSQL TLS, Redis TLS and named ACL, new session HMAC, settings for durable cooldown and human-code verification, three TOTP readbacks, API health, and unauthorized vault and CSRF rejection. Account sign-in and vault unlock with an actual user credential remain pending. [Verified results](docs/security/secret-remediation-2026-11-29/legacy-recovery/LIVE_SECRET_ROTATION_REPORT.md)

## 2026-11-30 final identity and session checks

- Passed the stale-cookie and session-generation regression, focused frontend type and lint checks, and PostgreSQL fixture for concurrent verifier upgrades, rollback, retirement, email generation, recovery and session behavior.
- The localhost login page responded 200 and the session check returned 401 for an unsigned request. Existing PostgreSQL TLS and Redis TLS passed. Live owner sign-in and tab-switch verification are pending. [Evidence](docs/security/secret-remediation-2026-11-29/FINAL_IDENTITY_VALIDATION.md)

## 2026-11-30 historical identity recovery checks

- Synthetic SQLite and PostgreSQL passed the scoped historical account repair, including missing archive and collision refusal, conditional updates, preserved timestamps and verifier fields, and authenticated readback. The PostgreSQL suite additionally passed backup restore, concurrent lock refusal, rollback, session flows, verifier upgrades, TOTP replay rejection and recovery.
- The live PostgreSQL dump matched an independent restore across 47 tables, 85,751 rows and 77 foreign keys. Applied two verified live email repairs. The account projection excluding the email ciphertext and lookup, account and vault counts, and observed active session count matched. The read-only identity stage and verifier retirement checks continued to reject unsafe cutover.
- Production configuration regression passed with both generation labels present and rejected their absence. The production CORS contract, local exact-value source scan, log hygiene check and synthetic activity log redaction check passed. [Results and limitations](docs/security/secret-remediation-2026-11-29/HISTORICAL_IDENTITY_RECOVERY.md)

## 2026-11-30 database integrity and test isolation

- PostgreSQL and SQLite account-integrity checks covered three normalized duplicate forms, eight concurrent attempts for one identity, three concurrent distinct identities, three HTTP registration requests and two simultaneous Admin access-review writes. Rejected writes preserved the original records. The separate PostgreSQL registry test matched a native COPY stream, rejected stale backup evidence and a wrong key, and verified runtime role restrictions and cross-generation uniqueness.
- Protected PostgreSQL restore matched 47 tables, 85,751 rows and 77 foreign keys. Live role, TLS and Redis ACL checks passed. Separate Redis port 6379 answered unauthenticated PING and remains a distinct unresolved service. Live lookup plan used the existing account digest index.
- Isolated Recovery E2E and emergency package flows passed. The emergency fixture now verifies a real action-specific step-up challenge and retains the approval and wait-window assertions. The owner confirmed live sign-in, vault unlock and tab switching without unexpected expiry. [Database verification report](docs/security/database-integrity-2026-11-30/FINAL_PRODUCTION_READINESS_REPORT.md)
- Evaluated all 52 backend checks across isolated groups and targeted retests. The latest result was 26 passed and 26 failed. Pending membership now checks the actual organization-session denial and asserts that no session row was created. Invite webhook checks verify public HTTPS and redacted logging. [Outstanding test names and assertions](docs/security/database-integrity-2026-11-30/DATA_INTEGRITY_REGRESSION_RESULTS.md)

## 2026-11-30 authorized test-data and identity cutover

- Independently restored both live backups. Verified pre-cleanup totals of 47 tables, 85,756 rows and 77 validated foreign keys, then post-cleanup totals of 47 tables, 1,116 rows and 77 validated foreign keys. Both rehearsed transactions rolled back and reproduced the starting digests.
- Applied the authorized cleanup and live identity cutover. Confirmed 54 owner vault items, an active identity claim, the restricted PostgreSQL runtime grants and TLS, three rewrapped email fields and zero legacy lookup dependencies. Both application endpoints returned HTTP 200 after restart. [Cutover evidence](docs/security/database-integrity-2026-11-30/AUTHORIZED_TEST_DATA_CUTOVER.md)
- Re-ran disposable PostgreSQL registry, concurrency, protected restore, migration, TOTP and recovery tests. The isolated SQLite checks passed current-generation registration, Admin identity proxy and emergency access ownership. Dedicated Redis TLS and ACL checks and disposable Redis expiry and outage checks passed. The owner verifier remains on the previous generation pending interactive sign-in.

## 2026-11-30 MFA sign-in follow-up

- Disposable PostgreSQL accepted the original authenticator enrollment after wrapping-key rotation and restart. The same test checked replay, single-use recovery, concurrent verifier migration, session renewal and revocation, and protected restore.
- Disposable SQLite passed MFA challenge binding, expiry, concurrent verification, replay and recovery checks. The separate isolated recovery workflow verified vault decryption after two rotations.
- TypeScript and 33 enrollment and authentication checks passed. Live PostgreSQL recorded a successful TOTP login, 54 encrypted vault records, and the owner's verifier migration. The post-unlock upgrade flow left zero legacy verifiers. The previous verifier pepper was removed from active configuration and the backend passed its restart health checks. [Evidence](docs/security/database-integrity-2026-11-30/LIVE_TOTP_VERIFICATION.md)

## 2026-12-01 standard backend rerun

- The initial run passed 26 of 52 checks. The full post-fix run passed all 52. Each command ran on a separately attested SQLite target.
- The full PostgreSQL fixture passed registration collisions, approval concurrency, billing receipt idempotency, email integrity, protected restore, session and TOTP cases. The route policy guard and redacted source credential scan passed independently. [Full backend results](docs/security/database-integrity-2026-11-30/BACKEND_REGRESSION_REPORT.md)
- After tightening notification ownership, the second full backend rerun passed 52 of 52 checks. The 19 signed-in tenant and resource scenarios passed on both database adapters. The API admission matrix and startup policy drift assertions passed in SQLite. [Tenant and API results](docs/security/database-integrity-2026-11-30/API_TENANT_ISOLATION_REPORT.md)

## 2026-12-03 one-code 2FA settings verification

- The Node 24 native backend, disposable PostgreSQL and Edge passed actual Settings disable with a fresh OTP and, in a separate enrollment, with one unused backup code. The setup OTP was rejected on reuse. No duplicate dialog appeared, the enabled status updated after one submit, and logout completed.
- TypeScript, targeted ESLint, 33 enrollment checks and the secure frontend build passed. The published Settings bundle and five live route guards matched the rollout checks. PostgreSQL TLS and dedicated Redis TLS/ACL passed after activation. [Live update](docs/security/zerokey-v2-milestone-01/FINAL_RUNTIME_INTEGRATION_REPORT.md)
- The final Node 24 native integration check passed on disposable SQLite. It verified the challenge's session binding, login OTP replay rejection, backup-code rotation and rejection of the replaced code, disable with one valid backup code, and revocation of the other session while preserving the current session.

## 2026-12-03 Milestone 01 closure verification

- Two comparable Edge/PostgreSQL repeats passed registration, passphrase recovery, fresh MFA login, decryption of the original synthetic note, KDF upgrade, both-envelope verification and logout. Both issued one successful reset and recorded browser KDF, native worker, PostgreSQL and host timings. [Focused performance evidence](docs/security/zerokey-v2-milestone-01/MILESTONE_01_PERFORMANCE_VARIABILITY.md)
- The deployed Node 24 native Settings build passed the dedicated SQLite TOTP integration and 254 API admission scenarios. The current 310-entry bundle secret scan and source syntax checks passed. Live route status, the fingerprint of the served Settings bundle, restricted PostgreSQL TLS and dedicated Redis TLS/named ACL were verified. Private owner confirmation remains a separate Milestone 01 gate. [Decision](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md)
- The latest aggregate readback scoped session and MFA evidence to the account holding the 56 active vault items. Two sessions had been issued and one revoked. No active enrollment or successful MFA sign-in was recorded for that account on the current release. Private item decryption and backup custody are recorded from owner confirmation. [Owner checklist](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md#private-owner-acceptance)

## Milestone 02 remaining Argon2id provider evaluation · 2026-12-04

- The expanded Rust core passed **2,402** Node/WASM differential and boundary checks across ten contract groups. Clippy compiled the Rust native tests with warnings denied. Windows native execution remains blocked by missing MSVC linker and SDK. The measured serialization and call overhead supports keeping direct in-process ESM for the current browser profile check. [Module-level results and reproduced bridge costs](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md)

- Shared Rust Core V1 framing qualification passed **2,846** Node 24.23.0 TS/WASM differentials plus **39** direct Rust header-length cases. Header, salt and nonce bytes matched exactly. The standalone `no_std` test probe is 3,808 bytes and starts with 1,114,112 bytes of WASM linear memory. `cargo check --all-targets`, Clippy and format checks passed. Native unit test execution is blocked by missing Windows `link.exe`. [Probe and reproduction](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#recovery-kit-v1-experiment)

- The extended Noble 2.4.0 loopback/PostgreSQL regression passed recovery rollback and retry, credential transition, pending MFA invalidation, root rotation and same-item decryption after restart. The full staged Edge run started with 1,728 MiB free and stopped at 694 MiB under the 700 MiB guard before its first signup. [Passing receipt and browser rerun procedure](docs/security/zerokey-v2-milestone-02/NOBLE_2_4_0_QUALIFICATION.md#extended-postgresql-regression-and-remaining-browser-gate)

- Resumed Noble 2.4.0 qualification passed all ten exact vectors including the 256 MiB boundary, Edge SIMD/scalar and no-WASM worker paths, cancellation, scheduler cleanup and offline V1 reader CSP. A real loopback recovery lifecycle passed against disposable PostgreSQL, including old-session rejection and same-item decryption after restart. The full combined Edge lifecycle stopped before signup at 624 MiB free. The new 44,649-file stage matched its inventory and passed 5 HTML routes, 26 module hashes, 6 protected routes and the missing-asset 404 check. The original 2.0.1 package's complete file inventory and Node executable also passed verification. [Updated qualification](docs/security/zerokey-v2-milestone-02/NOBLE_2_4_0_QUALIFICATION.md)

- The isolated pinned Noble 2.4.0 candidate passed lockfile integrity, historical source envelope checks, bidirectional V1 kit and backup compatibility, server verifier and backup-code checks, OpenPGP bridge native parity and source worker cancellation. It rebuilt an evaluation offline reader. Runtime browser and full vector coverage require more RAM. [Noble 2.4.0 qualification](docs/security/zerokey-v2-milestone-02/NOBLE_2_4_0_QUALIFICATION.md)

- The guarded Node/V8 synthetic run verified OpenPGP, Verus, PHC WASM, both locally built `argon2-rust` variants and both Noble versions against Node native. RustCrypto rejected the 33-byte recovery context and OpenPGP kept the short legacy input outside its supported KDF path. Recorded CPU, process RSS, WASM memory and available cleanup evidence. No candidate was added to the release. [Candidate matrix and raw receipts](docs/security/zerokey-v2-milestone-02/ARGON2_REMAINING_PATHS.md)
- The standalone Noble 2.4.0 candidate passed the actual reader script's synthetic no-WASM/no-worker fixture, including native V1 decryption, wrong passphrase, malformed file, Clear, pagehide and no fetch. The source-level worker admission/cancellation regression passed separately. Candidate real-browser policy and performance qualification remain open. [Offline fixture receipt](runtime/milestone-02-argon2-alternatives-inputs/run-0ab83fd8562e4f02ac45ae398898b233/noble-offline-vm.json)

## Milestone 02 resource qualification · 2026-12-04

- The guarded sustained backend fixture sent one four-request wave. All requests passed, with a peak queue of 2, two workers, one recovery worker and zero unexpected failures. Available memory reached 699.1 MiB, stopping further dispatch. The exact 44,389-file inventory verified before the run. The Windows process-role sampler reconciled its role breakdown with the aggregate on a known process. [Partial sustained evidence](docs/security/zerokey-v2-milestone-02/RESOURCE_QUALIFICATION.md#guarded-sustained-backend-check)

- Exact staged OpenPGP and Noble workers each matched the native 64 MiB recovery vector three times. The matched Edge lifecycle fixtures completed two repetitions each against the same packaged Node 24 and disposable PostgreSQL, with phase-level CPU, working set, private commit, queue and latency evidence. OpenPGP lowered KDF-heavy latency and CPU. Working-set and private-commit peaks did not move in the same direction. Both packages passed single-account tab lock and retry, encrypted backup/export restore, and offline kit opening. [Resource report](docs/security/zerokey-v2-milestone-02/RESOURCE_QUALIFICATION.md)
- The exact packaged workers each emitted zero stale replies after forced termination and passed native parity after restart. The Node worker admission regression passed queue bounds and stale-output wiping. The higher-headroom API run completed 1/1, 5/5, 10/10 and 18/25 ordinary login/recovery requests with seven intentional `SECRET_HASH_BUSY` responses at the last wave, with zero unexpected failures. Higher waves stopped under the existing capacity policy. [API capacity](runtime/milestone-02-resource-capacity-headroom-9f50d5eee2dc43c299a6ad0e01eda8/auth-http-load.json)
- Independent synthetic accounts independently admitted 2/2 tab unlocks under the 828 MiB guard. Noble took 9,287 ms at 932 MiB before dispatch and OpenPGP took 1,135 ms at 1,003 MiB. Final diagnostics found zero matching disposable processes. [Noble receipt](runtime/milestone-02-independent-unlock-noble-119c158335e64b839d61a8aa0126/independent-unlock-capacity.json) · [OpenPGP receipt](runtime/milestone-02-independent-unlock-openpgp-a81d7ead57bf4ae6863ca8ad401b/independent-unlock-capacity.json)

## Milestone 02 final local hardening · 2026-12-04

- Guarded Organization item/version reads, keyed Admin tenant state, and corrected the initialization race that could clear a freshly fetched Admin approval queue. A targeted synthetic Edge run held Alpha’s response, switched to Beta, verified the first request was cancelled, and delivered the old response without changing Beta’s state. Scoped Node fixtures exercised replacement reads, vault lock/key-generation retirement and exact historical GCM framing, including a 16-byte nonce.
- Actual authorized route fixtures on disposable SQLite covered six tenant scenarios. The current key-grant retrieval path returned `409` for a retained legacy grant and `404` for a user from another tenant. The stored row stayed byte-for-byte unchanged. The runtime Node 22 fixture matched the checkout’s native SQLite ABI. The Node 24 source tests separately passed browser/backend secure-grant interoperability and legacy metadata compatibility.
- Recovery and KDF changes now use one authorized readback path on uncertain responses. The focused tests cover a single committed mutation, retained cooldown, exact encrypted profile/root verification, and retired Account or page scope. The 270-route API inventory check passed.
- TypeScript and the distinct optimized frontend build passed. The bundle scanner inspected 310 entries. The original 44,057-file package inventory hash stayed fixed. The new reader and both WASM binaries match the previously qualified artifact bytes. [New frontend shell](runtime/milestone-02-final-technical-web-94ff7e4ff6714c5f948b6eea75414941/index.html)
- The updated 44,389-file package matched all file hashes and the Node 24.23.0 executable. Candidate and rollback each passed an 802-entry bundle scan. Real packaged Node 24 and disposable PostgreSQL passed five HTML routes, 21 module hashes, missing-asset `404` and six protected-route checks in each direction. The new HTTP-only harness kept browser load and owner state outside these checks. [New package](runtime/milestone-02-technical-ready-package-343e78fd6bc6402c8d478ddb3c67bd54/crypto-release-inventory.json) · [Candidate](runtime/milestone-02-technical-ready-http-3a8a1948682149ccb0840be9b6473312/packaged-http-smoke.json) · [Rollback](runtime/milestone-02-technical-rollback-http-cb9332d20d1946258ae9eeeeb9ac3284/packaged-http-smoke.json)

## Milestone 02 engineering qualification · 2026-12-04

- Firefox 153 with the compiled OpenPGP app and disposable PostgreSQL passed encrypted item creation and decryption, scoped Organization/Admin navigation, manual/automatic vault lock, sign-out, cross-tab revocation and expired-session handling. A separate run verified active test TOTP, challenge consumption, one new session, one matching success event and item decryption. MFA UI checks exercised seven viewport equivalents. [Firefox session timing](runtime/milestone-02-firefox-session-6fceb544d1854b20b32b969fa6b38f3d/lock-logout-timing.json) · [Firefox MFA receipt](runtime/milestone-02-firefox-mfa-audit-6b88de21ff0446b28076b3760fd33182/release-mfa-audit-result.json)
- Two further Firefox accounts passed compiled signup, separated browser contexts, fresh MFA and independent offline same-root verification after recovery and after KDF upgrades submitted through Settings. Interrupted signup and recovery responses reconciled, and the first account recovered again after upgrade. Both accounts decrypted their original item after fresh MFA. This test exercised default recovery hashing. [Firefox lifecycle receipt](runtime/milestone-02-full-firefox-recheck-fb6fac16f1f34c67b26cdf6b4c6a7dbf/browser-lifecycle-result.json)
- Windows Playwright WebKit 26.5 passed compiled signup, the seven-viewport MFA/backup-code UI matrix, fresh TOTP and vault decryption. This host cannot run Safari. The retained Noble rollback frontend also passed fresh TOTP and item decryption against the current API with a new disposable database. [WebKit receipt](runtime/milestone-02-webkit-mfa-ead8e183641b40ed99314bfad78545c4/release-mfa-audit-result.json) · [Noble rollback receipt](runtime/milestone-02-retained-noble-mfa-08df6ce5c1ef473c9abb1b9c4e463658/release-mfa-audit-result.json)
- Exact prepared-profile readback passed targeted validation, inconsistent signup rollback, concurrent KDF upgrade/passphrase change/recovery and a fresh process opening the same encrypted item after a PostgreSQL restart. Two protected synthetic archives each passed archive hash and database identity checks after independent restoration. Existing browser regression also verified recovery after an interrupted response. Worker admission rejected integrity failures and stale results and passed cancellation, restart and bounded queue checks.
- The runnable backend, compiled web candidate and rollback web tree were staged together. Node 24 inventory verification matched 44,057 artifacts and the executable. The staged package passed five HTML route checks, sixteen served JS module hashes, a missing-asset 404 and six protected routes against its disposable API. The two web trees passed 637-entry bundle scans after retaining compatible assets. The previous frontend/backend pair separately matched all 1,279 entries in its local staging receipt and passed fresh TOTP, matching session and audit, and encrypted item decryption on its own disposable database. [Package inventory](runtime/milestone-02-final-engineering-stage-353cc78301fd4022ae4ecf803ab44459/crypto-release-inventory.json) · [HTTP smoke](runtime/milestone-02-package-switch-aa51208375a44538b9539924b5e96c6d/packaged-http-smoke.json) · [Previous pair receipt](runtime/milestone-02-previous-pair-5b00f979974b44f3bf0ea3b21e7406a2/release-mfa-audit-result.json)
- The packaged Firefox session run switched between two actual accounts within one browser context. The second account saw an empty vault and the expected `404 ORG_NOT_FOUND` for the original tenant. The first account signed back in and decrypted its original item. The concurrent unlock guard required 828 MiB and observed 771 MiB at dispatch. The serial unlocks, both logout paths, session expiry and second-tab cleanup passed. [Account and tenant switch receipt](runtime/milestone-02-package-switch-aa51208375a44538b9539924b5e96c6d/lock-logout-timing.json)
- The packaged API completed its one-request recovery workload at unchanged work factors with no failure, 1,266 ms process CPU and 304.6 MiB peak process RSS. Available host memory dipped to 695.9 MiB, below the 700 MiB floor, so the fixture stopped before the next wave. Earlier equivalent source testing completed a five-request mixed login/recovery wave. [Package load receipt](runtime/milestone-02-package-load-recheck-c351aef651cc4a3f932ba3c775847291/auth-http-load.json)
- The Windows host reported 7,955 MiB total RAM. The OpenPGP packaged resource test stopped before repeat one at 684 MiB free. Serial runs observed 255 MiB for OpenPGP and 441 MiB for retained Noble at the 700 MiB guard. No packaged run collected complete matched process-memory samples. [First packaged resource receipt](runtime/milestone-02-package-resource-0463b3a0e9144f148850c840ccbfb013/controlled-performance.json) · [Serial OpenPGP receipt](runtime/milestone-02-idle-resources-openpgp-275167678d094b16ab298e90513ad145/controlled-performance.json) · [Serial Noble receipt](runtime/milestone-02-idle-resources-noble-b5ce6f4315be4be3b73299235f9add61/controlled-performance.json)
- Reader and package signature verification share one detached trust mechanism. An ephemeral signer verified the actual built reader and all staged package files. Substitution between the two artifact roles and mismatched release IDs were rejected. The approved external signer, independent trust distribution and protected owner rollback backup remain release requirements. [Signed-package qualification receipt](runtime/milestone-02-package-trust-4eaa8fec93d24a57b9df093683001d75/synthetic-qualification.json) · [Operational acceptance](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md)
- Firefox 153 and Windows WebKit 26.5 ran the exact staged, signed-fixture reader with its unchanged CSP. Both opened an independent native kit, rejected the wrong passphrase, cleared keys after cancellation and page hide, and attempted zero HTTP requests. Firefox ran in offline mode. WebKit blocked HTTP routes to preserve file navigation. [Reader evidence](docs/security/zerokey-v2-milestone-02/RECOVERY_KIT.md#offline-reader-and-verification)

## Milestone 02 roadmap reconciliation · 2026-12-04

- TypeScript, focused ESLint, and the 308-entry candidate bundle scan passed. The current/rollback trees both passed 637-entry scans and actual Edge checks for their own and the retained entry workers. [Staged inventory](runtime/milestone-02-roadmap-rollback-dcbaa8b0943f431fb13db57ae8d21b37/staged-file-inventory.json)
- Integration hardening, vault encryption, and vault security behavior passed on separate disposable SQLite fixtures. Current Node 24/PostgreSQL passed profile changes, root rotation, restore, credential concurrency and decryption after restart. Organization native key registration/signatures and Personal Vault framing admission tests passed.
- Firefox 153.0 matched Node native on the packaged OpenPGP worker and exact recovery context. The offline reader opened the independent native file and passed wrong-passphrase, Clear and page-hide checks while offline. Both current reader builds match SHA-256 `bd274bf792dddc8acffb3bb7cbf40096bc77ee0a2abcf9a0717f4540017c5f01`. Detached signature qualification verified the built reader with an ephemeral signer and rejected altered bytes, manifest, signature, signer or release. [Recovery Kit results](docs/security/zerokey-v2-milestone-02/RECOVERY_KIT.md)
- Actual compiled frontend and API passed scoped Personal Vault, Organization and Admin navigation, item decryption, both sign-out routes, second-tab vault clearing and expired-session handling. A separate compiled MFA run verified the challenge, new session, enrollment and one TOTP success audit row and decrypted the test item. The final UI matrix used seven desktop, mobile and zoom-equivalent viewports. [Session timing receipt](runtime/milestone-02-release-session-c4e09f920f744fe89bc6f5e3e9eeef55/lock-logout-timing.json) · [TOTP receipt with built HTML hash](runtime/milestone-02-release-audit-receipt-3138b9556f5f4e0b9c3d0dd454789d83/release-mfa-audit-result.json)
- The protected resource reruns stopped before the first workflow, with 552 MiB free for OpenPGP and 444 MiB for Noble. The 700 MiB admission floor stayed enabled. Firefox full-workflow, Safari and physical mobile remain unverified. No Android device was attached to the test host. [OpenPGP admission receipt](runtime/milestone-02-roadmap-resources-openpgp-11b272ffe421417a9bb480ec20357712/controlled-performance.json) · [Noble admission receipt](runtime/milestone-02-roadmap-resources-noble-9957bf68a9f54da2b30c53881ff864b2/controlled-performance.json)

## Milestone 02 shared contracts · 2026-12-03

- Shared envelope admission, legacy profile read, exact committed-profile checks, recovery commit reconciliation and repeated KDF upgrades passed. Real Edge and disposable PostgreSQL passed encrypted and manual signup, MFA, independent root verification, post-upgrade recovery and interruption reconciliation on the shared contract. [Lifecycle receipt](runtime/milestone-02-shared-contract-pg-4aee76a19fd04d0db2648b18ed16d646/browser-lifecycle-result.json)
- Organization client-generated signature passed the Node verifier. Other organization, vault or member bindings and stale grant revisions were rejected. PostgreSQL session scenarios passed scoped Personal Vault, Organization, and Admin navigation. Admin no-decrypt and action authorization checks ran on disposable data.
- Recovery Kit framing rejected 2,727 malformed inputs ahead of passphrase validation. Native interoperability, offline opening and cleanup passed. Candidate bundle passed its scan and the bundled OpenPGP worker passed local MIME, CSP and native parity. [Staged source/build manifest](runtime/milestone-02-supply-chain-3a7f2d1343f0489e9919450bf678fefa/candidate-pair-sha256.json)
- npm production-only advisory checks reported zero matches for both lockfiles. CycloneDX SBOMs cover 193 frontend and 123 backend components. The separately vendored OpenPGP package was queried by name and version in OSV with zero returned matches. [Supply-chain evidence](runtime/milestone-02-supply-chain-3a7f2d1343f0489e9919450bf678fefa)
- The native Node 24 disposable SQLite run passed 50 of 52 commands. Both source-only checks that needed the sibling frontend in the scratch tree passed on the corrected native Node 24 rerun. TypeScript and focused ESLint passed. [Backend run](runtime/milestone-02-contract-regression-8eab4a23624c48b4b6c577c52377e405/backend-suite.json) · [Source checks](runtime/milestone-02-contract-regression-8eab4a23624c48b4b6c577c52377e405/source-checks-recheck.json)
- The newest candidate and Noble rollback each retained the other's hashed assets. Current and retained bootstraps reached their own Argon2 workers and matched the native 33-byte-context result in Edge. Both resulting bundles passed a 637-entry secret scan. [Rollback details](docs/security/zerokey-v2-milestone-02/ARGON2_COMPATIBILITY_REFINEMENT.md#staged-frontend-and-rollback)
- The candidate's PostgreSQL profile regression deliberately changed a stored master nonce after the write. The transaction rolled back before commitment and the original vault item decrypted. Successive profile upgrades preserved recovery, a three-way credential race committed one revision, and fresh backend processes recovered and decrypted the same item after PostgreSQL restart. The focused exact-wrap test runs in CI. [Candidate pairing](runtime/milestone-02-supply-chain-3a7f2d1343f0489e9919450bf678fefa/candidate-exact-upgrade-pair-sha256.json)
- Native PostgreSQL HTTP auth passed 1/1 and 5/5. The latter wave combined login and recovery and observed 417.7 MiB server-process peak RSS and 464.3 MiB minimum available host memory. The existing safety floor stopped larger waves. The final HTTP-only fixture disables an unrelated frontend dependency scan. [Load receipt](runtime/milestone-02-final-mixed-auth-5ee17e95473a40b7891363cdf7fe0478/auth-http-load.json)

## Milestone 02 Recovery Kit checkpoint · 2026-12-03

- Actual Edge and disposable PostgreSQL passed encrypted and manual setup, wrong-file and passphrase rejection, fresh MFA, item encryption/decryption, interrupted signup/reset reconciliation and repeated recovery after KDF upgrade. The normal build uses OpenPGP, with an explicit Noble benchmark and rollback build. Edge SIMD and forced Chrome scalar matched independent Node outputs for approved sign-in, historical recovery, Recovery Kit and two-lane upgrade inputs. Compiled candidate and staged rollback workers passed byte parity, asset hash, MIME and worker-only CSP checks. The isolated rollback and candidate retained 164 and 167 immutable assets in opposite directions and both scanned 472 entries after retention. [Provider evidence](docs/security/zerokey-v2-milestone-02/ARGON2_COMPATIBILITY_REFINEMENT.md)
- Node native and the application codec interoperated in both directions. Tampered header and payload, wrong passphrase, unsupported framing, oversized/truncated input and authenticated malformed keys were rejected. Edge and Chrome opened an independent synthetic file offline, cleared keys on page hide, discarded a result canceled by Clear, and issued no resource loads.
- The Edge signup fixture passed manual confirmation at the desktop viewport and the encrypted path at the mobile-sized viewport with a stubbed registration endpoint. A download-ready kit and a mismatched reopened file kept registration gated. Reopening the matching file enabled one registration. The fixture uses the production kit codec and synthetic account keys.
- TypeScript, focused ESLint and the isolated Vite build passed. The emitted offline reader hash matched the standalone tested build and the bundle scan covered 305 entries. [Format and results](docs/security/zerokey-v2-milestone-02/RECOVERY_KIT.md)

## Milestone 02 browser provider checkpoint · 2026-12-03

- The later refinement passed eight vectors and two bidirectional envelope checks for both the Microsoft Rust WASM build and the OpenPGP browser build in Edge and Chrome. That includes the unchanged 33-byte recovery context. An independent Node 24 calculation matched the exact context and showed that truncation changes the output. Median isolated Edge recovery derivation was 8,596.1 ms for Noble, 1,208.9 ms for Microsoft and 667.5 ms for OpenPGP with full linear-memory cleanup. [Provider refinement](docs/security/zerokey-v2-milestone-02/ARGON2_COMPATIBILITY_REFINEMENT.md)
- The updated worker admission fixture passed bounded queueing, startup fallback, no retry of dispatched failures, restart and stale-output wiping. TypeScript, focused lint, recovery profile upgrade and interrupted commit regressions passed. Chromium recovered the same upgraded root after reload through the browser worker. The running application still uses Noble.
- A second locked Microsoft WASM build matched the first artifact byte for byte. The isolated Vite build with the updated Noble worker passed its 302-entry bundle secret scan.
- Edge SIMD and Chrome scalar passed the OpenPGP linear-memory scan after a successful result, an injected exception after a real mixing write, and a subsequent correct operation in the same worker. The focused cleanup runs neither measure latency nor cover worker termination or temporary JavaScript buffers. [Cleanup evidence](docs/security/zerokey-v2-milestone-02/ARGON2_COMPATIBILITY_REFINEMENT.md#independent-compatibility-and-worker-verification)

### Earlier comparison

- Node 24 TypeScript, focused ESLint, recovery profile upgrades and committed-recovery reconciliation passed with the shared Noble browser helper. The locked RustCrypto WASM artifact reproduced the same SHA-256 in two separate Cargo target directories.
- Fresh Edge and Chrome verified the RFC 9106 reference vector and application-shaped profiles. Rust matched seven supported cases and rejected the existing recovery profile's 33-byte associated data. OpenPGP matched all eight, passed both envelope checks and exposed residual derived blocks that the isolated worker cleared after every operation. A matched five-sample Edge run measured the per-profile speedup under heavy host load. [Measurements and limits](docs/security/zerokey-v2-milestone-02/BROWSER_PROVIDER_EVALUATION.md)
- The isolated preview served a retained hashed WASM module byte for byte with its correct MIME and cache headers. Unavailable assets returned `404` and a same-name collision was rejected. The isolated production build passed all deployment header checks and a 302-entry secret scan. The deployed browser provider remains Noble.

## 2026-12-03 MFA evidence reconciliation

- Controlled live acceptance passed on the corrected release. The owner verified private sign-in, TOTP, vault unlock and imported-item decryption. The authoritative event matched one issued challenge and one new unrevoked session after the window opened. The owner's last-login state advanced, TOTP remains enabled and all 56 V2 item envelopes are present. [Final acceptance](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md)

### Earlier reconciliation checkpoints

- Localhost final cutover passed the candidate, rollback and live checks for five HTML shells, 16 current or retained module hashes, correct cache and JavaScript responses, a plain missing-asset `404` and six guarded API routes. The first attempt exposed an idle PostgreSQL pool assumption. The prior pair was restored successfully, and the corrected activation observed a PostgreSQL TLS session from the application, TLS 1.3 with the restricted role and Redis TLS with a named ACL. Node 24.23.0 passed the native provider self-test and the Organization workers stayed paused.
- Live Edge rendered the expired-challenge screen, cleared the fictional expired metadata and returned to the password sign-in form. With the sign-in module blocked in the isolated browser, the error screen stayed on the same document. Unblocking the module and clicking Reload restored sign-in. Both checks submitted zero authentication requests. The live Activity route hash matches the reviewed server-only action policy. After deployment, the redacted database count remains 56 active items, 56 V2 envelopes and one complete TOTP enrollment. The final private sign-in and imported-item read are pending. [Live release evidence](docs/security/zerokey-v2-milestone-01/MILESTONE_01_MFA_RECONCILIATION.md)

- The staged Node 24 build passed TypeScript, Vite, deployment header checks and the bundle scan. After retaining compatible assets from the two prior builds, the combined 637-entry bundle passed the secret scan. The isolated preview served the current consolidated sign-in module and the exact historical module hash from the screenshot as JavaScript. An unknown asset returned `404`, and the authenticated 2FA status route still returned `401` without a session. The live frontend still served its previous build at verification time.
- The updated real Edge and disposable PostgreSQL sign-in test passed the authenticator screen and the backup-code screen at seven viewport and scale configurations, including an effective 320-pixel viewport and a 400% zoom-equivalent viewport. A fresh TOTP then advanced the enrolled time step, consumed the challenge, issued one session, wrote one authoritative success event and unlocked the encrypted fixture note.
- A separate Edge layout fixture rendered the actual Settings components for disabled, QR/manual setup and confirmation, enabled management, and backup-code display. It also rendered both sign-in methods. All six states passed overflow checks at all seven widths and zoom-equivalent scales.
- The separate full Settings management reruns encountered intermittent disposable registration failures before reaching 2FA, including a durable-throttle transaction error. The earlier real Settings test passed one-code disable with TOTP and with a backup code, and rejected TOTP reuse. The current layout and fresh MFA sign-in results above come from completed runs.
- All 73 UI and 33 enrollment checks passed. Read-only owner verification confirmed a complete re-enrollment and newly issued login challenges. The owner reported that the 2FA screen opens. The post-re-enrollment owner sign-in still awaits a successful audit event. [Reconciliation and current status](docs/security/zerokey-v2-milestone-01/MILESTONE_01_MFA_RECONCILIATION.md)

- A focused Node 24 native, Edge and disposable PostgreSQL check passed real signup, TOTP enrollment, logout, fresh MFA login, transaction-bound consumption and cleanup of the login challenge, one session issuance, one TOTP success audit event, and fixture-note decryption. Independent browser Settings verification passed two enrollments and two disables with one server audit row per operation after removing the redundant client activity writes. Targeted lint and 33 enrollment/security checks passed.
- Read-only inspection of the live PostgreSQL primary traced the unique account holding 56 encrypted items. The retained audit preserved five server-shaped enrollment and five disable rows plus paired browser activity. Neither local account had a retained fresh MFA challenge or verification audit event. The source audit-attribution correction is verified in isolation. The reported owner sign-in still requires origin and time correlation. [Reconciliation evidence](docs/security/zerokey-v2-milestone-01/MILESTONE_01_MFA_RECONCILIATION.md)
