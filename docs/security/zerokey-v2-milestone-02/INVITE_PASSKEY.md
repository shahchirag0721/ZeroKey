# M02 invitation and passkey regression results

23 December 2026 IST. Windows x64 on modified source based on local commit `20fd9db6f2b3ab5f0de208ba5c0bda8219c79542`. M01 **VERIFIED AND CLOSED**. M02 **ACTIVE / HOLD**. M03 has not started. No cloud, deployment or live user tests ran. [Results and input hashes](INVITE_PASSKEY_RESULTS.json).

## Application finding

**Q07 P1, duplicate passkey removal success.** The [handler](../../../backend/routes/auth.js) read an owned passkey before deletion and recorded success without checking the affected row count. In a disposable SQLite test the second authorized session removed the record between the first session's read and write. Request five then returned 200 instead of the existing 404 contract. Both sessions had their own one-use step-up grant. The failed run is excluded from the successful totals.

The handler now reads only the ID, credential identifier and display label. It deletes the observed credential in the same user scope and proceeds to the success event only when one row changed. A stale removal receives the same 404 as a missing passkey. The [test](../../../backend/tests/fixtures/m02-passkey-removal.js) schedules a second real HTTP request after the first real database read, restoring the read method in a finally block. This deterministic interleaving produced one successful removal, one warning event, an unchanged foreign record and consumed one-use grants. Independent source review confirmed the grant and ownership checks remain in place. This test uses seeded records. Passkey enrollment, WebAuthn verification and live MFA remain outside its scope.

## Executed cases

Each column uses a separate disposable database per workflow. Authentication, CSRF and action-bound step-up checks remain enabled. Invite delivery is disabled in the test process. Values for the bootstrap fields are opaque synthetic Base64. These cases do not establish key usability, actual grant delivery or successful decryption.

| Scenario | SQLite 7.4.2 | PostgreSQL 7.4.2 | PostgreSQL 7.10.1 | Observations |
| --- | ---: | ---: | ---: | --- |
| [invites](../../../backend/tests/fixtures/m02-invite-lifecycle.js) | 15 | 15 | 15 | Organization creation, incomplete bootstrap and duplicate slug, scoped incoming list, three foreign denials, token acceptance, three terminal conflicts, read-only vault permission and a single queued grant with none issued to the new member. |
| [closed](../../../backend/tests/fixtures/m02-closed-invites.js) | 20 | 20 | 20 | Expired, owner-cancelled and rejected invitations. Manager and member limits, exact terminal audit events and no new membership. |
| [passkeys](../../../backend/tests/fixtures/m02-passkey-removal.js) | 9 | 9 | 9 | List filtering, required grant, foreign denial, two-session removal, replay and event counts. |
| Total requests meeting assertions | 44 | 44 | 44 | 132 HTTP observations including expected denials. |

Version numbers are Prisma versions. All six local PostgreSQL 16.12 clusters stopped after execution. The SQLite checks ran as each fixture was added. The first invitation run preceded extraction of the second-session helper and the SQLite-specific fixture assertions were generalized to the attested target before PostgreSQL runs. The final PostgreSQL comparison used the same application handlers on both graphs. No old conformance suite was replayed. The earlier ledger already covered these routes. The additional scenarios extend coverage of IDs 82, 96, 97, 118 and 177 through 180, along with related list and cancel paths. All 270 routes retain partial status.

## Dependency work

**Q08 P2, advisory reporting.** The old script could treat a null package result as no findings, silently finish with excluded entries, obscure optional development paths and duplicate paths when ranges overlapped. The [reporter](../../../scripts/npm-advisory-report.mjs) validates rows and ranges, distinguishes dev, devOptional and runtime lock classifications, preserves npm IDs and ranges and counts distinct advisory URLs across projects. Exclusions produce incomplete status and a nonzero CLI exit. The request contains public names and versions only. The CLI records normalized request and raw response hashes and uses only the npm bulk endpoint. A completed lookup can contain findings.

Six [offline tests](../../../scripts/npm-advisory-report.test.mjs) passed. An offline CLI replay matched the four-lock payload and response report exactly. Default two-lock results matched, and swapped comparison inputs were rejected before transport. The registry response on 23 December at 16:34:46 UTC covered 757 names and 835 unique name/version pairs with zero excluded entries.

| Graph | Lock entries | Matched IDs | Interpretation |
| --- | ---: | ---: | --- |
| Frontend | 582 | 0 | Includes two devOptional entries. |
| Checkout backend | 218 | 57 | Same IDs as the preceding [checkout result](API_SCENARIO_RESULTS.json). Nine high, 43 moderate, five low. All matching paths are dev. |
| Aligned backend tools | 263 | 2 | Both IDs also occur on the checkout. There are 130 devOptional entries. The two matches may be installed through optional peers. |
| Isolated backend runtime | 132 | 0 | Fresh strict offline install from the reviewed projection. Physical package and generated PostgreSQL client verification passed. |

These counts describe this snapshot. The prior unprojected omit-only install included both high findings. Use the [verified projection](POSTGRESQL_API.md#dependency-result) for local comparisons. The native installer helper prebuild-install 7.1.3 still carries a deprecation warning.

The public npm manifests still pin [Effect 3.20.0](https://github.com/advisories/GHSA-7589-6fvf-x4pw) in @prisma/config 7.10.1 and [mysql2 3.24.4](https://github.com/advisories/GHSA-f763-mv98-7rv9) in the matching CLI. Fixes begin at 3.22.1 and 3.25.0 respectively. The 8.0.1 CLI lists mysql2 3.26.1, but [Prisma 8](https://www.prisma.io/docs/orm/supported-versions) uses database-specific libraries, requires pg 8.22 or newer for PostgreSQL and lists SQLite as Early Access. The current runtime uses pg 8.16.3 and Prisma 7 adapters. No major migration, forced override or release lock update was applied. A supported v7 fix or a separately reviewed migration with both engines, generated code, readback, rollback and package verification remains necessary.

## Local commands

Use the qualification root with Node 22.18.0, npm 10.9.3 and the [recorded local setup](POSTGRESQL_API.md#reproduction). Choose one affected workflow from `invites`, `closed` and `passkeys` at a time. The example uses the SQLite launcher and the PostgreSQL helper defined in that setup. Prepare a new projected directory from current source first. Old staged source correctly fails verification.

```powershell
$scenario = 'passkeys'
node backend/scripts/run-disposable-sqlite.js api-m02-scenario $scenario
if ($LASTEXITCODE) { throw 'SQLite workflow failed' }
Invoke-M02LocalScenario $PWD.Path $scenario
Invoke-M02LocalScenario $stage $scenario
```

For scanner regression use the first command below offline. The comparison command contacts the public npm registry. It accepts the aligned workspace and verified separate runtime directory from the preceding setup. The same four-lock payload was submitted through the reporter during this batch. The CLI was then checked by replaying the saved response offline.

```powershell
node --test --test-concurrency=1 scripts/npm-advisory-report.test.mjs
if ($LASTEXITCODE) { throw 'Scanner tests failed' }
node scripts/audit-public-npm-locks.mjs --m02-comparison $aligned $stage
if ($LASTEXITCODE) { throw 'Incomplete registry evidence' }
```

Outstanding acceptance includes further scenario coverage, compatible tooling, native sanitizer execution, exact release and browser/device qualification, independent review and owner acceptance. [Milestone review](MILESTONE_REVIEW.md#implementation-and-remaining-gates).
