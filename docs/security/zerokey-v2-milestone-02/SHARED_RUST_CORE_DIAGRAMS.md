# ZeroKey shared core and security flows

The diagrams are editable Mermaid source. **Current** identifies application paths. **Staged** identifies the isolated browser/backend candidate. **Isolated** identifies qualified SDK contracts awaiting a production binding. **Experimental**, **proposed** and **future** identify paths awaiting their recorded gates. [Engineering decision and evidence](SHARED_RUST_CORE.md)

## 1–4 · Current application, authority and provider relationships

```mermaid
flowchart LR
    UI[Current React and TypeScript UI] --> P[Shared ESM profile and Organization signature contracts]
    UI --> W[Browser Argon2 worker and admission]
    W --> O[Staged OpenPGP SIMD or scalar]
    W --> N[Current Noble compatibility]
    UI --> C[Current Web Crypto key handles]
    UI -->|HTTPS client proof and encrypted records| API[Node API, MFA and sessions]
    P --> API
    API --> NA[Node native Argon2id verifier]
    API --> DB[(PostgreSQL state and ciphertext)]
    API --> R[(Redis approved temporary state and coordination)]
    SPEC[Frozen v1 specification] --> P
    SPEC --> RC[Shared Rust Core SDK v1]
    RC --> NATIVE[Isolated Windows provider]
    NATIVE <-->|Verified vault and Organization fixtures| C
    NATIVE --> PUBLIC[Public grant verification binding]
```

## 5 and 27 · Authoritative milestones and future SDK consumers

```mermaid
flowchart LR
    M1[01 Verified native foundation] --> M2[02 Crypto agility and recovery · HOLD]
    M2 --> M3[03 Registration and identity]
    M3 --> M4[04 Authentication and authorization]
    M4 --> M5[05 Personal Vault]
    M5 --> M6[06 Key lifecycle and recovery]
    M6 --> M7[07 Organization and enterprise]
    M7 --> M8[08 Sharing, emergency and Admin]
    M8 --> M9[09 Post-quantum crypto agility]
    M9 --> M10[10 Device and session security]
    M10 --> M11[11 Infrastructure and scale]
    M11 --> M12[12 Independent verification]
    M2 -. proposed portable codecs .-> M3
    M2 -. proposed scoped transitions .-> M6
    M2 -. proposed binding contracts .-> M10
```

## 6–11 · Proposed SDK and platform bindings

```mermaid
flowchart TB
    WEB[Web app · proposed integration] --> WASM[Minimal WASM/TS metadata binding]
    EXT[Chrome, Edge, Firefox and Safari extensions · future] --> WASM
    MOB[Android and iOS/iPadOS · future] --> UNI[Qualified UniFFI Kotlin and Swift bindings]
    DESK[Windows, macOS and Linux · future] --> NAT[Native API or narrow reviewed FFI]
    TOOL[CLI and offline tools · future native consumers] --> NAT
    WASM --> CORE[Shared Rust Core · proposed SDK]
    UNI --> CORE
    NAT --> CORE
    CORE --> META[Policy, framing, credential codecs and migration contracts]
    CORE --> DOMAIN[Independent Personal and Organization scopes]
    CORE --> CAP[Purpose-scoped provider interfaces]
    CORE --> LIFE[Operation, account, tenant and revision scope]
    CAP --> COMP[Qualified provider for the local host and profile]
    PLATFORM[OS storage, autofill, biometrics, RNG and lifecycle] --> WASM
    PLATFORM --> UNI
    PLATFORM --> NAT
    META --> KIT[Isolated V1 whole-frame view]
    LIFE --> READ[Isolated Personal Vault readback scope and freshness]
```

The native/extension consumers are integration contracts. The current standalone reader uses its existing offline TypeScript bundle. Browser keys and provider handles stay in their owning host.

```mermaid
flowchart LR
    S[SDK v1 in the Cargo workspace] --> C[Credential normalization and approved Argon2 framing]
    S --> P[Personal Vault root and item workflows]
    S --> B[Bounded backup and Recovery Kit workflows]
    S --> M[Recovery and KDF readback]
    S --> O[Organization grant and signing contracts]
    C --> G[Account, tenant, vault and operation checks]
    P --> G
    B --> G
    M --> G
    G --> K[Platform provider and local key handles]
    M --> W[Staged WASM readback worker]
    M -. draft contract .-> F[Swift and Kotlin UniFFI status bridge]
```

## 12–14 · Provider routing, 33-byte compatibility and no-WASM path

```mermaid
flowchart TB
    P[Current validated purpose and Argon2id v19 profile] --> Q{Approved WASM profile and available startup?}
    Q -->|Yes| A[Verify pinned artifact and self-test]
    A -->|Integrity or self-test failure| STOP[Stop]
    A -->|Qualified SIMD| S[OpenPGP SIMD]
    A -->|SIMD unsupported| C[OpenPGP scalar after its integrity checks]
    Q -->|Approved historical or startup limitation| N[Noble with explicit m, t, p, version, output and inputs]
    H[Exact historical UTF-8 recovery context · 33 bytes] --> P
    S --> OK[Result to the active owner scope]
    C --> OK
    N --> OK
    RW[Experimental RustCrypto associated data limit · 32 bytes] --> STOP
    NP[Future native client provider] -. exact 33-byte and reference-vector qualification .-> OK
    BAD[Invalid input, failed tag, cancelled or stale operation] --> STOP
```

The original byte sequence is `zerokey:root-key-wrap:v1:recovery`. The approved no-WASM path uses the original encoded password, optional secret, salt and associated data. Changing a provider never changes these fields.

## 15 · Personal Vault key hierarchy

```mermaid
flowchart LR
    A[Master passphrase and Account Key] --> M[Master wrap key · local Argon2id]
    R[Recovery Key] --> W[Recovery wrap key · local Argon2id]
    M -->|Independent authenticated wrap| ROOT[Same random 256-bit Vault Root Key]
    W -->|Independent authenticated wrap| ROOT
    ROOT --> HK[Purpose-scoped HKDF wrapping key]
    HK --> E[Per-item envelope for independent random 256-bit DEK]
    E --> F[Vault field AES-GCM with bound associated data]
    SERVER[(API stores encrypted fields and wraps)] -. opaque persistence .-> F
```

## 16 · Organization key hierarchy

```mermaid
flowchart LR
    TEN[Server tenant and active membership checks] --> GR[Recipient-bound grant with vault and generation]
    PUB[Qualified member public key] --> GR
    PRIV[Recipient-owned private key] --> U[Local grant authentication and opening]
    GR --> U
    U --> S[Shared Vault Key for this organization and vault generation]
    S -. proposed V3 item-write lifecycle stays gated .-> D[Independent Organization item DEK]
    D -. future qualified write .-> C[Scoped encrypted shared item]
    OLD[Current historical Organization reader] --> H[Authorized historical records]
```

```mermaid
flowchart LR
    W[Isolated SDK Organization wire qualification] --> A[Enforce existing raw ingress budget]
    A --> B[Trim historical outer whitespace and enforce domain Base64 limit]
    B --> C[Decode to caller buffer and require valid UTF-8]
    C -->|Valid| J[Host JSON projection and schema binding]
    J --> S[Rust canonical signing bytes]
    S --> V[Independent Ed25519 verification]
    C -->|Invalid UTF-8| R[Stop automatic migration and preserve original envelope]
```

## 17 · Admin trust boundary

```mermaid
flowchart LR
    ADMIN[Admin Console session] --> T[Tenant-resolved roles and delegated capabilities]
    T --> G[Action-specific step-up and dual control]
    G --> E[Governance service and audit evidence]
    G --> S[Scoped server operational secret store]
    PV[Personal Vault client-owned keys] --> LOCAL[Local vault decryption]
    ORG[Organization recipient private key] --> GRANT[Local recipient-specific grant opening]
```

## 18 · Registration

```mermaid
sequenceDiagram
    participant B as Current browser
    participant K as Local crypto provider
    participant A as Registration API
    participant D as PostgreSQL
    B->>K: Derive client proof and prepare local master and recovery wraps
    B->>B: Verify saved encrypted kit or confirmed manual custody
    B->>A: Submit proof, identity and encrypted profile
    A->>D: Commit unique identity and profile atomically
    A-->>B: Return persisted metadata
    B->>B: Compare prepared profile and retain correct owner scope
```

## 19 · Login and MFA

```mermaid
sequenceDiagram
    participant B as Current browser
    participant A as Node authentication
    participant D as Durable state
    B->>A: Prelogin request
    A-->>B: Scoped proof salt and admission metadata
    B->>B: Derive client proof locally
    B->>A: Submit client proof
    A->>D: Enforce cooldown and verify server-native credential state
    alt MFA enabled
        A-->>B: Issue expiring challenge
        B->>A: Submit TOTP or valid backup code
        A->>D: Atomically consume challenge and enforce replay policy
    end
    A-->>B: Create session and return permitted encrypted profile
```

## 20 · Vault unlock and decryption

```mermaid
flowchart LR
    A[Authenticated application or locked vault] --> B[Check account scope and encrypted profile]
    B --> C[Derive master wrap key locally]
    C --> D[Authenticate root envelope in Web Crypto]
    D --> E[Keep scoped vault key handle]
    E --> F[Authenticate item envelope and decrypt fields locally]
    F --> G[Lock, logout or account switch]
    G --> H[Retire operation epoch and clear vault handles]
```

## 21 · Account recovery

```mermaid
sequenceDiagram
    participant B as Current browser
    participant A as Recovery API
    participant D as PostgreSQL
    B->>A: Submit derived recovery proof
    A-->>B: Scoped recovery challenge and encrypted recovery wrap
    B->>B: Authenticate recovery wrap and build replacement profile locally
    B->>A: Submit prepared replacement and expected versions
    A->>D: Validate challenge, revision and readback in transaction
    A-->>B: Commit result and revoke stale credentials/sessions
    B->>B: Verify committed root or reconcile uncertain response through authorized readback
```

## 22 · Recovery Kit creation and opening

```mermaid
flowchart TB
    K[Current two approved credentials] --> P[Independent kit passphrase and local Argon2id]
    R[Random salt and nonce] --> H[Exact 38-byte header]
    H --> C[AES-GCM authenticates original header as AAD]
    P --> C
    C --> F[Exact 113-byte encrypted V1 file]
    F --> A[Current strict structural admission]
    A --> V[Local authentication and payload validation]
    V --> S[Saved-copy confirmation or offline view]
    V --> E[Clear owned sensitive buffers]
    X[Isolated Rust frame borrows original header and ciphertext from one snapshot] -. differential check .-> A
```

## 23 · Encrypted backup and restoration

```mermaid
flowchart LR
    DATA[Authorized local vault data] --> E[Current local .zkx encryption]
    E --> ARC[Encrypted archive and version metadata]
    ARC --> P[Validate archive framing and limits]
    P --> D[Authenticate the original archive locally]
    D --> IR[Apply approved item import in target account]
    IR --> CHECK[Verify item decrypt and counts]
    PG[Server database backups] --> RESTORE[Separate protected operator restore]
```

## 24 · Migration state machine

```mermaid
stateDiagram-v2
    [*] --> Prepare
    Prepare --> Cancelled: account, tenant or operation retired
    Prepare --> Commit: authorized revision and generation
    Commit --> Conflict: stale revision or rejected transaction
    Commit --> Readback: committed or response uncertain
    Readback --> Cancelled: context retired
    Readback --> Conflict: profile does not match preparation
    Readback --> Verify: matching authorized persisted metadata
    Verify --> Cancelled: account, epoch or operation retired during provider check
    Verify --> Activate: key equivalence and scope verified
    Verify --> Conflict: authenticated root verification fails
```

The live browser uses the existing delivery and local root verification workflow. The isolated Rust readback contract checks Personal Vault scope and metadata before provider verification and rechecks freshness before returning the original readback.

```mermaid
sequenceDiagram
    participant H as Existing recovery caller
    participant T as Authorized commit or readback transport
    participant S as Staged Rust/WASM scope and metadata
    participant P as Local Web Crypto provider
    H->>T: One recovery mutation attempt
    T-->>H: Commit response or uncertain delivery
    opt Response uncertain
        H->>T: Authorized readback
        T-->>H: Committed encrypted profile
    end
    H->>S: Check frozen profile and active operation
    H->>P: Authenticate both root envelopes locally
    P-->>H: Root comparison result
    H->>S: Recheck latest scope and require provider success
    S-->>H: Confirm profile or reject
```

In the staged worker path, the browser retains the root-verification provider. Recovery and KDF upgrade send a bounded frame to the worker using one reply port per exchange. The callers capture the chosen verifier before any request and recheck the current account and operation before dispatch and after replies. The recovery policy retains the generation-one compatibility check. KDF upgrade selects exact persisted metadata.

## 25 · Ownership and secret-buffer lifecycle

```mermaid
flowchart LR
    J[JS browser owner session] -->|Purpose-scoped authorized input| W[Bounded worker]
    W --> P[Existing provider-owned working memory]
    P -->|Validated current response| J
    J --> H[Web Crypto key handle]
    P --> C[Clear owned work buffers]
    W --> T[Terminate on abort or lock]
    T --> Z[Drop stale replies and release admission]
    J -. public header only in future binding .-> R[Experimental borrowed Rust header]
```

The probe measures its own linear memory. It makes no claim about elimination of host copies or physical memory erasure.

## 26 · Encrypted client and server data flow

```mermaid
flowchart LR
    L[Local secrets, keys and clear vault data] --> B[Client-owned encryption and proof derivation]
    B -->|Encrypted records, proof and authenticated metadata| A[HTTPS API]
    A --> Q[Independent route auth, authorization, MFA and tenant scope]
    Q --> DB[(Durable identities, ciphertext, sessions and audit)]
    Q --> R[(Redis approved bounded coordination)]
    DB -->|Authorized opaque ciphertext and profile| A
    A --> B
    B -->|Local only| L
```

## 28 · Release and rollback

```mermaid
flowchart LR
    R[Verified complete 44,389-file Noble 2.0.1 rollback] --> HOLD[Preserved release lineage]
    N[Verified 44,649-file Noble 2.4.0 stage] --> HTTP[Packaged HTTP and extended PostgreSQL pass]
    HTTP --> EDGE[Combined Edge and PostgreSQL blocked at 694 MiB]
    EDGE -. after passing guarded result .-> DEV[Authorized development dependency promotion]
    SDK[Isolated Rust V1 and advanced metadata probes passed] -. after baseline and module qualification .-> NEXT[Future controlled staged integration]
    DEV -. qualified baseline .-> NEXT
    NEXT -. signed pair, restored backup and explicit approval .-> LIVE[Future candidate activation]
    LIVE -. controlled rollback to compatible verified pair .-> HOLD
```

## 29 · Current profile authority and isolated adapter

```mermaid
flowchart LR
    APP[Browser, API and offline callers] --> ESM[Authoritative ESM and TypeScript]
    ESM --> PROVIDERS[Existing browser and server providers]
    SPEC[Frozen policy v1 and reviewed fingerprint] --> GEN[Deterministic generator]
    GEN --> CANDIDATE[ESM and TypeScript candidate]
    GEN --> RUST[Shared Rust policy contract]
    PROFILES[Public synthetic profile corpus] --> ESM
    PROFILES --> CANDIDATE
    PROFILES --> TS[Isolated TypeScript adapter with digest verification]
    TS --> TABLE[One WASM instance and reused bounded table]
    TABLE --> RUST
    RUST --> NATIVE[Native link and execution gate]
    ESM --> VERIFY{Exact admission comparison}
    CANDIDATE --> VERIFY
    RUST --> VERIFY
    CANDIDATE --> STAGE[Isolated Node validation and offline reader build]
    STAGE --> RELEASE[Current release remains independently verifiable]
    VERIFY -. browser evidence and promotion gates .-> FUTURE[Review proposed runtime substitution]
```

## SDK v1 platform interfaces

```mermaid
flowchart LR
    Web[Staged recovery and KDF callers] -->|Bounded encrypted metadata| Wasm[Existing WASM v1 verifier]
    Native[Pure Rust consumer] --> Typed[Typed SDK v1]
    C[Native C caller] -->|Borrowed encrypted frame| CAbi[Versioned C ABI]
    Mobile[Kotlin and Swift clients] -. generation and device gates .-> UniFFI[UniFFI scalar ingress]
    Typed --> Encode[Rust v1 frame encoder]
    Encode --> CAbi
    Wasm --> Readback[Shared migration and scope validator]
    CAbi --> Readback
    UniFFI --> Readback
    Typed --> Workflows[Vault, identity, artifacts and scoped grants]
    Workflows --> Providers[Platform providers own secrets and key handles]
    Web --> Backend[Independent Node authorization and PostgreSQL transactions]
```

The readback adapters carry only encrypted metadata and the local verification phase. The C ABI uses a borrowed frame. UniFFI is limited to a fixed buffer whose size is admitted before construction. The Organization grant workflow checks account, tenant and vault scope before handing the original decoded document to a trusted provider. [Execution status and trust boundaries](SHARED_RUST_CORE.md#sdk-platform-bindings-and-qualification)
