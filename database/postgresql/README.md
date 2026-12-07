# ZeroKey PostgreSQL SQL

This is the PostgreSQL 16 schema and query foundation for the data model in [backend/prisma/schema.prisma](../../backend/prisma/schema.prisma). It preserves existing text identifiers, ciphertext, key wraps and timestamp precision. The backend selects the SQLite or PostgreSQL adapter from its database URL.

## Apply to a disposable database

From the repository root, point your PostgreSQL client at an **empty test database** and run the files in order.

```sh
psql -X -v ON_ERROR_STOP=1 -d zerokey_sql_checks \
  -f database/postgresql/001_baseline.sql \
  -f database/postgresql/002_integrity.sql \
  -f database/postgresql/003_core_queries.sql \
  -f database/postgresql/004_runtime.sql \
  -f database/postgresql/verify.sql
```

- [001_baseline.sql](001_baseline.sql) contains the 46 Prisma model tables. It was generated with Prisma 7.4.2 from a PostgreSQL copy of the checked-in data model. The timestamp defaults explicitly store UTC.
- [002_integrity.sql](002_integrity.sql) adds owner and tenant references to the core vault, grant, version, session and audit relationships. It also adds indexes for vault and audit pagination. Validate and reconcile legacy relationships on a copy before transferring existing data.
- [003_core_queries.sql](003_core_queries.sql) defines five typed query functions. Default access to the query schema and its functions is revoked from PUBLIC. Grant access only to the server roles that need each function and its underlying columns.
- [004_runtime.sql](004_runtime.sql) adds shared authentication cooldowns and the billing fields formerly created on first write.
- [verify.sql](verify.sql) inserts synthetic records and rolls them back after checking behavior. Use a disposable database because the fixture deliberately exercises foreign keys and deletion behavior.

- [005_hot_reads.sql](005_hot_reads.sql) adds the read indexes. Apply it as a separate command outside a transaction.

- [007_vault_root_profiles.sql](007_vault_root_profiles.sql) adds independent wrapping metadata and a root generation. Apply it to an isolated copy before running a backend generated from the new schema. Existing ciphertext is retained and legacy wrap profiles stay implicit until a client-side upgrade. See the [Milestone 01 migration evidence](../../docs/security/zerokey-v2-milestone-01/LEGACY_COMPATIBILITY_AND_MIGRATION.md).

## Query contracts

| Function | Result |
| --- | --- |
| personal_vault_page | Returns one user's active items or Trash, along with any wrapped item key. A cursor needs both the creation timestamp and item ID. Use the pair from the last returned item to continue. |
| active_session | Resolves a session from its stored token digest. Expired and revoked sessions return no rows. Keep the independent CSRF and account checks in the API. |
| organization_vault_permissions | Combines direct and group permissions within the selected organization. Membership must be active. Owner and admin permissions remain scoped to that organization. Archived vaults are optional and deleted vaults are excluded. |
| organization_audit_page | Returns audit event headers for authorized organization roles. Use a UTC start, exclusive end and optional two-part cursor. Free-form event metadata is outside this projection. |
| organization_activity_month | Counts stored organization audit events for every date of a month in a named time zone. Pass the first day of the selected month. Membership and audit role are checked before returning counts. |

Use bound parameters and derive the actor ID from the authenticated session. Validate requested organization scope in the API as well. The functions use caller permissions and do not replace application authorization or row-level security. The pagination order is descending creation time and descending ID. Timestamps passed into the paged queries use UTC. The monthly query accepts a local calendar month and converts both edges to UTC before scanning events.

## Run the backend with PostgreSQL

Generate the client from the same schema used by SQLite. Run the following from `backend` during the build, before pruning development dependencies.

```sh
npm ci
npm run prisma:generate:postgresql
```

Set `DATABASE_URL` to the PostgreSQL connection URL and use the existing backend start command. PostgreSQL requires `sslmode=verify-full` outside local development. Apply migrations using a dedicated deployment role and grant the application only the required table permissions. Runtime schema writes are skipped on PostgreSQL. The regular `npm run prisma:generate` and SQLite file URLs still support local development.

### Account identity registry

Run `npm run db:account-identity-registry -- --expected-host HOST --expected-port PORT --expected-database DB --expected-role ROLE` from `backend` with the database connection injected securely. Preview is read-only and works before the schema is installed. Resolve all unreadable, unverified and colliding identities before activation. Generate a separate stable `ACCOUNT_IDENTITY_PEPPER` in the protected secret store. Preserve it with the restoration keys. Ordinary email lookup and encryption rotations use other credentials.

Rehearse [006_account_identity_registry.sql](006_account_identity_registry.sql) and activation on an independent restore. After a fresh verified backup and coordinated writer pause, apply the additive SQL as the migration role. Run the registry command with the same target flags and `--apply --backup PATH --backup-sha256 SHA256 --restore-evidence RECEIPT --confirm-offline-and-backup-restore`. The receipt is the independently generated restore verification JSON with the source identity, archive checksum and table digests. The transaction preserves account rows, writes one claim per verified identity and activates the registry only after complete readback. The runtime role needs `SELECT` on `AccountIdentityRegistry` and `SELECT, INSERT` on `AccountIdentityClaim` and must be denied registry metadata writes and claim updates or deletes. Restart writers with the same active registry key. Production startup rejects an incomplete registry. The deferred constraint rejects account inserts that omit a claim after activation.

Before activation, the additive schema can remain dormant during rollback. Once activated, retain the claim-aware backend and registry key. Recover any failed deployment using the verified backup or a reviewed forward migration under maintenance. Disabling the constraint after activation would remove cross-generation duplicate protection.

For a disposable database named `zerokey_test`, set `NODE_ENV=test` and run `npm run test:postgresql-storage`. The test rolls back its Admin records and deletes its own cooldown bucket after checking concurrency.

## Rehearse transferring existing data

1. Take verified backups of the SQLite vault database, the separate authentication-cooldown file and the external organization root anchors. Preserve the existing encryption and HMAC configuration. Stop writers for a final migration so the two SQLite files share a consistent cutoff.
2. Restore the SQLite files into a rehearsal directory and apply SQL files 001–004 to a new PostgreSQL database. Point `DATABASE_URL` at the empty target.
3. From `backend`, run the command below. The default inserts, validates constraints and row counts, then rolls everything back. With `--verify-text`, PostgreSQL also returns the stored text values for an in-memory checksum comparison, including encrypted vault data. The command reports table names and counts. Use `--without-auth-attempts` for an installation that has no cooldown file.
4. After a successful rehearsal, repeat with `--apply` on the intended empty target. Confirm the copied rows, read back encrypted values through the API, and check the external root anchors before redirecting traffic.

```sh
npm run db:transfer:postgresql -- --source /path/to/zerokey.db --auth-attempts /path/to/zerokey.db.auth-attempts --verify-text
```

The transfer reads the source files without writing to them and preserves the stored ciphertext, identifiers and cooldown buckets. The receiving service needs the same `AUTH_ATTEMPT_HASH_KEY` or JWT fallback key to use the imported counters. The tool rejects populated target tables and source tables or columns it cannot map. Resolve constraint failures on a reviewed copy of the existing data. Production-volume timings, managed TLS, role grants, and rollback after new PostgreSQL writes require a deployment rehearsal. The [architecture audit](../../docs/security/ZEROKEY_PRODUCTION_DATABASE_ARCHITECTURE.md) records the independent launch gates.

### Prepare a copy with legacy Admin orphans

If the backup contains Admin records whose organization is missing, preserve the original backup and review the affected counts. The preparation command writes to a new SQLite file and removes these associations from that copy in one transaction. It handles access reviews, delegated persona assignments and templates, dual-control approvals, and secret references with a missing organization. It rolls back on unrelated foreign-key violations or unexpected changes to dependent rows. Keep the original backup for retention and recovery.

```sh
npm run db:prepare:postgresql-rehearsal -- --source /path/to/zerokey-backup.db --output /path/to/zerokey-rehearsal.db
```

Run the transfer against the prepared copy, using the original cooldown backup. Review any difference between source counts and rehearsed counts before approving a production transfer.

## Read indexes and Redis cache

Apply [005_hot_reads.sql](005_hot_reads.sql) after the other PostgreSQL files. The PostgreSQL build uses concurrent index creation. Run it outside a transaction. Notification loading and the account-deletion lookup each have an index that matches the access scope and sort order. The legacy folder lookup uses an index for rows with a stored folder value.

For a SQLite development database, apply the corresponding migration from `backend`.

```sh
npm run db:indexes:sqlite -- --database /path/to/zerokey.db
```

The SQLite migration is additive and repeatable. If Prisma recreates the SQLite schema, rerun this step for the new database.

Set `REDIS_URL` in the backend for a private Redis instance. Outside local development, use `rediss://` with certificate validation. Use a limited Redis account for the key prefix `zerokey:pwned-range:v1:`, set a Redis memory limit, and use an eviction policy for the cache. Entries contain the provider's public five-character range and have a ten-minute expiry. Logged-in access, account-deletion state, vault contents and billing still come from the database. Cache failures fall back to the provider lookup.

Run `npm run test:load:database -- --requests 3000 --concurrency 24` from `backend` to exercise the API on fresh synthetic SQLite data. Add `--sqlite-indexes ../database/sqlite/001_hot_reads.sql` to use the new indexes. For PostgreSQL use `--postgresql` and set `ZEROKEY_LOAD_POSTGRES_URL` to a fresh `zerokey_perf_*` database on an isolated ephemeral loopback port. Apply the appropriate SQL files first. The harness validates the responses for four test users and reports errors plus p50, p95 and p99 by route. The Redis check uses a disposable, password-protected service and a test-only mocked upstream.
