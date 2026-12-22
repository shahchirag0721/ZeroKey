# M02 local qualification notes

This is local evidence for the qualification checkout based on `453bd86`. M02 remains **ACTIVE / HOLD**. The exact incoming 14-file diff was saved under the ignored `runtime/m02-offline-084b1bde58d5402094e7096f00cbce49` directory as `prior.patch`. Its SHA-256 is `dcbd376a7d08fbe08201a4556c00de8c2b3b685fcedc6925a10f05d2605c682d`. The temporary index reproduced reviewed tree `11e35f464c250ec5b4e3233e2140a175e8163efe`. Original logs, owner checkout, cloud receipts, protected environments and production configuration were left in place.

## Focused HTTP regressions

The previous 85 covered method and template pairs came from eight retained reports. Of the other 185, eight were already in the separate 18-observation public receipt `runtime/m02-remaining/api-public.json` in the full checkout. The earlier public failure log predates that successful receipt. We reused only the eight distinct missing pairs. No duplicate observations are added to route counts.

The new [fixture](../../../backend/tests/api-m02-focused.js) and [case inventory](../../../backend/tests/fixtures/m02-route-cases.json) cover 177 additional pairs. The inventory lists a case number, canonical method and path, expected HTTP status, expected field or error code, and any required step-up action. Case IDs retain gaps where public results were reused. To run a previously untested or changed case locally, select up to 12 distinct IDs with `node backend/scripts/run-disposable-sqlite.js api-m02 <ids separated by spaces>`. Use Node 22.18.0 with the matching SQLite binding, generated Prisma client and a clean test shell. Run serially with available memory. No credentials, real DB URL or provider account are needed.

- The launcher creates and attests a fresh SQLite file for each batch. The app listens on loopback. Actors, tenant records and session CSRF tokens are synthetic. Admin step-up enforcement stays enabled. The scoped fixture helper grants the exact action after the denial check. This is independent of user MFA ceremony verification.
- The 153 org-scoped cases checked a nonmember session against the synthetic owner's tenant (404 `ORG_NOT_FOUND`) and then the local owner contract. This leaves the full member-role and populated-data matrix open. Eighty-six cases exercised scoped step-up. Synthetic password-range responses replaced external requests. Billing and provisioning cases used local defaults. Each receipt is emitted after checking the other tenant row and activity count.
- The [185-row ledger](FOCUSED_API_RESULTS.csv) reconciles 85 Organization, 74 Admin and 26 other cases. Each row identifies its primary observation. The public digest covers the original file. New digests cover the UTF-8 JSON result line without its newline. The private batch logs live beside the backup. Only cases with passing assertions emitted observations. A per-case failure sets the process exit code to 1. A successfully recorded sibling reflects its own assertions only. Those batches remain failed. The ledger retains 102 passing observations from mixed batches and 75 from clean batches, with all failed case IDs subsequently resolved in focused follow-ups. No wholesale suite replay was done.
- Among 177 new cases, primary results were 71 HTTP 200, three 201, 59 400, 37 404, three 409 and four 503. The latter four are required unsigned-export refusals. IDs 6, 11, 40 and 51 also require a signed 200 response and signature verification using an ephemeral fixture secret before emitting the primary 503 observation. The additional assertions are in the harness, with only the primary status serialized in JSON.
- The combined union now covers **270/270 in focused scope**. A negative validation or unavailable-service test proves only that branch. Every route retains partial overall status until all applicable positive, negative, storage, role, concurrency, isolation and fault dimensions are individually verified. No live provider operation or deployed access is inferred.

### Application fixes

1. The SQL incident reader converted a missing result into an empty input for the creation normalizer, which generated a new incident ID. The unknown-incident SIEM correlation endpoint returned 200. The [row decoder](../../../backend/admin/adminIncidentService.js) now returns null for missing rows or absent IDs. Assignment, event append, correlation and status handlers now return `ADMIN_INCIDENT_NOT_FOUND` (404) for a missing case. An existing synthetic case resolves under the correct tenant and is absent under the other tenant.
2. Incident and compliance export returned generic 500 on missing signing configuration. Access review used the same error path. [Admin exports](../../../backend/routes/admin.js) now report service unavailability (503), consistent with the audit endpoint, and never return an unsigned artifact. Unknown reviews still follow the earlier 404 path. No key material was written to a receipt.

The remaining initial mismatches were test expectations or setup, including default record creation, valid structured verification failures, shared reusable step-up actions and actual domain error codes. These corrections were confined to the fixture.

## Historical compatibility

- Node 24.23.0 ran `frontend/scripts/verify-historical-compatibility.mjs`. Rust 1.94.1 ran the three new integration cases with `cargo +stable test --offline --locked --manifest-path crypto/Cargo.toml -p zerokey-crypto-core --test historical_compatibility -- --test-threads=1`. Both consumed the same 12 synthetic examples. Coverage includes Unicode uppercase expansion, combining marks, ECMAScript whitespace, legacy recovery keys, V1 versus V2 item nonce and write policy, V1 archive field bytes, and UTF-16 JSON ordering with lone surrogate escapes.
- Node 24.23.0 ran all three [archive checks](../../../frontend/scripts/verify-m02-archive-readback.mjs) with `node frontend/scripts/verify-m02-archive-readback.mjs`. An initial pass was followed by a focused check of the strengthened assertions in each group. The groups can also be selected by name.
- `recoveryProfiles` checked 7, 8, 13, 64 and 65-byte salts, unpadded Base64, recovery-only V0, generation constraints, a non-aligned 8,193 KiB legacy profile and the V1 262,144 KiB ceiling. This is metadata admission evidence. No 256 MiB allocation is implied.
- `archivedGrants` verified both historical and secure-wrap V3 grant signatures and preserved UTF-16 code units and the original serialized fields. Wrong organization, vault or member bindings were rejected. Requiring secure wrap excluded the old format. NFC substitution and damaged UTF-8 copies did not verify. The existing Node host converts undecodable input to replacement characters. The strict Rust reader rejects malformed bytes. Preserve original bytes and keep host authority until the compatibility decision is independently reviewed.
- `archivedBackup` independently constructed a synthetic encrypted V1 export using the format from `a549135:frontend/src/pages/dashboard/ImportExport.tsx`. Argon2id used 32,768 KiB, two iterations and one lane with a 16-byte salt. AES-256-GCM used a 12-byte IV. The current reader decrypted five complete records (login, card, identity, note and SSH key), including multilingual strings, timestamps and identifiers. The unknown format version was rejected.
- This adds concrete examples to [previous interoperability evidence](SHARED_RUST_CORE.md). No owner data was read. Independent historical representativeness, policy edge cases, exact release MFA and restore decryption, and supported devices remain open. No parser policy, write requirements, fallback or cryptographic parameter changed.

## Dependency dispositions

The [78-ID review](DEPENDENCY_REVIEW.csv) reconciles the retained second-patch advisory report, bulk response and exact parent constraints in the full checkout's `runtime/m02-deep-completion/npm` directory. There were 65 backend and 15 frontend development-classified matches, two IDs shared by both apps. The 78 distinct IDs comprised 22 high, 51 moderate and five low. The reviewed versions and paths also appear in the qualification locks. The CSV records a representative parent constraint per application. Terms such as "outside range" refer only to the listed retained range. This was an offline comparison against the recorded data. It provides neither an up-to-date audit of the replacement graph nor proof of reachability.

The [candidate builder](../../../scripts/prepare-m02-dev-candidate.mjs) applies a [digest-checked delta](dev-lock-delta.json) in a fresh ignored directory. It carries the prior six updates forward. The source lock digests are inputs to the existing [release preparation](../../../scripts/prepare-m02-patched-dependencies.mjs). Both source locks, both manifests, shipped packages, release digests and original receipts stay unchanged. No candidate has been promoted.

| Additional changes | Retained IDs outside range in candidate |
| --- | ---: |
| Backend brace-expansion 5.0.12 | 8 |
| Frontend @babel/core 7.29.6, @humanfs/node 0.16.8, browserslist 4.28.7 | 4 |
| Frontend PostCSS 8.5.23, Rollup 4.59.0, Zod 4.6.7 | 6 |
| Frontend typescript-estree minimatch 9.0.7 | 3 |

Using semver 7.7.4, each of the 80 original application matches was verified and every candidate path with the same dependency name was compared to its retained range. **21 IDs fell outside their ranges. 57 distinct IDs remain in 59 application matches** (eight high, 45 moderate, four low by ID). The open IDs comprise Hono 43, @hono/node-server four, effect two, mysql2 two, lodash two, minimatch two, deepmerge-ts one and valibot one.

- Preserve pinned Prisma, Chevrotain and toolchain relationships. The retained metadata for Prisma 7.10.1 and @prisma/dev 0.24.17 indicates a possible route off the two direct Hono pins. Test an aligned client, adapters, CLI and config in a separate candidate with a fresh dependency review, schema, generated client, migration and database evidence. No upstream pin was forced. The remaining two minimatch ranges require coordinated parent updates for both nodemon and TypeScript ESLint.
- npm proposed 89 backend and two frontend changes from development to optional peer classification. Exclude that metadata churn. The selected entries preserve the earlier development classification. Both runtime dependency maps and every pre-existing nondevelopment package entry are unchanged. npm dry-run output still listed development packages. Actual script-free `--omit=dev` installs on Windows produced 129 backend and 200 frontend packages, zero development-classified entries and zero missing required packages.
- On Windows with Node 22.18.0 and npm 10.9.3, strict peer development installs produced 243 backend and 532 frontend packages. Installed versions and integrity fields matched the candidate locks. [Tool checks](../../../scripts/verify-m02-dev-candidate.mjs) exercised brace expansion and matching, Babel transformation, filesystem metadata, browser selection, CSS parsing, nested TypeScript glob matching, schema parsing and an in-memory Rollup bundle. No lifecycle scripts ran. Native module installation, full application builds, SBOM, fresh advisory scan and exact release qualification are separate.

For future changes only, prepare a fresh candidate with `node scripts/prepare-m02-dev-candidate.mjs` and retain the last printed directory as `$candidate`. Run these steps once per application, serially, using fresh directories. Use a separate copy of each pair of package files for `--omit=dev` so no populated tree is removed.

```powershell
$app = 'backend' # Then frontend in the next batch
Push-Location (Join-Path $candidate $app)
try {
    if (Test-Path node_modules) { throw 'Use a fresh directory' }
    npm.cmd ci --include=dev --ignore-scripts --strict-peer-deps --legacy-peer-deps=false --no-audit --no-fund --maxsockets=3
    if ($LASTEXITCODE) { throw 'installation' }
} finally { Pop-Location }
node scripts/verify-m02-dev-candidate.mjs $candidate $app
if ($LASTEXITCODE) { throw 'tool check' }
```

## Decision and remaining work

[UniFFI build and binding receipts](UNIFFI_REVIEW.md) close the local locked Windows dependency and generator issue. [Section 58](ACCEPTANCE_MATRIX.md#section-58-individual-completion-gates) still has 11 complete, seven partial, one pending and one blocked. See the [remaining gates](MILESTONE_REVIEW.md#implementation-and-remaining-gates). No sanitizer, hosted browser, cloud, production, private acceptance or physical device execution was added. M01 remains verified and closed. M02 remains ACTIVE / HOLD. M03 has not started.
