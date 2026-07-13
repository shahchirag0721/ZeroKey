# ZeroKey Security Page Copy (Website)

## Hero
**Headline:** Security by design, not by promise  
**Subheadline:** ZeroKey is built so your vault stays encrypted client-side, even if backend systems are compromised.

**Primary CTA:** Read Security Whitepaper  
**Secondary CTA:** View Threat Model

---

## Section: Core Principles
**Title:** Our security model in plain language

- Your sensitive vault data is encrypted on your device before upload.
- We design backend systems to store ciphertext, not plaintext secrets.
- Sensitive account actions require step-up verification.
- Sharing and emergency access are encrypted workflows, not plaintext relays.

---

## Section: What We Use
**Title:** Cryptography stack

- Argon2id for password-derived secrets
- AES-256-GCM for authenticated encryption
- HKDF-SHA256 for domain-separated key derivation
- Per-item key envelopes for vault compartmentalization

---

## Section: Account Protection
**Title:** Authentication and session controls

- Passkeys/WebAuthn support
- TOTP and recovery paths
- HttpOnly + Secure + SameSite cookie sessions
- CSRF protection on mutating actions
- Session rotation and server-side revocation

---

## Section: High-Risk Action Defense
**Title:** Step-up verification

Step-up checks protect critical actions like:
- vault export
- MFA disable
- master key rotation
- emergency approvals
- sensitive sharing operations

---

## Section: Recovery and Emergency
**Title:** Recovery without backend decryption

- Recovery uses re-wrapping patterns, not server-side plaintext unlock
- Emergency access uses encrypted package release with policy gates
- Backend orchestrates workflow state, not secret decryption

---

## Section: Transparency
**Title:** Security documentation

- Security Whitepaper
- Crypto Specification
- Threat Model
- Audit Preparation Checklist
- Incident Playbook Hooks

---

## Section: Responsible Disclosure
**Title:** Report a security issue

If you believe you found a vulnerability, contact us through our responsible disclosure channel. Include reproduction steps and impact details for fastest triage.

---

## Section: Bug Bounty Program
**Title:** Staged rollout for researcher collaboration

- Stage 1: private invite-only bug bounty
- Stage 2: public responsible disclosure intake
- Stage 3: paid public bug bounty
- Program details and scope policy are published in security docs

---

## Footer Line
ZeroKey security evolves continuously through testing, hardening, and independent review.
