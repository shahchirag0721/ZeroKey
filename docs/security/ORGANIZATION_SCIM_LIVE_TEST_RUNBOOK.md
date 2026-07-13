# Organization SCIM Live Test Runbook

Date: 2026-04-03  
Scope: Validate ZeroKey Organization SCIM live connector flow (whitepaper-aligned identity lifecycle)

## 1. Preconditions

- Backend running and authenticated org owner/admin session active.
- Organization selected in `Organization -> Identity`.
- `Enable SCIM` toggled ON.
- `SCIM base URL` saved (example: `https://idp.example.com/scim/v2`).
- If provider requires auth, keep runtime header ready:
  - `Bearer <token>` or full custom `Authorization` header value.

## 2. Live Sync Test

1. Open `Organization -> Identity`.
2. In `SSO / SCIM Configuration`, confirm SCIM is enabled.
3. (Optional) Fill `Optional runtime SCIM Authorization header (not saved)`.
4. Click `SCIM Sync Now`.
5. Check toast result and `Last SCIM sync` status panel.

## 3. Expected Results

### Success

- Status: `success`
- Mode: `live_connector`
- Members/Groups counts > 0 (or valid for your tenant size)
- Provisioning logs include `identity_scim_sync_completed`

### Warning

- Status: `warning`
- Possible reasons:
  - groups endpoint not available
  - page truncation (`maxPages` limit)
- Provisioning logs include `identity_scim_sync_warning`

### Failed

- Status: `failed`
- Error message shown in sync panel and logs
- Provisioning logs include `identity_scim_sync_failed`

## 4. Connectivity Probe

1. Use `Test Provider Connectivity`.
2. Endpoint defaults to `SCIM base URL` if test endpoint is empty.
3. Optional runtime auth header is reused for probe.

Expected:

- `success` for reachable/authenticated endpoint
- `warning` for non-2xx policy/config responses
- `failed` for timeout/network/auth hard failures

## 5. Troubleshooting

- `ORG_SCIM_NOT_ENABLED`: enable SCIM then save identity settings.
- `ORG_SCIM_ENDPOINT_REQUIRED`: add SCIM base URL or connector endpoint.
- `failed` with auth errors: verify token/header scope and format.
- `warning` with group sync only: provider may not expose `/Groups`.

## 6. Security Notes

- Runtime auth header field is not persisted in organization settings.
- Sync and probe actions are audited in provisioning logs.
- Secret material remains in connector request path only; shared vault payload model is unchanged.
