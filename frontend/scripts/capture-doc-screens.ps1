param(
  [string]$DevHost = "127.0.0.1",
  [int]$Port = 5173
)

$ErrorActionPreference = "Stop"

function Resolve-BrowserPath {
  $candidates = @(
    "C:\Program Files\Google\Chrome\Application\chrome.exe",
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"
  )

  foreach ($path in $candidates) {
    if (Test-Path $path) {
      return $path
    }
  }

  throw "No supported browser found for headless screenshot capture."
}

function Wait-ForServer {
  param(
    [string]$Url,
    [int]$MaxAttempts = 50
  )

  for ($i = 0; $i -lt $MaxAttempts; $i++) {
    try {
      $null = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
      return
    } catch {
      Start-Sleep -Milliseconds 700
    }
  }

  throw "Dev server did not become ready in time."
}

$browser = Resolve-BrowserPath
$baseUrl = "http://$DevHost`:$Port"
$outputDir = Join-Path $PSScriptRoot "..\public\docs-screens"
$outputDir = (Resolve-Path (New-Item -ItemType Directory -Force -Path $outputDir)).Path
$profileDir = Join-Path $env:TEMP "zerokey-docs-capture-profile"
if (Test-Path $profileDir) {
  Remove-Item -Path $profileDir -Recurse -Force -ErrorAction SilentlyContinue
}
New-Item -ItemType Directory -Force -Path $profileDir | Out-Null

$devOut = Join-Path $PSScriptRoot "capture-doc-screens.dev.log"
$devErr = Join-Path $PSScriptRoot "capture-doc-screens.dev.err.log"

Write-Host "Starting Vite dev server for screenshot capture..."
$dev = Start-Process -FilePath "npm.cmd" `
  -ArgumentList "run","dev","--","--host",$DevHost,"--port",$Port `
  -WorkingDirectory (Resolve-Path (Join-Path $PSScriptRoot "..")) `
  -RedirectStandardOutput $devOut `
  -RedirectStandardError $devErr `
  -PassThru

try {
  Wait-ForServer -Url $baseUrl
  Write-Host "Server ready. Capturing screenshots..."

  $targets = @(
    @{ file = "landing.png"; url = "$baseUrl/"; budget = 8000 },
    @{ file = "login.png"; url = "$baseUrl/login"; budget = 8000 },
    @{ file = "signup.png"; url = "$baseUrl/signup"; budget = 9000 },
    @{ file = "pricing-auth.png"; url = "$baseUrl/pricing/auth"; budget = 9000 },
    @{ file = "pricing-checkout.png"; url = "$baseUrl/pricing/checkout?plan=premium&billing=yearly&docsPreview=1"; budget = 11000 },
    @{ file = "dashboard-overview.png"; url = "$baseUrl/dashboard?docsPreview=1"; budget = 11000 },
    @{ file = "dashboard-vault.png"; url = "$baseUrl/dashboard/vault?docsPreview=1"; budget = 12000 },
    @{ file = "dashboard-generator.png"; url = "$baseUrl/dashboard/generator?docsPreview=1"; budget = 11000 },
    @{ file = "dashboard-passkeys.png"; url = "$baseUrl/dashboard/passkeys?docsPreview=1"; budget = 11000 },
    @{ file = "dashboard-security.png"; url = "$baseUrl/dashboard/security?docsPreview=1"; budget = 12000 },
    @{ file = "dashboard-breach.png"; url = "$baseUrl/dashboard/breach-monitor?docsPreview=1"; budget = 12000 },
    @{ file = "dashboard-ai-advisor.png"; url = "$baseUrl/dashboard/ai-advisor?docsPreview=1"; budget = 12000 },
    @{ file = "dashboard-history.png"; url = "$baseUrl/dashboard/password-history?docsPreview=1"; budget = 11000 },
    @{ file = "dashboard-travel-mode.png"; url = "$baseUrl/dashboard/travel-mode?docsPreview=1"; budget = 11000 },
    @{ file = "dashboard-sharing.png"; url = "$baseUrl/dashboard/secret-sharing?docsPreview=1"; budget = 12000 },
    @{ file = "dashboard-emergency.png"; url = "$baseUrl/dashboard/emergency-access?docsPreview=1"; budget = 12000 },
    @{ file = "dashboard-import-export.png"; url = "$baseUrl/dashboard/import-export?docsPreview=1"; budget = 12000 },
    @{ file = "dashboard-devices.png"; url = "$baseUrl/dashboard/devices?docsPreview=1"; budget = 11000 },
    @{ file = "dashboard-activity.png"; url = "$baseUrl/dashboard/activity?docsPreview=1"; budget = 11000 },
    @{ file = "dashboard-settings.png"; url = "$baseUrl/dashboard/settings?docsPreview=1"; budget = 12000 }
  )

  foreach ($target in $targets) {
    $outPath = Join-Path $outputDir $target.file
    Write-Host "Capturing $($target.file)"
    & $browser `
      --headless=new `
      --disable-gpu `
      --disable-crash-reporter `
      --disable-features=Crashpad `
      --no-first-run `
      --no-default-browser-check `
      --user-data-dir=$profileDir `
      --hide-scrollbars `
      --window-size=1920,1080 `
      --virtual-time-budget=$($target.budget) `
      "--screenshot=$outPath" `
      "$($target.url)" | Out-Null
  }

  Write-Host "Done. Screenshots saved in $outputDir"
} finally {
  if ($dev -and !$dev.HasExited) {
    Stop-Process -Id $dev.Id -Force
  }
  if (Test-Path $profileDir) {
    Remove-Item -Path $profileDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
