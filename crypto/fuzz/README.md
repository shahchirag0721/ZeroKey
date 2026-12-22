# M02 native parser workspace

**ACTIVE / HOLD**. Three entry points are implemented. Windows stable replay passed. Linux compilation, sanitizer execution and native qualification remain pending.

The independent Cargo workspace depends on ../core. The default build has no third-party dependencies. Only the fuzzing feature selects libfuzzer-sys =0.4.10 and the three binaries. Cargo.lock format 4 records two local packages and ten registry packages. Keep this lock separate from ../Cargo.lock and the browser-argon2, native and platform/uniffi locks.

| Fixed test | Seeds | Assertions exercised |
| --- | ---: | --- |
| recovery_kit_framing | 8 | Frame length, magic, version, suite, borrowed slices and declared lengths |
| personal_vault_readback | 7 | Legacy acceptance, metadata and finish agreement, cancellation, policy and size limits |
| organization_wire | 13 | Canonical and historical encoding, UTF-8, padding, limits and output guard byte |

The replay invokes the shared Rust checks once per seed. Some checks compare outcomes across calls. A passing replay does not establish an independent expected error for every malformed fixture. The generator uses constants only. Keep generated material out of seeds and use --check on a clean checkout.

## Codespaces fixed-corpus run

Start in the repository root on the reviewed commit in an x86-64 Linux Codespace with rustup. Use Bash. Stable 1.94.1 is the repository baseline and minimum Rust version. The local toolchain file selects nightly-2026-06-15. The optional CLI version selected here is [cargo-fuzz 0.13.1](https://docs.rs/crate/cargo-fuzz/0.13.1). It has its own published installation lock and is outside the workspace lock. System packages follow the Codespace image. Capture the actual versions for each receipt.

```bash
set -euo pipefail
test "$(uname -sm)" = "Linux x86_64"
git rev-parse HEAD
git status --short
sudo apt-get update
sudo apt-get install -y build-essential clang llvm python3
clang --version
llvm-config --version
python3 --version
rustup toolchain install 1.94.1 --profile minimal --component rustfmt,clippy
rustup toolchain install nightly-2026-06-15 --profile minimal
cd crypto/fuzz
rustc +1.94.1 -Vv
rustc -Vv
cargo -V
echo '62bfea16451e8984e0de2775e578200bc6431362087dc70e7da15413d4b580c0  Cargo.lock' | sha256sum -c -
python3 make_seeds.py --check
cargo +1.94.1 fetch --locked
cargo +1.94.1 fmt --all -- --check
cargo +1.94.1 clippy --frozen --tests -- -D warnings
cargo +1.94.1 test --frozen --test corpus --no-run
timeout --kill-after=5s 60s cargo +1.94.1 test --frozen --test corpus -- --test-threads=1 --nocapture
git diff --exit-code -- Cargo.lock
```

Optional CLI installation in the same directory, isolated from the global Cargo bin directory.

```bash
cargo +nightly-2026-06-15 install cargo-fuzz --version '=0.13.1' --locked --root "$PWD/target/tools"
PATH="$PWD/target/tools/bin:$PATH" cargo +nightly-2026-06-15 fuzz --version
```

Expected inventory is 28 files and 6,064 bytes. Require all three tests and exit zero. A timeout, setup error or incomplete log leaves the run unverified. Keep the commit, tool versions, lock digest, commands, per-test output and exit status. The commands above exercise fixed inputs without sanitizer instrumentation. Keep the sanitizer gate open until genuine Linux instrumented build and execution logs identify each target, bounds, sanitizer, exit status and any findings. Do not include application data or secrets in logs.
