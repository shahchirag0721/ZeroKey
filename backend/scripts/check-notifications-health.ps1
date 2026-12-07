param(
  [string]$BaseUrl = 'http://localhost:5000',
  [string]$Token = $env:ZEROKEY_HEALTH_SESSION_TOKEN,
  [string]$DeviceId = $env:ZEROKEY_HEALTH_DEVICE_ID
)

$ErrorActionPreference = 'Stop'

$endpoint = $null
if (-not [uri]::TryCreate($BaseUrl.Trim(), [UriKind]::Absolute, [ref]$endpoint) -or
    $endpoint.Scheme -notin @('http', 'https') -or
    $endpoint.UserInfo -or $endpoint.Query -or $endpoint.Fragment) {
  Write-Output 'BaseUrl must be an HTTP or HTTPS URL without credentials, a query, or a fragment.'
  exit 4
}

$sessionToken = ([string]$Token).Trim()
$deviceHeader = ([string]$DeviceId).Trim()
$authenticated = [bool]$sessionToken
$authHeaders = @{}
$webSession = $null
if ($authenticated -or $deviceHeader) {
  if ($sessionToken -cnotmatch '^[A-Za-z0-9_-]{1,512}$' -or
      $deviceHeader -cnotmatch '^[\x21-\x7E][\x20-\x7E]{0,127}$') {
    Write-Output 'Authenticated checks require a valid zk_sid token and the matching device ID.'
    exit 4
  }
  if ($endpoint.Scheme -ne 'https' -and -not $endpoint.IsLoopback) {
    Write-Output 'Authenticated checks require HTTPS outside localhost.'
    exit 4
  }

  $webSession = New-Object Microsoft.PowerShell.Commands.WebRequestSession
  $sessionCookie = [System.Net.Cookie]::new('zk_sid', $sessionToken, '/')
  $sessionCookie.Secure = $endpoint.Scheme -eq 'https'
  $webSession.Cookies.Add($endpoint, $sessionCookie)
  $authHeaders['X-Device-Id'] = $deviceHeader
}

function Invoke-EndpointStatus {
  param(
    [string]$Url,
    [hashtable]$Headers = @{},
    [Microsoft.PowerShell.Commands.WebRequestSession]$WebSession
  )

  $request = @{
    Uri = $Url
    Method = 'GET'
    Headers = $Headers
    TimeoutSec = 8
    MaximumRedirection = 0
    UseBasicParsing = $true
  }
  if ($null -ne $WebSession) {
    $request.WebSession = $WebSession
  }
  try {
    $response = Invoke-WebRequest @request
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
      Detail = 'Request failed or was redirected.'
    }
  }
}

$BaseUrl = $endpoint.AbsoluteUri.TrimEnd('/')
$baseCheck = Invoke-EndpointStatus -Url "$BaseUrl/"
$notificationsCheck = Invoke-EndpointStatus -Url "$BaseUrl/api/notifications" -Headers $authHeaders -WebSession $webSession
$preferencesCheck = Invoke-EndpointStatus -Url "$BaseUrl/api/preferences/notifications" -Headers $authHeaders -WebSession $webSession

Write-Output "=== ZeroKey Notifications Health Check ==="
Write-Output ("Base API: {0} -> {1}" -f $baseCheck.Url, $baseCheck.Detail)
Write-Output ("Notifications API: {0} -> {1}" -f $notificationsCheck.Url, $notificationsCheck.Detail)
Write-Output ("Notification Preferences API: {0} -> {1}" -f $preferencesCheck.Url, $preferencesCheck.Detail)
Write-Output ""

if (-not $baseCheck.Ok) {
  Write-Output "Result: Backend root check failed."
  exit 1
}

$routeMissing = ($notificationsCheck.Status -eq 404 -or $preferencesCheck.Status -eq 404)
if ($routeMissing) {
  Write-Output "Result: Notification routes missing on running backend (old build). Restart latest backend."
  exit 2
}

$authExpected = (($notificationsCheck.Status -eq 401 -or $notificationsCheck.Status -eq 403) -and ($preferencesCheck.Status -eq 401 -or $preferencesCheck.Status -eq 403))
if ($authExpected -and -not $authenticated) {
  Write-Output "Result: Routes are LIVE. 401/403 is expected without a session."
  exit 0
}

if ($authenticated -and $notificationsCheck.Status -eq 200 -and $preferencesCheck.Status -eq 200) {
  Write-Output "Result: Routes are LIVE and authenticated access works."
  exit 0
}

Write-Output "Result: Unexpected status combination. Check backend logs."
exit 3
