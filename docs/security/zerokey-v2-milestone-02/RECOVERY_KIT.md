# Encrypted Recovery Kit v1

Signup can prepare an encrypted `.zkr` file and download it through an explicit browser action. Selecting and authenticating the saved file must produce both keys from the current registration before the digital backup path unlocks account setup. Manual backup still requires acknowledging custody and entering both saved keys. The standalone offline reader can open a saved file later without a session. Signup binds the check to the current prepared keys. The standalone reader authenticates the file and displays its keys locally.

## File format

| Offset | Size | Field |
| ---: | ---: | --- |
| 0 | 8 | ASCII `ZKRECKIT` magic |
| 8 | 1 | Format version `1` |
| 9 | 1 | Suite `1` |
| 10 | 16 | Fresh random Argon2 salt |
| 26 | 12 | Fresh random AES-GCM nonce |
| 38 | 59 | Encrypted payload |
| 97 | 16 | AES-GCM authentication tag |

Suite 1 fixes Argon2id v19 at 65,536 KiB, three passes, one lane and a 32-byte result. It passes the UTF-8 string `zerokey:recovery-kit:v1` as Argon2 associated data. The independent protection passphrase is encoded as UTF-8 without normalization. All 38 header bytes are additional authenticated data for AES-256-GCM. The reader validates exact length, magic, version and suite before derivation. File bytes cannot choose the KDF work factors. [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html) · [NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final)

The plaintext holds a canonical 32-character `AK`-prefixed Account Secret Key and the 27-character grouped Recovery Key issued by current signup. The first release covers the signup workflow and preserves the existing offline profile verifier for historical envelopes. The kit has no email, vault root, item key, server credential or MFA secret field. The V1 profile must stay readable if a later version adds other formats. OpenPGP supplies an interoperable general message format. The fixed-length ZeroKey envelope uses the existing provider and Web Crypto stack while keeping input framing and KDF work bounds explicit. [OpenPGP specification](https://www.rfc-editor.org/rfc/rfc9580.html)

Kit protection is limited by the entropy of the independent passphrase. Someone with the file can attempt guesses offline. A new signup kit requires at least 20 non-edge characters and a local strength score of 4 out of 4, and rejects reuse of the master passphrase or either recovery credential. Use a randomly generated phrase and keep it apart from the file, somewhere available without signing in to ZeroKey. Opening still uses the exact original UTF-8 bytes. The kit contains credentials needed for recovery. A separate encrypted vault export holds item records.

Existing-account kit creation would require fresh authorized Personal Vault access, locally supplied original Account and Recovery Keys, and verification that the two existing envelopes authenticate the same root before offering the saved-file workflow. The server neither holds nor returns the recovery secret. When an original recovery credential is unavailable, offering a replacement calls for the existing explicit authorized credential-rotation process, with its own confirmation and verified new backup. Existing-account creation and key lifecycle are separate from direct V1 signup custody. No rollout or new account credential format is part of this change.

## Offline reader and verification

The source build generates `recovery-kit-reader.html` as a separate static asset. The reader opens kits from a top-level local file with Web Crypto available. The inline script and styles have content hashes in a CSP that disallows network connections, workers and form submission. Passphrase fields are cleared before derivation and displayed keys are cleared on retry, Clear or page hide. Clear invalidates a pending result and the Open button remains disabled until that job settles. The HTML checksum belongs in the release manifest or another trusted distribution channel.

Node native Argon2id and AES-GCM verified both directions against the application codec. Wrong passphrases, tampered salt, nonce or ciphertext, malformed authenticated keys, unsupported versions/suites, truncation and oversize were rejected. Headless Edge and Chrome opened an independently generated `.zkr` fixture via the `file:` reader, rejected a wrong passphrase, suppressed a pending result after Clear, and cleared opened keys on page hide. Both observed zero loaded resources and zero storage entries. The tested reader's SHA-256 is `976438dd9acb7bd675ae6b4bdb525af7a388378353751de067ac13dde831c56c`.

The signup browser fixture used the production file codec with a stubbed registration endpoint. Manual confirmation passed at the desktop viewport. At the mobile-sized viewport, preparing a kit and opening a different kit both kept account setup gated. Reopening the matching kit enabled one registration. The recovery profile upgrade and interrupted commit regressions passed with the shared worker entry point. [Test results](../../../TEST_RESULTS.md)

Later full tests used the actual application and disposable PostgreSQL. Encrypted and manual signup, wrong-file and passphrase rejection, offline-read credentials, fresh MFA, item encryption/decryption, interrupted signup/reset and recovery after profile upgrade passed. The Chrome offline reader used the matching staged artifact with SHA-256 `3d8ff4b9f2bcdc2e116065ebed1eb705a43936426607dea7138b56543d8d42d2`. [Disposable WASM lifecycle receipt](../../../runtime/milestone-02-matched-openpgp-a6fc4c987775433b93ffad43fda59cc5/browser-lifecycle-result.json) · [Tested standalone reader](../../../runtime/milestone-02-recovery-kit-oagPYU/ZeroKey-Offline-Recovery-Kit.html)

The shared-profile build repeated the lifecycle on disposable PostgreSQL. The parser corpus rejected all 2,550 single-byte substitutions in the fixed magic, format and suite fields and 177 wrong file lengths before passphrase validation. That candidate's standalone reader and its Firefox-tested reader matched SHA-256 `bd274bf792dddc8acffb3bb7cbf40096bc77ee0a2abcf9a0717f4540017c5f01`. Firefox 153.0 passed file opening, wrong passphrase, clear during derivation, page-hide cleanup and a no-network run. The separate Edge/Chrome evidence covers earlier builds. [Disposable lifecycle receipt](../../../runtime/milestone-02-shared-contract-pg-4aee76a19fd04d0db2648b18ed16d646/browser-lifecycle-result.json) · [Shared-profile reader](../../../runtime/milestone-02-recovery-kit-RBJdTs/ZeroKey-Offline-Recovery-Kit.html)

The current package reader has SHA-256 `39299a242620883f600d70509755243dfaa5894678405cc8f881d84373030151`. Firefox 153.0 and Windows WebKit 26.5 ran the exact staged HTML with its original content security policy. Firefox used browser offline mode. The WebKit fixture blocked HTTP requests while allowing local-file navigation. Both opened an independently generated file, rejected the wrong passphrase, cleared cancelled and page-hide results, and observed empty or unavailable storage, zero loaded resources and zero network requests. This HTML is the same artifact covered by the synthetic release signing receipt. Safari and physical mobile qualification remain open. [Packaged reader](../../../runtime/milestone-02-final-engineering-stage-353cc78301fd4022ae4ecf803ab44459/frontend/dist/recovery-kit-reader.html) · [Signature qualification](../../../runtime/milestone-02-package-trust-4eaa8fec93d24a57b9df093683001d75/synthetic-qualification.json)

### Independently verified reader delivery

The release verifier takes the actual reader, a signed manifest, a detached 64-byte Ed25519 signature, the public SPKI PEM, and trusted values for the release ID and the SHA-256 fingerprint of the signer's DER SPKI. Obtain the expected fingerprint and release ID from a separately authenticated distribution channel before opening the reader. The signed UTF-8 JSON has fields `version` (1), `release`, `artifact` (`recovery-kit-reader.html`), `bytes`, and lowercase `sha256`. Sign the exact manifest bytes using the approved release signer.

```text
node scripts/verify-recovery-kit-release.mjs --reader recovery-kit-reader.html --manifest manifest.json --signature manifest.sig --public-key release-signer.pem --fingerprint <trusted-fingerprint> --release <trusted-release-id>
```

The test qualified the verifier against the built reader using an ephemeral fixture signer. The verifier rejects a different release ID, altered reader, altered manifest, malformed signature and a substituted public key. A real release still needs the approved signing identity and independent trust distribution. [Verifier](../../../scripts/verify-recovery-kit-release.mjs)
