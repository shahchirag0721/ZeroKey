# ZeroKey V2 — Unified Rust Architecture, Verification and Execution Roadmap

**Revision 22 · 25 December 2026 IST.** The [milestone review](security/zerokey-v2-milestone-02/MILESTONE_REVIEW.md) updates the December 5 baseline. M02 remains ACTIVE / HOLD. Hosted testing is paused.

**Seedha status:** M01 verified aur closed hai. M02 mein Shared Rust Core, staged WASM bindings aur Windows native workflows ka substantial implementation hai, lekin M02 abhi **ACTIVE / HOLD** hai. M03–M12 planned hain; unka complete implementation claim nahi hai. Production readiness **HOLD** hai.

**Ab follow kya karna hai:** neeche diya gaya Rust-based target, original twelve-milestone order, aur har milestone ke verification gates. Purana JavaScript-first architecture future target nahi hai. React/TypeScript UI, browser adapters, compatible readers, Node APIs aur qualified cryptographic providers apne justified roles mein rahenge. Yeh Java-to-Rust migration nahi: existing client JavaScript/TypeScript se reusable Shared Rust Core ki staged migration hai.

This is the consolidated execution/readiness view requested by the owner. It reconciles all three supplied documents; it does not erase original requirements, historical evidence or security gates. The existing master roadmap retains the milestone scope; the latest source and artifact-specific receipts determine implementation status. Use this file as the single starting point, then follow the linked evidence for detailed acceptance. When evidence changes, update this file and the underlying trackers together.

The existing website is the primary product. Current engineering prioritizes actual website callers, historical compatibility and guarded browser/PostgreSQL qualification. Separate Android, iOS/iPadOS, Windows, macOS and Linux apps, standalone UI, browser extension product development and unnecessary Kotlin/Swift feature expansion are deferred. Maintain existing bindings and interoperability tests for shared correctness. Mandatory platform acceptance remains open unless the owner expressly revises its scope.

## 1. Reading order and evidence rules

1. Read the dashboard and immediate work queue in sections 2 and 3.
2. Follow architecture and ownership in sections 4–6.
3. Execute the milestone contracts in section 7 in order.
4. Preserve the cryptographic and release gates in sections 8–11.
5. Update the evidence ledger in section 12 after every batch.

| Label | Exact meaning |
| --- | --- |
| IMPLEMENTED | Source exists; execution and release acceptance are separate. |
| TESTED | Named test passed for the identified source/artifact and environment. |
| STAGED | Isolated candidate or opt-in caller exists; not necessarily active in the application. |
| QUALIFIED IN SCOPE | Specified acceptance passed for a named platform and operation only. |
| PARTIAL | Some requirements or platforms remain open. |
| BLOCKED | A named prerequisite prevents a required check. |
| PROPOSED / DEFERRED | Target design or future work, not completed product behavior. |
| NOT AUTHORIZED | Implementation/activation is outside the current milestone authorization. |
| VERIFIED AND CLOSED | Formal milestone acceptance, with its evidence and residual risks retained. |

Fresh checks below are distinguished from inspected historical receipts. A test count is not a completion percentage. A Windows C-header check does not establish Swift/iOS support. Node execution of browser crypto does not establish browser integration. A prior compiled WASM test does not prove newer source builds to the same binary.

## 2. How much is complete?

**Milestone accounting: 1 closed, 1 active and not closed, 10 planned.** This is a count of milestones, not an estimate that 1/12 of engineering effort or security assurance is complete.

| Milestone | Present decision | Existing foundation | What prevents closure |
| --- | --- | --- | --- |
| M01 Safe Upgrade and Native Foundation | VERIFIED AND CLOSED | Native server Argon2id, independent wraps, owner MFA/vault acceptance | Preserve closure; reopen only on concrete regression. |
| M02 Unified Crypto-Agility and Shared Rust Foundation | ACTIVE / PARTIAL / HOLD | Rust SDK, frozen policy, codecs, WASM conformance, Windows native crypto, C ABI and generated bindings | Exact staged browser/PostgreSQL lifecycle, historical breadth, devices, resources, independent review, release trust and owner acceptance. |
| M03 Registration and Identity | PLANNED | Existing registration, V1 credentials and bootstrap source | New 256-bit independent credentials, V2 Kit and versioned migration acceptance. |
| M04 Authentication and Authorization | PLANNED | Existing proof, MFA, sessions and backend guards; native proof fixture | Reviewed protocol evolution and complete authorization qualification. |
| M05 Personal Vault | PLANNED | Existing encrypted vault; native item/root interop | Complete field, attachment, search, clipboard, history and import/export qualification. |
| M06 Key Lifecycle and Recovery | PLANNED | Current recovery/upgrade, archive and readback foundations | All key rotations, compromise recovery, anti-rollback and restored-backup acceptance. |
| M07 Organization and Enterprise | PLANNED | Wire/signature/grant contracts; native provider source | Native crypto qualification, archived formats, multi-member rekey/revocation; paused writes stay gated. |
| M08 Sharing, Emergency and Admin | PLANNED | Existing browser sharing and server governance | Shared client contracts, consent, exact-action approvals and independent privilege testing. |
| M09 Post-Quantum Crypto Agility | PLANNED / DISABLED | Version allowlists and candidate registry | Reviewed provider/protocol, migration and resource qualification. |
| M10 Device and Session Security | PLANNED | Scope/cancellation guards and platform binding foundations | Real device custody, cross-tab/switching, extension/native lifecycle and compromise handling. |
| M11 Infrastructure and Scalability | PLANNED | PostgreSQL, Redis, existing staging/backup evidence | Full capacity, signed provenance, disaster restore, operational controls and rollout. |
| M12 Independent Verification | PLANNED | Prior internal audits and regression evidence | Independent review, supported-device evidence and final production go/no-go. |

Existing functionality in M03–M12 is a reusable baseline, not proof that those future milestone acceptance contracts are fulfilled.

```mermaid
flowchart LR
  M01["M01 CLOSED"] --> M02["M02 ACTIVE - HOLD"]
  M02 --> G{"M02 acceptance passed?"}
  G -->|No| Q["Complete current queue"]
  Q --> M02
  G -->|Yes and next scope authorized| M03["M03 Identity"]
  M03 --> M04["M04 Auth"] --> M05["M05 Vault"] --> M06["M06 Lifecycle"]
  M06 --> M07["M07 Organization"] --> M08["M08 Sharing and Admin"]
  M08 --> M09["M09 PQ"] --> M10["M10 Devices"] --> M11["M11 Infrastructure"] --> M12["M12 Independent acceptance"]
  classDef closed fill:#dcfce7,stroke:#15803d,color:#111;
  classDef hold fill:#fef3c7,stroke:#b45309,color:#111;
  class M01 closed;
  class M02,G,Q hold;
```

## 3. Abhi kya karna chahiye: ordered M02 work queue

| Order / gate | Concrete action | Required proof before marking done | Current state |
| --- | --- | --- | --- |
| Q01 Evidence baseline | Snapshot source, feature flags, lockfiles, generated policy and exact candidate/rollback hashes. Match new native bootstrap, Kit writer and Organization source to receipts. | Source-to-artifact manifest and an explicit tested/untested list. | Fresh workspace and caller manifest, byte-matched readback rebuild, seven retained Windows ABI files and full candidate/rollback trees verified. |
| Q02 Browser startup | Reproduce Edge and Chrome startup independently on a host retaining the existing memory floor, and collect fault evidence before running crypto. | Each engine reaches the fixture page, with sandbox and normal protections retained. | The corrected runner later passed standalone Edge navigation. Chrome reached the marker but stopped below the RAM floor. The Linux sandbox prevented Chromium startup. Combined release lifecycles remain open. |
| Q03 Noble candidate | Run the exact Noble 2.4.0 candidate through the combined disposable PostgreSQL/browser lifecycle. | Registration, fresh MFA, unlock, recovery, KDF upgrade, item readback, cancellation and retained 2.0.1 rollback pass on that pair. | The new executable preflight blocked the exact candidate and rollback at 811 MiB and 836 MiB. Separate run receipts pin the expected inventories. Both browser lifecycles remain open. |
| Q04 Rust staged callers | Qualify actual recovery/KDF/vault callers in a browser with real disposable transport and approved WASM digest. | No verifier fallback on failure, one mutation, authenticated readback, lock/logout/switching, stale rejection and rollback selection. | Packaged HTTP on disposable PostgreSQL and compiled worker evidence are retained for the exact 43,742-file pair. The fixture now captures the package and entry digests, asserts Rust or ESM selection and checks document CSP in the browser. Both fresh runs were blocked before launch. |
| Q05 Native SDK interoperability | Maintain current isolated native behavior and bindings where needed for website compatibility. | Bidirectional fixtures, identity bindings, issuer/recipient/signature verification, low-order key rejection, cleanup and resource bounds. | Earlier Windows native vault and Organization interoperability, C and Kotlin/JVM checks passed. Fresh [locked build and generation](security/zerokey-v2-milestone-02/UNIFFI_REVIEW.md) passed. Platform runtime gates remain open. |
| Q06 Historical corpus | Complete authorized archived-format review using synthetic/minimized copies and unchanged format semantics. | Unicode/UTF-16, whitespace, Base64, non-aligned Argon memory, 256 MiB boundary, legacy nonce, JSON signing, invalid UTF-8 and all preserved envelopes. | Shared example and synthetic V1 restore checks passed. Independent archive-dependent acceptance remains open. |
| Q07 Platform and workload | Execute supported browser/device/native matrix and sustained, concurrent and faulted flows. | Target-specific p50/p95/p99 where sample size supports them, CPU/memory/cleanup, queued refusal and no weakened KDF. | Physical Android/iOS, Safari, Apple/native and Linux runtime breadth open. |
| Q08 Independent and supply-chain review | Review exact Rust, FFI, WASM, provider, offline-reader and paired-release artifacts, and produce SBOM, provenance and trusted signatures. | Independent reviewer findings closed and trusted distribution and complete rollback verified. | Frontend and backend lockfile-based CycloneDX SBOMs and candidate source and asset hashes are available. Independent review, complete cross-platform qualification and approved release signing remain open. |
| Q09 Activation and closure | Prepare reviewed pair, protected backup/restore and rollback; obtain deployment authorization, then private owner acceptance. | Activated artifact hashes, runtime guards and owner sign-in/MFA/vault/recovery results tied to that release. | Blocked on earlier gates and operational approval. |

Keep the documented **700 MiB test floor**, **828 MiB concurrent-dispatch guard** and **2.1 GiB available-memory start requirement for the combined suite** in their respective test contexts. They are recorded qualification safeguards, not universal product RAM requirements. Re-measure current headroom; old measurements are not today's available memory. Do not bypass a guard to get a green result.

Safe work while Q02/Q03 are blocked: source/receipt reconciliation, bounded native fixtures, compatibility corpus, parser/property/fuzz work, caller ownership and release manifests. Do not promote an unqualified browser path or automatically start M03.

[Startup and release lineage evidence](../TEST_RESULTS.md#milestone-02-release-lineage-and-chromium-startup--2026-12-05) · [Interoperability evidence](../TEST_RESULTS.md#sdk-interoperability-and-staged-policy--2026-12-05) · [Module and forty-section ledger](../docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE_REQUIREMENTS.md)

## 4. Reconciliation: old JS direction versus adopted Rust direction

| Older statement or ambiguity | Unified decision | Evidence boundary |
| --- | --- | --- |
| Rust is only a small experimental metadata parser | Shared Rust Core is the primary long-term reusable client SDK for suitable security and workflow logic. | SDK/native implementation exists; not every product caller uses it. |
| Keep all semantic logic in TS/ESM forever | Progressively migrate qualified portable responsibilities to Rust; keep one reviewed policy source with generated bindings. | Browser ESM remains active during staged replacement and for justified compatibility. |
| Rust means rewrite the complete product | Retain React/TS presentation, platform integrations, Node business logic, PostgreSQL transactions and Redis. | Client SDK never replaces independent server enforcement. |
| A Rust provider must replace OpenPGP/Web Crypto | Choose providers by compatibility, assurance and measured performance. | Native `argon2-verus` is an isolated implementation, not automatic browser/server promotion. |
| Windows native linking is blocked | Older missing-linker/SDK notes are historical; latest December 5 receipts record Windows x64 native and ABI success. | Native code added after those receipts needs fresh evidence. |
| Noble 2.4.0 is already the workspace baseline | Frontend/backend lockfiles still resolve 2.0.1; 2.4.0 is a separate staged candidate. | Candidate integration and approved promotion remain separate. |
| Any previous browser pass qualifies the new SDK | Earlier provider/browser evidence applies only to its exact build. | Latest SDK browser startup/lifecycle remains open. |
| Kit writer / native Organization implementation absent | Current source contains `NativeKitWriter`, bootstrap and optional Organization provider. | Source observed; matching full qualification not established in this batch. |
| All future milestones must disappear into M02 | Preserve all twelve substantive milestone scopes and their order. | M02 adds reusable foundations; M03–M12 activation remains future scope. |

### Current implementation and target architecture

Solid arrows below describe observed source responsibilities. Dotted arrows identify staged or future adoption, not deployed claims.

```mermaid
flowchart TB
  UI["CURRENT React / TypeScript web UI"] --> TS["CURRENT client orchestration and custody"]
  Spec["CURRENT frozen policy v1"] --> ESM["Generated ESM / TS policy"]
  Spec --> RC["Rust policy and portable contracts"]
  TS --> ESM
  TS --> WC["Web Crypto: browser keys, AEAD, HKDF, signatures"]
  TS --> WK["Bounded Argon worker"]
  WK --> OP["OpenPGP SIMD / scalar: normal-build provider"]
  WK --> NJ["Noble: compatible profiles / no-WASM"]
  TS -. "explicit staged selection" .-> RW["Digest-checked Rust WASM readback"]
  RW --> RC
  NC["TESTED Windows synthetic native consumer"] --> RC
  RC --> NP["Isolated native provider"]
  TS -->|"Authenticated HTTPS; ciphertext and scoped proofs"| API["Node API: independent auth / tenant / MFA / transactions"]
  API --> DB["PostgreSQL"]
  API --> Redis["Redis scoped coordination"]
```

```mermaid
flowchart TB
  Web["Web + Chrome / Edge / Firefox / Safari extensions"] -.-> WB["WASM / TS host binding"]
  Mobile["Android + iOS / iPadOS apps: FUTURE"] -.-> MB["UniFFI Kotlin / Swift"]
  Desktop["Windows / macOS / Linux + CLI: FUTURE clients"] -.-> NB["Native Rust / narrow C ABI"]
  Offline["Offline recovery / backup utilities"] -.-> OB["Qualified standalone native or generated ESM"]
  WB --> SDK["TARGET Shared Rust Core SDK"]
  MB --> SDK
  NB --> SDK
  OB --> SDK
  SDK --> P["Qualified provider interfaces"]
  SDK --> H["Host: randomness, secure storage, network, lifecycle"]
  P --> B["Browser: OpenPGP / Noble / Web Crypto"]
  P --> N["Native: compatible KDF / AEAD / hashes / signatures"]
  H --> API["Independent Node API authorization"]
  API --> Data["PostgreSQL / Redis / future encrypted object storage"]
```

Do not create every proposed crate or app automatically. The existing `crypto/Cargo.toml` workspace contains `core` and `platform`; `native`, `browser-argon2` and `platform/uniffi` are separate/excluded packages. Qualify each relevant manifest and feature set; a workspace-only test does not cover all of them.

## 5. Rust module ownership and migration contracts

Each migration needs current caller discovery, exact format parity, target-platform tests, resource measurements and rollback. The table specifies logical modules, not mandatory new crates.

| Group | Current evidence / source | Target Rust responsibility | Retained owner and remaining gate |
| --- | --- | --- | --- |
| 01 Policy/registry | `crypto/policy/v1.json`, generated Rust/ESM; fresh parity passed | Typed version, purpose, profile and capability decisions | Reviewed frozen spec; independent backend admission. No duplicated handwritten authority. |
| 02 Credentials/identity | `crypto/core/src/credentials.rs`, `sdk/identity.rs`; codecs/proof fixtures | Canonical codecs, bounded credential preparation, versioned identity | Host entropy/storage and TS entry points; historical Unicode and M03 formats pending. |
| 03 Envelopes/formats | `envelope.rs`, `readback_wire.rs`, `recovery_kit.rs`, `backup.rs` | Bounded parsing, exact AAD/context and strict version/schema checks | Providers authenticate contents; archived-format review and both read/write directions required. |
| 04 Providers | `provider.rs`, `resource.rs`, `crypto/native`, `crypto/providers` | Capability routing, admission and typed errors | Host loads approved providers; no retry after tag/credential/integrity failure. |
| 05 Personal Vault/keys | `sdk/vault.rs`; native root/item interop receipts | Scoped key handles, root/item workflow coordination, field binding | Browser `CryptoKey` custody and existing TS callers remain; M05 acceptance separate. |
| 06 Recovery/backups | `sdk/artifacts.rs`, native backup/Kit modules | Authenticated Kit/archive workflows and bounded lifetime | Host reads files, validates archive schema and controls offline distribution. New writer evidence pending. |
| 07 Migration | `migration.rs`, readback contracts; staged recovery/KDF callers | State transitions, expected revision/generation, same-root readback | TS transport; Node/PostgreSQL own atomic commit. Full staged transport acceptance pending. |
| 08 Organization | `organization.rs`, `sdk/organization_grant.rs`; optional native provider source | Signed framing, grant admission and recipient/tenant/generation scope | Existing ESM signing and server verification stay; native crypto/archive qualification pending. |
| 09 Auth client | `sdk/identity.rs`; native proof parity | Client proof and qualified versioned protocol coordination | Server owns MFA, credential verification, session issuance and authorization. M04 protocol work future. |
| 10 Sharing/emergency/Admin client | Existing TS crypto and Node governance | Reusable recipient formats, consent/scope contracts | Admin authority, approvals and audit stay server-side. M08 implementation pending. |
| 11 Device/operation | `operation.rs`, SDK scope guards | Cancellation, epochs, late-result rejection, bounded handles | Tabs, workers, OS storage and biometric/autofill integrations are host adapters; physical-device tests open. |
| 12 Models/sync | Borrowed typed records, revisions, grants and errors | Portable encrypted models and future conflict semantics | Existing API/storage contracts retained. Future encrypted sync is not delivered. |
| 13 PQ agility | Unsupported profiles rejected; future registry | Future reviewed algorithm/version negotiation | M09 provider and protocol review required before activation. |

Function-level starting points: [SDK ownership](../docs/security/zerokey-v2-milestone-02/SDK_FUNCTION_OWNERSHIP.md), [13-module and 40-section mapping](../docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE_REQUIREMENTS.md), [current SDK qualification](../docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE.md).

Classify each function as migrate, partially migrate, retain, host adapter, historical compatibility, future, remove after verified replacement, or reject migration with rationale. Record file/symbol, static and dynamic callers, benefit, risk, memory cost, tests and rollback. Backend validation cannot be deleted just because a Rust client validator exists.

Before removal check workers, routes, offline tools, CLI, feature flags, Rust features, migrations, tests, dynamic imports, production bundle reachability and rollback artifacts. Record removal evidence and performance impact. Existing source is not dead code merely because the new SDK compiles.

## 6. Security domains, workflows and platform boundaries

### Personal Vault, Organization and Admin key custody

```mermaid
flowchart TB
  MP["Master passphrase + Account Secret"] --> MK["Purpose-bound master wrapping key"]
  RK["Independent Recovery Secret"] --> RW["Independent recovery wrapping key"]
  MK --> MW["Master envelope"]
  RW --> RE["Recovery envelope"]
  MW --> VR["Same Personal Vault Root: client custody"]
  RE --> VR
  VR --> IW["Domain-separated item-wrap key"] --> IK["Independent item DEK"] --> Fields["Authenticated encrypted fields"]
  Member["Verified Organization member identity"] --> Grant["Recipient-specific signed grant"]
  Grant --> SVK["Separate Shared Vault Key / generation"] --> OIK["Organization item key"]
  OIK --> OData["Tenant-bound ciphertext"]
  Admin["Scoped Admin identity + independent step-up"] --> Controls["Policy / approvals / audit / server-owned secrets"]
  Controls --> Deny["No Personal Vault or universal decrypt authority"]
```

Shared code never means shared secrets. Membership does not grant all vault keys. Server proof handling is protocol-specific; personal master passwords, recovery keys, roots and item plaintext remain client-owned. Record residual compromised-unlocked-client risk; Rust/WASM does not protect data from every compromised trusted host.

### Provider routing, historical Argon2 and no-WASM

```mermaid
flowchart TD
  Input["Version + exact purpose/context + work factors"] --> Policy["Validate frozen policy and bounded resources"]
  Policy --> Cap{"Exact supported capability?"}
  Cap -->|Browser normal build| OP["Verified OpenPGP SIMD / scalar"]
  Cap -->|Preselected compatibility or no-WASM| Noble["Qualified Noble path"]
  Cap -->|Native SDK fixture| Native["Compatible native provider"]
  Cap -->|Unsupported| Reject["Reject; preserve original record"]
  OP --> Verify["Authenticate output and original envelope"]
  Noble --> Verify
  Native --> Verify
  Verify -->|Wrong secret / tag / integrity| Stop["Fail closed; no alternate-provider retry"]
  Verify -->|Valid and scope current| Use["Release result within original scope"]
```

Preserve the exact **33-byte** recovery-wrap Argon2 associated data defined by frozen policy and independent fixtures. Do not infer its bytes from a prose label or shorten it to fit a provider. A candidate with a 32-byte AD limit cannot replace this path. Preserve non-aligned historical memory profiles and the 256 MiB compatibility boundary without changing parameters.

### Registration, login/MFA, unlock and API data flow

```mermaid
sequenceDiagram
  participant U as User / UI
  participant C as Local client + qualified core/provider
  participant S as Node API
  participant D as PostgreSQL
  U->>C: Registration credentials / recovery custody
  C->>C: Generate independent secrets and root; create wraps
  C->>C: Save/reopen Kit or verify manual saved keys
  C->>S: Derived auth proof + encrypted metadata
  S->>D: Atomic registration and independent validation
  D-->>S: Committed profile
  S-->>C: Authorized readback
  C->>C: Check exact committed wraps and scope
  U->>C: Later login
  C->>S: Protocol proof
  S-->>U: MFA challenge when required
  U->>S: Fresh MFA response
  S-->>C: Scoped session and encrypted profile
  C->>C: Local root unwrap; item authentication/decryption
```

Current V1 credential generation stays unchanged. New independent 256-bit credentials and Kit V2 belong to M03. Future OPAQUE belongs to M04; it must keep authentication separate from vault wrapping.

### Recovery, migration, interruption and rollback

```mermaid
stateDiagram-v2
  [*] --> Prepare
  Prepare --> ScopeChecked: Exact expected revision and generation
  ScopeChecked --> CommitOnce: Authorized encrypted mutation
  CommitOnce --> Readback: Success or lost response
  Readback --> Authenticate: Exact committed envelopes match
  Authenticate --> Activate: Same root and live account/epoch
  Activate --> ClearTemporary
  Prepare --> Reject: Invalid credentials or unsupported profile
  Readback --> Reject: Mismatch or missing authorized state
  Authenticate --> Reject: Tag/root/scope failure
  CommitOnce --> Reconcile: Uncertain network outcome
  Reconcile --> Readback: One bounded reconciliation, no replay
  Reject --> ClearTemporary
  ClearTemporary --> [*]
```

Rollback restores a previously verified release pair with compatible data readers. It must not silently lower key generations, overwrite newer committed records, or replay recovery mutations. A rewrap preserves a data key; compromise-driven re-encryption changes affected keys/ciphertext. These are different operations.

### Kit creation/opening and encrypted backup restoration

```mermaid
flowchart LR
  Keys["Account + Recovery keys only"] --> Kit["Local V1 Kit writer"] --> Saved["Actual saved 113-byte file"]
  Pass["Independent protection passphrase"] --> Kit
  Saved --> Reader["Trusted offline reader: bounded framing + AEAD"]
  Reader --> Compare["Exact prepared-key confirmation / local recovery"]
  Vault["Vault export under separate backup policy"] --> Archive["Encrypted .zkx archive"]
  Archive --> Restore["Authenticate + schema validate + isolated restore"]
  Restore --> Verify["Verify records and decryption after restart"]
```

The Kit is not a full vault backup. Offline reader: no network, analytics, CDN or persistent credential storage; strict CSP; externally anchored trusted signature/checksum; clear/retry/page-hide invalidates pending results. A checksum delivered solely from the same compromised origin is not independent trust.

### Memory ownership, native/mobile bindings and extension integration

```mermaid
flowchart TB
  Host["Host owns UI, storage and lifecycle"] --> Ticket["Account / tenant / epoch / operation ticket"]
  Ticket --> Frame["Bounded immutable metadata frame"] --> Core["Rust validation / orchestration"]
  Core --> Provider["Provider-owned scoped key handle"]
  Provider --> Result["Authenticated result"]
  Result --> Check{"Scope still current?"}
  Check -->|Yes| Adopt["Adopt in current caller"]
  Check -->|No or error| Clear["Discard and clear owned buffers"]
  Host -->|Lock / logout / cancellation| Clear
  Extension["Future content script"] --> Msg["Validated sender + bounded request"] --> Priv["Privileged extension context"]
  Priv --> Ticket
  Mobile["Future Kotlin/Swift host and OS custody"] --> Ticket
```

Keep nonextractable browser keys with their host. Avoid moving secrets into WASM just to validate metadata. Native FFI needs explicit allocation/free ownership, maximum lengths, handle retirement, panic/error behavior and ABI versioning. Best-effort zeroization does not guarantee removal of managed-runtime or OS copies. Metadata ABI tests do not authorize generic credential/plaintext transport across FFI.

## 7. All twelve milestone implementation contracts

### M01 — Safe Upgrade and Native Foundation

**Status: VERIFIED AND CLOSED, preserved from December 3 acceptance.** Keep native Node Argon2id, exact historical KDF parameters, independent master/recovery wraps, owner data, active MFA, PostgreSQL/Redis protections and backup/restore evidence. Historical incidents remain recorded rather than erased by closure.

**Verification:** prior owner-correlated fresh MFA/session, vault unlock/imported-item decryption, independent wraps, isolated rollback and database restart evidence. [Formal acceptance](security/zerokey-v2-milestone-02/MILESTONE_REVIEW.md#m01-formal-decision). This batch did not repeat private owner checks.

**Next:** retain the verified baseline and detect concrete regressions during M02. Do not reset owner data to recreate a green baseline.

### M02 — Unified Crypto-Agility and Shared Rust Foundation

**Status: IMPLEMENTED/TESTED/STAGED in parts; overall HOLD.** This explicitly expands the earlier narrow Rust scope to the 13 groups above, without declaring all their future features complete.

**Deliver:** current-source inventory; algorithm/provider/policy separation; frozen policy; credentials and strict envelope codecs; exact historical Argon compatibility; bounded provider interfaces; worker cancellation and resource admission; portable SDK façade; scoped migration/readback; V1 Kit and offline provenance; independent vectors; cross-language contracts; no-WASM policy; helper/removal ledger; CSP/Trusted Types; full-flow performance and rollback.

**Verification:** Q01–Q09, plus known-answer/differential/property/negative/fuzz testing, resource ceilings, stale results, real browser callers, native features and supported-platform matrix. A module becomes authoritative only after responsibility/callers, implementation, historical parity, regressions, resource/serialization cost, custody, supported provider/platform, one-policy authority, fallback/rollback, removal ledger and authorized integration all pass.

**Latest qualification.** The [local continuation](security/zerokey-v2-milestone-02/LOCAL_QUALIFICATION.md) brings focused evidence from 85 to all 270 routes. Every route remains partial. The 44,074-file patched candidate retains its disposable PostgreSQL HTTP receipt. A separately pinned 44,075-file candidate added six dependency patches and passed compiled readback, file integrity and its disposable PostgreSQL HTTP smoke. Both exact browser tracks require current and historical restore decryption through a fresh MFA sign-in. Fresh locked Shared Core, Platform and native Windows dependency graphs resolved. Locked Windows UniFFI resolution, compilation and generation passed. Browser lifecycle, Redis TLS and ACLs, platform runtime, remaining advisories, native sanitizers and operational acceptance remain open. [Qualification evidence](../TEST_RESULTS.md#milestone-02-handler-continuation-and-release-qualification--2026-12-06)

The historical ref repair and publication of `453bd86` supersede the December 7 synchronization hold. The six Windows tracks retain distinct identities. Linux operator reports, patched harness results and clean revision qualification remain separate. Cloud testing is paused. [Latest gate decisions](security/zerokey-v2-milestone-02/MILESTONE_REVIEW.md)

**Exit:** exact reviewed release pair and reader trust, tested rollback/restore, authorized activation, owner acceptance, all mandatory gates resolved. Do not equate “technical section complete” with milestone closure. [Detailed acceptance](../docs/security/zerokey-v2-milestone-02/ACCEPTANCE_MATRIX.md).

### M03 — Registration and Identity Foundation

**Status: PLANNED; current V1 registration/bootstrap is a baseline.** Implement independently generated 256-bit Account Secret and 256-bit Recovery Secret in a new versioned profile, canonical Rust codecs, atomic registration, client identity contracts, Organization member and privileged identity enrollment foundation, optional authorized migration and Recovery Kit V2.

**Verification:** independent entropy inputs, exact codecs and Unicode behavior, interrupted/duplicate registration, concurrent uniqueness, committed profile authentication, fresh MFA/login, exact saved-key custody, V1/V2 reads and explicit migration rollback. Validate registration independently on the backend.

**Exit:** new credentials and Kit are versioned, qualified and explicitly adopted; existing owner keys remain compatible. No silent rotation or reinterpretation of V1.

#### Implementation sequence after authorization

**Planning only.** M02 must first meet its mandatory gates and record formal closure. Obtain a separate decision authorizing M03 before any schema, SDK, registration, key or reader changes. The current V1 signup and recovery flows are the compatibility baseline.

| Order | Proposed work | Evidence required to advance |
| --- | --- | --- |
| 1. Freeze the compatibility contract | Inventory V1 readers, host key custody, supported historical input, registration retries and rollback behavior. Define versioned V2 profile, codec and error contracts. | Independent review of supported and unknown versions, Unicode and byte semantics, retained V1 vectors and cancellation boundaries. |
| 2. Establish client credentials | Generate independent 256-bit Account and Recovery Secrets locally for new profiles. Implement canonical Rust codecs with browser adapter parity, independent root wraps and prepared-key confirmation. | Independent entropy inputs, exact round trips and rejection cases, consistent authenticated root and no plaintext keys in transport, storage logs or telemetry. |
| 3. Make enrollment atomic | Validate version, identity and profile independently on the backend. Commit one complete account and its enrollment records with uniqueness enforcement. Reconcile an interrupted response against the committed identity before retry. | Concurrent duplicates have one winner. Cancellation and failed validation leave no partial identity. Fresh login and MFA recover the committed profile and decrypt a saved item. |
| 4. Separate identity scopes | Bind the client identity and Organization member to the correct account and tenant. Require distinct privileged enrollment with no inherited privileges or shared-vault activation. | Wrong-account, wrong-tenant, cancelled and duplicate enrollment checks plus independent role verification. |
| 5. Qualify Recovery Kit V2 | Introduce a separately versioned writer and offline reader. Keep permanent V1 reading and optional verified export. Confirm the exact saved copy before users rely on it. | Fresh and existing-account recovery, incorrect-file and wrong-passphrase behavior, offline trust, cancellation and preserved V1 recovery. |
| 6. Gate optional migration | Require explicit owner consent, verified backup and recovery before transition. Preserve issued credentials until an authorized commit, authenticated readback and safe rollback are proven. | Interrupted migration and rollback preserve access and current data. Record independent review, owner acceptance and a separate adoption decision. |

Authentication protocol changes belong to M04. Shared-vault rollout and device product development retain their own milestones. No M03 implementation or test execution has begun.

### M04 — Authentication and Authorization Engine

**Status: PLANNED; current proof/MFA/session implementations remain.** Evaluate the supplied roadmap's OPAQUE/RFC 9807 and WebAuthn Level 3 requirements against current official specifications during implementation. Use maintained reviewed protocols; no custom PAKE. Add qualified client protocol/state contracts to Rust; keep server enforcement independent.

**Deliver:** protocol versions and gradual verifier migration; phishing-resistant privileged auth; MFA; scoped sessions; CSRF; enumeration controls; rate limits; tenant/resource guards; justified RBAC/ABAC/ReBAC; cryptographic grant checks; independent step-up. Deny by default on every protected request.

**Verification:** wrong proof, downgrade/replay, rate-limit reset, MFA bypass/replay, cross-account/tenant access, direct-route bypass, revoked session, stale device and privileged escalation. Vault wrapping and server authentication must remain separate.

**Exit:** approved auth protocol plus all applicable protected-route and migration gates pass; a native proof fixture alone does not close M04.

### M05 — Personal Vault Security

**Status: PLANNED; current vault and native field interop exist.** Rust owns suitable data models, secure serialization, operation coordination and import/export contracts. Hosts retain UI, clipboard/autofill and platform cryptography.

**Deliver:** inventory every field and metadata class; independent item-key lifecycle; nonce safety; local search; bounded authenticated attachment format; safe clipboard behavior; version history; secure import parsers; encrypted export; archive restoration; documented metadata disclosure.

**Verification:** field/item/account AAD swaps, nonce handling, malformed/oversized imports, attachment corruption, version rollback, lock/logout clearing, local-search privacy, historical export/import and restart decryption.

**Exit:** every supported field/metadata category has an explicit confidentiality/integrity decision and tested workflow. Do not move plaintext search server-side for convenience.

### M06 — Complete Key Lifecycle, Compromise Recovery and Backups

**Status: PLANNED; recovery, upgrade, root readback and archive foundations exist.** Extend Rust lifecycle state machines while keeping transactional authority in Node/PostgreSQL.

**Deliver:** Master Password change; Account/Recovery Secret rotation; Vault Root and item-key rotation; compromised-item re-encryption; Kit replacement; backup-key lifecycle; actual encrypted backup restore; anti-rollback and lost-response reconciliation.

**Verification:** before/after decryptability, separate master/recovery paths, interrupted transactions, concurrent changes, stale generation rejection, lost replies without repeat mutation, backup restore on a fresh isolated target and restart, old-credential revocation and explicit historical retention.

**Exit:** each key role has a proven normal rotation and compromise procedure. Rewrap is not sufficient evidence for compromise-driven re-encryption.

### M07 — Organization and Enterprise Shared Vault Security

**Status: PLANNED; Rust grant/wire and optional native provider source are foundations.** Keep Organization write/worker activation paused until its gates pass.

**Deliver:** independent member identities; verified public-key directory and proof of possession; key generations/transparency/consistency; explicit invitations; Shared Vault Keys; independent item keys; reviewed recipient grants/HPKE where justified; tenant/team/group policy; onboarding/offboarding; revocation/rekey; Organization recovery policy.

**Verification:** actual two-member sharing, wrong issuer/recipient/tenant/vault/generation, signature canonicalization, historical grants, low-order key inputs, directory substitution, removed-member access, rekey interruption, rollback and independent backend resource authorization.

**Exit:** multi-member decryptability and lifecycle guarantees pass without personal-password-derived shared custody. Membership is never blanket key access.

### M08 — Sharing, Emergency Access and Admin Governance

**Status: PLANNED; existing TS/Node paths remain.** Move reusable recipient framing and scoped client decisions to qualified Rust modules; keep policy enforcement and operational audit on the server.

**Deliver:** secure public sharing; expiry/revocation semantics; personal emergency policy; Organization Admin versus Platform Admin; scoped privileged identities; exact-action dual control; time-limited delegation; independent step-up; redacted audit and integrity anchors; consent-scoped support; break-glass with no vault-decryption bypass.

**Verification:** expired/replayed/revoked share, recipient mismatch, emergency wait/consent/cancellation, altered approval payload, delegation expiry/escalation, tenant switch, audit tamper and support access outside consent. Document that revocation cannot erase plaintext already legitimately received.

**Exit:** every exceptional access path has explicit consent, scope, expiry, audit and denial evidence; no universal decrypt capability.

### M09 — Post-Quantum Crypto-Agility Migration

**Status: PLANNED / DISABLED.** Preserve candidates from the supplied roadmaps: ML-KEM-768, optionally ML-KEM-1024, ML-DSA, optional SLH-DSA and reviewed standardized hybrids. Review their applicable standards, errata and the roadmap's TLS hybrid references at implementation time; this document is not an external standards-validation report.

**Deliver:** separate inventories for TLS key establishment, application grants, signatures, certificates, authentication and vault encryption; versioned profiles; reviewed providers; controlled migrations and retirement.

**Verification:** interop, downgrade/replay, ciphertext/signature sizes, CPU/RAM/DoS limits, historical reads, key-directory behavior, migration/rollback and independent cryptographic review.

**Exit:** only specifically qualified profiles activate. No custom hybrid combiners, arbitrary layered encryption or “quantum-proof” claims.

### M10 — Device, Session, Lock and Logout Security

**Status: PLANNED; reusable operation guards and binding fixtures exist.** Rust provides shared lifecycle contracts; platform adapters own real devices, OS secure storage and trusted extension/native integration.

**Deliver:** cross-tab invalidation; account/tenant switching; stale-worker rejection; distinct device/session identities; WebAuthn authenticator lifecycle; trusted desktop/extension option; justified OS custody; session revocation; replay resistance and compromised-device response.

**Verification:** lock/logout during crypto and network waits, retired handle use, cross-account result delivery, revoked device/session, extension sender spoofing, secure-store failures, restart and lost-device handling on target platforms.

**Exit:** supported platforms demonstrate real lifecycle behavior and documented residual unlocked-device risk. Generated bindings alone are insufficient.

### M11 — Infrastructure, Supply Chain and Enterprise Scalability

**Status: PLANNED; operational foundations and prior isolated receipts exist.** Keep Node, PostgreSQL and Redis. Rust adoption does not require infrastructure replacement.

**Deliver:** tenant isolation; justified RLS; restricted runtime/migration roles; trusted tenant context; Redis TLS/ACL/namespaces; KMS for server-owned secrets only; encrypted backup and restore; capacity/DoS budgets; signed artifacts; SBOM; provenance; reproducibility; pinned dependencies; RustSec/npm monitoring; monitoring/alerts; staged rollout, rollback and disaster recovery.

**Verification:** cross-tenant data attempts, role restrictions, Redis outage/isolation, server-key rotation, backup recovery, burst and sustained resource behavior, queue refusal, provenance/signature tamper, exact release-pair rollback and disaster restart.

**Exit:** measured supported capacity and operational recovery meet approved objectives. A short load sample is not a sustained-capacity result.

### M12 — Independent Security Verification and Production Go/No-Go

**Status: PLANNED.** Use the roadmap's ASVS baseline as one input and check current applicability during execution; internal self-review is not independent audit.

**Deliver:** independent crypto/source/Rust/WASM/unsafe-FFI/native-provider review; browser/XSS and malicious-server tests; tenant penetration and Admin escalation tests; Kit/distribution and supply-chain review; property/fuzz tests; SAST/DAST/dependencies; capacity; real supported devices; historical compatibility; backup restore and rollback.

**Exit:** independently reviewed exact candidate, resolved findings and explicit residual-risk acceptance, tested recovery/rollback, owner/operational approval. Critical/High issues cannot disappear through relabeling. Record go/no-go against exact artifacts and deployment scope.

## 8. Permanent cryptographic preservation contract

| Mechanism | Unified disposition |
| --- | --- |
| AES-256-GCM | Retain approved authenticated encryption; exact nonce/tag/AAD and historical format behavior. |
| Argon2id v19 | Retain exact work factors, salts, optional inputs and purpose bytes; do not weaken for speed. |
| HKDF-SHA-256 | Explicit purpose/domain separation and format-bound hash choice. |
| HMAC-SHA-256 | Independent server integrity/index/session roles with distinct keys. |
| SHA-256 | Hash/integrity roles, not encryption. |
| PBKDF2-SHA-256 | Required PIN/legacy compatibility; no unreviewed new use. |
| ECDH P-256 / ECDSA P-256 | Preserve share/emergency and device-signature readers respectively. |
| X25519 / Ed25519 | Preserve and qualify Organization key agreement/signature contracts. |
| HPKE / OPAQUE / WebAuthn changes | Reviewed M07 / M04 / M04–M10 work, not automatic activation. |
| ML-KEM / ML-DSA / optional SLH-DSA / hybrids | Future M09 candidates; disabled until qualified. |

For every registry row retain algorithm family/id, profile/provider, purpose/domain, modern-write versus compatible-read status, parameter bounds, key/nonce/salt requirements, AAD, envelope versions, capabilities, migration/retirement policy, vectors, platforms and evidence. [Existing algorithm registry](../docs/security/zerokey-v2-milestone-02/CRYPTOGRAPHIC_REGISTRY.md).

Maintain **legacy compatibility**, **modern approved write** and **optional high-assurance** profiles separately. Unknown versions fail closed while their original bytes remain preserved. Do not reject supported historical data merely to simplify the new implementation.

### Recovery Kit V1 fixed contract

| Bytes / property | Required value |
| --- | --- |
| 0–7 | ASCII `ZKRECKIT` |
| 8 / 9 | Version 1 / suite 1 |
| 10–25 | Fresh 16-byte Argon2 salt |
| 26–37 | Fresh 12-byte AES-GCM nonce |
| 38–96 | 59-byte ciphertext |
| 97–112 | Complete 16-byte authentication tag |
| Total | Exactly 113 bytes |
| KDF | Argon2id v19; 65,536 KiB; 3 passes; 1 lane; 32-byte output |
| KDF associated data | Exact `zerokey:recovery-kit:v1` bytes |
| AES AAD | All first 38 header bytes from the same snapshot |
| Passphrase | UTF-8 without normalization; independent protection passphrase |
| Plaintext payload | Current Account Secret Key and Recovery Key only |

File bytes cannot choose KDF cost. Reject wrong length, magic, suite/version, malformed/noncanonical payload, tamper and authentication failure. Never add email, Master Password, Vault Root, item keys, server verifier, MFA seed or session token. V1 remains readable after V2 exists. Digital custody requires reopening the actual saved copy and matching both prepared keys; manual custody requires acknowledgment and exact saved-key re-entry. AES key size does not imply human-passphrase entropy.

### Key inventory obligations

Track Master Password, Account Secret, Recovery Secret, auth/recovery proofs, master/recovery wrapping keys, Vault Root, item-wrap/item DEKs, PIN key, device signing key, sharing recipient/ephemeral/public-share keys, emergency material, member encryption/signing keys, Shared Vault Keys, Organization item keys, Admin operational keys, server HMAC/AES/MFA keys and future PQ keys.

For each: domain/purpose, generator/entropy/bit length, effective strength, owner/storage/extractability, server visibility, wrapping parent, algorithms, generation, rotation/revocation/recovery/backup, compromise impact, legacy support and retirement. The existing V1 Account Secret and Recovery Key are documented as **150 and 120 generated bits**, respectively; do not describe them as the future independent 256-bit credentials. [Key inventory](../docs/security/zerokey-v2-milestone-02/KEY_INVENTORY.md).

## 9. Verification and performance matrix

| Surface | Required tests / evidence | Current disposition |
| --- | --- | --- |
| Policy/codecs | Independent vectors, exact bytes, Unicode/whitespace, unknown versions, integer/resource boundaries, no-WASM parity | Fresh focused checks passed; broader archive coverage open. |
| Rust/WASM | Locked source build, digest before compile, bounded ABI, invalid artifacts, stale buffers, cancellation, property/fuzz and unsafe review | Existing artifacts rerun here; full fresh-source/platform qualification not claimed. |
| Native Rust/FFI | Correct provider, all features/manifests, known-answer, ownership/free rules, handle retirement, language ABI | Windows prior receipts; new source and remaining targets open. |
| Browser workflow | Real registration, MFA, unlock, recovery, upgrade, readback, logout, tab/tenant/account switching | Prior provider receipts; latest staged SDK combined run open. |
| Organization | Signed bytes, issuer/recipient/vault/generation, actual grant crypto, revocation and tenant API boundaries | 880 wire cases fresh; native/full workflow acceptance open. |
| Kit/archive | Exact frames, full tags, saved-copy opening, no-network reader, archive schema, bidirectional native/app restore | Fresh framing and prior full-profile native receipts; signed distribution/device breadth open. |
| Backend/data | Atomic commit, rollback, concurrency, authorization, bounded queues and restart restoration on disposable DBs | Historical receipts inspected; no database run in this batch. |
| Supply chain | Lockfile pins, generated-policy drift, SBOM, signatures, provenance, artifact inventory and rollback | Frozen policy fresh; final approved signing/release review open. |

Permanent suite must include unit/integration, known-answer, differential, property, fuzz, negative/malformed input, memory/CPU bounds, unsupported profiles, cross-language/provider/platform, worker cancellation, stale results, interrupted operations, multi-tab, account/tenant/session scope, transactions and rollback. Deterministic mutation cases are useful but are not a substitute for a real fuzz campaign.

Measure matched cold/warm registration, Kit signup, login/MFA, unlock, recovery, KDF upgrade, credential changes, imports/exports, Organization grants/rekey, Admin approvals and lock/logout. Record elapsed time, CPU, whole-process/browser memory, WASM linear memory, copy/serialization costs, worker queue, cleanup, backend event-loop and DB time, errors and sample size. Report p50/p95/p99 only with adequate sampling. Do not extrapolate native synthetic timings to the web product.

Historical example: December 5 native receipt recorded current master/recovery unwrap around 1.20/1.13 seconds, proof around 403 ms, 71.3 MiB observed peak working set and 10.28 seconds total wall time for one synthetic serial run. These are inspected historical measurements, not today's fresh benchmark or a cross-platform SLA.

## 10. Release lineage and operational gates

| Artifact family | Recorded status | Rule |
| --- | --- | --- |
| M01 owner release | Formally accepted baseline | Preserve exact owner/data/MFA evidence; no new live verification claimed here. |
| 44,389-file Noble 2.0.1 pair | Recorded complete rollback; inventory digest below | Retain until successor passes complete pair and rollback acceptance. |
| 44,649-file Noble 2.4.0 pair | Isolated staged candidate; combined lifecycle pending | Do not confuse staged package with workspace or live activation. |
| Rust/WASM staged artifacts | Isolated conformance and opt-in callers | Hash/source/caller/platform must be qualified together. |
| Windows native SDK | Prior scoped crypto/ABI success | Not evidence of finished desktop/mobile applications. |

Recorded inventory SHA-256 values, **not rehashed in this documentation batch**:

- 44,389-file pair: `7b6fc27f3f59facf3aea69d082ba864b7da5f1532a1e5814201ee29e06f5a911`.
- 44,649-file pair: `712b78ccff52e29b6b93604cbc93c26c2a7d80acc05eab7fe9268d6c647383a9`.

```mermaid
flowchart LR
  Source["Pinned source + dependencies + generated policy"] --> Build["Isolated paired build + reader"]
  Build --> Tests["Compatibility / platform / capacity gates"]
  Tests --> Review["Independent review + SBOM/provenance"]
  Review --> Sign["Approved signer + independent trust channel"]
  Sign --> Backup["Protected backup + isolated restore"]
  Backup --> Approval["Explicit operational deployment approval"]
  Approval --> Activate["Activate exact pair; verify runtime hashes"]
  Activate --> Owner["Private owner acceptance"]
  Activate -->|Failure| Rollback["Restore complete verified prior pair"]
  Owner --> Close["M02 closure decision; next milestone authorization"]
```

No live data resets, credential rotation, encryption-format change, lowered KDF, weakened admission, disabled controls, paused Organization activation, universal decrypt, plaintext logging, destructive Git, unverified compatibility deletion or deployment are part of this documentation task.

## 11. Source reconciliation and traceability

The three pasted files were inspected locally. Their hashes below identify the **pasted text files**, not the differently hashed original PDF/report cited by older repository documents.

| Source | Supplied attachment identifier | SHA-256 |
| --- | --- | --- |
| S1 Master Security Architecture and Twelve-Milestone Execution Roadmap | `c9c4eb3d-4c9f-473f-a887-0fdecf5c56c0/Pasted text.txt` | `7e4b2134a1572fa79c7020290a4e20e0472f0cf439a74bb2e4784c2a9c0f1d59` |
| S2 Unified Master Roadmap Reconciliation and Cryptographic Preservation | `e6fa42b3-3d06-4817-a7c2-09bd20c999c0/Pasted text.txt` | `5466316fa2849e12211de5a2ecdeb86a5f1e675fe6baf95e61baf2ee54ae4d13` |
| S3 Unified Cross-Platform Shared Rust Core | `763aadb8-5bc6-4891-91fc-a3aec7434880/Pasted text.txt` | `ab06722ff31f81a51e54b2eebf602b412ccc776b684648ba307870ec97346584` |

| Requirement family | Unified location / preserved detail |
| --- | --- |
| Original 12 milestones and their substantive scope | Section 7; existing [master scope](security/zerokey-v2-milestone-02/MILESTONE_REVIEW.md#m01-formal-decision). |
| S2 algorithm/key preservation and helper ownership | Sections 5, 8; full registry/key inventory links retained. |
| S3 sections 1–6: mission, baseline and architecture | Sections 1–5, 10; current/staged/future separated. |
| S3 sections 7–23: 13 Rust module groups | Section 5 plus each assigned milestone. |
| S3 sections 24–29: memory, performance, no-WASM, historical and test gates | Sections 6, 8, 9 and Q04–Q07. |
| S3 sections 30–33: workspace, removal, retained technologies, domains | Sections 4–6. |
| S3 sections 34–36: milestones, stage order and authority acceptance | Sections 2, 3, 7, 10. |
| S3 sections 37–40: diagrams, report, operations and evidence | This file, section 12 and [detailed editable diagrams](../docs/security/zerokey-v2-milestone-02/SHARED_RUST_CORE_DIAGRAMS.md). |
| Original M02 detailed section-by-section obligations | [Acceptance matrix](../docs/security/zerokey-v2-milestone-02/ACCEPTANCE_MATRIX.md); expanded Rust acceptance is additive. |

The grouped editable diagrams in this file cover current/ESM/provider/experimental ownership, original sequence and target SDK, web/extensions/mobile/desktop/native/WASM, provider/33-byte/no-WASM routing, three key domains, registration/login/MFA/unlock, recovery/Kit/backup, migration/memory, encrypted API flow, future milestones and release/rollback. Detailed historical diagrams remain evidence for their recorded stage, not proof of current deployment.

Important evidence sources: [original audit](../AUDIT_REPORT.md), [remediation tracker](../REMEDIATION_TRACKER.md), [verification results](../TEST_RESULTS.md), [implementation tracker](../docs/security/zerokey-v2-milestone-01/ZEROKEY_V2_IMPLEMENTATION_TRACKER.md), [operational acceptance](../docs/security/zerokey-v2-milestone-02/OPERATIONAL_ACCEPTANCE.md), [Noble qualification](../docs/security/zerokey-v2-milestone-02/NOBLE_2_4_0_QUALIFICATION.md).

Resolve conflicting historical text by preserving it as history and recording the newer artifact-specific result. Do not reuse old “native blocked” notes after the Windows receipt, or old browser passes to claim the newest candidate passed. Source observed without matching receipts remains IMPLEMENTED / QUALIFICATION PENDING.

## 12. Verification performed for this consolidated file

**December 23 update.** Compared the implementation tracker, acceptance matrix and stored evidence. Fixed receipt validation locally and completed nine new synthetic cases across two batches. No hosted, device, conformance or owner tests ran. [Scope and results](../TEST_RESULTS.md#m02-receipt-validation-and-milestone-review)

**Fresh local checks on 5 December 2026:** Node `v24.23.0`; synthetic data; no database access. Existing compiled WASM artifacts were executed, not rebuilt from the entire current working tree.

| Check | Observed result |
| --- | --- |
| `scripts/generate-crypto-policy.mjs --check` | PASS; deterministic frozen v1 outputs match fingerprint `7a904554299206e3702e92551b9e6e7eccb83bb92b4939abb9609a41f7e8358e`. |
| `scripts/verify-crypto-policy.mjs` | PASS; 3,366 profile cases, 15 independent reference cases and 16 Organization runtime cases with WebAssembly disabled. |
| `frontend/scripts/verify-shared-rust-contracts.mjs` with profile/wire artifacts | PASS; 7,856 checks. Earlier minimal invocation passed 2,418; these are overlapping suites, not additive coverage. |
| `frontend/scripts/verify-rust-organization-wire.mjs` | PASS; 880 wire checks, signed item and historical/modern grant cases. |
| `frontend/scripts/verify-rust-recovery-kit-framing.mjs` | PASS; 2,846 header admission comparisons, 2,846 full-frame comparisons and 39 extra header-length rejections. These overlap; do not count them as independent application workflows. |
| Source/receipt comparison | Rust modules/manifests, actual recovery/KDF caller selection, policy outputs and both Noble lockfile entries inspected. Windows native interop and application roundtrip receipts inspected. |

Fresh artifact hashes:

- Shared contracts, 144,343 bytes: `7539fa83dd0f2b4645f2c3c95fc7d6bfe1d1327f9b217f38cc2079ec2e9b38f4`.
- Profile adapter, 519 bytes: `a8a567bbe50d8286db28511dafcbb9441d4c113542909e0165deb22498f35ed8`.
- Organization wire, 8,516 bytes: `1e005b13555cc117bdb12c8e71ac41d7d2fe7982b40b54ec9131316ea4709cd0`.
- V1 Kit framing, 4,510 bytes: `eed15764663bd47acd0d39ba55ae64744bcbc783e9741d96556a73ca4427daf0`.

Reproduce the focused checks from the repository root using the already installed tools/artifacts:

```powershell
$zkNode = 'runtime/argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe'
$zkWasm = 'runtime/shared-rust-core-native-workflows/wasm-regression'
& $zkNode scripts/generate-crypto-policy.mjs --check
& $zkNode scripts/verify-crypto-policy.mjs
& $zkNode frontend/scripts/verify-shared-rust-contracts.mjs "$zkWasm/shared-contracts.wasm" "$zkWasm/browser-profile.wasm" a8a567bbe50d8286db28511dafcbb9441d4c113542909e0165deb22498f35ed8 "$zkWasm/organization-wire.wasm"
& $zkNode frontend/scripts/verify-rust-organization-wire.mjs "$zkWasm/organization-wire.wasm"
& $zkNode frontend/scripts/verify-rust-recovery-kit-framing.mjs "$zkWasm/recovery-kit-v1-framing.wasm"
```

Check each command's exit code before proceeding. These commands depend on local retained runtime artifacts; if absent, follow the documented locked build procedure rather than downloading arbitrary replacements.

**Not rerun here:** current-source native builds, complete backend/frontend suites, browser/PostgreSQL workflows, physical devices, live owner acceptance, production deployment, independent audit, exhaustive dependency scanning, sustained capacity and real fuzz campaigns. The scoped tests do not certify untested new source. Document/link checks are recorded in `TEST_RESULTS.md` after this file is written.

### Local continuation on 23 December 2026

M02 Q05 through Q08 on `453bd86` with the preserved incoming patch. The [current record](security/zerokey-v2-milestone-02/LOCAL_QUALIFICATION.md) details the small SQLite batches, incident and export fixes, Node/Rust historical cases, Windows UniFFI build and isolated development candidate. There are 57 open advisory IDs against the retained ranges in that candidate. No runtime authority, release promotion or rollback identity changed. Independent review, activation and owner confirmation remain open. Earlier evidence below or above refers only to its stated build.

### Dependency and fixture continuation on 23 December 2026

M02 Q06 through Q08 on `09027d9`. The [aligned review](security/zerokey-v2-milestone-02/ALIGNED_QUALIFICATION.md) records stricter runtime installation isolation, Prisma 7.10.1 readback and transaction rollback against 7.4.2 on fresh SQLite and PostgreSQL 16.12, group write coverage and V1 archive edges. Two high build-tool advisories remain. No active release or production changes. Independent review and acceptance are outstanding.

### Local package checks on 23 December 2026

M02 Q07 and Q08 on modified `6c07445`. The [paired website package](security/zerokey-v2-milestone-02/LOCAL_PACKAGE.md) passed candidate and rollback PostgreSQL HTTP checks on Windows. The 4,675-file inventory separates the 132-package backend from external preview tooling. Relative header metadata and variant-specific HTTP evidence are verified locally. Intended release packaging, browser lifecycles, two tool findings and independent review remain open. No change to production or M03 authority.

M02 Q07 and Q08 on modified `8714982`. The [disposable API checks](security/zerokey-v2-milestone-02/API_SCENARIOS.md) cover 398 requests, four corrected behaviors and focused cleanup. The current lock review retains 57 backend development matches. Keep the earlier aligned package and browser evidence separate. Remaining work includes a supported toolchain, database and browser verification, native instrumentation and independent release acceptance. M02 remains ACTIVE / HOLD.

M02 Q07 and Q08 on modified `c7acf97`. The [local PostgreSQL comparison](security/zerokey-v2-milestone-02/POSTGRESQL_API.md) verified the three affected workflows on checkout Prisma 7.4.2 and a separately installed 7.10.1 runtime. The shared fixture now checks the connected database. Keep the candidate isolated until compatible development dependencies, packaging and independent review are complete. M02 remains ACTIVE / HOLD.

M02 Q07 and Q08 on modified `20fd9db`. The [invite and passkey scenarios](security/zerokey-v2-milestone-02/INVITE_PASSKEY.md) cover 132 local requests. Passkey removal now checks whether a row changed before recording success. Two high development pins remain on the isolated candidate. The Shared Rust Core and browser provider gates retain their prior status. M02 remains ACTIVE / HOLD.

M02 Q07 and Q08 on modified `2d1204d`. [Preference and dependency evidence](security/zerokey-v2-milestone-02/PREFERENCES_RUNTIME.md) records a two-session correction and 156 local API observations. Axios 1.23.0 cleared one new frontend advisory. The 57 backend development findings and remaining release gates stay open. M02 remains ACTIVE / HOLD.

M02 Q07 and Q08 on modified `5c3f5f9`. [Account lifecycle and runtime checks](security/zerokey-v2-milestone-02/ACCOUNT_LIFECYCLE.md) cover four new workflows across both engines and two Prisma versions. Development dependency updates, wider regression evidence, native instrumentation and operational acceptance remain open. M02 remains ACTIVE / HOLD.

M02 Q07 and Q08 on modified `93f14d9`. [Session and driver checks](security/zerokey-v2-milestone-02/SESSION_DRIVER.md) cover logout, rotation and signed device actions in 84 local HTTP observations across three configurations. The pg 8.23.1 candidate stays test-only. Development dependencies and release gates remain open. Cloud testing is paused and M02 remains ACTIVE / HOLD.

M02 Q07 and Q08 on modified `db44dbb`. [Concurrent session checks](security/zerokey-v2-milestone-02/SESSION_OVERLAP.md) cover stale first access, historical revocation times, persisted device trust and competing signed operations on local SQLite and PostgreSQL. The isolated aligned driver passed. Release, platform and development dependency findings remain open. M02 remains ACTIVE / HOLD.

M02 Q07 and Q08 on modified `bd1dc0f`. The [roster and runtime verification](security/zerokey-v2-milestone-02/DEVICE_HISTORY.md) covers per-device trust history, reviewed lock inputs and module resolution. The prior dependency, platform and acceptance gates remain open. M02 remains ACTIVE / HOLD.

M02 Q07 and Q08 on modified `d58a8c7`. The [activity, notification and dependency comparison](security/zerokey-v2-milestone-02/FEED_CONSISTENCY.md) covers failed event writes, matching alert windows and consistent reads across four local configurations. The two smaller runtimes remain test-only. Build findings and release evidence remain open. M02 stays ACTIVE / HOLD.

M02 on modified `c4a5055`. [Invite and PostgreSQL evidence](security/zerokey-v2-milestone-02/INVITE_ROUTING.md) adds historical address routing and transaction-time expiry on two engines. The PostgreSQL-only comparison used 95 packages. Builder findings and release gates remain open. M02 stays ACTIVE / HOLD.

M02 on modified `1a409fa`. [Cancellation, rollback and driver checks](security/zerokey-v2-milestone-02/INVITE_COMMIT.md) cover 56 local HTTP requests across four configurations. Only the test runtime selects the alternative driver. Browser, sanitizer, dependency and release gates remain open. M02 stays ACTIVE / HOLD.

M02 on modified `53ca516`. The [scoped transaction and dependency checks](security/zerokey-v2-milestone-02/INVITE_SCOPE.md) add 41 local HTTP observations, including confirmed PostgreSQL lock contention. The checkout-only comparison preserves the existing aligned lock pairs. Q07 and Q08 remain open. M02 stays ACTIVE / HOLD.

M02 on modified `ae8b017`. The [profile comparison](security/zerokey-v2-milestone-02/WEBSITE_PROFILES.md) verifies consistent status responses, immutable ESM and Rust readback, and historical master upgrades with recovery preserved. The website selects a single verifier per build. Browser, dependency and release gates remain open. M02 stays ACTIVE / HOLD.

M02 on modified `5e47e8c`. The [Settings and API checks](security/zerokey-v2-milestone-02/SETTINGS_READBACK.md) link the compiled Rust verifier and application KDF upgrade caller to two disposable databases. They verify response loss and changed readback under Node. The API rechecks the profile and envelope under lock. The build now checks isolated dependency resolution in the Settings fixture. Actual browser and release gates remain open. M02 stays ACTIVE / HOLD.

M02 on modified `bb58646`. The [recovery and rotation checks](security/zerokey-v2-milestone-02/RECOVERY_READBACK.md) exercise the Login recovery caller and compiled Rust worker against disposable SQLite and PostgreSQL. The API rechecks the profile before issuing a challenge or applying a credential change. Browser, dependency and operational acceptance remain open. M02 stays ACTIVE / HOLD.

M02 on modified `7b50366`. The [cancellation checks](security/zerokey-v2-milestone-02/RECOVERY_CANCELLATION.md) cover scope validation and current authorization under the account lock. The compiled Login caller handled both reset orderings without replay. Rust verification ran separately in the shared recovery regression. Browser, native sanitizer, dependency and operational acceptance remain open. M02 stays ACTIVE / HOLD.

M02 on modified `c0456db`. The [passkey and worker checks](security/zerokey-v2-milestone-02/PASSKEY_CONSISTENCY.md) confirm session revalidation and atomic removal history in local fixtures. Both website builds verified separate worker imports and reproduced the prior assets. Browser execution, native sanitizers, dependency review and operational acceptance remain open. M02 stays ACTIVE / HOLD.

### Ongoing update template

For every next batch record: date; milestone/gate; changed files/symbols and source revision/hash; exact artifact/dependency/platform; synthetic test command and result; failure/blocked reason; current authority and rollback; remaining action; independent reviewer coverage; activation/owner decision where applicable. Update this file, `REMEDIATION_TRACKER.md`, `TEST_RESULTS.md` and the relevant detailed acceptance row together.

**Current queue.** Reconcile Q01 evidence, resolve the remaining Prisma tooling advisories, verify the intended release preserves local package isolation and address outstanding M02 scenario dimensions. Cloud execution is paused. M03 remains planning only.
