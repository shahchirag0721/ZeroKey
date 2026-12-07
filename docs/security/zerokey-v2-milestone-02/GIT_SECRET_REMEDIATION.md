# Git secret remediation and cloud activation

7 December 2026. **Synchronization blocked. Milestone 02 ACTIVE / HOLD. Production readiness HOLD.**

## Authorized runtime configuration check

The protected owner configuration comparison completed with exit 0. `JWT_SECRET`, `EMAIL_LOOKUP_PEPPER` and `EMAIL_ENCRYPTION_KEY` all resolve to configured values. None match the historical Git literal through a primary role, the development fallback or a recognized legacy alias. The inspected launcher loads this dotenv file. The inspection environment had no relevant process overrides, and the configured PostgreSQL target matched the recorded dedicated loopback database. ZeroKey and PostgreSQL had no listeners on their expected ports, so these results describe the intended configuration. There was no running process or live database readback to verify.

The email encryption and authentication verifier primary generations are configured. The configured legacy alias count for lookup, email encryption and the verifier is zero, and the verifier pepper transition is inactive. The existing lookup configuration uses an unversioned primary. These configuration flags leave the current database dependency counts open. In particular, they do not establish that every owner envelope authenticates, that lookup reindexing is collision-free, or that the other historical identity exposures have been independently retired.

The protected pre-reset PostgreSQL archive is accessible to the authorized verifier. One archive matched the checksum in the existing report. Its independent restoration previously verified 49 tables and 78 foreign keys. This archive predates the fresh owner import. A future live rotation would require a fresh protected backup and independent restore, current authenticated envelope and lookup counts, and explicit approval for the affected roles. No rotation or database change was performed. [Prior protected restore](../zerokey-v2-milestone-01/PLAN_B_LIVE_RESET_VERIFICATION.md)

## Findings in the shared baseline

The latest verified local and remote `main` were both at `32210c83c1984d0e8f7368180bde81f1217827f1`. Git history and the corresponding current source were inspected for each heuristic result.

| Baseline location | Disposition | Current source |
| --- | --- | --- |
| `backend/tests/org-integration-retry-queue-hardening-check.js:330` | False positive. A webhook signing value is supplied by a disposable test to its own loopback API. | The test still supplies the fixture at line 332. Its function is independent of the production signing configuration. |
| `backend/tests/security-alert-receiver-check.js:10` | False positive. A test-local signing value drives in-process HMAC generation and positive and negative verification assertions. | The same fixture remains at line 10. |
| `frontend/src/lib/accountKey.ts:5` | False positive. The scanner matched the public character alphabet used by the Account Key generator. | The same public alphabet remains at line 5. |
| `frontend/src/hooks/useOrganizationItemCryptoRuntime.ts:55` | False positive. The scanner matched a TypeScript field name and its type annotation. The declaration contains no credential or key material. | The same field declaration remains at line 57. |

No expiry, revocation or rotation applies to these matches. No exceptions have been applied. If independently reviewed exceptions are later needed, scope each baseline exception to the exact immutable commit, file, rule and line fingerprint. Continue to review current-source findings against the actual proposed staging selection.

## Confirmed historical exposure

The tracked `docs/security/zerokey_security_audit.md` contains seven historical occurrences of one weak credential literal. Three historical configuration examples associate the same value with `JWT_SECRET`, `EMAIL_LOOKUP_PEPPER` and `EMAIL_ENCRYPTION_KEY`. An exact replay from the shared baseline found zero occurrences of the literal across 1,372 selected current source files, including the redacted working version of that audit. The source snapshot excluded live configuration and the runtime tree.

| Credential role | Recorded evidence and current decision |
| --- | --- |
| `JWT_SECRET` | A prior live rotation was verified by accepting the new session HMAC and rejecting the old one. Preserve that replacement. The precise equality of the historical Git literal to any currently configured value was unavailable to this review. |
| `EMAIL_LOOKUP_PEPPER` and its legacy aliases | Prior reports confirm that lookup dependencies existed. Current configuration and a collision-free legacy-alias retirement receipt are required before concluding the historical value is unused. |
| `EMAIL_ENCRYPTION_KEY` and its historical generations | The latest located identity rotation report records this credential as pending. Read-only comparison and authenticated current and legacy envelope dependency counts are required. Preserve restricted backup keys until their restore dependencies clear. |

The five-value local-document exposure is a separate finding. Its last recorded live rotation has three verified replacements and two pending identity credentials. Neither that report nor the later one-account development reset proves current production identity-key retirement. [Prior Git scan](../secret-remediation-2026-11-29/GIT_SECRET_SCAN_REPORT.md) · [Verified JWT rotation](../secret-remediation-2026-11-29/legacy-recovery/LIVE_SECRET_ROTATION_REPORT.md) · [Identity rotation status](../database-integrity-2026-11-30/FINAL_SECRET_ROTATION_REPORT.md) · [Historical dependencies](../database-integrity-2026-11-30/LEGACY_CREDENTIAL_RETIREMENT_REPORT.md)

## Changes and verification

- Added an additive Gitleaks rule for the weak credential family in assignment or audit context. The default rules remain active. Gitleaks 8.30.1 found four heuristic hits and seven real historical occurrences with the new configuration. The current source scan found 12 heuristic hits and zero occurrences under the added rule.
- Fixed the existing secret-prevention fixture to run bundle and staging canaries from its disposable checkout. The bundle checks previously resolved the guard from the owner checkout and failed on its protected configuration. The isolated source-map, canary leak, staged blob and redaction checks now pass.
- The actual index is empty. Gitleaks returned zero staged findings. The configured exact-value guard could not complete under the available filesystem permissions, so staged scanning has no release acceptance value yet. The proposed cloud commit has not been created.

The redacted scanner receipts are stored under ignored `runtime/m02-cloud-preflight/recheck-20261207-202032/`. They record counts and locations. The branch, live services, credential configuration and owner records were preserved.

## Codespaces billing verified in GitHub

The signed-in billing overview shows **120 included Codespaces core-hours and 15 GB-month storage** for December 2026. The current-month Codespaces usage filter shows no usage data. The personal Codespaces product budget is **$0.00** with **Usage blocked**. A four-core machine consumes four included core-hours per running hour. The private repository's branch list still shows only `main`. No Codespace was created and no Actions job ran. [Personal billing](https://github.com/settings/billing) · [Budgets and alerts](https://github.com/settings/billing/budgets) · [GitHub Codespaces billing](https://docs.github.com/en/billing/concepts/product-billing/github-codespaces)

## Authorization and execution sequence

1. Reuse `node scripts/verify-legacy-git-credential.cjs` from a local account authorized to read the intended runtime configuration and the pinned audit object. It defaults to `backend/.env` and accepts the approved dotenv path as its first argument. Its exit codes distinguish no match (0), a match (1), and incomplete configuration or evidence (2). Preserve the redacted result before repair. After the history repair, retain the original object only in protected offline recovery storage if another exact comparison is required. When the ordinary owner services are available, use the existing read-only verifier retirement mode and authenticated email lookup inspection to record aggregate generation, unreadable-envelope and collision counts. [Existing rotation procedure](../secret-remediation-2026-11-29/KEY_ROTATION_REPORT.md)
2. If an active or accepted legacy alias still uses the exposed value, obtain separate permission for the affected credential operation. Preserve verified backups. Use authenticated email-envelope migration and collision-checked lookup reindexing before retirement where required. Scope session invalidation to a signing credential confirmed to require replacement.
3. Resolve retained history under the repository policy. An exception for the four proven heuristics would still leave the genuine finding. Any history rewrite, remote branch deletion or force-push requires explicit authorization. Re-run current-source, exact-index, and outgoing-history scans after the approved resolution. [GitHub sensitive data removal guidance](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository)
4. Only after the Git gate passes, review the exact candidate and recheck private visibility and deployment triggers. Commit and push the dedicated qualification branch, then compare its remote SHA with the exact local commit.
5. Recheck the verified allowance immediately before creation. Use the existing serial qualification workflow only after the dedicated branch is available. [Cloud qualification commands](CLOUD_QUALIFICATION.md)

## Scoped history repair proposal

This operation requires explicit owner approval. The proposed GitHub change is a one-time replacement of the current `refs/heads/main` after publishing an approved clean commit. The history repair changes the repository's root commit SHA. The normal qualification branch push can then preserve the cleaned `main`. Existing clones must fetch the clean commit and rebuild their branches from it so a merge cannot bring the old history back.

1. Reconfirm the expected remote SHA and inventory heads, tags, pull request refs, deployment triggers and integrations. Freeze concurrent updates for the maintenance window. Obtain separate approval for any protection-setting change, affected ref beyond `main`, or GitHub Support request.
2. Create protected offline recovery copies of the original refs and the owner worktree, with separate snapshots for unstaged and untracked edits. Verify bundle checksums and readback. Keep recovery material outside all staging and sync paths. Leave the dirty owner checkout intact.
3. Use a fresh quarantine clone and an official `git-filter-repo` release supporting `--sensitive-data-removal`. Replace only the confirmed literal using a restricted local replacement input. Compare complete trees to verify the intended audit-only change and scan all reachable refs with default and custom Gitleaks rules and the exact-value guard. Review any approved false-positive exceptions by rule and immutable finding after the clean root is known.
4. Verify the clean history and runnable source before the remote step. If approved, publish only the cleaned `main` using a lease tied to the exact expected old SHA. A failed lease stops the operation. Verify the resulting remote SHA, privacy and available refs. Check for lingering GitHub reachability and coordinate any required cleanup. [GitHub sensitive-data removal](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository) · [Git force-with-lease](https://git-scm.com/docs/git-push)
5. Before publishing, rollback consists of discarding the isolated candidate and retaining the protected local copies. After publishing, prefer a forward correction from the sanitized history. Restore owner work from the protected snapshot into a fresh clean clone and re-scan it. Republishing the exposed history would require a separate explicit authorization.
