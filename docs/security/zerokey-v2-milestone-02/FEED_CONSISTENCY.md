# Activity history, inbox consistency and generated Prisma clients

24–25 December 2026 IST · local changes following [d58a8c7](https://github.com/shahchirag0721/ZeroKey/commit/d58a8c76594a1600cdcbc3b3ed8e51a0933f6c05) · **M02 ACTIVE / HOLD**

The approved 21-file device history patch advanced the remote M02 branch from `bd1dc0f` to `d58a8c7` by normal fast-forward. Remote main remained at `a549135`. The [new local results](FEED_CONSISTENCY_RESULTS.json) cover subsequent work only.

## Reproduced behavior

- Both explicit activity creation and security-scan recording returned HTTP 200 after a rejected event insert. They now require persistence before success. Both failed writes returned 500 and left no event. A successful retry inserted one row. The generic endpoint continues to suppress outbound alerts. Scan alert dispatch follows the existing policy after successful persistence.
- A 31-day-old warning appeared as the latest alert alongside zero alerts in the 30-day summary. The summary now applies the same lower time bound to counters and latest alert, matching the frontend fallback. Activity history still includes older rows. Ties sort by descending ID after timestamp. The list and summary agree on the first item.
- A second session marking notifications read between queries caused an unread page and a zero badge to appear together. The page and the user's global count now use the same database snapshot. Category and limit filters still apply only to the page. A subsequent request sees the committed read flags. Another user's unread count was unchanged.

Activity summary and inbox reads use repeatable read on PostgreSQL and serializable transactions on SQLite. PostgreSQL committed a competing read-all between the two reads. SQLite scheduled that competing request without waiting for it inside the read transaction. Only PostgreSQL demonstrated a commit in that interval.

## Executed cases

Each cell counts HTTP requests including expected failures. All twelve final runs passed. Both isolated installations used the same 124 application and test files. The fixture's external fetch guard recorded no attempts.

| Case | SQLite 7.4.2 | PostgreSQL 7.4.2 | SQLite 7.10.1 | PostgreSQL 7.10.1 |
| --- | ---: | ---: | ---: | ---: |
| `activitywrites` | 4 | 4 | 4 | 4 |
| `activitywindow` | 4 | 4 | 4 | 4 |
| `inbox` | 4 | 4 | 4 | 4 |
| Total | 12 | 12 | 12 | 12 |

The matrix totals 48 requests. Separate post-fix diagnostics on the checkout included 12 successful requests per engine. The first PostgreSQL inbox diagnostic returned zero instead of two. The test had intercepted both the root and transactional query delegates. Restricting the hook to the actual transaction retained the intended connection and confirmed the server isolation setting. These diagnostics and the earlier failures are excluded from the matrix. All ten PostgreSQL scratch clusters, including the failed attempt, stopped without a postmaster PID file.

The load fixture's expected alert now uses the same 30-day window. No load test, browser, cloud workload, real notification delivery or native sanitizer run was performed. The [focused route accounting](LOCAL_QUALIFICATION.md#focused-http-regressions) stays at 270 of 270 observed. The ledger does not enumerate every applicable role, fault and concurrency case per route, so an exact count of remaining scenarios cannot be derived.

## Dependency boundary

The new opt-in `--generated-only` comparison keeps Prisma generation in the original builder. The two generated clients each declare only their exact-version `@prisma/client-runtime-utils` as a package dependency. The comparison promotes that existing utility to a direct runtime requirement and omits the separate `@prisma/client` package and its optional CLI peer. The generated clients themselves remain present. Regular checkout, aligned, pg comparison and release inputs retain their existing requirements.

| Prisma | Previous runtime entries | Comparison entries | Driver |
| --- | ---: | ---: | --- |
| 7.4.2 | 129 | 128 | pg 8.16.3 |
| 7.10.1 | 132 | 131 | pg 8.16.3 |

Independent offline npm resolutions matched the generated manifests and locks byte for byte. Each retained package entry equalled its baseline. The application entry and both client entry/runtime pairs resolved the same local utility without an ancestor CLI or full package. The installations passed strict peer, lock policy, native binding, generated-client and physical package checks. Six unit tests and six invalid or mixed configuration checks passed. All 11 changed JavaScript sources passed syntax checks and the repository security regression passed.

No new public advisory scan was run for the unchanged subset. The [earlier development findings](ACCOUNT_LIFECYCLE.md#dependency-decision) remain open, including two affected aligned pins within the 57 development IDs. The SQLite install still reports the prebuild-install deprecation. This is a local compatibility result. Promotion would require full application coverage and independent packaging and rollback evidence.

## Reproduction

Use the [Windows prerequisites](ACCOUNT_LIFECYCLE.md#local-reproduction) and [serial install and test commands](SESSION_DRIVER.md#reproduction). Run each configuration in a fresh directory with the reviewed cache. Use one of the following mode arrays for the preparation and verification commands in that procedure.

```powershell
$mode = @('--checkout', '--generated-only', '--sqlite')
# For the second installation use the following assignment instead.
# $mode = @('--aligned', '--generated-only', '--sqlite')
```

Run `node --test --test-concurrency=1 scripts/m02-generated-runtime.test.mjs` once. Select each of `activitywrites`, `activitywindow` and `inbox` as `$case` for both engines. Use a new PostgreSQL scratch directory for each case. Keep one command active at a time and check memory and shutdown as in the linked procedure.

M01 stays verified and closed. M02 remains ACTIVE / HOLD. Cloud testing stays paused and M03 has not started.
