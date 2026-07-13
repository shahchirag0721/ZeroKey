# ZeroKey v2 Threat Model

## Security Goals
- Vault plaintext must not be recoverable after a server breach.
- Phishing-resistant sign-in paths (passkey + step-up gates).
- Session hijack, CSRF, and XSS blast radius must remain minimal.
- Sensitive workflows (share/emergency/recovery) must remain ciphertext-only.

## Primary Assets
- Account root key envelopes
- Vault item ciphertext + item key envelopes
- Session/CSRF tokens
- Share envelopes (sealed share keys)
- Emergency package ciphertext

## Adversaries
- External attacker with DB dump
- Active network attacker (TLS downgrade/replay attempt)
- Browser XSS attacker
- Malicious insider with log/database access

## Key Threats And Mitigations
- Offline cracking after DB theft:
  - Argon2id + account key + wrapped root-key model
- Token theft via JS:
  - HttpOnly `zk_sid` cookie + CSRF double-submit token
- Share plaintext relay risk:
  - Recipient-key envelope mode + no plaintext server relay
- Emergency plain export risk:
  - Encrypted emergency package flow only
- Privilege abuse:
  - Step-up required for dangerous actions

## Review Cadence
- Major release: full review
- Security feature change: focused delta review
- Incident: post-incident model update mandatory
