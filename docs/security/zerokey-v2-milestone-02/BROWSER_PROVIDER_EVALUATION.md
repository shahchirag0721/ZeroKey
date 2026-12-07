# Milestone 02 browser Argon2id evaluation

The later refinement includes a pure Rust candidate that passes the existing 33-byte recovery input and a matched benchmark with the OpenPGP cleanup fix. The earlier measurements below remain a historical checkpoint. [Current provider comparison](ARGON2_COMPATIBILITY_REFINEMENT.md)

**In progress.** Milestone 01 closed after the controlled live owner acceptance. This phase starts with the existing browser KDF boundary. Personal Vault keeps its plaintext, credentials and roots local. Organization grant encryption continues to use the existing X25519 and Web Crypto boundary, and Admin Console continues to use scoped backend authorization. The deployed browser, verified Node 24 server provider, active TOTP and owner data are unchanged. [Milestone 01 closure](../zerokey-v2-milestone-01/MILESTONE_01_FINAL_ACCEPTANCE.md)

## Implemented

- The existing browser worker and Noble fallback share the same typed Argon2id v19 implementation. Both keep the original memory, pass, lane, byte-encoding and personalization behavior. The benchmark imports that same provider implementation.
- Added a pinned, separately built RustCrypto 0.6.0 WASM candidate using Rust 1.94.1 and a locked dependency graph. Its bounded exchange rejects unsupported inputs before allocation. Rust wipes temporary output and backing blocks. The isolated worker verifies artifact SHA-256 and clears the exchange output after copying it. The release build requires no patched dependency. [Build and benchmark instructions](../../../crypto/browser-argon2/README.md)
- Future content-hashed `.wasm` assets use the same immutable retention pipeline as JavaScript, and local preview sets the WASM MIME type. This source change does not activate a new provider.

## First matched Edge run

Five interleaved warm samples per provider and profile, on Edge 158, Windows and the same Intel i5-11400H host. The host was heavily loaded, with about 96% measured CPU utilization and 301 MiB free memory near the start. These are individual worker derivation medians. Whole-flow timings and cross-browser capacity still require verification. [Raw measurements](../../../runtime/milestone-02-browser-argon2/edge-matched-i0YwTZ/result.json)

| Existing profile | Noble 2.0.1 | RustCrypto 0.6.0 | OpenPGP 1.0.1 SIMD |
| --- | ---: | ---: | ---: |
| Master wrap, 64 MiB, three passes, one lane | 13,746.4 ms | 913.6 ms | 967.4 ms |
| Sign-in proof, 32 MiB, two passes, one lane | 4,386.1 ms | 284.1 ms | 300.1 ms |

Both profiles preserved Argon2id v19 and 32-byte outputs. RustCrypto matched seven of eight fixtures and the master-envelope interoperability check. Its 32-byte associated-data limit excludes the current 33-byte recovery-wrap personalization. Changing those bytes would change the wrapping key and break existing recovery envelopes. OpenPGP matched all eight fixtures and both envelope checks. The first timing run used the upstream OpenPGP cleanup behavior. Its glue clears the scratch prefix while leaving the separately allocated block region in linear memory. A separate compatibility run uses a full worker-side wipe. [RustCrypto Params contract](https://docs.rs/argon2/0.6.0/argon2/struct.Params.html) · [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html#section-5.3)

The first run observed Rust linear memory grow to about 130.25 MiB across mixed profiles. OpenPGP reached about 65.06 MiB of linear memory. These are WASM heap sizes, distinct from browser process memory. The separate Edge and Chrome runs detected residual blocks from upstream OpenPGP, reran the eight vectors with the full wipe, and passed both envelope checks. Both used the matching WASM digest from a fresh Cargo target directory. [Edge compatibility receipt](../../../runtime/milestone-02-browser-argon2/edge-vectors-7JXR5y/result.json) · [Chrome compatibility receipt](../../../runtime/milestone-02-browser-argon2/chrome-vectors-YkbgfF/result.json)

TypeScript, focused lint and the browser-source recovery profile and commit-reconciliation regressions passed. An isolated preview served the retained WASM bytes with `application/wasm` and immutable caching. The fixture also verified a missing-file `404` and rejection of a same-name asset collision. Target-filtered Cargo metadata listed no dependency build scripts. The OSV exact-version batch returned no advisories for the 11 WASM crates, Noble and OpenPGP packages. This checks published advisory matches for those coordinates. [Advisory receipt](../../../runtime/milestone-02-browser-argon2/osv-advisories.json) · [OSV batch API](https://google.github.io/osv.dev/post-v1-querybatch/)

The isolated Vite production build passed the bundle secret scan over 302 entries and the deployment header checks. It contains the shared Noble implementation. The WASM candidates remain in the benchmark only. [Build log](../../../runtime/milestone-02-browser-argon2/frontend-source-build.log)

The later refinement records the remaining candidate memory and cancellation qualification. Production workflow timings, Firefox, Safari and mobile coverage, deployment, migration engine and the full policy registry remain open. Recovery Kit source and isolated evidence are tracked in the Recovery Kit report. Production readiness stays **HOLD**. [Recovery Kit](RECOVERY_KIT.md)
