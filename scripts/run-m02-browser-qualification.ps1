param(
    [Parameter(Mandatory)]
    [ValidateSet('website-rust', 'website-esm', 'noble-candidate', 'noble-rollback', 'patched-candidate', 'second-patched-candidate')]
    [string] $Track,

    [string] $Node24 = 'runtime/argon2-provider-evaluation/node_modules/node-win-x64/bin/node.exe',
    [string] $PostgresBin = 'C:/Program Files/PostgreSQL/16/bin',
    [string] $Chromium = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$nodePath = if ([IO.Path]::IsPathRooted($Node24)) { $Node24 } else { Join-Path $repo $Node24 }
$node = (Resolve-Path -LiteralPath $nodePath).Path
$pg = (Resolve-Path -LiteralPath $PostgresBin).Path
$minimumMiB = [int][Math]::Ceiling(2.1 * 1024)
$record = @{
    track = $Track
    node = (& $node --version)
    hostOS = [Environment]::OSVersion.VersionString
    startedAt = [DateTimeOffset]::UtcNow.ToString('o')
    minimumMiB = $minimumMiB
    availableMiB = [int](& $node -p 'Math.floor(require("node:os").freemem()/1048576)')
    status = 'blocked-before-launch'
}
$run = (New-Item -ItemType Directory -Path (Join-Path $repo ('runtime/m02-' + $Track + '-' + [guid]::NewGuid().ToString('N')))).FullName
$report = Join-Path $run 'qualification.json'
$fixture = Join-Path $run 'fixture'
$record.fixtureDirectory = $fixture

$mode = @()
$worktree = $repo
$selection = $null
$verifyRestore = $Track -in @('patched-candidate', 'second-patched-candidate')
switch ($Track) {
    'website-rust' { $selection = 'rust' }
    'website-esm' { $selection = 'esm'; $mode = @('--release-rollback') }
    'noble-candidate' {
        $worktree = Join-Path $repo 'runtime/milestone-02-noble24-qualification'
        $stage = 'runtime/noble24-staged-release'
        $expected = '712b78ccff52e29b6b93604cbc93c26c2a7d80acc05eab7fe9268d6c647383a9'
    }
    'noble-rollback' {
        $stage = 'runtime/milestone-02-technical-ready-package-343e78fd6bc6402c8d478ddb3c67bd54'
        $expected = '7b6fc27f3f59facf3aea69d082ba864b7da5f1532a1e5814201ee29e06f5a911'
    }
    'patched-candidate' {
        $selection = 'rust'
        $stage = 'runtime/m02-deep-patched-6dec'
        $expected = 'b720a3a2bbccddfd0e82ae9851095296e34c1ecdeaede94b466426ff708a513f'
    }
    'second-patched-candidate' {
        $selection = 'rust'
        $stage = 'runtime/m02-deep-completion/npm-isolated/runtime/second-patched-website-6dec'
        $expected = 'a212e1a1b4acb8253031487ff4323f94b45aba090d795cad9b446046b3d8de03'
    }
}
if ($Track.StartsWith('website-')) {
    $stage = 'runtime/m02-website-readback-pair-5dec'
    $expected = '3a736ae0db99684aad6716e9a71b48d51e3180d5262e846ea79e9c2fe1f552d4'
}
$record.expectedInventorySha256 = $expected

if ($record.availableMiB -lt $minimumMiB) {
    $record | ConvertTo-Json | Set-Content -LiteralPath $report -Encoding utf8
    Write-Output "Combined qualification blocked at $($record.availableMiB) MiB free. Receipt $report"
    exit 2
}

$settings = @{
    ZEROKEY_ARGON2_PROVIDER = 'native'
    ZEROKEY_FIXTURE_BROWSER_WASM = 'true'
    ZEROKEY_FIXTURE_VAULT_RESTORE = if ($verifyRestore) { 'true' } else { $null }
    ZEROKEY_EXPECT_WEBSITE_READBACK = $selection
    ZEROKEY_NOBLE24_LIFECYCLE = if ($Track -eq 'noble-candidate') { 'true' } else { $null }
    ZEROKEY_TEST_CHROMIUM = (Resolve-Path -LiteralPath $Chromium).Path
}
$previous = @{}
Push-Location -LiteralPath $worktree
try {
    foreach ($key in $settings.Keys) {
        $previous[$key] = [Environment]::GetEnvironmentVariable($key)
        [Environment]::SetEnvironmentVariable($key, $settings[$key])
    }
    $record.status = 'failed'
    $inventory = Join-Path $stage 'crypto-release-inventory.json'
    $record.inventorySha256 = (Get-FileHash -LiteralPath $inventory -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($record.inventorySha256 -ne $expected) { throw 'The package inventory differs from the approved track.' }
    $entry = if ($selection -eq 'esm') { 'rollback-dist/index.html' } else { 'frontend/dist/index.html' }
    $record.entrySha256 = (Get-FileHash -LiteralPath (Join-Path $stage $entry)).Hash.ToLowerInvariant()
    $record.fixtureSha256 = (Get-FileHash -LiteralPath 'backend/tests/postgresql-browser-lifecycle.mjs').Hash.ToLowerInvariant()
    $browser = Get-Item -LiteralPath $settings.ZEROKEY_TEST_CHROMIUM
    $record.browser = $browser.Name
    $record.browserVersion = $browser.VersionInfo.ProductVersion
    $record.availableMiB = [int](& $node -p 'Math.floor(require("node:os").freemem()/1048576)')
    if ($record.availableMiB -lt $minimumMiB) { $record.status = 'blocked-before-launch'; exit 2 }
    & $node backend/tests/secret-rotation-postgresql-check.js --pg-bin $pg --schema-dir database/postgresql --scratch $fixture --release-stage $stage --browser-lifecycle @mode
    $fixtureExit = $LASTEXITCODE
    if ($fixtureExit -ne 0) {
        if ($fixtureExit -eq 2 -or (Test-Path -LiteralPath (Join-Path $fixture 'browser-runtime-admission.json')) -or
            (Test-Path -LiteralPath (Join-Path $fixture 'noble24-lifecycle-admission.json'))) {
            $record.status = 'blocked-by-memory'
            exit 2
        }
        throw 'Browser lifecycle fixture did not pass.'
    }
    $lifecyclePath = Join-Path $fixture 'browser-lifecycle-result.json'
    $lifecycle = Get-Content -LiteralPath $lifecyclePath -Raw | ConvertFrom-Json
    if (!$lifecycle.passed -or $lifecycle.releaseInventorySha256 -ne $expected) {
        throw 'Lifecycle receipt does not match the requested release inventory.'
    }
    if ($Track -ne 'noble-candidate' -and $lifecycle.entrySha256 -ne $record.entrySha256) {
        throw 'Lifecycle receipt does not match the selected frontend.'
    }
    if ($selection -and (!$lifecycle.documentWasmBlocked -or $lifecycle.websiteReadback -ne $selection)) {
        throw 'Lifecycle receipt does not match the requested website verifier and document policy.'
    }
    if ($verifyRestore -and (!$lifecycle.vaultRestore.decryptedAfterFreshMfa -or
        ($lifecycle.vaultRestore.envelopeVersions -join ',') -ne '2,1')) {
        throw 'Lifecycle receipt is missing current and historical client restore verification.'
    }
    $record.lifecycleReceiptSha256 = (Get-FileHash -LiteralPath $lifecyclePath).Hash.ToLowerInvariant()
    $record.status = 'passed'
} finally {
    foreach ($key in $previous.Keys) { [Environment]::SetEnvironmentVariable($key, $previous[$key]) }
    Pop-Location
    $record.completedAt = [DateTimeOffset]::UtcNow.ToString('o')
    $record | ConvertTo-Json | Set-Content -LiteralPath $report -Encoding utf8
    Write-Output "Combined qualification $($record.status). Receipt $report"
}
