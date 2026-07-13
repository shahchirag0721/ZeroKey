# ZeroKey Whitepaper vs Current Implementation

**Last Updated:** 2026-03-19  
**Purpose:** Ultra-clean comparison between the current implemented system and the security whitepaper.

## Match Points

- Client-side vault encryption model is aligned. Both documents clearly state that vault plaintext decryption must remain on the client/device side.
- Argon2id-based derive and unlock architecture is aligned. Current implementation has a live prelogin + local derive flow, and the whitepaper defines the same direction.
- Wrapped root key hierarchy is aligned. The whitepaper root-key design and the current wrapped key model follow the same security principle.
- HKDF-based key separation is aligned. Current system uses domain-separated key derivation, and the whitepaper recommends the same compartmentalized model.
- AES-256-GCM vault encryption is aligned. Both the current crypto spec and the whitepaper use authenticated client-side encryption.
- Per-item encryption strategy is aligned. Current implementation uses random item keys + wrapped item-key envelopes, and the whitepaper supports the same item-key model.
- Passkeys, TOTP, and recovery codes are aligned. The whitepaper MFA direction and current product capabilities follow the same core posture.
- Step-up for sensitive actions is aligned. Export, MFA disable, master-key rotation, emergency approval, and sensitive share flows are protected in both narratives.
- Recovery by rewrapping the same root key is aligned. The whitepaper golden rule and current recovery-reset flow follow the same principle.
- Emergency access ciphertext-only orchestration is aligned. Backend coordinates state and policy, and does not maintain a plaintext unlock path.
- Lock behavior is aligned. Active key material is cleared, and vault lock is treated separately from session lifecycle.
- Quick unlock philosophy is aligned. The whitepaper states PIN must not replace the master password, and the current system uses a helper-only posture for web quick unlock.
- Device/session trust direction is aligned. The whitepaper recommends device trust and revocation, and the current system implements it via cryptographic assertion flows.
- Logging and audit posture is aligned. The whitepaper requires auditable security operations, and current implementation includes security event logging.

## Mismatch Points

- The whitepaper is not an exact current-state copy. Its tone is more target-state / stronger-architecture, while current implementation docs describe already shipped behavior.
- The old login-verifier wording gap is mostly closed. Current implementation uses Argon2id-based handling for new auth and recovery verifiers, with legacy `bcrypt` fallback only for migration compatibility.
- Secret Key / Account Secret Key status wording is behind. The whitepaper describes it as an adoption target, while Account Secret Key support is already live in the current implementation.
- The sharing section is partially behind. The whitepaper describes strong recipient-bound encrypted sharing as the target model, while current implementation ships preferred recipient-key mode with legacy link-key compatibility still present.
- Browser hardening and operational closeout status is not fully mirrored. Whitepaper delivery expectations are strong, but current implementation docs still track two pending closeout items: (1) live frontend `CSP` / `HSTS` / security-header enforcement, (2) production security-alert webhook secret rollout and validation (`SECURITY_ALERT_WEBHOOK_URL`).
- Production-readiness wording is softer in the whitepaper. Current audit docs track live blockers as explicit operational closeout items, while the whitepaper is written at a higher architectural level.
- Some current hardening features are more concrete than the whitepaper. Device assertion-backed sensitive device actions, scheduled account deletion, grace-window login block, recovery block, notification maturity, and web quick unlock default OFF are documented more explicitly in current implementation docs.

## What Should Be Updated In Whitepaper

- Add a clear line in the introduction that the document is currently a mix of target-state and implemented-state, so readers can distinguish architecture from rollout status.
- In the login verifier section, explicitly mention shipped behavior: client-derived auth secret, Argon2id-based verifier handling for current records, and legacy `bcrypt` fallback migration compatibility.
- Update Secret Key / Account Secret Key section from target tense to current tense, because this feature is now a real part of the implementation.
- In the sharing chapter, label recipient-key mode as "preferred live mode" and link-key mode as "legacy compatibility mode."
- In device security, explicitly document the signed one-time device assertion challenge, since this is an important hardening layer in the current system.
- In quick unlock, clearly add web default-OFF posture and reduced-trust language.
- Include account deletion flow in the whitepaper, especially scheduled deletion, grace window, login block, recovery block, and cancellation path.
- Include notification/activity maturity as a short operational-security section.
- Add a production closeout appendix that explicitly lists the two remaining blockers: (1) live frontend `CSP` / `HSTS` / security-header enforcement, (2) production security-alert webhook secret rollout and validation (`SECURITY_ALERT_WEBHOOK_URL`).

## Final Verdict

**Directionally aligned:** Yes  
**Exact current-state mirror:** No  
**Full hardening closeout match today:** Not yet (pending live header enforcement + production alert-secret rollout)

Best one-line summary:

> **The whitepaper is largely aligned with the implemented system, but it is slightly behind the current implementation and still reads partly like a target-state security document rather than a pure current-state implementation document.**
