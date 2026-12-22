# M02 UniFFI dependency review

23 December 2026 · Q05–Q06 · **ACTIVE / HOLD**

The Windows all-features dependency graph resolved offline at source revision `453bd86` with local qualification edits elsewhere in the checkout. The previous sparse-index timeout for `windows-sys` remains historical transport evidence. This run used an isolated Cargo directory source. No sparse-index availability claim follows from it.

| Check | Observed result |
| --- | --- |
| Input | [UniFFI manifest](../../../crypto/platform/uniffi/Cargo.toml) and [lockfile](../../../crypto/platform/uniffi/Cargo.lock) unchanged. The lock contains 131 packages, including 127 registry packages. |
| Archive identity | 110 exact archives came from existing local caches. The other 17 came from the official `static.crates.io` endpoint. All 127 SHA-256 digests matched the lock before extraction. |
| Cargo 1.94.1 on Windows x86-64 | Locked, offline metadata returned exit 0 and 124 resolved nodes for `x86_64-pc-windows-msvc`. Both root features, `bindgen` and `organization`, resolved. |
| Selected packages | `uniffi` and `uniffi_bindgen` 0.32.2, `windows-sys` 0.61.2, `askama` and `askama_derive` 0.16.1, `basic-toml` 0.1.10. The generator dependency remains present. |

The lock SHA-256 was `cd038c4d7a4238c5a9fe41911ca27518a6e8f866f9d46b55a6c2d89ca9e1e49b` before and after resolution. The local graph SHA-256 was `b664906f3b0ea3f04444b6648fbd05bce7294971b2484183e92a01a36ba619a9`. Cargo includes absolute paths in its output, so this digest identifies the saved receipt on this host.

## Reproduce the dependency check

The command below uses the ignored local directory `runtime/m02-uniffi-local-453bd86`. It contains the verified archives, extracted packages with Cargo checksums, a source replacement configuration and the original `windows-graph.json`. Keep this scratch data private. The source configuration points to this host’s absolute path.

```powershell
$work = (Resolve-Path 'runtime/m02-uniffi-local-453bd86').Path
$env:CARGO_HOME = "$work\cargo-home"
$env:CARGO_TARGET_DIR = "$work\target"
$env:CARGO_BUILD_JOBS = '1'
$env:CARGO_NET_OFFLINE = 'true'
cargo +stable --version  # This run used 1.94.1 (29ea6fb6a 2026-03-24).
cargo +stable --config "$work\source.toml" metadata --manifest-path crypto/platform/uniffi/Cargo.toml --format-version 1 --locked --offline --all-features --filter-platform x86_64-pc-windows-msvc
```

A clean host can use Cargo 1.94.1 with its own complete registry cache and omit the local source configuration and scratch environment. The same locked, offline metadata command requires the corresponding registry index entries and archives to be present.

## Build and generator verification

The subsequent single-job Windows MSVC build finished in 11 minutes 1 second with both features, development debug information disabled and incremental compilation off. Rust 1.94.1 produced a DLL (SHA-256 `f785af77b7edd07504d099f803b87379c7841f9b2df19292138c8453eafc12a9`) and generator (`5d0ea9d0f1ed248f67df91b5e34dfdb82ab67acd43a9c85250c5071f48997855`). The [offline helper](../../../scripts/prepare-m02-uniffi-offline.py) independently reconstructed the 127-archive source and returned the same 124-node count. Generator startup at the repository root failed because Cargo could not find a manifest. Running from the UniFFI crate with the fresh source configuration succeeded.

| Generated output | Bytes |
| --- | ---: |
| Kotlin | 77,082 |
| Swift | 35,457 |
| C header | 27,908 |
| Module map | 152 |

For a future source change, use Python 3.12 or later and a Rust 1.94.1 MSVC toolchain with the Windows SDK. Run from the checkout root in a clean PowerShell session with enough RAM for one compiler. The helper accepts one or more archive directories, refuses missing or checksum-mismatched inputs and creates a new directory each time. Retain the existing build log and outputs.

```powershell
$ErrorActionPreference = 'Stop'
$source = python scripts/prepare-m02-uniffi-offline.py runtime/m02-uniffi-local-453bd86/archives
if ($LASTEXITCODE) { throw 'source verification' }
$work = Split-Path $source[-1]
$env:CARGO_HOME = "$work\cargo-home"
$env:CARGO_TARGET_DIR = "$work\target"
$env:CARGO_BUILD_JOBS = '1'
$env:CARGO_NET_OFFLINE = 'true'
$env:CARGO_PROFILE_DEV_DEBUG = '0'
$env:CARGO_INCREMENTAL = '0'
New-Item -ItemType Directory $env:CARGO_HOME | Out-Null
Copy-Item -LiteralPath $source[-1] -Destination "$env:CARGO_HOME\config.toml"
Push-Location crypto/platform/uniffi
try {
    cargo +stable build --offline --locked --all-features --jobs 1
    if ($LASTEXITCODE) { throw 'build' }
    $bin = "$work\target\debug"
    & "$bin\zerokey-bindgen.exe" generate --library "$bin\zerokey_sdk_uniffi.dll" --language kotlin --language swift --out-dir "$work\bindings" --no-format
    if ($LASTEXITCODE) { throw 'generation' }
} finally { Pop-Location }
```

Here `+stable` selected 1.94.1. Confirm that selection with `rustc +stable --version` or select the installed pinned toolchain explicitly. Build hashes identify local outputs. No bitwise cross-host guarantee is inferred. No Swift, Android or iOS runtime executed. Previous Kotlin/JVM and C header results remain historical. Linux sanitizer acceptance, independent FFI review and target-specific lifetime, resource and packaging checks remain open.
