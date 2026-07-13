param(
    [string]$RepoRoot = "C:\Users\CHIRAG\Downloads\ZeroKey",
    [string]$TaskUser = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

function Write-Step {
    param([string]$Message)
    Write-Host ""
    Write-Host "==> $Message" -ForegroundColor Cyan
}

function Assert-Admin {
    $currentIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($currentIdentity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw "Run this script in Administrator PowerShell."
    }
}

Assert-Admin

$backendDir = Join-Path $RepoRoot "backend"
$runtimeDir = Join-Path $backendDir "runtime"
$logsDir = Join-Path $runtimeDir "logs"
$storeDir = Join-Path $runtimeDir "org-key-transparency-root-contract"
$backupDirPreferred = Join-Path $runtimeDir "backups\org-root-contract-store"
$backupDirActual = Join-Path $runtimeDir "backups\org-key-transparency-root-contract"
$heartbeatFile = Join-Path $logsDir "org-rotation-worker-heartbeat.json"
$backupReportFile = Join-Path $logsDir "org-root-contract-backup-report.json"

$nodeExe = "C:\Program Files\nodejs\node.exe"
$workerScript = Join-Path $backendDir "scripts\run-org-rotation-worker.js"
$backupScript = Join-Path $backendDir "scripts\backup-org-root-contract-store.js"

Write-Step "Validating paths"
if (-not (Test-Path $backendDir)) { throw "Backend path not found: $backendDir" }
if (-not (Test-Path $nodeExe)) { throw "Node not found: $nodeExe" }
if (-not (Test-Path $workerScript)) { throw "Worker script not found: $workerScript" }
if (-not (Test-Path $backupScript)) { throw "Backup script not found: $backupScript" }

Write-Step "Creating runtime folders"
New-Item -ItemType Directory -Force -Path $logsDir, $storeDir, $backupDirPreferred, $backupDirActual | Out-Null

Write-Step "Setting machine environment variables"
$machineVars = @{
    ORG_REQUIRE_ROOT_CONTRACT_BINDING_FOR_V3_GRANTS = "true"
    ORG_ROTATION_WORKER_ENABLED = "true"
    ORG_ROTATION_WORKER_MODE = "live"
    ORG_ROTATION_WORKER_HEALTH_ENABLED = "true"
    ORG_ROTATION_WORKER_HEALTH_HOST = "127.0.0.1"
    ORG_ROTATION_WORKER_HEALTH_PORT = "9715"
    ORG_ROTATION_WORKER_HEARTBEAT_FILE = $heartbeatFile
    ORG_ROTATION_WORKER_MAX_CONSECUTIVE_FAILURES = "5"
    ORG_ROTATION_WORKER_MAX_TICK_STALENESS_MS = "180000"
    ORG_ROTATION_WORKER_HEALTH_EVALUATION_INTERVAL_MS = "15000"
    ORG_ROTATION_WORKER_UNHEALTHY_ALERT_COOLDOWN_MS = "60000"
    ORG_ROTATION_WORKER_EXIT_ON_UNHEALTHY = "true"
    ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_STORE_DIR = $storeDir
    ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_DIR = $backupDirActual
    ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_RETENTION_DAYS = "30"
    ORG_KEY_TRANSPARENCY_ROOT_CONTRACT_BACKUP_MAX_PER_ORG = "60"
}
foreach ($k in $machineVars.Keys) {
    [Environment]::SetEnvironmentVariable($k, $machineVars[$k], "Machine")
    Set-Item -Path ("Env:{0}" -f $k) -Value $machineVars[$k]
    Write-Host "  set $k"
}

Write-Step "Running prerequisite test checks"
Push-Location $backendDir
try {
    & npm.cmd run test:org:ops-phase
    & npm.cmd run test:org:v3
    & npm.cmd run ops:verify:org-readiness
} finally {
    Pop-Location
}

if (-not $TaskUser) {
    $TaskUser = "{0}\{1}" -f $env:USERDOMAIN, $env:USERNAME
}
Write-Step "Using scheduled-task principal user: $TaskUser"

$principal = New-ScheduledTaskPrincipal -UserId $TaskUser -LogonType S4U -RunLevel Highest

Write-Step "Registering startup worker task"
$workerAction = New-ScheduledTaskAction -Execute $nodeExe -Argument $workerScript -WorkingDirectory $backendDir
$workerTrigger = New-ScheduledTaskTrigger -AtStartup
$workerSettings = New-ScheduledTaskSettingsSet `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -MultipleInstances IgnoreNew `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable
Register-ScheduledTask -TaskName "ZeroKey-Org-Rotation-Worker" -Action $workerAction -Trigger $workerTrigger -Settings $workerSettings -Principal $principal -Force | Out-Null

Write-Step "Registering hourly backup task"
$backupArgs = "$backupScript --json $backupReportFile"
$backupAction = New-ScheduledTaskAction -Execute $nodeExe -Argument $backupArgs -WorkingDirectory $backendDir
$backupTrigger = New-ScheduledTaskTrigger `
    -Once `
    -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Hours 1) `
    -RepetitionDuration (New-TimeSpan -Days 3650)
$backupSettings = New-ScheduledTaskSettingsSet `
    -MultipleInstances IgnoreNew `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable
Register-ScheduledTask -TaskName "ZeroKey-Org-RootContract-Backup-Hourly" -Action $backupAction -Trigger $backupTrigger -Settings $backupSettings -Principal $principal -Force | Out-Null

Write-Step "Running tasks once"
Start-ScheduledTask -TaskName "ZeroKey-Org-Rotation-Worker"
Start-ScheduledTask -TaskName "ZeroKey-Org-RootContract-Backup-Hourly"
Start-Sleep -Seconds 6

Write-Step "Checking worker health endpoint"
try {
    $health = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:9715/healthz" -TimeoutSec 10
    Write-Host "  /healthz status = $($health.StatusCode)"
} catch {
    Write-Warning ("Health probe failed: {0}" -f $_.Exception.Message)
}

Write-Step "Running production readiness check"
Push-Location $backendDir
try {
    & npm.cmd run ops:verify:org-readiness -- --production --health-url http://127.0.0.1:9715/healthz
} finally {
    Pop-Location
}

Write-Step "Scheduled task summary"
Get-ScheduledTask -TaskName "ZeroKey-Org-Rotation-Worker", "ZeroKey-Org-RootContract-Backup-Hourly" |
    Select-Object TaskName, State, Author, TaskPath |
    Format-Table -AutoSize

Write-Step "Done"
Write-Host "Org v3 ops setup completed."
