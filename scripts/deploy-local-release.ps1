[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Stage', 'Activate', 'Recover')][string]$Operation,
    [Parameter(Mandatory)][string]$Release,
    [string]$PreviousRelease,
    [string]$PreviousReceipt,
    [string]$VerifiedDist,
    [string[]]$CompatibleDists = @()
)

$ErrorActionPreference = 'Stop'
$rootDir = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$runtime = Join-Path $rootDir 'runtime'
$baseline = Join-Path $runtime 'milestone-01-node24'
$node = Join-Path $runtime 'argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe'
$startProof = Join-Path $baseline 'runtime-start-proof.cjs'
$dependencyProof = Join-Path $baseline 'verify-owner-runtime.cjs'
$releaseDir = [IO.Path]::GetFullPath($Release)
if ([IO.Path]::GetDirectoryName($releaseDir) -ne $runtime) { throw 'Use a dedicated release directory directly under runtime.' }
$origin = 'http://localhost:5173'
$ownerListeners = @(@{ Port = 5173; Address = '::1' }, @{ Port = 5000; Address = '127.0.0.1' })

function Get-Hash([string]$File) {
    (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash
}

function Copy-ReleaseTree([string]$Source, [string]$Target, [switch]$Dependencies) {
    $arguments = @('/E', '/XJ', '/XF', '.env', '.env.*', '/R:1', '/W:1', '/MT:8', '/NFL', '/NDL', '/NJH', '/NJS', '/NP')
    if (-not $Dependencies) { $arguments += @('/XD', 'node_modules') }
    & robocopy $Source $Target @arguments | Out-Null
    if ($LASTEXITCODE -gt 7) { throw 'A release tree could not be staged.' }
}

function Write-Receipt([string]$Name, [object]$Value) {
    $target = Join-Path $releaseDir $Name
    $temporary = $target + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
    [IO.File]::WriteAllText($temporary, ($Value | ConvertTo-Json -Depth 8))
    [IO.File]::Move($temporary, $target, $true)
}

if ($Operation -eq 'Stage') {
    if (-not $PreviousRelease -or -not $VerifiedDist -or (Test-Path -LiteralPath $releaseDir)) { throw 'Stage into a new directory using a verified build and the preceding release.' }
    $previous = (Resolve-Path -LiteralPath $PreviousRelease).Path
    if ([IO.Path]::GetDirectoryName($previous) -ne $runtime) { throw 'The rollback release must be inside runtime.' }
    if ($PreviousReceipt) {
        $PreviousReceipt = (Resolve-Path -LiteralPath $PreviousReceipt).Path
        if (-not $PreviousReceipt.StartsWith($previous + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
            throw 'The preceding receipt must belong to the preceding release.'
        }
    }
    $previousDist = Join-Path $previous 'frontend/dist'
    $nextDist = Join-Path $releaseDir 'frontend/dist'
    $rollbackDist = Join-Path $releaseDir 'rollback-dist'
    foreach ($part in 'backend', 'database', 'docs', 'scripts') {
        Copy-ReleaseTree (Join-Path $previous $part) (Join-Path $releaseDir $part)
    }
    Copy-ReleaseTree (Resolve-Path -LiteralPath $VerifiedDist).Path $nextDist
    Copy-ReleaseTree $previousDist $rollbackDist
    Copy-Item -LiteralPath (Join-Path $rootDir 'backend/routes/activity.js') -Destination (Join-Path $releaseDir 'backend/routes/activity.js')
    foreach ($file in 'vite.config.ts', 'publicBuildEnv.ts', 'package.json') {
        Copy-Item -LiteralPath (Join-Path $rootDir "frontend/$file") -Destination (Join-Path $releaseDir "frontend/$file")
    }
    $releaseScripts = Join-Path $releaseDir 'frontend/scripts'
    New-Item -ItemType Directory -Path $releaseScripts | Out-Null
    $assetTool = Join-Path $releaseScripts 'retain-release-assets.cjs'
    Copy-Item -LiteralPath (Join-Path $rootDir 'frontend/scripts/retain-release-assets.cjs') -Destination $assetTool
    Copy-ReleaseTree (Join-Path $baseline 'frontend/node_modules') (Join-Path $releaseDir 'frontend/node_modules') -Dependencies
    Copy-ReleaseTree (Join-Path $previous 'backend/node_modules') (Join-Path $releaseDir 'backend/node_modules') -Dependencies

    $assetArguments = @('--candidate', $nextDist, '--previous', $previousDist)
    foreach ($dist in $CompatibleDists) { $assetArguments += @('--previous', (Resolve-Path -LiteralPath $dist).Path) }
    & $node $assetTool @assetArguments
    if ($LASTEXITCODE -ne 0) { throw 'Compatible asset retention failed.' }
    & $node $assetTool --candidate $rollbackDist --previous $nextDist
    if ($LASTEXITCODE -ne 0) { throw 'Rollback asset retention failed.' }
    foreach ($dist in @($nextDist, $rollbackDist)) {
        & $node (Join-Path $rootDir 'scripts/secret-guard.cjs') bundle $dist
        if ($LASTEXITCODE -ne 0) { throw 'Release bundle inspection failed.' }
    }
    $manifest = [ordered]@{}
    foreach ($tree in 'frontend/dist', 'rollback-dist') {
        Get-ChildItem -LiteralPath (Join-Path $releaseDir $tree) -Recurse -File | ForEach-Object {
            $manifest[[IO.Path]::GetRelativePath($releaseDir, $_.FullName)] = Get-Hash $_.FullName
        }
    }
    foreach ($file in 'backend/server.js', 'backend/routes/activity.js', 'backend/routes/auth.js', 'frontend/vite.config.ts', 'frontend/scripts/retain-release-assets.cjs') {
        $manifest[$file] = Get-Hash (Join-Path $releaseDir $file)
    }
    Write-Receipt 'staged.json' @{ previous = $previous; previousReceipt = $PreviousReceipt; files = $manifest }
    Write-Output 'Staged the complete candidate and rollback frontend trees.'
    exit 0
}

$stage = Get-Content -LiteralPath (Join-Path $releaseDir 'staged.json') -Raw | ConvertFrom-Json -AsHashtable
$previous = $stage.previous
foreach ($file in $stage.files.Keys) {
    if ((Get-Hash (Join-Path $releaseDir $file)) -ne $stage.files[$file]) { throw 'The staged release differs from its manifest.' }
}
if ((Get-Hash $node) -ne '1A86B01B32F129527AAF4226C334A8F75A0D318FD021C9F05112F3B8BAC08C25') { throw 'The attested Node runtime changed.' }
$env:ZEROKEY_ROLLOUT_CONFIG = Join-Path $rootDir 'backend/.env'
$env:ZEROKEY_ARGON2_PROVIDER = 'native'
$env:HOST = '127.0.0.1'
$env:PORT = '5000'
$env:ORG_INTEGRATION_QUEUE_WORKER_ENABLED = 'false'
$env:ORG_ROTATION_WORKER_ENABLED = 'false'
$env:ORG_ROTATION_IN_PROCESS_WORKER_ENABLED = 'false'

function Get-LocalListener($Binding, [string[]]$KnownDirectories) {
    $listeners = @(Get-NetTCPConnection -LocalPort $Binding.Port -State Listen -ErrorAction SilentlyContinue)
    if ($listeners.Count -eq 0) { return }
    if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne $Binding.Address) { throw 'Unexpected listener scope.' }
    $process = Get-Process -Id $listeners[0].OwningProcess
    $details = Get-CimInstance Win32_Process -Filter "ProcessId = $($process.Id)"
    $application = if ($Binding.Port -eq 5173) { 'preview' } else { 'server.js' }
    $owned = $false
    foreach ($directory in $KnownDirectories) {
        if ($details.CommandLine -and $details.CommandLine.IndexOf($directory + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -ge 0) { $owned = $true }
    }
    if (-not $owned -and $Binding.Port -eq 5000 -and $previous -in $KnownDirectories -and $stage.previousReceipt -and
        $details.CommandLine -match '\sserver\.js$' -and $details.CommandLine.Contains($startProof)) {
        $receipt = Get-Content -LiteralPath $stage.previousReceipt -Raw | ConvertFrom-Json
        $receiptTime = (Get-Item -LiteralPath $stage.previousReceipt).LastWriteTimeUtc
        $elapsed = ($receiptTime - $process.StartTime.ToUniversalTime()).TotalMinutes
        $owned = $process.Id -eq $receipt.backendPid -and $elapsed -ge 0 -and $elapsed -lt 5
    }
    if ($process.Path -ne $node -or -not $owned -or $details.CommandLine -notmatch [regex]::Escape($application)) { throw 'An unfamiliar process owns the ZeroKey port.' }
    $process
}

function Stop-Release([string[]]$KnownDirectories) {
    $processes = @($ownerListeners | ForEach-Object { Get-LocalListener $_ $KnownDirectories })
    foreach ($process in $processes) {
        Stop-Process -InputObject $process
        $process | Wait-Process -Timeout 10 -ErrorAction Stop
    }
}

function Start-Release([string]$Label, [string]$Backend, [string]$Dist) {
    $frontend = Join-Path $releaseDir 'frontend'
    $vite = Join-Path $frontend 'node_modules/vite/bin/vite.js'
    $backendArgs = @('--require', ('"' + $startProof + '"'), ('"' + (Join-Path $Backend 'server.js') + '"'))
    $frontendArgs = @(('"' + $vite + '"'), 'preview', '--outDir', ('"' + $Dist + '"'), '--configLoader', 'native', '--host', 'localhost', '--port', '5173', '--strictPort')
    $api = $ui = $null
    try {
        $api = Start-Process -FilePath $node -ArgumentList $backendArgs -WorkingDirectory $Backend -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $releaseDir "$Label-api.out.log") -RedirectStandardError (Join-Path $releaseDir "$Label-api.err.log")
        $ui = Start-Process -FilePath $node -ArgumentList $frontendArgs -WorkingDirectory $frontend -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $releaseDir "$Label-ui.out.log") -RedirectStandardError (Join-Path $releaseDir "$Label-ui.err.log")
        $ready = $false
        for ($attempt = 0; $attempt -lt 25; $attempt++) {
            if ($api.HasExited -or $ui.HasExited) { throw 'A staged service exited during startup.' }
            try {
                $health = Invoke-WebRequest 'http://127.0.0.1:5000/' -TimeoutSec 3
                $uiResponse = Invoke-WebRequest "$origin/login" -TimeoutSec 3
                if ($health.StatusCode -eq 200 -and $uiResponse.StatusCode -eq 200) { $ready = $true; break }
            } catch { Start-Sleep -Seconds 1 }
        }
        if (-not $ready) { throw 'The staged pair did not become ready.' }
        if ((Get-LocalListener $ownerListeners[0] @($releaseDir)).Id -ne $ui.Id -or
            (Get-LocalListener $ownerListeners[1] @($releaseDir, $previous)).Id -ne $api.Id) { throw 'The ready listeners do not match the launched processes.' }
        $runtimeProof = Get-Content -LiteralPath (Join-Path $releaseDir "$Label-api.out.log") -TotalCount 1 | ConvertFrom-Json
        if ($runtimeProof.node -ne 'v24.23.0' -or $runtimeProof.provider -ne 'native' -or -not $runtimeProof.argon2SelfTest -or
            -not $runtimeProof.organizationWorkersPaused) { throw 'Native runtime attestation failed.' }
        $connections = @(& $node $dependencyProof --closure-connections)
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL or Redis dependency verification failed.' }
        & $node (Join-Path $rootDir 'scripts/verify-local-release.mjs') $origin $Dist
        if ($LASTEXITCODE -ne 0) { throw 'The running frontend or route protection did not match the release.' }
        Write-Receipt 'active.json' @{ label = $Label; activatedAtUtc = [DateTime]::UtcNow.ToString('o'); frontendPid = $ui.Id;
            backendPid = $api.Id; shellSha256 = Get-Hash (Join-Path $Dist 'index.html'); auditSha256 = Get-Hash (Join-Path $Backend 'routes/activity.js');
            backend = $runtimeProof; dependencies = @($connections | ForEach-Object { $_ | ConvertFrom-Json }) }
    } catch {
        @($ui, $api) | Where-Object { $_ -and -not $_.HasExited } | Stop-Process -ErrorAction SilentlyContinue
        throw
    }
}

$fileLock = [IO.File]::Open((Join-Path $runtime 'local-release.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
try {
    $operationFile = Join-Path $releaseDir 'operation.json'
    if ($Operation -eq 'Activate') {
        $knownPrior = @($previous)
        if (Test-Path -LiteralPath $operationFile) {
            $journal = Get-Content -LiteralPath $operationFile -Raw | ConvertFrom-Json
            if ($journal.state -ne 'rolled-back') { throw 'This release already has a cutover journal. Use Recover to restore it.' }
            $knownPrior += $releaseDir
        }
        foreach ($binding in $ownerListeners) {
            if (-not (Get-LocalListener $binding $knownPrior)) { throw 'The approved prior pair is not running.' }
        }
        foreach ($backend in @((Join-Path $releaseDir 'backend'), (Join-Path $previous 'backend'))) {
            Push-Location -LiteralPath $backend
            try { & $node --require $startProof -e '0'; if ($LASTEXITCODE -ne 0) { throw 'Candidate or rollback runtime preflight failed.' } }
            finally { Pop-Location }
        }
        $previewProof = @(& $node (Join-Path $rootDir 'scripts/verify-local-release.mjs') --staged $releaseDir)
        if ($LASTEXITCODE -ne 0) { throw 'The candidate and rollback previews must both pass before cutover.' }
        Write-Receipt 'preview.json' @($previewProof | ForEach-Object { $_ | ConvertFrom-Json })
        & $node $dependencyProof --preflight
        if ($LASTEXITCODE -ne 0) { throw 'Dependency preflight could not confirm a safe cutover window.' }
        Write-Receipt 'operation.json' @{ state = 'switching'; timeUtc = [DateTime]::UtcNow.ToString('o') }
        try {
            Stop-Release $knownPrior
            Start-Release 'candidate' (Join-Path $releaseDir 'backend') (Join-Path $releaseDir 'frontend/dist')
            Write-Receipt 'operation.json' @{ state = 'active'; timeUtc = [DateTime]::UtcNow.ToString('o') }
        } catch {
            Stop-Release @($releaseDir, $previous)
            Start-Release 'rollback' (Join-Path $previous 'backend') (Join-Path $releaseDir 'rollback-dist')
            Write-Receipt 'operation.json' @{ state = 'rolled-back'; timeUtc = [DateTime]::UtcNow.ToString('o') }
            throw
        }
    } else {
        if (-not (Test-Path -LiteralPath $operationFile)) { throw 'No cutover journal exists for this release.' }
        Stop-Release @($releaseDir, $previous)
        Start-Release 'rollback' (Join-Path $previous 'backend') (Join-Path $releaseDir 'rollback-dist')
        Write-Receipt 'operation.json' @{ state = 'rolled-back'; timeUtc = [DateTime]::UtcNow.ToString('o') }
    }
} finally { $fileLock.Dispose() }
