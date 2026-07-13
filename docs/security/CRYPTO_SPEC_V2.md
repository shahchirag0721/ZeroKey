# ZeroKey v2 Crypto Spec (Implementation Snapshot)

## Algorithms
- KDF: Argon2id (calibrated profile)
- Authenticated encryption: AES-256-GCM
- Subkey derivation: HKDF-SHA256
- Randomness: CSPRNG (`crypto.getRandomValues` / server CSPRNG)

## Account Key Hierarchy
1. `UnlockKey = Argon2id(passphrase + accountKey, salt, profile)`
2. `AccountRootKey` wrapped by unlock path and recovery path
3. Root-derived domains:
   - `vault-item`
   - `attachment`
   - `sharing`
   - `metadata`
   - `quick-unlock-wrap`
   - `audit-blob`

## Argon2 Calibration
- Endpoint: `POST /api/auth/argon2/calibrate`
- Returns calibrated `authProfile` and `vaultProfile` with `profileVersion`
- Signup flow uses returned `vaultProfile` for wrap material generation
- Policy targets:
  - `desktop`: unlock latency window `300-800ms`
  - `mobile`: unlock latency window `250-600ms`
- Bounds:
  - memory `32 MiB` to `256 MiB`
  - iterations `2` to `6`
  - parallelism fixed to `1` for cross-device consistency
- Versioning:
  - `argonProfileVersion` is persisted with user key envelope material
  - future profile bumps are migration-safe via versioned rewrap flows

## Vault Item Model
- Random `ItemKey` for each item
- Item ciphertext encrypted with `ItemKey`
- `ItemKey` wrapped via account-root-derived wrapping key

## Share Model
- Legacy mode: link key in hash (`#k=`) for backward compatibility
- Preferred mode: recipient public-key envelope
  - Payload encrypted with random AES key
  - AES key sealed with ECDH + HKDF-derived wrap key
  - Envelope AAD binds recipient and sender ephemeral public keys
  - Recipient private key should be exchanged out-of-band (not embedded in URL by default)
  - Server stores only ciphertext + envelope metadata

## Emergency Model
- Emergency package stored as ciphertext envelope
- Envelope key derived with ECDH + HKDF and AAD key-binding (`ownerEphemeralPublicKey`, `granteePublicKey`, `packageVersion`)
- Server orchestration only; no server plaintext decryption path
- Package release gated by approval + wait window + step-up

## Recovery Reset Gate
- `POST /api/auth/recovery/unlock` now issues a short-lived `recoveryResetChallengeId`
- `POST /api/auth/recovery/reset` requires that challenge id and consumes it once
- This prevents direct one-shot reset without prior verified unlock step

## Human-Entered Secrets
- Share access codes: Argon2id hash format (`a2id$...`) with legacy bcrypt verify fallback + opportunistic migration
- 2FA recovery codes: Argon2id hash format (`a2id2fa$...`) with legacy HMAC-SHA256 verify fallback

## Versioning Fields
- `kdfVersion`
- `argonProfileVersion`
- `wrapVersion`
- `itemEncVersion`
- `migrationState`
- `shareCryptoVersion`
- `packageVersion`
