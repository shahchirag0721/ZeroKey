# Browser Argon2id candidate

This source builds isolated Milestone 02 candidates behind the [`zerokey-crypto-core`](../core/src/lib.rs) Argon2id contract. The default build uses RustCrypto **0.6.0**. The `verus` feature builds the published Microsoft `argon2-verus` **0.1.0** scalar provider. The deployed browser and offline paths continue to use Noble. The server uses its existing verified native provider.

From this directory, use the pinned toolchain and locked dependencies:

```sh
cargo build --locked --release --target wasm32-unknown-unknown
cargo build --locked --release --target wasm32-unknown-unknown --no-default-features --features verus
```

The `rust-toolchain.toml` pins Rust 1.94.1 and the `wasm32-unknown-unknown` target. The benchmark requires the exact SHA-256 of the candidate artifact and verifies it a second time inside the isolated worker. Run the benchmark from the workspace with the local Node 24 binary or an equivalent supported Node version:

```sh
node frontend/scripts/benchmark-browser-argon2.mjs --scratch ./runtime/browser-bench- --wasm <artifact.wasm> --wasm-sha256 <reviewed-sha256>
```

Omit `--wasm` and `--wasm-sha256` to run the Noble control by itself. Add `--openpgp <reviewed-argon2id-1.0.1-directory>` to evaluate the existing OpenPGP package, or use `--vectors-only` to run the compatibility corpus without repeated timing samples. The benchmark rotates provider order and records per-sample times and medians for the existing sign-in and master-wrap costs. The fixtures cover RFC 9106, significant whitespace, Unicode, historical recovery inputs, non-aligned profiles, raw salts, multiple output lengths and the existing master and recovery personalization values. Each supported input must match Noble byte for byte. The wrapping keys are checked with AES-GCM in both directions.

RustCrypto 0.6.0 supports up to 32 bytes of associated data. The existing recovery wrap uses 33. The RustCrypto adapter rejects that case. The Microsoft adapter passes those bytes unchanged through its slice-based API. The benchmark takes `--wasm-provider verus` to label that artifact and `--warm-profile 'Recovery wrap'` to time only that warm profile. `--openpgp-scalar` exercises the scalar OpenPGP binary. The harness wipes OpenPGP linear memory after each operation. The OpenPGP glue's own cleanup covers its scratch prefix. [RustCrypto Params contract](https://docs.rs/argon2/0.6.0/argon2/struct.Params.html) · [Microsoft Argon2 source and proof scope](https://github.com/microsoft/argon2-rs)

Run with `--openpgp <package-directory> --openpgp-cleanup-only` to verify linear-memory cleanup after success, an injected exception, and reuse. This mode uses a synthetic RFC fixture and skips compatibility timing. The checks cover the WASM memory visible to the worker during normal exception handling. Temporary JavaScript buffers and forced worker termination require separate qualification.

The candidate accepts version 19 only. It bounds work before allocating, wipes the exchange area and the Rust backing blocks, and requires the worker to copy and clear the result. Its ABI assumes an unshared memory in a dedicated browser worker. The admission bounds are candidate capabilities, separate from the application policy and historical format readers.

Browser integration requires a separate provenance and compatibility gate. Verify the release binary, audit the dependency graph, exercise worker failure and cancellation, and measure workflow latency and memory on supported desktop and mobile browsers. Only the isolated benchmark worker permits WASM compilation in its response policy. [Rust target documentation](https://doc.rust-lang.org/rustc/platform-support/wasm32-unknown-unknown.html) · [RustCrypto Argon2](https://docs.rs/crate/argon2/0.6.0) · [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html#section-5.3)
