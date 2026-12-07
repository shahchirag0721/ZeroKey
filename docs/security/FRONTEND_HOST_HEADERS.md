# ZeroKey Frontend Host Security Headers

## Objective
Enforce strict CSP + HSTS at the frontend origin (CDN/reverse proxy), without `unsafe-inline` or `unsafe-eval`.

## Deploy Templates
- Netlify/Pages style headers file:
  - `frontend/deploy/security-headers/netlify/_headers`
- Nginx reverse-proxy include:
  - `frontend/deploy/security-headers/nginx/frontend-security-headers.conf`
- Vercel headers config:
  - `frontend/vercel.json`, the project-root file read by Vercel and the build
- Cloudflare response-header template:
  - `frontend/deploy/security-headers/cloudflare/response-headers-template.json`

## Required Review Before Deploy
- Route the API through the frontend origin. The document policy restricts `connect-src` and `script-src` to that origin.
- Keep the four document policies identical. Trusted Types permits the application's `default` policy and DOMPurify's `dompurify` policy.
- If third-party scripts are added, update the explicit allowlist.
- Validate the header policy in staging using browser console + network tab checks.
- Qualify the response headers on the hosted WASM worker assets separately. Vite preview sets a worker-specific CSP that allows WASM evaluation. The document policy stays strict.

## Local Static Validation
- Command:
  - `npm run verify:security-headers` (from `frontend`)
- Build output artifact prep (auto on `npm run build`):
  - `npm run prepare:security-headers`
- Secure build shortcut:
  - `npm run build:secure`
- Verify shipped asset paths and SPA/API exclusions after building:
  - `npm run verify:deployment-routing`
- Check asserts:
  - CSP contains `default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`
  - CSP does not contain `unsafe-inline` or `unsafe-eval`
  - HSTS contains `max-age`, `includeSubDomains`, `preload`

## Build Artifacts To Deploy
- `frontend/dist/_headers`
- `frontend/dist/cloudflare-response-headers-template.json`
- `frontend/dist/vercel.json`
- `frontend/dist/security-headers-artifacts.json`

## Production Verification
- Response headers verify on frontend origin (sample):
  - `curl -I https://app.zerokey.com`
- Scripted live check (from `frontend`):
  - `npm run verify:live-headers -- https://app.zerokey.com`
- Scripted live check with JSON artifact:
  - `npm run verify:live-headers -- https://app.zerokey.com --json ../docs/security/closeout-artifacts/live-headers.json`
- Confirm:
  - `Content-Security-Policy` present and strict
  - `Strict-Transport-Security` present
  - No `unsafe-inline` or `unsafe-eval` tokens in CSP
