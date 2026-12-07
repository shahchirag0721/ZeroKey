param(
    [Parameter(Mandatory)] [string] $Profile,
    [Parameter(Mandatory)] [ValidateSet('msedge.exe','chrome.exe','chromium.exe')] [string] $ExecutableName
)

$ErrorActionPreference = 'Stop'
$resolved = (Resolve-Path -LiteralPath $Profile).Path
$prefix = '^' + [regex]::Escape((Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../runtime')).Path + [IO.Path]::DirectorySeparatorChar)
if ($resolved -notmatch $prefix) { throw 'Chromium fixture profile must be under runtime.' }
$argument = '(?:^|\s)(?:"--user-data-dir=' + [regex]::Escape($resolved) + '"|--user-data-dir="' + [regex]::Escape($resolved) + '"|--user-data-dir=' + [regex]::Escape($resolved) + ')(?:\s|$)'
$owned = @(Get-CimInstance -Query "SELECT ProcessId,CommandLine FROM Win32_Process WHERE Name='$ExecutableName'" |
    Where-Object { $_.CommandLine -match $argument })
$stopped = 0
foreach ($process in $owned) {
    $fresh = Get-CimInstance -Query "SELECT Name,CommandLine FROM Win32_Process WHERE ProcessId=$($process.ProcessId)"
    if ($fresh.Name -eq $ExecutableName -and $fresh.CommandLine -match $argument) {
        if (Get-Process -Id $process.ProcessId -ErrorAction SilentlyContinue) {
            Stop-Process -Id $process.ProcessId -ErrorAction Stop
            $stopped++
        }
    }
}
@{ profileSweep = $true; stopped = $stopped } | ConvertTo-Json -Compress
