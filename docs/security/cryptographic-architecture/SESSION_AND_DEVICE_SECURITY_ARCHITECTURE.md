# Session and device security architecture

## Session lifecycle

| Stage | Implementation and evidence |
|---|---|
| Creation | Login after passed password/MFA generates 36 random bytes for zk_sid and 24 for zk_csrf. Cookies carry opaque values. PostgreSQL stores their digest with user/device IDs, expiry, revocation, activity and optionally hashes of client metadata. backend/lib/session.js:46–94; auth.js:669–688; schema.prisma:94–113. |
| Derivation/storage | HMAC-SHA-256 with JWT_SECRET maps tokens to stored hashes in a configured runtime. Development with no key falls back to SHA-256. No JWT serializer or signature validation is in the ordinary session path. session.js:54–65. |
| Transmission | Session cookie is HttpOnly; separate CSRF cookie is readable by client JavaScript. Secure follows HTTPS/proxy detection. SameSite defaults to Strict and can be configured as Lax. Frontend sends credentials, X-Device-Id and X-CSRF-Token for relevant mutation requests, and strips bearer Authorization in this cookie path. session.js:68–126; httpClient.ts:112–171. |
| Validation | Middleware checks session hash, expiry/revocation, account state and relevant device binding. Device identifier is not a signing assertion for every request. CSRF middleware matches cookie/header and persisted session binding for covered changes. middleware/auth.js:18–121; middleware/csrf.js:10–73. |
| Continue/renew/revoke | Session TTL defaults include 30m and a separate 30d extended setting, with preference/route behavior controlling effective expiry. Explicit session rotation issues new values and retires the prior token, logout revokes, and credential/device operations can revoke other sessions. auth.js:620–713, 1393–1469; devices.js:385–530. |
| Step-up | Separate challenge/grant scope binds user, session and action; auth method is checked, challenge is consumed, and specified sensitive grants are single-use. Default challenge duration is 5m and grant duration is configurable. Privileged organization administration adds separate controls. auth.js:1080–1119, 1679–1803; middleware/stepUp.js:4–105; admin/adminStepUp.js. |

Possession of a raw session token can permit scoped API access subject to device/CSRF/step-up checks. It does not install the browser root. Possession of JWT_SECRET alone cannot produce an existing high-entropy opaque token or create a matching valid session record. Database write authority materially changes the session threat model. A stolen API session can still reveal permitted metadata or collect encrypted records.

## TOTP and backup codes

- Account TOTP uses random 20-byte Base32 seeds, HMAC-SHA-1, six decimal digits and a 30-second step with ±1 adjacent window. Pending setup and active seed are encrypted with server-side AES-256-GCM using the dedicated wrapping secret. The server decrypts the seed for verification. [Source: twoFactor.js:6–57, 118–195; auth.js:1175–1288, 2228–2477.]
- MFA login challenge is bound to the requested account/device context, with expiry and attempt throttling. Verification and challenge consumption are transactional and track lastUsedStep. Backup codes use eight uniformly generated characters from 32 symbols (40 generated bits each), usually eight codes, with separately peppered Argon2id and atomic consumption. Legacy HMAC entries remain readable during compatibility. [Source: auth.js:1013–1025, 1175–1288, 2106–2212; twoFactor.js:198–241, 305–355.]
- A separate vault authenticator generates codes locally for saved accounts. Supports HMAC SHA-1/SHA-256/SHA-512 and optional 6/8 digits/custom periods, with its seed encrypted as a vault item field. It does not share the server's login MFA seed infrastructure. Synthetic RFC vectors and account time-step checks passed on this turn. Historical owner TOTP succeeded after the timestamp compatibility fix (LIVE_TOTP_VERIFICATION.md:9–30).

## Device and passkey boundary

Device assertion private key persistence is browser IndexedDB. A transient export at generation/JWK migration and browser execution permissions matter even with a non-exportable persisted key. No evidence of hardware backing. The server verifies P-256 signatures for selected trust and revocation operations. Device revocation disables further service use, with existing secrets on a copied/unlocked device outside its reach. See [signature report](DIGITAL_SIGNATURE_ARCHITECTURE.md).

Passkey status is unavailable and backend enrollment/login/assertion handlers are disabled at auth.js:1806–1823. Client WebAuthn and record-management paths do not demonstrate a working RP. Repository evidence from synthetic/virtual authenticators or UI fixtures does not establish physical FIDO2 hardware verification or a current live working passkey sign-in. No client PRF-based vault unlock was identified.
