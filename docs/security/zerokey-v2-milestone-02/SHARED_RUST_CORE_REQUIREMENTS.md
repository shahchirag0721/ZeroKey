# ZeroKey Shared Rust Core implementation and requirements

## Architecture decision

The Shared Rust Core is the primary long-term implementation for reusable client security and business logic. It will cover policy, credentials, encrypted formats, provider selection, Personal Vault workflows, recovery and backup, migrations, Organization grants and signatures, client authentication state, sharing and emergency boundaries, device lifecycle, and versioned client models. Future encrypted sync and post-quantum algorithms remain assigned to their authorized roadmap milestones. Current browser, offline and Node callers retain their qualified bindings during staged replacement. Browser metadata timings inform browser adapter choices. Native reuse, compatibility and trust boundaries determine which contracts belong in the shared core. [Twelve-milestone roadmap](../zerokey-v2-milestone-01/ZEROKEY_V2_MASTER_ARCHITECTURE.md) · [Comparative assessment](COMPARATIVE_SECURITY_ASSESSMENT.md)

```mermaid
flowchart TB
    Web[Web and browser extensions] --> WebAdapter[Qualified WASM or generated ESM binding]
    Mobile[Android, iOS and iPadOS] --> MobileAdapter[Candidate Kotlin and Swift bindings]
    Desktop[Windows, macOS, Linux and CLI] --> Native[Native Rust calls or narrow native binding]
    Offline[Offline recovery and backup tools] --> OfflineAdapter[Standalone generated ESM or native binding]
    WebAdapter --> SDK[Shared Rust Core with versioned client contracts]
    MobileAdapter --> SDK
    Native --> SDK
    OfflineAdapter --> SDK
    Spec[Reviewed versioned policy and independent fixtures] --> SDK
    Spec --> WebAdapter
    Spec --> OfflineAdapter
    SDK --> Providers[Qualified platform cryptographic providers]
    SDK --> Host[Platform key custody, randomness, storage and lifecycle]
    Web --> API[Authenticated API with independent Node enforcement]
    Mobile --> API
    Desktop --> API
    API --> Data[PostgreSQL, Redis and scoped operational stores]
```

Qualified browser providers are OpenPGP SIMD/scalar, Noble compatibility and Web Crypto. The browser adapter keeps `CryptoKey` handles with their original extractability and usage settings. A native or mobile host supplies cryptographic providers and operating-system key storage after platform-specific qualification. UniFFI is a candidate for Kotlin and Swift. Rust clients can call the SDK directly. Extension privileged contexts should own key operations, validate message sender and scope, and accept only bounded, typed requests from content scripts. WASM bounds-checks the module's linear memory, and worker or extension contexts can reduce exposure through narrow interfaces. A compromised trusted client can still invoke its permitted operations or capture presented data. Offline readers retain local-only operation, and Node applies its own authorization and transaction rules. [UniFFI guide](https://mozilla.github.io/uniffi-rs/latest/) · [WASM security model](https://webassembly.org/docs/security/)

## Thirteen module groups and replacement ledger

| Module | Implemented and qualified in scope | Current authority and planned Rust ownership | Remaining gate and removal disposition |
| --- | --- | --- | --- |
| 01 · Cryptographic policy and registry | Frozen v1 supplies client profiles, context labels and browser KDF admission. Independent reference vectors still pass. | Rust owns the portable typed decision. Generated ESM supplies browser admission and constants. Incumbent server and envelope validation retain independent authority. | Qualify browser and rollback artifacts. Remove incumbent envelope validators only after verified replacement. |
| 02 · Credential and identity | Caller-buffer Account and Recovery Key normalization now drives Rust vault unlock and scoped password-proof preparation. | SDK v1 owns its portable framing and admission. Browser storage, entropy and incumbent UTF-16 handling stay with the host. | Qualify browser/native Unicode and legacy corpus before caller replacement. Future key formats stay in M03. |
| 03 · Strict envelopes and formats | Root, item-key and kit metadata, canonical Base64, V1 backup admission, whole-kit framing and bounded Organization decoding with separate raw and encoded limits. | ESM/TS validate current records. Rust is the target for bounded portable formats and AAD construction with provider-authenticated verification. | Complete authorized historical corpus review and qualify both write/read directions. Keep incumbent readers and rollback pair. |
| 04 · Provider management | Typed Argon2, root, item, proof, artifact and readback providers use shared scope and error contracts. Windows passed native reference vectors and current Organization grant execution. | Hosts load approved providers and own local handles. Rust supplies reusable admission and coordination. Node independently verifies credentials. | Qualify native cancellation and cleanup across full platform lifecycles, and measure resources on target devices. |
| 05 · Personal Vault and key management | Windows SDK unlock and creation interoperate with actual app envelope and item cryptography, including historical reads. The app installer keeps its session and lock checks. | TS and Web Crypto serve current browser unlock. The portable workflow owns credential and envelope framing, scoped result release and item admission. | Validate browser and native custody and workloads before caller promotion. M05 activation remains deferred. |
| 06 · Recovery and backup | SDK reads and creates bounded V1 Kit and encrypted archive frames. Both authenticated replacement recovery wraps must match the same scoped root. | Browser and offline readers own file reads, Web Crypto and Noble. Rust supplies portable admission and lifecycle. | Qualify target browsers, secure native custody, trusted reader distribution and devices. Later key-lifecycle changes stay in M06. |
| 07 · Migration and state coordination | Upgrade and recovery share the bounded readback binding. The native-facing encoder matches current, historical and mixed frames byte for byte. Both staged web flows passed in a Node worker with one lost-response reconciliation and no replay. The Windows readback consumer and Kotlin/JVM FFI fixture passed. | TS handles delivery and authorized readback. Rust provides typed/native and bounded WASM verification. Node/PostgreSQL own transactions. | Full-cost staged browser/PostgreSQL concurrency and approval to replace the default readback. |
| 08 · Organization and enterprise | 880 wire checks and six combined signing/schema paths. Current-format Windows execution authenticates, opens and scopes app-generated grants and rejects mismatched permissions, generations and low-order keys. Public C verification passed. | ESM owns active canonical bytes. TS and Node use browser cryptography and separate server authorization. The isolated native SDK owns provider execution and scoped handle checks. | Review archived formats and invalid UTF-8 disposition. Qualify target bindings and actual transport before replacement. Organization write and worker activation stays in M07. |
| 09 · Authentication client security | SDK scoped password proof matched the original client byte-for-byte. The existing staged callers handle recovery and upgrade. | Browser TS still builds the app proof. Node owns credential checks, rate limits, MFA and sessions. | Qualify full transport and browser/native proof lifecycle. M04 protocol changes remain deferred. |
| 10 · Sharing, emergency and Admin | Organization grant contracts and source proof of current key-custody boundaries. | TS performs recipient-side crypto, and Node owns authorization, dual control and operator evidence. Rust will own reusable recipient framing and scoped client decisions. | Future M08 work needs a compatible binding and consent and cross-domain verification. |
| 11 · Device and operation lifecycle | A replaced recovery loses its pending authenticated result while its successor succeeds. Rust drops completion from a cancelled operation even when the provider returns an error. Native handle discard and tenant rejection fixtures compile. | Browser workers, tab state and device events stay with hosts. Rust supplies protocol and reusable native scope and execution guards. | Stage real account and tenant switching, concurrency, lock and logout. Review secure-storage integrations under M10. |
| 12 · Shared models and future sync | Typed borrowed encrypted headers, revisions, grants and errors. | Current APIs remain authoritative. Rust is the target for versioned portable records and encrypted conflict semantics. | Extend only for exercised callers and historical wire parity. Encrypted sync remains future work under the roadmap. |
| 13 · Post-quantum crypto agility | Version/profile allowlists reject unsupported algorithms; registry tracks future work. | Reviewed policy and providers meter activation. Rust will own portable version negotiation and allowed schema once authorized. | M09 requires independent provider, hybrid and migration qualification. |

The SDK v1 façade connects implemented cryptographic and operation groups. Native execution now supplies Personal Vault, identity proof, recovery/backup and authenticated migration readback for groups 02–07, 09 and 11. Group 08 adds native cryptography for supported current grants. Group 10 retains existing product authorities and future activation limits. The current modules and callers are recorded function by function. [Native provider evidence](SHARED_RUST_CORE.md#bidirectional-sdk-interoperability) · [Function ownership and removal gates](SDK_FUNCTION_OWNERSHIP.md) · [Historical policy](SHARED_RUST_CORE.md#historical-compatibility-policy-and-staged-evidence)

## Original forty sections

| Section | Current implementation, risk, and remaining action |
| --- | --- |
| 1 · Primary mission | Cross-platform security SDK is the adopted goal. Qualify one real binding and caller at a time. |
| 2 · ECC workflow | Project audit-remediation and ECC Rust patterns, testing and security review applied. Verification records separate local, staged and live status. |
| 3 · Current state | Workspace lockfiles both resolve Noble 2.0.1. Isolated 2.4.0 and rollback inventory digests match. M01 evidence remains authoritative for the owner release. |
| 4 · Verified baseline | Preserve the 44,649-file candidate and 44,389-file rollback. The combined lifecycle still needs guarded browser/PostgreSQL evidence. |
| 5 · Architecture direction | Rust is the target for suitable client policy and workflow coordination. Host adapters and the independent Node trust boundary remain explicit. |
| 6 · Core responsibilities | Use typed, bounded, independently verified Rust where reusable. Hosts own storage, UI, networking, device and platform crypto execution. |
| 7 · Policy and registry | Module 01 above. Gate profile/provider/purpose changes on frozen-spec review and independent fixtures. |
| 8 · Credential and identity | Module 02 above. Complete historical Unicode qualification before replacement and keep M03 formats deferred. |
| 9 · Envelope engine | Module 03 above. SDK framing checks exact byte ceilings and V1 snapshot identity. Qualified providers still authenticate encrypted contents. |
| 10 · Provider management | Module 04 above. The typed async readback provider owns local cryptographic verification. Staged integrity and provider rejection have no automatic fallback. |
| 11 · Historical AD | OpenPGP and Noble preserve all 33 bytes. The isolated Windows provider now matches through full-cost current-profile authenticated readback. The RustCrypto 32-byte candidate remains incompatible. |
| 12 · OpenPGP | Verified SIMD/scalar browser providers remain in scope. Check known-answer, digest and resource behavior when qualifying a new binding. |
| 13 · Noble | Retain historical, no-WASM, offline, hashing and rollback call paths. Promote 2.4.0 only after the pending guarded integration. |
| 14 · Web Crypto | Browser AEAD, HKDF, key-agreement and signing remain platform operations under their existing handle ownership. |
| 15 · Personal Vault | Module 05 above. The Windows provider opens existing root/item formats and seals V2 item fields that the browser application crypto reads. Native desktop UI, mobile custody and full browser execution remain release gates. |
| 16 · Recovery and backup | Module 06 above. Windows creates and authenticates V1 Kit and archive fixtures. Native archive imports require a host schema validator. Trusted distribution, browser enforcement and device gates remain open. |
| 17 · Migration and state | Module 07 above. Windows verifies an app-produced KDF readback and compares authenticated roots inside the provider. Browser recovery and upgrade use the staged verifier. Native mutation orchestration and staged PostgreSQL acceptance remain open. PostgreSQL still owns transactions. |
| 18 · Organization | Module 08 above. All six combined signature flows and 880 wire checks passed, including ECMAScript trim boundaries. Native current-grant cryptography and C verification passed. Archived JSON, strict UTF-8 migration review and staged app adoption remain open. |
| 19 · Authentication | Module 09 above. The SDK proof provider matches the current proof and drops stale results. Native and server-authenticated browser integration remain. |
| 20 · Sharing, emergency and Admin | Module 10 above. Require independent permissions and consent-bound recipient encryption and preserve domain separation. |
| 21 · Device and operation lifecycle | Module 11 above. SDK readback checks staleness before and after root verification. Real switching, cancellation and OS-specific storage qualification remain. |
| 22 · Models and encrypted sync | Module 12 above. Preserve opaque client models and existing storage/API ownership. |
| 23 · Post-quantum | Module 13 above. Keep algorithm activation tied to M09 qualification. |
| 24 · Memory lifecycle | The readback adapter has one fixed metadata arena. SDK root keys stay inside the existing provider. Tests checked client-owned key and plaintext cleanup after settlement. Browser internals still require separate qualification. |
| 25 · WASM loading and resources | The existing 8,107-byte adapter runs in a staged worker with one request in flight and a 2 KiB transferred frame. Verify worker CSP and working set on supported browsers and native builds. Maintain 700 MiB and 828 MiB guards. |
| 26 · Comparisons and benchmarks | Measured isolated signing before and after UTF-8 batching. Existing matched provider and app receipts remain separate. Collect full target workflow, memory and cancellation measurements prior to migration. |
| 27 · No-WASM and offline | Existing standalone reader and Noble remain qualified compatibility paths. Generated ESM candidate passes policy parity without WebAssembly. Candidate browser CSP enforcement and full lifecycle remain pending. |
| 28 · Historical compatibility | Signed item and both grant generations passed within separate raw/encoded limits. Historical recovery and V1 encoding remain compatible. Archive-dependent invalid UTF-8 disposition and full JSON projection coverage still gate cutover. |
| 29 · Regression infrastructure | 7,856 Rust/WASM, 880 Organization wire, 2,846 whole-kit checks and 24 Windows native tests passed. The existing recovery caller also passed the synthetic SDK-provider workflow and rollback selection. Independent review and staged browser lifetime tests remain open. |
| 30 · Rust workspace | `core` and `platform` have no third-party dependencies. The locked UniFFI package generated Kotlin and Swift with the installed Windows SDK. Kotlin/JVM and the generated Swift C header passed Windows runtime checks. Swift execution, device tests and packaging remain open. |
| 31 · Verified code removal | Removed the unconsumed draft UniFFI UDL and centralized ABI phase decoding. Historical, offline, dynamic and rollback paths retain their production callers. |
| 32 · Retained technologies | TS/React and the browser platform host clients. Keep Web Crypto, OpenPGP, Noble, Node native, PostgreSQL and Redis with their existing scopes. |
| 33 · Three security domains | Distinct Personal Vault, Organization and Admin key ownership and authorization. Shared code grants no key access across domains. |
| 34 · Twelve milestones | M01 stays closed. M02 source work continues under HOLD. M03–M12 retain their authoritative scope and activation order. |
| 35 · Implementation order | The Windows x64 toolchain passes native workspace tests. The adopted C–E scope covers SDK v1, portable unlock, item and proof workflows, artifact coordination, recovery and KDF caller integration. F–G need browser startup, guarded real transport, device and archive qualification. H requires reviewed paired artifacts and operational evidence. |
| 36 · Mandatory acceptance | Acceptance matrix links to exact passing receipts and open dependencies. M02 and production readiness remain on HOLD. |
| 37 · Architecture diagrams | This document shows provider, platform and API boundaries. The detailed diagrams retain current flows and migration states. |
| 38 · Engineering report | Source changes, timings, historical limits and remaining native/browser conditions are recorded in the qualification report and remediation tracker. |
| 39 · Operations | Source and synthetic verification includes Windows native execution with MSVC and the Windows SDK. Browser RAM and deployment gates remain open. Verified release artifacts and owner installations retain their recorded state. |
| 40 · Engineering directive | Progress the reusable SDK toward native and staged web callers, with existing compatible releases available for verified rollback. |

[Current qualification results](SHARED_RUST_CORE.md#cross-platform-architecture-and-organization-signing) · [Detailed diagrams](SHARED_RUST_CORE_DIAGRAMS.md) · [Acceptance matrix](ACCEPTANCE_MATRIX.md)
