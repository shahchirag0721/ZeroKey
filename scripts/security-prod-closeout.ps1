param(
    [string[]]$Domains = @("app.zerokey.com"),
    [string[]]$Urls = @(),
    [switch]$SkipDns,
    [string]$WebhookUrl = "",
    [string]$WebhookSecret = "",
    [string]$WebhookKeyId = "",
    [int]$AlertTimeoutMs = 3000,
    [switch]$SmokeCheck,
    [string]$ArtifactsDir = "docs/security/closeout-artifacts",
    [switch]$SkipEvidence
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot

function Write-Section($text) {
    Write-Output ""
    Write-Output "=== $text ==="
}

function Normalize-HttpsUrl([string]$value) {
    $candidate = [string]$value
    if ([string]::IsNullOrWhiteSpace($candidate)) {
        return $null
    }
    $candidate = $candidate.Trim()
    if (-not ($candidate.StartsWith("http://") -or $candidate.StartsWith("https://"))) {
        $candidate = "https://$candidate"
    }
    try {
        $uri = [System.Uri]$candidate
    } catch {
        return $null
    }
    if ($uri.Scheme -ne "https") {
        return $null
    }
    return $uri.AbsoluteUri.TrimEnd("/")
}

function Add-UniqueTarget($targets, [string]$value) {
    if ([string]::IsNullOrWhiteSpace($value)) {
        return
    }
    if (-not $targets.Contains($value)) {
        [void]$targets.Add($value)
    }
}

function Expand-InputValues([string[]]$values) {
    $expanded = New-Object System.Collections.Generic.List[string]
    foreach ($value in $values) {
        $raw = [string]$value
        if ([string]::IsNullOrWhiteSpace($raw)) {
            continue
        }
        $parts = $raw.Split(",")
        foreach ($part in $parts) {
            $trimmed = [string]$part
            if ([string]::IsNullOrWhiteSpace($trimmed)) {
                continue
            }
            [void]$expanded.Add($trimmed.Trim())
        }
    }
    return @($expanded.ToArray())
}

function Resolve-LiveTargets([string[]]$domains, [string[]]$urls, [switch]$skipDns, [ref]$failures) {
    $targets = New-Object System.Collections.Generic.List[string]
    $normalizedUrls = Expand-InputValues -values $urls
    $normalizedDomains = Expand-InputValues -values $domains

    foreach ($url in $normalizedUrls) {
        $normalized = Normalize-HttpsUrl -value $url
        if ($null -eq $normalized) {
            Write-Host ("URL FAIL (must be https): {0}" -f $url)
            if ($null -ne $failures.Value) {
                [void]$failures.Value.Add(("URL FAIL (must be https): {0}" -f $url))
            }
            continue
        }
        Write-Host ("URL OK: {0}" -f $normalized)
        Add-UniqueTarget -targets $targets -value $normalized
    }

    foreach ($domain in $normalizedDomains) {
        $name = [string]$domain
        if ([string]::IsNullOrWhiteSpace($name)) {
            continue
        }
        $normalized = Normalize-HttpsUrl -value $name
        if ($skipDns) {
            if ($null -eq $normalized) {
                Write-Host ("DOMAIN FAIL (must resolve to https URL): {0}" -f $name)
                if ($null -ne $failures.Value) {
                    [void]$failures.Value.Add(("DOMAIN FAIL (must resolve to https URL): {0}" -f $name))
                }
                continue
            }
            Write-Host ("DNS SKIPPED: {0} -> {1}" -f $name, $normalized)
            Add-UniqueTarget -targets $targets -value $normalized
            continue
        }
        try {
            $records = Resolve-DnsName -Name $name -Type A -ErrorAction Stop
            $ips = $records | Select-Object -ExpandProperty IPAddress
            Write-Host ("DNS OK: {0} -> {1}" -f $name, ($ips -join ", "))
            if ($null -ne $normalized) {
                Add-UniqueTarget -targets $targets -value $normalized
            }
        } catch {
            Write-Host ("DNS FAIL: {0}" -f $name)
            if ($null -ne $failures.Value) {
                [void]$failures.Value.Add(("DNS FAIL: {0}" -f $name))
            }
        }
    }

    return @($targets.ToArray())
}

function Run-Command([string]$workdir, [string]$command) {
    Push-Location $workdir
    try {
        Write-Output ("RUN: " + $command)
        Invoke-Expression $command
        if ($LASTEXITCODE -ne 0) {
            throw ("Command failed with exit code " + $LASTEXITCODE)
        }
    } finally {
        Pop-Location
    }
}

$hasFailure = $false
$stepResults = @()
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$artifactRoot = Join-Path $repoRoot $ArtifactsDir
$liveHeadersJson = Join-Path $artifactRoot ("live-headers-{0}.json" -f $timestamp)
$alertEnvJson = Join-Path $artifactRoot ("security-alert-env-{0}.json" -f $timestamp)
$evidenceFile = Join-Path $artifactRoot ("prod-closeout-evidence-{0}.md" -f $timestamp)

function Add-StepResult([string]$name, [bool]$ok, [string]$detail) {
    $status = if ($ok) { "PASS" } else { "FAIL" }
    $script:stepResults += [pscustomobject]@{
        Name = $name
        Status = $status
        Detail = $detail
    }
}

function Write-EvidenceFile {
    if ($SkipEvidence) {
        return
    }

    New-Item -ItemType Directory -Path $artifactRoot -Force | Out-Null

    $lines = @()
    $lines += "# ZeroKey Production Close-Out Evidence"
    $lines += ""
    $lines += ("- GeneratedAt: {0}" -f (Get-Date -Format "yyyy-MM-ddTHH:mm:ssK"))
    $lines += ("- RepoRoot: {0}" -f $repoRoot)
    $lines += ("- Domains: {0}" -f (($effectiveDomainsExpanded | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }) -join ", "))
    $lines += ("- Urls: {0}" -f (($effectiveUrlsExpanded | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }) -join ", "))
    $lines += ("- ResolvedTargets: {0}" -f ($resolvedTargets -join ", "))
    $lines += ("- SmokeCheck: {0}" -f ([bool]$SmokeCheck))
    $lines += ""
    $lines += "## Step Results"
    $lines += ""
    $lines += "| Step | Status | Detail |"
    $lines += "| --- | --- | --- |"
    foreach ($step in $stepResults) {
        $safeDetail = [string]$step.Detail
        if ([string]::IsNullOrWhiteSpace($safeDetail)) {
            $safeDetail = "-"
        }
        $safeDetail = $safeDetail.Replace("|", "/")
        $lines += ("| {0} | {1} | {2} |" -f $step.Name, $step.Status, $safeDetail)
    }

    $lines += ""
    $lines += "## Artifacts"
    $lines += ""
    if (Test-Path $liveHeadersJson) {
        $lines += ("- Live headers JSON: {0}" -f $liveHeadersJson)
    } else {
        $lines += "- Live headers JSON: not generated"
    }
    if (Test-Path $alertEnvJson) {
        $lines += ("- Security alert env JSON: {0}" -f $alertEnvJson)
    } else {
        $lines += "- Security alert env JSON: not generated"
    }
    $lines += ""
    $lines += ("## Final Status: {0}" -f ($(if ($hasFailure) { "BLOCKED" } else { "PASS" })))

    Set-Content -Path $evidenceFile -Value $lines -Encoding UTF8
    Write-Output ("EVIDENCE_FILE={0}" -f $evidenceFile)
}

Write-Section "DNS Precheck"
$effectiveDomains = $Domains
if (($Urls.Count -gt 0) -and (-not $PSBoundParameters.ContainsKey("Domains"))) {
    $effectiveDomains = @()
}
$effectiveDomainsExpanded = Expand-InputValues -values $effectiveDomains
$effectiveUrlsExpanded = Expand-InputValues -values $Urls
$resolutionFailures = New-Object System.Collections.Generic.List[string]
$resolvedTargets = Resolve-LiveTargets -domains $effectiveDomainsExpanded -urls $effectiveUrlsExpanded -skipDns:$SkipDns -failures ([ref]$resolutionFailures)
if ($resolvedTargets.Count -eq 0) {
    Write-Output "No valid live targets found. Skipping live header check."
    $hasFailure = $true
    Add-StepResult -name "DNS/Target Resolution" -ok:$false -detail "No valid HTTPS targets resolved."
} elseif ($resolutionFailures.Count -gt 0) {
    foreach ($issue in $resolutionFailures) {
        Write-Output ("FAIL: " + $issue)
    }
    $hasFailure = $true
    Add-StepResult -name "DNS/Target Resolution" -ok:$false -detail ("Target resolution issues: " + ($resolutionFailures -join "; "))
} else {
    Add-StepResult -name "DNS/Target Resolution" -ok:$true -detail ("Targets: " + ($resolvedTargets -join ", "))
}

Write-Section "Frontend Header Template Check"
try {
    Run-Command -workdir (Join-Path $repoRoot "frontend") -command "npm.cmd run verify:security-headers"
    Add-StepResult -name "Frontend Header Template Check" -ok:$true -detail "Template security headers verified."
} catch {
    Write-Output ("FAIL: " + $_.Exception.Message)
    $hasFailure = $true
    Add-StepResult -name "Frontend Header Template Check" -ok:$false -detail $_.Exception.Message
}

if ($resolvedTargets.Count -gt 0) {
    Write-Section "Live Header Verification"
    $urlArgs = ($resolvedTargets | ForEach-Object { '"' + $_ + '"' }) -join " "
    $jsonArg = ('"' + $liveHeadersJson + '"')
    try {
        Run-Command -workdir (Join-Path $repoRoot "frontend") -command ("npm.cmd run verify:live-headers -- " + $urlArgs + " --json " + $jsonArg)
        Add-StepResult -name "Live Header Verification" -ok:$true -detail ("Verified: " + ($resolvedTargets -join ", "))
    } catch {
        Write-Output ("FAIL: " + $_.Exception.Message)
        $hasFailure = $true
        Add-StepResult -name "Live Header Verification" -ok:$false -detail $_.Exception.Message
    }
}

Write-Section "Production Alert Env Verification"
try {
    $cmd = 'npm.cmd run verify:security-alert-env -- --production --json "' + $alertEnvJson + '"'
    $cmd += ' --timeout-ms ' + [string]$AlertTimeoutMs
    if (-not [string]::IsNullOrWhiteSpace($WebhookUrl)) {
        $safeWebhook = $WebhookUrl.Replace('"', '\"')
        $cmd += ' --webhook-url "' + $safeWebhook + '"'
    }
    if (-not [string]::IsNullOrWhiteSpace($WebhookSecret)) {
        $safeWebhookSecret = $WebhookSecret.Replace('"', '\"')
        $cmd += ' --webhook-secret "' + $safeWebhookSecret + '"'
    }
    if (-not [string]::IsNullOrWhiteSpace($WebhookKeyId)) {
        $safeWebhookKeyId = $WebhookKeyId.Replace('"', '\"')
        $cmd += ' --webhook-key-id "' + $safeWebhookKeyId + '"'
    }
    if ($SmokeCheck) {
        $cmd += " --smoke"
    }
    Run-Command -workdir (Join-Path $repoRoot "backend") -command $cmd
    Add-StepResult -name "Production Alert Env Verification" -ok:$true -detail "Security alert env validation passed."
} catch {
    Write-Output ("FAIL: " + $_.Exception.Message)
    $hasFailure = $true
    Add-StepResult -name "Production Alert Env Verification" -ok:$false -detail $_.Exception.Message
}

Write-Section "Close-Out Result"
Write-EvidenceFile
if ($hasFailure) {
    Write-Output "STATUS: BLOCKED"
    exit 1
}

Write-Output "STATUS: PASS"
exit 0
