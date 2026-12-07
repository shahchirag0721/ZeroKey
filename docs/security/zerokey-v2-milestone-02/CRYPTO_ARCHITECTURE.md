# ZeroKey V2 cryptographic architecture

The owner-facing runtime still uses its verified Milestone 01 browser and Node 24 server builds. Normal Milestone 02 builds select pinned OpenPGPJS Argon2id WASM for qualified profiles. Noble supplies the compatible browser fallback and the standalone offline reader. Node 24 native Argon2id remains the server implementation. [Browser provider evidence](ARGON2_COMPATIBILITY_REFINEMENT.md)

## Component ownership

| Responsibility | Current owner and implementation | Target and status |
| --- | --- | --- |
| Credential and recovery framing | TypeScript `frontend/src/lib/vaultCrypto.ts` and `accountKey.ts` preserve the historical strings, exact UTF-8 inputs and versioned context. | Retain these implementations. Move individual codecs only after byte-level fixtures and a reuse case justify it. |
| Browser KDF | Normal builds start the OpenPGP SIMD/scalar adapter in `frontend/src/workers/argon2Worker.ts`. `argon2WorkerClient.ts` owns admission, cancellation and worker lifecycle. | Noble handles startup limitations, compatible profiles outside the qualified set, and the offline reader. A wrong digest or failed self-test blocks credential dispatch. Experimental Rust providers stay outside shipped bundles. |
| Local encryption and key custody | Web Crypto AES-GCM, HKDF and non-extractable keys in `vaultCrypto.ts`. | Retain native Web Crypto. Rust validation should receive metadata when metadata is sufficient. |
| Envelope and migration semantics | Browser `vaultCrypto.ts`, `kdfUpgrade.ts`, `recoveryReset.ts`, and backend `vaultRootProfiles.js` and `vaultCryptoPolicy.js`. | Server registration bounds and upgrade readback enforce profile and envelope consistency. Browser authenticates committed envelopes and reconciles an ambiguous response. The wider migration platform remains open. |
| Server proof verification | Node native Argon2id through `backend/lib/argon2Provider.js`. | Retain the verified provider. Backend authorization and the PostgreSQL record stay authoritative. |
| Organization and Admin scope | `frontend/src/lib/organizationSharedKeyCrypto.ts`, organization permissions and `backend/routes/admin.js`. | Reuse non-secret validation contracts where needed. Organization key grants stay scoped to recipient and tenant. Admin keeps role-scoped policy and audit access. |
| Downloadable Recovery Kit | `frontend/src/lib/recoveryKit.ts` implements the authenticated format. `RecoveryKitBackup.tsx` integrates signup and `recovery-kit-reader-entry.ts` opens saved files offline. | Implemented in source and verified with synthetic files. The existing historical profile verifier remains available. |

## Login to logout · current runtime

```mermaid
flowchart TD
    A["Browser starts sign-in"] --> B["Backend returns sign-in salt and profile"]
    B --> C["Browser derives proof with Noble Argon2id"]
    C --> D["Node native Argon2id verifies submitted proof"]
    D --> E{"TOTP required?"}
    E -->|Yes| F["Backend issues challenge and verifies authenticator code"]
    E -->|No| G["Backend commits session"]
    F --> G
    G --> H["Browser opens master envelope using local KDF and Web Crypto"]
    H --> I["Vault keys and plaintext stay in browser memory"]
    I --> J["Lock clears local vault keys"]
    J -->|Unlock| H
    I --> K["Logout revokes server session and clears local keys"]
    J --> K
    K --> A
```

## Registration · current runtime

```mermaid
flowchart TD
    A["Browser generates Account and Recovery Keys"] --> B["Browser derives independent root wraps and authentication proofs"]
    B --> C["Owner confirms both keys from saved copy"]
    C --> D["Browser verifies prepared envelopes open the same root"]
    D --> E["Backend commits identity, verifiers and encrypted envelopes"]
    E --> F["Browser authenticates persisted envelopes"]
    F --> G["Owner unlocks the new vault"]
```

## Recovery · current runtime

```mermaid
flowchart TD
    A["Browser derives recovery proof from locally entered key"] --> B["Backend verifies proof and required factors"]
    B --> C["Backend returns recovery-authorized encrypted profile"]
    C --> D["Browser opens recovery envelope with exact historical context"]
    D --> E["Browser prepares replacement master envelope and proofs"]
    E --> F["Backend checks revisions and commits recovery transaction"]
    F --> G["Browser verifies persisted envelope and same vault root"]
```

## KDF upgrade · current runtime

```mermaid
flowchart TD
    A["Browser reads current revision and approved target profile"] --> B["Browser authenticates existing master envelope"]
    B --> C["Browser rewraps the same root under the target master profile"]
    C --> D["Step-up and expected revision authorize the write"]
    D --> E["Write both records and reread them in the same transaction"]
    E -->|Stored bytes differ| H["Roll back and return a profile conflict"]
    E -->|Exact prepared state| F["Commit the master wrap and retain the existing recovery wrap"]
    F -->|Confirmation missing| R["Fetch current state to reconcile the request"]
    F -->|Confirmation received| V["Browser authenticates the committed wrap and compares roots"]
    R --> V
```

## Three domains · current boundaries and experimental provider

```mermaid
flowchart LR
    PV["Personal Vault browser"] --> WK["Local worker and Web Crypto"]
    WK -.-> RC["Experimental: Rust provider admission and one WASM provider"]
    ORG["Organization browser"] --> GR["X25519 and Web Crypto recipient grants"]
    ADM["Admin Console"] --> AU["Backend scoped authorization and audit"]
    PV --> AU
    ORG --> AU
    AU --> P["PostgreSQL encrypted records and authoritative state"]
    AU --> R["Redis for approved ephemeral workloads"]
    AU --> N["Node native crypto for server-owned material"]
```

## Authenticated Recovery Kit · implemented in source

```mermaid
flowchart TD
    A["User authorizes local kit creation"] --> B["Browser builds bounded, versioned header with fresh salt and nonce"]
    B --> C["Approved local KDF derives a kit protection key"]
    C --> D["Web Crypto encrypts both keys and authenticates header context"]
    D --> E["Owner downloads and keeps the encrypted kit"]
    E --> F["Signup reopens the file and matches both prepared keys"]
    E --> G["Standalone offline reader validates and authenticates the file"]
    G --> H["Owner reads the two keys locally and clears the reader"]
```

The new `.zkr` file is authenticated with the complete header and bounded by an exact-length parser. Both saved keys must match before signup can proceed through this path. [Format and verification evidence](RECOVERY_KIT.md)

## Authoritative helper ownership

| Contract | Owner and callers | Boundary and verification |
| --- | --- | --- |
| Personal Vault profile framing | `backend/lib/vaultProfileContract.mjs`, imported by browser unlock, browser KDF admission, recovery and upgrade readers, and the server profile/policy helpers | Validates metadata, versioned wraps and reviewable resource bounds. Legacy salt and nonce encoding stays readable. Root keys and decrypted data remain in Web Crypto and browser memory. Synthetic legacy, malformed and both-provider lifecycle checks cover the contract. |
| Personal item-key envelope framing | `parsePersonalItemEnvelope` in the shared profile contract, called by item create/edit, the browser key context and root rotation | Enforces known envelope versions, a 48-byte wrapped key and the current 12-byte nonce. Retains supported V1 historical nonce lengths and root-only records. Unsupported input cannot fall through to root-only decryption. The API prevents V2-to-V1 downgrade and structurally validates persisted bytes separately from browser GCM authentication. |
| Root and revision transitions | `backend/lib/vaultRootProfiles.js`, `backend/routes/auth.js`, `frontend/src/lib/kdfUpgrade.ts` and `recoveryReset.ts` | Backend checks the expected generation within the transaction and confirms exact prepared metadata and unchanged recovery wrap. The browser verifies decrypted root equality and reads back after an uncertain response. The recovery path and upgrade path retain their existing authorization. |
| Organization signature framing | `backend/org/v3/organizationSignatureContract.mjs`, imported by `signatureAdapter.js` and `organizationSharedKeyCrypto.ts` | Canonical bytes and explicit domain strings are shared. Recipient, tenant, grant, vault revisions and private-key custody stay under the existing caller boundaries. Browser/backend signature interop and rejection of mismatched scope are verified. |
| Admin proof and evidence | `backend/admin/adminStepUp.js`, `backend/admin/adminDualControlStore.js`, `backend/admin/adminAuditExportService.js` and `adminSiemSequenceService.js` | Existing action authorization and evidence formats remain authoritative. Admin export orders JSON differently from Organization signatures, so the historic format keeps its own codec. No Personal Vault decryption keys are made available to Admin. |
| Recovery Kit and credentials | `recoveryKit.ts`, `accountKey.ts` and `recoveryKey.ts` | Exact credential encoding and V1 container bytes stay local. Reader and native reference fixtures cover byte compatibility, and 2,727 malformed frames are rejected ahead of derivation. |

The shared ESM modules operate on public or encrypted metadata and run directly in both browsers and Node. They own production metadata policy. The Rust `crypto/core` remains a typed contract for the separately built experimental providers and reproducible benchmark. It gives the Rust evaluation an independent implementation against which to check limits and known answers. The evaluated RustCrypto path accepts at most 32 bytes of associated data. The production OpenPGP path handles the exact 33-byte historical context. Production framing runs directly in both environments and adds neither a WASM boundary for these checks nor copies of secret data. A native SDK would require a new evidence-backed decision about authority and reuse.

The primary long-term client SDK is Rust for suitable policy and reusable security workflows. The crate supplies a Recovery Kit V1 header view and bounded contracts for profiles, envelopes, codecs, signing, grants, backups, migrations, providers and resources. Immutable policy v1 generates its constants and a direct ESM candidate for no-WASM clients. Current isolated evidence includes 7,807 checks, a server-admitted 97,243-byte signing payload and a digest-verified profile adapter. The V1 probe matches 2,846 frames and its original binary hash. Current runtime substitution requires the verified baseline, native/browser conformance and resource evidence. [Cross-platform requirements](SHARED_RUST_CORE_REQUIREMENTS.md) · [Shared Rust qualification](SHARED_RUST_CORE.md) · [Editable diagrams](SHARED_RUST_CORE_DIAGRAMS.md)

### Verified removal ledger

| Removed implementation | Replacement and reachability evidence | Compatibility and rollback |
| --- | --- | --- |
| Separate browser/backend Argon limits, canonical Base64 checks and root-wrap parser | Shared profile contract serves browser unlock, workers, offline readers and backend admission. Positive legacy vectors, malformed metadata, real signup/recovery and profile upgrades passed. | Original parameter and envelope bounds retained. Roll back the paired source and bundle together. |
| Loose positive-version checks in item create/edit, browser reads and root rotation | Shared Personal Vault item-key envelope parser and explicit legacy/current branch. Disposable API creation, invalid versions/nonce, encrypted-field updates and PostgreSQL root rotation passed. | Existing generated V1/V2 envelopes remain readable. Out-of-contract records stay in storage and require explicit review. |
| Recovery, registration and KDF upgrade copies of wrap-profile equality | Shared `sameRootWrapProfile` checks exact revision, salt, suite and parameters. Recovery reconciliation and guarded upgrade tested. | Same comparison fields, including the two-absent-profile legacy case. |
| Separate persisted-profile comparisons after signup, recovery and KDF upgrade, and in the backend commit guard | Shared `matchesVaultProfileReadback` validates revision, generation, both envelopes, KDF factors and wrap metadata. Transactional rollback and browser root authentication remain at their existing boundaries. | Keeps legacy recovery responses without a generation under the original compatibility rule. Explicitly versioned envelopes still require a generation. |
| Separate browser and server Organization v3 signature canonicalizers | Shared `organizationSigningText` serves both. Existing evidence and approval consumers retain the `stableCanonicalize` export. Browser-generated grant verified by Node. | Preserved signing bytes, key custody and scope. Admin audit canonicalization has distinct signature compatibility requirements and retains its implementation. |

The direct dependency review checked code, configuration, build scripts and fixtures. It found no removable dependency in the reviewed scope. Prisma client is a generator input, jsPDF still serves report export, and Noble is required by the standalone reader and the browser fallback.

## Domain integration foundations

| Domain | Authority and custody | Qualification boundary |
| --- | --- | --- |
| Personal Vault | An active account session and account-bound encrypted profile select the vault. Browser-owned keys authenticate the profile and item envelopes. Pending browser operations belong to the session generation that prepared them. | The API validates opaque bytes and revisions. Successful decryption requires the browser-held keys. |
| Organization | Tenant and active membership determine what API requests may proceed. Member enrollment verifies a tenant-scoped signing key. Reading shared ciphertext also requires a recipient-bound, current vault-key grant. The grant binds organization, vault, member and generation. | Membership or an administrator title does not issue a grant. The approved future lifecycle must revalidate grants on revocation and qualify rekey and recovery separately. Current shared-write gates and worker settings are preserved. |
| Admin Console | Organization-scoped endpoints resolve active membership and delegated capabilities for the route tenant. The action owner applies step-up and dual control where the current policy requires them. Audit and SIEM evidence use separate signing roles. | The Admin Secret Store holds server-managed operational values protected at rest under tenant and purpose, and returns masked references. Those records are distinct from end-to-end encrypted Organization vault items and from pointers to an external secret system. A metadata reference creates no access to a remote value. Console access grants neither a universal platform role nor a personal or shared vault root. |

## Migration transitions

| Transition | Authorization and commit | Activation and recovery |
| --- | --- | --- |
| Personal KDF upgrade | Existing session plus current verifier. Validate the approved server target profile, exact source revision and root generation. Prepare a new master wrap over the same root and retain the recovery wrap. Commit only while the source revision is unchanged. | Inside the transaction confirm the stored wraps and independent mirror match the preparation. On a lost response, reread via the profile endpoint. Activate only after the browser authenticates the committed root in the same session. A conflict leaves the winning profile intact. |
| Personal recovery reset | Existing recovery proof and authorized challenge, with the current recovery policy. Prepare and locally verify the replacement envelopes, then persist an expected revision and generation in the guarded transaction. | Reconcile an uncertain response through the existing authorized readback, leaving recovery rate limits in force. Replaying the committing request is unnecessary. Each active root still needs its supported reader. |

These transitions share the prepared-state validation contract. Cross-domain transitions and retirement require their own format authorizations, compatibility proof and key custody decisions. An interrupted or stale Personal Vault operation confers no authority in another domain.

Signup, recovery and profile upgrade still compare the exact persisted encrypted profiles. KDF upgrade and recovery now also share the single-mutation/readback coordinator. Session changes and owner-page cancellation stop readback and prevent activation in the new context. A lost response while still in the same authorized context can trigger one readback. The server retains the expected revision, transaction and action-specific authorization. [Commit coordinator](../../../frontend/src/lib/commitReadback.ts)

```mermaid
flowchart LR
    A[Prepare in authorized browser scope] --> B[Send one guarded mutation]
    B --> C[Use committed response]
    B -->|Uncertain transport| D[Check same session and page]
    D -->|Current| E[Read back through authorized route]
    D -->|Retired| F[Stop and leave server state intact]
    C --> G[Compare exact encrypted profile and authenticate root]
    E --> G
    G --> H[Check same scope before activating]
```

### In-flight domain isolation

The Admin directory keeps its selected tenant in the route and gives each selected tenant and membership a separate mounted workspace. Approval reads start after the selected workspace is ready, and the previous workspace aborts pending approval reads on exit. Organization item and version reads bind the active session, tenant, selected vault or item, and request lifetime. Switching vaults or locking clears the previous plaintext and retires its request. Already dispatched Web Crypto promises can finish internally, but keys and decoded outputs from a retired scope are discarded. Owned byte arrays are wiped; JavaScript strings and browser-managed key buffers follow the browser's lifecycle.

### Future Rust reuse

An offline native recovery verifier, a supported desktop client or another non-JavaScript consumer could justify a shared Rust crate for bounded envelope parsing and provider interop. That requires actual consumers, shared compatibility vectors, a single policy authority and measured memory and portability benefits. The current independent Rust evaluation remains useful for cross-checking known answers. The production browser and Node runtimes use the same ESM policy without a new secret-buffer boundary.

## Browser provider lifecycle · Milestone 02 build

```mermaid
flowchart LR
    A["Approved KDF profile enters the bounded queue"] --> B["Worker verifies the same-origin WASM and self-tests"]
    B -->|Supported SIMD| C["OpenPGP SIMD"]
    B -->|SIMD unavailable| D["OpenPGP scalar"]
    B -->|Capability unavailable| E["Noble with identical parameters"]
    B -->|Integrity or self-test error| F["Reject before sending credentials"]
    C --> G["Transfer result and clear owned buffers"]
    D --> G
    E --> G
    A -->|Cancel or lock| H["Invalidate result and terminate active worker"]
```
