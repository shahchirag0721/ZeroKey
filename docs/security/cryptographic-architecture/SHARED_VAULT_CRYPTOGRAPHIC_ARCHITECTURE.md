# Shared vault cryptographic architecture

## Working pieces and boundary

1. Organization access is represented separately from personal authentication. The database has membership, vault, permission, versioned items, access grants, organization sessions and continuity-package records. Public-key directory and audit evidence use additional metadata/anchors. [Source: backend/prisma/schema.prisma:421–699; keyTransparency.js:163–311, 434–476.]
2. The newer browser helpers generate member Ed25519 and X25519 pairs. Private serialized keys are encrypted with supplied vault routines and stored in IndexedDB, with public keys enrolled through an authenticated request. Canonical signatures bind organization/member, purpose and prior fingerprint. A local self-key conflict fails rather than replacing an existing key. [Source: organizationIdentity.ts:28–134; organizationSharedKeyCrypto.ts:92–155; orgs.js:15133–15312.]
3. Secure grant helper accepts a Shared Vault Key, then derives an ephemeral X25519/HKDF/AES-GCM wrapper and signs the grant. The recipient opening helper verifies member/issuer/grant bindings, fingerprints and issuer signature before decrypting. Server own-grant retrieval scopes active membership and the authorized grant, checks envelope shape and verifies issuer signature. [Source: organizationSharedKeyCrypto.ts:160–291; organizationIdentity.ts:136–175; itemEnvelopeV3.js:324–511; orgs.js:13020–13094.]
4. The normal browser item writer is unconditionally disabled. Existing v3 items can be read through a historical password-derived compatibility key. The current reader uses AEAD and binding checks, but follows the old derivation rather than consuming the newer secure recipient grant. Main UI consumers for the new identity enrollment and secure grant helpers were not found. Normal shared writes and full multi-member read-after-write are therefore open. [Source: VaultKeyContext.tsx:133–145, 373–405; hooks/useOrganizationItemCryptoRuntime.ts:302–406.]
5. The backend has item/grant validation, signature checks, monotonic versions, rotation job routes and offboarding/leave actions. Admin and direct Org policy enforcement must be assessed at their respective routes. Historical password-derived wrapping and old placeholder signatures are not retroactively repaired by installing new components. [Source: itemEnvelopeV3.js:54–323, 512–542; orgs.js:13096–13726, 15605–16537, 17199–17254, 18566–18807.]

| Layer | Status | Evidence |
|---|---|---|
| Grant Ed25519 and X25519 primitive | IMPLEMENTED AND VERIFIED, fixture scope | Fresh verify-organization-grant.mjs passed browser-style wrap/open and server signature verification. |
| Envelope validation, ledger and security spine | IMPLEMENTED AND VERIFIED, fixture scope | Fresh org-v3-security-foundation-check.js passed. |
| Normal shared-item encryption | DISABLED | Hook returns canEncryptSharedItems=false and write call rejects. |
| Historical v3 read | LEGACY | Personal password-derived HKDF key retained for compatibility. |
| Full two-member grant consumption, write, read and offboard with genuine new encryption | PARTIALLY IMPLEMENTED | Helper and API exist; normal runtime wiring missing. Latest broader backend run remained mixed. |
| Hosted external anchor, revocation deployment and recovery | IMPLEMENTED BUT UNVERIFIED at hosted scope | Source/reference operations exist. Hosted independent witness, workers, restores and real members were outside current verification. |

## Rotation and removal

Version state is not itself proof that bytes were securely re-encrypted. Rotation start/resume/executor/commit manage versions and job state, and offboarding can change membership, revoke sessions or grants and require rekey. A cryptographic cutoff requires a fresh SVK for new items, verified grants only to retained members, and verification that clients write with the new generation. Retained members can only open old versions for which they retain suitable grants/keys, or after compatible rewrapping/re-encryption. The live product path has not established these conditions end to end. Older snapshots and decrypted content retained by a removed member cannot be recalled. [Source: orgs.js:15605–16537, 18566–18807; useOrganizationItemCryptoRuntime.ts:334–406; TEST_RESULTS.md:168–179.]

Server-side AES wraps organization metadata and some inner ciphertexts, including item fields, grants and continuity storage. Removing the outer layer does not itself recover a correct inner recipient key, but old organization item derivation needs a separate assessment. OrganizationRootKey versions on runtime contracts are not evidence that a new randomly provisioned organization root is in ordinary use. See [organization diagrams](CRYPTOGRAPHIC_ARCHITECTURE_DIAGRAMS.md).
