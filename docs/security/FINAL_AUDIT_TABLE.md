# ZeroKey Final Audit Table

**Last Updated:** 2026-03-19  
**Audit Lens:** Whitepaper commitments vs current implementation and production closeout.

| Whitepaper item | Current status | Done/Blocked | Exact reason |
| --- | --- | --- | --- |
| Raw password over wire removal | Implemented | Done | Login contract rejects legacy/raw fields (`rawPassword`, `legacyPassword`). |
| Argon2id local derivation flow | Implemented | Done | Prelogin profile + client-side derive flow is active. |
| Client-side vault encryption boundary | Implemented | Done | Vault decrypts locally; backend handles ciphertext storage/orchestration only. |
| Wrapped root/vault key model | Implemented | Done | Wrapped key material + key envelope hierarchy is present. |
| HKDF domain separation + per-item envelope | Implemented | Done | Domain-labeled subkeys and per-item key envelopes are implemented. |
| Cookie session + CSRF | Implemented | Done | `zk_sid` + bound CSRF checks are enforced on mutating routes. |
| Step-up for dangerous actions | Implemented | Done | Export, MFA disable, master-key rotation, and sensitive emergency/share actions are gated. |
| Passkeys/WebAuthn support | Implemented | Done | Register/login/assertion verification flows are active. |
| TOTP + recovery code path | Implemented | Done | 2FA + recovery code verification is live with hardened paths. |
| Recovery via rewrap (no decrypt bypass) | Implemented | Done | Recovery unlock + reset challenge consume + rewrap flow is active. |
| Master key rotation via rewrap | Implemented | Done | Rotation is authenticated and step-up protected. |
| Secure sharing (recipient key + replay defense) | Implemented | Done | Recipient-key mode + one-time open challenge + replay checks are complete. |
| Emergency ciphertext orchestration | Implemented | Done | Encrypted emergency package + policy-gated release workflow is present. |
| Device/session cryptographic trust | Implemented | Done | Device-bound session + signed one-time device assertion flow is active. |
| Web quick unlock risk reduction | Implemented | Done | Web quick unlock is default OFF by policy, with cleanup + explicit messaging enabled. |
| Frontend live CSP/HSTS rollout | Not fully enforced live | Blocked | Templates/checkers are ready, but live-domain verification still shows missing required headers. |
| Production security alert webhook rollout | Not complete in prod | Blocked | Production-mode env validation fail: `SECURITY_ALERT_WEBHOOK_URL` missing. |
| Documentation evidence consistency | Reference aligned | Done | Device-trust evidence path synced to `frontend/src/lib/deviceAssertion.ts`. |
| Native-grade quick unlock storage class | Future hardening item | Deferred | With web quick unlock default OFF, this is currently non-release-critical; native-grade storage is planned for a future phase. |

## Final Verdict
- **Code/design architecture:** near whitepaper-complete
- **Production rollout:** blocked on live header enforcement and production alert-secret binding
- **Honest status line:** ZeroKey is near whitepaper-grade, but not 100% closeout-complete yet.
- **Remaining real production blockers:** 2 (live frontend headers, production alert webhook secrets)
