# Milestone 02 cloud release lineage

The manifest records six Windows browser qualification tracks and five retained packages. `website-rust` and `website-esm` select different frontend entries from the same 43,742-file package. Each track has its own browser acceptance gate. [Release manifest and lock variants](cloud-release-lineage.json) · [Operational acceptance](OPERATIONAL_ACCEPTANCE.md)

| Track | Retained files | Noble version | Selected entry |
| --- | ---: | --- | --- |
| `website-rust` | 43,742 | 2.0.1 | `frontend/dist/index.html` |
| `website-esm` | 43,742 | 2.0.1 | `rollback-dist/index.html` |
| `noble-candidate` | 44,649 | 2.4.0 | `frontend/dist/index.html` |
| `noble-rollback` | 44,389 | 2.0.1 | `frontend/dist/index.html` in the complete incumbent package |
| `patched-candidate` | 44,074 | 2.0.1 | `frontend/dist/index.html` |
| `second-patched-candidate` | 44,075 | 2.0.1 | `frontend/dist/index.html` |

The inventory SHA-256 identifies the manifest bytes. The staging verifier compares the inventoried file contents, Node executable, Node version, OS and architecture. The selected entry and reader hashes identify those files. The readback hash identifies the WASM asset even when asset retention places it in the ESM rollback tree. The ESM browser receipt must show zero readback worker requests. Both patch tracks require the current and historical restored items to decrypt after fresh MFA. These are local integrity records. Browser acceptance, an authenticated release signature and the historical build commit need their own evidence. Each retained inventory fingerprints shipped source files. Its complete source commit is unrecorded. [Inventory verifier](../../../scripts/stage-crypto-release.mjs) · [Windows track runner](../../../scripts/run-m02-browser-qualification.ps1)

## Reconstruct dependency inputs

The active frontend and backend lockfiles match `first-patch`. The `second-patch` variant contains six additional development dependency replacements. Keep it in a disposable candidate checkout. The `noble-2.4.0` variant also changes the Noble dependency declaration in both package manifests. [Noble 2.4.0 qualification](NOBLE_2_4_0_QUALIFICATION.md)

Use the following commands from a checkout containing the verified first-patch base. The materializer reconstructs byte-identical frontend and backend manifests and lockfiles under a fresh ignored `runtime/` directory. It checks both the base and reconstructed SHA-256 values before writing. [Lock materializer](cloud-release-lineage.locks.mjs)

```sh
node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs verify
node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs materialize second-patch
```

Use the resulting files in a dedicated, clean Linux build checkout of the reviewed source. Record its Git commit and the materialized lock hashes. Use Node 24.23.0 and locked `npm ci` installs for both projects. Build the Rust readback candidate with `ZEROKEY_RUST_VAULT_READBACK=candidate npm --prefix frontend run build:secure`. For the ESM build, unset `ZEROKEY_RUST_VAULT_READBACK` and run `npm --prefix frontend run build:secure`. Preserve each dist before building the next. Use the checked-in WASM artifact and verify its expected digest. Stage only with the build checkout's matching dependency locks and generated PostgreSQL client. Record the Linux Node executable checksum, OS and architecture, compiler inputs, both lockfile digests, artifact inventory and SBOM, then correlate test receipts with that inventory. [Build and fixture procedure](OPERATIONAL_ACCEPTANCE.md)

A Linux rebuild receives a separate release identity. The dependency files can match historical Windows lockfile bytes while platform-specific dependencies, native artifacts, Node and the final package inventory differ. Use a compatible Windows x64 host with the pinned Windows Node executable and retained package for each exact Windows gate. Treat the four recorded memory preflights and both patch HTTP smoke results as their original evidence. All six Windows browser lifecycle outcomes remain pending.

## Transfer retained packages

Keep package trees, installed dependencies, Windows binaries and raw runtime receipts outside Git. When exact historical bytes are required on an authorized Windows host, use an approved private artifact channel with a named recipient and short retention. The manifest's `directory` and `evidence` fields refer to the owner’s local archive.

1. Inspect the exact archive members before transfer. Run the existing redacting secret scanner and verify that the archive has no databases, owner recovery materials, private signing keys, secrets, machine profiles or raw logs. Verify the local inventory and record a separate archive SHA-256.
2. Transfer the archive and its expected digest through approved channels. On the Windows host, verify the archive hash and runner inventory pin, then run `node scripts/stage-crypto-release.mjs --verify <package-directory>` with the recorded Windows Node executable. Use the full signature and independent trust inputs when authenticating a signed release.
3. Run the exact Windows track against a disposable local PostgreSQL database. Preserve a sanitized receipt with the package inventory, served entry and fixture hashes, the platform and runtime, and the observed outcome. Keep the gate blocked if the exact package, trusted transfer or compatible Windows infrastructure is unavailable.
