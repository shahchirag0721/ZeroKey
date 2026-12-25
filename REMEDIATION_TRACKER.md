# ZeroKey remediation tracker

### M02 passkey removal and worker dependencies - 2026-12-25

[Q07 P1 local fixes](docs/security/zerokey-v2-milestone-02/PASSKEY_CONSISTENCY.md#q07-passkey-removal) on modified `c0456db` address removals after a session ended and success despite a missing history write. Both SQLite and PostgreSQL verified rejection of retired sessions and atomic rollback with a fresh grant required for retry. Independent source review found no blocker. The [Q08 website fixtures](docs/security/zerokey-v2-milestone-02/PASSKEY_CONSISTENCY.md#q08-website-worker-dependencies) now verify the main and worker import paths separately. The installed checkout Axios mismatch, Prisma tooling findings, browser and operational acceptance remain open. Cloud testing is paused. M02 stays ACTIVE / HOLD.

### M02 recovery cancellation integrity - 2026-12-25

The [cancellation review](docs/security/zerokey-v2-milestone-02/RECOVERY_CANCELLATION.md) records two local fixes after `7b50366`. Invalid selectors could cancel all active recovery challenges. A session or grant retired during a request could still authorize cancellation. The handler now validates scope and checks current authorization under the account lock. SQLite and PostgreSQL verified both fixes. The Login integration also covered each ordering of reset and cancellation once. No automatic replay occurred. The isolated dependency graph reproduced the prior lock. Tooling advisories and browser, sanitizer and operational acceptance remain open. M02 stays ACTIVE / HOLD.

### M02 recovery and rotation consistency - 2026-12-25

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud paused. M03 has not started. [Results](TEST_RESULTS.md#m02-recovery-and-rotation-consistency) and [scope and review](docs/security/zerokey-v2-milestone-02/RECOVERY_READBACK.md).

| Finding | Local verification | Remaining work |
| --- | --- | --- |
| Q07 recovery challenge · high priority | Locked profile and verifier checks prevent stale issuance. A verified conditional bcrypt migration succeeds. | Further cancellation and real lifecycle coverage |
| Q07 reset and both rotations · medium priority | Revalidated stored rows before writes. Intervening migrations survived each 409 and fresh retry. | Nonempty vault rotation under contention and broader roles |
| Q05–Q08 Login recovery integration | One reset after a lost acknowledgement. A changed readback was rejected. Shared launcher verified package identity and location. | Browser and device checks, builder advisories and independent release review |

### M02 conditional upgrade and Settings integration - 2026-12-25

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud paused. M03 has not started. [Results](TEST_RESULTS.md#m02-settings-upgrade-and-lost-responses) and [review](docs/security/zerokey-v2-milestone-02/SETTINGS_READBACK.md).

| Finding | Verified locally | Remaining work |
| --- | --- | --- |
| Q07 KDF preflight state · medium | Recheck both rows under lock. Four independent changes preserved on each database configuration, valid upgrade committed once. | Wider concurrent workflows and independent review |
| Q05–Q07 Settings acknowledgement loss | Actual API and compiled Rust verifier reconciled the stored profile. Altered response rejected without caching. | Browser, CSP, live lifecycle and cancellation evidence |
| Q08 dependency drift | New Settings builds enforce the isolated lock-matched frontend tree. The existing checkout installation still contains Axios 1.21.1. | Two aligned builder advisories remain in the retained 57. Qualify a compatible parent and review release inventory. |

### M02 Personal Vault profile status and readback - 2026-12-25

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud paused. M03 has not started. [Results](TEST_RESULTS.md#m02-personal-vault-profile-status-and-website-readback) and [files, severity and review](docs/security/zerokey-v2-milestone-02/WEBSITE_PROFILES.md).

| Issue | Local outcome | Remaining evidence |
| --- | --- | --- |
| Q07 KDF status · medium | Missing or older envelope versions no longer override independent wrap metadata. 21 HTTP observations passed. | Broader workflow and concurrency scenarios |
| Q05–Q07 readback integrity · medium | ESM and Rust share a frozen copy of the verified fields. Changed inputs, malformed self-matches and false root results covered. | Exact website builds in browsers, lifecycle and device checks |
| Q06 and Q08 interoperability | Synthetic historical upgrade passed in both Noble directions. Two PostgreSQL lock pairs matched previous receipts. | Independent archive review, builder advisories and approved release evidence |

### M02 scoped invite transactions and checkout dependencies - 2026-12-25

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud paused. M03 has not started. [Results](TEST_RESULTS.md#m02-scoped-invite-rollback-and-lock-waits) and [evidence](docs/security/zerokey-v2-milestone-02/INVITE_SCOPE.md).

| Coverage gap | Local observations | Open work |
| --- | --- | --- |
| Q07 scoped interruption | Group, member, permission, event and notice changes rolled back. One read-only assignment persisted on retry with no direct key grant. | Further roles and multi-resource workflows |
| Q07 competing invitation decisions | Both orders confirmed using actual PostgreSQL lock waits. The first transaction committed and the other received 409. | Wider concurrency, browser and sustained workloads |
| Q08 compact checkout compatibility | Two 92-package PostgreSQL fixtures on Node 24. Both aligned lock pairs preserved. | Build-tool advisories, independently reviewed release and rollback |

### M02 invite cancellation, rollback and driver comparison - 2026-12-25

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud paused. M03 has not started. [Results](TEST_RESULTS.md#m02-invite-cancellation-and-acceptance-rollback) and [evidence](docs/security/zerokey-v2-milestone-02/INVITE_COMMIT.md).

| Issue | Local disposition | Outstanding evidence |
| --- | --- | --- |
| P2 cancellation recorded expiry as revocation | Guarded expiry and live transitions verified before and after listing and with a deadline change. | Actual contention and wider role coverage |
| Interrupted acceptance | Existing transaction rolled back and retry persisted one membership, event and notice. | Additional scoped assignments and interleavings |
| Reduced PostgreSQL runtime compatibility | Exact 95-package comparison passed with both pg versions. | Build advisories, release packaging, independent review |

### M02 invite routing and PostgreSQL-only comparison - 2026-12-25

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud paused. M03 has not started. [Results](TEST_RESULTS.md#m02-invite-routing-and-deadline-checks) and [evidence](docs/security/zerokey-v2-milestone-02/INVITE_ROUTING.md).

| Issue | Local disposition | Outstanding evidence |
| --- | --- | --- |
| Historical email lookup missed invite notification | Unique address verified. Muted, ambiguous and mismatched cases suppressed. | Wider identity rotation and delivery scenarios |
| Rejection decided before transaction | Expiry at transaction entry produces one expiry event and zero rejection notices. | Further concurrent invite transitions |
| SQLite dependencies in PostgreSQL comparison | 131 to 95 packages in a dedicated HTTP fixture. Offline npm and Node 24 verified. | Retained development advisories, independent review and release package validation |

### M02 activity persistence, notification snapshots and runtime comparison - 2026-12-25

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud testing paused. M03 has not started. [Results](TEST_RESULTS.md#m02-activity-and-notification-consistency) and [evidence](docs/security/zerokey-v2-milestone-02/FEED_CONSISTENCY.md).

| Issue | Local disposition | Outstanding evidence |
| --- | --- | --- |
| Activity creation and scan recording acknowledged failed inserts | HTTP 500 and no row on failure. A successful retry inserted one row. | Real notification paths and broader application scenarios |
| Stale summary alert and inconsistent inbox badge | One time window, deterministic sorting and consistent reads passed on both engines. | Load, browser and additional concurrent scenarios |
| Redundant full client in isolated API package | Generated clients ran with their declared runtime utility. Both separate locks matched offline npm. | Full package and rollback qualification, 57 prior development advisory IDs |

### M02 device history and runtime identity - 2026-12-24

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud testing paused. M03 has not started. [Results](TEST_RESULTS.md#m02-device-history-and-reviewed-package-checks) and [case details](docs/security/zerokey-v2-milestone-02/DEVICE_HISTORY.md).

| Issue | Local disposition | Outstanding evidence |
| --- | --- | --- |
| A busy device displaced another device's trust history | Per-device aggregation passed on both database engines and Prisma versions. | Browser presentation and production-scale query cost |
| The snapshot accepted a changed input pair | Build and runtime digests checked independently before output. Verified module identity and binding checks. | 57 prior development advisory IDs, independent package review and release acceptance |

### M02 organization session overlap and signed device trust - 2026-12-24

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud testing remains paused. M03 has not started. [Cases](docs/security/zerokey-v2-milestone-02/SESSION_OVERLAP.md) and [results](TEST_RESULTS.md#m02-session-overlap-and-aligned-postgresql-results).

| Issue | Local disposition | Remaining evidence |
| --- | --- | --- |
| Stale organization admission and inconsistent revoke response | Serialize first admission and return the stored revocation time. | Multi-client scheduling, broader roles and session workflows |
| Trust write silently failed | Require persisted trust and current device checks. Dispatch alerts after commit. | Browser interaction and intended delivery verification |
| Aligned driver compatibility | Verified a 132-entry runtime on two fresh installations with pg 8.23.1. | Resolve the outstanding development-tool pins and verify the intended package |

### M02 logout, session rotation and signed devices - 2026-12-24

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud testing paused. M03 has not started. [Local results](TEST_RESULTS.md#m02-session-lifecycle-and-pg-compatibility) and [scope](docs/security/zerokey-v2-milestone-02/SESSION_DRIVER.md).

| Finding | Local evidence | Outstanding work |
| --- | --- | --- |
| Failed logout and device removal returned success | Database failures roll back. Signed actions now count committed personal revocations. | Concurrent device operations and browser sign-out behavior |
| Inconsistent personal and organization session history | Linked sessions retire in the same transaction. The roster preserves prior timestamps and reads legacy rows. | Wider role and organization coverage |
| PostgreSQL driver prerequisite | Both isolated driver versions passed 28 PostgreSQL requests each with Prisma 7.4.2. | Aligned toolchain, 57 previously recorded development IDs, release packaging and independent acceptance |

### M02 account lifecycle and runtime dependencies - 2026-12-24

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud testing paused. M03 has not started. [Verified behavior](TEST_RESULTS.md#m02-account-scheduling-and-dependency-verification) and [case details](docs/security/zerokey-v2-milestone-02/ACCOUNT_LIFECYCLE.md).

| Finding | Local result and remaining evidence |
| --- | --- |
| Q07 P1 schedule, revocation and rollback | Two overlapping authenticated requests wrote two notifications. Device count was returned as session count. The existing account lock now protects scheduling, personal and organization revocation and challenge retirement. Controlled overlaps and rollback passed. Broader multi-client contention remains open. |
| Q07 P1 account transitions | Cancellation could report success after another call removed the request. Login and recovery could finish after scheduling. Rechecked the request and verifier, and serialized device and challenge creation. Both engines passed the focused lifecycle checks. Complete browser and role coverage separately. |
| Q08 P2 development dependencies | Current locked runtime isolation now works for local API checks. The CLI and adapters remain available to the established checkout build. Nine stable Prisma 7 parent pairs were checked. Both flagged child pins persist. Keep the 57 checkout IDs open until compatible updates and a fresh assessment. |

### M02 preference writes and isolation - 2026-12-24

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. No M03 work. [Results](TEST_RESULTS.md#m02-preferences-and-dependency-isolation) and [review](docs/security/zerokey-v2-milestone-02/PREFERENCES_RUNTIME.md).

| Finding | Verified local change and open work |
| --- | --- |
| Q07 P1 preference overwrite | Two sessions could restore stale security and notification settings. The handlers now upsert only accepted changes. Settings sends edited fields, merges queued updates and discards superseded preference refreshes. Both database engines and simulated client requests passed. Verify browser behavior across actual devices. |
| Q07 notification and provider scenarios | Checked opt-out, opt-in, invitation access, read ownership and idempotence, partial results, provider errors, retry and cache recovery in four configurations. Continue role and resource isolation, error, cancellation and redaction assertions. |
| Q08 P2 frontend dependency | New moderate Axios match cleared by 1.23.0 on the updated frontend lock. Refresh dependencies in clean builds. Older packages retain their recorded inputs. |
| Q08 P2 dependency verification | CLI-free SQLite and PostgreSQL comparison passed in the isolated 132-package graph. Reject missing manifest or lock digests and unexpected module resolution. Review stable Prisma parents for the 57 checkout findings including both aligned tool IDs. Independent package and release assurance remains open. |

### M02 invitation and passkey review - 2026-12-23

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. No M03 work. [Evidence](TEST_RESULTS.md#m02-invitation-and-passkey-workflows) and [findings](docs/security/zerokey-v2-milestone-02/INVITE_PASSKEY.md).

| Finding | Result and open work |
| --- | --- |
| Q07 P1 passkey removal history | The DELETE handler ignored a zero-row write after a competing removal. Conditional success and event count verified with separate fixture grants on both databases. No change to disabled WebAuthn ceremonies. |
| Q07 organization scenarios | Bootstrap, invite scope, acceptance, expiry, cancellation and rejection checks passed across three configurations. Grant delivery, broader role checks and device evidence remain open. |
| Q08 P2 advisory report | Reject malformed package rows, report exclusions, preserve ranges and count distinct URLs. The current four-lock review retains 57 IDs including two on aligned tools. Keep exact parent pins pending a compatible fix or reviewed migration. |

### M02 PostgreSQL API qualification - 2026-12-23

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. M03 has not started. Cloud paused. [Test results](TEST_RESULTS.md#m02-postgresql-api-and-prisma-runtime-comparison) and [scope and implementation](docs/security/zerokey-v2-milestone-02/POSTGRESQL_API.md).

| Item | Resolution and remaining work |
| --- | --- |
| Q07 P1 retry integrity | PostgreSQL now has focused coverage on both Prisma versions for preserved secret revocation time, replacement history, concurrent revocation, member status, offboarding audit and residual cleanup. Keep full role and failure coverage open. |
| Q07 P1 fixture isolation | The SQLite environment proof alone did not identify the connected client. An additional connection check rejects a different file. PostgreSQL checks are bound to a new loopback-only cluster and the attested client. Negative and positive fixtures passed locally. |
| Q08 P1 dependency separation | Added a locally verified 132-package runtime for API checks. Reject stale inputs and unexpected source paths that could shadow dependencies. The 262-package omit-only install includes both flagged tools. Hold promotion pending compatible parents, intended packaging verification and independent review. |

### M02 API scenario and dependency review - 2026-12-23

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. Cloud paused. M03 has not started. Section 58 remains 11 complete, seven partial, one pending and one blocked. [Execution](TEST_RESULTS.md#m02-api-scenarios-and-dependency-refresh) and [findings, files and commands](docs/security/zerokey-v2-milestone-02/API_SCENARIOS.md).

| Item | Disposition and next evidence |
| --- | --- |
| Q07 P1 retry integrity | Admin secret revocation and organization member removal preserve their first transition. Overlapping revocations, sequential offboarding, residual cleanup and event counts passed on isolated SQLite. Check PostgreSQL separately. |
| Q07 P1 scan selection and P2 provider reporting | Reject malformed target input before lookup and report incomplete checks accurately. Both API workflows passed. Dashboard TypeScript and lint passed. User interaction remains open. |
| Q07 P3 cleanup | Removed unreferenced Admin and Organization helpers and redundant dashboard operations. Explicit public response fields and independent approval passed locally. Removed the unused bcrypt writer and logger bindings. Historical readback, ordered checks and logger failure handling passed on synthetic inputs. Continue role, failure and cancellation coverage. |
| Q08 P1 dependency review | Updated frontend tooling, removed backend nodemon and changed two in-range pins. Current checkout has 57 development matches including nine high. Preserve the older aligned graph separately. Next qualify a supported parent set, then verify packaging, provenance and independent review. |

### M02 local website and package review · 2026-12-23

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. M03 has not started. Section 58 stays at 11 complete, seven partial, one pending and one blocked. [Execution record](TEST_RESULTS.md#m02-local-website-and-packaged-postgresql-http-checks) · [Detailed findings](docs/security/zerokey-v2-milestone-02/LOCAL_PACKAGE.md)

- **Low, public build metadata.** Three source and target pairs included local paths. Header artifact generation now emits relative paths with optional deterministic time. Two synthetic tests and both actual builds verified the fix. Live deployment unverified.
- **Medium, HTTP attribution.** The first candidate and rollback measurement files had identical counts and hashes. The launcher and child now check the selected entry against the actual response. Fresh local receipts are distinct. Stricter lock and generated-schema checks passed offline.
- **High priority, dependency separation.** Physical tree checks and static-only frontend packaging passed for the isolated 4,675-file PostgreSQL inventory. Packaging excludes CLI, Studio, Effect, mysql2, Vite and the Node 22 SQLite binding. The retained Vite finding and two aligned build-tool findings stay open. Review a compatible parent set and qualify the exact intended package independently before promotion. No security control, production configuration or release authority changed.
- Cloud testing paused. Outstanding provenance, role and failure scenarios, archive review, exact browser tracks, native sanitizers, platforms, Redis, trust, restore, activation and private acceptance remain open.

### M02 aligned dependency review · 2026-12-23

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. M03 has not started. Section 58 remains 11 complete, seven partial, one pending and one blocked. [Local results](TEST_RESULTS.md#m02-aligned-dependencies-and-additional-local-checks)

- **Critical development-server finding.** Retained Vite 7.3.7 is affected by [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7). Avoid network exposure. Only the isolated aligned candidate has the tested 7.3.8 fix. Full website and release qualification remain pending.
- **High build dependency and isolation risk.** In the aligned candidate, npm optional peer installation included Prisma CLI and both flagged tools even with development dependencies omitted. [Runtime projection](scripts/m02-runtime-snapshot.mjs) and fresh separate installs verified their absence. Of the earlier 78 IDs, 77 no longer match. Effect 3.20.0 and a newly reported mysql2 3.24.4 match remain pinned by Prisma tooling. Keep both open. Require compatible parent resolution and independent packaging review.
- **Regression scope.** Additional role-based group mutations, historical backup edge cases and 7.4.2 to 7.10.1 disposable database readback passed with no new application defect. [Commands and limitations](docs/security/zerokey-v2-milestone-02/ALIGNED_QUALIFICATION.md). Prioritize reviewing the package split, missing source receipts and remaining local behaviors. Cloud testing paused. Independent release, platform, sanitizer, runtime and owner gates unchanged.

### M02 local continuation · 2026-12-23

M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. [Section 58](docs/security/zerokey-v2-milestone-02/ACCEPTANCE_MATRIX.md#section-58-individual-completion-gates) remains 11 complete, seven partial, one pending and one blocked. Cloud testing paused. M03 has not started.

- **Admin incident correctness, medium.** The SQL reader applied creation defaults to an absent result. `backend/admin/adminIncidentService.js` now returns null on a missing row or ID. Missing lookups and tenant-bound existing reads passed on disposable SQLite.
- **Admin signing availability, low.** Three `backend/routes/admin.js` export paths reported internal failure for absent configuration. They now return 503 consistently. Both absent and ephemeral signer assertions passed. No unsigned export or weaker control was introduced.
- **Regression evidence, partial.** The [focused results](TEST_RESULTS.md#m02-focused-local-continuation) reconcile the remaining 85 Organization, 74 Admin and 26 other routes. Each of 270 has scoped evidence. Positive state transitions, member roles, faults and concurrency remain incomplete. Shared Unicode, legacy envelopes, damaged-copy behavior and synthetic V1 decryption passed. Independent corpus review and exact-release restores remain mandatory.
- **Build and supply chain, open.** The locked Windows UniFFI build and generator passed. Swift and device runtime remain open. The [development candidate](docs/security/zerokey-v2-milestone-02/LOCAL_QUALIFICATION.md#dependency-dispositions) resolves 21 recorded IDs in isolation. Of 57 remaining, eight are high. Preserve existing artifacts and assess an aligned Prisma graph, Chevrotain and minimatch parents with new locks, inventory, SBOM and independent review before promotion.
- **Next local action.** Reconcile any available original operator receipts and qualify the isolated parent dependency changes. Keep [all other gates](docs/security/zerokey-v2-milestone-02/MILESTONE_REVIEW.md#implementation-and-remaining-gates), including native sanitizer evidence, trust, recovery, runtime and owner acceptance, open. Earlier entries reflect their original checkpoints.

### Milestone review · 2026-12-23

- M01 formally closed on December 3. M02 remains **ACTIVE / HOLD** with 11 of 20 section 58 gates complete, seven partial, intended runtime pending and private acceptance blocked. Production readiness remains **HOLD**. [Acceptance review](docs/security/zerokey-v2-milestone-02/MILESTONE_REVIEW.md)
- Incomplete HTTP or browser measurements could be mistaken for qualification. Tightened the local fixture contract and linked future results to source and artifact identity. Nine new synthetic checks passed in two batches. No previously passed workload was repeated. Cloud testing is paused and existing evidence is preserved. [Local verification](TEST_RESULTS.md#m02-receipt-validation-and-milestone-review)
- Reconcile the original operator receipts first. The 185 routes without focused evidence and the still-partial 85 need targeted coverage. Retain the intended deployment, trust and owner gates. [M03 roadmap](docs/ZEROKEY_V2_UNIFIED_RUST_ROADMAP.md#m03--registration-and-identity-foundation) is planning only and requires M02 closure plus separate authorization.

### Milestone 02 cloud runner remediation · 2026-12-08

- The owner reported successful package, Firefox, Recovery Kit, encrypted backup, API and backend capacity runs in Codespaces. HTTP smoke and Firefox used a temporary TCP-only fixture repair. Sustained auth completed 244 of 244 requests in 180.59 seconds. At concurrency 25, 18 finished and 7 returned bounded busy responses. [Inventory and provenance](docs/security/zerokey-v2-milestone-02/CLOUD_QUALIFICATION.md#existing-codespaces-evidence)
- The local runner now disables fixture Unix sockets, validates browser capabilities and workload completion, contains absolute stage paths under `runtime`, and preserves redacted results for blocked and failed runs. A real Windows PostgreSQL 16 fixture verified TCP loopback, SCRAM rejection and shutdown. Focused launcher, path containment and memory regressions passed. [Framework repair and focused tests](docs/security/zerokey-v2-milestone-02/CLOUD_QUALIFICATION.md#testing-framework-repair)
- Codespaces sandbox restrictions block secure Chromium startup. Chromium lifecycle, performance, memory soak and browser unlock capacity still need exact runtime receipts. The [native parser workspace](crypto/fuzz/README.md) now pins the nightly and includes three targets. Windows fixed replay passed. Linux sanitizer receipts remain outstanding. M02 is **ACTIVE / HOLD**. [Remaining work](docs/security/zerokey-v2-milestone-02/CLOUD_QUALIFICATION.md#outstanding-heavy-workloads)

### Milestone 02 Codespaces clean-checkout repair

- Bound the missing Prisma Studio peers to the reviewed frontend package versions and preserved the backend's existing locked package versions. Strict dependency resolution and full CycloneDX generation passed for both projects.
- Made both Prisma clients generated artifacts. The SQLite and PostgreSQL clients regenerated from the same 46-model canonical schema using Prisma 7.4.2 and no database URL.
- Restored the project-root Vercel config, aligned the four document header templates, and added candidate and rollback routing checks to staging. Linux runtime and deployed host qualification remain open. [Repair and rerun commands](docs/security/zerokey-v2-milestone-02/CODESPACES_CLEAN_CHECKOUT.md)

### Milestone 02 Git secret remediation · 2026-12-07

- Classified all four baseline Gitleaks heuristics from source. The separate exact replay verified seven occurrences of one genuine historical exposure and no copies in 1,372 selected current source files. A new additive rule detects the previously missed historical family.
- Corrected the secret-prevention fixture to isolate all guard subprocesses from protected owner configuration. The canaries passed. History is still blocked, and the exact-value guard against the protected owner configuration remains unverified.
- Added a read-only, redacted credential comparison for an authorized runtime operator. Its synthetic cases passed. Live historical email dependency status still requires access to the protected runtime configuration.
- Verified the private repository's remote branch list and the personal Codespaces allowance and zero-dollar budget in GitHub. The qualification branch and cloud workload remain pending on the Git gate. [Finding dispositions and next actions](docs/security/zerokey-v2-milestone-02/GIT_SECRET_REMEDIATION.md)

### Milestone 02 secure synchronization and cloud preparation · 2026-12-07

- Verified private GitHub origin and matching local and remote `main`. The current pre-push history scan returned exit 1. Historical credential remediation and a clean outgoing scan are required before creating the remote qualification branch.
- Added the non-root Codespaces definition, a manual-only Actions workflow, a Linux qualification runner and hosted-billing checks in the setup procedure. The authenticated machine list includes four cores and 16 GB RAM. Cloud runtime verification awaits the branch and billing gates.
- Added cgroup-aware memory checks and Linux-ready disposable fixture entry points. Local runner and lock lineage checks passed. [Verification](TEST_RESULTS.md#milestone-02-secure-synchronization-and-cloud-preparation--2026-12-07)

### Milestone 02 handler continuation and release qualification · 2026-12-06

- Added 54 distinct routes to the focused evidence, bringing the total to 85. Five passing fixtures cover authentication and sessions, recovery and deletion, Organization and Admin, Personal Vault account services, and sharing. The 270-route matrix preserves the remaining checks at route level. [Evidence](TEST_RESULTS.md#milestone-02-handler-continuation-and-release-qualification--2026-12-06)
- Added the current and historical restore workflow to the exact patched browser track. Its input modules and configuration passed local checks. Execution awaits a host with sufficient combined browser and PostgreSQL memory.
- Resolved fresh locked Shared Core, Platform and native Windows graphs after verifying all seven missing native crate archives. UniFFI sparse-index resolution remains open.
- Installed and tested six compatible npm fixes in a separate candidate. Fresh scanning recorded 80 development matches and 78 unique advisories. [Current dependency evidence](runtime/m02-deep-completion/npm/second-candidate-advisories-verified.json)
- Verified the rebuilt 44,075-file release, passed packaged HTTP against disposable PostgreSQL, and pinned a separate browser qualification track to its inventory. The original patched release remains a rollback input. [Second candidate lineage](runtime/m02-deep-completion/npm/second-candidate-provenance.json)

### Milestone 02 handler security and patched candidate · 2026-12-06

- Fixed the Personal Vault restore API to return the persisted item-key envelope. Applied a regression test using an actual encrypted item and scoped owner and cross-account requests.
- Added handler evidence for all 11 Personal Vault routes, four Organization vault/item routes, three Admin reads and seven Emergency Access routes. The Emergency Access fixture verifies one revocation and one audit event under concurrent requests and blocks subsequent package retrieval. The 270-route matrix retains the open dimensions for each route.
- Verified twelve patched install locations, including `cross-spawn` 7.1.1 in both isolated trees. The authorized advisory review cleared 29 advisory/version matches. The separately identified 44,074-file package includes the restore fix and passed its complete integrity inventory and its disposable PostgreSQL HTTP smoke. [Package provenance](runtime/m02-deep/candidate-provenance.json) · [HTTP receipt](runtime/m02-deep-patched-http-a4bdaa5daffb4ffe811b977cde95677c/packaged-http-smoke.json)
- Checked public Rust crate digests and archived Windows compiler/feature fingerprints. Native fuzzing, Redis TLS/ACL, exact browser and capacity runs, external review and operational acceptance keep M02 on HOLD. [Current verification](TEST_RESULTS.md#milestone-02-handler-security-and-patched-candidate--2026-12-06)

### Milestone 02 remaining qualification · 2026-12-06

- **Fixed in test tooling.** The Chromium runner now follows the browser's isolated DevTools session after an early Edge launcher exit. It keeps the fixture live through the document check, handles a transient Windows port-file lock, and checks exact-profile cleanup. Edge passed. Chrome loaded the marker and subsequently crossed the existing RAM floor.
- Added scoped runtime observations for the 16 previously unmatched routes and for matching CSRF tokens on protected writes with an invalid, expired or revoked session. The full 270-route matrix keeps handler, role and ownership gaps explicit.
- Updated both development lockfiles to verified `cross-spawn` 7.1.1. The approved repeat scan returned zero matches for the two Windows advisories. Remaining development advisories and native build provenance require review. The three staged artifact manifests remain the exact original qualification inputs.
- Ran coverage-guided JavaScript grant mutations with Rust/WASM differential assertions, historical synthetic grant binding checks and structured Rust/WASM readback checks. Native coverage-guided fuzzing, Redis TLS and ACL qualification, exact packaged browser lifecycles, device gates and operational approval remain open. [Results and receipts](TEST_RESULTS.md#milestone-02-remaining-qualification--2026-12-06)

### Milestone 02 final engineering gates · 2026-12-05

- Enforced the existing combined memory minimum in the direct fixture and added a continuous browser floor with distinct blocked receipts. Added a four-mode release-track runner with exact inventory checks and lifecycle receipt validation.
- The website lifecycle now applies the repository document policy and tests browser-side WASM compilation under that policy. Release receipts record the package, served entry and browser version. The most recent runs stopped at preflight before exercising browser assertions.
- Reconciled all three inventory digests, installed Noble versions, shipped offline readers and both SBOM fingerprints. The active workspace still resolves Noble 2.0.1. [Gate report](TEST_RESULTS.md#milestone-02-final-engineering-gates--2026-12-05)
- Verified the new document CSP response against the exact Track A package with disposable PostgreSQL. Browser enforcement remains pending. [CSP HTTP receipt](runtime/m02-website-candidate/final-gate-csp-http.json)

### Milestone 02 website readback candidate · 2026-12-05

- Routed existing Login recovery and Settings profile upgrades through a build-selected verifier. Bundled the approved 8,123-byte WASM artifact in the isolated Rust build. Only encrypted profile metadata and an opaque operation ticket cross the worker boundary.
- Made recovery await and check its active lifetime after unlock and confirmed readback. The form now freezes account email during its active request. The selected worker stops on abort, vault lock or page hide and before each finished operation releases its resources.
- Added packed-asset tests for pinned digest, wrong MIME, altered bytes and abort. Added a browser lifecycle assertion for the readback worker sequence used by the actual routes. The guarded browser/PostgreSQL step and release approval remain open. [Verification](TEST_RESULTS.md#milestone-02-website-readback-candidate--2026-12-05) · [Updated roadmap](docs/ZEROKEY_V2_UNIFIED_RUST_ROADMAP.md)
- Verified the complete 43,742-file pair and exercised staged HTTP routes against disposable PostgreSQL. Five pages, 11 module hashes, six protected routes and the missing-asset status passed. [Package integrity](runtime/m02-website-candidate/pair-verify.txt) · [HTTP results](runtime/m02-website-candidate/pair-http-receipt.json)

### Milestone 02 release lineage and Chromium diagnosis · 2026-12-05

- Added a reproducible source, caller and artifact verifier and matched the rebuilt readback to the exact staged digest. Reverified all files in the complete Noble 2.4.0 and 2.0.1 packages.
- Fixed the startup probe so each run retains its own receipt, including tests stopped before launch, and distinguishes a spawn failure, process exit and resource stop. The browser HTTP fixture now accepts an exact candidate path and digest and validates both before serving it.
- Fresh Edge and Chrome probes hit the existing 700 MiB floor before navigation. Staged HTTP CSP headers and both exact readback artifacts passed. The combined suite remains blocked by launch headroom. The repository website still selects ESM in the user-facing recovery and KDF-upgrade entry points. [Results and commands](TEST_RESULTS.md#milestone-02-release-lineage-and-chromium-startup--2026-12-05)

### Milestone 02 SDK interoperability and staged policy · 2026-12-05

- Qualified native Personal Vault bootstrap, item and archive interoperability, exact authentication proof and authenticated two-wrap recovery readback. Consolidated master and recovery wrapping preparation in the SDK. The recovery readback requires both replacement envelopes to authenticate to the same scoped root.
- Added current-format Organization grant authentication and key agreement through the isolated native provider and bounded public signature verification for foreign callers. Existing server scope, roles, generations and transactions remain independently enforced. Archived Organization grant support and staged browser transport qualification remain open.
- Wired active backend validation to the frozen generated policy and consolidated Recovery Kit constants. Staged offline testing binds the same reader artifact to its build digest. [Verification](TEST_RESULTS.md#sdk-interoperability-and-staged-policy--2026-12-05) · [Ownership](docs/security/zerokey-v2-milestone-02/SDK_FUNCTION_OWNERSHIP.md)
- Hardened the staged website readback so worker acceptance cannot override a failed host AES-GCM result. Added a permanent recovery caller regression and retained the existing ESM release selection. Separate native products are deferred while the existing website takes priority. [Execution queue](docs/ZEROKEY_V2_UNIFIED_RUST_ROADMAP.md#3-abhi-kya-karna-chahiye-ordered-m02-work-queue)

### Unified Rust roadmap and evidence reconciliation · 2026-12-05

- Created the owner's [single Rust architecture and twelve-milestone execution view](docs/ZEROKEY_V2_UNIFIED_RUST_ROADMAP.md), reconciling all three supplied texts with current source and artifact-specific receipts. It includes 10 editable diagrams, all 12 milestone delivery/verification contracts, 13 SDK module groups, preservation rules and an ordered M02 qualification queue. Existing scope and historical evidence remain preserved.
- Distinguished the adopted Rust SDK target from retained React/TypeScript hosts, compatible readers and independent Node/PostgreSQL enforcement. Corrected the consolidated view of older Windows-linker blockers using December 5 receipts. Current native Kit writer/bootstrap and optional Organization source are identified as requiring matching qualification, not declared absent or fully verified.
- Fresh synthetic checks passed frozen policy generation, no-WASM policy parity, 7,856 retained WASM contract checks, 880 Organization wire checks and V1 framing comparisons. This batch did not rebuild all current Rust source or rerun browser/database/live-owner acceptance. The document's 16 local links and 12 milestone sections passed structural checks; all 10 Mermaid blocks have balanced fences, but graphical rendering was not exercised.
- Documentation-only changes; no application activation or owner-data changes. M01 remains closed, M02 remains ACTIVE/HOLD, M03–M12 remain planned and production readiness remains HOLD. Continue with the new file's Q01–Q09 evidence and qualification gates.

### Milestone 02 native cryptographic SDK workflows · 2026-12-05

- Added an isolated native Personal Vault provider, guarded item sealing/opening, exact authenticated root readback, Recovery Kit V1 opening and archive round trips. Native tests use synthetic records. The application verification exercises the existing Web Crypto readers and writers in Node. [Native workflow and boundaries](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#native-cryptographic-workflows)
- Consolidated the Verus provider wrapper and integrated generated policy framing values into the application's Recovery Kit and backup modules. Added coverage for failed KDF output cleanup, complete AEAD tags, retired scope and historical archive Base64. [Function ownership](docs/security/zerokey-v2-milestone-02/SDK_FUNCTION_OWNERSHIP.md)

### Milestone 02 Windows native SDK qualification · 2026-12-05

- The installed Windows SDK 10.0.26100.0 restored the `kernel32.lib` dependency. Locked Rust workspace tests, the native example, and C17 and C++17 DLL consumers passed on Windows x64. [Current qualification](TEST_RESULTS.md#windows-x64-sdk-v1-qualification--2026-12-05)
- Generated Kotlin and Swift from the compiled UniFFI library. Fixed the reproduction command to execute generation from the UniFFI crate directory, which Cargo metadata requires. Kotlin/JVM execution and the generated Swift C header checks passed on Windows. Swift and Android/iOS runtime qualification remains open. [Binding evidence](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#sdk-platform-bindings-and-qualification)

### Milestone 02 SDK v1 platform bindings · 2026-12-05

- Added the native C ABI, bounded Rust frame encoder and locked UniFFI adapter with scalar ingress. Removed the unconsumed draft UDL and consolidated phase decoding. The native consumer passed on WASM. Windows native linking and UniFFI builds both stopped at the missing `kernel32.lib` Windows SDK dependency.
- Fixed late provider errors reaching retired operations in shared workflow and migration guards. The scoped Organization grant read uses authenticated account and tenant context and the existing canonical decoder. It delegates full cryptographic verification and key custody to the platform provider. No incumbent application authority was removed.
- The staged WASM verifier kept the v1 frame format and the incumbent worker rollback artifact. At 664 MiB available, browser qualification remained below the 700 MiB floor and the earlier Chromium exits remained unresolved. [Bindings, evidence and remaining gates](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#sdk-platform-bindings-and-qualification)

### Milestone 02 unified SDK v1 foundation · 2026-12-05

- Added a locked SDK workspace and versioned Rust façade. Portable root and item opening, password proof, backup and Kit authentication reuse scoped provider interfaces. Native handles retain their provider, and temporary prepared credentials clear on failure, success and dropped futures. The safe mobile status projection passed synthetic ABI checks. UniFFI generation and device qualification remain open.
- Consolidated duplicated Noble version and browser queue constants into frozen policy v1. Retained active historical, offline and incumbent release implementations. Both Noble inventories and the original 8,107-byte readback artifact matched and staged recovery/KDF worker regressions passed.
- Checked Edge and Chrome independently. Their versioned libraries exist. Fresh logged launches crossed the 700 MiB floor before navigation, and the earlier native exit codes remain unresolved. Browser and combined PostgreSQL acceptance remain open. [SDK and browser diagnostics](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#unified-sdk-v1-foundation)

### Milestone 02 SDK application caller qualification · 2026-12-05

- Recovery and KDF upgrade now share authenticated readback orchestration. They capture the selected verifier before transport, check scope before dispatch and retain distinct legacy recovery and exact upgrade policies. Fixed delayed results reaching an inactive SDK operation, including scope retirement and worker shutdown. No selected verifier failure falls back to ESM.
- The staged worker keeps the same 8,107-byte artifact and transfers only bounded metadata. Node tests invoked the actual recovery and KDF upgrade callers with cryptographic providers and synthetic transport. They verified one reconciliation after a lost response, explicit ESM rollback, cancellation, a superseded recovery, corrupted ciphertext and subsequent item access.
- The Personal Vault installer clears stale or failed imports and does not adopt results after lock or auth-session change. Native guarded-provider tests compile for later toolchain qualification. Duplicate client readback and handwritten browser admission were consolidated, with server enforcement intact. [Implementation and threats](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#application-caller-qualification-for-recovery-and-kdf-upgrade)
- The staged HTTP entry, WASM digest and worker CSP passed. Edge and Chrome exited before the first page request, so browser acceptance remains open. Combined PostgreSQL qualification awaits the established memory headroom. [Browser receipts](TEST_RESULTS.md#sdk-recovery-kdf-upgrade-and-vault-installation--2026-12-05)

### Milestone 02 staged authenticated Shared Rust Core workflow · 2026-12-04

- Added the bounded Personal Vault readback ABI, a digest-checked TypeScript binding, and the typed async native provider interface. The existing recovery caller explicitly selects the staged verifier in the synthetic test. It keeps the ESM default for the current application and never retries a recovery mutation after verifier failure.
- Node 24 ran the real Noble proof and Web Crypto root checks through the existing client with synthetic transport. Acknowledgement, lost response, separate rollback selection, item encryption/decryption, cancellation, corrupt ciphertext and cleanup passed. Native provider code passed Clippy and remains execution-blocked by the Windows toolchain. Browser bundle and offline integrity checks passed.
- Removed duplicate client Argon2 profile and purpose literals in favor of frozen generated v1 and cleared owned temporary HKDF, AES, plaintext and item-key buffers. The 7,856-check core, 880 wire cases, six combined Organization flows and 2,846 V1 frame cases passed. Both Noble inventories matched. Archived data review, full-cost browser/PostgreSQL verification, platform qualification and deployment approval remain open. [Staged workflow and platform boundaries](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#staged-authenticated-recovery-workflow)

### Milestone 02 historical wire and reusable workflow contracts · 2026-12-04

- The isolated historical Organization decoder now checks the existing raw ingress budget before trimming and applies the unchanged Base64 ceiling afterward. The browser path retains canonical encoding. The SDK rejects invalid UTF-8, clears its decoder output on failure and records a preservation and migration policy that still requires archive review before cutover.
- The SDK now binds Personal Vault committed metadata to the account, epoch and operation around local root verification. V1 Recovery Kit framing borrows exact AAD and ciphertext from one snapshot. Current product callers retain their qualified bindings.
- Node 24 and compiled WASM passed 7,856 shared core checks, including 43 Personal Vault readback and six combined Organization cases. All 840 wire and 2,846 V1 frame comparisons passed. No runtime code or dependency reached a verified removal gate. Missing MSVC/SDK, archived-record and adapter qualification, and the guarded full browser/PostgreSQL candidate run remain open. [SDK evidence and compatibility policy](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#historical-compatibility-policy-and-staged-evidence)

### Milestone 02 Organization wire compatibility · 2026-12-04

- Implemented bounded caller-buffer Base64/UTF-8 decoding with browser and historical-server policies. Consolidated ECMAScript whitespace handling with the Recovery Key codec. Preserved the current product readers and signer.
- The isolated WASM decoder passed 816 checks, including a large signed item and modern and historical grants. Node retained independent schema validation and Ed25519 verification. The decoder's strict UTF-8 and pre-trim resource ceiling require historical compatibility review before a staged cutover. Native executable and browser gates remain open. [Wire evidence and reproduction](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#organization-wire-decoding-and-historical-compatibility)

### Milestone 02 cross-platform Rust SDK direction · 2026-12-04

- Adopted Rust as the primary long-term client SDK for suitable policy and security workflows. Reconciled the thirteen module groups and forty original sections with the current runtime ownership, test and rollback evidence.
- Added a wire-derived Organization signing budget with separate item and grant limits and preserved the generic writer. Verified a larger currently valid payload in isolated WASM. Consolidated shared fixture mechanics and switched UTF-8 text emission to contiguous copies. Corrected backend CSP to allow the project's DOMPurify Trusted Types policy and tightened frontend document CSP template verification.
- Full historical payload and application decoder qualification, Windows native tests and guarded browser/Noble lifecycle remain open. Current provider, owner and release baselines retain their verified status. Milestone 01 remains closed. Milestone 02 and production readiness stay on HOLD. [Module ledger and staged gates](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE_REQUIREMENTS.md)

### Milestone 02 comparative SDK assessment · 2026-12-04

- Fixed browser worker request ownership by snapshotting validated inputs and transferring the owned salt. Fixed login and recovery proof byte retention on both successful and failed encoding. Removed the unused Argon2 import from the auth route. The Node 22 and 24 regression cases passed and the owned-byte semantics remain local.
- The authorized comparison recommends TypeScript/ESM in the current web runtime and a bounded Rust SDK with one reviewed metadata policy. The larger currently admissible Organization signing case and the historical 33-byte Argon2id context remain replacement constraints. Native and browser release qualification remain open. Milestone 01 stays closed and Milestone 02 and production readiness stay on HOLD. [Comparative recommendation](docs/security/zerokey-v2-milestone-02/COMPARATIVE_SECURITY_ASSESSMENT.md)

### Milestone 02 Rust SDK hardening and staged callers · 2026-12-04

- Fixed the isolated adapter's repeated numeric reads and shared-table reentrancy. Snapshot values are verified once, and the batch releases its table on completion and interruption. Staged and existing regression fixtures cover fallback, lock, stale result cleanup, readback and grant binding.
- Added an independent profile corpus and a Git-tree comparison separate from the generator. The generated predicate passed isolated Node vault callers and the generated Recovery Kit constants passed candidate offline build and pre-read admission. Complete browser and full-cost offline qualification remain resource-blocked. Existing product and rollback bindings retain their compatibility responsibilities. Milestone 01 remains closed. Milestone 02 and production readiness stay on HOLD. [Hardening evidence](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#security-hardening-and-isolated-application-substitution)

### Milestone 02 frozen SDK policy and integration preparation · 2026-12-04

- Frozen v1 replaces independently maintained profile limits and matching Rust metadata literals with generated Rust and ESM/TypeScript outputs. CI definitions compare the committed fingerprint and baseline and detect stale generated files. This removes a policy-drift dependency within the SDK. Existing browser, offline and API imports remain authoritative during qualification.
- Fixed the isolated adapter's trust boundary by validating the approved digest inside the loader before compiling. A private byte snapshot prevents caller mutation during asynchronous verification, including Node Buffer inputs. Bounded layout and module-size checks are covered by regressions. Changes use existing dependencies and remove redundant Rust policy definitions.
- Local conformance and compatibility passed. Windows native linking is deferred. Current RAM remains below the practical Edge and combined Noble retry thresholds. The staged gate still requires actual browser evidence, a passing Noble lifecycle, independent review and rollback qualification. Milestone 01 remains closed. Milestone 02 and production readiness remain on HOLD. [Authority evidence](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#frozen-policy-and-sdk-integration-preparation)

### Milestone 02 Shared Rust Core advanced isolation · 2026-12-04

- Closed two isolated defects. The Rust signing experiment now matches the tested ECMAScript fractional number and UTF-16 output. The synthetic WASM transport clears input and prior reply on oversize rejection. The bounded profile fixture checks ABI layout and rejects malformed artifacts early. Shared signing and backup decoders replace duplicated fixture logic.
- Added structural grant and migration scope contracts and file, field and ciphertext budgets. The checksum-pinned `ryu-js` formatter is test-fixture-only. The audit of affected callers retained existing compatibility, offline and production paths. No production dependency removal was qualified.
- Isolated WASM and existing JS/TS security regression evidence passed. Native executable, application/browser integration and independent review remain open. The staged Noble 2.4.0 dependency awaits a passing guarded browser/PostgreSQL result. Milestone 01 remains closed and Milestone 02 and production readiness remain on HOLD. [Scope and blockers](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md#advanced-isolated-sdk-qualification)

### Milestone 01 final acceptance and reliability · 2026-12-02

- Recovery now authenticates both committed envelopes with the operation's nonextractable wrapping keys. The exact revision, KDF metadata and ciphertext still must match. In-transaction profile readback rejects a stored mismatch before session revocation or credential commit. Intentional storage-side mutation rolled back on disposable PostgreSQL.
- At 64 MiB Argon2id, three iterations and one lane, an isolated client comparison measured 19,753 ms for fresh rederivation and 1.5 ms for checking both committed envelopes with the existing operation keys. It measures the readback stage only. The synthetic fixture does not establish a 3–5 second end-to-end budget.
- Live application route populated TLS Redis and a separate process verified retrieval. The corrected public endpoint uses a bounded retry within its overall deadline and the signup policy still requires a successful safety result. Disposable cache expiry, coalescing and outage tests passed.
- Full backend suite passed 52 of 52 checks. Fresh PostgreSQL profile, concurrency, rollback, root and item decryption after restart, frontend crypto, lint, build and bundle secret scanning passed. Final serial Edge/PostgreSQL run passed both accounts, same-root recovery, interrupted response, repeated recovery, KDF upgrades, fresh MFA and encrypted note readback. Three reset API calls took 15.30–16.57 s. The earlier unexplained recovery-unlock HTTP 503 remains open.
- The owner supplied a full offline verification screenshot confirming that both independent envelopes opened the same vault root. The owner also reported successful 2FA. The dedicated local database showed zero enabled enrollments in the follow-up read. Private fresh sign-in, imported-item decryption, and owner confirmation of corrected sign-out remain pending. [Final verification report](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_REPORT.md)
- Reported sign-out incorrectly showed the lock screen. Centralized sign-out now routes directly to sign-in and rejects stale session checks. Security preference reads respect pending edits. The isolated browser session test passed sign-out revocation and Settings inactivity behavior.

### Authorized Plan B live reset committed · 2026-12-02

- Final real Edge-to-PostgreSQL acceptance passed for two independently registered accounts: same-root master/recovery authentication, MFA, note body decryption, lost registration and reset responses, repeated recovery after KDF upgrade, lock/logout and final fresh MFA login. Default-cost reset requests completed in 18,021 / 15,232 / 15,178 ms. No reset was replayed.
- Authorized disposable account, organization and verified dependents were removed transactionally; migration 007 committed in the same transaction. All 49 pre-change table digests matched the independently restored protected backup. Identity registry metadata and both existing cooldown rows were preserved. Credentials/infrastructure were not rotated or replaced.
- Actual dedicated `zerokey` database verified over TLS 1.3 as restricted `zerokey_runtime`. All three V2 columns are present. API and frontend run on loopback. Redis TLS, named ACL and namespace isolation passed. The owner confirmed signup and import from another password manager. Read-only PostgreSQL counts verified one matching V2 root-envelope pair and 55 active vault items, each with a V2 item-key envelope. Fresh owner sign-in, unlock and opening an imported entry remain pending confirmation.
- Historical Master Envelope finding: **unresolved historical account failure superseded by authorized development reset**. The diagnostic backup remains protected. Overall release **HOLD**; no Milestone 02.
- [Live reset evidence](docs/security/zerokey-v2-milestone-01/PLAN_B_LIVE_RESET_VERIFICATION.md)
- Two public-provider cache-fill probes timed out. Redis TLS and ACL connectivity passed. A new backend cache write remains unverified. The direct upstream response took 10,736 ms against the route's 10-second deadline.

### Focused Master Envelope investigation and Plan B gates · 2026-12-02

- Historical account failure remains unresolved; no credential guessing, account deletion or repeat eight-backup comparison was used to explain it. Executable original/retained sources, three retained build workers, exact Unicode input, KDF metadata, native AES-GCM decode and cached-profile divergence were investigated. [Focused trace and evidence](docs/security/zerokey-v2-milestone-01/MASTER_ENVELOPE_ROOT_CAUSE_INVESTIGATION.md)
- Confirmed shared Argon2 worker-constructor fallback defect reproduced and fixed with permanent regression. It cannot explain the offline owner's failure because that verifier disables workers.
- Confirmed recovery timeout mismatch: default server hashing measured 15.843 seconds versus the UI's 12-second limit. Recovery now permits the sign-in request budget and authenticates exact committed state after an uncertain response without replaying a reset. Same-root, metadata, wrong-credential and cooldown regressions pass. Full real-browser acceptance remains a prerequisite for the authorized reset.
- Fresh protected diagnostic backup `verified-authorized-cleanup-1796220606073-c7d3f645` independently restored 49 tables, 1,135 rows and 78 validated foreign keys. Exact deletion plus migration 007 rehearsed transactionally and rolled back, restoring every table digest. Live reset has not yet been executed.

### Milestone 01 live migration preflight

- Signup now confirms both recovery-kit keys, authenticates both new envelopes on the device, validates the persisted profile and mirror inside the registration transaction, and checks the profile readback in the client. A test-induced envelope mismatch rolled back the account on both SQLite and PostgreSQL.
- Generated Recovery Key casing is now normalized consistently across signup, recovery and offline verification. Historical signup from `32210c8` passed the current synthetic reader check, including Unicode and significant spaces. The retained development account's exact failure remains open.

- Two accounts passed the full Edge lifecycle on isolated PostgreSQL with the identity registry and restricted runtime role. Both retained encrypted notes and original recovery access after MFA, recovery and KDF upgrade. A separate authenticated browser run downloaded and restored a protected archive across test accounts. An earlier intermittent recovery reset failure did not recur on the completed run. Its cause is unconfirmed. [Verification results](TEST_RESULTS.md#milestone-01-controlled-migration-preflight)
- The active database was inventoried read-only. The owner has authorized the development reset conditionally. Fresh protected backup and rollback rehearsal passed; final system recovery acceptance and the maintenance check remain required. [Reset scope in the runbook](docs/security/zerokey-v2-milestone-01/LIVE_MIGRATION_RUNBOOK.md#separate-development-only-reset-option)

- **LIVE MIGRATION HOLD.** The full offline check returned `[master-envelope]` and the recovery-only check returned `[recovery-envelope]`. The live snapshot and eight checksum-verified historical backups matched both wraps and derivation fields. All 54 encrypted items and item-key envelopes were present. Migrating the existing account requires full same-root verification and separate authorization. The development-only reset is a separately authorized path. [Owner recovery verification](docs/security/zerokey-v2-milestone-01/OWNER_RECOVERY_VERIFICATION.md)
- Weak recovery PDF protection and disclosure of the full password digest during breach checks remain open release findings. [Cryptographic risk evidence](docs/security/cryptographic-architecture/ZERO_KNOWLEDGE_VERIFICATION_REPORT.md)

### Cryptographic Architecture V2 Milestone 01 · 2026-12-02

- **DEVELOPMENT RESET AUTHORIZED — FINAL RECOVERY ACCEPTANCE PENDING.** Independent root wrapping and recovery-preserving upgrades passed isolated SQLite and PostgreSQL verification. The dedicated PostgreSQL baseline confirmed 54 encrypted items and their 54 envelopes through a read-only TLS connection. Production remains **HOLD**. [Verification and release gates](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_REPORT.md)

### Defensive audit · 2026-11-29

- **HOLD.** Five current local backend credential values matched an old audit document. Three working audit documents were redacted. Existing encryption keys, sessions and user data were preserved pending a rehearsed rotation.
- Master-key rotation now awaits and conditionally stores the verifier, commits wrapping changes together, and revokes other sessions. Two-organization runtime verification, Admin exception redaction, worker saturation, website icon opt-in and early API headers passed focused checks.
- Dedicated local API, frontend, PostgreSQL and Redis were offline during the audit. Disposable PostgreSQL passed. The separate legacy Redis accepted an unauthenticated health request.
- [Audit and release gates](docs/security/audit-2026-11-29/SECURITY_AUDIT.md) · [54 historical IDs](docs/security/audit-2026-11-29/HISTORICAL_FINDINGS.md)

### Phase 1 actual database integration · 2026-11-28

- The local ZK-DB-001 and ZK-DB-002 cutover is verified. The running API uses dedicated PostgreSQL with verified TLS. Imported 85,665 rows including the cooldown bucket. Preserved 114 Admin orphans in a verified archive and restored the former SQLite path. Live Redis stores public breach ranges. Hosted production monitoring and real restart/failover verification remain open. [Phase 1 report](docs/security/PHASE_1_DATABASE_INTEGRATION.md)

### Independent security verification · 2026-11-28

- Release decision remains **HOLD**. The back-end runtime dependency fixes, PostgreSQL certificate identity fix, and client vault lock guard passed targeted retests. ZK-DEP-001 has updated package evidence and unresolved tooling advisories. Shared-vault, WebAuthn, production deployment and full role verification remain open.
- [Audit reports and historical finding cross-reference](docs/security/audit-2026-11-28/SECURITY_AUDIT_REPORT.md).

Checkpoint 2026-11-27. See [AUDIT_REPORT.md](AUDIT_REPORT.md), [REMEDIATION_REPORT.md](REMEDIATION_REPORT.md), and [TEST_RESULTS.md](TEST_RESULTS.md).

### Database read performance and Redis · 2026-11-28

- ZK-DB-005 has verified improvements for common authenticated reads. Three indexes were applied to local SQLite and verified on disposable PostgreSQL. Measured load passed for Activity, Notifications and Vault. Redis is wired for public provider ranges and has verified expiry and outage fallback. A configured Redis endpoint and PostgreSQL live cutover remain pending. See [verification results](TEST_RESULTS.md).

### PostgreSQL cutover preflight · 2026-11-28

- ZK-DB-001 and ZK-DB-002 await an authorized cutover target. The installed PostgreSQL service is reachable on localhost and requires an authenticated connection. The local SQLite-backed app is still running. The prior backup and rehearsal reports are available.

### Existing SQLite backup rehearsal · 2026-11-28

- The configured local database passed a PostgreSQL dry run for 85,665 rows after reconciliation on a working copy. The original backup retains 114 Admin rows whose organizations are absent. All 77 PostgreSQL foreign keys passed on the prepared copy. Text checksums and rollback passed. ZK-DB-001 and ZK-DB-002 remain open for production cutover and validation on the final production snapshot. See [verification results](TEST_RESULTS.md) and the [migration guide](database/postgresql/README.md).

### PostgreSQL runtime and transfer · 2026-11-28

- ZK-DB-001 now has an opt-in PostgreSQL adapter, provider-compatible Admin and Organization SQL, and shared authentication cooldowns. The [SQL files and transfer instructions](database/postgresql/README.md) cover all 46 Prisma models and the cooldown sidecar. ZK-DB-002 still requires reconciliation and validation of existing rows on a representative copy, and both findings remain open for production deployment.

### Production database architecture assessment · 2026-11-28

The [database architecture report](docs/security/ZEROKEY_PRODUCTION_DATABASE_ARCHITECTURE.md) recommends PostgreSQL and documents the active SQLite provider, the separate authentication throttle DB, the file-backed organization root anchors and the migration gates. It also records the full-digest breach checks and current share-token storage as privacy work to complete before rollout. This assessment makes no application changes and leaves the database and shared-vault launch gates open.

### User-reported vault and signup follow-up · 2026-11-28

| Issue | Priority | Current remediation |
| --- | --- | --- |
| New account created without a usable recovery kit | High | Signup requires a PDF download request or successful kit copy, the save confirmation, and a locally matching Account Secret Key before registration. The recovery kit allows text selection in compliant PDF readers. Browser code cannot establish that a download was kept. Lost historical keys are outside this fix. |
| Shared items fail to save | High, related to ZK-SEC-001 | The frontend encryption runtime rejects every new shared-item write, independent of registry state. The item UI now exposes the restriction before submission. Secure vault-key provisioning, verified grant delivery, signed item envelopes and compatible rotation are still needed to enable writes. |
| Personal Vault details and copy feedback | Medium | The item title opens a details view. Passwords remain masked in the view and successful clipboard writes report completion. |
| Clipboard timeout resets on first interaction | Medium | Local preference writes normalize the merged values. Remote hydration does not replace the browser's clipboard timeout. |
| Add website and authenticator copy control | Medium | The editor accepts more website URLs in the existing encrypted URL field. A single URL retains its original representation. The copy icon has an explicit size and accessible label. |
| Unlock and creation latency | Medium, related to ZK-CRASH-002 | Signup begins preparing key material during the recovery-kit step. Sign-in overlaps local derivation with device preparation. Concurrent field reads share one item-key unwrap. A sample default-profile Argon2id derivation took about 13 seconds in this environment. Full live latency remains to be measured. |

The 2,090-line audit has 54 detailed IDs: 15 Critical, 23 High, 13 Medium, and 3 Low. Its summary reports 68 findings: 15 Critical, 24 High, 20 Medium, 7 Low, and 2 Informational. Fourteen summary entries lack distinct detailed IDs or an unambiguous severity mapping. Retain grouped issues under their detailed IDs pending an authoritative mapping.

## Findings

| ID | Original severity | Reported scope | Status | Evidence or next action |
| --- | --- | --- | --- | --- |
| ZK-SEC-001 | Critical | Broken Organization Shared Vault Cryptography (1-Round Unsalted SHA-256 of Personal Master Password + Random-Byte Fake Signatures) | PARTIALLY FIXED | The browser no longer writes password-derived v3 items or placeholder signatures. Legacy reads use a nonextractable compatibility key. Shared-key enrollment, grant delivery and rotation remain open. |
| ZK-SEC-002 | Critical | Recovery Key Rotation Transmits Raw Recovery Key to Server & Permanently Bricks Future Vault Recovery | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-SEC-003 | Critical | SIEM Envelope Signature Downgrade Forgery, Unverified Org Public Key MITM & Key-Transparency Hash Recomputation | PARTIALLY FIXED | Strict versioned transparency hashes and stored sequence checks pass focused tests. Verify the full member-key, grant and rotation contract across browser and API. |
| ZK-SEC-004 | Critical | Authenticated Server-Side Request Forgery (SSRF) Across Identity Test, SCIM Sync, SIEM Webhooks & Loopback Host Fallback | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-SEC-005 | High | Plaintext Master Password Retained in React Context, Unzeroized Root Keys & Residual Secrets After Logout | PARTIALLY FIXED | The vault context drops the raw master passphrase, clears key state on lock and uses a transient legacy read key. Dashboard PDF exports use a separate password. Verify all browser lock and logout paths. |
| ZK-SEC-006 | High | Default Trusted Types Policy Permits Arbitrary `https://` Script URLs & Regex HTML Sanitizer Is Bypassable | PARTIALLY FIXED | Trusted Types now uses DOMPurify and a same-origin policy for script URLs. Registry and enforced-browser verification remain pending. |
| ZK-SEC-007 | High | Unrestricted Client Audit Log Injection (`POST /api/activity`) Bypasses Cryptographic Device-Trust Assertion & Floods Alert Webhooks | PARTIALLY FIXED | Client telemetry cannot create device trust, emergency release or breach completion records. Verify durable device trust and reconcile old event provenance. |
| ZK-SEC-008 | High | Zero-Knowledge Privacy Leaks, Missing AES-GCM AAD Row Binding, Silent Decryption-Failure Metadata Wipe & Raw Token Leakage | PARTIALLY FIXED | Organization metadata reads reject invalid authenticated ciphertext and frontend vault icons avoid remote lookup. Row-level AAD migration and historical metadata review remain open. |
| ZK-SEC-009 | High | Weak Passphrase Generator Entropy (`32`-Word Toy Dictionary = `20 Bits`), CSV Formula Injection & Weak 32-Bit PDF Owner Password | PARTIALLY FIXED | The generator uses the EFF word list. Dashboard reports ask for a separate export password. Stronger PDF encryption and complete export verification remain open. |
| ZK-SEC-010 | High | Raw Payment Card (PAN / Expiry / CVC) Collection in React DOM & Simulated `setTimeout` Checkout | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-AUTH-001 | Critical | Broken WebAuthn Registration & Assertion Verification Enables Full 2FA/Step-Up Bypass and Persistent Backdoor | PARTIALLY FIXED | Unverified legacy passkey ceremonies fail closed and records are preserved. Vetted WebAuthn dependency and hardware tests are still required. |
| ZK-AUTH-002 | Critical | Practical 6-Digit TOTP 2FA Brute-Force (`41` Valid Codes + Challenge Re-Minting Rate-Limit Bypass) & TOTP Replay | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-AUTH-003 | Critical | Multi-Tenant RBAC, Delegated Persona Escalation, Cross-Tenant Session Kill & Invite Re-Activation Bypasses | PARTIALLY FIXED | Scoped organization roles, memberships and privileged controls were tightened. Complete delegated-role and offboarding integration coverage. |
| ZK-AUTH-004 | Critical | Systematic `/api/orgs/*` Direct-Access Bypass of `/api/admin/*` Controls, Policy Enforcement Theater & Fail-Open Device/Dual-Control Defaults | PARTIALLY FIXED | Selected direct organization endpoints now run shared governance checks. Full action and organization policy parity across both routers remains open. |
| ZK-AUTH-005 | High | Production Frontend Auth-Guard Bypass & Storage Poisoning via Ungated `?docsPreview=1` Query Parameter | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-AUTH-006 | High | Action-Unbound Session Step-Up (`stepUpAt`), Missing Step-Up on Sensitive Endpoints, Broken `vault_maintenance` Action & Non-MFA User Lockout | PARTIALLY FIXED | Persisted action-bound step-up and single-use destructive grants are implemented. A disposable route test verifies grant consumption. Verify every supported action and client retry. |
| ZK-AUTH-007 | High | Complete Absence of Email Verification Enables Account Squatting, Emergency Access Hijacking & Account Enumeration | PARTIALLY FIXED | Registration validates email length and syntax. Ownership verification and legacy invite/emergency identity linking remain open. |
| ZK-AUTH-008 | High | Password Reset, Master/Root Key Rotation, 2FA Disable & Device Public Key Binding Fail to Enforce Session Hygiene | PARTIALLY FIXED | Credential transition revocation includes personal and organization sessions on updated paths. Device public-key proof and full rotation coverage remain open. |
| ZK-AUTH-009 | High | Systemic Rate-Limiter Bypass & False-Lockout Flaws Across `AttemptLimiter`, Share PINs, Public Pwned Checks & Admin Bulk Actions | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-DB-001 | Critical | Production Database Architecture Contradiction (PostgreSQL Required by Validator vs. Hardcoded SQLite in Prisma & Raw Admin SQL) + Split-Brain Relative `DATABASE_URL` | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-DB-002 | High | Cross-Tenant Primary Key Collisions, Cross-Org `ON CONFLICT` Overwrites, Destructive Billing `DELETE`s & `109` Live Foreign-Key / Orphan Violations | PARTIALLY FIXED | Billing SQL preserves tenant-scoped invoice and receipt history. Verify all foreign keys, orphan handling and existing tenant data migrations. |
| ZK-DB-003 | Medium | Four-Way Incompatible SQL/Prisma Schema Drift & Randomized-Ciphertext Uniqueness Defeat on `OrganizationGroup.name` | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-DB-004 | High | Multi-Megabyte `Organization.encryptedPrivateMetadata` God-Blob Causes Silent Lost-Update Races & Worker Contention | NOT STARTED | Verify components and grouped issues in the original finding. |
| ZK-DB-005 | Medium | Per-Request `UserSession` Write Amplification, `GET`-Request DB Writes, 20,000-Query N+1 Rotation Loops & Unpruned `ActivityEvent` Bloat | PARTIALLY FIXED | Session last-seen writes are throttled. Remaining GET writes, retention and rotation query costs still need review. |
| ZK-UI-001 | Critical | Production SPA Deep-Link & Browser-Refresh Blank-Screen Crash (`vite.config.ts` `base: './'` + Missing SPA Fallback Rewrites) | PARTIALLY FIXED | Built assets resolve from the origin root, and checked-in fallback rules cover nested routes on Vercel, Netlify and Pages. Isolated Edge fixtures rendered login, signup and nested docs, and redirected a signed-out vault route to login. Verify HTTP direct navigation and refresh on the confirmed frontend host. |
| ZK-UI-002 | High | Encrypted `.zkx` Backup Export Has Zero Restore/Import Support (Dead-End Backup Flow) | NOT STARTED | Verify components and grouped issues in the original finding. |
| ZK-UI-003 | High | Secret Sharing "Generate Link" Button Is Disabled by Default for All Real Users Due to Unimplemented `fingerprintPhrase` | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-UI-004 | Medium | Broken Header Navigation Feature Slugs (`5/7` Mismatched), Misleading Unimplemented Product Claims & Fake "AI" Advisor | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-UI-005 | Medium | Dead UI Controls & Silent State Loss (`LoginPage` "Remember Me" Ignored, Notifications Older Than Midnight Hidden, Profile Name Stored Only in `localStorage`, Docs `Ctrl+K` & `Courses` Non-Functional) | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-BIZ-001 | Critical | Broken Org v3 Vault Lifecycle: Missing `GET` Grant Endpoint, Sham Key-Rotation Executor/Worker, Creation UUID Mismatch & Approval Replay | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-BIZ-002 | High | Incomplete Revocation on Group/Permission Removal, Cross-Vault Policy Laundering via `move` & Mutations on Archived Vaults | PARTIALLY FIXED | Selected organization group, vault and move controls were hardened. Complete client-assisted revoke/rotation and two-member authorization checks. |
| ZK-BIZ-003 | High | Fabricated Data Breaches (`scanWithLocalHeuristics`), Sham SCIM Sync & Sham SIEM Test/Replay Endpoints That Overwrite Live Provider URLs | PARTIALLY FIXED | Breach checks use HIBP or return unavailable. SCIM returns discovery counts only. SIEM test dispatch is real and legacy replay fails closed when payload is unavailable. |
| ZK-BIZ-004 | High | Billing Price & Tax Manipulation, Self-Service Enterprise Upgrade, Unlimited Duplicate Refunds & Flawed Webhook Settlement | PARTIALLY FIXED | Signed raw-byte settlement and idempotence pass disposable in-process testing. Tenant financial overrides are blocked. Hosted checkout and live provider integration remain open. |
| ZK-BIZ-005 | Medium | `User.vaultCount` Drift, Silent Emergency-Package Release Without Owner Alert & Self-Certified Access Reviews | PARTIALLY FIXED | Vault count repair and durable first emergency-release owner notification pass disposable route checks. Enterprise access review closure and revocation still need work. |
| ZK-BIZ-006 | High | Tamper-Evident Audit Hash-Chain & SIEM Monotonic Sequence Repeatedly Reset to `'genesis'` / `1` Across `billing.js`, `orgs.js` & `admin.js` | NOT STARTED | Verify components and grouped issues in the original finding. |
| ZK-BUG-001 | Medium | Uncaught JSON/Ciphertext Desynchronization & Partial Update Bugs in Personal Vault (`POST /api/vault` & `PUT /api/vault/:id`) | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-BUG-002 | Low | Incident Case Validation, Message Truncation & Dropped Error Metadata Bugs (`adminIncidentService.js` & `routes/admin.js`) | NOT STARTED | Verify components and grouped issues in the original finding. |
| ZK-BUG-003 | Low | Overloaded `LoginTwoFactorChallenge` Table & External `.ndjson` Store NTFS Alternate-Data-Stream (`:`) / Corruption-Skipping Bugs | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-BUG-004 | Medium | Account-Deletion Purge Starvation (`orderBy: 'desc', take: 1000`) & Offboarded-Member Purge Deadlock (`accountDeletion.js`) | PARTIALLY FIXED | Account-deletion candidate pagination favors due records and excludes inert removed memberships from blocker checks. Real retention jobs and safe organization-reference reconciliation remain open. |
| ZK-CRASH-001 | Critical | 100% Production Outage of All `31` Proxied `/api/admin` Endpoints & `POST /api/billing/webhooks/provider` Due to `CORS_ORIGIN_REQUIRED` | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-CRASH-002 | Critical | Synchronous Pure-JS Argon2id (`64 MiB, t=3`) Freezes the Node.js Event Loop for `9–18 Seconds` Per Auth Request | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-CRASH-003 | High | Unauthenticated `2,000`-Row Legacy Email Table Scan + AES-GCM Decryption Storm (`findUserByLegacyEmailFallback`) | FIXED AND VERIFIED | Auth lookup uses indexed current and configured legacy hashes. The operator reindex dry-run, apply, and repeat passed on a disposable legacy fixture. |
| ZK-CRASH-004 | Medium | V8 Heap OOM via Unbounded In-Memory Caches (`RANGE_CACHE` & `countryCache`), Missing Express Error Handler & Top-25 Org Worker Starvation | PARTIALLY FIXED | Caches are bounded, the HTTP error handler is present, and workers use a scan cursor. Verify multi-tenant scheduling and retention under sustained load. |
| ZK-DEAD-001 | Low | `28` Unused Frontend Source Modules, `52` Unreferenced Public Static Assets, `11` Unused Runtime Dependencies & `1.95 GB` Uncleaned `runtime/` Artifacts | NOT STARTED | Verify components and grouped issues in the original finding. |
| ZK-DUP-001 | Medium | Massive Cross-Module Utility & Domain Logic Copy-Paste (`sanitizeText` ×33, `toObjectOrEmpty` ×22, Vault Item Parsers ×5) | NOT STARTED | Verify components and grouped issues in the original finding. |
| ZK-QUAL-001 | Medium | Extreme Monolithic "God-Files" (`orgs.js` `20,553` LOC, `admin.js` `8,180` LOC, `Vault.jsx` `4,409` LOC), Untyped JSX & `190+` CSS `!important` Overrides | NOT STARTED | Verify components and grouped issues in the original finding. |
| ZK-PERF-001 | Medium | `747 KB` of PDF/Canvas Vendors (`jspdf` + `html2canvas`) Preloaded on Initial Landing Page Boot & `warmPersonalDashboardRouteChunks` Defeats `React.lazy` Code Splitting | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-PERF-002 | Medium | Repeated `15s` / `30s` Full-Vault Fetch, `4 × N` WebCrypto AES-GCM Decryption & `zxcvbn` Re-Scoring Polling Storms | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-A11Y-001 | Medium | WCAG 2.2 AA Accessibility Gaps: Missing `&lt;main&gt;` Landmarks & Skip Targets on Auth/Checkout Routes, Focus Outline Suppression, Blocking `window.confirm` Dialogs & Unassociated Form Labels | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-DEP-001 | Critical | Critical & High Backend Runtime Dependency Vulnerabilities (`proxy-addr` Critical IP-Spoofing, `body-parser` High, `qs` Moderate) + Unsynced `package.json` Overrides & Lockfile Verifier Bypass | BLOCKED | Refresh SCA and package resolution with registry access. Local lockfile policy passed. |
| ZK-DEP-002 | High | High Frontend Runtime & Dev-Server Vulnerabilities (`vite@7.3.0` Arbitrary File Read Bound to `0.0.0.0`, `axios` 12 Advisories, `zod`, `dompurify`, `rollup`) | BLOCKED | Refresh SCA and package resolution with registry access. Local lockfile policy passed. |
| ZK-OPS-001 | Critical | PowerShell Command Injection (`Invoke-Expression`) & Cleartext Webhook Secret Logging in `scripts/security-prod-closeout.ps1` + Readiness `"false"` Truthiness Bug | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-OPS-002 | High | All `3` GitHub Actions Test Workflows Fail Immediately on Prisma 7 (`--skip-generate`) & Zero CI Coverage Exists for `frontend` or Core `backend` (`npm test`) | PARTIALLY FIXED | See the remediation report, test results and remaining launch gates. |
| ZK-OPS-003 | High | Non-Firing Prometheus Alerts, Broken Systemd `ProtectSystem=strict` Sandbox, Elevated Windows Task (`-RunLevel Highest`) & Missing Live Production Security Headers | PARTIALLY FIXED | Monitoring, systemd state paths and Windows task configuration changed. CSP templates use same-origin API access by default. Closeout requires an explicit frontend target. Template and mocked closeout checks passed. Verify the service, alerts, DNS and response headers on authorized infrastructure. |

## Audit source and dependency references

- **ZK-SEC-001** `frontend/src/hooks/useOrganizationItemCryptoRuntime.ts`  
  Source dependency: Depends on `[ZK-BIZ-001]` (grant retrieval endpoint & UUID binding) and `[ZK-SEC-003]` (verified member public key registration).
- **ZK-SEC-002** `backend/routes/auth.js`  
  Source dependency: Pair with `[ZK-AUTH-008]` (revoke active sessions on `/recovery/reset`).
- **ZK-SEC-003** `backend/admin/adminSiemSequenceService.js`, `backend/routes/orgs.js`, `backend/org/v3/keyTransparency.js`  
  Source dependency: Prerequisite for `[ZK-SEC-001]`.
- **ZK-SEC-004** `backend/routes/orgs.js`, `backend/routes/admin.js`, `backend/lib/securityAlertConfig.js`, `backend/lib/organizationInviteDelivery.js`  
  Source dependency: Coordinates with `[ZK-CRASH-001]` (removing HTTP self-proxy in `admin.js`).
- **ZK-SEC-005** `frontend/src/contexts/VaultKeyContext.tsx`, `frontend/src/App.tsx`, `frontend/src/lib/accountKey.ts`, `frontend/src/pages/dashboard/SecurityReport.tsx`  
  Source dependency: Requires `[ZK-SEC-001]` so Org runtime no longer calls `getSessionMasterPassphrase()`.
- **ZK-SEC-006** `frontend/src/lib/trustedTypes.ts`, `frontend/deploy/security-headers/vercel/vercel.json`, `frontend/deploy/security-headers/netlify/_headers`  
  Source dependency: Upgrade `dompurify` (`[ZK-DEP-002]`).
- **ZK-SEC-007** `backend/routes/activity.js`, `backend/routes/devices.js`, `backend/lib/activityLogger.js`  
  Source dependency: Coordinates with `[ZK-AUTH-004]` (`adminDeviceTrustService.js` fail-closed default).
- **ZK-SEC-008** `frontend/src/lib/vaultItemLogo.ts`, `frontend/src/pages/dashboard/SecretSharing.tsx`, `backend/lib/security.js`, `backend/routes/admin.js`, `backend/routes/auth.js`, `backend/lib/activityLogger.js`, `backend/routes/orgs.js`, `backend/routes/share.js`  
  Source dependency: None.
- **ZK-SEC-009** `frontend/src/pages/dashboard/PasswordGenerator.tsx`, `frontend/src/pages/dashboard/ImportExport.tsx`, `frontend/src/lib/pdf/securePdf.ts`  
  Source dependency: None.
- **ZK-SEC-010** `frontend/src/pages/PricingCheckoutPage.tsx`  
  Source dependency: Requires `[ZK-BIZ-004]` & `[ZK-CRASH-001]` (hardened billing webhooks).
- **ZK-AUTH-001** `backend/routes/auth.js`  
  Source dependency: Pair with `[ZK-AUTH-006]` (action-bound step-up).
- **ZK-AUTH-002** `backend/routes/auth.js`, `backend/lib/twoFactor.js`, `backend/prisma/schema.prisma`  
  Source dependency: Requires `[ZK-AUTH-009]` (`AttemptLimiter` fixes).
- **ZK-AUTH-003** `backend/admin/adminAccessResolver.js`, `backend/routes/admin.js`, `backend/routes/orgs.js`  
  Source dependency: Unify persona storage between `/api/admin` and `/api/orgs` (`[ZK-AUTH-004]`).
- **ZK-AUTH-004** `backend/routes/admin.js`, `backend/routes/orgs.js`, `backend/admin/adminDeviceTrustService.js`, `backend/admin/adminPolicyService.js`, `backend/admin/adminDualControlStore.js`, `backend/admin/adminStepUp.js`, `backend/lib/productionSecurityConfig.js`  
  Source dependency: Coordinates with `[ZK-CRASH-001]` and `[ZK-SEC-007]`.
- **ZK-AUTH-005** `frontend/src/App.tsx`, `frontend/src/contexts/VaultKeyContext.tsx`  
  Source dependency: None.
- **ZK-AUTH-006** `backend/middleware/stepUp.js`, `backend/routes/auth.js`, `backend/routes/vault.js`, `backend/routes/preferences.js`, `backend/routes/emergency-access.js`, `backend/routes/orgs.js`  
  Source dependency: Coordinates with `[ZK-AUTH-001]`.
- **ZK-AUTH-007** `backend/routes/auth.js`, `backend/routes/emergency-access.js`, `backend/lib/security.js`  
  Source dependency: None.
- **ZK-AUTH-008** `backend/routes/auth.js`, `backend/lib/session.js`, `backend/routes/preferences.js`  
  Source dependency: None.
- **ZK-AUTH-009** `backend/lib/attemptLimiter.js`, `backend/server.js`, `backend/routes/share.js`, `backend/routes/pwned.js`, `backend/routes/emergency-access.js`, `backend/admin/adminBulkRateLimitService.js`, `frontend/src/pages/dashboard/ImportExport.tsx`  
  Source dependency: Upgrade `proxy-addr` (`[ZK-DEP-001]`) so `getClientIp(req)` cannot be spoofed when `TRUST_PROXY=true`.
- **ZK-DB-001** `backend/lib/productionSecurityConfig.js`, `backend/prisma/schema.prisma`, `backend/prisma/client.js`, `backend/.env.production.security.example`, `backend/admin/adminBillingStore.js`  
  Source dependency: Resolves `[ZK-DB-002]` runtime DDL issues simultaneously.
- **ZK-DB-002** `backend/admin/adminIncidentService.js`, `backend/admin/adminAccessReviewService.js`, `backend/admin/adminBillingStore.js`, `backend/admin/adminBillingProviderAdapter.js`, `backend/prisma/schema.prisma`  
  Source dependency: Implement alongside `[ZK-DB-001]`.
- **ZK-DB-003** `backend/prisma/schema.prisma`, `database/zerokey_security_schema.sql`, `database/vault_20_rows_example.sql`, `database/zerokey_organization_schema.sql`, `database/zerokey_organization_implementation_schema.sql`, `backend/routes/orgs.js`  
  Source dependency: None.
- **ZK-DB-004** `backend/routes/orgs.js`, `backend/routes/admin.js`  
  Source dependency: Coordinates with `[ZK-DB-001]`.
- **ZK-DB-005** `backend/middleware/auth.js`, `backend/routes/auth.js`, `backend/routes/vault.js`, `backend/routes/breach.js`, `backend/routes/emergency-access.js`, `backend/routes/admin.js`  
  Source dependency: None.
- **ZK-UI-001** `frontend/vite.config.ts`, `frontend/deploy/security-headers/vercel/vercel.json`, `frontend/deploy/security-headers/netlify/_headers`  
  Source dependency: None.
- **ZK-UI-002** `frontend/src/pages/dashboard/ImportExport.tsx`  
  Source dependency: Pair with batch import endpoint to avoid `[ZK-AUTH-009]` 595-item `429` failure.
- **ZK-UI-003** `frontend/src/pages/dashboard/SecretSharing.tsx`, `backend/routes/auth.js`, `backend/security/fingerprint.js`  
  Source dependency: None.
- **ZK-UI-004** `frontend/src/components/Navigation.tsx`, `frontend/src/pages/PublicFeaturePage.tsx`, `frontend/src/pages/features/AutofillFeaturePage.tsx`, `frontend/src/pages/dashboard/AISecurityAdvisor.tsx`  
  Source dependency: Pair with `[ZK-SEC-008]` (Travel Mode) and `[ZK-SEC-009]` (EFF wordlist).
- **ZK-UI-005** `frontend/src/pages/LoginPage.tsx`, `frontend/src/pages/dashboard/DashboardLayout.tsx`, `frontend/src/pages/dashboard/SettingsPage.tsx`, `frontend/src/pages/DocsPage.tsx`, `frontend/src/pages/ContactSalesPage.tsx`  
  Source dependency: None.
- **ZK-BIZ-001** `backend/routes/orgs.js`, `backend/org/v3/itemEnvelopeV3.js`, `backend/org/v3/approvalBinding.js`  
  Source dependency: Prerequisite for `[ZK-SEC-001]`.
- **ZK-BIZ-002** `backend/routes/orgs.js`  
  Source dependency: Coordinates with `[ZK-BIZ-001]`.
- **ZK-BIZ-003** `backend/lib/breachIntel.js`, `backend/routes/breach.js`, `backend/routes/orgs.js`  
  Source dependency: Route SCIM/SIEM HTTP calls through `safeOutboundFetch` (`[ZK-SEC-004]`).
- **ZK-BIZ-004** `backend/admin/adminBillingLifecycleService.js`, `backend/routes/admin.js`, `backend/routes/billing.js`  
  Source dependency: Requires `[ZK-CRASH-001]` (exempt billing webhook from browser `Origin` CORS check).
- **ZK-BIZ-005** `backend/routes/vault.js`, `backend/routes/emergency-access.js`, `backend/admin/adminAccessReviewService.js`, `backend/routes/admin.js`  
  Source dependency: None.
- **ZK-BIZ-006** `backend/routes/billing.js`, `backend/routes/orgs.js`, `backend/routes/admin.js`, `backend/org/v3/auditLedger.js`  
  Source dependency: None.
- **ZK-BUG-001** `backend/routes/vault.js`  
  Source dependency: None.
- **ZK-BUG-002** `backend/routes/admin.js`, `backend/admin/adminIncidentService.js`, `backend/admin/adminAccessReviewService.js`  
  Source dependency: None.
- **ZK-BUG-003** `backend/routes/auth.js`, `backend/routes/share.js`, `backend/org/v3/keyTransparencyExternalStore.js`  
  Source dependency: None.
- **ZK-BUG-004** `backend/lib/accountDeletion.js`  
  Source dependency: Requires `[ZK-DB-002]` (`onDelete: SetNull` on `createdBy*` FKs).
- **ZK-CRASH-001** `backend/server.js`, `backend/routes/admin.js`, `backend/routes/billing.js`  
  Source dependency: Coordinates with `[ZK-AUTH-004]` and `[ZK-SEC-004]`.
- **ZK-CRASH-002** `backend/lib/secretHash.js`, `backend/lib/twoFactor.js`, `backend/routes/auth.js`, `backend/routes/share.js`  
  Source dependency: None.
- **ZK-CRASH-003** `backend/routes/auth.js`  
  Source dependency: None.
- **ZK-CRASH-004** `backend/routes/pwned.js`, `backend/routes/billing.js`, `backend/server.js`, `backend/routes/orgs.js`  
  Source dependency: Pair with `[ZK-OPS-003]` (worker deduplication & alert rules).
- **ZK-DEAD-001** `frontend/src/components/ui/*`, `frontend/public/*`, `frontend/package.json`, `backend/package.json`, `backend/security/*`, `backend/lib/secretHash.js`, `runtime/`  
  Source dependency: Keep `eff-long-wordlist` (move/share with frontend) to fix `[ZK-SEC-009]`.
- **ZK-DUP-001** Across `backend/admin/*.js`, `backend/org/v3/*.js`, `backend/routes/*.js`, `backend/scripts/*.js`, `frontend/src/lib/*.ts`, and `frontend/src/pages/dashboard/*.tsx`  
  Source dependency: None.
- **ZK-QUAL-001** `backend/routes/orgs.js` (`20,553` lines), `backend/routes/admin.js` (`8,180` lines), `backend/routes/auth.js` (`4,095` lines), `frontend/src/pages/Vault.jsx` (`4,409` lines), `frontend/src/pages/dashboard/ImportExport.tsx` (`3,173` lines), `frontend/src/pages/dashboard/AdminConsolePage.tsx` (`~3,800+` lines), `frontend/src/pages/dashboard/OrganizationsPage.tsx` (`~3,600+` lines), `frontend/src/styles/*.css`  
  Source dependency: None.
- **ZK-PERF-001** `frontend/vite.config.ts`, `frontend/src/App.tsx`, `frontend/src/lib/pdf/securePdf.ts`  
  Source dependency: None.
- **ZK-PERF-002** `frontend/src/pages/dashboard/DashboardOverview.tsx`, `frontend/src/pages/dashboard/AISecurityAdvisor.tsx`, `frontend/src/pages/dashboard/SecretSharing.tsx`, `frontend/src/App.tsx`  
  Source dependency: Complements `[ZK-DUP-001]` (`useDecryptedPersonalVault` hook).
- **ZK-A11Y-001** `frontend/src/App.tsx`, `frontend/src/styles/sharing-workspace.css`, `frontend/src/pages/dashboard/DevicesPage.tsx`, `frontend/src/pages/features/AutofillFeaturePage.tsx`, `frontend/src/pages/DocsPage.tsx`, `frontend/src/styles/vault-editor.css`  
  Source dependency: None.
- **ZK-DEP-001** `backend/package.json`, `backend/package-lock.json`, `scripts/verify-lockfile-policy.cjs`  
  Source dependency: None.
- **ZK-DEP-002** `frontend/package.json`, `frontend/package-lock.json`, `frontend/vite.config.ts`  
  Source dependency: Enables safe `DOMPurify` adoption in `[ZK-SEC-006]`.
- **ZK-OPS-001** `scripts/security-prod-closeout.ps1`, `backend/scripts/verify-org-ops-readiness.js`, `backend/scripts/seed-tested-account.js`, `backend/scripts/check-notifications-health.ps1`  
  Source dependency: None.
- **ZK-OPS-002** `.github/workflows/org-v3-hardening.yml`, `.github/workflows/org-v3-ops-phase.yml`, `.github/workflows/nightly-vault-performance.yml`, `.github/workflows/dependency-sca.yml`, `backend/package.json`  
  Source dependency: Requires `[ZK-CRASH-002]` (fast worker-thread/test-profile Argon2id so CI completes in `<3` minutes instead of `60+` minutes).
- **ZK-OPS-003** `backend/ops/prometheus/org-rotation-worker-alert-rules.yml`, `backend/ops/alertmanager/org-rotation-worker-route.yml`, `backend/scripts/run-org-rotation-worker.js`, `backend/ops/systemd/org-rotation-worker.service`, `backend/ops/cron/org-root-contract-backup.cron`, `backend/ops/windows/setup-org-v3-ops.ps1`, `docs/security/closeout-artifacts/live-headers-zerokey-domains.json`  
  Source dependency: Coordinates with `[ZK-DB-001]` (PostgreSQL migration eliminates SQLite file-path sandbox friction).

## Continuation order

1. Complete identity, recovery and TOTP verification through the normal browser and API paths on disposable databases.
2. Complete shared vault key, verified grant, enrollment and rotation architecture before enabling v3 writes.
3. Align the production database provider, rehearse data reconciliation and rollback, and verify tenant boundaries across both routers.
4. Refresh SCA, run hosted CI, and verify billing and integration providers on authorized test infrastructure.
5. Continue remaining findings in severity order and re-audit before release.

## 2026-11-29 vault navigation, website icons and authenticator follow-up

- Vault filter readability corrected with a wider rail, 15px labels, 20px icons and 46px rows. Item, folder and Trash actions remain available on desktop and through the mobile selector.
- Missing favicons traced to a bundled-domain-only resolver. Saved public websites now use the Bitwarden icon endpoint when a bundled asset is unavailable. The request contains the hostname and uses no referrer. Public hostnames are disclosed to that provider. Draft addresses, IP literals and reserved local domains skip external lookup. Failed images use the Login icon.
- Base32 validation previously accepted impossible lengths and discarded nonzero unused bits. The parser now validates length, padding and unused bits before generating a code. TOTP URI credentials, fragments and duplicate configuration parameters are rejected.
- Reviewed the client-only authenticator generation, encrypted field persistence and image CSP paths. Standard vectors and browser fixture results are recorded in TEST_RESULTS.md. Outstanding account-authentication and production release findings retain their existing status.

## 2026-11-29 secret exposure and rotation

- Added protected key generation, version-aware server at-rest rotation, a bounded verifier migration window, safe error logging and exact-value release checks.
- Isolated PostgreSQL backup restore, concurrent refusal, rollback, session invalidation, verifier migration and recovery passed. Isolated Redis cache behavior, production artifact checks and staged-secret canaries passed.
- Live configuration and data are unchanged. The release remains HOLD pending authorization, live service access, the five confirmed rotations, review of legacy dependencies, hosted CI and external exposure assessment. [Production decision](docs/security/secret-remediation-2026-11-29/PRODUCTION_SECURITY_READINESS_REPORT.md)

## 2026-11-29 live secret cutover preflight

- Owner authorization was received. Verified the dedicated PostgreSQL and Redis listeners, PostgreSQL TLS and role separation, Redis TLS and cache ACL behavior, and a fresh backup against an independent PostgreSQL restore.
- All 85,738 rows across 47 tables and 77 validated foreign keys matched the restore. The read-only rotation preview stopped on historical email compatibility. The original SQLite snapshot contains the same 32 unreadable account envelopes, 31 unresolved account indexes, and two unresolved breach indexes.
- The five live rotations and session invalidation did not run. Obtain the missing protected historical configuration or a known-good earlier backup before retrying. The separate Windows Redis service remains an owner decision. [Live evidence](docs/security/secret-remediation-2026-11-29/LIVE_CUTOVER_VERIFICATION_REPORT.md)

## 2026-11-30 legacy compatibility and recovery

- Confirmed the pre-PostgreSQL email exceptions in five available environment archives and multiple historical SQLite copies. No authenticated recovery was established for the affected account addresses or lookup indexes. An explicit parser now recognizes the historical organization metadata representation and preserves its bytes.
- Added shared backup validation, a read-only lookup guard, an all-or-nothing reindex path, and cutover checks for active fallback-key dependencies. No live credential or account settings were changed. [Legacy recovery status](docs/security/secret-remediation-2026-11-29/legacy-recovery/LIVE_SECRET_ROTATION_REPORT.md)

## 2026-11-30 independent live credential containment

- Rotated the live JWT, at-rest and TOTP wrapping credentials. Rewrapped 98 fields, verified independent readback, and activated separate throttle and human-code keys after checking both under lock.
- The fresh backup restored 85,738 rows in 47 tables. The cutover revoked one active user session and three organization sessions. The two remaining credentials and the email-identity records are still gated. [Live evidence](docs/security/secret-remediation-2026-11-29/legacy-recovery/LIVE_SECRET_ROTATION_REPORT.md)

## 2026-11-30 session confirmation and identity compatibility

- Foreground workspace checks now confirm the active account session with the server. Session generations and rejected-cookie tracking preserve sign-in and locked-vault UI across unrelated late failures. True revocation and expiry still require sign-in.
- Added a separate bounded verifier transition, authenticated post-TOTP upgrade, email envelope generations and a read-only retirement count. The identity preview still blocks live writes. No exposed key or affected record was changed in this continuation. [Evidence](docs/security/secret-remediation-2026-11-29/FINAL_IDENTITY_VALIDATION.md)

## 2026-11-30 historical identity recovery

- Historical editor configuration authenticated three account email envelopes. Two had matching archived ciphertext and historical lookup proof and were repaired in live PostgreSQL after an independent protected restore of all 47 tables, 85,751 rows and 77 foreign keys. A third record was preserved pending ownership verification of a normalized address collision.
- Live readback found 30 unreadable account emails and nine unreadable invitations. The 31 account lookup mismatches, two breach lookup mismatches and 683 supported legacy account lookups remain. The identity preflight still fails its integrity gate and retirement still reports 568 unversioned Argon2id and 218 bcrypt verifiers.
- Production configuration requires active key-generation labels for new email envelopes and password verifiers. The release remains **HOLD** at three of five live credential replacements. [Recovery evidence](docs/security/secret-remediation-2026-11-29/HISTORICAL_IDENTITY_RECOVERY.md)

## 2026-11-30 database integrity and test isolation

- Protected 1,020 existing workspace files and independently restored a fresh PostgreSQL snapshot with 47 tables, 85,751 rows and 77 validated foreign keys. Read-only before and after checks found 786 accounts and 11,548 vault items. No verified disposable accounts were found, and live records and credentials were preserved.
- Registration and isolated seeding now share a create-only transaction. Invitation ownership checks use verified lookup generations and pending-state updates. Admin access reviews reject stale revisions. The PostgreSQL identity registry and runtime role checks passed in isolation. Live activation remains gated by 30 unreadable and 31 unverified identities.
- Added attested test launcher paths and PostgreSQL CI coverage. Verified local PostgreSQL TLS and Redis prefix ACLs. The owner confirmed ordinary sign-in, vault unlock and tab switching. Release remains **HOLD** at three of five live rotations. [Evidence and remaining gates](docs/security/database-integrity-2026-11-30/FINAL_PRODUCTION_READINESS_REPORT.md)

## 2026-11-30 authorized test-data and identity cutover

- Verified the owner-approved retain set, independently restored the fresh database backup and rehearsed the cleanup with rollback. Live deletion removed 785 test accounts and 12 test organizations. The confirmed owner, organization, 54 vault items and MFA were preserved. No unresolved email or historical lookup dependency remains on the live dataset.
- Completed and verified live email key rewrap and registry activation after a second independent restore and rollback rehearsal. All five active primary credentials have been replaced. The last legacy verifier still requires owner sign-in with TOTP before its temporary previous pepper can retire. Production remains **HOLD**. [Cutover evidence](docs/security/database-integrity-2026-11-30/AUTHORIZED_TEST_DATA_CUTOVER.md)
- Verified identical owner TOTP enrollment across protected backups and the live database. The reported attempt failed code matching while its challenge remained active. Deployed precise 2FA retry handling and a verified post-MFA verifier migration flow locally. [Live verification](docs/security/database-integrity-2026-11-30/LIVE_TOTP_VERIFICATION.md)
- Recorded successful owner TOTP after the fix and verified one current verifier with zero legacy dependencies. Retired the previous verifier pepper from active configuration and verified the subsequent restart. The owner still has 54 encrypted vault items and enabled TOTP. [Retirement evidence](docs/security/database-integrity-2026-11-30/LIVE_TOTP_VERIFICATION.md)

## 2026-12-01 backend and database stabilization

- The standard backend baseline moved from 26 of 52 passing commands to 52 of 52. Each command ran on a separately attested SQLite fixture. The full PostgreSQL integrity matrix also passed.
- Scoped and atomic Admin approval transitions, normalized SQLite reviewer filtering, preserved billing snapshot revision checks, and handled concurrent matching billing receipts idempotently. [Backend regression report](docs/security/database-integrity-2026-11-30/BACKEND_REGRESSION_REPORT.md)
- Current inventory records 1,305 database source locations and 270 API registrations. Per-operation authorization evidence, shared-vault key lifecycle, physical hardware passkeys, external verification and release gates remain open. [Current checkpoint](MASTER_REMEDIATION_TRACKER.md)

## 2026-12-02–03 cryptographic performance and native provider

- Signup and KDF upgrade now authenticate committed wraps with the originating operation's nonextractable AES keys. Their independent Argon2 workloads drop from six to four and five to three respectively. No cost, encryption or persisted format was changed.
- Added the opt-in Node built-in Argon2 provider and start-up compatibility check. Recovery hashing is capped at one active worker and twelve pending jobs, retaining the existing global bounds. The Node 24 verifier tests, browser readback regression and actual one- and five-request PostgreSQL HTTP fixture passed. Host memory limited the load run.
- The final native-backed Edge and PostgreSQL lifecycle passed with two synthetic accounts, including MFA and lost-response recovery. The recovery reset API took 2.24–2.53 seconds, versus 15.30–16.57 seconds in the previous software-backed run.
- Fresh read-only PostgreSQL evidence covers one current account, 56 active items with 56 V2 envelopes, matching root profile mirrors and no enabled MFA row. The last 52/52 fallback suite and supplemental Redis and Edge/WASM candidate results are recorded separately. [Milestone acceptance](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md)
- Owner-facing processes predate these changes. An authorized rollout, private owner acceptance and the remaining release gates are still required. Release stays **HOLD**. [Provider comparison and verification](docs/security/zerokey-v2-milestone-01/ARGON2_PROVIDER_EVALUATION.md)

## 2026-12-03 final runtime candidate and privacy fixes

- Installed the existing SQLite and Prisma lockfile under isolated Node 24.23.0, ABI 137. The matching `better-sqlite3` 12.6.2 prebuild loaded. All 52 standard regression commands passed with the native Argon2id provider after adding the unchanged roadmap file needed by the Admin readiness case. Owner dependency directories and service configurations were preserved.
- Pinned React Router and React Router DOM to 7.18.5. The prior affected versions were 7.18.2. Both production lockfile scans reported zero advisories. The staged production build, security headers and 308-entry bundle scan passed.
- Replaced full-digest breach lookup with prefix-only requests and local suffix matching. Signup still blocks on positive or unavailable checks. Redis cache, public budget and bounded retry passed isolated tests. Signup stops generating weak recovery PDFs and retains offline custody and both-key confirmation. A reviewed encrypted download remains a production release requirement.
- Restricted PostgreSQL role and TLS 1.3 confirmed one account, 56 active items with 56 V2 envelopes, matching root-wrap mirrors and zero enabled MFA rows before owner acceptance. A new protected restore and the later frozen-state readback matched 49 tables, 209 rows and 78 foreign keys. The approved rollout started both local components under Node 24.23.0, with native Argon2id on the backend. The first host check was blocked by an approval-review limit. On retry the app and both dedicated dependencies were already stopped. They were brought up using their existing data and configuration. Live routes, the served bundle, restricted PostgreSQL TLS connection, Redis TLS and named ACL, and an actual Redis public-range cache write passed. Private owner acceptance and production release gates remain open. [Runtime integration and rollout](docs/security/zerokey-v2-milestone-01/FINAL_RUNTIME_INTEGRATION_REPORT.md)

## 2026-12-03 2FA management confirmation

- Settings initially sent the entered factor to an endpoint requiring a separate step-up grant. The generic step-up popup consumed another factor, and the eventual action expected yet another confirmation. Settings now submits one selected factor with an authenticated, CSRF-protected, expiring challenge bound to the session and the specific change. The server consumes the challenge and factor and commits the change in one transaction. Disabling still revokes other sessions and clears login challenges. Regeneration rotates the backup-code set. Other step-up consumers retain their existing behavior.
- Edge and disposable PostgreSQL reproduced the enrollment code rejection, then disabled 2FA with a single fresh authenticator code. A second enrollment was disabled with one backup code. Both Settings actions completed without opening the generic popup. Frontend type, lint, enrollment and secure build checks passed. The owner approved a coordinated local restart. The new Settings bundle and backend are live on Node 24.23.0 with five guarded routes, PostgreSQL TLS and dedicated Redis TLS/ACL verified. [Live 2FA update](docs/security/zerokey-v2-milestone-01/FINAL_RUNTIME_INTEGRATION_REPORT.md)
- The final disposable SQLite integration passed with the same Node 24 native configuration. Session binding, OTP replay protection, backup-code rotation, denial of a replaced code and other-session revocation were verified.

## 2026-12-05 Milestone 02 comprehensive verification

| Finding | Severity | Disposition |
| --- | --- | --- |
| SQLite regression reported incompatible Node ABI as test failures | Low | Runner now reports blocked before scheduling. Real Node 24 mismatch and permanent no-fan-out regression passed. |
| Disposable SQLite launcher inherited the invocation directory | Low | Fixed backend working directory for child commands and disabled Prisma Checkpoint for the fixture. The permanent runner test checks both child launches. Root-invoked API and tenant fixtures passed. |
| Vault lock source assertions referenced retired code | Low | Updated the regression to verify centralized key retirement, worker cancellation and both scope generations. Focused test and executable lifetime checks passed. |

The standard disposable backend suite ran all 52 commands. The only initial failure was the retired vault-lock assertion and its corrected retest passed. The 5,632 bounded WASM inputs and 24 Windows native tests passed. The 270-route inventory links 254 routes to scoped runtime evidence. A disposable authenticated Redis fixture passed. All four exact browser/PostgreSQL tracks stopped at the prescribed startup guard. Independent review, device execution, external dependency advisories, release signing and protected owner acceptance remain open. [Comprehensive results and blockers](TEST_RESULTS.md#milestone-02-comprehensive-qualification--2026-12-05)

## 2026-12-03 Milestone 01 closure checkpoint

- Read-only owner-origin verification matched the live Node 24.23.0 native Settings release, the signed-out route guards, PostgreSQL TLS 1.3 with a restricted role, and dedicated Redis TLS/named ACL. The live database contained one account, 56 active encrypted items with 56 V2 envelopes and one matching independent profile pair. No user records or cryptographic settings were modified for verification.
- The owner confirmed the earlier TOTP disable event was intentional. The fresh private-browser acceptance workflow is under way. Current controlled timing and correctness checks on two disposable Edge/PostgreSQL accounts passed. The browser provider is the main latency contributor. [Acceptance decision](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md) · [Timing evidence](docs/security/zerokey-v2-milestone-01/MILESTONE_01_PERFORMANCE_VARIABILITY.md)
- Fresh Node 24 TOTP and 254-scenario API admission regressions passed. The Milestone 02 design handoff covers candidate selection, compatibility, packaging, lifecycle and Recovery Kit security. Production release remains on hold. [Engineering handoff](docs/security/zerokey-v2-milestone-01/MILESTONE_02_RUST_CORE_HANDOFF.md)
- Latest scoped readback verified 56 active encrypted items and 56 V2 item-key envelopes. The account holding those items had two new sessions and one revocation on the current release. It showed zero active TOTP enrollments and zero successful MFA login events. Milestone 01 remains on hold for private owner acceptance. The Milestone 02 handoff explicitly assigns workflow performance, shared helpers and providers, the policy registry, the migration engine and the authenticated Recovery Kit within the three approved domains. [Master tracker](docs/security/zerokey-v2-milestone-01/MILESTONE_01_MASTER_TRACKER.md)

## 2026-12-03 owner-confirmed MFA reconciliation

- **Milestone 01 verified and closed.** The controlled post-deployment check matched the owner account, issued challenge, TOTP success and committed new session. PostgreSQL confirmed active enrollment and 56 V2 vault items. The owner confirmed vault unlock and imported-item decryption. Production readiness remains **HOLD**. [Authoritative closure](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md)

## Milestone 02 provider qualification

- Noble 2.4.0 passed the ten-vector matrix, Edge SIMD/scalar and no-WASM parity, worker termination and cleanup, the offline V1 reader's CSP, and extended PostgreSQL recovery, credential-transition and root-rotation regression. The 44,649-file stage passed its inventory and packaged HTTP checks. The latest combined browser lifecycle stopped at 694 MiB under the 700 MiB guard. Development promotion requires that remaining browser receipt. The original 44,389-file rollback inventory reverified in full. [Qualification receipts](docs/security/zerokey-v2-milestone-02/NOBLE_2_4_0_QUALIFICATION.md)

- The existing isolated Rust crate now exposes a borrowed Recovery Kit V1 header view. The Node/WASM test matched the application's structural parser for 2,846 synthetic cases, with exact admitted header, salt and nonce output. Native execution and any application authority change remain gated. [Shared Core evidence](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md)

- Added isolated Rust policy, root and item envelope, credential, Organization canonicalization, backup, migration, provider and resource contracts. Their WASM equivalent and boundary suite passed 2,402 checks. System tooling authorization, native execution, full Organization JSON compatibility and the guarded Noble browser lifecycle remain open. [Current source, test results and installation steps](docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md)

- The isolated Noble 2.4.0 candidate enforces explicit Argon2 costs and passed bidirectional envelope, proof, kit, backup and verifier compatibility, including archived 2.0.1 source. OpenPGP bridge output and cooldown keys matched. Full browser and release gates remain open, so the verified package stays on 2.0.1. [Dependency qualification](docs/security/zerokey-v2-milestone-02/NOBLE_2_4_0_QUALIFICATION.md)

- The 180-second sustained capacity fixture completed two logins and two recovery unlocks from the verified release, with zero unexpected failures. The 700 MiB guard stopped dispatch at 699.1 MiB. Node RSS dropped from a 317.2 MiB peak to 183.9 MiB after idle. Reanalysis put the historical OpenPGP working-set maximum before dispatch, with a different process mix. The fixed-note same-context fixture is ready and still requires headroom. [Resource evidence and reproduction](docs/security/zerokey-v2-milestone-02/RESOURCE_QUALIFICATION.md#working-set-peak-attribution)

- Fresh synthetic checks found `argon2-rust` scalar/SIMD compatible with the 33-byte recovery context and faster in the isolated V8 probe. Noble 2.4.0 is a narrower offline/no-WASM candidate. Browser and release qualification remain open for both. Keep the current OpenPGP worker, Noble compatibility paths and Node 24 native server provider. [Remaining Noble paths and scope](docs/security/zerokey-v2-milestone-02/ARGON2_REMAINING_PATHS.md)

- Current resource evidence matches the immutable 44,389-file package and retained rollback. Both providers completed two app lifecycles and passed exact-worker cancellation/restart. Short API capacity reached ten successful concurrent requests and enforced bounded refusal at 25. Performance and cleanup evidence are recorded separately from longer-duration, device and production acceptance gates. [Resource qualification](docs/security/zerokey-v2-milestone-02/RESOURCE_QUALIFICATION.md)
- Final local hardening isolates in-flight item and approval reads, guards Personal Vault commit readback across session changes, and enforces the scoped Organization secure wrap profile while preserving legacy metadata and read framing. The historical fixture, targeted Admin browser switch and six authenticated tenant route scenarios passed. Resource limits and independent approval steps remain explicit. [Technical disposition](docs/security/zerokey-v2-milestone-02/TECHNICAL_COMPLETION.md) · [Test evidence](TEST_RESULTS.md#milestone-02-final-local-hardening--2026-12-04)
- Reconciled all 42 historical algorithm rows and updated the separated key roles. Signup, recovery, KDF upgrade and the transaction guard now use one prepared-profile readback check. Node 24/PostgreSQL verified registration rollback, concurrent recovery/upgrade, restart and two protected fixture backup restorations. Firefox verified the compiled session and fresh MFA workflows. The authority and deployment status for every gate are recorded in the current matrix. [Acceptance matrix](docs/security/zerokey-v2-milestone-02/ACCEPTANCE_MATRIX.md) · [Operational acceptance](docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md)
- Adopted the Deep Research reconciliation as the twelve-milestone roadmap. The original 42 algorithm rows remain compatibility evidence. The current registry and key inventory classify write, retained-read and disabled future roles, including independent Account and Recovery credentials assigned to M03. [Canonical roadmap and tracker](docs/security/zerokey-v2-milestone-01/ZEROKEY_V2_MASTER_ARCHITECTURE.md)
- Personal Vault now uses one item-key envelope parser across the API, browser and root-rotation workflow. The old API could accept an arbitrary positive item version. The new policy preserves supported V1/V2 and legacy root-only behavior, rejects malformed envelopes and blocks downgrade. Organization member key verification now rejects unknown key purposes before importing a key. [Runtime contracts](docs/security/zerokey-v2-milestone-02/CRYPTO_ARCHITECTURE.md#authoritative-helper-ownership)
- Firefox 153.0 passed the compiled OpenPGP worker and offline Recovery Kit reader checks. The compiled release also passed disposable PostgreSQL sessions, scoped Organization/Admin access, vault decryption and fresh TOTP audit reconciliation. The standalone reader verifier passed independent-signature tests with a fixture signer. Real signing trust, Safari/device and complete browser-resource evidence, protected release backup, activation packaging and authorized owner acceptance remain open. [Current acceptance matrix](docs/security/zerokey-v2-milestone-02/ACCEPTANCE_MATRIX.md)

- Centralized root profile framing and Organization signature canonicalization across browser and backend, with existing local key custody and Admin evidence formats preserved. Disposable PostgreSQL repeated encrypted/manual signup, MFA, recovery, exact readback and KDF upgrade, while offline fuzzing rejected 2,727 malformed frames. Organization scope fixtures and Admin no-decrypt tests passed. [Shared helper evidence](docs/security/zerokey-v2-milestone-02/CRYPTO_ARCHITECTURE.md#authoritative-helper-ownership)
- The KDF upgrade transaction now checks reread bytes against the prepared master wrap and its recovery and revision invariants. PostgreSQL rolled back a post-write mutation, preserved decryption across two upgrades and restart, and committed only one recoverable revision in a concurrent upgrade, passphrase change and recovery reset. The current frontend and rollback both served retained entry workers. [Acceptance gates](docs/security/zerokey-v2-milestone-02/ACCEPTANCE_MATRIX.md)
- Normal builds now select OpenPGP SIMD or scalar for qualified browser Argon2id profiles and retain Noble for compatibility and the standalone reader. Pinned artifact integrity, readiness, worker teardown, local CSP and frontend rollback were verified in isolation. Two-account disposable PostgreSQL lifecycle acceptance includes encrypted and manual signup, interrupted signup/reset reconciliation, MFA, decryption and recovery after KDF upgrade. Production remains **HOLD**. [Current milestone tracker](docs/security/zerokey-v2-milestone-02/ACCEPTANCE_MATRIX.md)
- The shared Rust admission contract now serves both experimental Rust WASM builds. Microsoft scalar and OpenPGP SIMD/scalar preserve all tested envelope outputs and the exact recovery context. OpenPGP with full linear-memory cleanup leads the measured browser comparison. The running application still uses Noble and the verified Node 24 provider. End-to-end provider qualification remains pending. [Provider evidence](docs/security/zerokey-v2-milestone-02/ARGON2_COMPATIBILITY_REFINEMENT.md) · [Architecture](docs/security/zerokey-v2-milestone-02/CRYPTO_ARCHITECTURE.md)
- The authenticated `.zkr` Recovery Kit now integrates with signup and the build generates a separate offline reader. Native interoperability, malformed and tampered inputs, and the manual and encrypted signup branches passed isolated verification. Production deployment, owner acceptance and browser-provider promotion remain separate gates. [Recovery Kit](docs/security/zerokey-v2-milestone-02/RECOVERY_KIT.md)

### Earlier reconciliation checkpoints

- The owner reported successful fresh MFA and imported-item decryption on the corrected release. Both running listeners and the served shell match the final local activation receipt. Read-only reconciliation found 56 active V2 items, a complete TOTP enrollment, and zero post-activation challenges, successful MFA events, new sessions or updates to the owner's last-login state. The last confirmed MFA login predates activation. Closure and Milestone 02 await correlation of the reported test. [Current acceptance decision](docs/security/zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md)

- The final corrected local release is active. It serves both current and compatible historical chunks, applies explicit asset delivery policies and runs the server-only activity-action policy. The rollback path was exercised before successful activation. Node 24 native Argon2id, the actual PostgreSQL TLS session and the Redis TLS ACL connection were verified. Pre-deployment owner TOTP was matched to a committed session. Final closure awaits the post-deployment private check. [Live release evidence](docs/security/zerokey-v2-milestone-01/MILESTONE_01_MFA_RECONCILIATION.md)

- Follow-up confirmed the intentional disable and subsequent complete TOTP re-enrollment. Read-only PostgreSQL correlated the owner’s browser with the latest issued MFA challenge. The owner confirmed the verification screen now loads. A consumed challenge and successful MFA audit record remain pending.
- The previous frontend served the SPA HTML for an obsolete hashed MFA module after a release change. The staged build loads both sign-in screens together, preserves approved prior assets, handles unknown asset requests with a proper `404` and scopes responsive corrections to the 2FA screens. The release candidate remains staged pending approval to restart the frontend. Milestone 01 remains open, so Milestone 02 has yet to begin. [Follow-up evidence](docs/security/zerokey-v2-milestone-01/MILESTONE_01_MFA_RECONCILIATION.md)

- Recorded all eight owner-confirmed private results. Current live evidence confirmed past TOTP enrollment and later disable on the account with all 56 encrypted items. The PostgreSQL primary has no retained fresh-login MFA challenge or verification event for either local account. The remaining Milestone 01 closure gate is correlating the reported fresh MFA login with the active origin, account and server evidence.
- The isolated Edge/PostgreSQL flow passed fresh TOTP, challenge consumption and cleanup, session issuance, server audit and decryption. Fixed duplicate Settings audit writes in source and verified exactly one audit row per enrollment or disable on disposable data. The deployed artifacts, both local accounts, existing credentials and all live audit rows were preserved. Milestone 02 source work is authorized after verified Milestone 01 closure. Overall production readiness remains **HOLD**. [MFA reconciliation](docs/security/zerokey-v2-milestone-01/MILESTONE_01_MFA_RECONCILIATION.md)
