# Personal Vault System Detailed Report (2026-05-18)

## Scope

This document covers only the Personal Vault system.

It explains:

- how the Personal Vault is built
- what panels and user flows exist
- how vault data is encrypted
- what the backend stores
- what security checks protect the vault
- what makes the system feel real and production-oriented
- what can make it stronger in a future hardening pass

This report does not cover other workspaces or control planes.

## Main Verdict

The Personal Vault system is not just a UI shell. It is a real password-vault implementation with:

- client-side vault encryption
- server-side ciphertext storage
- per-item key envelope support
- authenticated vault CRUD routes
- soft delete, restore, purge, and export authorization flow
- password risk scoring and breach visibility
- quick unlock safeguards
- lock/unlock key lifecycle handling
- activity logging for sensitive vault events
- regression coverage for encrypted vault behavior

The strongest part of the design is the zero-access direction: the backend stores encrypted vault records and wrapped key material, while the user device performs vault unlock and secret encryption/decryption.

## Whitepaper Cross-Check

Reference checked:

- `docs/security/SECURITY_WHITEPAPER.md`
- `docs/security/CRYPTO_SPEC_V2.md`
- current Personal Vault frontend and backend code

Short verdict:

- Yes, the Personal Vault implementation matches the main security promise in `SECURITY_WHITEPAPER.md`.
- The backend acts as authenticated ciphertext storage and workflow orchestration.
- The browser/client owns unlock, item encryption, item decryption, item-key unwrap, quick unlock unwrap, and lock cleanup.
- The system is strong for a real product baseline, but it still has normal browser-vault limits: if the local device is compromised while unlocked, plaintext can be exposed.

Whitepaper promise vs code reality:

| Whitepaper promise | Code evidence | Status |
| --- | --- | --- |
| Vault secrets stay protected even if backend storage leaks | `backend/routes/vault.js` stores `siteEncrypted`, `usernameEncrypted`, `passwordEncrypted`, optional encrypted fields, nonces, and item key envelopes | Aligned |
| Backend does not decrypt user vault contents | `backend/routes/vault.js` validates base64 fields and returns ciphertext through `buildVaultResponse`; secret decryption happens in `frontend/src/pages/Vault.jsx` through `decryptItemSecret` | Aligned |
| Client-side encryption uses AES-GCM | `frontend/src/lib/vaultCrypto.ts` encrypts and decrypts field payloads through AES-GCM helpers | Aligned |
| Unlock uses a KDF and wrapped vault/root key material | `createVaultBootstrap`, `unlockVaultKeyWithMaster`, and `unwrapVaultKeyBytesWithMaster` use Argon2id-derived wrapping keys and stored wrapped key material | Aligned |
| HKDF domain separation exists | `HKDF_INFO_LABELS` defines `vault-item`, `attachment`, `sharing`, `metadata`, `quick-unlock-wrap`, and `audit-blob` domains | Aligned |
| Modern items have per-item keys | `createVaultItemCryptoContext` creates a random item key and wraps it with the `vault-item` domain key | Aligned |
| Lock clears active key material | `VaultKeyContext.lock` clears vault key, raw key bytes, item key cache, session passphrase, unlock flag, and clipboard purge timer | Aligned |
| Quick Unlock is local and guarded | `quickUnlockPin.ts` uses session storage, PBKDF2, AES-GCM wrapping, HKDF quick unlock domain, and max failure clearing | Aligned |
| Export is high risk and must be gated | `POST /api/vault/export-start` requires `requireStepUp('export_vault')` before authorizing export | Aligned |
| Activity around sensitive operations is logged | create, update, password change, move, restore, purge, delete, and export authorization emit activity events | Aligned |

Important nuance:

- The backend can verify shape, ownership, auth state, and action policy, but it cannot verify the semantic correctness of encrypted plaintext because it intentionally cannot decrypt it.
- This is the right tradeoff for a zero-access vault. The client is responsible for encrypting the right data before upload.
- The whitepaper's local-device warning is still true: unlocked browser memory, malware, unsafe extensions, screen capture, and clipboard tools remain outside full server-side control.

## Code Evidence Map

Whitepaper anchors:

- `docs/security/SECURITY_WHITEPAPER.md:12` states the client-side encryption goal.
- `docs/security/SECURITY_WHITEPAPER.md:22` states backend zero-access for vault contents.
- `docs/security/SECURITY_WHITEPAPER.md:100` names AES-256-GCM for client-side encryption.
- `docs/security/SECURITY_WHITEPAPER.md:104` names HKDF domain-separated key derivation.
- `docs/security/SECURITY_WHITEPAPER.md:196` starts the vault encryption model.
- `docs/security/SECURITY_WHITEPAPER.md:211` describes lock/unlock behavior.
- `docs/security/SECURITY_WHITEPAPER.md:217` describes quick unlock behavior.
- `docs/security/SECURITY_WHITEPAPER.md:269` lists backend security controls.
- `docs/security/SECURITY_WHITEPAPER.md:340` lists browser/client hardening expectations.

Crypto code:

- `frontend/src/lib/vaultCrypto.ts:27` defines HKDF domain labels.
- `frontend/src/lib/vaultCrypto.ts:395` creates vault bootstrap material.
- `frontend/src/lib/vaultCrypto.ts:445` unlocks the vault key using master passphrase material.
- `frontend/src/lib/vaultCrypto.ts:483` creates recovery reset payloads without exposing raw vault key to the backend.
- `frontend/src/lib/vaultCrypto.ts:537` creates master rotation payloads.
- `frontend/src/lib/vaultCrypto.ts:565` creates KDF profile upgrade payloads.
- `frontend/src/lib/vaultCrypto.ts:610` encrypts secret fields.
- `frontend/src/lib/vaultCrypto.ts:618` decrypts secret fields.
- `frontend/src/lib/vaultCrypto.ts:627` creates per-item crypto context.
- `frontend/src/lib/vaultCrypto.ts:645` unwraps per-item keys from envelopes.

Unlock and runtime state code:

- `frontend/src/contexts/VaultKeyContext.tsx:130` resolves the correct item crypto key.
- `frontend/src/contexts/VaultKeyContext.tsx:199` sets up vault material.
- `frontend/src/contexts/VaultKeyContext.tsx:220` unlocks with master material.
- `frontend/src/contexts/VaultKeyContext.tsx:250` configures quick unlock.
- `frontend/src/contexts/VaultKeyContext.tsx:264` unlocks with PIN payload.
- `frontend/src/contexts/VaultKeyContext.tsx:299` locks and clears active sensitive state.
- `frontend/src/contexts/VaultKeyContext.tsx:325` returns the encryptor for existing or new item envelopes.

Quick unlock code:

- `frontend/src/lib/quickUnlockPin.ts:3` stores quick unlock payload in session-only browser storage.
- `frontend/src/lib/quickUnlockPin.ts:5` uses 210,000 PBKDF2 iterations.
- `frontend/src/lib/quickUnlockPin.ts:10` limits failures before clearing quick unlock.
- `frontend/src/lib/quickUnlockPin.ts:219` creates quick unlock payload v2.
- `frontend/src/lib/quickUnlockPin.ts:262` unwraps vault key bytes with a PIN payload.

Personal Vault page code:

- `frontend/src/pages/Vault.jsx:625` consumes `useVaultKey`.
- `frontend/src/pages/Vault.jsx:796` decrypts listed item fields client-side.
- `frontend/src/pages/Vault.jsx:930` filters visible items when travel visibility is enabled.
- `frontend/src/pages/Vault.jsx:1311` handles save/create flow.
- `frontend/src/pages/Vault.jsx:1344` checks new login passwords against breach data before save.
- `frontend/src/pages/Vault.jsx:1358` gets an item encryptor before upload.
- `frontend/src/pages/Vault.jsx:1855` copies sensitive values through the secure clipboard helper.
- `frontend/src/pages/Vault.jsx:1904` builds weak/reused/security status maps.
- `frontend/src/pages/Vault.jsx:2107` moves items into folders through encrypted update payloads.
- `frontend/src/pages/Vault.jsx:2172` restores trash items.
- `frontend/src/pages/Vault.jsx:2191` permanently purges trash items.
- `frontend/src/pages/Vault.jsx:2245` clones items only after successful decryption.
- `frontend/src/pages/Vault.jsx:2664` renders login item form.
- `frontend/src/pages/Vault.jsx:2930` renders secure note form.
- `frontend/src/pages/Vault.jsx:3013` renders SSH key form.
- `frontend/src/pages/Vault.jsx:3173` renders card form.
- `frontend/src/pages/Vault.jsx:3364` renders identity form.

Backend route code:

- `backend/routes/vault.js:28` validates encrypted field format.
- `backend/routes/vault.js:93` validates item key envelope format.
- `backend/routes/vault.js:114` builds a response with ciphertext and envelope fields.
- `backend/routes/vault.js:143` lists active or trash-scoped vault items for the signed-in user.
- `backend/routes/vault.js:180` gates export authorization behind step-up.
- `backend/routes/vault.js:205` creates encrypted vault items.
- `backend/routes/vault.js:308` updates encrypted vault items with ownership checks.
- `backend/routes/vault.js:484` restores trash items.
- `backend/routes/vault.js:519` permanently purges trash items.
- `backend/routes/vault.js:553` soft-deletes items.

Database/schema code:

- `backend/prisma/schema.prisma:46` stores user KDF material and wrapped vault key material.
- `backend/prisma/schema.prisma:63` stores encrypted vault item fields and nonces.
- `backend/prisma/schema.prisma:130` stores root-key envelope migration fields.
- `backend/prisma/schema.prisma:145` stores per-item key envelope records.

## Important Files

Primary frontend:

- `frontend/src/pages/Vault.jsx`
- `frontend/src/pages/vault/VaultRow.jsx`
- `frontend/src/components/vault/VaultFolderModal.jsx`
- `frontend/src/components/vault/VaultAddFolderModal.jsx`
- `frontend/src/components/vault/VaultConfirmDialog.jsx`
- `frontend/src/contexts/VaultKeyContext.tsx`

Crypto/security frontend:

- `frontend/src/lib/vaultCrypto.ts`
- `frontend/src/lib/vaultSecurity.ts`
- `frontend/src/lib/quickUnlockPin.ts`
- `frontend/src/lib/quickUnlockPolicy.ts`
- `frontend/src/lib/clipboardSecurity.ts`
- `frontend/src/lib/pwnedPasswords.ts`
- `frontend/src/lib/travelModeState.ts`

Backend:

- `backend/routes/vault.js`
- `backend/lib/security.js`
- `backend/lib/activityLogger.js`
- `backend/middleware/auth.js`
- `backend/middleware/stepUp.js`

Validation:

- `backend/tests/vault-encryption-check.js`
- full backend test chain was re-run successfully on 2026-05-18 according to the current roadmap status docs.

## Product Flow

The Personal Vault flow is built around a simple but strong idea:

1. The user signs in.
2. The client receives or already has vault KDF material.
3. The user unlocks the vault with the master passphrase, and where required, the account key.
4. The browser derives/unlocks vault key material locally.
5. The vault page fetches encrypted items from the backend.
6. The browser decrypts item fields locally.
7. Any create/update action encrypts the secret fields before sending them to the backend.
8. The backend validates encrypted payload format, stores ciphertext, and logs operational activity.
9. Locking the vault clears active key material from memory.

This means the backend is mostly an authenticated storage and workflow layer, not a plaintext secret processor.

## Detailed Runtime Flow Verified From Code

This is the real flow visible in the current implementation.

Signup/bootstrap:

1. Signup calls `createVaultBootstrap`.
2. The client generates random vault key bytes.
3. The client derives wrapping keys from the master passphrase, optional account key path, recovery key, salt, and Argon2id profile.
4. The client sends KDF material plus wrapped vault key material during registration.
5. The backend stores wrapped key material and profile fields, not the raw vault key.

Login/unlock:

1. Login receives `kdfMaterial`.
2. The client calls `unlock`.
3. `unlock` derives the master wrapping key from passphrase material.
4. The client unwraps vault key bytes locally.
5. The unlocked `CryptoKey` and raw key bytes are kept in React runtime state for vault operations.
6. The backend session proves the user is authenticated, but it does not receive decrypted item plaintext.

Vault item list:

1. The vault page fetches `/api/vault`.
2. Backend returns encrypted fields, nonces, timestamps, item type, favorite state, folder, and item key envelope.
3. The client unwraps the item key if an envelope exists.
4. The client decrypts `site`, `username`, `password`, `url`, `notes`, and TOTP secret locally.
5. If decryption fails, the UI marks the row as unable to decrypt instead of pretending the plaintext exists.

Create or update:

1. The user submits a vault form.
2. The UI refuses to save if the vault is locked.
3. Login passwords are checked for weak/reused/pwned risk signals where available.
4. The client gets a per-item encryptor.
5. New modern items get a random item key and wrapped item key envelope.
6. Secret fields are encrypted client-side before the request is sent.
7. Backend validates that encrypted fields and envelope fields are base64-shaped.
8. Backend stores the ciphertext and logs the vault action.

Folder move and metadata update:

1. Folder updates reuse the existing item envelope.
2. Type-specific metadata is rebuilt and encrypted where needed.
3. Backend protects folder names at rest separately through `protectFolderAtRest`.
4. This means folder metadata gets server-side at-rest protection, while main vault secrets remain client-side encrypted.

Trash lifecycle:

1. Soft delete sets `deletedAt`.
2. Trash view lists deleted rows.
3. Restore clears `deletedAt`.
4. Purge permanently deletes the row.
5. Normal fetch also removes trash older than the retention cutoff.

Lock:

1. Lock clears the active `CryptoKey`.
2. Lock clears raw vault key bytes.
3. Lock clears cached item keys.
4. Lock clears session passphrase state.
5. Lock clears the unlock session flag.
6. Lock clears clipboard purge timer tracking.
7. If requested, lock also clears quick unlock payloads.

## Vault Unlock Model

The vault key context is the runtime center of the Personal Vault.

It tracks:

- whether the vault is unlocked
- whether vault credentials exist
- whether quick unlock is configured
- the active vault `CryptoKey`
- raw vault key bytes needed for item-key envelope operations
- session-only master passphrase reference
- item-key cache for decrypted item keys

Important behavior:

- `setupVault` unwraps and stores vault KDF material.
- `unlock` unwraps the vault key using master passphrase and KDF material.
- `unlockWithPin` unwraps vault key material from quick-unlock payload.
- `lock` clears vault key, vault key bytes, item key cache, session passphrase, session unlock flag, and clipboard purge timer.
- `getItemEncryptor` either reuses an existing item envelope or creates a new per-item key envelope.
- `decryptItemSecret` decrypts a field using the item key when an item envelope exists.

Security meaning:

- when locked, normal vault encryption/decryption functions throw.
- item keys are cached only in memory.
- lock actively clears the sensitive in-memory context.
- quick unlock has explicit policy and failure limits.

## Crypto Model

The implemented crypto model follows the documented ZeroKey v2 design.

Core algorithms:

- KDF: `Argon2id`
- Encryption: `AES-256-GCM`
- Key derivation: `HKDF-SHA256`
- Randomness: browser/server CSPRNG

Key hierarchy:

1. master passphrase plus account key profile material
2. Argon2id unlock key
3. wrapped vault/root key
4. HKDF-derived domain keys
5. per-item random item keys
6. encrypted item fields

The important design is that vault items can use their own random `ItemKey`. That item key is wrapped by a vault-root-derived wrapping key. This makes the vault more compartmentalized than a simple single-key design.

## Item Encryption Model

Each vault item stores encrypted field pairs:

- `siteEncrypted` plus `siteNonce`
- `usernameEncrypted` plus `usernameNonce`
- `passwordEncrypted` plus `passwordNonce`
- `totpSecretEncrypted` plus `totpSecretNonce`
- `urlEncrypted` plus `urlNonce`
- `notesEncrypted` plus `notesNonce`

Each modern item also stores item key envelope fields:

- `wrappedItemKey`
- `itemKeyWrapNonce`
- `itemEncVersion`

Backend validation requires encrypted fields to be base64 encoded. New item creation requires the wrapped item key envelope.

Security meaning:

- the server receives ciphertext and nonces, not plaintext secrets.
- the item envelope lets every item have separate encryption material.
- legacy item updates are guarded so encrypted updates need a valid envelope.

## Backend Vault API

The Personal Vault backend route supports the main item lifecycle.

Main endpoints:

- `GET /api/vault`
- `GET /api/vault?trash=1`
- `POST /api/vault`
- `PUT /api/vault/:id`
- `DELETE /api/vault/:id`
- `POST /api/vault/:id/restore`
- `DELETE /api/vault/:id/purge`
- `POST /api/vault/export-start`

Backend behavior:

- every route requires authentication.
- fetch is scoped to `req.user.user.id`.
- create validates encrypted field payloads.
- update checks item ownership.
- delete is soft delete using `deletedAt`.
- trash view returns deleted items.
- old deleted items are purged after the retention cutoff.
- restore clears `deletedAt`.
- purge permanently deletes the item.
- export-start requires step-up authorization.
- vault actions are logged through activity events.

This gives the vault real data ownership boundaries and auditable lifecycle behavior.

## Backend Validation Detail

The backend does not try to understand vault plaintext. It validates the encrypted transport shape and enforces ownership/lifecycle rules.

Create item:

- requires authentication.
- requires required encrypted fields.
- requires base64-shaped ciphertext and nonce values.
- requires `wrappedItemKey` and `itemKeyWrapNonce`.
- stores item key envelope in the related envelope table.
- increments the user's vault count.
- logs `vault_item_created`.

Update item:

- requires authentication.
- fetches the item by ID.
- rejects missing or deleted items.
- rejects updates if the item owner does not match the signed-in user.
- validates encrypted field updates.
- validates envelope updates when envelope fields are present.
- rejects encrypted updates on legacy items unless a valid envelope is included.
- detects whether the update is favorite-only, folder-only, password-change, or general update.
- logs the matching vault activity action.

List item:

- requires authentication.
- scopes all reads to the signed-in user.
- supports active view and trash view.
- includes item key envelope for client-side decrypt.
- returns ciphertext and nonces, not decrypted secrets.

Delete item:

- requires authentication.
- checks ownership.
- marks active records with `deletedAt`.
- decrements vault count.
- logs `vault_item_deleted`.

Restore item:

- requires authentication.
- checks ownership.
- requires the item to already be in trash.
- clears `deletedAt`.
- logs `vault_item_restored`.

Purge item:

- requires authentication.
- checks ownership.
- permanently deletes the row.
- logs `vault_item_purged`.

Export authorization:

- requires authentication.
- requires step-up authorization for `export_vault`.
- logs `vault_export_authorized`.
- returns an authorization timestamp rather than dumping secrets directly.

Trust boundary:

- the backend can enforce auth, ownership, step-up, retention, payload shape, and activity logging.
- the backend cannot decrypt or score the actual secret values.
- the client must encrypt correctly before upload.
- this is exactly how a zero-access vault should behave.

## Panels And UX Surfaces

The Personal Vault page is a full work surface, not a single form.

Main visible areas:

- vault sidebar
- search
- filters
- item list
- item row actions
- add/edit modal
- folder modal
- add-to-folder modal
- confirmation dialog
- trash view
- favorites view
- weak password view
- reused password view
- pwned password view

Lazy-loaded parts:

- `VaultRow`
- `VaultFolderModal`
- `VaultAddFolderModal`
- `VaultConfirmDialog`

This keeps the heavy vault page more manageable and reduces immediate render weight for repeated UI pieces.

## Panel-By-Panel Detail

The Personal Vault page is built like a complete product surface.

Header area:

- shows the vault title and action buttons.
- supports add item actions.
- supports selected-item actions when multiple rows are selected.
- exposes bulk delete, restore, purge, and folder actions depending on current view.

Sidebar:

- supports all-items navigation.
- supports favorites.
- supports item-type filters.
- supports weak, reused, and pwned security views.
- supports no-folder view.
- supports folder-specific navigation.
- supports trash view.

Search:

- searches decrypted display fields such as title, username, and SSH fingerprint.
- search happens after client-side decrypt because backend only returns ciphertext for secret fields.
- this gives a better user experience without asking the backend to index plaintext secrets.

Item list:

- renders decrypted rows after unlock.
- shows fallback state when an item cannot be decrypted.
- supports copy actions for usernames, passwords, TOTP codes, SSH values, and other item fields.
- supports row-level favorite toggles.
- supports edit, clone, delete, restore, and purge paths.

Add/edit modals:

- login form stores title, username, password, URL, notes, and TOTP secret.
- note form stores secure note content and note metadata.
- SSH form supports generated Ed25519 key material, public key, private key, and fingerprint.
- card form stores card metadata and sensitive card fields.
- identity form stores profile/autofill identity data.

Folder modal:

- creates named folder groupings.
- folder assignment updates selected items.
- folder movement reuses the existing item envelope where available.
- type-specific metadata is rebuilt and re-encrypted during folder moves.

Confirmation dialog:

- protects destructive actions like delete and purge.
- gives separate flows for moving to Trash vs permanent deletion.
- helps avoid accidental irreversible item removal.

Trash surface:

- lists deleted items separately from active vault items.
- supports restore.
- supports permanent purge.
- makes deletion feel like a real product lifecycle rather than an immediate raw database delete.

## Item Types

The vault supports multiple item types.

Login:

- title/site
- username
- password
- URL
- notes
- TOTP/authenticator key
- folder
- favorite
- reprompt-style metadata

Secure Note:

- title
- note body
- folder
- favorite/reprompt metadata

SSH Key:

- title
- private key
- public key
- fingerprint
- folder
- favorite
- generated Ed25519 key material support

Card:

- card title
- cardholder/card metadata
- CVV/expiry metadata
- folder
- favorite/reprompt metadata

Identity:

- personal identity fields
- email/phone/address style fields
- sensitive identity values
- folder
- favorite/reprompt metadata

Some type-specific metadata is packed into encrypted metadata-style fields with prefixes such as card, identity, note, and SSH helpers. The important point is that these helper payloads are handled on the client side and are part of the encrypted vault experience.

## Item-Type Storage Detail

The code uses the same encrypted field columns for multiple item types, while packing type-specific metadata into encrypted payloads.

Login item:

- `siteEncrypted` stores the title/site.
- `usernameEncrypted` stores username.
- `passwordEncrypted` stores password.
- `urlEncrypted` stores URL when present.
- `notesEncrypted` stores notes when present.
- `totpSecretEncrypted` stores authenticator secret when present.
- item envelope wraps the per-item key.

Secure note:

- title and note body are encrypted.
- note metadata is represented through type-specific metadata helpers.
- folder and reprompt-style metadata are preserved during move/update flows.

SSH key:

- key material is generated in the browser where supported.
- private key is treated as a sensitive vault secret.
- public key and fingerprint support copy/display flows.
- server-side legacy fingerprint storage is being moved away from, with migration logic clearing direct SSH fingerprint storage.
- SSH metadata is encrypted during folder moves.

Card:

- card fields are stored through encrypted vault item payloads.
- card metadata uses a dedicated prefix/helper model in the UI.
- sensitive card values are not sent as raw plaintext to the vault route.

Identity:

- personal identity fields are collected in the identity form.
- identity metadata is rebuilt and encrypted when folder assignment changes.
- this keeps profile/autofill identity information within the vault encryption path.

Security meaning:

- the item-type model is practical because the UI can support many record types without expanding the backend into a plaintext-aware schema.
- the tradeoff is that the client must own parsing, packing, and migration of type-specific metadata.
- that tradeoff is consistent with the zero-access design.

## Filtering And Navigation

The vault UI supports operational filters:

- all items
- favorites
- login items
- cards
- identities
- notes
- SSH keys
- weak passwords
- reused passwords
- pwned passwords
- no folder
- folder-specific views
- trash

The filtering model gives users a practical way to work through security cleanup and vault arrangement.

## Folder System

Folders are a local arrangement layer in the vault UI.

Important behavior:

- folder labels are normalized
- items can be assigned to folders
- bulk add-to-folder actions are available
- folder metadata is protected at rest on the backend with `encryptAtRest`
- the backend decrypts folder labels only for returning item metadata to the authenticated user

Security note:

- folder names are less sensitive than passwords, but still metadata. Protecting folder values at rest is a good hardening choice.

## Trash, Restore, And Purge

Delete flow is not immediate permanent deletion.

Behavior:

- normal delete moves an item to trash with `deletedAt`
- trash view shows deleted records
- restore returns the item to the active vault
- purge permanently deletes
- backend periodically deletes old trashed records after the retention cutoff

This is a practical safety design because accidental deletion is recoverable while permanent deletion remains explicit.

## Bulk Actions

The list supports selecting multiple items.

Bulk operations include:

- add selected items to folder
- restore selected items from trash
- permanently delete selected trash items
- move selected active items to trash

This makes the vault usable for larger real accounts, not just demo data.

## Password Security Analysis

The vault includes local password security evaluation.

Signals include:

- weak password detection
- reused password detection
- context-aware password scoring
- breached password status through pwned-password checks
- filters for weak/reused/pwned items

When a password is known to be breached, save flow can flag a security risk and send risk metadata with the encrypted update/create action. The backend logs the event as warning-level activity without needing plaintext.

Security meaning:

- the user gets actionable cleanup views.
- the backend receives risk metadata, not the actual password.
- weak/reused/pwned views make security work visible inside the vault.

## TOTP Support

Login items support a TOTP/authenticator secret.

The UI includes:

- authenticator key input
- generated/preview code behavior
- copy support for OTP value
- encrypted storage for the TOTP secret

Security meaning:

- TOTP secrets are treated as vault secrets.
- they are encrypted like other sensitive fields.

## SSH Key Support

The vault can handle SSH key items.

The frontend includes helpers for:

- Ed25519 key generation
- OpenSSH private key formatting
- public key formatting
- fingerprint derivation
- copy private key/public key/fingerprint actions

Security meaning:

- SSH keys are first-class sensitive vault items.
- generated private key material stays inside the encrypted vault flow.
- backend avoids keeping SSH fingerprint in a standalone plaintext field for SSH items, moving that metadata into encrypted item data.

## Card And Identity Support

Card and identity items are treated as specialized vault records.

They use type-specific metadata helpers so the UI can show a tailored form while still using the same encrypted vault storage pattern underneath.

Security meaning:

- the system is not limited to password rows.
- it can store broader personal secrets using one consistent encrypted item lifecycle.

## Clipboard Security

The vault copy flow uses a secure clipboard helper.

Important behavior:

- copy actions are centralized through `copyTextToClipboardSecure`
- copied state is tracked per field
- locking clears clipboard purge timer

Security meaning:

- clipboard behavior is handled intentionally instead of random direct copy calls everywhere.
- browser limitations still apply, but the design is aware of clipboard cleanup risk.

## Quick Unlock

Quick unlock is present but controlled.

Important behavior:

- web quick unlock is policy-gated.
- quick unlock requires a valid PIN format.
- quick unlock stores a wrapped payload, not raw vault key plaintext.
- failed quick unlock attempts are counted.
- too many failures clear the quick-unlock payload.
- security preference changes can disable and clear quick unlock.

Security meaning:

- quick unlock is a convenience feature, not a replacement for the master passphrase.
- failure handling reduces persistent local brute-force risk.

## Travel Mode Awareness

The vault page reads travel mode state and filters hidden item IDs out of the normal view.

Security meaning:

- selected sensitive items can be hidden from the main vault experience.
- trash view remains separate.
- travel mode behavior is integrated into visible item filtering.

## Activity Logging

The backend logs important vault events.

Examples:

- vault export authorized
- vault item created
- vault item updated
- vault password changed
- vault item moved folder
- vault item favorited/unfavorited
- vault item deleted
- vault item restored
- vault item purged

Security meaning:

- sensitive vault operations leave an audit trail.
- password-risk events can be logged as warning without exposing plaintext.

## Export Protection

Vault export start is protected with step-up.

The route:

- requires authentication
- requires `requireStepUp('export_vault')`
- logs `vault_export_authorized`
- returns an authorization timestamp

Security meaning:

- exporting all vault data is treated as a high-risk action.
- the backend does not silently allow export without recent extra verification.

## What The Backend Stores

The backend stores:

- encrypted field ciphertexts
- field nonces
- item type
- favorite flag
- protected folder metadata
- item key envelope
- timestamps
- soft-delete timestamp
- activity metadata

The backend should not store:

- raw master passphrase
- raw vault key
- raw item key
- raw password
- raw notes
- raw TOTP secret
- raw SSH private key
- raw card secret
- raw identity secret

This separation is the core trust boundary.

## Database Storage Shape Verified From Schema

The schema supports the whitepaper model with separate storage for account-level wrapped key material, vault records, and per-item envelopes.

`UserKdfMaterial` stores:

- `kdfAlgorithm`
- `kdfSalt`
- `argon2MemoryKib`
- `argon2Iterations`
- `argon2Parallelism`
- `vaultKeyWrappedByMaster`
- `masterWrapNonce`
- `vaultKeyWrappedByRecovery`
- `recoveryWrapNonce`
- `keyVersion`

Security meaning:

- the database has enough material for the client to derive/unwrap locally after the right secret is provided.
- the database does not need the raw master passphrase.
- the database does not need the raw vault key.
- recovery and master unlock paths are represented as wrapped key material, not direct plaintext key storage.

`VaultPassword` stores:

- item owner ID
- encrypted title/site field and nonce
- encrypted username field and nonce
- encrypted password/secret field and nonce
- encrypted TOTP secret field and nonce
- encrypted URL field and nonce
- encrypted notes field and nonce
- item type
- favorite flag
- folder field protected at rest
- creation/update timestamps
- `deletedAt` for trash lifecycle

Security meaning:

- the core item contents are stored as ciphertext.
- non-secret workflow fields are still visible enough for server-side lifecycle work.
- deletion is reversible until purge or retention cleanup.

`VaultItemKeyEnvelope` stores:

- `vaultItemId`
- `itemEncVersion`
- `wrappedItemKey`
- `itemKeyWrapNonce`

Security meaning:

- each item can have a separate random item key.
- the item key is itself encrypted before storage.
- the backend can persist and return the envelope, but cannot use it without the client-side vault/root key bytes.

`UserKeyEnvelope` stores migration-friendly root-key envelope fields:

- `kdfVersion`
- `argonProfileVersion`
- `wrapVersion`
- `migrationState`
- `wrappedRootKeyByUnlock`
- `unlockWrapNonce`
- `wrappedRootKeyByRecovery`
- `recoveryWrapNonce`

Security meaning:

- the system has space for key hierarchy migration and future wrapping upgrades.
- root-key style fields align with the whitepaper's account-root direction.
- older and newer wrapping paths can coexist while migration completes.

## Whitepaper Alignment Verdict

What is fully real right now:

- client-side encryption is implemented, not just described.
- AES-GCM field encryption exists.
- Argon2id-derived unlock/wrap flow exists.
- per-item item key envelope flow exists.
- HKDF domain labels exist for vault item wrapping and other domains.
- backend CRUD routes store ciphertext and envelopes.
- backend routes enforce authentication and ownership.
- export-start requires step-up.
- lock clears active sensitive state in the frontend context.
- quick unlock has a local encrypted payload and failure clearing.
- item forms cover login, secure note, SSH key, card, and identity records.
- trash, restore, purge, clone, favorites, search, filters, folders, and risk views are implemented.

What is intentionally not possible by design:

- backend cannot prove the decrypted title is correct.
- backend cannot inspect whether a password is weak after encryption.
- backend cannot recover plaintext without user-side key material.
- backend cannot decrypt a vault item just because it has database access.

What still needs real-world caution:

- unlocked browser state is sensitive.
- clipboard cleanup is best-effort.
- malicious extensions can still be dangerous.
- screen recording or endpoint malware can still expose displayed secrets.
- external cryptography review would increase trust.

Final cross-check:

- Whitepaper claim: "backend should not learn vault plaintext."
- Code result: implemented correctly for Personal Vault item storage and normal CRUD flow.
- Whitepaper claim: "client performs vault encryption/decryption."
- Code result: implemented in `vaultCrypto.ts`, `VaultKeyContext.tsx`, and `Vault.jsx`.
- Whitepaper claim: "quick unlock should be local and limited."
- Code result: implemented with session-only payload, PBKDF2 wrapping, HKDF quick-wrap domain, and max-failure clearing.
- Whitepaper claim: "export should be protected."
- Code result: implemented with `requireStepUp('export_vault')`.

## Security Controls Matrix

| Area | Implemented control | Why it matters |
| --- | --- | --- |
| Vault unlock | Argon2id-derived unlock/wrap keys | Raises cost of offline guessing against wrapped key material |
| Vault key storage | wrapped vault/root key material | Database storage alone should not expose raw vault key |
| Item encryption | AES-GCM encrypted fields | Provides confidentiality and tamper detection for vault fields |
| Item isolation | per-item random item keys | Limits design dependence on one direct field-encryption key |
| Key derivation | HKDF domain labels | Prevents sharing, metadata, quick unlock, and vault item keys from collapsing into one domain |
| Backend storage | ciphertext plus nonce fields | Backend can persist records without reading secrets |
| Backend validation | base64 and envelope validation | Rejects malformed encrypted payloads early |
| Authorization | user-scoped reads and writes | Prevents one signed-in user from touching another user's vault rows |
| Export | step-up required before export authorization | Treats full vault export as a high-risk action |
| Lock | clears key state and caches | Reduces exposure after the user locks the vault |
| Quick unlock | session-only encrypted payload and failure clearing | Keeps convenience local and bounded |
| Clipboard | secure copy helper plus purge timer | Reduces accidental long-lived clipboard exposure |
| Trash | soft delete, restore, purge, retention cleanup | Protects against accidental deletion while preserving permanent deletion option |
| Activity | event logging for sensitive flows | Gives visibility into vault changes and risky actions |
| Risk cleanup | weak/reused/pwned filters | Gives users practical security-maintenance workflows |

## Threat Model Fit

Strongly handled:

- stolen database rows expose ciphertext instead of plaintext vault secrets.
- backend logs should not need raw vault secrets for normal item operations.
- one user's authenticated vault route calls are scoped away from another user's items.
- malformed encrypted payloads are rejected before storage.
- full export cannot start without the step-up gate.
- lock clears live client key state.

Partially handled:

- compromised browser session while the vault is unlocked.
- malicious browser extensions.
- operating-system clipboard history and clipboard managers.
- screen capture or remote desktop while secrets are visible.
- shoulder surfing.
- external service outage during pwned password checks.

Not solved by software alone:

- a fully compromised endpoint can read what the user can read.
- a user choosing a weak master passphrase still reduces practical security.
- a malicious dependency inside the runtime could attack client-side secrets.
- no self-written cryptographic system should be considered complete without external review.

This does not make the system weak. It means the whitepaper's scope is realistic: server compromise is the main zero-access promise, while endpoint compromise remains a separate class of risk.

## Why The System Feels Real

The system feels real because it has implementation depth across several layers:

- the UI has multiple item types and real operational views.
- backend routes enforce ownership and encrypted-field validation.
- modern items require item key envelopes.
- soft-delete/restore/purge is implemented.
- export authorization requires step-up.
- activity events are emitted.
- password security and breach visibility exist in the UI.
- vault key lifecycle is centralized in `VaultKeyContext`.
- crypto helpers cover bootstrap, unlock, recovery reset, master rotation, profile upgrade, field encryption, item envelope creation, and item key unwrap.
- regression tests exercise encrypted vault behavior.

This is much stronger than a basic password CRUD app.

## Current Strengths

Strongest engineering points:

- zero-access architecture direction
- per-item key envelope model
- Argon2id and AES-GCM crypto baseline
- HKDF domain separation
- authenticated backend routes
- ownership checks on item updates/deletes
- encrypted field validation
- protected folder metadata at rest
- step-up protected export
- activity logging
- quick unlock failure clearing
- trash/restore/purge lifecycle
- password risk cleanup views
- SSH, card, identity, note, login support

## Current Risks And Practical Limits

No vault system is magic. These are the important limits to keep in mind:

- if the user's device is fully compromised while the vault is unlocked, local plaintext can be exposed.
- browser clipboard cleanup has platform limitations.
- browser memory cannot provide hardware-grade secret isolation.
- password breach checks depend on external availability and client-side handling.
- very large vaults may need more performance profiling around decrypt, filtering, breach checks, and list rendering.
- metadata minimization can always be improved further.
- a third-party cryptography audit would increase confidence.

These are normal production-hardening concerns, not signs that the system is fake.

## How To Make It More Powerful

Future hardening ideas for only the Personal Vault:

1. Add a dedicated manual E2E checklist for locked/unlocked vault, item CRUD, trash, restore, purge, export, quick unlock, TOTP, SSH key, card, and identity flows.
2. Add browser automation tests that verify vault rows decrypt correctly after unlock and fail safely when locked.
3. Add performance measurements for large vaults, such as 1k, 5k, and 10k encrypted items.
4. Add a vault metadata minimization pass to review which non-secret fields are still visible server-side.
5. Add explicit UI indicators for item encryption version and migration state in a debug-only support view.
6. Add stronger import/export test coverage around step-up, encrypted export package handling, and clipboard/download safety.
7. Add external security review for `vaultCrypto.ts`, `VaultKeyContext.tsx`, `quickUnlockPin.ts`, and `backend/routes/vault.js`.
8. Add hardware-backed local key protection where platform APIs allow it.
9. Add more test cases for quick unlock failure clearing and preference-driven quick unlock disable.
10. Add accessibility QA for all vault modals and row actions.

## Regression And Test Evidence

Existing test coverage confirms important parts of the Personal Vault security model.

`backend/tests/vault-encryption-check.js` verifies:

- registration accepts client-generated KDF material.
- login returns KDF material needed for local unlock.
- the test can unwrap vault key material from the master password.
- the test creates a per-item envelope.
- item fields are encrypted before create.
- backend create accepts ciphertext and item envelope fields.
- vault list returns encrypted payloads.
- test-side decrypt recovers expected site and password only after item key unwrap.
- HKDF domain separation produces different keys for `sharing`, `metadata`, and `vault-item`.
- item key unwrap fails when using the wrong HKDF domain key.

`backend/tests/integration-hardening-check.js` includes:

- encrypted vault item setup.
- export-start checks.
- negative coverage around raw/plaintext style payloads in hardening flow.

What this proves:

- the implementation is not just visual UI.
- ciphertext round-trip is covered.
- per-item envelope behavior is covered.
- domain separation has regression protection.
- export authorization has test attention.

What still deserves more tests:

- quick unlock failure clearing.
- locked vault UI save prevention.
- clipboard purge timing.
- trash restore and purge from the browser UI.
- card, identity, SSH, and note encrypted round-trips.
- very large vault performance.
- folder move encryption for every item type.

## Verification Checklist

Recommended commands:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\backend
npm.cmd test
```

Focused vault check:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\backend
node tests/vault-encryption-check.js
```

Frontend build:

```powershell
cd C:\Users\CHIRAG\Downloads\ZeroKey\frontend
npm.cmd run build
```

## Final Personal Vault Assessment

The Personal Vault is a serious, security-oriented implementation. It has real encrypted storage, local key control, per-item key wrapping, operational vault UI, backend lifecycle routes, risk views, and validation tests.

It is powerful because it combines user-facing vault usability with a meaningful zero-access security boundary. The next level is not basic feature completion; the next level is production confidence: bigger E2E coverage, external audit, performance profiling, and deeper metadata minimization.
