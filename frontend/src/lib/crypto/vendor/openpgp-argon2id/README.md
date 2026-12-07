# OpenPGPJS Argon2id 1.0.1 source and binaries

The input files came from the published npm `argon2id@1.0.1` package and use its MIT license. `wasm.c`, `simd.wasm` and `no-simd.wasm` are unchanged. `argon2id.js` retains the upstream mixing and indexing logic. ZeroKey replaced its internal BLAKE2b glue with the application's locked Noble implementation, streams the prehash without concatenating the credential into a second buffer, and clears the hash state and intermediate JavaScript arrays on success or exception. The worker adapter clears its password byte buffer and the entire accessible WASM memory after use. In-flight termination releases the worker and discards any stale output. Browser and OS memory copies fall outside these cleanup guarantees.

| Binary | SHA-256 |
| --- | --- |
| `simd.wasm` | `50647e10fc8e0adba4f60726f3f0d77db0e3c73516b05a83ad10390b3a8b4b0e` |
| `no-simd.wasm` | `1f16d8de5a6d8a3a4fad5885c4784f57713d3626fd7d55f852fd79ecadbc4f8e` |

Normal builds use this adapter for qualified browser profiles. `crypto-noble-baseline` builds the verified compatibility provider for comparisons and rollback. Standalone offline readers use Noble and make no external requests. [Upstream source](https://github.com/openpgpjs/argon2id)
