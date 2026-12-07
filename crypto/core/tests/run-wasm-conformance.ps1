param(
    [string] $Node24,
    [string] $TargetSysroot,
    [string] $OutputDirectory,
    [switch] $Advanced,
    [switch] $Authority,
    [switch] $Hardening,
    [switch] $CrossPlatform,
    [switch] $Wire,
    [switch] $Workflow,
    [switch] $Sdk
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
Push-Location -LiteralPath $repo
try {
    if (!$Node24) {
        $Node24 = (Resolve-Path 'runtime/argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
    }
    & $Node24 scripts/generate-crypto-policy.mjs --check
    if ($LASTEXITCODE) { throw 'Crypto policy generation check failed.' }
    $hostSysroot = rustc --print sysroot
    if ($LASTEXITCODE) { throw 'Could not find the active Rust toolchain.' }
    if (!$TargetSysroot) {
        $installedTarget = Join-Path $hostSysroot 'lib/rustlib/wasm32-unknown-unknown/lib'
        $TargetSysroot = if (Test-Path -LiteralPath $installedTarget) { $hostSysroot } else {
            (Resolve-Path 'runtime/argon2-provider-evaluation/rust-std-1.94.1-wasm32-unknown-unknown/rust-std-wasm32-unknown-unknown').Path
        }
    }
    $linker = Join-Path $hostSysroot 'lib/rustlib/x86_64-pc-windows-msvc/bin/rust-lld.exe'
    $directory = if ($OutputDirectory) { $OutputDirectory } elseif ($Workflow) { 'runtime/shared-rust-core-workflow' } elseif ($Wire) { 'runtime/shared-rust-core-wire' } elseif ($CrossPlatform) { 'runtime/shared-rust-core-cross-platform' } elseif ($Hardening) { 'runtime/shared-rust-core-hardening' } elseif ($Authority) { 'runtime/shared-rust-core-authority' } elseif ($Advanced) { 'runtime/shared-rust-core-advanced' } else { 'runtime/shared-rust-core-contracts' }
    $out = (New-Item -ItemType Directory -Force $directory).FullName
    $library = Join-Path $out 'libzerokey_crypto_core.rlib'
    $artifact = Join-Path $out 'shared-contracts.wasm'
    $wireProbe = @()
    $target = @('--target', 'wasm32-unknown-unknown', '--sysroot', $TargetSysroot, '-C', 'opt-level=s', '-C', 'panic=abort')
    rustc @target --edition 2024 --crate-type rlib --crate-name zerokey_crypto_core --out-dir $out crypto/core/src/lib.rs
    if ($LASTEXITCODE) { throw 'Could not build the core for WASM.' }
    if ($Wire) {
        $wireArtifact = Join-Path $out 'organization-wire.wasm'
        rustc @target --edition 2024 --crate-type cdylib --crate-name organization_wire_conformance -C strip=symbols -C "linker=$linker" `
            -C 'link-arg=-zstack-size=2097152' -C 'link-arg=--max-memory=4194304' `
            --extern "zerokey_crypto_core=$library" -o $wireArtifact crypto/core/tests/fixtures/organization_wire_wasm.rs
        if ($LASTEXITCODE) { throw 'Could not link the Organization wire fixture.' }
        & $Node24 frontend/scripts/verify-rust-organization-wire.mjs $wireArtifact | Tee-Object -FilePath (Join-Path $out 'wire-qualification.json')
        if ($LASTEXITCODE) { throw 'Organization wire compatibility failed.' }
        if (!$CrossPlatform) { return }
        $wireProbe = @($wireArtifact)
    }
    $options = @()
    $profileAdapter = @()
    if ($Advanced -or $Authority -or $Hardening -or $CrossPlatform) {
        $upstream = (Resolve-Path 'runtime/shared-rust-core-contracts/upstream').Path
        $numberArchive = Join-Path $upstream 'ryu-js-1.0.3.crate'
        $pinnedHash = '04d056b875a9d2e6cb9a61d127afee9ac5999b9f87bcb32079d1318e505be714'
        if ((Get-FileHash -LiteralPath $numberArchive).Hash -ne $pinnedHash) { throw 'ryu-js 1.0.3 archive integrity failed.' }
        tar -xf $numberArchive -C $out
        if ($LASTEXITCODE) { throw 'Could not extract the verified formatter source.' }
        rustc @target --edition 2021 --crate-type rlib --crate-name ryu_js --out-dir $out (Join-Path $out 'ryu-js-1.0.3/src/lib.rs')
        if ($LASTEXITCODE) { throw 'Could not build the isolated number formatter.' }
        $options = @('--cfg', 'advanced_conformance', '--extern', "ryu_js=$out/libryu_js.rlib", '-L', "dependency=$out")
        if ($CrossPlatform) { $options += @('--cfg', 'cross_platform_conformance') }
        $profileArtifact = Join-Path $out 'browser-profile.wasm'
        rustc @target --edition 2024 --crate-type cdylib --crate-name browser_profile -C strip=symbols `
            -C 'link-arg=-zstack-size=65536' -C 'link-arg=--max-memory=131072' -C "linker=$linker" `
            --extern "zerokey_crypto_core=$library" -o $profileArtifact crypto/core/adapters/browser_profile_wasm.rs
        if ($LASTEXITCODE) { throw 'Could not build the browser profile adapter.' }
        $profileAdapter = @($profileArtifact, (Get-FileHash -LiteralPath $profileArtifact).Hash.ToLowerInvariant())
    }
    rustc @target --edition 2024 --crate-type cdylib --crate-name shared_contracts_conformance -C strip=symbols -C "linker=$linker" @options `
        --extern "zerokey_crypto_core=$library" -o $artifact crypto/core/tests/fixtures/shared_contracts_wasm.rs
    if ($LASTEXITCODE) { throw 'Could not link the test artifact.' }
    & $Node24 frontend/scripts/verify-shared-rust-contracts.mjs $artifact @profileAdapter @wireProbe | Tee-Object -FilePath (Join-Path $out 'qualification.json')
    if ($LASTEXITCODE) { throw 'Shared contracts qualification failed.' }
    if ($Authority -or $Hardening -or $CrossPlatform) {
        $kitArtifact = Join-Path $out 'recovery-kit-v1-framing.wasm'
        rustc @target --edition 2024 --crate-type cdylib --crate-name recovery_kit_conformance -C strip=symbols -C "linker=$linker" `
            --extern "zerokey_crypto_core=$library" -o $kitArtifact crypto/core/tests/fixtures/recovery_kit_wasm.rs
        if ($LASTEXITCODE) { throw 'Could not link the Recovery Kit probe.' }
        & $Node24 frontend/scripts/verify-rust-recovery-kit-framing.mjs $kitArtifact | Tee-Object -FilePath (Join-Path $out 'recovery-kit-v1-framing.json')
        if ($LASTEXITCODE) { throw 'Recovery Kit V1 generated-policy compatibility failed.' }
    }
    if ($Workflow) {
        $sdkArtifact = Join-Path $out 'browser-readback.wasm'
        rustc @target --edition 2024 --crate-type cdylib --crate-name browser_readback -C strip=symbols `
            -C 'link-arg=-zstack-size=65536' -C 'link-arg=--max-memory=131072' -C "linker=$linker" `
            --extern "zerokey_crypto_core=$library" -o $sdkArtifact crypto/core/adapters/browser_readback_wasm.rs
        if ($LASTEXITCODE) { throw 'Could not link the staged recovery SDK binding.' }
        $sdkDigest = (Get-FileHash -LiteralPath $sdkArtifact).Hash.ToLowerInvariant()
        & $Node24 frontend/scripts/verify-rust-recovery-workflow.mjs $sdkArtifact $sdkDigest | Tee-Object -FilePath (Join-Path $out 'recovery-workflow.json')
        if ($LASTEXITCODE) { throw 'Staged recovery SDK workflow qualification failed.' }
    }
    if ($Sdk) {
        $vaultArtifact = Join-Path $out 'sdk-vault-conformance.wasm'
        rustc @target --edition 2024 --crate-type cdylib --crate-name sdk_vault_conformance -C strip=symbols `
            -C "linker=$linker" --cfg sdk_workflows --extern "zerokey_crypto_core=$library" -o $vaultArtifact `
            crypto/core/tests/fixtures/shared_contracts_wasm.rs
        if ($LASTEXITCODE) { throw 'Could not link the isolated SDK vault fixture.' }
        & $Node24 frontend/scripts/verify-rust-sdk-vault.mjs $vaultArtifact | Tee-Object -FilePath (Join-Path $out 'sdk-vault.json')
        if ($LASTEXITCODE) { throw 'SDK vault workflow qualification failed.' }

        $platformLibrary = Join-Path $out 'libzerokey_sdk_platform.rlib'
        rustc @target --edition 2024 --crate-type rlib --crate-name zerokey_sdk_platform --extern "zerokey_crypto_core=$library" -o $platformLibrary crypto/platform/src/lib.rs
        if ($LASTEXITCODE) { throw 'Could not build the platform ABI for WASM.' }
        $platformArtifact = Join-Path $out 'sdk-readback-consumer.wasm'
        rustc @target --edition 2024 --crate-type cdylib --crate-name sdk_readback_consumer -C strip=symbols `
            -C 'link-arg=-zstack-size=65536' -C 'link-arg=--max-memory=131072' -C "linker=$linker" `
            --extern "zerokey_crypto_core=$library" --extern "zerokey_sdk_platform=$platformLibrary" `
            -L "dependency=$out" -o $platformArtifact crypto/platform/tests/fixtures/readback_wasm.rs
        if ($LASTEXITCODE) { throw 'Could not link the SDK readback consumer fixture.' }
        & $Node24 frontend/scripts/verify-rust-sdk-platform.mjs $platformArtifact | Tee-Object -FilePath (Join-Path $out 'sdk-platform.json')
        if ($LASTEXITCODE) { throw 'SDK readback consumer qualification failed.' }
    }
} finally {
    Pop-Location
}
