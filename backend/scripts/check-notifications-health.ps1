param(
  [string]$BaseUrl = 'http://localhost:5000',
  [string]$Token = ''
)

$ErrorActionPreference = 'Stop'

function Invoke-EndpointStatus {
  param(
    [string]$Url,
    [string]$Method = 'GET',
    [hashtable]$Headers = @{}
  )

  try {
    $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -Method $Method -Headers $Headers -TimeoutSec 8
    return [pscustomobject]@{
      Url = $Url
      Status = [int]$response.StatusCode
      Ok = $true
      Detail = 'OK'
    }
  } catch {
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode.value__
      return [pscustomobject]@{
        Url = $Url
        Status = $status
        Ok = $false
        Detail = "HTTP $status"
      }
    }
    return [pscustomobject]@{
      Url = $Url
      Status = -1
      Ok = $false
      Detail = $_.Exception.Message
    }
  }
}

$authHeaders = @{}
if ($Token.Trim()) {
  $authHeaders['Authorization'] = "Bearer $($Token.Trim())"
}

$baseCheck = Invoke-EndpointStatus -Url "$BaseUrl/"
$notificationsCheck = Invoke-EndpointStatus -Url "$BaseUrl/api/notifications" -Headers $authHeaders
$preferencesCheck = Invoke-EndpointStatus -Url "$BaseUrl/api/preferences/notifications" -Headers $authHeaders

Write-Output "=== ZeroKey Notifications Health Check ==="
Write-Output ("Base API: {0} -> {1}" -f $baseCheck.Url, $baseCheck.Detail)
Write-Output ("Notifications API: {0} -> {1}" -f $notificationsCheck.Url, $notificationsCheck.Detail)
Write-Output ("Notification Preferences API: {0} -> {1}" -f $preferencesCheck.Url, $preferencesCheck.Detail)
Write-Output ""

if ($baseCheck.Status -eq -1) {
  Write-Output "Result: Backend is not reachable. Start backend first."
  exit 1
}

$routeMissing = ($notificationsCheck.Status -eq 404 -or $preferencesCheck.Status -eq 404)
if ($routeMissing) {
  Write-Output "Result: Notification routes missing on running backend (old build). Restart latest backend."
  exit 2
}

$authExpected = (($notificationsCheck.Status -eq 401 -or $notificationsCheck.Status -eq 403) -and ($preferencesCheck.Status -eq 401 -or $preferencesCheck.Status -eq 403))
if ($authExpected -and -not $Token.Trim()) {
  Write-Output "Result: Routes are LIVE. 401/403 is expected without token."
  exit 0
}

if ($Token.Trim() -and $notificationsCheck.Status -eq 200 -and $preferencesCheck.Status -eq 200) {
  Write-Output "Result: Routes are LIVE and authenticated access works."
  exit 0
}

Write-Output "Result: Unexpected status combination. Check backend logs."
exit 3
