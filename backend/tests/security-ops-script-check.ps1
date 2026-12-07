$ErrorActionPreference = 'Stop'
$backend = Split-Path -Parent $PSScriptRoot
$repository = Split-Path -Parent $backend
$probe = Join-Path $backend 'scripts/check-notifications-health.ps1'
$closeout = Join-Path $repository 'scripts/security-prod-closeout.ps1'

function Assert-Condition([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw $Message }
}

$sessionFixture = [guid]::NewGuid().ToString('N')
$deviceFixture = [guid]::NewGuid().ToString('N')
$probeRequests = [System.Collections.Generic.List[object]]::new()
function Invoke-WebRequest {
  param([uri]$Uri, [string]$Method, [hashtable]$Headers, $WebSession,
    [int]$TimeoutSec, [int]$MaximumRedirection, [switch]$UseBasicParsing)

  $probeRequests.Add([pscustomobject]@{
    Path = $Uri.AbsolutePath
    Device = $Headers['X-Device-Id']
    Cookie = if ($WebSession) { $WebSession.Cookies.GetCookies($Uri)['zk_sid'].Value }
    RedirectLimit = $MaximumRedirection
  })
  return [pscustomobject]@{ StatusCode = 200 }
}

$probeOutput = & $probe -BaseUrl 'http://127.0.0.1:5000' -Token $sessionFixture -DeviceId $deviceFixture
Assert-Condition ($LASTEXITCODE -eq 0) ("An authenticated loopback probe should pass. " + ($probeOutput -join ' '))
Assert-Condition ($probeRequests.Count -eq 3) 'The probe should check root and both notification endpoints.'
Assert-Condition (-not $probeRequests[0].Cookie -and -not $probeRequests[0].Device) 'The public root should receive no credentials.'
foreach ($request in $probeRequests[1..2]) {
  Assert-Condition ($request.Cookie -ceq $sessionFixture) 'The protected probe request must send the session cookie.'
  Assert-Condition ($request.Device -ceq $deviceFixture) 'The protected probe request must send the matching device ID.'
  Assert-Condition ($request.RedirectLimit -eq 0) 'The protected probe request must disable redirects.'
}
Assert-Condition (-not (($probeOutput -join "`n").Contains($sessionFixture))) 'Probe output must omit session credentials.'

$null = & $probe -BaseUrl 'http://backend.example.test' -Token $sessionFixture -DeviceId $deviceFixture
Assert-Condition ($LASTEXITCODE -eq 4 -and $probeRequests.Count -eq 3) 'The probe must reject authenticated HTTP requests outside loopback.'

$null = & $probe -BaseUrl 'https://backend.example.test' -Token $sessionFixture -DeviceId ''
Assert-Condition ($LASTEXITCODE -eq 4 -and $probeRequests.Count -eq 3) 'The probe must require the token and device ID together.'

$webhookFixture = "https://webhook.example.test/" + [guid]::NewGuid().ToString('N')
$secretFixture = [guid]::NewGuid().ToString('N')
$originalUrl = $env:SECURITY_ALERT_WEBHOOK_URL
$originalSecret = $env:SECURITY_ALERT_WEBHOOK_SECRET
$nodeRequests = [System.Collections.Generic.List[object]]::new()
function node.exe {
  $nodeRequests.Add([pscustomobject]@{
    Args = $args
    Webhook = $env:SECURITY_ALERT_WEBHOOK_URL
    Secret = $env:SECURITY_ALERT_WEBHOOK_SECRET
  })
  $global:LASTEXITCODE = 0
}

$closeoutOutput = & $closeout -Urls 'https://frontend.example.test' -SkipDns -SkipEvidence `
  -WebhookUrl $webhookFixture -WebhookSecret $secretFixture `
  -ArtifactsDir 'test artifact path with spaces'
Assert-Condition ($LASTEXITCODE -eq 0) 'The mocked closeout should pass its three checks.'
Assert-Condition ($nodeRequests.Count -eq 3) 'Closeout should run three distinct verification scripts.'
$alert = $nodeRequests[2]
Assert-Condition ($alert.Args[0] -eq 'scripts/verify-security-alert-env.js') 'The alert step must invoke the expected verifier.'
Assert-Condition (($alert.Args -join ' ').Contains('test artifact path with spaces')) 'The alert step must pass the report path as one argument.'
Assert-Condition ($alert.Webhook -ceq $webhookFixture -and $alert.Secret -ceq $secretFixture) 'The verifier must inherit webhook credentials through the environment.'
foreach ($value in @($webhookFixture, $secretFixture)) {
  Assert-Condition (-not (($alert.Args -join ' ').Contains($value))) 'Closeout must omit webhook credentials from arguments.'
  Assert-Condition (-not (($closeoutOutput -join "`n").Contains($value))) 'Closeout must omit webhook credentials from logs.'
}
Assert-Condition ($env:SECURITY_ALERT_WEBHOOK_URL -ceq $originalUrl) 'Closeout must restore the previous webhook URL.'
Assert-Condition ($env:SECURITY_ALERT_WEBHOOK_SECRET -ceq $originalSecret) 'Closeout must restore the previous webhook secret.'

$nodeRequests.Clear()
$closeoutOutput = & $closeout -SkipDns -SkipEvidence -ArtifactsDir 'test artifact path with spaces'
Assert-Condition ($LASTEXITCODE -eq 1) 'Closeout must block without an explicit live target.'
Assert-Condition ($nodeRequests.Count -eq 2) 'Closeout must skip live verification without a target.'
Assert-Condition (($closeoutOutput -join "`n").Contains('Supply the confirmed frontend hostname')) 'Closeout must explain how to set its live target.'

Write-Output 'PASS: notifications and production closeout script checks.'
