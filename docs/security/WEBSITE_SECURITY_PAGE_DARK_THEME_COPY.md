# ZeroKey Security Page Copy (Dark Theme Docs Variant)

## Hero Block
**Eyebrow:** ZeroKey Security  
**Headline:** Client-side encrypted by default  
**Body:** ZeroKey is engineered so backend compromise does not automatically expose vault plaintext.

**CTA 1:** Open Whitepaper  
**CTA 2:** Open Threat Model

---

## Trust Card Grid
### Card 1: Zero-Access Vault
Vault data is encrypted before leaving the client.

### Card 2: Strong Key Derivation
Argon2id hardens password-derived material against offline attacks.

### Card 3: Domain-Separated Keys
HKDF-derived key domains reduce cross-use and blast radius.

### Card 4: Step-Up Protection
Sensitive actions require additional verification.

---

## Technical Highlights
### Encryption
- AES-256-GCM
- Per-item encryption envelopes
- Encrypted share and emergency package workflows

### Authentication
- Passkeys/WebAuthn
- TOTP
- Recovery paths with safety controls

### Web Security
- HttpOnly, Secure, SameSite cookie sessions
- CSRF enforcement on mutating routes
- CSP and CORS hardening

---

## Security Workflow Strip
**Signup:** derive -> wrap -> store ciphertext  
**Login:** prelogin -> local derive -> verify -> unwrap locally  
**Share:** encrypt payload -> envelope key wrap -> store ciphertext  
**Emergency:** encrypt package -> policy-gated release -> client decrypt

---

## Assurance Section
### Published Artifacts
- Security Whitepaper
- Crypto Spec
- Threat Model
- Audit Prep Checklist
- Incident Playbook Hooks

### Ongoing Program
- Continuous regression testing
- Security hardening iterations
- External review readiness

---

## Disclosure Banner
Have a security finding? Send a responsible disclosure report with impact and reproduction details.

## Bounty Rollout Banner
Bug bounty launch follows three stages: private invite-only, public responsible disclosure, then paid public bounty.

---

## Footer
ZeroKey security is treated as a product feature, an engineering discipline, and an ongoing commitment.
