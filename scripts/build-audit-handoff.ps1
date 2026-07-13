param(
    [string]$OutputRoot = "docs/security/outbound",
    [string]$DateStamp = $(Get-Date -Format "yyyy-MM-dd")
)

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$outputDir = Join-Path $repoRoot $OutputRoot
$packName = "independent-audit-pack-$DateStamp"
$packDir = Join-Path $outputDir $packName
$zipPath = Join-Path $outputDir "$packName.zip"

$requiredFiles = @(
    "docs/security/EXTERNAL_AUDIT_SCOPE.md",
    "docs/security/AUDIT_PREP_CHECKLIST.md",
    "docs/security/AUDIT_EVIDENCE_PACK_2026-03-18.md",
    "docs/security/SECURITY_WHITEPAPER_PUBLIC.md",
    "docs/security/CRYPTO_SPEC_V2.md",
    "docs/security/THREAT_MODEL.md",
    "docs/security/INDEPENDENT_AUDIT_EXECUTION_PLAN.md",
    "docs/security/AUDITOR_OUTREACH_EMAIL_TEMPLATE.md"
)

New-Item -ItemType Directory -Path $outputDir -Force | Out-Null
New-Item -ItemType Directory -Path $packDir -Force | Out-Null

if (Test-Path -LiteralPath $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
}

foreach ($relativePath in $requiredFiles) {
    $sourcePath = Join-Path $repoRoot $relativePath
    if (-not (Test-Path -LiteralPath $sourcePath)) {
        throw "Missing required handoff artifact: $relativePath"
    }

    $targetPath = Join-Path $packDir $relativePath
    $targetParent = Split-Path -Parent $targetPath
    New-Item -ItemType Directory -Path $targetParent -Force | Out-Null
    Copy-Item -LiteralPath $sourcePath -Destination $targetPath -Force
}

$manifestPath = Join-Path $packDir "MANIFEST.txt"
$manifestLines = @(
    "ZeroKey independent audit handoff bundle",
    "Generated: $(Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz")",
    "",
    "Included files:"
) + $requiredFiles

Set-Content -Path $manifestPath -Value $manifestLines -Encoding UTF8
Compress-Archive -Path (Join-Path $packDir "*") -DestinationPath $zipPath

Write-Output "Handoff directory: $packDir"
Write-Output "Handoff zip: $zipPath"
