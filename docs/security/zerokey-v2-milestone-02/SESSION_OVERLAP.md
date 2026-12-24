# Concurrent session operations and aligned PostgreSQL runtime

24 December 2026 IST · local changes following [db44dbb](https://github.com/shahchirag0721/ZeroKey/commit/db44dbb41acf2d28f53a50b378c7b9fc6386c7af) · **M02 ACTIVE / HOLD**

The approved 18-file commit was pushed to `m02/cloud-qualification` with the previous eight local commits. GitHub returned `db44dbb` for M02 and unchanged `a549135` for main. The following work is separate. The [execution record](SESSION_OVERLAP_RESULTS.json) captures the versions, input hashes, local directory names, calls and public registry receipt.

## Findings

- **First organization access.** On SQLite an authenticated members request returned 200 after an intervening logout. The first visit now locks the account and rechecks the live session, device and membership before creating the organization row. A retired account session returns 401. A suspended member receives 403. Existing organization rows keep their read-only path. This change addresses first access, without claiming every in-flight operation can be cancelled.
- **Revocation history.** A member logged out after the administrator read an active session. The administrative revoke response used a second time. If the conditional update changed nothing, it now returns the actual stored time and retains the audit flag for a previously revoked session. A missing or incompatible row produces a conflict.
- **Signed device trust.** The roster derives trust from activity events. Rejecting the event insert originally returned 200. The transaction now rechecks the current session, looks up the target and requires the event write. A failed write returns 500. The caller dispatches the redacted alert only after commit. Other routine logging retains best-effort behavior.
- **Competing device actions.** Two separately signed delete requests produced one removal and one 404. Overlapping remote revocations reported one and zero. The database held one activity event per action. This was a regression control.

## Executed coverage

| Scenario | SQLite 7.4.2 | PostgreSQL 7.4.2 | PostgreSQL 7.10.1 |
| --- | ---: | ---: | ---: |
| `admission` | 6 | 6 | 6 |
| `revokehistory` | 2 | 2 | 2 |
| `trust` | 8 | 8 | 8 |
| `competing` | 8 | 8 | 8 |
| HTTP observations | 24 | 24 | 24 |

The column versions are Prisma versions. All twelve scenario runs passed, with 72 requests including expected errors. The synthetic fixtures interleave calls deterministically outside open transactions. The suspension case uses a local membership state change. None of these counts represent additional routes or load capacity.

Review found another ordering window after the membership reread. PostgreSQL now takes a shared lock on the organization before that reread, coordinating with the existing membership writer lock. SQLite already has its writer lock. The scope test checked both lock paths with stubs. The two organization scenarios then passed again on both PostgreSQL configurations, adding 16 targeted observations outside the 72 above. Actual server calls exercised the SQL. No multi-client load or exhaustive scheduling proof is claimed. The last aligned recheck stopped before launch at 674 MiB free. Only that unstarted case was retried after memory recovered to 791 MiB, keeping the 780 MiB threshold. All twelve PostgreSQL clusters stopped without a remaining postmaster PID file.

An in-memory test checked deferred delivery, disposal of the callback on simulated rollback, metadata and email redaction, and required versus best-effort writes. No real notification was sent. The HTTP fixtures reported zero external fetch attempts.

## Dependency comparison

The new `--aligned --pg-compat` option uses Prisma 7.10.1 and pg 8.23.1 in a fresh test runtime. It verifies the original aligned graph before applying the same driver change as the [checkout comparison](SESSION_DRIVER.md#dependency-decision). The generated output matched the independent offline npm manifest and lock. The only changed lock entries were the private root and pg. Both fresh installations passed strict peer, physical tree, generated client and driver resolution checks. Two projection tests passed. Six invalid CLI combinations were rejected.

The candidate contained 132 runtime entries. The recorded npm response had zero matches and zero exclusions. The [earlier dependency review](ACCOUNT_LIFECYCLE.md#dependency-decision) still lists 57 development IDs including two high findings in the aligned tools. No application dependency or build tool was promoted, removed or overridden. The SQLite dependency still emits the prebuild-install 7.1.3 deprecation warning. Prisma 8 and deployment compatibility remain unqualified.

## Reproduction

Use the [existing prerequisites](ACCOUNT_LIFECYCLE.md#local-reproduction) and serial memory limits. From the M02 worktree run one case at a time. Choose the scenario name from the table.

```powershell
$case = 'admission'
node backend/tests/organization-session-scope-check.js
if ($LASTEXITCODE) { throw 'Scope check failed' }
node backend/tests/activity-dispatch-check.js
if ($LASTEXITCODE) { throw 'Activity check failed' }
node backend/scripts/run-disposable-sqlite.js api-m02-scenario $case
if ($LASTEXITCODE) { throw 'SQLite failed' }
node --test --test-concurrency=1 --test-name-pattern="aligned driver|only the selected" scripts/m02-pg-compat.test.mjs
if ($LASTEXITCODE) { throw 'Projection check failed' }
```

For checkout PostgreSQL use `$stage = '.'` with the [one-case PostgreSQL command](SESSION_DRIVER.md#reproduction). For aligned PostgreSQL, follow the same offline preparation instructions with `$mode = @('--aligned', '--pg-compat')`. Use a fresh scratch path for each run. Never attach this fixture to an existing server.

M01 remains verified and closed. M02 stays ACTIVE / HOLD. Cloud testing stays paused and M03 has not started. The remaining gates include platform and browser evidence, native Linux sanitizers, release verification, intended activation and private owner acceptance.
