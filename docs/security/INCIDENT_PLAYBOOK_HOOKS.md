# ZeroKey v2 Incident Playbook Hooks

## Trigger Classes
- Auth anomaly spike
- Suspicious session/device activity
- Share abuse signals
- Emergency access abuse signals
- Possible key/secret exposure event

## Immediate Hooks
- Revoke-all sessions endpoint runbook
- Step-up hard-enforcement toggle
- Share link global disable toggle
- Emergency package fetch throttle/temporary freeze

## Alerting Wiring (Implemented)
- Activity pipeline emits alert webhooks for `failed`/`warning` security events.
- Configuration:
  - `SECURITY_ALERT_WEBHOOK_URL`
  - `SECURITY_ALERT_TIMEOUT_MS`
- Payload source: sanitized activity events only (redacted metadata path).
- Delivery mode: best-effort async; does not block the primary workflow.

## Evidence Capture
- Preserve relevant activity events
- Preserve session + device correlation hashes
- Preserve API gateway logs (redacted)
- Preserve deployment/config snapshot

## Communication Tracks
- Internal: security, backend, frontend, infra owners
- External: status page + user advisory template
- Regulatory/legal escalation matrix

## Recovery Verification
- Verify active exploit path blocked
- Verify rotated secrets and invalidated sessions
- Verify regression tests for incident scenario
- Publish post-incident corrective action list
