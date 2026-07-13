# ZeroKey Whitepaper Alignment Matrix

**Last Updated:** 2026-03-18  
**Method:** Source-code backed review (not only spec-to-spec)

## Implemented
- Passphrase-first policy and breached/common password checks.
- Raw legacy login fields rejected (`rawPassword`, `legacyPassword`).
- Client-side vault encryption + wrapped key model.
- Cookie-based session auth (`zk_sid`) + CSRF token flow.
- Step-up gates for sensitive actions.
- Passkey/WebAuthn registration, login, and assertion verification.
- Strict CORS allowlist and security headers baseline (CSP/HSTS on backend responses).
- Encrypted share payload + recipient-key mode + revoke/expiry/view limits.
- Share open one-time challenge replay defenses validated with automated tests (reuse/expiry/context mismatch).
- Emergency access orchestration with ciphertext package flow.
- Argon profile auto-upgrade pipeline (login hint + authenticated rewrap upgrade endpoint).
- Device keypair registration + signed one-time challenge verification for sensitive device-management actions.

## Partial
- Secret Key model is present, but browser persistence hardening is ongoing.
  - Update done: account key moved from persistent `localStorage` to session-bound registry with legacy cleanup.
- Web quick unlock is now policy-disabled by default in browser builds, with forced payload cleanup and explicit reduced-trust UX messaging.
- Frontend-host CSP/HSTS templates + static verifier are now in repo (Netlify/Nginx/Vercel/Cloudflare), but live CDN/reverse-proxy rollout evidence is still pending.
- Security alert env validator + smoke-check command exist, but production secrets-manager binding and real webhook smoke evidence are still pending.

## Missing
- Native-grade secure quick-unlock storage model for web-equivalent environments (future optional path if web quick unlock is re-enabled).

## Extra (Beyond Whitepaper Baseline)
- Scheduled account deletion workflow with cancellation and recovery verification.
- Breach monitor + pwned-password monitoring flows.
- Extended activity/notification orchestration and operational security UX flows.
