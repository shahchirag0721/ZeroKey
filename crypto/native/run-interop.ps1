param(
    [string] $Node24,
    [string] $OutputDirectory = 'runtime/shared-rust-core-native-workflows',
    [switch] $ReuseSyntheticFixture
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Push-Location -LiteralPath $repo
try {
    if (!$Node24) {
        $Node24 = (Resolve-Path 'runtime/argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe').Path
    }
    $out = (New-Item -ItemType Directory -Force -Path $OutputDirectory).FullName
    $fixture = Join-Path $out 'synthetic-interop.json'
    $result = Join-Path $out 'native-sealed-witness.json'
    $example = (Resolve-Path (Join-Path $out 'target/release/examples/personal_vault_interop.exe')).Path

    function Get-AvailableMemory {
        $available = [int](& $Node24 -p 'Math.floor(require("node:os").freemem()/1048576)')
        if ($LASTEXITCODE) { throw 'Could not sample available memory' }
        return $available
    }

    if (!$ReuseSyntheticFixture) {
        & $Node24 frontend/scripts/verify-native-sdk-interop.mjs write $fixture $result |
            Tee-Object -FilePath (Join-Path $out 'fixture-source.txt')
        if ($LASTEXITCODE) { throw 'Application fixture generation failed' }
    }

    $stdout = Join-Path $out 'native-interop.json'
    $stderr = Join-Path $out 'native-interop.stderr'
    $available = Get-AvailableMemory
    $process = Start-Process -FilePath $example -ArgumentList @("`"$fixture`"", "`"$result`"") `
        -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr
    try {
        $null = $process.Handle
        $peak = 0L
        while (!$process.HasExited) {
            $peak = [math]::Max($peak, $process.PeakWorkingSet64)
            Start-Sleep -Milliseconds 20
            $process.Refresh()
        }
        $process.WaitForExit()
        if ($process.ExitCode -ne 0) {
            Get-Content -LiteralPath $stderr
            throw "Windows native interop returned $($process.ExitCode)"
        }
        Get-Content -LiteralPath $stdout
        [pscustomobject]@{
            PreflightAvailableMiB = $available
            CpuMs = $process.TotalProcessorTime.TotalMilliseconds
            PeakObservedWorkingSetBytes = $peak
            WallMs = ($process.ExitTime - $process.StartTime).TotalMilliseconds
        } | ConvertTo-Json | Tee-Object -FilePath (Join-Path $out 'native-process.json')
    } finally {
        $process.Dispose()
    }

    & $Node24 frontend/scripts/verify-native-sdk-interop.mjs verify $fixture $result |
        Tee-Object -FilePath (Join-Path $out 'application-interop.txt')
    if ($LASTEXITCODE) { throw 'Application witness verification failed' }
} finally {
    Pop-Location
}
