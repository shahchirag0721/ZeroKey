# ZeroKey Layer Update (Hinglish + Example + Analysis)

## 1) Final Security Stack

```
Login password verification -> bcrypt
Key derivation             -> Argon2id
Vault encryption           -> AES-256-GCM
Account recovery           -> Recovery Key (bcrypt hash) + re-wrap vault key
```

Is model ka goal:
- server ko plaintext master password permanently store na karna
- DB leak hone par bhi vault content unreadable rehna
- recovery flow possible ho, bina plaintext secrets store kiye

## 2) Signup Flow (Example)

Input:
- Email: `rohit@gmail.com`
- Master Password: `rohitbhai333`

Server-side actions:
1. `bcrypt(masterPassword)` -> `password_hash`
2. Recovery key generate: `RK-83K2-9SHD-22KD`
3. `bcrypt(recoveryKey)` -> `recovery_hash`
4. Argon2id params + salt save karo:
   - `kdf_salt` (random)
   - `argon2_memory_kib`, `argon2_iterations`, `argon2_parallelism`
5. Random 32-byte vault key banao.
6. Vault key ko do tarah wrap karo:
   - master-derived key se
   - recovery-derived key se

DB shape (example-style):
- `users.password_hash = $2b$10$...`
- `users.recovery_hash = $2b$10$...`
- `user_kdf_material.kdf_algorithm = argon2id`
- `user_kdf_material.vault_key_wrapped_by_master = <blob>`
- `user_kdf_material.vault_key_wrapped_by_recovery = <blob>`

## 3) Vault Encryption (Example)

User credential add karta hai:
- Site: `facebook`
- Username: `rohit123`
- Password: `pass987`

AES-256-GCM ke baad DB me plaintext nahi jayega. Row me encrypted blobs + nonce save honge:
- `site_encrypted`
- `site_nonce`
- `username_encrypted`
- `username_nonce`
- `password_encrypted`
- `password_nonce`

Important:
- Har field ka nonce alag hona chahiye.
- Ciphertext random-like dikhega (jaise `83ab2c...`, `9f7e11...`), readable text nahi.

## 4) 20 Passwords Case

Agar user ne 20 credentials add kiye:
- `vault_passwords` table me 20 rows (same `user_id`).
- `users.vault_count = 20` (trigger ya transactional update se maintain).

So:
- `vault_count` sirf summary number hai
- actual encrypted credentials alag table rows me stored hote hain

## 5) Login Flow

1. User email + master password deta hai.
2. Server `bcrypt.compare(input, password_hash)` karta hai.
3. Match hone par auth token issue hota hai.

## 6) Vault Unlock Flow

1. Same master password se Argon2id derive.
2. Wrapped vault key unwrap karo.
3. Vault rows ka AES-GCM decrypt karo.

Server ko plaintext vault passwords permanently store karne ki zarurat nahi.

## 7) Recovery Flow

1. User recovery key deta hai.
2. `bcrypt.compare(inputRecoveryKey, recovery_hash)`.
3. Match par recovery-derived key se vault key unwrap karo.
4. New master password set karte waqt:
   - new `password_hash`
   - new Argon2id material
   - vault key ko new master-derived key se re-wrap

Isse full vault re-encrypt karna optional ho sakta hai (wrapped DEK design ki wajah se).

## 8) Security Analysis

Strengths:
- bcrypt credential verification ke liye sahi choice hai.
- Argon2id memory-hard KDF brute-force resistance improve karta hai.
- AES-256-GCM confidentiality + integrity dono deta hai.
- Recovery key ko hash karna plaintext recovery exposure rokta hai.
- Separate `vault_passwords` rows scalability aur auditability better deti hain.

Common implementation mistakes to avoid:
- Argon2id ki jagah PBKDF2 use karke usko Argon2 bol dena.
- Same nonce reuse in AES-GCM.
- Recovery key plaintext localStorage me rakhna.
- Email plaintext par direct lookup bina protected hash/normalization.
- Vault count ko application-only update karna (race risk); trigger/transaction better.

## 9) Current Project Gap Check (ZeroKey workspace)

Target architecture ke against observed gaps:
- Backend auth now supports `email lookup hash + bcrypt auth + recovery hash`.
- Argon2id KDF material + wrapped vault key flow is wired in runtime.
- Recovery verify/reset endpoints are implemented.
- Frontend vault key derivation now uses Argon2id and wrapped-key unlock.

Net result:
- Current app follows the target architecture for bcrypt + Argon2id + AES-GCM + recovery-key lifecycle.

## 10) Layer Change Summary

Is update me database layer documentation ko final architecture ke hisaab se align kiya gaya:
- schema file me architecture walkthrough + 20-row example add kiya gaya
- is analysis file me end-to-end flow + design reasoning document ki gayi
