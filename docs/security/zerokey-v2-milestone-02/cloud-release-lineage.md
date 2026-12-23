# Milestone 02 cloud release lineage

**Local lock update, 24 December.** Cloud testing remains paused. The historical `codespaces-fix` examples apply to the earlier lock pair. For the [new local checkout](PREFERENCES_RUNTIME.md#dependency-findings), run `node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs check-current local-m02-e4eb345-79a550a` to verify the actual files. Only after separate authorization and synchronization, the corresponding stage command is `bash scripts/cloud/run-m02.sh stage local-m02-e4eb345-79a550a`. Bare stage still checks historical inputs. New packages require new receipts.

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

The active cloud variant is `codespaces-fix`. It preserves the first-patch frontend bytes and Prisma 7.4.2. The backend lock adds the three required Studio peers and their two development-only dependencies. The earlier first-patch, second-patch and Noble variants retain their recorded Windows release digests. The active variant has its own manifest and lock digests and will receive a separate Linux package inventory after staging. [Noble 2.4.0 qualification](NOBLE_2_4_0_QUALIFICATION.md)

The materializer accepts the original first-patch or current cloud inputs. It reconstructs historical files byte for byte, verifies the recorded SHA-256 values, and writes to a fresh ignored `runtime/` directory. The retained variants record the original peer-incomplete backend graphs. Use the active cloud variant for a strict clean installation. [Lock materializer](cloud-release-lineage.locks.mjs)

```sh
node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs verify
node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs check-current codespaces-fix
node docs/security/zerokey-v2-milestone-02/cloud-release-lineage.locks.mjs materialize second-patch
```

Use a dedicated clean Linux checkout of the reviewed source for the new package. The cloud runner installs and generates the backend under Node 22.18.0 and builds the frontend and stages the package under Node 24.23.0. It verifies the Rust candidate and ESM rollback, and produces a CycloneDX SBOM for each project before recording the package inventory. Correlate test receipts with that Linux inventory. [Build and fixture procedure](CLOUD_QUALIFICATION.md)

A Linux rebuild receives a separate release identity. The dependency files can match historical Windows lockfile bytes while platform-specific dependencies, native artifacts, Node and the final package inventory differ. Use a compatible Windows x64 host with the pinned Windows Node executable and retained package for each exact Windows gate. Treat the four recorded memory preflights and both patch HTTP smoke results as their original evidence. All six Windows browser lifecycle outcomes remain pending.

## Transfer retained packages

Keep package trees, installed dependencies, Windows binaries and raw runtime receipts outside Git. When exact historical bytes are required on an authorized Windows host, use an approved private artifact channel with a named recipient and short retention. The manifest's `directory` and `evidence` fields refer to the owner’s local archive.

1. Inspect the exact archive members before transfer. Run the existing redacting secret scanner and verify that the archive has no databases, owner recovery materials, private signing keys, secrets, machine profiles or raw logs. Verify the local inventory and record a separate archive SHA-256.
2. Transfer the archive and its expected digest through approved channels. On the Windows host, verify the archive hash and runner inventory pin, then run `node scripts/stage-crypto-release.mjs --verify <package-directory>` with the recorded Windows Node executable. Use the full signature and independent trust inputs when authenticating a signed release.
3. Run the exact Windows track against a disposable local PostgreSQL database. Preserve a sanitized receipt with the package inventory, served entry and fixture hashes, the platform and runtime, and the observed outcome. Keep the gate blocked if the exact package, trusted transfer or compatible Windows infrastructure is unavailable.
